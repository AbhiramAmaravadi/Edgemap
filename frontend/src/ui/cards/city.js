// City detail card: overview, latency, traffic, network and failover tabs.
import * as N from '../../engine/index.js';
import { renderServerCard } from './server.js';
import { $, fakeIp, fmtBw, fmtN } from '../dom.js';
import { latColor } from '../globe.js';
import { refreshMapGlobe, update } from '../map.js';
import { setView } from '../modes.js';
import { D, S, sc, state } from '../state.js';
import { tip } from '../tooltip.js';
import { esc } from '../../lib/escape.js';

// =====================================================================
// City detail (tabs)
// =====================================================================
export const APP_REQ = { data: 'GET /media/…/seg-001.m4s', realtime: 'frame {type:update, …}', compute: 'POST /v1/jobs {…}', web: 'GET /api/v1/feed' };
export const reqFor = (s) => ({ streamflix: 'GET /title/8812/seg-001.m4s', ridenow: 'WS frame {driver:91, lat, lng}', rendercloud: 'POST /v1/render {prompt}' }[s.id] || APP_REQ[s.kindKey] || 'GET /');
export const TABS = [['overview', 'Overview'], ['latency', 'Latency'], ['traffic', 'Traffic'], ['network', 'Network'], ['failover', 'Failover']];

export function selectCity(id) { state.selectedCity = id; state.selectedServer = null; refreshMapGlobe(); renderCard(); }
export function openServer(node) {
  state.selectedServer = node; state.selectedCity = null;
  if (node.type === 'region') state.selected = node;
  update();
}

export function renderCard() {
  const box = $('card'), s = sc();
  if (state.selectedServer && S.lastEval && D().nodes.includes(state.selectedServer)) { renderServerCard(); return; }
  state.selectedServer = null;
  if (!state.selectedCity || !S.lastEval) {
    box.innerHTML = state.mode === 'free'
      ? `<h3>Free play: build your own</h3>
        <div class="route">Define your service, users and rules on the left. Then click anywhere on the globe to build.</div>
        <div style="font-size:12.5px;color:#c5d1e8;line-height:1.55">
        <b>Try this:</b> pick a service type, put most users in one region, set a tight latency target, then see how many regions it takes. Turn on the <b>🔥 traffic spike</b> or knock out a region with <b>💥 Outage</b> to stress-test it.<br><br>
        <b>Click any city</b> for its traffic (requests/s, bandwidth), latency breakdown, network path (DNS, IPs, hops, packets) and what happens if its server dies.</div>`
      : `<h3>City details</h3>
        <div class="route">Click any city dot for its full picture: traffic, latency breakdown, network path and failover.</div>
        <div style="font-size:12.5px;color:#c5d1e8;line-height:1.55">
        <b>How to play:</b> place regions near users, then <b>scale</b> them: more servers behind a load balancer (<b>out</b>) or bigger servers (<b>up</b>). Use <b>GeoDNS</b> so users reach their nearest region. Turn every constraint green.<br><br>
        <b>Rule of thumb:</b> light in fiber covers ~200 km/ms and cables run ~1.4× the straight line, so each extra 1,000 km costs ~14 ms <b>× ${s.handshakeRTTs + 1}</b> round trips for ${esc(s.brand)}.</div>`;
    return;
  }
  const pc = S.lastEval.sim.perCity[state.selectedCity];
  const city = pc.city;
  if (city.users <= 0.001) {
    const pol = N.policyFor(city.cc);
    box.innerHTML = `<button class="closex" id="closeI">×</button><h3>📍 ${city.name}</h3>
      <div class="route">${N.ZONES.find((z) => z[0] === city.zone)[1]} · no users in this ${state.mode === 'free' ? 'setup' : 'challenge'}</div>
      <div class="verdict bad">${city.sanctioned ? `⛔ <b>Under sanctions.</b> AWS, Azure and Google don’t operate here, and US/EU companies can’t legally offer service, so ${esc(s.brand)} has no users in ${city.name}.`
        : city.cn ? `🇨🇳 <b>Mainland China is its own internet.</b> To serve users here you need a Chinese business partner, an <b>ICP licence</b> and servers <b>inside China</b> (PIPL data law). Traffic crossing the border passes the <b>Great Firewall</b>, adding ~${N.GFW_RTT} ms and packet loss. ${state.mode === 'free' ? 'Raise the <b>Mainland China</b> slider on the left to try it.' : 'Most global apps (like these three) aren’t available there.'}`
        : 'This region has a weight of 0 in your user mix.'}</div>
      ${pol.length ? `<div class="h5">Local rules</div><table class="grid">${pol.map((p) => `<tr><td>${p.kind === 'sanction' ? '⛔' : '📜'}</td><td style="white-space:normal">${p.text}</td></tr>`).join('')}</table>` : ''}`;
    $('closeI').onclick = () => { state.selectedCity = null; refreshMapGlobe(); renderCard(); };
    return;
  }
  const head = `<button class="closex" id="closeI">×</button><h3>📍 ${city.name}</h3>
    <div class="route">${city.users.toFixed(1)}M users · ${N.ZONES.find((z) => z[0] === city.zone)[1]}${s.residency && city.eu ? ' · EU data rules apply' : ''}</div>
    <div class="tabs">${TABS.map(([k, n]) => `<button data-t="${k}" class="${state.cityTab === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  let body;
  if (!pc.parts.length) {
    body = `<div class="verdict bad">No server can take these ${city.users.toFixed(1)}M users${city.cn && !D().nodes.some((n) => N.siteById(n.site).cn) ? ' (mainland China users must be served from a region inside China: try Beijing, Ningxia or Shanghai)' : s.residency && city.eu ? ' (European data must stay in Europe, and no EU region has room)' : D().dns.policy === 'simple' && D().nodes.length ? ' (Simple DNS sends everyone to your first region, and it’s full)' : D().nodes.length ? ' (every reachable region is full)' : ' (you haven’t built anything yet)'}.</div>` + latencyToAll(city, null);
  } else {
    const ctx = cityContext(pc);
    body = { overview: tabOverview, latency: tabLatency, traffic: tabTraffic, network: tabNetwork, failover: tabFailover }[state.cityTab](ctx);
  }
  box.innerHTML = head + body;
  box.querySelectorAll('.tabs button').forEach((b) => (b.onclick = () => { state.cityTab = b.dataset.t; renderCard(); }));
  $('closeI').onclick = () => { state.selectedCity = null; refreshMapGlobe(); renderCard(); };
  const w = $('toWalk'); if (w) w.onclick = () => { state.learn.cityId = city.id; setView('walk'); };
  box.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => { state.cityTab = b.dataset.tab; renderCard(); }));
  box.querySelectorAll('tr[data-srv]').forEach((tr) => (tr.onclick = () => { const n = D().nodes.find((x) => x.site === tr.dataset.srv); if (n) { state.serverTab = 'serves'; openServer(n); } }));
  if (state.cityTab === 'latency') animateStack();
}

