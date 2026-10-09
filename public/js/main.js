// UI flow: menu -> lobby -> match -> results -> lobby.
import * as THREE from 'three';
import { CHARACTERS, CHARACTER_IDS, MODES, MAX_PLAYERS, WEAPONS } from '/shared/constants.js';
import { Game } from './game/game.js';
import { buildCharacter, animateCharacter, setHeldWeapon, disposeObject } from './game/models.js';
import { COSMETICS, COSMETIC_SLOTS, sanitizeCosmetics, randomCosmetics } from '/shared/cosmetics.js';
import { store, save } from './storage.js';
import { sfx, announcer } from './audio.js';
import { esc, hex } from './game/hud.js';
import { Voice, RESERVED_KEYS, MOUSE_CODES, keyLabel } from './voice.js';

const $ = (id) => document.getElementById(id);
// Game server origin: same origin by default; set window.RIFT_SERVER (public/config.js) to use a separate server.
const SERVER = window.RIFT_SERVER || '';
const NO_SERVER = window.RIFT_STATIC && !SERVER;
const socket = NO_SERVER ? io('http://invalid.localhost', { autoConnect: false }) : io(SERVER || undefined, { transports: ['websocket', 'polling'] });
let game = null;
let me = { id: 0 };
let lobby = null;
let inMatch = false;
let screen = 'menu';

// ---------------- helpers ----------------
function show(name) {
  screen = name;
  for (const s of ['menu', 'lobby']) $(s).classList.toggle('active', s === name);
}
function overlay(id, on) { $(id).classList.toggle('active', on); }
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}
const unlockAudio = () => sfx.init();
addEventListener('pointerdown', unlockAudio);
addEventListener('keydown', unlockAudio);

// ---------------- voice chat ----------------
const voice = new Voice(socket, {
  toast,
  posOf: (id) => { const r = game?.players.get(id); return r && r.alive && r.state.y > -50 ? [r.state.x, r.state.y + 1.6, r.state.z] : null; },
  isTeams: () => !!(lobby && MODES[lobby.settings.mode]?.teams),
  typing: () => !!game?.hud.chatOpen,
  onChange: () => renderVoice(),
});
const nameOf = (id) => lobby?.players.find((p) => p.id === id);
function voiceColor(p) {
  if (!p) return '#7df9ff';
  if (lobby && MODES[lobby.settings.mode]?.teams && p.team) return p.team === 'red' ? '#ff6b78' : '#6ba6ff';
  return hex(CHARACTERS[p.character]?.color ?? 0x7df9ff);
}
function renderVoice() {
  const st = voice.status();
  // in-match speaking list
  const hud = $('voice-hud');
  const items = [];
  if (st.me) items.push(`<div class="vh me ${st.me & 1 ? '' : 'near'}"><i></i>YOU <small>${st.me & 1 ? 'TEAM' : 'NEARBY'}${st.mic ? '' : ' · NO MIC'}</small></div>`);
  for (const t of st.list) {
    if (t.muted) continue;
    const p = nameOf(t.id);
    items.push(`<div class="vh ${t.mode}" style="--c:${voiceColor(p)}"><i></i>${esc(p?.name ?? 'Player')} <small>${t.mode === 'r' ? 'TEAM' : t.mode === '3' ? 'NEARBY' : 'VOICE'}</small></div>`);
  }
  hud.innerHTML = items.join('');
  hud.classList.toggle('on', inMatch && items.length > 0);
  // lobby rows: talking glow + mute buttons for players on voice
  document.querySelectorAll('#player-list .pl-row[data-id]').forEach((row) => {
    const id = +row.dataset.id;
    row.classList.toggle('talking', !!voice.talking[id] || (id === me.id && !!st.me));
    const b = row.querySelector('.vc');
    if (b) {
      row.querySelector('.vcw').classList.toggle('hidden', !voice.peers.has(id));
      b.classList.toggle('off', voice.muted.has(id));
      b.textContent = voice.muted.has(id) ? '🔇' : '🔊';
      b.title = voice.muted.has(id) ? 'Unmute voice' : 'Mute voice';
    }
  });
  // pause list: only re-render when the set of players changes, so a slider being dragged isn't rebuilt
  const pk = voice.peerIds().join(',') + '|' + [...voice.muted].join(',');
  if ($('pause').classList.contains('active') && pk !== renderVoice.pk) renderPauseVoice();
  renderVoice.pk = pk;
}
function renderPauseVoice() {
  const ids = voice.peerIds().filter((id) => nameOf(id));
  $('pause-voice-wrap').classList.toggle('hidden', !ids.length);
  $('pause-voice').innerHTML = ids.map((id) => `<div class="pv-row"><button class="btn ghost ${voice.muted.has(id) ? 'off' : ''}" data-id="${id}" title="Click to mute / unmute">${esc(nameOf(id).name)}</button><input type="range" min="0" max="2" step="0.05" value="${voice.volumeOf(id)}" data-id="${id}" title="Voice volume" /><output>${Math.round(voice.volumeOf(id) * 100)}%</output></div>`).join('');
  $('pause-voice').querySelectorAll('button').forEach((b) => (b.onclick = () => voice.setMuted(+b.dataset.id, !voice.muted.has(+b.dataset.id))));
  $('pause-voice').querySelectorAll('input').forEach((r) => (r.oninput = () => { voice.setPeerVolume(+r.dataset.id, +r.value); r.nextElementSibling.textContent = Math.round(+r.value * 100) + '%'; }));
}
function voiceKeyLabels() {
  const s = store.settings, t = keyLabel(s.vcTeamKey), p = keyLabel(s.vcProxKey);
  $('vc-ask-team').textContent = t; $('vc-ask-prox').textContent = p;
  $('ctp-voice').textContent = `${t} team voice · ${p} nearby voice`;
  $('howto-vc-team').textContent = `Hold ${t}`; $('howto-vc-prox').textContent = `Hold ${p}`;
  $('bind-team').textContent = t; $('bind-prox').textContent = p;
}
// One-time microphone prompt, shown in the lobby; "Not now" leaves voice switchable in Settings.
function maybeAskMic() {
  const s = store.settings;
  $('vc-ask').classList.toggle('hidden', !(s.vcOn && s.vcMic === null && voice.enabled));
}
$('vc-ask-yes').onclick = async () => {
  $('vc-ask').classList.add('hidden');
  if (await voice.setMicEnabled(true)) toast(`Mic ready - hold ${keyLabel(store.settings.vcTeamKey)} or ${keyLabel(store.settings.vcProxKey)} to talk`);
};
$('vc-ask-no').onclick = () => {
  store.settings.vcMic = false; save();
  $('vc-ask').classList.add('hidden');
  toast('You can turn on your mic any time in Settings › Voice chat');
};

