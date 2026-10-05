// "The Citadel" - arena definition shared by server (collision, bots, validation) and client (rendering, prediction).
//
// Coordinate system: x = east, z = south, y = up. Playable area is roughly -74..74 on x and z.
//
//                      N (-z)   LAVA FORGE  (sniper roof, overcharge island, moving platforms)
//      W (-x) HILLS (rocket hilltop, haste)   CITADEL (hellstorm on top)   RUINS (shotgun) E (+x)
//                      S (+z)   ICE LAKE    (mega health, SMG watchtower)

export const MAP_NAME = 'The Citadel';
export const BOUND = 74;
export const LAVA_Y = -2.2;
export const LAVA_RECT = { x0: -53, x1: 53, z0: -59, z1: -37 };
export const ICE_RECT = { x0: -40, x1: 40, z0: 36, z1: 73 };

function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
function bump(x, z, cx, cz, r, h) {
  const dx = x - cx, dz = z - cz;
  return h * Math.exp(-(dx * dx + dz * dz) / (r * r));
}

export function terrainHeight(x, z) {
  let h = 0;
  // West hills
  h += bump(x, z, -56, 0, 14, 9);
  h += bump(x, z, -46, -27, 10, 5);
  h += bump(x, z, -61, 31, 12, 6);
  h += bump(x, z, -38, 17, 7, 2.5);
  // gentle dunes elsewhere
  h += bump(x, z, 30, 40, 9, 1.2) + bump(x, z, -22, 28, 8, 0.8) + bump(x, z, 64, 40, 10, 2);
  // Lava trench
  const tz = 1 - smoothstep(6, 10, Math.abs(z + 48));
  const tx = 1 - smoothstep(46, 52, Math.abs(x));
  const trench = tz * tx;
  if (trench > 0) h = h * (1 - trench) + (-4) * trench;
  // Perimeter mountains
  const e = Math.max(Math.abs(x), Math.abs(z));
  if (e > 68) h += Math.min(26, Math.pow(e - 68, 1.5) * 1.2) + Math.min(1, Math.max(0, (e - 72) / 8)) * (Math.sin(x * 0.21) * Math.cos(z * 0.17) * 5 + Math.sin(x * 0.067 + z * 0.043) * 9 + Math.sin(x * 0.53 + 1.3) * Math.cos(z * 0.47) * 1.6 + 8);
  return h;
}

export function inLava(x, z, feetY) {
  return feetY < LAVA_Y + 0.35 && x > LAVA_RECT.x0 && x < LAVA_RECT.x1 && z > LAVA_RECT.z0 && z < LAVA_RECT.z1;
}
export function onIce(x, z) {
  return x > ICE_RECT.x0 && x < ICE_RECT.x1 && z > ICE_RECT.z0 && z < ICE_RECT.z1;
}

// ---------- solids ----------
const solids = [];
let sid = 0;
function box(x0, y0, z0, x1, y1, z1, mat = 'concrete', extra = {}) {
  const s = { id: sid++, t: 'box', min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)], max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)], mat, ...extra };
  solids.push(s);
  return s;
}
// ramp ascends in direction dir: '+x' means height grows with x
function ramp(x0, y0, z0, x1, y1, z1, dir, mat = 'concrete') {
  const s = { id: sid++, t: 'ramp', min: [x0, y0, z0], max: [x1, y1, z1], dir, mat };
  solids.push(s);
  return s;
}
function cyl(x, z, r, y0, y1, mat = 'concrete', extra = {}) {
  const s = { id: sid++, t: 'cyl', x, z, r, y0, y1, mat, ...extra };
  solids.push(s);
  return s;
}
function crate(x, z, s = 2, stack = 1, y = null) {
  const by = y ?? Math.max(0, terrainHeight(x, z));
  for (let i = 0; i < stack; i++) box(x - s / 2, by + i * s, z - s / 2, x + s / 2, by + (i + 1) * s, z + s / 2, 'crate');
}

