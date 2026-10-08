// Local player: input, prediction, weapons, viewmodel.
import * as THREE from 'three';
import { makeBody, stepCharacter, raycastWorld, rayHitPlayer, computeBlink } from '/shared/physics.js';
import { WEAPONS, ITEMS, CHARACTERS, MOVE, MELEE, GRENADE } from '/shared/constants.js';
import { TELEPORTERS } from '/shared/map.js';
import { buildWeapon, disposeObject } from './models.js';
import { sfx } from '../audio.js';
import { store } from '../storage.js';

const DT = 1 / 60;
const ZONE_CODE = { body: 0, head: 1, legs: 2 }; // wire format for hit zones
const v3 = new THREE.Vector3();

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.pressed = new Set();
    this.mouse = { l: false, r: false, lPressed: false, rPressed: false, mPressed: false, dx: 0, dy: 0, wheel: 0 };
    this.locked = false;
    this.enabled = true;
    this.canvas = canvas;
    this.active = false; // true while a match is on screen
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (!this.active) return;
      // Esc opens the pause menu (with Keyboard Lock the browser no longer releases the mouse by itself)
      if (e.code === 'Escape' && this.locked) { e.preventDefault(); this.unlock(); return; }
      if (!this.locked) return;
      // Stop browser shortcuts / dialogs from interrupting play (save, print, find, history, bookmarks, help, refresh, devtools menus...)
      const fkey = /^F([1-9]|1[01])$/.test(e.code);
      if (e.ctrlKey || e.metaKey || e.altKey || fkey || ['Tab', 'Space', 'Quote', 'Slash', 'Backspace', 'ContextMenu', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.code)) e.preventDefault();
    }, { capture: true });
    // Alt-key menus on Windows fire on keyup
    addEventListener('keyup', (e) => { if (this.active && this.locked && (e.code === 'AltLeft' || e.code === 'AltRight' || e.code === 'F10')) e.preventDefault(); }, { capture: true });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    addEventListener('blur', () => { this.keys.clear(); this.mouse.l = this.mouse.r = false; });
    addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.mouse.l = true; this.mouse.lPressed = true; }
      if (e.button === 2) { this.mouse.r = true; this.mouse.rPressed = true; }
      if (e.button === 1) { this.mouse.mPressed = true; e.preventDefault(); } // middle click = ping
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouse.l = false; if (e.button === 2) this.mouse.r = false; });
    addEventListener('mousemove', (e) => { if (this.locked) { this.mouse.dx += e.movementX; this.mouse.dy += e.movementY; } });
    addEventListener('wheel', (e) => { if (this.locked) this.mouse.wheel += Math.sign(e.deltaY); }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked) { this.mouse.l = this.mouse.r = false; this.keys.clear(); }
      this.onLockChange?.(this.locked);
    });
  }
  lock() {
    const fail = (e) => this.onLockError?.(e);
    const plain = () => { try { const p2 = this.canvas.requestPointerLock(); if (p2?.catch) p2.catch(fail); } catch (e) { fail(e); } };
    try {
      const p = this.canvas.requestPointerLock({ unadjustedMovement: true });
      if (p?.catch) p.catch((e) => (e?.name === 'NotSupportedError' ? plain() : fail(e)));
    } catch { plain(); }
  }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  // Fullscreen + Keyboard Lock (Chromium) lets the game capture Ctrl/Ctrl+W/F-keys instead of the browser.
  async enterFullscreen() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      if (navigator.keyboard?.lock) await navigator.keyboard.lock();
      this.keyboardLocked = !!navigator.keyboard?.lock;
    } catch { this.keyboardLocked = false; }
  }
  exitFullscreen() {
    try { navigator.keyboard?.unlock?.(); } catch { /* ignore */ }
    this.keyboardLocked = false;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  down(code) { return this.keys.has(code); }
  hit(code) { return this.pressed.has(code); }
  endFrame() { this.pressed.clear(); this.mouse.lPressed = this.mouse.rPressed = this.mouse.mPressed = false; this.mouse.dx = this.mouse.dy = 0; this.mouse.wheel = 0; }
}

