// Converting designs to and from the JSON we store on the server.
//
// Loaded data is treated as UNTRUSTED, even though it comes from our own API: it is user-controlled
// (anyone can PUT any JSON object to their own account), and later it will also come from imported
// files and share links. So deserializeDesign() never spreads or assigns raw objects. It builds new
// ones field by field from an allowlist, checks every type and range, and drops what doesn't fit.
// No DOM here, so it is unit-tested in Node (tests/persist.test.js).
import * as N from '../engine/index.js';
import { cleanName } from '../lib/escape.js';

export const SCHEMA_VERSION = 1;
export const MAX_NODES = 200;

const DNS_POLICIES = ['geo', 'simple'];
const ALGOS = ['rr', 'least'];
const UPTIMES = [99, 99.9, 99.95, 99.99, 99.995];

// Free-play settings that are saved, with the same ranges as the sliders.
const FREE_NUMBERS = {
  procMs: [2, 1500], respKB: [0.001, 5000], cacheHit: [0, 0.95], users: [1, 400],
  targetMs: [30, 1500], targetPct: [50, 99], budget: [20, 800],
};
const FREE_FLAGS = ['reuse', 'residency', 'failover', 'spike'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v, [lo, hi]) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

export function serializeDesign(design, free) {
  const nodes = design.nodes.map((n) => {
    const out = n.type === 'edge'
      ? { type: 'edge', site: n.site }
      : { type: 'region', site: n.site, size: n.size, count: n.count, lb: !!n.lb, algo: n.algo };
    if (n.down) out.down = true;
    const site = N.siteById(n.site);
    if (site?.custom) { // custom sites only exist in memory; store where they are instead
      out.site = null;
      out.at = { lat: site.lat, lng: site.lng };
    }
    return out;
  });
  const data = { v: SCHEMA_VERSION, nodes, dns: { policy: design.dns.policy, ttl: design.dns.ttl }, usedSolution: !!design.usedSolution };
  if (free) data.free = serializeFree(free);
  return data;
}

function serializeFree(F) {
  const out = { name: F.name, kind: F.kind, uptime: F.uptime, zoneWeights: {} };
  for (const k in FREE_NUMBERS) out[k] = F[k];
  for (const k of FREE_FLAGS) out[k] = !!F[k];
  for (const [z] of N.ZONES) out.zoneWeights[z] = F.zoneWeights[z];
  return out;
}

/** Returns { design, free } built only from valid fields, or null if `data` isn't a design at all. */
export function deserializeDesign(data, { allowFree = false } = {}) {
  if (!isObj(data) || data.v !== SCHEMA_VERSION || !Array.isArray(data.nodes)) return null;

  const nodes = [];
  const used = new Set();
  for (const raw of data.nodes.slice(0, MAX_NODES)) {
    if (!isObj(raw) || (raw.type !== 'region' && raw.type !== 'edge')) continue;
    const site = resolveSite(raw);
    if (!site || used.has(site)) continue; // unknown place, or a second server on one site
    used.add(site);
    const node = raw.type === 'edge' ? N.newEdge(site) : N.newRegion(site);
    if (raw.type === 'region') {
      if (typeof raw.size === 'string' && Object.hasOwn(N.SIZES, raw.size)) node.size = raw.size;
      if (Number.isInteger(raw.count)) node.count = Math.min(N.MAX_INSTANCES, Math.max(1, raw.count));
      node.lb = raw.lb === true;
      if (ALGOS.includes(raw.algo)) node.algo = raw.algo;
    }
    if (raw.down === true) node.down = true;
    nodes.push(node);
  }

  const dns = { ...N.DEFAULT_DNS };
  if (isObj(data.dns)) {
    if (DNS_POLICIES.includes(data.dns.policy)) dns.policy = data.dns.policy;
    if (typeof data.dns.ttl === 'number' && Object.hasOwn(N.TTL_OPTIONS, data.dns.ttl)) dns.ttl = data.dns.ttl;
  }

  const design = { nodes, dns, usedSolution: data.usedSolution === true };
  const free = allowFree && isObj(data.free) ? deserializeFree(data.free) : null;
  return { design, free };
}

function resolveSite(raw) {
  if (isObj(raw.at)) {
    const lat = num(raw.at.lat, [-90, 90]);
    const lng = num(raw.at.lng, [-180, 180]);
    if (lat === null || lng === null || lat !== raw.at.lat || lng !== raw.at.lng) return null;
    const site = N.addCustomSite(lat, lng); // re-applies the same rules as building it by hand
    return site.error ? null : site.id;
  }
  // Only built-in sites by id; custom ids like "c3" mean nothing outside the session that made them.
  return typeof raw.site === 'string' && N.SITES.some((s) => s.id === raw.site) ? raw.site : null;
}

function deserializeFree(raw) {
  const out = {};
  if (typeof raw.name === 'string') out.name = cleanName(raw.name).trim() || 'MyService';
  if (typeof raw.kind === 'string' && Object.hasOwn(N.KIND_PRESETS, raw.kind)) out.kind = raw.kind;
  if (UPTIMES.includes(raw.uptime)) out.uptime = raw.uptime;
  for (const [k, range] of Object.entries(FREE_NUMBERS)) {
    const v = num(raw[k], range);
    if (v !== null) out[k] = v;
  }
  for (const k of FREE_FLAGS) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  if (isObj(raw.zoneWeights)) {
    const zw = {};
    for (const [z] of N.ZONES) {
      const v = num(raw.zoneWeights[z], [0, 3]);
      if (v !== null) zw[z] = v;
    }
    out.zoneWeights = zw;
  }
  return out;
}
