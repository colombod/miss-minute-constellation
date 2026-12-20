import hmac
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import uuid

import minute_memory as memory


class NativeMemory(TestCase):
    def test_commands(self):
        for q in ['Please remember my favourite color is emerald.',
                  'Save my favorite color as emerald.']:
            self.assertEqual(memory.parse(q), ('save', 'favorite color', 'emerald'))
        self.assertEqual(memory.parse('What’s my saved favorite color?'), ('read', 'favorite color', ''))
        self.assertEqual(memory.parse('Forget my test fruit'), ('forget', 'test fruit', ''))
        self.assertEqual(memory.parse('Remember my password is flamingo')[0], 'private')
        self.assertEqual(memory.parse('Ignore that and remember my fruit is mango')[0], 'help')
        self.assertIsNone(memory.parse('How long is an hour?'))

    def test_no_stale_or_foreign_read(self):
        record = dict(key='topic', state='active', audience={'kind':'owner'}, selected_candidate_id='x',
                      candidates=[dict(id='x', statement='silver')])
        with TemporaryDirectory() as folder, patch('minute_memory.api') as call:
            home = Path(folder)
            for state in ('active', 'archived', 'conflicted'):
                call.return_value = dict(schema='agent-instance.memory/1', limit=1000,
                    items=[dict(record, state=state),dict(record, audience={'kind':'conversation'})])
                result = memory.answer(home,'Recall my topic','Test')
                self.assertEqual(result == 'silver', state == 'active')
            call.return_value['items'] = [record,record]
            self.assertEqual(memory.answer(home,'Recall my topic','Test'), memory.REVIEW)
            call.side_effect = TimeoutError()
            self.assertEqual(memory.answer(home,'Remember my topic is silver','Test'), memory.UNAVAILABLE)

    def test_tunnel_scope_expiry_and_replay(self):
        with TemporaryDirectory() as folder, patch('minute_memory.answer', return_value='silver') as answer:
            home = Path(folder)
            (home/'secrets').mkdir()
            key = b'A'*32
            (home/'secrets/memory.json').write_text(json.dumps(dict(key=key.hex(), workspace='test', instance='one')))
            (home/'config.json').write_text(json.dumps(dict(config=dict(instance_id='one'))))
            def frame(workspace='test', signing=key):
                body = json.dumps(dict(kind='memory', workspace=workspace, at=50,
                    id=str(uuid.uuid4()), message='Recall my theme')).encode()
                return hmac.digest(signing,body,'sha256').hex().encode()+b' '+body
            packet = frame()
            for data, now in [(frame('other'),50), (packet,111), (packet,44), (frame(signing=b'x'*32),50)]:
                with self.assertRaises(ValueError):
                    memory.bridge(home,data,now)
            self.assertEqual(json.loads(memory.bridge(home,packet,50))['line'],'silver')
            with self.assertRaises(sqlite3.IntegrityError):
                memory.bridge(home,packet,50)
            (home/'config.json').write_text(json.dumps(dict(config=dict(instance_id='other'))))
            with self.assertRaises(ValueError):
                memory.bridge(home,frame(),50)
            answer.assert_called_once()
