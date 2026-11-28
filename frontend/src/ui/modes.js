// Switching between Challenges / Free play and the map / walkthrough views.
import * as N from '../engine/index.js';
import { renderTools } from './build.js';
import { $ } from './dom.js';
import { globe } from './globe.js';
import { update } from './map.js';
import { renderBrief, renderScenarios } from './sidebar-challenge.js';
import { renderFree } from './sidebar-free.js';
import { sc, state } from './state.js';
import { rebuildJourney, stopPlay } from './walkthrough.js';

// =====================================================================
// Modes and views
// =====================================================================
export function setMode(m) {
  state.mode = m;
  document.querySelectorAll('#modeTabs .mode-btn').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  state.selected = null; state.moving = null; state.selectedCity = null; state.selectedServer = null; state.hintLevel = 0;
  if (state.tool === 'edge' && !sc().edgesAllowed) state.tool = 'region';
  $('hintbox').classList.remove('show');
  setView('map');
}
document.querySelectorAll('#modeTabs .mode-btn').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));

export function setView(v) {
  state.view = v;
  stopPlay();
  $('mapSide').classList.toggle('hidden', v !== 'map');
  $('walkSide').classList.toggle('hidden', v !== 'walk');
  $('challengeTop').classList.toggle('hidden', state.mode !== 'challenge');
  $('freeTop').classList.toggle('hidden', state.mode !== 'free');
  $('modeTabs').classList.toggle('hidden', v === 'walk');
  renderLegend();
  if (v === 'walk') {
    $('optMissRow').classList.toggle('hidden', !sc().edgesAllowed);
    rebuildJourney(false);
  } else {
    if (state.mode === 'challenge') { renderScenarios(); renderBrief(); } else renderFree();
    renderTools();
    update();
    if (state.selectedCity) { const c = N.CITIES.find((x) => x.id === state.selectedCity); globe.pointOfView({ lat: c.lat, lng: c.lng, altitude: 1.9 }, 900); }
    else globe.pointOfView({ lat: 22, lng: 10, altitude: 2.4 }, 900);
  }
  $('side').scrollTop = 0;
}

export function renderLegend() {
  $('legend').innerHTML = state.view === 'map' ? `
    <span><i style="background:var(--good)"></i>Within target</span><span><i class="sq" style="background:var(--accent)"></i>Region (origin)</span>
    <span><i style="background:var(--warn)"></i>Up to 1.5× target</span><span><i class="sq" style="background:var(--edge);transform:rotate(45deg)"></i>CDN edge</span>
    <span><i style="background:var(--bad)"></i>Too slow</span><span><i style="background:transparent;border:2px solid #fff"></i>${state.mode === 'free' ? 'Suggested site' : 'Empty site'}</span>
    <span><i style="background:#a77bff"></i>Stranded users</span><span><i style="background:#cfd8ea;border-radius:2px;height:12px;width:6px"></i>City (taller = more users)</span><span><i style="background:transparent;border:1.5px dashed #fff;width:7px;height:7px"></i>CDN PoP (edge only)</span><span><i style="background:#59627a"></i>No users (sanctions / China)</span><span style="color:var(--dim)">Click a city or server for details</span>` : `
    <span><i style="background:#fff"></i>You</span><span><i style="background:var(--dns)"></i>DNS servers</span>
    <span><i style="background:var(--accent)"></i>Origin region</span><span><i style="background:var(--edge)"></i>CDN edge</span>`;
}
