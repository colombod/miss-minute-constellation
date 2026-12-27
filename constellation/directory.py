"""Read the owner’s local Observatory inventory. Never execute endpoint commands."""
import http.client
import ipaddress
import json
import ssl
from urllib.parse import urlsplit
from pathlib import Path
import re
import subprocess
from typing import NamedTuple
import unicodedata


def bound_inventory(root, config):
    """Read only the enrolled local Observatory. The 0.12 CLI assumes loopback."""
    url = urlsplit(config['public_url'])
    address = ipaddress.ip_address(config['bind'])
    if (config['web_transport'] != 'https' or url.scheme != 'https' or not url.hostname
            or url.username is not None or url.port != config['port']
            or url.path not in ('', '/') or url.query or url.fragment or address.is_unspecified):
        raise ValueError('Unexpected Observatory address')
    # Verify the hostname and system chain, then match the exact local listener
    # and leaf certificate before reading the same credential used by the CLI.
    cert = Path(config['tls_cert']).read_text().partition('-----END CERTIFICATE-----')[0]
    expected = ssl.PEM_cert_to_DER_cert(cert + '-----END CERTIFICATE-----')
    client = http.client.HTTPSConnection(url.hostname, url.port, timeout=8,
                                         context=ssl.create_default_context())
    try:
        client.connect()
        client.auto_open = False
        if (ipaddress.ip_address(client.sock.getpeername()[0]) != address
                or client.sock.getpeercert(binary_form=True) != expected):
            raise ValueError('Observatory listener changed')
        token = (root / 'secrets/control-token').read_text().strip()
        client.request('GET', '/api/v1/endpoints', headers={'Authorization': 'Bearer ' + token})
        response = client.getresponse()
        if response.status != 200:
            raise ValueError('Observatory inventory unavailable')
        return json.load(response)['endpoints']
    except http.client.HTTPException as error:
        raise ValueError('Invalid Observatory response') from error
    finally:
        client.close()


def read(root):
    path = root / 'config.json'
    if path.is_file():
        config = json.loads(path.read_text())
        if config.get('public_url') and config.get('bind') not in ('127.0.0.1', '::1', 'localhost'):
            return bound_inventory(root, config)
    result = subprocess.run([root / 'bin/agent-observatory', '--home', root,
                             'api', 'GET', 'endpoints'], check=True, timeout=8,
                            stdin=subprocess.DEVNULL, capture_output=True)
    return json.loads(result.stdout)['endpoints']


def roster(items, own_id, instance_id):
    """Include disconnected peers. Never mistake adapters or another self binding for peers."""
    if not any(row.get('id') == own_id and
               (row.get('management') or {}).get('expected_id') == instance_id for row in items):
        raise ValueError('Wrong Observatory or registration')
    peers = []
    for row in items:
        if (row.get('kind') or 'agent') != 'agent' or row['id'] == own_id:
            continue
        observed = row.get('observation') or {}
        if instance_id in ((row.get('management') or {}).get('expected_id'), observed.get('instance_id')):
            continue
        label = ' '.join(''.join(c for c in row['label'] if unicodedata.category(c) != 'Cf').split())
        if not label:
            raise ValueError('Missing agent label')
        health = observed.get('health')
        peers.append((label, health if health in ('reachable', 'unreachable') else 'unchecked'))
    return sorted(peers, key=lambda x: x[0].casefold())


def answer(home: Path, targets=()):
    try:
        snapshot, _ = policy(home)
        allowed = snapshot['outgoing']
        if targets:
            return ', '.join(name for name in targets if name in allowed) or 'No verified route.'
        return 'Visible: '+', '.join(snapshot['roster'])+'. Outgoing: '+(', '.join(allowed) or 'none')+'. Incoming: '+(', '.join(snapshot['incoming']) or 'none')
    except (OSError,ValueError,KeyError,subprocess.SubprocessError):
        return 'I cannot verify the Observatory roster right now.'