// ===== CITADEL (center) =====
box(-9, 0, -9, 9, 3, 9, 'concrete');                 // base platform
ramp(9, 0, -3, 17, 3, 3, '-x', 'metal');             // east ramp up to base
ramp(-17, 0, -3, -9, 3, 3, '+x', 'metal');           // west ramp
box(-4.5, 3, -4.5, 4.5, 12, 4.5, 'metal');           // tower core (Hellstorm on top)
box(-4.5, 12, -4.5, -3.6, 12.9, -1.5, 'metalDark');  // little cover lips on top
box(3.6, 12, 1.5, 4.5, 12.9, 4.5, 'metalDark');
// cover on base platform
box(-8, 3, -1.2, -6.5, 4.2, 1.2, 'metal');
box(6.5, 3, -1.2, 8, 4.2, 1.2, 'metal');
// plaza cover
crate(-14, -14, 2, 2); crate(-12, -14.5, 2, 1);
crate(14, 14, 2, 2); crate(12, 14.5, 2, 1);
crate(14, -13, 2, 1); crate(-14, 13, 2, 1);
box(-22, 0, -10, -20.5, 1.4, -4, 'concrete');
box(20.5, 0, 4, 22, 1.4, 10, 'concrete');
box(-4, 0, 18, 4, 1.3, 19.5, 'concrete');
box(-4, 0, -19.5, 4, 1.3, -18, 'concrete');
// corner pylons
for (const [x, z] of [[-24, -24], [24, -24], [-24, 24], [24, 24]]) cyl(x, z, 1.1, 0, 8, 'pylon');

// ===== LAVA FORGE (north) =====
box(-31.6, -0.5, -60, -28.4, 0.15, -36, 'metal');    // west bridge
box(28.4, -0.5, -60, 31.6, 0.15, -36, 'metal');      // east bridge
box(-3.5, -4, -51.5, 3.5, 0.8, -44.5, 'metalDark');  // overcharge island
cyl(0, -41.3, 0.95, -4, 0.35, 'metal');              // stepping stone
cyl(0, -55, 0.95, -4, 0.35, 'metal');                // north stepping stone
// moving platforms across the lava
box(-15.5, -0.3, -49.5, -12.5, 0.2, -46.5, 'mover', { move: { axis: 2, amp: 7.5, period: 9, phase: 0 } });
box(12.5, -0.3, -49.5, 15.5, 0.2, -46.5, 'mover', { move: { axis: 2, amp: 7.5, period: 9, phase: Math.PI } });
// forge buildings
box(-26, 0, -74, -10, 6, -63, 'forge');
ramp(-10, 0, -72, -2, 6, -66, '-x', 'metal');
box(-26, 6, -74, -24.8, 7, -63, 'forge'); box(-26, 6, -74, -10, 7, -72.8, 'forge');   // roof parapets
box(10, 0, -74, 26, 4, -63, 'forge');
ramp(2, 0, -72, 10, 4, -66, '+x', 'metal');
box(24.8, 4, -74, 26, 5, -63, 'forge');
cyl(-40, -68, 2.6, 0, 20, 'stack');
cyl(40, -68, 2.6, 0, 20, 'stack');
crate(-4, -62, 2, 1); crate(4, -60, 2, 2); crate(-36, -62, 2, 1); crate(34, -61, 2, 1);
box(-50, 0, -36, -44, 1.2, -34.5, 'concrete');
box(44, 0, -36, 50, 1.2, -34.5, 'concrete');
box(-10, 0, -35.5, -4, 1.2, -34, 'concrete');
box(4, 0, -35.5, 10, 1.2, -34, 'concrete');

// ===== RUINS (east) =====
box(42, 0, -12, 58, 7, -11, 'ruin');                 // north wall
box(57, 0, -12, 58, 7, 8, 'ruin');                   // east wall
box(42, 0, 7, 47, 7, 8, 'ruin');                     // south wall + door
box(51, 0, 7, 58, 7, 8, 'ruin');
box(47, 4.2, 7, 51, 7, 8, 'ruin');
box(42, 0, -12, 43, 7, -5, 'ruin');                  // west wall + door
box(42, 0, -1, 43, 7, 8, 'ruin');
box(42, 4.2, -5, 43, 7, -1, 'ruin');
box(50, 3.5, -11, 57, 4, 7, 'wood');                 // mezzanine
ramp(43, 0, -11, 50, 4, -7.5, '+x', 'wood');       // interior ramp
box(50, 4, 6, 50.4, 5, 7, 'wood');
// window holes (lower wall sections on north side outside)
box(36, 0, 14, 37, 3, 24, 'ruin');
box(36, 0, -25, 46, 2.4, -24, 'ruin');
box(62, 0, 14, 63, 4.5, 26, 'ruin');
box(47, 0, 18, 56, 1.5, 19, 'ruin');
box(60, 0, -26, 68, 3, -25, 'ruin');
box(30, 0, -6, 31, 2, 4, 'ruin');
for (const [x, z, h] of [[36, -6, 6], [36, 4, 4.5], [66, -18, 7], [66, 0, 5], [64, 18, 6], [52, 28, 3.5], [44, -32, 5]]) cyl(x, z, 0.8, 0, h, 'column');
box(52, 0, 30, 58, 0.9, 31.6, 'column');             // fallen column
crate(62, 8, 2, 1); crate(38, 30, 2, 2); crate(68, -8, 2, 1);

