// Edgemap engine: latency, capacity, uptime, constraints, hints and a greedy solver.
// Pure functions over plain data, no DOM, so it runs in the browser and in Node tests.
import { SITES, CITIES, SANCTIONED, GFW_RTT } from './world.js';


// Custom sites (Free play: colocation in any metro that isn't under sanctions).
const CUSTOM_SITES = new Map();
let customSeq = 0;
function addCustomSite(lat, lng) {
  const p = { lat, lng };
  let near = null;
  for (const c of CITIES) { const d = distKm(p, c); if (!near || d < near.d) near = { c, d }; }
  let nearSite = null;
  for (const st of SITES) { const d = distKm(p, st); if (!nearSite || d < nearSite.d) nearSite = { st, d }; }
  if (near.d > 350 && nearSite.d > 350) return { error: 'Data centres need power, fibre and staff: build within ~350 km of a city (no oceans, deserts or ice caps).' };
  const ref = near.d <= 350 ? near.c : nearSite.st;
  if (SANCTIONED[ref.cc]) return { error: `${ref.name} is in ${SANCTIONED[ref.cc]}, which is under sanctions: no major cloud or colocation provider will host you there.` };
  const id = 'c' + (++customSeq);
  const name = near.d < 60 ? near.c.name : `near ${near.c.name}`;
  const site = { id, name, lat, lng, cc: ref.cc, cn: !!ref.cn, eu: !!ref.eu, stype: 'colo', custom: true,
    cost: Math.round(nearSite.st.cost * (nearSite.d > 1500 ? 1.35 : 1.15)), prov: 'Colocation (rented racks, you run everything)' };
  CUSTOM_SITES.set(id, site);
  return site;
}

function scCities(sc) {
  const w = sc.zoneWeights || null;
  if (sc._cities) return sc._cities;
  return CITIES.map((c) => ({ ...c, users: c.sanctioned ? 0 : c.users * zoneW(w, c.zone) * sc.userScale * (sc.spike || 1) }));
}

// ---------- Machine sizes (vertical scaling) ----------
const SIZES = {
  S: { label: 'Small', cap: 0.5, cost: 0.5, speed: 1.3 },
  M: { label: 'Medium', cap: 1, cost: 1, speed: 1.0 },
  L: { label: 'Large', cap: 2, cost: 2.1, speed: 0.82 },
  XL: { label: 'X-Large', cap: 4, cost: 4.4, speed: 0.7 },
};
const SIZE_ORDER = ['S', 'M', 'L', 'XL'];
const MAX_INSTANCES = 16;

// ---------- Reliability model ----------
const INSTANCE_AVAIL = 0.995;   // one machine: ~44 h down per year
const LB_AVAIL = 0.9999;
const REGION_INFRA_AVAIL = 0.9995; // power, network, the building itself
const TTL_OPTIONS = {
  300: { failover: 0.9, cost: 0, label: '5 min' },
  60: { failover: 0.97, cost: 1, label: '60 s' },
  20: { failover: 0.99, cost: 4, label: '20 s' },
};

