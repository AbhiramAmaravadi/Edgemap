// The ⓘ tooltip: tip('rtt') returns the icon's HTML; one floating popup serves the whole page
// (hover, keyboard focus, or tap on touch screens).
import { GLOSSARY } from './glossary.js';

export const tip = (k) => (GLOSSARY[k] ? `<span class="i" tabindex="0" data-tip="${k}" aria-label="What is ${GLOSSARY[k][0]}?">i</span>` : '');

export function initTooltips() {
  // One floating tooltip for the whole page.
  const pop = document.createElement('div');
  pop.id = 'tipPop';
  document.body.appendChild(pop);
  let current = null;
  function show(el) {
    const g = GLOSSARY[el.dataset.tip]; if (!g) return;
    if (!pop.isConnected) document.body.appendChild(pop);
    current = el;
    pop.innerHTML = `<b>${g[0]}</b>${g[1]}`;
    pop.classList.add('show');
    const r = el.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
    let x = r.left + r.width / 2 - pw / 2;
    x = Math.max(8, Math.min(window.innerWidth - pw - 8, x));
    let y = r.bottom + 8;
    if (y + ph > window.innerHeight - 8) y = r.top - ph - 8;
    pop.style.left = x + 'px'; pop.style.top = Math.max(8, y) + 'px';
  }
  function hide() { current = null; pop.classList.remove('show'); }
  document.addEventListener('mouseover', (e) => { const el = e.target.closest && e.target.closest('.i[data-tip]'); if (el) show(el); });
  document.addEventListener('mouseout', (e) => { const el = e.target.closest && e.target.closest('.i[data-tip]'); if (el && !el.contains(e.relatedTarget)) hide(); });
  document.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches('.i[data-tip]')) show(e.target); });
  document.addEventListener('focusout', (e) => { if (e.target.matches && e.target.matches('.i[data-tip]')) hide(); });
  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('.i[data-tip]');
    if (el) { e.stopPropagation(); e.preventDefault(); current === el && pop.classList.contains('show') ? hide() : show(el); }
    else hide();
  }, true);
  document.addEventListener('scroll', hide, true);
}
