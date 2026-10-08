// Voice chat broker. Audio flows peer-to-peer over WebRTC; the server only relays signalling and
// decides who may hear whom. Each client sends its mic only to the peers listed in its 'vc:perm',
// so a modified client can't listen in on the other team's radio.
const PROX_RANGE = 32; // metres; listeners fade proximity voice to silence at 30 m (see public/js/voice.js)
const PERM_INTERVAL = 0.25; // seconds between proximity re-checks
const SIG_BUDGET = 80; // signalling messages per player per 5 s (offer/answer + ICE candidates)

export class VoiceHub {
  constructor(room) {
    this.room = room;
    this.members = new Set(); // player ids with voice enabled
    this.acc = 0;
    this.sent = new Map(); // id -> { perm, talk } last payload keys, so we only send changes
  }
  player(id) { return this.room.players.get(id); }
  join(p) {
    if (!p || p.bot || this.members.has(p.id)) return;
    this.members.add(p.id);
    p.vcTalk = 0; p.vcSig = 0; p.vcSigAt = 0;
    this.broadcastPeers();
    this.update();
  }
  leave(p) {
    if (!p || !this.members.delete(p.id)) return;
    p.vcTalk = 0;
    this.sent.delete(p.id);
    this.broadcastPeers();
    this.update();
  }
  broadcastPeers() {
    const ids = [...this.members];
    for (const id of ids) { const p = this.player(id); if (p) this.room.send(p, 'vc:peers', ids.filter((x) => x !== id)); }
  }
  signal(from, to, data) {
    if (!from || !this.members.has(from.id) || !this.members.has(to) || to === from.id) return;
    const t = performance.now() / 1000;
    if (t - from.vcSigAt > 5) { from.vcSigAt = t; from.vcSig = 0; }
    if (++from.vcSig > SIG_BUDGET) return;
    if (!data || typeof data !== 'object' || JSON.stringify(data).length > 16000) return;
    this.room.send(this.player(to), 'vc:sig', { from: from.id, data });
  }
  talk(p, bits) {
    if (!p || !this.members.has(p.id)) return;
    const v = (bits | 0) & 3; // 1 = team radio, 2 = proximity
    if (v === p.vcTalk) return;
    p.vcTalk = v;
    this.update();
  }
  // Who can hear player p on each channel.
  hearers(p) {
    const room = this.room;
    const team = [], near = [];
    const playing = room.phase === 'playing';
    for (const id of this.members) {
      if (id === p.id) continue;
      const o = this.player(id);
      if (!o) continue;
      if (room.isTeams() && p.team && o.team === p.team) team.push(id);
      // proximity: everyone in the lobby / between rounds; in play, living players within range,
      // and the dead only talk among themselves (no calling out positions from the grave)
      if (!playing) near.push(id);
      else if (!p.alive) { if (!o.alive) near.push(id); }
      else if (o.alive) {
        const dx = o.body.x - p.body.x, dy = o.body.y - p.body.y, dz = o.body.z - p.body.z;
        if (dx * dx + dy * dy + dz * dz < PROX_RANGE * PROX_RANGE) near.push(id);
      }
    }
    return { t: team, p: near };
  }
  tick(dt) {
    if (!this.members.size) return;
    this.acc += dt;
    if (this.acc < PERM_INTERVAL) return;
    this.acc = 0;
    this.update();
  }
  // Send each member its send-permissions and how it should render everyone currently talking to it:
  // 'r' = team radio, '3' = positional (3D), 'f' = flat (lobby / dead chat).
  update() {
    const perms = new Map();
    for (const id of this.members) { const p = this.player(id); if (p) perms.set(id, this.hearers(p)); }
    const playing = this.room.phase === 'playing';
    for (const [id, perm] of perms) {
      const p = this.player(id);
      const talk = {};
      for (const [sid, sp] of perms) {
        const s = this.player(sid);
        if (sid === id || !s?.vcTalk) continue;
        if (s.vcTalk & 1 && sp.t.includes(id)) talk[sid] = 'r';
        else if (s.vcTalk & 2 && sp.p.includes(id)) talk[sid] = playing && s.alive ? '3' : 'f';
      }
      const pk = perm.t.join(',') + '|' + perm.p.join(','), tk = JSON.stringify(talk);
      const last = this.sent.get(id) || {};
      if (last.perm !== pk) this.room.send(p, 'vc:perm', perm);
      if (last.talk !== tk) this.room.send(p, 'vc:talk', talk);
      this.sent.set(id, { perm: pk, talk: tk });
    }
  }
}

// ---------------- ICE servers (STUN + optional Cloudflare TURN relay) ----------------
const STUN = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
let cached = null; // { servers, until }

