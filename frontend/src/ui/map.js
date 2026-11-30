// Map view: draws arcs/rings/markers, recomputes the simulation, hint/solve/reset.
import * as N from '../engine/index.js';
import { renderConfig, renderDnsControls, renderTools } from './build.js';
import { renderCard } from './cards/city.js';
import { $, toast } from './dom.js';
import { globe, latColor } from './globe.js';
import { D, S, dKey, designChanged, designs, freshDesign, sc, state } from './state.js';
import { renderChecks, renderHud, renderNodes } from './status.js';

export function refreshMapGlobe() {
  const ev = S.lastEval;
  globe.pointsData(N.scCities(sc()));
  const arcs = [];
  if (ev) {
    const seenBack = new Set();
    for (const r of ev.sim.results) {
      if (r.users < 0.05) continue;
      const entry = N.siteById(r.entry.site);
      const sel = state.selectedCity === r.city.id, dim = state.selectedCity && !sel;
      const col = latColor(r.ms);
      arcs.push({ sLat: r.city.lat, sLng: r.city.lng, eLat: entry.lat, eLng: entry.lng, color: dim ? ['#ffffff10', '#ffffff10'] : [col, sel ? '#ffffff' : col + '55'], stroke: sel ? 0.9 : 0.35 + Math.min(0.5, r.users * 0.04), dl: 0.35, dg: 0.25, time: 600 + Math.min(4000, r.ms * 8) });
      if (r.entry !== r.region) {
        const key = r.entry.site + '>' + r.region.site;
        if (!seenBack.has(key) || sel) {
          seenBack.add(key);
          const o = N.siteById(r.region.site);
          arcs.push({ sLat: entry.lat, sLng: entry.lng, eLat: o.lat, eLng: o.lng, color: dim ? ['#ffffff08', '#ffffff08'] : ['#2ee6d6aa', '#4da3ff66'], stroke: sel ? 0.6 : 0.2, dl: 0.35, dg: 0.25, time: 2600 });
        }
      }
    }
    for (const u of ev.sim.unserved) arcs.push({ sLat: u.city.lat, sLng: u.city.lng, eLat: u.city.lat + 4, eLng: u.city.lng + 4, color: ['#a77bff', '#a77bff00'], stroke: 0.5, dl: 0.35, dg: 0.25, time: 900 });
  }
  globe.arcsData(arcs);
  const nodes = D().nodes;
  globe.ringsData(nodes.map((n) => { const st = N.siteById(n.site); return n.down ? { lat: st.lat, lng: st.lng, r: 6, color: 'rgba(255,90,95,ALPHA)' } : { lat: st.lat, lng: st.lng, r: n.type === 'region' ? 3 + Math.min(5, N.effCount(n) * 0.5) : 3, color: n.type === 'region' ? 'rgba(77,163,255,ALPHA)' : 'rgba(46,230,214,ALPHA)' }; }));
  const custom = nodes.map((n) => N.siteById(n.site)).filter((s) => s.custom);
  globe.htmlElementsData(N.SITES.concat(custom).map((x) => ({ ...x })));
}


// ---------- Main update ----------
export function update() {
  S.lastEval = N.evaluate(sc(), D().nodes, D().dns);
  if (state.selected && !D().nodes.includes(state.selected)) state.selected = null;
  renderChecks(S.lastEval); renderHud(S.lastEval); renderNodes(S.lastEval); renderConfig(); renderDnsControls();
  refreshMapGlobe(); renderCard();
  designChanged();
}

$('hintBtn').onclick = () => {
  state.hintLevel = Math.min(state.hintLevel + 1, 2);
  const h = N.hint(sc(), D().nodes, D().dns, state.hintLevel);
  const box = $('hintbox');
  box.innerHTML = `💡 ${h}${state.hintLevel < 2 ? '<br><span style="opacity:.7;font-size:12px">Click Hint again for a stronger nudge.</span>' : ''}`;
  box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
};
$('solveBtn').onclick = () => {
  const d = D();
  if (d.dns.policy !== 'geo') d.dns = { policy: 'geo', ttl: 60 };
  const btn = $('solveBtn'); btn.textContent = '…thinking'; btn.disabled = true;
  setTimeout(() => {
    d.nodes = N.solve(sc(), d.dns);
    d.usedSolution = true;
    const ev = N.evaluate(sc(), d.nodes, d.dns);
    state.solverCost[dKey() + JSON.stringify(d.dns)] = ev.sim.cost;
    $('hintbox').classList.remove('show');
    state.selected = d.nodes.find((n) => n.type === 'region') || null;
    state.tool = 'config'; renderTools();
    btn.textContent = '✨ Solution'; btn.disabled = false;
    toast(ev.allPass ? 'Auto-design loaded. Click regions to see how they’re scaled.' : 'Best the auto-designer could do: some rules can’t all be met. Try loosening them.');
    update();
  }, 30);
};
$('resetBtn').onclick = () => { designs[dKey()] = freshDesign(); state.selected = null; state.selectedCity = null; $('hintbox').classList.remove('show'); update(); };
