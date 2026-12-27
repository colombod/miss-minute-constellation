"""Miss Minute ACP v1 engine. One private installation per gateway principal."""
import concurrent.futures
import contextlib
import http.client
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import threading
import time
import uuid

import connected_tools
import huddles
import directory
import minute_memory


class Gateway:
    def __init__(self, token):
        self.profile_only = bool(re.fullmatch(r'mma1\.profile\.[a-f0-9]{32}\.\d{10}\.[\w-]{86}', token, re.ASCII))
        if not self.profile_only and not re.fullmatch(r'mma1\.miss-minute\.[a-f0-9]{32}\.[\w-]{86}', token, re.ASCII):
            raise ValueError('Expected an isolated Miss Minute gateway credential')
        self.principal = token.split('.')[2]
        self.token = token

    def request(self, method, path, body=None, ack=None):
        headers = {'Authorization': 'Bearer ' + self.token, 'Content-Type': 'application/json'}
        if ack:
            headers['X-Minute-Ack'] = ack
        with contextlib.closing(http.client.HTTPSConnection('miss-minute-constellation-agent.vercel.app', timeout=55)) as conn:
            conn.request(method, path, json.dumps(body) if body else None, headers)
            res = conn.getresponse()
            if res.status == 429:
                raise RuntimeError('Gateway declined the spending reservation')
            if res.status != (204 if ack else 200):
                raise RuntimeError('Gateway HTTP ' + str(res.status))
            if not ack:
                return json.loads(res.read(262144))

    def propose(self,text):
        return self.request('POST','/api/turn?mode=proposal',dict(user=text))

    def ask(self, key, text):
        # The gateway signs Eve calls and reserves usage. A dedicated test
        # workspace on 0.7.13 also queues the reply. Never use a wearer's token.
        result = self.request('POST', '/api/inbox', {'key': key, 'user': text})
        line = result.get('line')
        if not isinstance(line, str) or not line.strip() or line == 'I could not verify the answer. Please ask again.':
            raise RuntimeError('No verified Eve reply')
        return line

    def acknowledge(self, key):
        if not self.profile_only:
            self.request('POST', '/api/inbox', ack=key)


