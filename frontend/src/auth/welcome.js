// Welcome screen (log in / create account / guest), emailed-link pages, the account panel and the
// bars at the top. All text that comes from the user or the server is set with textContent.
import { $, toast } from '../ui/dom.js';
import * as S from './session.js';
import { loadAccountDesigns, onSaveStatus, stopSync } from './sync.js';
import { onSlowChange } from './api.js';

const WAKING = 'Waking up the server… After a quiet spell this can take up to a minute on the free plan.';

const VIEWS = {
  login: { tabs: true, email: true, pw: 'current-password', submit: 'Log in', forgot: true, guest: true },
  signup: {
    tabs: true, email: true, submit: 'Email me a sign-up link', guest: true,
    intro: 'Enter your email and we’ll send you a link to choose your password. That way nobody can open an account with an address they don’t own.',
  },
  forgot: {
    heading: 'Reset your password', email: true, submit: 'Send reset link', back: true,
    intro: 'Enter your account’s email and we’ll send you a link to choose a new password.',
  },
  'set-signup': { heading: 'Choose your password', intro: 'Last step: pick a password for your new account.', pw: 'new-password', hint: true, submit: 'Create account' },
  'set-reset': { heading: 'Choose a new password', intro: 'After this you’ll be logged out on every other device.', pw: 'new-password', hint: true, submit: 'Save new password', back: true },
};

let view = 'login';
let linkToken = null; // from an emailed link; kept in memory only
let onEnter = () => {};

export function initWelcome(opts) {
  onEnter = opts.onEnter;
  document.querySelectorAll('#welcomeTabs button').forEach((b) => { b.onclick = () => setView(b.dataset.tab); });
  $('forgotLink').onclick = () => setView('forgot');
  $('backLink').onclick = () => { linkToken = null; setView('login'); };
  $('authForm').addEventListener('submit', onSubmit);

  $('guestBtn').onclick = () => {
    S.startGuest();
    $('welcome').classList.add('hidden');
    $('guestBar').classList.remove('hidden');
    onEnter();
  };
  $('guestLogin').onclick = () => openWelcome('login');
  $('accountBtn').onclick = openAccount;
  $('welcomeClose').onclick = closeWelcome;
  $('welcome').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeWelcome(); });

  $('logoutBtn').onclick = async () => {
    try { await S.logout(); } catch { /* the session is dropped locally either way */ }
    leaveAccount('You’re logged out.');
  };
  $('pwChangeForm').addEventListener('submit', onChangePassword);
  $('deleteForm').addEventListener('submit', onDeleteAccount);
  onSaveStatus(showSaveStatus);
  onSlowChange((isSlow) => {
    const msg = $('authMsg');
    if (isSlow) showMsg(WAKING, 'warn');
    else if (!isSlow && msg.textContent === WAKING) showMsg('');
  });

  // An emailed link pasted into a tab that already has Edgemap open only changes the #hash.
  window.addEventListener('hashchange', () => {
    const link = readLinkFromUrl();
    if (link) { linkToken = link.token; openWelcome(link.kind === 'signup' ? 'set-signup' : 'set-reset'); }
  });

  window.addEventListener('beforeunload', (e) => {
    if (S.hasUnsavedWork()) { e.preventDefault(); e.returnValue = ''; }
  });
}

/** Decides what to show on page load: an emailed link, the app (already logged in) or the welcome screen. */
export async function startAuth() {
  const link = readLinkFromUrl();
  const status = await S.restore();
  if (link) {
    linkToken = link.token;
    openWelcome(link.kind === 'signup' ? 'set-signup' : 'set-reset');
    return;
  }
  if (status === 'user') return enterAsUser();
  setView('login');
  if (status === 'offline') showMsg('Accounts are unavailable right now (the server can’t be reached). You can still continue as a guest.', 'warn');
}

export function openWelcome(v = 'login') {
  setView(v);
  $('welcome').classList.remove('hidden');
  focusFirst();
}

// ---------- Views ----------

function setView(v) {
  view = v;
  const cfg = VIEWS[v];
  const form = $('authForm');
  $('accountPanel').classList.add('hidden');
  form.classList.remove('hidden');
  $('welcomeTabs').classList.toggle('hidden', !cfg.tabs);
  document.querySelectorAll('#welcomeTabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === v);
    b.setAttribute('aria-selected', String(b.dataset.tab === v));
  });
  setText('authHeading', cfg.heading);
  setText('authIntro', cfg.intro);
  $('emailRow').classList.toggle('hidden', !cfg.email);
  $('pwRow').classList.toggle('hidden', !cfg.pw);
  if (cfg.pw) form.password.setAttribute('autocomplete', cfg.pw);
  form.password.value = '';
  $('pwHint').classList.toggle('hidden', !cfg.hint);
  $('authSubmit').textContent = cfg.submit;
  $('forgotLink').classList.toggle('hidden', !cfg.forgot);
  $('backLink').classList.toggle('hidden', !cfg.back);
  $('guestArea').classList.toggle('hidden', !cfg.guest || S.isUser());
  $('welcomeClose').classList.toggle('hidden', S.session.status === 'anonymous');
  showMsg('');
}

function openAccount() {
  $('welcomeTabs').classList.add('hidden');
  $('authForm').classList.add('hidden');
  $('guestArea').classList.add('hidden');
  $('accountPanel').classList.remove('hidden');
  $('acctEmail').textContent = S.session.user?.email || '';
  $('welcomeClose').classList.remove('hidden');
  $('pwChangeMsg').textContent = '';
  $('deleteMsg').textContent = '';
  $('welcome').classList.remove('hidden');
  $('logoutBtn').focus();
}

