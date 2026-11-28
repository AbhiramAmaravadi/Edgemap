// Build tools: placing, moving, removing servers; DNS controls; region scaling panel.
import * as N from '../engine/index.js';
import { openServer } from './cards/city.js';
import { $, toast } from './dom.js';
import { refreshMapGlobe, update } from './map.js';
import { D, S, sc, state } from './state.js';
import { tip } from './tooltip.js';
import { esc } from '../lib/escape.js';

// =====================================================================
// Build tools & placement
// =====================================================================
export const TOOLS = [
  { id: 'region', g: '🟦', name: 'Region', help: () => state.mode === 'free' ? 'Click a cloud region (white ring) or <b>any city area</b> to rent colocation space there (pricier). Not allowed: oceans and remote areas, sanctioned countries. Starts as 1 Medium server; scale it below.' : `Place an origin data center at a white ring: real AWS / Azure / Google Cloud regions (small dashed dots are CDN-only PoPs). It starts as <b>1 Medium server</b> (${sc().instanceCap.toFixed(0)}M users). Then scale it below.` },
  { id: 'edge', g: '🔷', name: 'Edge', help: () => sc().edgesAllowed ? `CDN edge: a cheap cache near users. Answers ${Math.round(sc().cacheHit * 100)}% of requests itself; misses go to the nearest region.` : `${esc(sc().brand)}’s traffic isn’t cacheable, so CDN edges can’t help.` },
  { id: 'config', g: '⚙️', name: 'Scale', help: () => 'Click a region to scale it: more servers (out), bigger servers (up), load balancer on/off.' },
  { id: 'move', g: '✥', name: 'Move', help: () => 'Click a server, then another spot, to move it. Watch the arcs and latencies shift.' },
  { id: 'remove', g: '✕', name: 'Remove', help: () => 'Click a server to delete it.' },
  { id: 'outage', g: '💥', name: 'Outage', help: () => 'Click a region to knock it offline (click again to restore). See where its users fail over.' },
];
export function renderTools() {
  $('tools').innerHTML = '';
  for (const t of TOOLS) {
    const b = document.createElement('button');
    b.className = 'tool' + (state.tool === t.id ? ' on' : '');
    b.innerHTML = `<span class="g">${t.g}</span>${t.name}`;
    b.disabled = t.id === 'edge' && !sc().edgesAllowed;
    b.onclick = () => { state.tool = t.id; state.moving = null; renderTools(); refreshMapGlobe(); };
    $('tools').appendChild(b);
  }
  $('toolhelp').innerHTML = TOOLS.find((t) => t.id === state.tool).help() + tip({ region: 'region', edge: 'edge', config: 'scaleOut', outage: 'failover' }[state.tool] || '');
}

export function onGlobeClick(lat, lng) {
  if (state.view !== 'map') return;
  const p = { lat, lng };
  const nodes = D().nodes;
  // Clicking near an existing server acts on it.
  let nearNode = null;
  for (const n of nodes) { const d = N.distKm(p, N.siteById(n.site)); if (!nearNode || d < nearNode.d) nearNode = { n, d }; }
  if (nearNode && nearNode.d < 250) return onSite(nearNode.n.site);
  let nearSite = null;
  for (const s of N.SITES) { const d = N.distKm(p, s); if (!nearSite || d < nearSite.d) nearSite = { s, d }; }
  if (state.mode === 'challenge') {
    if (nearSite && nearSite.d < 1400) onSite(nearSite.s.id); else toast('No data-center site here. Click a white ring marker.');
    return;
  }
  // Free play: build anywhere.
  if (['region', 'edge'].includes(state.tool) || (state.tool === 'move' && state.moving)) {
    if (nearSite && nearSite.d < 120) return onSite(nearSite.s.id);
    const site = N.addCustomSite(lat, lng);
    if (site.error) { toast('⛔ ' + site.error); return; }
    onSite(site.id);
  } else if (nearNode && nearNode.d < 700) onSite(nearNode.n.site);
}

