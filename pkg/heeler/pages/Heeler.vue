<script>
// Heeler's one page: the chats on the left, the open chat on the right, Find work and Settings as
// dialogs over them.
//
// The chat itself - the transcript view and the terminal under it - is the agents extension's
// component, placed here with our own argv (working directory, home, command tunnel from the
// configuration). Everything around it is Heeler's.
import { markRaw } from 'vue';
import '../assets/heeler.css';
import HIcon from '../components/HIcon.vue';
import ChatList from '../components/ChatList.vue';
import ChatHeader from '../components/ChatHeader.vue';
import ChatSheet from '../components/ChatSheet.vue';
import PromptSend from '../components/PromptSend.vue';
import FindWork from '../components/FindWork.vue';
import SettingsDialog from '../components/SettingsDialog.vue';
import {
  loadConfig, saveConfig, loadChatMeta, updateChatMeta, githubToken,
} from '../lib/store';
import {
  waitForAgents, listChats, startChat, renameChat, endChat, readChats, sendToChat, ensureFirstMessage, chatCommand,
} from '../lib/agent';
import {
  chatRows, sortChats, filterChats, chatsBySubject, nextChatTitle, isPlaceholderTitle, titleFromFirst, reconcileChats,
} from '../lib/chats.mjs';
import { promptById } from '../lib/config.mjs';
import { chatTitleFor, fillPrompt, subjectKey } from '../lib/subjects.mjs';
import { myReviewCount } from '../lib/github.mjs';

const LAST_CHAT = 'heeler.chat';
const READ_MS = 6000;
const LIST_MS = 20000;
/** Chats whose pane stays mounted (socket open) after you leave them, so going back is instant. */
const KEEP_PANES = 6;
/** Below this width the page is a phone: the list and the chat are two screens, not two columns. */
const PHONE = '(max-width: 760px)';

function lastChat() {
  try {
    return localStorage.getItem(LAST_CHAT) || '';
  } catch {
    return '';
  }
}

