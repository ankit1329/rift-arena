// DOM heads-up display.
import { CHARACTERS, WEAPONS, ITEMS, MODES, PICKUPS } from '/shared/constants.js';
import { weaponIcon } from './icons.js';
import { SOLIDS, UPLINKS, terrainHeight, LAVA_RECT, ICE_RECT, PICKUP_SPOTS, BOUND } from '/shared/map.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const WNAMES = { rifle: 'Rifle', pistol: 'Sidearm', smg: 'SMG', shotgun: 'Shotgun', sniper: 'Rail', rocket: 'Havoc', minigun: 'Hellstorm', melee: 'Melee', grenade: 'Frag', barrel: 'Barrel', lava: 'Lava', slam: 'Shockwave', world: 'World' };
const ABICONS = { fortify: '⬢', cloak: '◌', blink: '⚡', leap: '⇮', heal: '✚', scan: '◎' };
const TIPS = [
  'Hold Shift to sprint, then press C to slide.', 'Rockets can launch you higher - and push enemies into lava.',
  'The Hellstorm minigun on top of the Citadel shreds everything.', 'Headshots deal much more damage.',
  'Hold the Uplink zone alone to earn points every second.', 'Backstab with F for double melee damage.', 'Hold U to talk to your team, V to talk to anyone nearby.',
  'Shoot red barrels when enemies are nearby.', 'Teleporters in the corners link opposite sides of the map.',
  'Overcharge doubles your damage for 15 seconds.', 'Health regenerates to 50% when out of combat.',
  'Grenades bounce - use walls to bank them around corners.', 'Mega Health can push you to 200 HP.',
];

export class Hud {
  constructor() {
    this.el = {};
    for (const id of ['timer', 'round-label', 'score-strip', 'uplink-hud', 'killfeed', 'announce', 'center-msg', 'medals', 'crosshair', 'hitmarker', 'dmg-ring', 'target-name', 'uplink-marker', 'dmg-numbers', 'scope', 'hurt-flash', 'hud-char', 'hp-fill', 'hp-ghost', 'hp-num', 'ar-fill', 'ar-num', 'effects', 'ability', 'ab-arc', 'ab-icon', 'ab-cd', 'ab-name', 'ammo-mag', 'ammo-res', 'weapon-name', 'slots', 'grenades', 'chat', 'chat-log', 'chat-input', 'chat-scope', 'netinfo', 'death-screen', 'ds-killer', 'ds-timer', 'ds-tip', 'scoreboard', 'click-to-play', 'minimap']) this.el[id] = $(id);
    this.cache = {};
    this.mm = this.el.minimap.getContext('2d');
    this.mmBg = this.renderMinimapBg();
    this.chatOpen = false;
    this.dnums = [];
  }
  set(key, el, prop, val) {
    if (this.cache[key] === val) return;
    this.cache[key] = val;
    el[prop] = val;
  }

  setCharacter(id) {
    const ch = CHARACTERS[id];
    const c = hex(ch.color);
    this.el['hud-char'].innerHTML = `<b style="--c:${c}">${ch.name}</b>${ch.role}`;
    this.el['hud-char'].style.setProperty('--c', c);
    this.el.ability.style.setProperty('--c', c);
    this.el['ab-icon'].textContent = ABICONS[ch.ability.id] || '★';
    this.el['ab-name'].textContent = ch.ability.name;
  }

  vitals(hp, maxHp, armor) {
    const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
    this.set('hpw', this.el['hp-fill'].style, 'width', pct + '%');
    this.set('hpg', this.el['hp-ghost'].style, 'width', pct + '%');
    this.set('hpn', this.el['hp-num'], 'textContent', String(Math.max(0, Math.ceil(hp))));
    const cls = hp > maxHp ? 'over' : pct < 30 ? 'low' : '';
    this.set('hpc', this.el['hp-fill'], 'className', cls);
    this.set('arw', this.el['ar-fill'].style, 'width', Math.min(100, armor) + '%');
    this.set('arn', this.el['ar-num'], 'textContent', String(Math.ceil(armor)));
  }

