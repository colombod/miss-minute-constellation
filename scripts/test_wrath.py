"""Simulated ACP exchange, without a network or an actual instance."""
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import wrath

def exchange(title='Wrath', stop='end_turn'):
    def update(session,text):
        return {'method':'session/update','params':{'sessionId':session,'update':{
            'sessionUpdate':'agent_message_chunk','content':{'type':'text','text':text}}}}
    lines=[{'id':1,'result':{'agentInfo':{'title':title}}},
           update('s1','Previous answer'),
           {'id':2,'result':{'sessionId':'s1'}},
           {'id':81,'method':'session/request_permission','params':{}},
           update('other','Wrong session'),
           update('s1','Clock '),update('s1','ready.'),
           {'id':3,'result':{'stopReason':stop}}]
    return SimpleNamespace(stdin=io.StringIO(),stdout=map(json.dumps,lines))

class Tests(unittest.TestCase):
    def test_complete_readback_and_gateway_limit(self):
        answer='The lighthouse is ready. '*28+'Final check passed.'
        self.assertEqual(wrath.spoken_result(answer),answer)
        for line in ('report '*250, '灯'*2000, '🟢'*610):
            clipped=wrath.spoken_result(line)
            self.assertTrue(clipped.endswith('The reply was shortened.'))
            self.assertLessEqual(len(clipped.encode('utf-16-le')),2400)
            payload=dict(op='finish',id='0'*36,reply=clipped)
            self.assertLess(len(json.dumps(payload,ensure_ascii=False).encode()),4096)

    def test_resume_and_reject_tool(self):
        with TemporaryDirectory() as root:
            binding=Path(root)/'session'
            for method in ['session/new','session/load']:
                p=exchange()
                self.assertEqual(wrath.run_agent(p,'hello',binding,'Wrath','/peer'),'Clock ready.')
                frames=list(map(json.loads,p.stdin.getvalue().splitlines()))
                self.assertEqual(frames[1]['method'],method)
                self.assertEqual(frames[2]['params']['sessionId'],'s1')
                self.assertEqual(frames[3]['result']['outcome']['outcome'],'cancelled')
                if method=='session/load':self.assertEqual(frames[1]['params']['sessionId'],'s1')
    def test_wrong_instance(self):
        p=exchange(title='Other')
        with TemporaryDirectory() as root, self.assertRaises(RuntimeError):
            wrath.run_agent(p,'hello',Path(root)/'session','Wrath','/peer')
        self.assertNotIn('session/prompt',p.stdin.getvalue())
    def test_unverified_terminal(self):
        with TemporaryDirectory() as root, self.assertRaises(RuntimeError):
            wrath.run_agent(exchange(stop='cancelled'),'hello',Path(root)/'session','Wrath','/peer')

    def test_pinned_peer(self):
        peer=dict(HostName=wrath.SERVER,ID='unit',DNSName='amplifier-srv-01.test.ts.net.',
                  TailscaleIPs=['100.83.2.1','fd7a:115c:a1e0::1'],Online=True)
        status={'Peer':{'p':peer}}
        with self.assertRaises(RuntimeError):wrath.peer_address(status)
        with patch.object(wrath,'PEER_SHA256',wrath.hashlib.sha256(b'unit').hexdigest()):
            self.assertEqual(wrath.peer_address(status),('100.83.2.1','amplifier-srv-01.test.ts.net'))
            for change in (dict(Online=False),dict(TailscaleIPs=['192.168.1.1']),dict(DNSName='untrusted')):
                with self.assertRaises(RuntimeError):wrath.peer_address({'Peer':{'p':dict(peer,**change)}})

    def test_private_envelope_is_stdin_only(self):
        job=dict(id='proof',message='arbitrary user text',at=1000)
        with patch.object(wrath,'api',return_value=None),patch.object(wrath.subprocess,'run') as run:
            wrath.forward_once()
            run.assert_not_called()
        with patch.object(wrath,'api',return_value=job),patch.object(wrath.subprocess,'check_output',return_value='{}'), \
                patch.object(wrath,'peer_address',return_value=('100.83.2.1','test.ts.net')), \
                patch.object(wrath.subprocess,'run') as run:
            wrath.forward_once()
            args=run.call_args.args[0]
            self.assertIn('StrictHostKeyChecking=yes',args)
            self.assertNotIn(job['message'],' '.join(args))
            self.assertEqual(json.loads(run.call_args.kwargs['input']),job)



