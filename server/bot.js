// Server-side bot AI: perception, navigation, aiming, item control, abilities.
import { NavGrid } from './nav.js';
import { hasLineOfSight, computeBlink, groundAt } from '../shared/physics.js';
import { WEAPONS, CHARACTERS, MELEE } from '../shared/constants.js';
import { UPLINKS } from '../shared/map.js';

let nav = null;
export function getNav() { if (!nav) { nav = new NavGrid(); console.log(`[nav] ${nav.nodes.length} nodes built in ${nav.buildTime}ms`); } return nav; }

const SKILL = {
  // err = persistent aim wobble (rad), lag = how much target strafing throws off aim, spread = extra weapon spread,
  // burst = [seconds firing, seconds pausing] (trigger discipline), head = chance to aim at the head
  easy:   { react: 1.0, turn: 3, err: 0.11, lag: 0.55, cone: 0.09, see: 40, strafe: 0.25, nade: 0.03, fov: 1.2, spread: 0.05, burst: [0.45, 0.8], head: 0 },
  normal: { react: 0.55, turn: 5.5, err: 0.055, lag: 0.3, cone: 0.065, see: 55, strafe: 0.45, nade: 0.1, fov: 1.5, spread: 0.02, burst: [0.9, 0.45], head: 0.1 },
  hard:   { react: 0.25, turn: 10, err: 0.022, lag: 0.12, cone: 0.045, see: 75, strafe: 0.75, nade: 0.2, fov: 2.0, spread: 0.004, burst: [2.5, 0.15], head: 0.3 },
};
const now = () => performance.now() / 1000;
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

export class Bot {
  constructor(room, p) {
    this.room = room;
    this.p = p;
    this.inp = { f: 0, s: 0, jump: false, sprint: false, crouch: false, yaw: 0, ads: false };
    this.yaw = 0; this.pitch = 0;
    this.nav = getNav();
    this.onSpawn();
  }
  get skill() { return SKILL[this.room.settings.botSkill] || SKILL.normal; }

  onSpawn() {
    this.path = null; this.pi = 0; this.goal = null; this.goalKind = null;
    this.target = null; this.reactAt = 0; this.lastSeen = null; this.lastSeenAt = 0;
    this.replanAt = 0; this.stuckT = 0; this.lastPos = null;
    this.yaw = this.p.yaw; this.pitch = 0;
    this.strafeDir = Math.random() < 0.5 ? -1 : 1; this.strafeUntil = 0;
    this.errX = 0; this.errY = 0; this.nextPerceive = 0; this.nextNade = now() + 4 + Math.random() * 6;
    this.nextAbility = now() + 3 + Math.random() * 5; this.jumpUntil = 0; this.crouchUntil = 0;
  }
  onDeath() { this.path = null; this.target = null; }
  onHurt(attacker) {
    if (!this.target || !this.target.alive) { this.alert = attacker; this.alertAt = now(); }
  }
  onMoveEvents() {}

  eye() { const b = this.p.body; return [b.x, b.y + (b.crouch ? 1.0 : 1.62), b.z]; }

  perceive(t) {
    const p = this.p, room = this.room, sk = this.skill, c = room.clock();
    const [ex, ey, ez] = this.eye();
    let best = null, bestScore = Infinity;
    for (const o of room.players.values()) {
      if (o === p || !o.alive || !room.enemies(p, o)) continue;
      const dx = o.body.x - ex, dz = o.body.z - ez, dy = o.body.y + 1.1 - ey;
      const d = Math.hypot(dx, dy, dz);
      if (d > sk.see) continue;
      const cloaked = o.fx.cloak > c;
      if (cloaked && d > 6) continue;
      const alerted = this.alert === o && t - this.alertAt < 3;
      const scanning = p.fx.scan > c;
      const yawTo = Math.atan2(-dx, -dz);
      if (!alerted && !scanning && Math.abs(angDiff(this.yaw, yawTo)) > sk.fov && d > 5) continue;
      if (!hasLineOfSight(room.world, ex, ey, ez, o.body.x, o.body.y + 1.2, o.body.z)) continue;
      const score = d * (0.6 + (o.hp / o.maxHp) * 0.6) * (this.target === o ? 0.6 : 1);
      if (score < bestScore) { bestScore = score; best = o; }
    }
    if (best && best !== this.target) {
      this.reactAt = t + sk.react * (0.7 + Math.random() * 0.6);
      this.flick = 1; // initial flick error that settles over ~0.7s
      this.errPh = Math.random() * 10;
    }
    this.target = best;
    if (best) { this.lastSeen = { x: best.body.x, y: best.body.y, z: best.body.z }; this.lastSeenAt = t; }
  }