export function cityContext(pc) {
  const s = sc();
  const part = [...pc.parts].sort((a, b) => b.users - a.users)[0];
  const d = part.detail, reg = part.region;
  const entrySite = N.siteById(part.entry.site), originSite = N.siteById(reg.site);
  const leg = d.entryLeg;
  const respBytes = Math.max(200, s.respKB * 1000);
  const segs = Math.ceil(respBytes / 1460);
  let cwnd = 10, sent = 0, rounds = 0; while (sent < segs) { sent += cwnd; cwnd *= 2; rounds++; }
  return { s, pc, city: pc.city, part, d, reg, entrySite, originSite, leg, rtt: leg.rtt, segs, rounds, respBytes,
    clientIp: fakeIp('203.0.113', pc.city.id), entryIp: fakeIp(part.entry.type === 'edge' ? '198.51.100' : '192.0.2', part.entry.site), originIp: fakeIp('192.0.2', reg.site) };
}

export function tabOverview(c) {
  const { s, pc, city, part, d, entrySite, originSite, rtt } = c;
  const ok = pc.ms <= s.target.ms;
  const tr = N.cityTraffic(s, city.users);
  const nearest = N.SITES.filter((x) => !D().nodes.some((n) => n.site === x.id && !n.down) && (s.edgesAllowed || x.stype === 'cloud') && !!x.cn === !!city.cn).map((x) => ({ x, leg: N.legInfo(city, x, true) })).sort((a, b) => a.leg.rtt - b.leg.rtt)[0];
  const tips = [];
  if (nearest && nearest.leg.rtt < rtt - 3) tips.push(`A server in <b>${nearest.x.name}</b> would cut the round trip from ${Math.round(rtt)} to ${Math.round(nearest.leg.rtt)} ms (≈${Math.round((rtt - nearest.leg.rtt) * (s.handshakeRTTs + 1))} ms per request).`);
  if (d.proc.queueMs > 5) tips.push(`${originSite.name} is ${Math.round(d.proc.util * 100)}% busy, adding ${Math.round(d.proc.queueMs)} ms of queueing. Scale it out or up.`);
  if (pc.parts.length > 1) tips.push(`Split across ${pc.parts.length} regions because the nearest one is full.`);
  return `
    <div class="big"><b style="color:${latColor(pc.ms)}">${Math.round(pc.ms)} ms</b><span>${s.metric.toLowerCase()} · target ${s.target.ms} ms ${ok ? '✓' : '✗'}</span></div>
    <div class="pathline"><span class="pn">📱 ${city.name}</span><span class="pa">— ${Math.round(c.leg.routeKm).toLocaleString()} km · ${Math.round(rtt)} ms RTT →</span><span class="pn">${part.entry.type === 'edge' ? '🗂 Edge ' : '⚖️ '}${entrySite.name}</span>${d.viaEdge ? `<span class="pa">— miss ${Math.round(d.backLeg.rtt)} ms →</span><span class="pn">🖥 ${originSite.name}</span>` : ''}</div>
    <div class="kv">
      <div><small>Peak requests${tip('rps')}</small><b>${fmtN(tr.rps)}/s</b></div>
      <div><small>Bandwidth out${tip('bandwidth')}</small><b>${fmtBw(tr.gbps)}</b></div>
      <div><small>Concurrent users${tip('concurrent')}</small><b>${fmtN(tr.concurrent)}</b></div>
      <div><small>Distance</small><b>${Math.round(c.leg.km).toLocaleString()} km</b></div>
      <div><small>Router hops${tip('hops')}</small><b>${c.leg.hops}</b></div>
      <div><small>Round trips / req${tip('handshakes')}</small><b>${s.handshakeRTTs + 1}</b></div>
    </div>
    <div class="h5">Served by${tip('region')}</div>
    <table class="grid">${[...pc.parts].sort((x, y) => y.users - x.users).map((p) => `<tr data-srv="${p.entry.site}" style="cursor:pointer"><td>${p.entry.type === 'edge' ? `🔷 Edge ${N.siteById(p.entry.site).name} <span style="color:var(--dim)">→ ${N.siteById(p.region.site).name}</span>` : `🟦 ${N.siteById(p.region.site).name}`}</td><td class="r">${Math.round((100 * p.users) / city.users)}% · ${p.users.toFixed(1)}M</td><td class="r" style="color:${latColor(p.ms)}">${Math.round(p.ms)} ms</td><td class="r" style="color:var(--dim)">›</td></tr>`).join('')}${pc.unserved > 0.01 ? `<tr><td style="color:var(--bad)">Not served (no capacity)</td><td class="r">${pc.unserved.toFixed(1)}M</td><td></td><td></td></tr>` : ''}</table>
    ${tips.length ? `<div class="verdict ${ok ? 'good' : 'bad'}">${tips.join('<br>')}</div>` : (ok ? `<div class="verdict good">✓ Within target: ${s.target.ms - Math.round(pc.ms)} ms to spare.</div>` : `<div class="verdict bad">✗ ${Math.round(pc.ms - s.target.ms)} ms over target. ${d.viaEdge ? `Cache misses travel on to ${originSite.name} (${Math.round(d.backLeg.rtt)} ms round trip); a region closer to ${city.name} would cut that.` : `Build a region or edge closer to ${city.name}.`} The rule only needs ${s.target.pct}% of users within target, so it can still pass overall.</div>`)}
    <div class="h5">Dig deeper</div>
    <div class="pathline"><button class="act" data-tab="latency">⏱ Latency breakdown</button><button class="act" data-tab="traffic">📈 Traffic</button><button class="act" data-tab="network">🌐 Network path</button><button class="act" data-tab="failover">💥 If it fails</button></div>
    <button class="linkbtn" id="toWalk">▶ Step through one request from ${city.name} (DNS → TCP → TLS → LB → server)</button>`;
}

