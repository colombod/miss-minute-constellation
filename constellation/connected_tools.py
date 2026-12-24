"""Session-local HTTP MCP. Credentials never enter Eve or the turn database."""
import asyncio
from contextlib import contextmanager
import threading
import huddles
import json
import re
import sys
import subprocess
import uuid
from urllib.parse import urlsplit

COMMAND = re.compile(r'^/(tools|call)(?:\s+|$)')


def configured(home, servers):
    if not isinstance(servers, list) or len(servers) > 8:
        raise ValueError
    if not servers:
        return {}
    config = json.loads((home / 'config.json').read_text())['config']
    registered = {c['name']: c for c in config.get('tool_connections') or []}
    result = {}
    for server in servers:
        name = server['name']
        if server['type'] != 'http' or name in result:
            raise ValueError
        if name == 'companion' and (home / 'companion-origin').exists():
            result[name] = huddles.endpoint(home, server)
            continue
        if name not in registered:
            continue  # Instance continuity and client descriptors confer no authority here.
        spec = registered[name]
        url = urlsplit(spec['url'])
        if (server['url'] != spec['url'] or url.username is not None or
                not (url.scheme == 'https' or url.scheme == 'http' and
                     url.hostname in ('127.0.0.1', 'localhost', '::1'))):
            raise ValueError
        pairs = server.get('headers') or []
        headers = {h['name'].lower(): h['value'] for h in pairs}
        if len(headers) != len(pairs) or set(headers) != {k.lower() for k in spec.get('header_secrets') or {}}:
            raise ValueError
        result[name] = (spec['url'], headers)
    return result


class Cancellation(threading.Event):
    """One active ACP wait per turn. Wake it immediately on cancel or EOF."""
    def __init__(self):
        super().__init__()
        self.lock = threading.Lock()
        self.wake = None

    def set(self):
        with self.lock:
            super().set()
            if self.wake:
                self.wake()

    @contextmanager
    def waiting(self, wake):
        with self.lock:
            self.wake = wake
            if self.is_set():
                wake()
        try:
            yield
        finally:
            with self.lock:
                self.wake = None


async def run_tool(home, endpoint, tool, args, cancelled):
    loop = asyncio.get_running_loop()
    task = asyncio.current_task()
    try:
        with cancelled.waiting(lambda: loop.call_soon_threadsafe(task.cancel)):
            if not cancelled.is_set():
                return await invoke(home, endpoint, tool, args, cancelled)
    except asyncio.CancelledError:
        if not cancelled.is_set():
            raise
    return 'Cancelled.'


async def invoke(home, endpoint, tool, args, cancelled):
    deps = str(home / 'bin/mcp-deps')
    if deps not in sys.path:
        sys.path.insert(0, deps)
    import httpx
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client
    url, headers = endpoint
    async with httpx.AsyncClient(headers=headers, trust_env=False, follow_redirects=False, timeout=httpx.Timeout(15, read=None)) as client:
        async with streamable_http_client(url, http_client=client) as (reader, writer, _):
            async with ClientSession(reader, writer) as session:
                await session.initialize()
                if not tool:
                    return ', '.join(t.name for t in (await session.list_tools()).tools) or 'No tools.'
                if cancelled.is_set():
                    return 'Cancelled.'
                result = await session.call_tool(tool, args)
                if tool in huddles.TOOLS and not result.isError and result.structuredContent is not None:
                    return 'Tool response: ' + json.dumps(result.structuredContent)
                text = '\n'.join(c.text for c in result.content if c.type == 'text')
                return ('Tool error: ' if result.isError else 'Tool response: ') + (
                    text or json.dumps(result.structuredContent) if text or result.structuredContent else 'No text returned.')


def answer(home, servers, message, approve, cancelled):
    parts = message.split(maxsplit=3)
    if len(parts) == 1 and parts[0] == '/tools':
        return ', '.join(sorted(servers)) or 'No connected tools for this session.'
    if len(parts) < 2 or parts[1] not in servers:
        return 'Connection unavailable. Use /tools.'
    name = parts[1]
    tool, args = None, {}
    if parts[0] == '/call':
        try:
            tool = parts[2]
            args = json.loads(parts[3]) if len(parts) == 4 else {}
            if not isinstance(args, dict):
                raise ValueError
        except (IndexError, ValueError):
            return 'Use /call connection tool {"argument":"value"}'
        if name == 'companion' and tool not in huddles.TOOLS:
            return 'Only Huddle tools are available on this connection.'
        if not approve(name, tool, args) or cancelled.is_set():
            return 'Permission not granted. Nothing called.'
    try:
        return asyncio.run(run_tool(home, servers[name], tool, args, cancelled))[:4000]
    except Exception:
        return 'Tool outcome unverified. Check the server before retrying.'

def companion(home, servers, context, message, approve, cancelled):
    def call(tool, args):
        if tool not in huddles.TOOLS or cancelled.is_set() or not approve('companion', tool, args):
            raise PermissionError
        if cancelled.is_set():
            raise PermissionError
        result = asyncio.run(run_tool(home, servers['companion'], tool, args, cancelled))
        if not result.startswith('Tool response: '):
            raise RuntimeError
        return json.loads(result.removeprefix('Tool response: '))
    try:
        def notify(room, post, peers):
            worker = home.parents[1]/'miss-minute-constellation-agent'
            handler = worker/'scripts/huddle_delivery.py'
            if not handler.is_file() or cancelled.is_set():
                return
            # Keep delivery inside the originating turn. Background children
            # can be lost when the per-turn ACP process exits.
            try:
                result = subprocess.run(
                    [worker/'.acp-venv/bin/python', '-B', handler, str(home), str(uuid.UUID(room)),
                     str(uuid.UUID(post)), *peers], cwd=worker, stdin=subprocess.DEVNULL,
                    capture_output=True, text=True, check=True)
                if result.stderr:
                    print('Huddle worker reported a delivery issue', file=sys.stderr)
                return json.loads(result.stdout.splitlines()[-1])
            except (OSError, subprocess.SubprocessError, ValueError, IndexError) as exc:
                print('Huddle delivery unverified:', type(exc).__name__, file=sys.stderr)
                return {}
        return huddles.coordinate(context, message, call, notify)
    except PermissionError:
        return 'Huddle permission was not granted.'
    except Exception:
        return 'Huddle outcome unverified. Check the room before retrying.'
