// Saved designs are untrusted input: these tests feed deserializeDesign() hostile and broken data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../src/engine/index.js';
import { deserializeDesign, serializeDesign, MAX_NODES } from '../src/auth/persist.js';

const site = N.SITES.find((s) => !s.custom && s.stype !== 'pop').id;
const site2 = N.SITES.filter((s) => s.stype !== 'pop')[1].id;

test('round-trips a design', () => {
  const design = { nodes: [{ ...N.newRegion(site), size: 'L', count: 3, lb: true, algo: 'least' }, N.newEdge(site2)], dns: { policy: 'geo', ttl: 20 }, usedSolution: true };
  const back = deserializeDesign(JSON.parse(JSON.stringify(serializeDesign(design))));
  assert.deepEqual(back.design, design);
  assert.equal(back.free, null);
});

test('rejects things that are not designs at all', () => {
  for (const junk of [null, 42, 'x', [], {}, { v: 2, nodes: [] }, { v: 1, nodes: 'nope' }]) {
    assert.equal(deserializeDesign(junk), null, JSON.stringify(junk));
  }
});

test('drops unknown sites, unknown types and duplicate sites', () => {
  const { design } = deserializeDesign({ v: 1, nodes: [
    { type: 'region', site: 'atlantis' },
    { type: 'region', site: 'c7' }, // a custom-site id from another session means nothing
    { type: 'laser', site },
    { type: 'region', site },
    { type: 'edge', site }, // second node on the same site
    null, 'str', [1],
  ] });
  assert.equal(design.nodes.length, 1);
  assert.equal(design.nodes[0].site, site);
});

test('clamps and allowlists region settings', () => {
  const { design } = deserializeDesign({ v: 1, nodes: [{ type: 'region', site, size: 'XXL', count: 9999, lb: 'yes', algo: 'random', extra: '<script>' }] });
  const n = design.nodes[0];
  assert.deepEqual(n, { ...N.newRegion(site), count: N.MAX_INSTANCES, lb: false });
  assert.equal('extra' in n, false);
});

test('falls back to safe DNS defaults', () => {
  const { design } = deserializeDesign({ v: 1, nodes: [], dns: { policy: 'evil', ttl: 1 } });
  assert.deepEqual(design.dns, N.DEFAULT_DNS);
});

test('caps the number of nodes', () => {
  const many = N.SITES.map((s) => ({ type: 'edge', site: s.id }));
  while (many.length < MAX_NODES + 50) many.push({ type: 'edge', site });
  const { design } = deserializeDesign({ v: 1, nodes: many });
  assert.ok(design.nodes.length <= MAX_NODES);
});

test('recreates custom (free play) sites from coordinates, with the normal rules', () => {
  const ok = deserializeDesign({ v: 1, nodes: [{ type: 'region', site: null, at: { lat: 48.2, lng: 16.37 } }] });
  assert.equal(ok.design.nodes.length, 1);
  assert.equal(N.siteById(ok.design.nodes[0].site).custom, true);

  const ocean = deserializeDesign({ v: 1, nodes: [{ type: 'region', at: { lat: -40, lng: -120 } }] }); // South Pacific
  assert.equal(ocean.design.nodes.length, 0);
  const bad = deserializeDesign({ v: 1, nodes: [{ type: 'region', at: { lat: 999, lng: 'x' } }] });
  assert.equal(bad.design.nodes.length, 0);
});

test('free-play settings: only when allowed, names cleaned, numbers clamped', () => {
  const data = { v: 1, nodes: [], free: { name: '<img src=x onerror=alert(1)>', kind: 'web', users: 1e9, uptime: 50, zoneWeights: { eu: 99, mars: 1 }, spike: 'true', residency: true } };
  assert.equal(deserializeDesign(data).free, null);
  const { free } = deserializeDesign(data, { allowFree: true });
  assert.equal(free.name.includes('<'), false);
  assert.equal(free.users, 400);
  assert.equal('uptime' in free, false);
  assert.deepEqual(free.zoneWeights, { eu: 3 });
  assert.equal('spike' in free, false);
  assert.equal(free.residency, true);
});

test('prototype pollution attempts do nothing', () => {
  const data = JSON.parse('{"v":1,"nodes":[],"__proto__":{"polluted":true},"free":{"__proto__":{"polluted":true},"zoneWeights":{"__proto__":{"polluted":true}}}}');
  const { design, free } = deserializeDesign(data, { allowFree: true });
  assert.equal({}.polluted, undefined);
  assert.equal(design.polluted, undefined);
  assert.equal(free.polluted, undefined);
});
