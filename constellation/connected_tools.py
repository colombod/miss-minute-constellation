"""Session-local HTTP MCP. Credentials never enter Eve or the turn database."""
import asyncio
import json
import re
import sys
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


async def invoke(home, endpoint, tool, args, cancelled):
    deps = str(home / 'bin/mcp-deps')
    if deps not in sys.path:
        sys.path.insert(0, deps)
    import httpx
    from mcp import ClientSession
    from mcp.client.streamable_http import streamable_http_client
    url, headers = endpoint
    async with httpx.AsyncClient(headers=headers, trust_env=False, follow_redirects=False, timeout=15) as client:
        async with streamable_http_client(url, http_client=client) as (reader, writer, _):
            async with ClientSession(reader, writer) as session:
                await session.initialize()
                if not tool:
                    return ', '.join(t.name for t in (await session.list_tools()).tools) or 'No tools.'
                if cancelled.is_set():
                    return 'Cancelled.'
                result = await session.call_tool(tool, args)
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
        if not approve(name, tool, args) or cancelled.is_set():
            return 'Permission not granted. Nothing called.'
    async def run():
        return await asyncio.wait_for(invoke(home, servers[name], tool, args, cancelled), 40)
    try:
        return asyncio.run(run())[:4000]
    except Exception:
        return 'Tool outcome unverified. Check the server before retrying.'