// ---------- Scenarios ----------
const SCENARIOS = {
  streamflix: {
    id: 'streamflix', brand: 'StreamFlix', kind: 'Data-intensive',
    tagline: 'Video streaming. Huge files, very cacheable.',
    brief: 'StreamFlix is launching worldwide. Viewers hit play and expect the video to start fast. Most bytes are popular shows, so CDN edges can cache them near viewers; origin regions handle the misses and the catalogue.',
    metric: 'Video start time',
    userScale: 1.0, kindKey: 'data', respKB: 600, reqPerMin: 15, concurrency: 0.12, protocol: 'HTTPS · HTTP/2 over TCP + TLS 1.3',
    handshakeRTTs: 2, handshakeNote: 'TCP (1 RTT) + TLS 1.3 (1 RTT)',
    procMs: 25, edgeProcMs: 4, cacheHit: 0.9,
    edgesAllowed: true, edgeCost: 9, edgeCapacity: 40,
    instanceCap: 8,          // M users per Medium instance
    instCost: 5, regionBase: 8, lbCost: 3,
    speedMatters: false,
    sizeSpec: { S: '2 vCPU · 4 GB', M: '4 vCPU · 16 GB', L: '16 vCPU · 64 GB', XL: '64 vCPU · 256 GB' },
    target: { ms: 145, pct: 90 },
    budget: 250, uptime: 99.99, failover: null, residency: false,
    tips: 'Edges are cheap and answer 90% of requests. A few well-scaled origin regions plus many edges usually wins.',
  },
  ridenow: {
    id: 'ridenow', brand: 'RideNow', kind: 'Real-time',
    tagline: 'Ride-hailing. Tiny messages, every millisecond shows on the map.',
    brief: 'Riders and drivers stream GPS updates over persistent WebSockets. Nothing is cacheable. European users’ data must be processed in Europe, and the app must survive losing any one region.',
    metric: 'Location update round trip',
    userScale: 0.6, kindKey: 'realtime', respKB: 0.22, reqPerMin: 60, concurrency: 0.06, protocol: 'WebSocket over TLS 1.3 (persistent TCP)',
    handshakeRTTs: 0, handshakeNote: 'Persistent WebSocket (connection already open)',
    procMs: 8, edgeProcMs: 0, cacheHit: 0,
    edgesAllowed: false, edgeCost: 0, edgeCapacity: 0,
    instanceCap: 4, instCost: 6, regionBase: 10, lbCost: 3,
    speedMatters: false,
    sizeSpec: { S: '2 vCPU · 4 GB', M: '4 vCPU · 16 GB', L: '16 vCPU · 64 GB', XL: '64 vCPU · 256 GB' },
    target: { ms: 90, pct: 90 },
    budget: 285, uptime: 99.995, failover: { ms: 160, pct: 85 }, residency: true,
    tips: 'No cache can help a live GPS stream: you need regions near people. Europe needs its own region by law.',
  },
  rendercloud: {
    id: 'rendercloud', brand: 'RenderCloud', kind: 'Compute-intensive',
    tagline: 'AI image rendering. Each job burns lots of GPU time.',
    brief: 'Users send a prompt and wait for a rendered image. GPU work (~350 ms on a Medium GPU box) dominates, so bigger machines finish jobs faster, and power prices matter. Overloaded regions queue jobs and get slow.',
    metric: 'Job turnaround',
    userScale: 0.5, kindKey: 'compute', respKB: 350, reqPerMin: 2, concurrency: 0.05, protocol: 'HTTPS · HTTP/2 over TCP + TLS 1.3',
    handshakeRTTs: 2, handshakeNote: 'TCP (1 RTT) + TLS 1.3 (1 RTT)',
    procMs: 350, edgeProcMs: 0, cacheHit: 0,
    edgesAllowed: false, edgeCost: 0, edgeCapacity: 0,
    instanceCap: 3, instCost: 8, regionBase: 8, lbCost: 3,
    speedMatters: true, gpuPricing: true,
    sizeSpec: { S: '1× T4 GPU', M: '1× L4 GPU', L: '2× A100 GPU', XL: '8× H100 GPU' },
    target: { ms: 700, pct: 95 },
    budget: 260, uptime: 99.99, failover: null, residency: false,
    tips: 'Compute-bound work gets faster on bigger machines (vertical scaling). Cheap-power sites (Stockholm, Montréal, Oregon) cut the GPU bill.',
  },
};

// ---------- Free play: build a scenario from the player's settings ----------
const KIND_PRESETS = {
  web: { label: 'Web app / API', procMs: 30, respKB: 80, cacheHit: 0.3, reuse: false, reqPerMin: 10 },
  data: { label: 'Data-heavy (media)', procMs: 20, respKB: 800, cacheHit: 0.85, reuse: false, reqPerMin: 15 },
  compute: { label: 'Compute-heavy (AI/GPU)', procMs: 400, respKB: 300, cacheHit: 0, reuse: false, reqPerMin: 2 },
  realtime: { label: 'Real-time (games, chat)', procMs: 6, respKB: 0.3, cacheHit: 0, reuse: true, reqPerMin: 60 },
};
// Mainland China defaults to 0: most global services aren't licensed there.
function zoneW(w, z) { return w && w[z] != null ? w[z] : z === 'cn' ? 0 : 1; }
function baseUsers(weights) {
  return CITIES.reduce((a, c) => a + (c.sanctioned ? 0 : c.users * zoneW(weights, c.zone)), 0);
}
function makeCustomScenario(cfg) {
  const k = cfg.kind;
  const gpu = cfg.procMs >= 150;
  const instanceCap = Math.max(0.6, 6 * Math.pow(25 / Math.max(5, cfg.procMs), 0.6));
  const bu = baseUsers(cfg.zoneWeights) || 1;
  return {
    id: 'custom', custom: true, brand: cfg.name || 'MyService', kind: KIND_PRESETS[k] ? KIND_PRESETS[k].label : 'Custom',
    kindKey: k, tagline: 'Your own service.', brief: '',
    metric: 'Response time',
    userScale: cfg.users / bu, zoneWeights: cfg.zoneWeights, spike: cfg.spike ? 2 : 1,
    handshakeRTTs: cfg.reuse ? 0 : 2,
    handshakeNote: cfg.reuse ? 'Connection kept open (keep-alive / WebSocket)' : 'TCP (1 RTT) + TLS 1.3 (1 RTT)',
    procMs: cfg.procMs, edgeProcMs: 4, cacheHit: cfg.cacheHit,
    edgesAllowed: cfg.cacheHit > 0, edgeCost: 9, edgeCapacity: 40,
    instanceCap, instCost: gpu ? 8 : 5, regionBase: 8, lbCost: 3,
    speedMatters: gpu || cfg.procMs >= 80, gpuPricing: gpu,
    sizeSpec: gpu ? { S: '1× T4 GPU', M: '1× L4 GPU', L: '2× A100 GPU', XL: '8× H100 GPU' } : { S: '2 vCPU · 4 GB', M: '4 vCPU · 16 GB', L: '16 vCPU · 64 GB', XL: '64 vCPU · 256 GB' },
    respKB: cfg.respKB, reqPerMin: KIND_PRESETS[k] ? KIND_PRESETS[k].reqPerMin : 10, concurrency: 0.08,
    protocol: cfg.reuse ? 'Persistent connection over TLS 1.3 (TCP)' : 'HTTPS · HTTP/2 over TCP + TLS 1.3',
    target: { ms: cfg.targetMs, pct: cfg.targetPct },
    budget: cfg.budget, uptime: cfg.uptime,
    failover: cfg.failover ? { ms: Math.round(cfg.targetMs * 1.8), pct: 85 } : null,
    residency: !!cfg.residency,
  };
}