export function tabLatency(c) {
  const { s, city, part, d, reg, entrySite, originSite, leg, rtt } = c;
  const prop = 2 * leg.propOneWay, router = 2 * leg.hops * N.HOP_MS, hs = s.handshakeRTTs * rtt;
  const lbRow = reg.lb ? `<tr><td>Load balancer${tip('lb')}<small>${reg.algo === 'least' ? 'Least connections' : 'Round robin'} across ${reg.count} × ${reg.size} servers</small></td><td>${N.LB_MS} ms</td></tr>` : `<tr><td>No load balancer<small>Straight to a single server</small></td><td>0 ms</td></tr>`;
  let reqRow, segs;
  if (d.viaEdge) {
    reqRow = `<tr><td>Request: cache <b>hit</b> (${Math.round(s.cacheHit * 100)}%)<small>Edge in ${entrySite.name} answers from cache</small></td><td>${Math.round(d.hitMs)} ms</td></tr>
      <tr><td>Request: cache <b>miss</b> (${Math.round((1 - s.cacheHit) * 100)}%)<small>Edge → ${originSite.name} (${Math.round(d.backLeg.rtt)} ms RTT) + server</small></td><td>${Math.round(d.missMs)} ms</td></tr>${lbRow}`;
    segs = [{ v: hs, c: '#7a5cff', k: 'Handshakes' }, { v: s.cacheHit * d.hitMs + (1 - s.cacheHit) * rtt, c: '#4da3ff', k: 'Request RTT' }, { v: (1 - s.cacheHit) * d.backLeg.rtt, c: '#2ee6d6', k: 'Edge→origin' }, { v: (1 - s.cacheHit) * d.proc.ms, c: '#ffb020', k: 'Server' }];
  } else {
    reqRow = `<tr><td>Request + response<small>1 round trip to ${originSite.name}</small></td><td>${Math.round(rtt)} ms</td></tr>${lbRow}
      <tr><td>Server work<small>${Math.round(d.proc.base)} ms on ${reg.size} servers${d.proc.queueMs > 0.5 ? ` + <b style="color:var(--warn)">${Math.round(d.proc.queueMs)} ms queueing</b> (${Math.round(d.proc.util * 100)}% busy)` : ` · ${Math.round(d.proc.util * 100)}% busy, no queue`}</small></td><td>${Math.round(d.proc.ms - d.proc.lbMs)} ms</td></tr>`;
    segs = [{ v: hs, c: '#7a5cff', k: 'Handshakes' }, { v: rtt, c: '#4da3ff', k: 'Request RTT' }, { v: d.proc.base, c: '#ffb020', k: 'Server' }, { v: d.proc.queueMs, c: '#ff5a5f', k: 'Queueing' }];
  }
  const sumSeg = segs.reduce((a, x) => a + x.v, 0) || 1;
  const Lr = (name, sub) => `<div class="layer"><b>${name}</b><span>${sub}</span></div>`;
  return `
    <div class="stackwrap">
      <div class="stack" id="stA"><div class="hd">CLIENT · ${city.name}${tip('layers')}</div>
        ${Lr('7 · Application', reqFor(s))}${Lr('6/5 · TLS', s.handshakeRTTs ? 'TLS 1.3 handshake' : 'session reused')}${Lr('4 · Transport', 'TCP :443')}${Lr('3 · Network (IP)', `${c.clientIp} → ${c.entryIp}`)}${Lr('2/1 · Link + fiber', 'Wi-Fi → ISP → backbone')}</div>
      <div class="wire" id="wire"><span class="pkt"></span><b>${Math.round(leg.routeKm).toLocaleString()} km</b>fiber<br><b>${leg.hops}</b> hops<br><b>${Math.round(rtt)} ms</b> RTT</div>
      <div class="stack" id="stB"><div class="hd">${part.entry.type === 'edge' ? 'EDGE' : 'ORIGIN'} · ${entrySite.name}</div>
        ${Lr('7 · Application', d.viaEdge ? 'cache lookup' : reg.lb ? 'LB → app server' : 'app server')}${Lr('6/5 · TLS', s.handshakeRTTs ? 'decrypt / encrypt' : 'reused')}${Lr('4 · Transport', s.handshakeRTTs ? 'SYN → SYN-ACK → ACK' : 'stream open')}${Lr('3 · Network (IP)', `TTL 64 → ${64 - leg.hops}`)}${Lr('2/1 · Link + fiber', 'NIC in rack')}</div>
    </div>
    <table class="lat">
      <tr><td>Physical · propagation${tip('propagation')}<small>${Math.round(leg.km).toLocaleString()} km × ${N.ROUTE_FACTOR} detour ÷ ${N.FIBER_KM_PER_MS} km/ms, there and back</small></td><td>${prop.toFixed(1)} ms</td></tr>
      <tr><td>Network · ${leg.hops} router hops${tip('hops')}<small>${N.HOP_MS} ms per hop, each way</small></td><td>${router.toFixed(1)} ms</td></tr>
      ${leg.gfw ? `<tr><td>Great Firewall${tip('gfw')}<small>Crossing the mainland-China border</small></td><td>${leg.gfw} ms</td></tr>` : ''}
      <tr><td>Last mile${tip('lastMile')}<small>User’s Wi-Fi / ISP access</small></td><td>${N.LAST_MILE_RTT} ms</td></tr>
      <tr><td><b>= One round trip (RTT)</b>${tip('rtt')}</td><td><b>${rtt.toFixed(1)} ms</b></td></tr>
      <tr><td>Transport + TLS handshakes${tip('handshakes')}<small>${s.handshakeNote}: ${s.handshakeRTTs} × RTT</small></td><td>${Math.round(hs)} ms</td></tr>
      ${reqRow}
      <tr><td><b>Total ${s.metric.toLowerCase()}</b></td><td><b style="color:${latColor(part.ms)}">${Math.round(part.ms)} ms</b></td></tr>
    </table>
    <div class="timeline">${segs.filter((x) => x.v > 0.3).map((x) => `<i style="width:${(100 * x.v) / sumSeg}%;background:${x.c}" title="${x.k}"></i>`).join('')}</div>
    <div class="tl-key">${segs.filter((x) => x.v > 0.3).map((x) => `<span><i style="background:${x.c}"></i>${x.k} ${Math.round(x.v)} ms</span>`).join('')}</div>
    ${latencyToAll(city, part)}`;
}

