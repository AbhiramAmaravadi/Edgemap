// Who is using the app.
//
// Today there is only guest mode: everything lives in memory and is lost on refresh.
// Next step (backend): 'user' sessions backed by the Spring Boot API with an HttpOnly session cookie.
// The UI only talks to this module, so swapping in real accounts won't touch the rest of the app.
import { designs } from '../ui/state.js';

export const session = {
  status: 'anonymous', // 'anonymous' (welcome screen) | 'guest' | 'user'
  user: null,          // { email } once real accounts exist
};

export function startGuest() {
  session.status = 'guest';
  session.user = null;
}

export const isGuest = () => session.status === 'guest';

// True when a refresh would throw away something the player built.
export function hasUnsavedWork() {
  return Object.values(designs).some((d) => d.nodes.length > 0);
}

// Placeholder until the API exists. Deliberately does NOT send credentials anywhere.
export async function login(/* email, password */) {
  return { ok: false, reason: 'not-available' };
}