// Traffic for one city on one scenario.
function cityTraffic(sc, users) {
  const concurrent = users * 1e6 * sc.concurrency;
  const rps = concurrent * sc.reqPerMin / 60;
  const gbps = rps * sc.respKB * 1000 * 8 / 1e9;
  return { concurrent, rps, gbps };
}

// ---------- Geometry and latency ----------
const toRad = (d) => (d * Math.PI) / 180;
function distKm(a, b) {
  const R = 6371;
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}
const ROUTE_FACTOR = 1.4;
const FIBER_KM_PER_MS = 200;
const HOP_MS = 0.35;
const LAST_MILE_RTT = 8;
const LB_MS = 0.4;

const LEG_CACHE = new Map();
function legInfo(a, b, includeLastMile) {
  const key = a.lat + ',' + a.lng + (a.cn ? 'c' : '') + '|' + b.lat + ',' + b.lng + (b.cn ? 'c' : '') + (includeLastMile ? 'L' : '');
  const hit = LEG_CACHE.get(key);
  if (hit) return hit;
  const km = distKm(a, b);
  const routeKm = km * ROUTE_FACTOR + 20;
  const propOneWay = routeKm / FIBER_KM_PER_MS;
  const hops = Math.round(4 + routeKm / 1200);
  const gfw = !!a.cn !== !!b.cn ? GFW_RTT : 0;
  const rtt = 2 * propOneWay + 2 * hops * HOP_MS + (includeLastMile ? LAST_MILE_RTT : 0) + gfw;
  const out = { km, routeKm, propOneWay, hops, rtt, gfw };
  if (LEG_CACHE.size > 200000) LEG_CACHE.clear();
  LEG_CACHE.set(key, out);
  return out;
}
function siteById(id) { return CUSTOM_SITES.get(id) || SITES.find((s) => s.id === id); }

// ---------- Node helpers ----------
function newRegion(site) { return { site, type: 'region', size: 'M', count: 1, lb: false, algo: 'rr' }; }
function newEdge(site) { return { site, type: 'edge' }; }
function effCount(n) { return n.lb ? n.count : 1; }
function regionCap(sc, n) { return effCount(n) * SIZES[n.size].cap * sc.instanceCap; }
function regionAvail(n) {
  return REGION_INFRA_AVAIL * (n.lb ? LB_AVAIL : 1) * (1 - Math.pow(1 - INSTANCE_AVAIL, effCount(n)));
}
function priceIndex(sc, site) {
  let p = site.cost / 50;
  if (sc.gpuPricing) {
    const cheapPower = { arn: 0.55, yul: 0.6, pdx: 0.65, dub: 0.85 };
    p *= 1.3 * (cheapPower[site.id] || 1);
  }
  return p;
}
function nodeCost(sc, n) {
  const site = siteById(n.site);
  if (n.type === 'edge') return Math.round(sc.edgeCost * site.cost / 50);
  const idx = priceIndex(sc, site);
  const inst = n.count * SIZES[n.size].cost * sc.instCost * idx;
  return Math.round(sc.regionBase * (site.cost / 50) + inst + (n.lb ? sc.lbCost : 0));
}
function dnsCost(dns) {
  if (!dns || dns.policy !== 'geo') return 0;
  return 2 + TTL_OPTIONS[dns.ttl].cost;
}
const DEFAULT_DNS = { policy: 'geo', ttl: 60 };

