// Game engine: rendering, remote players, network events, camera.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { World, raycastWorld, rayHitPlayer } from '/shared/physics.js';
import { CHARACTERS, WEAPONS, HELD_IDS, MODES, PICKUPS, TEAM_COLORS, RULES, SCORE } from '/shared/constants.js';
import { COSMETICS } from '/shared/cosmetics.js';
import { UPLINKS, MAP_NAME, onIce, PICKUP_SPOTS, terrainHeight } from '/shared/map.js';
import { WorldView } from './worldview.js';
import { Effects } from './effects.js';
import { Hud, esc, hex } from './hud.js';
import { LocalPlayer, Input } from './player.js';
import { Pings } from './pings.js';
import { buildCharacter, animateCharacter, setHeldWeapon, disposeObject } from './models.js';
import { sfx, announcer } from '../audio.js';
import { store } from '../storage.js';

const WEAPON_IDS = HELD_IDS; // snapshot wire codes: guns, then knife / grenade
const INTERP = 0.1;
const meleeName = (id) => COSMETICS.melee.find((m) => m.id === id)?.name ?? 'Combat Knife';
const BIG_MEDALS = new Set(['FIRST BLOOD', 'DOUBLE KILL', 'TRIPLE KILL', 'QUAD KILL', 'RAMPAGE', 'KILLING SPREE', 'UNSTOPPABLE', 'GODLIKE', 'LEGENDARY', 'SHUTDOWN']);
const MEDAL_VOICE = { 'FIRST BLOOD': 'first_blood', 'DOUBLE KILL': 'double', 'TRIPLE KILL': 'triple', 'QUAD KILL': 'quad', RAMPAGE: 'rampage', 'KILLING SPREE': 'spree', UNSTOPPABLE: 'unstoppable', GODLIKE: 'godlike', LEGENDARY: 'legendary', SHUTDOWN: 'shutdown' }; // only your own big moments are voiced

