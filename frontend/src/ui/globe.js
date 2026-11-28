// The 3D globe (globe.gl / Three.js): setup, colours, tooltips, marker elements.
import * as N from '../engine/index.js';
import Globe from 'globe.gl';
import earthImg from '../assets/earth.jpg';
import bumpImg from '../assets/bump.jpg';
import skyImg from '../assets/sky.jpg';
import { onGlobeClick, onSite } from './build.js';
import { selectCity } from './cards/city.js';
import { $ } from './dom.js';
import { D, S, sc, state } from './state.js';
import { rebuildJourney } from './walkthrough.js';

// ---------- Globe ----------
export const globeEl = $('globe');
export const KIND_COLOR = { user: '#ffffff', dns: '#a77bff', region: '#4da3ff', edge: '#2ee6d6' };
export const globe = new Globe(globeEl, { animateIn: true })
  .globeImageUrl(earthImg).bumpImageUrl(bumpImg).backgroundImageUrl(skyImg)
  .showAtmosphere(true).atmosphereColor('#6fb2ff').atmosphereAltitude(0.17)
  .pointLat('lat').pointLng('lng')
  .pointRadius((d) => (d.kind ? (d.kind === 'user' ? 0.6 : 0.45) : d.users <= 0.001 ? 0.22 : 0.22 + Math.sqrt(Math.max(0.01, d.users)) * 0.09))
  .pointAltitude((d) => (d.kind ? 0.012 : 0.006 + Math.min(0.12, d.users * 0.0025)))
  .pointColor((d) => (d.kind ? KIND_COLOR[d.kind] : cityColor(d)))
  .pointLabel((d) => (d.kind ? `<div class="globe-tip"><b>${d.name}</b><br><span style="font-family:var(--mono);font-size:11px">${d.ip}</span></div>` : cityTip(d)))
  .onPointClick((d) => { if (d.kind) return; if (state.view === 'walk') { state.learn.cityId = d.id; $('citySel').value = d.id; rebuildJourney(true); } else selectCity(d.id); })
  .pointsTransitionDuration(300)
  .arcStartLat('sLat').arcStartLng('sLng').arcEndLat('eLat').arcEndLng('eLng')
  .arcColor('color').arcStroke('stroke').arcDashLength('dl').arcDashGap('dg').arcDashAnimateTime('time')
  .arcAltitudeAutoScale(0.38).arcsTransitionDuration(0).arcLabel((d) => d.label || '')
  .ringLat('lat').ringLng('lng')
  .ringColor((d) => (t) => d.color.replace('ALPHA', (1 - t).toFixed(2)))
  .ringMaxRadius((d) => d.r).ringPropagationSpeed(2.2).ringRepeatPeriod(1300)
  .htmlLat('lat').htmlLng('lng').htmlAltitude((d) => (d.kind ? 0.02 : 0.012))
  .htmlElement((d) => (d.kind ? placeElement(d) : siteElement(d)))
  .onGlobeClick(({ lat, lng }) => onGlobeClick(lat, lng));
globe.controls().autoRotate = false;
globe.pointOfView({ lat: 22, lng: 10, altitude: 2.4 }, 0);
export function sizeGlobe() { const r = globeEl.getBoundingClientRect(); globe.width(r.width).height(r.height); }
window.addEventListener('resize', sizeGlobe);
sizeGlobe();


export function latColor(ms) {
  const t = sc().target.ms;
  if (!Number.isFinite(ms)) return '#a77bff';
  if (ms <= t) return '#3ddc84';
  if (ms <= t * 1.5) return '#ffb020';
  return '#ff5a5f';
}
export function cityColor(c) {
  const pc = S.lastEval && S.lastEval.sim.perCity[c.id];
  if (c.users <= 0.001) return '#59627a';
  if (!pc || !D().nodes.length) return '#cfd8ea';
  return latColor(pc.ms);
}
export function cityTip(c) {
  const pc = S.lastEval && S.lastEval.sim.perCity[c.id];
  if (c.sanctioned) return `<div class="globe-tip"><b>${c.name}</b> · ⛔ sanctioned<br><span style="color:#8b9bb8">Global clouds and services can’t operate here</span></div>`;
  if (c.users <= 0.001) return `<div class="globe-tip"><b>${c.name}</b> · no users in this scenario${c.cn ? '<br><span style="color:#8b9bb8">Mainland China needs a local licence (see Free play)</span>' : ''}</div>`;
  return `<div class="globe-tip"><b>${c.name}</b>${c.cn ? ' 🇨🇳' : ''} · ${c.users.toFixed(1)}M users<br>${sc().metric}: <b style="color:${latColor(pc ? pc.ms : Infinity)}">${pc ? N.fmtMs(pc.ms) : '–'}</b><br><span style="color:#8b9bb8">Click for traffic, latency & network details</span></div>`;
}
export function centroidPOV(points) {
  let x = 0, y = 0, z = 0;
  for (const p of points) { const la = p.lat * Math.PI / 180, lo = p.lng * Math.PI / 180; x += Math.cos(la) * Math.cos(lo); y += Math.cos(la) * Math.sin(lo); z += Math.sin(la); }
  const lat = Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI, lng = Math.atan2(y, x) * 180 / Math.PI;
  let maxD = 0;
  for (const p of points) maxD = Math.max(maxD, N.distKm({ lat, lng }, p));
  return { lat, lng, altitude: Math.max(0.55, Math.min(2.6, 0.45 + maxD / 3200)) };
}


export function siteElement(s) {
  const el = document.createElement('div');
  const node = D().nodes.find((n) => n.site === s.id);
  el.className = 'site-el';
  let label = s.name;
  if (node) {
    el.classList.add(node.type);
    if (node.down) { el.classList.add('down'); label += ' · DOWN'; }
    else if (node.type === 'region') {
      label += ` ${node.count}×${node.size}`;
      const rs = S.lastEval && S.lastEval.sim.regionStats.find((r) => r.node === node);
      if (rs) { if (rs.util > 0.85) el.classList.add('hot'); label += ` <em>${Math.round(rs.util * 100)}%</em>`; }
    }
    if (state.moving === node || state.selected === node) el.classList.add('sel');
  }
  el.innerHTML = `<div class="mk"></div><div class="nm">${label}</div>`;
  if (s.stype === 'pop') el.classList.add('pop');
  if (s.cn) el.classList.add('cnsite');
  el.title = `${s.name}${s.cn ? ' (mainland China)' : ''}: ${node ? node.type : s.stype === 'pop' ? 'CDN point of presence (edge only)' : s.stype === 'colo' ? 'colocation' : 'cloud region'}${s.prov ? '\n' + s.prov : ''}`;
  el.addEventListener('click', (e) => { e.stopPropagation(); onSite(s.id); });
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  return el;
}

export function placeElement(d) {
  const el = document.createElement('div');
  el.className = 'place-el' + (d._on ? ' on' : ' dim');
  el.style.transform = `translate(-50%, calc(-135% - ${d._stack * 24}px))`;
  el.textContent = d.name;
  return el;
}
