// The agent: what Heeler takes from the `agents` extension (window.__agents) and the few commands it
// runs in the agent pod itself.
//
// From the extension: the pod's name, namespace and container, the chat registry (list, start,
// rename, end, queue a first message) and the terminal component a chat is drawn with. Everything
// else - reading what the chats are doing, typing a prompt into one, waking one - is a command run
// in that pod here, so Heeler needs nothing from the extension beyond its public API.
import { podExec, toBase64 } from './k8s';
import { CHAT_READ, projectKey } from './chat-read.mjs';

const GLOBAL = '__agents';
const READY = 'agents:ready';
const PATH_LINE = '/workspace/.home/.local/bin:/usr/local/bin:/usr/bin:/bin';

/** The extension's API, waiting for it to load, or null when it never does. */
export function waitForAgents(timeoutMs = 20000) {
  const now = window[GLOBAL];

  if (now) {
    return Promise.resolve(now);
  }

  return new Promise((resolve) => {
    const done = (api) => {
      clearTimeout(timer);
      window.removeEventListener(READY, onReady);
      resolve(api || window[GLOBAL] || null);
    };
    const onReady = (ev) => done(ev.detail);
    const timer = setTimeout(() => done(null), timeoutMs);

    window.addEventListener(READY, onReady);
  });
}

async function target() {
  const api = await waitForAgents();

  if (!api) {
    throw new Error('The agents extension is not loaded');
  }
  const pod = await api.agent.pod();

  if (!pod) {
    throw new Error('The agent pod is not running');
  }

  return {
    namespace: api.agent.namespace, container: api.agent.container, pod
  };
}

/** argv run as the panes' user (uid 1000), with their HOME. */
function asUser(home, argv) {
  return ['setpriv', '--reuid=1000', '--regid=1000', '--init-groups', 'env', `HOME=${ home }`, `PATH=${ PATH_LINE }`, ...argv];
}

async function run(command, timeoutMs) {
  return podExec({
    ...(await target()), command, timeoutMs
  });
}

/** The argv a chat's pane runs: Cody's seed with our working directory, home and command tunnel. */
export function chatCommand(config, id, mode = 'claude') {
  const c = config.chats;

  return ['/bin/sh', '/seed/shell.sh', id, c.cwd, c.home, mode, c.shellPrefix || ''];
}

/** Every chat of every configured project. */
export async function listChats(config) {
  const api = await waitForAgents();

  if (!api) {
    return [];
  }
  const lists = await Promise.all(config.chats.listProjects.map((p) => api.agent.projectSessions(p).catch(() => [])));

  return lists.flat();
}

/** Start a chat with a title and an optional first message; answers its id. */
export async function startChat(config, title, prompt = '') {
  const api = await waitForAgents();

  if (!api) {
    throw new Error('The agents extension is not loaded');
  }

  return api.agent.startInProject(config.chats.project, title, prompt);
}

export async function renameChat(id, title) {
  return (await waitForAgents()).agent.rename(id, title);
}

/** End a chat: its pane and its record go, its transcript stays. */
export async function endChat(id) {
  return (await waitForAgents()).agent.end(id);
}

/** What every chat is doing (chat-read.mjs), by id. */
export async function readChats(config, ids) {
  if (!ids.length) {
    return {};
  }
  const c = config.chats;
  const { stdout } = await run(asUser(c.home, ['node', '-e', CHAT_READ, c.home, projectKey(c.cwd), '', ...ids]), 20000);

  try {
    return JSON.parse(stdout.trim() || '{}');
  } catch {
    return {};
  }
}

const SEND = `ID="$1"; T="$2"
tmux has-session -t "mc-$ID" 2>/dev/null || { echo asleep; exit 0; }
f=$(mktemp) || exit 1
printf %s "$T" | base64 -d > "$f"
tmux load-buffer -b "heeler-$ID" "$f" && tmux paste-buffer -p -d -b "heeler-$ID" -t "mc-$ID"
rm -f "$f"
sleep 0.6
tmux send-keys -t "mc-$ID" Enter
echo sent`;

/** Start a chat's pane with nobody attached, as the seed does after a restart. */
async function wake(config, id) {
  await run(chatCommand(config, id, 'start'), 30000);
}

/**
 * Say something in a chat, as if typed in its box. A chat whose pane is not running gets it as its
 * queued message and is woken, which reads it on the way up. Answers 'sent' or 'queued'.
 */
export async function sendToChat(config, id, text) {
  const { stdout } = await run(asUser(config.chats.home, ['sh', '-c', SEND, 'sh', id, toBase64(text)]), 20000);

  if (stdout.trim().endsWith('sent')) {
    return 'sent';
  }
  const api = await waitForAgents();

  await api.agent.queue(id, text);
  await wake(config, id);

  return 'queued';
}

const CLAIM = `ID="$1"; H="$2"; Q="$(dirname "$H")/.queue/$1"
[ -f "$Q" ] || { echo none; exit 0; }
made=$(setpriv --reuid=1000 --regid=1000 --init-groups env HOME="$H" tmux display-message -p -t "mc-$ID" '#{session_created}' 2>/dev/null)
[ -n "$made" ] || { echo waiting; exit 0; }
[ $(( $(date +%s) - made )) -ge 5 ] || { echo starting; exit 0; }
mv "$Q" "$Q.heeler" 2>/dev/null || { echo none; exit 0; }
rm -f "$Q.heeler"
echo claimed`;

/**
 * Make sure a new chat's first message is said. It waits as a file that the pane reads when it
 * starts; a pane that was already up when the file landed never reads it. So for about 45 s: if
 * the pane has been up 5 s and the file is still there, take it and type the message in.
 * Answers 'read', 'typed' or 'pending' (no pane yet; it reads the file whenever it starts).
 */
export async function ensureFirstMessage(config, id, text) {
  if (!String(text || '').trim()) {
    return 'read';
  }
  for (const ms of [4000, 4000, 5000, 7000, 10000, 15000]) {
    await new Promise((resolve) => setTimeout(resolve, ms));
    const { stdout } = await run(['sh', '-c', CLAIM, 'sh', id, config.chats.home], 15000).catch(() => ({ stdout: 'waiting' }));
    const state = stdout.trim().split('\n').pop();

    if (state === 'none') {
      return 'read';
    }
    if (state === 'claimed') {
      await sendToChat(config, id, text);

      return 'typed';
    }
  }

  return 'pending';
}
