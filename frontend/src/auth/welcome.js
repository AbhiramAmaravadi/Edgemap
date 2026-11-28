// Welcome screen (log in / create account / continue as guest) and the guest-mode banner.
import { $ } from '../ui/dom.js';
import { session, startGuest, isGuest, hasUnsavedWork, login } from './session.js';

export function initWelcome({ onEnter }) {
  const overlay = $('welcome');

  document.querySelectorAll('#welcomeTabs button').forEach((b) => {
    b.onclick = () => setTab(b.dataset.tab);
  });

  $('authForm').addEventListener('submit', async (e) => {
    e.preventDefault(); // never let the browser post the form anywhere
    const form = e.currentTarget;
    const email = form.email.value.trim();
    const password = form.password.value;
    const msg = $('authMsg');
    if (!form.email.checkValidity()) return showMsg('Enter a valid email address.', 'bad');
    if (password.length < 12) return showMsg('Passwords need at least 12 characters.', 'bad');
    const res = await login(email, password);
    form.password.value = ''; // don't keep the password around in the DOM
    if (!res.ok) showMsg('Accounts aren’t live yet: we’re building the secure backend. Your details were not sent anywhere. For now, continue as a guest.', 'warn');
    function showMsg(text, kind) { msg.textContent = text; msg.className = 'authmsg ' + kind; }
  });

  $('guestBtn').onclick = () => {
    startGuest();
    overlay.classList.add('hidden');
    $('guestBar').classList.remove('hidden');
    onEnter();
  };

  $('guestLogin').onclick = () => openWelcome('login');
  $('welcomeClose').onclick = () => { if (session.status !== 'anonymous') overlay.classList.add('hidden'); };

  // Warn before a refresh/close would wipe a guest's work.
  window.addEventListener('beforeunload', (e) => {
    if (isGuest() && hasUnsavedWork()) { e.preventDefault(); e.returnValue = ''; }
  });

  setTab('login');
}

function setTab(t) {
  document.querySelectorAll('#welcomeTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  const form = $('authForm');
  form.password.setAttribute('autocomplete', t === 'login' ? 'current-password' : 'new-password');
  $('authSubmit').textContent = t === 'login' ? 'Log in' : 'Create account';
  $('pwHint').classList.toggle('hidden', t === 'login');
  $('authMsg').textContent = '';
  $('authMsg').className = 'authmsg';
}

export function openWelcome(t = 'login') {
  setTab(t);
  $('welcomeClose').classList.toggle('hidden', session.status === 'anonymous');
  $('welcome').classList.remove('hidden');
  $('authForm').email.focus();
}
