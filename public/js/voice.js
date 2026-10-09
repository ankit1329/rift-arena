// Push-to-talk voice chat: WebRTC peer-to-peer mesh (at most 7 peers), mixed through the game's
// WebAudio graph. Team radio is flat and band-limited; proximity voice is positional and fades out by 30 m.
// The server (server/voice.js) tells us who we may send to; we only ever send our mic to those peers.
import { sfx } from './audio.js';
import { store, save } from './storage.js';

// Keys the game already uses - can't be bound to push-to-talk.
export const RESERVED_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyC', 'ControlLeft', 'ControlRight',
  'KeyR', 'KeyG', 'KeyE', 'KeyQ', 'KeyT', 'KeyZ', 'Enter', 'NumpadEnter', 'Tab', 'Escape', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'MetaLeft', 'MetaRight', 'AltLeft', 'AltRight']);
// Mouse side buttons can be bound too: e.button 3 = "Mouse4" (back), 4 = "Mouse5" (forward).
// Left/right/middle click are game controls (fire, aim, ping).
export const MOUSE_CODES = { 3: 'Mouse4', 4: 'Mouse5' };
export function keyLabel(code) {
  if (!code) return '—';
  if (code === 'Mouse4') return 'Mouse 4 (back)';
  if (code === 'Mouse5') return 'Mouse 5 (forward)';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code.replace(/(Left|Right)$/, ' $1');
}

const PROX_REF = 3, PROX_MAX = 30; // proximity voice: full volume within 3 m, silent at 30 m
const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };

export class Voice {
  constructor(socket, hooks) {
    this.socket = socket;
    this.hooks = hooks; // { toast, posOf(id), nameOf(id), isTeams(), typing(), onChange() }
    this.peers = new Map(); // id -> peer
    this.myId = 0;
    this.inRoom = false; this.joined = false;
    this.ice = null;
    this.mic = null; // MediaStreamTrack
    this.micPending = null;
    this.talkBits = 0; // 1 = team, 2 = proximity
    this.perm = { t: [], p: [] };
    this.talking = {}; // id -> 'r' | '3' | 'f' (who we're hearing right now)
    this.muted = new Set();
    this.vols = new Map(); // per-player voice volume (0-2), this room only
    this.binding = false; // settings is capturing a key
    this.nag = 0;
    socket.on('vc:peers', (ids) => this.setPeers(ids));
    socket.on('vc:sig', (m) => this.onSignal(m).catch((e) => console.warn('[voice] signal', e)));
    socket.on('vc:perm', (p) => { this.perm = { t: p.t || [], p: p.p || [] }; this.applySend(); });
    socket.on('vc:talk', (t) => this.onTalk(t || {}));
    socket.on('disconnect', () => this.leaveRoom());
    addEventListener('keydown', (e) => { if (!e.repeat) this.input(e.code, true, e.target); }, { capture: true });
    addEventListener('keyup', (e) => this.input(e.code, false, e.target), { capture: true });
    // side buttons: also stop them from triggering browser back/forward while bound to voice
    const mouse = (e, down) => {
      const code = MOUSE_CODES[e.button];
      if (!code || !this.isBound(code)) return;
      e.preventDefault();
      if (down !== null) this.input(code, down, e.target);
    };
    addEventListener('mousedown', (e) => mouse(e, true), { capture: true });
    addEventListener('mouseup', (e) => mouse(e, false), { capture: true });
    addEventListener('auxclick', (e) => mouse(e, null), { capture: true });
    addEventListener('blur', () => this.setTalk(0));
  }

  get enabled() { return !!store.settings.vcOn && 'RTCPeerConnection' in window; }

