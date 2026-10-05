// Global leaderboard + match history. Uses MongoDB when MONGODB_URI is set and reachable,
// otherwise falls back to an in-memory store so the game always works.
import { MongoClient } from 'mongodb';

const mem = { players: new Map(), matches: [] };
let col = null, matchCol = null;
export let dbStatus = 'memory';

export async function initDb() {
  const uri = process.env.MONGODB_URI;
  if (!uri) { console.log('[db] MONGODB_URI not set - using in-memory leaderboard'); return; }
  try {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 6000, appName: 'rift-arena' });
    await client.connect();
    const db = client.db(process.env.MONGODB_DB || 'rift_arena');
    col = db.collection('players');
    matchCol = db.collection('matches');
    await col.createIndex({ key: 1 }, { unique: true });
    await col.createIndex({ wins: -1, kills: -1 });
    dbStatus = 'mongodb';
    console.log('[db] connected to MongoDB');
  } catch (e) {
    console.log('[db] MongoDB unavailable (' + e.message + ') - using in-memory leaderboard');
  }
}

export async function recordMatch(summary) {
  // summary: { room, mode, rounds, players: [{name, character, kills, deaths, assists, score, won, bestStreak, bot}] }
  const humans = summary.players.filter((p) => !p.bot);
  if (!humans.length) return;
  for (const p of humans) {
    const key = p.name.toLowerCase();
    const inc = { kills: p.kills, deaths: p.deaths, assists: p.assists, score: p.score, matches: 1, wins: p.won ? 1 : 0 };
    if (col) {
      try {
        await col.updateOne({ key }, { $inc: inc, $set: { name: p.name, lastCharacter: p.character, lastPlayed: new Date() }, $max: { bestStreak: p.bestStreak } }, { upsert: true });
      } catch (e) { console.log('[db] update failed', e.message); }
    } else {
      const cur = mem.players.get(key) || { name: p.name, kills: 0, deaths: 0, assists: 0, score: 0, matches: 0, wins: 0, bestStreak: 0 };
      for (const k in inc) cur[k] += inc[k];
      cur.bestStreak = Math.max(cur.bestStreak, p.bestStreak);
      cur.name = p.name; cur.lastCharacter = p.character;
      mem.players.set(key, cur);
    }
  }
  const doc = { ...summary, at: new Date() };
  if (matchCol) { try { await matchCol.insertOne(doc); } catch (e) { console.log('[db] insert failed', e.message); } }
  else { mem.matches.push(doc); if (mem.matches.length > 100) mem.matches.shift(); }
}

export async function leaderboard(limit = 20) {
  if (col) {
    try {
      return await col.find({}, { projection: { _id: 0, key: 0 } }).sort({ wins: -1, kills: -1 }).limit(limit).toArray();
    } catch (e) { console.log('[db] query failed', e.message); }
  }
  return [...mem.players.values()].sort((a, b) => b.wins - a.wins || b.kills - a.kills).slice(0, limit);
}
