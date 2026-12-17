import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { CHAT_READ, projectKey, doingText } from '../lib/chat-read.mjs';

const CWD = '/workspaces/.conversation/rancher-interrupt-duty';

function agentHome(transcripts) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'heeler-read-'));
  const home = path.join(root, '.home');
  const dir = path.join(home, '.claude/projects', projectKey(CWD));

  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(root, 'sessions'), { recursive: true });
  for (const [id, entries, uuid] of transcripts) {
    fs.mkdirSync(path.join(root, 'sessions', id));
    if (uuid) {
      fs.writeFileSync(path.join(root, 'sessions', `${ id }.id`), uuid);
      fs.writeFileSync(path.join(dir, `${ uuid }.jsonl`), entries.map((e) => JSON.stringify(e)).join('\n'));
    }
  }

  return { root, home };
}

function read(home, ids) {
  return JSON.parse(execFileSync('node', ['-e', CHAT_READ, home, projectKey(CWD), '', ...ids], { encoding: 'utf8' }));
}

const U = (i) => `${ String(i).padStart(8, '0') }-0000-0000-0000-000000000000`;
const old = '2026-01-01T00:00:00.000Z';
const user = (content, extra = {}) => ({ type: 'user', timestamp: old, message: { role: 'user', content }, ...extra });
const asst = (content) => ({ type: 'assistant', timestamp: old, message: { role: 'assistant', content } });

test('reads first and last message, links, the doing line and the step', () => {
  const { home } = agentHome([['p-heeler-1', [
    user('Look at https://github.com/rancher/dashboard/pull/19930, and rancher/dashboard#19816'),
    asst([{ type: 'tool_use', id: 't1', name: 'TodoWrite', input: { todos: [{ status: 'in_progress', activeForm: 'Checking CI', content: 'x' }] } }]),
    asst([{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'gh pr view', description: 'Read the PR' } }]),
    user([{ type: 'tool_result', tool_use_id: 't2', content: 'see https://ignored.example' }]),
    asst([{ type: 'text', text: '## Done\nAll green.' }]),
    user('<command-name>/x</command-name>'),
    user('thanks'),
  ], U(1)]]);
  const r = read(home, ['p-heeler-1'])['p-heeler-1'];

  assert.equal(r.first.startsWith('Look at'), true);
  assert.equal(r.said.text, 'thanks');
  assert.deepEqual(r.urls, ['https://github.com/rancher/dashboard/pull/19930', 'https://github.com/rancher/dashboard/issues/19816']);
  assert.equal(r.now.text, 'Done');
  assert.equal(r.step, 'Checking CI');
  // No pane in a test: asleep.
  assert.equal(r.state, 'asleep');
});

test('a chat that never ran, a bad id, and the cache', () => {
  const { root, home } = agentHome([['p-heeler-2', [], '']]);
  const out = read(home, ['p-heeler-2', '../etc']);

  assert.deepEqual(Object.keys(out), ['p-heeler-2']);
  assert.equal(out['p-heeler-2'].first, '');
  assert.ok(out['p-heeler-2'].last, 'falls back to when the chat was made');
  assert.ok(fs.existsSync(path.join(root, '.heeler/read-cache-v3.json')));
});

test('a queued first message reads as working before the pane is up', () => {
  const { root, home } = agentHome([['p-heeler-3', [], '']]);

  fs.mkdirSync(path.join(root, '.queue'));
  fs.writeFileSync(path.join(root, '.queue/p-heeler-3'), 'hi');
  assert.equal(read(home, ['p-heeler-3'])['p-heeler-3'].state, 'working');
});

test('background launches count until their notification arrives', () => {
  const now = new Date().toISOString();
  const launched = (id, text) => ({ ...user([{ type: 'tool_result', tool_use_id: id, content: text }]), timestamp: now });
  const { home } = agentHome([['p-heeler-4', [
    asst([{ type: 'tool_use', id: 'a', name: 'Agent', input: { description: 'review' } }]),
    launched('a', 'Async agent launched successfully.\nagentId: abc123 (internal)'),
    asst([{ type: 'tool_use', id: 'b', name: 'Bash', input: { command: 'build', run_in_background: true } }]),
    launched('b', 'Command running in background with ID: bxyz. Output is being written to: /tmp/x'),
    { ...user('<task-notification>\n<task-id>bxyz</task-id>\n<status>completed</status>\n</task-notification>'), timestamp: now },
  ], U(4)]]);

  assert.equal(read(home, ['p-heeler-4'])['p-heeler-4'].tasks, 1);
});

test('the doing line', () => {
  assert.equal(doingText({ state: 'idle', now: { text: 'x' } }), '');
  assert.equal(doingText({ state: 'working', step: 'S', now: { text: 'N' } }), 'S — N');
  assert.equal(doingText({ state: 'input', step: 'S', now: { text: 'Asking: ?' } }), 'Asking: ?');
  assert.equal(doingText({ state: 'working', tasks: 2 }), '2 background tasks running');
});