function spreadDir(d, spread) {
  if (!spread) return d.clone();
  const u = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
  const up = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const right = new THREE.Vector3().crossVectors(d, up).normalize();
  const u2 = new THREE.Vector3().crossVectors(right, d).normalize();
  return d.clone().addScaledVector(right, Math.cos(u) * r).addScaledVector(u2, Math.sin(u) * r).normalize();
}

export class LocalPlayer {
  constructor(game) {
    this.game = game;
    this.body = makeBody(0, -50, 0);
    this.yaw = 0; this.pitch = 0;
    this.alive = false;
    this.character = 'vanguard';
    this.inv = { w: { rifle: { mag: 30, reserve: 180 }, pistol: { mag: 12, reserve: -1 } }, cur: 'rifle', gr: 2 };
    this.cur = 'rifle'; this.lastWeapon = 'pistol';
    this.lastShot = 0; this.reloading = null; this.reloadUntil = 0; this.switchUntil = 0;
    this.spin = 0; this.ads = false; this.adsT = 0; this.adsToggle = false;
    this.recoil = 0; this.recoilYaw = 0; this.kick = 0;
    this.acc = 0; this.sendT = 0;
    this.eyeH = MOVE.eye;
    this.bobPhase = 0; this.stepDist = 0;
    this.lastMelee = 0; this.meleeT = 0; this.lastGrenade = 0; this.throwT = 0;
    this.fx = {}; this.hp = 100; this.maxHp = 100; this.armor = 0; this.abReady = 0;
    this.lavaFlag = false;
    this.landShake = 0;
    this.buildViewmodel();
  }

