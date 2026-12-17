// The script the page runs in the agent pod (`node -e`, as the panes' user) to learn, for every
// chat at once, what it is doing and what it said. Kept as a module so tests run it as the pod does.
//
// argv: <home> <project key> <command hint> <chat id>...
//   home         the panes' HOME (claude's transcripts are under <home>/.claude/projects/<key>)
//   project key  the chats' working directory with every / and . turned into -
//   command hint unused today; kept so the argv shape can grow without breaking old pages
// Prints JSON by chat id:
//   state   asleep (no pane) | input (a question waits for you) | working | idle (its turn ended)
//   first   the first thing a person said, up to 600 characters
//   said    the last thing a person said `{ text, at }`, up to 1500 characters, or null
//   urls    URLs and owner/repo#n references in the messages (never tool output), oldest first
//   now     what it did last `{ text, at }`: the tool it called, or the first line it wrote
//   step    the to-do item in progress, or ''
//   last    when it last moved (ISO): the newest message, or when the chat was made
//   tasks   background agents and commands launched and not finished yet
//   procs   commands running under its claude right now
//
// A chat's transcript is found by the id its pane recorded (<home>/../sessions/<id>.id). Parsed
// transcripts are cached by size and modification time in <home>/../.heeler/read-cache-v3.json (the version changes with the rules), so a
// poll re-reads only the chats that moved.
export const CHAT_READ = String.raw`
const fs = require('fs');
const cp = require('child_process');
const [home, projKey, , ...ids] = process.argv.slice(1);
const root = home.replace(/\/[^/]+$/, '');
const sessions = root + '/sessions/';
const cacheFile = root + '/.heeler/read-cache-v3.json';
const URL_RE = /https?:\/\/[^\s<>()"'` + '`' + String.raw`[\]{}|\\^]+/g;
const TRAIL = /[.,;:!?*_~>]+$/;
const REF_RE = /(?:^|[\s(\[])([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#(\d+)\b/g;
const SIX_H = 6 * 3600 * 1000;
const now = Date.now();
let cache = {};
try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (e) {}
const run = (cmd) => { try { return cp.execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 4000 }); } catch (e) { return ''; } };
const short = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const base = (p) => String(p || '').split('/').filter(Boolean).pop() || '';
const textOf = (c) => typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b && b.type === 'text').map((b) => b.text || '').join('\n') : '';
const resultText = (b) => typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((x) => (x && x.text) || '').join('\n') : '';
function toolText(b) {
  const i = b.input || {};
  switch (b.name) {
    case 'Bash': return i.description ? short(i.description, 120) : '$ ' + short(String(i.command || '').split('\n')[0], 100);
    case 'Read': return 'Reading ' + base(i.file_path);
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return 'Editing ' + base(i.file_path || i.notebook_path);
    case 'Write': return 'Writing ' + base(i.file_path);
    case 'Grep': return 'Searching for "' + short(i.pattern, 60) + '"';
    case 'Glob': return 'Looking for ' + short(i.pattern, 60);
    case 'WebFetch': return 'Reading ' + short(i.url, 60);
    case 'WebSearch': return 'Searching the web: ' + short(i.query, 80);
    case 'Task': case 'Agent': return 'Agent: ' + short(i.description || i.prompt, 100);
    case 'AskUserQuestion': return 'Asking: ' + short(((i.questions || [])[0] || {}).question, 120);
    case 'ExitPlanMode': return 'Waiting for the plan to be approved';
    case 'Skill': return 'Using the ' + short(i.skill || i.command, 40) + ' skill';
    default: return String(b.name || 'a tool').replace(/^mcp__.+?__/, '');
  }
}
function parse(lines) {
  const p = { first: '', said: null, urls: [], now: null, step: '', last: '', lastRole: '', lastStop: '', open: {}, launched: {}, done: {} };
  for (const line of lines) {
    if (!line) continue;
    let e; try { e = JSON.parse(line); } catch (x) { continue; }
    if ((e.type !== 'user' && e.type !== 'assistant') || e.isSidechain) continue;
    const c = e.message && e.message.content;
    const at = e.timestamp || '';
    if (at > p.last) p.last = at;
    if (e.isMeta) continue;
    if (e.type === 'assistant' && Array.isArray(c)) {
      p.lastRole = 'assistant';
      p.lastStop = (e.message && e.message.stop_reason) || '';
      for (const b of c) {
        if (!b) continue;
        if (b.type === 'tool_use') {
          if (b.name === 'TodoWrite') { const d = ((b.input || {}).todos || []).find((t) => t && t.status === 'in_progress'); p.step = d ? short(d.activeForm || d.content, 120) : ''; continue; }
          p.open[b.id] = b.name;
          p.now = { text: toolText(b), at };
        } else if (b.type === 'text' && String(b.text || '').trim()) {
          p.now = { text: short(String(b.text).trim().split('\n').find((l) => l.trim()).replace(/^[#>*\s-]+/, ''), 140), at };
        }
      }
      continue;
    }
    p.lastRole = 'user';
    p.lastStop = '';
    if (Array.isArray(c) && c.some((b) => b && b.type === 'tool_result')) {
      for (const b of c) {
        if (!b || b.type !== 'tool_result') continue;
        delete p.open[b.tool_use_id];
        const t = resultText(b);
        const m = /agentId: ([A-Za-z0-9]+)/.exec(t) || /running in background with ID: ([A-Za-z0-9]+)/.exec(t);
        if (m) p.launched[m[1]] = at;
      }
      continue;
    }
    const text = textOf(c);
    for (const m of text.matchAll(/<task-id>([A-Za-z0-9]+)<\/task-id>[\s\S]*?<status>/g)) p.done[m[1]] = 1;
    if (!text || /^\s*</.test(text)) continue;
    if (!p.first) p.first = text.slice(0, 600);
    // An interruption is the person stopping the turn: nothing is coming after it.
    if (/^\s*\[Request interrupted/.test(text)) { p.lastRole = 'interrupted'; continue; }
    p.said = { text: text.trim().slice(0, 1500), at };
    for (const u of text.match(URL_RE) || []) { const url = u.replace(TRAIL, ''); if (url) p.urls.push(url); }
    for (const m of text.matchAll(REF_RE)) p.urls.push('https://github.com/' + m[1] + '/issues/' + m[2]);
    p.urls = p.urls.slice(-200);
  }
  return p;
}
const panes = {};
for (const l of run("tmux list-panes -a -F '#{session_name} #{pane_pid}'").split('\n')) { const [s, pid] = l.split(' '); if (s && s.startsWith('mc-')) panes[s.slice(3)] = Number(pid); }
const kids = {};
const args = {};
for (const l of run('ps -eo pid=,ppid=,args=').split('\n')) { const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l); if (!m) continue; (kids[m[2]] = kids[m[2]] || []).push(Number(m[1])); args[m[1]] = m[3]; }
const below = (pid) => { const out = []; const todo = [...(kids[pid] || [])]; while (todo.length) { const p = todo.pop(); out.push(p); todo.push(...(kids[p] || [])); } return out; };
function procsOf(panePid) {
  if (!panePid) return 0;
  const claude = below(panePid).find((p) => /^(\S*\/)?claude(\s|$)/.test(args[p] || ''));
  if (!claude) return 0;
  return below(claude).filter((p) => !/mcp|MainThread|^(\S*\/)?claude(\s|$)/.test(args[p] || '')).length;
}
const out = {};
const keep = {};
for (const id of ids) {
  if (!/^[A-Za-z0-9_.-]+$/.test(id)) continue;
  const alive = id in panes;
  let madeAt = '';
  try { const st = fs.statSync(sessions + id); madeAt = new Date(st.birthtimeMs || st.mtimeMs).toISOString(); } catch (e) {}
  let queued = false;
  // A first message waiting to be read means "starting" only for a few minutes: one that was never
  // read (a pane that came up before the file landed) stays there for good.
  try { const q = fs.statSync(root + '/.queue/' + id); queued = q.isFile() && now - q.mtimeMs < 300000; } catch (e) {}
  let uuid = '';
  try { uuid = fs.readFileSync(sessions + id + '.id', 'utf8').trim(); } catch (e) {}
  let p = null;
  let recent = false;
  if (/^[0-9a-f-]{36}$/.test(uuid)) {
    const file = home + '/.claude/projects/' + projKey + '/' + uuid + '.jsonl';
    let st = null;
    try { st = fs.statSync(file); } catch (e) {}
    if (st) {
      const hit = cache[uuid];
      p = hit && hit.size === st.size && hit.mtime === st.mtimeMs ? hit.p : parse(fs.readFileSync(file, 'utf8').split('\n'));
      keep[uuid] = { size: st.size, mtime: st.mtimeMs, p };
      // A message is written whole, so its time says when the chat last moved. The file's own time
      // also moves when claude restarts and appends its settings, which is not work.
      recent = now - Date.parse(p.last || 0) < 45000;
      try { for (const f of fs.readdirSync(file.slice(0, -6) + '/subagents')) { if (now - fs.statSync(file.slice(0, -6) + '/subagents/' + f).mtimeMs < 45000) { recent = true; break; } } } catch (e) {}
    }
  }
  p = p || { first: '', said: null, urls: [], now: null, step: '', last: '', lastRole: '', lastStop: '', open: {}, launched: {}, done: {} };
  const openNames = Object.values(p.open);
  const tasks = Object.entries(p.launched).filter(([t, at]) => !p.done[t] && now - Date.parse(at || 0) < SIX_H).length;
  const procs = alive ? procsOf(panes[id]) : 0;
  // An unanswered message or an unfinished tool call is work only while it is fresh: claude that
  // was stopped or restarted mid-turn leaves either behind for good. Commands, background tasks and
  // a transcript still being written say "working" at any age.
  const fresh = now - Date.parse(p.last || 0) < 1800000;
  let state = 'idle';
  if (!alive) state = queued ? 'working' : 'asleep';
  else if (openNames.some((n) => n === 'AskUserQuestion' || n === 'ExitPlanMode')) state = 'input';
  // A reply that ended the turn (stop_reason end_turn) means it's your turn now, however recent; only
  // commands or background agents still running after it keep the chat working.
  else if (queued || procs || tasks || (!(p.lastRole === 'assistant' && p.lastStop === 'end_turn') && (recent || (fresh && (openNames.length || p.lastRole === 'user'))))) state = 'working';
  out[id] = { state, first: p.first, said: p.said, urls: p.urls, now: p.now, step: p.step, last: p.last || madeAt, tasks, procs };
}
try { fs.mkdirSync(root + '/.heeler', { recursive: true }); fs.writeFileSync(cacheFile + '.tmp', JSON.stringify(keep)); fs.renameSync(cacheFile + '.tmp', cacheFile); } catch (e) {}
process.stdout.write(JSON.stringify(out));
`;

/** The transcript directory's key for a working directory, as claude spells it. */
export function projectKey(cwd) {
  return String(cwd || '').replace(/[/.]/g, '-');
}

/** What to show as a chat's "doing" line: only a working chat or one waiting for you has one. */
export function doingText(read) {
  if (!read || (read.state !== 'working' && read.state !== 'input')) {
    return '';
  }
  const now = read.now?.text || '';
  const step = read.step || '';

  if (read.state === 'input') {
    return now;
  }
  if (step && now && step !== now) {
    return `${ step } — ${ now }`;
  }

  return step || now || (read.tasks ? `${ read.tasks } background task${ read.tasks === 1 ? '' : 's' } running` : '');
}