  effects(fx, clock) {
    const names = { quad: ['OVERCHARGE', '#c23dff'], haste: ['HASTE', '#ffe14d'], fortify: ['FORTIFIED', '#3d9bff'], cloak: ['CLOAKED', '#d7b8ff'], scan: ['SONAR', '#00c2ff'], protect: ['SHIELDED', '#7df9ff'], phase: ['PHASED', '#3dffef'] };
    let html = '';
    for (const k in fx) {
      const left = fx[k] - clock;
      if (left > 0 && names[k]) html += `<span class="fx" style="--c:${names[k][1]}">${names[k][0]} ${Math.ceil(left)}</span>`;
    }
    this.set('fx', this.el.effects, 'innerHTML', html);
  }

  ability(readyAt, clock, cd) {
    const left = Math.max(0, readyAt - clock);
    const frac = cd ? 1 - left / cd : 1;
    this.set('abo', this.el['ab-arc'].style, 'strokeDashoffset', String(176 * (1 - frac)));
    this.set('abc', this.el['ab-cd'], 'textContent', left > 0 ? String(Math.ceil(left)) : '');
    this.set('abr', this.el.ability, 'className', left > 0 ? '' : 'ready');
  }

  weapon(cur, inv, reloading, meleeName = 'Knife') {
    const item = ITEMS[cur];
    const def = WEAPONS[cur] || item;
    const st = inv.w[cur];
    if (!def || (!item && !st)) return;
    this.set('wn', this.el['weapon-name'], 'textContent', reloading ? 'Reloading…' : cur === 'knife' ? meleeName : def.name);
    this.set('am', this.el['ammo-mag'], 'textContent', item ? (cur === 'grenade' ? String(inv.gr) : '∞') : String(st.mag));
    this.set('amc', this.el['ammo-mag'], 'className', !item && st.mag <= Math.ceil(def.mag * 0.25) ? 'low' : '');
    this.set('ar', this.el['ammo-res'], 'textContent', item ? '' : st.reserve < 0 ? '/ ∞' : `/ ${st.reserve}`);
    const power = Object.keys(inv.w).find((k) => k !== 'rifle' && k !== 'pistol');
    const slotKey = `${cur}|${power}|${inv.w.rifle?.mag}|${inv.w.pistol?.mag}|${power ? inv.w[power].mag : ''}|${inv.gr}`;
    if (this.cache.slots !== slotKey) {
      this.cache.slots = slotKey;
      // 1 rifle · 2 sidearm · 3 knife · 4 grenade · 5 picked-up weapon (empty slots shown dimmed)
      const slot = (n, id, icon, count) => id ? `<div class="slot ${cur === id ? 'on' : ''}"><i>${n}</i>${weaponIcon(icon || id, 'sicon')}<b>${count}</b></div>` : `<div class="slot empty"><i>${n}</i>—</div>`;
      this.el.slots.innerHTML = slot(1, 'rifle', null, inv.w.rifle?.mag) + slot(2, 'pistol', null, inv.w.pistol?.mag) + slot(3, 'knife', 'melee', '')
        + slot(4, inv.gr > 0 ? 'grenade' : null, 'grenade', inv.gr) + slot(5, power, null, power ? inv.w[power].mag : '');
    }
    this.set('gr', this.el.grenades, 'innerHTML', `G · Frag <b>${'●'.repeat(inv.gr)}${'○'.repeat(Math.max(0, 4 - inv.gr))}</b>`);
  }

  crosshair(spreadPx, onEnemy, hidden, style = 'classic') {
    const gap = Math.round(5 + spreadPx) + 'px';
    if (this.cache.chg !== gap) { this.cache.chg = gap; this.el.crosshair.style.setProperty('--gap', gap); }
    this.set('chc', this.el.crosshair, 'className', `xh cs-${style}` + (onEnemy ? ' enemy' : '') + (hidden ? ' hidden-x' : ''));
  }

