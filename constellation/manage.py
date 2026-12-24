"""Upgrade one pinned test Instance in place. Keep its original observer for rollback."""
import argparse
import json
import os
from pathlib import Path
import shutil
import tempfile
import uuid

from install import HOME, LABEL, instance, observatory, read, verify


def api(root, method, path, body=None):
    if body is None:
        return json.loads(observatory(root, 'api', method, path))
    with tempfile.NamedTemporaryFile(mode='w', dir=HOME) as f:
        json.dump(body, f)
        f.flush()
        return json.loads(observatory(root, 'api', method, path, '--body-file', f.name))


def endpoint(root):
    registered = read('registered.json')
    rows = api(root, 'GET', 'endpoints')['endpoints']
    row, = [e for e in rows if e['id'] == registered['id']]
    management = row['management']
    local = read('endpoints.json')
    if not (row['kind'] == 'agent' and row['label'] == LABEL and
            management['expected_id'] == read('config.json')['config']['instance_id'] and
            management['provider'] == 'agent-instance' and
            management['base_url'] == local['base_url'] and
            management['ca_file'] == local['trust_certificate_file'] and
            row['acp'] == registered['acp']):
        raise RuntimeError('Registration changed. Inspect it before continuing.')
    return row


def access(root, row, mode, ref):
    body = {k: row[k] for k in ('label', 'kind', 'acp', 'management', 'ui_url', 'notes', 'host_id') if k in row}
    body['management'] = dict(row['management'], access=mode, credential_ref=ref)
    body['expected_revision'] = row['revision']
    api(root, 'PUT', 'endpoints/' + row['id'], body)
    updated = endpoint(root)
    if updated['management'] != body['management']:
        raise RuntimeError('Unexpected management settings')
    verify(root)
    return updated


def operation(root, row, name, payload=None):
    return api(root, 'POST', 'endpoints/' + row['id'] + '/operations/' + name, payload or {})


