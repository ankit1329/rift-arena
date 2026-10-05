// Procedural WebAudio sound effects (no asset files) with 3D positioning.
import { store } from './storage.js';

class Sfx {
  constructor() {
    this.ctx = null;
    this.listenerPos = [0, 0, 0];
    this.lastVoice = 0;
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.comp = this.ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 4;
    this.master.connect(this.comp).connect(this.ctx.destination);
    this.setVolume(store.settings.volume);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  setVolume(v) { if (this.master) this.master.gain.value = v * 0.8; }
  setListener(pos, fwd) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    this.listenerPos = pos;
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setValueAtTime(pos[0], t); l.positionY.setValueAtTime(pos[1], t); l.positionZ.setValueAtTime(pos[2], t);
      l.forwardX.setValueAtTime(fwd[0], t); l.forwardY.setValueAtTime(fwd[1], t); l.forwardZ.setValueAtTime(fwd[2], t);
      l.upX.setValueAtTime(0, t); l.upY.setValueAtTime(1, t); l.upZ.setValueAtTime(0, t);
    } else {
      l.setPosition(...pos); l.setOrientation(fwd[0], fwd[1], fwd[2], 0, 1, 0);
    }
  }
  out(pos, vol = 1) {
    const g = this.ctx.createGain();
    g.gain.value = vol;
    if (pos) {
      const dx = pos[0] - this.listenerPos[0], dy = pos[1] - this.listenerPos[1], dz = pos[2] - this.listenerPos[2];
      if (dx * dx + dy * dy + dz * dz > 150 * 150) return null;
      const p = this.ctx.createPanner();
      p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 6; p.rolloffFactor = 1.1; p.maxDistance = 200;
      if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; } else p.setPosition(...pos);
      g.connect(p).connect(this.master);
    } else g.connect(this.master);
    return g;
  }
  noiseBurst(dest, { dur = 0.1, f = 1000, f1 = null, q = 1, type = 'bandpass', vol = 0.5, attack = 0.002, at = 0 }) {
    const c = this.ctx, t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const flt = c.createBiquadFilter();
    flt.type = type; flt.frequency.setValueAtTime(f, t); flt.Q.value = q;
    if (f1) flt.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(g).connect(dest);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }
  tone(dest, { type = 'sine', f = 440, f1 = null, dur = 0.1, vol = 0.3, attack = 0.004, at = 0 }) {
    const c = this.ctx, t = c.currentTime + at;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  play(name, pos = null, vol = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const d = this.out(pos, vol);
    if (!d) return;
    const N = (o) => this.noiseBurst(d, o), T = (o) => this.tone(d, o);
    switch (name) {
      case 'rifle': N({ f: 1900, q: 0.7, dur: 0.13, vol: 0.55 }); T({ type: 'square', f: 170, f1: 60, dur: 0.08, vol: 0.22 }); break;
      case 'pistol': N({ f: 2600, q: 0.9, dur: 0.11, vol: 0.6 }); T({ type: 'triangle', f: 320, f1: 90, dur: 0.09, vol: 0.32 }); break;
      case 'smg': N({ f: 3200, q: 0.8, dur: 0.07, vol: 0.38 }); T({ type: 'square', f: 230, f1: 110, dur: 0.05, vol: 0.14 }); break;
      case 'shotgun': N({ f: 1400, f1: 300, type: 'lowpass', dur: 0.4, vol: 0.95 }); T({ f: 130, f1: 40, dur: 0.28, vol: 0.7 }); break;
      case 'sniper': N({ f: 1600, f1: 400, q: 0.6, dur: 0.6, vol: 0.9 }); T({ type: 'sawtooth', f: 1100, f1: 70, dur: 0.45, vol: 0.22 }); T({ f: 90, f1: 40, dur: 0.3, vol: 0.6 }); break;
      case 'rocket': N({ f: 500, f1: 1800, type: 'lowpass', dur: 0.5, vol: 0.6, attack: 0.03 }); T({ type: 'sawtooth', f: 140, f1: 520, dur: 0.3, vol: 0.12 }); break;
      case 'minigun': N({ f: 2800, q: 1, dur: 0.05, vol: 0.32 }); T({ type: 'square', f: 150, f1: 120, dur: 0.04, vol: 0.1 }); break;
      case 'explosion': N({ f: 1200, f1: 60, type: 'lowpass', dur: 1.4, vol: 1, attack: 0.005 }); T({ f: 90, f1: 28, dur: 0.9, vol: 0.9 }); N({ f: 3000, f1: 500, type: 'bandpass', dur: 0.3, vol: 0.3 }); break;
      case 'hit': T({ type: 'square', f: 1500, dur: 0.045, vol: 0.13 }); break;
      case 'headshot': T({ type: 'square', f: 2100, dur: 0.05, vol: 0.16 }); T({ type: 'sine', f: 3100, dur: 0.12, vol: 0.18, at: 0.02 }); break;
      case 'kill': T({ f: 880, dur: 0.12, vol: 0.3 }); T({ f: 1320, dur: 0.22, vol: 0.3, at: 0.08 }); T({ type: 'triangle', f: 1760, dur: 0.3, vol: 0.15, at: 0.14 }); break;
      case 'hurt': T({ type: 'sawtooth', f: 140, f1: 70, dur: 0.16, vol: 0.25 }); N({ f: 500, type: 'lowpass', dur: 0.12, vol: 0.4 }); break;
      case 'step': N({ f: 260 + Math.random() * 120, type: 'lowpass', dur: 0.07, vol: 0.22 }); break;
      case 'stepIce': N({ f: 3500, type: 'highpass', dur: 0.05, vol: 0.06 }); N({ f: 300, type: 'lowpass', dur: 0.06, vol: 0.15 }); break;
      case 'jump': N({ f: 1200, type: 'highpass', dur: 0.08, vol: 0.08 }); break;
      case 'land': N({ f: 220, type: 'lowpass', dur: 0.14, vol: 0.4 }); break;
      case 'slide': N({ f: 900, f1: 300, type: 'bandpass', dur: 0.5, vol: 0.18, attack: 0.03 }); break;
      case 'pad': T({ f: 180, f1: 1000, dur: 0.4, vol: 0.32 }); N({ f: 600, f1: 3000, dur: 0.35, vol: 0.2 }); break;
      case 'tele': T({ type: 'sawtooth', f: 1400, f1: 180, dur: 0.5, vol: 0.12 }); T({ f: 300, f1: 1600, dur: 0.5, vol: 0.22 }); break;
      case 'pickup': T({ f: 660, dur: 0.1, vol: 0.22 }); T({ f: 880, dur: 0.1, vol: 0.22, at: 0.06 }); T({ f: 1320, dur: 0.18, vol: 0.22, at: 0.12 }); break;
      case 'power': T({ type: 'sawtooth', f: 220, dur: 0.6, vol: 0.12 }); T({ f: 440, dur: 0.5, vol: 0.2, at: 0.05 }); T({ f: 660, dur: 0.6, vol: 0.2, at: 0.12 }); T({ f: 990, dur: 0.7, vol: 0.18, at: 0.2 }); break;
      case 'weaponPickup': N({ f: 3000, type: 'highpass', dur: 0.05, vol: 0.2 }); N({ f: 1500, dur: 0.08, vol: 0.2, at: 0.1 }); T({ f: 520, dur: 0.15, vol: 0.15, at: 0.1 }); break;
      case 'reload': N({ f: 3500, type: 'highpass', dur: 0.04, vol: 0.25 }); N({ f: 2200, dur: 0.06, vol: 0.25, at: 0.35 }); N({ f: 4000, type: 'highpass', dur: 0.05, vol: 0.3, at: 0.7 }); break;
      case 'empty': N({ f: 5000, type: 'highpass', dur: 0.03, vol: 0.2 }); break;
      case 'switch': N({ f: 3000, type: 'highpass', dur: 0.04, vol: 0.12 }); T({ type: 'triangle', f: 400, dur: 0.05, vol: 0.06 }); break;
      case 'melee': N({ f: 700, f1: 2400, q: 1.2, dur: 0.16, vol: 0.35 }); break;
      case 'meleeHit': N({ f: 400, type: 'lowpass', dur: 0.15, vol: 0.7 }); T({ f: 160, f1: 60, dur: 0.12, vol: 0.4 }); break;
      case 'grenadeThrow': N({ f: 900, f1: 300, dur: 0.18, vol: 0.18 }); break;
      case 'bounce': T({ type: 'triangle', f: 700 + Math.random() * 200, dur: 0.05, vol: 0.18 }); break;
      case 'lava': N({ f: 3000, type: 'highpass', dur: 0.35, vol: 0.35 }); T({ type: 'sawtooth', f: 90, f1: 60, dur: 0.2, vol: 0.12 }); break;
      case 'ability': T({ f: 300, f1: 1200, dur: 0.3, vol: 0.25 }); T({ type: 'triangle', f: 600, f1: 2400, dur: 0.25, vol: 0.12, at: 0.05 }); break;
      case 'blink': T({ type: 'sine', f: 2400, f1: 300, dur: 0.22, vol: 0.28 }); N({ f: 5000, type: 'highpass', dur: 0.15, vol: 0.18 }); break;
      case 'leap': N({ f: 300, f1: 2000, type: 'lowpass', dur: 0.5, vol: 0.6 }); T({ type: 'sawtooth', f: 100, f1: 300, dur: 0.3, vol: 0.15 }); break;
      case 'heal': T({ f: 520, dur: 0.3, vol: 0.2 }); T({ f: 780, dur: 0.35, vol: 0.2, at: 0.08 }); T({ f: 1040, dur: 0.45, vol: 0.2, at: 0.16 }); break;
      case 'scan': T({ f: 1800, f1: 600, dur: 0.9, vol: 0.2 }); T({ f: 900, f1: 300, dur: 1.1, vol: 0.12, at: 0.1 }); break;
      case 'cloak': T({ type: 'sine', f: 1500, f1: 200, dur: 0.5, vol: 0.2 }); break;
      case 'fortify': T({ type: 'square', f: 110, dur: 0.4, vol: 0.12 }); T({ f: 220, f1: 440, dur: 0.4, vol: 0.2 }); break;
      case 'beep': T({ f: 880, dur: 0.12, vol: 0.25 }); break;
      case 'go': T({ f: 1320, dur: 0.35, vol: 0.3 }); T({ f: 660, dur: 0.35, vol: 0.2 }); break;
      case 'chat': T({ f: 1200, dur: 0.05, vol: 0.08 }); break;
      case 'uplink': T({ f: 600, dur: 0.15, vol: 0.18 }); T({ f: 900, dur: 0.25, vol: 0.18, at: 0.1 }); break;
      case 'medal': T({ type: 'triangle', f: 990, dur: 0.12, vol: 0.18 }); T({ type: 'triangle', f: 1480, dur: 0.2, vol: 0.18, at: 0.08 }); break;
      case 'spin': T({ type: 'sawtooth', f: 60, f1: 220, dur: 0.45, vol: 0.08 }); break;
      case 'respawn': T({ f: 400, f1: 900, dur: 0.4, vol: 0.18 }); break;
      case 'heartbeat': T({ f: 62, f1: 45, dur: 0.12, vol: 0.5 }); T({ f: 55, f1: 40, dur: 0.14, vol: 0.4, at: 0.18 }); break;
      case 'shield': T({ f: 2500, dur: 0.04, vol: 0.1 }); break;
      default: break;
    }
  }
  say(text) {
    if (!store.settings.voice || !window.speechSynthesis) return;
    const t = performance.now();
    if (t - this.lastVoice < 900) return;
    this.lastVoice = t;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.05; u.pitch = 0.55; u.volume = Math.min(1, store.settings.volume + 0.2);
      speechSynthesis.speak(u);
    } catch { /* ignore */ }
  }
}

export const sfx = new Sfx();
