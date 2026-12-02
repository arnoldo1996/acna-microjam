// ── boot ──────────────────────────────────────────────────────
import { makeDefaultProject } from './project.js';
import { Engine } from './engine.js';
import { UI } from './ui.js';

const project = makeDefaultProject();
const engine = new Engine(project);
const ui = new UI(project, engine);

// handy for tinkering in the console
window.ACNA = { project, engine, ui };

// Resume the audio context on any first gesture (browsers require it).
const resume = () => {
  if (engine.ctx && engine.ctx.state === 'suspended') engine.ctx.resume();
};
window.addEventListener('pointerdown', resume, { once: false });
window.addEventListener('keydown', resume, { once: false });

// Installable app shell (works offline after the first load).
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Brand System V1 environments: Dark (default), Light and Technical.
const themeButton = document.getElementById('theme');
const themes = ['dark', 'light', 'technical'];
let themeIndex = Math.max(0, themes.indexOf(localStorage.getItem('acna-theme') || 'dark'));

function applyTheme() {
  const mode = themes[themeIndex];
  document.documentElement.dataset.theme = mode;
  if (themeButton) themeButton.textContent = mode.toUpperCase();
  localStorage.setItem('acna-theme', mode);
}

if (themeButton) {
  themeButton.addEventListener('click', () => {
    themeIndex = (themeIndex + 1) % themes.length;
    applyTheme();
  });
}

applyTheme();
