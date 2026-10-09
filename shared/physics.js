// Shared physics: character controller, collision against the arena, raycasts, projectiles.
import { MOVE, LAVA } from './constants.js';
import { SOLIDS, terrainHeight, onIce, inLava, JUMP_PADS, TELEPORTERS, BARRELS } from './map.js';

const CELL = 10, ORIGIN = -90, GRID = 18;

export class World {
  constructor() {
    this.solids = SOLIDS.map((s) => ({ ...s, min: s.min ? s.min.slice() : undefined, max: s.max ? s.max.slice() : undefined }));
    this.movers = this.solids.filter((s) => s.move);
    for (const m of this.movers) { m.baseMin = m.min.slice(); m.baseMax = m.max.slice(); m.delta = [0, 0, 0]; }
    this.barrels = BARRELS.map((b) => ({ ...b, r: 0.5, h: 1.25, alive: true, t: 'barrel' }));
    this.grid = Array.from({ length: GRID * GRID }, () => []);
    this.stamp = 0;
    for (const s of this.solids) {
      const [x0, z0, x1, z1] = this.bounds(s, true);
      this.insert(s, x0, z0, x1, z1);
    }
    for (const b of this.barrels) this.insert(b, b.x - 1, b.z - 1, b.x + 1, b.z + 1);
    this.time = 0;
    this.setTime(0);
  }
  insert(s, x0, z0, x1, z1) {
    const cx0 = Math.max(0, Math.floor((x0 - ORIGIN) / CELL)), cx1 = Math.min(GRID - 1, Math.floor((x1 - ORIGIN) / CELL));
    const cz0 = Math.max(0, Math.floor((z0 - ORIGIN) / CELL)), cz1 = Math.min(GRID - 1, Math.floor((z1 - ORIGIN) / CELL));
    for (let i = cx0; i <= cx1; i++) for (let j = cz0; j <= cz1; j++) this.grid[i * GRID + j].push(s);
  }
  bounds(s, includeMotion = false) {
    if (s.t === 'cyl' || s.t === 'barrel') return [s.x - s.r, s.z - s.r, s.x + s.r, s.z + s.r];
    let x0 = s.min[0], z0 = s.min[2], x1 = s.max[0], z1 = s.max[2];
    if (includeMotion && s.move) {
      const a = s.move.amp;
      if (s.move.axis === 0) { x0 -= a; x1 += a; } else if (s.move.axis === 2) { z0 -= a; z1 += a; }
    }
    return [x0, z0, x1, z1];
  }
  query(x0, z0, x1, z1, out = []) {
    this.stamp++;
    const cx0 = Math.max(0, Math.floor((x0 - ORIGIN) / CELL)), cx1 = Math.min(GRID - 1, Math.floor((x1 - ORIGIN) / CELL));
    const cz0 = Math.max(0, Math.floor((z0 - ORIGIN) / CELL)), cz1 = Math.min(GRID - 1, Math.floor((z1 - ORIGIN) / CELL));
    out.length = 0;
    for (let i = cx0; i <= cx1; i++) for (let j = cz0; j <= cz1; j++) {
      for (const s of this.grid[i * GRID + j]) {
        if (s._stamp === this.stamp) continue;
        s._stamp = this.stamp;
        if (s.t === 'barrel' && !s.alive) continue;
        out.push(s);
      }
    }
    return out;
  }
  // Moving platforms are a pure function of match time so client and server agree.
  setTime(t) {
    this.time = t;
    for (const m of this.movers) {
      const off = m.move.amp * Math.sin((t * Math.PI * 2) / m.move.period + m.move.phase);
      const ax = m.move.axis;
      const prev = m.min[ax];
      m.min[ax] = m.baseMin[ax] + off;
      m.max[ax] = m.baseMax[ax] + off;
      m.delta = [0, 0, 0];
      m.delta[ax] = m.min[ax] - prev;
    }
  }
}