export default {
  name:       'HeelerPage',
  components: {
    HIcon, ChatList, ChatHeader, ChatSheet, PromptSend, FindWork, SettingsDialog,
  },

  data() {
    return {
      config:       null,
      problems:     [],
      loadError:    '',
      agentMissing: false,
      terminal:     null,
      sessions:     [],
      meta:         {},
      reads:        {},
      loading:      true,
      current:      '',
      opened:       [],
      search:       '',
      archived:     false,
      find:         false,
      starting:     '',
      settingsTab:  '',
      saving:       false,
      saveError:    '',
      prompt:       null,
      toast:        '',
      now:          Date.now(),
      // The phone layout: which screen shows, the app menu, the chat's action sheet, and the visible
      // area (it shrinks when the keyboard opens, and the page follows it so the message box stays above).
      narrow:       false,
      screen:       'list',
      menu:         false,
      sheet:        false,
      vv:           null,
    };
  },

  computed: {
    rows() {
      return sortChats(chatRows(this.sessions, this.meta, this.reads));
    },
    visible() {
      return filterChats(this.rows, this.search, this.archived);
    },
    archivedCount() {
      return this.rows.filter((r) => r.archived).length;
    },
    chat() {
      return this.rows.find((r) => r.id === this.current) || null;
    },
    bySubject() {
      return chatsBySubject(this.rows);
    },
    states() {
      return Object.fromEntries(this.rows.map((r) => [r.id, r.state]));
    },
    counts() {
      const live = this.rows.filter((r) => !r.archived);

      return { working: live.filter((r) => r.state === 'working').length, input: live.filter((r) => r.state === 'input').length };
    },
    rootStyle() {
      return this.narrow && this.vv ? {
        top: `${ this.vv.top }px`, height: `${ this.vv.height }px`, bottom: 'auto',
      } : null;
    },
    onChatScreen() {
      return this.narrow && this.screen === 'chat' && !!this.chat;
    },
    /** What sits on top on a phone, for the back gesture to close first. */
    topLayer() {
      if (this.prompt) {
        return 'prompt';
      }
      if (this.settingsTab) {
        return 'settings';
      }
      if (this.find) {
        return 'find';
      }

      return this.sheet ? 'sheet' : this.menu ? 'menu' : '';
    },
  },

  watch: {
    narrow(on) {
      this.menu = false;
      this.sheet = false;
      if (on) {
        this.screen = 'list';
      }
    },
    chat(c) {
      if (!c && this.screen === 'chat') {
        this.screen = 'list';
      }
    },
    // On a phone an open dialog, sheet or menu is a history entry, so the back gesture closes it
    // rather than leaving the page; closing it with its own button takes that entry away again.
    topLayer(now) {
      if (!this.narrow) {
        return;
      }
      if (now && !this.layerPushed) {
        this.layerPushed = true;
        this.$router.push({
          path: this.$route.path, query: { ...this.$route.query, layer: '1' }, hash: location.hash,
        }).catch(() => {});
      } else if (!now && this.layerPushed) {
        this.layerPushed = false;
        this.ignorePop = true;
        this.$router.back();
      }
    },
  },

  async mounted() {
    this.renamed = new Set();
    this.changes = 0;
    this.local = { made: {}, ended: {} };
    window.addEventListener('hashchange', this.fromHash);
    window.addEventListener('popstate', this.onPop);
    document.addEventListener('visibilitychange', this.onVisible);
    this.phone = window.matchMedia(PHONE);
    this.narrow = this.phone.matches;
    this.phone.addEventListener('change', this.onPhone);
    window.visualViewport?.addEventListener('resize', this.onViewport);
    window.visualViewport?.addEventListener('scroll', this.onViewport);
    this.onViewport();
    try {
      const { config, problems } = await loadConfig();

      this.config = config;
      this.problems = problems;
    } catch (e) {
      this.loadError = `Could not load Heeler's settings: ${ e.message }`;
      this.loading = false;

      return;
    }
    const api = await waitForAgents();

    if (api) {
      this.terminal = markRaw(api.terminal.component);
    } else {
      this.agentMissing = true;
    }
    await this.refreshList();
    this.loading = false;
    const want = decodeURIComponent(location.hash.slice(1)) || lastChat();
    const first = this.rows.find((r) => r.id === want) || this.visible[0];

    if (first) {
      // A phone opens on the list, unless the address named a chat.
      this.screen = this.narrow && location.hash.length > 1 && first.id === want ? 'chat' : 'list';
      this.open(first.id);
    }
    this.timers = [
      setInterval(() => !document.hidden && this.refreshReads(), READ_MS),
      setInterval(() => !document.hidden && this.refreshList(), LIST_MS),
      setInterval(() => {
        this.now = Date.now();
      }, 30000),
    ];
  },

  beforeUnmount() {
    (this.timers || []).forEach(clearInterval);
    window.removeEventListener('hashchange', this.fromHash);
    window.removeEventListener('popstate', this.onPop);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.phone?.removeEventListener('change', this.onPhone);
    window.visualViewport?.removeEventListener('resize', this.onViewport);
    window.visualViewport?.removeEventListener('scroll', this.onViewport);
  },

  methods: {
    command(id) {
      return chatCommand(this.config, id);
    },

    async refreshList() {
      if (!this.config || this.agentMissing) {
        return;
      }
      // A chat made, ended or changed on this page while the list was being read would be undone by
      // the older answer, so that answer is dropped; the next poll brings one that has it.
      const gen = this.changes;

      try {
        const [sessions, meta] = await Promise.all([listChats(this.config), loadChatMeta()]);

        if (gen === this.changes) {
          this.sessions = reconcileChats(sessions, this.local);
          this.meta = meta;
        }
      } catch (e) {
        this.flash(`Could not list the chats: ${ e.message }`);
      }
      await this.refreshReads();
    },

    async refreshReads() {
      if (!this.config || this.agentMissing || this.reading) {
        return;
      }
      const ids = this.rows.filter((r) => !r.archived || r.id === this.current).map((r) => r.id);

      this.reading = true;
      try {
        this.reads = { ...this.reads, ...await readChats(this.config, ids) };
        this.nameChats();
      } catch {
        // The next poll tries again; a pod that is restarting answers nothing for a while.
      } finally {
        this.reading = false;
      }
    },

    /** A "Chat N" is named once from its first message. */
    nameChats() {
      for (const row of this.rows) {
        const first = row.read?.first;

        if (first && isPlaceholderTitle(row.title) && !this.renamed.has(row.id)) {
          const title = titleFromFirst(first);

          this.renamed.add(row.id);
          if (title) {
            this.setTitle(row.id, title);
          }
        }
      }
    },

    onVisible() {
      if (!document.hidden) {
        this.refreshList();
      }
    },

    onPhone(e) {
      this.narrow = e.matches;
    },

    onViewport() {
      const v = window.visualViewport;

      this.vv = v ? { top: Math.round(v.offsetTop), height: Math.round(v.height) } : null;
    },

    /** The phone's back (gesture or button): close what is on top, else leave the chat for the list. */
    onPop() {
      if (!this.narrow) {
        return;
      }
      if (this.ignorePop) {
        this.ignorePop = false;

        return;
      }
      if (this.layerPushed) {
        this.layerPushed = false;
        this.closeTopLayer();

        return;
      }
      if (this.pushed) {
        this.pushed = false;
        this.sheet = false;
        this.screen = 'list';
      }
    },

    closeTopLayer() {
      if (this.prompt) {
        this.prompt = null;
      } else if (this.settingsTab) {
        this.settingsTab = '';
      } else if (this.find) {
        this.find = false;
      } else if (this.sheet) {
        this.sheet = false;
      } else {
        this.menu = false;
      }
    },

    /** Open a chat and, on a phone, go to its screen, as an entry the phone's back can leave. */
    show(id) {
      if (this.narrow) {
        this.screen = 'chat';
      }
      this.open(id, !this.narrow);
      this.menu = false;
      if (!this.narrow) {
        return;
      }
      // Opened from a dialog: its history entry becomes the chat's, so back still lands on the list.
      const fromLayer = this.layerPushed;
      const query = { ...this.$route.query };

      delete query.layer;
      const to = {
        path: this.$route.path, query, hash: `#${ id }`
      };

      this.layerPushed = false;
      this.screen = 'chat';
      if (fromLayer || this.pushed) {
        this.pushed = true;
        this.$router.replace(to).catch(() => {});
      } else {
        this.pushed = true;
        this.$router.push(to).catch(() => {});
      }
    },

    back() {
      this.sheet = false;
      if (this.pushed) {
        this.$router.back();
      } else {
        this.screen = 'list';
      }
    },

    fromHash() {
      if (this.narrow && this.screen === 'list') {
        return;
      }
      const id = decodeURIComponent(location.hash.slice(1));

      if (id && id !== this.current && this.rows.some((r) => r.id === id)) {
        this.open(id);
      }
    },

    open(id, setHash = true) {
      const row = this.rows.find((r) => r.id === id);

      if (row && row.archived !== this.archived) {
        this.archived = row.archived;
      }
      this.current = id;
      // A pane is a live connection: on a phone only the chat on screen (and the one before) keeps one.
      if (!this.narrow || this.screen === 'chat') {
        this.opened = [id, ...this.opened.filter((x) => x !== id)].slice(0, this.narrow ? 2 : KEEP_PANES);
      }
      if (setHash && location.hash.slice(1) !== id) {
        history.replaceState(history.state, '', `#${ id }`);
      }
      try {
        localStorage.setItem(LAST_CHAT, id);
      } catch {}
    },

    flash(text) {
      this.toast = text;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => {
        this.toast = '';
      }, 6000);
    },

    async newChat() {
      try {
        const title = nextChatTitle(this.rows.map((r) => r.title));
        const id = await startChat(this.config, title);

        this.local.made[id] = {
          id, title, at: Date.now()
        };
        delete this.local.ended[id];

        this.changes++;
        this.meta = await updateChatMeta({ [id]: { createdAt: new Date().toISOString() } });
        this.changes++;
        this.sessions = [...this.sessions, { id, title }];
        this.archived = false;
        this.show(id);
      } catch (e) {
        this.flash(`Could not start a chat: ${ e.message }`);
      }
    },

    async reviewCount(text, subject) {
      if (!String(text).includes('{reviewRun}') || subject?.kind !== 'pr') {
        return undefined;
      }

      return myReviewCount(await githubToken(this.config).catch(() => ''), subject).then((n) => n ?? undefined);
    },

    async startFromRow({ row, list }) {
      const subject = {
        repo: row.repo, number: row.number, kind: row.kind, url: row.url, title: row.title,
      };
      const key = subjectKey(subject);

      this.starting = key;
      try {
        const p = promptById(this.config, list.opening);
        const text = p ? fillPrompt(p.text, subject, { reviewCount: await this.reviewCount(p.text, subject) }) : '';
        const id = await startChat(this.config, chatTitleFor(subject), text);

        this.local.made[id] = {
          id, title: chatTitleFor(subject), at: Date.now()
        };
        delete this.local.ended[id];

        this.changes++;
        this.meta = await updateChatMeta({
          [id]: {
            subject, list: list.id, createdAt: new Date().toISOString()
          }
        });
        this.changes++;
        this.sessions = [...this.sessions, { id, title: chatTitleFor(subject) }];
        this.find = false;
        this.archived = false;
        this.show(id);
        ensureFirstMessage(this.config, id, text).catch(() => {});
      } catch (e) {
        this.flash(`Could not start a chat on ${ key }: ${ e.message }`);
      } finally {
        this.starting = '';
      }
    },

    openFromFind(id) {
      this.find = false;
      this.show(id);
    },

    async askPrompt(p) {
      const chat = this.chat;

      if (!chat) {
        return;
      }
      this.prompt = {
        label: p.label, chatId: chat.id, chatTitle: chat.title, text: '', loading: true, sending: false, error: '',
      };
      const reviewCount = await this.reviewCount(p.text, chat.subject).catch(() => undefined);

      if (this.prompt?.chatId === chat.id) {
        this.prompt = {
          ...this.prompt, text: fillPrompt(p.text, chat.subject, { reviewCount }), loading: false
        };
      }
    },

    async sendPrompt(text) {
      const p = this.prompt;

      this.prompt = {
        ...p, sending: true, error: ''
      };
      try {
        const how = await sendToChat(this.config, p.chatId, text);

        this.prompt = null;
        this.flash(how === 'sent' ? `Sent "${ p.label }" to ${ p.chatTitle }.` : `"${ p.label }" is queued; ${ p.chatTitle } is waking up to read it.`);
        setTimeout(() => this.refreshReads(), 1500);
      } catch (e) {
        this.prompt = {
          ...p, sending: false, error: `Could not send: ${ e.message }`
        };
      }
    },

    async setTitle(id, title) {
      try {
        await renameChat(id, title);
        this.changes++;
        this.sessions = this.sessions.map((s) => (s.id === id ? { ...s, title } : s));
      } catch (e) {
        this.flash(`Could not rename: ${ e.message }`);
      }
    },

    async setArchived(flag) {
      const id = this.current;

      try {
        this.changes++;
        this.meta = await updateChatMeta({ [id]: { archived: flag } });
        this.flash(flag ? 'Archived. It is under Archived at the foot of the list.' : 'Back in the list.');
      } catch (e) {
        this.flash(`Could not save: ${ e.message }`);
      }
    },

    async link(subject) {
      const id = this.current;

      try {
        this.changes++;
        this.meta = await updateChatMeta({ [id]: { subject } });
        if (isPlaceholderTitle(this.chat?.title)) {
          this.setTitle(id, chatTitleFor(subject));
        }
      } catch (e) {
        this.flash(`Could not save: ${ e.message }`);
      }
    },

    async closeChat() {
      const id = this.current;

      try {
        // Let go of the pane before ending it, so this page cannot start it again.
        this.opened = this.opened.filter((x) => x !== id);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        await endChat(id);
        delete this.local.made[id];
        this.local.ended[id] = Date.now();
        this.changes++;
        this.meta = await updateChatMeta({ [id]: null });
        this.changes++;
        this.sessions = this.sessions.filter((s) => s.id !== id);
        const next = this.visible[0];

        this.current = '';
        if (this.narrow) {
          this.back();
        } else if (next) {
          this.open(next.id);
        }
      } catch (e) {
        this.flash(`Could not end the chat: ${ e.message }`);
      }
    },

    async saveSettings(config) {
      this.saving = true;
      this.saveError = '';
      try {
        this.config = await saveConfig(config);
        this.problems = [];
        this.settingsTab = '';
        this.flash('Settings saved.');
        this.refreshList();
      } catch (e) {
        this.saveError = `Could not save: ${ e.message }`;
      } finally {
        this.saving = false;
      }
    },
  },
};
</script>

