// Quick sanity tests for the shared physics + map. Run: node test/physics.test.js
import { World, makeBody, stepCharacter, raycastWorld, groundAt, rayHitPlayer } from '../shared/physics.js';
import { SPAWNS, PICKUP_SPOTS, JUMP_PADS, terrainHeight, TELEPORTERS } from '../shared/map.js';

const world = new World();
let fails = 0;
const ok = (cond, msg) => { if (!cond) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };

function sim(body, inp, secs, t0 = 0) {
  const dt = 1 / 60; const ev = [];
  for (let i = 0; i < secs * 60; i++) { world.setTime(t0 + i * dt); ev.push(...stepCharacter(world, body, inp, dt)); }
  return ev;
}

// 1. Spawns are on valid ground and not inside solids
for (const s of SPAWNS) {
  const b = makeBody(s.x, s.y + 0.5, s.z);
  sim(b, { f: 0, s: 0, yaw: 0 }, 1);
  ok(b.onGround && Math.abs(b.x - s.x) < 0.05 && Math.abs(b.z - s.z) < 0.05, `spawn ${s.x},${s.z} stable (y=${b.y.toFixed(2)})`);
}

// 2. Walk up the east ramp onto the base platform
{
  const b = makeBody(22, 0, 0);
  sim(b, { f: 1, s: 0, yaw: Math.PI / 2 }, 2.5); // yaw=PI/2 -> forward = -x
  ok(b.y > 2.9 && b.x < 9, `walk up east ramp -> on platform y=${b.y.toFixed(2)} x=${b.x.toFixed(2)}`);
}

// 3. Jump pad to tower top
{
  const pad = JUMP_PADS[0];
  const b = makeBody(pad.x, pad.y + 0.3, pad.z + 1);
  sim(b, { f: 1, s: 0, yaw: 0 }, 1.0);
  sim(b, { f: 0, s: 0, yaw: 0 }, 2.5);
  ok(b.y > 11.9, `citadel jump pad lands on top y=${b.y.toFixed(2)} z=${b.z.toFixed(2)}`);
}
{
  const pad = JUMP_PADS[2];
  const b = makeBody(pad.x + 2, terrainHeight(pad.x + 2, pad.z) + 0.2, pad.z);
  sim(b, { f: 1, s: 0, yaw: Math.PI / 2 }, 0.5);
  sim(b, { f: 0, s: 0, yaw: 0 }, 2.5);
  ok(b.y > 7, `hill jump pad lands on hill y=${b.y.toFixed(2)} x=${b.x.toFixed(2)}`);
}
{
  const pad = JUMP_PADS[3];
  const b = makeBody(pad.x, pad.y + 0.2, pad.z);
  sim(b, { f: 0, s: 0, yaw: 0 }, 2.5);
  ok(b.y > 5.9, `ice jump pad lands on tower y=${b.y.toFixed(2)} x=${b.x.toFixed(2)} z=${b.z.toFixed(2)}`);
}

