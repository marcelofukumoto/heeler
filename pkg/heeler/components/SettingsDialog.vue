<script>
// Settings: everything Heeler is configured with, saved to its ConfigMap.
import HIcon from './HIcon.vue';
import { DEFAULT_CONFIG, cleanRepo, slug } from '../lib/config.mjs';
import { searchesFor } from '../lib/github.mjs';

const TABS = [
  { id: 'repos', label: 'Repositories' },
  { id: 'lists', label: 'Lists' },
  { id: 'prompts', label: 'Prompts' },
  { id: 'chats', label: 'Chats & GitHub' },
];
const PROJECT_RE = /^[a-z0-9]([a-z0-9-]{0,40}[a-z0-9])?$/;

function editable(config) {
  const c = JSON.parse(JSON.stringify(config));

  return {
    ...c,
    lists:        c.lists.map((l) => ({ ...l, queriesText: l.queries.join('\n') })),
    listProjects: c.chats.listProjects.join(', '),
  };
}

export default {
  name:       'SettingsDialog',
  components: { HIcon },
  props:      {
    config:   { type: Object, required: true },
    problems: { type: Array, default: () => [] },
    tab:      { type: String, default: 'repos' },
    saving:   { type: Boolean, default: false },
    error:    { type: String, default: '' },
  },
  emits: ['close', 'save'],

  data() {
    return {
      tabs: TABS, on: this.tab, draft: editable(this.config), newRepo: '', confirmReset: false,
    };
  },

  computed: {
    newRepos() {
      return this.newRepo.split(/[\s,]+/).filter(Boolean);
    },
    newRepoBad() {
      return this.newRepos.some((r) => !cleanRepo(r));
    },
    promptIds() {
      return this.draft.prompts.map((p) => p.id);
    },
    errors() {
      const e = {
        repos: {}, lists: {}, prompts: {}, chats: {},
      };

      this.draft.lists.forEach((l, i) => {
        if (!l.label.trim()) {
          e.lists[`${ i }.label`] = 'Give the list a name.';
        }
        const lines = l.queriesText.split('\n').map((s) => s.trim()).filter(Boolean);

        if (!lines.length) {
          e.lists[`${ i }.queries`] = 'At least one GitHub search.';
        } else if (lines.some((q) => q.length > 200)) {
          e.lists[`${ i }.queries`] = 'Keep each search under 200 characters: the repositories are added to it.';
        }
        if (l.opening && !this.promptIds.includes(l.opening)) {
          e.lists[`${ i }.opening`] = 'That prompt no longer exists.';
        }
      });
      const seen = new Set();

      this.draft.prompts.forEach((p, i) => {
        if (!p.label.trim()) {
          e.prompts[`${ i }.label`] = 'Give the prompt a name.';
        }
        if (!p.text.trim()) {
          e.prompts[`${ i }.text`] = 'The prompt needs text.';
        }
        if (seen.has(p.id)) {
          e.prompts[`${ i }.label`] = 'Two prompts share this name.';
        }
        seen.add(p.id);
      });
      const c = this.draft.chats;

      if (!PROJECT_RE.test(c.project)) {
        e.chats.project = 'Lower-case letters, digits and dashes.';
      }
      if (this.projects.some((p) => !PROJECT_RE.test(p))) {
        e.chats.listProjects = 'Comma-separated project names: lower-case letters, digits and dashes.';
      }
      for (const k of ['cwd', 'home']) {
        if (!c[k].startsWith('/')) {
          e.chats[k] = 'An absolute path.';
        }
      }
      const g = this.draft.github;

      for (const [k, v] of [['secretNamespace', g.secret.namespace], ['secretName', g.secret.name], ['secretKey', g.secret.key], ['tokenVar', g.tokenVar]]) {
        if (!String(v || '').trim()) {
          e.chats[k] = 'Required.';
        }
      }

      return e;
    },
    projects() {
      return this.draft.listProjects.split(/[\s,]+/).filter(Boolean);
    },
    invalid() {
      return Object.values(this.errors).some((t) => Object.keys(t).length);
    },
    searchCount() {
      return this.draft.lists.reduce((n, l) => n + l.queriesText.split('\n').filter((s) => s.trim()).reduce((m, q) => m + searchesFor(q, this.draft.repos).length, 0), 0);
    },
  },

  methods: {
    tabBad(id) {
      return Object.keys(this.errors[id] || {}).length > 0;
    },
    err(tab, key) {
      return this.errors[tab][key] || '';
    },
    addRepos() {
      if (this.newRepoBad || !this.newRepos.length) {
        return;
      }
      for (const r of this.newRepos.map(cleanRepo)) {
        if (!this.draft.repos.includes(r)) {
          this.draft.repos.push(r);
        }
      }
      this.newRepo = '';
    },
    move(arr, i, by) {
      const j = i + by;

      if (j < 0 || j >= arr.length) {
        return;
      }
      const [x] = arr.splice(i, 1);

      arr.splice(j, 0, x);
    },
    addList() {
      this.draft.lists.push({
        id: slug('list', this.draft.lists.map((l) => l.id)), label: '', queriesText: '', opening: '',
      });
    },
    addPrompt() {
      this.draft.prompts.push({
        id: slug('prompt', this.promptIds), label: '', for: 'any', button: true, text: '',
      });
    },
    renamePrompt(p, label) {
      const old = p.id;

      p.label = label;
      p.id = slug(label, this.promptIds.filter((id) => id !== old));
      for (const l of this.draft.lists) {
        if (l.opening === old) {
          l.opening = p.id;
        }
      }
    },
    reset() {
      this.draft = editable(DEFAULT_CONFIG);
      this.confirmReset = false;
    },
    save() {
      if (this.invalid) {
        return;
      }
      const d = this.draft;

      this.$emit('save', {
        version: 1,
        repos:   d.repos,
        lists:   d.lists.map((l) => ({
          id: l.id, label: l.label.trim(), queries: l.queriesText.split('\n').map((s) => s.trim()).filter(Boolean), opening: l.opening,
        })),
        prompts: d.prompts.map((p) => ({ ...p, label: p.label.trim() })),
        chats:   { ...d.chats, listProjects: this.projects },
        github:  d.github,
      });
    },
  },
};
</script>