// ---------- Simulation ----------
function simulate(sc, nodes, dns, opts) {
  dns = dns || DEFAULT_DNS;
  opts = opts || {};
  const live = nodes.filter((n) => !n.down && n !== opts.exclude);
  let regions = live.filter((n) => n.type === 'region');
  const edges = sc.edgesAllowed ? live.filter((n) => n.type === 'edge') : [];
  const primary = regions[0] || null;
  const cap = new Map(regions.map((r) => [r, opts.unlimited ? 1e9 : regionCap(sc, r)]));
  const load = new Map(regions.map((r) => [r, 0]));
  const edgeLoad = new Map(edges.map((e) => [e, 0]));

  const cities = scCities(sc);
  const order = [...cities].sort((a, b) => b.users - a.users);
  const portions = [], unserved = [];

  for (const city of order) {
    let allowed;
    if (dns.policy === 'simple') allowed = primary ? [primary] : [];
    else {
      allowed = regions;
      if (sc.residency && city.eu) allowed = regions.filter((r) => siteById(r.site).eu);
    }
    if (city.cn) allowed = allowed.filter((r) => siteById(r.site).cn);
    const ranked = allowed.map((r) => ({ r, rtt: legInfo(city, siteById(r.site), true).rtt })).sort((a, b) => a.rtt - b.rtt);
    let remaining = city.users;
    for (const { r } of ranked) {
      if (remaining <= 1e-9) break;
      const room = cap.get(r) - load.get(r);
      if (room <= 0) continue;
      const take = Math.min(room, remaining);
      load.set(r, load.get(r) + take);
      portions.push({ city, region: r, users: take });
      remaining -= take;
    }
    if (remaining > 1e-9) unserved.push({ city, users: remaining });
  }

  const util = new Map();
  for (const r of regions) util.set(r, load.get(r) / (opts.unlimited ? regionCap(sc, r) : cap.get(r)));
  function procAt(r) {
    const u = Math.min(util.get(r), 1);
    let factor = u < 0.7 ? 1 : 1 + 3 * Math.pow((u - 0.7) / 0.3, 2);
    if (r.lb && r.algo === 'least' && r.count > 1) factor = 1 + (factor - 1) * 0.75;
    const base = sc.procMs * (sc.speedMatters ? SIZES[r.size].speed : 1);
    return { ms: base * factor + (r.lb ? LB_MS : 0), base, queueMs: base * (factor - 1), util: util.get(r), lbMs: r.lb ? LB_MS : 0 };
  }

  const results = [];
  for (const p of portions) {
    const site = siteById(p.region.site);
    const rLeg = legInfo(p.city, site, true);
    let entry = { node: p.region, leg: rLeg };
    if (edges.length) {
      let best = null;
      for (const e of edges) {
        const leg = legInfo(p.city, siteById(e.site), true);
        if (!best || leg.rtt < best.leg.rtt) best = { node: e, leg };
      }
      if (best && best.leg.rtt < rLeg.rtt) entry = best;
    }
    const proc = procAt(p.region);
    let ms, detail;
    if (entry.node.type === 'edge') {
      edgeLoad.set(entry.node, edgeLoad.get(entry.node) + p.users);
      const backLeg = legInfo(siteById(entry.node.site), site, false);
      const hitMs = entry.leg.rtt + sc.edgeProcMs;
      const missMs = entry.leg.rtt + backLeg.rtt + proc.ms;
      const reqMs = sc.cacheHit * hitMs + (1 - sc.cacheHit) * missMs;
      ms = sc.handshakeRTTs * entry.leg.rtt + reqMs;
      detail = { viaEdge: true, entryLeg: entry.leg, backLeg, hitMs, missMs, reqMs, proc };
    } else {
      ms = sc.handshakeRTTs * rLeg.rtt + rLeg.rtt + proc.ms;
      detail = { viaEdge: false, entryLeg: rLeg, proc, reqMs: rLeg.rtt + proc.ms };
    }
    results.push({ city: p.city, region: p.region, entry: entry.node, users: p.users, ms, detail });
  }
  for (const r of results) {
    if (r.entry.type === 'edge') {
      const u = edgeLoad.get(r.entry) / sc.edgeCapacity;
      if (u > 1) r.ms += (u - 1) * 60;
    }
  }

  const totalUsers = cities.reduce((s, c) => s + c.users, 0);
  const within = results.filter((r) => r.ms <= sc.target.ms).reduce((s, r) => s + r.users, 0);
  const pctWithin = (100 * within) / totalUsers;
  const sorted = [...results].sort((a, b) => a.ms - b.ms);
  let acc = 0, p95 = Infinity;
  for (const r of sorted) { acc += r.users; if (acc >= 0.95 * totalUsers) { p95 = r.ms; break; } }

  const perCity = {};
  for (const c of cities) perCity[c.id] = { city: c, users: c.users, ms: 0, served: 0, parts: [] };
  for (const r of results) { const pc = perCity[r.city.id]; pc.ms += r.ms * r.users; pc.served += r.users; pc.parts.push(r); }
  for (const id in perCity) {
    const pc = perCity[id];
    pc.unserved = pc.users - pc.served;
    pc.ms = pc.served > 0 ? pc.ms / pc.served : Infinity;
    if (pc.unserved > 1e-6) pc.ms = Infinity;
  }

  // Availability: each user's home region, plus DNS failover to the rest.
  const allRegions = nodes.filter((n) => n.type === 'region' && !n.down);
  const f = dns.policy === 'geo' ? TTL_OPTIONS[dns.ttl].failover : 0;
  const servedTotal = results.reduce((s, r) => s + r.users, 0);
  let availability = 0;
  if (servedTotal > 0) {
    const homed = new Map();
    for (const r of results) homed.set(r.region, (homed.get(r.region) || 0) + r.users);
    for (const [r, u] of homed) {
      const ar = regionAvail(r);
      const others = allRegions.filter((q) => q !== r);
      const rest = others.length ? 1 - others.reduce((p, q) => p * (1 - regionAvail(q)), 1) : 0;
      availability += (u / servedTotal) * (ar + (1 - ar) * f * rest);
    }
  }
  const downtimeHrs = (1 - availability) * 8760;

  const cost = nodes.reduce((s, n) => s + nodeCost(sc, n), 0) + dnsCost(dns);
  const regionStats = regions.map((r) => ({ node: r, load: load.get(r), cap: regionCap(sc, r), util: util.get(r), proc: procAt(r), avail: regionAvail(r) }));
  return { results, perCity, unserved, totalUsers, pctWithin, p95, cost, availability, downtimeHrs, regionStats, edgeLoad, nRegions: allRegions.length, primary };
}

