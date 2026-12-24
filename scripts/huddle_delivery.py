"""Deliver a verified, targeted Miss Minute post to existing coordination sessions."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
import hashlib
import re
import os
from pathlib import Path
import sqlite3
import sys
import uuid

import wrath

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'constellation'))
from enroll_huddles import request

# Instance gives ACP a private HOME. Use the installed worker's siblings.
SHARE = Path(__file__).resolve().parents[2]
ROOT = SHARE/'agent-conversations'
NAMESPACE = 'minute-coordination'
PEERS = {'roy': 'Roy', 'hawkeye': 'Hawkeye'}


def deliver(room, message, peer, api, ask, ledger):
    path = 'huddles/' + str(uuid.UUID(room))
    post = str(uuid.UUID(message))
    result_id = str(uuid.uuid5(uuid.UUID(post), peer))
    def source():
        after = 0
        for _ in range(10):
            page = api(peer, path + '/messages?after=' + str(after) + '&limit=100')
            if page['state'] != 'open':
                raise ValueError('Closed room')
            for item in page['items']:
                if item['id'] == post:
                    if (item['agent_id'] != 'minute' or peer not in item['target_agent_ids']
                            or item['kind'] != 'message' or item['status'] != 'complete'):
                        raise ValueError('Not addressed')
                    return item['text']
            if not page['has_more']:
                break
            after = page['next_cursor']
        raise ValueError('Unknown source')
    text = source()
    with closing(sqlite3.connect(ledger, timeout=10)) as db:
        db.execute('CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY, state TEXT NOT NULL)')
        with db:
            inserted = db.execute("INSERT OR IGNORE INTO deliveries VALUES(?, 'pending')", (result_id,))
        if not inserted.rowcount:
            return
        reply = ask(peer, text)
        if not reply or source() != text:
            raise ValueError('Unverified reply')
        try:
            receipt = api(peer, path+'/posts', dict(request_id=result_id, text=reply,
                          target_agent_ids=['minute'], kind='message'))
        except Exception:
            receipt = api(peer, path+'/posts/'+result_id)
        if (receipt.get('status') != 'saved' or receipt.get('agent_id') != peer or
                receipt.get('room_id') != room or receipt.get('request_id') != result_id):
            raise ValueError('Unverified receipt')
        if receipt.get('text_sha256') != hashlib.sha256(reply.encode()).hexdigest():
            raise ValueError('Peer reply differs from receipt')
        with db:
            db.execute("UPDATE deliveries SET state='saved' WHERE id=?", (result_id,))
        return reply


def ask(peer, text):
    return wrath.dispatch(text, PEERS[peer], huddle=True)


def connection(home):
    origin = (home/'companion-origin').read_text().strip()
    if origin != json.loads((ROOT/'config.json').read_text())['public_url'].rstrip('/'):
        raise ValueError('Conversations host changed')
    def api(peer, path, body=None):
        token = (ROOT/'secrets'/NAMESPACE/(NAMESPACE+'.'+peer)).read_text().strip()
        return request(origin, token, path, body, 'POST' if body else 'GET')
    return api


def main(room, message):
    os.umask(0o077)
    home = SHARE/'agent-instance/miss-minute-test'
    os.environ['MINUTE_MANAGED_INSTANCE'] = str(home)
    api = connection(home)
    def run(peer):
        return deliver(room, message, peer, api, ask, wrath.ROOT/'huddle-receipts.sqlite3')
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {peer: pool.submit(run, peer) for peer in PEERS if peer in sys.argv[3:]}
        replies = {}
        for peer, future in futures.items():
            try:
                replies[peer] = future.result()
            except Exception as exc:
                print(peer, type(exc).__name__, file=sys.stderr)
        print(json.dumps(replies))


BADGE = re.compile(r'^(?:mustang[,:. ]+)?(?:to )?(?:start (?:a |the )?)?huddle (?:with (?P<other>.+?) )?(?:about|on) (?P<topic>.+)$', re.I | re.S)


def badge(job):
    peer = job['recipient'].lower()
    if peer not in PEERS:
        raise ValueError('No enrolled Huddle connection')
    other = BADGE.fullmatch(job['message'])['other']
    peers = [peer]
    if other:
        aliases = {'roy': 'roy', 'roy mustang': 'roy', 'hawkeye': 'hawkeye', 'hawk eye': 'hawkeye'}
        second = aliases.get(' '.join(other.lower().split()))
        if not second or second == peer:
            raise ValueError('Specify distinct enrolled Huddle peers')
        peers.append(second)
    targets = wrath.managed_targets()
    for name in peers:
        home, _, pin = targets[PEERS[name]]
        if not wrath.task_allowed(home, pin):
            raise PermissionError('Coordination unavailable')
    api = connection(Path(os.environ['MINUTE_MANAGED_INSTANCE']))
    return badge_room(job, peers, api, wrath.ROOT/'huddle-receipts.sqlite3')


def badge_room(job, peers, api, ledger):
    # The mailbox verified job ID, body digest and recipient before this entry.
    # This source is the signed gateway dispatch, not a claimed voice identity.
    key = uuid.UUID(job['id'])
    topic = BADGE.fullmatch(job['message'])['topic'].strip()
    installation = NAMESPACE+'.minute'
    revision = hashlib.sha256(job['message'].encode()).hexdigest()
    origin = dict(kind='external', service='constellation', connection_id=installation,
                  conversation_id=installation, request_id=str(key), source_id=str(key),
                  source_revision=revision, occurred_at=int(job['at'])*1000,
                  actor=dict(kind='human', id='paired-badge-holder'))
    with closing(sqlite3.connect(ledger)) as db:
        db.execute('CREATE TABLE IF NOT EXISTS badge_sources(id TEXT PRIMARY KEY, digest TEXT, recipient TEXT, at INTEGER)')
        with db:
            db.execute('INSERT INTO badge_sources VALUES(?,?,?,?)', (str(key), revision, ','.join(peers), job['at']))
    def write(path, body):
        try:
            return api('minute', path, body)
        except Exception:
            return api('minute', path+'/'+body['request_id'])
    room = write('huddles/ensure', dict(request_id=str(key), title='Badge coordination', purpose=topic,
                 origin=origin, peer_installation_ids=[NAMESPACE+'.'+peer for peer in peers]))
    if room.get('origin') != origin or room.get('membership') != 'active':
        raise ValueError('Unverified Huddle binding')
    path = 'huddles/'+str(uuid.UUID(room['id']))+'/posts'
    def post(role, text, **extra):
        ident = str(uuid.uuid5(key, role))
        receipt = write(path, dict(request_id=ident, kind=role, text=text, **extra))
        if (receipt.get('request_id') != ident or receipt.get('origin') != origin or
                receipt.get('room_id') != room['id'] or receipt.get('agent_id') != 'minute' or
                receipt.get('status') != 'saved' or receipt.get('text_sha256') != hashlib.sha256(text.encode()).hexdigest()):
            raise ValueError('Unverified Huddle receipt')
        return receipt
    saved = post('message', topic, target_agent_ids=peers)
    with ThreadPoolExecutor(max_workers=len(peers)) as pool:
        tasks = [pool.submit(deliver, room['id'], saved['message_id'], peer, api, ask, ledger)
                 for peer in peers]
        replies = [task.result() for task in tasks]
    if not all(replies):
        raise ValueError('Missing peer result')
    reply = replies[0] if len(peers) == 1 else ' '.join(
        f'{PEERS[name]} said, “{text}”' for name, text in zip(peers, replies))
    if len(reply.encode('utf-16-le')) > 640:
        raise ValueError('Reply exceeds gateway limit')
    result = post('outcome', reply, target_agent_ids=[], outcome=dict(kind='result', evidence=[]))
    if result.get('return') != {'state':'available','delivery':'domain_owned'}:
        raise ValueError('Unexpected outcome destination')
    return reply


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