  buildViewmodel() {
    const g = this.game;
    this.vmRoot = new THREE.Group();
    g.vmScene.add(this.vmRoot);
    this.vmHolder = new THREE.Group();
    this.vmHolder.scale.setScalar(0.82);
    this.vmRoot.add(this.vmHolder);
    this.setViewWeapon('rifle');
  }
  setViewWeapon(id) {
    if (this.vmWeapon) { this.vmHolder.remove(this.vmWeapon); disposeObject(this.vmWeapon); }
    const ch = CHARACTERS[this.character];
    const skin = this.game.roster?.get(this.game.meId)?.cos?.melee || 'knife';
    this.vmWeapon = buildWeapon(id, true, { skin, tint: ch.color });
    if (id === 'knife') this.vmWeapon.rotation.set(0.75, 0.1, 0.2); // held tip-up, angled in
    // gloved hands
    const glove = new THREE.MeshStandardMaterial({ color: 0x1b2133, roughness: 0.7 });
    const cuff = new THREE.MeshStandardMaterial({ color: ch.color, roughness: 0.4, metalness: 0.3 });
    const hand = (x, y, z, rx) => {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, 0.14), glove); h.position.set(x, y, z); h.rotation.x = rx; this.vmWeapon.add(h);
      const a = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.3), cuff); a.position.set(x * 1.4, y - 0.05, z + 0.2); a.rotation.x = rx; this.vmWeapon.add(a);
    };
    if (id === 'knife') hand(0, -0.02, 0.03, -0.75);
    else if (id === 'grenade') hand(0, -0.07, 0.01, 0.2);
    else { hand(0.0, -0.09, 0.06, 0.3); hand(-0.03, -0.06, id === 'pistol' ? 0.02 : -0.25, 0.1); }
    this.vmHolder.add(this.vmWeapon);
    this.vmId = id; this.vmSkin = skin;
  }

  setInventory(inv) {
    const w = {};
    const t = performance.now() / 1000;
    const firing = t - this.lastShot < 0.5;
    for (const k in inv.w) {
      w[k] = { mag: inv.w[k].mag, reserve: inv.w[k].reserve };
      // shots still in flight aren't counted by the server yet - keep our (lower) prediction
      const old = this.inv.w[k];
      if (old && firing && k === this.cur && old.mag < w[k].mag && old.reserve === w[k].reserve) w[k].mag = old.mag;
    }
    this.inv = { w, cur: inv.cur, gr: inv.gr };
    const recentlySwitched = t < this.switchUntil + 0.3;
    if (!this.has(this.cur)) this.switchTo(this.has(inv.cur) ? inv.cur : 'rifle', true);
    else if (inv.cur !== this.cur && !recentlySwitched && this.has(inv.cur)) this.switchTo(inv.cur, true);
  }

  spawn(sp) {
    this.body = makeBody(sp.x, sp.y, sp.z);
    this.yaw = sp.yaw; this.pitch = 0;
    this.alive = true;
    this.character = sp.c || this.character;
    this.reloading = null; this.spin = 0; this.recoil = 0;
    this.cur = 'rifle';
    this.setViewWeapon('rifle');
    this.switchUntil = performance.now() / 1000 + 0.3;
  }

  get def() { return WEAPONS[this.cur] || ITEMS[this.cur]; }
  // Weapon list (number keys / scroll wheel), FPS-style: 1 rifle, 2 sidearm, 3 knife, 4 grenade (if any left), 5 picked-up weapon
  has(id) { return id === 'knife' ? true : id === 'grenade' ? this.inv.gr > 0 : !!this.inv.w[id]; }
  powerId() { return Object.keys(this.inv.w).find((k) => k !== 'rifle' && k !== 'pistol') || null; }
  slotList() { return ['rifle', 'pistol', 'knife', this.inv.gr > 0 ? 'grenade' : null, this.powerId()].filter(Boolean); }
  speedMul(clock) {
    const ch = CHARACTERS[this.character];
    return ch.speed * (this.def.moveMul || 1) * (this.fx.haste > clock ? 1.35 : 1) * (this.fx.cloak > clock ? 1.15 : 1);
  }

  switchTo(id, silent = false) {
    if (!this.has(id)) return;
    if (id === this.cur && this.vmId === id) return;
    if (id !== this.cur) this.lastWeapon = this.cur;
    this.cur = id;
    this.reloading = null;
    this.spin = 0;
    this.switchUntil = performance.now() / 1000 + 0.32;
    this.setViewWeapon(id);
    if (!silent) { sfx.play('switch'); this.game.net.emit('sw', id); }
  }

  startReload() {
    const st = this.inv.w[this.cur], def = this.def;
    if (!st || !def.reload || this.reloading || st.mag >= def.mag || st.reserve === 0) return;
    this.reloading = this.cur;
    this.reloadUntil = performance.now() / 1000 + def.reload;
    this.game.net.emit('rl');
    sfx.play('reload');
  }

  finishReload() {
    const st = this.inv.w[this.reloading];
    const def = WEAPONS[this.reloading];
    if (st) {
      const take = st.reserve < 0 ? def.mag - st.mag : Math.min(def.mag - st.mag, st.reserve);
      st.mag += take;
      if (st.reserve >= 0) st.reserve -= take;
    }
    this.reloading = null;
  }

  update(dt, input, clock, canMove, inMatch) {
    const t = performance.now() / 1000;
    const game = this.game;
    const s = store.settings;
    // ----- look -----
    if (input.locked && !game.hud.chatOpen) {
      const def = this.def;
      const zoom = 1 + (def.zoom - 1) * this.adsT;
      const sens = 0.0022 * s.sens * (this.adsT > 0.5 ? s.adsSens / Math.sqrt(zoom) : 1);
      this.yaw -= input.mouse.dx * sens;
      this.pitch -= input.mouse.dy * sens * (s.invert ? -1 : 1);
      this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch));
      this.swayX = (this.swayX || 0) * 0.85 + input.mouse.dx * 0.00025;
      this.swayY = (this.swayY || 0) * 0.85 + input.mouse.dy * 0.00025;
    }
    const typing = game.hud.chatOpen;
    const act = this.alive && canMove && !typing && input.locked;
    // ----- movement input -----
    const k = (c) => (act && input.down(c) ? 1 : 0);
    const inp = {
      // jump needs a fresh press (buffered 0.15s so it still lands on time) - no auto bunny-hopping; holding the trigger cancels sprint
      f: k('KeyW') - k('KeyS'), s: k('KeyD') - k('KeyA'), jump: act && t - (this.jumpPressedAt = input.hit('Space') ? t : this.jumpPressedAt || -9) < 0.15, sprint: (s.autoRun ? !(k('ShiftLeft') || k('ShiftRight')) : !!(k('ShiftLeft') || k('ShiftRight'))) && act && !input.mouse.l, // auto-run: Shift walks
      crouch: false, yaw: this.yaw, ads: false,
    };
    // crouch: hold (default) or toggle; C or Ctrl
    const crouchKey = k('KeyC') || k('ControlLeft') || k('ControlRight');
    if (s.toggleCrouch) {
      if (act && (input.hit('KeyC') || input.hit('ControlLeft') || input.hit('ControlRight'))) this.crouchToggle = !this.crouchToggle;
      if (k('Space')) this.crouchToggle = false; // jumping stands you up (sprint+crouch still slides)
      inp.crouch = act && this.crouchToggle;
    }
    else { this.crouchToggle = false; inp.crouch = !!crouchKey; }
    // ADS
    if (act) {
      if (s.toggleAds) { if (input.mouse.rPressed) this.adsToggle = !this.adsToggle; this.ads = this.adsToggle; }
      else this.ads = input.mouse.r;
    } else { this.ads = false; this.adsToggle = false; }
    if (this.reloading || t < this.switchUntil || this.def.item) this.ads = false;
    inp.ads = this.ads;
    this.adsT += ((this.ads ? 1 : 0) - this.adsT) * Math.min(1, dt * 14);

    // ----- physics (fixed step) -----
    if (this.alive) {
      this.acc += Math.min(dt, 0.1);
      const speedMul = this.speedMul(clock);
      while (this.acc >= DT) {
        this.acc -= DT;
        const evs = stepCharacter(game.phys, this.body, inp, DT, { speedMul, noInput: !canMove, accelMul: this.character === 'volt' ? 1.3 : 1 });
        for (const e of evs) { this.onMoveEvent(e); if (e === 'jump') this.jumpPressedAt = -9; }
        if (this.body.sprinting) this.lastSprintT = t;
      }
    }
    // ----- actions -----
    if (act && inMatch) this.handleActions(input, t, clock);
    else if (!input.mouse.l) this.spin = Math.max(0, this.spin - dt * 2);

    // ----- reload completion -----
    if (this.reloading && t >= this.reloadUntil) this.finishReload();

    // ----- camera -----
    const targetEye = this.body.crouch ? MOVE.crouchEye : MOVE.eye;
    this.eyeH += (targetEye - this.eyeH) * Math.min(1, dt * 12);
    const hs = Math.hypot(this.body.vx, this.body.vz);
    if (this.body.onGround && hs > 1) {
      this.bobPhase += dt * hs * 1.15;
      this.stepDist += hs * dt;
      const stride = this.body.sprinting ? 2.6 : 2.0;
      if (this.stepDist > stride) {
        this.stepDist = 0;
        if (!this.body.crouch) sfx.play(game.stepSound(this.body.x, this.body.y, this.body.z), null, this.character === 'phantom' ? 0.12 : 0.32);
      }
    }
    this.recoil *= Math.max(0, 1 - dt * 9);
    this.recoilYaw *= Math.max(0, 1 - dt * 9);
    this.kick *= Math.max(0, 1 - dt * 14);
    this.landShake *= Math.max(0, 1 - dt * 10);
    this.meleeT = Math.max(0, this.meleeT - dt);
    this.throwT = Math.max(0, this.throwT - dt);

    // ----- send state -----
    this.sendT += dt;
    if (this.alive && inMatch && this.sendT >= 1 / 30) {
      this.sendT = 0;
      const b = this.body;
      let fl = 0;
      if (b.crouch) fl |= 1; if (b.onGround) fl |= 2; if (b.slideT > 0) fl |= 4; if (this.spin > 0.2) fl |= 8; if (b.sprinting) fl |= 16;
      if (this.lavaFlag) { fl |= 32; this.lavaFlag = false; }
      game.net.emit('st', { x: +b.x.toFixed(3), y: +b.y.toFixed(3), z: +b.z.toFixed(3), vx: +b.vx.toFixed(2), vy: +b.vy.toFixed(2), vz: +b.vz.toFixed(2), yaw: +this.yaw.toFixed(4), pitch: +this.pitch.toFixed(4), fl, w: this.cur });
    }
  }

  onMoveEvent(e) {
    const game = this.game;
    if (e === 'jump') sfx.play('jump');
    else if (e.startsWith('land')) {
      const v = parseFloat(e.split(':')[1]) || 0;
      sfx.play('land', null, Math.min(1, v / 12));
      this.landShake = Math.min(0.12, v * 0.006);
    } else if (e === 'pad') { sfx.play('pad'); game.effects.burst(this.body.x, this.body.y + 0.3, this.body.z, 0x3dff8b, 30, 6); }
    else if (e.startsWith('tele:')) {
      const dest = TELEPORTERS.find((t) => t.id === e.slice(5));
      if (dest) { this.yaw = dest.exitYaw; this.pitch = 0; }
      sfx.play('tele');
      game.flash('#b44dff');
      game.effects.burst(this.body.x, this.body.y + 1, this.body.z, 0xb44dff, 40, 5);
    } else if (e === 'lava') { this.lavaFlag = true; sfx.play('lava'); game.effects.burst(this.body.x, this.body.y + 0.2, this.body.z, 0xff7a2a, 20, 4); }
    else if (e === 'slide') sfx.play('slide');
  }

  handleActions(input, t, clock) {
    const game = this.game;
    // weapon switching
    const slots = { Digit1: 'rifle', Digit2: 'pistol', Digit3: 'knife', Digit4: 'grenade', Digit5: this.powerId() };
    for (const k in slots) if (slots[k] && input.hit(k)) this.switchTo(slots[k]);
    if (input.hit('KeyQ') && this.has(this.lastWeapon)) this.switchTo(this.lastWeapon);
    if (input.mouse.wheel) {
      const list = this.slotList();
      const i = Math.max(0, list.indexOf(this.cur));
      this.switchTo(list[(i + (input.mouse.wheel > 0 ? 1 : list.length - 1)) % list.length]);
    }
    if (input.hit('KeyR')) this.startReload();
    if (input.hit('KeyG')) this.throwGrenade(t); // quick throw from any weapon
    if (input.hit('KeyE')) this.useAbility(clock);
    // firing
    const def = this.def;
    if (def.item) {
      // knife: hold LMB to keep swinging; grenade slot: click to throw
      if (t < this.switchUntil) return;
      if (def.item === 'melee' && input.mouse.l) this.melee(t);
      else if (def.item === 'throw' && input.mouse.lPressed) this.throwGrenade(t);
      return;
    }
    const st = this.inv.w[this.cur];
    if (!st) { this.switchTo('rifle', true); return; }
    if (def.spinup) {
      this.spin = input.mouse.l ? Math.min(1, this.spin + game.frameDt / def.spinup) : Math.max(0, this.spin - game.frameDt * 2);
      if (input.mouse.lPressed) sfx.play('spin');
    }
    if (t < this.switchUntil) return;
    if (t - (this.lastSprintT || -9) < 0.2) return; // sprint-to-fire delay: stop running before you can shoot
    const want = def.auto ? input.mouse.l : input.mouse.lPressed || (input.mouse.l && t - this.lastShot > def.interval + 0.15 && def.id !== 'sniper');
    if (!want) return;
    if (def.spinup && this.spin < 1) return;
    if (this.reloading) return;
    if (t - this.lastShot < def.interval) return;
    if (st.mag <= 0) {
      if (input.mouse.lPressed) sfx.play('empty');
      if (st.reserve !== 0) this.startReload();
      else if (def.power) { delete this.inv.w[this.cur]; this.switchTo('rifle'); }
      else if (this.cur === 'rifle') this.switchTo('pistol');
      return;
    }
    this.fire(def, st, t, clock);
    if (st.mag <= 0 && def.power && st.reserve <= 0) {
      setTimeout(() => { if (this.inv.w[def.id] && this.inv.w[def.id].mag <= 0) { delete this.inv.w[def.id]; this.switchTo('rifle'); } }, 250);
    }
  }

  eyePos() { return new THREE.Vector3(this.body.x, this.body.y + this.eyeH, this.body.z); }
  viewDir() {
    const cp = Math.cos(this.pitch + this.recoil);
    return new THREE.Vector3(-Math.sin(this.yaw + this.recoilYaw) * cp, Math.sin(this.pitch + this.recoil), -Math.cos(this.yaw + this.recoilYaw) * cp).normalize();
  }
  muzzleWorld() {
    const d = this.viewDir();
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const p = this.eyePos().addScaledVector(d, 0.7);
    if (this.adsT < 0.5) p.addScaledVector(right, 0.2).add(new THREE.Vector3(0, -0.14, 0));
    else p.add(new THREE.Vector3(0, -0.06, 0));
    return p;
  }

  currentSpread(def) {
    const b = this.body;
    const hs = Math.hypot(b.vx, b.vz);
    let sp = def.spread + (def.adsSpread - def.spread) * this.adsT;
    // moving hurts accuracy a lot; standing still tightens it - rewards stopping to aim from cover
    sp *= 1 + Math.min(1.8, hs / 4.5) * (def.id === 'sniper' && this.adsT > 0.9 ? 0.3 : 1);
    if (hs < 0.6 && b.onGround) sp *= 0.75;
    if (!b.onGround) sp *= 1.7;
    if (b.crouch && b.onGround) sp *= 0.7;
    return sp;
  }

  fire(def, st, t, clock) {
    const game = this.game;
    st.mag--;
    this.lastShot = t;
    const o = this.eyePos();
    const dir = this.viewDir();
    const muzzle = this.muzzleWorld();
    sfx.play(def.sound, null, 0.9);
    this.kick = 1;
    game.effects.muzzle(this.vmMuzzleWorld(), def.tracer ?? 0xffaa55, def.id === 'shotgun' || def.id === 'rocket', game.vmScene);
    game.effects.light(muzzle.x, muzzle.y, muzzle.z, def.tracer ?? 0xffaa55, 10, 0.05);
    const msg = { w: def.id, o: [+o.x.toFixed(3), +o.y.toFixed(3), +o.z.toFixed(3)], d: [+dir.x.toFixed(4), +dir.y.toFixed(4), +dir.z.toFixed(4)] };
    if (def.type === 'projectile') {
      game.net.emit('f', msg);
      game.spawnLocalRocket(o, dir);
    } else {
      const spread = this.currentSpread(def);
      const hits = new Map();
      const barrels = new Set();
      let firstLen = def.range;
      const targets = game.hittableEnemies();
      for (let k = 0; k < def.pellets; k++) {
        const d = spreadDir(dir, spread);
        const wh = raycastWorld(game.phys, o.x, o.y, o.z, d.x, d.y, d.z, def.range);
        const maxT = wh ? wh.t : def.range;
        let best = null;
        for (const tg of targets) {
          const h = rayHitPlayer(o.x, o.y, o.z, d.x, d.y, d.z, tg.state, maxT, 0.06);
          if (h && (!best || h.t < best.h.t)) best = { tg, h };
        }
        let end;
        if (best) {
          end = o.clone().addScaledVector(d, best.h.t);
          // hits are grouped per target AND zone (pellets can land on head, body and legs in one blast)
          const key = best.tg.id + ':' + best.h.zone;
          const r = hits.get(key) || { id: best.tg.id, zone: best.h.zone, n: 0 };
          r.n++;
          hits.set(key, r);
          game.effects.blood(end, best.h.head ? 0xffe14d : 0xff3d4a, def.pellets > 1 ? 3 : 8);
        } else {
          end = o.clone().addScaledVector(d, maxT);
          if (wh) {
            if (wh.kind === 'barrel') barrels.add(wh.id);
            game.effects.impact(end, wh.n, def.tracer ?? 0xfff0c0, def.pellets > 1 ? 3 : 7);
            if (wh.kind !== 'barrel') game.effects.decal(end, wh.n);
          }
        }
        if (k === 0) firstLen = o.distanceTo(end);
        if (def.rail) game.effects.tracer(muzzle, end, def.tracer, 0.06, 0.6, true);
        else if (k < 4 || Math.random() < 0.4) game.effects.tracer(muzzle, end, def.tracer ?? 0xffe0a0, def.pellets > 1 ? 0.012 : 0.02, 0.1);
      }
      msg.h = [...hits.values()].map((r) => [r.id, ZONE_CODE[r.zone], r.n]);
      msg.b = [...barrels];
      msg.l = +firstLen.toFixed(2);
      game.net.emit('f', msg);
      if (hits.size) {
        const anyHead = [...hits.values()].some((r) => r.zone === 'head');
        game.hud.hitmarker(anyHead, false);
        sfx.play(anyHead ? 'headshot' : 'hit', null, 0.7);
      }
    }
    // recoil
    const rec = def.recoil * (1 - this.adsT * 0.45) * (this.body.crouch ? 0.75 : 1);
    this.pitch += rec * 0.6;
    this.recoil += rec * 0.4;
    this.recoilYaw += (Math.random() - 0.5) * rec * 0.6;
    if (this.fx.cloak > clock) this.fx.cloak = clock + 0.4;
  }

  vmMuzzleWorld() {
    const m = this.vmWeapon.userData.muzzle;
    const p = new THREE.Vector3();
    m.getWorldPosition(p);
    return p;
  }

  throwGrenade(t) {
    if (this.inv.gr <= 0 || t - this.lastGrenade < 0.8) { if (this.inv.gr <= 0) sfx.play('empty'); return; }
    this.lastGrenade = t;
    this.inv.gr--;
    this.throwT = 0.45;
    const o = this.eyePos(), d = this.viewDir();
    this.game.net.emit('gr', { o: [o.x, o.y, o.z], d: [d.x, d.y, d.z] });
    sfx.play('grenadeThrow');
    if (this.inv.gr <= 0 && this.cur === 'grenade') setTimeout(() => { if (this.cur === 'grenade' && this.inv.gr <= 0) this.switchTo(WEAPONS[this.lastWeapon] && this.has(this.lastWeapon) ? this.lastWeapon : 'rifle'); }, 400);
  }

  melee(t) {
    if (t - this.lastMelee < MELEE.interval) return;
    this.lastMelee = t;
    this.meleeT = 0.4;
    sfx.play('melee');
    const o = this.eyePos(), d = this.viewDir();
    let best = null, bd = Infinity;
    for (const tg of this.game.hittableEnemies()) {
      const s = tg.state;
      const dx = s.x - o.x, dz = s.z - o.z, dy = s.y + 1 - o.y;
      const dist = Math.hypot(dx, dz);
      if (dist > MELEE.range + 0.4 || Math.abs(dy) > 1.8) continue;
      const dot = (dx * d.x + dz * d.z) / (dist * Math.hypot(d.x, d.z) || 1);
      if (dot < 0.55) continue;
      if (dist < bd) { bd = dist; best = tg; }
    }
    this.game.net.emit('ml', best ? best.id : 0);
    if (best) {
      // small lunge
      const dx = best.state.x - this.body.x, dz = best.state.z - this.body.z, l = Math.hypot(dx, dz) || 1;
      this.body.vx += (dx / l) * 4; this.body.vz += (dz / l) * 4;
      setTimeout(() => sfx.play('meleeHit'), 90);
    }
  }

  useAbility(clock) {
    if (clock < this.abReady - 0.2) { sfx.play('empty'); return; }
    const ch = CHARACTERS[this.character];
    const a = ch.ability.id;
    const game = this.game;
    this.abReady = clock + ch.ability.cd; // optimistic; server confirms via snapshot
    game.net.emit('ab');
    const b = this.body;
    if (a === 'blink') {
      const f = (game.input.down('KeyW') ? 1 : 0) - (game.input.down('KeyS') ? 1 : 0), s = (game.input.down('KeyD') ? 1 : 0) - (game.input.down('KeyA') ? 1 : 0);
      let dx = -Math.sin(this.yaw) * f + Math.cos(this.yaw) * s, dz = -Math.cos(this.yaw) * f - Math.sin(this.yaw) * s;
      if (Math.hypot(dx, dz) < 0.1) { dx = -Math.sin(this.yaw); dz = -Math.cos(this.yaw); }
      const from = new THREE.Vector3(b.x, b.y + 1, b.z);
      const r = computeBlink(game.phys, b, dx, dz, 10);
      if (r) {
        b.x = r.x; b.y = r.y; b.z = r.z;
        game.effects.tracer(from, new THREE.Vector3(b.x, b.y + 1, b.z), 0x3dffef, 0.25, 0.35, true);
      }
      sfx.play('blink');
      game.flash('#3dffef');
    } else if (a === 'leap') {
      b.vy = 15; b.vx += -Math.sin(this.yaw) * 9; b.vz += -Math.cos(this.yaw) * 9; b.onGround = false; b.jumpCd = 0.3;
      sfx.play('leap');
      game.effects.burst(b.x, b.y + 0.2, b.z, 0xff7a2a, 40, 6);
    } else {
      sfx.play(a === 'heal' ? 'heal' : a === 'scan' ? 'scan' : a === 'cloak' ? 'cloak' : a === 'fortify' ? 'fortify' : 'ability');
    }
  }

  // viewmodel placement each frame
  updateViewmodel(dt, clock) {
    const t = performance.now() / 1000;
    const def = this.def;
    // melee skin changed (lobby / pause menu) while the knife is out: rebuild it
    if (this.cur === 'knife' && this.vmId === 'knife' && (this.game.roster.get(this.game.meId)?.cos?.melee || 'knife') !== this.vmSkin) this.setViewWeapon('knife');
    const hip = new THREE.Vector3(0.18, -0.19, -0.4);
    if (def.id === 'rocket') hip.set(0.24, -0.2, -0.35);
    if (def.id === 'minigun') hip.set(0.22, -0.26, -0.38);
    if (def.id === 'knife') hip.set(0.26, -0.26, -0.44);
    if (def.id === 'grenade') hip.set(0.27, -0.25, -0.5);
    // ADS: put the weapon's sight point exactly on the screen centre at its eye-relief distance
    const sight = this.vmWeapon.userData.sight;
    const S = this.vmHolder.scale.x;
    const adsPos = sight && sight.d ? new THREE.Vector3(-sight.x * S, -sight.y * S, -sight.d - sight.z * S) : hip.clone().add(new THREE.Vector3(-0.07, 0.04, 0.03));
    const p = hip.lerp(adsPos, this.adsT);
    const hs = Math.hypot(this.body.vx, this.body.vz);
    const bobAmt = this.body.onGround ? Math.min(1, hs / 8) * (1 - this.adsT * 0.85) : 0;
    p.x += Math.sin(this.bobPhase) * 0.012 * bobAmt - (this.swayX || 0) * 0.6;
    p.y += Math.abs(Math.cos(this.bobPhase)) * 0.014 * bobAmt + (this.swayY || 0) * 0.6 - this.landShake * 0.3;
    p.z += this.kick * 0.06 * (def.id === 'shotgun' || def.id === 'sniper' || def.id === 'rocket' ? 1.6 : 1);
    let rx = this.kick * 0.08, rz = 0, ry = 0;
    if (this.body.sprinting && this.adsT < 0.1 && hs > 8) { rx -= 0.35; ry += 0.5; p.x -= 0.05; p.y -= 0.04; }
    if (this.reloading) {
      const k = 1 - Math.max(0, this.reloadUntil - t) / def.reload;
      const e = Math.sin(Math.min(1, k) * Math.PI);
      rx -= e * 0.7; rz += e * 0.4; p.y -= e * 0.12;
    }
    const sw = Math.max(0, this.switchUntil - t) / 0.32;
    p.y -= sw * 0.35; rx -= sw * 0.6;
    if (this.meleeT > 0) {
      const k = 1 - this.meleeT / 0.4, e = Math.sin(k * Math.PI);
      // knife/bat: a diagonal slash from upper right across to lower left
      if (def.item === 'melee') { p.x -= e * 0.26; p.y -= e * 0.06 - (1 - k) * e * 0.08; p.z -= e * 0.16; rz += e * 1.1; rx -= e * 0.5; ry += e * 0.5; }
      else { p.z -= e * 0.25; p.x -= e * 0.12; rz += e * 0.8; ry -= e * 0.4; }
    }
    if (this.throwT > 0) { const e = Math.sin((1 - this.throwT / 0.45) * Math.PI); p.y -= e * 0.3; rx -= e * 0.8; }
    this.vmHolder.position.copy(p);
    this.vmHolder.rotation.set(rx, ry, rz);
    if (this.vmWeapon.userData.spin) this.vmWeapon.userData.spin.rotation.z += dt * this.spin * 40;
    const scoped = !!def.scope && this.adsT > 0.85;
    this.vmRoot.visible = this.alive && !scoped;
    return scoped;
  }
}