<template>
  <div
    class="hl-modal-back"
    @click.self="$emit('close')"
    @keydown.esc="$emit('close')"
  >
    <div
      class="hl-modal st"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <div class="hl-modal__head">
        <HIcon name="gear" />
        <h2 class="hl-modal__title">
          Settings
        </h2>
        <button
          class="hl-btn hl-btn--ghost"
          aria-label="Close"
          @click="$emit('close')"
        >
          <HIcon name="close" />
        </button>
      </div>

      <nav class="hl-tabs st__tabs">
        <button
          v-for="t in tabs"
          :key="t.id"
          :class="['hl-tab', { 'hl-tab--on': on === t.id }]"
          @click="on = t.id"
        >
          {{ t.label }}
          <span
            v-if="tabBad(t.id)"
            class="st__bad-mark"
            title="Something here needs fixing"
          />
        </button>
      </nav>

      <div class="st__body">
        <p
          v-if="problems.length"
          class="st__note"
        >
          The saved settings had a problem with {{ problems.join(', ') }}; the defaults are shown for those. Save to keep them.
        </p>

        <!-- Repositories -->
        <section v-if="on === 'repos'">
          <p class="hl-muted st__help">
            Every list in Find work is limited to these, and each one is a tab there.
          </p>
          <ul class="st__repos">
            <li
              v-for="(r, i) in draft.repos"
              :key="r"
              class="st__repo"
            >
              <a
                :href="`https://github.com/${ r }`"
                target="_blank"
                rel="noopener noreferrer"
              >{{ r }}</a>
              <span class="st__row-actions">
                <button
                  class="hl-btn hl-btn--ghost hl-btn--small"
                  :disabled="i === 0"
                  aria-label="Move up"
                  @click="move(draft.repos, i, -1)"
                >↑</button>
                <button
                  class="hl-btn hl-btn--ghost hl-btn--small"
                  :disabled="i === draft.repos.length - 1"
                  aria-label="Move down"
                  @click="move(draft.repos, i, 1)"
                >↓</button>
                <button
                  class="hl-btn hl-btn--ghost hl-btn--small hl-btn--danger"
                  :aria-label="`Remove ${ r }`"
                  @click="draft.repos.splice(i, 1)"
                >
                  <HIcon name="close" />
                </button>
              </span>
            </li>
          </ul>
          <div class="st__add">
            <input
              v-model="newRepo"
              :class="['hl-field', { 'hl-field--bad': newRepoBad }]"
              placeholder="owner/repo (several: separate with spaces or commas)"
              aria-label="Repository to add"
              @keydown.enter="addRepos"
            >
            <button
              class="hl-btn hl-btn--soft"
              :disabled="!newRepos.length || newRepoBad"
              @click="addRepos"
            >
              <HIcon name="plus" /> Add
            </button>
          </div>
          <p
            v-if="newRepoBad"
            class="hl-error st__field-err"
          >
            Write each as owner/repo, or paste its GitHub URL.
          </p>
          <p class="hl-muted st__help">
            {{ draft.repos.length }} repositories → {{ searchCount }} GitHub searches for all lists (a search holds about 8 repositories).
          </p>
        </section>

        <!-- Lists -->
        <section v-if="on === 'lists'">
          <p class="hl-muted st__help">
            The tabs of Find work. Each is one or more GitHub searches, merged; the repositories are added to every search. <code>@me</code> is the token's owner.
          </p>
          <div
            v-for="(l, i) in draft.lists"
            :key="l.id"
            class="st__card"
          >
            <div class="st__card-head">
              <input
                v-model="l.label"
                :class="['hl-field', 'st__name', { 'hl-field--bad': err('lists', `${ i }.label`) }]"
                placeholder="List name"
                aria-label="List name"
              >
              <span class="st__row-actions">
                <button
                  class="hl-btn hl-btn--ghost hl-btn--small"
                  :disabled="i === 0"
                  aria-label="Move up"
                  @click="move(draft.lists, i, -1)"
                >↑</button>
                <button
                  class="hl-btn hl-btn--ghost hl-btn--small"
                  :disabled="i === draft.lists.length - 1"
                  aria-label="Move down"
                  @click="move(draft.lists, i, 1)"
                >↓</button>
                <button
                  class="hl-btn hl-btn--ghost hl-btn--small hl-btn--danger"
                  :disabled="draft.lists.length === 1"
                  @click="draft.lists.splice(i, 1)"
                >Remove</button>
              </span>
            </div>
            <p
              v-if="err('lists', `${ i }.label`)"
              class="hl-error st__field-err"
            >
              {{ err('lists', `${ i }.label`) }}
            </p>
            <label class="st__label">GitHub searches, one per line</label>
            <textarea
              v-model="l.queriesText"
              :class="['hl-field', 'st__queries', { 'hl-field--bad': err('lists', `${ i }.queries`) }]"
              rows="2"
              placeholder="is:pr is:open review-requested:@me archived:false"
            />
            <p
              v-if="err('lists', `${ i }.queries`)"
              class="hl-error st__field-err"
            >
              {{ err('lists', `${ i }.queries`) }}
            </p>
            <label class="st__label">A chat started from this list opens with</label>
            <select
              v-model="l.opening"
              :class="['hl-field', 'st__select', { 'hl-field--bad': err('lists', `${ i }.opening`) }]"
            >
              <option value="">
                Nothing (an empty chat)
              </option>
              <option
                v-for="p in draft.prompts"
                :key="p.id"
                :value="p.id"
              >
                {{ p.label || p.id }}
              </option>
            </select>
            <p
              v-if="err('lists', `${ i }.opening`)"
              class="hl-error st__field-err"
            >
              {{ err('lists', `${ i }.opening`) }}
            </p>
          </div>
          <button
            class="hl-btn hl-btn--soft"
            @click="addList"
          >
            <HIcon name="plus" /> Add a list
          </button>
        </section>

        <!-- Prompts -->
        <section v-if="on === 'prompts'">
          <p class="hl-muted st__help">
            Buttons in a chat's header, and what chats started from Find work open with. Placeholders:
            <code>{about}</code> ("This chat is about the pull request … (title).", or nothing) <code>{url}</code> <code>{title}</code> <code>{ref}</code> <code>{repo}</code> <code>{number}</code> <code>{kind}</code>
            and <code>{reviewRun}</code> (how many reviews you posted on the PR, so which run this is).
          </p>
          <div
            v-for="(p, i) in draft.prompts"
            :key="i"
            class="st__card"
          >
            <div class="st__card-head">
              <input
                :value="p.label"
                :class="['hl-field', 'st__name', { 'hl-field--bad': err('prompts', `${ i }.label`) }]"
                placeholder="Prompt name"
                aria-label="Prompt name"
                @input="renamePrompt(p, $event.target.value)"
              >
              <select
                v-model="p.for"
                class="hl-field st__for"
                aria-label="Which chats"
              >
                <option value="any">
                  Any chat
                </option>
                <option value="issue">
                  Chats about an issue
                </option>
                <option value="pr">
                  Chats about a pull request
                </option>
              </select>
              <label class="st__check">
                <input
                  v-model="p.button"
                  type="checkbox"
                > Button in the chat header
              </label>
              <button
                class="hl-btn hl-btn--ghost hl-btn--small hl-btn--danger"
                @click="draft.prompts.splice(i, 1)"
              >
                Remove
              </button>
            </div>
            <p
              v-if="err('prompts', `${ i }.label`)"
              class="hl-error st__field-err"
            >
              {{ err('prompts', `${ i }.label`) }}
            </p>
            <textarea
              v-model="p.text"
              :class="['hl-field', 'st__prompt', { 'hl-field--bad': err('prompts', `${ i }.text`) }]"
              rows="10"
            />
            <p
              v-if="err('prompts', `${ i }.text`)"
              class="hl-error st__field-err"
            >
              {{ err('prompts', `${ i }.text`) }}
            </p>
          </div>
          <button
            class="hl-btn hl-btn--soft"
            @click="addPrompt"
          >
            <HIcon name="plus" /> Add a prompt
          </button>
        </section>

        <!-- Chats & GitHub -->
        <section
          v-if="on === 'chats'"
          class="st__grid"
        >
          <p class="hl-muted st__help st__wide">
            Where chats run in the agent pod, and where the GitHub token comes from.
          </p>
          <label class="st__label">New chats' project (ids p-&lt;project&gt;-N)</label>
          <div>
            <input
              v-model="draft.chats.project"
              :class="['hl-field', { 'hl-field--bad': err('chats', 'project') }]"
            >
            <p class="hl-error st__field-err">
              {{ err('chats', 'project') }}
            </p>
          </div>
          <label class="st__label">Projects whose chats are listed</label>
          <div>
            <input
              v-model="draft.listProjects"
              :class="['hl-field', { 'hl-field--bad': err('chats', 'listProjects') }]"
            >
            <p class="hl-error st__field-err">
              {{ err('chats', 'listProjects') }}
            </p>
          </div>
          <label class="st__label">Working directory</label>
          <div>
            <input
              v-model="draft.chats.cwd"
              :class="['hl-field', { 'hl-field--bad': err('chats', 'cwd') }]"
            >
            <p class="hl-error st__field-err">
              {{ err('chats', 'cwd') }}
            </p>
          </div>
          <label class="st__label">Claude home</label>
          <div>
            <input
              v-model="draft.chats.home"
              :class="['hl-field', { 'hl-field--bad': err('chats', 'home') }]"
            >
            <p class="hl-error st__field-err">
              {{ err('chats', 'home') }}
            </p>
          </div>
          <label class="st__label">Command tunnel (CLAUDE_CODE_SHELL_PREFIX, may be empty)</label>
          <div>
            <input
              v-model="draft.chats.shellPrefix"
              class="hl-field"
            >
          </div>
          <label class="st__label">Secret with the .env (namespace / name / key)</label>
          <div class="st__triple">
            <input
              v-model="draft.github.secret.namespace"
              :class="['hl-field', { 'hl-field--bad': err('chats', 'secretNamespace') }]"
              aria-label="Secret namespace"
            >
            <input
              v-model="draft.github.secret.name"
              :class="['hl-field', { 'hl-field--bad': err('chats', 'secretName') }]"
              aria-label="Secret name"
            >
            <input
              v-model="draft.github.secret.key"
              :class="['hl-field', { 'hl-field--bad': err('chats', 'secretKey') }]"
              aria-label="Secret key"
            >
          </div>
          <label class="st__label">Variable in the .env with the GitHub token</label>
          <div>
            <input
              v-model="draft.github.tokenVar"
              :class="['hl-field', { 'hl-field--bad': err('chats', 'tokenVar') }]"
            >
            <p class="hl-error st__field-err">
              {{ err('chats', 'tokenVar') }}
            </p>
          </div>
        </section>
      </div>

      <div class="hl-modal__foot">
        <span
          v-if="!confirmReset"
          class="st__reset"
        >
          <button
            class="hl-btn hl-btn--ghost hl-btn--small"
            @click="confirmReset = true"
          >Reset to defaults</button>
        </span>
        <span
          v-else
          class="st__reset"
        >
          Replace every setting with the defaults?
          <button
            class="hl-btn hl-btn--small hl-btn--danger"
            @click="reset"
          >Reset</button>
          <button
            class="hl-btn hl-btn--small"
            @click="confirmReset = false"
          >Keep</button>
        </span>
        <span
          v-if="invalid"
          class="hl-error st__foot-err"
        >Fix the marked fields to save.</span>
        <span
          v-else-if="error"
          class="hl-error st__foot-err"
        >{{ error }}</span>
        <button
          class="hl-btn"
          @click="$emit('close')"
        >
          Cancel
        </button>
        <button
          class="hl-btn hl-btn--accent"
          :disabled="invalid || saving"
          @click="save"
        >
          {{ saving ? 'Saving…' : 'Save' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.st { max-width: 900px; height: 84vh; }
.st__tabs { padding: 0 14px; border-bottom: 1px solid var(--hl-line); flex: none; }
.st__bad-mark { width: 7px; height: 7px; border-radius: 50%; background: var(--hl-bad); }
.st__body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px 18px; }
.st__note { background: var(--hl-wait-soft); padding: 8px 12px; border-radius: 6px; margin-top: 0; }
.st__help { margin: 0 0 12px; font-size: 13px; }
.st__help code { font-size: 12px; }
.st__repos { list-style: none; margin: 0 0 10px; padding: 0; border: 1px solid var(--hl-line); border-radius: var(--hl-radius); }
.st__repo { display: flex; align-items: center; padding: 6px 10px; border-bottom: 1px solid var(--hl-line); }
.st__repo:last-child { border-bottom: 0; }
.st__row-actions { margin-left: auto; display: inline-flex; gap: 2px; align-items: center; }
.st__add { display: flex; gap: 8px; }
.st__card { border: 1px solid var(--hl-line); border-radius: var(--hl-radius); padding: 12px; margin-bottom: 12px; }
.st__card-head { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
.st__name { max-width: 280px; font-weight: 600; }
.st__for { width: auto; }
.st__check { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; }
.st__label { display: block; font-size: 12px; color: var(--hl-muted); margin: 8px 0 4px; }
.st__queries, .st__prompt { font-family: var(--font-family-mono, ui-monospace, monospace); font-size: 12px; resize: vertical; }
.st__select { max-width: 320px; }
.st__field-err { margin: 4px 0 0; font-size: 12px; }
.st__field-err:empty { display: none; }
.st__grid { display: grid; grid-template-columns: 260px 1fr; gap: 8px 16px; align-items: start; }
.st__grid .st__label { margin-top: 7px; }
.st__wide { grid-column: 1 / -1; }
.st__triple { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
.st__reset { margin-right: auto; display: inline-flex; gap: 6px; align-items: center; font-size: 12px; }
.st__foot-err { font-size: 12px; }
@media (max-width: 760px) {
  .st { max-width: none; height: 100%; }
  .st__body { padding: 12px 14px; }
  .st__grid { grid-template-columns: 1fr; gap: 4px; }
  .st__grid .st__label { margin-top: 10px; }
  .st__triple { grid-template-columns: 1fr; }
  .st__add { flex-direction: column; }
  .st__name { max-width: none; flex: 1 1 100%; }
  .st__for { flex: 1; }
  .st__queries, .st__prompt { font-size: 16px; }
  .st__repo { padding: 8px 10px; }
  .st__repo a { overflow-wrap: anywhere; min-width: 0; }
  .st__reset, .st__foot-err { flex-basis: 100%; }
}
</style>