<template>
  <div
    :class="['heeler', { 'heeler--narrow': narrow }]"
    :style="rootStyle"
  >
    <header class="hb">
      <template v-if="onChatScreen">
        <button
          class="hb__icon-btn"
          aria-label="Back to chats"
          data-action="back"
          @click="back"
        >
          <HIcon
            name="back"
            :size="20"
          />
        </button>
        <span :class="['hl-dot', `hl-dot--${ chat.state }`]" />
        <span class="hb__title">{{ chat.title }}</span>
        <button
          class="hb__icon-btn"
          aria-label="Chat actions"
          :aria-expanded="sheet"
          data-action="chat-menu"
          @click="sheet = true"
        >
          <HIcon
            name="more"
            :size="20"
          />
        </button>
      </template>
      <template v-else>
        <span class="hb__brand">
          <HIcon
            name="dog"
            :size="20"
          />
          Heeler
        </span>
        <span
          v-if="counts.working || counts.input"
          class="hb__counts"
        >
          <span
            v-if="counts.working"
            class="hb__count"
            :title="`${ counts.working } working`"
          ><span class="hl-dot hl-dot--working" /> {{ counts.working }}<span class="hb__count-word"> working</span></span>
          <span
            v-if="counts.input"
            class="hb__count"
            :title="`${ counts.input } waiting for you`"
          ><span class="hl-dot hl-dot--input" /> {{ counts.input }}<span class="hb__count-word"> waiting for you</span></span>
        </span>
        <span class="hb__space" />
        <template v-if="!narrow">
          <button
            class="hl-btn hl-btn--accent"
            :disabled="!config"
            data-action="find-work"
            @click="find = true"
          >
            <HIcon name="briefcase" /> Find work
          </button>
          <button
            class="hl-btn hb__btn"
            :disabled="!config || agentMissing"
            data-action="new-chat"
            @click="newChat"
          >
            <HIcon name="plus" /> New chat
          </button>
          <button
            class="hl-btn hb__btn hb__icon"
            :disabled="!config"
            title="Settings"
            aria-label="Settings"
            @click="settingsTab = 'repos'"
          >
            <HIcon name="gear" />
          </button>
          <router-link
            class="hb__back"
            :to="{ name: 'home' }"
          >
            Rancher <HIcon
              name="external"
              :size="13"
            />
          </router-link>
        </template>
        <button
          v-else
          class="hb__icon-btn"
          :aria-label="menu ? 'Close menu' : 'Menu'"
          :aria-expanded="menu"
          data-action="menu"
          @click="menu = !menu"
        >
          <HIcon
            :name="menu ? 'close' : 'menu'"
            :size="20"
          />
        </button>
      </template>
    </header>

    <div
      v-if="narrow && menu"
      class="hm-menu-back"
      @click.self="menu = false"
    >
      <nav
        class="hm-menu"
        aria-label="Heeler"
      >
        <button
          class="hl-btn hl-btn--accent hm-menu__item"
          :disabled="!config"
          data-action="find-work"
          @click="menu = false; find = true"
        >
          <HIcon name="briefcase" /> Find work
        </button>
        <button
          class="hl-btn hm-menu__item"
          :disabled="!config || agentMissing"
          data-action="new-chat"
          @click="menu = false; newChat()"
        >
          <HIcon name="plus" /> New chat
        </button>
        <button
          class="hl-btn hm-menu__item"
          :disabled="!config"
          data-action="settings"
          @click="menu = false; settingsTab = 'repos'"
        >
          <HIcon name="gear" /> Settings
        </button>
        <router-link
          class="hl-btn hl-btn--ghost hm-menu__item"
          :to="{ name: 'home' }"
        >
          <HIcon name="external" /> Back to Rancher
        </router-link>
      </nav>
    </div>

    <p
      v-if="loadError || agentMissing"
      class="hl-error hb__banner"
    >
      {{ loadError || 'The agents extension did not load, so there are no chats to show. Install it (Extensions), then reload.' }}
    </p>

    <div :class="['hm', { 'hm--narrow': narrow, [`hm--${ screen }`]: narrow }]">
      <ChatList
        v-model:search="search"
        v-model:archived="archived"
        class="hm__list"
        :rows="visible"
        :current="current"
        :archived-count="archivedCount"
        :loading="loading"
        :now="now"
        @select="show"
      />

      <main class="hm__chat">
        <template v-if="chat && config && !narrow">
          <ChatHeader
            :chat="chat"
            :config="config"
            :now="now"
            @rename="(t) => setTitle(chat.id, t)"
            @archive="setArchived"
            @close="closeChat"
            @prompt="askPrompt"
            @link="link"
          />
        </template>
        <div class="hm__panes">
          <template v-if="terminal && config">
            <div
              v-for="id in opened"
              v-show="id === current"
              :key="id"
              class="hm__pane"
            >
              <component
                :is="terminal"
                class="hm__terminal"
                :session="id"
                mode="claude"
                :command="command(id)"
              />
            </div>
          </template>
          <div
            v-if="!chat && !loading"
            class="hm__empty"
          >
            <HIcon
              name="dog"
              :size="40"
            />
            <p>Pick a chat, start a new one, or find work.</p>
            <div class="hm__empty-actions">
              <button
                class="hl-btn hl-btn--accent"
                :disabled="!config"
                @click="find = true"
              >
                <HIcon name="briefcase" /> Find work
              </button>
              <button
                class="hl-btn"
                :disabled="!config || agentMissing"
                @click="newChat"
              >
                <HIcon name="plus" /> New chat
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>

    <ChatSheet
      v-if="narrow && sheet && chat && config"
      :chat="chat"
      :config="config"
      :now="now"
      @rename="(t) => setTitle(chat.id, t)"
      @archive="setArchived"
      @close="closeChat"
      @prompt="askPrompt"
      @link="link"
      @dismiss="sheet = false"
    />

    <FindWork
      v-if="find && config"
      :config="config"
      :by-subject="bySubject"
      :states="states"
      :starting="starting"
      @close="find = false"
      @open-chat="openFromFind"
      @start-chat="startFromRow"
      @settings="settingsTab = 'repos'"
    />

    <SettingsDialog
      v-if="settingsTab && config"
      :config="config"
      :problems="problems"
      :tab="settingsTab"
      :saving="saving"
      :error="saveError"
      @close="settingsTab = ''"
      @save="saveSettings"
    />

    <PromptSend
      v-if="prompt"
      :label="prompt.label"
      :chat="prompt.chatTitle"
      :text="prompt.text"
      :loading="prompt.loading"
      :sending="prompt.sending"
      :error="prompt.error"
      @cancel="prompt = null"
      @send="sendPrompt"
    />

    <div
      v-if="toast"
      class="hl-toast"
      role="status"
    >
      {{ toast }}
    </div>
  </div>
