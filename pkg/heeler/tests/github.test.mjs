import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG } from '../lib/config.mjs';
import {
  envValue, searchesFor, listSearches, shapeNode, mergeRows, repoTabs, filterRows, listRows, countMyReviews, QUERY_MAX,
} from '../lib/github.mjs';

test('env values: export, quotes, comments', () => {
  const env = 'A=1\nexport GH_TOKEN_DEV_EXTENSION="ghp_x"\nB=\'two words\'\nC=3 # note\n';

  assert.equal(envValue(env, 'GH_TOKEN_DEV_EXTENSION'), 'ghp_x');
  assert.equal(envValue(env, 'B'), 'two words');
  assert.equal(envValue(env, 'C'), '3');
  assert.equal(envValue(env, 'D'), '');
});

test('every configured repo is in exactly one search, each under the cap', () => {
  for (const list of DEFAULT_CONFIG.lists) {
    for (const q of list.queries) {
      const searches = searchesFor(q, DEFAULT_CONFIG.repos);
      const repos = searches.flatMap((s) => [...s.matchAll(/repo:(\S+)/g)].map((m) => m[1]));

      assert.deepEqual(repos.sort(), [...DEFAULT_CONFIG.repos].sort());
      for (const s of searches) {
        assert.ok(s.length <= QUERY_MAX, `${ s.length } chars`);
        assert.ok(s.startsWith(q));
      }
    }
  }
  assert.deepEqual(searchesFor('is:pr', []), ['is:pr']);
  assert.equal(listSearches(DEFAULT_CONFIG.lists[1], ['a/b']).length, 2);
});

const node = (n, repo, updatedAt, extra = {}) => ({
  __typename: 'PullRequest', number: n, title: `T${ n }`, url: `https://github.com/${ repo }/pull/${ n }`, isDraft: false, updatedAt, reviewDecision: 'APPROVED', author: { login: 'me' }, repository: { nameWithOwner: repo }, comments: { totalCount: 2 }, labels: { nodes: [{ name: 'bug', color: 'f00' }] }, milestone: null, commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] }, ...extra,
});

test('rows: shaped, merged once each, newest first, tabbed and filtered', () => {
  const a = node(1, 'a/b', '2026-12-01T00:00:00Z');
  const b = node(2, 'c/d', '2026-12-03T00:00:00Z');
  const rows = mergeRows([[a, b].map(shapeNode), [shapeNode(a)]]);

  assert.deepEqual(rows.map((r) => r.number), [2, 1]);
  assert.equal(rows[0].checks, 'fail');
  assert.equal(rows[0].review, 'approved');
  assert.equal(shapeNode({ __typename: 'Discussion' }), null);

  const tabs = repoTabs(rows, ['a/b', 'x/y']);

  assert.deepEqual(tabs.map((t) => [t.id, t.count]), [['', 2], ['a/b', 1], ['x/y', 0], ['c/d', 1]]);
  assert.deepEqual(filterRows(rows, 'a/b').map((r) => r.number), [1]);
  assert.deepEqual(filterRows(rows, '', 'T2 bug').map((r) => r.number), [2]);
});

test('a list asks GitHub once per search and pages until done', async() => {
  const asked = [];
  const fake = async(url, init) => {
    const { variables } = JSON.parse(init.body);

    asked.push(variables);
    const page2 = variables.after === 'c1';

    return {
      ok:   true,
      json: async() => ({
        data: {
          search: {
            issueCount: 2,
            pageInfo:   { hasNextPage: !page2 && variables.q.includes('repo:a/b'), endCursor: 'c1' },
            nodes:      [node(page2 ? 9 : 1, 'a/b', '2026-12-0' + (page2 ? 9 : 1) + 'T00:00:00Z')],
          },
        },
      }),
    };
  };
  const rows = await listRows('t', { queries: ['is:pr'] }, ['a/b'], fake);

  assert.deepEqual(rows.map((r) => r.number), [9, 1]);
  assert.equal(asked.length, 2);
  await assert.rejects(listRows('', { queries: ['x'] }, [], fake), /No GitHub token/);
});

test('my reviews: pending and thread replies do not count', () => {
  const r = (state, login, body = '', reply = false) => ({ state, body, author: { login }, comments: { nodes: reply ? [{ replyTo: { id: 1 } }] : [] } });

  assert.equal(countMyReviews({
    viewer:     { login: 'me' },
    repository: { pullRequest: { reviews: { nodes: [r('APPROVED', 'me'), r('PENDING', 'me'), r('COMMENTED', 'me', '', true), r('COMMENTED', 'me', 'x'), r('APPROVED', 'other')] } } },
  }), 2);
});
