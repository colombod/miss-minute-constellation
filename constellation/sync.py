"""Publish an expiring projection to the gateway. Run only on a paired private host."""
import argparse
import http.client
import json
from pathlib import Path
import re
import time

from directory import policy


def sync(home, now):
    token = (home / 'secrets/directory.token').read_text().strip()
    match = re.fullmatch(r'mma1\.directory\.([a-f0-9]{32})\.(\d{10})\.[\w-]{86}', token)
    if not match or int(match[2]) <= now:
        raise ValueError('Missing or expired directory grant')
    snapshot, _ = policy(home)
    snapshot['at'] = now
    conn = http.client.HTTPSConnection('miss-minute-agent.vercel.app', timeout=12)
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
