/**
 * Ridge Rush — Procedural Web Audio Synthesizer
 *
 * Zero external audio assets needed. Unlocks cleanly on first user interaction
 * and handles mute toggles without clicks or pops.
 */

export class SoundEngine {
  constructor(initialMuted = false) {
    this.muted = Boolean(initialMuted);
    this.ctx = null;
    this.masterGain = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.engineOscMain = null;
    this.engineOscSub = null;
    this.noiseBuffer = null;
    this.unlocked = false;
  }

  unlock() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;

      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this._buildGraph();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this.unlocked = true;
      this._applyMasterGain(0.03);
      return true;
    } catch {
      return false;
    }
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.42;
    this.masterGain.connect(ctx.destination);

    // Continuous engine synthesizer (sawtooth + triangle -> lowpass -> gain)
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 180;
    this.engineFilter.Q.value = 2.4;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOscMain = ctx.createOscillator();
    this.engineOscMain.type = 'sawtooth';
    this.engineOscMain.frequency.value = 52;

    this.engineOscSub = ctx.createOscillator();
    this.engineOscSub.type = 'triangle';
    this.engineOscSub.frequency.value = 26;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.65;

    this.engineOscMain.connect(this.engineFilter);
    this.engineOscSub.connect(subGain);
    subGain.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOscMain.start();
    this.engineOscSub.start();

    // Pre-generate short white-noise buffer for landings & crash crunch
    const length = Math.floor(ctx.sampleRate * 0.45);
    this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  _isReady() {
    return Boolean(this.ctx && this.ctx.state === 'running' && this.masterGain);
  }

  _applyMasterGain(rampSec = 0.04) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.muted ? 0 : 0.42;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, rampSec);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._applyMasterGain(0.03);
    return this.muted;
  }

  isMuted() {
    return this.muted;
  }

  updateEngine({ rpm = 0, throttle = false, active = false, outOfFuel = false }) {
    if (!this._isReady() || !this.engineGain) return;
    const now = this.ctx.currentTime;
    if (!active || outOfFuel || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const clampedRpm = Math.max(0, Math.min(1, rpm));
    const baseFreq = 46 + clampedRpm * 112 + (throttle ? 12 : 0);
    const cutoff = 160 + clampedRpm * 620 + (throttle ? 220 : 0);
    const volume = throttle ? 0.16 + clampedRpm * 0.09 : 0.055 + clampedRpm * 0.04;

    this.engineOscMain.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.engineOscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);
    this.engineGain.gain.setTargetAtTime(volume, now, 0.06);
  }

  playCoin(value = 5) {
    if (!this._isReady() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const basePitch = value >= 100 ? 880 : value >= 25 ? 740 : 620;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(basePitch, now);
    osc.frequency.setValueAtTime(basePitch * 1.32, now + 0.055);
    if (value >= 100) {
      osc.frequency.setValueAtTime(basePitch * 1.66, now + 0.11);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (value >= 100 ? 0.28 : 0.19));

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  playFuel() {
    if (!this._isReady() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = [392, 523.25, 659.25];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.26, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.22);
    });
  }

  playFlip() {
    if (!this._isReady() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.22, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.25);
    });
  }

  playLanding(intensity = 0.5) {
    if (!this._isReady() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const power = Math.max(0.15, Math.min(1, intensity));

    // Sub thump
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110 + power * 30, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.14);
    g.gain.setValueAtTime(0.28 * power, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.18);

    // Filtered gravel thud
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 320 + power * 380;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.18 * power, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.14);
    }
  }

  playCrash() {
    if (!this._isReady() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(620, now);
      filter.frequency.exponentialRampToValueAtTime(140, now + 0.35);
      filter.Q.value = 1.2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.45, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      src.connect(filter);
      filter.connect(ng);
      ng.connect(this.masterGain);
      src.start(now);
      src.stop(now + 0.42);
    }

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.32);
    g.gain.setValueAtTime(0.32, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.38);
  }

  playLowFuelBeep() {
    if (!this._isReady() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(520, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.075, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playClick() {
    if (!this._isReady() || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(460, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.045);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }
}
