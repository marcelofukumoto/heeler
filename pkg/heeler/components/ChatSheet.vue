<script>
// The open chat's actions on a phone: what the desktop header shows, in a sheet from the bottom, so the
// chat screen itself is only the chat.
import HIcon from './HIcon.vue';
import { STATES } from '../lib/chats.mjs';
import { chatChips } from '../lib/links.mjs';
import { buttonPrompts } from '../lib/config.mjs';
import { subjectFromUrl, ago } from '../lib/subjects.mjs';
import { doingText } from '../lib/chat-read.mjs';

export default {
  name:       'ChatSheet',
  components: { HIcon },
  props:      {
    chat:   { type: Object, required: true },
    config: { type: Object, required: true },
    now:    { type: Number, default: () => Date.now() },
  },
  emits: ['rename', 'archive', 'close', 'prompt', 'link', 'dismiss'],

  data() {
    return {
      renaming: false, draft: '', linkUrl: '', confirmClose: false,
    };
  },

  computed: {
    stateLabel() {
      return STATES[this.chat.state]?.label || '';
    },
    chips() {
      const { shown, more } = chatChips(this.chat.subject, this.chat.read?.urls || [], 100);

      return [...shown, ...more];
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

  mounted() {
    this.$refs.sheet?.focus();
  },

  methods: {
    ago(at) {
      return ago(at, this.now);
    },
    startRename() {
      this.draft = this.chat.title;
      this.renaming = true;
      this.$nextTick(() => this.$refs.title?.focus());
    },
    saveTitle() {
      const t = this.draft.trim();

      this.renaming = false;
      if (t && t !== this.chat.title) {
        this.$emit('rename', t);
      }
    },
    saveLink() {
      const s = subjectFromUrl(this.linkUrl.trim());

      if (s) {
        this.$emit('link', s);
        this.linkUrl = '';
      }
    },
    prompt(p) {
      this.$emit('prompt', p);
      this.$emit('dismiss');
    },
  },
};
</script>

<template>
  <div
    class="sh-back"
    @click.self="$emit('dismiss')"
    @keydown.esc="$emit('dismiss')"
  >
    <div
      ref="sheet"
      class="sh"
      role="dialog"
      aria-modal="true"
      aria-label="Chat actions"
      tabindex="-1"
    >
      <div class="sh__grab" />

      <div class="sh__head">
        <input
          v-if="renaming"
          ref="title"
          v-model="draft"
          class="hl-field"
          aria-label="Chat title"
          @keydown.enter="saveTitle"
          @keydown.esc.stop="renaming = false"
          @blur="saveTitle"
        >
        <template v-else>
          <span class="sh__title">{{ chat.title }}</span>
          <button
            class="hl-btn hl-btn--ghost hl-btn--small"
            aria-label="Rename"
            @click="startRename"
          >
            <HIcon name="pencil" />
          </button>
        </template>
      </div>
      <div class="sh__state">
        <span :class="['hl-dot', `hl-dot--${ chat.state }`]" />
        <span :class="`sh__state--${ chat.state }`">{{ stateLabel }}</span>
        <span
          v-if="doing"
          class="sh__doing"
        >{{ doing }}</span>
        <span
          v-else-if="said"
          class="sh__said"
        >You · {{ ago(said.at) }}: {{ said.text }}</span>
      </div>

      <section
        v-if="buttons.length"
        class="sh__section"
      >
        <h3 class="sh__h">
          Prompts
        </h3>
        <div class="sh__prompts">
          <button
            v-for="p in buttons"
            :key="p.id"
            class="hl-btn hl-btn--soft sh__prompt"
            :data-prompt="p.id"
            @click="prompt(p)"
          >
            <HIcon name="send" /> {{ p.label }}
          </button>
        </div>
      </section>

      <section
        v-if="chips.length"
        class="sh__section"
      >
        <h3 class="sh__h">
          Links
        </h3>
        <div class="sh__chips">
          <a
            v-for="c in chips"
            :key="c.key"
            :class="['hl-chip', 'sh__chip', { 'hl-chip--subject': c.kind === 'subject' }]"
            :href="c.url"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span
              v-if="c.kind !== 'subject'"
              class="sh__chip-kind"
            >{{ c.kind }}</span>
            {{ c.label }}
          </a>
        </div>
      </section>

      <section
        v-if="!chat.subject"
        class="sh__section"
      >
        <h3 class="sh__h">
          Link a PR or issue
        </h3>
        <div class="sh__link">
          <input
            v-model="linkUrl"
            :class="['hl-field', { 'hl-field--bad': linkBad }]"
            type="url"
            inputmode="url"
            placeholder="https://github.com/owner/repo/pull/123"
            aria-label="Pull request or issue URL"
            @keydown.enter="saveLink"
          >
          <button
            class="hl-btn hl-btn--soft"
            :disabled="!linkUrl.trim() || linkBad"
            @click="saveLink"
          >
            Link
          </button>
        </div>
        <p
          v-if="linkBad"
          class="hl-error sh__hint"
        >
          Paste a GitHub pull request or issue URL.
        </p>
      </section>

      <div class="sh__actions">
        <button
          class="hl-btn"
          @click="$emit('archive', !chat.archived); $emit('dismiss')"
        >
          <HIcon name="archive" /> {{ chat.archived ? 'Unarchive' : 'Archive' }}
        </button>
        <button
          v-if="!confirmClose"
          class="hl-btn hl-btn--danger"
          @click="confirmClose = true"
        >
          <HIcon name="close" /> Close chat
        </button>
        <span
          v-else
          class="sh__confirm"
        >
          <span>End this chat? Its transcript stays.</span>
          <button
            class="hl-btn hl-btn--danger"
            @click="$emit('close'); $emit('dismiss')"
          >End it</button>
          <button
            class="hl-btn"
            @click="confirmClose = false"
          >Keep</button>
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sh-back { position: absolute; inset: 0; z-index: 70; background: rgba(15, 20, 28, 0.45); display: flex; align-items: flex-end; }
.sh {
  width: 100%; max-height: 85%; overflow-y: auto; overscroll-behavior: contain; outline: none;
  background: var(--hl-bg); color: var(--hl-text); border-radius: 16px 16px 0 0;
  padding: 6px 16px calc(16px + env(safe-area-inset-bottom));
  box-shadow: 0 -8px 30px rgba(0, 0, 0, 0.25); animation: sh-up 0.18s ease-out;
}
@keyframes sh-up { from { transform: translateY(30%); opacity: 0.6; } }
@media (prefers-reduced-motion: reduce) { .sh { animation: none; } }
.sh__grab { width: 40px; height: 4px; border-radius: 2px; background: var(--hl-line); margin: 4px auto 10px; }
.sh__head { display: flex; align-items: center; gap: 6px; }
.sh__title { font-size: 17px; font-weight: 600; flex: 1; min-width: 0; line-height: 1.3; word-break: break-word; }
.sh__state { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 6px; font-size: 13px; color: var(--hl-muted); }
.sh__state--working { color: var(--hl-work); }
.sh__state--input { color: var(--hl-wait); font-weight: 600; }
.sh__doing { flex-basis: 100%; color: var(--hl-work); font-style: italic; }
.sh__said { flex-basis: 100%; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.sh__section { margin-top: 16px; }
.sh__h { font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--hl-muted); margin: 0 0 8px; font-weight: 600; }
.sh__prompts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.sh__prompt { justify-content: center; padding: 12px 10px; font-weight: 600; white-space: normal; text-align: center; }
.sh__chips { display: flex; flex-wrap: wrap; gap: 8px; }
.sh__chip { padding: 6px 12px; font-size: 13px; max-width: 100%; }
.sh__chip-kind { color: var(--hl-muted); text-transform: uppercase; font-size: 10px; letter-spacing: 0.04em; }
.sh__link { display: flex; gap: 8px; }
.sh__hint { font-size: 12px; margin: 6px 0 0; }
.sh__actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 20px; padding-top: 14px; border-top: 1px solid var(--hl-line); }
.sh__actions > .hl-btn { flex: 1; justify-content: center; }
.sh__confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: 1 1 100%; font-size: 13px; }
.sh__confirm span { flex-basis: 100%; }
</style>