function fmtPct(a) {
  if (a <= 0) return '0%';
  const p = a * 100;
  if (p >= 99.99999) return '>99.99999%';
  if (p >= 99.9) return p.toFixed(4) + '%';
  return p.toFixed(2) + '%';
}

function evaluate(sc, nodes, dns) {
  dns = dns || DEFAULT_DNS;
  const sim = simulate(sc, nodes, dns);
  const checks = [];
  checks.push({ id: 'latency', label: `${sc.target.pct}% of users: ${sc.metric.toLowerCase()} ≤ ${sc.target.ms} ms`, value: `${sim.pctWithin.toFixed(1)}%`, pass: sim.pctWithin >= sc.target.pct });
  checks.push({ id: 'budget', label: `Monthly budget ≤ $${sc.budget}k`, value: `$${sim.cost}k`, pass: sim.cost <= sc.budget });
  const maxDown = (1 - sc.uptime / 100) * 8760;
  checks.push({ id: 'uptime', label: `Uptime ≥ ${sc.uptime}% (≤ ${fmtDowntime(maxDown)}/yr down)`, value: sim.nRegions ? fmtPct(sim.availability) : '0%', pass: sim.availability * 100 >= sc.uptime - 1e-9 });
  const unservedUsers = sim.unserved.reduce((s, u) => s + u.users, 0);
  checks.push({ id: 'capacity', label: 'Enough capacity for every user', value: unservedUsers > 0 ? `${unservedUsers.toFixed(1)}M stranded` : 'OK', pass: unservedUsers < 1e-6 });
  if (sc.residency) {
    const bad = sim.results.filter((r) => r.city.eu && !siteById(r.region.site).eu).reduce((s, r) => s + r.users, 0);
    const strandedEU = sim.unserved.filter((u) => u.city.eu).reduce((s, u) => s + u.users, 0);
    const hasEU = nodes.some((n) => n.type === 'region' && !n.down && siteById(n.site).eu);
    checks.push({ id: 'residency', label: 'European users’ data stays in Europe', value: bad > 0 ? `${bad.toFixed(1)}M sent abroad` : !hasEU ? 'No EU region' : strandedEU > 1e-6 ? 'EU region full' : 'OK', pass: bad < 1e-6 && hasEU && strandedEU < 1e-6 });
  }
  let failover = null;
  if (sc.failover) {
    failover = failoverWorst(sc, nodes, dns);
    checks.push({ id: 'failover', label: `If any one region dies: ${sc.failover.pct}% still ≤ ${sc.failover.ms} ms`, value: failover ? `${failover.pct.toFixed(1)}% (lose ${failover.name})` : '—', pass: !!failover && failover.pct >= sc.failover.pct });
  }
  return { sim, checks, allPass: checks.every((c) => c.pass), failover };
}