// ---------- solid helpers ----------
function bottomOf(s) { return s.t === 'cyl' ? s.y0 : s.t === 'barrel' ? s.y : s.min[1]; }
function rampHeight(s, x, z) {
  const [x0, y0, z0] = s.min, [x1, y1, z1] = s.max;
  let u;
  switch (s.dir) {
    case '+x': u = (x - x0) / (x1 - x0); break;
    case '-x': u = (x1 - x) / (x1 - x0); break;
    case '+z': u = (z - z0) / (z1 - z0); break;
    default: u = (z1 - z) / (z1 - z0);
  }
  u = Math.min(1, Math.max(0, u));
  return y0 + (y1 - y0) * u;
}
// top surface height at the point of the footprint closest to (x,z)
function topNear(s, x, z) {
  if (s.t === 'cyl') return s.y1;
  if (s.t === 'barrel') return s.y + s.h;
  if (s.t === 'box') return s.max[1];
  const cx = Math.min(s.max[0], Math.max(s.min[0], x));
  const cz = Math.min(s.max[2], Math.max(s.min[2], z));
  return rampHeight(s, cx, cz);
}
// returns penetration info if circle (x,z,r) overlaps footprint
function circleOverlap(s, x, z, r) {
  if (s.t === 'cyl' || s.t === 'barrel') {
    const dx = x - s.x, dz = z - s.z;
    const d2 = dx * dx + dz * dz, rr = r + s.r;
    if (d2 >= rr * rr) return null;
    const d = Math.sqrt(d2) || 0.0001;
    return { nx: dx / d, nz: dz / d, pen: rr - d };
  }
  const cx = Math.min(s.max[0], Math.max(s.min[0], x));
  const cz = Math.min(s.max[2], Math.max(s.min[2], z));
  const dx = x - cx, dz = z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    return { nx: dx / d, nz: dz / d, pen: r - d };
  }
  // center inside rectangle: push along smallest axis
  const l = x - s.min[0], rr2 = s.max[0] - x, b = z - s.min[2], f = s.max[2] - z;
  const m = Math.min(l, rr2, b, f);
  if (m === l) return { nx: -1, nz: 0, pen: l + r };
  if (m === rr2) return { nx: 1, nz: 0, pen: rr2 + r };
  if (m === b) return { nx: 0, nz: -1, pen: b + r };
  return { nx: 0, nz: 1, pen: f + r };
}

const tmpList = [];
// Highest walkable surface under the player whose height <= maxY.
export function groundAt(world, x, z, maxY, r = MOVE.radius * 0.75) {
  let h = terrainHeight(x, z), id = -1, mat = null;
  const list = world.query(x - r - 0.5, z - r - 0.5, x + r + 0.5, z + r + 0.5, tmpList);
  for (const s of list) {
    if (s.mat === 'invisible') continue;
    if (!circleOverlap(s, x, z, r)) continue;
    const top = topNear(s, x, z);
    if (top <= maxY && top > h) { h = top; id = s.id; mat = s.mat; }
  }
  return { h, id, mat };
}

// Does any solid occupy the vertical span [y0,y1] at circle (x,z,r)?
export function blockedAt(world, x, z, y0, y1, r = MOVE.radius) {
  const list = world.query(x - r - 0.5, z - r - 0.5, x + r + 0.5, z + r + 0.5, tmpList);
  for (const s of list) {
    if (!circleOverlap(s, x, z, r)) continue;
    const top = topNear(s, x, z), bot = bottomOf(s);
    if (top > y0 && bot < y1) return true;
  }
  return false;
}

export function makeBody(x = 0, y = 0, z = 0) {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, onGround: false, crouch: false, slideT: 0, slideCd: 0, jumpCd: 0,
    padCd: 0, teleCd: 0, groundId: -1, groundMat: null, sprinting: false, airTime: 0, leaping: false,
  };
}

function resolveHorizontal(world, p, height) {
  const r = MOVE.radius;
  const feet = p.y, head = p.y + height;
  for (let iter = 0; iter < 3; iter++) {
    let any = false;
    const list = world.query(p.x - r - 1, p.z - r - 1, p.x + r + 1, p.z + r + 1, tmpList);
    for (const s of list) {
      const bot = bottomOf(s);
      if (bot >= head - 0.02) continue;
      const ov = circleOverlap(s, p.x, p.z, r);
      if (!ov) continue;
      const top = topNear(s, p.x, p.z);
      if (top <= feet + MOVE.stepHeight) continue; // can step onto it
      p.x += ov.nx * (ov.pen + 0.001);
      p.z += ov.nz * (ov.pen + 0.001);
      const vn = p.vx * ov.nx + p.vz * ov.nz;
      if (vn < 0) { p.vx -= vn * ov.nx; p.vz -= vn * ov.nz; }
      any = true;
    }
    if (!any) break;
  }
}