export function latencyToAll(city, part) {
  const s = sc(), dns = D().dns;
  const live = D().nodes.filter((n) => n.type === 'region');
  if (!live.length) return '';
  const primary = live.find((n) => !n.down);
  const rows = live.map((n) => {
    const st = N.siteById(n.site);
    const leg = N.legInfo(city, st, true);
    const est = (s.handshakeRTTs + 1) * leg.rtt + s.procMs * (s.speedMatters ? N.SIZES[n.size].speed : 1);
    const rs = S.lastEval.sim.regionStats.find((r) => r.node === n);
    let why = '';
    if (part && n === part.region) why = '✓ serving';
    else if (n.down) why = 'down';
    else if (dns.policy === 'simple' && n !== primary) why = 'Simple DNS: not used';
    else if (s.residency && city.eu && !st.eu) why = 'not allowed (EU data)';
    else if (rs && rs.util >= 0.999) why = 'full';
    else why = 'farther';
    return { n, st, leg, est, why };
  }).sort((a, b) => a.leg.rtt - b.leg.rtt);
  return `<div class="h5">Latency to each of your regions</div>
    <table class="grid"><tr><th>Region</th><th class="r">Distance</th><th class="r">RTT</th><th class="r">Est. total</th><th>Status</th></tr>
    ${rows.map((r) => `<tr class="${part && r.n === part.region ? 'me' : ''}"><td>${r.st.name}</td><td class="r">${Math.round(r.leg.km).toLocaleString()} km</td><td class="r">${Math.round(r.leg.rtt)} ms</td><td class="r" style="color:${latColor(r.est)}">${Math.round(r.est)} ms</td><td style="font-size:11px;color:var(--dim)">${r.why}</td></tr>`).join('')}</table>`;
}