export function onSite(siteId) {
  const nodes = D().nodes;
  const node = nodes.find((n) => n.site === siteId);
  const s = N.siteById(siteId);
  const t = state.tool;
  if (t === 'region' || t === 'edge') {
    if (t === 'edge' && !sc().edgesAllowed) return;
    if (!node && t === 'region' && s.stype === 'pop' && state.mode === 'challenge') { toast(`${s.name} only has a CDN point of presence, no cloud region. Use the Edge tool here, or pick a white ring.`); return; }
    if (!node && s.cn && !D().nodes.some((n) => N.siteById(n.site).cn)) toast('🇨🇳 Mainland China: needs an ICP licence and a local partner. Traffic crossing the Great Firewall gets slower.');
    if (node) {
      openServer(node);
      if (node.type !== t) toast(`${s.name} already has a ${node.type}. Remove it first to build a ${t} here.`);
      return;
    } else {
      if (t === 'edge' && !nodes.some((n) => n.type === 'region')) toast('Tip: edges need a region behind them for cache misses.');
      const n = t === 'edge' ? N.newEdge(siteId) : N.newRegion(siteId);
      nodes.push(n);
      if (t === 'region') state.selected = n;
      toast(`Placed ${t} in ${s.name} (+$${N.nodeCost(sc(), n)}k/mo)`);
    }
  } else if (t === 'config') {
    if (!node) { toast('Click a region (blue square) to scale it.'); return; }
    openServer(node); return;
  } else if (t === 'remove') {
    if (!node) return;
    D().nodes = nodes.filter((n) => n !== node);
    if (state.selected === node) state.selected = null;
    toast(`Removed ${s.name}`);
  } else if (t === 'move') {
    if (!state.moving) {
      if (!node) { toast('Pick a server to move first.'); return; }
      state.moving = node; toast(`Moving ${s.name}: now click the destination`); refreshMapGlobe(); return;
    }
    if (node) { if (node === state.moving) { state.moving = null; refreshMapGlobe(); return; } toast('That spot is taken.'); return; }
    if (state.moving.type === 'region' && s.stype === 'pop' && state.mode === 'challenge') { toast(`${s.name} is CDN-only: regions need a cloud site.`); return; }
    const from = N.siteById(state.moving.site).name;
    state.moving.site = siteId; state.moving = null;
    toast(`Moved ${from} → ${s.name}`);
  } else if (t === 'outage') {
    if (!node) return;
    node.down = !node.down;
    toast(node.down ? `💥 ${s.name} is down` : `${s.name} restored`);
  }
  changed();
}
export function changed() {
  state.hintLevel = 0;
  if (D().usedSolution === true) D().usedSolution = 'edited';
  update();
}

// ---------- DNS ----------
export function renderDnsControls() {
  const dns = D().dns;
  document.querySelectorAll('#dnsPolicy button').forEach((b) => b.classList.toggle('on', b.dataset.v === dns.policy));
  document.querySelectorAll('#dnsTtl button').forEach((b) => { b.classList.toggle('on', +b.dataset.v === dns.ttl); b.style.opacity = dns.policy === 'geo' ? 1 : 0.4; });
  const t = N.TTL_OPTIONS[dns.ttl];
  $('dnsLesson').innerHTML = dns.policy === 'simple'
    ? '<b>Simple DNS</b> returns one IP to everyone: your <b>first region</b>. Other regions get no traffic, and if it dies there’s no failover. Free.'
    : `<b>GeoDNS</b> gives each user the nearest healthy region and stops handing out a region’s IP when its health checks fail. With a <b>${t.label} TTL</b>, cached answers expire that fast, so ~${Math.round(t.failover * 100)}% of traffic recovers during an outage. Shorter TTL = faster failover, but more DNS queries (+$${2 + t.cost}k/mo).`;
}
document.querySelectorAll('#dnsPolicy button').forEach((b) => (b.onclick = () => { D().dns.policy = b.dataset.v; changed(); }));
document.querySelectorAll('#dnsTtl button').forEach((b) => (b.onclick = () => { if (D().dns.policy !== 'geo') return; D().dns.ttl = +b.dataset.v; changed(); }));

