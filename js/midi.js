// ── MIDI output: clock, notes ────────────────────────────────────
// Web MIDI is optional. Everything degrades quietly if it is absent.

const CLOCK = 0xf8;
const START = 0xfa;
const CONTINUE = 0xfb;
const STOP = 0xfc;

export class MidiOut {
  constructor() {
    this.access = null;
    this.outputs = [];
    this.inputs = [];
    this.output = null;
    this.outputId = '';
    this.ready = false;
    this.supported = !!(navigator.requestMIDIAccess);
    this.clockOn = false;
    this.notesOn = false;
    this.bpm = 120;
    this.onChange = null;
    this.onCC = null;
    this._clockTimer = null;
    this._nextTick = 0;
    this._tickMs = 5000 / this.bpm; // 24 ppqn
  }

  async enable() {
    if (!this.supported) return false;
    if (this.ready) return true;
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.access.onstatechange = () => this._refresh();
      this._refresh();
      this.ready = true;
      this.onChange?.();
      return true;
    } catch (err) {
      console.warn('MIDI unavailable', err);
      return false;
    }
  }

  _refresh() {
    if (!this.access) return;
    this.outputs = [...this.access.outputs.values()];
    this.inputs = [...this.access.inputs.values()];
    for (const input of this.inputs) {
      input.onmidimessage = (e) => this._onMessage(e);
    }
    if (!this.output || !this.outputs.some(o => o.id === this.output.id)) {
      this.output = this.outputs[0] || null;
      this.outputId = this.output?.id || '';
    }
    this.onChange?.();
  }

  _onMessage(e) {
    const data = e.data;
    if (!data || data.length < 3) return;
    const status = data[0];
    const type = status & 0xf0;
    if (type === 0xb0) {
      this.onCC?.({
        channel: (status & 0x0f) + 1,
        cc: data[1],
        value: data[2] / 127
      });
    }
  }

  select(id) {
    this.outputId = id;
    this.output = this.outputs.find(o => o.id === id) || this.outputs[0] || null;
    this.onChange?.();
  }

  _send(bytes, timeMs) {
    if (!this.output) return;
    try {
      if (timeMs != null) this.output.send(bytes, timeMs);
      else this.output.send(bytes);
    } catch { /* device disappeared */ }
  }

  // ── clock ───────────────────────────────────────────────
  setBpm(bpm) {
    this.bpm = bpm;
    this._tickMs = 5000 / bpm;
    if (this._clockTimer) {
      this.stopClock(false);
      this.startClock();
    }
  }

  startClock(bpm) {
    if (bpm) this.setBpm(bpm);
    if (!this.ready || !this.clockOn) return;
    this.stopClock(false);
    this._send([START]);
    this._nextTick = performance.now() + 5;
    this._clockTimer = setInterval(() => this._clockTick(), 12);
  }

  _clockTick() {
    if (!this.ready || !this.clockOn) return;
    const horizon = performance.now() + 60;
    while (this._nextTick < horizon) {
      this._send([CLOCK], this._nextTick);
      this._nextTick += this._tickMs;
    }
  }

  stopClock(sendMessage = true) {
    if (this._clockTimer) clearInterval(this._clockTimer);
    this._clockTimer = null;
    if (sendMessage) this._send([STOP]);
  }

  // ── notes ───────────────────────────────────────────────
  noteOn(channel, note, velocity, timeMs) {
    this._send([0x90 | ((channel - 1) & 0x0f), note & 0x7f, velocity & 0x7f], timeMs);
  }

  noteOff(channel, note, timeMs) {
    this._send([0x80 | ((channel - 1) & 0x0f), note & 0x7f, 0x40], timeMs);
  }
}