const STEEP = 1.6;
function terrainBlocks(x0, z0, x1, z1, feet) {
  const h1 = terrainHeight(x1, z1);
  if (h1 <= feet + 0.05) return false;
  const h0 = terrainHeight(x0, z0);
  const d = Math.hypot(x1 - x0, z1 - z0) || 1e-4;
  return (h1 - h0) / d > STEEP;
}

/**
 * Advance a character body.
 * inp: { f, s, jump, sprint, crouch, yaw, ads }
 * opts: { speedMul, noInput }
 * returns array of events ('jump','land','pad','tele:<id>','lava','slide')
 */
export function stepCharacter(world, p, inp, dt, opts = {}) {
  const events = [];
  const speedMul = opts.speedMul ?? 1;
  p.jumpCd = Math.max(0, p.jumpCd - dt);
  p.slideCd = Math.max(0, p.slideCd - dt);
  p.padCd = Math.max(0, p.padCd - dt);
  p.teleCd = Math.max(0, p.teleCd - dt);

  // carried by moving platform
  if (p.onGround && p.groundId >= 0) {
    const s = world.solids[p.groundId];
    if (s && s.move) { p.x += s.delta[0]; p.z += s.delta[2]; }
  }

  // crouch / slide
  const wasCrouch = p.crouch;
  if (inp.crouch) p.crouch = true;
  else if (p.crouch) {
    // stand up only with headroom
    if (!blockedAt(world, p.x, p.z, p.y + MOVE.crouchHeight, p.y + MOVE.height, MOVE.radius * 0.9)) p.crouch = false;
  }
  const hspeed = Math.hypot(p.vx, p.vz);
  if (p.crouch && !wasCrouch && p.onGround && hspeed > MOVE.walk * 1.05 && p.slideCd <= 0) {
    p.slideT = MOVE.slideTime;
    p.slideCd = 1.8;
    const k = (hspeed + MOVE.slideBoost) / hspeed;
    p.vx *= k; p.vz *= k;
    events.push('slide');
  }
  if (!p.crouch) p.slideT = 0;
  if (p.slideT > 0) p.slideT -= dt;
  const sliding = p.slideT > 0 && p.onGround;

  // wish direction
  const sy = Math.sin(inp.yaw), cy = Math.cos(inp.yaw);
  let wx = -sy * inp.f + cy * inp.s;
  let wz = -cy * inp.f - sy * inp.s;
  const wl = Math.hypot(wx, wz);
  if (wl > 1e-4) { wx /= wl; wz /= wl; }
  p.sprinting = !!(inp.sprint && inp.f > 0 && !p.crouch && !inp.ads);
  let maxSpeed = MOVE.walk * speedMul;
  if (p.sprinting) maxSpeed *= MOVE.sprintMul;
  if (p.crouch) maxSpeed *= MOVE.crouchMul;
  if (inp.ads) maxSpeed *= MOVE.adsMul;
  if (opts.noInput) { wx = 0; wz = 0; }

  const ice = p.onGround && onIce(p.x, p.z) && p.groundId < 0;
  if (p.onGround) {
    // friction
    const sp = Math.hypot(p.vx, p.vz);
    if (sp > 0) {
      const fr = sliding ? MOVE.slideFriction : ice ? MOVE.iceFriction : MOVE.friction;
      const drop = Math.max(sp, 1.5) * fr * dt;
      const ns = Math.max(0, sp - drop);
      p.vx *= ns / sp; p.vz *= ns / sp;
    }
    if (!sliding && wl > 1e-4) {
      const cur = p.vx * wx + p.vz * wz;
      const add = maxSpeed - cur;
      if (add > 0) {
        // Quake-style: acceleration scales with the target speed so friction never caps walk/sprint below their set values
        const acc = Math.min(add, (ice ? MOVE.iceAccel : MOVE.accelGround * maxSpeed * (opts.accelMul ?? 1)) * dt);
        p.vx += acc * wx; p.vz += acc * wz;
      }
    } else if (sliding && wl > 1e-4) {
      // slight steering while sliding
      const sp2 = Math.hypot(p.vx, p.vz);
      p.vx += wx * 6 * dt; p.vz += wz * 6 * dt;
      const ns = Math.hypot(p.vx, p.vz) || 1;
      p.vx *= sp2 / ns; p.vz *= sp2 / ns;
    }
    if (inp.jump && p.jumpCd <= 0 && !opts.noInput) {
      p.vy = MOVE.jump;
      p.onGround = false;
      p.jumpCd = 0.28;
      p.groundId = -1;
      events.push('jump');
    }
  } else if (wl > 1e-4) {
    const cur = p.vx * wx + p.vz * wz;
    const add = Math.min(maxSpeed, 7.2) - cur;
    if (add > 0) {
      const acc = Math.min(add, MOVE.accelAir * dt * 2.2);
      p.vx += acc * wx; p.vz += acc * wz;
    }
  }

  p.vy -= MOVE.gravity * dt;
  if (p.vy < -MOVE.maxFall) p.vy = -MOVE.maxFall;

  const height = p.crouch ? MOVE.crouchHeight : MOVE.height;
  const wasGround = p.onGround;
  const travel = Math.hypot(p.vx, p.vy, p.vz) * dt;
  const n = Math.max(1, Math.ceil(travel / 0.25));
  const h = dt / n;
  let landed = false;
  const fallSpeed = -p.vy;
  for (let i = 0; i < n; i++) {
    const feetBefore = p.y;
    // horizontal with terrain steepness check per axis
    const nx = p.x + p.vx * h;
    if (terrainBlocks(p.x, p.z, nx, p.z, p.y)) p.vx = 0; else p.x = nx;
    const nz = p.z + p.vz * h;
    if (terrainBlocks(p.x, p.z, p.x, nz, p.y)) p.vz = 0; else p.z = nz;
    resolveHorizontal(world, p, height);

    // vertical
    p.y += p.vy * h;
    const g = groundAt(world, p.x, p.z, Math.max(feetBefore, p.y) + MOVE.stepHeight);
    if (p.y <= g.h) {
      if (!p.onGround && p.vy < -2) landed = true;
      p.y = g.h;
      if (p.vy < 0) p.vy = 0;
      p.onGround = true;
      p.groundId = g.id; p.groundMat = g.mat;
    } else if (wasGround && p.vy <= 0 && p.y - g.h < 0.4 && p.jumpCd < 0.2) {
      p.y = g.h; p.vy = 0; p.onGround = true; p.groundId = g.id; p.groundMat = g.mat;
    } else {
      p.onGround = false; p.groundId = -1;
    }
    // ceiling
    if (p.vy > 0) {
      const head = p.y + height, prevHead = feetBefore + height;
      const list = world.query(p.x - 1, p.z - 1, p.x + 1, p.z + 1, tmpList);
      for (const s of list) {
        const bot = bottomOf(s);
        if (bot >= prevHead - 0.05 && bot < head && circleOverlap(s, p.x, p.z, MOVE.radius * 0.9)) {
          p.y = bot - height - 0.001; p.vy = 0;
          break;
        }
      }
    }
  }
  if (landed) { events.push('land:' + fallSpeed.toFixed(1)); p.leaping = false; }
  if (!p.onGround) p.airTime += dt; else p.airTime = 0;

  // hazards & features
  if (inLava(p.x, p.z, p.y)) {
    p.vy = LAVA.bounce;
    p.onGround = false;
    events.push('lava');
  }
  for (const pad of JUMP_PADS) {
    if (p.padCd > 0) break;
    const dx = p.x - pad.x, dz = p.z - pad.z;
    if (dx * dx + dz * dz < pad.r * pad.r && Math.abs(p.y - pad.y) < 0.5) {
      p.vx = pad.v[0]; p.vy = pad.v[1]; p.vz = pad.v[2];
      p.onGround = false; p.groundId = -1; p.padCd = 0.6; p.jumpCd = 0.3;
      events.push('pad');
    }
  }
  if (p.teleCd <= 0) {
    for (const t of TELEPORTERS) {
      const dx = p.x - t.x, dz = p.z - t.z;
      if (dx * dx + dz * dz < t.r * t.r && Math.abs(p.y - t.y) < 1.5) {
        const dest = TELEPORTERS.find((o) => o.id === t.to);
        const sp = Math.max(4, Math.hypot(p.vx, p.vz));
        p.x = dest.exit[0]; p.y = dest.exit[1] + 0.05; p.z = dest.exit[2];
        p.vx = -Math.sin(dest.exitYaw) * sp; p.vz = -Math.cos(dest.exitYaw) * sp; p.vy = 0;
        p.teleCd = 1.2;
        events.push('tele:' + dest.id);
        break;
      }
    }
  }
  return events;
}

