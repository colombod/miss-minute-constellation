"""Bind current, operator-enrolled Conversations identities to unique pinned routes."""
import json
import re
from pathlib import Path
from enroll_huddles import request


def connection(home):
    root = home.parents[1]/'agent-conversations'
    site = json.loads((home/'huddle-site.json').read_text())
    namespace, owner = site['namespace'], site['owner']
    origin = (home/'companion-origin').read_text().strip()
    if origin != json.loads((root/'config.json').read_text())['public_url'].rstrip('/'):
        raise ValueError('Conversations host changed')
    def api(peer, path, body=None):
        if not all(re.fullmatch(r'[a-zA-Z0-9_-]{1,64}', n) for n in (namespace, peer)):
            raise ValueError('Invalid enrollment')
        token = (root/'secrets'/namespace/(namespace+'.'+peer)).read_text().strip()
        return request(origin, token, path, body, 'POST' if body else 'GET')
    api.owner, api.namespace = owner, namespace
    return api


def roster(api, targets):
    result = api(api.owner, 'huddles/roster')
    if result['installation']['id'] != api.namespace+'.'+api.owner:
        raise ValueError('Unexpected roster')
    routes = {}
    for row in result['items']:
        peer = row['agent_id']
        if peer == api.owner or not row.get('enabled',True):
            continue
        if row['id'] != api.namespace+'.'+peer or peer in routes:
            raise ValueError('Unverified membership')
        matches = [name for name, (_,title,_) in targets.items() if title == row['label']]
        if len(matches)==1:
            routes[peer] = matches[0]
    if len(set(routes.values())) != len(routes):
        raise ValueError('Ambiguous enrollment')
    return routes
