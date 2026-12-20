import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import directory
import sync


class Inventory(unittest.TestCase):
    def test_inventory(self):
        items = [
            dict(id='self', management={'expected_id':'mine'}),
            dict(id='alias', management={'expected_id':'mine'}),
            dict(id='slack', kind='adapter', label='Slack'),
            dict(id='new', kind='agent', label='New Agent', observation=None, acp={'env':{'SECRET':'ignored'}}),
            dict(id='old', label='A', observation={'health':'unreachable'}),
        ]
        self.assertEqual(directory.roster(items, 'self', 'mine'), [('A','unreachable'), ('New Agent','unchecked')])
        with self.assertRaises(ValueError):
            directory.roster(items, 'self', 'other')

    def test_phrases(self):
        for text in ('/agents', 'Which agents can you see?', 'Who is in my constellation?',
                     'List all Constellation agents.', 'Miss Minute, show me the agents in Observatory',
                     '[Configured agent instance context]\nName: Example\n[/Configured agent instance context]\n/agents'):
            self.assertTrue(directory.inquiry(text), text)
        for text in ('Ask Flask for a list of agents', 'Send it', 'What are agents made of?'):
            self.assertFalse(directory.inquiry(text), text)

    def test_pinned_worker_and_policy(self):
        with TemporaryDirectory() as work:
            home = Path(work)/'minute'
            (home/'secrets').mkdir(parents=True)
            workspace = '1'*32
            (home/'secrets/directory.token').write_text('mma1.directory.'+workspace+'.2000000000.'+'a'*86)
            (home/'registered.json').write_text('{"id":"self"}')
            (home/'observatory.json').write_text('{"home":"/unused"}')
            config = {'instance_id':'mine','backend':{'env':{'MINUTE_RECIPIENTS':'Delta,Nope',
                        'MINUTE_AGENTS':'Bravo,missing','MINUTE_QUIET':'21-08 UTC'}}}
            (home/'config.json').write_text(json.dumps({'config':config}))
            items = [dict(id='self', management={'expected_id':'mine'}),
                     dict(id='b', label='Bravo', kind='agent', management={'expected_id':'second'}, observation={'instance_id':'second'}),
                     dict(id='d', label='Delta',kind='agent',management={'expected_id':'pin'},
                          observation={'instance_id':'pin'})]
            peer = home.parent/'delta'
            peer.mkdir()
            (peer/'config.json').write_text(json.dumps({'config':dict(instance_id='pin',name='Delta Agent',enabled=True)}))
            org = dict(assignments=[dict(id='minute-voice',active=True,audience={'kind':'owner'})],
                       relationships=[dict(peer_agent_id='pin',active=True,send=True,receive=False,assignment_ids=['minute-voice']),
                                      dict(peer_agent_id='second',active=True,send=False,receive=True,assignment_ids=['minute-voice'])])
            with patch('directory.read',return_value=items), patch('directory.organization',return_value=org):
                snapshot, _ = directory.policy(home)
                self.assertEqual(snapshot, dict(roster=['Bravo','Delta'],incoming=['Bravo'],
                                                outgoing=['Delta'],quiet='21-08 UTC'))
                with patch('sync.http.client.HTTPSConnection') as transport:
                    client = transport.return_value
                    client.getresponse.return_value.status = 204
                    sync.sync(home, 1)
                    method, path, body, headers = client.request.call_args.args
                    self.assertEqual((method, path), ('POST', '/api/directory'))
                    self.assertEqual(json.loads(body), dict(snapshot, at=1))
                    self.assertTrue(headers['Authorization'].startswith('Bearer mma1.directory.'))
                    client.close.assert_called_once()
                self.assertEqual(directory.targets(home, workspace, 1)['Delta'][1], 'Delta Agent')
                self.assertEqual(directory.targets(home, '2'*32, 1), {})
                self.assertEqual(directory.targets(home, workspace, 2000000000), {})
                org['assignments'][0]['active'] = False
                self.assertEqual(directory.policy(home)[0]['incoming'], [])
                self.assertEqual(directory.policy(home)[0]['outgoing'], [])
                org['assignments'][0]['active'] = True
                items[-1]['management']['expected_id'] = 'moved'
                self.assertEqual(directory.targets(home, workspace, 1), {})
                items.append(dict(id='alias',label='delta'))
                self.assertEqual(directory.policy(home)[0]['outgoing'], [])
                self.assertIn('More than one',directory.answer(home, 'Can you see Delta?'))
