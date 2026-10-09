// localStorage-backed profile, settings and career stats.
const KEY = 'riftarena:v1';
const defaults = {
  name: '',
  character: 'vanguard',
  cosmetics: {}, // per operative: { hat, face, back, buddy }
  settings: { sens: 1, adsSens: 0.8, fov: 90, volume: 0.7, quality: 'high', invert: false, voice: true, showFps: true, toggleAds: false, toggleCrouch: false, fullscreen: true, voiceGender: 'female', autoRun: true, crosshair: 'classic',
    // voice chat: vcMic is null until the player answers the one-time prompt (true = allowed, false = declined/off)
    vcOn: true, vcMic: null, vcVol: 1, vcTeamKey: 'KeyU', vcProxKey: 'KeyV' },
  stats: { matches: 0, wins: 0, kills: 0, deaths: 0, assists: 0, headshots: 0, bestStreak: 0, score: 0 },
};

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...defaults, ...raw, cosmetics: { ...(raw.cosmetics || {}) }, settings: { ...defaults.settings, ...(raw.settings || {}) }, stats: { ...defaults.stats, ...(raw.stats || {}) } };
  } catch { return structuredClone(defaults); }
}

export const store = load();
// one-time migrations for settings saved by older versions
store.migrated ??= {};
if (!store.migrated.fps) { store.settings.showFps = true; store.migrated.fps = true; }
if (!store.name) store.name = 'Operative' + Math.floor(1000 + Math.random() * 9000);

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage unavailable */ }
}
