// Fast-forward balance simulation: bot-only matches with operatives rotated evenly through all slots.
// Runs the real Room + Bot code on a virtual clock (much faster than real time).
// Usage: node test/balance.sim.js [matches=12] [secondsPerMatch=240] [skill=hard]
let T = 0;
Object.defineProperty(globalThis, 'performance', { value: { now: () => T }, configurable: true });

const { Room } = await import('../server/room.js');
const { CHARACTER_IDS } = await import('../shared/constants.js');

const MATCHES = +(process.argv[2] || 12);
const SECS = +(process.argv[3] || 240);
const SKILL = process.argv[4] || 'hard';
const manager = { io: { to: () => ({ emit() {} }) }, roomsChanged() {} };
const stats = Object.fromEntries(CHARACTER_IDS.map((c) => [c, { kills: 0, deaths: 0, damage: 0, score: 0, abilities: 0, n: 0 }]));
const t0 = Date.now();

for (let m = 0; m < MATCHES; m++) {
  const room = new Room(manager, { code: 'SIM' + m, name: 'sim', isPublic: false });
  Object.assign(room.settings, { fillBots: true, botCount: 8, rounds: 1, roundTime: SECS, scoreLimit: 1e9, botSkill: SKILL, mode: 'ffa' });
  room.syncBots();
  const bots = room.bots();
  bots.forEach((b, i) => { b.character = CHARACTER_IDS[(i + m) % CHARACTER_IDS.length]; });
  const origUse = room.useAbility.bind(room);
  room.useAbility = (p) => { const ok = origUse(p); if (ok) stats[p.character].abilities++; return ok; };
  room.startMatch();
  const dt = 1 / 30;
  for (let i = 0; i < (SECS + 4) * 30 && room.phase === 'playing'; i++) { T += dt * 1000; room.tick(dt); }
  for (const b of bots) {
    const s = stats[b.character];
    s.kills += b.tKills; s.deaths += b.tDeaths; s.damage += b.damage; s.score += b.tScore; s.n++;
  }
}

const rows = Object.entries(stats).map(([c, s]) => ({
  character: c, slots: s.n, kd: +(s.kills / Math.max(1, s.deaths)).toFixed(2),
  killsPerMin: +((s.kills / s.n) / (SECS / 60)).toFixed(2), dmgPerMin: Math.round((s.damage / s.n) / (SECS / 60)),
  scorePerMatch: Math.round(s.score / s.n), abilityUsesPerMin: +((s.abilities / s.n) / (SECS / 60)).toFixed(2),
}));
console.table(rows);
const kds = rows.map((r) => r.kd);
console.log(`spread of K/D: ${Math.min(...kds)} - ${Math.max(...kds)}  (skill=${SKILL}, ${MATCHES} matches x ${SECS}s, ${((Date.now() - t0) / 1000).toFixed(1)}s wall)`);
process.exit(0);
