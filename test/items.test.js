// End-to-end: knife / grenade weapon slots, pings and voice-chat brokering (needs a server started with RIFT_DEV=1).
// Three clients in Team Battle: A and B are red, C is blue.
import { io } from 'socket.io-client';
import { HELD_IDS, MELEE } from '../shared/constants.js';

const URL = process.env.URL || 'http://localhost:3000';
const mk = () => io(URL, { transports: ['websocket'] });
const A = mk(), B = mk(), C = mk();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const emitAck = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
let fails = 0;
const ok = (cond, msg) => { if (!cond) fails++; console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); };

const log = { A: [], B: [], C: [] };
for (const [k, s] of Object.entries({ A, B, C })) for (const ev of ['vc:peers', 'vc:sig', 'vc:perm', 'vc:talk', 'ping', 'hurt', 's']) s.on(ev, (d) => log[k].push([ev, d]));
const last = (k, ev) => [...log[k]].reverse().find((e) => e[0] === ev)?.[1];
const count = (k, ev) => log[k].filter((e) => e[0] === ev).length;
const heldOf = (k, id) => { const s = last(k, 's'); const e = s?.p.find((x) => x[0] === id); return e ? HELD_IDS[e[7]] : undefined; };

(async () => {
  const ra = await emitAck(A, 'room:create', { name: 'Alpha', character: 'vanguard', room: 'ITEMS' });
  A.emit('settings', { mode: 'tdm', botCount: 0, fillBots: false });
  const rb = await emitAck(B, 'room:join', { name: 'Bravo', character: 'echo', code: ra.code });
  const rc = await emitAck(C, 'room:join', { name: 'Charlie', character: 'pulse', code: ra.code });
  const [a, b, c] = [ra.id, rb.id, rc.id];
  A.emit('team', 'red'); B.emit('team', 'red'); C.emit('team', 'blue');
  await wait(300);

  // ---------- voice brokering (lobby) ----------
  for (const s of [A, B, C]) s.emit('vc:join');
  await wait(400);
  ok(JSON.stringify([...last('A', 'vc:peers')].sort()) === JSON.stringify([b, c].sort()), `A sees voice peers B,C: ${JSON.stringify(last('A', 'vc:peers'))}`);
  A.emit('vc:sig', { to: b, data: { hello: 1 } });
  await wait(200);
  const sig = last('B', 'vc:sig');
  ok(sig && sig.from === a && sig.data.hello === 1, 'signalling relayed A -> B with sender id');
  const permA = last('A', 'vc:perm');
  ok(permA && permA.t.includes(b) && !permA.t.includes(c), `A's team channel = [B] only: ${JSON.stringify(permA)}`);
  ok(permA && permA.p.includes(b) && permA.p.includes(c), 'in the lobby, proximity reaches everyone');
  A.emit('vc:talk', 1); await wait(300);
  ok(last('B', 'vc:talk')?.[a] === 'r', 'B hears A on team radio');
  ok(!last('C', 'vc:talk')?.[a], 'enemy C does not hear A on team radio');
  A.emit('vc:talk', 2); await wait(300);
  ok(last('C', 'vc:talk')?.[a] === 'f', 'lobby proximity talk is flat and reaches C');
  A.emit('vc:talk', 0); await wait(300);
  ok(!last('B', 'vc:talk')?.[a] && !last('C', 'vc:talk')?.[a], 'release clears talk state');

  // ---------- start the match ----------
  for (const s of [A, B, C]) s.emit('ready', true);
  await wait(6500);
  A.emit('chat', { text: '/dev live' });
  await wait(300);
  A.emit('chat', { text: '/dev tp 0 0 30' }); C.emit('chat', { text: '/dev tp 0 0 22' }); B.emit('chat', { text: '/dev tp 40 0 60' });
  C.emit('chat', { text: '/dev hp 9999' });
  await wait(2700); // spawn protection over + perms recomputed

  // proximity during play: C (8 m) is in range, teammate B (50 m) is not
  const perm2 = last('A', 'vc:perm');
  ok(perm2.p.includes(c) && !perm2.p.includes(b) && perm2.t.includes(b), `in play: proximity [C], team [B]: ${JSON.stringify(perm2)}`);
  A.emit('vc:talk', 2); await wait(350);
  ok(last('C', 'vc:talk')?.[a] === '3', 'C hears A positionally (3D)');
  A.emit('vc:talk', 0);

  // ---------- pings ----------
  let nB = count('B', 'ping'), nC = count('C', 'ping');
  A.emit('pg', { k: 'e', t: c, x: 0, y: 0, z: 22 }); await wait(400);
  const pe = last('B', 'ping');
  ok(count('B', 'ping') === nB + 1 && pe.k === 'e' && pe.t === c && pe.c === 'pulse', `teammate B gets enemy ping: ${JSON.stringify(pe)}`);
  ok(count('C', 'ping') === nC, 'the pinged enemy never receives it');
  A.emit('pg', { k: 'l', x: 5, y: 0, z: 5 }); await wait(400);
  ok(last('B', 'ping')?.k === 'l', 'location ping relayed');
  A.emit('pg', { k: 'i', w: 'quad', x: 1, y: 0, z: 1 }); await wait(400);
  ok(last('B', 'ping')?.k === 'i' && last('B', 'ping')?.w === 'quad', 'item ping relayed');
  // enemy behind the ruins wall: not visible -> dropped
  A.emit('chat', { text: '/dev tp 50 0 -16' }); C.emit('chat', { text: '/dev tp 50 0 -6' }); await wait(500);
  nB = count('B', 'ping');
  A.emit('pg', { k: 'e', t: c, x: 50, y: 0, z: -6 }); await wait(400);
  ok(count('B', 'ping') === nB, 'enemy ping through a wall is rejected');

  // ---------- knife ----------
  A.emit('chat', { text: '/dev tp 0 0 30' }); C.emit('chat', { text: '/dev tp 0 0 28.5' }); await wait(500);
  let nHurt = count('C', 'hurt');
  A.emit('ml', c); await wait(400);
  ok(count('C', 'hurt') === nHurt, 'melee without the knife out is ignored');
  A.emit('sw', 'knife'); await wait(150);
  A.emit('ml', c); await wait(400);
  const h = last('C', 'hurt');
  ok(count('C', 'hurt') === nHurt + 1 && [MELEE.dmg, Math.round(MELEE.dmg * MELEE.backstabMul)].includes(h.d) && h.w === 'melee', `knife hits for ${h?.d} (front ${MELEE.dmg} / backstab ${Math.round(MELEE.dmg * MELEE.backstabMul)})`);
  await wait(200);
  ok(heldOf('B', a) === 'knife', `others see A holding the knife (${heldOf('B', a)})`);

  // ---------- grenade slot ----------
  A.emit('sw', 'grenade'); await wait(300);
  ok(heldOf('B', a) === 'grenade', 'others see A holding a grenade');
  nHurt = count('C', 'hurt');
  await wait(MELEE.interval * 1000);
  A.emit('ml', c); await wait(300);
  ok(count('C', 'hurt') === nHurt, 'no melee while the grenade is out');
  A.emit('gr', { o: [0, 1.6, 30], d: [0, 0.3, 1] }); await wait(900);
  A.emit('gr', { o: [0, 1.6, 30], d: [0, 0.3, 1] }); await wait(400);
  ok(heldOf('B', a) === 'rifle', `out of grenades -> back to the gun (${heldOf('B', a)})`);
  A.emit('sw', 'grenade'); await wait(300);
  ok(heldOf('B', a) === 'rifle', 'cannot select the grenade slot with no grenades');
  A.emit('sw', 'knife'); await wait(200);
  A.emit('f', { w: 'rifle', o: [0, 1.62, 30], d: [0, 0, -1], h: [], l: 10 }); await wait(300);
  ok(heldOf('B', a) === 'rifle', 'firing the rifle puts the knife away');

  console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
  process.exit(fails ? 1 : 0);
})();
setTimeout(() => { console.log('timeout'); process.exit(1); }, 45000);
