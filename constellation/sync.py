"""Publish an expiring projection to the gateway. Run only on a paired private host."""
import argparse
import http.client
import json
import os
from pathlib import Path
import re
import time

from directory import policy, targets, organization, owner_roles, capabilities, role_card, task_scope
from concurrent.futures import ThreadPoolExecutor


def routing_context(instance, org, routes):
    config = instance['config']
    voice, tasks = capabilities(config)
    templates = {t['id']:t for t in org.get('templates', [])}
    roles = []
    for key,a in owner_roles(org).items():
        if key not in voice | tasks:
            continue
        card = role_card(a)
        card['channel'] = 'voice' if key in voice else 'tasks'
        template = templates.get(a.get('template_id'))
        if template:
            card['template'] = template['instructions']
        roles.append(card)
    names = {pin:name for name,(_,_,pin) in routes.items()}
    published = {r['id'] for r in roles}
    relationships = []
    for rel in org['relationships']:
        name = names.get(rel['peer_agent_id'])
        ids = sorted(set(rel['assignment_ids']) & published)
        if rel['active'] and name and ids:
            relationships.append(dict(peer=name, roles=ids, send=rel['send'], receive=rel['receive'],
                                      details=rel.get('allow_details',False)))
    return dict(config=instance['revision'], revision=org['revision'], roles=roles, relationships=relationships)


def bindings(config, org, routes, enrolled):
    def binding(item):
        name,(home,label,pin)=item
        result = dict(name=name,label=label,pin=pin)
        try:
            scope = task_scope(config,org,home,pin)
        except Exception as error:
            # One sleeping peer must not suppress the other assignments.
            print('Task scope unavailable',name,type(error).__name__)
            return result
        if scope:
            result['task']=scope
            if name in enrolled:
                result['huddle']=enrolled[name]
        return result
    with ThreadPoolExecutor() as pool:
        return list(pool.map(binding, routes.items()))


def sync(home, now):
    token = (home / 'secrets/directory.token').read_text().strip()
    match = re.fullmatch(r'mma1\.directory\.([a-f0-9]{32})\.(\d{10})\.[\w-]{86}', token)
    if not match or int(match[2]) <= now:
        raise ValueError('Missing or expired directory grant')
    instance = json.loads((home / 'config.json').read_text())
    config = instance['config']
    org = organization(home,config['instance_id'])
    snapshot, rows = policy(home,config,org)
    if os.environ.get('MINUTE_ROUTING_INSTRUCTIONS') == '1' and config.get('instructions'):
        snapshot['routing'] = dict(revision=instance['revision'], instructions=config['instructions'])
    if config['backend']['env'].get('MINUTE_ROSTER_VIEW') == 'status':
        from directory import roster
        own = json.loads((home / 'registered.json').read_text())['id']
        peers = roster(rows, own, config['instance_id'])
        snapshot['reachable'] = sum(health == 'reachable' for _, health in peers)
    routes=targets(home,match[1],now,source=(snapshot,rows))
    enrolled={}
    if (home/'huddle-site.json').exists():
        try:
            from peers import roster,connection
            enrolled={name:peer for peer,name in roster(connection(home),routes).items()}
        except Exception:
            print('Huddle roster unavailable')
    snapshot['bindings']=bindings(config,org,routes,enrolled)
    snapshot['organization']=routing_context(instance,org,routes)
    snapshot['at'] = now
    conn = http.client.HTTPSConnection('miss-minute-constellation-agent.vercel.app', timeout=12)
    try:
        conn.request('POST', '/api/directory', json.dumps(snapshot),
                     {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
        response = conn.getresponse()
        if response.status != 204:
            raise RuntimeError(f'Directory update declined ({response.status})')
    finally:
        conn.close()
    print('Published directory', len(snapshot['roster']), 'agents,',
          len(snapshot['incoming']), 'senders,', len(snapshot['outgoing']), 'recipients')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--home', required=True, type=Path)
    sync(parser.parse_args().home, int(time.time()))
