<script>
// Find work: the configured GitHub lists, each split by the configured repositories, and a chat for
// any row - the one it already has, or a new one opened with the list's prompt.
import HIcon from './HIcon.vue';
import { listRows, repoTabs, filterRows, listSearches } from '../lib/github.mjs';
import { ago } from '../lib/subjects.mjs';
import { githubToken } from '../lib/store';

/** Rows kept between openings, by list id, so the modal opens on what it showed last. */
const kept = {};
const KEEP_MS = 5 * 60 * 1000;
const LAST_LIST = 'heeler.findwork.list';
const LAST_REPO = 'heeler.findwork.repo';

function remembered(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

export default {
  name:       'FindWork',
  components: { HIcon },
  props:      {
    config:    { type: Object, required: true },
    /** `{ [repo#n]: [chat ids] }` */
    bySubject: { type: Object, default: () => ({}) },
    /** `{ [chat id]: state }` */
    states:    { type: Object, default: () => ({}) },
    starting:  { type: String, default: '' },
  },
  emits: ['close', 'open-chat', 'start-chat', 'settings'],

  data() {
    const lists = this.config.lists;
    const last = remembered(LAST_LIST);

    return {
      listId: lists.some((l) => l.id === last) ? last : lists[0]?.id,
      repo:   remembered(LAST_REPO),
      text:   '',
      data:   { ...kept },
      now:    Date.now(),
    };
  },

  computed: {
    list() {
      return this.config.lists.find((l) => l.id === this.listId) || this.config.lists[0];
    },
    entry() {
      return this.data[this.list?.id] || null;
    },
    rows() {
      return this.entry?.rows || [];
    },
    tabs() {
      return repoTabs(this.rows, this.config.repos);
    },
    shown() {
      return filterRows(this.rows, this.repo, this.text);
    },
    searches() {
      return this.list ? listSearches(this.list, this.config.repos) : [];
    },
  },

  watch: {
    listId(id) {
      remember(LAST_LIST, id);
      this.load(id);
    },
    repo(r) {
      remember(LAST_REPO, r);
    },
  },

  mounted() {
    if (this.repo && !this.config.repos.includes(this.repo)) {
      this.repo = '';
    }
    this.load(this.listId);
    // The other lists too, so their tabs show counts; one after another, GitHub prefers that.
    this.config.lists.filter((l) => l.id !== this.listId).reduce((p, l) => p.then(() => this.load(l.id)), Promise.resolve());
    this.tick = setInterval(() => {
      this.now = Date.now();
    }, 30000);
    this.$refs.search?.focus();
  },

  beforeUnmount() {
    clearInterval(this.tick);
  },

  methods: {
    async load(id, force = false) {
      const list = this.config.lists.find((l) => l.id === id);
      const have = this.data[id];

      if (!list || (have?.loading) || (!force && have?.rows && Date.now() - have.at < KEEP_MS && have.key === this.keyOf(list))) {
        return;
      }
      this.data = {
        ...this.data,
        [id]: {
          ...(have || {}), loading: true, error: ''
        }
      };
      try {
        const token = await githubToken(this.config);
        const rows = await listRows(token, list, this.config.repos);
        const entry = {
          rows, at: Date.now(), key: this.keyOf(list), loading: false, error: '',
        };

        kept[id] = entry;
        this.data = { ...this.data, [id]: entry };
      } catch (e) {
        this.data = {
          ...this.data,
          [id]: {
            ...(have || {}), loading: false, error: e.message || String(e)
          }
        };
      }
    },
    keyOf(list) {
      return JSON.stringify([list.queries, this.config.repos]);
    },
    count(id) {
      const e = this.data[id];

      return e?.rows ? e.rows.length : null;
    },
    chatOf(row) {
      return (this.bySubject[`${ row.repo }#${ row.number }`] || [])[0] || '';
    },
    stateOf(row) {
      const id = this.chatOf(row);

      return id ? (this.states[id] || 'asleep') : '';
    },
    act(row) {
      const id = this.chatOf(row);

      if (id) {
        this.$emit('open-chat', id);
      } else {
        this.$emit('start-chat', { row, list: this.list });
      }
    },
    ago(at) {
      return ago(at, this.now);
    },
    labelStyle(l) {
      return { '--label': `#${ l.color || '888888' }` };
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
      class="hl-modal fw"
      role="dialog"
      aria-modal="true"
      aria-label="Find work"
    >
      <div class="hl-modal__head">
        <HIcon name="briefcase" />
        <h2 class="hl-modal__title">
          Find work
        </h2>
        <div class="fw__search">
          <HIcon
            name="search"
            class="fw__search-icon"
          />
          <input
            ref="search"
            v-model="text"
            class="hl-field fw__search-field"
            type="search"
            placeholder="Filter by title, number, author, label"
            aria-label="Filter"
          >
        </div>
        <button
          class="hl-btn hl-btn--ghost"
          :disabled="entry && entry.loading"
          :title="entry && entry.at ? `Updated ${ ago(new Date(entry.at).toISOString()) }` : 'Refresh'"
          @click="load(list.id, true)"
        >
          <HIcon name="refresh" />
          <span class="fw__updated">{{ entry && entry.loading ? 'Loading…' : (entry && entry.at ? ago(new Date(entry.at).toISOString()) : '') }}</span>
        </button>
        <button
          class="hl-btn hl-btn--ghost"
          title="Repositories, lists and prompts"
          @click="$emit('settings')"
        >
          <HIcon name="gear" />
        </button>
        <button
          class="hl-btn hl-btn--ghost"
          aria-label="Close"
          @click="$emit('close')"
        >
          <HIcon name="close" />
        </button>
      </div>

      <nav
        class="hl-tabs fw__lists"
        aria-label="Lists"
      >
        <button
          v-for="l in config.lists"
          :key="l.id"
          :class="['hl-tab', { 'hl-tab--on': l.id === list.id }]"
          :data-list="l.id"
          @click="listId = l.id"
        >
          {{ l.label }}
          <span
            v-if="count(l.id) !== null"
            class="hl-count"
          >{{ count(l.id) }}</span>
        </button>
      </nav>

      <nav
        class="hl-pills fw__repos"
        aria-label="Repositories"
      >
        <button
          v-for="t in tabs"
          :key="t.id || 'all'"
          :class="['hl-pill', { 'hl-pill--on': t.id === repo, 'hl-pill--empty': !t.count && t.id }]"
          :title="t.title || 'Every repository'"
          :data-repo="t.id || 'all'"
          @click="repo = t.id"
        >
          {{ t.label }} <span class="fw__pill-count">{{ t.count }}</span>
        </button>
      </nav>

      <div class="fw__body">
        <p
          v-if="entry && entry.error"
          class="hl-error fw__msg"
        >
          GitHub: {{ entry.error }}
        </p>
        <p
          v-else-if="!entry || (entry.loading && !rows.length)"
          class="hl-muted fw__msg"
        >
          Asking GitHub…
        </p>
        <p
          v-else-if="!shown.length"
          class="hl-muted fw__msg"
        >
          Nothing here{{ text ? ' matches' : '' }}.
        </p>

        <ul
          v-else
          class="fw__rows"
        >
          <li
            v-for="row in shown"
            :key="`${ row.repo }#${ row.number }`"
            :class="['fw__row', { 'fw__row--chat': chatOf(row) }, stateOf(row) ? `fw__row--${ stateOf(row) }` : '']"
            :data-subject="`${ row.repo }#${ row.number }`"
          >
            <HIcon
              :name="row.kind === 'pr' ? 'pr' : 'issue'"
              :class="['fw__kind', { 'fw__kind--draft': row.draft }]"
            />
            <div class="fw__main">
              <div class="fw__title-line">
                <button
                  class="fw__title"
                  :title="chatOf(row) ? 'Open its chat' : 'Start a chat about it'"
                  @click="act(row)"
                >
                  {{ row.title }}
                </button>
                <span
                  v-if="row.draft"
                  class="fw__draft"
                >Draft</span>
                <span
                  v-for="l in row.labels.slice(0, 3)"
                  :key="l.name"
                  class="fw__label"
                  :style="labelStyle(l)"
                >{{ l.name }}</span>
              </div>
              <div class="fw__meta">
                <a
                  :href="row.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="fw__ref"
                >{{ row.repo.split('/').pop() }}#{{ row.number }}</a>
                · {{ row.author }} · updated {{ ago(row.updatedAt) }}
                <template v-if="row.milestone">
                  · {{ row.milestone }}
                </template>
              </div>
            </div>
            <div class="fw__signals">
              <span
                v-if="row.checks"
                :class="['fw__sig', `fw__sig--${ row.checks }`]"
                :title="`Checks: ${ row.checks }`"
              >
                <HIcon :name="row.checks === 'pass' ? 'check' : row.checks === 'fail' ? 'cross' : 'pending'" />
              </span>
              <span
                v-if="row.review"
                :class="['fw__sig', `fw__sig--${ row.review }`]"
                :title="{ approved: 'Approved', changes: 'Changes requested', required: 'Review required' }[row.review]"
              >
                <HIcon :name="row.review === 'approved' ? 'check' : row.review === 'changes' ? 'changes' : 'pending'" />
              </span>
              <span
                class="fw__comments"
                title="Comments"
              >
                <HIcon
                  name="comment"
                  :size="14"
                /> {{ row.comments }}
              </span>
            </div>
            <button
              :class="['hl-btn', 'hl-btn--small', chatOf(row) ? 'hl-btn--soft' : '']"
              :disabled="starting === `${ row.repo }#${ row.number }`"
              @click="act(row)"
            >
              <HIcon name="chat" /> {{ starting === `${ row.repo }#${ row.number }` ? 'Starting…' : chatOf(row) ? 'Open chat' : 'Start chat' }}
            </button>
          </li>
        </ul>
      </div>

      <div class="fw__foot hl-muted">
        <span :title="searches.join('\n')">{{ list.queries.join('  +  ') }} · {{ searches.length }} GitHub search{{ searches.length === 1 ? '' : 'es' }} over {{ config.repos.length }} repositories</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.fw { max-width: 1180px; height: 86vh; }
.fw__search { position: relative; width: 340px; max-width: 40%; }
.fw__search-icon { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--hl-muted); }
.fw__search-field { padding-left: 32px; }
.fw__updated { font-size: 12px; color: var(--hl-muted); }
.fw__lists { padding: 0 14px; border-bottom: 1px solid var(--hl-line); flex: none; }
.fw__repos { padding: 10px 18px; border-bottom: 1px solid var(--hl-line); flex: none; }
.fw__pill-count { opacity: 0.7; font-weight: 600; }
.fw__body { flex: 1; min-height: 0; overflow-y: auto; }
.fw__msg { padding: 24px 18px; margin: 0; }
.fw__rows { list-style: none; margin: 0; padding: 0; }
.fw__row { display: flex; align-items: center; gap: 12px; padding: 10px 18px; border-bottom: 1px solid var(--hl-line); border-left: 3px solid transparent; }
.fw__row:hover { background: var(--hl-hover); }
.fw__row--chat { background: var(--hl-accent-soft); border-left-color: var(--hl-accent); }
.fw__row--working { background: var(--hl-work-soft); border-left-color: var(--hl-work); }
.fw__row--input { background: var(--hl-wait-soft); border-left-color: var(--hl-wait); }
.fw__kind { color: var(--hl-ok); }
.fw__kind--draft { color: var(--hl-muted); }
.fw__main { flex: 1; min-width: 0; }
.fw__title-line { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.fw__title { border: 0; background: transparent; padding: 0; text-align: left; font-weight: 600; color: var(--hl-text); font-size: 14px; white-space: normal; overflow-wrap: anywhere; }
.fw__title:hover { color: var(--hl-accent-strong); text-decoration: underline; }
.fw__draft { font-size: 11px; padding: 0 6px; border-radius: 999px; border: 1px solid var(--hl-line); color: var(--hl-muted); }
.fw__label { font-size: 11px; padding: 0 7px; border-radius: 999px; border: 1px solid var(--label); color: var(--hl-text); background: color-mix(in srgb, var(--label) 15%, transparent); }
.fw__meta { font-size: 12px; color: var(--hl-muted); margin-top: 3px; }
.fw__ref { color: var(--hl-muted); }
.fw__signals { display: flex; align-items: center; gap: 10px; width: 120px; justify-content: flex-end; flex: none; }
.fw__sig--pass, .fw__sig--approved { color: var(--hl-ok); }
.fw__sig--fail, .fw__sig--changes { color: var(--hl-bad); }
.fw__sig--pending, .fw__sig--required { color: var(--hl-wait); }
.fw__comments { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; color: var(--hl-muted); min-width: 34px; }
.fw__foot { padding: 8px 18px; border-top: 1px solid var(--hl-line); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: none; }
@media (max-width: 760px) {
  .fw { max-width: none; height: 100%; }
  .fw .hl-modal__head { flex-wrap: wrap; }
  .fw__search { order: 10; flex: 1 1 100%; width: auto; max-width: none; }
  .fw__updated { display: none; }
  .fw__lists { padding: 0 4px; }
  .fw__lists .hl-tab { padding: 10px 7px; font-size: 13.5px; gap: 4px; }
  .fw__repos { padding: 8px 12px; }
  .fw__row { flex-wrap: wrap; align-items: flex-start; gap: 6px 10px; padding: 12px 14px; }
  .fw__kind { margin-top: 3px; }
  .fw__main { flex: 1 1 calc(100% - 30px); }
  .fw__title { font-size: 15px; line-height: 1.35; }
  .fw__signals { width: auto; flex: 1; justify-content: flex-start; margin-left: 26px; }
  .fw__row > .hl-btn { margin-left: auto; }
  .fw__foot { display: none; }
}
</style>
