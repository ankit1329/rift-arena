// Ping system: mark an enemy, an item or a spot for yourself and your team (Z or middle mouse).
// Markers float on screen (clamped to the edges when off-screen), show on the minimap, and get a callout line.
import * as THREE from 'three';
import { CHARACTERS, PICKUPS } from '/shared/constants.js';
import { MAP_INFO } from '/shared/map.js';
import { raycastWorld } from '/shared/physics.js';
import { sfx, announcer } from '../audio.js';
import { esc, hex } from './hud.js';

const LIFE = { e: 4.5, i: 9, l: 7 };
const ENEMY = '#ff3d4a';
const v = new THREE.Vector3();

function zoneName(x, z) {
  let best = null, bd = 32;
  for (const zn of MAP_INFO.zones) { const d = Math.hypot(zn.x - x, zn.z - z); if (d < bd) { bd = d; best = zn.name; } }
  return best;
}

export class Pings {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.layer = document.getElementById('pings');
    this.last = 0;
  }

  // Local player pressed the ping key: work out what's under the crosshair.
  create() {
    const g = this.game, L = g.local;
    const t = performance.now() / 1000;
    if (t - this.last < 0.35 || !L.alive) return;
    this.last = t;
    const o = L.eyePos(), d = L.viewDir();
    const wh = raycastWorld(g.phys, o.x, o.y, o.z, d.x, d.y, d.z, 250);
    const visible = (x, y, z) => {
      const dx = x - o.x, dy = y - o.y, dz = z - o.z, dist = Math.hypot(dx, dy, dz);
      return !raycastWorld(g.phys, o.x, o.y, o.z, dx / dist, dy / dist, dz / dist, dist - 0.6);
    };
    // angle between the crosshair and a point, plus distance
    const aim = (x, y, z) => {
      const dx = x - o.x, dy = y - o.y, dz = z - o.z, dist = Math.hypot(dx, dy, dz) || 1;
      return { a: Math.acos(Math.min(1, (dx * d.x + dy * d.y + dz * d.z) / dist)), dist };
    };
    let msg = null;
    // 1) enemy near the crosshair (generous cone up close, ~2.5 deg far away), not behind cover, not cloaked
    let bestA = Infinity;
    for (const r of g.players.values()) {
      const s = r.state;
      if (!r.alive || s.y < -50 || g.isTeammate(r) || (s.fl & 16)) continue;
      const { a, dist } = aim(s.x, s.y + 1.1, s.z);
      if (dist > 220 || a > Math.max(0.045, 0.9 / dist) || a >= bestA) continue;
      if (!visible(s.x, s.y + 1.6, s.z) && !visible(s.x, s.y + 1.0, s.z)) continue;
      bestA = a; msg = { k: 'e', t: r.id, c: r.info.character, x: s.x, y: s.y, z: s.z };
    }
    // 2) a pickup or dropped weapon
    if (!msg) {
      let bi = 0.07;
      const consider = (type, x, y, z) => {
        const { a, dist } = aim(x, y + 0.9, z);
        if (dist < 90 && a < bi && visible(x, y + 0.9, z)) { bi = a; msg = { k: 'i', w: type, x, y, z }; }
      };
      for (const p of g.world.pickups) if (p.active) consider(p.spot.type, p.spot.x, p.spot.y, p.spot.z);
      for (const dr of g.world.drops.values()) if (dr.w) consider('w_' + dr.w, dr.g.position.x, dr.g.position.y, dr.g.position.z);
    }
    // 3) a spot on the map
    if (!msg && wh) { const p = o.clone().addScaledVector(d, wh.t - 0.05); msg = { k: 'l', x: p.x, y: p.y, z: p.z }; }
    if (!msg) return;
    const r2 = (n) => Math.round(n * 100) / 100;
    msg.x = r2(msg.x); msg.y = r2(msg.y); msg.z = r2(msg.z);
    this.add({ ...msg, id: g.meId });
    g.net.emit('pg', msg);
  }

  // A ping from us (local) or a teammate (server).
  add(p) {
    const g = this.game;
    const mine = p.id === g.meId;
    const owner = g.roster.get(p.id);
    const who = mine ? 'You' : owner?.name ?? 'Teammate';
    let label, callout, color;
    if (p.k === 'e') {
      const op = CHARACTERS[p.c]?.name ?? 'Enemy';
      color = ENEMY; label = `ENEMY · ${op}`; callout = `Enemy ${op} spotted`;
      announcer.line(`Enemy ${op}!`, 'warn', 2);
      sfx.play('pingEnemy', null, 0.8);
    } else if (p.k === 'i') {
      const def = PICKUPS[p.w];
      color = hex(def?.color ?? 0xffffff); label = def?.name ?? 'Item'; callout = `${label} here`;
      sfx.play('ping', null, 0.7);
    } else {
      color = mine ? '#7df9ff' : '#3dff8b';
      const zn = zoneName(p.x, p.z);
      label = mine ? 'PING' : (owner?.name ?? 'PING').toUpperCase(); callout = zn ? `Look here, near ${zn}` : 'Look here';
      sfx.play('ping', null, 0.6);
      // one location ping per player: a new one replaces the old
      for (const q of this.list) if (q.k === 'l' && q.id === p.id) q.until = 0;
    }
    g.hud.pingCallout(who, callout, color);
    const el = document.createElement('div');
    el.className = 'ping k-' + p.k;
    el.style.setProperty('--c', color);
    el.innerHTML = `<i></i><b>${esc(label)}</b><span></span>`;
    this.layer.appendChild(el);
    const born = performance.now() / 1000;
    this.list.push({ ...p, color, el, dist: el.lastChild, born, until: born + LIFE[p.k] });
    while (this.list.length > 10) this.remove(this.list[0]);
  }

  remove(q) { q.el.remove(); this.list.splice(this.list.indexOf(q), 1); }
  clear() { for (const q of [...this.list]) this.remove(q); }

  update() {
    const g = this.game, cam = g.camera, W = g.w, H = g.h, M = 34;
    const t = performance.now() / 1000;
    for (const q of [...this.list]) {
      if (t >= q.until) { this.remove(q); continue; }
      const y = q.y + (q.k === 'e' ? 2.1 : q.k === 'i' ? 1.6 : 0.4);
      v.set(q.x, y, q.z).applyMatrix4(cam.matrixWorldInverse);
      const behind = v.z > 0;
      v.applyMatrix4(cam.projectionMatrix);
      let sx = v.x, sy = v.y;
      if (behind) { sx = -sx; sy = -sy; }
      const edge = behind || Math.abs(sx) > 1 || Math.abs(sy) > 1;
      if (edge) { const m = Math.max(Math.abs(sx), Math.abs(sy)) || 1; sx /= m; sy /= m; if (behind && Math.abs(sy) < 0.99) sy = -1; }
      const px = Math.min(W - M, Math.max(M, (sx * 0.5 + 0.5) * W));
      const py = Math.min(H - M, Math.max(M, (-sy * 0.5 + 0.5) * H));
      q.el.style.transform = `translate(${px}px, ${py}px)`;
      q.el.classList.toggle('edge', edge);
      q.el.style.opacity = Math.min(1, (q.until - t) / 0.6).toFixed(2);
      const dist = Math.round(Math.hypot(q.x - cam.position.x, q.y - cam.position.y, q.z - cam.position.z));
      if (q.lastDist !== dist) { q.lastDist = dist; q.dist.textContent = dist + 'm'; }
    }
  }

  minimap() { return this.list.map((q) => ({ x: q.x, z: q.z, color: q.color, k: q.k, age: performance.now() / 1000 - q.born })); }
}
