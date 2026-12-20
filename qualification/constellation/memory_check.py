"""Verify native profile, permissions and memory after installing the persona."""
from pathlib import Path
import uuid

from manage import endpoint, operation
from roster import talk

if Path.home() != Path('/tmp/owner'):
    raise RuntimeError('Only for the disposable qualification container')
root = Path.home() / 'obs'
row = endpoint(root)
org = operation(root, row, 'organization')
org['organization']['relationships'] = [dict(id='peer-test', label='Test', peer_agent_id=str(uuid.uuid4()),
    assignment_ids=['minute-voice'], send=False, receive=False, allow_details=False, active=False)]
operation(root, row, 'apply-organization', dict(expected_revision=org['revision'], organization=org['organization']))
entry = operation(root, row, 'remember', dict(key='clock theme', statement='silver maple',
    audience=dict(kind='owner'), source_note='Synthetic owner preference', source=None))
assert entry['state'] == 'active' and entry['audience'] == {'kind':'owner'}
assert 'Outgoing: none. Incoming: none.' in talk(root, row, '/permissions', 'Profile verification')
print('PASS native owner memory, disabled relationship and Talk with persona')
