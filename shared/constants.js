// Shared game definitions used by both server and client.

export const MAX_PLAYERS = 8;
export const TICK_RATE = 30;        // server simulation Hz
export const SNAPSHOT_RATE = 20;    // server -> client snapshots Hz
export const INPUT_RATE = 30;       // client -> server state Hz

export const RULES = {
  countdown: 5,          // lobby countdown once everyone is ready
  roundStartFreeze: 3,   // seconds of "get ready" at round start
  roundIntermission: 9,  // scoreboard between rounds
  matchEndTime: 14,      // results screen before returning to lobby
  respawnTime: 4,
  spawnProtection: 2,
  regenDelay: 5,
  regenRate: 10,         // hp / sec
  overhealDecay: 3,      // hp / sec above max
  armorAbsorb: 0.6,      // fraction of damage soaked by armor
  assistWindow: 10,      // seconds
  assistMinDamage: 25,
  uplinkRotate: 50,      // seconds each uplink zone stays active
  uplinkRadius: 7,
  uplinkPointsPerSec: 6,
  weaponDropLife: 15,
};

export const MODES = {
  ffa: { id: 'ffa', name: 'Free For All', desc: 'Every operative for themselves. Highest score wins the round.', teams: false },
  tdm: { id: 'tdm', name: 'Team Battle', desc: 'Red vs Blue. Team with the highest combined score wins the round.', teams: true },
};

export const DEFAULT_SETTINGS = {
  mode: 'ffa',
  rounds: 3,          // best of N
  roundTime: 180,     // seconds
  scoreLimit: 2500,   // per-round score that ends a round early (team limit is x2)
  fillBots: true,     // auto-fill empty slots with bots
  botCount: 5,
  botSkill: 'normal', // easy | normal | hard
};

export const SCORE = {
  kill: 100,
  headshotKill: 50,
  assist: 40,
  firstBlood: 50,
  revenge: 30,
  shutdown: 75,       // ending a streak of 3+
  suicide: -50,
  meleeKill: 50,
  multikillWindow: 3.5,
  multikill: { 2: ['DOUBLE KILL', 50], 3: ['TRIPLE KILL', 100], 4: ['QUAD KILL', 150], 5: ['RAMPAGE', 250] },
  streaks: { 3: ['KILLING SPREE', 50], 5: ['UNSTOPPABLE', 100], 7: ['GODLIKE', 150], 10: ['LEGENDARY', 250] },
};

export const TEAM_COLORS = { red: 0xff4757, blue: 0x3d8bff };

export const CHARACTERS = {
  vanguard: {
    id: 'vanguard', name: 'Vanguard', role: 'Juggernaut', hp: 110, speed: 0.9,
    color: 0x3d7bff, accent: 0x9fd0ff, visor: 0x7df9ff, build: 'heavy',
    ability: { id: 'fortify', name: 'Fortify', cd: 20, dur: 4, armor: 25, dr: 0.25, desc: 'Gain 25 armor and take 25% less damage for 4s.' },
    passive: 'Heavy plating: +10% max health.',
    stats: { health: 5, speed: 2, mobility: 2, power: 4 },
  },
  phantom: {
    id: 'phantom', name: 'Phantom', role: 'Infiltrator', hp: 95, speed: 1.1,
    color: 0x7b3dff, accent: 0xd7b8ff, visor: 0xff4df0, build: 'slim',
    ability: { id: 'cloak', name: 'Cloak', cd: 14, dur: 6, desc: 'Turn nearly invisible and move 15% faster for 6s. Firing reveals you.' },
    passive: 'Silent steps: your footsteps are almost inaudible to enemies.',
    stats: { health: 2, speed: 5, mobility: 4, power: 3 },
  },
  volt: {
    id: 'volt', name: 'Volt', role: 'Skirmisher', hp: 105, speed: 1.06,
    color: 0xffd23d, accent: 0xfff3b0, visor: 0x3dffef, build: 'normal',
    ability: { id: 'blink', name: 'Blink', cd: 6, dur: 1.5, desc: 'Teleport 10m in your move direction; take 35% less damage for 1.5s after.' },
    passive: 'Static legs: faster sprint acceleration.',
    stats: { health: 3, speed: 4, mobility: 5, power: 3 },
  },
  blaze: {
    id: 'blaze', name: 'Blaze', role: 'Assault', hp: 110, speed: 1.0,
    color: 0xff5a1f, accent: 0xffc29a, visor: 0xffe14d, build: 'normal',
    ability: { id: 'leap', name: 'Rocket Leap', cd: 8, dur: 0, slam: 55, desc: 'Blast into the air. Landing creates a shockwave (55 dmg).' },
    passive: 'Heatproof: lava deals half damage.',
    stats: { health: 3, speed: 3, mobility: 5, power: 4 },
  },
  pulse: {
    id: 'pulse', name: 'Pulse', role: 'Medic', hp: 100, speed: 1.0,
    color: 0x22e08a, accent: 0xb8ffd9, visor: 0xffffff, build: 'normal',
    ability: { id: 'heal', name: 'Bio Burst', cd: 14, dur: 0, heal: 50, desc: 'Heal 50 HP instantly. Nearby teammates heal 40.' },
    passive: 'Nanites: regenerate up to 80% health (others only to 50%).',
    stats: { health: 3, speed: 3, mobility: 3, power: 3 },
  },
  echo: {
    id: 'echo', name: 'Echo', role: 'Recon', hp: 105, speed: 1.0,
    color: 0x00c2ff, accent: 0xa8ecff, visor: 0xff3d6e, build: 'slim',
    ability: { id: 'scan', name: 'Sonar Pulse', cd: 14, dur: 7, desc: 'Reveal all enemies through walls for 7s.' },
    passive: 'Sharp eyes: +15% headshot damage.',
    stats: { health: 3, speed: 3, mobility: 3, power: 4 },
  },
};
export const CHARACTER_IDS = Object.keys(CHARACTERS);