  chooseGoal(t) {
    const p = this.p, room = this.room, b = p.body;
    const c = room.clock();
    const active = room.pickups.filter((k) => k.active);
    const dist = (k) => Math.hypot(k.x - b.x, k.z - b.z) + Math.abs(k.y - b.y) * 2;
    const nearest = (list) => list.sort((a, b2) => dist(a) - dist(b2))[0];
    let goal = null, kind = 'roam';
    if (p.hp < p.maxHp * 0.5) {
      goal = nearest(active.filter((k) => k.type === 'health' || k.type === 'mega'));
      if (goal) kind = 'health';
    }
    if (!goal && !p.power) {
      const ws = active.filter((k) => k.def.weapon).concat(room.drops.map((d) => ({ ...d, type: 'drop', def: {} })));
      const w = nearest(ws);
      if (w && dist(w) < 70) { goal = w; kind = 'weapon'; }
    }
    if (!goal) {
      const r = Math.random();
      const big = active.filter((k) => ['quad', 'w_minigun', 'mega', 'haste'].includes(k.type));
      if (r < 0.25 && big.length) { goal = big[Math.floor(Math.random() * big.length)]; kind = 'power'; }
      else if (r < 0.65 && room.uplink) { const u = UPLINKS[room.uplink.i]; goal = { x: u.x + (Math.random() - 0.5) * 6, y: u.y, z: u.z + (Math.random() - 0.5) * 6 }; kind = 'uplink'; }
      else if (r < 0.8 && this.lastSeen && t - this.lastSeenAt < 12) { goal = this.lastSeen; kind = 'hunt'; }
      else if (r < 0.9 && p.armor < 50) { goal = nearest(active.filter((k) => k.type === 'armor')); kind = 'armor'; }
      if (!goal) { const n = this.nav.randomNode(); goal = { x: n.x, y: n.y, z: n.z }; kind = 'roam'; }
    }
    this.setGoal(goal, kind, t);
    if (c && kind) this.goalKind = kind;
  }

  setGoal(goal, kind, t) {
    const b = this.p.body;
    let s = this.nav.nearest(b.x, b.y + 0.3, b.z, 3);
    if (s < 0) s = this.nav.nearest(b.x, b.y + 0.3, b.z, 10);
    const g = this.nav.nearest(goal.x, goal.y + 0.3, goal.z, 3);
    const path = this.nav.findPath(s, g, 20000);
    this.goal = goal; this.goalKind = kind;
    this.path = path; this.pi = path && path.length > 1 ? 1 : 0;
    this.replanAt = t + (kind === 'uplink' ? 6 : 4) + Math.random() * 3;
  }