  adsReticle(type, color, onEnemy) {
    const el = this.el['ads-reticle'] || (this.el['ads-reticle'] = document.getElementById('ads-reticle'));
    this.set('adr', el, 'className', type ? 'on ' + type : '');
    if (type) this.set('adc', el.style, '--rc', ''), el.style.setProperty('--rc', onEnemy ? '#ff3d4a' : color);
  }

  hitmarker(head, kill) {
    const h = this.el.hitmarker;
    h.className = '';
    void h.offsetWidth;
    h.className = 'show' + (kill ? ' kill' : head ? ' head' : '');
  }

  damageDir(angle) {
    const d = document.createElement('div');
    d.className = 'dmg-arc';
    d.style.transform = `rotate(${angle}rad)`;
    this.el['dmg-ring'].appendChild(d);
    requestAnimationFrame(() => { d.style.opacity = '0'; });
    setTimeout(() => d.remove(), 1000);
    const f = this.el['hurt-flash'];
    f.style.transition = 'none'; f.style.opacity = '0.8';
    requestAnimationFrame(() => { f.style.transition = 'opacity 0.5s'; f.style.opacity = '0'; });
  }

  damageNumber(world, dmg, head, camera, w, h) {
    const el = document.createElement('div');
    el.className = 'dnum' + (head ? ' head' : '');
    el.textContent = dmg;
    this.el['dmg-numbers'].appendChild(el);
    this.dnums.push({ el, pos: { x: world.x + (Math.random() - 0.5) * 0.4, y: world.y, z: world.z + (Math.random() - 0.5) * 0.4 }, t: 0 });
    if (this.dnums.length > 24) this.dnums.shift().el.remove();
  }
  updateDamageNumbers(dt, project) {
    this.dnums = this.dnums.filter((d) => {
      d.t += dt;
      if (d.t > 0.9) { d.el.remove(); return false; }
      const s = project(d.pos.x, d.pos.y + d.t * 1.2, d.pos.z);
      if (!s) { d.el.style.display = 'none'; return true; }
      d.el.style.display = '';
      d.el.style.left = s.x + 'px'; d.el.style.top = s.y + 'px';
      d.el.style.opacity = String(1 - Math.max(0, d.t - 0.5) / 0.4);
      return true;
    });
  }

  killfeed(k, v, w, head, meId, teamOf) {
    const div = document.createElement('div');
    div.className = 'kf' + ((k && k.id === meId) || v.id === meId ? ' me' : '');
    const nm = (p) => `<b style="color:${teamOf(p)}">${esc(p.name)}</b>`;
    const icon = `<span class="w" title="${WNAMES[w] || w}">${weaponIcon(w)}${head ? '<span class="hs" title="Headshot">◉</span>' : ''}</span>`;
    div.innerHTML = k && k.id !== v.id ? `${nm(k)}${icon}${nm(v)}` : `${icon}${nm(v)}`;
    this.el.killfeed.prepend(div);
    while (this.el.killfeed.children.length > 6) this.el.killfeed.lastChild.remove();
    setTimeout(() => { div.style.opacity = '0'; setTimeout(() => div.remove(), 600); }, 6000);
  }

