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

const U = (i) => `0000000${ i }-0000-0000-0000-000000000000`;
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
  assert.ok(fs.existsSync(path.join(root, '.heeler/read-cache.json')));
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
