// Free play sidebar: define your own service, users and rules.
import * as N from '../engine/index.js';
import { renderTools } from './build.js';
import { $, toast } from './dom.js';
import { update } from './map.js';
import { D, F, S, pick, sc, state, designChanged } from './state.js';
import { tip } from './tooltip.js';
import { cleanName } from '../lib/escape.js';

// ---------- Free play sidebar ----------
export function slider(o) {
  const id = 'sl_' + o.key;
  return `<div class="sl"><div class="top"><span>${o.label}${o.tip ? tip(o.tip) : ''}</span><b id="${id}_v">${o.fmt(o.get())}</b></div>
    <input type="range" id="${id}" min="${o.min}" max="${o.max}" step="${o.step}" value="${o.toSlider ? o.toSlider(o.get()) : o.get()}">${o.hint ? `<small>${o.hint}</small>` : ''}</div>`;
}
export function bindSlider(o) {
  const el = $('sl_' + o.key);
  el.oninput = () => {
    const v = o.fromSlider ? o.fromSlider(+el.value) : +el.value;
    o.set(v); $('sl_' + o.key + '_v').textContent = o.fmt(o.get());
    freeChanged();
  };
}
// Sensible starting rules per service type (all solvable with the default 60M users).
export const KIND_RULES = { web: { targetMs: 160, budget: 240 }, data: { targetMs: 150, budget: 240 }, realtime: { targetMs: 100, budget: 240 }, compute: { targetMs: 800, budget: 420 } };
export const logMs = { toSlider: (v) => Math.log10(v), fromSlider: (x) => Math.round(Math.pow(10, x)) };
export const SERVICE_SLIDERS = [
  { key: 'proc', tip: 'procMs', label: 'Server work per request', min: Math.log10(2), max: Math.log10(1500), step: 0.01, get: () => F.procMs, set: (v) => (F.procMs = v), fmt: (v) => v + ' ms', ...logMs, hint: 'CPU/GPU time per request. ≥150 ms means GPU-class machines.' },
  { key: 'resp', tip: 'respKB', label: 'Response size', min: -1, max: Math.log10(5000), step: 0.01, get: () => F.respKB, set: (v) => (F.respKB = v), fmt: (v) => (v >= 1 ? Math.round(v) + ' KB' : Math.round(v * 1000) + ' B'), toSlider: (v) => Math.log10(v), fromSlider: (x) => { const v = Math.pow(10, x); return v >= 1 ? Math.round(v) : Math.round(v * 1000) / 1000; } },
  { key: 'cache', tip: 'cacheHit', label: 'Cacheable at a CDN edge', min: 0, max: 95, step: 5, get: () => Math.round(F.cacheHit * 100), set: (v) => (F.cacheHit = v / 100), fmt: (v) => v + '%', hint: '0% disables CDN edges.' },
];
export const RULE_SLIDERS = [
  { key: 'tms', tip: 'targetMs', label: 'Latency target', min: 30, max: 1500, step: 10, get: () => F.targetMs, set: (v) => (F.targetMs = v), fmt: (v) => '≤ ' + v + ' ms' },
  { key: 'tpct', tip: 'targetPct', label: '…for this share of users', min: 50, max: 99, step: 1, get: () => F.targetPct, set: (v) => (F.targetPct = v), fmt: (v) => v + '%' },
  { key: 'bud', tip: 'budget', label: 'Monthly budget', min: 20, max: 800, step: 10, get: () => F.budget, set: (v) => (F.budget = v), fmt: (v) => '$' + v + 'k' },
];
export function renderFree() {
  $('fName').value = F.name;
  $('fName').oninput = (e) => {
    // Validate on input (allowlist), then escape on output (esc) wherever the name is shown.
    const clean = cleanName(e.target.value);
    if (clean !== e.target.value) e.target.value = clean;
    F.name = clean.trim() || 'MyService';
    freeChanged(true);
  };
  $('fKind').innerHTML = Object.entries(N.KIND_PRESETS).map(([k, p]) => `<button data-k="${k}" class="${F.kind === k ? 'on' : ''}"><b>${p.label.split(' (')[0]}</b><span>${{ web: 'shops, feeds, APIs', data: 'video, images, files', compute: 'AI, rendering, GPU', realtime: 'games, chat, maps' }[k] || ''}</span></button>`).join('');
  $('fKind').querySelectorAll('button').forEach((b) => (b.onclick = () => { F.kind = b.dataset.k; Object.assign(F, pick(N.KIND_PRESETS[F.kind]), KIND_RULES[F.kind]); toast(`Loaded typical ${N.KIND_PRESETS[F.kind].label} settings: ≤ ${F.targetMs} ms, $${F.budget}k budget. Adjust freely.`); renderFree(); freeChanged(); }));
  $('fServiceSliders').innerHTML = SERVICE_SLIDERS.map(slider).join('');
  SERVICE_SLIDERS.forEach(bindSlider);
  document.querySelectorAll('#fReuse button').forEach((b) => { b.classList.toggle('on', (+b.dataset.v === 1) === F.reuse); b.onclick = () => { F.reuse = b.dataset.v === '1'; renderFree(); freeChanged(); }; });
  $('fUsers').innerHTML = slider({ key: 'users', tip: 'users', label: 'Total users', min: 1, max: 400, step: 1, get: () => F.users, set: (v) => (F.users = v), fmt: (v) => v + 'M', hint: 'How the users are spread: set each region’s weight (0 = no users there). Mainland China starts at 0: serving it needs a region inside China and an ICP licence.' });
  bindSlider({ key: 'users', get: () => F.users, set: (v) => (F.users = v), fmt: (v) => v + 'M' });
  $('fZones').innerHTML = N.ZONES.map(([z, name]) => slider({ key: 'z_' + z, label: name, min: 0, max: 3, step: 0.25, get: () => F.zoneWeights[z], set: () => {}, fmt: (v) => '×' + v })).join('');
  N.ZONES.forEach(([z]) => bindSlider({ key: 'z_' + z, get: () => F.zoneWeights[z], set: (v) => (F.zoneWeights[z] = v), fmt: (v) => '×' + v }));
  $('fRules').innerHTML = RULE_SLIDERS.map(slider).join('');
  RULE_SLIDERS.forEach(bindSlider);
  $('fUptime').value = String(F.uptime);
  $('fUptime').onchange = (e) => { F.uptime = +e.target.value; freeChanged(); };
  const tog = (id, key) => { const b = $(id); b.classList.toggle('on', !!F[key]); b.onclick = () => { F[key] = !F[key]; b.classList.toggle('on', F[key]); freeChanged(); }; };
  tog('fRes', 'residency'); tog('fFail', 'failover'); tog('fSpike', 'spike');
  updateFreeTotals();
}
export function updateFreeTotals() {
  const cities = N.scCities(S.customSc);
  const byZone = {};
  for (const c of cities) byZone[c.zone] = (byZone[c.zone] || 0) + c.users;
  const top = Object.entries(byZone).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([z, u]) => `${N.ZONES.find((x) => x[0] === z)[1]} ${u.toFixed(0)}M`).join(', ');
  $('fUsersTotal').textContent = `${cities.reduce((a, c) => a + c.users, 0).toFixed(0)}M${F.spike ? ' (spike)' : ''} · most in ${top}`;
}
export let freeRaf = null;
export function freeChanged(nameOnly) {
  S.customSc = N.makeCustomScenario(F);
  if (!sc().edgesAllowed && state.tool === 'edge') { state.tool = 'region'; }
  if (!S.customSc.edgesAllowed) D().nodes = D().nodes.filter((n) => n.type !== 'edge');
  if (nameOnly) { designChanged(); return; }
  if (freeRaf) cancelAnimationFrame(freeRaf);
  freeRaf = requestAnimationFrame(() => { updateFreeTotals(); renderTools(); update(); });
}
