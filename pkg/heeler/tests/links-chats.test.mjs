import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chipFor, chatChips } from '../lib/links.mjs';
import {
  chatRows, sortChats, filterChats, chatsBySubject, nextChatTitle, titleFromFirst, isPlaceholderTitle,
} from '../lib/chats.mjs';

test('chips by kind', () => {
  assert.equal(chipFor('https://github.com/rancher/dashboard/pull/1/files').label, 'dashboard#1');
  assert.equal(chipFor('https://github.com/a/b/issues/2').kind, 'issue');
  assert.equal(chipFor('https://github.com/a/b/actions/runs/33/job/4').kind, 'ci');
  assert.equal(chipFor('https://jira.suse.com/browse/SURE-12057').label, 'SURE-12057');
  assert.equal(chipFor('https://pr19930.dev.13.49.1.1.sslip.io/dashboard/').kind, 'env');
  assert.equal(chipFor('https://github.com/a/b'), null);
  assert.equal(chipFor('not a url'), null);
});

test('a chat\'s chips: subject first, then by kind, newest first within a kind', () => {
  const subject = { url: 'https://github.com/a/b/pull/1' };
  const { shown, more } = chatChips(subject, [
    'https://github.com/a/b/issues/5', 'https://github.com/a/b/pull/1', 'https://example.com/x', 'https://github.com/a/b/issues/6',
  ], 3);

  assert.deepEqual(shown.map((c) => c.label), ['b#1', 'b#6', 'b#5']);
  assert.deepEqual(more.map((c) => c.label), ['example.com']);
});

test('rows, order, search, subjects', () => {
  const rows = chatRows(
    [{ id: 'p-heeler-1', title: 'One' }, { id: 'p-lte-duty-2', title: 'Two' }, { id: 'p-heeler-1', title: 'dup' }],
    { 'p-lte-duty-2': { subject: { repo: 'a/b', number: 3, kind: 'pr' } }, 'p-heeler-1': { archived: true } },
    { 'p-heeler-1': { state: 'idle', last: '2026-12-02' }, 'p-lte-duty-2': { state: 'working', last: '2026-12-03', first: 'hello there' } },
  );

  assert.equal(rows.length, 2);
  assert.deepEqual(sortChats(rows).map((r) => r.id), ['p-lte-duty-2', 'p-heeler-1']);
  assert.deepEqual(filterChats(rows).map((r) => r.id), ['p-lte-duty-2']);
  assert.deepEqual(filterChats(rows, '', true).map((r) => r.id), ['p-heeler-1']);
  assert.deepEqual(filterChats(rows, 'b#3 hello').map((r) => r.id), ['p-lte-duty-2']);
  assert.deepEqual(chatsBySubject(rows), { 'a/b#3': ['p-lte-duty-2'] });
});

test('titles', () => {
  assert.equal(nextChatTitle(['Chat 1', 'Chat 3']), 'Chat 4');
  assert.equal(nextChatTitle(['Chat 1', 'Chat 2']), 'Chat 3');
  assert.equal(isPlaceholderTitle('Chat 12'), true);
  assert.equal(titleFromFirst('/tmp/a.png\n\nCan we check the PRs'), 'Can we check the PRs');
});

test('the page\'s own changes win over a list that lags, for a while', async() => {
  const { reconcileChats, LOCAL_MS } = await import('../lib/chats.mjs');
  const local = { made: { 'p-heeler-2': { id: 'p-heeler-2', title: 'New', at: 1000 } }, ended: { 'p-heeler-1': 1000 } };
  const stale = [{ id: 'p-heeler-1', title: 'Ended' }, { id: 'p-lte-duty-3', title: 'Old' }];

  assert.deepEqual(reconcileChats(stale, local, 2000).map((s) => s.id), ['p-lte-duty-3', 'p-heeler-2']);
  // The agent catches up: the corrections are dropped.
  assert.deepEqual(reconcileChats([{ id: 'p-lte-duty-3' }, { id: 'p-heeler-2', title: 'New' }], local, 3000).map((s) => s.id), ['p-lte-duty-3', 'p-heeler-2']);
  assert.deepEqual(local, { made: {}, ended: {} });
  // A correction the agent never confirms expires.
  const l2 = { made: {}, ended: { x: 0 } };

  assert.deepEqual(reconcileChats([{ id: 'x' }], l2, LOCAL_MS + 1).map((s) => s.id), ['x']);
});
