// Malicious client: none of this may crash the server or deal outsized damage.
import { io } from 'socket.io-client';
const s = io('http://localhost:3000', { transports: ['websocket'] });
const v = io('http://localhost:3000', { transports: ['websocket'] });
let code, attackerId, victimId, hurtTotal = 0;
s.on('connect', () => {
  s.emit('pi', {}, 1);                          // non-function ack
  s.emit('room:create', { name: 'Evil', character: '__proto__', room: 'X' }, (r) => {
    code = r.code; attackerId = r.id;
    s.emit('char', 'constructor');
    s.emit('settings', { mode: '__proto__', botCount: 0, fillBots: false });
    v.emit('room:join', { name: 'Victim', character: 'vanguard', code }, (r2) => {
      victimId = r2.id;
      v.on('hurt', (h) => (hurtTotal += h.d));
      s.emit('ready', true); v.emit('ready', true);
    });
  });
});
const spawns = {};
for (const c of [s, v]) c.on('spawn', (sp) => (spawns[sp.id] = sp));
s.on('round:start', () => setTimeout(() => {
  s.emit('chat', { text: '/dev live' });
  setTimeout(() => {
    const a = spawns[attackerId], b = spawns[victimId];
    // put both players face to face in the open
    s.emit('chat', { text: '/dev tp 0 0 30' }); v.emit('chat', { text: '/dev tp 0 0 25' });
    setTimeout(() => {
      s.emit('ab');                                            // ability with bogus character
      s.emit('f', { w: 'rifle', o: [0, 1.62, 30], d: [0, 0, -1], h: [null, 5, 'x', [victimId, 1, 1], [victimId, 1, 1], [victimId, 1, 1]] });
      s.emit('f', { w: 'rifle', o: [NaN, 1, 1], d: [0, 0, -1], h: [] });
      s.emit('gr', { o: [0, 0, 0], d: ['a', null, {}] });
      s.emit('st', { x: 0, y: 500, z: 30, vx: 1e9, fl: 0 });  // fly hack
      s.emit('sw', '__proto__'); s.emit('ml', { evil: 1 });
      setTimeout(() => {
        console.log(JSON.stringify({ victimDamageFromOneShot: hurtTotal, serverAlive: s.connected && v.connected }));
        process.exit(0);
      }, 1500);
    }, 800);
  }, 4000);
}, 300));
setTimeout(() => { console.log('timeout', { hurtTotal }); process.exit(1); }, 20000);
