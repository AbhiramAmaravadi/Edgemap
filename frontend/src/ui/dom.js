// DOM helpers, number formatting, toast, and HTML escaping.

export const $ = (id) => document.getElementById(id);
export const fmtN = (x) => x >= 1e9 ? (x / 1e9).toFixed(1) + 'B' : x >= 1e6 ? (x / 1e6).toFixed(1) + 'M' : x >= 1e3 ? (x / 1e3).toFixed(x >= 1e4 ? 0 : 1) + 'k' : Math.round(x) + '';
export const fmtBw = (g) => g >= 1000 ? (g / 1000).toFixed(1) + ' Tbps' : g >= 1 ? g.toFixed(1) + ' Gbps' : (g * 1000).toFixed(0) + ' Mbps';
export const ms1 = (x) => (x < 10 ? x.toFixed(1) : Math.round(x)) + ' ms';

export let toastT;
export function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400); }

export function fakeIp(prefix, id) { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return `${prefix}.${(h % 250) + 2}`; }
