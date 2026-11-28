// Engine tests: run with `npm test` (uses Node's built-in test runner, no extra deps).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../src/engine/index.js';

const DNS = { policy: 'geo', ttl: 60 };

test('world data is the expected size', () => {
  assert.equal(N.CITIES.length, 200);
  assert.ok(N.SITES.length >= 70);
  const ids = new Set(N.CITIES.map((c) => c.id));
  assert.equal(ids.size, N.CITIES.length, 'city ids are unique');
});

for (const [id, sc] of Object.entries(N.SCENARIOS)) {
  test(`auto-solution passes every check for ${id}`, () => {
    const design = N.solve(sc, DNS);
    const ev = N.evaluate(sc, design, DNS);
    const failed = ev.checks.filter((c) => !c.pass).map((c) => `${c.label} = ${c.value}`);
    assert.deepEqual(failed, []);
  });
}

test('a tiny design does not pass StreamFlix', () => {
  const ev = N.evaluate(N.SCENARIOS.streamflix, [N.newRegion('iad')], DNS);
  assert.ok(ev.checks.some((c) => !c.pass));
});

test('distKm is roughly right (London to New York, about 5,570 km)', () => {
  const d = N.distKm({ lat: 51.5, lng: -0.13 }, { lat: 40.71, lng: -74.0 });
  assert.ok(d > 5500 && d < 5650, String(d));
});

test('sanctioned countries are never available as server sites', () => {
  for (const s of N.SITES) assert.ok(!(s.cc in N.SANCTIONED), `${s.id} is in ${s.cc}`);
});
