// Server (region / CDN edge) detail card.
import * as N from '../../engine/index.js';
import { changed, renderTools } from '../build.js';
import { renderCard, selectCity } from './city.js';
import { $, fakeIp, fmtBw, fmtN, toast } from '../dom.js';
import { latColor } from '../globe.js';
import { update } from '../map.js';
import { D, S, sc, state } from '../state.js';
import { tip } from '../tooltip.js';

// =====================================================================
// Server detail card
// =====================================================================
export const STABS = [['overview', 'Overview'], ['serves', 'Who it serves'], ['failover', 'If it fails']];
export function renderServerCard() {
  const box = $('card'), s = sc(), n = state.selectedServer, site = N.siteById(n.site), sim = S.lastEval.sim;
  const isEdge = n.type === 'edge';
  const rows = sim.results.filter((r) => (isEdge ? r.entry === n : r.region === n));
  const users = rows.reduce((a, r) => a + r.users, 0);
  const tr = N.cityTraffic(s, users);
  const nearCity = N.CITIES.map((c) => ({ c, d: N.distKm(c, site) })).sort((a, b) => a.d - b.d)[0];
  const hasCity = nearCity && nearCity.d < 250 && N.scCities(s).find((c) => c.id === nearCity.c.id && c.users > 0.001);
  const head = `<button class="closex" id="closeI">×</button>
    <h3>${isEdge ? '🔷 CDN edge' : '🟦 Region'} · ${site.name}${n.down ? ' <span style="color:var(--bad);font-size:13px">DOWN</span>' : ''}</h3>
    <div class="route">${isEdge ? 'Cache close to users' + tip('edge') : `${n.count} × ${n.size} servers${n.lb ? ' behind a load balancer' : ', no load balancer'}`}${tip(isEdge ? '' : 'region')} · ${site.lat.toFixed(1)}°, ${site.lng.toFixed(1)}°</div>
    ${site.prov ? `<div class="note" style="margin-top:2px">🏢 ${site.prov}${site.cn ? '<br>🇨🇳 Mainland China partition: ICP licence required; serves Chinese users without crossing the Great Firewall.' : ''}</div>` : ''}
    ${hasCity ? `<button class="linkbtn" id="toCity" style="margin-top:6px">📍 ${nearCity.c.name} city details (its users, latency, network)</button>` : ''}
    <div class="tabs">${STABS.map(([k, t]) => `<button data-t="${k}" class="${state.serverTab === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  let body = '';
  if (state.serverTab === 'overview') {
    if (isEdge) {
      const load = sim.edgeLoad.get(n) || 0, util = load / s.edgeCapacity;
      const hit = tr.rps * s.cacheHit, miss = tr.rps - hit;
      const origins = [...new Set(rows.map((r) => N.siteById(r.region.site).name))];
      body = `<div class="kv">
        <div><small>Users via this edge${tip('users')}</small><b>${users.toFixed(1)}M</b></div>
        <div><small>Requests${tip('rps')}</small><b>${fmtN(tr.rps)}/s</b></div>
        <div><small>Bandwidth${tip('bandwidth')}</small><b>${fmtBw(tr.gbps)}</b></div>
        <div><small>Cache hits${tip('cacheHit')}</small><b style="color:var(--edge)">${fmtN(hit)}/s</b></div>
        <div><small>Misses → origin</small><b>${fmtN(miss)}/s</b></div>
        <div><small>Edge load${tip('load')}</small><b style="color:${util > 0.85 ? 'var(--bad)' : 'var(--good)'}">${Math.round(util * 100)}%</b></div>
      </div>
      <div class="note">Misses are fetched from ${origins.length ? '<b>' + origins.join(', ') + '</b>' : 'the nearest region'} and stored for the next user. Cost: $${N.nodeCost(s, n)}k/mo.</div>`;
    } else {
      const rs = sim.regionStats.find((r) => r.node === n) || { util: 0, cap: N.regionCap(s, n), proc: { base: s.procMs, queueMs: 0 } };
      const avail = N.regionAvail(n);
      const avgMs = users ? rows.reduce((a, r) => a + r.ms * r.users, 0) / users : 0;
      const eff = N.effCount(n);
      body = `<div class="kv">
        <div><small>Servers${tip('scaleOut')}</small><b>${n.count} × ${n.size}</b></div>
        <div><small>Each server${tip('scaleUp')}</small><b style="font-size:11.5px">${s.sizeSpec[n.size]}</b></div>
        <div><small>Load balancer${tip('lb')}</small><b>${n.lb ? (n.algo === 'least' ? 'Least conn.' : 'Round robin') : 'None'}</b></div>
        <div><small>Capacity${tip('capacity')}</small><b>${rs.cap.toFixed(1)}M users</b></div>
        <div><small>Load${tip('load')}</small><b style="color:${rs.util > 0.85 ? 'var(--bad)' : rs.util > 0.7 ? 'var(--warn)' : 'var(--good)'}">${Math.round(rs.util * 100)}%</b></div>
        <div><small>Queueing${tip('queueing')}</small><b>${rs.proc.queueMs > 0.5 ? '+' + Math.round(rs.proc.queueMs) + ' ms' : 'none'}</b></div>
        <div><small>Users served${tip('users')}</small><b>${users.toFixed(1)}M</b></div>
        <div><small>Requests${tip('rps')}</small><b>${fmtN(rows.reduce((a, r) => a + N.cityTraffic(s, r.users).rps * (r.detail.viaEdge ? 1 - s.cacheHit : 1), 0))}/s</b></div>
        <div><small>Avg latency</small><b style="color:${latColor(avgMs)}">${users ? Math.round(avgMs) + ' ms' : '—'}</b></div>
        <div><small>Uptime${tip('regionUptime')}</small><b>${N.fmtPct(avail)}</b></div>
        <div><small>Down / yr alone${tip('downtime')}</small><b>${N.fmtDowntime((1 - avail) * 8760)}</b></div>
        <div><small>Cost${tip('cost')}</small><b>$${N.nodeCost(s, n)}k/mo</b></div>
      </div>
      <div class="h5">Inside the data centre</div>
      <table class="grid">
        <tr><td>Public entry${tip('vip')}</td><td style="font-family:var(--mono);font-size:11.5px">${fakeIp('192.0.2', n.site)}:443 ${n.lb ? '(load balancer VIP)' : '(the single server)'}</td></tr>
        <tr><td>Backends${tip('ip')}</td><td style="font-family:var(--mono);font-size:11.5px">${Array.from({ length: Math.min(n.count, 4) }, (_, i) => '10.0.1.' + (11 + i)).join(', ')}${n.count > 4 ? ` … (+${n.count - 4})` : ''}</td></tr>
        <tr><td>Serving now</td><td>${eff} of ${n.count} server${n.count > 1 ? 's' : ''}${eff < n.count ? ' <span style="color:var(--warn)">(others idle: no load balancer)</span>' : ''}</td></tr>
      </table>
      <button class="linkbtn" id="toScale">⚙️ Scale this region (sidebar)</button>`;
    }
  } else if (state.serverTab === 'serves') {
    const byCity = new Map();
    for (const r of rows) { const e = byCity.get(r.city.id) || { city: r.city, users: 0, ms: 0, via: new Set() }; e.ms = (e.ms * e.users + r.ms * r.users) / (e.users + r.users || 1); e.users += r.users; e.via.add(r.entry.type === 'edge' && !isEdge ? 'edge ' + N.siteById(r.entry.site).name : 'direct'); byCity.set(r.city.id, e); }
    const list = [...byCity.values()].sort((a, b) => b.users - a.users);
    body = list.length ? `<div class="note" style="margin-top:0">${list.length} cit${list.length > 1 ? 'ies' : 'y'} · ${users.toFixed(1)}M users · ${fmtN(tr.rps)} req/s. Click a city for its details.</div>
      <table class="grid"><tr><th>City</th><th class="r">Users</th><th class="r">Km</th><th class="r">Latency</th><th>Path</th></tr>
      ${list.map((e) => `<tr data-city="${e.city.id}" style="cursor:pointer"><td>${e.city.name}</td><td class="r">${e.users.toFixed(1)}M</td><td class="r">${Math.round(N.distKm(e.city, site)).toLocaleString()}</td><td class="r" style="color:${latColor(e.ms)}">${Math.round(e.ms)} ms</td><td style="font-size:11px;color:var(--dim)">${[...e.via].join(', ')}</td></tr>`).join('')}</table>`
      : `<div class="verdict bad">${n.down ? 'This server is down, so it serves nobody.' : D().dns.policy === 'simple' && !isEdge ? 'Simple DNS sends everyone to your first region only, so this one gets no traffic.' : 'No users are routed here: other servers are closer to everyone.'}</div>`;
  } else {
    const others = D().nodes.filter((x) => x !== n && !x.down && x.type === 'region');
    if (!users) body = `<div class="note" style="margin-top:0">It serves no users right now, so losing it changes nothing.</div>`;
    else {
      const sim2 = N.simulate(s, D().nodes, D().dns, { exclude: n });
      const moved = new Map();
      for (const r of sim2.results) if (rows.some((x) => x.city.id === r.city.id)) { const k = N.siteById((isEdge ? r.entry : r.region).site).name + (isEdge && r.entry.type !== 'edge' ? ' (direct to origin)' : ''); moved.set(k, (moved.get(k) || 0) + r.users); }
      const stranded = rows.reduce((a, r) => a + (sim2.perCity[r.city.id] ? sim2.perCity[r.city.id].unserved : 0), 0);
      const geo = D().dns.policy === 'geo';
      body = `<div class="kv" style="grid-template-columns:1fr 1fr">
          <div><small>Share within target now${tip('within')}</small><b>${sim.pctWithin.toFixed(1)}%</b></div>
          <div><small>If ${site.name} dies</small><b style="color:${sim2.pctWithin >= s.target.pct ? 'var(--good)' : 'var(--bad)'}">${sim2.pctWithin.toFixed(1)}%</b></div></div>
        ${!isEdge && (!others.length || !geo) ? `<div class="verdict bad">${!others.length ? `No other region exists: all ${users.toFixed(1)}M users go offline.` : 'Simple DNS can’t fail over: users keep getting the dead IP.'}</div>` : ''}
        ${moved.size ? `<div class="h5">Where its users go</div><table class="grid">${[...moved.entries()].sort((a, b) => b[1] - a[1]).map(([k, u]) => `<tr><td>${k}</td><td class="r">${u.toFixed(1)}M users</td></tr>`).join('')}${stranded > 0.05 ? `<tr><td style="color:var(--bad)">Stranded (no capacity)</td><td class="r">${stranded.toFixed(1)}M</td></tr>` : ''}</table>` : ''}
        ${!isEdge && geo && others.length ? `<div class="note">GeoDNS health checks notice the failure and stop handing out this IP; clients holding a cached answer wait up to the ${D().dns.ttl} s TTL${tip('ttl')}.</div>` : ''}
        <button class="linkbtn" id="doOutage">${n.down ? '✅ Restore' : '💥 Knock it out now'} (see it live on the map)</button>`;
    }
  }
  box.innerHTML = head + body;
  box.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => { state.serverTab = b.dataset.t; renderCard(); }));
  $('closeI').onclick = () => { state.selectedServer = null; renderCard(); };
  if ($('toCity')) $('toCity').onclick = () => selectCity(nearCity.c.id);
  if ($('toScale')) $('toScale').onclick = () => { state.selected = n; state.tool = 'config'; renderTools(); update(); $('cfgBox').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  if ($('doOutage')) $('doOutage').onclick = () => { n.down = !n.down; toast(n.down ? `💥 ${site.name} is down` : `${site.name} restored`); changed(); };
  box.querySelectorAll('tr[data-city]').forEach((tr) => (tr.onclick = () => { state.cityTab = 'overview'; selectCity(tr.dataset.city); }));
}
