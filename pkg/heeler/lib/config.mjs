// Heeler's configuration: which repositories, which GitHub lists, which prompts, and where chats run.
//
// Nothing here is read at run time except as the seed: the live configuration is the ConfigMap
// (store.mjs, CONFIG_MAP), edited from the page's Settings. A cluster with no ConfigMap gets these
// values written into one on first load, and from then on the ConfigMap is the only source.

/** Marcelo's doable-or-not check for an issue (2026-11-24), kept as he wrote it. */
const PICKUP_CHECK = `We should check this issue.
We want to see if it is doable or if we require more information.
Required information would be:
- If is a bug, it is reproducible?
- Is blocked by backend? We should avoid workarounds when checking on this.
- Design too complex would require a Designer. Normally a simple case is when we can copy another page UX.
- Too big, we need to check separately in details. Too many pages changed.
- Not enough information, too much for us to guess what we need. Almost no information.
After this analysis, we should decide if we are going to do or not.`;

/** "Work on it" (2026-11-24), kept as he wrote it. */
const WORK_ON_IT = `We should work on the UI.
Let's work on it.
Do an analysis what is the best UI/UX based on the usual patterns.
Check the backend feature, ins and out of the APIs to be able to work on it.
When creating the PR, remember to add the backend PR to the description with a checkbox and a link where we can the status.
After finished, check it all good using the review B process, if there is anything to change, change it.
Check with review process B again until it works perfectly. So loop on doing changes and applying.
After finished, check with the the training UI process where we create a presentation, so we can see what has been created.`;

/** "Review it" (2026-11-24), kept as he wrote it. */
const REVIEW_IT = `We should review this PR using process B.
After finishing the review B process, check the outcome and see if the points are true, make sure you can reproduce the problems.
After finished, check with the the training UI process where we create a presentation, so we can see what has been created. Share the link.
Create as well the review page with the comments. On the guided training UI process, connect the guide with the comments to help.
At the end of the message on the chat. Add if suggest Approved or Request Changes. Add the comments enumerated.
First run you can be strict if approves or not, second you can decrease the strictiness, and third one you can be more flexible`;

/** The first message of a chat started on a PR you review (2026-11-24), kept as he wrote it. */
const REVIEW_START = `We should review this PR using process B.
Let's work on it.
Do an analysis what is the best UI/UX based on the usual patterns.
Check the backend feature, ins and out of the APIs to be able to work on it.
After finishing the review B process, check the outcome and see if the points are true, make sure you can reproduce the problems.
After finished, check with the the training UI process where we create a presentation, so we can see what has been created. Share the link.
At the end of the message on the chat. Add if suggest Approved or Request Changes. Add the comments enumerated.
First run you can be strict if approves or not, second you can decrease the strictiness, and third one you can be more flexible`;

/**
 * The seed.
 *
 * - repos: what every list is limited to, and the second row of tabs in Find work.
 * - lists: Find work's first row of tabs. Each list is one or more GitHub searches (merged, the
 *   repos added to each); `opening` is the prompt a chat started from the list opens with ('' = none: the chat just starts).
 * - prompts: `button: true` ones are the chat header's buttons; `for` says on which chats (a chat
 *   about an issue, a pull request, or any). Placeholders: {about} ("This chat is about the <kind> <url> (<title>).", or nothing) {url} {title} {ref} {repo} {number}
 *   {kind} and {reviewRun} ("So far you have posted N reviews ... this is run N+1", for PRs).
 * - chats: where they run. `project` names new chats (p-<project>-<n>); `listProjects` are the
 *   projects whose chats the list shows; `cwd`, `home` and `shellPrefix` are the pane's argv.
 * - github: the Secret holding the .env, and the variable in it with the GitHub token.
 */
export const DEFAULT_CONFIG = Object.freeze({
  version: 1,
  repos:   [
    'rancher/dashboard',
    'rancher/rancher-ai-ui',
    'rancher/ui-configurable-views',
    'rancher/security-ui-exts',
    'rancher/ui-locales',
    'rancher/longhorn-ui-extension',
    'harvester/harvester-ui-extension',
    'harvester/harvester',
    'harvester/docs',
    'longhorn/longhorn-ui',
    'longhorn/longhorn',
  ],
  lists: [
    {
      id: 'reviews', label: 'Review requests', queries: ['is:pr is:open review-requested:@me archived:false'], opening: '',
    },
    {
      id: 'mine', label: 'My pull requests', queries: ['is:pr is:open author:@me archived:false', 'is:pr is:open assignee:@me archived:false'], opening: '',
    },
    {
      id: 'new-work', label: 'New work', queries: ['is:issue is:open assignee:@me -linked:pr archived:false'], opening: '',
    },
  ],
  prompts: [
    {
      id: 'work', label: 'Work on it', for: 'any', button: true, text: `{about}${ WORK_ON_IT }`,
    },
    {
      id: 'review', label: 'Review it', for: 'any', button: true, text: `{about}${ REVIEW_IT }{reviewRun}`,
    },
    {
      id: 'status', label: 'Where it stands', for: 'any', button: false, text: 'This chat is about the {kind} {url} ("{title}"). Read it, its comments and its latest activity, and tell me where it stands and what is waiting on me.',
    },
    {
      id: 'pickup', label: 'Check the issue', for: 'issue', button: false, text: `This chat is about the issue {url} ("{title}").\n\n${ PICKUP_CHECK }`,
    },
    {
      id: 'review-start', label: 'Start a review', for: 'pr', button: false, text: `This chat is about the pull request {url} ("{title}").\n\n${ REVIEW_START }{reviewRun}`,
    },
  ],
  chats: {
    project:      'heeler',
    listProjects: ['heeler', 'lte-duty'],
    cwd:          '/workspaces/.conversation/rancher-interrupt-duty',
    home:         '/workspace/.home',
    shellPrefix:  '/workspaces/.conversation/bin/conv-shell',
  },
  github: {
    secret:   { namespace: 'dev-system', name: 'conversation-env', key: '.env' },
    tokenVar: 'GH_TOKEN_DEV_EXTENSION',
  },
});

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const PROJECT_RE = /^[a-z0-9]([a-z0-9-]{0,40}[a-z0-9])?$/;
const FOR = ['any', 'issue', 'pr'];

