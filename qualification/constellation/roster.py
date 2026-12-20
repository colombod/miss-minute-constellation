"""Exercise the same session and management operations used by Observatory's UI."""
from pathlib import Path
import sys
import time
import uuid

from manage import api, endpoint, operation, set_config


def talk(root, row, text, title):
    session = api(root, 'POST', 'sessions', dict(endpoint_id=row['id'], title=title))
    path = 'sessions/' + session['id']
    api(root, 'POST', path + '/prompt', dict(text=text, request_id=str(uuid.uuid4())))
    for _ in range(50):
        current = api(root, 'GET', path)
        if current['status'] in ('failed','needs_review'):
            raise RuntimeError('Observatory conversation failed')
        if current['status'] == 'idle' and len(current.get('messages', [])) >= 2:
            return current['messages'][-1]['text']
        time.sleep(.25)
    raise RuntimeError('No verified response')


if __name__ == '__main__':
    root = Path(sys.argv[1])
    if root.resolve() != Path('/tmp/owner/obs') or Path.home() != Path('/tmp/owner'):
        raise RuntimeError('Run only in the disposable qualification container')
    row = endpoint(root)
    assert talk(root, row, '/agents', 'Empty inventory') == 'Observatory has no other registered agents.'
    for label, kind in [('Delta', 'agent'), ('Bravo', 'agent'), ('Slack', 'adapter')]:
        api(root, 'POST', 'endpoints', dict(label=label, kind=kind, ui_url='https://example.invalid'))
    assert talk(root, row, 'Which agents can you see?', 'Inventory') == 'I see 2 other agents in Observatory: Bravo, Delta.'
    assert 'I see Bravo' in talk(root, row, 'Can you see Bravo?', 'Lookup')
    assert 'Outgoing: none. Incoming: none.' in talk(root, row, '/permissions', 'Policy')
    state = operation(root, row, 'config')
    state['config']['backend']['env']['MINUTE_ROSTER_VIEW'] = 'status'
    state = set_config(root, row, state, state['config'])
    result = talk(root, row, 'List all Constellation agents', 'Status')
    assert 'Bravo (unchecked), Delta (unchecked)' in result and 'Slack' not in result, result
    state['config']['backend']['env']['MINUTE_ROSTER_VIEW'] = 'names'
    set_config(root, row, state, state['config'])
    print('PASS Observatory Talk, live discovery, adapter exclusion, configuration change and readback')
