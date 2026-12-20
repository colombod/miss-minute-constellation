"""Cross-check the published, sanitized run records. No device or network access."""
from datetime import datetime
import hashlib
import json
from pathlib import Path
import tempfile
import wave
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1] / 'results' / 'constellation'
RELEASE = '73f9ef0c224987506a337dbde831597834e4a5a320a639081e4c999f23ad6a77'


def read(name):
    return json.loads((ROOT / (name + '.json')).read_text())


def check_fixture():
    """Rebuild the staging-only source with the two recorded synthetic inputs."""
    inputs = {
        'answer': '222be13c3de1b8e2f96ab69a98881b2fc0ae957957bdc871aa9fc53075320be4',
        'confirm': '6e4a0c91bd1d956f8bbccfbfb5a9db45e94fc0f9fcb3e06357f71f80a4cebb49',
    }
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        target = folder / 'firmware/main'
        target.mkdir(parents=True)
        for file in ('main.cpp', 'network.cpp', 'network.hpp', 'gateway.hpp',
                     'inbox.inc', 'duplex.inc', 'question.h'):
            shutil.copyfile(ROOT.parents[2] / 'firmware/main' / file, target / file)
        paths = []
        for name, digest in inputs.items():
            with wave.open(str(ROOT / f'input-{name}.wav')) as audio:
                assert audio.getparams()[:3] == (1, 2, 24000)
                data = audio.readframes(audio.getnframes())
            assert hashlib.sha256(data).hexdigest() == digest
            paths.append(folder / f'{name}.pcm')
            paths[-1].write_bytes(data)
        subprocess.run([sys.executable, '-B', Path(__file__).with_name('prepare.py'),
                        folder, 'miss-minute-agent-000000000-wintermute-team.vercel.app',
                        *paths], check=True)
        driver = (target / 'duplex.inc').read_text()
        assert 'MMA1 REPLAY' in driver and 'MMA1 WINDOW' not in driver
        assert driver.index('memset(mono,0,sizeof(mono));', driver.index('// Overwrite every sample')) < driver.index('memcpy(mono,spoken[') < driver.index('g->frame(stop,mono,packet)')


def verify_direct():
    folder = ROOT.parent / 'direct'
    records = json.loads((folder / 'receipts.json').read_text())
    replies = records['replies']
    assert len(replies) == 2
    assert len({r['mcp'][0]['keyHash'] for r in replies}) == 2
    assert len({m['sessionHash'] for r in replies for m in r['mcp']}) == 1
    for i, record in enumerate(replies):
        utterance = ('Orange', 'Tell Envy orange')[i]
        assert record['turn'] == {'user': utterance, 'assistant': 'OK, I passed that on to Envy.'}
        offer, result = record['mcp']
        assert offer['keyHash'] == result['keyHash']
        assert offer['method'] == 'minute_speak' and result['method'] == 'minute_status'
        for call in (offer, result):
            assert call['agent'] == 'Envy' and call['kind'] == 'question'
            assert json.loads(call['agentText']) == call['result']
        assert offer['result'] == {'state': 'queued'}
        assert result['result'] == {'state': 'answered', 'answer': utterance.split()[-1]}
        assert record['denied'] == {'Wrath': True, 'Flask': True}
        samples = record['observations']
        states = [s['result']['state'] for s in samples]
        assert list(dict.fromkeys(states)) == ['queued', 'played', 'answered']
        assert states == sorted(states, key=['queued', 'played', 'answered'].index)
        assert samples[-1]['result'] == result['result']
        times = [offer['timestamp_ms']/1000, *(s['at'] for s in samples), result['timestamp_ms']/1000]
        assert times == sorted(times)
        events = [d['event'] for d in record['device']]
        sequence = ['MMA1 HEARD 1 1 1', f'MMA1 START {i+1} 1', f'MMA1 REPLAY {i+1} {i}',
                    'synthetic ' + utterance + '.', 'MMA1 ENDED 1']
        assert [x for x in events if x in sequence] == sequence
        assert sum(x.startswith('synthetic ') for x in events) == 1
        for kind in ('question', 'input', 'receipt'):
            clip = record['audio'][kind]
            with wave.open(str(folder / clip['file'])) as f:
                assert f.getparams()[:3] == (1, 2, 24000)
                digest = hashlib.sha256(f.readframes(f.getnframes())).hexdigest()
            assert digest == clip['pcm_sha256']
            if kind != 'input':
                assert any(x.startswith('speaker ') and x.endswith(digest) for x in events)
    restore = records['restoration']
    assert restore['trial'] == 9 and restore['preflight_bytes'] == 16 * 1024 * 1024
    assert restore['restored_app_sha256'] == RELEASE and restore['protected_ranges_match']
    assert restore['initial_sector_sha256'] == restore['restored_sector_sha256']
    assert restore['volume'] == restore['silent_authenticated_exchanges'] == 100
    assert sum(records['budget']['settled_microdollars']) == 55191
    print('Consistent direct replies, six audio clips, Envy retrievals and ninth restoration.')