class Remote {
  constructor(game, info) {
    this.game = game;
    this.id = info.id;
    this.info = info;
    this.buf = [];
    this.state = { x: 0, y: -100, z: 0, yaw: 0, pitch: 0, fl: 0, w: 0, hp: 100, crouch: false };
    this.alive = false;
    this.deadT = 0;
    this.stepDist = 0;
    this.lastShotAt = -10;
    this.reloadT = 0; this.meleeT = 0;
    this.prev = null;
    this.build();
  }
  build() {
    if (this.model) this.dispose();
    const teamVisor = this.info.team ? TEAM_COLORS[this.info.team] : undefined;
    this.model = buildCharacter(this.info.character, { visor: teamVisor, cosmetics: this.info.cos });
    this.cosKey = JSON.stringify(this.info.cos || null);
    this.model.root.visible = false;
    this.game.scene.add(this.model.root);
    this.char = this.info.character;
    this.team = this.info.team;
    // nameplate
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    this.plateCanvas = c;
    this.plateTex = new THREE.CanvasTexture(c);
    this.plateTex.colorSpace = THREE.SRGBColorSpace;
    this.plate = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.plateTex, transparent: true, depthTest: false, depthWrite: false }));
    this.plate.scale.set(1.6, 0.4, 1);
    this.plate.position.y = 2.35;
    this.plate.renderOrder = 20;
    this.model.root.add(this.plate);
    this.plateKey = '';
    // shield bubble
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1.15, 20, 14), new THREE.MeshBasicMaterial({ color: 0x7df9ff, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.bubble.position.y = 0.95; this.bubble.scale.y = 1.15; this.bubble.visible = false;
    this.model.root.add(this.bubble);
    // x-ray ghost (sonar)
    this.ghost = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 1.0, 4, 8), new THREE.MeshBasicMaterial({ color: 0xff3d5a, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false }));
    this.ghost.position.y = 0.9; this.ghost.renderOrder = 30; this.ghost.visible = false;
    this.model.root.add(this.ghost);
    this.quadGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.game.world.TEX.glowDot, color: 0xc23dff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.quadGlow.scale.setScalar(2.4); this.quadGlow.position.y = 1.1; this.quadGlow.visible = false;
    this.model.root.add(this.quadGlow);
    this.cloakApplied = -1;
  }
  setInfo(info) {
    const rebuild = info.character !== this.char || info.team !== this.team || JSON.stringify(info.cos || null) !== this.cosKey;
    this.info = info;
    if (rebuild) { this.build(); this.plateKey = ''; }
  }
  drawPlate(teammate) {
    const hp = this.state.hp;
    const talking = !!this.game.voiceTalking?.(this.id);
    const key = `${this.info.name}|${teammate}|${Math.ceil(hp / 10)}|${talking}`;
    if (key === this.plateKey) return;
    this.plateKey = key;
    const g = this.plateCanvas.getContext('2d');
    g.clearRect(0, 0, 256, 64);
    g.font = '600 26px "Chakra Petch", sans-serif';
    g.textAlign = 'center';
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.fillText(this.info.name, 129, 30);
    g.fillStyle = teammate ? '#9dffc4' : '#ffffff';
    g.fillText(this.info.name, 128, 28);
    if (talking) {
      // speaker glyph left of the name while this player is on voice
      const x = 128 - g.measureText(this.info.name).width / 2 - 22;
      g.fillStyle = '#7df9ff';
      g.beginPath(); g.moveTo(x - 9, 14); g.lineTo(x - 3, 14); g.lineTo(x + 4, 8); g.lineTo(x + 4, 30); g.lineTo(x - 3, 24); g.lineTo(x - 9, 24); g.closePath(); g.fill();
      g.strokeStyle = '#7df9ff'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(x + 6, 19, 6, -0.9, 0.9); g.stroke();
      g.beginPath(); g.arc(x + 6, 19, 11, -0.9, 0.9); g.stroke();
    }
    if (teammate) {
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(64, 40, 128, 9);
      g.fillStyle = '#3dff8b'; g.fillRect(65, 41, 126 * Math.max(0, Math.min(1, hp / CHARACTERS[this.info.character].hp)), 7);
    }
    this.plateTex.needsUpdate = true;
  }
  push(e, t) {
    const [id, x, y, z, yaw, pitch, fl, w, hp] = e;
    const alive = !!(fl & 1);
    if (alive && !this.alive) {
      // (re)appeared: snap
      this.buf = [];
      this.deadT = 0;
    }
    if (!alive && this.alive) { this.deadT = 0; }
    this.alive = alive;
    this.buf.push({ t, x, y, z, yaw, pitch, fl, w, hp });
    if (this.buf.length > 30) this.buf.shift();
  }
  sample(rt) {
    const b = this.buf;
    if (!b.length) return null;
    if (rt <= b[0].t) return b[0];
    for (let i = b.length - 2; i >= 0; i--) {
      if (b[i].t <= rt) {
        const a = b[i], c = b[i + 1];
        const k = Math.min(1, (rt - a.t) / Math.max(0.001, c.t - a.t));
        let dy = c.yaw - a.yaw;
        while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
        const far = Math.hypot(c.x - a.x, c.z - a.z) > 8; // teleport/blink: no lerp
        return { x: far ? c.x : a.x + (c.x - a.x) * k, y: far ? c.y : a.y + (c.y - a.y) * k, z: far ? c.z : a.z + (c.z - a.z) * k, yaw: a.yaw + dy * k, pitch: a.pitch + (c.pitch - a.pitch) * k, fl: c.fl, w: c.w, hp: c.hp };
      }
    }
    return b[b.length - 1];
  }
  update(dt, rt) {
    const g = this.game;
    const s = this.sample(rt);
    if (s) {
      const st = this.state;
      const vx = (s.x - st.x) / Math.max(dt, 1e-3), vz = (s.z - st.z) / Math.max(dt, 1e-3);
      if (this.alive && st.y > -50 && (s.fl & 4) && !(s.fl & 8)) {
        this.stepDist += Math.hypot(s.x - st.x, s.z - st.z);
        const sprint = !!(s.fl & 2048), crouch = !!(s.fl & 2);
        if (this.stepDist > (sprint ? 2.8 : 2.2)) {
          this.stepDist = 0;
          // crouch-walking is silent; Phantom's steps are almost inaudible
          let vol = crouch ? 0 : sprint ? 1 : 0.7;
          if (this.info.character === 'phantom') vol *= 0.12;
          if (vol > 0 && Math.hypot(s.x - g.camera.position.x, s.z - g.camera.position.z) < 45) sfx.play(g.stepSound(s.x, s.y, s.z), [s.x, s.y + 0.1, s.z], vol);
        }
      }
      st.vx = vx; st.vz = vz;
      Object.assign(st, s);
      st.crouch = !!(s.fl & 2);
    }
    const st = this.state;
    const m = this.model;
    const visible = st.y > -50 && (this.alive || this.deadT < 2.6);
    m.root.visible = visible;
    if (!visible) return;
    m.root.position.set(st.x, st.y - (this.alive ? 0 : Math.max(0, this.deadT - 1.6) * 0.8), st.z);
    m.root.rotation.y = st.yaw;
    const wid = WEAPON_IDS[st.w] || 'rifle';
    setHeldWeapon(m, wid);
    if (!this.alive) this.deadT += dt;
    this.reloadT = st.fl & 1024 ? this.reloadT + dt : 0;
    this.meleeT = Math.max(0, this.meleeT - dt * 2.5);
    const sy = Math.sin(st.yaw), cy = Math.cos(st.yaw);
    const fwd = (st.vx || 0) * -sy + (st.vz || 0) * -cy, side = (st.vx || 0) * cy + (st.vz || 0) * -sy;
    animateCharacter(m, {
      dt, speed: Math.hypot(st.vx || 0, st.vz || 0), crouch: st.crouch, onGround: !!(st.fl & 4), slide: !!(st.fl & 8), pitch: st.pitch,
      dead: !this.alive, deadT: this.deadT, fwdSpeed: fwd, sideSpeed: side, reloadT: this.reloadT, meleeT: this.meleeT, spinning: !!(st.fl & 512),
    });
    const c = g.clock();
    const teammate = g.isTeammate(this);
    // cloak
    const cloaked = !!(st.fl & 16) && this.alive;
    const cloakLevel = cloaked ? (teammate ? 0.35 : 0.07) : 1;
    if (this.cloakApplied !== cloakLevel) {
      this.cloakApplied = cloakLevel;
      for (const k in m.mats) { m.mats[k].transparent = cloakLevel < 1; m.mats[k].opacity = cloakLevel; m.mats[k].needsUpdate = true; }
      if (m.weapon) m.weapon.visible = cloakLevel >= 0.3;
    }
    this.bubble.visible = this.alive && !!(st.fl & (256 | 128));
    if (this.bubble.visible) {
      this.bubble.material.color.set(st.fl & 256 ? 0x7df9ff : 0x3d7bff);
      this.bubble.material.opacity = 0.12 + Math.sin(performance.now() / 120) * 0.05;
    }
    this.quadGlow.visible = this.alive && !!(st.fl & 32) && !cloaked;
    const scanned = g.local.fx.scan > c && !teammate && this.alive;
    this.ghost.visible = scanned;
    this.plate.visible = this.alive && (teammate || g.mode === 'menu') && !cloaked;
    if (this.plate.visible) this.drawPlate(teammate);
    if (st.fl & 64 && this.alive && Math.random() < dt * 20) g.effects.trail(new THREE.Vector3(st.x, st.y + 0.3, st.z), 0xffe14d, 0.25, 0.4);
    if (this.alive && this.trailUntil > performance.now() / 1000 && !(st.fl & 4)) { for (let i = 0; i < 2; i++) g.effects.trail(new THREE.Vector3(st.x + (Math.random() - 0.5) * 0.3, st.y + 0.5, st.z + (Math.random() - 0.5) * 0.3), i ? 0xffd23d : 0xff5a1f, 0.45, 0.5); }
    if (this.alive && (st.fl & 16) && Math.random() < dt * 6) g.effects.trail(new THREE.Vector3(st.x + (Math.random() - 0.5) * 0.6, st.y + Math.random() * 1.8, st.z + (Math.random() - 0.5) * 0.6), 0xd7b8ff, 0.12, 0.6);
  }
  muzzleWorld() {
    const v = new THREE.Vector3();
    const m = this.model.weapon?.userData.muzzle;
    if (m && this.model.root.visible) { this.model.root.updateMatrixWorld(true); m.getWorldPosition(v); }
    else v.set(this.state.x, this.state.y + 1.4, this.state.z);
    return v;
  }
  dispose() {
    this.game.scene.remove(this.model.root);
    this.plate.material.map = null;
    this.plateTex.dispose();
    disposeObject(this.model.root);
  }
}

