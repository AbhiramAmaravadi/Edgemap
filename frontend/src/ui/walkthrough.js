// Step through one request: DNS, TCP, TLS, LB, server, with the packet on the globe.
import * as N from '../engine/index.js';
import * as L from '../learn/journey.js';
import { $, ms1 } from './dom.js';
import { centroidPOV, globe } from './globe.js';
import { setView } from './modes.js';
import { D, sc, state } from './state.js';
import { tip } from './tooltip.js';
import { esc } from '../lib/escape.js';

export let journey = null;
// =====================================================================
// WALKTHROUGH (step through one request)
// =====================================================================
export const TOPO = {
  dns: [['resolver', '🔎', 'Resolver'], ['root', '🌳', 'Root'], ['tld', '📇', '.com TLD'], ['auth', '🧭', 'Auth DNS']],
  data: [['device', '📱', 'Phone'], ['router', '📶', 'Router'], ['isp', '🏢', 'ISP'], ['internet', '🌐', 'Internet'], ['edge', '🗂', 'CDN'], ['lb', '⚖️', 'LB'], ['servers', '🖥', 'Servers'], ['db', '🗄', 'DB']],
};
export function initWalkControls() {
  const sel = $('citySel');
  sel.innerHTML = N.CITIES.filter((c) => !c.sanctioned && !c.cn).sort((a, b) => a.name.localeCompare(b.name)).map((c) => `<option value="${c.id}">${c.name}</option>`).join('');
  sel.onchange = () => { state.learn.cityId = sel.value; rebuildJourney(true); };
  const tog = (id, key) => { const b = $(id); b.onclick = () => { state.learn[key] = !state.learn[key]; b.classList.toggle('on', state.learn[key]); rebuildJourney(true); }; };
  tog('optDns', 'dnsCached'); tog('optReuse', 'reuse'); tog('optMiss', 'cacheMiss');
  $('algoSel').onchange = (e) => { state.learn.algo = e.target.value; rebuildJourney(true); };
  $('prevBtn').onclick = () => { stopPlay(); goStep(state.learn.step - 1); };
  $('nextBtn').onclick = () => { stopPlay(); goStep(state.learn.step + 1); };
  $('playBtn').onclick = () => (state.learn.playing ? stopPlay() : startPlay());
  $('backBtn').onclick = () => { state.selectedCity = state.learn.cityId; setView('map'); };
}
export function rebuildJourney(keepStep) {
  $('citySel').value = state.learn.cityId;
  const prevKey = journey && journey.steps[state.learn.step] ? journey.steps[state.learn.step].key : null;
  let util = 0.55;
  if (D().nodes.some((n) => n.type === 'region' && !n.down)) {
    const ev = N.evaluate(sc(), D().nodes, D().dns);
    const city = ev.sim.perCity[state.learn.cityId];
    if (city && city.parts.length) { const rs = ev.sim.regionStats.find((r) => r.node === city.parts[0].region); if (rs) util = rs.util; }
  }
  journey = L.build({ sc: sc(), cityId: state.learn.cityId, nodes: D().nodes, dns: D().dns, dnsCached: state.learn.dnsCached, reuse: state.learn.reuse, cacheMiss: state.learn.cacheMiss, algo: state.learn.algo, util });
  let idx = 0;
  if (keepStep && prevKey) { const i = journey.steps.findIndex((s) => s.key === prevKey); idx = i >= 0 ? i : Math.min(state.learn.step, journey.steps.length - 1); }
  $('learnNote').innerHTML = journey.usingDesign
    ? `Using <b>your design</b> for ${esc(sc().brand)}.`
    : `You haven’t built anything yet, so this uses a sample ${esc(sc().brand)} setup.`;
  $('learnTotal').textContent = `${Math.round(journey.total)} ms total`;
  $('steps').innerHTML = journey.steps.map((s, i) => `<li data-i="${i}"><span class="n">${i + 1}</span><span>${s.title}</span><span class="ms">${s.ms ? '+' + (s.ms < 10 ? s.ms.toFixed(1) : Math.round(s.ms)) + ' ms' : ''}</span></li>`).join('');
  $('steps').querySelectorAll('li').forEach((li) => (li.onclick = () => { stopPlay(); goStep(+li.dataset.i); }));
  goStep(idx, true);
}
export function goStep(i, instant) {
  if (!journey) return;
  i = Math.max(0, Math.min(journey.steps.length - 1, i));
  state.learn.step = i;
  $('steps').querySelectorAll('li').forEach((li, k) => { li.classList.toggle('cur', k === i); li.classList.toggle('done', k < i); });
  renderWalkGlobe(); renderLesson(); renderWalkHud();
  const step = journey.steps[i];
  const pts = step.focus.map((k) => journey.places[k]).filter(Boolean);
  if (pts.length) globe.pointOfView(centroidPOV(pts), instant ? 600 : 1100);
}
export function renderWalkHud() {
  const elapsed = journey.steps.slice(0, state.learn.step + 1).reduce((a, s) => a + s.ms, 0);
  const step = journey.steps[state.learn.step];
  $('hud').innerHTML = `
    <div class="stat"><small>Step</small><b>${state.learn.step + 1} / ${journey.steps.length}</b></div>
    <div class="stat"><small>Clock</small><b style="color:var(--accent)">${elapsed.toFixed(1)} ms</b></div>
    <div class="stat"><small>One round trip${tip('rtt')}</small><b>${journey.R.toFixed(1)} ms</b></div>
    ${step.key === 'summary' ? '' : `<div class="stat"><small>This step</small><b>${step.ms ? '+' + step.ms.toFixed(1) + ' ms' : '0 ms'}</b></div>`}`;
}
export function renderWalkGlobe() {
  const P = journey.places, step = journey.steps[state.learn.step];
  const placeList = Object.entries(P).map(([k, p]) => ({ ...p, key: k }));
  globe.pointsData(placeList);
  const CAT = journey.color, arcs = [];
  journey.steps.forEach((s, i) => {
    if (i > state.learn.step) return;
    const current = i === state.learn.step;
    for (const [a, b] of s.arcs) {
      const A = P[a], B = P[b]; if (!A || !B) continue;
      const col = (s.cat && CAT[s.cat]) || '#4da3ff';
      arcs.push({ sLat: A.lat, sLng: A.lng, eLat: B.lat, eLng: B.lng, color: current ? [col, '#ffffff'] : [col + '30', col + '30'], stroke: current ? 1.1 : 0.35, dl: current ? 0.25 : 1, dg: current ? 0.12 : 0, time: current ? 1400 : 0,
        label: current ? `<div class="globe-tip">${esc(A.name)} → ${esc(B.name)}<br>${Math.round(N.legInfo(A, B, false).km).toLocaleString()} km</div>` : '' });
    }
  });
  globe.arcsData(arcs);
  globe.ringsData(step.focus.map((k) => P[k]).filter(Boolean).map((p) => ({ lat: p.lat, lng: p.lng, r: 3.5, color: p.kind === 'dns' ? 'rgba(167,123,255,ALPHA)' : p.kind === 'edge' ? 'rgba(46,230,214,ALPHA)' : p.kind === 'user' ? 'rgba(255,255,255,ALPHA)' : 'rgba(77,163,255,ALPHA)' })));
  const shown = placeList.filter((p) => step.focus.includes(p.key) || p.key === 'user');
  const placed = [];
  for (const p of shown) { const near = placed.filter((q) => N.distKm(p, q) < 600).length; placed.push({ ...p, _on: step.focus.includes(p.key), _stack: near }); }
  globe.htmlElementsData(placed);
}
export function renderLesson() {
  const s = journey.steps[state.learn.step];
  const active = new Set(s.active), hasEdge = !!journey.places.edge;
  const topoRow = (tag, items) => `<div class="topo-row"><span class="tag">${tag}</span>${items.filter(([k]) => k !== 'edge' || hasEdge).map(([k, e, n], i, arr) => `<div class="tn ${active.has(k) ? 'on' : ''}"><span class="e">${e}</span>${n}</div>${i < arr.length - 1 ? '<span class="tarrow">→</span>' : ''}`).join('')}</div>`;
  let extra = '';
  if (s.hops) extra = `<table class="hops">${s.hops.map((h) => `<tr><td>${h.n}</td><td>${h.name}</td><td>${h.ip}</td><td>${h.ms} ms</td></tr>`).join('')}</table><div class="note" style="margin-top:4px">Like running <code>traceroute</code>: each line is a router; times are round trips to that hop.</div>`;
  if (s.pool) extra = `<div class="pool"><div class="lbbox">⚖️ LB<br><span style="font-family:var(--mono);font-size:10px">${journey.places.region.ip}</span><br><span style="color:var(--dim)">${s.algo === 'least' ? 'least conn.' : 'round robin'}</span></div><div class="srvs">${s.pool.map((p) => `<div class="s ${p.ip === s.pick ? 'pick' : ''} ${p.healthy ? '' : 'bad'}"><span>${p.ip === s.pick ? '➜ ' : ''}${p.ip}</span><span>${p.healthy ? p.conns + ' conns' : '✗ health check'}</span></div>`).join('')}</div></div>`;
  if (s.waterfall) {
    const tot = s.total || 1;
    extra = `<div class="wf"><div class="wbar">${s.waterfall.map((w) => `<i style="width:${(100 * w.ms) / tot}%;background:${w.color}"></i>`).join('')}</div>${s.waterfall.map((w) => `<div class="wrow"><span>${w.cat}</span><span class="t" style="width:${Math.max(2, (100 * w.ms) / tot)}%;background:${w.color}"></span><span>${ms1(w.ms)}</span></div>`).join('')}<div class="wrow" style="font-weight:600"><span>Total</span><span></span><span>${Math.round(tot)} ms</span></div></div>`;
  }
  const pkt = s.packet ? `<div class="pkt-box"><div class="ph">What the packet carries (outer layers at the bottom)</div>${s.packet.map((r) => `<div class="pkt-row"><div>${r.layer}</div><div>${r.v}</div></div>`).join('')}</div>` : '';
  $('card').innerHTML = `
    <div class="lesson-head"><span class="k">STEP ${state.learn.step + 1} OF ${journey.steps.length}${s.cat ? ' · ' + s.cat.toUpperCase() : ''}</span>${s.ms ? `<span class="chip">+${s.ms.toFixed(1)} ms</span>` : ''}</div>
    <h3 style="margin-top:4px">${s.title}</h3>
    <div class="topo">${topoRow('DNS', TOPO.dns)}${topoRow('Data', TOPO.data)}</div>
    <div class="ltext">${s.text}</div>${extra}
    ${s.concept ? `<div class="concept"><b>📖 ${s.concept[0]}</b>${s.concept[1]}</div>` : ''}${pkt}`;
  $('card').scrollTop = 0;
}
export let playT = null;
export function startPlay() {
  if (state.learn.step >= journey.steps.length - 1) goStep(0);
  state.learn.playing = true; $('playBtn').textContent = '⏸ Pause';
  const tick = () => { if (!state.learn.playing) return; if (state.learn.step >= journey.steps.length - 1) { stopPlay(); return; } goStep(state.learn.step + 1); playT = setTimeout(tick, 5200); };
  playT = setTimeout(tick, 3800);
}
export function stopPlay() { state.learn.playing = false; clearTimeout(playT); const b = $('playBtn'); if (b) b.textContent = '▶ Play'; }