def verify():
    if not __debug__:
        raise RuntimeError('Assertions must be enabled')
    check_fixture()
    verify_direct()
    agents = read('agents')
    turns = read('transactions')
    device = read('device')
    stamps = [datetime.fromisoformat(x['utc']) for x in device]
    assert stamps == sorted(stamps)
    obs = agents['registered_test']
    session = agents['replay']['profile']['session_sha256']
    assert all(r['session_sha256'] == session for r in obs.values())
    assert obs['reload']['status'] == 'needs_review'
    assert obs['resumed_read']['status'] == 'idle'
    assert 'silver maple' in obs['save']['messages'][-1]['text'].lower()
    assert obs['resumed_read']['messages'][-1]['text'] == turns['profile']['assistant']
    assert 'silver maple' in turns['profile']['assistant'].lower()
    assert 'silver maple' not in turns['profile']['user'].lower()
    for scope in agents['replay'].values():
        assert scope['foreign_session'] == 'Unknown session' and scope['replayed_chunks'] >= 2

    events = agents['speaker']
    assert len({e['sessionHash'] for e in events}) == 1
    assert any(e['kind'] == 'notice' and e['result']['state'] == 'queued' for e in events)
    answers = [e for e in events if e['result']['state'] == 'answered']
    assert answers
    for result in answers:
        origin, = [e for e in events if e['keyHash'] == result['keyHash'] and e['method'] == 'minute_speak']
        assert result['method'] == 'minute_status' and origin['kind'] == 'question'
        assert result['agent'] == origin['agent'] == 'Envy'
        assert origin['result']['state'] == 'queued'
        assert origin['timestamp_ms'] < result['timestamp_ms']
        assert json.loads(result['agentText']) == result['result']
    answer = next(e['result'] for e in answers if e['result']['answer'] == 'Emerald Green')
    assert json.loads(turns['repeat']['content'][0]['text']) == answer
    assert turns['monitor'][-1]['result'] == answer
    assert all(row['result'] == {'state': 'played'} for row in turns['monitor'][:-1])
    assert turns['reply'][1]['user'].lower().rstrip('.') == 'confirm reply'
    assert 'Emerald Green' in turns['reply'][0]['assistant']
    assert turns['quiet']['muted'] == [204, 'queued'] and turns['quiet']['enabled'][0] == 200
    assert turns['quiet']['after_ack'] == 'played'
    rows = [r['event'] for r in device]
    assert 'MMA1 HEARD 1 1 0' in rows
    assert any(rows[i:i+2] == ['MMA1 HEARD 1 1 1','MMA1 POLL 0 1 1']
               and rows[i+2].startswith('MMA1 START ') and rows[i+2].endswith(' 1')
               and rows[i+3] == 'MMA1 CALL 1' for i in range(len(rows)-3))

    clips = read('audio')
    by_file = {item['file']: item for item in clips}
    required = {'theme.wav','notice.wav','question.wav','reply.wav','wrath.wav',
                'flask-draft.wav','offline-math.wav','flask-reply.wav'}
    assert required <= by_file.keys()
    for name, item in by_file.items():
        assert Path(name).name == name
        with wave.open(str(ROOT / name)) as sound:
            assert (sound.getnchannels(),sound.getframerate(),sound.getsampwidth()) == (1,24000,2)
            assert sound.getnframes() == item['samples'] > 0
            samples = sound.readframes(sound.getnframes())
        assert len(samples) == item['samples'] * 2 and any(samples)
        assert hashlib.sha256(samples).hexdigest() == item['pcm_sha256']
        assert any(r['utc'] == item['usb_read_utc'] and r['event'].endswith(item['pcm_sha256']) for r in device)
    hands = read('hands-free')
    answer, = [e for e in answers if e['keyHash'] == hands['keyHash']]
    assert hands['status'] == answer['result']
    assert hands['status']['answer'].lower().rstrip('.') == 'orange'
    assert hands['denied'] == {'Wrath': True, 'Flask': True}
    assert hands['monitor'][-1]['result'] == hands['status']
    states = [r['result']['state'] for r in hands['monitor']]
    assert 'played' in states and states[-1] == 'answered'
    prompt = hands['readback']['assistant'].lower()
    assert 'reply to envy' in prompt and 'orange' in prompt and 'confirm reply' in prompt
    assert json.loads(hands['repeat']['content'][0]['text']) == hands['status']
    assert hands['input'] == 'scripted PCM on badge'
    end = next(i for i, row in enumerate(rows)
               if row.endswith(by_file['hands-free-answer.wav']['pcm_sha256']))
    start = max(i for i in range(end) if rows[i] == 'MMA1 HEARD 1 1 1')
    call = rows[start:end]
    assert call[1] == 'MMA1 POLL 0 1 1'
    assert call[2].startswith('MMA1 START ') and call[2].endswith(' 1')
    assert call[3] == 'MMA1 CALL 1'
    assert len([r for r in call if r.startswith('MMA1 START')]) == 1
    assert not any(r.startswith(('BOOT ', 'MMA1 WINDOW')) for r in call)
    replay = [i for i, row in enumerate(call) if row.startswith('MMA1 REPLAY ')]
    first, second = replay
    assert call[first].endswith(' 0') and call[second].endswith(' 1')
    assert any(r.startswith('verified readback ') and prompt in r.lower()
               for r in call[first + 1:second])
    assert call[first + 1] == 'synthetic Answer this question, orange.'
    assert call[second + 1] == 'synthetic Confirm reply.'
    assert (stamps[start + second] - stamps[start + 3]).total_seconds() < 30
    assert stamps[start + second].timestamp() < answer['timestamp_ms'] / 1000
    question = by_file['hands-free-question.wav']
    origin, = [e for e in events if e['keyHash'] == hands['keyHash'] and e['method'] == 'minute_speak']
    assert origin['timestamp_ms'] / 1000 < stamps[start].timestamp()
    assert stamps[end] < datetime.fromisoformat(question['usb_read_utc'])
    last_played = datetime.fromisoformat(hands['monitor'][-2]['utc'])
    answered = datetime.fromisoformat(hands['monitor'][-1]['utc'])
    assert stamps[start + second] <= last_played < answered < stamps[end]
    assert all(row['result'] == {'state': 'played'} for row in hands['monitor'][states.index('played'):-1])
    assert 'MMA1 ENDED 1' in call
    budget = read('budget')
    assert 0 < budget['global_remaining_usd'] < budget['global_limit_usd'] == 10
    committed = sum(row['usd'] for group in budget['workspace'].values() for row in group.values())
    assert committed <= budget['global_limit_usd'] - budget['global_remaining_usd']
    assert all(group['pending']['count'] == 0 for group in budget['workspace'].values())

    jobs = read('handoffs')
    assert {job['agent'] for job in jobs} == {'Wrath','Flask'}
    assert len({job['id'] for job in jobs}) == len(jobs)
    for job in jobs:
        snapshots = job['observations']
        assert job['verified_peer'] and snapshots[-1]['phase'] == 'done'
        assert hashlib.sha256(snapshots[-1]['reply'].encode()).hexdigest() == job['reply_sha256']
        queued = [r['utc'] for r in snapshots if r['phase'] == 'queued']
        # A later status recheck can legitimately follow physical playback.
        assert [r['utc'] for r in snapshots] == sorted(r['utc'] for r in snapshots)
        first_done = next(i for i, row in enumerate(snapshots) if row['phase'] == 'done')
        assert queued and queued[-1] < snapshots[first_done]['utc']
        assert all(r['phase'] == 'done' and r['reply'] == snapshots[-1]['reply']
                   for r in snapshots[first_done:])
        if job['agent'] == 'Flask':
            assert queued[0] < by_file['offline-math.wav']['usb_read_utc'] < queued[-1]
            assert snapshots[first_done]['utc'] < by_file['flask-reply.wav']['usb_read_utc']
            boots = [r for r in device if r['event'].startswith('BOOT ')]
            before = max((r for r in boots if r['utc'] < queued[0]),key=lambda r:r['utc'])
            after = min((r for r in boots if r['utc'] > by_file['flask-reply.wav']['usb_read_utc']),key=lambda r:r['utc'])
            assert before['event'] == after['event']

    restorations = read('restoration')
    assert [r['trial'] for r in restorations] == list(range(1, 9))
    for trial in restorations:
        assert trial['preflight_bytes'] == 16 * 1024 * 1024
        assert trial['restored_app_sha256'] == RELEASE and trial['protected_ranges_match']
        assert trial['initial_sector_sha256'] == trial['restored_sector_sha256']
        assert trial['volume'] == 100 and trial['silent_authenticated_exchanges'] == 100
    print(f'Consistent records for {len(clips)} clips, {len(jobs)} handoffs, '
          f'{len(answers)} retrieved answers and {len(restorations)} restorations.')


if __name__ == '__main__':
    verify()
