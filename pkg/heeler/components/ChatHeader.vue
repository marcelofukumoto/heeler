<script>
// The open chat's header: its title, what it is about and the links it brought up, the prepared
// prompts as buttons, and archive / close.
import HIcon from './HIcon.vue';
import { STATES } from '../lib/chats.mjs';
import { chatChips } from '../lib/links.mjs';
import { buttonPrompts } from '../lib/config.mjs';
import { subjectFromUrl, ago } from '../lib/subjects.mjs';
import { doingText } from '../lib/chat-read.mjs';

export default {
  name:       'ChatHeader',
  components: { HIcon },
  props:      {
    chat:   { type: Object, required: true },
    config: { type: Object, required: true },
    now:    { type: Number, default: () => Date.now() },
  },
  emits: ['rename', 'archive', 'close', 'prompt', 'link'],

  data() {
    return {
      editing: false, draft: '', linking: false, linkUrl: '', allLinks: false, confirmClose: false,
    };
  },

  computed: {
    stateLabel() {
      return STATES[this.chat.state]?.label || '';
    },
    chips() {
      return chatChips(this.chat.subject, this.chat.read?.urls || [], 8);
    },
    shownChips() {
      return this.allLinks ? [...this.chips.shown, ...this.chips.more] : this.chips.shown;
    },
    buttons() {
      return buttonPrompts(this.config, this.chat.subject);
    },
    doing() {
      return doingText(this.chat.read);
    },
    said() {
      return this.chat.read?.said || null;
    },
    linkBad() {
      return !!this.linkUrl.trim() && !subjectFromUrl(this.linkUrl.trim());
    },
  },

  watch: {
    'chat.id'() {
      this.editing = false;
      this.linking = false;
      this.allLinks = false;
      this.confirmClose = false;
    },
  },

  methods: {
    ago(at) {
      return ago(at, this.now);
    },
    startEdit() {
      this.draft = this.chat.title;
      this.editing = true;
      this.$nextTick(() => this.$refs.title?.focus());
    },
    saveTitle() {
      const t = this.draft.trim();

      this.editing = false;
      if (t && t !== this.chat.title) {
        this.$emit('rename', t);
      }
    },
    saveLink() {
      const s = subjectFromUrl(this.linkUrl.trim());

      if (s) {
        this.$emit('link', s);
        this.linking = false;
        this.linkUrl = '';
      }
    },
  },
};
</script>