function failoverWorst(sc, nodes, dns) {
  const regs = nodes.filter((n) => n.type === 'region' && !n.down);
  if (regs.length < 2 || dns.policy !== 'geo') return regs.length < 2 ? null : { pct: 0, name: siteById(regs[0].site).name + ' (no GeoDNS failover)' };
  let worst = null;
  for (const r of regs) {
    const sim = simulate(sc, nodes, dns, { exclude: r });
    const ok = sim.results.filter((x) => x.ms <= sc.failover.ms).reduce((s, x) => s + x.users, 0);
    const pct = (100 * ok) / sim.totalUsers;
    if (!worst || pct < worst.pct) worst = { pct, name: siteById(r.site).name };
  }
  return worst;
}

function fmtDowntime(hrs) {
  if (hrs >= 24) return `${(hrs / 24).toFixed(1)} days`;
  if (hrs >= 1) return `${hrs.toFixed(1)} h`;
  const m = hrs * 60;
  if (m >= 1) return `${m.toFixed(0)} min`;
  const s = m * 60;
  return s < 1 ? '< 1 s' : `${s.toFixed(0)} s`;
}
function fmtMs(ms) { return Number.isFinite(ms) ? `${Math.round(ms)} ms` : 'unserved'; }

// ---------- Auto-sizing (used by the solver) ----------
// Right-size each region: horizontal scaling behind an LB with 2+ instances (HA),
// picking the cheapest size that keeps utilisation near 65% (or fastest, for compute).
function autosize(sc, nodes, dns, targetUtil) {
  targetUtil = targetUtil || 0.65;
  const demandSim = simulate(sc, nodes.map((n) => ({ ...n, _ref: n })), dns, { unlimited: true });
  const demand = new Map();
  for (const r of demandSim.results) demand.set(r.region._ref, (demand.get(r.region._ref) || 0) + r.users);
  return nodes.map((n) => {
    if (n.type !== 'region') return n;
    const d = demand.get(n) || 0;
    let best = null;
    for (const size of SIZE_ORDER) {
      const per = SIZES[size].cap * sc.instanceCap;
      const count = Math.max(2, Math.ceil(d / (per * targetUtil)));
      if (count > MAX_INSTANCES) continue;
      const cand = { ...n, size, count, lb: true, algo: 'least' };
      let c = nodeCost(sc, cand);
      if (sc.speedMatters) c += (SIZES[size].speed - 0.7) * 25; // value faster machines a bit
      if (!best || c < best.c) best = { c, cand };
    }
    return best ? best.cand : { ...n, size: 'XL', count: MAX_INSTANCES, lb: true, algo: 'least' };
  });
}

function score(sc, nodes, dns) {
  const ev = evaluate(sc, nodes, dns);
  const passed = ev.checks.filter((c) => c.pass).length;
  const over = Math.max(0, ev.sim.cost - sc.budget);
  const served = 100 * (1 - ev.sim.unserved.reduce((s, u) => s + u.users, 0) / ev.sim.totalUsers);
  let soft = 0;
  for (const r of ev.sim.results) soft += r.users * Math.min(1, sc.target.ms / r.ms);
  soft = (100 * soft) / ev.sim.totalUsers;
  return { ev, value: passed * 1000 + ev.sim.pctWithin * 5 + soft * 3 + served * 3 - over * 2 - ev.sim.cost * 0.05 + (ev.failover ? ev.failover.pct * 2 : 0) };
}

