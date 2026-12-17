<script>
// The chats, newest first: one list, whatever each is about. Archived ones sit behind a toggle.
import HIcon from './HIcon.vue';
import { STATES } from '../lib/chats.mjs';
import { shortRef, ago } from '../lib/subjects.mjs';
import { doingText } from '../lib/chat-read.mjs';

export default {
  name:       'ChatList',
  components: { HIcon },
  props:      {
    rows:          { type: Array, default: () => [] },
    current:       { type: String, default: '' },
    search:        { type: String, default: '' },
    archived:      { type: Boolean, default: false },
    archivedCount: { type: Number, default: 0 },
    loading:       { type: Boolean, default: false },
    now:           { type: Number, default: () => Date.now() },
  },
  emits: ['select', 'update:search', 'update:archived'],

  methods: {
    stateLabel(row) {
      return STATES[row.state]?.label || '';
    },
    ref(row) {
      return shortRef(row.subject);
    },
    when(row) {
      return ago(row.last, this.now);
    },
    doing(row) {
      return doingText(row.read);
    },
  },
};
</script>

<template>
  <aside class="cl">
    <div class="cl__search">
      <HIcon
        name="search"
        class="cl__search-icon"
      />
      <input
        class="hl-field cl__search-field"
        type="search"
        placeholder="Search chats"
        aria-label="Search chats"
        :value="search"
        @input="$emit('update:search', $event.target.value)"
      >
    </div>

    <div
      v-if="archived"
      class="cl__mode"
    >
      <button
        class="hl-btn hl-btn--ghost hl-btn--small"
        @click="$emit('update:archived', false)"
      >
        <HIcon name="back" /> Archived chats
      </button>
    </div>

    <ul
      class="cl__items"
      role="listbox"
      aria-label="Chats"
    >
      <li
        v-for="row in rows"
        :key="row.id"
        role="option"
        :aria-selected="row.id === current"
        :data-chat="row.id"
        :data-state="row.state"
        :class="['cl__item', `cl__item--${ row.state }`, { 'cl__item--on': row.id === current }]"
        tabindex="0"
        @click="$emit('select', row.id)"
        @keydown.enter="$emit('select', row.id)"
      >
        <div class="cl__line">
          <span
            :class="['hl-dot', `hl-dot--${ row.state }`]"
            :title="stateLabel(row)"
          />
          <span class="cl__title">{{ row.title }}</span>
        </div>
        <div
          v-if="doing(row)"
          class="cl__doing"
        >
          {{ doing(row) }}
        </div>
        <div class="cl__meta">
          <span
            v-if="ref(row)"
            class="cl__ref"
          >{{ ref(row) }}</span>
          <span class="cl__state">{{ stateLabel(row) }}</span>
          <span
            v-if="when(row)"
            class="cl__when"
          >{{ when(row) }}</span>
        </div>
      </li>
      <li
        v-if="!rows.length"
        class="cl__empty hl-muted"
      >
        {{ loading ? 'Loading chats…' : (search ? 'No chat matches.' : archived ? 'Nothing archived.' : 'No chats yet. Start one, or find work.') }}
      </li>
    </ul>

    <button
      v-if="!archived"
      class="cl__archived hl-btn hl-btn--ghost hl-btn--small"
      @click="$emit('update:archived', true)"
    >
      <HIcon name="archive" /> Archived ({{ archivedCount }})
    </button>
  </aside>
</template>

<style scoped>
.cl { display: flex; flex-direction: column; min-height: 0; height: 100%; background: var(--hl-panel); border-right: 1px solid var(--hl-line); }
.cl__search { position: relative; padding: 12px 12px 8px; }
.cl__search-icon { position: absolute; left: 22px; top: 50%; transform: translateY(-30%); color: var(--hl-muted); pointer-events: none; }
.cl__search-field { padding-left: 32px; }
.cl__mode { padding: 0 8px 6px; }
.cl__items { list-style: none; margin: 0; padding: 0 8px 8px; overflow-y: auto; flex: 1; min-height: 0; }
.cl__item {
  position: relative; padding: 9px 10px 9px 12px; margin-bottom: 2px; border-radius: var(--hl-radius); cursor: pointer;
  border-left: 3px solid transparent; outline: none;
}
.cl__item:hover { background: var(--hl-hover); }
.cl__item:focus-visible { box-shadow: 0 0 0 2px var(--hl-accent-soft); }
.cl__item--working { border-left-color: var(--hl-work); background: var(--hl-work-soft); }
.cl__item--input { border-left-color: var(--hl-wait); background: var(--hl-wait-soft); }
.cl__item--on { background: var(--hl-bg); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08), inset 0 0 0 1px var(--hl-line); }
.cl__item--on.cl__item--working { box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08), inset 0 0 0 1px var(--hl-work); }
.cl__item--on.cl__item--input { box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08), inset 0 0 0 1px var(--hl-wait); }
.cl__line { display: flex; align-items: flex-start; gap: 8px; }
.cl__line .hl-dot { margin-top: 6px; }
.cl__title { font-weight: 600; line-height: 1.35; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; word-break: break-word; }
.cl__doing { margin: 3px 0 0 16px; font-size: 12px; color: var(--hl-muted); font-style: italic; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cl__meta { display: flex; gap: 8px; margin: 4px 0 0 16px; font-size: 12px; color: var(--hl-muted); flex-wrap: wrap; }
.cl__ref { color: var(--hl-accent-strong); font-weight: 600; }
.cl__item--working .cl__state { color: var(--hl-work); }
.cl__item--input .cl__state { color: var(--hl-wait); font-weight: 600; }
.cl__when::before { content: '·'; margin-right: 8px; }
.cl__empty { padding: 16px 8px; font-size: 13px; }
.cl__archived { margin: 4px 8px 10px; align-self: flex-start; color: var(--hl-muted); }
@media (max-width: 760px) {
  .cl { border-right: 0; }
  .cl__search { padding: 10px 12px 6px; }
  .cl__search-icon { left: 24px; }
  .cl__item { padding: 12px 12px 12px 14px; }
  .cl__title { font-size: 15px; }
  .cl__meta, .cl__doing { font-size: 13px; }
  .cl__archived { margin-bottom: calc(10px + env(safe-area-inset-bottom)); }
}
</style>