  // Quiet one-liners under the timer (max 2 on screen, short-lived). kind: info | good | warn
  announce(text, kind = 'info') {
    const d = document.createElement('div');
    d.className = 'ann ' + kind;
    d.textContent = text;
    this.el.announce.appendChild(d);
    while (this.el.announce.children.length > 2) this.el.announce.firstChild.remove();
    setTimeout(() => { d.style.opacity = '0'; setTimeout(() => d.remove(), 600); }, 2600);
  }
  // Low-priority events go into the kill feed as small grey lines instead of interrupting the player.
  feedLine(text) {
    const div = document.createElement('div');
    div.className = 'kf info';
    div.textContent = text;
    this.el.killfeed.prepend(div);
    while (this.el.killfeed.children.length > 6) this.el.killfeed.lastChild.remove();
    setTimeout(() => { div.style.opacity = '0'; setTimeout(() => div.remove(), 600); }, 4500);
  }
  // Ping callouts: a coloured line in the feed ("Ana: Enemy Phantom spotted").
  pingCallout(who, text, color) {
    const div = document.createElement('div');
    div.className = 'kf info pingline';
    div.style.setProperty('--c', color);
    div.innerHTML = `<i></i><b>${esc(who)}</b> ${esc(text)}`;
    this.el.killfeed.prepend(div);
    while (this.el.killfeed.children.length > 6) this.el.killfeed.lastChild.remove();
    setTimeout(() => { div.style.opacity = '0'; setTimeout(() => div.remove(), 600); }, 4500);
  }
  centerMsg(text, sub = '', dur = 1.6) {
    const el = this.el['center-msg'];
    el.innerHTML = esc(text) + (sub ? `<small>${esc(sub)}</small>` : '');
    el.classList.add('show');
    clearTimeout(this.cmT);
    this.cmT = setTimeout(() => el.classList.remove('show'), dur * 1000);
  }

  medal(name, pts, small = false) {
    const d = document.createElement('div');
    d.className = 'medal' + (small ? ' small' : '');
    d.innerHTML = `${esc(name)}${pts ? `<span>+${pts}</span>` : ''}`;
    this.el.medals.appendChild(d);
    while (this.el.medals.children.length > 4) this.el.medals.firstChild.remove();
    setTimeout(() => { d.style.opacity = '0'; d.style.transform = 'translateY(-10px)'; setTimeout(() => d.remove(), 500); }, 2200);
  }

  timer(secs, round, rounds, freeze) {
    const s = Math.max(0, Math.ceil(secs));
    const txt = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    this.set('tm', this.el.timer, 'textContent', freeze ? 'GET READY' : txt);
    this.set('tmc', this.el.timer, 'className', !freeze && s <= 15 ? 'low' : '');
    this.set('rl', this.el['round-label'], 'textContent', `ROUND ${round} / ${rounds}`);
  }

  scoreStrip(rows, meId, teams, teamScores, scoreLimit) {
    let html = '';
    if (teams && teamScores) {
      html = `<div class="ss-box" style="--c:var(--red)"><small>Red</small><b>${teamScores.red}</b></div><div class="ss-box" style="--c:var(--blue)"><small>Blue</small><b>${teamScores.blue}</b></div>`;
    } else if (rows) {
      const sorted = [...rows].sort((a, b) => b.s - a.s);
      const me = rows.find((r) => r.id === meId);
      const rank = sorted.findIndex((r) => r.id === meId) + 1;
      const leader = sorted[0];
      if (me) html += `<div class="ss-box"><small>You · #${rank}</small><b>${me.s}</b></div>`;
      if (leader && leader.id !== meId) html += `<div class="ss-box" style="--c:var(--warn)"><small>${esc(leader.name)}</small><b>${leader.s}</b></div>`;
      html += `<div class="ss-box" style="--c:rgba(255,255,255,.2)"><small>Limit</small><b>${scoreLimit}</b></div>`;
    }
    this.set('ss', this.el['score-strip'], 'innerHTML', html);
  }

  uplink(name, status, color, left) {
    this.set('uh', this.el['uplink-hud'], 'innerHTML', name ? `<span class="dot" style="--c:${color}"></span>Uplink · ${esc(name)} · ${status} · ${Math.max(0, Math.ceil(left))}s` : '');
  }

  uplinkMarker(screen, dist, color) {
    const el = this.el['uplink-marker'];
    if (!screen) { el.style.display = 'none'; return; }
    el.style.display = 'flex';
    el.style.left = screen.x + 'px'; el.style.top = screen.y + 'px';
    el.style.setProperty('--c', color);
    this.set('umd', el.lastChild, 'textContent', Math.round(dist) + 'm');
  }

