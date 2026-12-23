import hashlib
import json
import time
import unittest
from unittest.mock import patch
import wrath

class Bridge(unittest.TestCase):
    def test_claim_requires_private_envelope(self):
        job=dict(id='a'*36,message='clock ready',at=time.time())
        with patch.object(wrath,'targets',return_value={'Wrath':'test'}), patch.object(wrath,'api',return_value=None) as api:
            with self.assertRaises(ValueError):wrath.receive(json.dumps(job))
            api.assert_called_once_with(dict(op='claim',id=job['id'],agents=['Wrath'],digest=hashlib.sha256(b'clock ready').hexdigest()))
            api.return_value={'id':job['id']}
            self.assertEqual(wrath.receive(json.dumps(job)),dict(job,recipient='Wrath'))
            job['at']-=150
            with self.assertRaises(ValueError):wrath.receive(json.dumps(job))
            self.assertEqual(api.call_count,2)
    def test_tag(self):
        with patch.object(wrath.subprocess,'check_output') as who:
            who.return_value=json.dumps({'Node':{}})
            self.assertFalse(wrath.trusted('100.64.0.1',2))
            who.return_value=json.dumps({'Node':{'Tags':['tag:miss-minute']}})
            self.assertTrue(wrath.trusted('100.64.0.1',2))
