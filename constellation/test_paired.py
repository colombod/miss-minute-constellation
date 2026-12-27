import json
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch

import directory


class PairedPolicy(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        root = Path(scratch.name).resolve()
        home = self.home = root / 'minute'
        home.mkdir()
        (home / 'secrets').mkdir()
        self.workspace = 'a' * 32
        (home / 'secrets/directory.token').write_text(
            'mma1.directory.' + self.workspace + '.2100000000.' + 'x'*86)
        (home / 'observatory.json').write_text(json.dumps(dict(home=str(root))))
        (home / 'registered.json').write_text('{"id":"own"}')
        (home / 'config.json').write_text(json.dumps(dict(config=dict(
            instance_id='self', backend=dict(env={'MINUTE_ROUTING_ASSIGNMENTS':'{"voice":["minute-voice"]}'})))))
        endpoint = '11111111-1111-4111-8111-111111111111'
        pin = '22222222-2222-4222-8222-222222222222'
        folder = root/'paired-agents'/endpoint
        cert = folder/'tls/cert.pem'
        token = root/'secrets'/('paired-'+endpoint)
        for path in (token, cert):
            path.parent.mkdir(parents=True)
            path.write_text('test')
            path.chmod(0o600)
        label = 'Olivier Mira Armstrong'
        host = '100.80.1.2:6000'
        acp = dict(transport='stdio', cwd=str(folder), session_cwd='/agents/'+endpoint+'/workspace',
                   args=['--home', str(folder), 'acp', '--url', 'wss://'+host+'/api/v1/acp',
                         '--token-file', str(token)])
        self.row = dict(id=endpoint, label=label, kind='agent', acp=acp,
                        management=dict(provider='agent-instance', expected_id=pin, ca_file=str(cert),
                                        base_url='https://'+host, credential_ref=token.name),
                        observation=dict(instance_id=pin, health='reachable',
                                         status=dict(instance_id=pin, name=label)))
        self.rows = [dict(id='own', management=dict(expected_id='self')), self.row]
        self.rel = dict(assignment_ids=['minute-voice'], active=True, send=True, receive=False,
                        peer_agent_id=pin)
        org = dict(assignments=[dict(id='minute-voice', active=True, audience=dict(kind='owner'))],
                   relationships=[self.rel])
        for p in (patch('directory.organization', return_value=org),
                  patch('directory.read', return_value=self.rows)):
            p.start()
            self.addCleanup(p.stop)

    def targets(self):
        return directory.targets(self.home, self.workspace, time.time())

    def test_unique_alias_and_authorization(self):
        peer, title, pin = self.targets()['Olivier']
        self.assertEqual((title, pin), (self.row['label'], self.rel['peer_agent_id']))
        self.assertEqual(peer.workspace, self.row['acp']['session_cwd'])
        self.assertEqual(directory.policy(self.home)[0]['incoming'], [])
        self.rel['assignment_ids'] = ['operational-coordination']
        self.assertEqual(self.targets(), {})
        self.rel['assignment_ids'] = ['minute-voice']
        self.rows.append(dict(label='olivier', kind='agent', id='different'))
        self.assertEqual(self.targets(), {})

    def test_reject_substitutions(self):
        for record, key, bad in [
            (self.row['observation'], 'instance_id', 'changed'),
            (self.row['management'], 'ca_file', '/other'),
            (self.row['acp'], 'session_cwd', '/other'),
            (self.row['acp'], 'args', ['--url', 'wss://other.invalid']),
            (self.row['management'], 'base_url', 'https://example.com')]:
            with self.subTest(key=key), patch.dict(record, {key: bad}):
                self.assertEqual(self.targets(), {})
