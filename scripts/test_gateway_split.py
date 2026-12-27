"""Offline deployment boundary tests. No production credentials or network."""
import io
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
import wrath

ROOT = Path(__file__).resolve().parents[1]

class GatewaySplit(unittest.TestCase):
    def test_product_routes(self):
        for folder in ('backend/lib','backend/api','firmware/main','constellation','live','scripts','eve/agent'):
            for file in (ROOT/folder).rglob('*'):
                if 'node_modules' in file.parts or file.name == 'test_gateway_split.py':
                    continue
                if file.suffix in {'.ts','.go','.py','.cpp','.hpp','.inc','.mjs','.sh'}:
                    self.assertNotRegex(file.read_text(), r'miss-minute-(?:agent|eve)\.vercel\.app', str(file))

    def test_listener_only_installs_the_constellation_handler(self):
        with patch.object(wrath.subprocess,'check_output',return_value='100.64.1.1'), \
             patch.object(wrath,'reconcile'), \
             patch.object(wrath.socketserver,'ThreadingTCPServer') as server:
            wrath.serve()
            server.assert_called_once_with(('100.64.1.1',18443),wrath.Bridge)
        worker=(ROOT/'scripts/wrath.py').read_text()
        self.assertNotIn('MINUTE_STANDALONE_WORKER',worker)
        self.assertNotIn('share/miss-minute-agent/',worker)
        unit=(ROOT/'home/miss-minute-constellation.service').read_text()
        self.assertIn('WorkingDirectory=%h/.local/share/miss-minute-constellation-agent',unit)

    def test_claim_requires_tag_and_product(self):
        for tag,wire,expected in [(False,b'C{}\n',False),(True,b'{}\n',False),(True,b'C{}\n',True)]:
            request = SimpleNamespace(connection=Mock(),client_address=('test',0),
                                      rfile=io.BytesIO(wire),wfile=io.BytesIO())
            with patch.object(wrath,'trusted',return_value=tag), \
                 patch.object(wrath,'receive',return_value={}) as claim, patch.object(wrath,'finish') as finish:
                wrath.Bridge.handle(request)
                self.assertEqual(claim.called,expected)
                self.assertEqual(finish.called,expected)
                if expected:
                    claim.assert_called_once_with(b'{}\n')
                    self.assertEqual(request.wfile.getvalue(),b'OK')
