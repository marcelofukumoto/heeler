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
    HIcon, ChatList, ChatHeader, PromptSend, FindWork, SettingsDialog,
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
  },

  async mounted() {
    this.renamed = new Set();
    this.changes = 0;
    this.local = { made: {}, ended: {} };
    window.addEventListener('hashchange', this.fromHash);
    document.addEventListener('visibilitychange', this.onVisible);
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
    document.removeEventListener('visibilitychange', this.onVisible);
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

    fromHash() {
      const id = decodeURIComponent(location.hash.slice(1));

      if (id && id !== this.current && this.rows.some((r) => r.id === id)) {
        this.open(id);
      }
    },

    open(id) {
      const row = this.rows.find((r) => r.id === id);

      if (row && row.archived !== this.archived) {
        this.archived = row.archived;
      }
      this.current = id;
      this.opened = [id, ...this.opened.filter((x) => x !== id)].slice(0, KEEP_PANES);
      if (location.hash.slice(1) !== id) {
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
        this.open(id);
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
        this.open(id);
        ensureFirstMessage(this.config, id, text).catch(() => {});
      } catch (e) {
        this.flash(`Could not start a chat on ${ key }: ${ e.message }`);
      } finally {
        this.starting = '';
      }
    },

    openFromFind(id) {
      this.find = false;
      this.open(id);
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
        if (next) {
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
  <div class="heeler">
    <header class="hb">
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
        ><span class="hl-dot hl-dot--working" /> {{ counts.working }} working</span>
        <span
          v-if="counts.input"
          class="hb__count"
        ><span class="hl-dot hl-dot--input" /> {{ counts.input }} waiting for you</span>
      </span>
      <span class="hb__space" />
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
    </header>

    <p
      v-if="loadError || agentMissing"
      class="hl-error hb__banner"
    >
      {{ loadError || 'The agents extension did not load, so there are no chats to show. Install it (Extensions), then reload.' }}
    </p>

    <div class="hm">
      <ChatList
        v-model:search="search"
        v-model:archived="archived"
        class="hm__list"
        :rows="visible"
        :current="current"
        :archived-count="archivedCount"
        :loading="loading"
        :now="now"
        @select="open"
      />

      <main class="hm__chat">
        <template v-if="chat && config">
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
.hl-toast { position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%); background: var(--hl-bar); color: var(--hl-bar-text); padding: 10px 16px; border-radius: 8px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25); z-index: 80; font-size: 13px; max-width: 80vw; }
</style>