export class Game {
  constructor(canvas, net) {
    this.canvas = canvas;
    this.net = net;
    const q = store.settings.quality;
    this.quality = q;
    const r = new THREE.WebGLRenderer({ canvas, antialias: q !== 'low', powerPreference: 'high-performance', stencil: false });
    r.setPixelRatio(Math.min(devicePixelRatio, q === 'high' ? 1.5 : q === 'medium' ? 1.25 : 0.85));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = q !== 'low';
    r.shadowMap.type = THREE.PCFShadowMap;
    r.autoClear = false;
    this.renderer = r;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(store.settings.fov, 1, 0.05, 1500);
    this.camera.rotation.order = 'YXZ';
    this.vmScene = new THREE.Scene();
    this.vmCamera = new THREE.PerspectiveCamera(62, 1, 0.01, 20);
    this.vmScene.add(new THREE.HemisphereLight(0xc8d8ff, 0x403040, 1.6));
    const vl = new THREE.DirectionalLight(0xffe0c8, 2.2); vl.position.set(-1, 2, 1); this.vmScene.add(vl);
    this.phys = new World();
    this.world = new WorldView(this.scene, q);
    this.effects = new Effects(this.scene, q);
    this.hud = new Hud();
    this.pings = new Pings(this);
    this.input = new Input(canvas);
    this.local = new LocalPlayer(this);
    this.players = new Map();
    this.roster = new Map(); // id -> info
    this.mode = 'menu';
    this.meId = 0;
    this.offset = null;
    this.ping = 0;
    this.rows = null;
    this.uplink = null;
    this.teamScores = null;
    this.projectiles = new Map();
    this.settings = null;
    this.round = 1; this.rounds = 3;
    this.liveAt = 0; this.endsAt = 0;
    this.lastCount = -1;
    this.frameDt = 0.016;
    this.fps = 60; this.fpsAcc = 0; this.fpsN = 0;
    this.deathInfo = null;
    this.shotPings = new Map();
    this.setupComposer();
    this.resize();
    addEventListener('resize', () => this.resize());
    this.bindNet();
    this.last = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  setupComposer() {
    if (this.quality !== 'high') { this.composer = null; return; }
    const c = new EffectComposer(this.renderer);
    const main = new RenderPass(this.scene, this.camera);
    const vm = new RenderPass(this.vmScene, this.vmCamera);
    vm.clear = false; vm.clearDepth = true;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.38, 1.25) // threshold above sunlit surfaces: only emissives glow;
    c.addPass(main); c.addPass(vm); c.addPass(this.bloom); c.addPass(new OutputPass());
    this.composer = c;
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = w / h; this.vmCamera.updateProjectionMatrix();
    if (this.composer) this.composer.setSize(w, h);
    this.effects.add.setScale(h * this.renderer.getPixelRatio());
    this.effects.norm.setScale(h * this.renderer.getPixelRatio());
    this.w = w; this.h = h;
  }