// ===== HILLS (west) =====
const rocks = [[-48, 10, 1.6], [-64, -10, 2.2], [-40, -12, 1.4], [-52, -40, 2.0], [-66, 44, 2.4], [-36, 34, 1.5], [-58, 18, 1.2], [-70, -30, 2.5], [-46, 52, 1.8]];
for (const [x, z, r] of rocks) cyl(x, z, r, terrainHeight(x, z) - 1, terrainHeight(x, z) + r * 1.1, 'rock', { shape: 'rock' });
// trees (deterministic pseudo-random placement)
let seed = 1337;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
export const TREES = [];
for (let i = 0; i < 46; i++) {
  const x = -72 + rnd() * 40, z = -60 + rnd() * 122;
  if (Math.abs(x + 56) < 6 && Math.abs(z) < 6) continue;  // keep hilltop clear
  if (z < -34 && x > -52) continue;                       // keep lava clear
  if (x > -36 && Math.abs(z) < 8) continue;
  if (Math.abs(x + 38) < 4 && Math.abs(z + 2) < 4) continue; // jump pad
  const y = terrainHeight(x, z);
  const h = 4 + rnd() * 3;
  TREES.push({ x, z, y, h, s: 0.8 + rnd() * 0.6 });
  cyl(x, z, 0.4, y - 0.5, y + h * 0.75, 'trunk', { shape: 'tree' });
}
box(-31, 0, 8, -29.6, 1.4, 16, 'wood');   // log walls
box(-34, 0, -22, -27, 1.2, -20.6, 'wood');

// ===== ICE LAKE (south) =====
for (const [x, z, w, d, h] of [[-22, 46, 3, 3, 2.6], [-8, 62, 4, 2.5, 3.2], [10, 44, 3, 4, 2.2], [-30, 60, 2.5, 2.5, 4], [18, 52, 2.5, 2.5, 1.6], [-14, 40, 2, 5, 1.4], [32, 44, 3, 2, 2.4], [6, 66, 3, 3, 2.8]]) {
  box(x - w / 2, 0, z - d / 2, x + w / 2, h, z + d / 2, 'ice');
}
box(22, 0, 57, 28, 6, 63, 'iceTower');               // watchtower
ramp(12, 0, 57.5, 22, 6, 62.5, '+x', 'metal');
box(22, 6, 57, 28, 7, 57.6, 'iceTower');
box(27.4, 6, 57, 28, 7, 63, 'iceTower');

// ===== perimeter / boundary =====
box(-BOUND - 4, -10, -BOUND - 4, BOUND + 4, 80, -BOUND, 'invisible');
box(-BOUND - 4, -10, BOUND, BOUND + 4, 80, BOUND + 4, 'invisible');
box(-BOUND - 4, -10, -BOUND, -BOUND, 80, BOUND, 'invisible');
box(BOUND, -10, -BOUND, BOUND + 4, 80, BOUND, 'invisible');

// corner bunkers near teleporters
for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
  const cx = sx * 62, cz = sz * 62;
  box(cx - sx * 5, 0, cz - 4, cx - sx * 4, 1.2, cz + 4, 'concrete');
  box(cx - 4, 0, cz - sz * 5, cx + 4, 1.2, cz - sz * 4, 'concrete');
}

export const SOLIDS = solids;

// ---------- interactive features ----------
function g(x, z, y) { return y ?? Math.max(terrainHeight(x, z), 0); }

export const JUMP_PADS = [
  { x: 0, y: 3, z: 7.8, r: 1.2, v: [0, 21, -4] },
  { x: 0, y: 3, z: -7.8, r: 1.2, v: [0, 21, 4] },
  { x: -38, y: terrainHeight(-38, -2), z: -2, r: 1.3, v: [-14, 21, 1.2] },
  { x: 36, y: terrainHeight(36, 46), z: 46, r: 1.2, v: [-9.4, 18, 12] }, // ice lake -> watch tower
];

