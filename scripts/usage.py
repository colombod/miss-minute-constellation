"""Read the paired workspace's usage. Never print or forward bearer credentials."""
import argparse
import http.client
import json
from pathlib import Path


def fetch(token):
    c = http.client.HTTPSConnection('miss-minute-constellation-agent.vercel.app', timeout=20)
    try:
        c.request('GET', '/api/usage', headers={'Authorization': 'Bearer '+token})
        r = c.getresponse()
        if r.status != 200:
            raise SystemExit(f'Usage unavailable (HTTP {r.status})')
        return json.load(r)['budget']
    finally:
        c.close()


def describe(budget):
    print(f"Gateway allowance left ${budget['remainingUSD']:.6f} of ${budget['limitUSD']:.2f} including holds")
    print("Paired workspace estimates (USD)")
    for name, value in sorted(budget['estimatedUSD'].items()):
        if not name.startswith('session/'):
            print(f'  {name} {value:.6f}')
    for entry in budget['entries']:
        if entry.get('status')=='held' or 'charge' not in entry or any(x.get('final') is False for x in entry.get('lines', [])):
            print('  conservative hold', entry['id'], entry['feature'], entry.get('charge',entry['reserved'])/1e6)
    print("Use --json for individual sessions and provider units. Account credit is separate.")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--json', action='store_true')
    parser.add_argument('--token-file', type=Path, default=Path('.private/badge.token'))
    args = parser.parse_args()
    budget = fetch(args.token_file.read_text().strip())
    if args.json:
        print(json.dumps(budget, indent=2))
    else:
        describe(budget)
