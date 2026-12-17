// The chat list: the agent's chats, what Heeler saved about each, and what the reader said.

import { subjectKey, shortRef } from './subjects.mjs';

/** The order a state sorts in when two chats moved at the same moment, and its words. */
export const STATES = {
  input:   { rank: 0, label: 'Waiting for you' },
  working: { rank: 1, label: 'Working' },
  idle:    { rank: 2, label: 'Your turn' },
  asleep:  { rank: 3, label: 'Asleep' },
};

/**
 * One row per chat.
 *
 * @param sessions `[{ id, title }]` from every configured project
 * @param meta     `{ [id]: { subject, archived, list } }` (the chats ConfigMap)
 * @param reads    `{ [id]: chat-read.mjs's answer }`
 */
export function chatRows(sessions = [], meta = {}, reads = {}) {
  const seen = new Set();
  const rows = [];

  for (const s of sessions) {
    if (!s?.id || seen.has(s.id)) {
      continue;
    }
    seen.add(s.id);
    const m = meta[s.id] || {};
    const r = reads[s.id] || null;

    rows.push({
      id:       s.id,
      title:    s.title || s.id,
      subject:  m.subject || null,
      archived: !!m.archived,
      list:     m.list || '',
      state:    r?.state || 'asleep',
      last:     r?.last || m.createdAt || '',
      read:     r,
    });
  }

  return rows;
}

/** Newest first; at the same moment, the more urgent state first. */
export function sortChats(rows) {
  return [...rows].sort((a, b) => (b.last || '').localeCompare(a.last || '') ||
    (STATES[a.state]?.rank ?? 9) - (STATES[b.state]?.rank ?? 9) ||
    a.id.localeCompare(b.id));
}

/** The chats a search shows: words matched against the title, the subject and the first message. */
export function filterChats(rows, text = '', archived = false) {
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);

  return rows.filter((row) => {
    if (row.archived !== archived) {
      return false;
    }
    if (!words.length) {
      return true;
    }
    const hay = `${ row.title } ${ shortRef(row.subject) } ${ row.subject?.title || '' } ${ row.read?.first || '' }`.toLowerCase();

    return words.every((w) => hay.includes(w));
  });
}

/** `{ [repo#n]: [chat ids] }`, newest chat first: which subjects already have a chat. */
export function chatsBySubject(rows) {
  const out = {};

  for (const row of sortChats(rows)) {
    const key = subjectKey(row.subject);

    if (key) {
      (out[key] = out[key] || []).push(row.id);
    }
  }

  return out;
}

/** "Chat 3" and friends: the titles a new chat gets before it has said anything. */
export function isPlaceholderTitle(title) {
  return /^Chat \d+$/.test(String(title || '').trim());
}

/** The next free "Chat <n>". */
export function nextChatTitle(titles = []) {
  const taken = new Set(titles);
  let n = titles.length + 1;

  while (taken.has(`Chat ${ n }`)) {
    n++;
  }

  return `Chat ${ n }`;
}

/** A title from a chat's first message: its first real line, without pasted image paths, or ''. */
export function titleFromFirst(first, max = 60) {
  const line = String(first || '').split('\n')
    .map((l) => l.replace(/\[Image[^\]]*\]|\S+\.(png|jpe?g|gif|webp)\b/gi, '').trim())
    .find((l) => l.length > 2) || '';

  return line.length > max ? `${ line.slice(0, max - 1).trimEnd() }…` : line;
}

/** How long the page trusts what it did over a chat list that does not show it yet. */
export const LOCAL_MS = 120000;

/**
 * The chat list as the agent answered it, corrected by what this page just did: chats it made are
 * kept until the list has them, chats it ended are left out until the list drops them. The agent's
 * list can lag (it may be read from a snapshot), and showing an ended chat again - or losing the one
 * just opened - is worse than a list that is two minutes ahead. Each correction expires after
 * LOCAL_MS. `local` is `{ made: { [id]: { id, title, at } }, ended: { [id]: at } }` and is updated in place.
 */
export function reconcileChats(listed = [], local = { made: {}, ended: {} }, now = Date.now()) {
  const ids = new Set(listed.map((s) => s.id));

  for (const [id, at] of Object.entries(local.ended)) {
    if (!ids.has(id) || now - at > LOCAL_MS) {
      delete local.ended[id];
    }
  }
  for (const [id, s] of Object.entries(local.made)) {
    if (ids.has(id) || now - s.at > LOCAL_MS) {
      delete local.made[id];
    }
  }
  const out = listed.filter((s) => !(s.id in local.ended));

  for (const s of Object.values(local.made)) {
    out.push({ id: s.id, title: s.title });
  }

  return out;
}
