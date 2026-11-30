// Entry point: wires the modules together and starts the app.
import './styles.css';
import { initTooltips } from './ui/tooltip.js';
import { initWalkControls, goStep } from './ui/walkthrough.js';
import { setMode, setView } from './ui/modes.js';
import { selectCity, renderCard } from './ui/cards/city.js';
import { state, designs } from './ui/state.js';
import { initWelcome, startAuth } from './auth/welcome.js';

initTooltips();
initWalkControls();
setMode('challenge'); // the globe renders behind the welcome screen

initWelcome({ onEnter: () => setMode(state.mode) });
startAuth(); // already logged in? an emailed link? otherwise the welcome screen

// Small hook for automated browser tests (dev builds only).
if (import.meta.env.DEV) {
  window.NetSimUI = { setMode, setView, selectCity, goStep, state, designs, tab: (t) => { state.cityTab = t; renderCard(); } };
}
