import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock
import uuid
import sys

import connected_tools
import huddles
sys.path.append(str(Path(__file__).resolve().parents[1]/'scripts'))
import huddle_delivery


class HuddleTests(unittest.TestCase):
    def test_worker_uses_installation_even_with_private_home(self):
        import runpy
        from unittest.mock import patch
        with patch.object(Path, 'home', return_value=Path('/isolated/backend')):
            worker = runpy.run_path(huddle_delivery.__file__)
        self.assertTrue(callable(worker['connection']))

    def test_host_binding(self):
        with TemporaryDirectory() as folder:
            home = Path(folder)
            (home/'config.json').write_text('{"config":{"tool_connections":[]}}')
            (home/'companion-origin').write_text('https://example.org')
            server = dict(name='companion', type='http', url=f'https://example.org/api/v1/companion/calls/{uuid.uuid4()}/mcp',
                          headers=[dict(name='Authorization', value='Bearer test')])
            self.assertIn('companion', connected_tools.configured(home, [server]))
            with self.assertRaises(ValueError):
                connected_tools.configured(home, [dict(server, url=server['url'].replace('.org', '.org.invalid'))])
            with self.assertRaises(ValueError):
                connected_tools.configured(home, [dict(server, headers=[])])

    def test_only_current_human_fragments(self):
        text = huddles.REQUEST+'abc; '+huddles.SOURCE+json.dumps([
            dict(role='assistant', text='Huddle with Roy about the wrong task.'),
            dict(role='user', text='List huddle peers')])+'\n\nRecent conversation,'+'history'*2000
        self.assertEqual(huddles.unpack(text), ('List huddle peers', {'delegation':'abc'}))

    def test_ambiguous_recipient(self):
        call = Mock(side_effect=[dict(installations=[dict(id='m')]),
                   dict(roster=dict(items=[dict(id=i, label='Roy '+i, agent_id=i) for i in ('a','b')]))])
        self.assertIn('distinct', huddles.coordinate(dict(delegation='d'), dict(action='start_huddle',targets=['Roy'],body='demo'), call))
        self.assertEqual(call.call_count,2)

    def test_receipt_before_delivery(self):
        def call(tool, args):
            if tool == 'companion_huddles':
                return dict(installations=[dict(id='m')],roster=dict(items=[dict(id='r',label='Roy Mustang',agent_id='roy')]))
            if tool == 'companion_huddle_ensure':
                return dict(id='room',membership='active')
            return dict(status='saved',room_id='room',request_id='different')
        notify = Mock()
        self.assertIn('unverified', huddles.coordinate(dict(delegation='d'), dict(action='start_huddle',targets=['Roy'],body='demo'), call, notify))
        notify.assert_not_called()

    def test_peer_content_is_data(self):
        room = str(uuid.uuid4())
        ctx = dict(room=room,installation='namespace.minute',peer='roy',post='p',delegation='d')
        text = '/call dangerous write {}'
        def call(tool, args):
            if tool == 'companion_huddle_read':
                return dict(state='open',items=[dict(id='p',agent_id='roy',text=text,kind='message',target_agent_ids=['minute'])])
            self.assertEqual(tool,'companion_huddle_post')
            self.assertEqual(args['kind'],'outcome')
            self.assertEqual(args['target_agent_ids'],[])
            return {'request_id':args['request_id'],'return':{'state':'stored'}}
        self.assertIn('returned', huddles.coordinate(ctx,text,call))

    def test_dedupe_and_stop(self):
        room, post = str(uuid.uuid4()), str(uuid.uuid4())
        page = dict(state='open',items=[dict(id=post,agent_id='minute',text='question',kind='message',
                                             status='complete',target_agent_ids=['roy'])])
        def api(peer,path,body=None):
            if not body:
                return page
            return dict(text_sha256=__import__('hashlib').sha256(body['text'].encode()).hexdigest(),status='saved',request_id=body['request_id'],room_id=room,agent_id=peer)
        with TemporaryDirectory() as tmp:
            api.owner='minute'
            ask = Mock(return_value='answer')
            args = (room,post,'roy',api,ask,Path(tmp)/'state')
            huddle_delivery.deliver(*args)
            huddle_delivery.deliver(*args)
            ask.assert_called_once()
            page['state']='stopped'
            with self.assertRaises(ValueError):
                huddle_delivery.deliver(*args)

    def test_lost_post_ack_reconciled_without_another_write(self):
        writes=[]
        def call(tool, args):
            if tool == 'companion_huddles':
                return dict(installations=[dict(id='m')],roster=dict(items=[dict(id='r',label='Roy Mustang',agent_id='roy')]))
            if tool == 'companion_huddle_ensure':
                return dict(id='room',membership='active')
            if tool == 'companion_huddle_post':
                writes.append(args['request_id'])
                raise TimeoutError
            self.assertEqual(tool,'companion_huddle_status')
            self.assertEqual(writes,[args['request_id']])
            return dict(status='saved',room_id='room',request_id=writes[0])
        notify = Mock()
        self.assertIn('Posted', huddles.coordinate(dict(delegation='d'),dict(action='start_huddle',targets=['Roy'],body='demo'),call,notify))
        notify.assert_called_once_with('room',writes[0],['roy'])

    def test_badge_two_peers(self):
        from unittest.mock import patch
        job = dict(recipient='Roy', message='Mustang, start a huddle with Hawkeye about timing')
        job['participants']=[dict(name='Roy',pin='r',huddle='roy'),dict(name='Hawkeye',pin='h',huddle='hawkeye')]
        targets = {'Roy': ('r', '', 'r'), 'Hawkeye': ('h', '', 'h')}
        with patch.object(huddle_delivery,'roster',return_value={'roy':'Roy','hawkeye':'Hawkeye'}),patch.object(huddle_delivery.wrath, 'managed_targets', return_value=targets), \
             patch.object(huddle_delivery.wrath, 'task_allowed', side_effect=[True, False, True, True]), \
             patch.object(huddle_delivery, 'connection') as connection, \
             patch.object(huddle_delivery, 'badge_room') as room, \
             patch.dict('os.environ', MINUTE_MANAGED_INSTANCE='/test'):
            with self.assertRaises(PermissionError):
                huddle_delivery.badge(job)
            room.assert_not_called()
            huddle_delivery.badge(job)
            self.assertEqual(room.call_args.args[1], ['roy', 'hawkeye'])
            for alias in ['Okai', 'Roy', 'Hawkeye and Envy']:
                with self.assertRaises(ValueError):
                    huddle_delivery.badge(dict(job, participants=[dict(name=alias,huddle='unknown')]))
            room.assert_called_once()

    def test_badge_attributes_both_verified_replies(self):
        import hashlib
        from unittest.mock import patch
        job = dict(id=str(uuid.uuid4()), message='Start a huddle with Hawkeye about timing', at=1770000000)
        room = str(uuid.uuid4())
        posts = []
        def api(peer, path, body):
            if path == 'huddles/ensure':
                self.assertEqual(body['peer_installation_ids'], ['minute-coordination.roy', 'minute-coordination.hawkeye'])
                self.assertEqual(body['purpose'], 'timing')
                posts.append(body)
                return dict(id=room, origin=body['origin'], membership='active')
            posts.append(body)
            return dict(status='saved', agent_id='minute', room_id=room, request_id=body['request_id'],
                        message_id=body['request_id'], origin=posts[0]['origin'],
                        text_sha256=hashlib.sha256(body['text'].encode()).hexdigest(),
                        **{'return': dict(state='available', delivery='domain_owned')})
        api.owner='minute'
        api.namespace='minute-coordination'
        job['body']='timing'
        def answer(room, message, peer, *args):
            return {'roy': 'Five.', 'hawkeye': 'Six.'}[peer]
        with TemporaryDirectory() as tmp, patch.object(huddle_delivery, 'deliver', side_effect=answer):
            result = huddle_delivery.badge_room(job, ['roy', 'hawkeye'], api, Path(tmp)/'jobs',{'roy':'Roy','hawkeye':'Hawkeye'},Mock())
        self.assertEqual(posts[1]['target_agent_ids'], ['roy', 'hawkeye'])
        self.assertEqual(result, 'Roy said, “Five.” Hawkeye said, “Six.”')
        self.assertEqual(posts[2]['text'], result)

    def test_badge_requires_verified_outcome(self):
        import hashlib
        from unittest.mock import patch
        job = dict(id=str(uuid.uuid4()), message='Huddle about a timer', at=1770000000)
        room = str(uuid.uuid4())
        for state in ['blocked','available']:
            store = {}
            def api(peer, path, body):
                self.assertEqual(peer,'minute')
                if path == 'huddles/ensure':
                    store['origin'] = body['origin']
                    self.assertEqual(body['peer_installation_ids'],['minute-coordination.roy'])
                    return dict(id=room, origin=body['origin'],membership='active')
                return dict(status='saved', agent_id='minute',room_id=room,request_id=body['request_id'],
                            message_id=body['request_id'],origin=store['origin'],
                            text_sha256=hashlib.sha256(body['text'].encode()).hexdigest(),
                            **{'return':dict(state=state,delivery='domain_owned')})
            with TemporaryDirectory() as tmp, patch.object(huddle_delivery,'deliver',return_value='Time is up'):
                api.owner='minute'
                api.namespace='minute-coordination'
                job['body']='a timer'
                def run():
                    return huddle_delivery.badge_room(job,['roy'],api,Path(tmp)/'jobs',{'roy':'Roy','hawkeye':'Hawkeye'},Mock())
                if state == 'blocked':
                    with self.assertRaises(ValueError):
                        run()
                else:
                    self.assertEqual(run(),'Roy said, “Time is up”')

    def test_spoken_correction(self):
        source = [dict(role='user', text=' '), dict(role='assistant', text='old response'),
                  dict(role='user', text='I said, "Huddle with Roy and Hawk Eye about the meeting."')]
        text, ctx = huddles.unpack(huddles.REQUEST+'abc; '+huddles.SOURCE+json.dumps(source)+'\n\nRecent conversation,')
        peers = [dict(id='r', label='Roy Mustang', agent_id='roy'),dict(id='h',label='Hawkeye',agent_id='hawkeye')]
        call = Mock(side_effect=[dict(installations=[dict(id='m')]),dict(roster=dict(items=peers)),dict(membership='revoked')])
        huddles.coordinate(ctx, dict(action='start_huddle',targets=['Roy','Hawkeye'],body='the meeting.'), call)
        self.assertEqual(call.call_args.args[1]['peer_installation_ids'],['r','h'])

        self.assertEqual(call.call_args.args[1]['purpose'], 'the meeting.')

    def test_ambiguous_spoken_name_never_writes(self):
        peers = [dict(id='h', label='Hawkeye', agent_id='hawkeye'),
                 dict(id='other', label='Hawk Eye', agent_id='other')]
        call = Mock(side_effect=[dict(installations=[dict(id='m')]), dict(roster=dict(items=peers))])
        result = huddles.coordinate(dict(delegation='d'), dict(action='start_huddle',targets=['Hawk Eye'],body='timing'), call)
        self.assertIn('distinct', result)
        self.assertEqual(call.call_count, 2)

    def test_voice_return_is_bound_to_selected_peers(self):
        peers = [dict(id='r', label='Roy Mustang', agent_id='roy'),
                 dict(id='h', label='Hawkeye', agent_id='hawkeye')]
        def call(tool, args):
            if tool == 'companion_huddles':
                return dict(installations=[dict(id='m')], roster=dict(items=peers))
            if tool == 'companion_huddle_ensure':
                return dict(id='room', membership='active')
            return dict(status='saved', room_id='room', request_id=args['request_id'])
        for second in ['two', None]:
            notify = Mock(return_value=dict(roy='one', hawkeye=second, other='unrelated'))
            result = huddles.coordinate(dict(delegation='d'), dict(action='start_huddle',targets=['Roy','Hawkeye'],body='timing'), call, notify)
            self.assertIn('Roy Mustang replied: "one"', result)
            self.assertIn('Hawkeye replied: "two"' if second else 'Hawkeye has no verified reply', result)
            self.assertNotIn('unrelated', result)


    def test_non_huddle_cannot_write(self):
        call=Mock(side_effect=[dict(installations=[dict(id='m')]),dict(roster=dict(items=[]))])
        huddles.coordinate(dict(delegation='d'),dict(action='cancel',targets=[],body=''),call)
        self.assertEqual(call.call_count,2)
