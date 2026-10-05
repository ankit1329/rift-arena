// Auto-generated multi-layer navigation grid for bots, with A* pathfinding.
import { World, blockedAt, makeBody, stepCharacter } from '../shared/physics.js';
import { terrainHeight, inLava, JUMP_PADS, TELEPORTERS, BOUND } from '../shared/map.js';
import { MOVE } from '../shared/constants.js';

const CELL = 1;
const MIN = -BOUND + 1, MAX = BOUND - 1;
const N = Math.floor((MAX - MIN) / CELL) + 1;

class MinHeap {
  constructor() { this.a = []; }
  push(n, f) { const a = this.a; a.push([f, n]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } }
    return top[1];
  }
  get size() { return this.a.length; }
}

export class NavGrid {
  constructor() {
    const t0 = Date.now();
    const world = new World();
    // ignore movers for nav purposes
    world.solids = world.solids.filter((s) => !s.move);
    world.grid = world.grid.map((cell) => cell.filter((s) => !s.move && s.t !== 'barrel'));
    this.world = world;
    this.nodes = [];       // {x,y,z,ci,links:[{to,cost,kind}]}
    this.cells = new Array(N * N);
    const list = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = MIN + i * CELL, z = MIN + j * CELL;
      const cands = [terrainHeight(x, z)];
      world.query(x - 0.1, z - 0.1, x + 0.1, z + 0.1, list);
      for (const s of list) {
        if (s.mat === 'invisible') continue;
        if (s.t === 'box' && x >= s.min[0] && x <= s.max[0] && z >= s.min[2] && z <= s.max[2]) cands.push(s.max[1]);
        else if (s.t === 'ramp' && x >= s.min[0] && x <= s.max[0] && z >= s.min[2] && z <= s.max[2]) cands.push(rampH(s, x, z));
        else if (s.t === 'cyl' && Math.hypot(x - s.x, z - s.z) < s.r) cands.push(s.y1);
      }
      const ci = i * N + j;
      this.cells[ci] = [];
      for (const h of cands) {
        if (inLava(x, z, h)) continue;
        if (h > 40) continue;
        if (blockedAt(world, x, z, h + 0.55, h + 1.75, 0.5)) continue;
        if (h === cands[0] && terrainSlope(x, z) > 1.3) continue;
        if (this.cells[ci].some((id) => Math.abs(this.nodes[id].y - h) < 0.3)) continue;
        const id = this.nodes.length;
        this.nodes.push({ x, y: h, z, ci, i, j, links: [] });
        this.cells[ci].push(id);
      }
    }
    // links
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const n of this.nodes) {
      for (const [di, dj] of dirs) {
        const ni = n.i + di, nj = n.j + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        for (const mid of this.cells[ni * N + nj]) {
          const m = this.nodes[mid];
          const dy = m.y - n.y;
          if (dy > 0.8) continue;
          if (dy < -0.7) {
            // drop: we must be able to walk off our height into that column
            if (dy < -9) continue;
            if (blockedAt(world, m.x, m.z, n.y + 0.55, n.y + 1.75, 0.45)) continue;
          }
          if (di && dj) {
            // no corner cutting
            const a = this.findNear(n.i + di, n.j, n.y), b = this.findNear(n.i, n.j + dj, n.y);
            if (a < 0 || b < 0) continue;
          }
          const cost = Math.hypot(di, dj) * CELL + (dy < -0.7 ? 0.5 : 0);
          n.links.push({ to: mid, cost, kind: dy < -0.7 ? 'drop' : 'walk' });
        }
      }
    }
    // jump pad links - simulate trajectory to find landing
    for (const pad of JUMP_PADS) {
      const from = this.nearest(pad.x, pad.y, pad.z, 2);
      const b = makeBody(pad.x, pad.y + 0.05, pad.z);
      const w = new World();
      b.vx = pad.v[0]; b.vy = pad.v[1]; b.vz = pad.v[2]; b.onGround = false; b.padCd = 1;
      for (let k = 0; k < 240; k++) { stepCharacter(w, b, { f: 0, s: 0, yaw: 0 }, 1 / 60); if (b.onGround && k > 10) break; }
      const to = this.nearest(b.x, b.y, b.z, 2);
      if (from >= 0 && to >= 0) {
        // make all nodes on the pad lead to the landing
        for (const n of this.nodes) if (Math.hypot(n.x - pad.x, n.z - pad.z) < pad.r && Math.abs(n.y - pad.y) < 0.6) n.links.push({ to, cost: 6, kind: 'pad' });
      }
    }
    for (const t of TELEPORTERS) {
      const dest = TELEPORTERS.find((o) => o.id === t.to);
      const to = this.nearest(dest.exit[0], dest.exit[1], dest.exit[2], 3);
      for (const n of this.nodes) if (Math.hypot(n.x - t.x, n.z - t.z) < t.r && to >= 0) n.links.push({ to, cost: 3, kind: 'tele' });
    }
    this.buildTime = Date.now() - t0;
  }
  findNear(i, j, y) {
    if (i < 0 || j < 0 || i >= N || j >= N) return -1;
    for (const id of this.cells[i * N + j]) if (Math.abs(this.nodes[id].y - y) <= MOVE.stepHeight + 0.1) return id;
    return -1;
  }
  nearest(x, y, z, radius = 3) {
    const ci = Math.round((x - MIN) / CELL), cj = Math.round((z - MIN) / CELL);
    let best = -1, bd = Infinity;
    const R = Math.ceil(radius / CELL);
    for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) {
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      for (const id of this.cells[i * N + j]) {
        const n = this.nodes[id];
        const dy = n.y - y;
        if (dy > 1.2) continue; // don't pick surfaces above our head
        const d = (n.x - x) ** 2 + (n.z - z) ** 2 + dy * dy * 4;
        if (d < bd) { bd = d; best = id; }
      }
    }
    return best;
  }
  randomNode(rng = Math.random) {
    return this.nodes[Math.floor(rng() * this.nodes.length)];
  }
  findPath(startId, goalId, maxIter = 30000) {
    if (startId < 0 || goalId < 0) return null;
    if (startId === goalId) return [this.nodes[goalId]];
    const goal = this.nodes[goalId];
    const g = new Map([[startId, 0]]);
    const came = new Map();
    const open = new MinHeap();
    const closed = new Set();
    open.push(startId, 0);
    let iter = 0;
    while (open.size && iter++ < maxIter) {
      const cur = open.pop();
      if (cur === goalId) {
        const path = [];
        let c = cur;
        while (c !== undefined) { path.push(this.nodes[c]); c = came.get(c); }
        path.reverse();
        return this.smooth(path);
      }
      if (closed.has(cur)) continue;
      closed.add(cur);
      const gc = g.get(cur);
      for (const l of this.nodes[cur].links) {
        if (closed.has(l.to)) continue;
        const ng = gc + l.cost;
        if (ng < (g.get(l.to) ?? Infinity)) {
          g.set(l.to, ng);
          came.set(l.to, cur);
          const n = this.nodes[l.to];
          open.push(l.to, ng + Math.hypot(n.x - goal.x, n.y - goal.y, n.z - goal.z));
        }
      }
    }
    return null;
  }
  // drop collinear intermediate nodes to reduce waypoint count
  smooth(path) {
    if (path.length < 3) return path;
    const out = [path[0]];
    for (let k = 1; k < path.length - 1; k++) {
      const a = out[out.length - 1], b = path[k], c = path[k + 1];
      const d1x = Math.sign(b.x - a.x), d1z = Math.sign(b.z - a.z), d2x = Math.sign(c.x - b.x), d2z = Math.sign(c.z - b.z);
      const jump = Math.abs(c.y - b.y) > 0.7 || Math.hypot(c.x - b.x, c.z - b.z) > 1.6;
      if (d1x !== d2x || d1z !== d2z || jump || Math.abs(b.y - a.y) > 0.3) out.push(b);
    }
    out.push(path[path.length - 1]);
    return out;
  }
}

function rampH(s, x, z) {
  const [x0, y0, z0] = s.min, [x1, y1, z1] = s.max;
  let u;
  if (s.dir === '+x') u = (x - x0) / (x1 - x0);
  else if (s.dir === '-x') u = (x1 - x) / (x1 - x0);
  else if (s.dir === '+z') u = (z - z0) / (z1 - z0);
  else u = (z1 - z) / (z1 - z0);
  return y0 + (y1 - y0) * Math.min(1, Math.max(0, u));
}
function terrainSlope(x, z) {
  const e = 0.5;
  const gx = (terrainHeight(x + e, z) - terrainHeight(x - e, z)) / (2 * e);
  const gz = (terrainHeight(x, z + e) - terrainHeight(x, z - e)) / (2 * e);
  return Math.hypot(gx, gz);
}
