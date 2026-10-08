// A game room: lobby -> countdown -> rounds -> match results -> lobby.
import { World, makeBody, stepCharacter, raycastWorld, rayHitPlayer, hasLineOfSight, stepGrenade, groundAt } from '../shared/physics.js';
import {
  MAX_PLAYERS, TICK_RATE, SNAPSHOT_RATE, RULES, MODES, DEFAULT_SETTINGS, SCORE, CHARACTERS, CHARACTER_IDS,
  WEAPONS, ITEMS, HELD_IDS, GRENADE, MELEE, BARREL, LAVA, PICKUPS, clamp, lerp,
} from '../shared/constants.js';
import { PICKUP_SPOTS, SPAWNS, UPLINKS, TELEPORTERS, inLava } from '../shared/map.js';
import { Bot } from './bot.js';
import { sanitizeCosmetics, randomCosmetics } from '../shared/cosmetics.js';
import { recordMatch } from './db.js';
import { VoiceHub } from './voice.js';

export const WEAPON_IDS = Object.keys(WEAPONS);
const BOT_NAMES = ['Bishop', 'Cipher', 'Nova', 'Rook', 'Jinx', 'Talon', 'Viper', 'Onyx', 'Hex', 'Ghost', 'Rogue', 'Sable', 'Kilo', 'Mako', 'Wraith', 'Zed'];
const now = () => performance.now() / 1000;
const BANTER_KILL = ['ez', 'too slow!', 'sit down', 'gg go next', 'that one was clean', 'boom.', 'stay mad', 'nice try though', 'outplayed'];
const BANTER_DIE = ['lag', 'how??', 'ok that was a good shot', 'revenge incoming', 'ugh', 'wp', 'I was reloading!', 'next time...', 'lucky'];
const r2 = (v) => Math.round(v * 100) / 100;
const ZONES = ['body', 'head', 'legs']; // hit-zone wire codes

let projectileSeq = 1, dropSeq = 1;

export class Room {
  constructor(manager, { code, name, isPublic }) {
    this.manager = manager;
    this.io = manager.io;
    this.code = code;
    this.name = name;
    this.isPublic = isPublic;
    this.channel = 'room:' + code;
    this.players = new Map(); // id -> player
    this.nextId = 1;
    this.hostId = null;
    this.settings = { ...DEFAULT_SETTINGS };
    this.phase = 'lobby';
    this.phaseEnd = 0;
    this.created = now();
    this.world = new World();
    this.matchStart = now();
    this.round = 0;
    this.lastSnap = 0;
    this.scoresDirty = true;
    this.lastScores = 0;
    this.voice = new VoiceHub(this);
  }

  clock() { return now() - this.matchStart; }
  humans() { return [...this.players.values()].filter((p) => !p.bot); }
  bots() { return [...this.players.values()].filter((p) => p.bot); }
  emit(ev, data) { this.io.to(this.channel).emit(ev, data); }
  send(p, ev, data) { if (!p.bot && p.socket) p.socket.emit(ev, data); }
  isTeams() { return MODES[this.settings.mode].teams; }
  sameTeam(a, b) { return this.isTeams() && a.team && a.team === b.team; }
  enemies(a, b) { return a !== b && !this.sameTeam(a, b); }

  // ---------------- membership ----------------
  addHuman(socket, name, character, cos) {
    if (this.humans().length >= MAX_PLAYERS) return null;
    if (this.players.size >= MAX_PLAYERS) {
      const bot = this.bots().pop();
      if (bot) this.removePlayer(bot.id, true);
    }
    const p = this.createPlayer(name, character, false);
    p.cos = sanitizeCosmetics(cos);
    p.socket = socket;
    if (!this.hostId || !this.players.get(this.hostId) || this.players.get(this.hostId).bot) this.hostId = p.id;
    socket.join(this.channel);
    this.systemChat(`${p.name} joined the room`);
    if (this.isTeams()) p.team = this.pickTeam();
    if (this.phase === 'lobby' || this.phase === 'countdown') {
      if (this.phase === 'countdown') this.cancelCountdown('A new player joined');
      this.syncBots();
      this.broadcastLobby();
    } else {
      // join in progress
      this.broadcastLobby();
      this.send(p, 'match:start', { ...this.matchInit(), you: p.id });
      p.respawnAt = now() + 1.5;
      this.scoresDirty = true;
    }
    return p;
  }

  createPlayer(name, character, bot) {
    const id = this.nextId++;
    const ch = Object.hasOwn(CHARACTERS, character) ? character : 'vanguard';
    const p = {
      id, name: String(name).slice(0, 16), character: ch, bot, team: null, ready: bot, socket: null,
      body: makeBody(0, -100, 0), yaw: 0, pitch: 0, alive: false, hp: 100, maxHp: 100, armor: 0,
      weapons: {}, cur: 'rifle', grenades: GRENADE.start, lastShot: 0, reloadUntil: 0, reloading: null,
      lastMelee: 0, abilityReadyAt: 0, fx: {}, respawnAt: 0, lastDamageAt: 0, damageLog: [], lastHitBy: null, lastHitAt: 0,
      score: 0, kills: 0, deaths: 0, assists: 0, roundWins: 0,
      tScore: 0, tKills: 0, tDeaths: 0, tAssists: 0, headshots: 0, shots: 0, hits: 0, damage: 0, pickups: 0, explosiveKills: 0, meleeKills: 0, uplinkPts: 0,
      streak: 0, bestStreak: 0, multi: 0, lastKillAt: 0, lastKiller: null, ping: 0, lastState: 0, history: [], uplinkAcc: 0,
      leapAt: 0, lavaCd: 0, spinning: false, allowMoveUntil: 0, lastChat: 0,
    };
    p.cos = bot ? randomCosmetics() : sanitizeCosmetics(null);
    this.players.set(id, p);
    if (bot) p.ai = new Bot(this, p);
    return p;
  }

  removePlayer(id, silent = false) {
    const p = this.players.get(id);
    if (!p) return;
    this.players.delete(id);
    this.voice.leave(p);
    if (p.socket) p.socket.leave(this.channel);
    if (!silent) this.systemChat(`${p.name} left the room`);
    if (this.phase === 'playing' || this.phase === 'roundEnd') this.dropPowerWeapon(p);
    if (this.hostId === id) {
      const h = this.humans()[0];
      this.hostId = h ? h.id : null;
      if (h && !silent) this.systemChat(`${h.name} is now the host`);
    }
    this.emit('left', { id });
    if (this.phase === 'lobby' || this.phase === 'countdown') { this.syncBots(); this.checkReady(); }
    this.broadcastLobby();
    this.scoresDirty = true;
  }

  pickTeam() {
    let red = 0, blue = 0;
    for (const p of this.players.values()) { if (p.team === 'red') red++; else if (p.team === 'blue') blue++; }
    return red <= blue ? 'red' : 'blue';
  }

  syncBots() {
    const humans = this.humans().length;
    const want = this.settings.fillBots ? clamp(this.settings.botCount, 0, MAX_PLAYERS - humans) : 0;
    let bots = this.bots();
    while (bots.length > want) { this.removePlayer(bots.pop().id, true); bots = this.bots(); }
    const used = new Set([...this.players.values()].map((p) => p.name));
    while (this.bots().length < want) {
      const name = BOT_NAMES.find((n) => !used.has(n)) || 'Bot' + this.nextId;
      used.add(name);
      const ch = CHARACTER_IDS[Math.floor(Math.random() * CHARACTER_IDS.length)];
      const b = this.createPlayer(name, ch, true);
      b.ready = true;
    }
    this.balanceTeams();
  }

  balanceTeams() {
    if (!this.isTeams()) { for (const p of this.players.values()) p.team = null; return; }
    for (const p of this.humans()) if (!p.team) p.team = this.pickTeam();
    for (const b of this.bots()) b.team = null;
    for (const b of this.bots()) b.team = this.pickTeam();
  }