// ---------- raycasting ----------
function rayBox(ox, oy, oz, dx, dy, dz, min, max) {
  let tmin = -Infinity, tmax = Infinity, axis = -1, sign = 0;
  const o = [ox, oy, oz], d = [dx, dy, dz];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < min[a] || o[a] > max[a]) return null;
    } else {
      let t1 = (min[a] - o[a]) / d[a], t2 = (max[a] - o[a]) / d[a];
      let s = -1;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = a; sign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  if (tmax < 0) return null;
  const n = [0, 0, 0];
  if (axis >= 0) n[axis] = sign;
  return { t0: tmin, t1: tmax, n };
}

function rayRamp(ox, oy, oz, dx, dy, dz, s) {
  const hit = rayBox(ox, oy, oz, dx, dy, dz, s.min, s.max);
  if (!hit) return null;
  // plane height function f(t) = plane(p(t)) - y(t) = a + b t ; inside when f >= 0
  const [x0, y0, z0] = s.min, [x1, y1, z1] = s.max;
  let a, b, nx = 0, nz = 0;
  const H = y1 - y0;
  switch (s.dir) {
    case '+x': { const k = H / (x1 - x0); a = y0 + k * (ox - x0) - oy; b = k * dx - dy; nx = -k; break; }
    case '-x': { const k = H / (x1 - x0); a = y0 + k * (x1 - ox) - oy; b = -k * dx - dy; nx = k; break; }
    case '+z': { const k = H / (z1 - z0); a = y0 + k * (oz - z0) - oy; b = k * dz - dy; nz = -k; break; }
    default: { const k = H / (z1 - z0); a = y0 + k * (z1 - oz) - oy; b = -k * dz - dy; nz = k; }
  }
  let t0 = hit.t0, t1 = hit.t1, n = hit.n;
  // solve a + b t >= 0
  if (Math.abs(b) < 1e-9) { if (a < 0) return null; }
  else {
    const tc = -a / b;
    if (b > 0) { if (tc > t0) { t0 = tc; const l = Math.hypot(nx, 1, nz); n = [nx / l, 1 / l, nz / l]; } }
    else if (tc < t1) t1 = tc;
  }
  if (t0 > t1 || t1 < 0) return null;
  return { t0, t1, n };
}