// type: hitscan | projectile
// interval = seconds between shots. spread = radians (cone half-angle) when hip-firing.
// Zone multipliers (head / body / legs) - see README 'Damage zones' for the reasoning and kill breakpoints:
//  - head scales with how hard each hit is to land (slow precision weapons high, fast spray weapons low)
//  - legs punish sloppy aim most on precision weapons; spray/spread weapons barely (they naturally hit low)
//  - values chosen so headshot breakpoints are the same for every operative (95-115 HP); only Echo's passive shifts them
export const WEAPONS = {
  rifle: {
    id: 'rifle', name: 'Pulse Rifle', slot: 1, type: 'hitscan', dmg: 13, head: 1.8, body: 1, legs: 0.8, interval: 0.1, auto: true,
    mag: 30, reserve: 180, reload: 1.6, spread: 0.018, adsSpread: 0.004, range: 220, falloff: [40, 90, 0.6],
    recoil: 0.015, zoom: 1.35, pellets: 1, tracer: 0x7df9ff, sound: 'rifle', moveMul: 1,
  },
  pistol: {
    id: 'pistol', name: 'Sidearm', slot: 2, type: 'hitscan', dmg: 30, head: 1.55, body: 1, legs: 0.75, interval: 0.2, auto: false,
    mag: 12, reserve: Infinity, reload: 1.1, spread: 0.012, adsSpread: 0.003, range: 160, falloff: [30, 70, 0.6],
    recoil: 0.025, zoom: 1.25, pellets: 1, tracer: 0xfff3b0, sound: 'pistol', moveMul: 1.05,
  },
  smg: {
    id: 'smg', name: 'Viper SMG', slot: 5, type: 'hitscan', dmg: 11, head: 1.5, body: 1, legs: 0.85, interval: 0.06, auto: true,
    mag: 40, reserve: 160, reload: 1.4, spread: 0.03, adsSpread: 0.015, range: 120, falloff: [18, 45, 0.5],
    recoil: 0.01, zoom: 1.2, pellets: 1, tracer: 0xb8ffd9, sound: 'smg', moveMul: 1.05, power: true,
  },
  shotgun: {
    id: 'shotgun', name: 'Breaker Shotgun', slot: 5, type: 'hitscan', dmg: 11, head: 1.4, body: 1, legs: 0.9, interval: 0.85, auto: false,
    mag: 6, reserve: 30, reload: 2.0, spread: 0.075, adsSpread: 0.055, range: 60, falloff: [10, 30, 0.35],
    recoil: 0.06, zoom: 1.15, pellets: 11, tracer: 0xffc29a, sound: 'shotgun', moveMul: 1, power: true,
  },
  sniper: {
    id: 'sniper', name: 'Longshot Rail', slot: 5, type: 'hitscan', dmg: 90, head: 2.2, body: 1, legs: 0.65, interval: 1.25, auto: false,
    mag: 5, reserve: 20, reload: 2.2, spread: 0.06, adsSpread: 0.0, range: 400, falloff: null,
    recoil: 0.08, zoom: 4.5, scope: true, pellets: 1, tracer: 0xff3d6e, rail: true, sound: 'sniper', moveMul: 0.95, power: true,
  },
  rocket: {
    id: 'rocket', name: 'Havoc Launcher', slot: 5, type: 'projectile', dmg: 105, splash: 5.5, speed: 62, interval: 0.95, auto: false,
    mag: 4, reserve: 12, reload: 2.3, spread: 0, adsSpread: 0, range: 300, recoil: 0.07, zoom: 1.2,
    pellets: 1, sound: 'rocket', moveMul: 0.92, knock: 16, power: true,
  },
  minigun: {
    id: 'minigun', name: 'Hellstorm', slot: 5, type: 'hitscan', dmg: 13, head: 1.25, body: 1, legs: 0.9, interval: 0.045, auto: true, spinup: 0.45,
    mag: 250, reserve: 0, reload: 0, spread: 0.035, adsSpread: 0.025, range: 160, falloff: [30, 80, 0.6],
    recoil: 0.004, zoom: 1.1, pellets: 1, tracer: 0xffe14d, sound: 'minigun', moveMul: 0.78, power: true, superWeapon: true,
  },
};

