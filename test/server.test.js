// Headless integration test: one socket client hosts a room full of bots and watches a match.
// Usage: node test/server.test.js [seconds] [mode]
import { io } from 'socket.io-client';

const URL = process.env.URL || 'http://localhost:3000';
const SECS = +(process.argv[2] || 40);
const MODE = process.argv[3] || 'ffa';
const s = io(URL, { transports: ['websocket'] });
const stats = { kills: 0, snaps: 0, shots: 0, booms: 0, pickups: 0, medals: [], rounds: [], chat: 0, anns: [], hurt: 0, spawns: 0 };
let myId, lastSnap;

s.on('connect', () => {
  s.emit('room:create', { name: 'Tester', character: 'volt', room: 'Test Room' }, (r) => {
    if (r.error) { console.log('create error', r.error); process.exit(1); }
    myId = r.id;
    console.log('joined room', r.code, 'as', myId);
    s.emit('settings', { mode: MODE, botCount: 7, fillBots: true, rounds: 3, roundTime: 90, botSkill: 'hard' });
    s.emit('chat', { text: 'hello world' });
    setTimeout(() => s.emit('ready', true), 300);
  });
});
s.on('lobby', (l) => { if (l.phase === 'countdown') console.log('countdown, players:', l.players.map((p) => `${p.name}(${p.character}${p.bot ? ',bot' : ''})`).join(' ')); });
s.on('chat', () => stats.chat++);
s.on('match:start', (m) => console.log('match:start round', m.round, 'players', m.players.length, 'pickups', m.pickups.length));
s.on('round:start', (r) => console.log('round:start', r));
s.on('s', (snap) => { stats.snaps++; lastSnap = snap; });
s.on('shot', () => stats.shots++);
s.on('boom', () => stats.booms++);
s.on('got', () => stats.pickups++);
s.on('spawn', () => stats.spawns++);
s.on('hurt', () => stats.hurt++);
s.on('ann', (a) => stats.anns.push(a.text));
s.on('kill', (k) => { stats.kills++; if (k.m?.length) stats.medals.push(...k.m); });
s.on('round:end', (r) => { stats.rounds.push(r.winner?.name); console.log('round:end', r.round, 'winner', r.winner, 'reason', r.reason); });
s.on('match:end', (m) => console.log('match:end awards', m.awards.map((a) => `${a.label}:${a.name}(${a.value})`).join(', ')));
s.on('pos', () => {});

// keep our (human) player standing still but alive & sending state
let me = null;
s.on('spawn', (sp) => { if (sp.id === myId) me = { x: sp.x, y: sp.y, z: sp.z }; });
setInterval(() => { if (me) s.emit('st', { ...me, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, fl: 2, w: 'rifle' }); }, 33);

setTimeout(() => {
  console.log('\n--- after', SECS, 's ---');
  console.log({ kills: stats.kills, snaps: stats.snaps, shots: stats.shots, booms: stats.booms, pickups: stats.pickups, spawns: stats.spawns, hurt: stats.hurt, chat: stats.chat, rounds: stats.rounds });
  console.log('medals:', [...new Set(stats.medals)].join(', '));
  console.log('announcements:', stats.anns.slice(0, 12));
  if (lastSnap) console.log('last snap players:', lastSnap.p.map((p) => p.slice(0, 4).join(',')).join(' | '), 'uplink', lastSnap.u);
  process.exit(0);
}, SECS * 1000);
