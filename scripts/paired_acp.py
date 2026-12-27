"""ACP transport for an enrolled Constellation Computer peer. No remote command execution."""
import http.client
import json
import re
import ssl
from contextlib import contextmanager
from urllib.parse import urlsplit


def organization(peer):
    context = ssl.create_default_context()
    context.load_verify_locations(cafile=str(peer.certificate))
    headers = {'Authorization': 'Bearer ' + peer.token_file.read_text().strip()}
    return verify(peer, context, headers, organization_only=True)


def verify(peer, context, headers, organization_only=False):
    # The inventory observation can lag a device restart. Check live identity
    # and enablement before talking to the peer, even with a saved session.
    url = urlsplit(peer.url)
    client = http.client.HTTPSConnection(url.hostname, url.port, timeout=7, context=context)
    try:
        client.request('GET', '/api/v1/organization' if organization_only else '/api/v1/status', headers=headers)
        response = client.getresponse()
        if response.status != 200:
            raise RuntimeError('Cannot verify paired instance')
        data = json.load(response)
        if organization_only:
            if data['schema'] != 'agent-instance.organization/1' or data['individual']['id'] != peer.pin:
                raise RuntimeError('Peer identity changed')
            return dict(data['organization'], revision=data['revision'])
        if (data.get('instance_id') != peer.pin or data.get('name') != peer.title
                or data.get('enabled') is not True or data.get('setup_complete') is not True):
            raise RuntimeError('Paired instance unavailable')
    finally:
        client.close()


class Transport:
    """Expose one JSON-RPC frame per line to the same session and permission handler as stdio."""
    def __init__(self, ws):
        self.ws = ws
        self.stdin = self.stdout = self

    def write(self, line):
        self.ws.send(line.rstrip('\n'))

    def flush(self):
        pass

    def __iter__(self):
        while True:
            yield self.ws.recv()


@contextmanager
def connect(peer, *, task_file=None):
    from websockets.sync.client import connect as open_socket
    context = ssl.create_default_context()
    context.load_verify_locations(cafile=str(peer.certificate))
    headers = {'Authorization': 'Bearer ' + peer.token_file.read_text().strip()}
    verify(peer, context, headers)
    if task_file is not None:
        if task_file.is_symlink() or not task_file.is_file() or task_file.stat().st_mode & 0o077:
            raise PermissionError("Unsafe private task credential")
        headers = {"Authorization": "Bearer " + task_file.read_text().strip()}
    # A sleeping host can miss the first upgrade. Retry only the handshake,
    # before any ACP session request or user prompt has been sent.
    for attempt in range(2):
        try:
            connection = open_socket(peer.url, ssl=context, proxy=None, additional_headers=headers,
                                     open_timeout=8, close_timeout=2)
            break
        except TimeoutError:
            if attempt:
                raise
            verify(peer, context, headers)
    if task_file is not None:
        if task_file.is_symlink() or not task_file.is_file() or task_file.stat().st_mode & 0o077:
            raise PermissionError("Unsafe private task credential")
        headers = {"Authorization": "Bearer " + task_file.read_text().strip()}
    with connection as ws:
        yield Transport(ws)