<template>
  <div class="ch">
    <div class="ch__top">
      <span
        :class="['hl-dot', `hl-dot--${ chat.state }`]"
        :title="stateLabel"
      />
      <input
        v-if="editing"
        ref="title"
        v-model="draft"
        class="hl-field ch__title-field"
        aria-label="Chat title"
        @keydown.enter="saveTitle"
        @keydown.esc="editing = false"
        @blur="saveTitle"
      >
      <button
        v-else
        class="ch__title"
        title="Rename"
        @click="startEdit"
      >
        <span class="ch__title-text">{{ chat.title }}</span>
        <HIcon
          name="pencil"
          :size="13"
          class="ch__pencil"
        />
      </button>
      <span :class="['ch__state', `ch__state--${ chat.state }`]">{{ stateLabel }}</span>

      <div class="ch__actions">
        <button
          v-for="p in buttons"
          :key="p.id"
          class="hl-btn hl-btn--soft ch__prompt"
          :data-prompt="p.id"
          @click="$emit('prompt', p)"
        >
          <HIcon name="send" /> {{ p.label }}
        </button>
        <button
          class="hl-btn"
          :title="chat.archived ? 'Back to the list' : 'Hide from the list; the chat keeps running'"
          @click="$emit('archive', !chat.archived)"
        >
          <HIcon name="archive" /> {{ chat.archived ? 'Unarchive' : 'Archive' }}
        </button>
        <button
          v-if="!confirmClose"
          class="hl-btn hl-btn--ghost hl-btn--danger"
          title="End the chat"
          @click="confirmClose = true"
        >
          <HIcon name="close" /> Close
        </button>
        <span
          v-else
          class="ch__confirm"
        >
          End this chat? Its transcript stays.
          <button
            class="hl-btn hl-btn--small hl-btn--danger"
            @click="$emit('close'); confirmClose = false"
          >End it</button>
          <button
            class="hl-btn hl-btn--small"
            @click="confirmClose = false"
          >Keep</button>
        </span>
      </div>
    </div>

    <div class="ch__links">
      <template v-if="shownChips.length">
        <a
          v-for="c in shownChips"
          :key="c.key"
          :class="['hl-chip', { 'hl-chip--subject': c.kind === 'subject' }]"
          :href="c.url"
          :title="c.url"
          target="_blank"
          rel="noopener noreferrer"
        >
          <HIcon
            v-if="c.kind === 'subject' || c.kind === 'pr' || c.kind === 'issue'"
            :name="(chat.subject && c.kind === 'subject' ? chat.subject.kind : c.kind) === 'issue' ? 'issue' : 'pr'"
            :size="13"
          />
          <span class="ch__chip-kind">{{ c.kind === 'subject' ? '' : c.kind }}</span>
          {{ c.label }}
        </a>
        <button
          v-if="chips.more.length"
          class="hl-btn hl-btn--ghost hl-btn--small"
          @click="allLinks = !allLinks"
        >
          {{ allLinks ? 'Fewer' : `+${ chips.more.length } more` }}
        </button>
      </template>
      <template v-if="!chat.subject">
        <span
          v-if="linking"
          class="ch__link-form"
        >
          <input
            v-model="linkUrl"
            :class="['hl-field', 'ch__link-field', { 'hl-field--bad': linkBad }]"
            placeholder="https://github.com/owner/repo/pull/123"
            aria-label="Pull request or issue URL"
            @keydown.enter="saveLink"
            @keydown.esc="linking = false"
          >
          <button
            class="hl-btn hl-btn--small hl-btn--soft"
            :disabled="!linkUrl.trim() || linkBad"
            @click="saveLink"
          >Link</button>
          <span
            v-if="linkBad"
            class="hl-error ch__hint"
          >Paste a GitHub pull request or issue URL.</span>
        </span>
        <button
          v-else
          class="hl-btn hl-btn--ghost hl-btn--small"
          @click="linking = true"
        >
          <HIcon name="link" /> Link a PR or issue
        </button>
      </template>
    </div>

    <div
      v-if="doing || said"
      class="ch__status"
    >
      <span
        v-if="doing"
        class="ch__doing"
      >{{ doing }}</span>
      <span
        v-else-if="said"
        class="ch__said"
        :title="said.text"
      >You · {{ ago(said.at) }}: {{ said.text }}</span>
    </div>
  </div>
</template>

<style scoped>
.ch { padding: 12px 16px 8px; border-bottom: 1px solid var(--hl-line); background: var(--hl-bg); flex: 0 0 auto; }
.ch__top { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ch__title { border: 0; background: transparent; padding: 2px 4px; margin-left: -4px; border-radius: 4px; font-size: 17px; font-weight: 600; color: var(--hl-text); text-align: left; display: inline-flex; align-items: center; gap: 6px; flex: 1 1 240px; min-width: 0; }
.ch__title-text { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; min-width: 0; }
.ch__prompt { font-weight: 600; }
.ch__title:hover { background: var(--hl-hover); }
.ch__pencil { color: var(--hl-muted); opacity: 0; }
.ch__title:hover .ch__pencil { opacity: 1; }
.ch__title-field { max-width: 420px; font-size: 15px; }
.ch__state { font-size: 12px; color: var(--hl-muted); }
.ch__state--working { color: var(--hl-work); }
.ch__state--input { color: var(--hl-wait); font-weight: 600; }
.ch__actions { margin-left: auto; display: flex; gap: 6px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
.ch__confirm { display: inline-flex; gap: 6px; align-items: center; font-size: 12px; }
.ch__links { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-top: 8px; min-height: 24px; }
.ch__chip-kind { color: var(--hl-muted); text-transform: uppercase; font-size: 10px; letter-spacing: 0.04em; }
.ch__chip-kind:empty { display: none; }
.ch__link-form { display: inline-flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.ch__link-field { width: 340px; padding: 3px 8px; font-size: 12px; }
.ch__hint { font-size: 12px; }
.ch__status { margin-top: 6px; font-size: 12px; color: var(--hl-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ch__doing { color: var(--hl-work); font-style: italic; }
</style>