  // ---------------- room membership ----------------
  async enterRoom(myId) {
    this.myId = myId;
    this.inRoom = true;
    if (!this.enabled || this.joined) return;
    this.joined = true;
    if (!this.ice) {
      this.ice = await new Promise((res) => {
        const fallback = setTimeout(() => res([{ urls: 'stun:stun.l.google.com:19302' }]), 4000);
        this.socket.emit('vc:ice', {}, (s) => { clearTimeout(fallback); res(Array.isArray(s) && s.length ? s : [{ urls: 'stun:stun.l.google.com:19302' }]); });
      });
    }
    if (this.joined && this.inRoom) this.socket.emit('vc:join');
    // permission already granted earlier: open the mic quietly so the first press is instant
    if (store.settings.vcMic === true && !this.mic) this.ensureMic(false);
  }
  leaveRoom() {
    this.inRoom = false;
    this.setTalk(0);
    if (this.joined && this.socket.connected) this.socket.emit('vc:leave');
    this.joined = false;
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    this.perm = { t: [], p: [] }; this.talking = {}; this.muted.clear(); this.vols.clear();
    this.hooks.onChange?.();
  }
  // Settings toggled voice chat on/off.
  setEnabled(on) {
    store.settings.vcOn = on; save();
    if (!on) { const r = this.inRoom, id = this.myId; this.leaveRoom(); this.inRoom = r; this.myId = id; this.releaseMic(); }
    else if (this.inRoom) this.enterRoom(this.myId);
  }