function rayCyl(ox, oy, oz, dx, dy, dz, cx, cz, r, y0, y1) {
  const px = ox - cx, pz = oz - cz;
  const A = dx * dx + dz * dz;
  let t0 = -Infinity, t1 = Infinity, n = [0, 0, 0];
  if (A > 1e-9) {
    const B = 2 * (px * dx + pz * dz), C = px * px + pz * pz - r * r;
    const disc = B * B - 4 * A * C;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    t0 = (-B - sq) / (2 * A); t1 = (-B + sq) / (2 * A);
    const hx = px + dx * t0, hz = pz + dz * t0;
    n = [hx / r, 0, hz / r];
  } else if (px * px + pz * pz > r * r) return null;
  // clip vertical
  if (Math.abs(dy) > 1e-9) {
    let ta = (y0 - oy) / dy, tb = (y1 - oy) / dy;
    let capN = dy > 0 ? -1 : 1;
    if (ta > tb) { const tt = ta; ta = tb; tb = tt; }
    if (ta > t0) { t0 = ta; n = [0, capN, 0]; }
    if (tb < t1) t1 = tb;
  } else if (oy < y0 || oy > y1) return null;
  if (t0 > t1 || t1 < 0) return null;
  return { t0, t1, n };
}

const rayList = [];
/** Raycast against the world. Returns {t, n:[x,y,z], kind:'terrain'|'solid'|'barrel', id} or null */
export function raycastWorld(world, ox, oy, oz, dx, dy, dz, maxDist, opts = {}) {
  let best = null;
  // broadphase: cells along ray bounding box (rays are mostly short-ish; long rays query wide but grid is small)
  const ex = ox + dx * maxDist, ez = oz + dz * maxDist;
  const list = world.query(Math.min(ox, ex) - 1, Math.min(oz, ez) - 1, Math.max(ox, ex) + 1, Math.max(oz, ez) + 1, rayList);
  for (const s of list) {
    if (s.mat === 'invisible' && !opts.includeInvisible) continue;
    let h;
    if (s.t === 'box') h = rayBox(ox, oy, oz, dx, dy, dz, s.min, s.max);
    else if (s.t === 'ramp') h = rayRamp(ox, oy, oz, dx, dy, dz, s);
    else if (s.t === 'cyl') h = rayCyl(ox, oy, oz, dx, dy, dz, s.x, s.z, s.r, s.y0, s.y1);
    else if (s.t === 'barrel') h = rayCyl(ox, oy, oz, dx, dy, dz, s.x, s.z, s.r, s.y, s.y + s.h);
    if (!h) continue;
    const t = h.t0 >= 0 ? h.t0 : 0;
    if (t > maxDist) continue;
    if (!best || t < best.t) best = { t, n: h.n, kind: s.t === 'barrel' ? 'barrel' : 'solid', id: s.id, mat: s.mat };
  }
  // terrain march
  const limit = best ? best.t : maxDist;
  const step = 0.6;
  let prevT = 0;
  let prevAbove = oy - terrainHeight(ox, oz);
  if (prevAbove < 0) return { t: 0, n: [0, 1, 0], kind: 'terrain' };
  for (let t = step; t <= limit + step; t += step) {
    const tt = Math.min(t, limit);
    const y = oy + dy * tt;
    if (y > 60 && dy >= 0) break;
    const above = y - terrainHeight(ox + dx * tt, oz + dz * tt);
    if (above < 0) {
      let a = prevT, b = tt;
      for (let k = 0; k < 8; k++) {
        const m = (a + b) / 2;
        if (oy + dy * m - terrainHeight(ox + dx * m, oz + dz * m) < 0) b = m; else a = m;
      }
      const hx = ox + dx * a, hz = oz + dz * a;
      const e = 0.3;
      const nx = terrainHeight(hx - e, hz) - terrainHeight(hx + e, hz);
      const nz = terrainHeight(hx, hz - e) - terrainHeight(hx, hz + e);
      const l = Math.hypot(nx, 2 * e, nz);
      return { t: a, n: [nx / l, (2 * e) / l, nz / l], kind: 'terrain' };
    }
    prevT = tt; prevAbove = above;
    if (tt >= limit) break;
  }
  return best;
}