  lobbyState() {
    return {
      code: this.code, name: this.name, hostId: this.hostId, phase: this.phase, settings: this.settings, isPublic: this.isPublic,
      countdownEnd: this.phase === 'countdown' ? this.phaseEnd - now() : null,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, character: p.character, ready: p.ready, team: p.team, bot: p.bot, ping: p.ping, cos: p.cos })),
    };
  }
  broadcastLobby() { this.emit('lobby', this.lobbyState()); this.manager.roomsChanged(); }

  systemChat(text) { this.emit('chat', { sys: true, text }); }

  // ---------------- lobby actions ----------------
  setReady(p, ready) {
    if (this.phase !== 'lobby' && this.phase !== 'countdown') return;
    p.ready = !!ready;
    if (!p.ready && this.phase === 'countdown') this.cancelCountdown(`${p.name} is not ready`);
    this.checkReady();
    this.broadcastLobby();
  }
  setCharacter(p, ch) {
    if (!Object.hasOwn(CHARACTERS, ch)) return;
    if (this.phase === 'playing' && p.alive) { p.pendingCharacter = ch; this.send(p, 'chat', { sys: true, text: `You will play as ${CHARACTERS[ch].name} on your next respawn.` }); return; }
    p.character = ch;
    this.broadcastLobby();
  }
  setCosmetics(p, cos) {
    const next = sanitizeCosmetics(cos);
    if (JSON.stringify(next) === JSON.stringify(p.cos)) return;
    p.cos = next;
    this.broadcastLobby();
  }
  setTeam(p, team) {
    if (!this.isTeams() || !['red', 'blue'].includes(team)) return;
    if (this.phase !== 'lobby' && this.phase !== 'countdown') return;
    p.team = team;
    this.balanceTeams();
    this.broadcastLobby();
  }
  updateSettings(p, s) {
    if (p.id !== this.hostId || (this.phase !== 'lobby' && this.phase !== 'countdown')) return;
    const st = this.settings;
    if (Object.hasOwn(MODES, s.mode)) st.mode = s.mode;
    if ([1, 3, 5].includes(+s.rounds)) st.rounds = +s.rounds;
    if ([60, 90, 120, 180, 240, 300].includes(+s.roundTime)) st.roundTime = +s.roundTime;
    if ([1000, 1500, 2500, 4000].includes(+s.scoreLimit)) st.scoreLimit = +s.scoreLimit;
    if (typeof s.fillBots === 'boolean') st.fillBots = s.fillBots;
    if (s.botCount !== undefined) st.botCount = clamp(+s.botCount | 0, 0, 7);
    if (['easy', 'normal', 'hard'].includes(s.botSkill)) st.botSkill = s.botSkill;
    if (this.phase === 'countdown') this.cancelCountdown('Settings changed');
    this.syncBots();
    this.broadcastLobby();
  }
  checkReady() {
    if (this.phase !== 'lobby') return;
    const humans = this.humans();
    if (humans.length && humans.every((h) => h.ready)) {
      this.phase = 'countdown';
      this.phaseEnd = now() + RULES.countdown;
      this.systemChat(`Everyone is ready - match starts in ${RULES.countdown}s`);
    }
  }
  cancelCountdown(reason) {
    if (this.phase !== 'countdown') return;
    this.phase = 'lobby';
    this.systemChat(`Countdown cancelled: ${reason}`);
  }

  // ---------------- match flow ----------------
  matchInit() {
    return {
      settings: this.settings, round: this.round, rounds: this.settings.rounds, clock: this.clock(),
      players: [...this.players.values()].map((p) => this.publicPlayer(p)),
      pickups: this.pickups.map((k) => ({ a: k.active, r: k.respawnAt })),
      drops: this.drops.map((d) => ({ id: d.id, w: d.w, x: d.x, y: d.y, z: d.z })),
      barrels: this.world.barrels.map((b) => b.alive),
      liveAt: this.liveAt, endsAt: this.endsAt, uplink: this.uplinkState(), phase: this.phase,
    };
  }
  publicPlayer(p) {
    return { id: p.id, name: p.name, character: p.character, team: p.team, bot: p.bot, alive: p.alive, roundWins: p.roundWins, cos: p.cos };
  }

  startMatch() {
    this.phase = 'playing';
    this.matchStart = now();
    this.round = 0;
    this.balanceTeams();
    for (const p of this.players.values()) {
      Object.assign(p, { tScore: 0, tKills: 0, tDeaths: 0, tAssists: 0, headshots: 0, shots: 0, hits: 0, damage: 0, pickups: 0, explosiveKills: 0, meleeKills: 0, uplinkPts: 0, roundWins: 0, bestStreak: 0 });
    }
    this.teamRoundWins = { red: 0, blue: 0 };
    this.firstBlood = false;
    this.startRound();
  }

  startRound() {
    this.round++;
    const t = now();
    this.phase = 'playing';
    this.world = new World();
    this.world.setTime(this.clock());
    this.pickups = PICKUP_SPOTS.map((s, i) => ({ i, ...s, def: PICKUPS[s.type], active: !PICKUPS[s.type].dur && !PICKUPS[s.type].weapon?.startsWith?.('minigun') ? true : false, respawnAt: 0 }));
    // big power-ups appear a little after the round starts
    for (const k of this.pickups) {
      if (!k.active) k.respawnAt = this.clock() + RULES.roundStartFreeze + (k.type === 'w_minigun' ? 30 : 20);
    }
    this.drops = [];
    this.projectiles = [];
    this.pendingBooms = [];
    this.firstBlood = this.round > 1 ? true : false;
    this.liveAt = this.clock() + RULES.roundStartFreeze;
    this.endsAt = this.liveAt + this.settings.roundTime;
    const order = UPLINKS.map((_, i) => i).sort(() => Math.random() - 0.5);
    this.uplink = { order, k: 0, i: order[0], endsAt: this.liveAt + RULES.uplinkRotate, owner: null, contested: false };
    // spawn everyone, spread out
    for (const p of this.players.values()) {
      Object.assign(p, { score: 0, kills: 0, deaths: 0, assists: 0, streak: 0, multi: 0, abilityReadyAt: 0, lastKiller: null, alive: false, respawnAt: 0 });
      if (p.pendingCharacter) { p.character = p.pendingCharacter; p.pendingCharacter = null; }
    }
    // clients must receive match:start before any spawn events
    this.emit('match:start', this.matchInit());
    const used = [];
    for (const p of this.players.values()) this.spawn(p, used);
    this.emit('round:start', { round: this.round, rounds: this.settings.rounds, liveAt: this.liveAt, endsAt: this.endsAt });
    this.scoresDirty = true;
    this.manager.roomsChanged();
  }

  pickSpawn(p, used = []) {
    const teams = this.isTeams();
    let cands = SPAWNS.filter((s) => !teams || !p.team || s.team === p.team);
    if (cands.length < 2) cands = SPAWNS;
    const foes = [...this.players.values()].filter((o) => o.alive && o !== p && this.enemies(p, o));
    const scored = cands.map((s) => {
      let d = 200;
      for (const o of foes) d = Math.min(d, Math.hypot(o.body.x - s.x, o.body.z - s.z) - (hasLineOfSight(this.world, s.x, s.y + 1.6, s.z, o.body.x, o.body.y + 1.4, o.body.z) ? 20 : 0));
      for (const u of used) d = Math.min(d, Math.hypot(u.x - s.x, u.z - s.z));
      return { s, d: d + Math.random() * 8 };
    }).sort((a, b) => b.d - a.d);
    return scored[0].s;
  }

  spawn(p, used) {
    const s = this.pickSpawn(p, used);
    if (used) used.push(s);
    if (p.pendingCharacter) { p.character = p.pendingCharacter; p.pendingCharacter = null; }
    const ch = CHARACTERS[p.character];
    p.body = makeBody(s.x + (Math.random() - 0.5), s.y + 0.1, s.z + (Math.random() - 0.5));
    p.yaw = Math.atan2(s.x, s.z) + (Math.random() - 0.5) * 0.6;
    p.pitch = 0;
    p.alive = true;
    p.maxHp = ch.hp;
    p.hp = ch.hp;
    p.armor = 0;
    p.weapons = {
      rifle: { mag: WEAPONS.rifle.mag, reserve: WEAPONS.rifle.reserve },
      pistol: { mag: WEAPONS.pistol.mag, reserve: Infinity },
    };
    p.power = null;
    p.cur = 'rifle';
    p.hold = null; // 'knife' | 'grenade' while an item from the weapon list is out (p.cur stays the last gun)
    p.grenades = GRENADE.start;
    p.reloading = null;
    p.fx = { protect: this.clock() + RULES.spawnProtection };
    p.damageLog = [];
    p.lastHitBy = null;
    p.streak = 0;
    p.multi = 0;
    p.leapAt = 0;
    p.history = [];
    p.allowMoveUntil = now() + 1;
    p.lastState = now();
    if (p.ai) p.ai.onSpawn();
    this.emit('spawn', { id: p.id, x: r2(p.body.x), y: r2(p.body.y), z: r2(p.body.z), yaw: p.yaw, c: p.character });
    this.sendInv(p);
  }

  sendInv(p) {
    if (p.bot) return;
    const w = {};
    for (const k in p.weapons) w[k] = { mag: p.weapons[k].mag, reserve: p.weapons[k].reserve === Infinity ? -1 : p.weapons[k].reserve };
    if (p.power) w[p.power.id] = { mag: p.power.mag, reserve: p.power.reserve };
    this.send(p, 'inv', { w, cur: p.hold || p.cur, gr: p.grenades });
  }

  endRound(reason) {
    if (this.phase !== 'playing') return;
    const players = [...this.players.values()];
    let winner = null;
    if (this.isTeams()) {
      const ts = this.teamScores();
      const team = ts.red === ts.blue ? null : ts.red > ts.blue ? 'red' : 'blue';
      if (team) { this.teamRoundWins[team]++; for (const p of players) if (p.team === team) p.roundWins++; }
      winner = { team, name: team ? (team === 'red' ? 'Red Team' : 'Blue Team') : 'Draw' };
    } else {
      const best = [...players].sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths)[0];
      if (best && best.score > 0) { best.roundWins++; winner = { id: best.id, name: best.name }; }
      else winner = { name: 'Nobody' };
    }
    this.projectiles = [];
    const decided = this.matchDecided();
    const payload = { round: this.round, rounds: this.settings.rounds, winner, reason, standings: this.scoreRows(), teamRoundWins: this.teamRoundWins, final: decided };
    this.emit('round:end', payload);
    if (decided) {
      this.phase = 'roundEnd';
      this.phaseEnd = now() + 6;
      this.pendingMatchEnd = true;
    } else {
      this.phase = 'roundEnd';
      this.phaseEnd = now() + RULES.roundIntermission;
      this.pendingMatchEnd = false;
    }
    this.manager.roomsChanged();
  }

  matchDecided() {
    const need = Math.ceil(this.settings.rounds / 2);
    if (this.round >= this.settings.rounds) return true;
    if (this.isTeams()) return this.teamRoundWins.red >= need || this.teamRoundWins.blue >= need;
    return [...this.players.values()].some((p) => p.roundWins >= need);
  }

  endMatch() {
    const players = [...this.players.values()];
    let winnerTeam = null, winnerId = null;
    if (this.isTeams()) {
      const { red, blue } = this.teamRoundWins;
      if (red !== blue) winnerTeam = red > blue ? 'red' : 'blue';
      else {
        const tot = { red: 0, blue: 0 };
        for (const p of players) if (p.team) tot[p.team] += p.tScore;
        winnerTeam = tot.red >= tot.blue ? 'red' : 'blue';
      }
    } else {
      const best = [...players].sort((a, b) => b.roundWins - a.roundWins || b.tScore - a.tScore)[0];
      winnerId = best ? best.id : null;
    }
    const award = (label, key, desc, min = 1, low = false) => {
      const sorted = [...players].sort((a, b) => (low ? a[key] - b[key] : b[key] - a[key]));
      const p = sorted[0];
      if (!p || (!low && p[key] < min)) return null;
      return { label, id: p.id, name: p.name, value: p[key], desc };
    };
    const awards = [
      award('MVP', 'tScore', 'Highest total score'),
      award('Sharpshooter', 'headshots', 'Most headshots'),
      award('Demolitionist', 'explosiveKills', 'Most explosive kills'),
      award('Uplink King', 'uplinkPts', 'Most uplink points'),
      award('Scavenger', 'pickups', 'Most items collected'),
      award('Brawler', 'meleeKills', 'Most melee kills'),
      award('Untouchable', 'tDeaths', 'Fewest deaths', 0, true),
    ].filter(Boolean);
    const rows = this.scoreRows().sort((a, b) => b.rw - a.rw || b.ts - a.ts);
    const result = { winnerTeam, winnerId, awards, rows, teamRoundWins: this.teamRoundWins, mode: this.settings.mode };
    this.emit('match:end', result);
    this.phase = 'matchEnd';
    this.phaseEnd = now() + RULES.matchEndTime;
    recordMatch({
      room: this.name, mode: this.settings.mode, rounds: this.round,
      players: players.map((p) => ({
        name: p.name, character: p.character, kills: p.tKills, deaths: p.tDeaths, assists: p.tAssists, score: p.tScore, bot: p.bot, bestStreak: p.bestStreak,
        won: winnerTeam ? p.team === winnerTeam : p.id === winnerId,
      })),
    }).catch(() => {});
    this.manager.roomsChanged();
  }

  backToLobby() {
    this.phase = 'lobby';
    for (const p of this.players.values()) { p.alive = false; if (!p.bot) p.ready = false; }
    this.syncBots();
    this.emit('match:over', {});
    this.broadcastLobby();
  }

  // ---------------- scoring ----------------
  teamScores() {
    const ts = { red: 0, blue: 0 };
    for (const p of this.players.values()) if (p.team) ts[p.team] += p.score;
    return ts;
  }
  addScore(p, pts, reason) {
    p.score += pts; p.tScore += pts;
    if (reason) this.send(p, 'medal', { n: reason, p: pts });
    this.scoresDirty = true;
    this.checkScoreLimit();
  }
  checkScoreLimit() {
    if (this.phase !== 'playing' || this.clock() < this.liveAt) return;
    const lim = this.settings.scoreLimit;
    if (this.isTeams()) {
      const ts = this.teamScores();
      if (ts.red >= lim * 2 || ts.blue >= lim * 2) this.endRound('score');
    } else if ([...this.players.values()].some((p) => p.score >= lim)) this.endRound('score');
  }
  scoreRows() {
    return [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, c: p.character, team: p.team, bot: p.bot, s: p.score, k: p.kills, d: p.deaths, a: p.assists,
      rw: p.roundWins, ts: p.tScore, tk: p.tKills, td: p.tDeaths, ping: p.bot ? 0 : p.ping, st: p.streak,
      acc: p.shots ? Math.round((p.hits / p.shots) * 100) : 0, hs: p.headshots, dmg: Math.round(p.damage),
    }));
  }

  // ---------------- combat ----------------
  canAct(p) { return this.phase === 'playing' && p.alive && this.clock() >= this.liveAt; }

  weaponState(p, w) {
    if (w === 'rifle' || w === 'pistol') return p.weapons[w];
    if (p.power && p.power.id === w) return p.power;
    return null;
  }

  finishReload(p) {
    if (!p.reloading || now() < p.reloadUntil) return;
    const st = this.weaponState(p, p.reloading);
    const def = WEAPONS[p.reloading];
    if (st) {
      const need = def.mag - st.mag;
      const take = Math.min(need, st.reserve);
      st.mag += take;
      if (st.reserve !== Infinity) st.reserve -= take;
    }
    p.reloading = null;
  }

  startReload(p) {
    if (!p.alive || p.reloading) return;
    const st = this.weaponState(p, p.cur);
    const def = WEAPONS[p.cur];
    if (!st || !def.reload || st.mag >= def.mag || st.reserve <= 0) return;
    p.reloading = p.cur;
    p.reloadUntil = now() + def.reload * 0.92;
    this.emit('rl', { id: p.id });
  }

  switchWeapon(p, w) {
    if (w === 'knife' || (w === 'grenade' && p.grenades > 0)) { if (p.hold !== w) { p.hold = w; p.reloading = null; } return; }
    if (!this.weaponState(p, w)) return;
    p.hold = null;
    if (p.cur !== w) { p.reloading = null; p.cur = w; }
  }

  // Shared firing preamble: validates timing & ammo. Returns weapon def or null.
  consumeShot(p, w) {
    if (!this.canAct(p)) return null;
    this.finishReload(p);
    if (p.cur !== w || p.hold) this.switchWeapon(p, w);
    const def = WEAPONS[w];
    const st = this.weaponState(p, w);
    if (!def || !st) return null;
    if (p.reloading) { if (now() < p.reloadUntil - 0.15) return null; this.finishReload(p); }
    const t = now();
    if (t - p.lastShot < def.interval * 0.7) return null;
    if (st.mag <= 0) return null;
    st.mag--;
    p.lastShot = t;
    p.shots++;
    if (p.fx.cloak && p.fx.cloak > this.clock()) p.fx.cloak = this.clock() + 0.4;
    if (p.fx.protect) p.fx.protect = 0;
    if (def.power && st.mag <= 0 && st.reserve <= 0) {
      // power weapon depleted
      p.power = null;
      p.cur = 'rifle';
      this.sendInv(p);
    }
    return def;
  }

  falloff(def, dist) {
    if (!def.falloff) return 1;
    const [near, far, min] = def.falloff;
    if (dist <= near) return 1;
    if (dist >= far) return min;
    return lerp(1, min, (dist - near) / (far - near));
  }

  // Human fire message: client-side hit detection, server validation.
  onFire(p, msg) {
    const w = msg.w;
    const def = this.consumeShot(p, w);
    if (!def) return;
    const o = msg.o, d = msg.d;
    if (!Array.isArray(o) || !Array.isArray(d) || o.length !== 3 || d.length !== 3 || ![...o, ...d].every(Number.isFinite)) return;
    const dl = Math.hypot(d[0], d[1], d[2]) || 1;
    const dir = [d[0] / dl, d[1] / dl, d[2] / dl];
    // origin must be near the player's eye
    const eye = [p.body.x, p.body.y + (p.body.crouch ? 1.0 : 1.62), p.body.z];
    if (Math.hypot(o[0] - eye[0], o[1] - eye[1], o[2] - eye[2]) > 3.5) { o[0] = eye[0]; o[1] = eye[1]; o[2] = eye[2]; }
    if (def.type === 'projectile') { this.spawnRocket(p, o, dir); return; }
    this.emit('shot', { id: p.id, w, o: o.map(r2), d: dir.map((v) => Math.round(v * 1000) / 1000), l: r2(clamp(+msg.l || def.range, 0, def.range)) });
    // h = [[targetId, zone (0 body | 1 head | 2 legs), pellets], ...]; grouped per target, validated once per target
    const hits = Array.isArray(msg.h) ? msg.h.slice(0, 12) : [];
    const seen = new Set();
    const perTarget = new Map();
    let budget = def.pellets; // one shot can never deliver more than its pellet count
    for (const h of hits) {
      if (!Array.isArray(h) || budget <= 0) continue;
      const zone = ZONES[h[1] | 0] || 'body';
      const key = h[0] + ':' + zone;
      if (seen.has(key)) continue;
      seen.add(key);
      const target = this.players.get(h[0]);
      if (!target || !target.alive || !this.enemies(p, target)) continue;
      const pellets = clamp(h[2] | 0, 1, budget);
      budget -= pellets;
      const g = perTarget.get(target) || {};
      g[zone] = (g[zone] || 0) + pellets;
      perTarget.set(target, g);
    }
    for (const [target, zones] of perTarget) {
      if (!this.validateHit(p, target, o, dir, def)) continue;
      const dist = Math.hypot(target.body.x - o[0], target.body.z - o[2]);
      this.dealHitscan(p, target, def, zones, dist);
    }
    const barrels = Array.isArray(msg.b) ? [...new Set(msg.b)].slice(0, 2) : [];
    for (const bid of barrels) {
      const b = this.world.barrels[bid];
      if (!b || !b.alive) continue;
      // barrel must lie on the shot ray and be visible from the shooter
      const cx = b.x - o[0], cy = b.y + 0.6 - o[1], cz = b.z - o[2];
      const along = cx * dir[0] + cy * dir[1] + cz * dir[2];
      if (along < 0 || along > def.range || Math.hypot(cx - dir[0] * along, cy - dir[1] * along, cz - dir[2] * along) > 1.5) continue;
      const wh = raycastWorld(this.world, o[0], o[1], o[2], dir[0], dir[1], dir[2], along + 1);
      if (wh && wh.kind !== 'barrel' && wh.t < along - 1) continue;
      this.damageBarrel(b, def.dmg * def.pellets * 0.6, p);
    }
  }

  validateHit(p, target, o, dir, def) {
    const samples = [[target.body.x, target.body.y, target.body.z], ...target.history.map((h) => [h.x, h.y, h.z])];
    let ok = false;
    for (const [x, y, z] of samples) {
      const cx = x - o[0], cy = y + 0.9 - o[1], cz = z - o[2];
      const along = cx * dir[0] + cy * dir[1] + cz * dir[2];
      if (along < -1 || along > def.range + 3) continue;
      const px = cx - dir[0] * along, py = cy - dir[1] * along, pz = cz - dir[2] * along;
      if (Math.hypot(px, py * 0.7, pz) > 2.2) continue;
      const hit = raycastWorld(this.world, o[0], o[1], o[2], dir[0], dir[1], dir[2], Math.max(0, along - 0.8));
      if (hit && hit.t < along - 1.5) continue;
      ok = true; break;
    }
    return ok;
  }

  zoneMul(p, def, zone) {
    if (zone === 'head') return def.head * (p.character === 'echo' ? 1.15 : 1); // Echo passive: +15% headshot damage
    if (zone === 'legs') return def.legs ?? 1;
    return def.body ?? 1;
  }

  // zones = { head: pellets, body: pellets, legs: pellets } for ONE shot against ONE target -> one damage event
  dealHitscan(p, target, def, zones, dist) {
    const base = def.dmg * this.falloff(def, dist);
    let dmg = 0, headDmg = 0, legDmg = 0;
    for (const zone in zones) {
      const d = base * zones[zone] * this.zoneMul(p, def, zone);
      dmg += d;
      if (zone === 'head') headDmg += d; else if (zone === 'legs') legDmg += d;
    }
    // the zone that dealt most of this shot's damage decides headshot credit and hit feedback
    const zone = headDmg >= dmg * 0.5 ? 'head' : legDmg > dmg * 0.5 ? 'legs' : 'body';
    p.hits++;
    this.applyDamage(target, dmg, p, { weapon: def.id, head: zone === 'head', zone });
  }

  // Server-side hitscan (bots)
  serverHitscan(p, o, dir, def, spread) {
    const results = new Map();
    let tracerLen = def.range;
    for (let k = 0; k < def.pellets; k++) {
      const dd = spreadDir(dir, spread);
      const wh = raycastWorld(this.world, o[0], o[1], o[2], dd[0], dd[1], dd[2], def.range);
      let maxT = wh ? wh.t : def.range;
      let best = null;
      for (const t of this.players.values()) {
        if (!t.alive || !this.enemies(p, t)) continue;
        const h = rayHitPlayer(o[0], o[1], o[2], dd[0], dd[1], dd[2], t.body, maxT);
        if (h && (!best || h.t < best.h.t)) best = { t, h };
      }
      if (best) {
        const r = results.get(best.t.id) || { t: best.t, zones: {}, dist: best.h.t };
        r.zones[best.h.zone] = (r.zones[best.h.zone] || 0) + 1;
        results.set(best.t.id, r);
        if (k === 0) tracerLen = best.h.t;
      } else {
        if (k === 0) tracerLen = maxT;
        if (wh && wh.kind === 'barrel') { const b = this.world.barrels.find((x) => x.id === wh.id); if (b) this.damageBarrel(b, def.dmg, p); }
      }
    }
    this.emit('shot', { id: p.id, w: def.id, o: o.map(r2), d: dir.map((v) => Math.round(v * 1000) / 1000), l: r2(tracerLen) });
    for (const r of results.values()) this.dealHitscan(p, r.t, def, r.zones, r.dist);
  }

  botFire(p, o, dir, spread) {
    const hs = Math.hypot(p.body.vx, p.body.vz);
    spread *= 1 + Math.min(1.8, hs / 4.5) * 0.5; // moving costs bots accuracy too
    const def = this.consumeShot(p, p.cur);
    if (!def) return false;
    if (def.type === 'projectile') this.spawnRocket(p, o, dir);
    else this.serverHitscan(p, o, dir, def, spread);
    return true;
  }

  spawnRocket(p, o, dir) {
    const def = WEAPONS.rocket;
    const pr = { id: projectileSeq++, kind: 'rocket', owner: p.id, x: o[0] + dir[0] * 0.6, y: o[1] + dir[1] * 0.6 - 0.15, z: o[2] + dir[2] * 0.6, vx: dir[0] * def.speed, vy: dir[1] * def.speed, vz: dir[2] * def.speed, born: now(), life: 6 };
    this.projectiles.push(pr);
    this.emit('shot', { id: p.id, w: 'rocket', o: o.map(r2), d: dir.map((v) => Math.round(v * 1000) / 1000), l: 0 });
  }

  throwGrenade(p, o, d) {
    if (!this.canAct(p) || p.grenades <= 0 || !Array.isArray(d) || d.length !== 3 || !d.every(Number.isFinite)) return;
    if (now() - (p.lastGrenade || 0) < 0.8) return;
    p.lastGrenade = now();
    p.grenades--;
    if (p.grenades <= 0 && p.hold === 'grenade') p.hold = null;
    const dl = Math.hypot(d[0], d[1], d[2]) || 1;
    const dir = [d[0] / dl, d[1] / dl + 0.15, d[2] / dl];
    const eye = [p.body.x, p.body.y + 1.5, p.body.z];
    const pr = {
      id: projectileSeq++, kind: 'grenade', owner: p.id, x: eye[0] + dir[0] * 0.5, y: eye[1] + dir[1] * 0.5, z: eye[2] + dir[2] * 0.5,
      vx: dir[0] * GRENADE.speed + p.body.vx * 0.5, vy: dir[1] * GRENADE.speed + Math.max(0, p.body.vy) * 0.3, vz: dir[2] * GRENADE.speed + p.body.vz * 0.5, born: now(), life: GRENADE.fuse,
    };
    this.projectiles.push(pr);
    if (p.fx.cloak > this.clock()) p.fx.cloak = this.clock() + 0.4;
    p.fx.protect = 0;
    this.emit('gthrow', { id: p.id });
  }

  melee(p, targetId) {
    if (!this.canAct(p)) return;
    if (!p.bot && p.hold !== 'knife') return; // players melee with the knife out (slot 3)
    const t = now();
    if (t - p.lastMelee < MELEE.interval * 0.8) return;
    p.lastMelee = t;
    this.emit('melee', { id: p.id });
    p.fx.protect = 0;
    const target = this.players.get(targetId);
    if (!target || !target.alive || !this.enemies(p, target)) return;
    const dx = target.body.x - p.body.x, dz = target.body.z - p.body.z, dy = target.body.y - p.body.y;
    const d = Math.hypot(dx, dz);
    if (d > MELEE.range + 1.2 || Math.abs(dy) > 2) return;
    // backstab: attacker is behind target
    const tfx = -Math.sin(target.yaw), tfz = -Math.cos(target.yaw);
    const back = (dx * tfx + dz * tfz) / (d || 1) > 0.5;
    const dmg = MELEE.dmg * (back ? MELEE.backstabMul : 1);
    this.applyDamage(target, dmg, p, { weapon: 'melee', head: false, back });
  }

  // Ping: relayed to teammates only (in Free For All only the pinger sees it). Enemy pings are re-checked
  // against line of sight, so a modified client can't use them to reveal players through walls.
  ping(p, m) {
    if (this.phase !== 'playing' || !p.alive || !m || typeof m !== 'object') return;
    const t = now();
    if (t - (p.lastPing || 0) < 0.3) return;
    if (t - (p.pingWin || 0) > 4) { p.pingWin = t; p.pingN = 0; }
    if (++p.pingN > 6) return;
    p.lastPing = t;
    const num = (v) => (Number.isFinite(+v) && Math.abs(+v) < 400 ? r2(+v) : null);
    let out = { id: p.id, k: 'l', x: num(m.x), y: num(m.y), z: num(m.z) };
    if (out.x === null || out.y === null || out.z === null) return;
    if (m.k === 'e') {
      const tg = this.players.get(m.t | 0);
      const ex = p.body.x, ey = p.body.y + 1.6, ez = p.body.z;
      const seen = tg && tg.alive && this.enemies(p, tg) && !(tg.fx.cloak > this.clock())
        && [1.6, 1.1, 0.5].some((h) => hasLineOfSight(this.world, ex, ey, ez, tg.body.x, tg.body.y + h, tg.body.z));
      if (!seen) return; // not actually visible: drop it (the pinger's own marker already shows)
      out = { id: p.id, k: 'e', t: tg.id, c: tg.character, x: r2(tg.body.x), y: r2(tg.body.y), z: r2(tg.body.z) };
    } else if (m.k === 'i' && typeof m.w === 'string' && Object.hasOwn(PICKUPS, m.w)) { out.k = 'i'; out.w = m.w; }
    for (const o of this.players.values()) if (o !== p && this.sameTeam(p, o)) this.send(o, 'ping', out);
  }

  useAbility(p) {
    if (!this.canAct(p)) return false;
    const ch = CHARACTERS[p.character];
    const c = this.clock();
    if (c < p.abilityReadyAt - 0.25) return false;
    p.abilityReadyAt = c + ch.ability.cd;
    const a = ch.ability.id;
    switch (a) {
      case 'fortify': p.armor = Math.min(125, p.armor + ch.ability.armor); p.fx.fortify = c + ch.ability.dur; break;
      case 'cloak': p.fx.cloak = c + ch.ability.dur; break;
      case 'blink': p.allowMoveUntil = now() + 0.6; p.fx.phase = c + ch.ability.dur; break;
      case 'leap': p.leapAt = now(); p.allowMoveUntil = now() + 2.5; break;
      case 'heal':
        p.hp = Math.min(p.maxHp, p.hp + ch.ability.heal);
        for (const o of this.players.values()) {
          if (o !== p && o.alive && this.sameTeam(p, o) && Math.hypot(o.body.x - p.body.x, o.body.z - p.body.z) < 10) o.hp = Math.min(o.maxHp, o.hp + 40);
        }
        break;
      case 'scan':
        p.fx.scan = c + ch.ability.dur;
        for (const o of this.players.values()) if (this.enemies(p, o)) this.send(o, 'scanned', { by: p.name });
        break;
    }
    this.emit('ab', { id: p.id, a, x: r2(p.body.x), y: r2(p.body.y), z: r2(p.body.z) });
    return true;
  }

  slam(p) {
    p.leapAt = 0;
    this.explode(p.body.x, p.body.y + 0.3, p.body.z, 5, CHARACTERS.blaze.ability.slam, p, 'slam', 9, true);
  }

  applyDamage(target, amount, attacker, info = {}) {
    if (!target.alive || this.phase !== 'playing') return;
    const c = this.clock();
    if (target.fx.protect && target.fx.protect > c) return;
    if (attacker && attacker !== target && !this.enemies(attacker, target)) return;
    if (attacker && attacker.fx.quad > c && info.weapon !== 'lava') amount *= 2;
    if (target.fx.fortify > c) amount *= 1 - CHARACTERS.vanguard.ability.dr;
    if (target.fx.phase > c) amount *= 0.65; // Volt post-blink
    if (attacker === target) amount *= 0.5; // self damage (rocket jumps)
    const absorbed = Math.min(target.armor, amount * RULES.armorAbsorb);
    target.armor -= absorbed;
    const dmg = amount - absorbed;
    target.hp -= dmg;
    target.lastDamageAt = c;
    if (attacker && attacker !== target) {
      target.lastHitBy = attacker.id; target.lastHitAt = c;
      target.damageLog.push({ from: attacker.id, amount, t: c });
      if (target.damageLog.length > 40) target.damageLog = target.damageLog.filter((e) => c - e.t <= RULES.assistWindow);
      attacker.damage += amount;
      if (target.ai) target.ai.onHurt(attacker);
    }
    const killed = target.hp <= 0;
    if (attacker && attacker !== target) this.send(attacker, 'hit', { t: target.id, d: Math.round(amount), h: info.head ? 1 : 0, zn: info.zone === 'legs' ? 2 : info.head ? 1 : 0, k: killed ? 1 : 0, x: r2(target.body.x), y: r2(target.body.y + (info.head ? 1.7 : info.zone === 'legs' ? 0.5 : 1.1)), z: r2(target.body.z) });
    this.send(target, 'hurt', { f: attacker ? attacker.id : 0, d: Math.round(amount), x: attacker ? r2(attacker.body.x) : null, z: attacker ? r2(attacker.body.z) : null, w: info.weapon });
    if (killed) this.kill(target, attacker, info);
  }

  kill(victim, killer, info) {
    const c = this.clock();
    victim.alive = false;
    victim.hp = 0;
    victim.deaths++; victim.tDeaths++;
    victim.respawnAt = now() + RULES.respawnTime;
    const victimStreak = victim.streak;
    victim.streak = 0;
    this.dropPowerWeapon(victim);
    // environmental death credited to the last attacker within 6s
    if ((!killer || killer === victim) && victim.lastHitBy && c - victim.lastHitAt < 6) {
      const k = this.players.get(victim.lastHitBy);
      if (k) killer = k;
    }
    const medals = [];
    if (!killer || killer === victim) {
      this.addScore(victim, SCORE.suicide);
      this.emit('kill', { k: 0, v: victim.id, w: info.weapon || 'world', h: 0, m: [] });
    } else {
      killer.kills++; killer.tKills++;
      killer.streak++;
      killer.bestStreak = Math.max(killer.bestStreak, killer.streak);
      let pts = SCORE.kill;
      if (info.head) { pts += SCORE.headshotKill; killer.headshots++; medals.push('HEADSHOT'); }
      if (info.weapon === 'melee') { pts += SCORE.meleeKill; killer.meleeKills++; medals.push(info.back ? 'BACKSTAB' : 'SMACKDOWN'); }
      if (['rocket', 'grenade', 'barrel', 'slam'].includes(info.weapon)) killer.explosiveKills++;
      if (info.weapon === 'lava') medals.push('HOT FOOT');
      if (!this.firstBlood) { this.firstBlood = true; pts += SCORE.firstBlood; medals.push('FIRST BLOOD'); this.announce(`${killer.name} drew FIRST BLOOD`, 'fb', { id: killer.id, v: victim.id }); }
      if (killer.lastKiller === victim.id) { pts += SCORE.revenge; medals.push('REVENGE'); killer.lastKiller = null; }
      if (victimStreak >= 3) { pts += SCORE.shutdown; medals.push('SHUTDOWN'); this.announce(`${killer.name} ended ${victim.name}'s ${victimStreak}-kill streak`, 'shutdown', { id: killer.id, v: victim.id }); }
      const t = now();
      killer.multi = t - killer.lastKillAt < SCORE.multikillWindow ? killer.multi + 1 : 1;
      killer.lastKillAt = t;
      const mk = SCORE.multikill[Math.min(5, killer.multi)];
      if (killer.multi >= 2 && mk) { pts += mk[1]; medals.push(mk[0]); }
      const sk = SCORE.streaks[killer.streak];
      if (sk) {
        pts += sk[1]; medals.push(sk[0]);
        this.announce(killer.streak === 5 ? `${killer.name} is WANTED - visible on everyone's minimap!` : `${killer.name} is on a ${sk[0]}!`, 'streak', { id: killer.id, n: killer.streak });
      }
      this.addScore(killer, pts, null);
      this.send(killer, 'medal', { n: medals[0] || 'ELIMINATED', p: pts, all: medals, v: victim.name });
      victim.lastKiller = killer.id;
      this.emit('kill', { k: killer.id, v: victim.id, w: info.weapon, h: info.head ? 1 : 0, m: medals });
    }
    // assists
    const credited = new Set();
    for (const e of victim.damageLog) {
      if (c - e.t > RULES.assistWindow || !killer || e.from === killer.id || e.from === victim.id) continue;
      const a = this.players.get(e.from);
      if (!a || credited.has(a.id)) continue;
      const total = victim.damageLog.filter((x) => x.from === e.from && c - x.t <= RULES.assistWindow).reduce((s, x) => s + x.amount, 0);
      if (total >= RULES.assistMinDamage) {
        credited.add(a.id);
        a.assists++; a.tAssists++;
        this.addScore(a, SCORE.assist, 'ASSIST');
      }
    }
    victim.damageLog = [];
    if (victim.ai) victim.ai.onDeath();
    this.botBanter(killer, victim);
    this.scoresDirty = true;
  }

  announce(text, kind, extra = {}) { this.emit('ann', { text, kind, ...extra }); }

  botBanter(killer, victim) {
    const t = now();
    if (t - (this.lastBanter || 0) < 12) return;
    let who = null, lines = null;
    if (killer && killer !== victim && killer.bot && Math.random() < 0.12) { who = killer; lines = BANTER_KILL; }
    else if (victim.bot && Math.random() < 0.1) { who = victim; lines = BANTER_DIE; }
    if (!who) return;
    this.lastBanter = t;
    const text = lines[Math.floor(Math.random() * lines.length)];
    setTimeout(() => { if (this.players.has(who.id)) this.emit('chat', { id: who.id, name: who.name, text }); }, 600 + Math.random() * 1200);
  }

  dropPowerWeapon(p) {
    if (!p.power || (p.power.mag <= 0 && p.power.reserve <= 0)) { p.power = null; return; }
    const d = { id: dropSeq++, w: p.power.id, mag: p.power.mag, reserve: p.power.reserve, x: p.body.x, y: p.body.y, z: p.body.z, expires: now() + RULES.weaponDropLife, from: p.id, lockUntil: now() + 1.5 };
    // drop to the ground if mid-air
    const hit = raycastWorld(this.world, d.x, d.y + 0.5, d.z, 0, -1, 0, 60);
    if (hit) d.y = d.y + 0.5 - hit.t;
    if (d.y < -1.5) { p.power = null; return; } // fell in lava
    this.drops.push(d);
    p.power = null;
    this.emit('drop', { id: d.id, w: d.w, x: r2(d.x), y: r2(d.y), z: r2(d.z) });
  }

  explode(x, y, z, radius, dmg, owner, weapon, knock, skipOwner = false) {
    this.emit('boom', { x: r2(x), y: r2(y), z: r2(z), r: radius, k: weapon });
    for (const t of this.players.values()) {
      if (!t.alive) continue;
      if (skipOwner && t === owner) continue;
      const cx = t.body.x, cy = t.body.y + 0.9, cz = t.body.z;
      const d = Math.hypot(cx - x, cy - y, cz - z);
      if (d > radius + 0.4) continue;
      if (!hasLineOfSight(this.world, x, y + 0.25, z, cx, cy, cz)) continue;
      const f = clamp(1 - d / (radius + 0.4), 0, 1);
      if (owner && t !== owner && !this.enemies(owner, t)) continue;
      // knockback
      const l = d || 1;
      const kx = ((cx - x) / l) * knock * (0.4 + f), ky = Math.max(0.35, (cy - y) / l + 0.5) * knock * (0.4 + f), kz = ((cz - z) / l) * knock * (0.4 + f);
      if (t.bot) { t.body.vx += kx; t.body.vy = Math.max(t.body.vy, 0) + ky; t.body.vz += kz; t.body.onGround = false; }
      else { this.send(t, 'knock', { vx: r2(kx), vy: r2(ky), vz: r2(kz) }); t.allowMoveUntil = now() + 1.5; }
      this.applyDamage(t, dmg * (0.3 + 0.7 * f), owner, { weapon, head: false });
    }
    for (const b of this.world.barrels) {
      if (!b.alive) continue;
      const d = Math.hypot(b.x - x, b.y + 0.6 - y, b.z - z);
      if (d < radius * 0.85) this.pendingBooms.push({ b, owner, at: now() + 0.12 + Math.random() * 0.1 });
    }
  }

  damageBarrel(b, dmg, owner) {
    if (!b.alive) return;
    b.hp = (b.hp ?? BARREL.hp) - dmg;
    if (b.hp <= 0) this.explodeBarrel(b, owner);
  }
  explodeBarrel(b, owner) {
    if (!b.alive) return;
    b.alive = false;
    b.hp = BARREL.hp;
    b.respawnAt = now() + BARREL.respawn;
    this.emit('barrel', { id: b.id, a: 0 });
    this.explode(b.x, b.y + 0.6, b.z, BARREL.radius, BARREL.dmg, owner, 'barrel', BARREL.knock);
  }

  // Dev-only helpers (server started with RIFT_DEV=1): /dev tp x y z | give <weapon> | hp n | fx <name> | time n
  devCommand(p, args) {
    const [cmd, ...a] = args;
    const c = this.clock();
    if (cmd === 'tp') { const [x, y, z] = a.map(Number); Object.assign(p.body, { x, y, z, vx: 0, vy: 0, vz: 0 }); this.send(p, 'pos', { x, y, z }); p.allowMoveUntil = now() + 1; }
    else if (cmd === 'give' && WEAPONS[a[0]]) { const w = WEAPONS[a[0]]; p.power = { id: a[0], mag: w.mag, reserve: w.reserve }; p.cur = a[0]; p.hold = null; this.sendInv(p); }
    else if (cmd === 'hp') p.hp = +a[0] || p.maxHp;
    else if (cmd === 'fx') p.fx[a[0]] = c + 20;
    else if (cmd === 'time') this.endsAt = c + (+a[0] || 10);
    else if (cmd === 'live') this.liveAt = c;
    else if (cmd === 'kill') { const t = this.players.get(+a[0]); if (t) this.applyDamage(t, 999, p, { weapon: 'rifle', head: true }); }
    else if (cmd === 'freeze') { for (const b of this.bots()) b.ai.frozen = a[0] !== '0'; }
    this.send(p, 'chat', { sys: true, text: `[dev] ${args.join(' ')}` });
  }

  // ---------------- client state ----------------
  onState(p, s) {
    if (!p.alive || this.phase !== 'playing') return;
    const t = now();
    const b = p.body;
    const nx = +s.x, ny = +s.y, nz = +s.z;
    if (!isFinite(nx) || !isFinite(ny) || !isFinite(nz)) return;
    const dt = Math.max(0.016, t - p.lastState);
    const dist = Math.hypot(nx - b.x, nz - b.z);
    const free = t < p.allowMoveUntil;
    // abilities/knockback grant a short window for big moves (Blink covers 10 m in a single update)
    let maxD = free ? 45 * dt + 12 : 22 * dt + 2.5;
    // teleporting is only accepted to the exit linked to the pad we were standing near
    const tp = TELEPORTERS.find((x) => Math.hypot(b.x - x.x, b.z - x.z) < 4);
    const exit = tp && TELEPORTERS.find((x) => x.id === tp.to).exit;
    const nearTele = !!exit && Math.hypot(nx - exit[0], nz - exit[2]) < 5;
    const dyUp = ny - b.y;
    const tooHigh = dyUp > (free ? 32 : 24) * dt + 1.2 && !nearTele;
    if (this.clock() < this.liveAt && dist > 1.5) { this.send(p, 'pos', { x: b.x, y: b.y, z: b.z }); return; }
    if ((dist > maxD && !nearTele) || tooHigh || ny < -40 || ny > 60) {
      this.send(p, 'pos', { x: r2(b.x), y: r2(b.y), z: r2(b.z) });
      p.lastState = t;
      return;
    }
    p.history.unshift({ x: b.x, y: b.y, z: b.z, t });
    if (p.history.length > 8) p.history.length = 8;
    b.x = nx; b.y = ny; b.z = nz;
    b.vx = clamp(+s.vx || 0, -60, 60); b.vy = clamp(+s.vy || 0, -60, 60); b.vz = clamp(+s.vz || 0, -60, 60);
    // anti-hover: long airtime high above any surface gets snapped back down
    const gnd = groundAt(this.world, nx, nz, ny + 0.1).h;
    p.airT = ny > gnd + 1.5 && !free ? (p.airT || 0) + dt : 0;
    if (p.airT > 5) { b.y = gnd; p.airT = 0; this.send(p, 'pos', { x: r2(b.x), y: r2(gnd), z: r2(b.z) }); }
    p.yaw = +s.yaw || 0; p.pitch = clamp(+s.pitch || 0, -1.6, 1.6);
    const fl = s.fl | 0;
    b.crouch = !!(fl & 1); b.onGround = !!(fl & 2); b.slideT = fl & 4 ? 0.1 : 0; p.spinning = !!(fl & 8); b.sprinting = !!(fl & 16);
    if (fl & 32) p.lavaTouch = true;
    if (s.w && (ITEMS[s.w] || this.weaponState(p, s.w))) this.switchWeapon(p, s.w);
    p.lastState = t;
    if (p.leapAt && b.onGround && t - p.leapAt > 0.4) this.slam(p);
    if (p.leapAt && t - p.leapAt > 4) p.leapAt = 0;
  }

  // ---------------- simulation ----------------
  tick(dt) {
    const t = now();
    this.voice.tick(dt);
    if (this.phase === 'lobby') return;
    if (this.phase === 'countdown') {
      if (t >= this.phaseEnd) this.startMatch();
      return;
    }
    if (this.phase === 'roundEnd') {
      if (t >= this.phaseEnd) { if (this.pendingMatchEnd) this.endMatch(); else this.startRound(); }
      this.maybeSnapshot(t);
      return;
    }
    if (this.phase === 'matchEnd') {
      if (t >= this.phaseEnd) this.backToLobby();
      return;
    }
    // playing
    const c = this.clock();
    this.world.setTime(c);
    const live = c >= this.liveAt;
    for (const p of this.players.values()) {
      if (!p.alive) {
        if (live && t >= p.respawnAt && p.respawnAt) { p.respawnAt = 0; this.spawn(p); }
        else if (!live && !p.respawnAt) { this.spawn(p); }
        continue;
      }
      if (p.bot) {
        p.ai.update(dt, live);
        const ch = CHARACTERS[p.character];
        const def = WEAPONS[p.cur];
        const speedMul = ch.speed * (def.moveMul || 1) * (p.fx.haste > c ? 1.35 : 1) * (p.fx.cloak > c ? 1.15 : 1);
        const evs = stepCharacter(this.world, p.body, p.ai.inp, dt, { speedMul, noInput: !live, accelMul: p.character === 'volt' ? 1.3 : 1 });
        if (evs.length) { p.ai.onMoveEvents(evs); if (evs.includes('lava')) p.lavaTouch = true; }
        p.yaw = p.ai.yaw; p.pitch = p.ai.pitch;
        p.history.unshift({ x: p.body.x, y: p.body.y, z: p.body.z, t });
        if (p.history.length > 8) p.history.length = 8;
        if (p.leapAt && p.body.onGround && t - p.leapAt > 0.4) this.slam(p);
      }
      this.finishReload(p);
      this.updateVitals(p, dt, c);
      if (p.alive) this.checkPickups(p, c);
    }
    this.updateProjectiles(dt, t);
    for (const k of this.pickups) {
      if (!k.active && c >= k.respawnAt) {
        k.active = true;
        this.emit('pk', { i: k.i, a: 1, r: 0 });
        if (k.def.dur || k.type === 'w_minigun' || k.type === 'mega') this.announce(`${k.def.name} has spawned`, 'spawn:' + k.type);
      }
    }
    this.drops = this.drops.filter((d) => { if (t > d.expires) { this.emit('dropgone', { id: d.id }); return false; } return true; });
    for (const b of this.world.barrels) {
      if (!b.alive && t >= b.respawnAt) {
        const blocked = [...this.players.values()].some((p) => p.alive && Math.hypot(p.body.x - b.x, p.body.z - b.z) < 1.2);
        if (!blocked) { b.alive = true; b.hp = BARREL.hp; this.emit('barrel', { id: b.id, a: 1 }); }
      }
    }
    const due = this.pendingBooms;
    this.pendingBooms = [];
    for (const pb of due) { if (t >= pb.at) this.explodeBarrel(pb.b, pb.owner); else this.pendingBooms.push(pb); }
    if (live) this.updateUplink(dt, c);
    if (live && c >= this.endsAt) this.endRound('time');
    this.maybeSnapshot(t);
  }

  updateVitals(p, dt, c) {
    const b = p.body;
    // lava
    p.lavaCd -= dt;
    if ((p.lavaTouch || inLava(b.x, b.z, b.y - 0.25)) && p.lavaCd <= 0) {
      p.lavaTouch = false;
      p.lavaCd = 0.5;
      const dmg = (LAVA.dps / 2) * (p.character === 'blaze' ? 0.5 : 1);
      this.applyDamage(p, dmg, null, { weapon: 'lava' });
      if (!p.alive) return;
    }
    if (b.y < -30) { this.applyDamage(p, 999, null, { weapon: 'world' }); return; }
    // regen
    const cap = p.maxHp * (p.character === 'pulse' ? 0.8 : 0.5); // Pulse passive
    if (p.hp < cap && c - p.lastDamageAt > RULES.regenDelay) p.hp = Math.min(cap, p.hp + RULES.regenRate * dt);
    if (p.hp > p.maxHp) p.hp = Math.max(p.maxHp, p.hp - RULES.overhealDecay * dt);
    if (p.armor > 100) p.armor = Math.max(100, p.armor - RULES.overhealDecay * dt);
  }

  checkPickups(p, c) {
    const b = p.body;
    for (const k of this.pickups) {
      if (!k.active) continue;
      if (Math.abs(b.x - k.x) > 1.5 || Math.abs(b.z - k.z) > 1.5) continue;
      if (Math.hypot(b.x - k.x, b.z - k.z) > 1.4 || b.y + 1.8 < k.y || b.y > k.y + 1.8) continue;
      if (this.givePickup(p, k.def, c)) {
        k.active = false;
        k.respawnAt = c + k.def.respawn;
        p.pickups++;
        this.emit('pk', { i: k.i, a: 0, r: k.respawnAt });
        this.emit('got', { id: p.id, type: k.type, x: r2(k.x), y: r2(k.y), z: r2(k.z) });
        if (k.def.dur || k.type === 'w_minigun' || k.type === 'mega') this.announce(`${p.name} grabbed ${k.def.name}`, 'grab', { id: p.id, type: k.type });
      }
    }
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (Math.hypot(b.x - d.x, b.z - d.z) > 1.4 || Math.abs(b.y - d.y) > 1.8) continue;
      if (d.from === p.id && now() < d.lockUntil) continue; // don't instantly re-grab what you just swapped out
      if (p.power && p.power.id === d.w) {
        const wd = WEAPONS[d.w];
        if (!wd.reload) p.power.mag = Math.min(wd.mag, p.power.mag + d.mag + d.reserve);
        else p.power.reserve = Math.min(wd.reserve + wd.mag, p.power.reserve + d.mag + d.reserve);
      } else {
        this.dropPowerWeapon(p);
        p.power = { id: d.w, mag: d.mag, reserve: d.reserve };
        p.cur = d.w; p.hold = null;
        p.reloading = null;
      }
      this.drops.splice(i, 1);
      this.emit('dropgone', { id: d.id, by: p.id });
      this.emit('got', { id: p.id, type: 'w_' + d.w, x: r2(d.x), y: r2(d.y), z: r2(d.z) });
      this.sendInv(p);
      break;
    }
  }

  givePickup(p, def, c) {
    switch (def.id) {
      case 'health': if (p.hp >= p.maxHp) return false; p.hp = Math.min(p.maxHp, p.hp + def.amount); return true;
      case 'mega': if (p.hp >= p.maxHp + 100) return false; p.hp = Math.min(p.maxHp + 100, p.hp + def.amount); return true;
      case 'armor': if (p.armor >= 100) return false; p.armor = Math.min(100, p.armor + def.amount); return true;
      case 'quad': p.fx.quad = c + def.dur; return true;
      case 'haste': p.fx.haste = c + def.dur; return true;
      case 'grenades': if (p.grenades >= GRENADE.max) return false; p.grenades = Math.min(GRENADE.max, p.grenades + def.amount); this.sendInv(p); return true;
      case 'ammo': {
        let gave = false;
        const r = p.weapons.rifle;
        if (r.reserve < WEAPONS.rifle.reserve) { r.reserve = WEAPONS.rifle.reserve; gave = true; }
        if (p.power && WEAPONS[p.power.id].reserve > 0 && p.power.reserve < WEAPONS[p.power.id].reserve) {
          p.power.reserve = Math.min(WEAPONS[p.power.id].reserve, p.power.reserve + Math.ceil(WEAPONS[p.power.id].reserve / 2)); gave = true;
        }
        if (p.grenades < GRENADE.max) { p.grenades++; gave = true; }
        if (gave) this.sendInv(p);
        return gave;
      }
      default:
        if (def.weapon) {
          const w = WEAPONS[def.weapon];
          if (p.power && p.power.id === def.weapon) {
            const max = w.reserve + w.mag;
            if (p.power.reserve >= max && p.power.mag >= w.mag) return false;
            if (w.reload === 0) p.power.mag = w.mag; else p.power.reserve = Math.min(max, p.power.reserve + w.mag * 2);
          } else {
            this.dropPowerWeapon(p);
            p.power = { id: def.weapon, mag: w.mag, reserve: w.reserve };
            p.cur = def.weapon; p.hold = null;
            p.reloading = null;
          }
          this.sendInv(p);
          return true;
        }
    }
    return false;
  }

  updateProjectiles(dt, t) {
    const keep = [];
    for (const pr of this.projectiles) {
      const owner = this.players.get(pr.owner);
      if (pr.kind === 'rocket') {
        const sp = Math.hypot(pr.vx, pr.vy, pr.vz);
        const dx = pr.vx / sp, dy = pr.vy / sp, dz = pr.vz / sp;
        const step = sp * dt;
        const wh = raycastWorld(this.world, pr.x, pr.y, pr.z, dx, dy, dz, step, { includeInvisible: true });
        let hitT = wh ? wh.t : Infinity;
        let direct = null;
        for (const p of this.players.values()) {
          if (!p.alive || (p.id === pr.owner && t - pr.born < 0.25)) continue;
          if (owner && p !== owner && !this.enemies(owner, p)) continue;
          const h = rayHitPlayer(pr.x, pr.y, pr.z, dx, dy, dz, p.body, Math.min(step, hitT), 0.15);
          if (h && h.t < hitT) { hitT = h.t; direct = p; }
        }
        if (hitT <= step) {
          const ex = pr.x + dx * Math.max(0, hitT - 0.1), ey = pr.y + dy * Math.max(0, hitT - 0.1), ez = pr.z + dz * Math.max(0, hitT - 0.1);
          if (direct && owner) this.applyDamage(direct, 35, owner, { weapon: 'rocket' });
          this.explode(ex, ey, ez, WEAPONS.rocket.splash, WEAPONS.rocket.dmg - 35 * (direct ? 1 : 0) + (direct ? 0 : 0), owner, 'rocket', WEAPONS.rocket.knock);
          if (wh && wh.kind === 'barrel' && !direct) { const b = this.world.barrels.find((x) => x.id === wh.id); if (b) this.explodeBarrel(b, owner); }
          continue;
        }
        pr.x += dx * step; pr.y += dy * step; pr.z += dz * step;
        if (t - pr.born > pr.life) continue;
        keep.push(pr);
      } else {
        const bounced = stepGrenade(this.world, pr, dt);
        if (bounced) this.emit('gb', { x: r2(pr.x), y: r2(pr.y), z: r2(pr.z) });
        if (inLava(pr.x, pr.z, pr.y)) pr.born = Math.min(pr.born, t - pr.life + 0.05);
        if (t - pr.born >= pr.life) {
          this.explode(pr.x, pr.y + 0.2, pr.z, GRENADE.radius, GRENADE.dmg, owner, 'grenade', GRENADE.knock);
          continue;
        }
        keep.push(pr);
      }
    }
    if (this.phase === 'playing') this.projectiles = keep; // a round may have ended mid-loop
  }

  uplinkState() {
    const u = this.uplink;
    if (!u) return null;
    return { i: u.i, e: r2(u.endsAt), o: u.owner, c: u.contested ? 1 : 0 };
  }

  updateUplink(dt, c) {
    const u = this.uplink;
    if (c >= u.endsAt) {
      u.k = (u.k + 1) % u.order.length;
      u.i = u.order[u.k];
      u.endsAt = c + RULES.uplinkRotate;
      u.owner = null;
      this.announce(`Uplink moved to ${UPLINKS[u.i].name}`, 'uplink');
    }
    const z = UPLINKS[u.i];
    const inside = [...this.players.values()].filter((p) => p.alive && Math.hypot(p.body.x - z.x, p.body.z - z.z) < RULES.uplinkRadius && Math.abs(p.body.y - z.y) < 4);
    let owner = null, contested = false;
    if (inside.length) {
      if (this.isTeams()) {
        const teams = new Set(inside.map((p) => p.team));
        if (teams.size === 1) owner = inside[0].team; else contested = true;
      } else if (inside.length === 1) owner = inside[0].id;
      else contested = true;
    }
    if (owner !== u.owner && owner !== null && (owner !== u.annOwner || c - (u.annAt || 0) > 12)) {
      u.annOwner = owner; u.annAt = c;
      const who = this.isTeams() ? (owner === 'red' ? 'Red Team' : 'Blue Team') : inside[0].name;
      this.announce(`${who} is holding the Uplink`, 'uplinkcap', { owner });
    }
    u.owner = owner; u.contested = contested;
    if (owner !== null) {
      for (const p of inside) {
        p.uplinkAcc += RULES.uplinkPointsPerSec * dt;
        if (p.uplinkAcc >= 5) {
          const pts = Math.floor(p.uplinkAcc / 5) * 5;
          p.uplinkAcc -= pts; p.uplinkPts += pts;
          this.addScore(p, pts, null);
        }
      }
    }
  }

  maybeSnapshot(t) {
    if (t - this.lastSnap < 1 / SNAPSHOT_RATE - 0.002) return;
    this.lastSnap = t;
    const c = this.clock();
    const pl = [];
    for (const p of this.players.values()) {
      const b = p.body;
      let fl = 0;
      if (p.alive) fl |= 1;
      if (b.crouch) fl |= 2;
      if (b.onGround) fl |= 4;
      if (b.slideT > 0) fl |= 8;
      if (p.fx.cloak > c) fl |= 16;
      if (p.fx.quad > c) fl |= 32;
      if (p.fx.haste > c) fl |= 64;
      if (p.fx.fortify > c) fl |= 128;
      if (p.fx.protect > c) fl |= 256;
      if (p.spinning) fl |= 512;
      if (p.reloading) fl |= 1024;
      if (b.sprinting) fl |= 2048;
      if (p.fx.scan > c) fl |= 4096;
      pl.push([p.id, r2(b.x), r2(b.y), r2(b.z), Math.round(p.yaw * 1000) / 1000, Math.round(p.pitch * 1000) / 1000, fl, HELD_IDS.indexOf(p.hold || p.cur), Math.ceil(p.hp)]);
    }
    const pr = this.projectiles.map((q) => [q.id, q.kind === 'rocket' ? 0 : 1, r2(q.x), r2(q.y), r2(q.z), q.owner]);
    const base = { t: r2(c), p: pl, pr, u: this.uplinkState(), ts: this.isTeams() ? this.teamScores() : null };
    for (const p of this.players.values()) {
      if (p.bot || !p.socket) continue;
      const fx = {};
      for (const k in p.fx) if (p.fx[k] > c) fx[k] = r2(p.fx[k]);
      p.socket.emit('s', { ...base, me: { hp: Math.ceil(p.hp), mhp: p.maxHp, ar: Math.ceil(p.armor), fx, ab: r2(p.abilityReadyAt), rs: p.alive ? 0 : r2(p.respawnAt - now()), gr: p.grenades } });
    }
    if (this.scoresDirty && t - this.lastScores > 0.25) {
      this.scoresDirty = false;
      this.lastScores = t;
      this.emit('scores', { rows: this.scoreRows(), teamRoundWins: this.teamRoundWins });
    }
  }
}

function spreadDir(d, spread) {
  if (!spread) return d;
  // random direction within cone
  const u = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread;
  let ax = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  // basis
  let rx = d[1] * ax[2] - d[2] * ax[1], ry = d[2] * ax[0] - d[0] * ax[2], rz = d[0] * ax[1] - d[1] * ax[0];
  const rl = Math.hypot(rx, ry, rz); rx /= rl; ry /= rl; rz /= rl;
  const ux = ry * d[2] - rz * d[1], uy = rz * d[0] - rx * d[2], uz = rx * d[1] - ry * d[0];
  const a = Math.cos(u) * r, b = Math.sin(u) * r;
  const x = d[0] + rx * a + ux * b, y = d[1] + ry * a + uy * b, z = d[2] + rz * a + uz * b;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}
