import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import directory
import sync


class Inventory(unittest.TestCase):
    def test_private_https_observatory(self):
        with TemporaryDirectory() as work, patch('directory.http.client.HTTPSConnection') as transport:
            root = Path(work)
            (root/'secrets').mkdir()
            (root/'secrets/control-token').write_text('test')
            cert = root/'cert.pem'
            cert.write_text('-----BEGIN CERTIFICATE-----\nYQ==\n-----END CERTIFICATE-----\n')
            config = dict(public_url='https://local.example:18778', port=18778,
                          web_transport='https', bind='100.64.0.2', tls_cert=str(cert))
            (root/'config.json').write_text(json.dumps(config))
            client = transport.return_value
            client.sock.getpeername.return_value = ('100.64.0.3', 18778)
            client.sock.getpeercert.return_value = b'a'
            with self.assertRaises(ValueError):
                directory.read(root)
            client.sock.getpeername.return_value = ('100.64.0.2', 18778)
            client.sock.getpeercert.return_value = b'b'
            with self.assertRaises(ValueError):
                directory.read(root)
            client.request.assert_not_called()
            client.sock.getpeercert.return_value = b'a'
            response = client.getresponse.return_value
            response.status = 200
            response.read.return_value = b'{"endpoints":[{"id":"self"}]}'
            self.assertEqual(directory.read(root), [{'id':'self'}])
            client.request.assert_called_once_with('GET', '/api/v1/endpoints',
                                                   headers={'Authorization':'Bearer test'})
            response.status = 302
            with self.assertRaises(ValueError):
                directory.read(root)
            self.assertEqual(client.request.call_count, 2)
            self.assertEqual(client.close.call_count, 4)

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

    def test_pinned_worker_and_policy(self):
        with TemporaryDirectory() as work:
            home = Path(work)/'minute'
            (home/'secrets').mkdir(parents=True)
            workspace = '1'*32
            (home/'secrets/directory.token').write_text('mma1.directory.'+workspace+'.2000000000.'+'a'*86)
            (home/'registered.json').write_text('{"id":"self"}')
            (home/'observatory.json').write_text('{"home":"/unused"}')
            config = {'instance_id':'mine','backend':{'env':{'MINUTE_ROUTING_ASSIGNMENTS':'{"voice":["minute-voice"]}', 'MINUTE_RECIPIENTS':'Delta,Nope',
                        'MINUTE_AGENTS':'Bravo,missing','MINUTE_QUIET':'21-08 UTC'}}}
            (home/'config.json').write_text(json.dumps({'config':config,'revision':2}))
            items = [dict(id='self', management={'expected_id':'mine'}),
                     dict(id='b', label='Bravo', kind='agent', management={'expected_id':'second'}, observation={'instance_id':'second'}),
                     dict(id='d', label='Delta',kind='agent',management={'expected_id':'pin'},
                          observation={'instance_id':'pin'})]
            peer = home.parent/'delta'
            peer.mkdir()
            (peer/'config.json').write_text(json.dumps({'config':dict(instance_id='pin',name='Delta Agent',enabled=True)}))
            org = dict(revision=7,assignments=[dict(id='minute-voice',active=True,audience={'kind':'owner'})],
                       relationships=[dict(peer_agent_id='pin',active=True,send=True,receive=False,assignment_ids=['minute-voice']),
                                      dict(peer_agent_id='second',active=True,send=False,receive=True,assignment_ids=['minute-voice'])])
            with patch('directory.read',return_value=items), patch('directory.organization',return_value=org), patch('sync.organization',return_value=org):
                snapshot, _ = directory.policy(home)
                self.assertEqual(snapshot, dict(roster=['Bravo','Delta'],incoming=['Bravo'],
                                                outgoing=['Delta'],quiet='21-08 UTC'))
                with patch('sync.http.client.HTTPSConnection') as transport:
                    client = transport.return_value
                    client.getresponse.return_value.status = 204
                    sync.sync(home, 1)
                    method, path, body, headers = client.request.call_args.args
                    self.assertEqual((method, path), ('POST', '/api/directory'))
                    payload=json.loads(body)
                    self.assertEqual(payload.pop('organization')['revision'],7)
                    self.assertEqual(payload, dict(snapshot, at=1, bindings=[dict(name='Delta',label='Delta Agent',pin=directory.targets(home,workspace,1)['Delta'][2])]))
                    self.assertTrue(headers['Authorization'].startswith('Bearer mma1.directory.'))
                    instructions='Role guidance. '*130
                    config['instructions']=instructions
                    (home/'config.json').write_text(json.dumps({'config':config,'revision':3}))
                    with patch.dict('os.environ',MINUTE_ROUTING_INSTRUCTIONS='1'):
                        sync.sync(home, 2)
                    payload=json.loads(transport.return_value.request.call_args.args[2])
                    self.assertEqual(payload['routing'],dict(revision=3,instructions=instructions))
                    self.assertNotIn('backend',payload)
                    self.assertEqual(client.close.call_count,2)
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
                self.assertIn('No verified route',directory.answer(home,['Delta']))

class DynamicRoles(unittest.TestCase):
    def test_runtime_groups_peer_grant_and_summary(self):
        def role(key):
            return dict(id=key,name=key,active=True,audience={'kind':'owner'},purpose='Check station reports',domain='Coast')
        def grant(peer,key):
            return dict(active=True,peer_agent_id=peer,send=True,receive=True,assignment_ids=[key])
        config=dict(instance_id='self',backend=dict(env={'MINUTE_ROUTING_ASSIGNMENTS':'{"voice":["dial"],"tasks":["desk"]}'}))
        own=dict(assignments=[role('dial'),role('desk')],revision=3,
                 relationships=[grant('peer','desk'),grant('peer','dial')])
        peer=dict(assignments=[role('coast')],revision=4,relationships=[grant('self','coast')])
        peer['assignments'][0]['instructions']='not for export'
        routes={'North':('/peer','North','peer')}
        with patch('directory.organization',return_value=peer):
            def read():
                return sync.bindings(config,own,routes,{'North':'north'})[0]
            self.assertEqual(read()['task']['via'],['desk'])
            self.assertEqual(read()['task']['roles'][0]['id'],'coast')
            self.assertNotIn('not for export',json.dumps(read()))
            self.assertEqual(read()['huddle'],'north')
            peer['relationships'][0]['receive']=False
            self.assertNotIn('task',read())
            self.assertNotIn('huddle',read())
            peer['relationships'][0]['receive']=True
            own['assignments'][1]['audience']['kind']='shared'
            self.assertNotIn('task',read())
            own['assignments'][1]['audience']['kind']='owner'
            own['relationships'][0]['send']=False
            self.assertNotIn('task',read())
            config['backend']['env'].clear()
            self.assertNotIn('task',read())

    def test_malformed_scope_does_not_expand_permissions(self):
        for raw in ['{"voice":["a"],"tasks":["a"]}','{"voice":"a"}','{"other":["a"]}']:
            with self.assertRaises(ValueError):
                directory.capabilities({'backend':{'env':{'MINUTE_ROUTING_ASSIGNMENTS':raw}}})
