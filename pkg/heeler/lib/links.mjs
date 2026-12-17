// A chat's links as chips: what it is about first, then what came up in it, newest first.

const KIND_ORDER = ['subject', 'pr', 'issue', 'ci', 'page', 'env', 'jira', 'doc', 'link'];

/** One URL as a chip `{ kind, label, url, key }`, or null for what is not worth one. */
export function chipFor(rawUrl) {
  let u;

  try {
    u = new URL(String(rawUrl || '').replace(/[.,;:!?*_~>]+$/, ''));
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    return null;
  }
  const host = u.host;
  const path = u.pathname.replace(/\/+$/, '');

  if (host === 'github.com') {
    let m = /^\/([^/]+\/[^/]+)\/(pull|issues)\/(\d+)/.exec(path);

    if (m) {
      const kind = m[2] === 'pull' ? 'pr' : 'issue';

      return {
        kind, label: `${ m[1].split('/').pop() }#${ m[3] }`, url: `https://github.com/${ m[1] }/${ m[2] }/${ m[3] }`, key: `gh:${ m[1] }#${ m[3] }`,
      };
    }
    m = /^\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)/.exec(path);
    if (m) {
      return {
        kind: 'ci', label: `CI ${ m[1].split('/').pop() }`, url: `https://github.com/${ m[1] }/actions/runs/${ m[2] }`, key: `ci:${ m[2] }`,
      };
    }
    if (/^\/[^/]+\/[^/]+$/.test(path) || path === '' || /\/(blob|tree|commit|compare)\//.test(path)) {
      return null;
    }
  }
  if (/^jira\./.test(host)) {
    const m = /\/browse\/([A-Z][A-Z0-9]+-\d+)/.exec(path);

    return m ? {
      kind: 'jira', label: m[1], url: u.href, key: `jira:${ m[1] }`,
    } : null;
  }
  if (host === 'claude.ai' && /\/artifact\//.test(path)) {
    return {
      kind: 'page', label: 'Page', url: u.href, key: `page:${ path }`,
    };
  }
  if (/\.sslip\.io$|\.nip\.io$|\.ui\.rancher\.space$|\.rancher\.space$/.test(host)) {
    return {
      kind: 'env', label: host.split('.')[0], url: `${ u.origin }${ u.pathname }`, key: `env:${ host }${ path }`,
    };
  }
  if (/^(docs|confluence)\./.test(host) || /docs\./.test(host)) {
    return {
      kind: 'doc', label: host, url: u.href, key: `doc:${ host }${ path }`,
    };
  }
  if (/^(localhost|127\.|api\.github\.com|raw\.githubusercontent\.com|objects\.githubusercontent\.com|user-images\.githubusercontent\.com)/.test(host)) {
    return null;
  }

  return {
    kind: 'link', label: host, url: u.href, key: `link:${ host }${ path }`,
  };
}

/**
 * The chips for one chat: its subject first (when it has one), then every other URL it mentioned,
 * newest first, each once. `max` keeps the strip short; the rest are counted in `more`.
 */
export function chatChips(subject, urls = [], max = 8) {
  const seen = new Set();
  const chips = [];

  if (subject?.url) {
    const c = chipFor(subject.url);

    if (c) {
      chips.push({ ...c, kind: 'subject' });
      seen.add(c.key);
    }
  }
  for (let i = urls.length - 1; i >= 0; i--) {
    const c = chipFor(urls[i]);

    if (c && !seen.has(c.key)) {
      seen.add(c.key);
      chips.push(c);
    }
  }
  const head = chips[0]?.kind === 'subject' ? [chips.shift()] : [];

  chips.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const all = [...head, ...chips];

  return { shown: all.slice(0, max), more: all.slice(max) };
}
