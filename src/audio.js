// WebAudio synth only — no audio files.
export class Audio {
  constructor() { this.ctx = null; this.master = null; this.enabled = true; this.roll = null; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
      this.ctx = new C(); this.master = this.ctx.createGain(); this.master.gain.value = 0.7; this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 1; const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate); const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
      // continuous rolling noise
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 300; f.Q.value = 0.8;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(this.master); src.start();
      this.roll = { f, g };
    } catch (e) { this.ctx = null; }
  }
  setEnabled(v) { this.enabled = v; if (!v && this.roll) this.roll.g.gain.value = 0; }
  _ok() { return this.ctx && this.enabled; }
  setRoll(speed, surf) {
    if (!this._ok() || !this.roll) return;
    const t = this.ctx.currentTime;
    const sp = Math.min(speed / 12, 1);
    const sand = surf === 'sand';
    this.roll.g.gain.setTargetAtTime(speed > 0.3 ? (sand ? 0.18 : 0.10) * Math.pow(sp, 0.7) : 0, t, 0.05);
    this.roll.f.frequency.setTargetAtTime((sand ? 700 : 180) + sp * (sand ? 600 : 500), t, 0.08);
  }
  tone(freq, dur, type = 'sine', vol = 0.3, slide = 0, delay = 0) {
    if (!this._ok()) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  noiseBurst(dur, freq, vol = 0.3, q = 1, type = 'bandpass') {
    if (!this._ok()) return;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  hit(power) { this.tone(180 + power * 120, 0.12, 'triangle', 0.35, -90); this.noiseBurst(0.06, 2500, 0.15 + power * 0.2); }
  bounce(p) { const v = Math.min(1, p / 12); this.tone(320 + Math.random() * 60, 0.07, 'sine', 0.08 + 0.22 * v, -120); this.noiseBurst(0.04, 1800, 0.05 + 0.15 * v); }
  clunk() { this.tone(140, 0.18, 'sine', 0.5, -80); this.tone(90, 0.25, 'triangle', 0.4, -40, 0.03); this.noiseBurst(0.08, 600, 0.3); }
  jingle() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.28, 'triangle', 0.22, 0, 0.12 + i * 0.09)); this.tone(1319, 0.6, 'sine', 0.2, 0, 0.5); }
  splash() { this.noiseBurst(0.5, 900, 0.5, 0.6, 'lowpass'); this.tone(240, 0.3, 'sine', 0.2, -150); }
  bonk() { this.tone(210, 0.15, 'square', 0.18, -120); this.noiseBurst(0.05, 900, 0.2); }
  miss() { this.tone(300, 0.22, 'triangle', 0.22, -140); this.tone(220, 0.3, 'triangle', 0.2, -100, 0.16); }
  ui() { this.tone(660, 0.07, 'square', 0.08, 120); }
  tick() { this.tone(740, 0.045, 'square', 0.045, 80); }
  whoosh() { this.noiseBurst(0.35, 500, 0.2, 0.4, 'bandpass'); }
}
