import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  subjectKey, shortRef, chatTitleFor, subjectFromUrl, fillPrompt, reviewRunLine, ago,
} from '../lib/subjects.mjs';

const pr = {
  repo: 'rancher/dashboard', number: 19930, kind: 'pr', url: 'https://github.com/rancher/dashboard/pull/19930', title: 'Keep modals open',
};

test('refs and titles', () => {
  assert.equal(subjectKey(pr), 'rancher/dashboard#19930');
  assert.equal(shortRef(pr), 'dashboard#19930');
  assert.equal(chatTitleFor(pr), 'dashboard#19930 Keep modals open');
  assert.ok(chatTitleFor({ ...pr, title: 'x'.repeat(100) }).endsWith('…'));
});

test('a subject from a URL', () => {
  assert.deepEqual(subjectFromUrl('https://github.com/a/b/issues/7#issuecomment-1', 'T'), {
    repo: 'a/b', number: 7, kind: 'issue', url: 'https://github.com/a/b/issues/7', title: 'T',
  });
  assert.equal(subjectFromUrl('https://example.com'), null);
});

test('placeholders are filled, unknown ones kept', () => {
  assert.equal(fillPrompt('About the {kind} {ref}: {url} {nope}', pr), `About the pull request dashboard#19930: ${ pr.url } {nope}`);
  assert.equal(fillPrompt('R{reviewRun}', pr, { reviewCount: 2 }), 'R\n\nSo far you have posted 2 reviews on this PR, so this is run 3.');
  assert.equal(fillPrompt('R{reviewRun}', pr, {}), 'R');
  assert.equal(reviewRunLine(1).includes('1 review on'), true);
});

test('ago', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');

  assert.equal(ago('2026-12-17T11:58:00Z', now), '2m ago');
  assert.equal(ago('2026-12-15T12:00:00Z', now), '2d ago');
  assert.equal(ago('', now), '');
});

test('{about} names the subject, or is nothing for a chat about nothing', () => {
  assert.equal(fillPrompt('{about}Work.', pr), `This chat is about the pull request ${ pr.url } ("Keep modals open").\n\nWork.`);
  assert.equal(fillPrompt('{about}Work.', null), 'Work.');
});
