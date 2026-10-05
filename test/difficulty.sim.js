// Measures bot lethality per skill level: accuracy and how long a "human-like" target survives.
// The target strafes left/right (like a player) and never shoots back. Usage: node test/difficulty.sim.js
let T = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => T }, configurable: true });
const { Room } = await import('../server/room.js');
const { makeBody } = await import('../shared/physics.js');

const manager = { io: { to: () => ({ emit() {} }) }, roomsChanged() {} };
for (const skill of ['easy', 'normal', 'hard']) {
  let shots = 0, hits = 0, deaths = 0, simSecs = 0;
  for (let m = 0; m < 6; m++) {
    const room = new Room(manager, { code: 'D' + m, name: 'd', isPublic: false });
    Object.assign(room.settings, { fillBots: true, botCount: 4, rounds: 1, roundTime: 600, scoreLimit: 1e9, botSkill: skill });
    room.syncBots();
    // the target: a fake "human" (no socket) controlled by this script
    const target = room.createPlayer('Target', 'volt', false);
    target.socket = null;
    room.startMatch();
    T += 3500; room.liveAt = room.clock();
    const dt = 1 / 30;
    for (let i = 0; i < 90 * 30; i++) {
      T += dt * 1000;
      // place target in the open plaza, strafing, slightly random
      if (target.alive) {
        const s = Math.sin(T / 700 + m) * 6;
        target.body.x = s; target.body.z = 26; target.body.y = 0; target.body.vx = Math.cos(T / 700 + m) * 8.6; target.body.vz = 0; target.body.onGround = true;
        target.history.unshift({ x: target.body.x, y: 0, z: 26, t: T / 1000 }); target.history.length = Math.min(target.history.length, 8);
      }
      // keep bots near the target so visibility/engagement is comparable across skills
      if (i % 150 === 0) for (const b of room.bots()) if (b.alive && Math.hypot(b.body.x, b.body.z - 26) > 30) { b.body.x = (Math.random() - 0.5) * 40; b.body.z = 46 + Math.random() * 6; b.body.y = 0.2; }
      room.tick(dt);
    }
    for (const b of room.bots()) { shots += b.shots; hits += b.hits; }
    deaths += target.tDeaths; simSecs += 90;
  }
  console.log(`${skill.padEnd(6)}  accuracy ${(100 * hits / Math.max(1, shots)).toFixed(1).padStart(5)}%   target deaths/min ${(deaths / (simSecs / 60)).toFixed(2)}`);
}
process.exit(0);
