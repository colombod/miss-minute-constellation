"""Install a separate Linux test Instance alongside a running local Observatory."""
import argparse
import getpass
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import time

from agent import Gateway

LABEL = 'Miss Minute (test)'
UNIT = 'miss-minute-test-instance'
HOME = Path.home() / '.local/share/agent-instance/miss-minute-test'


def run(*cmd):
    return subprocess.run(cmd, check=True, stdout=subprocess.PIPE, text=True, timeout=40).stdout


def write(name, data):
    path = HOME / name
    with path.open('x') as out:
        json.dump(data, out)
    return path


def read(name):
    return json.loads((HOME / name).read_text())


def instance(*args):
    return run(HOME / 'bin/agent-instance', '--home', HOME, *args)


def observatory(root, *args):
    return run(root / 'bin/agent-observatory', '--home', root, *args)


def credential(scope):
    data = json.loads(instance('token', 'create', '--name', 'miss-minute-' + scope, '--scopes', scope))
    if data['scopes'] != [scope]:
        raise RuntimeError('Unexpected scopes')
    path = HOME / 'secrets' / ('observatory.' + ('read' if scope == 'observe' else 'acp'))
    with path.open('x') as out:
        out.write(data['token'])
    return path


def start(standalone=False):
    command = [HOME / 'bin/agent-instance', '--home', HOME, 'serve']
    if standalone:
        # An isolated host or a disposable container may not run user systemd.
        with (HOME / 'startup.log').open('ab') as log:
            child = subprocess.Popen(command, start_new_session=True, stdin=subprocess.DEVNULL,
                                     stdout=log, stderr=subprocess.STDOUT)
    else:
        run('systemd-run', '--user', '--unit=' + UNIT, '-p', 'Restart=on-failure', '-p', 'UMask=0077',
            *command)
    for _ in range(40):
        if standalone and child.poll() is not None:
            raise RuntimeError('Test instance exited during startup. Inspect startup.log')
        check = subprocess.run([HOME / 'bin/agent-instance', '--home', HOME, 'status'],
                               capture_output=True, text=True, timeout=5)
        if check.returncode == 0:
            status = json.loads(check.stdout)
            if status.get('instance_id') != read('config.json')['config']['instance_id']:
                raise RuntimeError('Unexpected running installation')
            return status
        time.sleep(.25)
    raise RuntimeError('Test instance unavailable')


def install(root, binary, token, isolated, standalone=False):
    if HOME.exists() or any(x['label'] == LABEL for x in json.loads(
            observatory(root, 'api', 'GET', 'endpoints'))['endpoints']):
        raise RuntimeError('Existing test installation or registration. Use --verify.')
    if token.is_symlink() or not token.is_file() or stat.S_IMODE(token.stat().st_mode) & 0o077:
        raise RuntimeError('Supply a private regular token file')
    gateway = Gateway(token.read_text().strip())
    if not gateway.profile_only and not isolated:
        raise RuntimeError('Expected a profile grant. A fresh synthetic test pairing requires --isolated.')
    run(binary, 'init', '--home', HOME, '--owner', getpass.getuser(), '--name', LABEL, '--bind', '127.0.0.1')
    (HOME / 'bin').mkdir()
    shutil.copy(binary, HOME / 'bin/agent-instance')
    shutil.copyfile(Path(__file__).with_name('agent.py'), HOME / 'bin/agent.py')
    shutil.copyfile(Path(__file__).with_name('huddles.py'), HOME / 'bin/huddles.py')
    shutil.copyfile(Path(__file__).with_name('connected_tools.py'), HOME / 'bin/connected_tools.py')
    for module in ('peers.py','enroll_huddles.py'):
        shutil.copyfile(Path(__file__).with_name(module),HOME/'bin'/module)
    shutil.copyfile(Path(__file__).with_name('directory.py'), HOME / 'bin/directory.py')
    shutil.copyfile(Path(__file__).with_name('minute_memory.py'), HOME / 'bin/minute_memory.py')
    if shutil.which('uv'):
        run('uv', 'pip', 'install', '--python', sys.executable, '--target', HOME / 'bin/mcp-deps',
            '-r', Path(__file__).with_name('requirements-mcp.txt'))
    else:
        print('Install requirements-mcp.txt into bin/mcp-deps before enabling HTTP MCP.', file=sys.stderr)
    write('observatory.json', {'home': str(root)})
    with (HOME / 'secrets/minute.token').open('x') as out:
        out.write(gateway.token)
    start(standalone)
    state = read('config.json')
    config = state['config']
    workspace = str(HOME / 'workspace')
    config.update(enabled=True, setup_complete=True, purpose='Wearable voice counterpart on Vercel Eve.',
                  backend=dict(command=sys.executable, args=[str(HOME / 'bin/agent.py')], env={}, secret_env={},
                               working_directory=workspace, allowed_working_roots=[workspace]))
    path = write('candidate.json', config)
    instance('config', 'validate', '--file', path)
    instance('config', 'set', '--file', path, '--expected-revision', str(state['revision']))
    reader = credential('observe')
    attach = credential('acp')
    ref = 'miss-minute-test-read'
    observatory(root, 'credential', '--value-file', reader, ref)
    endpoint = read('endpoints.json')
    reg = write('registration.json', dict(label=LABEL, kind='agent',
        management=dict(provider='agent-instance', base_url=endpoint['base_url'], credential_ref=ref,
                        access='observe', expected_id=config['instance_id'], ca_file=endpoint['trust_certificate_file']),
        acp=dict(transport='stdio', command=str(HOME / 'bin/agent-instance'), cwd=workspace, env={}, secret_env={},
                 args=['acp', '--home', str(HOME), '--token-file', str(attach)])))
    write('registered.json', json.loads(observatory(root, 'api', 'POST', 'endpoints', '--body-file', reg)))


def verify(root):
    registered = read('registered.json')
    expected = read('config.json')['config']
    if registered['label'] != LABEL or expected['name'] != LABEL:
        raise RuntimeError('Wrong installation')
    def check(method):
        return json.loads(observatory(root, 'api', 'POST', 'endpoints/' + registered['id'] + '/' + method))
    inspected = check('inspect')
    if inspected.get('health') != 'reachable' or inspected['instance_id'] != expected['instance_id']:
        raise RuntimeError('Installation identity or reachability check failed')
    probe = check('probe')
    backend = probe['_meta']['io.github.bkrabach.agent-instance']['backendAgentInfo']
    if (probe['agentInfo']['title'] != LABEL or backend['name'] != 'miss-minute-eve'
            or probe['agentCapabilities'].get('loadSession') is not True):
        raise RuntimeError('Unexpected ACP backend or capabilities')
    print(LABEL, 'reachable, identity pinned, Eve backend, ACP session loading enabled')


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--observatory', required=True, type=Path)
    parser.add_argument('--binary', type=Path)
    parser.add_argument('--token', type=Path)
    parser.add_argument('--isolated', action='store_true')
    parser.add_argument('--standalone', action='store_true', help='Launch inside a disposable container without systemd')
    action = parser.add_mutually_exclusive_group(required=True)
    for option in ('install', 'verify', 'start'):
        action.add_argument('--' + option, action='store_true')
    args = parser.parse_args()
    root = args.observatory.resolve()
    if args.install:
        if not args.binary or not args.token:
            parser.error('Installation requires both --binary and --token')
        install(root, args.binary.resolve(), args.token, args.isolated, args.standalone)
    if args.start:
        if read('config.json')['config']['name'] != LABEL:
            raise RuntimeError('Unexpected installed identity')
        start(args.standalone)
    verify(root)
