// Challenge mode sidebar: scenario picker and brief.
import * as N from '../engine/index.js';
import { renderTools } from './build.js';
import { $ } from './dom.js';
import { update } from './map.js';
import { sc, state } from './state.js';
import { tip } from './tooltip.js';
import { esc } from '../lib/escape.js';

// ---------- Challenge sidebar ----------
export function renderScenarios() {
  const box = $('scenarios'); box.innerHTML = '';
  for (const s of Object.values(N.SCENARIOS)) {
    const b = document.createElement('button');
    b.className = 'sc-btn' + (s.id === state.scId ? ' on' : '');
    b.innerHTML = `<b>${esc(s.brand)}</b><span>${s.kind}</span>`;
    b.onclick = () => { state.scId = s.id; state.selected = null; state.selectedCity = null; state.hintLevel = 0; if (state.tool === 'edge' && !sc().edgesAllowed) state.tool = 'region'; $('hintbox').classList.remove('show'); renderScenarios(); renderBrief(); renderTools(); update(); };
    box.appendChild(b);
  }
}
export function renderBrief() {
  const s = sc();
  const users = N.scCities(s).reduce((a, c) => a + c.users, 0);
  $('brief').innerHTML = `
    <div class="label">The brief</div>
    <h2>${esc(s.brand)}</h2><span class="kind">${s.kind}</span>${tip('kind')}
    <p>${s.brief}</p>
    <div class="facts">
      <div class="fact"><small>Users worldwide</small><b>${users.toFixed(0)}M</b></div>
      <div class="fact"><small>Server work / request${tip('procMs')}</small><b>${s.procMs} ms${s.speedMatters ? ' (M size)' : ''}</b></div>
      <div class="fact"><small>Round trips / request${tip('handshakes')}</small><b>${s.handshakeRTTs + 1}${s.handshakeRTTs ? ' (new conn.)' : ' (persistent)'}</b></div>
      <div class="fact"><small>Cacheable at edge${tip('cacheHit')}</small><b>${Math.round(s.cacheHit * 100)}%</b></div>
    </div>`;
}
