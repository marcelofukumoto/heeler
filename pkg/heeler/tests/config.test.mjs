import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CONFIG, normalizeConfig, cleanRepo, slug, buttonPrompts, promptById,
} from '../lib/config.mjs';

test('the seed holds the repos we handle, three lists and the prompts', () => {
  const { config, problems } = normalizeConfig(JSON.parse(JSON.stringify(DEFAULT_CONFIG)));

  assert.deepEqual(problems, []);
  assert.ok(config.repos.includes('rancher/dashboard'));
  assert.ok(config.repos.includes('harvester/harvester-ui-extension'));
  assert.ok(config.repos.includes('longhorn/longhorn-ui'));
  assert.deepEqual(config.lists.map((l) => l.id), ['reviews', 'mine', 'new-work']);
  assert.deepEqual(buttonPrompts(config, null).map((p) => p.label), ['Work on it', 'Review it', 'Start a review', 'Check the issue', 'Where it stands']);
  // A chat started from Find work just starts: no list sends a first message unless configured to.
  assert.deepEqual(config.lists.map((l) => l.opening), ['', '', '']);
  for (const id of ['status', 'pickup', 'review-start']) {
    assert.ok(promptById(config, id), `${ id } is there to pick as a list's opening`);
  }
  // The buttons say what the chat is about, since the chat may have started empty.
  assert.ok(buttonPrompts(config, null).every((p) => /\{about\}|\{url\}/.test(p.text)));
});

test('anything missing or wrong falls back to the seed, and says so', () => {
  const { config, problems } = normalizeConfig({ repos: 'nope', lists: [], prompts: [{ text: '' }] });

  assert.deepEqual(problems, ['repos', 'lists']);
  assert.deepEqual(config.repos, DEFAULT_CONFIG.repos);
  assert.deepEqual(config.prompts, []);
  assert.equal(config.chats.project, 'heeler');
  assert.equal(config.github.tokenVar, 'GH_TOKEN_DEV_EXTENSION');
});

test('repos are cleaned, deduplicated, and a GitHub URL is accepted', () => {
  const { config } = normalizeConfig({ ...DEFAULT_CONFIG, repos: ['https://github.com/a/b/', 'a/b', 'bad repo', 'c/d'] });

  assert.deepEqual(config.repos, ['a/b', 'c/d']);
  assert.equal(cleanRepo('x'), '');
});

test('the new-chat project is always listed', () => {
  const { config } = normalizeConfig({ ...DEFAULT_CONFIG, chats: { ...DEFAULT_CONFIG.chats, project: 'zz', listProjects: ['lte-duty'] } });

  assert.deepEqual(config.chats.listProjects, ['zz', 'lte-duty']);
});

test('both buttons on every chat by default; a prompt can be limited to issues or PRs', () => {
  const { config } = normalizeConfig(DEFAULT_CONFIG);

  assert.deepEqual(buttonPrompts(config, { kind: 'issue' }).map((p) => p.id), ['work', 'review', 'pickup', 'status']);
  assert.deepEqual(buttonPrompts(config, { kind: 'pr' }).map((p) => p.id), ['work', 'review', 'review-start', 'status']);

  const limited = { prompts: config.prompts.map((p) => (p.id === 'work' ? { ...p, for: 'issue' } : p)) };

  assert.deepEqual(buttonPrompts(limited, { kind: 'pr' }).map((p) => p.id), ['review', 'review-start', 'status']);
  assert.deepEqual(buttonPrompts(limited, null).map((p) => p.id), ['work', 'review', 'review-start', 'pickup', 'status']);
});

test('slug avoids ids already taken', () => {
  assert.equal(slug('My PRs!', ['my-prs']), 'my-prs-2');
});