export function hasLineOfSight(world, ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const d = Math.hypot(dx, dy, dz);
  if (d < 1e-4) return true;
  const hit = raycastWorld(world, ax, ay, az, dx / d, dy / d, dz / d, d);
  return !hit || hit.t >= d - 0.15;
}

// Player hitboxes: head sphere, torso box (hips to shoulders), legs box (feet to hips).
// Heights follow the character rig: hips sit at ~0.95 m standing, ~0.66 m crouched.
// Hit zones match the operative models: the head mesh is ~0.38 m wide and spans 1.51-1.86 m standing
// (centre 1.69) and 1.20-1.58 m crouched (centre 1.39); hips sit at 0.95 / 0.66.
export function playerHitShapes(pl) {
  const crouch = !!pl.crouch;
  return {
    legTop: crouch ? 0.64 : 0.92,
    bodyTop: crouch ? 1.2 : 1.5,
    headY: crouch ? 1.39 : 1.69,
    headR: 0.2,
    half: 0.42,
  };
}

/** Ray vs player. Returns { t, zone: 'head' | 'body' | 'legs', head } for the nearest hit, or null.
 *  pad widens the body/legs for lag tolerance; headPad (default: the same) widens the head. */
export function rayHitPlayer(ox, oy, oz, dx, dy, dz, pl, maxDist, pad = 0, headPad = pad) {
  const s = playerHitShapes(pl);
  let best = null;
  const take = (t, zone) => { if (t >= 0 && t <= maxDist && (!best || t < best.t)) best = { t, zone, head: zone === 'head' }; };
  // head sphere
  const cx = pl.x - ox, cy = pl.y + s.headY - oy, cz = pl.z - oz;
  const tca = cx * dx + cy * dy + cz * dz;
  if (tca > 0) {
    const d2 = cx * cx + cy * cy + cz * cz - tca * tca;
    const r = s.headR + headPad;
    if (d2 < r * r) take(tca - Math.sqrt(r * r - d2), 'head');
  }
  const h = s.half + pad;
  const torso = rayBox(ox, oy, oz, dx, dy, dz, [pl.x - h, pl.y + s.legTop, pl.z - h], [pl.x + h, pl.y + s.bodyTop, pl.z + h]);
  if (torso) take(torso.t0, 'body');
  const legs = rayBox(ox, oy, oz, dx, dy, dz, [pl.x - h * 0.8, pl.y, pl.z - h * 0.8], [pl.x + h * 0.8, pl.y + s.legTop, pl.z + h * 0.8]);
  if (legs) take(legs.t0, 'legs');
  return best;
}
// Volt's blink: move up to `dist` meters horizontally, stopping short of walls.
export function computeBlink(world, b, dx, dz, dist = 10) {
  const l = Math.hypot(dx, dz);
  if (l < 1e-4) return null;
  dx /= l; dz /= l;
  let best = null;
  for (const oy of [1.0, 0.35, 1.6]) {
    const hit = raycastWorld(world, b.x, b.y + oy, b.z, dx, 0, dz, dist + 0.7);
    const d = hit ? Math.max(0, hit.t - 0.75) : dist;
    if (!best || d > best) best = d;
    if (!hit) break;
  }
  const x = b.x + dx * best, z = b.z + dz * best;
  const g = groundAt(world, x, z, b.y + 1.2);
  return { x, y: Math.max(g.h, b.y), z };
}

