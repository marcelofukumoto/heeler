// What Heeler keeps in the cluster: its configuration, and what it knows about each chat.
//
// Both are ConfigMaps in Heeler's own namespace, made on first load. The configuration starts as
// config.mjs's seed and is edited from Settings; chats.json holds, per chat id, the subject it is
// about, whether it is archived and which list started it.
import { DEFAULT_CONFIG, normalizeConfig } from './config.mjs';
import { ensureNamespace, getConfigMap, putConfigMap, readSecretKey } from './k8s';
import { envValue } from './github.mjs';

export const HEELER_NS = 'heeler';
export const CONFIG_MAP = 'heeler-config';
export const CHATS_MAP = 'heeler-chats';
const LABELS = { 'app.kubernetes.io/part-of': 'heeler' };

function parse(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

/** The configuration, normalized; written from the seed when there is none yet. */
export async function loadConfig() {
  await ensureNamespace(HEELER_NS, LABELS);
  let cm = await getConfigMap(HEELER_NS, CONFIG_MAP);

  if (!cm) {
    await putConfigMap(HEELER_NS, CONFIG_MAP, { 'config.json': JSON.stringify(DEFAULT_CONFIG, null, 2) }, '', LABELS).catch((e) => {
      if (e.status !== 409) {
        throw e;
      }
    });
    cm = await getConfigMap(HEELER_NS, CONFIG_MAP);
  }

  return normalizeConfig(parse(cm?.data?.['config.json'] || '', null));
}

/** Save the configuration over whatever is there. */
export async function saveConfig(config) {
  const { config: clean } = normalizeConfig(config);
  const cm = await getConfigMap(HEELER_NS, CONFIG_MAP);

  await putConfigMap(HEELER_NS, CONFIG_MAP, { 'config.json': JSON.stringify(clean, null, 2) }, cm?.metadata?.resourceVersion || '', LABELS);

  return clean;
}

/** `{ [chat id]: { subject, archived, list, createdAt } }`. */
export async function loadChatMeta() {
  const cm = await getConfigMap(HEELER_NS, CHATS_MAP);

  return parse(cm?.data?.['chats.json'] || '', {}) || {};
}

/**
 * Change what is known about chats: `patch` maps an id to the fields to merge, or to null to forget
 * it. Read, changed and written with the version read, again on a conflict, so two tabs writing at
 * once both land. Answers the whole map as written.
 */
export async function updateChatMeta(patch) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const cm = await getConfigMap(HEELER_NS, CHATS_MAP);
    const all = parse(cm?.data?.['chats.json'] || '', {}) || {};

    for (const [id, fields] of Object.entries(patch)) {
      if (fields === null) {
        delete all[id];
      } else {
        all[id] = { ...(all[id] || {}), ...fields };
      }
    }
    try {
      await putConfigMap(HEELER_NS, CHATS_MAP, { 'chats.json': JSON.stringify(all) }, cm?.metadata?.resourceVersion || '', LABELS);

      return all;
    } catch (e) {
      if (e.status !== 409) {
        throw e;
      }
    }
  }
  throw new Error('Could not save the chat: it kept changing underneath');
}

let tokenCache = {
  key: '', token: '', at: 0
};

/** The GitHub token, from the .env in the Secret the configuration names. Kept for ten minutes. */
export async function githubToken(config) {
  const key = JSON.stringify(config.github);

  if (tokenCache.key === key && tokenCache.token && Date.now() - tokenCache.at < 600000) {
    return tokenCache.token;
  }
  const s = config.github.secret;
  const env = await readSecretKey(s.namespace, s.name, s.key);
  const token = envValue(env, config.github.tokenVar);

  tokenCache = {
    key, token, at: Date.now()
  };

  return token;
}