def organization(home, expected):
    result = subprocess.run([home / 'bin/agent-instance', '--home', home, 'api', 'GET', 'organization'],
                            stdin=subprocess.DEVNULL, capture_output=True, timeout=8, check=True)
    data = json.loads(result.stdout)
    if data['individual']['id'] != expected or data['schema'] != 'agent-instance.organization/1':
        raise ValueError('Unexpected Constellation identity')
    return dict(data['organization'], revision=data['revision'])


class Paired(NamedTuple):
    url: str
    token_file: Path
    certificate: Path
    workspace: str
    title: str
    pin: str


def pairing(home, row):
    """Accept only the standard, locally installed Observatory pairing layout."""
    endpoint = row['id']
    management = row.get('management') or {}
    observed = row.get('observation') or {}
    status = observed.get('status') or {}
    pin = management.get('expected_id')
    if (not re.fullmatch('[0-9a-f-]{36}', endpoint) or not pin or
            management.get('provider') != 'agent-instance' or observed.get('instance_id') != pin
            or status.get('instance_id') != pin
            or status.get('name') != row['label'] or observed.get('health') != 'reachable'):
        return None
    root = Path(json.loads((home / 'observatory.json').read_text())['home'])
    folder = root / 'paired-agents' / endpoint
    token = root / 'secrets' / ('paired-' + endpoint)
    cert = folder / 'tls/cert.pem'
    acp = row.get('acp') or {}
    cwd = acp.get('session_cwd') or ''
    base = management.get('base_url', '')
    url = urlsplit(base)
    if (url.scheme != 'https' or not url.hostname or url.username is not None
            or url.path or url.query or url.fragment or not url.port
            or not (url.hostname.endswith('.ts.net') or
                    (re.fullmatch('[0-9.]+', url.hostname) and
                     ipaddress.ip_address(url.hostname) in ipaddress.ip_network('100.64.0.0/10')))):
        return None
    address = 'wss://' + url.netloc + '/api/v1/acp'
    # Never execute a command supplied by the inventory. Only the enrolled
    # peer's TLS endpoint and paired workspace can be selected.
    if (management.get('ca_file') != str(cert) or management.get('credential_ref') != token.name
            or acp.get('transport') != 'stdio' or acp.get('cwd') != str(folder)
            or acp.get('args') != ['--home', str(folder), 'acp', '--url', address,
                                  '--token-file', str(token)]
            or not cwd.startswith('/') or '..' in Path(cwd).parts
            or not cwd.endswith('/' + endpoint + '/workspace')
            or any(not p.is_file() or p.resolve() != p for p in (cert, token))
            or token.stat().st_mode & 0o077):
        return None
    return Paired(address, token, cert, cwd, row['label'], pin)


def voice_name(label):
    # Keep stable session handles. A collision, even with an unpermitted
    # peer, must never turn a partial name into an authorized destination.
    return label.split(' ', 1)[0]


def capabilities(config):
    # The instance names its voice and work assignments. Missing, malformed
    # or overlapping scopes must not turn a message grant into task access.
    raw = config['backend']['env'].get('MINUTE_ROUTING_ASSIGNMENTS')
    groups = json.loads(raw) if raw else {}
    if (not isinstance(groups, dict) or set(groups) - {'voice','tasks'} or
            any(not isinstance(ids,list) or any(not isinstance(i,str) or not i.strip() for i in ids)
                for ids in groups.values())):
        raise ValueError('Invalid routing assignments')
    voice, tasks = (set(groups.get(key, [])) for key in ('voice','tasks'))
    if voice & tasks:
        raise ValueError('Voice and task assignments must be distinct')
    return voice, tasks


def owner_roles(org):
    return {a['id']:a for a in org['assignments'] if a['active'] and a['audience']['kind']=='owner'}


def related(org, peer, direction):
    return set(owner_roles(org)).intersection(
        key for r in org['relationships'] if r['active'] and r[direction] and r['peer_agent_id']==peer
        for key in r['assignment_ids'])


def role_card(role):
    return {k:role.get(k,'') for k in ('id','name','domain','purpose')}


