"""Verify native profile, permissions and memory after installing the persona."""
from pathlib import Path
import uuid

from manage import api, set_config, endpoint, operation
from roster import talk

if Path.home() != Path('/tmp/owner'):
    raise RuntimeError('Only for the disposable qualification container')
root = Path.home() / 'obs'
row = endpoint(root)
# Earlier roster tests leave five Talk connections open in this disposable host.
config = operation(root, row, 'config')
config['config']['limits']['max_connections'] = 16
set_config(root, row, config, config['config'])
org = operation(root, row, 'organization')
org['organization']['relationships'] = [dict(id='peer-test', label='Test', peer_agent_id=str(uuid.uuid4()),
    assignment_ids=['minute-voice'], send=False, receive=False, allow_details=False, active=False)]
operation(root, row, 'apply-organization', dict(expected_revision=org['revision'], organization=org['organization']))
entry = operation(root, row, 'remember', dict(key='clock theme', statement='silver maple',
    audience=dict(kind='owner'), source_note='Synthetic owner preference', source=None))
assert entry['state'] == 'active' and entry['audience'] == {'kind':'owner'}
assert 'Outgoing: none. Incoming: none.' in talk(root, row, '/permissions', 'Profile verification')
print('PASS native owner memory, disabled relationship and Talk with persona')
assert talk(root,row,'What is my clock theme?', 'Read native') == 'silver maple'
assert talk(root,row,'Remember my garden color is coral.', 'Write native') == 'Saved in Constellation.'
assert talk(root,row,'What is my garden color?', 'Read from fresh session') == 'coral'
assert talk(root,row,'Forget my garden color.', 'Archive') == 'Archived in Constellation.'
assert 'no active memory' in talk(root,row,'Recall my garden color', 'Read archived')
print('PASS Talk writes, verifies, recalls across sessions and archives native records')

# A competing value requires an explicit decision in native Memory.
from install import HOME
import minute_memory
assert minute_memory.answer(HOME, 'Remember my clock theme is blue', 'Fixture') == minute_memory.REVIEW
assert minute_memory.answer(HOME, 'Recall my clock theme', 'Fixture') == minute_memory.REVIEW
print('PASS native competing facts require review')