// 4. Walls block movement (ruins north wall at z=-12..-11, x 42..58)
{
  const b = makeBody(50, 0, -16);
  sim(b, { f: 1, s: 0, yaw: Math.PI }, 2); // yaw=PI -> forward = +z
  ok(b.z < -12.3, `ruins wall blocks z=${b.z.toFixed(2)}`);
}
// 5. Ruins interior ramp to mezzanine
{
  const b = makeBody(44, 0, -9);
  sim(b, { f: 1, s: 0, yaw: -Math.PI / 2 }, 2); // forward = +x
  ok(b.y > 3.9, `ruins ramp -> mezzanine y=${b.y.toFixed(2)} x=${b.x.toFixed(2)}`);
}
// 6. Lava bounces
{
  const b = makeBody(-20, 0, -48);
  const ev = sim(b, { f: 0, s: 0, yaw: 0 }, 1.5);
  ok(ev.includes('lava'), 'lava event fired');
}
// 7. Teleporter
{
  const t = TELEPORTERS[0];
  const b = makeBody(t.x, t.y + 0.1, t.z);
  const ev = sim(b, { f: 0, s: 0, yaw: 0 }, 0.2);
  ok(ev.some((e) => e.startsWith('tele:')) && Math.hypot(b.x - t.x, b.z - t.z) > 50, `teleport -> ${b.x.toFixed(1)},${b.z.toFixed(1)}`);
}
// 8. Mountains block leaving the arena
{
  const b = makeBody(60, 0, 0);
  sim(b, { f: 1, s: 0, yaw: -Math.PI / 2, sprint: true, jump: true }, 6);
  ok(b.x < 74, `boundary holds x=${b.x.toFixed(2)} y=${b.y.toFixed(2)}`);
}
// 9. Raycasts
{
  const h = raycastWorld(world, 0, 1.5, 30, 0, 0, -1, 100);
  ok(h && Math.abs(h.t - 21) < 0.1, `ray hits citadel base/cover at t=${h && h.t.toFixed(2)}`);
  const g = raycastWorld(world, 0, 10, 40, 0, -1, 0, 100);
  ok(g && g.kind === 'terrain' && Math.abs(g.t - 10) < 0.05, `ray hits terrain t=${g && g.t.toFixed(3)}`);
  const p = rayHitPlayer(0, 1.7, 10, 0, 0, -1, { x: 0, y: 0, z: 0 }, 50);
  ok(p && p.head, 'headshot ray hits head');
  const p2 = rayHitPlayer(0, 1.0, 10, 0, 0, -1, { x: 0, y: 0, z: 0 }, 50);
  ok(p2 && !p2.head, 'body ray hits body');
  // hit zones, standing and crouched (ray fired horizontally at the given height)
  const zoneAt = (y, crouch) => rayHitPlayer(0, y, 10, 0, 0, -1, { x: 0, y: 0, z: 0, crouch }, 50)?.zone;
  ok(zoneAt(1.7) === 'head' && zoneAt(1.1) === 'body' && zoneAt(0.5) === 'legs', `standing zones: ${zoneAt(1.7)}/${zoneAt(1.1)}/${zoneAt(0.5)}`);
  ok(zoneAt(1.4, true) === 'head' && zoneAt(0.9, true) === 'body' && zoneAt(0.3, true) === 'legs', `crouched zones: ${zoneAt(1.4, true)}/${zoneAt(0.9, true)}/${zoneAt(0.3, true)}`);
  // shoulders / upper chest are body, not head (used to be inside the old oversized head sphere)
  ok(zoneAt(1.42) === 'body', `upper chest is body: ${zoneAt(1.42)}`);
  // a shot passing 25 cm beside the head centre misses the head
  const side = rayHitPlayer(0.25, 1.69, 10, 0, 0, -1, { x: 0, y: 0, z: 0 }, 50);
  ok(!side || side.zone !== 'head', `25 cm beside the head is not a headshot: ${side && side.zone}`);
  // crouched: the visible head (1.39) is the head, the chest (1.0) is body
  ok(zoneAt(1.0, true) === 'body', `crouched chest is body: ${zoneAt(1.0, true)}`);
  ok(zoneAt(2.2) === undefined, 'ray above the head misses');
}
// 10. Pickups are reachable surfaces (not inside solids)
for (const p of PICKUP_SPOTS) {
  const g = groundAt(world, p.x, p.z, p.y + 0.5);
  ok(Math.abs(g.h - p.y) < 0.3, `pickup ${p.type} at ${p.x},${p.z} ground=${g.h.toFixed(2)} y=${p.y.toFixed(2)}`);
}
// 11. Moving platform carries player
{
  const b = makeBody(-14, 0.3, -40.5 + 0); // near platform position at t where sin=1 ... just test it rides
  world.setTime(0);
  const m = world.movers[0];
  const cx = (m.min[0] + m.max[0]) / 2, cz = (m.min[2] + m.max[2]) / 2;
  b.x = cx; b.z = cz; b.y = m.max[1] + 0.05;
  sim(b, { f: 0, s: 0, yaw: 0 }, 2, 0);
  const cz2 = (m.min[2] + m.max[2]) / 2;
  ok(Math.abs(b.z - cz2) < 0.3 && b.y > 0, `rides mover: body z=${b.z.toFixed(2)} platform z=${cz2.toFixed(2)}`);
}
// 12. Slide gives a speed boost
{
  const b = makeBody(0, 0, -21);
  sim(b, { f: 1, s: 0, yaw: 0, sprint: true }, 1);
  const before = Math.hypot(b.vx, b.vz);
  const ev = sim(b, { f: 1, s: 0, yaw: 0, sprint: true, crouch: true }, 0.05);
  ok(ev.includes('slide') && Math.hypot(b.vx, b.vz) > before, `slide boost ${before.toFixed(1)} -> ${Math.hypot(b.vx, b.vz).toFixed(1)}`);
}
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