def task_scope(config, org, home, pin):
    # Resolve both halves from their owning instances. Do not export another
    # agent's instructions, tools, memory or owner configuration.
    voice, tasks = capabilities(config)
    outgoing = related(org, pin, 'send')
    if not (voice & outgoing and tasks & outgoing):
        return None
    if isinstance(home,str):
        target = organization(Path(home), pin)
    else:
        from paired_acp import organization as remote
        target = remote(home)
    incoming = related(target, config['instance_id'], 'receive')
    if not incoming:
        return None
    roles = owner_roles(target)
    return dict(revision=target['revision'], roles=[role_card(roles[k]) for k in sorted(incoming)],
                via=sorted(tasks & outgoing))


def policy(home: Path, config=None, org=None):
    """Only native relationships can authorize a voice exchange. Never use a label as identity."""
    if config is None:
        config = json.loads((home / 'config.json').read_text())['config']
    own = json.loads((home / 'registered.json').read_text())['id']
    root = Path(json.loads((home / 'observatory.json').read_text())['home'])
    items = read(root)
    peers = roster(items, own, config['instance_id'])
    names = [name for name, _ in peers]
    env = config['backend']['env']
    if org is None:
        org = organization(home, config['instance_id'])
    active = set(owner_roles(org)) & capabilities(config)[0]
    by_id = {}
    for item in items:
        pin = (item.get('management') or {}).get('expected_id')
        if (item.get('kind') == 'agent' and pin and pin != config['instance_id'] and
                (item.get('observation') or {}).get('instance_id') == pin):
            by_id.setdefault(pin, []).append(item['label'])

    # Keep the full names for Observatory Talk. The wearable directory uses
    # unique first names, with unchanged pairing and relationship identities.
    short = {}
    for name in names:
        key = voice_name(name)
        if sum(voice_name(other).casefold() == key.casefold() for other in names) != 1:
            continue
        if key != name:
            row = next((item for item in items if item.get('label') == name), None)
            if not row or row.get('kind') != 'agent' or not pairing(home, row):
                continue
        short[name] = key

    def allowed(direction):
        permitted = set()
        for rel in org['relationships']:
            if not (rel['active'] and rel[direction] and active.intersection(rel['assignment_ids'])):
                continue
            labels = by_id.get(rel['peer_agent_id'], [])
            if len(labels) != 1:
                continue
            name = short.get(labels[0])
            if not name or (direction == 'receive' and name != labels[0]):
                continue
            if (re.fullmatch('[A-Za-z][A-Za-z0-9_]{0,47}', name)
                    and name.casefold() not in ('rath', 'me', 'profile', 'directory')):
                permitted.add(name)
        return sorted(permitted)
    snapshot = dict(roster=[short.get(n, n) for n in names], incoming=allowed('receive'),
                    outgoing=allowed('send'), quiet=env.get('MINUTE_QUIET', ''))
    return snapshot, items


def targets(home: Path, workspace, now, *, source=None):
    """Match the authorized peer to its pinned local installation or paired endpoint."""
    token = (home / 'secrets/directory.token').read_text().strip()
    match = re.fullmatch(r'mma1\.directory\.([a-f0-9]{32})\.(\d{10})\.[\w-]{86}', token)
    if not match or match[1] != workspace or int(match[2]) <= now:
        return {}
    snapshot, items = source if source is not None else policy(home)
    bindings = {}
    for label in snapshot['outgoing']:
        rows = [r for r in items if r.get('kind') == 'agent' and voice_name(r['label']) == label]
        if len(rows) != 1:
            continue
        row = rows[0]
        pin = (row.get('management') or {}).get('expected_id')
        if not pin or pin != (row.get('observation') or {}).get('instance_id'):
            continue
        if row['label'] != label or ((row.get('management') or {}).get('credential_ref') or '').startswith('paired-'):
            remote = pairing(home, row)
            if remote:
                bindings[label] = (remote, remote.title, pin)
            continue
        peer = home.parent / label.lower()
        if peer.is_symlink() or not (peer / 'config.json').is_file():
            continue
        config = json.loads((peer / 'config.json').read_text())['config']
        if config['instance_id'] == pin and config['enabled'] and config['name']:
            bindings[label] = (str(peer), config['name'], pin)
    return bindings