def replace(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        f.write(data)
    os.replace(f.name, path)


def set_config(root, row, state, candidate):
    operation(root, row, 'validate-config', candidate)
    operation(root, row, 'apply-config', dict(expected_revision=state['revision'], config=candidate))
    updated = operation(root, row, 'config')
    if updated['config'] != candidate:
        raise RuntimeError('Configuration readback mismatch')
    return updated


def install_backend(root):
    for name in ('directory.py', 'minute_memory.py', 'huddles.py', 'connected_tools.py', 'peers.py', 'enroll_huddles.py', 'sync.py', 'agent.py'):
        replace(HOME / 'bin' / name, Path(__file__).with_name(name).read_bytes())
    replace(HOME / 'observatory.json', json.dumps({'home': str(root)}).encode())


def backup_backend(backup):
    backup.mkdir(mode=0o700)
    for name in ('agent.py', 'directory.py', 'minute_memory.py', 'huddles.py', 'connected_tools.py', 'peers.py', 'enroll_huddles.py', 'sync.py', '../observatory.json'):
        source = HOME / 'bin' / name
        if source.exists():
            shutil.copyfile(source, backup / source.name)


def restore_backend(backup):
    for name in ('agent.py', 'directory.py', 'minute_memory.py', 'huddles.py', 'connected_tools.py', 'peers.py', 'enroll_huddles.py', 'sync.py', '../observatory.json'):
        target = HOME / 'bin' / name
        saved = backup / target.name
        if saved.exists():
            replace(target, saved.read_bytes())
        elif name != 'agent.py':
            target.unlink(missing_ok=True)


def discover(root):
    """Update discovery only, retaining the current Observatory access."""
    endpoint(root)
    verify(root)
    backup = HOME / 'pre-discovery'
    backup_backend(backup)
    try:
        install_backend(root)
        verify(root)
    except Exception:
        restore_backend(backup)
        raise


def revert_discovery(root):
    endpoint(root)
    backup = HOME / 'pre-discovery'
    if not (backup / 'agent.py').is_file():
        raise RuntimeError('No previous backend')
    restore_backend(backup)
    verify(root)


def defaults(config):
    env = config['backend']['env']
    for key, value in {'MINUTE_ROSTER_VIEW':'names', 'MINUTE_QUIET':''}.items():
        env.setdefault(key, value)


def upgrade(root):
    row = endpoint(root)
    verify(root)
    if row['management']['access'] != 'observe':
        raise RuntimeError('Expected observer registration. Use --check for an existing upgrade.')
    backup = HOME / 'pre-management'
    backup_backend(backup)
    (backup / 'endpoint.json').write_text(json.dumps(row))
    (backup / 'config.json').write_text(json.dumps(read('config.json')))
    ref = 'miss-minute-manage-' + uuid.uuid4().hex[:12]
    (backup / 'reference').write_text(ref)
    # The Instance requires admin for configuration. Store this separate,
    # expiring credential only in the local Observatory credential store.
    try:
        grant = json.loads(instance('token', 'create', '--name', ref, '--scopes', 'admin'))
        if grant['scopes'] != ['admin']:
            raise RuntimeError('Unexpected management scopes')
        with tempfile.NamedTemporaryFile(mode='w', dir=HOME / 'secrets') as token:
            token.write(grant['token'])
            token.flush()
            observatory(root, 'credential', '--value-file', token.name, ref)
        updated = access(root, row, 'manage', ref)
        state = operation(root, updated, 'config')
        config = state['config']
        if config['instance_id'] != updated['management']['expected_id'] or config['backend']['args'] != [str(HOME / 'bin/agent.py')]:
            raise RuntimeError('Unexpected Instance backend')
        install_backend(root)
        defaults(config)
        result = set_config(root, updated, state, config)
        (backup / 'revision').write_text(str(result['revision']))
        check(root)
    except Exception:
        rollback(root)
        raise


def rollback(root):
    backup = HOME / 'pre-management'
    original = json.loads((backup / 'endpoint.json').read_text())
    row = endpoint(root)
    if row['management']['access'] == 'manage':
        if row['management']['credential_ref'] != (backup / 'reference').read_text():
            raise RuntimeError('Different manager. Inspect before rollback.')
        before = json.loads((backup / 'config.json').read_text())
        current = read('config.json')
        if current['config'] != before['config']:
            expected = json.loads(json.dumps(before['config']))
            defaults(expected)
            if current['config'] != expected:
                raise RuntimeError('Owner changes detected. Review before rollback.')
            set_config(root, row, current, before['config'])
        access(root, row, 'observe', original['management']['credential_ref'])
    restore_backend(backup)
    backup.rename(HOME / ('management-archive-' + uuid.uuid4().hex[:12]))
    verify(root)
    print('Restored original observer and backend. Keep the private backup for audit.')


def refresh(root):
    """Update an already managed backend without rotating credentials or overriding settings."""
    check(root)
    row = endpoint(root)
    state = operation(root, row, 'config')
    if state['config']['backend']['args'] != [str(HOME / 'bin/agent.py')]:
        raise RuntimeError('Unexpected backend')
    backup = HOME / ('pre-refresh-' + uuid.uuid4().hex[:12])
    backup_backend(backup)
    (backup / 'config.json').write_text(json.dumps(state))
    try:
        install_backend(root)
        defaults(state['config'])
        set_config(root, row, state, state['config'])
        check(root)
    except Exception:
        restore_backend(backup)
        raise


def check(root):
    row = endpoint(root)
    verify(root)
    if row['management']['access'] != 'manage':
        raise RuntimeError('Management unavailable')
    state = operation(root, row, 'config')
    if state['config']['instance_id'] != row['management']['expected_id']:
        raise RuntimeError('Unexpected management identity')
    print('Observatory management verified, configuration revision', state['revision'])


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--observatory', required=True, type=Path)
    actions = parser.add_mutually_exclusive_group(required=True)
    for fn in (discover, revert_discovery, upgrade, refresh, check, rollback):
        actions.add_argument('--' + fn.__name__, dest='action', action='store_const', const=fn)
    args = parser.parse_args()
    args.action(args.observatory.resolve())
