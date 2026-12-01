// The only place that talks to the backend.
//
// - Same-origin only (`/api`, proxied by Vite in dev and by a Vercel rewrite in production), so the
//   session cookie is first-party and no CORS is needed.
// - The session cookie is HttpOnly: this code never sees it. The browser attaches it.
// - CSRF: the server sets a readable XSRF-TOKEN cookie; we copy it into the X-XSRF-TOKEN header on
//   every state-changing request. Another site can't read our cookies, so it can't do this.

// Production uses the __Host- prefixed name; the dev profile (plain http) uses the plain one.
const CSRF_COOKIES = ['__Host-XSRF-TOKEN', 'XSRF-TOKEN'];

export class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status; // 0 = server unreachable
    this.code = code;
    this.fields = fields || {};
  }
}

const OFFLINE = 'Can’t reach the Edgemap server right now. Check your connection, or continue as a guest.';

// The free hosting plan puts the server to sleep after 15 quiet minutes, and waking it takes up to a
// minute. If any request is still waiting after SLOW_MS, listeners hear `true` (show a "waking up"
// note), and `false` once nothing is waiting any more.
const SLOW_MS = 3000;
const slowListeners = new Set();
let pending = 0;
let slowTimer = null;
let slow = false;

export function onSlowChange(fn) {
  slowListeners.add(fn);
}

function setSlow(value) {
  if (slow === value) return;
  slow = value;
  slowListeners.forEach((fn) => fn(value));
}

async function tracked(promise) {
  if (pending++ === 0) slowTimer = setTimeout(() => setSlow(true), SLOW_MS);
  try {
    return await promise;
  } finally {
    if (--pending === 0) {
      clearTimeout(slowTimer);
      setSlow(false);
    }
  }
}

function readCsrfCookie() {
  for (const part of document.cookie.split('; ')) {
    const i = part.indexOf('=');
    if (i > 0 && CSRF_COOKIES.includes(part.slice(0, i))) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

async function fetchCsrf() {
  try {
    await tracked(fetch('/api/auth/csrf', { credentials: 'same-origin', headers: { Accept: 'application/json' } }));
  } catch {
    throw new ApiError(0, 'offline', OFFLINE);
  }
  return readCsrfCookie();
}

/** Calls the API and returns the parsed JSON body (or null). Throws ApiError with a user-safe message. */
export async function api(method, path, body) {
  const mutating = method !== 'GET';
  for (let attempt = 0; attempt < 2; attempt++) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (mutating) headers['X-XSRF-TOKEN'] = readCsrfCookie() || (await fetchCsrf()) || '';

    let res;
    try {
      res = await tracked(fetch('/api' + path, {
        method,
        headers,
        credentials: 'same-origin',
        body: body === undefined ? undefined : JSON.stringify(body),
      }));
    } catch {
      throw new ApiError(0, 'offline', OFFLINE);
    }
    const data = res.status === 204 ? null : await res.json().catch(() => null);
    if (res.ok) return data;

    // The token cookie is rotated at login/logout; fetch a fresh one and retry once.
    if (res.status === 403 && data?.code === 'csrf' && attempt === 0) { await fetchCsrf(); continue; }
    if (!data && res.status >= 500) throw new ApiError(0, 'offline', OFFLINE); // dev proxy: backend not running
    throw new ApiError(res.status, data?.code || 'http-' + res.status, data?.detail || 'Something went wrong. Please try again.', data?.fields);
  }
  throw new ApiError(403, 'csrf', 'Please refresh the page and try again.');
}