// ---------- projectiles ----------
// Grenade: bouncy; returns true if it bounced this step
export function stepGrenade(world, g, dt) {
  g.vy -= MOVE.gravity * dt;
  const sp = Math.hypot(g.vx, g.vy, g.vz);
  if (sp < 1e-4) return false;
  let remaining = sp * dt;
  let bounced = false;
  for (let k = 0; k < 3 && remaining > 1e-4; k++) {
    const dx = g.vx / sp, dy = g.vy / sp, dz = g.vz / sp;
    const hit = raycastWorld(world, g.x, g.y, g.z, dx, dy, dz, remaining + 0.15, { includeInvisible: true });
    if (hit && hit.t <= remaining + 0.15) {
      const t = Math.max(0, hit.t - 0.15);
      g.x += dx * t; g.y += dy * t; g.z += dz * t;
      const [nx, ny, nz] = hit.n;
      const vn = g.vx * nx + g.vy * ny + g.vz * nz;
      g.vx -= 2 * vn * nx; g.vy -= 2 * vn * ny; g.vz -= 2 * vn * nz;
      if (ny > 0.6) { g.vx *= 0.42; g.vz *= 0.42; g.vy *= 0.38; } // floors grip: settle within a few metres
      else { g.vx *= 0.65; g.vy *= 0.6; g.vz *= 0.65; }          // walls stay lively for bank shots
      if (ny > 0.6 && Math.abs(g.vy) < 1.5) { g.vy = 0; g.vx *= 0.6; g.vz *= 0.6; }
      remaining -= t;
      bounced = Math.abs(vn) > 2;
      break;
    } else {
      g.x += dx * remaining; g.y += dy * remaining; g.z += dz * remaining;
      remaining = 0;
    }
  }
  const floor = terrainHeight(g.x, g.z);
  if (g.y < floor + 0.12) { g.y = floor + 0.12; if (g.vy < 0) g.vy = -g.vy * 0.4; }
  // rolling resistance while touching any surface below (terrain or solids)
  const under = raycastWorld(world, g.x, g.y, g.z, 0, -1, 0, 0.35);
  if (under || g.y < floor + 0.3) { const k = Math.max(0, 1 - 4.5 * dt); g.vx *= k; g.vz *= k; }
  return bounced;
}
