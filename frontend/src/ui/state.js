// Single source of truth for the UI: mode, selections, the player's designs.
import * as N from '../engine/index.js';

// ---------- State ----------
export const freshDesign = () => ({ nodes: [], dns: { policy: 'geo', ttl: 60 }, usedSolution: false });
export const designs = { custom: freshDesign() };
for (const id in N.SCENARIOS) designs[id] = freshDesign();
export const zoneW = {}; N.ZONES.forEach(([z]) => (zoneW[z] = z === 'cn' ? 0 : 1));
export const state = {
  mode: 'challenge', view: 'map',
  scId: 'streamflix',
  free: { name: 'MyService', kind: 'web', ...pick(N.KIND_PRESETS.web), users: 60, zoneWeights: zoneW, targetMs: 160, targetPct: 90, budget: 240, uptime: 99.95, residency: false, failover: false, spike: false },
  tool: 'region', selected: null, moving: null,
  selectedCity: null, cityTab: 'overview', selectedServer: null, serverTab: 'overview',
  hintLevel: 0, solverCost: {},
  learn: { cityId: 'lag', dnsCached: false, reuse: false, cacheMiss: false, algo: 'least', step: 0, playing: false },
};
export function pick(p) { return { procMs: p.procMs, respKB: p.respKB, cacheHit: p.cacheHit, reuse: p.reuse }; }
// Values reassigned from several modules live on one object (imports are read-only).
export const S = { customSc: N.makeCustomScenario(state.free), lastEval: null };
export const sc = () => (state.mode === 'free' ? S.customSc : N.SCENARIOS[state.scId]);
export const dKey = () => (state.mode === 'free' ? 'custom' : state.scId);
export const D = () => designs[dKey()];

export const F = state.free;

// Something in a design (or the free-play settings) may have changed. auth/sync.js listens and
// autosaves for logged-in users; the UI just calls designChanged() and doesn't know about saving.
const designListeners = new Set();
export const onDesignChange = (fn) => designListeners.add(fn);
export const designChanged = () => designListeners.forEach((fn) => fn());