  clock() { return performance.now() / 1000 + (this.offset ?? 0); }
  isTeams() { return this.settings && MODES[this.settings.mode]?.teams; }
  myTeam() { return this.roster.get(this.meId)?.team; }
  isTeammate(r) { return this.isTeams() && r.info.team && r.info.team === this.myTeam(); }
  teamColor(p) {
    if (!p) return '#fff';
    if (this.isTeams() && p.team) return p.team === 'red' ? '#ff6b78' : '#6ba6ff';
    return p.id === this.meId ? '#7df9ff' : '#ffffff';
  }
  onIceAt(x, z) { return onIce(x, z); }
  stepSound(x, y, z) {
    const terrain = terrainHeight(x, z);
    if (y > terrain + 0.25) return 'stepMetal';
    return onIce(x, z) ? 'stepIce' : 'step';
  }
  flash(color) {
    const f = this.hud.el['hurt-flash'];
    f.style.background = `radial-gradient(ellipse at center, transparent 30%, ${color}88 100%)`;
    f.style.transition = 'none'; f.style.opacity = '0.9';
    requestAnimationFrame(() => { f.style.transition = 'opacity 0.5s'; f.style.opacity = '0'; setTimeout(() => { f.style.background = ''; }, 500); });
  }
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h };
  }
  hittableEnemies() {
    const out = [];
    for (const r of this.players.values()) if (r.alive && r.state.y > -50 && !this.isTeammate(r)) out.push(r);
    return out;
  }

  // ---------------- roster / match lifecycle ----------------
  setRoster(players) {
    for (const p of players) {
      this.roster.set(p.id, p);
      if (p.id === this.meId) continue;
      const r = this.players.get(p.id);
      if (r) r.setInfo({ ...r.info, ...p });
      else if (this.mode === 'match') this.players.set(p.id, new Remote(this, p));
    }
    for (const [id, r] of this.players) if (!players.some((p) => p.id === id)) { r.dispose(); this.players.delete(id); }
  }

  startMatch(init, meId) {
    this.meId = meId;
    this.mode = 'match';
    this.settings = init.settings;
    this.round = init.round; this.rounds = init.rounds;
    this.liveAt = init.liveAt; this.endsAt = init.endsAt;
    this.offset = init.clock - performance.now() / 1000;
    // keep remote models across rounds; just reset their interpolation state
    for (const r of this.players.values()) { r.buf = []; r.alive = false; r.deadT = 99; }
    this.setRoster(init.players);
    for (const p of init.players) if (p.id !== meId && !this.players.has(p.id)) this.players.set(p.id, new Remote(this, p));
    init.pickups.forEach((p, i) => this.world.setPickup(i, p.a, p.r));
    this.world.clearDrops();
    for (const d of init.drops) this.world.addDrop(d);
    init.barrels.forEach((a, i) => { this.world.setBarrel(i, a); this.phys.barrels[i].alive = a; });
    for (const p of this.projectiles.values()) this.scene.remove(p.mesh);
    this.projectiles.clear();
    this.uplink = init.uplink;
    this.local.alive = false;
    this.deathInfo = null;
    this.pings.clear();
    const me = this.roster.get(meId);
    if (me) { this.local.character = me.character; this.hud.setCharacter(me.character); }
    document.getElementById('hud').classList.add('active');
    this.input.active = true;
    this.lastCount = -1;
  }

  endMatch() {
    this.mode = 'menu';
    this.pings.clear();
    this.local.alive = false;
    for (const r of this.players.values()) r.dispose();
    this.players.clear();
    for (const p of this.projectiles.values()) this.scene.remove(p.mesh);
    this.projectiles.clear();
    this.world.setUplink(null);
    this.world.clearDrops();
    this.hud.scoreboard(false);
    this.hud.death(false);
    this.hud.closeChat();
    this.input.unlock();
    this.input.active = false;
    this.input.exitFullscreen();
    document.getElementById('hud').classList.remove('active');
  }

  // ---------------- network ----------------
  bindNet() {
    const n = this.net;
    n.on('s', (s) => this.onSnapshot(s));
    n.on('spawn', (sp) => {
      if (this.mode !== 'match') return;
      const info = this.roster.get(sp.id);
      if (info && sp.c) info.character = sp.c;
      if (sp.id === this.meId) {
        this.local.spawn(sp);
        this.hud.setCharacter(this.local.character);
        this.deathInfo = null;
        this.hud.death(false);
        sfx.play('respawn');
      } else {
        const r = this.players.get(sp.id);
        if (r) {
          if (sp.c && sp.c !== r.char) r.setInfo({ ...r.info, character: sp.c });
          r.buf = [{ t: this.clock() - 1, x: sp.x, y: sp.y, z: sp.z, yaw: sp.yaw, pitch: 0, fl: 1 | 4, w: 0, hp: 100 }];
          r.alive = true; r.deadT = 0;
          r.state.x = sp.x; r.state.y = sp.y; r.state.z = sp.z;
        }
        this.effects.column(sp.x, sp.y, sp.z, 0x7df9ff, 25, 3);
      }
    });
    n.on('inv', (inv) => this.local.setInventory(inv));
    n.on('pos', (p) => { const b = this.local.body; b.x = p.x; b.y = p.y; b.z = p.z; b.vx = b.vy = b.vz = 0; });
    n.on('knock', (k) => { const b = this.local.body; b.vx += k.vx; b.vy = Math.max(b.vy, 0) + k.vy; b.vz += k.vz; b.onGround = false; b.jumpCd = 0.2; });
    n.on('shot', (s) => this.onShot(s));
    n.on('hit', (h) => {
      this.hud.hitmarker(h.h, h.k);
      if (h.k) sfx.play('kill');
      else sfx.play(h.h ? 'headshot' : 'hit', null, 0.6);
      this.hud.damageNumber({ x: h.x, y: h.y, z: h.z }, h.d, h.h, h.zn === 2);
    });
    n.on('hurt', (h) => {
      sfx.play(h.w === 'lava' ? 'lava' : 'hurt');
      this.effects.shake = Math.min(0.6, this.effects.shake + h.d / 120);
      if (h.x != null) {
        const dx = h.x - this.local.body.x, dz = h.z - this.local.body.z;
        const ang = Math.atan2(dx, -dz) + this.local.yaw;
        this.hud.damageDir(ang);
      } else this.hud.damageDir(Math.PI);
      this.lastHurtBy = h.f;
    });
    n.on('kill', (k) => this.onKill(k));
    n.on('medal', (m) => {
      const list = m.all && m.all.length ? m.all : [m.n];
      list.forEach((name, i) => setTimeout(() => {
        this.hud.medal(name, i === 0 ? m.p : 0, !BIG_MEDALS.has(name) && name !== 'HEADSHOT');
        if (MEDAL_VOICE[name]) announcer.event(MEDAL_VOICE[name]);
        sfx.play('medal');
      }, i * 250));
      if (m.v) this.hud.medal(`ELIMINATED ${m.v}`, 0, true);
    });
    // Tiered announcements: voice/banner only for essentials, quiet text for useful info, kill-feed lines for the rest.
    n.on('ann', (a) => {
      const me = this.meId;
      const mine = (owner) => (this.isTeams() ? owner === this.myTeam() : owner === me);
      switch (a.kind) {
        case 'uplink': this.hud.announce(a.text, 'info'); sfx.play('uplink', null, 0.35); break;
        case 'uplinkcap': if (mine(a.owner)) { this.hud.announce('Uplink secured', 'good'); sfx.play('uplink', null, 0.3); } break;
        case 'grab': if (a.id !== me) this.hud.feedLine(a.text); break; // own pickups already get a medal + sound
        case 'fb': case 'shutdown': if (a.id === me || a.v === me) this.hud.announce(a.text, 'good'); else this.hud.feedLine(a.text); break;
        case 'streak': if (a.id !== me && a.n === 5) this.hud.announce(a.text, 'warn'); break; // only WANTED matters to others
        default:
          if (a.kind && a.kind.startsWith('spawn:')) { this.hud.announce(a.text, 'info'); sfx.play('power', null, 0.3); }
      }
    });    n.on('boom', (b) => {
      this.effects.explosion(b.x, b.y, b.z, b.r, b.k);
      sfx.play('explosion', [b.x, b.y, b.z], 1);
      const d = Math.hypot(b.x - this.camera.position.x, b.y - this.camera.position.y, b.z - this.camera.position.z);
      this.effects.shake = Math.min(1, this.effects.shake + Math.max(0, 1 - d / 30) * 0.8);
      for (const [id, p] of this.projectiles) if (p.mesh.position.distanceTo(new THREE.Vector3(b.x, b.y, b.z)) < 4) { this.scene.remove(p.mesh); this.projectiles.delete(id); }
    });
    n.on('barrel', (b) => { this.world.setBarrel(b.id, !!b.a); if (this.phys.barrels[b.id]) this.phys.barrels[b.id].alive = !!b.a; });
    n.on('pk', (p) => this.world.setPickup(p.i, !!p.a, p.r));
    n.on('got', (g) => {
      const mine = g.id === this.meId;
      const def = PICKUPS[g.type];
      this.effects.burst(g.x, g.y + 1, g.z, def?.color ?? 0xffffff, 26, 4, 0.6, 0.14, 0);
      if (mine) {
        sfx.play(def?.dur || g.type === 'mega' || g.type === 'w_minigun' ? 'power' : def?.weapon ? 'weaponPickup' : 'pickup');
        this.hud.medal(def ? def.name : 'Item', 0, true);
        if (def?.weapon) this.local.switchTo(def.weapon, true);
      } else sfx.play('pickup', [g.x, g.y, g.z], 0.5);
    });
    n.on('drop', (d) => this.world.addDrop(d));
    n.on('ping', (p) => { if (this.mode === 'match') this.pings.add(p); });
    n.on('dropgone', (d) => this.world.removeDrop(d.id));
    n.on('ab', (a) => this.onAbility(a));
    n.on('melee', (m) => {
      if (m.id === this.meId) return;
      const r = this.players.get(m.id);
      if (r) { r.meleeT = 1; sfx.play('melee', [r.state.x, r.state.y + 1, r.state.z], 0.7); }
    });
    n.on('gthrow', (g) => { if (g.id !== this.meId) { const r = this.players.get(g.id); if (r) sfx.play('grenadeThrow', [r.state.x, r.state.y + 1, r.state.z]); } });
    n.on('gb', (g) => sfx.play('bounce', [g.x, g.y, g.z], 0.8));
    n.on('rl', (r) => { if (r.id !== this.meId) { const p = this.players.get(r.id); if (p) sfx.play('reload', [p.state.x, p.state.y + 1, p.state.z], 0.6); } });
    n.on('scanned', () => { this.spottedUntil = performance.now() / 1000 + 7; sfx.play('shield', null, 0.5); }); // silent: minimap border pulses red
    n.on('scores', (s) => {
      this.rows = s.rows; this.teamRoundWins = s.teamRoundWins; this.streaks = new Map(s.rows.map((r) => [r.id, r.st]));
      // FFA lead changes involving me
      if (!this.isTeams() && this.mode === 'match') {
        const top = [...s.rows].sort((a, b) => b.s - a.s);
        const leader = top[0] && top[0].s > 0 && (!top[1] || top[0].s > top[1].s) ? top[0].id : null;
        if (leader !== this.leader) {
          const t = performance.now() / 1000;
          if (t - (this.leadMsgAt || 0) > 12 && (leader === this.meId || this.leader === this.meId)) { this.leadMsgAt = t; this.hud.announce(leader === this.meId ? 'You took the lead' : 'You lost the lead', leader === this.meId ? 'good' : 'warn'); }
          this.leader = leader;
        }
      }
    });
    n.on('round:start', (r) => {
      this.round = r.round; this.rounds = r.rounds; this.liveAt = r.liveAt; this.endsAt = r.endsAt;
      this.lastCount = -1;
      this.hud.centerMsg(`ROUND ${r.round}`, r.round === r.rounds ? 'FINAL ROUND' : `BEST OF ${r.rounds}`, 2.2);
      const need = Math.ceil(r.rounds / 2);
      const matchPoint = r.rounds > 1 && (this.isTeams() ? Math.max(this.teamRoundWins?.red || 0, this.teamRoundWins?.blue || 0) === need - 1 : (this.rows || []).some((x) => x.rw === need - 1));
      announcer.event(r.round === r.rounds && r.rounds > 1 ? 'final_round' : matchPoint ? 'match_point' : 'round', { n: r.round });
      this.leader = null; this.lastTen = false;
    });
    n.on('left', (l) => { const r = this.players.get(l.id); if (r) { r.dispose(); this.players.delete(l.id); } this.roster.delete(l.id); });
  }

  onSnapshot(s) {
    const local = performance.now() / 1000;
    const sample = s.t - local;
    if (this.offset == null) this.offset = sample;
    else this.offset += (sample - this.offset) * (sample > this.offset ? 0.25 : 0.03);
    if (this.mode !== 'match') return;
    for (const e of s.p) {
      if (e[0] === this.meId) {
        const alive = !!(e[6] & 1);
        if (!alive && this.local.alive) { this.local.alive = false; }
        continue;
      }
      let r = this.players.get(e[0]);
      if (!r) {
        const info = this.roster.get(e[0]);
        if (!info) continue;
        r = new Remote(this, info);
        this.players.set(e[0], r);
      }
      r.push(e, s.t);
    }
    // projectiles
    const seen = new Set();
    for (const [id, kind, x, y, z, owner] of s.pr) {
      seen.add(id);
      if (kind === 0 && owner === this.meId) continue; // my own rockets are drawn by local prediction
      let p = this.projectiles.get(id);
      if (!p) {
        p = { kind, mesh: this.makeProjectile(kind), t0: s.t, p0: new THREE.Vector3(x, y, z), t1: s.t, p1: new THREE.Vector3(x, y, z) };
        p.mesh.position.set(x, y, z);
        this.scene.add(p.mesh);
        this.projectiles.set(id, p);
      } else {
        p.t0 = p.t1; p.p0.copy(p.p1); p.t1 = s.t; p.p1.set(x, y, z);
      }
    }
    for (const [id, p] of this.projectiles) if (!seen.has(id)) { this.scene.remove(p.mesh); this.projectiles.delete(id); }
    this.uplink = s.u;
    this.teamScores = s.ts;
    const me = s.me;
    if (me) {
      this.local.hp = me.hp; this.local.maxHp = me.mhp; this.local.armor = me.ar;
      const prevFx = this.local.fx;
      this.local.fx = me.fx;
      if (prevFx.cloak > this.clock() && me.fx.cloak === undefined) { /* cloak ended */ }
      this.local.abReady = me.ab;
      this.local.respawnIn = me.rs;
      this.local.inv.gr = me.gr;
    }
  }

  // Predicted rocket for the local shooter: appears instantly, flies with the same speed as the server's, stops at walls.
  spawnLocalRocket(o, d) {
    const speed = WEAPONS.rocket.speed;
    const mesh = this.makeProjectile(0);
    const p = new THREE.Vector3(o.x + d.x * 0.6, o.y + d.y * 0.6 - 0.15, o.z + d.z * 0.6);
    mesh.position.copy(p);
    mesh.lookAt(p.clone().sub(d));
    this.scene.add(mesh);
    (this.localRockets ||= []).push({ mesh, p, d: d.clone(), speed, life: 6 });
  }
  updateLocalRockets(dt) {
    if (!this.localRockets?.length) return;
    this.localRockets = this.localRockets.filter((r) => {
      r.life -= dt;
      const step = r.speed * dt;
      const hit = raycastWorld(this.phys, r.p.x, r.p.y, r.p.z, r.d.x, r.d.y, r.d.z, step, { includeInvisible: true });
      let enemyHit = false;
      for (const e of this.hittableEnemies()) if (rayHitPlayer(r.p.x, r.p.y, r.p.z, r.d.x, r.d.y, r.d.z, e.state, step, 0.15)) { enemyHit = true; break; }
      if (hit || enemyHit || r.life <= 0) { this.scene.remove(r.mesh); return false; } // the server's 'boom' draws the explosion
      r.p.addScaledVector(r.d, step);
      r.mesh.position.copy(r.p);
      this.effects.smoke(r.p, 0.35);
      this.effects.trail(r.p, 0xffa040, 0.4, 0.25);
      return true;
    });
  }
  makeProjectile(kind) {
    const R = (this.projRes ||= {
      rocketGeo: new THREE.CylinderGeometry(0.07, 0.07, 0.6, 8), rocketMat: new THREE.MeshStandardMaterial({ color: 0x9aa0b0, metalness: 0.7, roughness: 0.3 }),
      flameMat: new THREE.SpriteMaterial({ map: this.world.TEX.glowDot, color: 0xffa040, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
      nadeGeo: new THREE.SphereGeometry(0.13, 10, 8), nadeMat: new THREE.MeshStandardMaterial({ color: 0x3d4a2a, roughness: 0.6 }),
      blinkMat: new THREE.SpriteMaterial({ map: this.world.TEX.glowDot, color: 0xff2a2a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
    });
    if (kind === 0) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(R.rocketGeo, R.rocketMat);
      body.rotation.x = Math.PI / 2; g.add(body);
      const flame = new THREE.Sprite(R.flameMat);
      flame.scale.setScalar(1.2); flame.position.z = 0.4; g.add(flame);
      return g;
    }
    const m = new THREE.Mesh(R.nadeGeo, R.nadeMat);
    const blink = new THREE.Sprite(R.blinkMat);
    blink.scale.setScalar(0.5); m.add(blink); m.userData.blink = blink;
    return m;
  }

  onShot(s) {
    const def = WEAPONS[s.w];
    if (!def) return;
    const mine = s.id === this.meId;
    const o = new THREE.Vector3(...s.o), d = new THREE.Vector3(...s.d);
    if (!mine) {
      const r = this.players.get(s.id);
      const from = r ? r.muzzleWorld() : o;
      sfx.play(def.sound, [from.x, from.y, from.z], s.w === 'minigun' ? 0.7 : 1);
      this.effects.muzzle(from, s.w, def.tracer ?? 0xffaa55, null, 1.8);
      this.effects.muzzleFx(from, s.w, def.tracer ?? 0xffaa55, s.d ? new THREE.Vector3(s.d[0], s.d[1], s.d[2]) : null);
      if (def.type === 'hitscan') {
        const end = o.clone().addScaledVector(d, s.l || def.range);
        if (def.rail) this.effects.tracer(from, end, def.tracer, 0.06, 0.6, true);
        else this.effects.tracer(from, end, def.tracer ?? 0xffe0a0, 0.022, 0.1);
        if (s.l && s.l < def.range - 1) {
          const h = raycastWorld(this.phys, o.x, o.y, o.z, d.x, d.y, d.z, s.l + 0.5);
          if (h && Math.abs(h.t - s.l) < 0.6) this.effects.impact(end, h.n, def.tracer ?? 0xfff0c0, 5);
        }
      }
      if (r) { r.lastShotAt = performance.now() / 1000; this.shotPings.set(s.id, performance.now() / 1000); }
    }
  }

  onKill(k) {
    const killer = this.roster.get(k.k), victim = this.roster.get(k.v);
    if (victim) this.hud.killfeed(killer, victim, k.w, k.h, this.meId, (p) => this.teamColor(p));
    const r = this.players.get(k.v);
    if (r) {
      r.alive = false; r.deadT = 0;
      const ch = CHARACTERS[r.info.character];
      this.effects.burst(r.state.x, r.state.y + 1, r.state.z, ch.color, 40, 5, 1, 0.16, 4);
    }
    if (k.v === this.meId) {
      this.local.alive = false;
      this.deathInfo = { killer: k.k && k.k !== this.meId ? k.k : null, w: k.w, x: this.local.body.x, y: this.local.body.y, z: this.local.body.z, t: performance.now() / 1000 };
      this.effects.burst(this.local.body.x, this.local.body.y + 1, this.local.body.z, CHARACTERS[this.local.character].color, 40, 5, 1, 0.16, 4);
      sfx.play('hurt');
    }
  }

  onAbility(a) {
    const mine = a.id === this.meId;
    const pos = [a.x, a.y + 1, a.z];
    const info = this.roster.get(a.id);
    const ch = CHARACTERS[info?.character] || CHARACTERS.vanguard;
    switch (a.a) {
      case 'fortify': if (!mine) this.effects.sphereWave(a.x, a.y + 1, a.z, 0x3d7bff, 1.6, 0.6); break;
      case 'cloak': if (!mine) this.effects.burst(a.x, a.y + 1, a.z, 0xd7b8ff, 30, 3, 0.6, 0.12, 0); break;
      case 'blink': if (!mine) { this.effects.burst(a.x, a.y + 1, a.z, 0x3dffef, 30, 4, 0.5, 0.12, 0); this.effects.afterimage(a.x, a.y, a.z, 0x3dffef); } break;
      case 'leap': this.effects.burst(a.x, a.y + 0.2, a.z, 0xff7a2a, 40, 6); this.effects.ring(a.x, a.y + 0.15, a.z, 0xff7a2a, 4, 0.5); { const r = this.players.get(a.id); if (r) r.trailUntil = performance.now() / 1000 + 1.6; } break;
      case 'heal': this.effects.ring(a.x, a.y + 0.2, a.z, 0x3dff8b, 10, 0.8); this.effects.column(a.x, a.y, a.z, 0x3dff8b, 40, 2); break;
      case 'scan': if (!mine) this.effects.sphereWave(a.x, a.y + 1, a.z, 0x00c2ff, 60, 1.4); else this.effects.ring(a.x, a.y + 0.15, a.z, 0x00c2ff, 30, 1.2); break;
    }
    if (!mine) sfx.play(a.a === 'blink' ? 'blink' : a.a === 'leap' ? 'leap' : a.a === 'heal' ? 'heal' : a.a === 'scan' ? 'scan' : a.a === 'cloak' ? 'cloak' : 'fortify', pos, 0.8);
    if (mine) { this.hud.medal(ch.ability.name.toUpperCase(), 0, true); this.selfAbilityFx(a.a); }
  }

  // First-person feedback: an edge wash + one-shot flash/ring in the ability's colour, plus a small FOV kick for movement abilities.
  selfAbilityFx(a) {
    const col = { fortify: '61,123,255', cloak: '190,140,255', blink: '61,255,239', leap: '255,122,42', heal: '61,255,139', scan: '0,194,255' }[a] || '125,249,255';
    const el = document.getElementById('ability-fx');
    el.style.setProperty('--ac', col);
    const flash = el.querySelector('.afx-flash'), ring = el.querySelector('.afx-ring');
    flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    if (a === 'scan' || a === 'heal' || a === 'fortify') { ring.classList.remove('go'); void ring.offsetWidth; ring.classList.add('go'); }
    if (a === 'blink') this.fovKick = 14;
    if (a === 'leap') { this.fovKick = 9; this.effects.shake = Math.min(0.5, this.effects.shake + 0.25); }
    if (a === 'heal') { const b = this.local.body; for (let i = 0; i < 3; i++) setTimeout(() => this.effects.column(b.x, b.y, b.z, 0x3dff8b, 14, 2), i * 120); }
  }

  // ---------------- frame ----------------
  frame() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.frameDt = dt;
    this.fpsAcc += dt; this.fpsN++;
    if (this.fpsAcc > 0.5) { this.fps = Math.round(this.fpsN / this.fpsAcc); this.fpsAcc = 0; this.fpsN = 0; }
    const clock = this.clock();
    this.phys.setTime(clock + this.ping / 2000);
    if (this.mode === 'match') this.updateMatch(dt, clock);
    else this.updateMenuCamera(dt);
    this.world.update(dt, clock, this.phys);
    this.effects.ambient(dt, this.camera.position);
    this.effects.update(dt);
    // sky follows camera
    this.world.sky.position.copy(this.camera.position);
    this.render();
    this.input.endFrame();
  }

  updateMenuCamera(dt) {
    const t = performance.now() / 1000 * 0.05;
    this.camera.position.set(Math.sin(t) * 62, 24 + Math.sin(t * 2.3) * 4, Math.cos(t) * 62);
    this.camera.lookAt(0, 6, 0);
    this.local.vmRoot.visible = false;
    this.hud.el.scope.classList.remove('on');
  }

  updateMatch(dt, clock) {
    const L = this.local;
    const freeze = clock < this.liveAt;
    const canMove = !freeze;
    L.update(dt, this.input, clock, canMove, true);
    // remotes
    const rt = clock - INTERP;
    for (const r of this.players.values()) r.update(dt, rt);
    this.updateLocalRockets(dt);
    // projectiles (extrapolate)
    for (const p of this.projectiles.values()) {
      const span = Math.max(0.01, p.t1 - p.t0);
      const k = (clock - p.t1) / span;
      const target = p.p1.clone().add(p.p1.clone().sub(p.p0).multiplyScalar(Math.min(1.5, Math.max(0, k))));
      if (p.t1 === p.t0) target.copy(p.p1);
      const prev = p.mesh.position.clone();
      p.mesh.position.lerp(target, Math.min(1, dt * 25));
      if (p.kind === 0) {
        const dir = p.p1.clone().sub(p.p0);
        if (dir.lengthSq() > 1e-4) p.mesh.lookAt(p.mesh.position.clone().sub(dir));
        this.effects.smoke(p.mesh.position, 0.35);
        this.effects.trail(p.mesh.position, 0xffa040, 0.4, 0.25);
      } else {
        p.mesh.userData.blink.visible = Math.floor(performance.now() / 150) % 2 === 0;
        p.mesh.rotation.x += dt * 8;
      }
    }
    // camera
    this.updateCamera(dt, clock);
    // HUD
    this.updateHud(dt, clock, freeze);
    // round countdown beeps
    if (freeze) {
      const c = Math.ceil(this.liveAt - clock);
      if (c !== this.lastCount && c <= 3 && c > 0) { this.lastCount = c; sfx.play('beep'); this.hud.centerMsg(String(c), `ROUND ${this.round}`, 0.9); }
    } else if (this.lastCount > 0) {
      this.lastCount = 0;
      sfx.play('go'); this.hud.centerMsg('FIGHT', '', 0.9);
      announcer.event('fight');
    }
    // chat / scoreboard keys
    const inp = this.input;
    if (!this.hud.chatOpen && (inp.hit('Enter') || inp.hit('NumpadEnter'))) { this.hud.openChat(false); }
    else if (!this.hud.chatOpen && inp.hit('KeyT') && this.isTeams()) this.hud.openChat(true);
    if (!this.hud.chatOpen && this.input.locked && L.alive && (inp.hit('KeyZ') || inp.mouse.mPressed)) this.pings.create();
    this.pings.update();
    // listener
    const fwd = new THREE.Vector3(); this.camera.getWorldDirection(fwd);
    sfx.setListener([this.camera.position.x, this.camera.position.y, this.camera.position.z], [fwd.x, fwd.y, fwd.z]);
  }

  updateCamera(dt, clock) {
    const L = this.local, cam = this.camera;
    const s = store.settings;
    const def = L.def;
    if (L.alive) {
      const shake = this.effects.shake;
      cam.position.set(L.body.x, L.body.y + L.eyeH, L.body.z);
      const bobAmt = L.body.onGround ? Math.min(1, Math.hypot(L.body.vx, L.body.vz) / 8) * (1 - L.adsT) : 0;
      cam.position.y += Math.sin(L.bobPhase * 2) * 0.025 * bobAmt - L.landShake;
      cam.rotation.set(L.pitch + L.recoil + (Math.random() - 0.5) * shake * 0.03, L.yaw + L.recoilYaw + (Math.random() - 0.5) * shake * 0.03, L.body.slideT > 0 ? 0.05 : 0);
      const zoom = 1 + (def.zoom - 1) * L.adsT;
      const sprintFov = L.body.sprinting ? (s.autoRun ? 3 : 6) : 0;
      this.fovKick = Math.max(0, (this.fovKick || 0) - dt * 30);
      const fov = (s.fov + sprintFov + this.fovKick) / zoom;
      if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 16); cam.updateProjectionMatrix(); }
      const scoped = L.updateViewmodel(dt, clock);
      this.hud.el.scope.classList.toggle('on', scoped);
    } else {
      // death cam: look at killer from above own corpse
      L.vmRoot.visible = false;
      this.hud.el.scope.classList.remove('on');
      const d = this.deathInfo;
      if (d) {
        const k = Math.min(1, (performance.now() / 1000 - d.t) / 1.2);
        const killer = d.killer ? this.players.get(d.killer) : null;
        const target = killer && killer.alive ? new THREE.Vector3(killer.state.x, killer.state.y + 1.2, killer.state.z) : new THREE.Vector3(d.x, d.y + 0.5, d.z);
        const base = new THREE.Vector3(d.x, d.y + 1.6 + k * 3.5, d.z);
        const away = base.clone().sub(target).setY(0).normalize().multiplyScalar(k * 3);
        if (!isFinite(away.x)) away.set(0, 0, 0);
        cam.position.lerp(base.add(away), Math.min(1, dt * 5));
        const m = new THREE.Matrix4().lookAt(cam.position, target, new THREE.Vector3(0, 1, 0));
        const q = new THREE.Quaternion().setFromRotationMatrix(m);
        cam.quaternion.slerp(q, Math.min(1, dt * 4));
        cam.rotation.setFromQuaternion(cam.quaternion, 'YXZ');
      }
      if (Math.abs(cam.fov - s.fov) > 0.1) { cam.fov = s.fov; cam.updateProjectionMatrix(); }
    }
  }

  updateHud(dt, clock, freeze) {
    const L = this.local, hud = this.hud;
    hud.vitals(L.hp, L.maxHp, L.armor);
    const low = L.alive && L.hp / L.maxHp < 0.3;
    hud.set('vig', document.getElementById('vignette').style, 'background', low ? 'radial-gradient(ellipse at center, transparent 40%, rgba(170,0,25,0.6) 100%)' : '');
    if (low) { this.beatT = (this.beatT || 0) - dt; if (this.beatT <= 0) { this.beatT = 0.85; sfx.play('heartbeat'); } }
    hud.effects(L.fx, clock);
    const activeAb = ['cloak', 'fortify', 'scan', 'phase'].find((k) => L.fx[k] > clock);
    const abEl = document.getElementById('ability-fx');
    const abCls = activeAb ? 'on ' + activeAb : '';
    if (this.abCls !== abCls) {
      this.abCls = abCls; abEl.className = abCls;
      if (activeAb) abEl.style.setProperty('--ac', { fortify: '61,123,255', cloak: '190,140,255', scan: '0,194,255', phase: '61,255,239' }[activeAb]);
    }
    hud.ability(L.abReady, clock, CHARACTERS[L.character].ability.cd);
    hud.weapon(L.cur, L.inv, !!L.reloading, meleeName(this.roster.get(this.meId)?.cos?.melee));
    hud.timer(freeze ? this.liveAt - clock : this.endsAt - clock, this.round, this.rounds, freeze);
    const left = this.endsAt - clock;
    if (!freeze && left < 10.5 && left > 9 && !this.lastTen) { this.lastTen = true; this.hud.announce('10 seconds left', 'warn'); }
    if (!freeze && left < 5.5 && left > 0 && Math.ceil(left) !== this.lastTick) { this.lastTick = Math.ceil(left); sfx.play('tick'); }
    const teams = this.isTeams();
    hud.scoreStrip(this.rows, this.meId, teams, this.teamScores, this.settings?.scoreLimit ?? 2500);
    // crosshair & target name
    const def = L.def;
    const spreadPx = (L.currentSpread(def) / (this.camera.fov * Math.PI / 180)) * this.h * 0.9;
    const o = L.eyePos(), d = L.viewDir();
    let target = null;
    if (L.alive) {
      const wh = raycastWorld(this.phys, o.x, o.y, o.z, d.x, d.y, d.z, 150);
      const maxT = wh ? wh.t : 150;
      let bt = maxT;
      for (const r of this.players.values()) {
        if (!r.alive || r.state.y < -50) continue;
        const h = rayHitPlayer(o.x, o.y, o.z, d.x, d.y, d.z, r.state, bt, 0.1);
        if (h && h.t < bt) { bt = h.t; target = r; }
      }
    }
    const enemyTarget = target && !this.isTeammate(target) && !(target.state.fl & 16);
    const sight = L.vmWeapon?.userData.sight;
    const sightAim = sight && sight.ret !== 'none';
    hud.crosshair(spreadPx, enemyTarget, !L.alive || (sightAim && L.adsT > 0.35), store.settings.crosshair);
    hud.adsReticle(sightAim && sight.ret !== 'scope' && L.alive && L.adsT > 0.7 ? sight.ret : null, hex(def.tracer ?? 0xff3d4a), enemyTarget);
    hud.set('tn', hud.el['target-name'], 'textContent', enemyTarget ? target.info.name : '');
    // uplink
    const u = this.uplink;
    if (u && u.i >= 0) {
      const z = UPLINKS[u.i];
      let color = '#ffffff', status = 'Neutral';
      if (u.c) { color = '#ffd23d'; status = 'Contested'; }
      else if (u.o != null) {
        const mine = teams ? u.o === this.myTeam() : u.o === this.meId;
        color = mine ? '#3dff8b' : '#ff4757';
        status = teams ? (u.o === 'red' ? 'Red holds' : 'Blue holds') : mine ? 'You hold it' : `${this.roster.get(u.o)?.name ?? 'Enemy'} holds`;
      }
      this.world.setUplink(u.i, color);
      hud.uplink(z.name, status, color, u.e - clock);
      const scr = this.project(z.x, z.y + 3, z.z);
      const dist = Math.hypot(z.x - L.body.x, z.z - L.body.z);
      hud.uplinkMarker(L.alive && dist > RULES.uplinkRadius ? scr : null, dist, color);
      this.uplinkColor = color;
    } else { this.world.setUplink(null); hud.uplink(null); hud.uplinkMarker(null); }
    // death screen
    if (!L.alive && this.deathInfo) {
      const k = this.deathInfo.killer ? this.roster.get(this.deathInfo.killer) : null;
      hud.death(true, k?.name, k?.character, L.respawnIn ?? 0, this.deathInfo.w);
    } else hud.death(false);
    // scoreboard
    const showSb = this.input.down('Tab') && !hud.chatOpen;
    hud.scoreboard(showSb, this.rows, this.meId, teams, this.teamScores, { mode: MODES[this.settings?.mode]?.name ?? '', map: MAP_NAME, round: this.round, rounds: this.rounds, trw: this.teamRoundWins });
    // minimap
    const t = performance.now() / 1000;
    const others = [];
    for (const r of this.players.values()) {
      if (!r.alive || r.state.y < -50) continue;
      const mate = this.isTeammate(r);
      const shotAgo = t - (this.shotPings.get(r.id) ?? -10);
      const wanted = !mate && (this.streaks?.get(r.id) || 0) >= 5;
      const visible = mate || wanted || L.fx.scan > clock || (shotAgo < 2 && !(r.state.fl & 16));
      if (!visible) continue;
      others.push({ x: r.state.x, z: r.state.z, color: mate ? '#3dff8b' : wanted ? '#ffd23d' : '#ff4757', ping: !mate && shotAgo < 1 ? shotAgo : 0 });
    }
    const bigs = [];
    for (const p of this.world.pickups) if (p.active && (p.big || p.def.weapon)) bigs.push({ x: p.spot.x, z: p.spot.z, color: hex(p.def.color), weapon: !!p.def.weapon && !p.big });
    this.mmT = (this.mmT || 0) + dt;
    if (this.mmT > 0.08) {
      this.mmT = 0;
      hud.minimap(L.alive ? { x: L.body.x, z: L.body.z, yaw: L.yaw } : null, others, u && u.i >= 0 ? UPLINKS[u.i] : null, this.uplinkColor || '#ffffff', bigs, this.pings.minimap());
    }
    hud.set('spot', hud.el.minimap, 'className', (this.spottedUntil || 0) > performance.now() / 1000 ? 'spotted' : '');
    hud.updateDamageNumbers(dt, (x, y, z) => this.project(x, y, z));
    hud.netinfo(store.settings.showFps, this.fps, this.ping);
  }

  render() {
    const r = this.renderer;
    if (this.composer) {
      this.composer.render();
    } else {
      r.clear();
      r.render(this.scene, this.camera);
      if (this.mode === 'match') { r.clearDepth(); r.render(this.vmScene, this.vmCamera); }
    }
  }
}