const clone = (v) => JSON.parse(JSON.stringify(v));
const str = (v) => (typeof v === 'string' ? v : '');

/** A repository as GitHub writes it, or '' when it is not one. */
export function cleanRepo(value) {
  const repo = str(value).trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/+$/, '');

  return REPO_RE.test(repo) ? repo : '';
}

/** An id from a label: lower case, dashes. */
export function slug(text, taken = []) {
  const base = str(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'item';
  let id = base;
  let n = 2;

  while (taken.includes(id)) {
    id = `${ base }-${ n++ }`;
  }

  return id;
}

/**
 * The configuration with every field present and every value checked: anything missing or wrong
 * takes the seed's value, so a hand-edited ConfigMap can never leave the page without a field.
 * `problems` says what was replaced, for Settings to show.
 */
export function normalizeConfig(input) {
  const raw = input && typeof input === 'object' ? input : {};
  const seed = clone(DEFAULT_CONFIG);
  const problems = [];

  const repos = Array.isArray(raw.repos) ? [...new Set(raw.repos.map(cleanRepo).filter(Boolean))] : null;

  if (!repos) {
    problems.push('repos');
  }

  const lists = Array.isArray(raw.lists) ? raw.lists.map((l, i) => {
    const queries = (Array.isArray(l?.queries) ? l.queries : [l?.query]).map((q) => str(q).trim()).filter(Boolean);

    if (!queries.length) {
      return null;
    }

    return {
      id:      ID_RE.test(str(l.id)) ? l.id : `list-${ i + 1 }`,
      label:   str(l.label).trim() || `List ${ i + 1 }`,
      queries,
      opening: str(l.opening),
    };
  }).filter(Boolean) : null;

  if (!lists || !lists.length) {
    problems.push('lists');
  }

  const prompts = Array.isArray(raw.prompts) ? raw.prompts.map((p, i) => {
    if (!str(p?.text).trim()) {
      return null;
    }

    return {
      id:     ID_RE.test(str(p.id)) ? p.id : `prompt-${ i + 1 }`,
      label:  str(p.label).trim() || `Prompt ${ i + 1 }`,
      for:    FOR.includes(p.for) ? p.for : 'any',
      button: p.button === true,
      text:   str(p.text),
    };
  }).filter(Boolean) : null;

  if (!prompts) {
    problems.push('prompts');
  }

  const c = raw.chats && typeof raw.chats === 'object' ? raw.chats : {};
  const chats = {
    project:      PROJECT_RE.test(str(c.project)) ? c.project : seed.chats.project,
    listProjects: Array.isArray(c.listProjects) ? c.listProjects.filter((p) => PROJECT_RE.test(str(p))) : seed.chats.listProjects,
    cwd:          str(c.cwd).startsWith('/') ? c.cwd : seed.chats.cwd,
    home:         str(c.home).startsWith('/') ? c.home : seed.chats.home,
    shellPrefix:  typeof c.shellPrefix === 'string' ? c.shellPrefix : seed.chats.shellPrefix,
  };

  if (!chats.listProjects.includes(chats.project)) {
    chats.listProjects = [chats.project, ...chats.listProjects];
  }

  const g = raw.github && typeof raw.github === 'object' ? raw.github : {};
  const s = g.secret && typeof g.secret === 'object' ? g.secret : {};
  const github = {
    secret: {
      namespace: str(s.namespace) || seed.github.secret.namespace,
      name:      str(s.name) || seed.github.secret.name,
      key:       str(s.key) || seed.github.secret.key,
    },
    tokenVar: str(g.tokenVar) || seed.github.tokenVar,
  };

  return {
    config: {
      version: 1,
      repos:   repos || seed.repos,
      lists:   lists && lists.length ? lists : seed.lists,
      prompts: prompts || seed.prompts,
      chats,
      github,
    },
    problems,
  };
}

/** The prompts a chat's header offers as buttons: the ones for its kind, or every one for a chat about nothing. */
export function buttonPrompts(config, subject) {
  const kind = subject?.kind;

  return (config?.prompts || []).filter((p) => p.button && (!kind || p.for === 'any' || p.for === kind));
}

/** One prompt by id, or null. */
export function promptById(config, id) {
  return (config?.prompts || []).find((p) => p.id === id) || null;
}
