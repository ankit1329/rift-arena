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
      // footsteps: heel click + body thump (+ surface character). Loud enough to locate enemies by ear.
      case 'step': N({ f: 140 + Math.random() * 60, type: 'lowpass', dur: 0.1, vol: 0.6 }); N({ f: 1800 + Math.random() * 600, q: 2, dur: 0.03, vol: 0.28 }); N({ f: 5000, type: 'highpass', dur: 0.05, vol: 0.05, at: 0.02 }); break;
      case 'stepMetal': N({ f: 180, type: 'lowpass', dur: 0.09, vol: 0.5 }); T({ type: 'triangle', f: 900 + Math.random() * 300, f1: 600, dur: 0.07, vol: 0.12 }); N({ f: 3200, q: 3, dur: 0.04, vol: 0.25 }); break;
      case 'stepIce': N({ f: 150, type: 'lowpass', dur: 0.08, vol: 0.45 }); N({ f: 4500, type: 'highpass', dur: 0.09, vol: 0.14 }); T({ f: 2400 + Math.random() * 800, dur: 0.04, vol: 0.05 }); break;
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
      case 'ping': T({ f: 1250, dur: 0.08, vol: 0.16 }); T({ f: 1870, dur: 0.14, vol: 0.14, at: 0.07 }); break;
      case 'pingEnemy': T({ type: 'square', f: 1480, dur: 0.07, vol: 0.1 }); T({ type: 'square', f: 1480, dur: 0.07, vol: 0.1, at: 0.11 }); T({ f: 990, dur: 0.16, vol: 0.12, at: 0.2 }); break;
      // push-to-talk key press / release: short headset clicks
      case 'radioOn': N({ f: 2500, q: 4, dur: 0.04, vol: 0.18 }); T({ type: 'square', f: 1750, dur: 0.05, vol: 0.05, at: 0.02 }); break;
      case 'radioOff': N({ f: 1800, q: 4, dur: 0.05, vol: 0.14 }); T({ type: 'square', f: 1200, dur: 0.04, vol: 0.04, at: 0.015 }); break;
      case 'uplink': T({ f: 600, dur: 0.15, vol: 0.18 }); T({ f: 900, dur: 0.25, vol: 0.18, at: 0.1 }); break;
      case 'medal': T({ type: 'triangle', f: 990, dur: 0.12, vol: 0.18 }); T({ type: 'triangle', f: 1480, dur: 0.2, vol: 0.18, at: 0.08 }); break;
      case 'spin': T({ type: 'sawtooth', f: 60, f1: 220, dur: 0.45, vol: 0.08 }); break;
      case 'respawn': T({ f: 400, f1: 900, dur: 0.4, vol: 0.18 }); break;
      case 'heartbeat': T({ f: 62, f1: 45, dur: 0.12, vol: 0.5 }); T({ f: 55, f1: 40, dur: 0.14, vol: 0.4, at: 0.18 }); break;
      case 'shield': T({ f: 2500, dur: 0.04, vol: 0.1 }); break;
      // ---- announcer stingers (short musical hits) ----
      case 'sting_kill': T({ type: 'square', f: 523, dur: 0.12, vol: 0.12 }); T({ type: 'square', f: 784, dur: 0.22, vol: 0.12, at: 0.08 }); break;
      case 'sting_multi': for (const [f, at] of [[392, 0], [494, 0], [587, 0], [784, 0.12], [988, 0.12]]) { T({ type: 'sawtooth', f, dur: 0.3, vol: 0.07, at }); } T({ f: 98, f1: 49, dur: 0.35, vol: 0.5 }); break;
      case 'sting_epic': T({ f: 70, f1: 38, dur: 0.9, vol: 0.8 }); N({ f: 300, f1: 60, type: 'lowpass', dur: 0.8, vol: 0.5 }); for (const f of [196, 247, 294]) T({ type: 'sawtooth', f, dur: 1.0, vol: 0.06, attack: 0.05, at: 0.05 }); break;
      case 'sting_up': [523, 659, 784, 1047].forEach((f, i) => T({ type: 'triangle', f, dur: 0.18, vol: 0.14, at: i * 0.07 })); break;
      case 'sting_down': [784, 622, 523, 415].forEach((f, i) => T({ type: 'triangle', f, dur: 0.2, vol: 0.12, at: i * 0.08 })); break;
      case 'sting_warn': T({ type: 'square', f: 440, dur: 0.12, vol: 0.1 }); T({ type: 'square', f: 415, dur: 0.12, vol: 0.1, at: 0.16 }); break;
      case 'sting_power': T({ type: 'sawtooth', f: 110, f1: 440, dur: 0.5, vol: 0.1 }); [440, 554, 659, 880].forEach((f, i) => T({ f, dur: 0.4, vol: 0.12, at: 0.15 + i * 0.05 })); break;
      case 'fanfare': [[523, 0, 0.15], [523, 0.16, 0.15], [523, 0.32, 0.15], [659, 0.48, 0.5], [587, 1.0, 0.18], [659, 1.2, 0.18], [784, 1.4, 0.8]].forEach(([f, at, dur]) => { T({ type: 'sawtooth', f, dur, vol: 0.08, at }); T({ type: 'square', f: f / 2, dur, vol: 0.05, at }); }); T({ f: 65, f1: 40, dur: 1.2, vol: 0.5, at: 1.4 }); break;
      case 'trombone': [[392, 0, 0.45], [370, 0.5, 0.45], [349, 1.0, 0.45], [330, 1.5, 1.2]].forEach(([f, at, dur]) => T({ type: 'sawtooth', f, f1: at > 1.4 ? 300 : f * 0.97, dur, vol: 0.09, attack: 0.05, at })); break;
      case 'tick': T({ type: 'square', f: 1400, dur: 0.04, vol: 0.08 }); break;      default: break;
    }
  }
  say(text) { announcer.line(text, 'calm', 1); }
}