  scoreboard(show, rows, meId, teams, teamScores, info) {
    this.el.scoreboard.classList.toggle('on', show);
    if (!show || !rows) return;
    const key = JSON.stringify([rows, teamScores]);
    if (this.cache.sb === key) return;
    this.cache.sb = key;
    const sorted = [...rows].sort((a, b) => (teams ? (a.team || '').localeCompare(b.team || '') : 0) || b.s - a.s);
    let html = `<div class="sb-head"><h3>${esc(info.mode)}</h3><span class="muted">${esc(info.map)} · Round ${info.round}/${info.rounds}</span></div>`;
    if (teams && teamScores) html += `<div class="sb-teams"><div class="sb-team" style="--c:var(--red)">RED <span>rounds ${info.trw?.red ?? 0}</span><b>${teamScores.red}</b></div><div class="sb-team" style="--c:var(--blue)">BLUE <span>rounds ${info.trw?.blue ?? 0}</span><b>${teamScores.blue}</b></div></div>`;
    html += '<table class="sb"><tr><th>Player</th><th>Operative</th><th>Score</th><th>K</th><th>D</th><th>A</th><th>Rounds</th><th>Total</th><th>Ping</th></tr>';
    for (const r of sorted) {
      const ch = CHARACTERS[r.c];
      html += `<tr class="${r.id === meId ? 'me' : ''} ${r.team ? 'team-' + r.team : ''}"><td>${esc(r.name)}${r.bot ? ' <span class="muted">BOT</span>' : ''}${r.st >= 3 ? ` <span style="color:var(--warn)">🔥${r.st}</span>` : ''}</td><td><span class="sw" style="--c:${hex(ch.color)}"></span>${ch.name}</td><td><b>${r.s}</b></td><td>${r.k}</td><td>${r.d}</td><td>${r.a}</td><td>${r.rw}</td><td>${r.ts}</td><td>${r.bot ? '—' : r.ping}</td></tr>`;
    }
    html += '</table>';
    this.el.scoreboard.innerHTML = html;
  }

  death(show, killerName, killerChar, secs, weapon) {
    const el = this.el['death-screen'];
    if (show && !el.classList.contains('on')) {
      this.el['ds-tip'].textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
    }
    el.classList.toggle('on', show);
    if (!show) return;
    this.set('dsk', this.el['ds-killer'], 'innerHTML', killerName ? `Eliminated by <b style="color:var(--bad)">${esc(killerName)}</b>${weapon ? ` · ${WNAMES[weapon] || weapon}` : ''}` : 'You died');
    this.set('dst', this.el['ds-timer'], 'textContent', secs > 0 ? `Respawning in ${Math.ceil(secs)}` : 'Respawning…');
  }

  netinfo(show, fps, ping) {
    this.set('ni', this.el.netinfo, 'textContent', show ? `${fps} FPS · ${ping} ms` : '');
  }

  // ---------- chat ----------
  chatMessage(m, teamColor) {
    const p = document.createElement('p');
    if (m.sys) { p.className = 'sys'; p.textContent = m.text; }
    else p.innerHTML = `${m.team ? '<span style="color:var(--good)">[TEAM]</span> ' : ''}<b style="color:${teamColor}">${esc(m.name)}:</b> ${esc(m.text)}`;
    const log = this.el['chat-log'];
    log.appendChild(p);
    while (log.children.length > 40) log.firstChild.remove();
    setTimeout(() => p.classList.add('faded'), 9000);
  }
  openChat(team = false) {
    this.chatOpen = true;
    this.el.chat.classList.add('open');
    this.el['chat-scope'].textContent = team ? 'TEAM' : 'ALL';
    this.el['chat-scope'].className = team ? 'team' : '';
    this.el['chat-input'].value = team ? '' : '';
    this.chatTeam = team;
    setTimeout(() => this.el['chat-input'].focus(), 0);
  }
  closeChat() {
    this.chatOpen = false;
    this.el.chat.classList.remove('open');
    this.el['chat-input'].blur();
  }