function closeWelcome() {
  if (S.session.status !== 'anonymous') $('welcome').classList.add('hidden');
}

// ---------- Actions ----------

async function onSubmit(e) {
  e.preventDefault(); // never let the browser post the form anywhere itself
  const form = e.currentTarget;
  const cfg = VIEWS[view];
  const email = form.email.value.trim();
  const password = form.password.value;

  if (cfg.email && (!email || !form.email.checkValidity())) return showMsg('Enter a valid email address.', 'bad');
  if (cfg.pw === 'current-password' && !password) return showMsg('Enter your password.', 'bad');
  if (cfg.pw === 'new-password' && [...password].length < 12) return showMsg('Use at least 12 characters. A few random words work well.', 'bad');

  busy($('authSubmit'), true);
  try {
    if (view === 'login') {
      await S.login(email, password);
      await enterAsUser();
    } else if (view === 'signup') {
      const res = await S.requestSignup(email);
      showMsg(res.message + ' The link expires in 1 hour.', 'ok');
    } else if (view === 'forgot') {
      const res = await S.requestReset(email);
      showMsg(res.message + ' The link expires in 30 minutes.', 'ok');
    } else if (view === 'set-signup' || view === 'set-reset') {
      const done = view === 'set-signup' ? S.completeSignup : S.completeReset;
      const res = await done(linkToken, password);
      linkToken = null;
      await S.login(res.email, password); // log in the normal way, with the password just chosen
      await enterAsUser(view === 'set-signup' ? 'Welcome! Your account is ready and your designs will save automatically.' : 'Password changed. Other devices were logged out.');
    }
  } catch (err) {
    showMsg(errorText(err), err.status === 0 ? 'warn' : 'bad');
  } finally {
    form.password.value = ''; // don't keep passwords in the DOM
    busy($('authSubmit'), false);
  }
}

async function enterAsUser(message) {
  $('welcome').classList.add('hidden');
  $('guestBar').classList.add('hidden');
  $('userEmail').textContent = S.session.user.email;
  $('userBar').classList.remove('hidden');
  showSaveStatus('saved');
  try {
    const kept = await loadAccountDesigns();
    if (kept) toast(`Kept the ${kept === 1 ? 'design' : kept + ' designs'} you built in this browser and saved ${kept === 1 ? 'it' : 'them'} to your account.`);
    else if (message) toast(message);
  } catch (err) {
    toast('Couldn’t load your saved designs: ' + errorText(err));
  }
  onEnter();
}

/** After logout or account deletion: forget the account's designs and go back to the welcome screen. */
function leaveAccount(message) {
  stopSync();
  $('userBar').classList.add('hidden');
  onEnter();
  openWelcome('login');
  showMsg(message, 'ok');
}

async function onChangePassword(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const msg = $('pwChangeMsg');
  const show = (text, kind) => { msg.textContent = text; msg.className = 'authmsg ' + kind; };
  if (!form.current.value) return show('Enter your current password.', 'bad');
  if ([...form.next.value].length < 12) return show('Use at least 12 characters for the new password.', 'bad');
  const btn = form.querySelector('button[type=submit]');
  busy(btn, true);
  try {
    await S.changePassword(form.current.value, form.next.value);
    show('Password changed. Other devices were logged out.', 'ok');
  } catch (err) {
    show(errorText(err), 'bad');
  } finally {
    form.current.value = '';
    form.next.value = '';
    busy(btn, false);
  }
}

async function onDeleteAccount(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const msg = $('deleteMsg');
  if (!form.password.value) { msg.textContent = 'Enter your password to confirm.'; msg.className = 'authmsg bad'; return; }
  const btn = form.querySelector('button[type=submit]');
  busy(btn, true);
  try {
    await S.deleteAccount(form.password.value);
    leaveAccount('Your account and all its designs were deleted.');
  } catch (err) {
    msg.textContent = errorText(err);
    msg.className = 'authmsg bad';
  } finally {
    form.password.value = '';
    busy(btn, false);
  }
}

function showSaveStatus(status, err) {
  const el = $('saveState');
  const text = {
    pending: 'Unsaved changes…',
    saving: 'Saving…',
    saved: 'All changes saved',
    error: err?.status === 401 ? 'Not saved: your session ended' : 'Not saved yet: ' + (err?.message || 'error'),
  }[status];
  el.textContent = text;
  el.classList.toggle('bad', status === 'error');
  if (status === 'error' && err?.status === 401) {
    S.session.status = 'anonymous';
    openWelcome('login');
    showMsg('Your session ended. Log in again and your changes will be saved.', 'warn');
  }
}

// ---------- Helpers ----------

/** Reads #signup=TOKEN or #reset=TOKEN and removes it from the address bar and history. */
function readLinkFromUrl() {
  const m = location.hash.match(/^#(signup|reset)=([A-Za-z0-9_-]{20,100})$/);
  if (!location.hash) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return m ? { kind: m[1], token: m[2] } : null;
}

function errorText(err) {
  if (err?.code === 'invalid-input' && err.fields) {
    const first = Object.values(err.fields)[0];
    if (first) return first;
  }
  return err?.message || 'Something went wrong. Please try again.';
}

function showMsg(text, kind = '') {
  const msg = $('authMsg');
  msg.textContent = text;
  msg.className = 'authmsg' + (kind ? ' ' + kind : '');
}

function setText(id, text) {
  $(id).textContent = text || '';
  $(id).classList.toggle('hidden', !text);
}

function busy(btn, on) {
  btn.disabled = on;
  btn.setAttribute('aria-busy', String(on));
}

function focusFirst() {
  const cfg = VIEWS[view];
  const form = $('authForm');
  (cfg.email ? form.email : form.password).focus();
}