// Merge nearby cities (same zone and legal rules) so the solver runs fast on 200 cities.
function clusterCities(sc, radiusKm) {
  const cities = scCities(sc).filter((c) => c.users > 1e-6).sort((a, b) => b.users - a.users);
  const groups = [];
  for (const c of cities) {
    const g = groups.find((g) => g.key === c.zone + c.eu + !!c.cn && distKm(g.seed, c) < radiusKm);
    if (g) g.members.push(c); else groups.push({ key: c.zone + c.eu + !!c.cn, seed: c, members: [c] });
  }
  return groups.map((g, i) => {
    const u = g.members.reduce((a, c) => a + c.users, 0);
    const lat = g.members.reduce((a, c) => a + c.lat * c.users, 0) / u;
    const lng = g.members.reduce((a, c) => a + c.lng * c.users, 0) / u;
    return { ...g.seed, id: 'k' + i, name: g.seed.name, lat, lng, users: u };
  });
}
function solve(sc, dns) {
  dns = dns || DEFAULT_DNS;
  const full = sc;
  sc = { ...sc, _cities: clusterCities(sc, 650) };
  const okSite = (s, t) => t === 'edge' || s.stype === 'cloud';
  let nodes = [];
  const types = sc.edgesAllowed ? ['region', 'edge'] : ['region'];
  const mk = (site, t) => (t === 'edge' ? newEdge(site) : newRegion(site));
  const sized = (ns) => autosize(sc, ns, dns);
  for (let step = 0; step < 16; step++) {
    const cur = score(sc, nodes, dns);
    if (cur.ev.allPass) break;
    let best = null;
    for (const s of SITES) {
      if (nodes.some((n) => n.site === s.id)) continue;
      for (const t of types) {
        if (!okSite(s, t)) continue;
        if (t === 'edge' && !nodes.some((n) => n.type === 'region')) continue;
        const cand = sized([...nodes, mk(s.id, t)]);
        const sc2 = score(sc, cand, dns);
        if (!best || sc2.value > best.value) best = { value: sc2.value, cand };
      }
    }
    if (!best || best.value <= cur.value) break;
    nodes = best.cand;
  }
  let improved = true;
  while (improved) {
    improved = false;
    const base = score(sc, nodes, dns);
    const ranked = nodes.map((n) => ({ n, s: score(sc, sized(nodes.filter((x) => x !== n)), dns) })).sort((a, b) => b.s.value - a.s.value);
    for (const { n, s } of ranked) {
      if (s.ev.allPass && (!base.ev.allPass || s.ev.sim.cost < base.ev.sim.cost)) {
        nodes = sized(nodes.filter((x) => x !== n)); improved = true; break;
      }
    }
  }
  for (let i = 0; i < nodes.length; i++) {
    const base = score(sc, nodes, dns);
    for (const s of SITES) {
      if (nodes.some((n) => n.site === s.id) || !okSite(s, nodes[i].type)) continue;
      const cand = sized(nodes.map((n, j) => (j === i ? { ...n, site: s.id } : n)));
      const sc2 = score(sc, cand, dns);
      if ((sc2.ev.allPass || !base.ev.allPass) && sc2.value > base.value + 0.5) { nodes = cand; break; }
    }
  }
  // Back to full resolution: re-size against all 200 cities, then trim.
  sc = full;
  nodes = autosize(sc, nodes, dns);
  if (!evaluate(sc, nodes, dns).allPass) { const up = autosize(sc, nodes, dns, 0.55); if (evaluate(sc, up, dns).allPass) nodes = up; }
  // Full-resolution polish: keep adding the most helpful server while rules still fail.
  for (let step = 0; step < 6 && !evaluate(sc, nodes, dns).allPass; step++) {
    const cur = score(sc, nodes, dns);
    const badCities = Object.values(cur.ev.sim.perCity).filter((p) => p.ms > sc.target.ms && p.users > 0).sort((a, b) => b.users - a.users).slice(0, 12);
    let best = null;
    for (const st of SITES) {
      if (nodes.some((n) => n.site === st.id)) continue;
      if (badCities.length && !badCities.some((p) => distKm(p.city, st) < 2500)) continue;
      for (const t of types) {
        if (!okSite(st, t)) continue;
        const cand = t === 'edge' ? [...nodes, newEdge(st.id)] : sized([...nodes, newRegion(st.id)]);
        const sc2 = score(sc, cand, dns);
        if (!best || sc2.value > best.value) best = { value: sc2.value, cand };
      }
    }
    if (!best || best.value <= cur.value) break;
    nodes = best.cand;
  }
  for (const n of nodes) {
    if (n.type !== 'region') continue;
    while (n.count > 2) {
      n.count--;
      const e = evaluate(sc, nodes, dns);
      const rs = e.sim.regionStats.find((r) => r.node === n);
      if (!e.allPass || (rs && rs.util > 0.85)) { n.count++; break; }
    }
  }
  return nodes;
}