export const sfx = new Sfx();

// ---------------- announcer ----------------
// Varied lines, per-event delivery and a musical stinger; picks the most natural voice the browser offers.
const LINES = {
  first_blood: { s: 'sting_epic', st: 'epic', p: 4, t: ['First blood!', 'And that is first blood!', 'First blood is drawn!'] },
  double: { s: 'sting_multi', st: 'hype', p: 4, t: ['Double kill!', 'Ooh, two for one!', 'Double trouble!'] },
  triple: { s: 'sting_multi', st: 'hype', p: 5, t: ['Triple kill!', 'Three down! Wow!', 'Hat trick!'] },
  quad: { s: 'sting_multi', st: 'hype', p: 6, t: ['Quad kill! Unbelievable!', 'Four! Quad kill!'] },
  rampage: { s: 'sting_epic', st: 'hype', p: 7, t: ['Rampage!', 'Absolute rampage!', 'Okay, somebody stop them!'] },
  spree: { s: 'sting_up', st: 'hype', p: 4, t: ['Killing spree!', "You're on fire!", 'Three in a row! Nice!'] },
  unstoppable: { s: 'sting_warn', st: 'epic', p: 5, t: ["Unstoppable! You're wanted. Everyone can see you now.", "Unstoppable! There's a bounty on your head!"] },
  godlike: { s: 'sting_epic', st: 'epic', p: 6, t: ['Godlike!', 'Godlike. Is this even fair?'] },
  legendary: { s: 'sting_epic', st: 'epic', p: 7, t: ['Legendary!', 'Ten in a row. Legendary!'] },
  shutdown: { s: 'sting_kill', st: 'hype', p: 4, t: ['Shutdown!', 'Streak denied!', 'Not today!'] },
  revenge: { s: 'sting_kill', st: 'hype', p: 3, t: ['Revenge!', 'Payback!', 'Sweet, sweet revenge!'] },
  headshot: { s: null, st: 'hype', p: 1, t: ['Headshot!', 'Boom! Headshot!', 'Right between the eyes!'] },
  lead_taken: { s: 'sting_up', st: 'hype', p: 3, t: ["You've taken the lead!", "Yes! You're in first place!"] },
  lead_lost: { s: 'sting_down', st: 'warn', p: 3, t: ["You've lost the lead!", "Someone's ahead of you!"] },
  round: { s: 'sting_epic', st: 'epic', p: 5, t: ['Round {n}.', 'Round {n}. Get ready.'] },
  final_round: { s: 'sting_epic', st: 'epic', p: 5, t: ['Final round!', 'This is it. Final round!'] },
  match_point: { s: 'sting_warn', st: 'epic', p: 5, t: ['Match point!', 'Match point. Everything on the line!'] },
  fight: { s: null, st: 'hype', p: 5, t: ['Fight!', 'Go!', 'Engage!'] },
  last_ten: { s: 'sting_warn', st: 'warn', p: 3, t: ['Ten seconds remaining!', 'Ten seconds. Make it count!'] },
  uplink_moved: { s: null, st: 'calm', p: 2, t: ['Uplink relocated to {zone}.', 'The uplink has moved to {zone}.'] },
  uplink_yours: { s: 'sting_up', st: 'calm', p: 2, t: ['Uplink secured.', 'You hold the uplink.'] },
  spawn_quad: { s: 'sting_power', st: 'epic', p: 2, t: ['Overcharge is up for grabs. On the lava island!', 'Double damage has spawned!'] },
  spawn_minigun: { s: 'sting_power', st: 'epic', p: 2, t: ['The Hellstorm is online. Top of the Citadel!', 'Hellstorm available. Who wants it?'] },
  spawn_mega: { s: 'sting_power', st: 'calm', p: 2, t: ['Mega health is out on the ice.'] },
  got_quad: { s: 'sting_power', st: 'hype', p: 4, t: ['Overcharge! Double damage!', 'Overcharged. Go wild!'] },
  got_minigun: { s: 'sting_power', st: 'hype', p: 4, t: ['Hellstorm acquired. Light them up!', 'You have the Hellstorm!'] },
  got_mega: { s: null, st: 'calm', p: 3, t: ['Mega health!'] },
  enemy_power: { s: 'sting_warn', st: 'warn', p: 2, t: ['{name} has the {item}!', 'Warning. {name} grabbed the {item}.'] },
  spotted: { s: 'sting_warn', st: 'warn', p: 2, t: ["You've been spotted!", 'Sonar ping. They can see you!'] },
  round_won: { s: 'sting_up', st: 'hype', p: 6, t: ['Round won!', 'That round is yours!'] },
  round_lost: { s: 'sting_down', st: 'warn', p: 6, t: ['Round lost.', "That round slipped away."] },
  victory: { s: 'fanfare', st: 'epic', p: 9, t: ['Victory! You did it!', 'Victory! You are the champion!', 'And that is a victory! Amazing!'] },
  defeat: { s: 'trombone', st: 'calm', p: 9, t: ['Aww. Defeat.', 'Defeat. Better luck next time!', 'Defeat. But what a show!'] },
};
// hype = bubbly & excited, epic = big dramatic moments, warn = urgent, calm = informative
const STYLES = { hype: { rate: 1.16, pitch: 1.28 }, epic: { rate: 0.96, pitch: 1.12 }, warn: { rate: 1.12, pitch: 1.18 }, calm: { rate: 1.03, pitch: 1.08 } };