class RemoteTests(unittest.TestCase):
    def test_require_live_identity(self):
        import paired_acp
        peer = SimpleNamespace(url='wss://local.invalid:9000/api/v1/acp', pin='pin', title='Roy Mustang')
        status = dict(instance_id='pin', name=peer.title, enabled=True, setup_complete=True)
        with patch('paired_acp.http.client.HTTPSConnection') as client:
            response = client.return_value.getresponse.return_value
            response.status = 200
            response.read.return_value = json.dumps(status)
            paired_acp.verify(peer, None, {})
            for bad in (dict(enabled=False), dict(instance_id='other'), dict(name='Other')):
                response.read.return_value = json.dumps(dict(status, **bad))
                with self.assertRaises(RuntimeError):
                    paired_acp.verify(peer, None, {})

    def test_retry_only_before_the_session(self):
        import paired_acp
        from unittest.mock import MagicMock
        connect = MagicMock(side_effect=[TimeoutError(), MagicMock()])
        peer = MagicMock(url='wss://agent.invalid/api/v1/acp')
        with patch.dict('sys.modules', {'websockets.sync.client': SimpleNamespace(connect=connect)}), \
                patch('paired_acp.ssl.create_default_context'), patch('paired_acp.verify') as verify:
            with self.assertRaises(TimeoutError):
                with paired_acp.connect(peer):
                    raise TimeoutError('uncertain prompt outcome')
            self.assertEqual(connect.call_count, 2)
            self.assertEqual(verify.call_count, 2)

    def test_paired_connection_reuses_permission_guard(self):
        import paired_acp
        from unittest.mock import Mock
        socket = Mock()
        socket.recv.side_effect = exchange(title='Roy Mustang').stdout
        with TemporaryDirectory() as root:
            result = wrath.run_agent(paired_acp.Transport(socket), 'hello', Path(root)/'session',
                                     'Roy Mustang', '/remote/agent')
        self.assertEqual(result, 'Clock ready.')
        frames = [json.loads(call.args[0]) for call in socket.send.call_args_list]
        self.assertEqual(frames[1]['params']['cwd'], '/remote/agent/workspace')
        self.assertEqual(frames[-1]['result']['outcome']['outcome'], 'cancelled')




class TaskTests(unittest.TestCase):
    def test_publish_retries_only_the_receipt(self):
        job=dict(id='test',action='request_agent_task',participants=[dict(name='Fixture',pin='pin')],body='calculate')
        with TemporaryDirectory() as root, patch.object(wrath,'ROOT',Path(root)), \
                patch.object(wrath,'dispatch',return_value='Computed.') as dispatch, \
                patch.object(wrath,'api',side_effect=[TimeoutError(),ConnectionError(),dict(ok=True)]) as api, \
                patch.object(wrath.time,'sleep'):
            with wrath.journal() as db:
                db.execute('INSERT INTO jobs VALUES(?,NULL)',(job['id'],))
            self.assertTrue(wrath.finish(job))
            dispatch.assert_called_once()
            self.assertEqual([call.args[0] for call in api.call_args_list],
                             [dict(op='finish',id='test',reply='Computed.')]*3)
            with wrath.journal() as db:
                self.assertEqual(list(db.execute('SELECT * FROM jobs')),[])

    def test_private_task_credential_matches_both_pin_and_endpoint(self):
        with TemporaryDirectory() as d, patch.object(wrath,'ROOT',Path(d)):
            p=SimpleNamespace(pin='test-pin',url='wss://unit.invalid')
            path=Path(d)/'private-task-bindings.json'
            path.write_text(json.dumps([dict(pin=p.pin,url=p.url,credential='fixture.acp')]))
            path.chmod(0o600)
            self.assertEqual(wrath.private_credential(p),Path(d)/'fixture.acp')
            with self.assertRaises(PermissionError):
                wrath.private_credential(SimpleNamespace(pin='substituted',url=p.url))
            with self.assertRaises(PermissionError):
                wrath.private_credential(SimpleNamespace(pin=p.pin,url='wss://other.invalid'))
            path.chmod(0o644)
            with self.assertRaises(PermissionError):
                wrath.private_credential(p)

    def test_task_requires_direction_and_assignment(self):
        from directory import related
        org = dict(assignments=[dict(active=True, audience=dict(kind='owner'), id='operational-coordination')],
                   relationships=[dict(active=True,send=True,receive=False,peer_agent_id='p',
                                       assignment_ids=['operational-coordination'])])
        self.assertTrue(related(org,'p','send'))
        self.assertFalse(related(org,'p','receive'))
        self.assertFalse(related(org,'other','send'))
        org['assignments'][0]['active']=False
        self.assertFalse(related(org,'p','send'))

    def test_fresh_task_with_permission(self):
        with TemporaryDirectory() as root:
            binding=Path(root)/'session'
            binding.write_text('old')
            proc=exchange()
            self.assertIn('approval',wrath.run_agent(proc,'make a plan',binding,'Wrath','/peer',task=True))
            self.assertIn('session/new',proc.stdin.getvalue())
            self.assertNotIn('session/load',proc.stdin.getvalue())
            self.assertEqual(binding.read_text(),'old')

if __name__=='__main__':unittest.main()