export const GRENADE = { dmg: 100, radius: 6.5, fuse: 2.0, speed: 28, knock: 12, max: 4, start: 2 };
// backstab 2.1x = 115.5: kills any operative without armour from behind (2.0x left 115-HP Vanguard on 5 HP)
export const MELEE = { dmg: 55, range: 2.6, interval: 0.7, backstabMul: 2.1 };

// Non-gun equipment in the weapon list: slot 3 knife (every melee skin shares MELEE's damage and reach),
// slot 4 a held frag (only while you have grenades). Picked-up power weapons are slot 5. Knife-out movement is a little quicker.
export const ITEMS = {
  knife: { id: 'knife', name: 'Knife', slot: 3, item: 'melee', interval: MELEE.interval, zoom: 1, spread: 0, adsSpread: 0, recoil: 0, moveMul: 1.08 },
  grenade: { id: 'grenade', name: 'Frag Grenade', slot: 4, item: 'throw', interval: 0.8, zoom: 1, spread: 0, adsSpread: 0, recoil: 0, moveMul: 1 },
};
// Wire codes for "what a player is holding" in snapshots: guns first, then items.
export const HELD_IDS = [...Object.keys(WEAPONS), ...Object.keys(ITEMS)];
export const BARREL = { dmg: 90, radius: 6.5, hp: 30, respawn: 30, knock: 14 };
export const LAVA = { dps: 40, bounce: 9.5 };

export const PICKUPS = {
  health:   { id: 'health',   name: 'Health Pack',    respawn: 15, color: 0x3dff8b, amount: 40 },
  mega:     { id: 'mega',     name: 'Mega Health',    respawn: 45, color: 0x00ffa2, amount: 100 },
  armor:    { id: 'armor',    name: 'Armor Shard',    respawn: 25, color: 0x3d9bff, amount: 50 },
  quad:     { id: 'quad',     name: 'Overcharge (2x damage)', respawn: 70, color: 0xc23dff, dur: 15 },
  haste:    { id: 'haste',    name: 'Haste',          respawn: 40, color: 0xffe14d, dur: 12 },
  ammo:     { id: 'ammo',     name: 'Ammo Crate',     respawn: 18, color: 0xffa53d },
  grenades: { id: 'grenades', name: 'Frag Grenades',  respawn: 20, color: 0xff7a3d, amount: 2 },
  w_smg:     { id: 'w_smg',     weapon: 'smg',     name: 'Viper SMG',       respawn: 20, color: 0xb8ffd9 },
  w_shotgun: { id: 'w_shotgun', weapon: 'shotgun', name: 'Breaker Shotgun', respawn: 20, color: 0xffc29a },
  w_sniper:  { id: 'w_sniper',  weapon: 'sniper',  name: 'Longshot Rail',   respawn: 25, color: 0xff3d6e },
  w_rocket:  { id: 'w_rocket',  weapon: 'rocket',  name: 'Havoc Launcher',  respawn: 30, color: 0xff5a1f },
  w_minigun: { id: 'w_minigun', weapon: 'minigun', name: 'Hellstorm',       respawn: 60, color: 0xffe14d },
};

export const MOVE = {
  walk: 6.2,
  sprintMul: 1.25,
  crouchMul: 0.5,
  adsMul: 0.65,
  accelGround: 11,   // x target speed per second (must exceed friction to reach top speed)
  accelAir: 10,
  friction: 9,
  iceFriction: 0.6,
  iceAccel: 9,
  gravity: 22,
  jump: 8.2,
  height: 1.8,
  crouchHeight: 1.15,
  eye: 1.62,
  crouchEye: 1.0,
  radius: 0.42,
  stepHeight: 0.65,
  slideBoost: 2.2,
  slideTime: 0.85,
  slideFriction: 1.2,
  maxFall: 50,
};

export function lerp(a, b, t) { return a + (b - a) * t; }
export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
