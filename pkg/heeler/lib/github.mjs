// GitHub, asked from the page with the token from the .env Secret.
//
// Every list is one or more searches (config.lists[].queries), each limited to the configured
// repositories by `repo:` qualifiers. GitHub caps a search at 256 characters, so the repositories
// are split across as many searches as it takes and the answers merged.

export const GITHUB_GRAPHQL = 'https://api.github.com/graphql';
export const QUERY_MAX = 256;
const PAGE = 50;
const PAGES = 4;

/** The value of one variable in a .env file's text, or ''. `export`, quotes and comments are understood. */
export function envValue(text, name) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);

    if (!m || m[1] !== name) {
      continue;
    }
    let v = m[2].trim();

    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith('\'') && v.endsWith('\''))) {
      v = v.slice(1, -1);
    } else {
      v = v.replace(/\s+#.*$/, '');
    }

    return v;
  }

  return '';
}

/**
 * The searches one query becomes: the query plus as many `repo:` qualifiers as fit under GitHub's
 * cap, repeated until every repository is in one. No repositories means the query as it is.
 */
export function searchesFor(query, repos, max = QUERY_MAX) {
  const base = String(query || '').trim();

  if (!repos || !repos.length) {
    return [base];
  }
  const out = [];
  let cur = base;
  let count = 0;

  for (const repo of repos) {
    const part = ` repo:${ repo }`;

    if (count && (cur + part).length > max) {
      out.push(cur);
      cur = base;
      count = 0;
    }
    cur += part;
    count++;
  }
  out.push(cur);

  return out;
}

/** The searches a list makes. */
export function listSearches(list, repos) {
  return (list?.queries || []).flatMap((q) => searchesFor(q, repos));
}

export const SEARCH_QUERY = `query($q: String!, $after: String) {
  search(type: ISSUE, query: $q, first: ${ PAGE }, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      __typename
      ... on PullRequest {
        number title url isDraft createdAt updatedAt reviewDecision
        author { login }
        repository { nameWithOwner }
        comments { totalCount }
        labels(first: 6) { nodes { name color } }
        milestone { title }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
      ... on Issue {
        number title url createdAt updatedAt
        author { login }
        repository { nameWithOwner }
        comments { totalCount }
        labels(first: 6) { nodes { name color } }
        milestone { title }
      }
    }
  }
}`;

/** One row from a search node, or null for anything that is not a PR or an issue. */
export function shapeNode(node) {
  if (!node || (node.__typename !== 'PullRequest' && node.__typename !== 'Issue')) {
    return null;
  }
  const pr = node.__typename === 'PullRequest';
  const rollup = pr ? node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state || '' : '';

  return {
    kind:      pr ? 'pr' : 'issue',
    repo:      node.repository?.nameWithOwner || '',
    number:    node.number,
    title:     node.title || '',
    url:       node.url || '',
    author:    node.author?.login || '',
    draft:     pr ? !!node.isDraft : false,
    updatedAt: node.updatedAt || '',
    createdAt: node.createdAt || '',
    comments:  node.comments?.totalCount || 0,
    labels:    (node.labels?.nodes || []).map((l) => ({ name: l.name, color: l.color })),
    milestone: node.milestone?.title || '',
    checks:    { SUCCESS: 'pass', FAILURE: 'fail', ERROR: 'fail', PENDING: 'pending', EXPECTED: 'pending' }[rollup] || '',
    review:    pr ? ({ APPROVED: 'approved', CHANGES_REQUESTED: 'changes', REVIEW_REQUIRED: 'required' }[node.reviewDecision] || '') : '',
  };
}

