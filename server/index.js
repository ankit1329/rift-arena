import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import { Room } from './room.js';
import { getNav } from './bot.js';
import { initDb, leaderboard, dbStatus } from './db.js';
import { iceServers } from './voice.js';
import { TICK_RATE, MAX_PLAYERS, CHARACTERS, MODES } from '../shared/constants.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const PORT = process.env.PORT || 3000;

const app = express();
const noCache = { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') };
app.use(express.static(path.join(root, 'public'), { extensions: ['html'], ...noCache }));
app.use('/shared', express.static(path.join(root, 'shared'), noCache));
app.use('/vendor/three', express.static(path.join(root, 'node_modules/three')));
app.use('/api', (req, res, next) => { res.setHeader('Access-Control-Allow-Origin', '*'); next(); });
app.get('/api/leaderboard', async (req, res) => res.json({ source: dbStatus, rows: await leaderboard(25) }));
app.get('/api/health', (req, res) => res.json({ ok: true, rooms: manager.rooms.size, db: dbStatus }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, pingInterval: 5000 });

class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.dirty = false;
    let last = performance.now();
    setInterval(() => {
      const t = performance.now();
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      for (const room of this.rooms.values()) {
        try { room.tick(dt); } catch (e) { console.error('[room tick]', room.code, e); }
      }
    }, 1000 / TICK_RATE);
    setInterval(() => { if (this.dirty) { this.dirty = false; io.to('browser').emit('rooms', this.list()); } }, 1000);
  }
  code() {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let c;
    do { c = Array.from({ length: 5 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (this.rooms.has(c));
    return c;
  }
  create(name, isPublic = true) {
    const code = this.code();
    const room = new Room(this, { code, name: name || `Arena ${code}`, isPublic });
    this.rooms.set(code, room);
    this.roomsChanged();
    return room;
  }
  remove(room) { this.rooms.delete(room.code); this.roomsChanged(); }
  roomsChanged() { this.dirty = true; }
  list() {
    return [...this.rooms.values()].filter((r) => r.isPublic).map((r) => ({
      code: r.code, name: r.name, humans: r.humans().length, bots: r.bots().length, max: MAX_PLAYERS,
      phase: r.phase, mode: MODES[r.settings.mode].name, round: r.round, rounds: r.settings.rounds,
    }));
  }
  quickPlay() {
    const cands = [...this.rooms.values()].filter((r) => r.isPublic && r.humans().length < MAX_PLAYERS)
      .sort((a, b) => b.humans().length - a.humans().length);
    return cands[0] || this.create(null, true);
  }
}
const manager = new RoomManager(io);

const clean = (s, n = 16) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);

// A misbehaving client must never take the whole server down.
process.on('uncaughtException', (e) => console.error('[uncaught]', e));
const A = (ack) => (typeof ack === 'function' ? ack : () => {});

io.on('connection', (socket) => {
  let room = null, player = null;
  const on = (ev, fn) => socket.on(ev, (...args) => { try { fn(...args); } catch (e) { console.error(`[socket:${ev}]`, e.message); } });
  socket.join('browser');
  socket.emit('rooms', manager.list());

  const leave = () => {
    if (room && player) {
      room.removePlayer(player.id);
      if (!room.humans().length) manager.remove(room);
    }
    room = null; player = null;
    socket.join('browser');
  };

  const join = (r, name, character, ack, cos) => {
    if (r === room && player) return A(ack)({ ok: true, id: player.id, code: r.code, lobby: r.lobbyState() });
    leave();
    if (!manager.rooms.has(r.code)) return A(ack)({ error: 'Room closed' });
    const p = r.addHuman(socket, clean(name) || 'Player', character, cos);
    if (!p) return A(ack)({ error: 'Room is full' });
    room = r; player = p;
    socket.leave('browser');
    A(ack)({ ok: true, id: p.id, code: r.code, lobby: r.lobbyState() });
  };

  on('room:quick', (d, ack) => join(manager.quickPlay(), d?.name, d?.character, ack, d?.cos));
  on('room:create', (d, ack) => join(manager.create(clean(d?.room, 24), d?.isPublic !== false), d?.name, d?.character, ack, d?.cos));
  on('room:join', (d, ack) => {
    const r = manager.rooms.get(clean(d?.code, 8).toUpperCase());
    if (!r) return A(ack)({ error: 'Room not found' });
    join(r, d?.name, d?.character, ack, d?.cos);
  });
  on('room:leave', (d, ack) => { leave(); A(ack)({ ok: true }); socket.emit('rooms', manager.list()); });
  on('rooms', () => socket.emit('rooms', manager.list()));

  // lobby
  on('ready', (v) => room && room.setReady(player, v));
  on('char', (c) => room && room.setCharacter(player, c));
  on('team', (t) => room && room.setTeam(player, t));
  on('cos', (c) => room && room.setCosmetics(player, c));
  on('settings', (s) => room && s && room.updateSettings(player, s));
  on('chat', (d) => {
    if (!room) return;
    if (process.env.RIFT_DEV === '1' && String(d?.text).startsWith('/dev ')) { room.devCommand(player, String(d.text).slice(5).split(/\s+/)); return; }
    const t = performance.now() / 1000;
    if (t - player.lastChat < 0.4) return;
    player.lastChat = t;
    let text = clean(d?.text, 160);
    if (!text) return;
    let team = false;
    const m = text.match(/^\/(t|team)\s+(.*)$/i);
    if (m) { team = true; text = m[2]; }
    const msg = { id: player.id, name: player.name, text, team: team && room.isTeams() ? player.team : null };
    if (msg.team) { for (const p of room.players.values()) if (p.team === player.team) room.send(p, 'chat', msg); }
    else room.emit('chat', msg);
  });

  // gameplay
  on('st', (s) => room && s && room.onState(player, s));
  on('f', (m) => room && m && room.onFire(player, m));
  on('rl', () => room && room.startReload(player));
  on('sw', (w) => room && room.switchWeapon(player, w));
  on('gr', (m) => room && m && Array.isArray(m.d) && room.throwGrenade(player, m.o, m.d));
  on('ml', (id) => room && room.melee(player, id));
  on('ab', () => room && room.useAbility(player));
  on('pg', (m) => room && room.ping(player, m));
  // voice chat (WebRTC signalling + who-hears-whom; the audio itself is peer-to-peer)
  on('vc:ice', async (d, ack) => A(ack)(await iceServers()));
  on('vc:join', () => room && room.voice.join(player));
  on('vc:leave', () => room && room.voice.leave(player));
  on('vc:sig', (m) => room && m && room.voice.signal(player, m.to | 0, m.data));
  on('vc:talk', (b) => room && room.voice.talk(player, b));
  on('pi', (d, ack) => { if (player && typeof d?.ping === 'number') player.ping = Math.round(d.ping); A(ack)(Date.now()); });

  socket.on('disconnect', leave);
});

await initDb();
getNav(); // prebuild navigation grid
server.listen(PORT, () => console.log(`\n  RIFT ARENA server running → http://localhost:${PORT}\n`));