// ---------- Hints ----------
function hint(sc, nodes, dns, level) {
  dns = dns || DEFAULT_DNS;
  const ev = evaluate(sc, nodes, dns);
  const sim = ev.sim;
  const fail = (id) => ev.checks.find((c) => c.id === id && !c.pass);
  const regs = nodes.filter((n) => n.type === 'region' && !n.down);
  if (!regs.length) return 'Start with one region near your biggest crowd: pick the Region tool and click a white site marker.';
  const noLb = regs.find((n) => n.count > 1 && !n.lb);
  if (noLb) return `${siteById(noLb.site).name} has ${noLb.count} servers but no load balancer, so DNS points at just one of them and the rest sit idle. Turn on its load balancer.`;
  if (dns.policy === 'simple' && regs.length > 1) return `Your DNS hands every user the IP of ${siteById(regs[0].site).name}, so your other regions get no traffic. Switch DNS to GeoDNS (latency-based) so each user gets the nearest healthy region.`;
  if (fail('residency')) return 'European users’ data has to stay in Europe. Add a region at an EU site (Dublin, London, Paris, Frankfurt, Stockholm, Madrid…), and use GeoDNS so they get sent there.';
  if (fail('capacity') && sim.unserved.some((u) => u.city.cn) && !regs.some((n) => siteById(n.site).cn)) return 'Mainland China users can only be served from a region inside China (PIPL data law + ICP licence). Build at Beijing, Ningxia or Shanghai, or set Mainland China\u2019s users to 0.';
  if (fail('capacity')) {
    const hot = [...sim.regionStats].sort((a, b) => b.util - a.util)[0];
    const nm = hot ? siteById(hot.node.site).name : 'A region';
    return level > 1
      ? `${nm} is full. Scale it: <b>out</b> (more instances behind its load balancer) or <b>up</b> (a bigger machine size). Select it with the Configure tool.`
      : `${nm} is at ${hot ? Math.round(hot.util * 100) : 100}% of its capacity and is turning users away. How could you give it more capacity?`;
  }
  const hotOne = sim.regionStats.find((r) => r.util > 0.85);
  if (fail('latency') && hotOne) return `${siteById(hotOne.node.site).name} is ${Math.round(hotOne.util * 100)}% busy, so requests wait in a queue. Scale it out or up to bring it under ~70%.`;
  if (fail('uptime')) {
    const single = regs.find((n) => effCount(n) < 2);
    if (single && level > 1) return `${siteById(single.site).name} runs on one machine. One machine is ~99.5% available (about 44 hours down a year). Run 2+ instances behind a load balancer so one can die without an outage.`;
    if (single) return 'Something in your setup is a single point of failure. Which region would go dark if one machine crashed?';
    if (dns.policy === 'geo' && dns.ttl === 300) return 'Failover is slow: with a 5-minute DNS TTL, users keep trying the dead region until their cached answer expires. Lower the TTL.';
    return 'Add another region so users can fail over when one goes down.';
  }
  if (fail('latency')) {
    const worst = Object.values(sim.perCity).filter((p) => p.ms > sc.target.ms).sort((a, b) => b.users * Math.min(b.ms, 2000) - a.users * Math.min(a.ms, 2000))[0];
    if (worst) {
      const near = SITES.filter((s) => !nodes.some((n) => n.site === s.id) && (sc.edgesAllowed || s.stype === 'cloud') && !!s.cn === !!worst.city.cn).sort((a, b) => distKm(worst.city, a) - distKm(worst.city, b))[0];
      const what = sc.edgesAllowed ? 'an edge (cheap) or region' : 'a region';
      if (sc.speedMatters && level > 1) return `${worst.city.name} is at ${fmtMs(worst.ms)}. For compute-heavy jobs, bigger machines finish faster (scale <b>up</b>), or put ${what} in ${near ? near.name : 'a closer site'}.`;
      if (level > 1 && near) return `${worst.city.name} (${worst.users.toFixed(1)}M users) is at ${fmtMs(worst.ms)}. Put ${what} in ${near.name}.`;
      return `Your biggest latency problem is ${worst.city.name}: ${fmtMs(worst.ms)} vs a ${sc.target.ms} ms target. What’s the closest site to it?`;
    }
  }
  if (fail('failover')) return `If ${ev.failover ? ev.failover.name : 'a region'} dies, its users get pushed far away (or nowhere). Add a neighbouring region and make sure survivors have spare capacity.`;
  if (fail('budget')) {
    const big = regs.map((n) => ({ n, u: (sim.regionStats.find((r) => r.node === n) || {}).util || 0 })).sort((a, b) => a.u - b.u)[0];
    if (big && big.u < 0.45) return `Over budget. ${siteById(big.n.site).name} is only ${Math.round(big.u * 100)}% busy: scale it <b>down</b> (fewer or smaller instances).`;
    return `Over budget.${sc.edgesAllowed ? ' Edges are much cheaper than regions.' : ''}${sc.gpuPricing ? ' GPUs cost far less at cheap-power sites.' : ' Try removing the region that helps the fewest users.'}`;
  }
  return 'All constraints pass! Try making it cheaper, or use the Outage tool to see what breaks when a region dies.';
}


export {
  SCENARIOS, KIND_PRESETS, CUSTOM_SITES, addCustomSite, scCities, makeCustomScenario, cityTraffic, baseUsers, SIZES, SIZE_ORDER, MAX_INSTANCES, TTL_OPTIONS, DEFAULT_DNS, INSTANCE_AVAIL, LB_AVAIL, REGION_INFRA_AVAIL, simulate, evaluate, solve, hint, autosize, legInfo, distKm, siteById, nodeCost, dnsCost, regionCap, regionAvail, effCount, newRegion, newEdge, fmtDowntime, fmtMs, fmtPct, ROUTE_FACTOR, FIBER_KM_PER_MS, HOP_MS, LAST_MILE_RTT, LB_MS,
};