class Agent:
    def __init__(self, home, gateway, emit):
        self.home, self.gateway, self.emit = home, gateway, emit
        self.attached = set()
        self.pending = {}
        self.initialized = False
        self.connections = {}
        self.permissions = {}
        self.lock = threading.RLock()
        self.pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)
        self.db = sqlite3.connect(home / 'sessions.sqlite3', check_same_thread=False)
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, owner TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS turns(
                seq INTEGER PRIMARY KEY, session TEXT, key TEXT UNIQUE, question TEXT,
                answer TEXT, state TEXT, started INTEGER);
            CREATE UNIQUE INDEX IF NOT EXISTS one_active ON turns(session) WHERE state='sending';
        """)

    def send(self, ident, result):
        self.emit(dict(jsonrpc='2.0', id=ident, result=result))

    def error(self, ident, message, code=-32602):
        self.emit(dict(jsonrpc='2.0', id=ident, error=dict(code=code, message=message)))

    def chunk(self, sid, role, text):
        update = dict(sessionUpdate=role + '_message_chunk', content=dict(type='text', text=text))
        self.emit(dict(jsonrpc='2.0', method='session/update', params=dict(sessionId=sid, update=update)))

    def history(self, sid, include_local=True):
        return self.db.execute("SELECT question,answer FROM turns WHERE session=? AND (state='done' OR (state='local' AND ?)) ORDER BY seq", (sid, include_local)).fetchall()

    def approve(self, sid, cancel, name, tool, args):
        ident = str(uuid.uuid4())
        ready = threading.Event()
        with self.lock:
            if cancel.is_set():
                return False
            self.permissions[ident] = (ready, False)
            call = dict(toolCallId=ident, title=f'{name} / {tool}', kind='other', status='pending',
                        rawInput=dict(server=name, tool=tool, arguments=args))
            options = [dict(optionId='once', name='Allow once', kind='allow_once'),
                       dict(optionId='deny', name='Reject', kind='reject_once')]
            self.emit(dict(jsonrpc='2.0', id=ident, method='session/request_permission',
                           params=dict(sessionId=sid, toolCall=call, options=options)))
        with cancel.waiting(ready.set):
            ready.wait()
        with self.lock:
            return self.permissions.pop(ident)[1] and not cancel.is_set()

    def handle(self, frame):
        with self.lock:
            ident = frame.get('id')
            if isinstance(ident, str) and ident in self.permissions and 'method' not in frame:
                ready, _ = self.permissions[ident]
                result = frame.get('result')
                ok = (frame.get('jsonrpc') == '2.0' and 'error' not in frame and isinstance(result, dict)
                      and result.get('outcome') == {'outcome': 'selected', 'optionId': 'once'})
                if not ready.is_set():
                    self.permissions[ident] = (ready, ok)
                    ready.set()
                return
            method, p = frame.get('method'), frame.get('params', {})
            sid = p.get('sessionId') if isinstance(p, dict) else None
            if 'id' not in frame:
                if method == 'session/cancel' and isinstance(sid, str) and sid in self.pending:
                    self.pending[sid].set()
                return
            if frame.get('jsonrpc') != '2.0' or not isinstance(p, dict):
                return self.error(ident, 'Invalid request', -32600)
            if method == 'initialize':
                if self.initialized or p.get('protocolVersion') != 1:
                    return self.error(ident, 'Expected one ACP v1 initialization')
                self.initialized = True
                return self.send(ident, dict(protocolVersion=1, agentCapabilities={'loadSession': True, 'mcpCapabilities': {'http': True}},
                    agentInfo=dict(name='miss-minute-eve', title='Miss Minute', version='0.4.0')))
            if not self.initialized:
                return self.error(ident, 'Initialize first')
            if method in ('session/new', 'session/load'):
                if p.get('cwd') != str(self.home / 'workspace') or self.pending:
                    return self.error(ident, 'Use the installed workspace with no pending turn')
                try:
                    connections = connected_tools.configured(self.home, p.get('mcpServers', []))
                except (ValueError, TypeError, KeyError, AttributeError, OSError):
                    return self.error(ident, 'Invalid HTTP MCP configuration')
                owner = self.gateway.principal
                if method == 'session/new':
                    sid = str(uuid.uuid4())
                    with self.db:
                        self.db.execute('INSERT INTO sessions VALUES(?,?)', (sid, owner))
                    self.connections[sid] = connections
                    self.attached.add(sid)
                    return self.send(ident, dict(sessionId=sid))
                if not isinstance(sid, str) or not self.db.execute('SELECT 1 FROM sessions WHERE id=? AND owner=?', (sid, owner)).fetchone():
                    return self.error(ident, 'Unknown session')
                self.connections[sid] = connections
                self.attached.add(sid)
                for question, answer in self.history(sid):
                    self.chunk(sid, 'user', question)
                    self.chunk(sid, 'agent', answer)
                return self.send(ident, {})
            if method != 'session/prompt':
                return self.error(ident, 'Unsupported method', -32601)
            blocks = p.get('prompt')
            if not isinstance(sid, str) or sid not in self.attached or self.pending:
                return self.error(ident, 'Attach a session and wait for pending work')
            if not isinstance(blocks, list) or not all(isinstance(b, dict) and b.get('type') == 'text'
                    and isinstance(b.get('text'), str) for b in blocks):
                return self.error(ident, 'Only text is supported')
            question = '\n'.join(b['text'] for b in blocks).strip()
            # Keep Instance-supplied context out of the model and stored prompts.
            # Only the operator's configured instructions are forwarded below.
            if question.startswith('[Configured agent instance context]'):
                question = question.partition('\n[/Configured agent instance context]\n')[2].strip()
            if question.endswith('[/Conversation orientation]'):
                question = question.rpartition('\n\n[Conversation orientation]\n')[0].strip()
            context = None
            if 'companion' in self.connections[sid]:
                try:
                    question, context = huddles.unpack(question)
                    if context:
                        context['call'] = self.connections[sid]['companion'][0].split('/')[-2]
                except (ValueError, TypeError, KeyError, IndexError):
                    return self.error(ident, 'Invalid Companion context')
            if not question or len(question.encode()) > 3000:
                return self.error(ident, 'Expected 1 to 3000 UTF-8 bytes')
            key = str(uuid.uuid4())
            try:
                with self.db:
                    self.db.execute("INSERT INTO turns(session,key,question,state,started) VALUES(?,?,?,'sending',?)",
                                    (sid, key, question, int(time.time())))
            except sqlite3.IntegrityError:
                return self.error(ident, 'Previous turn unresolved. Inspect before continuing.', -32001)
            # Every remote invocation starts a fresh Eve session. Supply only complete,
            # same-session turns within the gateway's input bound.
            config = self.home / 'config.json'
            guidance = ''
            if config.exists():
                try:
                    instructions = json.loads(config.read_text())['config'].get('instructions', '')
                except (OSError, KeyError, ValueError):
                    instructions = ''
                if instructions:
                    guidance = 'Assistant style and scope: ' + instructions.encode()[:900].decode(errors='ignore') + '\n'
            message = question
            for q, a in reversed(self.history(sid, include_local=False)[-8:]):
                if q.startswith('[Configured agent instance context]'):
                    continue
                candidate = f'Previous user: {q}\nPrevious Miss Minute: {a}\n' + (
                    'Current request: ' + question if message == question else message)
                if len((guidance + candidate).encode()) > 4000:
                    break
                message = candidate
            cancel = self.pending[sid] = connected_tools.Cancellation()
            self.pool.submit(self.perform, ident, sid, key, question, cancel, guidance + message, context)

    def perform(self, ident, sid, key, question, cancel, reasoning, context=None):
        local=True
        try:
            def approve(*args):
                return self.approve(sid,cancel,*args)
            if context and not any(c.isalnum() for c in question):
                answer='No new words were received.'
            elif not context and question in ('/agents','/permissions'):
                answer=directory.answer(self.home)
            elif context and 'peer' in context:
                answer=connected_tools.companion(self.home,self.connections[sid],context,question,approve,cancel)
            elif not context and connected_tools.COMMAND.match(question):
                answer=connected_tools.answer(self.home,self.connections[sid],question,approve,cancel)
            else:
                plan=self.gateway.propose(question)
                action=plan['action']
                if cancel.is_set():
                    answer=None
                elif context and action in ('start_huddle','list_agents'):
                    answer=connected_tools.companion(self.home,self.connections[sid],context,plan,approve,cancel)
                elif action=='list_agents':
                    answer=directory.answer(self.home,plan['targets'])
                elif not context and action in ('recall_memory','remember','forget_memory'):
                    op={'recall_memory':'read','remember':'save','forget_memory':'forget'}[action]
                    answer=minute_memory.answer(self.home,dict(op=op,key=plan['key'],
                        value=plan['body'] if op=='save' else ''),'Observatory Talk')
                elif action in ('conversation','reason'):
                    local=False
                    answer=self.gateway.ask(key,reasoning)
                elif action=='request_agent_task' and plan.get('delegate'):
                    answer=(plan['delegate']+' is the assigned delegate. This session cannot send private tasks. Nothing sent.')
                elif action=='clarify':
                    answer='I didn’t catch the request. Could you say it again?'
                elif action=='cancel':
                    answer='Nothing sent.'
                else:
                    answer='This session has no grant for that operation. Nothing sent.'
        except Exception:
            answer = None
        with self.lock:
            cancelled = cancel.is_set()
            state = 'cancelled' if cancelled else ('local' if local else 'done') if answer else 'unknown'
            with self.db:
                self.db.execute('UPDATE turns SET state=?,answer=? WHERE key=?',
                                (state, answer if not cancelled else None, key))
            del self.pending[sid]
            if cancelled:
                self.send(ident, dict(stopReason='cancelled'))
            elif answer:
                self.chunk(sid, 'agent', answer)
                self.send(ident, dict(stopReason='end_turn'))
            else:
                self.error(ident, 'Eve outcome unverified. No automatic retry.', -32001)
        if answer and not local:
            try:
                self.gateway.acknowledge(key)
            except Exception:
                print('Gateway acknowledgement unverified', file=sys.stderr)

    def close(self, disconnected=False):
        with self.lock:
            if disconnected:
                for pending in self.pending.values():
                    pending.set()
            for ready, _ in self.permissions.values():
                ready.set()
        self.pool.shutdown()
        self.db.close()


def main():
    os.umask(0o077)
    home = Path(__file__).resolve().parents[1]
    gateway = Gateway((home / 'secrets' / 'minute.token').read_text().strip())
    agent = Agent(home, gateway, lambda frame: print(json.dumps(frame), flush=True))
    try:
        for line in sys.stdin.buffer:
            try:
                data = json.loads(line)
                if not isinstance(data, dict):
                    raise ValueError
            except ValueError:
                with agent.lock:
                    agent.error(None, 'Invalid JSON-RPC frame', -32700)
                continue
            agent.handle(data)
    finally:
        agent.close(disconnected=True)


if __name__ == '__main__':
    main()
