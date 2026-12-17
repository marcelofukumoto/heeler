<script>
// What a prompt button is about to say, before it says it: editable, sent only on Send.
import HIcon from './HIcon.vue';

export default {
  name:       'PromptSend',
  components: { HIcon },
  props:      {
    label:   { type: String, required: true },
    chat:    { type: String, required: true },
    text:    { type: String, default: '' },
    loading: { type: Boolean, default: false },
    sending: { type: Boolean, default: false },
    error:   { type: String, default: '' },
  },
  emits: ['send', 'cancel'],

  data() {
    return { draft: this.text };
  },

  watch: {
    text(v) {
      this.draft = v;
    },
  },

  mounted() {
    this.$refs.box?.focus();
  },
};
</script>

<template>
  <div
    class="hl-modal-back"
    @click.self="$emit('cancel')"
    @keydown.esc="$emit('cancel')"
  >
    <div
      class="hl-modal ps"
      role="dialog"
      aria-modal="true"
      :aria-label="label"
    >
      <div class="hl-modal__head">
        <HIcon name="send" />
        <h2 class="hl-modal__title">
          {{ label }}
        </h2>
        <span class="hl-muted ps__to">to {{ chat }}</span>
      </div>
      <div class="ps__body">
        <p class="hl-muted ps__note">
          This is what will be typed into the chat. Change anything before sending.
        </p>
        <textarea
          ref="box"
          v-model="draft"
          class="hl-field ps__text"
          :disabled="loading"
          :placeholder="loading ? 'Getting the review count from GitHub…' : ''"
          aria-label="Message"
          @keydown.meta.enter="$emit('send', draft)"
          @keydown.ctrl.enter="$emit('send', draft)"
        />
        <p
          v-if="error"
          class="hl-error"
        >
          {{ error }}
        </p>
      </div>
      <div class="hl-modal__foot">
        <span class="hl-muted ps__keys">⌘/Ctrl + Enter sends</span>
        <button
          class="hl-btn"
          @click="$emit('cancel')"
        >
          Cancel
        </button>
        <button
          class="hl-btn hl-btn--accent"
          :disabled="loading || sending || !draft.trim()"
          @click="$emit('send', draft)"
        >
          <HIcon name="send" /> {{ sending ? 'Sending…' : 'Send' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ps { max-width: 760px; }
.ps__to { font-size: 12px; }
.ps__body { padding: 12px 18px; display: flex; flex-direction: column; gap: 8px; }
.ps__note { margin: 0; font-size: 12px; }
.ps__text { min-height: 260px; resize: vertical; font-family: var(--font-family-mono, ui-monospace, monospace); font-size: 13px; line-height: 1.5; }
.ps__keys { margin-right: auto; font-size: 12px; }
@media (max-width: 760px) {
  .ps { max-width: none; height: 100%; }
  .ps__to, .ps__keys { display: none; }
  .ps__body { flex: 1; min-height: 0; padding: 10px 12px; }
  .ps__text { flex: 1; min-height: 0; font-size: 16px; }
  .ps .hl-modal__foot .hl-btn { flex: 1; justify-content: center; }
}
</style>