class Announcer {
  constructor() {
    this.voice = null; this.busyUntil = 0; this.prio = 0; this.last = {};
    if (window.speechSynthesis) {
      const pick = () => { this.voice = this.pickVoice(); };
      pick();
      speechSynthesis.addEventListener?.('voiceschanged', pick);
    }
  }
  pickVoice() {
    const vs = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
    // Siri-like friendly female assistant voice by default (Siri itself is not exposed to web pages);
    // Edge's neural "Natural" voices are the closest match. Male option available in Settings.
    const female = [/Siri/i, /Ava.*Natural/i, /Aria.*Natural/i, /Jenny.*Natural/i, /Emma.*Natural/i, /Michelle.*Natural/i, /Samantha/i, /Google US English/i, /Libby.*Natural/i, /Sonia.*Natural/i, /Zira/i];
    const male = [/Guy.*Natural/i, /Davis.*Natural/i, /Christopher.*Natural/i, /(Andrew|Brian|Eric|Roger|Steffan|Ryan).*Natural/i, /Google UK English Male/i, /Daniel|Alex/i, /David|Mark/i];
    const prefs = store.settings.voiceGender === 'male' ? male : female;
    for (const re of [...prefs, /Natural.*English \(United States\)/i, /Natural/i]) { const v = vs.find((x) => re.test(x.name)); if (v) return v; }
    return vs[0] || null;
  }  line(text, style = 'calm', prio = 1) {
    if (!store.settings.voice || !window.speechSynthesis) return;
    const now = performance.now();
    if (now < this.busyUntil && prio <= this.prio) return; // something at least as important is talking
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const st = STYLES[style] || STYLES.calm;
      if (this.voice) u.voice = this.voice;
      u.rate = st.rate; u.pitch = st.pitch; u.volume = Math.min(1, store.settings.volume + 0.25);
      this.prio = prio;
      this.busyUntil = now + 450 + text.length * 70;
      const id = (this.seq = (this.seq || 0) + 1);
      u.onend = () => { if (this.seq === id) this.busyUntil = 0; };
      speechSynthesis.speak(u);
    } catch { /* speech not available */ }
  }
  event(key, vars = {}) {
    const d = LINES[key];
    if (!d) return;
    const now = performance.now();
    if (now - (this.last[key] || 0) < 2500 && d.p < 5) return;
    if (now < this.busyUntil && d.p <= this.prio) return;
    this.last[key] = now;
    if (d.s) sfx.play(d.s, null, 0.9);
    let text = d.t[Math.floor(Math.random() * d.t.length)];
    text = text.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
    setTimeout(() => this.line(text, d.st, d.p), d.s ? 140 : 0);
  }
}
export const announcer = new Announcer();