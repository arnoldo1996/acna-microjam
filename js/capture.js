// ── master capture front-end ────────────────────────────────────

export class Capture {
  constructor(ctx) {
    this.ctx = ctx;
    this.node = null;
    this.ready = false;
    this._resolve = null;
  }

  async init() {
    await this.ctx.audioWorklet.addModule(
      new URL('../worklets/capture-processor.js', import.meta.url)
    );
    this.node = new AudioWorkletNode(this.ctx, 'capture-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      channelCount: 2,
      channelCountMode: 'explicit'
    });
    this.node.port.onmessage = (e) => {
      if (e.data && e.data.type === 'captured') {
        const resolve = this._resolve;
        this._resolve = null;
        if (resolve) resolve(e.data);
      }
    };
    this.ready = true;
  }

  start(seconds) {
    if (this.node) this.node.port.postMessage({ type: 'start', seconds });
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.node) return resolve(null);
      this._resolve = resolve;
      this.node.port.postMessage({ type: 'stop' });
    });
  }
}
