// The local cluster's Kubernetes API through Rancher, as the signed-in user, and a command run in a pod.

const BASE = '/k8s/clusters/local';

function csrf() {
  const m = /(?:^|;\s*)CSRF=([^;]+)/.exec(document.cookie || '');

  return m ? decodeURIComponent(m[1]) : '';
}

/** One API call. Throws an Error with `.status` on anything but 2xx. */
export async function k8s(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${ BASE }${ path }`, {
    method,
    credentials: 'same-origin',
    headers:     {
      Accept: 'application/json', 'Content-Type': 'application/json', 'X-Api-Csrf': csrf(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;

  try {
    json = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok) {
    const err = new Error(json?.message || `${ method } ${ path } answered ${ res.status }`);

    err.status = res.status;
    throw err;
  }

  return json;
}

/** A ConfigMap, or null when there is none. */
export async function getConfigMap(namespace, name) {
  try {
    return await k8s(`/api/v1/namespaces/${ namespace }/configmaps/${ name }`);
  } catch (e) {
    if (e.status === 404) {
      return null;
    }
    throw e;
  }
}

/** Write a ConfigMap's data: replace it when `resourceVersion` is given (409 if it moved), create it otherwise. */
export function putConfigMap(namespace, name, data, resourceVersion = '', labels = {}) {
  const body = {
    apiVersion: 'v1',
    kind:       'ConfigMap',
    metadata:   {
      name, namespace, labels, ...(resourceVersion ? { resourceVersion } : {}),
    },
    data,
  };

  return resourceVersion ? k8s(`/api/v1/namespaces/${ namespace }/configmaps/${ name }`, { method: 'PUT', body }) : k8s(`/api/v1/namespaces/${ namespace }/configmaps`, { method: 'POST', body });
}

/** Make a namespace if it is not there. */
export async function ensureNamespace(name, labels = {}) {
  try {
    await k8s(`/api/v1/namespaces/${ name }`);
  } catch (e) {
    if (e.status !== 404) {
      throw e;
    }
    await k8s('/api/v1/namespaces', {
      method: 'POST',
      body:   {
        apiVersion: 'v1', kind: 'Namespace', metadata: { name, labels }
      },
    }).catch((err) => {
      if (err.status !== 409) {
        throw err;
      }
    });
  }
}

function bytesOf(b64) {
  const bin = atob(b64 || '');
  const bytes = new Uint8Array(bin.length);

  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }

  return bytes;
}

/** Base64 frames as one UTF-8 string: joined as bytes first, since a character can span two frames. */
function decode(...frames) {
  const parts = frames.map(bytesOf);
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;

  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }

  return new TextDecoder().decode(all);
}

/** One key of a Secret, decoded, or '' when the Secret or the key is not there. */
export async function readSecretKey(namespace, name, key) {
  try {
    const s = await k8s(`/api/v1/namespaces/${ namespace }/secrets/${ name }`);

    return decode(s?.data?.[key] || '');
  } catch (e) {
    if (e.status === 404) {
      return '';
    }
    throw e;
  }
}

/** Text as base64 (UTF-8), for passing anything as one argv entry. */
export function toBase64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let bin = '';

  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }

  return btoa(bin);
}

/**
 * Run a command in a pod and collect what it prints. Resolves `{ stdout, stderr, ok }` when the
 * command ends; rejects when the socket cannot open or the time runs out.
 */
export function podExec({
  namespace, pod, container, command, timeoutMs = 30000,
}) {
  const params = new URLSearchParams({
    container, stdout: 'true', stderr: 'true'
  });

  for (const part of command) {
    params.append('command', part);
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${ proto }//${ location.host }${ BASE }/api/v1/namespaces/${ namespace }/pods/${ pod }/exec?${ params }`;

  return new Promise((resolve, reject) => {
    const chunks = {
      1: [], 2: [], 3: []
    };
    let done = false;
    let ws;

    const finish = (fn, value) => {
      if (!done) {
        done = true;
        clearTimeout(timer);
        try {
          ws.close();
        } catch {}
        fn(value);
      }
    };
    const timer = setTimeout(() => finish(reject, new Error(`The command in ${ pod } took longer than ${ Math.round(timeoutMs / 1000) }s`)), timeoutMs);

    try {
      ws = new WebSocket(url, 'base64.channel.k8s.io');
    } catch (e) {
      return finish(reject, e);
    }
    ws.onmessage = (ev) => {
      const s = typeof ev.data === 'string' ? ev.data : '';
      const ch = s.charAt(0);

      if (chunks[ch] && s.length > 1) {
        chunks[ch].push(s.slice(1));
      }
    };
    ws.onerror = () => finish(reject, new Error(`Could not run a command in ${ pod }`));
    ws.onclose = () => {
      const join = (ch) => decode(...chunks[ch]);
      const status = join(3);

      finish(resolve, {
        stdout: join(1), stderr: join(2), ok: !status || /"status":"Success"/.test(status)
      });
    };
  });
}