</template>

<style scoped>
.heeler { position: fixed; inset: 0; display: flex; flex-direction: column; z-index: 10; }
.hb { display: flex; align-items: center; gap: 10px; padding: 8px 16px; background: var(--hl-bar); color: var(--hl-bar-text); flex: none; }
.hb__brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; font-size: 16px; letter-spacing: 0.01em; }
.hb__brand .h-icon { color: #e1a46f; }
.hb__counts { display: inline-flex; gap: 14px; margin-left: 14px; font-size: 12px; opacity: 0.9; }
.hb__count { display: inline-flex; align-items: center; gap: 6px; }
.hb__space { flex: 1; }
.hb__btn { background: transparent; color: var(--hl-bar-text); border-color: rgba(255, 255, 255, 0.25); }
.hb__btn:hover:not(:disabled) { background: rgba(255, 255, 255, 0.1); }
.hb__back { color: var(--hl-bar-text); opacity: 0.75; font-size: 13px; display: inline-flex; align-items: center; gap: 4px; margin-left: 6px; }
.hb__back:hover { opacity: 1; text-decoration: none; }
.hb__banner { margin: 0; padding: 8px 16px; background: rgba(200, 55, 45, 0.08); }
.hm { flex: 1; min-height: 0; display: grid; grid-template-columns: 320px 1fr; }
.hm__list { min-width: 0; }
.hm__chat { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.hm__panes { flex: 1; min-height: 0; position: relative; display: flex; }
.hm__pane { flex: 1; min-height: 0; min-width: 0; display: flex; flex-direction: column; }
.hm__terminal { flex: 1; min-height: 0; }
.hm__empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; color: var(--hl-muted); }
.hm__empty .h-icon { color: var(--hl-accent); }
.hm__empty-actions { display: flex; gap: 8px; }
.hl-toast { position: absolute; bottom: calc(18px + env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%); background: var(--hl-bar); color: var(--hl-bar-text); padding: 10px 16px; border-radius: 8px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25); z-index: 80; font-size: 13px; max-width: 80vw; }

