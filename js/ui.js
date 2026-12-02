// â”€â”€ interface: grid, inspector, FX rack, scope, playhead â”€â”€â”€â”€â”€â”€â”€â”€â”€
import { SCALES, ROOTS, ALGORITHMS, mutateSteps, isProcessAlgorithm, evolveProcessLane } from './music.js';
import {
  SOUNDS, regenerateLane, regenerateAll,
  serializeProject, hydrateProject, SCENE_LETTERS, MELODIC_SOUNDS, soundLabel
} from './project.js';
import { randomSeed } from './rng.js';
import { BUILTIN_TEXTURES } from './granular.js';
import { renderProject, encodeWav } from './render.js';
import { MOD_SOURCES, MOD_DESTS, MOD_SHAPES, MOD_LFO_RATES } from './mod.js';

const $ = (id) => document.getElementById(id);

const pct = (v) => Math.round(v * 100) + '%';
const hz = (v) => (v >= 1000 ? (v / 1000).toFixed(1) + 'k' : Math.round(v));
const sec = (v) => (v < 0.1 ? v.toFixed(3) : v.toFixed(2)) + 's';
const panTxt = (v) => (Math.abs(v) < 0.02 ? 'C' : (v < 0 ? 'L' : 'R') + Math.round(Math.abs(v) * 100));

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export class UI {
  constructor(project, engine) {
    this.project = project;
    this.engine = engine;
    this.selected = 0;
    this.stepEls = [];
    this.lastPos = [];
    this.recording = false;
    this._sceneVersion = -1;
    this.scenePadsEl = null;
    this.inspTab = 'lane';
    this._logVersion = -1;
    this._songVersion = -1;
    this._suppressSceneClick = false;
    this._sceneDrag = null;
    this._laneSampleTarget = null;

    this.lanesEl = $('lanes');
    this.rulerEl = $('ruler');
    this.inspectorEl = $('inspector');
    this.scopeEl = $('scope');
    this.scopeCtx = this.scopeEl.getContext('2d');
    this.playBtn = $('play');

    this.vizCanvas = $('viz');
    this.vizCtx = this.vizCanvas ? this.vizCanvas.getContext('2d') : null;
    this.specCanvas = document.createElement('canvas');
    this.specCtx = this.specCanvas.getContext('2d');
    this.specTmp = document.createElement('canvas');
    this.specTmpCtx = this.specTmp.getContext('2d');
    this.particles = [];
    this.waveCache = {};
    this.sourceViewRef = null;
    this.engine.onGrain = (info) => this.spawnGrains(info);

    this.initTransport();
    this.initToolbar();
    this.initScenesBar();
    this.initDrop();
    this.renderRuler();
    this.renderLanes();
    this.renderInspector();
    this.renderFX();
    this.startRaf();
  }

  // â”€â”€ scenes / arrangement bar â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  initScenesBar() {
    const bar = $('sceneBar');
    bar.innerHTML = '';

    this.scenePadsEl = el('div', 'scene-pads');
    this.scenePadsEl.style.display = 'flex';
    this.scenePadsEl.style.gap = '5px';
    bar.appendChild(this.scenePadsEl);
    this.refreshScenePads();

    bar.appendChild(el('div', 'scene-sep'));

    const chain = el('button', 'btn btn-mini' + (this.project.chain ? ' on' : ''), 'CHAIN');
    chain.title = 'Advance scenes automatically';
    chain.addEventListener('click', () => {
      this.project.chain = !this.project.chain;
      chain.classList.toggle('on', this.project.chain);
    });
    bar.appendChild(chain);

    const songBtn = el('button', 'btn btn-mini' + (this.project.songMode ? ' on' : ''), 'SONG');
    songBtn.title = 'Follow the song section list';
    songBtn.addEventListener('click', () => {
      this.engine.setSongMode(!this.project.songMode);
      songBtn.classList.toggle('on', this.project.songMode);
    });
    this.sceneSongBtn = songBtn;
    bar.appendChild(songBtn);

    const barsWrap = el('div', 'scene-ctl');
    barsWrap.appendChild(el('label', null, 'BARS'));
    const barsSel = el('select');
    [4, 8, 16, 32].forEach(b => {
      const o = el('option', null, String(b));
      o.value = b;
      barsSel.appendChild(o);
    });
    barsSel.value = this.project.sceneBars || 8;
    barsSel.addEventListener('change', () => { this.project.sceneBars = +barsSel.value; });
    barsWrap.appendChild(barsSel);
    bar.appendChild(barsWrap);

    bar.appendChild(el('div', 'scene-spacer'));

    const exportWrap = el('div', 'export-wrap');
    const exportBars = el('select');
    [8, 16, 32, 64].forEach(b => {
      const o = el('option', null, b + ' BARS');
      o.value = b;
      exportBars.appendChild(o);
    });
    exportBars.value = 32;
    const exp = el('button', 'btn btn-mini', 'RENDER WAV');
    exp.title = 'Render the arrangement offline to a .wav file';
    exp.addEventListener('click', () => this.exportWav(+exportBars.value, exp));
    exportWrap.appendChild(exportBars);
    exportWrap.appendChild(exp);
    bar.appendChild(exportWrap);
  }

  refreshScenePads() {
    if (!this.scenePadsEl) return;
    const host = this.scenePadsEl;
    host.innerHTML = '';
    const order = this.project.chainOrder || [];
    for (let i = 0; i < this.project.scenes.length; i++) {
      const scene = this.project.scenes[i];
      const pos = order.indexOf(i);
      const pad = el('button', 'scene-pad');
      pad.dataset.i = i;
      pad.classList.toggle('has', !!scene);
      pad.classList.toggle('empty', !scene);
      pad.classList.toggle('chain-off', !!scene && scene.chainOn === false);
      if (scene) pad.draggable = true;
      pad.appendChild(el('span', 'ltr', SCENE_LETTERS[i]));
      pad.appendChild(el('span', 'nm', scene && pos >= 0 ? String(pos + 1) : 'Â·'));
      pad.title = scene
        ? `${scene.name} â€” click to recall, alt/right-click to store, dot toggles chaining, drag to reorder`
        : 'Empty â€” click to store the current state';
      if (scene) {
        const chainDot = el('span', 'scene-chain-dot' + (scene.chainOn === false ? ' off' : ''));
        chainDot.title = scene.chainOn === false ? 'Enable in chain' : 'Disable in chain';
        chainDot.addEventListener('click', (e) => {
          e.stopPropagation();
          scene.chainOn = scene.chainOn === false;
          this.refreshScenePads();
        });
        pad.appendChild(chainDot);
      }
      pad.addEventListener('click', (e) => {
        if (this._suppressSceneClick) return;
        if (e.altKey || e.shiftKey || !this.project.scenes[i]) {
          this.engine.storeScene(i);
        } else {
          this.engine.recallScene(i);
        }
        this.refreshScenePads();
      });
      pad.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.engine.storeScene(i);
        this.refreshScenePads();
      });
      pad.addEventListener('dragstart', (e) => {
        if (!this.project.scenes[i]) return;
        this._sceneDrag = i;
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', String(i)); } catch { /* */ }
      });
      pad.addEventListener('dragover', (e) => {
        if (this._sceneDrag == null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      });
      pad.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = this._sceneDrag;
        const to = i;
        this._sceneDrag = null;
        if (from == null || from === to) return;
        const chain = (this.project.chainOrder || []).slice();
        const fromPos = chain.indexOf(from);
        const toPos = chain.indexOf(to);
        if (fromPos < 0 || toPos < 0) return;
        chain.splice(fromPos, 1);
        chain.splice(chain.indexOf(to), 0, from);
        this.project.chainOrder = chain;
        this._suppressSceneClick = true;
        window.setTimeout(() => { this._suppressSceneClick = false; }, 220);
        this.engine.logEvent(`chain order Â· ${chain.map(n => SCENE_LETTERS[n]).join(' ')}`);
        this.refreshScenePads();
      });
      pad.addEventListener('dragend', () => { this._sceneDrag = null; });
      host.appendChild(pad);
    }
    this._sceneVersion = this.engine.sceneVersion;
  }

  syncScenes() {
    if (this.sceneSongBtn) this.sceneSongBtn.classList.toggle('on', !!this.project.songMode);
    if (this.inspTab === 'log' && this.engine.logVersion !== this._logVersion) {
      this.renderInspector();
    }
    if (this.inspTab === 'song' && this.engine.songVersion !== this._songVersion) {
      this._songVersion = this.engine.songVersion;
      this.renderInspector();
    }
    if (this.engine.sceneVersion !== this._sceneVersion) {
      this.refreshScenePads();
      this.renderInspector();
    }
    const pads = this.scenePadsEl ? this.scenePadsEl.querySelectorAll('.scene-pad') : [];
    pads.forEach((pad, i) => {
      pad.classList.toggle('active', i === this.project.scene);
      pad.classList.toggle('pending', this.engine.pendingScene === i);
    });
  }

  async exportWav(bars, btn) {
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'RENDERING';
    try {
      await this.engine.ensure();
      this.applyFxState();
      const buffer = await renderProject(this.project, {
        bars,
        textures: this.engine.granular.textures,
        activeTextureId: this.engine.granular.activeId,
        grainParams: this.engine.grainParams,
        delayDivision: this.engine.delayDivision,
        macros: { ...this.engine.macroTarget },
        fxParams: this.engine.fx ? { ...this.engine.fx.params } : {},
        sampleRate: this.engine.ctx.sampleRate
      });
      download(encodeWav(buffer), `${this.project.seed || 'microjam'}-render.wav`);
    } catch (err) {
      console.error(err);
      alert('Render failed: ' + (err && err.message ? err.message : err));
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  }

  // â”€â”€ transport / top bar â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  initTransport() {
    const p = this.project;

    const rootSel = $('root');
    ROOTS.forEach((r, i) => {
      const o = el('option', null, r);
      o.value = i;
      rootSel.appendChild(o);
    });
    rootSel.value = ((p.rootMidi - 36) % 12 + 12) % 12;

    const scaleSel = $('scale');
    Object.keys(SCALES).forEach(k => {
      const o = el('option', null, k.toUpperCase());
      o.value = k;
      scaleSel.appendChild(o);
    });
    scaleSel.value = p.scale;

    rootSel.addEventListener('change', () => {
      const i = +rootSel.value;
      this.project.rootMidi = 36 + i;
      this.project.rootName = ROOTS[i];
    });

    scaleSel.addEventListener('change', () => {
      this.project.scale = scaleSel.value;
      regenerateAll(this.project);
      this.renderLanes();
      this.renderInspector();
    });

    $('bpm').value = p.bpm;
    $('bpm').addEventListener('change', (e) => {
      const bpm = Math.max(50, Math.min(180, +e.target.value || 118));
      e.target.value = bpm;
      this.engine.setBpm(bpm);
    });

    const swing = $('swing');
    swing.value = p.swing;
    $('swingOut').textContent = p.swing + '%';
    swing.addEventListener('input', () => {
      $('swingOut').textContent = swing.value + '%';
      this.engine.setSwing(+swing.value);
    });

    const master = $('master');
    master.value = Math.round(p.master * 100);
    $('masterOut').textContent = master.value;
    master.addEventListener('input', () => {
      $('masterOut').textContent = master.value;
      this.engine.setMaster(+master.value / 100);
    });

    this.playBtn.addEventListener('click', () => this.togglePlay());

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        e.preventDefault();
        this.togglePlay();
      }
    });
  }

  async togglePlay() {
    await this.engine.toggle();
    if (this.engine.playing) this.applyFxState();
  }

  // â”€â”€ toolbar â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  initToolbar() {
    $('seed').value = this.project.seed;

    $('evolve').addEventListener('click', () => {
      this.project.epoch = (this.project.epoch || 0) + 1;
      regenerateAll(this.project);
      this.engine.logEvent('evolved all lanes');
      this.renderLanes();
      this.renderInspector();
    });

    $('mutateAll').addEventListener('click', () => {
      for (const lane of this.project.lanes) {
        mutateSteps(lane.steps, lane.length, Math.max(0.06, lane.mutation), Math.random);
      }
      this.engine.logEvent('mutated all lanes');
      this.renderLanes();
      this.renderInspector();
    });

    $('randomize').addEventListener('click', () => {
      const seed = randomSeed();
      this.project.seed = seed;
      this.project.epoch = 0;
      $('seed').value = seed;
      for (const lane of this.project.lanes) {
        lane.algorithm = ALGORITHMS[Math.floor(Math.random() * ALGORITHMS.length)];
        lane.density = 0.08 + Math.random() * 0.45;
      }
      regenerateAll(this.project);
      this.engine.logEvent('randomized Â· ' + seed);
      this.renderLanes();
      this.renderInspector();
    });

    $('reseed').addEventListener('click', () => {
      const seed = randomSeed();
      this.project.seed = seed;
      this.project.epoch = 0;
      $('seed').value = seed;
      regenerateAll(this.project);
      this.engine.logEvent('seed Â· ' + seed);
      this.renderLanes();
      this.renderInspector();
    });

    const seedInput = $('seed');
    const applySeed = () => {
      this.project.seed = seedInput.value.trim().toUpperCase() || 'SUBMERGE';
      this.project.epoch = 0;
      seedInput.value = this.project.seed;
      regenerateAll(this.project);
      this.engine.logEvent('seed Â· ' + this.project.seed);
      this.renderLanes();
      this.renderInspector();
    };
    seedInput.addEventListener('change', applySeed);
    seedInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') applySeed(); });

    $('save').addEventListener('click', () => {
      const json = serializeProject(this.project);
      download(new Blob([json], { type: 'application/json' }), `${this.project.seed || 'acna'}-microjam.json`);
    });

    $('load').addEventListener('click', () => $('loadFile').click());
    $('loadFile').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        this.loadProject(hydrateProject(data));
      } catch (err) {
        console.error(err);
        alert('Could not read that project file.');
      }
      e.target.value = '';
    });

    $('rec').addEventListener('click', () => this.toggleRecord());

    $('importSample').addEventListener('click', () => {
      const lane = this.project.lanes[this.selected];
      if (!lane) return;
      if (lane.sound !== 'grain' && lane.sound !== 'clip') {
        lane.sound = 'clip';
        lane.name = soundLabel('clip');
        this.engine.rebuild();
        this.renderLanes();
        this.renderInspector();
      }
      this.importSampleToLane(lane);
    });

    const autoBtn = $('auto');
    autoBtn.classList.toggle('on', !!this.project.auto);
    autoBtn.addEventListener('click', () => {
      this.project.auto = !this.project.auto;
      autoBtn.classList.toggle('on', this.project.auto);
    });
  }

  async toggleRecord() {
    const btn = $('rec');
    if (!this.recording) {
      await this.engine.ensure();
      if (this.engine.startRecording()) {
        this.recording = true;
        btn.classList.add('on');
        btn.textContent = 'STOP';
      }
    } else {
      const blob = await this.engine.stopRecording();
      this.recording = false;
      btn.classList.remove('on');
      btn.textContent = 'REC';
      if (blob) download(blob, `${this.project.seed || 'acna'}-take.webm`);
    }
  }

  loadProject(project) {
    this.project = project;
    this.engine.project = project;
    this.engine.mod.project = project;
    this.selected = 0;
    this.engine.rebuild();

    $('bpm').value = project.bpm;
    $('swing').value = project.swing;
    $('swingOut').textContent = project.swing + '%';
    $('master').value = Math.round(project.master * 100);
    $('masterOut').textContent = Math.round(project.master * 100);
    $('seed').value = project.seed;
    $('root').value = ((project.rootMidi - 36) % 12 + 12) % 12;
    $('scale').value = project.scale;

    const autoBtn = $('auto');
    if (autoBtn) autoBtn.classList.toggle('on', !!project.auto);

    this.initScenesBar();
    this.renderLanes();
    this.renderInspector();
    this.engine.logEvent('project loaded');
  }

  // â”€â”€ ruler â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  renderRuler() {
    this.rulerEl.innerHTML = '';
    for (let i = 0; i < 64; i++) {
      const t = el('div', 'tick' + (i % 4 === 0 ? ' beat' : ''), i % 4 === 0 ? String(i + 1) : '');
      this.rulerEl.appendChild(t);
    }
  }

  // â”€â”€ lane grid â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  renderLanes() {
    this.lanesEl.innerHTML = '';
    this.stepEls = [];
    this.lastPos = [];

    this.project.lanes.forEach((lane, i) => {
      const row = el('div', 'lane' + (i === this.selected ? ' selected' : '') + (lane.mute ? ' muted' : ''));
      row.style.setProperty('--lane-color', lane.color);
      row.dataset.id = lane.id;

      // controls
      const ctl = el('div', 'lane-ctl');
      ctl.appendChild(el('span', 'idx', String(i + 1).padStart(2, '0')));

      const nameBtn = el('button', 'name');
      const swatch = el('span', 'swatch');
      swatch.style.background = lane.color;
      swatch.style.color = lane.color;
      nameBtn.appendChild(swatch);
      nameBtn.appendChild(document.createTextNode(soundLabel(lane.sound)));
      nameBtn.addEventListener('click', () => this.selectLane(i));
      ctl.appendChild(nameBtn);

      const mute = el('button', 'ms' + (lane.mute ? ' on' : ''), 'M');
      mute.title = 'Mute';
      mute.addEventListener('click', () => {
        lane.mute = !lane.mute;
        this.engine.applyMix();
        this.renderLanes();
        this.renderInspector();
      });
      const solo = el('button', 'ms solo' + (lane.solo ? ' on' : ''), 'S');
      solo.title = 'Solo';
      solo.addEventListener('click', () => {
        lane.solo = !lane.solo;
        this.engine.applyMix();
        this.renderLanes();
        this.renderInspector();
      });
      ctl.appendChild(mute);
      ctl.appendChild(solo);
      row.appendChild(ctl);

      // steps
      const steps = el('div', 'lane-steps');
      steps.style.gridTemplateColumns = 'repeat(64, 1fr)';
      const cells = [];
      for (let s = 0; s < lane.length; s++) {
        const on = lane.steps[s] > 0;
        const beat = s % 4 === 0;
        const ghost = on && lane.steps[s] < 0.45;
        const cell = el('button', 'step' + (beat ? ' beat' : '') + (on ? ' on' : '') + (ghost ? ' ghost' : ''));
        cell.dataset.i = s;
        cell.title = `step ${s + 1}`;
        steps.appendChild(cell);
        cells.push(cell);
      }
      this.bindSteps(steps, lane, i);
      row.appendChild(steps);
      this.stepEls[i] = cells;
      this.lastPos[i] = -1;

      // meta
      const meta = el('div', 'lane-meta');
      const lenBtn = el('button', 'len', String(lane.length));
      lenBtn.title = 'Loop length (click to cycle, right-click to reverse)';
      lenBtn.addEventListener('click', () => this.cycleLength(lane, i, 1));
      lenBtn.addEventListener('contextmenu', (e) => { e.preventDefault(); this.cycleLength(lane, i, -1); });
      meta.appendChild(lenBtn);

      const dens = el('input', 'mini');
      dens.type = 'range';
      dens.min = 0;
      dens.max = 100;
      dens.value = Math.round(lane.density * 100);
      dens.title = 'Density';
      dens.addEventListener('change', () => {
        lane.density = +dens.value / 100;
        regenerateLane(lane, this.project);
        this.renderLanes();
        this.renderInspector();
      });
      meta.appendChild(dens);

      meta.appendChild(el('span', 'algo', lane.algorithm.slice(0, 4)));
      row.appendChild(meta);

      this.lanesEl.appendChild(row);
    });
  }

  bindSteps(container, lane, index) {
    let painting = false;
    let mode = 'paint';

    const apply = (cell) => {
      if (!cell) return;
      const i = +cell.dataset.i;
      if (!(i >= 0) || i >= lane.length) return;
      if (mode === 'paint') lane.steps[i] = 0.55 + Math.random() * 0.45;
      else lane.steps[i] = 0;
      cell.classList.toggle('on', lane.steps[i] > 0);
      cell.classList.toggle('ghost', lane.steps[i] > 0 && lane.steps[i] < 0.45);
    };

    container.addEventListener('pointerdown', (e) => {
      const cell = e.target.closest('.step');
      if (!cell) return;
      e.preventDefault();
      if (index !== this.selected) this.selectLane(index, false);
      painting = true;
      mode = (e.button === 2 || cell.classList.contains('on')) ? 'erase' : 'paint';
      apply(cell);
      container.setPointerCapture(e.pointerId);
    });

    container.addEventListener('pointermove', (e) => {
      if (!painting) return;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const cell = under && under.closest('.step');
      if (cell && container.contains(cell)) apply(cell);
    });

    const end = () => { painting = false; };
    container.addEventListener('pointerup', end);
    container.addEventListener('pointercancel', end);

    container.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  cycleLength(lane, index, dir) {
    const choices = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
    let pos = choices.indexOf(lane.length);
    if (pos < 0) pos = choices.indexOf(16);
    pos = (pos + dir + choices.length) % choices.length;
    lane.length = choices[pos];
    regenerateLane(lane, this.project);
    this.renderLanes();
    this.renderInspector();
  }

  selectLane(index, reRender = true) {
    this.selected = index;
    if (reRender) {
      this.renderLanes();
    } else {
      this.lanesEl.querySelectorAll('.lane').forEach((row, i) => {
        row.classList.toggle('selected', i === index);
      });
    }
    this.renderInspector();
  }

  // â”€â”€ inspector â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  renderInspector() {
    const host = this.inspectorEl;
    host.innerHTML = '';
    this.sourceViewRef = null;

    const tabs = el('div', 'insp-tabs');
    const laneTab = el('div', 'insp-tab' + (this.inspTab === 'lane' ? ' on' : ''), 'LANE');
    laneTab.setAttribute('role', 'button');
    laneTab.tabIndex = 0;
    laneTab.addEventListener('click', () => { this.inspTab = 'lane'; this.renderInspector(); });
    const modTab = el('div', 'insp-tab' + (this.inspTab === 'mod' ? ' on' : ''), 'MOD');
    modTab.setAttribute('role', 'button');
    modTab.tabIndex = 0;
    modTab.addEventListener('click', () => { this.inspTab = 'mod'; this.renderInspector(); });
    const songTab = el('div', 'insp-tab' + (this.inspTab === 'song' ? ' on' : ''), 'SONG');
    songTab.setAttribute('role', 'button');
    songTab.tabIndex = 0;
    songTab.addEventListener('click', () => { this.inspTab = 'song'; this.renderInspector(); });
    const logTab = el('div', 'insp-tab' + (this.inspTab === 'log' ? ' on' : ''), 'LOG');
    logTab.setAttribute('role', 'button');
    logTab.tabIndex = 0;
    logTab.addEventListener('click', () => { this.inspTab = 'log'; this.renderInspector(); });
    tabs.appendChild(laneTab);
    tabs.appendChild(songTab);
    tabs.appendChild(modTab);
    tabs.appendChild(logTab);
    host.appendChild(tabs);

    if (this.inspTab === 'mod') {
      this.renderModInspector(host);
      return;
    }
    if (this.inspTab === 'song') {
      this.renderSongInspector(host);
      return;
    }
    if (this.inspTab === 'log') {
      this.renderLogInspector(host);
      return;
    }

    const lane = this.project.lanes[this.selected];
    if (!lane) return;

    const head = el('div', 'insp-head');
    const sw = el('span', 'swatch');
    sw.style.background = lane.color;
    sw.style.color = lane.color;
    head.appendChild(sw);
    head.appendChild(el('h2', null, soundLabel(lane.sound)));
    const testBtn = el('button', 'insp-test', 'TEST');
    testBtn.title = 'Audition this lane';
    testBtn.addEventListener('click', () => { this.engine.testLane(lane); });
    head.appendChild(testBtn);
    head.appendChild(el('span', 'sub', 'LANE ' + String(this.selected + 1).padStart(2, '0')));
    host.appendChild(head);

    // VOICE
    const voice = this.section(host, 'VOICE');

    const soundRow = el('div', 'ctl');
    soundRow.appendChild(el('label', null, 'SOUND'));
    const soundSel = el('select');
    SOUNDS.forEach(s => {
      const o = el('option', null, soundLabel(s));
      o.value = s;
      soundSel.appendChild(o);
    });
    soundSel.value = lane.sound;
    soundSel.addEventListener('change', () => {
      lane.sound = soundSel.value;
      lane.name = soundLabel(lane.sound);
      this.engine.rebuild();
      this.renderLanes();
      this.renderInspector();
    });
    soundRow.appendChild(soundSel);
    soundRow.appendChild(el('output', null, ''));
    voice.appendChild(soundRow);

    voice.appendChild(this.rangeRow('OCTAVE', lane.octave, -3, 3, 1, (v) => (v > 0 ? '+' : '') + v,
      (v) => { lane.octave = v; }));

    voice.appendChild(this.rangeRow('TUNE', lane.tune, -12, 12, 1, (v) => (v > 0 ? '+' : '') + v,
      (v) => { lane.tune = v; }));

    voice.appendChild(this.rangeRow('GAIN', lane.gain, 0, 1, 0.01, pct,
      (v) => { lane.gain = v; }));

    // MIX
    const mix = this.section(host, 'MIX');
    mix.appendChild(this.rangeRow('PAN', lane.pan, -1, 1, 0.01, panTxt,
      (v) => { lane.pan = v; this.engine.applyMix(); }));

    mix.appendChild(this.rangeRow('DELAY SEND', lane.sendA, 0, 1, 0.01, pct,
      (v) => { lane.sendA = v; this.engine.applyMix(); }));

    mix.appendChild(this.rangeRow('VERB SEND', lane.sendB, 0, 1, 0.01, pct,
      (v) => { lane.sendB = v; this.engine.applyMix(); }));

    mix.appendChild(this.rangeRow('GRAIN SEND', lane.sendC ?? 0, 0, 1, 0.01, pct,
      (v) => { lane.sendC = v; this.engine.applyMix(); }));

    // PATTERN
    const pat = this.section(host, 'PATTERN');
    const seg = el('div', 'seg');
    ALGORITHMS.forEach(a => {
      const b = el('button', a === lane.algorithm ? 'on' : '', a.slice(0, 4).toUpperCase());
      b.title = a;
      b.addEventListener('click', () => {
        lane.algorithm = a;
        regenerateLane(lane, this.project);
        this.renderLanes();
        this.renderInspector();
      });
      seg.appendChild(b);
    });
    pat.appendChild(seg);

    if (isProcessAlgorithm(lane.algorithm)) {
      if (lane.algorithm === 'turing') {
        pat.appendChild(this.rangeRow('FLIP', lane.flip ?? 0.12, 0, 1, 0.01, pct,
          (v) => { lane.flip = v; }));
      } else if (lane.algorithm === 'ca') {
        pat.appendChild(this.rangeRow('RULE', lane.rule ?? 30, 0, 255, 1, (v) => String(v),
          (v) => { lane.rule = v; }));
      } else if (lane.algorithm === 'poisson') {
        pat.appendChild(this.rangeRow('REFRACT', lane.refract ?? 2, 1, 16, 1, (v) => v + ' st',
          (v) => { lane.refract = v; }));
      }
    }

    pat.appendChild(this.rangeRow('LENGTH', lane.length, 1, 64, 1, (v) => String(v),
      (v) => { lane.length = v; regenerateLane(lane, this.project); this.renderLanes(); }));

    const clockName = (v) => (v === 1 ? '16TH' : v === 2 ? '8TH' : v === 3 ? '8T'
      : v === 4 ? '1/4' : v === 6 ? '1/4T' : v === 8 ? '1/2' : v + '/16');
    pat.appendChild(this.rangeRow('CLOCK', lane.clock ?? 1, 1, 8, 1, clockName,
      (v) => { lane.clock = v; }));

    pat.appendChild(this.rangeRow('PHASE', lane.phase ?? 0, 0, 63, 1, (v) => String(v),
      (v) => { lane.phase = v; }));

    pat.appendChild(this.rangeRow('DENSITY', lane.density, 0, 1, 0.01, pct,
      (v) => { lane.density = v; },
      () => { regenerateLane(lane, this.project); this.renderLanes(); }));

    pat.appendChild(this.rangeRow('MUTATION', lane.mutation, 0, 1, 0.01, pct,
      (v) => { lane.mutation = v; }));

    pat.appendChild(this.rangeRow('PROBABILITY', lane.prob ?? 1, 0, 1, 0.01, pct,
      (v) => { lane.prob = v; }));

    const ratchetRow = el('div', 'ctl');
    ratchetRow.appendChild(el('label', null, 'RATCHET'));
    const ratchetSeg = el('div', 'seg');
    ratchetSeg.style.margin = '0';
    ratchetSeg.style.gridColumn = '2 / 4';
    [1, 2, 3, 4].forEach(n => {
      const b = el('button', (lane.ratchet || 1) === n ? 'on' : '', String(n));
      b.title = n === 1 ? 'one hit per step' : `${n} hits per step`;
      b.addEventListener('click', () => {
        lane.ratchet = n;
        this.renderInspector();
      });
      ratchetSeg.appendChild(b);
    });
    ratchetRow.appendChild(ratchetSeg);
    pat.appendChild(ratchetRow);

    pat.appendChild(this.rangeRow('TIMING', lane.timing ?? 0, -40, 40, 1,
      (v) => (v > 0 ? '+' : '') + v + 'ms',
      (v) => { lane.timing = v; }));

    const actions = el('div', 'toolbar-group');
    actions.style.marginTop = '6px';
    const regen = el('button', 'btn btn-primary', 'REGENERATE');
    regen.addEventListener('click', () => {
      regenerateLane(lane, this.project);
      this.renderLanes();
      this.renderInspector();
    });
    const nudge = el('button', 'btn', 'NUDGE');
    nudge.addEventListener('click', () => {
      mutateSteps(lane.steps, lane.length, 0.5, Math.random);
      this.renderLanes();
    });
    actions.appendChild(regen);
    actions.appendChild(nudge);
    if (isProcessAlgorithm(lane.algorithm)) {
      const advance = el('button', 'btn', 'ADVANCE');
      advance.title = 'Evolve this process sequencer by one step';
      advance.addEventListener('click', () => {
        evolveProcessLane(lane, Math.random, SCALES[this.project.scale].length);
        this.renderLanes();
        this.renderInspector();
      });
      actions.appendChild(advance);
    }
    pat.appendChild(actions);

    if (['kick', 'snare', 'hat', 'shaker', 'rim', 'click'].includes(lane.sound)) {
      const drum = this.section(host, 'DRUM EDIT');
      drum.appendChild(this.rangeRow('PITCH', lane.drumPitch ?? 0, -24, 24, 1,
        (v) => (v > 0 ? '+' : '') + v + ' st', (v) => { lane.drumPitch = v; }));
      drum.appendChild(this.rangeRow('DECAY', lane.drumDecay ?? 1, 0.15, 4, 0.01,
        (v) => v.toFixed(2) + 'Ã—', (v) => { lane.drumDecay = v; }));
      drum.appendChild(this.rangeRow('TONE', lane.drumTone ?? 1, 0.2, 3, 0.01,
        (v) => v.toFixed(2) + 'Ã—', (v) => { lane.drumTone = v; }));
      drum.appendChild(this.rangeRow('NOISE', lane.drumNoise ?? 1, 0, 1, 0.01, pct,
        (v) => { lane.drumNoise = v; }));
    }

    if (lane.sound === 'clip') {
      const clip = this.section(host, 'CLIP');
      const texs = this.engine.granular ? this.engine.granular.textures : BUILTIN_TEXTURES;
      const current = texs.find(t => t.id === lane.sampleId);
      const importBtn = el('button', 'btn', 'IMPORT SAMPLE');
      importBtn.style.width = '100%';
      importBtn.style.marginBottom = '8px';
      importBtn.title = 'Load an audio file onto this lane';
      importBtn.addEventListener('click', () => this.importSampleToLane(lane));
      clip.appendChild(importBtn);
      clip.appendChild(el('p', 'empty-note', 'SOURCE: ' + (current ? current.name : 'ACTIVE SAMPLE')));
      this.addSourceView(clip, lane);

      clip.appendChild(this.rangeRow('START', lane.clipStart ?? 0, 0, 1, 0.01, pct,
        (v) => { lane.clipStart = v; }));
      clip.appendChild(this.rangeRow('END', lane.clipEnd ?? 1, 0, 1, 0.01, pct,
        (v) => { lane.clipEnd = v; }));
      clip.appendChild(this.rangeRow('GATE', lane.clipGate ?? 0.6, 0.02, 8, 0.01, sec,
        (v) => { lane.clipGate = v; }));
      clip.appendChild(this.rangeRow('FADE', lane.clipFade ?? 0.03, 0.002, 0.5, 0.001, sec,
        (v) => { lane.clipFade = v; }));
      clip.appendChild(this.toggleRow('LOOP', lane.clipLoop, (v) => { lane.clipLoop = v; }));
      clip.appendChild(this.toggleRow('REVERSE', lane.clipReverse, (v) => { lane.clipReverse = v; }));
    }

    if (lane.sound === 'grain') {
      const grain = this.section(host, 'GRAIN');
      this.addSourceView(grain, lane);
      grain.appendChild(this.rangeRow('POSITION', lane.grainPos ?? 0.5, 0, 1, 0.01, pct,
        (v) => { lane.grainPos = v; }));
      grain.appendChild(this.rangeRow('DENSITY', lane.grainDensity ?? 0.7, 0, 2, 0.01,
        (v) => v.toFixed(2) + 'Ã—', (v) => { lane.grainDensity = v; }));
      grain.appendChild(this.rangeRow('SIZE', lane.grainSize ?? 1, 0.2, 3, 0.01,
        (v) => v.toFixed(2) + 'Ã—', (v) => { lane.grainSize = v; }));
      grain.appendChild(this.rangeRow('SPREAD', lane.grainSpread ?? 1, 0, 3, 0.01,
        (v) => v.toFixed(2) + 'Ã—', (v) => { lane.grainSpread = v; }));
      grain.appendChild(this.rangeRow('SCATTER', lane.grainScatter ?? 1, 0.2, 3, 0.01,
        (v) => v.toFixed(2) + 'Ã—', (v) => { lane.grainScatter = v; }));
      grain.appendChild(this.rangeRow('PITCH', lane.grainPitch ?? 0, -24, 24, 1,
        (v) => (v > 0 ? '+' : '') + v + ' st', (v) => { lane.grainPitch = v; }));
      grain.appendChild(this.rangeRow('REVERSE', lane.grainReverse ?? 0.15, 0, 1, 0.01, pct,
        (v) => { lane.grainReverse = v; }));
      grain.appendChild(this.rangeRow('JITTER', lane.grainJitter ?? 0.08, 0, 0.6, 0.01,
        (v) => v.toFixed(2), (v) => { lane.grainJitter = v; }));
    }

    if (MELODIC_SOUNDS.has(lane.sound) || lane.sound === 'synth') {
      this.voiceEditSection(host, lane);
    }

    const tex = this.section(host, 'GRAIN BANK');
    const granular = this.engine.granular;
    const textures = granular ? granular.textures : BUILTIN_TEXTURES;

    tex.appendChild(el('p', 'empty-note',
      lane.sampleId === 'live'
        ? 'LIVE BUFFER â€” raise GRAIN SEND on any lane to feed this source, then trigger GRAIN.'
        : lane.sound === 'grain'
          ? 'This lane scatters grains from the selected source, or from the live buffer fed by GRAIN SEND.'
          : lane.sound === 'clip'
            ? 'CLIP plays the selected source as a one-shot. OCTAVE and TUNE set its pitch.'
            : 'Assign a source for the GRAIN or CLIP lane.'
    ));

    const sourceRow = el('div', 'ctl');
    sourceRow.appendChild(el('label', null, 'SOURCE'));
    const sourceSel = el('select');
    const activeOpt = el('option', null, 'ACTIVE');
    activeOpt.value = '';
    sourceSel.appendChild(activeOpt);
    if (lane.sound === 'grain') {
      const liveOpt = el('option', null, 'LIVE BUFFER');
      liveOpt.value = 'live';
      sourceSel.appendChild(liveOpt);
    }
    textures.forEach(t => {
      const o = el('option', null, t.name);
      o.value = t.id;
      sourceSel.appendChild(o);
    });
    sourceSel.value = lane.sampleId || '';
    sourceSel.addEventListener('change', () => {
      lane.sampleId = sourceSel.value || null;
    });
    sourceRow.appendChild(sourceSel);
    sourceRow.appendChild(el('output', null, ''));
    tex.appendChild(sourceRow);

    if (lane.sound === 'grain') {
      const liveBtn = el('button', 'btn btn-ghost' + (this.engine.inputStream ? ' on' : ''),
        this.engine.inputStream ? 'LIVE INPUT ON' : 'ENABLE LIVE INPUT');
      liveBtn.style.marginTop = '8px';
      liveBtn.style.width = '100%';
      liveBtn.title = 'Use the microphone / audio interface as the grain source';
      liveBtn.addEventListener('click', async () => {
        if (this.engine.inputStream) {
          this.engine.disableInput();
        } else {
          try {
            await this.engine.enableInput();
          } catch (err) {
            alert('Audio input unavailable: ' + (err && err.message ? err.message : err));
            return;
          }
        }
        this.renderInspector();
      });
      tex.appendChild(liveBtn);
    }

    const loadLane = el('button', 'btn btn-ghost', 'LOAD SAMPLE â†’ LANE');
    loadLane.style.marginTop = '8px';
    loadLane.style.width = '100%';
    loadLane.title = 'Load an audio file and assign it to this lane';
    loadLane.addEventListener('click', () => {
      this._laneSampleTarget = lane;
      $('laneSampleFile').click();
    });
    tex.appendChild(loadLane);

    const list = el('div', 'texture-list');
    const activeId = granular ? granular.activeId : 'tex-metal';
    textures.forEach(t => {
      const item = el('div', 'texture-item' + (t.id === activeId ? ' active' : ''));
      item.appendChild(el('span', null, t.name));
      item.appendChild(el('span', 'drop', t.builtin ? 'BUILT-IN' : 'USER'));
      item.addEventListener('click', async () => {
        await this.engine.ensure();
        this.engine.granular.setActive(t.id);
        this.renderInspector();
      });
      list.appendChild(item);
    });
    tex.appendChild(list);

    const addBtn = el('button', 'btn btn-ghost', '+ LOAD TO BANK');
    addBtn.style.marginTop = '8px';
    addBtn.style.width = '100%';
    addBtn.addEventListener('click', () => $('sampleFile').click());
    tex.appendChild(addBtn);

    const resample = el('button', 'btn', 'RESAMPLE 4 BARS');
    resample.style.marginTop = '6px';
    resample.style.width = '100%';
    resample.title = 'Record 4 bars of the master back into the grain bank';
    resample.addEventListener('click', async () => {
      const label = resample.textContent;
      resample.disabled = true;
      resample.textContent = 'CAPTURINGâ€¦';
      try {
        if (!this.engine.playing) await this.togglePlay();
        await this.engine.resample(4);
        this.renderInspector();
      } catch (err) {
        console.error(err);
        alert('Resample failed: ' + (err && err.message ? err.message : err));
      } finally {
        if (resample.isConnected) {
          resample.disabled = false;
          resample.textContent = label;
        }
      }
    });
    tex.appendChild(resample);
  }

  // â”€â”€ song sections â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  renderSongInspector(host) {
    const song = this.project.song || (this.project.song = []);

    const head = el('div', 'insp-head');
    head.appendChild(el('h2', null, 'SONG'));
    head.appendChild(el('span', 'sub', song.length + ' SECTIONS'));
    host.appendChild(head);

    const follow = el('button', 'btn' + (this.project.songMode ? ' on' : ''),
      this.project.songMode ? 'FOLLOW SONG ON' : 'FOLLOW SONG OFF');
    follow.style.width = '100%';
    follow.addEventListener('click', () => {
      this.engine.setSongMode(!this.project.songMode);
      this.renderInspector();
    });
    host.appendChild(follow);

    const add = el('button', 'btn btn-ghost', '+ SECTION');
    add.style.width = '100%';
    add.style.marginTop = '6px';
    add.addEventListener('click', () => {
      song.push({ scene: this.project.scene, bars: this.project.sceneBars || 8 });
      this.renderInspector();
    });
    host.appendChild(add);

    if (!song.length) {
      host.appendChild(el('p', 'empty-note',
        'No sections yet. Add one; when FOLLOW SONG is on the transport walks this list instead of the chain.'));
      return;
    }

    song.forEach((entry, i) => {
      const current = this.engine.songMode && this.engine.songStarted && this.engine.songIndex === i;
      const row = el('div', 'song-row' + (current ? ' current' : ''));
      row.appendChild(el('span', 'song-num', String(i + 1)));

      const sceneSel = el('select');
      SCENE_LETTERS.forEach((letter, n) => {
        const o = el('option', null, letter + (this.project.scenes[n] ? '' : ' Â·'));
        o.value = n;
        sceneSel.appendChild(o);
      });
      sceneSel.value = entry.scene;
      sceneSel.addEventListener('change', () => { entry.scene = +sceneSel.value; this.renderInspector(); });
      row.appendChild(sceneSel);

      const bars = el('select');
      [1, 2, 4, 8, 16, 32].forEach(n => {
        const o = el('option', null, n + 'b');
        o.value = n;
        bars.appendChild(o);
      });
      bars.value = entry.bars;
      bars.addEventListener('change', () => { entry.bars = +bars.value; });
      row.appendChild(bars);

      const up = el('button', 'song-btn', 'â†‘');
      up.disabled = i === 0;
      up.addEventListener('click', () => {
        [song[i - 1], song[i]] = [song[i], song[i - 1]];
        this.renderInspector();
      });
      const down = el('button', 'song-btn', 'â†“');
      down.disabled = i === song.length - 1;
      down.addEventListener('click', () => {
        [song[i + 1], song[i]] = [song[i], song[i + 1]];
        this.renderInspector();
      });
      const del = el('button', 'song-btn', 'Ã—');
      del.addEventListener('click', () => {
        song.splice(i, 1);
        this.renderInspector();
      });
      row.appendChild(up);
      row.appendChild(down);
      row.appendChild(del);
      host.appendChild(row);
    });

    host.appendChild(el('p', 'empty-note',
      'Section scene and length are explicit; scene chain dots do not affect song playback.'));
  }

  // â”€â”€ modulation panel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  renderLogInspector(host) {
    this._logVersion = this.engine.logVersion;

    const head = el('div', 'insp-head');
    head.appendChild(el('h2', null, 'SYSTEM LOG'));
    head.appendChild(el('span', 'sub', this.engine.log.length + ' EVENTS'));
    host.appendChild(head);

    const list = el('div', 'log-list');
    if (!this.engine.log.length) {
      list.appendChild(el('p', 'empty-note',
        'No events yet. Press play, recall a scene, or let a process lane evolve.'));
    } else {
      for (const entry of this.engine.log) {
        const line = el('div', 'log-line');
        const d = new Date(entry.t);
        const stamp = `${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
        line.appendChild(el('span', 'log-time', stamp));
        line.appendChild(el('span', 'log-text', entry.text));
        list.appendChild(line);
      }
    }
    host.appendChild(list);

    const clear = el('button', 'btn btn-ghost', 'CLEAR');
    clear.style.width = '100%';
    clear.style.marginTop = '8px';
    clear.addEventListener('click', () => {
      this.engine.log = [];
      this.engine.logVersion++;
      this.renderInspector();
    });
    host.appendChild(clear);

    requestAnimationFrame(() => {
      this.inspectorEl.scrollTop = this.inspectorEl.scrollHeight;
    });
  }

  renderModInspector(host) {
    const cfg = this.engine.mod.cfg;

    const head = el('div', 'insp-head');
    head.appendChild(el('h2', null, 'MODULATION'));
    head.appendChild(el('span', 'sub', 'GLOBAL'));
    host.appendChild(head);

    const sources = this.section(host, 'SOURCES');
    sources.appendChild(this.selectRow('LFO 1', MOD_LFO_RATES.map(r => [r.label, String(r.v)]),
      String(cfg.lfo1.rate), (v) => { cfg.lfo1.rate = +v; }));
    sources.appendChild(this.selectRow('SHAPE', MOD_SHAPES.map(s => [s.toUpperCase(), s]),
      cfg.lfo1.shape, (v) => { cfg.lfo1.shape = v; }));

    sources.appendChild(this.selectRow('LFO 2', MOD_LFO_RATES.map(r => [r.label, String(r.v)]),
      String(cfg.lfo2.rate), (v) => { cfg.lfo2.rate = +v; }));
    sources.appendChild(this.selectRow('SHAPE', MOD_SHAPES.map(s => [s.toUpperCase(), s]),
      cfg.lfo2.shape, (v) => { cfg.lfo2.shape = v; }));

    sources.appendChild(this.rangeRow('WALK', cfg.walk.rate, 1, 32, 1, (v) => v + ' st',
      (v) => { cfg.walk.rate = v; }));
    sources.appendChild(this.rangeRow('S & H', cfg.sh.rate, 1, 16, 1, (v) => v + ' bar',
      (v) => { cfg.sh.rate = v; }));

    const matrix = this.section(host, 'MATRIX');
    (cfg.routes || []).forEach((route, i) => matrix.appendChild(this.modRouteRow(route, i)));

    const add = el('button', 'btn btn-ghost', '+ ROUTE');
    add.style.width = '100%';
    add.style.marginTop = '4px';
    add.addEventListener('click', () => {
      cfg.routes = cfg.routes || [];
      cfg.routes.push({
        id: 'r' + Date.now().toString(36),
        source: 'lfo1',
        dest: 'probability',
        lane: -1,
        depth: 0.3,
        enabled: true
      });
      this.renderInspector();
    });
    matrix.appendChild(add);

    const tide = this.section(host, 'TIDE');
    tide.appendChild(this.rangeRow('DEPTH', this.engine.macroTarget.tide, 0, 1, 0.01, pct,
      (v) => this.engine.setMacro('tide', v)));
    tide.appendChild(el('p', 'empty-note',
      'TIDE scales the whole matrix and slowly drifts the filter and sends over 16 bars.'));
  }

  modRouteRow(route, index) {
    const cfg = this.engine.mod.cfg;
    const card = el('div', 'mod-route');

    const r1 = el('div', 'mod-row');
    const src = el('select');
    MOD_SOURCES.forEach(s => {
      const o = el('option', null, s.name);
      o.value = s.id;
      src.appendChild(o);
    });
    src.value = route.source;
    src.addEventListener('change', () => { route.source = src.value; });

    const dst = el('select');
    MOD_DESTS.forEach(d => {
      const o = el('option', null, d.name);
      o.value = d.id;
      dst.appendChild(o);
    });
    dst.value = route.dest;
    dst.addEventListener('change', () => { route.dest = dst.value; });
    r1.appendChild(src);
    r1.appendChild(dst);
    card.appendChild(r1);

    const r2 = el('div', 'mod-row');
    const lane = el('select');
    const all = el('option', null, 'ALL');
    all.value = '-1';
    lane.appendChild(all);
    this.project.lanes.forEach((l, i) => {
      const o = el('option', null, l.name);
      o.value = i;
      lane.appendChild(o);
    });
    lane.value = String(route.lane ?? -1);
    lane.addEventListener('change', () => { route.lane = +lane.value; });

    const depth = el('input');
    depth.type = 'range';
    depth.min = -100;
    depth.max = 100;
    depth.step = 1;
    depth.value = Math.round((route.depth || 0) * 100);
    const val = el('span', 'mod-depth-val', String(depth.value));
    depth.addEventListener('input', () => {
      route.depth = +depth.value / 100;
      val.textContent = depth.value;
    });

    const del = el('button', 'mod-del', 'Ã—');
    del.title = 'Remove route';
    del.addEventListener('click', () => {
      cfg.routes.splice(index, 1);
      this.renderInspector();
    });

    r2.appendChild(lane);
    r2.appendChild(depth);
    r2.appendChild(val);
    r2.appendChild(del);
    card.appendChild(r2);

    return card;
  }

  selectRow(label, options, value, onChange) {
    const row = el('div', 'ctl');
    row.appendChild(el('label', null, label));
    const sel = el('select');
    options.forEach(([text, val]) => {
      const o = el('option', null, text);
      o.value = val;
      sel.appendChild(o);
    });
    sel.value = value;
    sel.addEventListener('change', () => onChange(sel.value));
    row.appendChild(sel);
    row.appendChild(el('output', null, ''));
    return row;
  }

  section(host, title) {
    const s = el('div', 'insp-section');
    s.appendChild(el('h3', null, title));
    host.appendChild(s);
    return s;
  }

  voiceEditSection(host, lane) {
    const syn = this.section(host, 'VOICE EDIT');
    const waveRow = el('div', 'ctl');
    waveRow.appendChild(el('label', null, 'WAVE'));
    const waveSel = el('select');
    ['sine', 'triangle', 'saw', 'square', 'noise'].forEach(w => {
      const o = el('option', null, w.toUpperCase());
      o.value = w;
      waveSel.appendChild(o);
    });
    waveSel.value = lane.wave || 'saw';
    waveSel.addEventListener('change', () => { lane.wave = waveSel.value; });
    waveRow.appendChild(waveSel);
    waveRow.appendChild(el('output', null, ''));
    syn.appendChild(waveRow);

    syn.appendChild(this.rangeRow('ATTACK', lane.attack ?? 0.005, 0.001, 2, 0.001, sec,
      (v) => { lane.attack = v; }));
    syn.appendChild(this.rangeRow('DECAY', lane.decay ?? 0.15, 0.01, 2, 0.01, sec,
      (v) => { lane.decay = v; }));
    syn.appendChild(this.rangeRow('SUSTAIN', lane.sustain ?? 0.6, 0, 1, 0.01, pct,
      (v) => { lane.sustain = v; }));
    syn.appendChild(this.rangeRow('HOLD', lane.hold ?? 0.18, 0.02, 4, 0.01, sec,
      (v) => { lane.hold = v; }));
    syn.appendChild(this.rangeRow('RELEASE', lane.release ?? 0.25, 0.01, 3, 0.01, sec,
      (v) => { lane.release = v; }));
    syn.appendChild(this.rangeRow('CUTOFF', lane.cutoff ?? 2200, 80, 16000, 10, hz,
      (v) => { lane.cutoff = v; }));
    syn.appendChild(this.rangeRow('RESO', lane.reso ?? 1.5, 0.1, 20, 0.1, (v) => v.toFixed(1),
      (v) => { lane.reso = v; }));
    syn.appendChild(this.rangeRow('DETUNE', lane.detune ?? 8, 0, 50, 1, (v) => v + 'Â¢',
      (v) => { lane.detune = v; }));
  }

  importSampleToLane(lane) {
    if (!lane) return;
    this._laneSampleTarget = lane;
    $('laneSampleFile').click();
  }

  toggleRow(label, value, onChange) {
    const row = el('div', 'ctl');
    row.appendChild(el('label', null, label));
    let state = !!value;
    const btn = el('button', 'btn btn-mini' + (state ? ' on' : ''), state ? 'ON' : 'OFF');
    btn.addEventListener('click', () => {
      state = !state;
      btn.textContent = state ? 'ON' : 'OFF';
      btn.classList.toggle('on', state);
      onChange(state);
    });
    row.appendChild(btn);
    row.appendChild(el('output', null, ''));
    return row;
  }

  rangeRow(label, value, min, max, step, fmt, onInput, onChange) {
    const row = el('div', 'ctl');
    row.appendChild(el('label', null, label));
    const input = el('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    input.step = step;
    input.value = value;
    const out = el('output', null, fmt(value));
    input.addEventListener('input', () => {
      const v = +input.value;
      out.textContent = fmt(v);
      onInput?.(v);
    });
    if (onChange) input.addEventListener('change', () => onChange(+input.value));
    row.appendChild(input);
    row.appendChild(out);
    return row;
  }

  // â”€â”€ FX rack â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  renderFX() {
    const rack = $('fx');
    rack.innerHTML = '';
    const fx = () => this.engine.fx;
    this.meters = {};

    if (!this.fxState) {
      this.fxState = {
        delayFeedback: 52, delayTone: 2.6, delayMix: 90, delayTape: false, delayDivision: 0.75,
        delaySend: 100, tapeWow: 60, tapeFlutter: 50,
        reverbSize: 3.2, reverbDamp: 62, reverbMix: 95, reverbMode: 'plate', reverbSend: 100,
        springMod: 40, springDrive: 30,
        filter: 12, drive: 18,
        grainSize: 90, grainSpread: 5, grainCount: 100, grainScatter: 150, grainAmp: 120
      };
    }
    const s = this.fxState;

    // DELAY
    const delay = this.fxModule(rack, 'DUB DELAY', 'delay');
    const topRow = el('div', 'fx-ctl');
    topRow.appendChild(el('label', null, 'DIVISION'));
    const divSel = el('select');
    [['1/16', 0.25], ['1/8', 0.5], ['1/8D', 0.75], ['1/4', 1], ['1/4D', 1.5], ['1/2', 2]].forEach(([label, v]) => {
      const o = el('option', null, label);
      o.value = v;
      divSel.appendChild(o);
    });
    divSel.value = s.delayDivision;
    divSel.addEventListener('change', () => {
      s.delayDivision = +divSel.value;
      this.engine.setDelayDivision(s.delayDivision);
    });
    topRow.appendChild(divSel);

    const tapeBtn = el('button', 'btn btn-mini' + (s.delayTape ? ' on' : ''), 'TAPE');
    tapeBtn.title = 'Tape mode â€” saturated feedback and wow';
    tapeBtn.addEventListener('click', () => {
      s.delayTape = !s.delayTape;
      tapeBtn.classList.toggle('on', s.delayTape);
      fx()?.setDelayTape(s.delayTape);
    });

    const wetDelay = el('button', 'btn btn-mini' + (this.audition === 'delay' ? ' on' : ''), 'WET');
    wetDelay.title = 'Audition the delay return (ducks the dry bus)';
    wetDelay.addEventListener('click', () => this.toggleAudition('delay'));
    this.wetDelayBtn = wetDelay;

    const tapeRow = el('div', 'mod-row');
    tapeRow.appendChild(tapeBtn);
    tapeRow.appendChild(wetDelay);
    topRow.appendChild(tapeRow);
    delay.appendChild(topRow);

    const delayGrid = el('div', 'fx-grid');
    delayGrid.appendChild(this.fxRange('SEND', s.delaySend, 0, 200, 1, (v) => v + '%',
      (v) => { s.delaySend = v; fx()?.setDelaySend(v / 100); }));
    delayGrid.appendChild(this.fxRange('FEEDBACK', s.delayFeedback, 0, 90, 1, (v) => v + '%',
      (v) => { s.delayFeedback = v; fx()?.setFeedback(v / 100); }));
    delayGrid.appendChild(this.fxRange('TONE', s.delayTone, 0.4, 12, 0.1, (v) => v.toFixed(1) + 'k',
      (v) => { s.delayTone = v; fx()?.setDelayTone(v * 1000); }));
    delayGrid.appendChild(this.fxRange('MIX', s.delayMix, 0, 100, 1, (v) => v + '%',
      (v) => { s.delayMix = v; fx()?.setDelayMix(v / 100); }));
    delayGrid.appendChild(this.fxRange('WOW', s.tapeWow, 0, 100, 1, (v) => v + '%',
      (v) => { s.tapeWow = v; fx()?.setTapeWow(v / 100); }));
    delayGrid.appendChild(this.fxRange('FLUTTER', s.tapeFlutter, 0, 100, 1, (v) => v + '%',
      (v) => { s.tapeFlutter = v; fx()?.setTapeFlutter(v / 100); }));
    delay.appendChild(delayGrid);

    // REVERB
    const verb = this.fxModule(rack, 'DEEP REVERB', 'reverb');
    const typeRow = el('div', 'fx-ctl');
    const typeHead = el('div', 'mod-row');
    typeHead.appendChild(el('label', null, 'TYPE'));
    const wetVerb = el('button', 'btn btn-mini' + (this.audition === 'reverb' ? ' on' : ''), 'WET');
    wetVerb.title = 'Audition the reverb return (ducks the dry bus)';
    wetVerb.addEventListener('click', () => this.toggleAudition('reverb'));
    this.wetVerbBtn = wetVerb;
    typeHead.appendChild(wetVerb);
    typeRow.appendChild(typeHead);
    const typeSel = el('select');
    [['PLATE', 'plate'], ['SPRING', 'spring'], ['BOTH', 'both']].forEach(([label, v]) => {
      const o = el('option', null, label);
      o.value = v;
      typeSel.appendChild(o);
    });
    typeSel.value = s.reverbMode;
    typeSel.addEventListener('change', () => {
      s.reverbMode = typeSel.value;
      fx()?.setReverbMode(s.reverbMode);
    });
    typeRow.appendChild(typeSel);
    verb.appendChild(typeRow);

    const verbGrid = el('div', 'fx-grid');
    verbGrid.appendChild(this.fxRange('SEND', s.reverbSend, 0, 200, 1, (v) => v + '%',
      (v) => { s.reverbSend = v; fx()?.setReverbSend(v / 100); }));
    verbGrid.appendChild(this.fxRange('SIZE', s.reverbSize, 0.6, 8, 0.1, (v) => v.toFixed(1) + 's',
      (v) => { s.reverbSize = v; fx()?.setReverbSize(v); }));
    verbGrid.appendChild(this.fxRange('DAMP', s.reverbDamp, 0, 100, 1, (v) => v + '%',
      (v) => { s.reverbDamp = v; fx()?.setReverbDamp(v / 100); }));
    verbGrid.appendChild(this.fxRange('MIX', s.reverbMix, 0, 100, 1, (v) => v + '%',
      (v) => { s.reverbMix = v; fx()?.setReverbMix(v / 100); }));
    verbGrid.appendChild(this.fxRange('MOD', s.springMod, 0, 100, 1, (v) => v + '%',
      (v) => { s.springMod = v; fx()?.setSpringMod(v / 100); }));
    verbGrid.appendChild(this.fxRange('DRIVE', s.springDrive, 0, 100, 1, (v) => v + '%',
      (v) => { s.springDrive = v; fx()?.setSpringDrive(v / 100); }));
    verb.appendChild(verbGrid);

    // TONE
    const tone = this.fxModule(rack, 'TONE / DRIVE');
    const toneGrid = el('div', 'fx-grid');
    toneGrid.appendChild(this.fxRange('FILTER', s.filter, 0.3, 18, 0.1, (v) => v.toFixed(1) + 'k',
      (v) => { s.filter = v; fx()?.setFilter(v * 1000); }));
    toneGrid.appendChild(this.fxRange('DRIVE', s.drive, 0, 100, 1, (v) => v + '%',
      (v) => { s.drive = v; fx()?.setDrive(v / 100); }));
    tone.appendChild(toneGrid);

    // GRAIN ENGINE
    const grain = this.fxModule(rack, 'GRAIN ENGINE', 'grain');
    const gg = this.engine.grainParams;
    const grainGrid = el('div', 'fx-grid');
    grainGrid.appendChild(this.fxRange('LEVEL', s.grainAmp, 0, 200, 1, (v) => v + '%',
      (v) => { s.grainAmp = v; gg.amp = v / 100; }));
    grainGrid.appendChild(this.fxRange('SIZE', s.grainSize, 15, 220, 1, (v) => v + 'ms',
      (v) => { s.grainSize = v; gg.size = v / 1000; }));
    grainGrid.appendChild(this.fxRange('SPREAD', s.grainSpread, 0, 40, 1, (v) => v + '%',
      (v) => { s.grainSpread = v; gg.spread = v / 100; }));
    grainGrid.appendChild(this.fxRange('DENSITY', s.grainCount, 10, 300, 1, (v) => v + '%',
      (v) => { s.grainCount = v; gg.count = v / 100; }));
    grainGrid.appendChild(this.fxRange('SCATTER', s.grainScatter, 20, 900, 1, (v) => v + 'ms',
      (v) => { s.grainScatter = v; gg.scatter = v / 1000; }));
    grain.appendChild(grainGrid);

    // MACROS
    const macros = this.fxModule(rack, 'MACROS');
    this.buildMacroModule(macros);

    // MIDI
    const midi = this.fxModule(rack, 'MIDI OUT');
    this.buildMidiModule(midi);
  }

  buildMacroModule(host) {
    host.innerHTML = '';
    host.appendChild(el('h4', null, 'MACROS'));
    const defs = [
      ['freeze', 'FREEZE'], ['throw', 'THROW'], ['scatter', 'SCATTER'],
      ['tide', 'TIDE'], ['erode', 'ERODE'], ['bloom', 'BLOOM']
    ];
    this.macroInputs = {};
    this.macroVals = {};
    this.macroLearnBtns = {};
    const list = el('div', 'macro-list');
    defs.forEach(([key, label]) => {
      const row = el('div', 'macro-row');

      const learn = el('button', 'macro-learn', 'Â·');
      learn.title = 'MIDI learn';
      learn.addEventListener('click', async () => {
        if (this.engine.midiLearn === key) {
          this.engine.cancelMidiLearn();
          this.syncMacroUi();
          return;
        }
        if (!this.engine.midi.ready) {
          const ok = await this.engine.enableMidi();
          if (!ok) {
            alert('MIDI is unavailable in this browser');
            return;
          }
        }
        this.engine.startMidiLearn(key);
        this.syncMacroUi();
      });
      row.appendChild(learn);

      row.appendChild(el('span', 'macro-label', label));
      const input = el('input');
      input.type = 'range';
      input.min = 0;
      input.max = 100;
      input.step = 1;
      input.value = Math.round((this.engine.macroTarget[key] ?? 0) * 100);
      const val = el('span', 'macro-val', input.value);
      input.addEventListener('input', () => {
        const v = +input.value;
        val.textContent = v;
        this.engine.setMacro(key, v / 100);
      });
      row.appendChild(input);
      row.appendChild(val);

      this.macroInputs[key] = input;
      this.macroVals[key] = val;
      this.macroLearnBtns[key] = learn;
      list.appendChild(row);
    });
    host.appendChild(list);
  }

  syncMacroUi() {
    if (!this.macroInputs) return;
    for (const key of Object.keys(this.macroInputs)) {
      const input = this.macroInputs[key];
      if (!input) continue;
      if (document.activeElement !== input) {
        input.value = Math.round((this.engine.macroTarget[key] ?? 0) * 100);
      }
      if (this.macroVals[key]) this.macroVals[key].textContent = input.value;
      const btn = this.macroLearnBtns[key];
      if (btn) {
        const map = this.engine.midiAssignments[key];
        btn.classList.toggle('learning', this.engine.midiLearn === key);
        btn.classList.toggle('mapped', !!map);
        btn.title = map ? `MIDI ch${map.channel} cc${map.cc}` : 'MIDI learn';
      }
    }
  }

  // Push the rack's stored settings into a freshly built engine.
  applyFxState() {
    const fx = this.engine.fx;
    if (!fx || !this.fxState) return;
    const s = this.fxState;
    fx.setFeedback(s.delayFeedback / 100);
    fx.setDelayTone(s.delayTone * 1000);
    fx.setDelayMix(s.delayMix / 100);
    fx.setDelaySend((s.delaySend ?? 100) / 100);
    fx.setTapeWow((s.tapeWow ?? 60) / 100);
    fx.setTapeFlutter((s.tapeFlutter ?? 50) / 100);
    fx.setDelayTape(s.delayTape);
    this.engine.setDelayDivision(s.delayDivision);
    fx.setReverbSize(s.reverbSize);
    fx.setReverbDamp(s.reverbDamp / 100);
    fx.setReverbMix(s.reverbMix / 100);
    fx.setReverbSend((s.reverbSend ?? 100) / 100);
    fx.setReverbMode(s.reverbMode);
    fx.setSpringMod((s.springMod ?? 40) / 100);
    fx.setSpringDrive((s.springDrive ?? 30) / 100);
    fx.setAudition(this.audition || null);
    fx.setFilter(s.filter * 1000);
    fx.setDrive(s.drive / 100);
    const gg = this.engine.grainParams;
    gg.size = s.grainSize / 1000;
    gg.spread = s.grainSpread / 100;
    gg.count = s.grainCount / 100;
    gg.scatter = s.grainScatter / 1000;
    gg.amp = (s.grainAmp ?? 120) / 100;
    this.refreshAuditionButtons();
  }

  toggleAudition(bus) {
    const fx = this.engine.fx;
    const current = fx ? fx.audition : (this.audition || null);
    const next = current === bus ? null : bus;
    this.audition = next;
    if (fx) fx.setAudition(next);
    this.refreshAuditionButtons();
  }

  refreshAuditionButtons() {
    const bus = this.engine.fx ? this.engine.fx.audition : (this.audition || null);
    if (this.wetDelayBtn) this.wetDelayBtn.classList.toggle('on', bus === 'delay');
    if (this.wetVerbBtn) this.wetVerbBtn.classList.toggle('on', bus === 'reverb');
  }

  buildMidiModule(host) {
    host.innerHTML = '';
    host.appendChild(el('h4', null, 'MIDI OUT'));
    const m = this.engine.midi;

    const status = el('div', 'midi-status' + (m.ready ? ' on' : ''));
    status.textContent = !m.supported
      ? 'UNSUPPORTED'
      : m.ready
        ? (m.outputs.length ? `${m.outputs.length} PORT${m.outputs.length === 1 ? '' : 'S'}` : 'NO PORTS')
        : 'NOT CONNECTED';
    host.appendChild(status);

    if (!m.ready) {
      const connect = el('button', 'btn btn-ghost', 'CONNECT');
      connect.style.width = '100%';
      connect.addEventListener('click', async () => {
        connect.disabled = true;
        const ok = await this.engine.enableMidi();
        if (ok) this.buildMidiModule(host);
        else connect.disabled = false;
      });
      host.appendChild(connect);
      return;
    }

    const sel = el('select');
    sel.style.width = '100%';
    if (!m.outputs.length) {
      const o = el('option', null, 'â€”');
      o.value = '';
      sel.appendChild(o);
    }
    m.outputs.forEach(o => {
      const opt = el('option', null, (o.name || o.id || 'OUT').slice(0, 24));
      opt.value = o.id;
      sel.appendChild(opt);
    });
    sel.value = m.output?.id || '';
    sel.addEventListener('change', () => this.engine.setMidiOutput(sel.value));
    host.appendChild(sel);

    const row = el('div', 'toolbar-group');
    const clock = el('button', 'btn btn-mini' + (m.clockOn ? ' on' : ''), 'CLOCK');
    clock.title = 'Send 24 ppqn MIDI clock';
    clock.addEventListener('click', () => {
      const on = !m.clockOn;
      this.engine.setMidiClock(on);
      clock.classList.toggle('on', on);
    });
    const notes = el('button', 'btn btn-mini' + (m.notesOn ? ' on' : ''), 'NOTES');
    notes.title = 'Send lane notes on MIDI channels 1â€“10';
    notes.addEventListener('click', () => {
      const on = !m.notesOn;
      this.engine.setMidiNotes(on);
      notes.classList.toggle('on', on);
    });
    row.appendChild(clock);
    row.appendChild(notes);
    host.appendChild(row);
  }

  fxModule(rack, title, meterKey = null) {
    const m = el('div', 'fx-module');
    const head = el('h4', null, title);
    if (meterKey) {
      const meter = el('div', 'fx-meter');
      const fill = el('i');
      meter.appendChild(fill);
      head.appendChild(meter);
      this.meters[meterKey] = fill;
    }
    m.appendChild(head);
    rack.appendChild(m);
    return m;
  }

  updateMeters() {
    const fx = this.engine.fx;
    const level = (an) => {
      if (!an) return 0;
      const data = new Uint8Array(an.fftSize);
      an.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const x = (data[i] - 128) / 128;
        sum += x * x;
      }
      return Math.sqrt(sum / data.length);
    };
    if (this.meters.delay) {
      this.meters.delay.style.width = Math.min(100, level(fx && fx.delayMeter) * 260).toFixed(0) + '%';
    }
    if (this.meters.reverb) {
      this.meters.reverb.style.width = Math.min(100, level(fx && fx.verbMeter) * 260).toFixed(0) + '%';
    }
    if (this.meters.grain) {
      this.meters.grain.style.width = Math.min(100, level(this.engine.grainAnalyser) * 320).toFixed(0) + '%';
    }
  }

  fxRange(label, value, min, max, step, fmt, onInput) {
    const wrap = el('div', 'fx-ctl');
    const lab = el('label');
    lab.appendChild(document.createTextNode(label));
    const out = el('span', null, fmt(value));
    lab.appendChild(out);
    const input = el('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    input.step = step;
    input.value = value;
    input.addEventListener('input', () => {
      const v = +input.value;
      out.textContent = fmt(v);
      onInput(v);
    });
    wrap.appendChild(lab);
    wrap.appendChild(input);
    return wrap;
  }

  // â”€â”€ sample drop â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  initDrop() {
    const overlay = $('dropOverlay');
    let depth = 0;

    window.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      depth++;
      overlay.classList.add('active');
    });
    window.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) overlay.classList.remove('active');
    });
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', async (e) => {
      e.preventDefault();
      depth = 0;
      overlay.classList.remove('active');
      const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('audio') || /\.(wav|mp3|ogg|flac|m4a|aif|aiff)$/i.test(f.name));
      if (!files.length) return;
      await this.engine.ensure();
      for (const f of files) {
        try { await this.engine.granular.loadFile(f); }
        catch (err) { console.warn('Could not decode', f.name, err); }
      }
      this.renderInspector();
    });

    const sampleInput = el('input');
    sampleInput.type = 'file';
    sampleInput.id = 'sampleFile';
    sampleInput.accept = 'audio/*';
    sampleInput.hidden = true;
    document.body.appendChild(sampleInput);
    sampleInput.addEventListener('change', async () => {
      const f = sampleInput.files?.[0];
      if (!f) return;
      await this.engine.ensure();
      await this.engine.granular.loadFile(f);
      this.renderInspector();
      sampleInput.value = '';
    });

    const laneInput = el('input');
    laneInput.type = 'file';
    laneInput.id = 'laneSampleFile';
    laneInput.accept = 'audio/*';
    laneInput.hidden = true;
    document.body.appendChild(laneInput);
    laneInput.addEventListener('change', async () => {
      const f = laneInput.files?.[0];
      if (!f) return;
      const lane = this._laneSampleTarget;
      await this.engine.ensure();
      const tex = await this.engine.granular.loadFile(f);
      if (lane) lane.sampleId = tex.id;
      this.renderInspector();
      laneInput.value = '';
      this._laneSampleTarget = null;
    });
  }

  // â”€â”€ animation: playhead + scope â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  startRaf() {
    const frame = () => {
      if (this.engine.dirty) {
        this.engine.dirty = false;
        this.renderLanes();
      }
      this.syncScenes();
      this.syncMacroUi();
      this.tickPlayhead();
      this.drawScope();
      this.drawViz();
      this.drawSourceView();
      this.updateMeters();
      this.playBtn.classList.toggle('playing', this.engine.playing);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  tickPlayhead() {
    const engine = this.engine;
    if (!engine.playing || !engine.ctx) {
      if (this._wasPlaying) {
        this._wasPlaying = false;
        for (let i = 0; i < this.stepEls.length; i++) {
          for (const c of this.stepEls[i] || []) c.classList.remove('playhead');
        }
      }
      return;
    }
    this._wasPlaying = true;
    const step = engine.currentStepAt(engine.ctx.currentTime);

    for (let i = 0; i < this.project.lanes.length; i++) {
      const lane = this.project.lanes[i];
      const clock = Math.max(1, lane.clock || 1);
      const phaseStep = step + (lane.phase || 0);
      if (phaseStep % clock !== 0) continue;
      const laneStep = Math.floor(phaseStep / clock);
      const pos = ((laneStep % lane.length) + lane.length) % lane.length;
      if (pos === this.lastPos[i]) continue;
      const cells = this.stepEls[i] || [];
      if (this.lastPos[i] >= 0 && cells[this.lastPos[i]]) cells[this.lastPos[i]].classList.remove('playhead');
      if (cells[pos]) cells[pos].classList.add('playhead');
      this.lastPos[i] = pos;
    }
    $('stepRead').textContent = String(step % 64).padStart(3, '0');
  }

  // â”€â”€ visualizer â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  addSourceView(host, lane) {
    const cv = el('canvas', 'source-view');
    const ctx = cv.getContext('2d');
    host.appendChild(cv);
    this.sourceViewRef = { canvas: cv, ctx, lane };
    cv.title = lane.sound === 'grain'
      ? 'Click to set the grain read position'
      : 'Click to set the clip start Â· right-click to set the end';
    cv.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
      if (lane.sound === 'grain') {
        lane.grainPos = x;
      } else if (e.button === 2) {
        lane.clipEnd = Math.max((lane.clipStart ?? 0) + 0.01, x);
      } else {
        lane.clipStart = Math.min((lane.clipEnd ?? 1) - 0.01, x);
      }
      this.renderInspector();
    });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    return cv;
  }

  _wavePeaks(tex) {
    if (!tex || !tex.channels || !tex.channels.length) return null;
    if (this.waveCache[tex.id]) return this.waveCache[tex.id];
    const ch = tex.channels[0];
    const bins = 220;
    const arr = new Float32Array(bins);
    const step = Math.max(1, Math.floor(ch.length / bins));
    for (let i = 0; i < bins; i++) {
      const start = i * step;
      const end = Math.min(ch.length, start + step);
      let peak = 0;
      const inc = Math.max(1, Math.floor(step / 24));
      for (let j = start; j < end; j += inc) peak = Math.max(peak, Math.abs(ch[j]));
      arr[i] = peak;
    }
    let max = 1e-4;
    for (let i = 0; i < bins; i++) max = Math.max(max, arr[i]);
    for (let i = 0; i < bins; i++) arr[i] /= max;
    this.waveCache[tex.id] = arr;
    return arr;
  }

  drawSourceView() {
    const ref = this.sourceViewRef;
    if (!ref) return;
    const { canvas, ctx, lane } = ref;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w < 2 || h < 2) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#07090b';
    ctx.fillRect(0, 0, w, h);

    const gran = this.engine.granular;
    if (!gran || !gran.textures.length) {
      ctx.fillStyle = 'rgba(200,210,218,.4)';
      ctx.font = '8px monospace';
      ctx.fillText('PRESS PLAY TO LOAD SOURCES', 8, h / 2 + 3);
      return;
    }

    if (lane.sampleId === 'live') {
      ctx.fillStyle = 'rgba(98,230,196,.55)';
      ctx.font = '8px monospace';
      ctx.fillText('LIVE BUFFER Â· FED BY GRAIN SEND', 8, h / 2 + 3);
      return;
    }

    const tex = (lane.sampleId && gran.textures.find(t => t.id === lane.sampleId)) || gran.active;
    const peaks = this._wavePeaks(tex);
    if (!peaks) return;

    const mid = h / 2;
    const bw = w / peaks.length;
    ctx.fillStyle = 'rgba(98,230,196,.32)';
    for (let i = 0; i < peaks.length; i++) {
      const a = peaks[i] * mid * 0.9;
      ctx.fillRect(i * bw, mid - a, Math.max(1, bw - 0.4), a * 2);
    }

    if (lane.sound === 'clip') {
      const s = (lane.clipStart ?? 0) * w;
      const e = (lane.clipEnd ?? 1) * w;
      ctx.fillStyle = 'rgba(226,168,106,.12)';
      ctx.fillRect(s, 0, e - s, h);
      ctx.strokeStyle = 'rgba(226,168,106,.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(s, 0); ctx.lineTo(s, h);
      ctx.moveTo(e, 0); ctx.lineTo(e, h);
      ctx.stroke();
    }

    if (lane.sound === 'grain') {
      const now = performance.now();
      for (const g of lane._grainTrail || []) {
        const age = (now - g.time) / 1000;
        if (age > 1.8) continue;
        const a = 1 - age / 1.8;
        ctx.strokeStyle = `rgba(226,168,106,${(a * 0.7).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(g.pos * w, 0);
        ctx.lineTo(g.pos * w, h);
        ctx.stroke();
      }
      const x = (lane.grainPos ?? 0.5) * w;
      ctx.strokeStyle = 'rgba(98,230,196,.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(200,210,218,.55)';
    ctx.font = '7px monospace';
    ctx.fillText(tex ? tex.name : '', 6, 10);
  }

  spawnGrains(info) {
    if (!this.vizCanvas) return;
    const w = this.vizCanvas.clientWidth || 600;
    const h = this.vizCanvas.clientHeight || 56;
    const n = Math.min(8, Math.max(2, Math.round((info.count || 4) / 3)));
    for (let i = 0; i < n; i++) {
      this.particles.push({
        x: (0.5 + (info.pan || 0) * 0.5) * w + (Math.random() - 0.5) * 40,
        y: h * 0.55 + (Math.random() - 0.5) * h * 0.6,
        vx: (Math.random() - 0.5) * 44,
        vy: -20 - Math.random() * 40,
        life: 0.8 + Math.random() * 0.9,
        size: 0.8 + Math.random() * 2.2
      });
    }
    if (this.particles.length > 240) this.particles.splice(0, this.particles.length - 240);
  }

  drawViz() {
    const cv = this.vizCanvas;
    if (!cv || !this.vizCtx) return;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    if (w < 2 || h < 2) return;

    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
      this.specCanvas.width = w;
      this.specCanvas.height = h;
      this.specTmp.width = w;
      this.specTmp.height = h;
      this.specCtx.fillStyle = '#07090b';
      this.specCtx.fillRect(0, 0, w, h);
    }

    // Shift the waterfall one pixel to the left.
    this.specTmpCtx.clearRect(0, 0, w, h);
    this.specTmpCtx.drawImage(this.specCanvas, 0, 0);
    this.specCtx.fillStyle = '#07090b';
    this.specCtx.fillRect(0, 0, w, h);
    this.specCtx.drawImage(this.specTmp, -1, 0);

    const an = this.engine.analyser;
    if (an) {
      const bins = new Uint8Array(an.frequencyBinCount);
      an.getByteFrequencyData(bins);
      for (let y = 0; y < h; y++) {
        const t = 1 - y / h;
        const idx = Math.min(bins.length - 1, Math.floor(Math.pow(t, 1.8) * (bins.length - 1)));
        const v = bins[idx] / 255;
        if (v < 0.03) continue;
        const a = Math.min(0.9, v * 1.2);
        const r = Math.round(26 + v * 50);
        const g = Math.round(110 + v * 120);
        const b = Math.round(100 + v * 80);
        this.specCtx.fillStyle = `rgba(${r},${g},${b},${a})`;
        this.specCtx.fillRect(Math.max(0, w - 2), y, 2, 1);
      }
    }

    const ctx = this.vizCtx;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.specCanvas, 0, 0);

    ctx.strokeStyle = 'rgba(255,255,255,.03)';
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const y = Math.round((h * i) / 4) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    const dt = 1 / 60;
    ctx.save();
    for (const p of this.particles) {
      p.vy += 18 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= 0.9 * dt;
      if (p.life <= 0) continue;
      const a = Math.max(0, p.life);
      ctx.globalAlpha = a * 0.85;
      ctx.fillStyle = '#c98a2e';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = a * 0.22;
      ctx.fillStyle = '#a3501e';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (this.particles.length) {
      this.particles = this.particles.filter(p => p.life > 0);
    }
  }

  drawScope() {
    const cv = this.scopeEl;
    const ctx = this.scopeCtx;
    const w = cv.width, h = cv.height;
    ctx.clearRect(0, 0, w, h);

    const analyser = this.engine.analyser;
    if (!analyser) {
      ctx.strokeStyle = 'rgba(98,230,196,.18)';
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
      return;
    }

    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(98,230,196,0)');
    grad.addColorStop(0.5, 'rgba(98,230,196,.10)');
    grad.addColorStop(1, 'rgba(98,230,196,0)');

    ctx.beginPath();
    for (let i = 0; i < w; i++) {
      const idx = Math.floor((i / w) * data.length);
      const y = h / 2 + ((data[idx] - 128) / 128) * (h / 2 - 3);
      if (i === 0) ctx.moveTo(i, y);
      else ctx.lineTo(i, y);
    }
    // fill beneath
    ctx.save();
    ctx.lineTo(w, h / 2);
    ctx.lineTo(0, h / 2);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    for (let i = 0; i < w; i++) {
      const idx = Math.floor((i / w) * data.length);
      const y = h / 2 + ((data[idx] - 128) / 128) * (h / 2 - 3);
      if (i === 0) ctx.moveTo(i, y);
      else ctx.lineTo(i, y);
    }
    ctx.strokeStyle = 'rgba(98,230,196,.65)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // centre line
    ctx.strokeStyle = 'rgba(255,255,255,.05)';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
  }
}

