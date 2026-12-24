"""Bind existing Conversations contacts to one private Huddle namespace, without replacing registrations."""
import argparse
import json
import os
from pathlib import Path
import secrets
from urllib.parse import urlsplit
import http.client

def request(origin, token, path, body=None, method='GET'):
    target = urlsplit(origin)
    if target.scheme != 'https' or not target.hostname or target.username or target.path or target.query or target.fragment:
        raise ValueError('Expected a fixed HTTPS origin')
    client = http.client.HTTPSConnection(target.hostname, target.port, timeout=10)
    try:
        client.request(method, '/api/v1/' + path, None if body is None else json.dumps(body),
                       {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
        res = client.getresponse()
        if res.status not in (200, 201, 204):
            raise RuntimeError(f'{method} {path}: {res.status}')
        return json.loads(res.read() or b'{}')
    finally:
        client.close()


def enroll(root, home, namespace, contacts, owner):
    origin = json.loads((root/'config.json').read_text())['public_url'].rstrip('/')
    token = (root/'secrets/control-token').read_text().strip()
    store = root/'secrets'/namespace
    store.mkdir(mode=0o700, exist_ok=True)
    items = request(origin, token, 'huddle-installations')['items']
    for name, (local, label) in contacts.items():
        key = namespace + '.' + name
        wanted = dict(agent_id=name, label=label, connection_id=key, service='constellation',
                      conversation_id=key, namespace=namespace, local_agent_id=local, enabled=True)
        existing = [i for i in items if i['id'] == key or i.get('local_agent_id') == local]
        file = store/key
        if existing:
            if len(existing) != 1 or existing[0]['id'] != key or any(existing[0].get(k) != v for k,v in wanted.items()):
                raise RuntimeError('Existing Huddle binding differs for '+name)
        else:
            if not file.exists():
                with file.open('x') as out:
                    out.write(secrets.token_urlsafe(48))
            request(origin, token, 'huddle-installations/'+key, dict(wanted, token=file.read_text().strip()), 'PUT')
        roster = request(origin, file.read_text().strip(), 'huddles/roster')
        if roster['installation']['id'] != key:
            raise RuntimeError('Registration mismatch')
        print('Verified', key)
    config = home/'huddle-site.json'
    data = dict(namespace=namespace, owner=owner)
    if owner not in contacts or config.exists() and json.loads(config.read_text())!=data:
        raise ValueError('Review the Huddle site binding')
    if not config.exists():
        config.write_text(json.dumps(data))
    path = home/'companion-origin'
    if path.exists():
        if path.read_text().strip() != origin:
            raise RuntimeError('Companion host changed')
    else:
        with path.open('x') as out:
            out.write(origin+'\n')


if __name__ == '__main__':
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('conversations', type=Path)
    parser.add_argument('minute', type=Path)
    parser.add_argument('site', type=Path)
    args = parser.parse_args()
    data=json.loads(args.site.read_text())
    enroll(args.conversations,args.minute,data['namespace'],data['contacts'],data['owner'])