/* The phone: one screen at a time, a compact bar, the menu and the chat's actions behind buttons. */
.hb__icon-btn {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 40px; height: 40px; border-radius: 8px; border: 0; background: transparent; color: var(--hl-bar-text);
}
.hb__icon-btn:active { background: rgba(255, 255, 255, 0.14); }
.hb__title { flex: 1; min-width: 0; font-weight: 600; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.heeler--narrow .hb { padding: calc(6px + env(safe-area-inset-top)) 8px 6px; min-height: 52px; gap: 6px; }
.heeler--narrow .hb__brand { padding-left: 6px; }
.heeler--narrow .hb__counts { margin-left: 6px; gap: 10px; font-size: 13px; }
.heeler--narrow .hb__count-word { display: none; }
.hm--narrow { grid-template-columns: 1fr; }
.hm--list .hm__chat, .hm--chat .hm__list { display: none; }
.hm-menu-back { position: absolute; inset: calc(52px + env(safe-area-inset-top)) 0 0; z-index: 65; background: rgba(15, 20, 28, 0.35); }
.hm-menu {
  display: flex; flex-direction: column; gap: 8px; padding: 12px 12px 16px;
  background: var(--hl-bar); box-shadow: 0 10px 24px rgba(0, 0, 0, 0.25); animation: hm-drop 0.15s ease-out;
}
@keyframes hm-drop { from { transform: translateY(-8px); opacity: 0.5; } }
@media (prefers-reduced-motion: reduce) { .hm-menu { animation: none; } }
.hm-menu__item { justify-content: flex-start; padding: 12px 14px; font-size: 15px; }
.hm-menu .hl-btn:not(.hl-btn--accent) { background: rgba(255, 255, 255, 0.06); color: var(--hl-bar-text); border-color: rgba(255, 255, 255, 0.18); }
.hm-menu a.hl-btn { text-decoration: none; }
</style>
