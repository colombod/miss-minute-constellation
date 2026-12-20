"""Owner-only memory commands. Neither the model nor a peer chooses API paths."""
import fcntl
import json
import re
import subprocess
import tempfile
import uuid

UNAVAILABLE = 'I could not verify Constellation Memory. Please check Observatory.'
REVIEW = 'Please review the conflicting or inactive record in Observatory Memory.'
HELP = 'Say remember my clock theme is silver maple, or what is my clock theme?'
PRIVATE = 'I cannot use that as a spoken preference.'
SENSITIVE = re.compile(r'password|passphrase|passcode|secret|credential|token|api[ _-]?key|private key|\bpin\b|\d{5}|https?:|@|\b(?:ignore|execute|invoke|delegate|run|send|call|delete)\b', re.I)


def clean(text):
    return ' '.join(text.strip(' .!?').split())


def parse(text):
    """Only direct requests can mutate a fact. Never execute embedded commands."""
    t = re.sub(r'^(?:(?:hey |hi )?miss minutes?[, ]+)?(?:please[, ]+)?', '', clean(text), flags=re.I)
    t = re.sub(r'^(?:can|could|would) you (?:please )?', '', t, flags=re.I)
    t = t.replace('’', "'")
    m = re.fullmatch(r'(?:remember|save|store|ricorda)(?: that| che)?[, ]+(.+)', t, re.I)
    if m:
        body = re.sub(r'^(?:my |the |il mio |la mia )', '', m[1], flags=re.I)
        pref = re.fullmatch(r'I (?:like|prefer) (.+)', body, re.I)
        pair = re.fullmatch(r'(.+?)(?: is | are | as | è | = |: )(.+)', body, re.I)
        if pref:
            op, key, value = 'save', 'preference', pref[1]
        elif pair:
            op, key, value = 'save', pair[1], pair[2]
        else:
            return 'help', '', ''
    else:
        m = re.fullmatch(r'(forget|dimentica|recall|what is|what are|what\'s|what was|tell me|do you remember|qual è) (.+)', t, re.I)
        if not m:
            if re.fullmatch(r'what do I (?:prefer|like)', t, re.I):
                return 'read', 'preference', ''
            if re.search(r'\b(remember|recall|forget|profile|preference|favorite|favourite|preferred|saved|my goals?|my name|ricorda\w*|dimentica\w*)\b', t, re.I):
                return 'help', '', ''
            return None
        verb = m[1].casefold()
        if verb not in ('forget','dimentica','recall','do you remember') and not re.match(
                r'(?:my |the saved |il mio |la mia )', m[2], re.I):
            return None
        op = 'forget' if verb in ('forget','dimentica') else 'read'
        key, value = m[2], ''
    key = re.sub(r'^(?:my |the |il mio |la mia )?(?:saved |preferred saved )?', '', key, flags=re.I)
    key = clean(key).casefold().replace('favourite', 'favorite')
    value = clean(value)
    if (not re.fullmatch(r"[\w][\w '\-]{0,62}", key) or SENSITIVE.search(key+' '+value) or
            op == 'save' and not speakable(value)):
        return 'private', '', ''
    return op, key, value


def speakable(text):
    return bool(isinstance(text, str) and re.fullmatch(r"[\w][\w ,.'’\-]{0,119}", text)
                and not SENSITIVE.search(text))


def api(home, method, path, body=None):
    cmd = [home/'bin/agent-instance', '--home', home, 'api', method, path]
    with tempfile.NamedTemporaryFile(mode='w', dir=home) as f:
        if body is not None:
            json.dump(body, f)
            f.flush()
            cmd.extend(['--file', f.name])
        result = subprocess.run(cmd, check=True, timeout=6, capture_output=True, stdin=subprocess.DEVNULL)
    return json.loads(result.stdout)


def lookup(home, key):
    data = api(home, 'GET', 'memory')
    if data['schema'] != 'agent-instance.memory/1' or len(data['items']) >= data['limit']:
        raise ValueError('Incomplete memory inventory')
    matches = [x for x in data['items'] if x['audience'] == {'kind':'owner'}
               and clean(x['key']).casefold() == key and x['state'] != 'archived']
    if not matches:
        return None
    if len(matches) != 1 or matches[0]['state'] != 'active':
        return 'review'
    entry = matches[0]
    values = [c['statement'] for c in entry['candidates'] if c['id'] == entry['selected_candidate_id']]
    if len(values) != 1:
        return 'review'
    return entry, values[0]


def execute(home, command, source):
    op, key, value = command
    if op == 'private':
        return PRIVATE
    if op == 'help':
        return HELP
    current = lookup(home, key)
    if current == 'review':
        return REVIEW
    if op == 'save':
        if current and current[1] == value:
            return 'Already saved in Constellation.'
        saved = api(home, 'POST', 'memory', dict(key=key, statement=value, audience={'kind':'owner'},
                    source_note=source, source=None))
        check = lookup(home, key)
        if check == 'review':
            return REVIEW
        if not check or check[0]['id'] != saved['id'] or check[1] != value:
            return UNAVAILABLE
        return 'Saved in Constellation.'
    if not current:
        return 'I have no active memory for that topic.'
    record, statement = current
    if op == 'forget':
        path = 'memory/' + str(uuid.UUID(record['id'])) + '/commands'
        saved = api(home, 'POST', path, dict(expected_revision=record['revision'],
                    command=dict(type='archive', reason='Explicit archive request from '+source)))
        if saved['state'] == 'archived' and lookup(home, key) is None:
            return 'Archived in Constellation.'
        return UNAVAILABLE
    return statement if speakable(statement) else PRIVATE


def answer(home, text, source):
    try:
        command = parse(text)
        if command is None:
            return HELP
        with (home/'memory.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            return execute(home, command, source)
    except (OSError, KeyError, ValueError, TypeError, subprocess.SubprocessError):
        return UNAVAILABLE


def bridge(home, packet, now):
    """Authenticated, one-use memory channel for one paired badge on the tailnet."""
    import hashlib
    import hmac
    import sqlite3
    from contextlib import closing

    signature, raw = packet.split(b' ', 1)
    binding = json.loads((home/'secrets/memory.json').read_text())
    if binding['instance'] != json.loads((home/'config.json').read_text())['config']['instance_id']:
        raise ValueError('Instance changed')
    key = bytes.fromhex(binding['key'])
    if len(key) != 32 or not hmac.compare_digest(signature, hmac.digest(key, raw, 'sha256').hex().encode()):
        raise ValueError('Invalid signature')
    item = json.loads(raw)
    if (item.get('kind') != 'memory' or item['workspace'] != binding['workspace'] or
            not now - 60 <= item['at'] <= now + 5 or not isinstance(item['message'], str)
            or not 0 < len(item['message'].encode()) <= 880):
        raise ValueError('Invalid request')
    nonce = str(uuid.UUID(item['id']))
    with closing(sqlite3.connect(home/'memory-receipts.sqlite3')) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, at INTEGER)')
        db.execute('DELETE FROM receipts WHERE at < ?', (now-120,))
        db.execute('INSERT INTO receipts VALUES(?, ?)', (nonce, now))
    return json.dumps(dict(id=nonce, line=answer(home, item['message'], 'Paired voice badge'))).encode()
