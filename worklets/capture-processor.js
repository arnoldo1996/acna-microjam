// ── master capture (AudioWorklet) ───────────────────────────────
// Passes audio through while writing it into a ring buffer. On stop
// it returns the most recent N seconds as two channel buffers.

class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 0;
    this.captureLen = 0;
    this.write = 0;
    this.capturing = false;
    this.ringL = null;
    this.ringR = null;
    this.port.onmessage = (e) => this.handle(e.data);
  }

  handle(msg) {
    if (msg.type === 'start') {
      const seconds = Math.max(0.25, Math.min(64, msg.seconds ?? 8));
      // one extra second of headroom so the ring never overwrites the take
      this.size = Math.ceil((seconds + 1) * sampleRate);
      this.captureLen = Math.ceil(seconds * sampleRate);
      this.ringL = new Float32Array(this.size);
      this.ringR = new Float32Array(this.size);
      this.write = 0;
      this.capturing = true;
    } else if (msg.type === 'stop') {
      this.capturing = false;
      const n = Math.min(this.captureLen, this.write, this.size);
      if (n <= 0) {
        this.port.postMessage({ type: 'captured', channels: [], sampleRate });
        return;
      }
      const l = new Float32Array(n);
      const r = new Float32Array(n);
      const start = ((this.write - n) % this.size + this.size) % this.size;
      for (let i = 0; i < n; i++) {
        const idx = (start + i) % this.size;
        l[i] = this.ringL[idx];
        r[i] = this.ringR[idx];
      }
      this.port.postMessage({ type: 'captured', channels: [l, r], sampleRate }, [l.buffer, r.buffer]);
    }
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const out = outputs[0];
    const inL = input && input[0];
    const inR = input && (input[1] || input[0]);
    const outL = out[0];
    const outR = out[1] || out[0];
    const frames = outL.length;

    for (let i = 0; i < frames; i++) {
      const l = inL ? inL[i] : 0;
      const r = inR ? inR[i] : 0;
      outL[i] = l;
      if (outR !== outL) outR[i] = r;
      if (this.capturing && this.size) {
        this.ringL[this.write] = l;
        this.ringR[this.write] = r;
        this.write = (this.write + 1) % this.size;
      }
    }
    return true;
  }
}

registerProcessor('capture-processor', CaptureProcessor);