/** Rows from several searches as one list: each subject once, newest first. */
export function mergeRows(answers) {
  const seen = new Map();

  for (const rows of answers) {
    for (const row of rows || []) {
      const key = `${ row.repo }#${ row.number }`;

      if (row.repo && !seen.has(key)) {
        seen.set(key, row);
      }
    }
  }

  return [...seen.values()].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

/** The second row of tabs: All, then every configured repository with its count (0 included). */
export function repoTabs(rows, repos) {
  const counts = {};

  for (const row of rows) {
    counts[row.repo] = (counts[row.repo] || 0) + 1;
  }
  const extra = Object.keys(counts).filter((r) => !repos.includes(r)).sort();

  return [
    { id: '', label: 'All', count: rows.length },
    ...[...repos, ...extra].map((repo) => ({ id: repo, label: repo.split('/').pop(), title: repo, count: counts[repo] || 0 })),
  ];
}

/** Rows of one repository ('' = all) matching a search text (title, number, author, labels). */
export function filterRows(rows, repo = '', text = '') {
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);

  return rows.filter((row) => {
    if (repo && row.repo !== repo) {
      return false;
    }
    if (!words.length) {
      return true;
    }
    const hay = `${ row.title } #${ row.number } ${ row.repo } ${ row.author } ${ row.labels.map((l) => l.name).join(' ') } ${ row.milestone }`.toLowerCase();

    return words.every((w) => hay.includes(w));
  });
}

/** Ask GitHub's GraphQL API. Throws with GitHub's own message on an error. */
export async function graphql(token, query, variables, fetchImpl = fetch) {
  if (!token) {
    throw new Error('No GitHub token: check the Secret and the token variable in Settings.');
  }
  const res = await fetchImpl(GITHUB_GRAPHQL, {
    method:  'POST',
    headers: { Authorization: `bearer ${ token }`, 'Content-Type': 'application/json' },
    body:    JSON.stringify({ query, variables }),
  });
  const body = await res.json().catch(() => null);

  if (!res.ok || !body || body.errors?.length) {
    const msg = body?.errors?.[0]?.message || body?.message || `GitHub answered ${ res.status }`;

    throw new Error(msg);
  }

  return body.data;
}

/** Every row of one search, up to PAGES pages. */
export async function searchRows(token, q, fetchImpl = fetch) {
  const rows = [];
  let after = null;

  for (let page = 0; page < PAGES; page++) {
    const data = await graphql(token, SEARCH_QUERY, { q, after }, fetchImpl);
    const s = data.search;

    rows.push(...(s.nodes || []).map(shapeNode).filter(Boolean));
    if (!s.pageInfo?.hasNextPage) {
      break;
    }
    after = s.pageInfo.endCursor;
  }

  return rows;
}

/** One list's rows: its searches, three at a time, merged. */
export async function listRows(token, list, repos, fetchImpl = fetch) {
  const searches = listSearches(list, repos);
  const answers = new Array(searches.length);
  let next = 0;

  async function worker() {
    while (next < searches.length) {
      const i = next++;

      answers[i] = await searchRows(token, searches[i], fetchImpl);
    }
  }
  await Promise.all([worker(), worker(), worker()]);

  return mergeRows(answers);
}

const REVIEWS_QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviews(last: 100) { nodes { state body author { login } comments(first: 1) { nodes { replyTo { id } } } } }
    }
  }
}`;

/**
 * How many reviews the token's owner posted, as GitHub counts what a person did: a pending review
 * and a reply in a thread (a COMMENTED review with no text whose comment answers another) are not.
 */
export function countMyReviews(data) {
  const me = data?.viewer?.login;
  const nodes = data?.repository?.pullRequest?.reviews?.nodes || [];

  return nodes.filter((r) => r.author?.login === me && r.state !== 'PENDING' &&
    !(r.state === 'COMMENTED' && !String(r.body || '').trim() && r.comments?.nodes?.[0]?.replyTo)).length;
}

/** The number of reviews you posted on a PR, or null when GitHub could not say. */
export async function myReviewCount(token, subject, fetchImpl = fetch) {
  if (subject?.kind !== 'pr') {
    return null;
  }
  const [owner, name] = subject.repo.split('/');

  try {
    return countMyReviews(await graphql(token, REVIEWS_QUERY, { owner, name, number: subject.number }, fetchImpl));
  } catch {
    return null;
  }
}