// ---------------- menu ----------------
$('name-input').value = store.name;
$('name-input').addEventListener('change', (e) => { store.name = e.target.value.trim().slice(0, 16) || store.name; e.target.value = store.name; save(); });
function profile() { store.name = ($('name-input').value.trim() || store.name).slice(0, 16); save(); return { name: store.name, character: store.character, cos: myCos() }; }
function joined(r) {
  if (r.error) { $('menu-status').textContent = r.error; toast(r.error); return; }
  me.id = r.id;
  history.replaceState(null, '', '?room=' + r.code);
  onLobby(r.lobby);
  voice.enterRoom(r.id);
  maybeAskMic();
  if (!inMatch) show('lobby'); // join-in-progress: match:start may arrive before this ack
}
$('btn-quick').onclick = () => { $('menu-status').textContent = 'Finding a match…'; socket.emit('room:quick', profile(), joined); };
$('btn-create').onclick = () => { $('room-name-input').value = `${store.name}'s Arena`; overlay('modal-create', true); };
$('btn-create-go').onclick = () => { overlay('modal-create', false); socket.emit('room:create', { ...profile(), room: $('room-name-input').value, isPublic: $('room-public').checked }, joined); };
$('btn-join').onclick = () => { const code = $('code-input').value.trim().toUpperCase(); if (code) socket.emit('room:join', { ...profile(), code }, joined); };
$('code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join').click(); });
$('btn-howto').onclick = () => overlay('modal-howto', true);
$('btn-settings').onclick = () => openSettings();
$('btn-leader').onclick = async () => {
  overlay('modal-leader', true);
  $('leader-table').innerHTML = '<p class="muted">Loading…</p>';
  try {
    const r = await (await fetch(SERVER + '/api/leaderboard')).json();
    if (!r.rows.length) { $('leader-table').innerHTML = '<p class="empty">No matches recorded yet. Be the first!</p>'; return; }
    $('leader-table').innerHTML = `<table class="lb"><tr><th>#</th><th>Player</th><th>Wins</th><th>Matches</th><th>Kills</th><th>K/D</th><th>Best streak</th></tr>${r.rows.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.name)}</td><td>${p.wins}</td><td>${p.matches}</td><td>${p.kills}</td><td>${(p.kills / Math.max(1, p.deaths)).toFixed(2)}</td><td>${p.bestStreak || 0}</td></tr>`).join('')}</table><p class="muted">Source: ${r.source === 'mongodb' ? 'global (MongoDB)' : 'this server session'}</p>`;
  } catch { $('leader-table').innerHTML = '<p class="empty">Could not load leaderboard.</p>'; }
};
document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => b.closest('.overlay').classList.remove('active')));

socket.on('rooms', (rooms) => {
  $('rooms-count').textContent = rooms.length ? `${rooms.length} live` : '';
  const list = $('room-list');
  if (!rooms.length) { list.innerHTML = '<div class="empty">No open rooms right now — hit Quick Play or create one.</div>'; return; }
  list.innerHTML = rooms.map((r) => `<div class="room-item" data-code="${r.code}"><div><b>${esc(r.name)}</b><div class="muted">${r.mode} · ${r.code}</div></div><span class="phase ${r.phase === 'lobby' ? '' : 'playing'}">${r.phase === 'lobby' || r.phase === 'countdown' ? 'In lobby' : `Round ${r.round}/${r.rounds}`}</span><span>${r.humans}${r.bots ? `+${r.bots}🤖` : ''}/${r.max}</span></div>`).join('');
  list.querySelectorAll('.room-item').forEach((el) => (el.onclick = () => socket.emit('room:join', { ...profile(), code: el.dataset.code }, joined)));
});

function renderCareer() {
  const s = store.stats;
  const kd = (s.kills / Math.max(1, s.deaths)).toFixed(2);
  $('career').innerHTML = [['Matches', s.matches], ['Wins', s.wins], ['Kills', s.kills], ['K/D', kd], ['Headshots', s.headshots], ['Assists', s.assists], ['Best streak', s.bestStreak], ['Win rate', s.matches ? Math.round((s.wins / s.matches) * 100) + '%' : '—']].map(([k, v]) => `<div><b>${v}</b><span>${k}</span></div>`).join('');
}
renderCareer();

// ---------------- settings ----------------
const opts = [['opt-sens', 'sens', (v) => v.toFixed(2)], ['opt-adssens', 'adsSens', (v) => v.toFixed(2)], ['opt-fov', 'fov', (v) => v], ['opt-vol', 'volume', (v) => Math.round(v * 100)]];
function openSettings() {
  const s = store.settings;
  for (const [id, key, fmt] of opts) { $(id).value = s[key]; $(id + '-v').textContent = fmt(+s[key]); }
  $('opt-quality').value = s.quality;
  $('opt-voicegender').value = s.voiceGender;
  $('opt-invert').checked = s.invert; $('opt-voice').checked = s.voice; $('opt-fps').checked = s.showFps; $('opt-toggleads').checked = s.toggleAds; $('opt-togglecrouch').checked = s.toggleCrouch; $('opt-autorun').checked = s.autoRun; $('opt-fullscreen').checked = s.fullscreen;
  $('opt-crosshair').value = s.crosshair; previewCrosshair();
  $('opt-vcon').checked = s.vcOn; $('opt-vcmic').checked = s.vcMic === true;
  $('opt-vcvol').value = s.vcVol; $('opt-vcvol-v').textContent = Math.round(s.vcVol * 100);
  voiceKeyLabels(); vcNote();
  overlay('modal-settings', true);
}
function vcNote(text, warn = false) {
  const s = store.settings;
  const n = $('vc-note');
  if (!text) {
    text = !voice.enabled && s.vcOn ? 'Voice chat is not supported in this browser.'
      : s.vcMic === false ? 'Your microphone is off - you can still hear others. Tick "Use my microphone" to talk.'
        : 'Team talk reaches your whole team. Proximity talk reaches anyone within about 30 m, enemies included. Talk keys can be any free key or a mouse side button. Headphones recommended.';
  }
  n.textContent = text;
  n.classList.toggle('warn', warn);
}
$('opt-vcon').addEventListener('change', (e) => { voice.setEnabled(e.target.checked); maybeAskMic(); vcNote(); });
$('opt-vcmic').addEventListener('change', async (e) => {
  const ok = await voice.setMicEnabled(e.target.checked);
  e.target.checked = ok;
  maybeAskMic();
  if (e.target.checked !== ok || !ok) vcNote(); else vcNote('Microphone ready.');
});
$('opt-vcvol').addEventListener('input', (e) => { store.settings.vcVol = +e.target.value; $('opt-vcvol-v').textContent = Math.round(+e.target.value * 100); voice.setVolume(+e.target.value); save(); });
// Key binding: click, then press a key or a mouse side button (Esc cancels).
for (const [btn, key, other] of [['bind-team', 'vcTeamKey', 'vcProxKey'], ['bind-prox', 'vcProxKey', 'vcTeamKey']]) {
  $(btn).addEventListener('click', () => {
    if (voice.binding) return;
    voice.binding = true;
    $(btn).textContent = 'Press a key or mouse side button…'; $(btn).classList.add('listening');
    const done = () => { voice.binding = false; removeEventListener('keydown', onKey, true); removeEventListener('mousedown', onMouse, true); setTimeout(() => removeEventListener('mouseup', swallow, true), 1500); $(btn).classList.remove('listening'); voiceKeyLabels(); };
    const assign = (code) => {
      if (code === store.settings[other]) { done(); vcNote(`${keyLabel(code)} is already your other talk key.`, true); return; }
      store.settings[key] = code; save();
      done(); vcNote(`${btn === 'bind-team' ? 'Team' : 'Proximity'} talk is now ${keyLabel(code)}.`);
    };
    // mouse: side buttons (4 / 5) can be bound; the other buttons are game controls.
    // swallow keeps blocking browser back/forward until the side button is released.
    const swallow = (e) => { if (e.button >= 3) e.preventDefault(); };
    const onMouse = (e) => {
      if (e.target === $(btn) && e.button === 0) return; // the click that started listening
      e.preventDefault(); e.stopPropagation();
      if (MOUSE_CODES[e.button]) assign(MOUSE_CODES[e.button]);
      else { done(); vcNote(e.button === 1 ? 'Middle click is used for pings - pick a key or a mouse side button.' : 'Left / right click are used to shoot and aim - pick a key or a mouse side button.', true); }
    };
    addEventListener('mousedown', onMouse, true);
    addEventListener('mouseup', swallow, true);
    const onKey = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.code === 'Escape') { done(); vcNote(); return; }
      if (RESERVED_KEYS.has(e.code)) { done(); vcNote(`${keyLabel(e.code)} is already used by the game - pick another key.`, true); return; }
      assign(e.code);
    };
    addEventListener('keydown', onKey, true);
  });
}
for (const [id, key, fmt] of opts) {
  $(id).addEventListener('input', (e) => {
    store.settings[key] = +e.target.value; $(id + '-v').textContent = fmt(+e.target.value); save();
    if (key === 'volume') sfx.setVolume(+e.target.value);
  });
}
for (const [id, key] of [['opt-invert', 'invert'], ['opt-voice', 'voice'], ['opt-fps', 'showFps'], ['opt-toggleads', 'toggleAds'], ['opt-togglecrouch', 'toggleCrouch'], ['opt-autorun', 'autoRun'], ['opt-fullscreen', 'fullscreen']]) $(id).addEventListener('change', (e) => { store.settings[key] = e.target.checked; save(); });
$('opt-voicegender').addEventListener('change', (e) => { store.settings.voiceGender = e.target.value; save(); announcer.voice = announcer.pickVoice(); announcer.event('first_blood'); });
function previewCrosshair() { $('xh-preview').className = 'xh cs-' + store.settings.crosshair; }
$('opt-crosshair').addEventListener('change', (e) => { store.settings.crosshair = e.target.value; save(); previewCrosshair(); });
$('opt-quality').addEventListener('change', (e) => {
  store.settings.quality = e.target.value; save();
  if (!inMatch) location.reload();
  else toast('Graphics quality applies after this match');
});

// ---------------- lobby ----------------
const myCos = (id = store.character) => sanitizeCosmetics(store.cosmetics[id]);
function buildCharGrid() {
  $('char-grid').innerHTML = CHARACTER_IDS.map((id) => {
    const c = CHARACTERS[id];
    return `<div class="char-card ${store.character === id ? 'sel' : ''}" data-id="${id}" style="--c:${hex(c.color)}"><b>${c.name}</b><span>${c.role}</span></div>`;
  }).join('');
  $('char-grid').querySelectorAll('.char-card').forEach((el) => (el.onclick = () => pickChar(el.dataset.id)));
  renderCharInfo();
  renderCustomizer();
}
function pickChar(id) {
  store.character = id; save();
  socket.emit('char', id);
  socket.emit('cos', myCos(id));
  $('char-grid').querySelectorAll('.char-card').forEach((el) => el.classList.toggle('sel', el.dataset.id === id));
  renderCharInfo();
  renderCustomizer();
  preview.set(id, myCos(id));
  sfx.play('switch');
}
function renderCharInfo() {
  const c = CHARACTERS[store.character];
  const pips = (n) => `<div class="pips">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</div>`;
  $('char-info').style.setProperty('--c', hex(c.color));
  $('char-info').innerHTML = `<h3>${c.name}</h3><div class="role">${c.role} · ${c.hp} HP</div>
    <div class="stat">Health${pips(c.stats.health)}</div><div class="stat">Speed${pips(c.stats.speed)}</div><div class="stat">Mobility${pips(c.stats.mobility)}</div><div class="stat">Power${pips(c.stats.power)}</div>
    <div class="ability-box"><b>[E] ${c.ability.name}</b> · ${c.ability.cd}s cooldown<br>${c.ability.desc}</div>
    <div class="passive">Passive: ${c.passive}</div>`;
}
// Cosmetics are saved per operative, so each one can have its own funny look.
function renderCustomizer() {
  const ch = CHARACTERS[store.character];
  const cos = myCos();
  $('customizer').style.setProperty('--c', hex(ch.accent));
  $('customizer').innerHTML = `<h4>Customize ${ch.name}<button class="cz-rand" id="cz-rand">🎲 Randomize</button></h4>` + COSMETIC_SLOTS.map((s) => {
    const item = COSMETICS[s.id].find((x) => x.id === cos[s.id]);
    return `<div class="cz-row"><span>${s.name}</span><button data-slot="${s.id}" data-dir="-1">‹</button><b>${esc(item.name)}</b><button data-slot="${s.id}" data-dir="1">›</button></div>`;
  }).join('');
  $('customizer').querySelectorAll('.cz-row button').forEach((b) => (b.onclick = () => {
    const list = COSMETICS[b.dataset.slot];
    const i = list.findIndex((x) => x.id === cos[b.dataset.slot]);
    cos[b.dataset.slot] = list[(i + +b.dataset.dir + list.length) % list.length].id;
    setCos(cos, b.dataset.slot === 'melee' ? 'knife' : null);
  }));
  $('cz-rand').onclick = () => setCos(randomCosmetics());
}
function setCos(cos, held = null) {
  store.cosmetics[store.character] = sanitizeCosmetics(cos); save();
  socket.emit('cos', myCos());
  renderCustomizer();
  preview.set(store.character, myCos(), held);
  sfx.play('switch');
}

// 3D preview of the selected operative
const preview = (() => {
  const canvas = $('preview');
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  r.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
  cam.position.set(0, 1.35, 5.0); cam.lookAt(0, 1.05, 0);
  scene.add(new THREE.HemisphereLight(0xc8d8ff, 0x302840, 1.8));
  const key = new THREE.DirectionalLight(0xffe0c0, 2.5); key.position.set(2, 3, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0x7df9ff, 2.5); rim.position.set(-3, 2, -3); scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.1, 48), new THREE.MeshBasicMaterial({ color: 0x7df9ff, transparent: true, opacity: 0.12 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  let model = null;
  const weapons = ['rifle', 'shotgun', 'sniper', 'smg', 'rocket', 'minigun'];
  return {
    // held: show a specific item (e.g. the melee skin you just picked) instead of the operative's showcase gun
    set(cid, cos, held = null) {
      const rot = model ? model.root.rotation.y : 0.6;
      if (model) { scene.remove(model.root); disposeObject(model.root); }
      model = buildCharacter(cid, { cosmetics: cos });
      setHeldWeapon(model, held || weapons[CHARACTER_IDS.indexOf(cid) % weapons.length]);
      model.root.rotation.y = rot;
      scene.add(model.root);
      floor.material.color.set(CHARACTERS[cid].color);
    },
    render(dt) {
      if (screen !== 'lobby' || !model) return;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.floor(w * r.getPixelRatio()) || canvas.height !== Math.floor(h * r.getPixelRatio())) { r.setSize(w, h, false); cam.aspect = w / Math.max(1, h); cam.updateProjectionMatrix(); }
      model.root.rotation.y += dt * 0.6;
      animateCharacter(model, { dt, speed: 0, crouch: false, onGround: true, pitch: Math.sin(performance.now() / 900) * 0.1 });
      r.render(scene, cam);
    },
  };
})();

function onLobby(l) {
  lobby = l;
  const meP = l.players.find((p) => p.id === me.id);
  const host = l.hostId === me.id;
  $('lobby-name').textContent = l.name;
  $('lobby-code').textContent = l.code;
  $('lobby-mode').textContent = `${MODES[l.settings.mode].name} · ${l.settings.rounds === 1 ? '1 round' : 'Best of ' + l.settings.rounds} · ${l.settings.roundTime / 60} min rounds`;
  $('player-count').textContent = `${l.players.length}/${MAX_PLAYERS}`;
  const teams = MODES[l.settings.mode].teams;
  $('team-pick').classList.toggle('hidden', !teams);
  const sorted = [...l.players].sort((a, b) => (teams ? (a.team || '').localeCompare(b.team || '') : 0) || (a.bot - b.bot));
  let html = sorted.map((p) => {
    const c = CHARACTERS[p.character];
    const mute = !p.bot && p.id !== me.id ? `<span class="vcw hidden" data-id="${p.id}"><button class="vc" data-id="${p.id}"></button><input type="range" class="vcvol" min="0" max="2" step="0.05" value="${voice.volumeOf(p.id)}" title="Voice volume" data-id="${p.id}" /></span>` : '';
    return `<div class="pl-row ${p.id === me.id ? 'me' : ''} ${p.team ? 'team-' + p.team : ''}" data-id="${p.id}" style="--c:${hex(c.color)}"><span class="swatch"></span><div><b>${esc(p.name)}</b><small>${c.name} · ${c.role}</small>${mute}</div><div>${p.id === l.hostId ? '<span class="tag host">HOST</span>' : ''}${p.bot ? '<span class="tag">BOT</span>' : ''}</div><span class="rdy ${p.ready ? 'on' : ''}">${p.bot ? 'BOT' : p.ready ? 'READY' : 'NOT READY'}</span></div>`;
  }).join('');
  for (let i = l.players.length; i < MAX_PLAYERS; i++) html += '<div class="pl-empty">Open slot</div>';
  $('player-list').innerHTML = html;
  $('player-list').querySelectorAll('.vc').forEach((b) => (b.onclick = () => voice.setMuted(+b.dataset.id, !voice.muted.has(+b.dataset.id))));
  $('player-list').querySelectorAll('.vcvol').forEach((r) => (r.oninput = () => voice.setPeerVolume(+r.dataset.id, +r.value)));
  renderVoice();
  const set = l.settings;
  const sel = { 'set-mode': set.mode, 'set-rounds': set.rounds, 'set-time': set.roundTime, 'set-score': set.scoreLimit, 'set-bots': set.fillBots ? set.botCount : 0, 'set-skill': set.botSkill };
  for (const [id, v] of Object.entries(sel)) { $(id).value = String(v); $(id).disabled = !host; }
  $('host-note').textContent = host ? '(you are host)' : '(host controls)';
  const ready = meP?.ready;
  $('btn-ready').textContent = ready ? 'Ready ✓' : 'Ready';
  $('btn-ready').classList.toggle('ready-on', !!ready);
  const cd = $('countdown');
  if (l.phase === 'countdown') {
    cd.classList.remove('hidden');
    startCountdown(l.countdownEnd);
  } else { cd.classList.add('hidden'); clearInterval(onLobby.cdT); }
  if (game) game.setRoster(l.players);
}
function startCountdown(secs) {
  clearInterval(onLobby.cdT);
  const end = performance.now() + secs * 1000;
  let last = -1;
  const tick = () => {
    const left = Math.max(0, Math.ceil((end - performance.now()) / 1000));
    $('countdown-num').textContent = left;
    if (left !== last) { last = left; if (left > 0) sfx.play('beep'); }
  };
  tick();
  onLobby.cdT = setInterval(tick, 100);
}
socket.on('lobby', (l) => onLobby(l));
for (const id of ['set-mode', 'set-rounds', 'set-time', 'set-score', 'set-bots', 'set-skill']) {
  $(id).addEventListener('change', () => {
    const bots = +$('set-bots').value;
    socket.emit('settings', { mode: $('set-mode').value, rounds: +$('set-rounds').value, roundTime: +$('set-time').value, scoreLimit: +$('set-score').value, fillBots: bots > 0, botCount: bots, botSkill: $('set-skill').value });
  });
}
$('btn-ready').onclick = () => { const meP = lobby?.players.find((p) => p.id === me.id); socket.emit('ready', !meP?.ready); sfx.play('switch'); };
$('btn-leave').onclick = () => { voice.leaveRoom(); socket.emit('room:leave', {}, () => {}); $('lobby-chat').innerHTML = ''; history.replaceState(null, '', location.pathname); show('menu'); };
$('lobby-code').onclick = () => {
  const url = `${location.origin}/?room=${lobby.code}`;
  navigator.clipboard?.writeText(url).then(() => toast('Invite link copied!'), () => toast(url));
};
document.querySelectorAll('#team-pick .btn').forEach((b) => (b.onclick = () => socket.emit('team', b.dataset.team)));
$('lobby-chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('lobby-chat-input').value.trim();
  if (v) socket.emit('chat', { text: v });
  $('lobby-chat-input').value = '';
});

// ---------------- chat ----------------
socket.on('chat', (m) => {
  const info = lobby?.players.find((p) => p.id === m.id);
  const color = game ? game.teamColor(info || { id: m.id }) : '#fff';
  const p = document.createElement('p');
  if (m.sys) { p.className = 'sys'; p.textContent = m.text; }
  else p.innerHTML = `${m.team ? '<span style="color:var(--good)">[TEAM]</span> ' : ''}<b style="color:${color}">${esc(m.name)}:</b> ${esc(m.text)}`;
  const log = $('lobby-chat');
  log.appendChild(p);
  while (log.children.length > 80) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  if (game) game.hud.chatMessage(m, color);
  if (!m.sys && m.id !== me.id) sfx.play('chat');
});
$('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  let v = $('chat-input').value.trim();
  if (v) socket.emit('chat', { text: game.hud.chatTeam && !v.startsWith('/') ? '/t ' + v : v });
  $('chat-input').value = '';
  game.hud.closeChat();
});
$('chat-input').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); $('chat-input').value = ''; game.hud.closeChat(); }
  e.stopPropagation();
});

// ---------------- match ----------------
socket.on('match:start', (init) => {
  overlay('round-end', false); overlay('match-end', false);
  if (init.you) me.id = init.you;
  const first = !inMatch;
  inMatch = true;
  show('none');
  game.startMatch(init, me.id);
  renderVoice();
  if (first) {
    clearInterval(onLobby.cdT);
    $('countdown').classList.add('hidden');
    if (!game.input.locked) $('click-to-play').classList.add('on');
    sfx.init();
  }
});
// Pointer lock first (keeps the click's user activation), then fullscreen + Keyboard Lock.
function deploy() { game.input.lock(); if (store.settings.fullscreen) game.input.enterFullscreen(); }
$('click-to-play').addEventListener('click', deploy);
$('scene').addEventListener('click', () => { if (inMatch && !game.input.locked && !$('pause').classList.contains('active')) deploy(); });

socket.on('round:end', (r) => {
  const myTeam = game.myTeam();
  const won = r.winner?.team ? r.winner.team === myTeam : r.winner?.id === me.id;
  const rows = [...r.standings].sort((a, b) => b.s - a.s);
  const teams = game.isTeams();
  $('round-end').innerHTML = `<div class="end-wrap"><div class="end-kicker">Round ${r.round} of ${r.rounds} complete${r.reason === 'score' ? ' · score limit reached' : ''}</div>
    <div class="end-title ${won ? 'win' : 'lose'}">${r.winner?.team ? esc(r.winner.name) + ' wins' : r.winner?.id ? (r.winner.id === me.id ? 'You win the round' : esc(r.winner.name) + ' wins') : 'Draw'}</div>
    ${teams ? `<div class="end-sub">Rounds — Red ${r.teamRoundWins.red} · Blue ${r.teamRoundWins.blue}</div>` : ''}
    <div class="end-table">${table(rows, teams)}</div>
    <div class="end-foot">${r.final ? 'Final results incoming…' : 'Next round starting shortly'}</div></div>`;
  overlay('round-end', true);
  announcer.event(won ? 'round_won' : 'round_lost');
  game.input.unlock();
});

function table(rows, teams) {
  return `<table class="sb"><tr><th>Player</th><th>Operative</th><th>Score</th><th>K</th><th>D</th><th>A</th><th>Acc</th><th>HS</th><th>Rounds</th></tr>${rows.map((r) => {
    const c = CHARACTERS[r.c];
    return `<tr class="${r.id === me.id ? 'me' : ''} ${teams && r.team ? 'team-' + r.team : ''}"><td>${esc(r.name)}${r.bot ? ' <span class="muted">BOT</span>' : ''}</td><td><span class="sw" style="--c:${hex(c.color)}"></span>${c.name}</td><td><b>${r.s}</b></td><td>${r.k}</td><td>${r.d}</td><td>${r.a}</td><td>${r.acc}%</td><td>${r.hs}</td><td>${r.rw}</td></tr>`;
  }).join('')}</table>`;
}

socket.on('match:end', (m) => {
  overlay('round-end', false);
  const teams = m.mode === 'tdm';
  const myRow = m.rows.find((r) => r.id === me.id);
  const won = teams ? myRow && myRow.team === m.winnerTeam : m.winnerId === me.id;
  const winnerName = teams ? (m.winnerTeam === 'red' ? 'Red Team' : 'Blue Team') : m.rows.find((r) => r.id === m.winnerId)?.name ?? '—';
  const podium = m.rows.slice(0, 3);
  const order = [1, 0, 2].filter((i) => podium[i]);
  const rankColor = ['#ffd23d', '#c8d2e0', '#d08a4a'];
  $('match-end').innerHTML = `<div class="end-wrap"><div class="end-kicker">Match over</div>
    <div class="end-title ${won ? 'win' : 'lose'}">${won ? 'VICTORY' : 'DEFEAT'}</div>
    <div class="end-sub">${esc(winnerName)} wins the match${teams ? ` · ${m.teamRoundWins.red} – ${m.teamRoundWins.blue}` : ''}</div>
    ${!teams ? `<div class="podium">${order.map((i) => { const r = podium[i]; return `<div class="pod p${i + 1}" style="--c:${rankColor[i]}"><div class="rank">#${i + 1}</div><b>${esc(r.name)}</b><small>${r.rw} rounds · ${r.ts} pts</small></div>`; }).join('')}</div>` : ''}
    <div class="awards">${m.awards.map((a) => `<div class="award"><b>${a.label}</b><span>${esc(a.name)}</span><small>${a.desc} (${a.value})</small></div>`).join('')}</div>
    <div class="end-table">${table(m.rows.map((r) => ({ ...r, s: r.ts, k: r.tk, d: r.td })), teams)}</div>
    <div class="end-foot">Returning to lobby…</div></div>`;
  overlay('match-end', true);
  announcer.event(won ? 'victory' : 'defeat');
  // career stats (local storage)
  if (myRow) {
    const s = store.stats;
    s.matches++; if (won) s.wins++;
    s.kills += myRow.tk; s.deaths += myRow.td; s.assists += myRow.a; s.headshots += myRow.hs; s.score += myRow.ts;
    s.bestStreak = Math.max(s.bestStreak, game.bestStreak || 0);
    save(); renderCareer();
  }
  game.input.unlock();
});
socket.on('match:over', () => {
  inMatch = false;
  overlay('match-end', false); overlay('round-end', false); overlay('pause', false);
  $('click-to-play').classList.remove('on');
  game.endMatch();
  show('lobby');
  renderVoice();
});
socket.on('kill', (k) => {
  if (!game) return;
  if (k.k === me.id && k.v !== me.id) { game.curStreak = (game.curStreak || 0) + 1; game.bestStreak = Math.max(game.bestStreak || 0, game.curStreak); }
  if (k.v === me.id) game.curStreak = 0;
});

// pointer lock / pause
function onLockChange(locked) {
  if (!inMatch) return;
  $('click-to-play').classList.remove('on');
  const endScreens = $('round-end').classList.contains('active') || $('match-end').classList.contains('active');
  if (!locked && !game.hud.chatOpen && !endScreens) { renderPauseChars(); renderPauseVoice(); overlay('pause', true); }
  if (locked) overlay('pause', false);
}
function renderPauseChars() {
  $('pause-chars').innerHTML = CHARACTER_IDS.map((id) => `<button class="btn ghost ${store.character === id ? 'sel' : ''}" data-id="${id}" style="--c:${hex(CHARACTERS[id].color)}">${CHARACTERS[id].name}</button>`).join('');
  $('pause-chars').querySelectorAll('button').forEach((b) => (b.onclick = () => { pickChar(b.dataset.id); renderPauseChars(); toast(`${CHARACTERS[b.dataset.id].name} selected - applies on your next respawn`); }));
}
$('btn-resume').onclick = () => { overlay('pause', false); deploy(); };
$('btn-pause-settings').onclick = () => openSettings();
$('btn-quit').onclick = () => {
  overlay('pause', false);
  voice.leaveRoom();
  socket.emit('room:leave', {}, () => {});
  inMatch = false;
  game.endMatch();
  history.replaceState(null, '', location.pathname);
  show('menu');
};
// Chat closes pointer-lock-free typing; re-lock afterwards
$('chat-input').addEventListener('blur', () => { if (inMatch && game.hud.chatOpen) game.hud.closeChat(); });

// Guard against accidentally closing the tab mid-match
addEventListener('beforeunload', (e) => { if (inMatch) { e.preventDefault(); e.returnValue = ''; } });

// ---------------- ping ----------------
setInterval(() => {
  const t0 = performance.now();
  socket.emit('pi', { ping: game?.ping ?? 0 }, () => { const p = Math.round(performance.now() - t0); if (game) game.ping = p; });
}, 2000);

socket.on('connect', () => { $('menu-status').textContent = ''; });
socket.on('connect_error', () => { $('menu-status').textContent = 'Cannot reach the game server - retrying…'; });
socket.on('disconnect', () => {
  toast('Disconnected from server');
  if (inMatch) { inMatch = false; game.endMatch(); }
  show('menu');
  $('menu-status').textContent = 'Connection lost — reconnecting…';
});

// ---------------- boot ----------------
function boot() {
  game = new Game($('scene'), socket);
  if (location.hostname === 'localhost') {
    // dev/testing conveniences (only on localhost)
    window.__game = game;
    window.__voice = voice;
    window.dev = (cmd) => socket.emit('chat', { text: '/dev ' + cmd });
    window.devStart = async (bots = 5) => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      if (!inMatch) {
        if (screen !== 'lobby') { $('btn-create').click(); await wait(300); $('btn-create-go').click(); await wait(800); }
        socket.emit('settings', { botCount: bots, fillBots: bots > 0 }); await wait(300);
        if (!lobby.players.find((p) => p.id === me.id)?.ready) $('btn-ready').click();
        for (let i = 0; i < 80 && !inMatch; i++) await wait(100);
        await wait(300);
      }
      game.input.locked = true;
      $('click-to-play').classList.remove('on');
      ['freeze 1', 'live', 'hp 9999', 'time 900'].forEach(window.dev);
      await wait(400);
      return game.mode;
    };
  }
  game.input.onLockChange = onLockChange;
  game.voiceTalking = (id) => !!voice.talking[id] && !voice.muted.has(id);
  voiceKeyLabels();
  game.input.onLockError = (e) => toast(e?.name === 'SecurityError' || e?.name === 'WrongDocumentError' ? 'Mouse lock is blocked here - open the game in a regular browser tab' : 'Click again to capture the mouse');
  buildCharGrid();
  preview.set(store.character, myCos());
  let last = performance.now();
  const loop = () => { const t = performance.now(); preview.render((t - last) / 1000); voice.update(); last = t; requestAnimationFrame(loop); };
  loop();
  setTimeout(() => $('loading').classList.add('done'), 300);
  if (NO_SERVER) $('menu-status').textContent = 'Game server is not configured for this deployment (RIFT_SERVER_URL).';
  if (matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches) {
    $('menu-status').innerHTML = '<span class="touch-warn">Rift Arena needs a keyboard and mouse. Open it on a desktop browser to play.</span>';
  }
  const code = new URLSearchParams(location.search).get('room');
  if (code) {
    const tryJoin = () => socket.emit('room:join', { ...profile(), code }, (r) => { if (r.error) { toast(r.error); history.replaceState(null, '', location.pathname); } else joined(r); });
    if (socket.connected) tryJoin(); else socket.once('connect', tryJoin);
  }
  // Escape closes overlays in menu
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !inMatch) document.querySelectorAll('.overlay.active').forEach((o) => o.classList.remove('active'));
  });
}
try { boot(); } catch (e) {
  console.error(e);
  $('loading').innerHTML = `<span style="color:#ff4757">Failed to start: ${esc(e.message)}. WebGL is required.</span>`;
}
