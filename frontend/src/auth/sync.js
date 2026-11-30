// Saving progress for logged-in users: one saved design per slot (free play + each challenge).
// Changes are saved automatically a moment after you stop editing; only slots that changed are sent.
import * as N from '../engine/index.js';
import { F, S, designs, freshDesign, onDesignChange } from '../ui/state.js';
import { api } from './api.js';
import { deserializeDesign, serializeDesign } from './persist.js';

const SAVE_DELAY_MS = 1200;
const slots = () => ['custom', ...Object.keys(N.SCENARIOS)];
const serialize = (slot) => JSON.stringify(serializeDesign(designs[slot], slot === 'custom' ? F : null));

let enabled = false;
let timer = null;
let saving = false;
let dirty = false;
let lastSaved = {};
let report = () => {};

/** fn(status, error?) with status 'pending' | 'saving' | 'saved' | 'error'. */
export function onSaveStatus(fn) { report = fn; }

export const hasPendingSaves = () => enabled && (dirty || saving);

onDesignChange(() => {
  if (!enabled) return;
  // update() also runs for things that don't change the design (switching modes, selecting a city).
  if (!dirty && !saving && slots().every((s) => serialize(s) === lastSaved[s])) return;
  dirty = true;
  report('pending');
  clearTimeout(timer);
  timer = setTimeout(flush, SAVE_DELAY_MS);
});

/**
 * Loads the account's designs after login and turns autosave on. Work done as a guest is kept: a
 * slot the guest has built something in wins over the saved copy and gets uploaded.
 * Returns the number of guest designs that were kept.
 */
export async function loadAccountDesigns() {
  const saved = await api('GET', '/designs');
  const bySlot = new Map((Array.isArray(saved) ? saved : []).map((d) => [d.slot, d.data]));
  let keptGuestWork = 0;
  lastSaved = {};
  for (const slot of slots()) {
    const guestBuilt = designs[slot].nodes.length > 0;
    const parsed = bySlot.has(slot) ? deserializeDesign(bySlot.get(slot), { allowFree: slot === 'custom' }) : null;
    if (guestBuilt) {
      keptGuestWork++;
      continue; // not in lastSaved, so the first flush uploads it
    }
    if (parsed) {
      designs[slot] = parsed.design;
      if (parsed.free) applyFree(parsed.free);
    }
    lastSaved[slot] = serialize(slot);
  }
  enabled = true;
  if (keptGuestWork) { dirty = true; flush(); }
  return keptGuestWork;
}

/** Turns autosave off and forgets the account's designs (e.g. on logout on a shared computer). */
export function stopSync() {
  enabled = false;
  dirty = false;
  clearTimeout(timer);
  lastSaved = {};
  for (const slot of slots()) designs[slot] = freshDesign();
}

async function flush() {
  if (!enabled) return;
  if (saving) { timer = setTimeout(flush, SAVE_DELAY_MS); return; }
  saving = true;
  dirty = false;
  report('saving');
  try {
    for (const slot of slots()) {
      const json = serialize(slot);
      if (json === lastSaved[slot]) continue;
      await api('PUT', '/designs/' + slot, { data: JSON.parse(json) });
      lastSaved[slot] = json;
    }
    report(dirty ? 'pending' : 'saved');
  } catch (e) {
    dirty = true;
    report('error', e);
    if (e.status === 0 || e.status >= 500) timer = setTimeout(flush, 10_000); // retry when back online
  } finally {
    saving = false;
  }
}

function applyFree(free) {
  const { zoneWeights, ...rest } = free;
  Object.assign(F, rest);
  if (zoneWeights) Object.assign(F.zoneWeights, zoneWeights);
  S.customSc = N.makeCustomScenario(F);
}
