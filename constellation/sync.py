"""Publish an expiring projection to the gateway. Run only on a paired private host."""
import argparse
import http.client
import json
from pathlib import Path
import re
import time

from directory import policy, targets


def sync(home, now):
    token = (home / 'secrets/directory.token').read_text().strip()
    match = re.fullmatch(r'mma1\.directory\.([a-f0-9]{32})\.(\d{10})\.[\w-]{86}', token)
    if not match or int(match[2]) <= now:
        raise ValueError('Missing or expired directory grant')
    snapshot, rows = policy(home)
    config = json.loads((home / 'config.json').read_text())['config']
    if config['backend']['env'].get('MINUTE_ROSTER_VIEW') == 'status':
        from directory import roster
        own = json.loads((home / 'registered.json').read_text())['id']
        peers = roster(rows, own, config['instance_id'])
        snapshot['reachable'] = sum(health == 'reachable' for _, health in peers)
    routes=targets(home,match[1],now)
    enrolled={}
    if (home/'huddle-site.json').exists():
        try:
            from peers import roster,connection
            enrolled={name:peer for peer,name in roster(connection(home),routes).items()}
        except Exception:
            print('Huddle roster unavailable')
    snapshot['bindings']=[dict(name=name,label=label,pin=pin,**({'huddle':enrolled[name]} if name in enrolled else {}))
                          for name,(_,label,pin) in routes.items() if name in snapshot['outgoing']]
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