export const TELEPORTERS = [
  { id: 'NE', x: 62, z: -62, to: 'SW' },
  { id: 'SW', x: -62, z: 62, to: 'NE' },
  { id: 'NW', x: -62, z: -62, to: 'SE' },
  { id: 'SE', x: 62, z: 62, to: 'NW' },
];
for (const t of TELEPORTERS) {
  t.y = g(t.x, t.z); t.r = 1.3;
  // exit faces toward the map center
  t.exitYaw = Math.atan2(t.x, t.z); // forward = (-sin yaw, -cos yaw) faces the center
  const l = Math.hypot(t.x, t.z);
  t.exit = [t.x - (t.x / l) * 3.2, t.y, t.z - (t.z / l) * 3.2];
}

export const UPLINKS = [
  { name: 'Ruins', x: 50, y: 0, z: -2 },
  { name: 'Hilltop', x: -56, y: terrainHeight(-56, 0), z: 0 },
  { name: 'Ice Lake', x: -12, y: 0, z: 52 },
  { name: 'Citadel', x: 0, y: 3, z: 0 },
  { name: 'Forge', x: -18, y: 6, z: -68.5 },
];

export const PICKUP_SPOTS = [
  { type: 'w_minigun', x: 0, z: 0, y: 12 },
  { type: 'quad', x: 0, z: -48, y: 0.8 },
  { type: 'w_sniper', x: -18, z: -68.5, y: 6 },
  { type: 'armor', x: 18, z: -68.5, y: 4 },
  { type: 'w_shotgun', x: 54, z: 0, y: 4 },
  { type: 'w_rocket', x: -56, z: 0 },
  { type: 'haste', x: -44, z: 4 },
  { type: 'w_smg', x: 25, z: 60, y: 6 },
  { type: 'mega', x: 0, z: 54 },
  { type: 'health', x: -7, z: -6, y: 3 },
  { type: 'health', x: 7, z: 6, y: 3 },
  { type: 'health', x: 64, z: -6 },
  { type: 'health', x: -64, z: -18 },
  { type: 'health', x: -28, z: 62 },
  { type: 'health', x: 0, z: -66 },
  { type: 'health', x: 46, z: 40 },
  { type: 'health', x: 24, z: -26 },
  { type: 'armor', x: 46, z: -2 },
  { type: 'armor', x: -46, z: 44 },
  { type: 'armor', x: 0, z: 26 },
  { type: 'ammo', x: 22, z: 0 },
  { type: 'ammo', x: -22, z: 2 },
  { type: 'ammo', x: 0, z: -30 },
  { type: 'ammo', x: 60, z: 52 },
  { type: 'ammo', x: -60, z: -48 },
  { type: 'ammo', x: 58, z: -48 },
  { type: 'grenades', x: 30, z: -30 },
  { type: 'grenades', x: -30, z: 32 },
  { type: 'grenades', x: 36, z: 22 },
  { type: 'grenades', x: -36, z: -30 },
];
for (const p of PICKUP_SPOTS) p.y = g(p.x, p.z, p.y ?? undefined);

export const BARRELS = [
  [12, -12], [-12, 12], [-14, -32], [14, -32], [38, 10], [46, 14], [-30, -30], [28, 40], [-30, 42], [0, -60], [64, -28], [-52, 26], [56, 36], [-8, 30],
].map(([x, z], i) => ({ id: i, x, z, y: g(x, z) }));

export const SPAWNS = [
  [-66, -20], [-66, 20], [66, -12], [66, 24], [-34, -66], [34, -66], [-50, 62], [50, 62],
  [0, 66], [-26, 24], [26, -22], [26, 26], [-26, -24], [-46, -30], [46, 46], [-62, 4],
  [62, -40], [-62, -40], [60, 46], [-60, 48],
].map(([x, z]) => ({ x, z, y: g(x, z), team: x > 40 ? 'red' : x < -40 ? 'blue' : null }));

export const MAP_INFO = {
  name: MAP_NAME,
  zones: [
    { name: 'Citadel', x: 0, z: 0 }, { name: 'Lava Forge', x: 0, z: -55 }, { name: 'Ruins', x: 50, z: 0 },
    { name: 'Hills', x: -55, z: 0 }, { name: 'Ice Lake', x: 0, z: 54 },
  ],
};