  update(dt, live) {
    const p = this.p, room = this.room, b = p.body, inp = this.inp, sk = this.skill;
    const t = now(), c = room.clock();
    inp.f = 0; inp.s = 0; inp.jump = false; inp.sprint = false; inp.crouch = false;
    if (!live || this.frozen) { inp.yaw = this.yaw; return; }

    if (t >= this.nextPerceive) { this.perceive(t); this.nextPerceive = t + 0.12; }
    const tgt = this.target && this.target.alive ? this.target : null;

    // ---------- movement ----------
    if (!this.path || t >= this.replanAt || this.pi >= (this.path?.length || 0)) {
      if (tgt && this.wantsClose()) this.setGoal(tgt.body, 'chase', t);
      else this.chooseGoal(t);
    }
    let mx = 0, mz = 0;
    if (this.path && this.pi < this.path.length) {
      let wp = this.path[this.pi];
      const hd = Math.hypot(wp.x - b.x, wp.z - b.z);
      if (hd < 0.9 && Math.abs(wp.y - b.y) < 1.8) { this.pi++; wp = this.path[this.pi]; }
      if (wp) {
        mx = wp.x - b.x; mz = wp.z - b.z;
        const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
        if (wp.y - b.y > 0.55 && Math.hypot(wp.x - b.x, wp.z - b.z) < 2.2 && b.onGround) inp.jump = true;
      }
    }
    // combat movement
    if (tgt) {
      const d = Math.hypot(tgt.body.x - b.x, tgt.body.z - b.z);
      if (t > this.strafeUntil) { this.strafeDir = Math.random() < 0.5 ? -1 : 1; this.strafeUntil = t + 0.4 + Math.random() * 0.9; }
      const tx = (tgt.body.x - b.x) / (d || 1), tz = (tgt.body.z - b.z) / (d || 1);
      // perpendicular strafe
      const sx = -tz * this.strafeDir, sz = tx * this.strafeDir;
      const pref = this.preferredRange();
      let approach = d > pref * 1.3 ? 0.7 : d < pref * 0.6 ? -0.6 : 0;
      mx = mx * 0.35 + sx * sk.strafe + tx * approach;
      mz = mz * 0.35 + sz * sk.strafe + tz * approach;
      if (Math.random() < dt * 0.12 * sk.strafe && b.onGround) this.jumpUntil = t + 0.1;
      // sometimes hold a position (crouched) at a comfortable range instead of dancing around
      if (t > (this.holdPickAt || 0)) { this.holdPickAt = t + 1.5 + Math.random() * 2; this.holding = p.hp > p.maxHp * 0.45 && Math.random() < 0.4; }
      if (this.holding && d > pref * 0.6 && d < pref * 1.4) { mx *= 0.15; mz *= 0.15; this.crouchUntil = t + 0.2; }
      if (Math.random() < dt * 0.15 && WEAPONS[p.cur].id === 'sniper') this.crouchUntil = t + 1.5;
    }
    if (t < this.jumpUntil) inp.jump = true;
    if (t < this.crouchUntil) inp.crouch = true;
    // avoid stepping off ledges into lava / big drops while strafing in combat
    if (tgt && (mx || mz)) {
      const look = (dx, dz) => groundAt(room.world, b.x + dx * 1.6, b.z + dz * 1.6, b.y + 0.5).h;
      const gh = look(mx, mz);
      if (gh < -1.5 || gh < b.y - 3) {
        this.strafeDir *= -1; mx = -mx; mz = -mz;
        const gh2 = look(mx, mz);
        if (gh2 < -1.5 || gh2 < b.y - 3) { mx = 0; mz = 0; }
      }
    }
    const ml = Math.hypot(mx, mz);
    if (ml > 0.05) {
      mx /= ml; mz /= ml;
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
      inp.f = mx * -sy + mz * -cy;
      inp.s = mx * cy + mz * -sy;
      inp.sprint = !tgt && inp.f > 0.7;
    }
    // stuck detection
    const sp = Math.hypot(b.vx, b.vz);
    if (ml > 0.05 && sp < 1.2 && b.onGround) {
      this.stuckT += dt;
      if (this.stuckT > 0.5) inp.jump = true;
      if (this.stuckT > 1.8) { this.stuckT = 0; const n = this.nav.randomNode(); this.setGoal({ x: n.x, y: n.y, z: n.z }, 'roam', t); }
    } else this.stuckT = Math.max(0, this.stuckT - dt);

    // ---------- aiming ----------
    let wantYaw = this.yaw, wantPitch = 0;
    const [ex, ey, ez] = this.eye();
    if (tgt) {
      const def = WEAPONS[p.cur];
      if (t > (this.aimPickAt || 0)) { this.aimHead = Math.random() < sk.head; this.aimPickAt = t + 1.5; }
      let ax = tgt.body.x, ay = tgt.body.y + (this.aimHead ? 1.55 : 1.1), az = tgt.body.z;
      const d = Math.hypot(ax - ex, ay - ey, az - ez);
      if (def.type === 'projectile') {
        const tt = d / def.speed;
        ax += tgt.body.vx * tt; az += tgt.body.vz * tt;
        ay = tgt.body.y + 0.3; // aim at feet for splash
      }
      // persistent wobble + flick-in + tracking lag against strafing targets (never decays to perfect aim)
      this.flick = Math.max(0, (this.flick || 0) - dt * 1.4);
      const ph = (this.errPh || 0) + t;
      const dx = ax - ex, dy = ay - ey, dz = az - ez;
      const hd = Math.hypot(dx, dz) || 1;
      const lateral = Math.abs((tgt.body.vx * -dz + tgt.body.vz * dx) / hd) / hd; // target angular speed (rad/s)
      const wob = sk.err * (1 + this.flick * 3 + Math.min(2.5, lateral * sk.lag * 4));
      this.errX = wob * (Math.sin(ph * 1.7) * 0.7 + Math.sin(ph * 4.3 + 1.1) * 0.3);
      this.errY = wob * 0.6 * (Math.sin(ph * 2.3 + 2.0) * 0.7 + Math.sin(ph * 5.1) * 0.3);
      wantYaw = Math.atan2(-dx, -dz) + this.errX;
      wantPitch = Math.atan2(dy, Math.hypot(dx, dz)) + this.errY;
    } else if (ml > 0.05) {
      wantYaw = Math.atan2(-mx, -mz);
      wantPitch = 0;
    }
    const turn = sk.turn * dt * (tgt ? 1 : 0.6);
    const dyaw = angDiff(this.yaw, wantYaw);
    this.yaw += Math.max(-turn, Math.min(turn, dyaw * Math.min(1, dt * 12)));
    this.pitch += (wantPitch - this.pitch) * Math.min(1, dt * 8);
    inp.yaw = this.yaw;
    // recompute f/s for new yaw happens next tick; good enough

    // ---------- weapons ----------
    this.manageWeapons(tgt, t);
    if (tgt && t >= this.reactAt) {
      const def = WEAPONS[p.cur];
      const d = Math.hypot(tgt.body.x - ex, tgt.body.z - ez);
      const err = Math.abs(angDiff(this.yaw, wantYaw - this.errX)) + Math.abs(this.pitch - (wantPitch - this.errY));
      const cone = sk.cone + Math.atan2(0.6, d);
      // trigger discipline: fire in bursts, pause between them
      if (t > (this.burstEnd || 0) + sk.burst[1]) this.burstEnd = t + sk.burst[0] * (0.7 + Math.random() * 0.6);
      const triggerDown = t <= this.burstEnd || !def.auto;
      if (err < cone && d < def.range && triggerDown) {
        const dir = [-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch)];
        room.botFire(p, [ex, ey, ez], dir, def.spread * 0.85 + sk.spread);
      }
      if (d < MELEE.range && Math.random() < dt * 4) room.melee(p, tgt.id);
      if (t >= this.nextNade && p.grenades > 0 && d > 8 && d < 28) {
        this.nextNade = t + 6 + Math.random() * 8;
        if (Math.random() < sk.nade * 4) {
          const dx = tgt.body.x - ex, dz = tgt.body.z - ez, dy = tgt.body.y - ey;
          room.throwGrenade(p, [ex, ey, ez], [dx / d, dy / d + d * 0.022, dz / d]);
        }
      }
    }
    this.useAbilityAI(tgt, t, mx, mz);
  }

  wantsClose() { const w = WEAPONS[this.p.cur].id; return w === 'shotgun' || w === 'smg' || w === 'minigun'; }
  preferredRange() {
    const w = WEAPONS[this.p.cur].id;
    return { shotgun: 6, smg: 12, minigun: 16, sniper: 45, rocket: 18, pistol: 18, rifle: 22 }[w] || 20;
  }

  manageWeapons(tgt, t) {
    const p = this.p, room = this.room;
    if (p.power && p.cur !== p.power.id && !p.reloading) room.switchWeapon(p, p.power.id);
    const st = room.weaponState(p, p.cur);
    if (!st) { room.switchWeapon(p, 'rifle'); return; }
    if (st.mag <= 0) {
      if (st.reserve > 0) room.startReload(p);
      else room.switchWeapon(p, p.cur === 'rifle' ? 'pistol' : 'rifle');
    } else if (!tgt && st.mag < WEAPONS[p.cur].mag * 0.5 && st.reserve > 0 && t - this.lastSeenAt > 2) room.startReload(p);
    // sniper is bad up close
    if (tgt && p.cur === 'sniper' && Math.hypot(tgt.body.x - p.body.x, tgt.body.z - p.body.z) < 8) room.switchWeapon(p, 'rifle');
  }

  useAbilityAI(tgt, t, mx, mz) {
    const p = this.p, room = this.room, c = room.clock();
    if (t < this.nextAbility || c < p.abilityReadyAt) return;
    const a = CHARACTERS[p.character].ability.id;
    const hpf = p.hp / p.maxHp;
    let use = false;
    switch (a) {
      case 'fortify': use = tgt && hpf < 0.75; break;
      case 'heal': use = hpf < 0.55; break;
      case 'cloak': use = (!tgt && this.goalKind && this.goalKind !== 'roam') || (tgt && hpf < 0.35); break;
      case 'scan': use = !tgt; break;
      case 'blink': use = (tgt && Math.random() < 0.5) || (!tgt && this.path && Math.random() < 0.3); break;
      case 'leap': use = !tgt && this.path && this.path.length - this.pi > 12 && p.body.onGround; break;
    }
    this.nextAbility = t + 1 + Math.random() * 2;
    if (!use) return;
    if (!room.useAbility(p)) return;
    const b = p.body;
    if (a === 'blink') {
      let dx = mx, dz = mz;
      if (tgt) { const sx = -(tgt.body.z - b.z), sz = tgt.body.x - b.x; dx = sx * this.strafeDir; dz = sz * this.strafeDir; }
      const r = computeBlink(room.world, b, dx, dz, 10);
      if (r) { b.x = r.x; b.y = r.y; b.z = r.z; }
    } else if (a === 'leap') {
      b.vy = 15; b.vx += -Math.sin(this.yaw) * 8; b.vz += -Math.cos(this.yaw) * 8; b.onGround = false;
    }
  }
}
