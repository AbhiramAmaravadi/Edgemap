// Who is using the app: nobody yet (welcome screen), a guest (nothing saved) or a logged-in user.
// The UI only talks to this module and sync.js; neither knows about cookies or tokens.
import { designs } from '../ui/state.js';
import { api } from './api.js';
import { hasPendingSaves } from './sync.js';

export const session = {
  status: 'anonymous', // 'anonymous' | 'guest' | 'user'
  user: null,          // { email } when logged in
};

export function startGuest() {
  session.status = 'guest';
  session.user = null;
}

export const isGuest = () => session.status === 'guest';
export const isUser = () => session.status === 'user';

/** Asks the server whether this browser already has a session. Returns 'user', 'none' or 'offline'. */
export async function restore() {
  try {
    const me = await api('GET', '/me');
    setUser(me.email);
    return 'user';
  } catch (e) {
    return e.status === 0 ? 'offline' : 'none';
  }
}

export async function login(email, password) {
  const res = await api('POST', '/auth/login', { email, password });
  setUser(res.email);
}

export async function logout() {
  try {
    await api('POST', '/auth/logout');
  } finally {
    session.status = 'anonymous';
    session.user = null;
  }
}

export const requestSignup = (email) => api('POST', '/auth/signup', { email });
export const completeSignup = (token, password) => api('POST', '/auth/signup/complete', { token, password });
export const requestReset = (email) => api('POST', '/auth/password/forgot', { email });
export const completeReset = (token, password) => api('POST', '/auth/password/reset', { token, password });
export const changePassword = (currentPassword, newPassword) => api('POST', '/me/password', { currentPassword, newPassword });

export async function deleteAccount(password) {
  await api('DELETE', '/me', { password });
  session.status = 'anonymous';
  session.user = null;
}

// True when leaving the page would lose something.
export function hasUnsavedWork() {
  if (isUser()) return hasPendingSaves();
  return Object.values(designs).some((d) => d.nodes.length > 0);
}

function setUser(email) {
  session.status = 'user';
  session.user = { email };
}
