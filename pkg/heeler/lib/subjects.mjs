// What a chat is about - a pull request or an issue - and the text made from it.
//
// A subject is `{ repo, number, kind: 'pr' | 'issue', url, title }`, saved per chat in the chats
// ConfigMap (store.mjs) when the chat is started from Find work.

/** The key one subject has across repositories: the number alone is not unique. */
export function subjectKey(subject) {
  return subject && subject.repo && subject.number ? `${ subject.repo }#${ subject.number }` : '';
}

/** `dashboard#19930`: the repository without its owner. */
export function shortRef(subject) {
  return subject && subject.repo ? `${ subject.repo.split('/').pop() }#${ subject.number }` : '';
}

/** A chat's title when it is started for a subject: the reference, then as much title as fits. */
export function chatTitleFor(subject, max = 60) {
  const full = `${ shortRef(subject) } ${ subject?.title || '' }`.trim();

  return full.length > max ? `${ full.slice(0, max - 1).trimEnd() }…` : full;
}

/** The subject a GitHub URL names, or null. */
export function subjectFromUrl(url, title = '') {
  const m = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(pull|issues)\/(\d+)/.exec(String(url || ''));

  return m ? {
    repo: m[1], number: Number(m[3]), kind: m[2] === 'pull' ? 'pr' : 'issue', url: m[0], title,
  } : null;
}

/**
 * The line a review prompt ends with, from how many reviews you posted on the PR: how strict to be
 * depends on which run this is. '' when the count is not known.
 */
export function reviewRunLine(count) {
  if (!Number.isInteger(count) || count < 0) {
    return '';
  }

  return `\n\nSo far you have posted ${ count } review${ count === 1 ? '' : 's' } on this PR, so this is run ${ count + 1 }.`;
}

/**
 * A prompt's text with its placeholders filled in. Unknown placeholders stay as written, and a
 * chat about nothing fills the subject ones with ''.
 */
export function fillPrompt(text, subject, extra = {}) {
  const values = {
    url:       subject?.url || '',
    title:     subject?.title || '',
    ref:       shortRef(subject),
    repo:      subject?.repo || '',
    number:    subject?.number ? String(subject.number) : '',
    kind:      subject?.kind === 'issue' ? 'issue' : subject?.kind === 'pr' ? 'pull request' : '',
    reviewRun: reviewRunLine(extra.reviewCount),
  };

  // What the chat is about, as a first paragraph - '' for a chat about nothing.
  values.about = subject?.url ? `This chat is about the ${ values.kind } ${ values.url } ("${ values.title }").\n\n` : '';

  return String(text || '').replace(/\{(about|url|title|ref|repo|number|kind|reviewRun)\}/g, (_, k) => values[k]);
}

/** "just now", "5m ago", "3h ago", "2d ago" - '' for no date. */
export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso || '');

  if (!t) {
    return '';
  }
  const s = Math.max(0, Math.round((now - t) / 1000));

  if (s < 60) {
    return 'just now';
  }
  if (s < 3600) {
    return `${ Math.floor(s / 60) }m ago`;
  }
  if (s < 86400) {
    return `${ Math.floor(s / 3600) }h ago`;
  }

  return `${ Math.floor(s / 86400) }d ago`;
}
