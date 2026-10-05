// Bot behaviour probe: watches bots for stuck periods and lava deaths. Usage: node test/bots.test.js [secs]
import { io } from 'socket.io-client';
const SECS = +(process.argv[2] || 60);
const s = io('http://localhost:3000', { transports: ['websocket'] });
const track = new Map(); // id -> [{t,x,z,alive}]
let kills = 0, lava = 0, world = 0, suicides = 0;
const weapons = {};
s.on('connect', () => s.emit('room:create', { name: 'Probe', character: 'echo', room: 'Probe' }, () => {
  s.emit('settings', { mode: 'ffa', botCount: 7, fillBots: true, rounds: 1, roundTime: 300, botSkill: 'normal' });
  setTimeout(() => s.emit('ready', true), 300);
}));
s.on('s', (snap) => { for (const p of snap.p) { if (!track.has(p[0])) track.set(p[0], []); track.get(p[0]).push({ t: snap.t, x: p[1], y: p[2], z: p[3], alive: p[6] & 1 }); } });
s.on('kill', (k) => { kills++; weapons[k.w] = (weapons[k.w] || 0) + 1; if (k.w === 'lava') lava++; if (k.w === 'world') world++; if (!k.k) suicides++; });
setTimeout(() => {
  const report = [];
  for (const [id, arr] of track) {
    if (id === 1) continue;
    let stuck = 0, windows = 0;
    for (let i = 0; i < arr.length; i += 60) { // 3s windows
      const a = arr[i], b = arr[Math.min(arr.length - 1, i + 59)];
      if (!a.alive || !b.alive || b.t - a.t < 2.5) continue;
      windows++;
      if (Math.hypot(b.x - a.x, b.z - a.z) < 1.5) stuck++;
    }
    report.push(`bot ${id}: ${stuck}/${windows} stuck windows`);
  }
  console.log(report.join('\n'));
  console.log({ kills, lava, world, suicides, weapons });
  process.exit(0);
}, SECS * 1000);