// ---------- Region config ----------
export function renderConfig() {
  const box = $('cfgBox');
  const n = state.selected;
  if (!n || !D().nodes.includes(n) || n.type !== 'region') { box.innerHTML = ''; return; }
  const s = sc(), site = N.siteById(n.site);
  const rs = S.lastEval && S.lastEval.sim.regionStats.find((r) => r.node === n);
  const util = rs ? rs.util : 0;
  const cap = N.regionCap(s, n), avail = N.regionAvail(n), eff = N.effCount(n);
  const srvCls = { S: 's', M: '', L: 'big', XL: 'xl' }[n.size];
  const servers = Array.from({ length: n.count }, (_, i) => `<span class="srv ${srvCls} ${i >= eff ? 'idle' : ''}" title="${i >= eff ? 'idle: no load balancer' : 'serving'}"></span>`).join('');
  box.innerHTML = `<div class="cfg">
    <h4>⚙️ ${site.name} region <button id="cfgClose">×</button></h4>
    <div class="row"><span>Servers (scale <b style="color:var(--text)">out</b>)${tip('scaleOut')}</span>
      <div class="stepper"><button id="cMinus">−</button><b>${n.count}</b><button id="cPlus">+</button></div></div>
    <div class="row"><span>Server size (scale <b style="color:var(--text)">up</b>)${tip('scaleUp')}</span>
      <div class="seg" id="cSize">${N.SIZE_ORDER.map((k) => `<button data-v="${k}" class="${n.size === k ? 'on' : ''}">${k}</button>`).join('')}</div></div>
    <div class="row" style="margin-top:-4px"><span></span><span style="font-family:var(--mono);font-size:11px;color:var(--dim)">${s.sizeSpec[n.size]} · ${(N.SIZES[n.size].cap * s.instanceCap).toFixed(1)}M users${s.speedMatters ? ` · ${Math.round(s.procMs * N.SIZES[n.size].speed)} ms/req` : ''}</span></div>
    <div class="row"><span>Load balancer${tip('lb')}</span><button class="toggle ${n.lb ? 'on' : ''}" id="cLb"></button></div>
    ${n.lb ? `<div class="row"><span>LB algorithm${tip('lbAlgo')}</span><select id="cAlgo"><option value="rr" ${n.algo === 'rr' ? 'selected' : ''}>Round robin</option><option value="least" ${n.algo === 'least' ? 'selected' : ''}>Least connections</option></select></div>` : ''}
    <div class="mini-dc">${n.lb ? '<span class="lbx">⚖️ LB</span>→' : '<span class="lbx" style="opacity:.4">DNS →</span>'}${servers}</div>
    ${n.count > 1 && !n.lb ? `<div class="warnline">⚠️ ${n.count - 1} server${n.count > 2 ? 's are' : ' is'} idle: without a load balancer, traffic only reaches one machine.</div>` : ''}
    <div class="cfg-stats">
      <div><small>Capacity${tip('capacity')}</small><b>${cap.toFixed(0)}M users</b></div>
      <div><small>Load${tip('load')}</small><b style="color:${util > 0.85 ? 'var(--bad)' : util > 0.7 ? 'var(--warn)' : 'var(--good)'}">${Math.round(util * 100)}%</b></div>
      <div><small>Region uptime${tip('regionUptime')}</small><b>${N.fmtPct(avail)}</b></div>
    </div>
    <div class="cfg-stats" style="grid-template-columns:1fr 1fr">
      <div><small>Cost</small><b>$${N.nodeCost(s, n)}k/mo</b></div>
      <div><small>Down per year (alone)</small><b>${N.fmtDowntime((1 - avail) * 8760)}</b></div>
    </div>
    <div class="lesson">${eff < 2
      ? `<b>One machine = single point of failure.</b> If it crashes (≈${N.fmtDowntime((1 - N.INSTANCE_AVAIL) * 8760)}/yr), this region is down. <b>Scale out</b>: 2+ servers behind a load balancer.`
      : util > 0.8 ? `<b>Running hot.</b> Above ~70% busy, requests start queueing. Add servers (<b>out</b>) or use bigger ones (<b>up</b>).`
        : s.speedMatters ? `<b>Compute-bound:</b> bigger machines (<b>up</b>) finish each request faster; more machines (<b>out</b>) handle more at once.`
          : `<b>Healthy.</b> If one server dies, the LB’s health checks route around it. Scaling <b>up</b> adds capacity but won’t make light requests much faster.`}</div>
  </div>`;
  $('cfgClose').onclick = () => { state.selected = null; update(); };
  $('cMinus').onclick = () => { if (n.count > 1) { n.count--; changed(); } };
  $('cPlus').onclick = () => { if (n.count < N.MAX_INSTANCES) { n.count++; if (n.count === 2 && !n.lb) toast('Tip: turn on the load balancer so the new server gets traffic.'); changed(); } else toast(`Max ${N.MAX_INSTANCES} servers per region: try a bigger size.`); };
  box.querySelectorAll('#cSize button').forEach((b) => (b.onclick = () => { n.size = b.dataset.v; changed(); }));
  $('cLb').onclick = () => { n.lb = !n.lb; changed(); };
  if ($('cAlgo')) $('cAlgo').onchange = (e) => { n.algo = e.target.value; changed(); };
}
