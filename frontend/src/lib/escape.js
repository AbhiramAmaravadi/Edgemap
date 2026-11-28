// Output encoding for anything user-controlled that ends up inside HTML.
//
// Rule of thumb used across the UI: static data (city names, glossary, our own copy) can go into
// template strings as-is; ANY value a user typed (today: the Free play service name; later: saved
// design names, usernames…) must pass through esc() before it is placed inside innerHTML.
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

export function esc(value) {
  return String(value ?? '').replace(/[&<>"'`]/g, (ch) => MAP[ch]);
}

// Input validation (defence in depth): what a service name may contain at all.
// Letters/numbers in any language, spaces and a few punctuation marks; max 40 characters.
export const NAME_MAX = 40;
export function cleanName(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N} .,&'_-]/gu, '')
    .replace(/\s+/g, ' ')
    .slice(0, NAME_MAX);
}