  // ---------------- microphone ----------------
  // ask = true when the player explicitly asked (button / key press): report failures.
  async ensureMic(ask = true) {
    if (this.mic && this.mic.readyState === 'live') return true;
    if (this.micPending) return this.micPending;
    this.micPending = (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('unsupported'), { name: 'NotSupportedError' });
        const stream = await navigator.mediaDevices.getUserMedia(MIC);
        this.mic = stream.getAudioTracks()[0];
        this.mic.addEventListener('ended', () => { this.mic = null; this.applySend(); });
        store.settings.vcMic = true; save();
        this.applySend();
        return true;
      } catch (e) {
        if (ask) {
          store.settings.vcMic = false; save();
          const blocked = e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
          this.hooks.toast?.(blocked ? 'Microphone blocked - allow it in the browser (address bar) and turn it on in Settings › Voice chat'
            : e?.name === 'NotFoundError' ? 'No microphone found' : 'Microphone unavailable here');
        }
        return false;
      } finally { this.micPending = null; this.hooks.onChange?.(); }
    })();
    return this.micPending;
  }
  releaseMic() {
    if (this.mic) { this.mic.stop(); this.mic = null; }
    this.applySend();
  }
  setMicEnabled(on) {
    if (on) return this.ensureMic(true);
    store.settings.vcMic = false; save();
    this.releaseMic();
    return Promise.resolve(false);
  }

  // ---------------- push-to-talk ----------------
  isBound(code) { return code === store.settings.vcTeamKey || code === store.settings.vcProxKey; }
  // A talk key or mouse side button went down / up.
  input(code, down, target) {
    const s = store.settings;
    if (this.binding || !this.inRoom || !this.enabled) return;
    const bit = code === s.vcTeamKey ? 1 : code === s.vcProxKey ? 2 : 0;
    if (!bit) return;
    if (down && (/^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName) || this.hooks.typing?.())) return;
    if (!down) { this.setTalk(this.talkBits & ~bit); return; }
    if (bit === 1 && !this.hooks.isTeams?.()) { this.hint(`No teams in Free For All - hold ${keyLabel(s.vcProxKey)} to talk to players nearby`); return; }
    if (s.vcMic === false) { this.hint('Microphone is off - turn it on in Settings › Voice chat'); return; }
    this.setTalk(this.talkBits | bit);
    if (!this.mic) this.ensureMic(true).then((ok) => { if (!ok) this.setTalk(0); });
  }
  hint(text) { const t = performance.now(); if (t - this.nag > 4000) { this.nag = t; this.hooks.toast?.(text); } }
  setTalk(bits) {
    if (bits === this.talkBits) return;
    const was = this.talkBits;
    this.talkBits = bits;
    if (this.joined) this.socket.emit('vc:talk', bits);
    this.applySend();
    if (sfx.ctx) {
      if (bits && !was) sfx.play('radioOn', null, 0.6);
      else if (!bits && was) sfx.play('radioOff', null, 0.6);
    }
    this.hooks.onChange?.();
  }
  // Route the mic only to peers the server allows for the channel(s) being held.
  applySend() {
    const allow = new Set();
    if (this.talkBits & 1) this.perm.t.forEach((id) => allow.add(id));
    if (this.talkBits & 2) this.perm.p.forEach((id) => allow.add(id));
    for (const peer of this.peers.values()) {
      const track = this.mic && allow.has(peer.id) ? this.mic : null;
      if (peer.sender && peer.sentTrack !== track) {
        peer.sentTrack = track;
        peer.sender.replaceTrack(track).catch(() => { peer.sentTrack = undefined; });
      }
    }
  }

  // ---------------- peers / signalling ----------------
  setPeers(ids) {
    if (!this.joined) return;
    const want = new Set(ids);
    for (const id of [...this.peers.keys()]) if (!want.has(id)) this.closePeer(id);
    for (const id of ids) if (!this.peers.has(id)) this.makePeer(id);
  }
  sig(to, data) { this.socket.emit('vc:sig', { to, data }); }
  makePeer(id) {
    const pc = new RTCPeerConnection({ iceServers: this.ice || [] });
    const peer = { id, pc, sender: null, sentTrack: undefined, queue: [], mode: null, nodes: null, el: null };
    this.peers.set(id, peer);
    pc.onicecandidate = (e) => { if (e.candidate) this.sig(id, { c: e.candidate.toJSON() }); };
    pc.ontrack = (e) => this.attach(peer, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      // the lower id makes offers, including ICE restarts after a network change
      if (pc.connectionState === 'failed' && this.myId < id) this.offer(peer, true);
    };
    if (this.myId < id) {
      peer.sender = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      this.offer(peer, false);
    }
    return peer;
  }
  async offer(peer, restart) {
    try {
      const o = await peer.pc.createOffer(restart ? { iceRestart: true } : undefined);
      await peer.pc.setLocalDescription(o);
      this.sig(peer.id, { sdp: peer.pc.localDescription.toJSON() });
    } catch (e) { console.warn('[voice] offer', e); }
  }
  async onSignal({ from, data }) {
    if (!this.joined || !data) return;
    const peer = this.peers.get(from) || this.makePeer(from);
    const pc = peer.pc;
    if (data.sdp) {
      await pc.setRemoteDescription(data.sdp);
      if (data.sdp.type === 'offer') {
        const tr = pc.getTransceivers().find((t) => t.receiver.track?.kind === 'audio') || pc.getTransceivers()[0];
        tr.direction = 'sendrecv';
        peer.sender = tr.sender; peer.sentTrack = undefined;
        await pc.setLocalDescription(await pc.createAnswer());
        this.sig(from, { sdp: pc.localDescription.toJSON() });
      }
      for (const c of peer.queue.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      this.applySend();
    } else if (data.c) {
      if (pc.remoteDescription) await pc.addIceCandidate(data.c).catch(() => {});
      else peer.queue.push(data.c);
    }
  }
  closePeer(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    try { peer.pc.close(); } catch { /* already closed */ }
    if (peer.nodes) { try { peer.nodes.src.disconnect(); peer.nodes.out.disconnect(); } catch { /* ignore */ } }
    if (peer.el) { peer.el.srcObject = null; }
    delete this.talking[id];
  }

  // ---------------- playback ----------------
  bus() {
    const ctx = sfx.ctx;
    if (!ctx) return null;
    if (!this.out || this.out.context !== ctx) {
      this.out = ctx.createGain();
      this.out.connect(ctx.destination); // voice skips the SFX compressor and has its own volume
      this.setVolume(store.settings.vcVol);
    }
    return this.out;
  }
  setVolume(v) { if (this.out) this.out.gain.value = v; }
  attach(peer, stream) {
    // Chrome only feeds a remote WebRTC stream into WebAudio while a media element is also consuming it.
    peer.el = new Audio(); peer.el.muted = true; peer.el.srcObject = stream; peer.el.play().catch(() => {});
    peer.stream = stream;
    this.wire(peer);
  }
  wire(peer) {
    if (peer.nodes || !peer.stream) return;
    const out = this.bus();
    if (!out) return; // AudioContext not unlocked yet; retried from update()
    const ctx = sfx.ctx;
    const src = ctx.createMediaStreamSource(peer.stream);
    const gain = ctx.createGain(); // per-player mute
    const mk = () => { const g = ctx.createGain(); g.gain.value = 0; return g; };
    const radio = mk(), flat = mk(), prox = mk();
    // radio: band-limited + light saturation so team comms sound like a headset
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 320;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3400;
    const sat = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 127.5 - 1; curve[i] = Math.tanh(x * 1.6) / Math.tanh(1.6); }
    sat.curve = curve;
    const panner = ctx.createPanner();
    Object.assign(panner, { panningModel: 'HRTF', distanceModel: 'linear', refDistance: PROX_REF, maxDistance: PROX_MAX, rolloffFactor: 1 });
    const merge = ctx.createGain();
    src.connect(gain);
    gain.connect(hp).connect(lp).connect(sat).connect(radio).connect(merge);
    gain.connect(flat).connect(merge);
    gain.connect(panner).connect(prox).connect(merge);
    merge.connect(out);
    peer.nodes = { src, gain, radio, flat, prox, panner, out: merge };
    this.applyMode(peer);
    this.applyGain(peer.id);
  }
  applyMode(peer) {
    const n = peer.nodes;
    if (!n) return;
    const t = sfx.ctx.currentTime, m = peer.mode;
    n.radio.gain.setTargetAtTime(m === 'r' ? 1.15 : 0, t, 0.03);
    n.flat.gain.setTargetAtTime(m === 'f' ? 0.9 : 0, t, 0.03);
    n.prox.gain.setTargetAtTime(m === '3' ? 1.4 : 0, t, 0.03);
  }
  onTalk(map) {
    const prev = this.talking;
    this.talking = map;
    for (const peer of this.peers.values()) {
      const m = map[peer.id] || null;
      if (m === peer.mode) continue;
      // keep the previous route ~0.3 s after release so the last syllable isn't clipped
      if (!m) { const old = peer.mode; setTimeout(() => { if (!this.talking[peer.id] && peer.mode === old) { peer.mode = null; this.applyMode(peer); } }, 300); continue; }
      peer.mode = m;
      this.applyMode(peer);
      if (m === 'r' && prev[peer.id] !== 'r' && !this.muted.has(peer.id)) sfx.play('radioOn', null, 0.35);
    }
    this.hooks.onChange?.();
  }
  setMuted(id, mute) {
    if (mute) this.muted.add(id); else this.muted.delete(id);
    this.applyGain(id);
    this.hooks.onChange?.();
  }
  volumeOf(id) { return this.vols.get(id) ?? 1; }
  setPeerVolume(id, v) { this.vols.set(id, Math.max(0, Math.min(2, v))); this.applyGain(id); }
  applyGain(id) { const n = this.peers.get(id)?.nodes; if (n) n.gain.gain.value = this.muted.has(id) ? 0 : this.volumeOf(id); }
  // Called every frame: positional voices follow the speaker.
  update() {
    for (const peer of this.peers.values()) {
      if (!peer.nodes) { this.wire(peer); continue; }
      if (peer.mode !== '3') continue;
      const p = this.hooks.posOf?.(peer.id);
      if (!p) continue;
      const pn = peer.nodes.panner;
      if (pn.positionX) { pn.positionX.value = p[0]; pn.positionY.value = p[1]; pn.positionZ.value = p[2]; } else pn.setPosition(p[0], p[1], p[2]);
    }
  }
  // For the HUD: everyone we can currently hear, plus our own state.
  status() {
    const list = Object.entries(this.talking).map(([id, m]) => ({ id: +id, mode: m, muted: this.muted.has(+id) }));
    return { me: this.talkBits, mic: !!this.mic, list };
  }
  peerIds() { return [...this.peers.keys()]; }
  connected(id) { const s = this.peers.get(id)?.pc.connectionState; return s === 'connected'; }
}