  // ---------- minimap ----------
  renderMinimapBg() {
    const S = 220, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const k = S / (BOUND * 2);
    const img = g.createImageData(S, S);
    for (let py = 0; py < S; py++) for (let px = 0; px < S; px++) {
      const x = px / k - BOUND, z = py / k - BOUND;
      const h = terrainHeight(x, z);
      let r = 60 + h * 6, gg = 56 + h * 6, b = 70 + h * 4;
      if (x < -30) { r -= 10; gg += 14; }
      if (x > ICE_RECT.x0 && x < ICE_RECT.x1 && z > ICE_RECT.z0 && z < ICE_RECT.z1) { r = 110; gg = 140; b = 170; }
      if (h < -1.6 && x > LAVA_RECT.x0 && x < LAVA_RECT.x1) { r = 200; gg = 70; b = 20; }
      const i = (py * S + px) * 4;
      img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    for (const s of SOLIDS) {
      if (s.mat === 'invisible' || s.move) continue;
      if (s.t === 'cyl') {
        if (s.shape === 'tree') continue;
        g.fillStyle = 'rgba(20,24,36,0.85)';
        g.beginPath(); g.arc((s.x + BOUND) * k, (s.z + BOUND) * k, Math.max(1, s.r * k), 0, 7); g.fill();
      } else {
        const top = s.max[1];
        g.fillStyle = top > 5 ? 'rgba(220,230,255,0.85)' : top > 2 ? 'rgba(150,160,190,0.85)' : 'rgba(100,108,130,0.8)';
        g.fillRect((s.min[0] + BOUND) * k, (s.min[2] + BOUND) * k, Math.max(1, (s.max[0] - s.min[0]) * k), Math.max(1, (s.max[2] - s.min[2]) * k));
      }
    }
    return c;
  }
  minimap(me, others, uplink, uplinkColor, pickups, pings = []) {
    const g = this.mm, S = 220, k = S / (BOUND * 2);
    g.clearRect(0, 0, S, S);
    g.globalAlpha = 0.92;
    g.drawImage(this.mmBg, 0, 0);
    g.globalAlpha = 1;
    const P = (x, z) => [(x + BOUND) * k, (z + BOUND) * k];
    if (uplink) {
      const [x, y] = P(uplink.x, uplink.z);
      g.strokeStyle = uplinkColor; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 7 * k, 0, 7); g.stroke();
      g.fillStyle = uplinkColor + '33'; g.fill();
    }
    for (const p of pickups) {
      const [x, y] = P(p.x, p.z);
      g.fillStyle = p.color;
      if (p.weapon) { g.fillRect(x - 3.5, y - 1.5, 7, 3); g.fillRect(x - 3.5, y - 1.5, 2, 4.5); continue; } // small gun glyph
      g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x + 4, y); g.lineTo(x, y + 4); g.lineTo(x - 4, y); g.fill();
    }
    for (const o of others) {
      const [x, y] = P(o.x, o.z);
      g.fillStyle = o.color;
      g.beginPath(); g.arc(x, y, o.ping ? 3.5 : 3, 0, 7); g.fill();
      if (o.ping) { g.strokeStyle = o.color; g.lineWidth = 1; g.beginPath(); g.arc(x, y, 3 + o.ping * 6, 0, 7); g.globalAlpha = 1 - o.ping; g.stroke(); g.globalAlpha = 1; }
    }
    for (const q of pings) {
      const [x, y] = P(q.x, q.z);
      g.strokeStyle = q.color; g.fillStyle = q.color; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y); g.closePath(); g.stroke();
      if (q.age < 1.2) { g.globalAlpha = 1 - q.age / 1.2; g.beginPath(); g.arc(x, y, 5 + q.age * 12, 0, 7); g.stroke(); g.globalAlpha = 1; }
    }
    if (me) {
      const [x, y] = P(me.x, me.z);
      g.save(); g.translate(x, y); g.rotate(-me.yaw);
      g.fillStyle = '#7df9ff'; g.strokeStyle = '#04121a'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, -7); g.lineTo(5, 5); g.lineTo(0, 2.5); g.lineTo(-5, 5); g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
  }
}
export { esc, hex, WNAMES };