// Metered: with only the account secret key, find (or create once) a credential labelled "rift-arena"
// and use its API key to fetch ICE servers. The secret key never leaves the server.
let meteredApiKey = null;
async function meteredCredentialsUrl() {
  const domain = (process.env.METERED_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!domain) return null;
  const base = `https://${domain}/api`;
  if (process.env.METERED_API_KEY) meteredApiKey = process.env.METERED_API_KEY;
  const secret = process.env.METERED_SECRET_KEY;
  if (!meteredApiKey && secret) {
    const q = `secretKey=${encodeURIComponent(secret)}`;
    const opt = { signal: AbortSignal.timeout(4000) };
    // 1) an existing credential (v2 list; may be unavailable on some plans)
    try {
      const r = await fetch(`${base}/v2/turn/credentials?${q}&label=rift-arena`, opt);
      if (r.ok) meteredApiKey = (await r.json()).data?.find((c) => !c.expired && c.apiKey)?.apiKey || null;
    } catch { /* fall through */ }
    // 2) otherwise create one (non-expiring) and remember it for this process
    if (!meteredApiKey) {
      const r = await fetch(`${base}/v1/turn/credential?${q}`, { ...opt, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: 'rift-arena' }) });
      if (!r.ok) throw new Error('Metered create credential HTTP ' + r.status);
      meteredApiKey = (await r.json()).apiKey || null;
      console.log('[voice] created Metered TURN credential "rift-arena"');
    }
  }
  return meteredApiKey ? `${base}/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}` : null;
}

// Supported relay providers (any one is enough):
//  - Static TURN (e.g. ExpressTURN free plan): TURN_URLS + TURN_USERNAME + TURN_CREDENTIAL
//  - Metered: METERED_DOMAIN + METERED_SECRET_KEY (needs a Metered TURN plan) or METERED_API_KEY (a credential's API key),
//    or the full TURN_CREDENTIALS_URL = https://<app>.metered.live/api/v1/turn/credentials?apiKey=<key>
//  - Cloudflare Realtime TURN: TURN_KEY_ID + TURN_KEY_API_TOKEN
// One fetch at a time: a burst of players joining must not create several Metered credentials.
let pending = null;
export function iceServers() {
  if (!pending) pending = fetchIceServers().finally(() => { pending = null; });
  return pending;
}
async function fetchIceServers() {
  // Static TURN credentials (e.g. ExpressTURN free plan): TURN_URLS (comma-separated) + TURN_USERNAME + TURN_CREDENTIAL
  if (process.env.TURN_URLS && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    const urls = process.env.TURN_URLS.split(',').map((u) => u.trim()).filter(Boolean);
    return [...STUN, { urls, username: process.env.TURN_USERNAME, credential: process.env.TURN_CREDENTIAL }];
  }
  const id = process.env.TURN_KEY_ID, token = process.env.TURN_KEY_API_TOKEN;
  const usesMetered = process.env.TURN_CREDENTIALS_URL || process.env.METERED_DOMAIN;
  if (!usesMetered && (!id || !token)) return STUN;
  const t0 = Date.now();
  if (cached && t0 < cached.until) return cached.servers;
  let meteredUrl = null;
  try { meteredUrl = process.env.TURN_CREDENTIALS_URL || await meteredCredentialsUrl(); } catch (e) { console.error('[voice]', e.message); }
  if (usesMetered && !meteredUrl) { cached = { servers: STUN, until: t0 + 60 * 1000 }; return STUN; }
  const t = t0;
  try {
    const res = meteredUrl
      ? await fetch(meteredUrl, { signal: AbortSignal.timeout(4000) })
      : await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 86400 }),
        signal: AbortSignal.timeout(4000),
      });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const body = await res.json();
    // Metered returns a bare array; Cloudflare returns { iceServers: [...] }
    const raw = Array.isArray(body) ? body : body.iceServers;
    const list = Array.isArray(raw) ? raw : [raw];
    // port 53 TURN URLs are blocked by browsers and only slow down ICE gathering
    const servers = list.filter(Boolean).map((s) => ({ ...s, urls: [].concat(s.urls).filter((u) => !/:53(\?|$)/.test(u)) })).filter((s) => s.urls.length);
    // Cloudflare credentials last 24 h: hand out ones with at least 12 h left. Metered's are long-lived; refresh hourly.
    cached = { servers, until: t + (meteredUrl ? 1 : 12) * 3600 * 1000 };
    return servers;
  } catch (e) {
    console.error('[voice] TURN credentials failed:', e.message);
    cached = { servers: STUN, until: t + 60 * 1000 }; // retry in a minute
    return STUN;
  }
}