/** A PATH with a fake tmux (one pane per id given) and a fake ps (claude under each pane, plus `extra`). */
function fakeTools(ids, extra = []) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'heeler-bin-'));
  const panes = ids.map((id, i) => `mc-${ id } ${ 1000 + i * 10 }`).join('\n');
  const ps = [
    ...ids.flatMap((id, i) => [`${ 1001 + i * 10 } ${ 1000 + i * 10 } /bin/bash /seed/claude-session.sh`, `${ 1002 + i * 10 } ${ 1001 + i * 10 } claude --dangerously-skip-permissions`, `${ 1003 + i * 10 } ${ 1002 + i * 10 } node /x/mcp-server.js`]),
    ...extra,
  ].join('\n');

  fs.writeFileSync(path.join(bin, 'tmux'), `#!/bin/sh\nprintf '%s\\n' '${ panes }'\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'ps'), `#!/bin/sh\nprintf '%s\\n' '${ ps }'\n`, { mode: 0o755 });

  return `${ bin }:${ process.env.PATH }`;
}

function readWith(home, ids, PATH) {
  return JSON.parse(execFileSync('node', ['-e', CHAT_READ, home, projectKey(CWD), '', ...ids], { encoding: 'utf8', env: { ...process.env, PATH } }));
}

test('states with a live pane: stale leftovers read idle, fresh ones working, a question waits for you', () => {
  const fresh = new Date().toISOString();
  const at = (e, t) => ({ ...e, timestamp: t });
  const { root, home } = agentHome([
    ['p-heeler-5', [at(user('do it'), old)], U(5)],
    ['p-heeler-6', [at(user('do it'), fresh)], U(6)],
    ['p-heeler-7', [at(asst([{ type: 'tool_use', id: 'q', name: 'AskUserQuestion', input: { questions: [{ question: 'Which?' }] } }]), old)], U(7)],
    ['p-heeler-8', [at(user('go'), old), at(asst([{ type: 'text', text: 'ok' }]), old), at(user('[Request interrupted by user]'), old)], U(8)],
    ['p-heeler-9', [at(asst([{ type: 'text', text: 'done' }]), old)], U(9)],
    ['p-heeler-10', [at(asst([{ type: 'text', text: 'done' }]), old)], U(9).replace('9', 'a')],
  ]);

  // An old queue file next to a live pane is a message that was never read, not a start.
  fs.mkdirSync(path.join(root, '.queue'));
  fs.writeFileSync(path.join(root, '.queue/p-heeler-9'), 'old');
  fs.utimesSync(path.join(root, '.queue/p-heeler-9'), new Date('2026-01-01'), new Date('2026-01-01'));
  // A transcript nobody wrote to for a while; mtimes default to now, which would read as "recent".
  for (const f of fs.readdirSync(path.join(home, '.claude/projects', projectKey(CWD)))) {
    fs.utimesSync(path.join(home, '.claude/projects', projectKey(CWD), f), new Date('2026-01-01'), new Date('2026-01-01'));
  }
  const ids = ['p-heeler-5', 'p-heeler-6', 'p-heeler-7', 'p-heeler-8', 'p-heeler-9', 'p-heeler-10'];
  // p-heeler-10's claude runs a command (pane 1050 -> 1051 -> claude 1052 -> 1099).
  const out = readWith(home, ids, fakeTools(ids, ['1099 1052 /bin/sh /workspaces/.conversation/bin/conv-shell yarn build']));

  assert.deepEqual(Object.fromEntries(ids.map((id) => [id, out[id].state])), {
    'p-heeler-5':  'idle',
    'p-heeler-6':  'working',
    'p-heeler-7':  'input',
    'p-heeler-8':  'idle',
    'p-heeler-9':  'idle',
    'p-heeler-10': 'working',
  });
  assert.equal(out['p-heeler-10'].procs, 1, 'the MCP server is not a command');
  assert.equal(out['p-heeler-8'].said.text, 'go', 'an interruption is not something you said');
});

test('a restart that appends settings to an old transcript is not work', () => {
  const { home } = agentHome([['p-heeler-11', [
    asst([{ type: 'text', text: 'done' }]),
    { type: 'mode', mode: 'normal', sessionId: 'x' },
    { type: 'permission-mode', permissionMode: 'bypassPermissions', sessionId: 'x' },
  ], U(11)]]);
  // The file was just written (mtime now), but its newest message is old.
  const out = readWith(home, ['p-heeler-11'], fakeTools(['p-heeler-11']));

  assert.equal(out['p-heeler-11'].state, 'idle');
});

test('a reply that ended the turn is your turn at once; a running command still counts', () => {
  const t = new Date().toISOString();
  const done = { type: 'assistant', timestamp: t, message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'OK' }] } };
  const mid = { type: 'assistant', timestamp: t, message: { role: 'assistant', stop_reason: 'tool_use', content: [{ type: 'text', text: 'Let me look.' }] } };
  const { home } = agentHome([
    ['p-heeler-12', [{ ...user('hi'), timestamp: t }, done], U(12)],
    ['p-heeler-13', [{ ...user('hi'), timestamp: t }, mid], U(13)],
    ['p-heeler-14', [{ ...user('hi'), timestamp: t }, done], U(14)],
  ]);
  const ids = ['p-heeler-12', 'p-heeler-13', 'p-heeler-14'];
  const out = readWith(home, ids, fakeTools(ids, ['1099 1022 /bin/sh /workspaces/.conversation/bin/conv-shell sleep 60']));

  assert.equal(out['p-heeler-12'].state, 'idle');
  assert.equal(out['p-heeler-13'].state, 'working');
  assert.equal(out['p-heeler-14'].state, 'working', 'a command still running after the reply');
});