export function tabTraffic(c) {
  const { s, pc, city } = c;
  const tr = N.cityTraffic(s, city.users);
  const palette = ['#4da3ff', '#2ee6d6', '#ffb020', '#a77bff', '#3ddc84'];
  const parts = [...pc.parts].sort((a, b) => b.users - a.users);
  let edgeHits = 0, toOrigin = 0;
  for (const p of parts) { const t = N.cityTraffic(s, p.users); if (p.detail.viaEdge) { edgeHits += t.rps * s.cacheHit; toOrigin += t.rps * (1 - s.cacheHit); } else toOrigin += t.rps; }
  return `
    <div class="kv">
      <div><small>Users</small><b>${city.users.toFixed(1)}M</b></div>
      <div><small>Online at peak${tip('concurrent')}</small><b>${fmtN(tr.concurrent)}</b></div>
      <div><small>Per user</small><b>${s.reqPerMin}/min</b></div>
      <div><small>Peak requests${tip('rps')}</small><b>${fmtN(tr.rps)}/s</b></div>
      <div><small>Response size${tip('respKB')}</small><b>${s.respKB >= 1 ? Math.round(s.respKB) + ' KB' : Math.round(s.respKB * 1000) + ' B'}</b></div>
      <div><small>Bandwidth out${tip('bandwidth')}</small><b>${fmtBw(tr.gbps)}</b></div>
    </div>
    <div class="note">Peak online = ${Math.round(s.concurrency * 100)}% of users; each sends ${s.reqPerMin} request${s.reqPerMin > 1 ? 's' : ''} a minute. Bandwidth = requests/s × response size.</div>
    <div class="h5">Where ${city.name}’s traffic goes</div>
    <div class="splitbar">${parts.map((p, i) => `<i style="width:${(100 * p.users) / city.users}%;background:${palette[i % 5]}"></i>`).join('')}</div>
    <table class="grid"><tr><th>Served by</th><th class="r">Share</th><th class="r">Req/s</th><th class="r">Of region’s capacity</th></tr>
    ${parts.map((p, i) => { const t = N.cityTraffic(s, p.users); const cap = N.regionCap(s, p.region); return `<tr><td><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${palette[i % 5]};margin-right:6px"></i>${p.detail.viaEdge ? `Edge ${N.siteById(p.entry.site).name} → ` : ''}${N.siteById(p.region.site).name}</td><td class="r">${Math.round((100 * p.users) / city.users)}%</td><td class="r">${fmtN(t.rps)}</td><td class="r">${Math.round((100 * p.users) / cap)}%</td></tr>`; }).join('')}</table>
    ${edgeHits > 0 ? `<div class="h5">CDN offload${tip('edge')}</div><div class="kv" style="grid-template-columns:1fr 1fr"><div><small>Answered at the edge</small><b style="color:var(--edge)">${fmtN(edgeHits)}/s</b></div><div><small>Forwarded to origin</small><b>${fmtN(toOrigin)}/s</b></div></div>
      <div class="note">The edge absorbs ${Math.round(s.cacheHit * 100)}% of requests, so origin regions need far fewer servers and far less long-haul bandwidth.</div>` : ''}
    <div class="h5">Region load right now</div>
    <table class="grid"><tr><th>Region</th><th class="r">Load${tip('load')}</th><th class="r">Capacity</th><th class="r">Queueing${tip('queueing')}</th></tr>
    ${S.lastEval.sim.regionStats.map((r) => `<tr class="${parts.some((p) => p.region === r.node) ? 'me' : ''}"><td>${N.siteById(r.node.site).name}</td><td class="r" style="color:${r.util > 0.85 ? 'var(--bad)' : r.util > 0.7 ? 'var(--warn)' : 'var(--good)'}">${Math.round(r.util * 100)}%</td><td class="r">${r.cap.toFixed(0)}M</td><td class="r">${r.proc.queueMs > 0.5 ? '+' + Math.round(r.proc.queueMs) + ' ms' : '—'}</td></tr>`).join('')}</table>`;
}

export function tabNetwork(c) {
  const { s, city, part, d, reg, entrySite, originSite, leg, rtt, segs, rounds, respBytes } = c;
  const dns = D().dns;
  const thru = (respBytes * 8) / ((rounds * rtt) / 1000) / 1e6;
  const bdp = (100e6 * (rtt / 1000)) / 8;
  return `
    <div class="h5">DNS${tip('dns')}</div>
    <table class="grid">
      <tr><td>Query${tip('resolver')}</td><td style="font-family:var(--mono);font-size:11px">A ${(s.brand || 'app').toLowerCase().replace(/[^a-z0-9]/g, '')}.com? (from ${city.name} ISP resolver)</td></tr>
      <tr><td>Policy${tip('dnsPolicy')}</td><td>${dns.policy === 'geo' ? 'GeoDNS: nearest healthy server' : 'Simple: same IP for everyone'}</td></tr>
      <tr><td>Answer</td><td style="font-family:var(--mono)">${c.entryIp} <span style="color:var(--dim)">(${part.entry.type === 'edge' ? 'CDN edge, ' : 'LB, '}${entrySite.name})</span></td></tr>
      <tr><td>TTL${tip('ttl')}</td><td>${dns.ttl} s: cached by the resolver and your device for that long</td></tr>
    </table>
    ${(() => { const pol = N.policyFor(city.cc); const rows = pol.map((p) => `<tr><td>📜</td><td style="white-space:normal">${p.text}</td></tr>`); if (leg.gfw) rows.unshift(`<tr><td>🧱</td><td style="white-space:normal"><b>Great Firewall:</b> this path crosses the mainland-China border, adding ~${N.GFW_RTT} ms per round trip (deep packet inspection, congested cross-border links).</td></tr>`); return rows.length ? `<div class="h5">Policy & law${tip('policy')}</div><table class="grid">${rows.join('')}</table>` : ''; })()}
    <div class="h5">Addresses${tip('ip')}</div>
    <table class="grid">
      <tr><td>Your device${tip('nat')}</td><td style="font-family:var(--mono);font-size:11.5px">192.168.1.23 (private) → NAT → ${c.clientIp}</td></tr>
      <tr><td>${part.entry.type === 'edge' ? 'Edge' + tip('edge') : 'Load balancer VIP' + tip('vip')}</td><td style="font-family:var(--mono);font-size:11.5px">${c.entryIp}:443</td></tr>
      ${d.viaEdge ? `<tr><td>Origin (on miss)</td><td style="font-family:var(--mono);font-size:11.5px">${c.originIp}:443 (${originSite.name})</td></tr>` : ''}
      <tr><td>Backend servers${tip('ip')}</td><td style="font-family:var(--mono);font-size:11.5px">${reg.lb ? `10.0.1.11 – 10.0.1.${10 + reg.count} (${reg.count} private IPs)` : '10.0.1.11 (one server, no LB)'}</td></tr>
    </table>
    <div class="h5">Transport</div>
    <table class="grid">
      <tr><td>Protocol${tip('protocol')}</td><td>${s.protocol}</td></tr>
      <tr><td>Ports${tip('port')}</td><td style="font-family:var(--mono)">client 51734 → 443${reg.lb ? ' → 8080 (inside)' : ''}</td></tr>
      <tr><td>Handshakes${tip('handshakes')}</td><td>${s.handshakeRTTs ? `TCP (1 RTT) + TLS 1.3 (1 RTT) = ${Math.round(2 * rtt)} ms before the request` : 'none: the connection is already open'}</td></tr>
    </table>
    <div class="h5">Path</div>
    <div class="kv">
      <div><small>Straight line</small><b>${Math.round(leg.km).toLocaleString()} km</b></div>
      <div><small>Fiber route${tip('propagation')}</small><b>${Math.round(leg.routeKm).toLocaleString()} km</b></div>
      <div><small>Router hops${tip('hops')}</small><b>${leg.hops}</b></div>
      <div><small>One-way light time</small><b>${leg.propOneWay.toFixed(1)} ms</b></div>
      <div><small>RTT${tip('rtt')}</small><b>${rtt.toFixed(1)} ms</b></div>
      <div><small>IP TTL on arrival${tip('ipTtl')}</small><b>64 → ${64 - leg.hops}</b></div>
    </div>
    <div class="h5">Packets</div>
    <div class="kv">
      <div><small>Response</small><b>${respBytes >= 1000 ? Math.round(respBytes / 1000) + ' KB' : respBytes + ' B'}</b></div>
      <div><small>Packets (MTU 1500)${tip('mtu')}</small><b>${segs.toLocaleString()}</b></div>
      <div><small>Slow-start rounds${tip('slowStart')}</small><b>${rounds}</b></div>
      <div><small>Effective speed${tip('throughput')}</small><b>${thru >= 1000 ? (thru / 1000).toFixed(1) + ' Gbps' : thru.toFixed(0) + ' Mbps'}</b></div>
      <div><small>BDP @100 Mbps${tip('bdp')}</small><b>${Math.round(bdp / 1000)} KB</b></div>
      <div><small>Header overhead</small><b>40 B/pkt</b></div>
    </div>
    <div class="note">TCP starts with 10 packets and doubles each round trip, so a ${respBytes >= 1000 ? Math.round(respBytes / 1000) + ' KB' : respBytes + ' B'} response needs ${rounds} round trip${rounds > 1 ? 's' : ''}. That’s why distance limits <b>throughput</b>, not just latency. The bandwidth-delay product (BDP) is how much data must be “in flight” to fill the pipe.</div>
    <button class="linkbtn" id="toWalk">▶ See each of these steps happen, one by one</button>`;
}

export function tabFailover(c) {
  const { s, city, part, reg, originSite } = c;
  const dns = D().dns;
  const nodes = D().nodes;
  const regs = nodes.filter((n) => n.type === 'region' && !n.down);
  const items = [];
  // Server inside the region
  items.push(`<tr><td><b>One server in ${originSite.name} crashes</b></td><td>${N.effCount(reg) >= 2 ? `<span style="color:var(--good)">No outage.</span> The load balancer’s health checks stop sending it traffic within seconds; the other ${N.effCount(reg) - 1} absorb the load.` : `<span style="color:var(--bad)">Region down.</span> It runs on a single server${reg.count > 1 ? ' (the others are idle without a load balancer)' : ''}.`}</td></tr>`);
  // Whole region
  let regionRow;
  if (regs.length < 2) regionRow = `<span style="color:var(--bad)">Total outage</span> for ${city.name}: there’s no other region to go to.`;
  else if (dns.policy !== 'geo') regionRow = `<span style="color:var(--bad)">Outage.</span> Simple DNS keeps handing out the dead region’s IP; nothing fails over until someone changes the record.`;
  else {
    const sim2 = N.simulate(s, nodes, dns, { exclude: reg });
    const pc2 = sim2.perCity[city.id];
    if (!pc2.parts.length) regionRow = `<span style="color:var(--bad)">Stranded.</span> No other allowed region has room${s.residency && city.eu ? ' inside Europe' : ''}.`;
    else {
      const p2 = [...pc2.parts].sort((a, b) => b.users - a.users)[0];
      regionRow = `GeoDNS fails over to <b>${N.siteById(p2.region.site).name}</b>: <b style="color:${latColor(pc2.ms)}">${Math.round(pc2.ms)} ms</b> (was ${Math.round(c.pc.ms)} ms). Users with a cached DNS answer keep hitting the dead region for up to <b>${dns.ttl} s</b> (the TTL).${pc2.unserved > 0.01 ? ` ${pc2.unserved.toFixed(1)}M users are left without capacity.` : ''}`;
    }
  }
  items.push(`<tr><td><b>The whole ${originSite.name} region goes dark</b></td><td>${regionRow}</td></tr>`);
  if (part.detail.viaEdge) {
    const sim3 = N.simulate(s, nodes, dns, { exclude: part.entry });
    const pc3 = sim3.perCity[city.id];
    items.push(`<tr><td><b>The ${N.siteById(part.entry.site).name} CDN edge fails</b></td><td>Traffic goes to the next edge or straight to origin: <b style="color:${latColor(pc3.ms)}">${N.fmtMs(pc3.ms)}</b> (was ${Math.round(c.pc.ms)} ms).</td></tr>`);
  }
  const avail = N.regionAvail(reg);
  return `
    <div class="kv" style="grid-template-columns:1fr 1fr 1fr">
      <div><small>Home region uptime${tip('regionUptime')}</small><b>${N.fmtPct(avail)}</b></div>
      <div><small>Region alone, down/yr</small><b>${N.fmtDowntime((1 - avail) * 8760)}</b></div>
      <div><small>Whole service, down/yr${tip('downtime')}</small><b>${N.fmtDowntime(S.lastEval.sim.downtimeHrs)}</b></div>
    </div>
    <table class="grid" style="margin-top:6px">${items.join('')}</table>
    <div class="note">Try it live: pick <b>💥 Outage</b> and click ${originSite.name}. The arcs re-route and this city’s numbers update.</div>`;
}



export let animTimers = [];
export function animateStack() {
  animTimers.forEach(clearTimeout); animTimers = [];
  const a = [...document.querySelectorAll('#stA .layer')], b = [...document.querySelectorAll('#stB .layer')], wire = $('wire');
  if (!wire) return;
  const step = 170;
  a.forEach((el, i) => animTimers.push(setTimeout(() => { a.forEach((x) => x.classList.remove('lit')); el.classList.add('lit'); }, i * step)));
  animTimers.push(setTimeout(() => { a.forEach((x) => x.classList.remove('lit')); wire.classList.remove('go'); void wire.offsetWidth; wire.classList.add('go'); }, a.length * step));
  const t0 = a.length * step + 900;
  [...b].reverse().forEach((el, i) => animTimers.push(setTimeout(() => { b.forEach((x) => x.classList.remove('lit')); el.classList.add('lit'); }, t0 + i * step)));
  animTimers.push(setTimeout(() => b.forEach((x) => x.classList.remove('lit')), t0 + b.length * step + 400));
}
