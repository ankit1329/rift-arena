// End-to-end hit-zone damage check (needs a server started with RIFT_DEV=1).
// Two clients: an attacker fires single rifle / sniper / shotgun shots tagged with each zone; the victim records 'hurt'.
import { io } from 'socket.io-client';
import { WEAPONS } from '../shared/constants.js';

const URL = process.env.URL || 'http://localhost:3000';
const a = io(URL, { transports: ['websocket'] }), v = io(URL, { transports: ['websocket'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const got = [];
let victimId, fails = 0;
v.on('hurt', (h) => got.push(h.d));
const check = (label, expected) => {
  const d = got.shift();
  const okk = d === expected;
  if (!okk) fails++;
  console.log(`${okk ? 'ok  ' : 'FAIL'} ${label}: got ${d}, expected ${expected}`);
};

a.on('connect', () => a.emit('room:create', { name: 'Shooter', character: 'vanguard', room: 'Z' }, (r) => {
  a.emit('settings', { botCount: 0, fillBots: false });
  v.emit('room:join', { name: 'Target', character: 'pulse', code: r.code }, async (r2) => {
    victimId = r2.id;
    a.emit('ready', true); v.emit('ready', true);
    await wait(6500);
    a.emit('chat', { text: '/dev live' });
    await wait(300);
    a.emit('chat', { text: '/dev tp 0 0 30' }); v.emit('chat', { text: '/dev tp 0 0 22' }); v.emit('chat', { text: '/dev hp 9999' });
    await wait(2600); // spawn protection over
    const shoot = async (w, zones) => {
      a.emit('f', { w, o: [0, 1.62, 30], d: [0, -0.07, -1], h: zones.map(([z, n]) => [victimId, z, n]), l: 8 });
      await wait(WEAPONS[w].interval * 1000 + 150);
    };
    const R = WEAPONS.rifle;
    await shoot('rifle', [[0, 1]]); check('rifle body', Math.round(R.dmg));
    await shoot('rifle', [[1, 1]]); check('rifle head', Math.round(R.dmg * R.head));
    await shoot('rifle', [[2, 1]]); check('rifle legs', Math.round(R.dmg * R.legs));
    for (const [w, give] of [['sniper', 'sniper'], ['shotgun', 'shotgun']]) {
      a.emit('chat', { text: '/dev give ' + give });
      await wait(1300); // the fire interval carries across a weapon swap (anti-exploit), so let it elapse
      const W = WEAPONS[w];
      if (w === 'sniper') {
        await shoot(w, [[2, 1]]); check('sniper legs', Math.round(W.dmg * W.legs));
        await shoot(w, [[1, 1]]); check('sniper head', Math.round(W.dmg * W.head));
      } else {
        // 4 body + 2 head + 3 legs pellets in one blast -> one combined damage event
        await shoot(w, [[0, 4], [1, 2], [2, 3]]);
        check('shotgun mixed blast', Math.round(W.dmg * (4 * W.body + 2 * W.head + 3 * W.legs)));
        // pellet budget: claiming more pellets than the gun fires is capped at 11
        await shoot(w, [[1, 11], [0, 11]]);
        check('shotgun pellet cap', Math.round(W.dmg * 11 * W.head));
      }
    }
    console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
    process.exit(fails ? 1 : 0);
  });
}));
setTimeout(() => { console.log('timeout'); process.exit(1); }, 40000);
