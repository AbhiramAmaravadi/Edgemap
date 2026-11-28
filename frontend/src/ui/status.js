// Constraint checklist, top HUD and the infrastructure list.
import * as N from '../engine/index.js';
import { $, fmtN } from './dom.js';
import { update } from './map.js';
import { D, dKey, sc, state } from './state.js';
import { tip } from './tooltip.js';
import { esc } from '../lib/escape.js';

// ---------- Constraints / HUD / node list ----------
export function renderChecks(ev) {
  $('checks').innerHTML = ev.checks.map((c) => `<li class="check ${c.pass ? 'pass' : 'fail'}"><span class="ic">${c.pass ? '✓' : '✗'}</span><span>${c.label}</span><span class="v">${c.value}</span></li>`).join('');
  $('passCount').textContent = `${ev.checks.filter((c) => c.pass).length}/${ev.checks.length} passing`;
  const sol = $('solved');
  if (ev.allPass && D().nodes.length) {
    let msg;
    if (state.mode === 'free') msg = `✅ <b>${esc(sc().brand)} meets all your rules</b> at $${ev.sim.cost}k/mo.${sc().spike === 2 ? ' Even during a 2× traffic spike!' : ' Try the 🔥 traffic spike or an Outage to stress-test it.'}`;
    else if (D().usedSolution === 'edited') msg = `✅ Your edited version of the solver’s layout still passes ($${ev.sim.cost}k/mo). What’s the smallest change that breaks it?`;
    else if (D().usedSolution) msg = `This is the auto-solver’s layout ($${ev.sim.cost}k/mo). Now explore: scale a region down, switch DNS to Simple, or cause an outage, and see which constraint fails first.`;
    else {
      const best = getSolverCost(), diff = ev.sim.cost - best;
      msg = diff <= 0 ? `🏆 <b>Solved, and cheaper than the auto-solver</b> ($${ev.sim.cost}k vs $${best}k). Architect-level.` : `✅ <b>All constraints met!</b> Your bill: $${ev.sim.cost}k/mo. The auto-solver found $${best}k. Can you trim $${diff}k?`;
    }
    sol.innerHTML = msg; sol.classList.add('show');
  } else sol.classList.remove('show');
}
export function getSolverCost() {
  const key = dKey() + JSON.stringify(D().dns);
  if (state.solverCost[key] == null) state.solverCost[key] = N.evaluate(sc(), N.solve(sc(), D().dns), D().dns).sim.cost;
  return state.solverCost[key];
}
export function renderHud(ev) {
  const s = sc(), sim = ev.sim;
  const traffic = N.cityTraffic(s, sim.totalUsers);
  $('hud').innerHTML = `
    <div class="stat"><small>Within ${s.target.ms} ms${tip('within')}</small><b style="color:${sim.pctWithin >= s.target.pct ? 'var(--good)' : 'var(--bad)'}">${sim.pctWithin.toFixed(1)}%</b></div>
    <div class="stat"><small>p95 latency${tip('p95')}</small><b>${Number.isFinite(sim.p95) ? Math.round(sim.p95) + ' ms' : '—'}</b></div>
    <div class="stat"><small>Monthly cost${tip('cost')}</small><b style="color:${sim.cost <= s.budget ? 'inherit' : 'var(--bad)'}">$${sim.cost}k</b></div>
    <div class="stat"><small>Downtime / yr${tip('downtime')}</small><b>${sim.nRegions ? N.fmtDowntime(sim.downtimeHrs) : '—'}</b></div>
    <div class="stat"><small>Peak traffic${tip('rps')}</small><b>${fmtN(traffic.rps)} req/s</b></div>`;
}
export function renderNodes(ev) {
  const nodes = D().nodes;
  if (!nodes.length) { $('nodes').innerHTML = `<div class="empty">No servers yet. Pick Region and click ${state.mode === 'free' ? 'anywhere on the globe' : 'a white site marker'}.</div>`; return; }
  $('nodes').innerHTML = nodes.map((n, i) => {
    const s = N.siteById(n.site);
    const rs = ev.sim.regionStats.find((r) => r.node === n);
    let util = 0, barColor = 'var(--accent)';
    if (n.type === 'region' && rs) util = rs.util;
    if (n.type === 'edge' && ev.sim.edgeLoad.get(n) != null) { util = ev.sim.edgeLoad.get(n) / sc().edgeCapacity; barColor = 'var(--edge)'; }
    if (util > 0.8) barColor = 'var(--warn)';
    if (util > 0.99) barColor = 'var(--bad)';
    const col = n.down ? 'var(--bad)' : n.type === 'edge' ? 'var(--edge)' : 'var(--accent)';
    const desc = n.type === 'edge' ? 'edge' : `${n.count}× ${n.size}${n.lb ? ' + LB' : ''}`;
    return `<div class="node-row ${state.selected === n ? 'sel' : ''}" data-i="${i}"><span class="dot" style="background:${col}"></span><span>${s.name} <span style="color:var(--dim);font-size:11px">${desc}${n.down ? ' · down' : ''}</span></span>
      <span class="bar" title="load ${Math.round(util * 100)}%"><i style="width:${Math.min(100, util * 100)}%;background:${barColor}"></i></span><span class="c">$${N.nodeCost(sc(), n)}k</span></div>`;
  }).join('');
  $('nodes').querySelectorAll('.node-row').forEach((r) => (r.onclick = () => { const n = nodes[+r.dataset.i]; if (n.type === 'region') { state.selected = n; update(); } }));
}
