import json
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
import unittest
from unittest.mock import patch
import sys

from agent import Agent, Gateway

sys.path.append(str(Path(__file__).resolve().parents[1] / 'scripts'))
import wrath


class GatewayFixture:
    principal = '1' * 32

    def __init__(self):
        self.asked = []
        self.acked = []
        self.wait = threading.Event()
        self.wait.set()

    def propose(self,question):
        return dict(action='list_agents' if question=='List Huddle peers.' else 'reason',targets=[])

    def ask(self, key, message):
        self.asked.append((key, message))
        if message == 'offline':
            raise TimeoutError
        self.wait.wait(3)
        return 'assistant answer'

    def acknowledge(self, key):
        self.acked.append(key)


class Protocol(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.gateway = GatewayFixture()
        self.attach()
        self.session = self.create()

    def attach(self):
        self.frames = []
        self.agent = Agent(self.home, self.gateway, self.frames.append)
        self.send('initialize', protocolVersion=1)
        self.assertTrue(self.frames[-1]['result']['agentCapabilities']['loadSession'])

    def tearDown(self):
        self.agent.close()

    def send(self, method, **kwargs):
        self.agent.handle(dict(jsonrpc='2.0', id=len(self.frames), method=method, params=kwargs))

    def create(self):
        self.workspace = str(self.home / 'workspace')
        self.send('session/new', cwd=self.workspace, mcpServers=[])
        return self.frames[-1]['result']['sessionId']

    def ask(self, message):
        self.send('session/prompt', sessionId=self.session, prompt=[dict(type='text', text=message)])

    def test_assigned_delegate_is_advisory_in_talk(self):
        self.gateway.propose=lambda text:dict(action='request_agent_task',delegate='Delta Agent',targets=['Delta'])
        self.ask('Give me an update.')
        self.agent.pool.submit(lambda:None).result(timeout=3)
        line=self.agent.history(self.session)[-1][1]
        self.assertIn('Delta Agent',line)
        self.assertIn('Nothing sent',line)
        self.assertEqual(self.gateway.asked,[])

    def test_native_context_is_private(self):
        (self.home/'config.json').write_text(json.dumps({'config':{'instructions':'Be brief.'}}))
        self.ask('[Configured agent instance context]\n' + 'private'*999 +
                 '\n[/Configured agent instance context]\nhello')
        self.agent.close()
        self.assertEqual(self.gateway.asked[0][1], 'Assistant style and scope: Be brief.\nhello')
        self.attach()
        self.assertEqual(self.agent.history(self.session), [('hello','assistant answer')])

    def test_companion_punctuation_stays_local(self):
        import huddles
        self.agent.connections[self.session] = {'companion': ('https://example.invalid/calls/id/mcp', {})}
        self.ask(huddles.REQUEST + 'd; ' + huddles.SOURCE +
                 json.dumps([dict(role='user', text='.')]) + '\n\nRecent conversation,')
        self.agent.close()
        self.assertEqual(self.gateway.asked, [])
        self.assertEqual(self.frames[-1]['result']['stopReason'], 'end_turn')

    def test_restart_and_isolation(self):
        self.ask('first message')
        self.agent.close()
        self.assertEqual(self.frames[-1]['result']['stopReason'], 'end_turn')
        self.assertEqual(self.gateway.acked, [self.gateway.asked[0][0]])
        self.attach()
        self.send('session/load', cwd=self.workspace, sessionId=self.session)
        self.assertEqual([x['params']['update']['content']['text'] for x in self.frames[1:-1]],
                         ['first message', 'assistant answer'])
        self.ask('second')
        self.agent.close()
        self.assertIn('first message', self.gateway.asked[-1][1])
        self.gateway.principal = '2' * 32
        self.attach()
        self.send('session/load', cwd=self.workspace, sessionId=self.session)
        self.assertIn('error', self.frames[-1])
        self.assertEqual(len(self.frames), 2)

    def test_cancel_does_not_replay_or_resend(self):
        self.gateway.wait.clear()
        self.ask('test')
        self.agent.handle(dict(jsonrpc='2.0', method='session/cancel', params=dict(sessionId=self.session)))
        self.gateway.wait.set()
        self.agent.close()
        self.assertEqual(self.frames[-1]['result']['stopReason'], 'cancelled')
        self.attach()
        self.assertEqual(self.agent.history(self.session), [])
        self.assertEqual(len(self.gateway.asked), 1)

    def test_offline(self):
        self.ask('offline')
        self.agent.close()
        self.assertIn('error', self.frames[-1])
        self.attach()
        self.assertEqual(self.agent.history(self.session), [])
        self.assertEqual(len(self.gateway.asked), 1)
        self.assertEqual(self.gateway.acked, [])

    def test_directory_stays_local(self):
        for name, value in [('observatory', {'home':str(self.home)}), ('registered', {'id':'self'}),
                            ('config', {'config':{'instance_id':'mine','backend':{'env':{}}}})]:
            (self.home/(name+'.json')).write_text(json.dumps(value))
        items = [dict(id='self', management={'expected_id':'mine'}), dict(id='peer',label='Bravo')]
        with patch('directory.read', return_value=items),patch('directory.organization',return_value=dict(assignments=[],relationships=[])):
            self.ask('/agents')
            self.agent.close()
        self.assertIn('Bravo', self.frames[-2]['params']['update']['content']['text'])
        self.attach()
        self.send('session/load', cwd=self.workspace, sessionId=self.session)
        self.assertIn('Bravo',self.frames[-2]['params']['update']['content']['text'])
        with patch('directory.read', side_effect=TimeoutError):
            self.ask('/agents')
            self.agent.close()
        self.assertIn('cannot verify', self.frames[-2]['params']['update']['content']['text'])
        self.assertFalse(self.gateway.asked or self.gateway.acked)
        self.attach()
        self.send('session/load', cwd=self.workspace, sessionId=self.session)
        self.ask('ordinary request')
        self.agent.close()
        self.assertEqual(self.gateway.asked[0][1], 'ordinary request')
        self.attach()

    def test_bad_inputs(self):
        for cwd, tools in [('/tmp', []), (self.workspace, [{}])]:
            self.send('session/new', cwd=cwd, mcpServers=tools)
            self.assertIn('error', self.frames[-1])
        self.ask('a' * 3001)
        self.assertIn('error', self.frames[-1])
        self.assertEqual(self.gateway.asked, [])

    def test_profile_only_never_acks_a_badge(self):
        gw = Gateway('mma1.profile.' + 'a'*32 + '.2000000000.' + 'b'*86)
        with patch.object(gw, 'request') as request:
            gw.acknowledge('key')
            request.assert_not_called()

    def test_worker_trusts_only_claimed_recipient(self):
        import time
        import uuid
        body=dict(v=2,action='message_agent',body='hello',participants=[dict(name='Envy',pin='bound')])
        job=dict(id=str(uuid.uuid4()),message=json.dumps(body),at=time.time(),recipient='Flask')
        with patch.object(wrath,'ROOT',self.home),patch.object(wrath,'managed_targets',return_value={'Envy':('home','title','bound')}),patch.object(wrath,'api') as claim:
            claim.return_value=dict(id=job['id'],v=2)
            self.assertEqual(wrath.receive(json.dumps(job))['participants'],body['participants'])
            claim.return_value=dict(id=job['id'],recipient='Flask')
            with self.assertRaises(ValueError):
                wrath.receive(json.dumps(job))

    def test_cancel_in_flight_tool_without_repeating_it(self):
        import asyncio
        import connected_tools
        entered = threading.Event()
        cancel = connected_tools.Cancellation()

        async def slow(*args):
            entered.set()
            await asyncio.Event().wait()

        with patch.object(connected_tools, 'invoke', side_effect=slow) as call:
            future = self.agent.pool.submit(connected_tools.answer, self.home, {'demo':None},
                                            '/call demo example {}', lambda *_:True, cancel)
            self.assertTrue(entered.wait(2))
            cancel.set()
            self.assertEqual(future.result(timeout=2), 'Cancelled.')
            call.assert_awaited_once()

    def test_connected_tools(self):
        import connected_tools
        url = 'http://127.0.0.1:9901/mcp'
        spec = dict(name='demo', url=url, header_secrets={'Authorization':'test'})
        (self.home/'config.json').write_text(json.dumps(dict(config=dict(tool_connections=[spec]))))
        server = dict(name='demo', type='http', url=url, headers=[dict(name='Authorization', value='secret')])
        with self.assertRaises(ValueError):
            connected_tools.configured(self.home, [dict(server, url='https://other.invalid')])
        self.send('session/new', cwd=self.workspace, mcpServers=[server])
        self.session = self.frames[-1]['result']['sessionId']
        with patch.object(connected_tools, 'invoke', return_value='result') as call:
            def respond(frame):
                self.frames.append(frame)
                if frame.get('method') == 'session/request_permission':
                    self.agent.handle(dict(jsonrpc='2.0', id=frame['id'],
                        result=dict(outcome=dict(outcome='selected', optionId=decision))))
            self.agent.emit = respond
            for decision in ('deny','once'):
                self.ask('/call demo example {}')
                self.agent.pool.submit(lambda: None).result(timeout=2)
                self.assertEqual(call.await_count, int(decision=='once'))
            self.send('session/load', cwd=self.workspace, sessionId=self.session, mcpServers=[])
            self.ask('/call demo example {}')
            self.agent.pool.submit(lambda: None).result(timeout=2)
            self.assertEqual(call.await_count, 1)
        self.assertNotIn('secret', str(self.frames))
        self.assertFalse(self.gateway.asked)

    def test_orientation_is_not_part_of_command(self):
        self.ask('/tools\n\n[Conversation orientation]\nprivate context\n[/Conversation orientation]')
        self.agent.pool.submit(lambda: None).result(timeout=2)
        self.assertIn('No connected tools', self.frames[-2]['params']['update']['content']['text'])
        self.assertEqual(self.agent.history(self.session)[-1][0], '/tools')
        self.assertFalse(self.gateway.asked)

    def test_companion_call_injected_without_static_configuration(self):
        import uuid
        import huddles
        from unittest.mock import AsyncMock
        (self.home/'config.json').write_text('{"config":{"tool_connections":[]}}')
        (self.home/'companion-origin').write_text('https://example.org')
        server = dict(name='companion', type='http', url=f'https://example.org/api/v1/companion/calls/{uuid.uuid4()}/mcp',
                      headers=[dict(name='Authorization',value='Bearer private-test-value')])
        self.send('session/new',cwd=self.workspace,mcpServers=[server])
        self.session=self.frames[-1]['result']['sessionId']
        approvals=[]
        def answer(frame):
            self.frames.append(frame)
            if frame.get('method')=='session/request_permission':
                approvals.append(frame['params']['toolCall'])
                self.agent.handle(dict(jsonrpc='2.0',id=frame['id'],result=dict(outcome=dict(outcome='selected',optionId='once'))))
        self.agent.emit=answer
        results=[dict(installations=[dict(id='minute')]),dict(roster=dict(items=[dict(id='r',label='Roy Mustang')]))]
        with patch('connected_tools.invoke',new=AsyncMock(side_effect=['Tool response: '+json.dumps(x) for x in results])):
            self.ask(huddles.REQUEST+'job; '+huddles.SOURCE+json.dumps([dict(role='user',text='List Huddle peers.')])+
                '\n\nRecent conversation,'+'history'*1200)
            self.agent.pool.submit(lambda:None).result(timeout=3)
        self.assertEqual(len(approvals),2)
        self.assertEqual(approvals[0]['status'],'pending')
        self.assertEqual(approvals[0]['rawInput'],dict(server='companion',tool='companion_huddles',arguments={}))
        self.assertIn('Roy Mustang',self.agent.history(self.session)[-1][1])
        self.assertNotIn('private-test-value',str(self.frames))
        self.assertFalse(self.gateway.asked)
