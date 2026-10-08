// Procedural models: operatives (with signature gear + cosmetics), weapons, pickups.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CHARACTERS, WEAPONS, PICKUPS } from '/shared/constants.js';
import { sanitizeCosmetics } from '/shared/cosmetics.js';

// ---------------- geometry cache ----------------
const geoCache = new Map();
function cached(key, make) {
  let g = geoCache.get(key);
  if (!g) { g = make(); g.userData.cached = true; geoCache.set(key, g); }
  return g;
}
const boxGeo = (w, h, d) => cached(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const rbox = (w, h, d, r = 0.025) => cached(`rb${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * 0.98));
const cylGeo = (rt, rb, h, seg = 12) => cached(`c${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
const capGeo = (r, len) => cached(`cap${r},${len}`, () => new THREE.CapsuleGeometry(r, len, 4, 10));
const sphGeo = (r, w = 16, h = 12) => cached(`s${r},${w},${h}`, () => new THREE.SphereGeometry(r, w, h));
const torGeo = (r, t, rs = 8, ts = 24, arc = Math.PI * 2) => cached(`t${r},${t},${rs},${ts},${arc}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc));
const coneGeo = (r, h, seg = 12) => cached(`co${r},${h},${seg}`, () => new THREE.ConeGeometry(r, h, seg));

function mesh(geo, mat, x = 0, y = 0, z = 0, parent = null, rot = null, scale = null) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  m.castShadow = true;
  if (parent) parent.add(m);
  return m;
}
const std = (o) => new THREE.MeshStandardMaterial(o);

// ---------------- operatives ----------------
function emblem(ch, mats, parent) {
  const g = new THREE.Group();
  g.position.set(0, 0.45, -0.185);
  parent.add(g);
  switch (ch.ability.id) {
    case 'fortify': mesh(cylGeo(0.06, 0.06, 0.02, 6), mats.glow, 0, 0, 0, g, [Math.PI / 2, 0, 0]); break;
    case 'cloak': mesh(boxGeo(0.07, 0.07, 0.02), mats.glow, 0, 0, 0, g, [0, 0, Math.PI / 4]); break;
    case 'blink': mesh(boxGeo(0.03, 0.1, 0.02), mats.glow, -0.01, 0.02, 0, g, [0, 0, -0.5]); mesh(boxGeo(0.03, 0.1, 0.02), mats.glow, 0.012, -0.03, 0, g, [0, 0, -0.5]); break;
    case 'leap': mesh(coneGeo(0.045, 0.11, 6), mats.glow, 0, 0, 0, g); break;
    case 'heal': mesh(boxGeo(0.035, 0.11, 0.02), mats.glow, 0, 0, 0, g); mesh(boxGeo(0.11, 0.035, 0.02), mats.glow, 0, 0, 0, g); break;
    default: mesh(torGeo(0.045, 0.012, 6, 16), mats.glow, 0, 0, 0, g); break;
  }
}

// Each operative's back-mounted signature gear makes its silhouette readable at a glance.
function signatureGear(ch, mats, torso, head, model) {
  const back = new THREE.Group();
  back.position.set(0, 0.42, 0.2);
  torso.add(back);
  switch (ch.id) {
    case 'vanguard':
      mesh(rbox(0.4, 0.42, 0.17, 0.05), mats.dark, 0, 0, 0.02, back);
      mesh(rbox(0.32, 0.3, 0.04, 0.02), mats.main, 0, 0, 0.12, back);
      for (const s of [-1, 1]) { mesh(cylGeo(0.035, 0.045, 0.16, 10), mats.metal, s * 0.12, 0.26, 0.02, back); mesh(cylGeo(0.03, 0.03, 0.01, 10), mats.glow, s * 0.12, 0.345, 0.02, back); }
      mesh(rbox(0.05, 0.1, 0.3, 0.02), mats.accent, 0, 0.2, 0.0, head); // crest
      break;
    case 'phantom': {
      mesh(rbox(0.24, 0.32, 0.1, 0.04), mats.dark, 0, 0, 0, back);
      mesh(boxGeo(0.02, 0.24, 0.02), mats.glow, 0, 0, 0.055, back);
      // flowing scarf tails
      const scarf = new THREE.Group(); scarf.position.set(0, 0.2, 0.1); back.add(scarf);
      for (const s of [-1, 1]) {
        const tail = mesh(rbox(0.07, 0.42, 0.015, 0.006), mats.main, s * 0.05, -0.2, 0, scarf);
        tail.userData.phase = s;
      }
      model.anims.push((t, st) => { scarf.rotation.x = 0.25 + Math.min(0.9, (st.speed || 0) * 0.08) + Math.sin(t * 5) * 0.06; });
      mesh(torGeo(0.13, 0.04, 8, 20), mats.main, 0, -0.03, 0, head, [Math.PI / 2, 0, 0]); // hood ring
      break;
    }
    case 'volt':
      mesh(rbox(0.26, 0.3, 0.12, 0.04), mats.dark, 0, -0.02, 0, back);
      for (const s of [-1, 1]) {
        mesh(cylGeo(0.022, 0.03, 0.42, 8), mats.metal, s * 0.09, 0.26, 0.02, back);
        for (let k = 0; k < 3; k++) mesh(torGeo(0.045, 0.012, 6, 14), mats.glow, s * 0.09, 0.14 + k * 0.1, 0.02, back, [Math.PI / 2, 0, 0]);
        mesh(sphGeo(0.04, 10, 8), mats.glow, s * 0.09, 0.49, 0.02, back);
      }
      for (const s of [-1, 1]) mesh(coneGeo(0.025, 0.12, 6), mats.glow, s * 0.08, 0.24, -0.02, head, [0, 0, -s * 0.5]);
      break;
    case 'blaze':
      for (const s of [-1, 1]) {
        mesh(capGeo(0.075, 0.22), mats.main, s * 0.1, 0.02, 0.03, back);
        mesh(cylGeo(0.05, 0.07, 0.1, 10), mats.metal, s * 0.1, -0.22, 0.03, back);
        const flame = mesh(coneGeo(0.05, 0.16, 8), mats.glow, s * 0.1, -0.33, 0.03, back, [Math.PI, 0, 0]);
        model.anims.push((t) => { flame.scale.y = 0.7 + Math.sin(t * 30 + s) * 0.25; });
      }
      mesh(rbox(0.12, 0.2, 0.06, 0.02), mats.dark, 0, 0.02, -0.02, back);
      mesh(rbox(0.04, 0.09, 0.22, 0.015), mats.accent, 0, 0.21, 0.02, head); // small fin
      break;
    case 'pulse': {
      mesh(rbox(0.28, 0.34, 0.1, 0.04), mats.dark, 0, 0, -0.01, back);
      const tank = mesh(capGeo(0.08, 0.2), std({ color: 0x3dff8b, emissive: 0x22e08a, emissiveIntensity: 1.2, transparent: true, opacity: 0.75, roughness: 0.1 }), 0, 0.02, 0.09, back);
      tank.castShadow = false;
      mesh(boxGeo(0.03, 0.1, 0.02), mats.glow, 0, 0.2, 0.06, back); mesh(boxGeo(0.1, 0.03, 0.02), mats.glow, 0, 0.2, 0.06, back);
      mesh(boxGeo(0.03, 0.08, 0.02), mats.glow, 0, 0.16, -0.06, head); mesh(boxGeo(0.08, 0.03, 0.02), mats.glow, 0, 0.16, -0.06, head);
      break;
    }
    case 'echo': {
      mesh(rbox(0.26, 0.3, 0.1, 0.04), mats.dark, 0, 0, 0, back);
      const dish = new THREE.Group(); dish.position.set(-0.22, 0.24, -0.02); back.add(dish);
      mesh(cylGeo(0.012, 0.012, 0.2, 6), mats.metal, 0, 0.1, 0, dish);
      const plate = mesh(cylGeo(0.11, 0.03, 0.04, 16), mats.accent, 0, 0.22, 0, dish, [0.6, 0, 0]);
      mesh(sphGeo(0.022, 8, 6), mats.glow, 0, 0.25, -0.03, dish);
      model.anims.push((t) => { dish.rotation.y = t * 1.5; });
      mesh(cylGeo(0.01, 0.01, 0.22, 5), mats.glow, 0.16, 0.18, 0.02, head);
      void plate;
      break;
    }
  }
  return back;
}

function visor(ch, mats, head, overrideVisor) {
  switch (ch.id) {
    case 'echo': // cyclops lens
      mesh(cylGeo(0.075, 0.075, 0.04, 20), mats.metal, 0, 0.05, -0.15, head, [Math.PI / 2, 0, 0]);
      mesh(cylGeo(0.058, 0.058, 0.045, 20), mats.visor, 0, 0.05, -0.155, head, [Math.PI / 2, 0, 0]);
      break;
    case 'phantom': // narrow T-slit
      mesh(rbox(0.26, 0.035, 0.05, 0.012), mats.visor, 0, 0.07, -0.15, head);
      mesh(rbox(0.035, 0.11, 0.05, 0.012), mats.visor, 0, 0.02, -0.155, head);
      break;
    case 'vanguard': // armored wide band
      mesh(rbox(0.29, 0.09, 0.07, 0.025), mats.visor, 0, 0.05, -0.14, head);
      mesh(rbox(0.31, 0.03, 0.08, 0.012), mats.accent, 0, 0.1, -0.14, head);
      break;
    default:
      mesh(rbox(0.26, 0.08, 0.06, 0.03), mats.visor, 0, 0.05, -0.145, head);
  }
  void overrideVisor;
}

export function buildCharacter(charId, opts = {}) {
  const ch = CHARACTERS[charId] || CHARACTERS.vanguard;
  const heavy = ch.build === 'heavy', slim = ch.build === 'slim';
  const W = heavy ? 1.16 : slim ? 0.9 : 1;
  const visorCol = opts.visor ?? ch.visor;
  const mats = {
    main: std({ color: ch.color, roughness: 0.42, metalness: 0.3 }),
    dark: std({ color: 0x1a1f2c, roughness: 0.72, metalness: 0.25 }),
    suit: std({ color: new THREE.Color(ch.color).multiplyScalar(0.32), roughness: 0.65, metalness: 0.2 }),
    accent: std({ color: ch.accent, roughness: 0.38, metalness: 0.2 }),
    metal: std({ color: 0x9aa3b8, roughness: 0.3, metalness: 0.85 }),
    visor: std({ color: visorCol, emissive: visorCol, emissiveIntensity: 2.6, roughness: 0.15 }),
    glow: std({ color: ch.color, emissive: ch.color, emissiveIntensity: 2.4 }),
  };
  const model = { mats, anims: [], phase: Math.random() * 6, charId, weaponId: null, weapon: null };
  const root = new THREE.Group();
  const hips = new THREE.Group(); hips.position.y = 0.95; root.add(hips);
  mesh(rbox(0.34 * W, 0.16, 0.22, 0.05), mats.suit, 0, 0, 0, hips);
  mesh(rbox(0.38 * W, 0.06, 0.25, 0.02), mats.metal, 0, 0.06, 0, hips);
  mesh(rbox(0.08, 0.055, 0.03, 0.01), mats.glow, 0, 0.06, -0.13, hips);
  for (const s of [-1, 1]) mesh(rbox(0.08, 0.1, 0.09, 0.02), mats.dark, s * 0.2 * W, -0.01, 0.0, hips);
  const torso = new THREE.Group(); hips.add(torso);
  mesh(rbox(0.3 * W, 0.24, 0.2, 0.05), mats.suit, 0, 0.16, 0, torso);
  for (let k = 0; k < 3; k++) mesh(rbox(0.31 * W, 0.025, 0.21, 0.01), mats.dark, 0, 0.08 + k * 0.07, 0, torso);
  mesh(rbox(0.47 * W, 0.33, 0.29, 0.07), mats.main, 0, 0.43, 0, torso);
  mesh(rbox(0.32 * W, 0.2, 0.05, 0.02), mats.accent, 0, 0.45, -0.145, torso);
  emblem(ch, mats, torso);
  mesh(cylGeo(0.1, 0.12, 0.06, 14), mats.dark, 0, 0.61, 0, torso);
  // shoulders
  for (const s of [-1, 1]) {
    const p = mesh(sphGeo(heavy ? 0.15 : 0.115, 14, 10), mats.accent, s * 0.29 * W, 0.57, 0, torso, [0, 0, s * -0.35], [1, heavy ? 0.8 : 0.75, 1.05]);
    if (heavy) mesh(rbox(0.2, 0.05, 0.28, 0.02), mats.main, s * 0.33, 0.66, 0, torso);
    void p;
  }
  // head
  const head = new THREE.Group(); head.position.y = 0.66; torso.add(head);
  mesh(cylGeo(0.06, 0.07, 0.1, 10), mats.dark, 0, -0.04, 0, head);
  mesh(sphGeo(0.165, 18, 14), mats.main, 0, 0.07, 0, head, null, [1, 1.06, 1.08]);
  mesh(rbox(0.22, 0.12, 0.1, 0.035), mats.dark, 0, -0.02, -0.1, head);
  for (const s of [-1, 1]) mesh(cylGeo(0.05, 0.05, 0.05, 12), mats.metal, s * 0.165, 0.05, 0, head, [0, 0, Math.PI / 2]);
  visor(ch, mats, head);
  signatureGear(ch, mats, torso, head, model);
  // arms
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(0.3 * W * s, 0.53, 0); torso.add(sh);
    mesh(capGeo(0.065 * W, 0.18), mats.main, 0, -0.15, 0, sh);
    mesh(sphGeo(0.06, 10, 8), mats.metal, 0, -0.3, 0, sh);
    const fore = new THREE.Group(); fore.position.y = -0.3; sh.add(fore);
    mesh(capGeo(0.058 * W, 0.18), mats.suit, 0, -0.13, 0, fore);
    mesh(rbox(0.13 * W, 0.13, 0.14, 0.03), mats.main, 0, -0.15, 0, fore);
    mesh(rbox(0.1, 0.1, 0.11, 0.035), mats.dark, 0, -0.28, 0, fore);
    arms.push({ sh, fore, s });
  }
  // legs
  const legs = [];
  for (const s of [-1, 1]) {
    const th = new THREE.Group(); th.position.set(0.11 * W * s, -0.05, 0); hips.add(th);
    mesh(capGeo(0.08 * W, 0.24), mats.main, 0, -0.21, 0, th);
    mesh(rbox(0.12, 0.11, 0.06, 0.025), mats.accent, 0, -0.42, -0.07, th);
    const shin = new THREE.Group(); shin.position.y = -0.44; th.add(shin);
    mesh(capGeo(0.066 * W, 0.24), mats.suit, 0, -0.19, 0, shin);
    mesh(rbox(0.12 * W, 0.2, 0.05, 0.02), mats.main, 0, -0.16, -0.07, shin);
    mesh(rbox(0.15 * W, 0.1, 0.27, 0.04), mats.dark, 0, -0.405, -0.05, shin);
    mesh(rbox(0.155 * W, 0.03, 0.28, 0.01), mats.metal, 0, -0.46, -0.05, shin);
    legs.push({ th, shin, s });
  }
  const mount = new THREE.Group(); mount.position.set(0.12, 0.38, -0.32); torso.add(mount);
  // cosmetic anchors
  const hatAnchor = new THREE.Group(); hatAnchor.position.set(0, 0.235, 0); head.add(hatAnchor);
  const faceAnchor = new THREE.Group(); faceAnchor.position.set(0, 0.03, -0.18); head.add(faceAnchor);
  const backAnchor = new THREE.Group(); backAnchor.position.set(0, 0.42, 0.34); torso.add(backAnchor);
  const buddyAnchor = new THREE.Group(); buddyAnchor.position.set(0.62, 1.9, 0.25); root.add(buddyAnchor);
  Object.assign(model, { root, hips, torso, head, arms, legs, mount, tint: ch.color, anchors: { hat: hatAnchor, face: faceAnchor, back: backAnchor, buddy: buddyAnchor } });
  applyCosmetics(model, ch, opts.cosmetics);
  setHeldWeapon(model, 'rifle');
  return model;
}

export function setHeldWeapon(model, id) {
  const skin = model.cosmetics?.melee || 'knife';
  const key = id === 'knife' ? id + ':' + skin : id;
  if (model.weaponId === key) return;
  if (model.weapon) { model.mount.remove(model.weapon); disposeObject(model.weapon); }
  model.weapon = buildWeapon(id, false, { skin, tint: model.tint });
  model.weapon.scale.setScalar(0.85);
  if (id === 'knife') model.weapon.rotation.x = 0.55; // melee held tip-up
  model.mount.add(model.weapon);
  model.weaponId = key;
}

// ---------------- cosmetics ----------------
// All items use the wearer's palette (main / accent / glow) so character colours stay recognisable.
function applyCosmetics(model, ch, cos) {
  const c = sanitizeCosmetics(cos);
  model.cosmetics = c;
  const P = {
    main: model.mats.main, accent: model.mats.accent, dark: model.mats.dark, glow: model.mats.glow, metal: model.mats.metal,
    white: std({ color: 0xf4f6fb, roughness: 0.6 }), black: std({ color: 0x0b0d12, roughness: 0.3, metalness: 0.4 }),
    color: ch.color, accentColor: ch.accent,
  };
  model.cosMats = [P.white, P.black];
  for (const slot of ['hat', 'face', 'back', 'buddy']) {
    if (c[slot] === 'none') continue;
    const g = buildCosmetic(slot, c[slot], P, model);
    if (g) model.anchors[slot].add(g);
  }
}

function buildCosmetic(slot, id, P, model) {
  const g = new THREE.Group();
  const A = (fn) => model.anims.push(fn);
  if (slot === 'hat') {
    switch (id) {
      case 'party': {
        const cone = new THREE.Group(); cone.rotation.z = 0.15; g.add(cone);
        mesh(coneGeo(0.1, 0.28, 16), P.main, 0, 0.13, 0, cone);
        for (let k = 0; k < 3; k++) mesh(torGeo(0.075 - k * 0.022, 0.012, 6, 18), P.accent, 0, 0.04 + k * 0.07, 0, cone, [Math.PI / 2, 0, 0]);
        mesh(sphGeo(0.035, 10, 8), P.glow, 0, 0.28, 0, cone);
        break;
      }
      case 'propeller': {
        mesh(sphGeo(0.16, 16, 8, ), P.main, 0, -0.06, 0, g, null, [1, 0.55, 1]);
        mesh(cylGeo(0.012, 0.012, 0.08, 6), P.metal, 0, 0.05, 0, g);
        const prop = new THREE.Group(); prop.position.y = 0.09; g.add(prop);
        mesh(rbox(0.32, 0.012, 0.05, 0.005), P.accent, 0, 0, 0, prop);
        mesh(sphGeo(0.02, 8, 6), P.glow, 0, 0.01, 0, prop);
        A((t) => { prop.rotation.y = t * 18; });
        break;
      }
      case 'viking':
        mesh(sphGeo(0.17, 16, 10), P.metal, 0, -0.06, 0, g, null, [1, 0.62, 1.05]);
        mesh(torGeo(0.165, 0.025, 8, 24), P.main, 0, -0.07, 0, g, [Math.PI / 2, 0, 0]);
        for (const s of [-1, 1]) {
          const horn = mesh(coneGeo(0.04, 0.2, 10), P.white, s * 0.18, 0.04, 0, g, [0, 0, -s * 0.9]);
          void horn;
        }
        break;
      case 'tophat':
        mesh(cylGeo(0.18, 0.18, 0.02, 20), P.black, 0, -0.02, 0, g);
        mesh(cylGeo(0.11, 0.12, 0.24, 20), P.black, 0, 0.11, 0, g);
        mesh(cylGeo(0.121, 0.121, 0.04, 20), P.main, 0, 0.02, 0, g);
        g.rotation.z = -0.12;
        break;
      case 'cone':
        mesh(rbox(0.26, 0.03, 0.26, 0.01), P.main, 0, -0.02, 0, g);
        mesh(coneGeo(0.11, 0.36, 16), P.main, 0, 0.17, 0, g);
        mesh(cylGeo(0.075, 0.09, 0.06, 16), P.white, 0, 0.12, 0, g);
        mesh(cylGeo(0.035, 0.05, 0.05, 16), P.white, 0, 0.24, 0, g);
        g.rotation.z = 0.2;
        break;
      case 'crown':
        mesh(cylGeo(0.1, 0.1, 0.06, 6, true), P.accent, 0, 0.02, 0, g);
        for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; mesh(coneGeo(0.025, 0.07, 4), P.accent, Math.cos(a) * 0.09, 0.08, Math.sin(a) * 0.09, g); mesh(sphGeo(0.015, 6, 4), P.glow, Math.cos(a) * 0.1, 0.02, Math.sin(a) * 0.1, g); }
        g.rotation.z = 0.25; g.position.x = 0.03;
        break;
      case 'bunny':
        for (const s of [-1, 1]) {
          const ear = new THREE.Group(); ear.position.set(s * 0.07, 0, 0); ear.rotation.z = -s * 0.2; g.add(ear);
          mesh(capGeo(0.035, 0.24), P.main, 0, 0.15, 0, ear);
          mesh(capGeo(0.018, 0.2, ), P.accent, 0, 0.15, -0.025, ear);
          A((t, st) => { ear.rotation.x = -0.1 - Math.min(0.6, (st.speed || 0) * 0.06) + Math.sin(t * 6 + s) * 0.05; });
        }
        break;
      case 'halo': {
        const ring = mesh(torGeo(0.12, 0.018, 8, 28), P.glow, 0, 0.12, 0, g, [Math.PI / 2, 0, 0]);
        A((t) => { ring.position.y = 0.12 + Math.sin(t * 2.5) * 0.02; });
        break;
      }
      case 'chef':
        mesh(cylGeo(0.13, 0.13, 0.12, 18), P.white, 0, 0.0, 0, g);
        mesh(sphGeo(0.16, 14, 10), P.white, 0, 0.13, 0, g, null, [1, 0.6, 1]);
        mesh(cylGeo(0.132, 0.132, 0.035, 18), P.main, 0, -0.04, 0, g);
        break;
      case 'duck': {
        const d = new THREE.Group(); d.position.y = 0.02; g.add(d);
        mesh(sphGeo(0.1, 14, 10), P.accent, 0, 0.05, 0, d, null, [1, 0.8, 1.25]);
        mesh(sphGeo(0.065, 12, 10), P.accent, 0, 0.15, -0.07, d);
        mesh(coneGeo(0.03, 0.07, 8), P.main, 0, 0.14, -0.15, d, [-Math.PI / 2, 0, 0]);
        for (const s of [-1, 1]) mesh(sphGeo(0.013, 6, 4), P.black, s * 0.03, 0.17, -0.12, d);
        A((t) => { d.rotation.z = Math.sin(t * 3) * 0.12; });
        break;
      }
      case 'antenna':
        for (const s of [-1, 1]) {
          const stalk = new THREE.Group(); stalk.position.x = s * 0.07; g.add(stalk);
          mesh(cylGeo(0.008, 0.008, 0.22, 5), P.dark, 0, 0.11, 0, stalk);
          mesh(sphGeo(0.04, 10, 8), P.glow, 0, 0.23, 0, stalk);
          A((t, st) => { stalk.rotation.z = -s * 0.25 + Math.sin(t * 9 + s * 2) * (0.12 + Math.min(0.25, (st.speed || 0) * 0.03)); });
        }
        break;
      default: return null;
    }
  } else if (slot === 'face') {
    switch (id) {
      case 'mustache':
        for (const s of [-1, 1]) {
          mesh(capGeo(0.022, 0.08), P.black, s * 0.05, -0.06, 0, g, [0, 0, s * 1.2]);
          mesh(torGeo(0.025, 0.012, 6, 10, Math.PI), P.black, s * 0.1, -0.035, 0, g, [0, 0, s > 0 ? 0 : Math.PI]);
        }
        break;
      case 'shades':
        mesh(rbox(0.3, 0.03, 0.02, 0.005), P.black, 0, 0.04, 0, g);
        for (const s of [-1, 1]) {
          mesh(rbox(0.1, 0.06, 0.02, 0.004), P.black, s * 0.07, 0.02, -0.005, g);
          mesh(boxGeo(0.02, 0.02, 0.01), P.white, s * 0.07 - 0.025, 0.035, -0.017, g);
        }
        break;
      case 'clown': {
        const nose = mesh(sphGeo(0.05, 14, 10), P.glow, 0, -0.02, -0.03, g);
        A((t) => { const s = 1 + Math.max(0, Math.sin(t * 4)) * 0.15; nose.scale.setScalar(s); });
        break;
      }
      case 'googly':
        for (const s of [-1, 1]) {
          mesh(cylGeo(0.05, 0.05, 0.02, 18), P.white, s * 0.07, 0.04, -0.01, g, [Math.PI / 2, 0, 0]);
          const pupil = mesh(cylGeo(0.022, 0.022, 0.012, 12), P.black, s * 0.07, 0.03, -0.022, g, [Math.PI / 2, 0, 0]);
          A((t, st) => { pupil.position.x = s * 0.07 + Math.sin(t * 7 + s * 3) * 0.02; pupil.position.y = 0.03 + Math.cos(t * 5.3 + s) * 0.015 - Math.min(0.015, (st.speed || 0) * 0.002); });
        }
        break;
      case 'monocle':
        mesh(torGeo(0.045, 0.008, 6, 20), P.accent, 0.07, 0.04, -0.01, g);
        mesh(cylGeo(0.004, 0.004, 0.16, 4), P.accent, 0.11, -0.04, 0.0, g, [0, 0, 0.3]);
        break;
      case 'beard': {
        const b = mesh(coneGeo(0.12, 0.3, 12), P.white, 0, -0.17, 0.02, g, [Math.PI, 0, 0]);
        A((t, st) => { b.rotation.x = Math.PI + Math.min(0.5, (st.speed || 0) * 0.05) + Math.sin(t * 3) * 0.04; });
        break;
      }
      case 'snorkel':
        mesh(rbox(0.26, 0.1, 0.05, 0.03), P.glow, 0, 0.04, -0.005, g);
        mesh(cylGeo(0.02, 0.02, 0.3, 8), P.main, 0.14, 0.16, 0.05, g);
        mesh(torGeo(0.04, 0.02, 6, 10, Math.PI), P.main, 0.1, 0.02, 0.05, g, [0, Math.PI / 2, Math.PI]);
        break;
      default: return null;
    }
  } else if (slot === 'back') {
    switch (id) {
      case 'cape': {
        const pivot = new THREE.Group(); pivot.position.set(0, 0.16, -0.06); g.add(pivot);
        mesh(rbox(0.46, 0.85, 0.02, 0.01), P.main, 0, -0.43, 0, pivot);
        mesh(rbox(0.48, 0.05, 0.025, 0.01), P.accent, 0, -0.84, 0, pivot);
        A((t, st) => { pivot.rotation.x = 0.12 + Math.min(1.0, (st.speed || 0) * 0.1) + Math.sin(t * 4) * 0.05; });
        break;
      }
      case 'wings':
        for (const s of [-1, 1]) {
          const w = new THREE.Group(); w.position.set(s * 0.06, 0.08, 0); g.add(w);
          for (let k = 0; k < 4; k++) mesh(capGeo(0.035, 0.22 - k * 0.04), P.white, s * (0.1 + k * 0.08), 0.1 - k * 0.04, 0, w, [0, 0, -s * (1.1 + k * 0.2)]);
          A((t) => { w.rotation.y = -s * (0.3 + Math.sin(t * 2.4) * 0.2); });
        }
        mesh(sphGeo(0.04, 8, 6), P.glow, 0, 0.06, 0, g);
        break;
      case 'fin':
        mesh(coneGeo(0.12, 0.34, 3), P.main, 0, 0.1, 0.0, g, [0, 0, 0], [0.3, 1, 1.4]);
        break;
      case 'windup': {
        const key = new THREE.Group(); key.position.z = 0.06; g.add(key);
        mesh(cylGeo(0.02, 0.02, 0.14, 8), P.metal, 0, 0, 0, key, [Math.PI / 2, 0, 0]);
        for (const s of [-1, 1]) mesh(torGeo(0.06, 0.018, 8, 16), P.accent, s * 0.07, 0, 0.07, key, [0, Math.PI / 2, 0]);
        A((t) => { key.rotation.z = t * 2.5; });
        break;
      }
      case 'teddy':
        mesh(sphGeo(0.12, 14, 10), P.accent, 0, -0.02, 0.04, g);
        mesh(sphGeo(0.085, 12, 10), P.accent, 0, 0.15, 0.06, g);
        for (const s of [-1, 1]) { mesh(sphGeo(0.035, 8, 6), P.main, s * 0.07, 0.22, 0.06, g); mesh(sphGeo(0.04, 8, 6), P.accent, s * 0.11, -0.02, 0.1, g); mesh(sphGeo(0.012, 6, 4), P.black, s * 0.03, 0.17, 0.13, g); }
        mesh(sphGeo(0.03, 8, 6), P.main, 0, 0.13, 0.14, g);
        break;
      case 'rocket': {
        const r = new THREE.Group(); r.rotation.z = 0.3; g.add(r);
        mesh(capGeo(0.07, 0.24), P.white, 0, 0.05, 0.05, r);
        mesh(coneGeo(0.07, 0.12, 12), P.main, 0, 0.28, 0.05, r);
        for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; mesh(boxGeo(0.015, 0.1, 0.07), P.main, Math.cos(a) * 0.07, -0.12, 0.05 + Math.sin(a) * 0.07, r, [0, -a, 0]); }
        const flame = mesh(coneGeo(0.05, 0.14, 8), P.glow, 0, -0.22, 0.05, r, [Math.PI, 0, 0]);
        A((t) => { flame.scale.y = 0.6 + Math.sin(t * 40) * 0.3; });
        break;
      }
      case 'flag': {
        mesh(cylGeo(0.012, 0.012, 0.9, 6), P.metal, 0.1, 0.35, 0.02, g);
        const flag = new THREE.Group(); flag.position.set(0.1, 0.72, 0.02); g.add(flag);
        mesh(rbox(0.3, 0.2, 0.01, 0.004), P.main, 0.15, 0, 0, flag);
        mesh(rbox(0.12, 0.08, 0.012, 0.004), P.accent, 0.15, 0, 0, flag);
        A((t) => { flag.rotation.y = Math.sin(t * 5) * 0.35; });
        break;
      }
      default: return null;
    }
  } else if (slot === 'buddy') {
    const body = new THREE.Group(); g.add(body);
    A((t) => { body.position.y = Math.sin(t * 2.2) * 0.08; body.rotation.y = Math.sin(t * 0.7) * 0.6; });
    switch (id) {
      case 'drone':
        mesh(rbox(0.16, 0.06, 0.16, 0.02), P.main, 0, 0, 0, body);
        mesh(sphGeo(0.03, 8, 6), P.glow, 0, -0.01, -0.08, body);
        for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          mesh(cylGeo(0.01, 0.01, 0.05, 5), P.dark, x * 0.09, 0.03, z * 0.09, body);
          const rot = mesh(rbox(0.12, 0.006, 0.02, 0.003), P.accent, x * 0.09, 0.06, z * 0.09, body);
          A((t) => { rot.rotation.y = t * 30 * x; });
        }
        break;
      case 'duckling':
        mesh(sphGeo(0.08, 12, 10), P.accent, 0, 0, 0, body, null, [1, 0.85, 1.25]);
        mesh(sphGeo(0.05, 10, 8), P.accent, 0, 0.08, -0.06, body);
        mesh(coneGeo(0.022, 0.05, 6), P.main, 0, 0.075, -0.12, body, [-Math.PI / 2, 0, 0]);
        for (const s of [-1, 1]) mesh(sphGeo(0.01, 6, 4), P.black, s * 0.025, 0.1, -0.1, body);
        mesh(torGeo(0.09, 0.025, 6, 16), P.main, 0, -0.04, 0, body, [Math.PI / 2, 0, 0]);
        break;
      case 'ghost': {
        const gm = std({ color: 0xffffff, emissive: P.color, emissiveIntensity: 0.25, transparent: true, opacity: 0.8 });
        model.cosMats.push(gm);
        mesh(sphGeo(0.09, 14, 10), gm, 0, 0.03, 0, body);
        mesh(cylGeo(0.09, 0.1, 0.1, 14, true), gm, 0, -0.04, 0, body);
        for (const s of [-1, 1]) mesh(sphGeo(0.018, 6, 4), P.glow, s * 0.035, 0.05, -0.08, body);
        mesh(sphGeo(0.015, 6, 4), P.black, 0, 0.0, -0.085, body);
        break;
      }
      case 'cube':
        mesh(rbox(0.16, 0.16, 0.16, 0.02), P.white, 0, 0, 0, body);
        for (const s of [-1, 1]) for (const ax of [0, 1, 2]) { const p = [0, 0, 0]; p[ax] = s * 0.081; const rot = ax === 0 ? [0, Math.PI / 2, 0] : ax === 1 ? [Math.PI / 2, 0, 0] : [0, 0, 0]; mesh(cylGeo(0.035, 0.035, 0.005, 12), P.glow, p[0], p[1], p[2], body, [rot[0] + (ax === 2 ? Math.PI / 2 : 0), rot[1], rot[2]]); }
        A((t) => { body.rotation.x = t * 0.8; });
        break;
      case 'sun': {
        const core = std({ color: 0xffd23d, emissive: 0xffb020, emissiveIntensity: 2.2 });
        model.cosMats.push(core);
        mesh(sphGeo(0.08, 14, 10), core, 0, 0, 0, body);
        for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; mesh(coneGeo(0.02, 0.06, 5), core, Math.cos(a) * 0.11, Math.sin(a) * 0.11, 0, body, [0, 0, a - Math.PI / 2]); }
        for (const s of [-1, 1]) mesh(sphGeo(0.012, 6, 4), P.black, s * 0.03, 0.02, -0.075, body);
        mesh(torGeo(0.025, 0.006, 4, 8, Math.PI), P.black, 0, -0.01, -0.075, body, [0, 0, Math.PI]);
        break;
      }
      case 'bee':
        mesh(sphGeo(0.07, 12, 10), P.accent, 0, 0, 0, body, null, [1, 1, 1.35]);
        for (const z of [-0.03, 0.03]) mesh(torGeo(0.068, 0.012, 6, 16), P.black, 0, 0, z, body);
        for (const s of [-1, 1]) { const wing = mesh(sphGeo(0.05, 8, 6), P.white, s * 0.06, 0.06, 0.02, body, null, [1, 0.25, 0.6]); A((t) => { wing.rotation.z = s * (0.3 + Math.sin(t * 50) * 0.5); }); }
        mesh(coneGeo(0.02, 0.05, 6), P.dark, 0, 0, 0.11, body, [Math.PI / 2, 0, 0]);
        break;
      default: return null;
    }
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = slot !== 'buddy'; });
  return g;
}

/** Animate a character model. st: {speed, crouch, onGround, slide, pitch, dead, deadT, dt, fwdSpeed, sideSpeed} */
export function animateCharacter(m, st) {
  const dt = st.dt;
  m.time = (m.time || 0) + dt;
  for (const fn of m.anims) fn(m.time, st);
  if (st.dead) {
    const k = Math.min(1, st.deadT / 0.55);
    const e = 1 - Math.pow(1 - k, 3);
    m.root.rotation.x = -e * (Math.PI / 2) * 0.96;
    m.hips.position.y = 0.95 - e * 0.55;
    for (const a of m.arms) a.sh.rotation.x = e * 2.6;
    return;
  }
  m.root.rotation.x = 0;
  const sp = st.speed;
  const moving = sp > 0.5 && st.onGround;
  m.phase += dt * (moving ? Math.min(sp, 12) * 1.25 : 0);
  const sw = moving ? Math.min(1, sp / 7) : 0;
  const s = Math.sin(m.phase);
  let hipY = 0.95, thBase = 0, shBase = 0, lean = 0;
  // model faces -z: positive x-rotation swings a limb forward, negative bends it back
  if (st.slide) { hipY = 0.5; thBase = 1.3; shBase = -0.25; lean = 0.5; }
  else if (st.crouch) { hipY = 0.66; thBase = 1.0; shBase = -1.55; lean = -0.2; }
  if (!st.onGround && !st.slide) { thBase = 0.55; shBase = -0.95; }
  m.hips.position.y += (hipY + (moving ? Math.abs(Math.cos(m.phase)) * 0.05 : 0) - m.hips.position.y) * Math.min(1, dt * 14);
  const dirSign = st.fwdSpeed < -0.5 ? -1 : 1;
  for (const l of m.legs) {
    const ph = l.s > 0 ? s : -s;
    l.th.rotation.x = thBase + ph * 0.75 * sw * dirSign * (st.crouch ? 0.5 : 1);
    l.shin.rotation.x = shBase - Math.max(0, -ph) * 1.0 * sw;
    l.th.rotation.z = st.sideSpeed ? -Math.sign(st.sideSpeed) * 0.12 * sw : 0;
  }
  const pitch = st.pitch || 0;
  m.torso.rotation.x = lean * 0.4 + pitch * 0.55;
  m.torso.rotation.y = moving ? Math.sin(m.phase) * 0.06 : 0;
  m.head.rotation.x = pitch * 0.45;
  const aim = 1.35 + pitch * 0.15;
  for (const a of m.arms) {
    a.sh.rotation.x = aim - (st.reloadT > 0 ? Math.sin(st.reloadT * 8) * 0.2 + 0.4 : 0) + (st.meleeT > 0 ? 0.6 * Math.sin(st.meleeT * Math.PI) : 0);
    a.sh.rotation.z = a.s > 0 ? -0.12 : 0.62; // left arm reaches across to the foregrip
    a.sh.rotation.y = 0;
    a.fore.rotation.x = a.s > 0 ? 0.3 : 0.35;
  }
  m.mount.position.z = -0.32 - (st.meleeT > 0 ? Math.sin(st.meleeT * Math.PI) * 0.3 : 0);
  m.mount.rotation.x = st.reloadT > 0 ? 0.5 : 0;
  if (m.weapon && m.weapon.userData.spin) m.weapon.userData.spin.rotation.z += dt * (st.spinning ? 30 : 0);
}

// ---------------- weapons ----------------
const wmats = {};
function wm(key, color, opts = {}) {
  if (!wmats[key]) { wmats[key] = std({ color, roughness: 0.4, metalness: 0.6, ...opts }); wmats[key].userData.shared = true; }
  return wmats[key];
}
// Melee skins. All are built along -z from the grip (origin) and kept 0.42-0.56 long, so every skin reads
// as the same-size tool; damage/reach come from MELEE, never from the model. `tint` is the wielder's colour.
function buildMelee(skin, viewmodel, tint = 0x7df9ff) {
  const g = new THREE.Group();
  const sh = (m) => { m.castShadow = !viewmodel; return m; };
  const M = (key, color, o = {}) => wm('ml_' + key, color, { metalness: 0.1, roughness: 0.7, ...o });
  const wood = M('wood', 0xb07a45), darkWood = M('dwood', 0x6b4426), steel = M('steel', 0xc9d1de, { metalness: 0.9, roughness: 0.22 });
  const iron = M('iron', 0x4a4f58, { metalness: 0.8, roughness: 0.45 }), black = M('black', 0x15171c, { roughness: 0.6 });
  const tape = wm('ml_tape' + tint + (viewmodel ? 'v' : ''), tint, { metalness: 0.1, roughness: 0.55 }); // grip in the operative's colour
  const R = (w, h, d, mat, x, y, z, r = 0.01, rot) => sh(mesh(rbox(w, h, d, r), mat, x, y, z, g, rot));
  const Z = (r1, r2, len, mat, x, y, z, seg = 12) => sh(mesh(cylGeo(r1, r2, len, seg), mat, x, y, z, g, [Math.PI / 2, 0, 0]));
  const S = (r, mat, x, y, z, sc) => sh(mesh(sphGeo(r, 12, 10), mat, x, y, z, g, null, sc));
  const grip = (len = 0.12, r = 0.017) => Z(r, r, len, tape, 0, 0, 0.0);
  switch (skin) {
    case 'bat':
      grip(); Z(0.02, 0.02, 0.012, darkWood, 0, 0, 0.066);
      Z(0.042, 0.019, 0.42, wood, 0, 0, -0.26, 14); S(0.042, wood, 0, 0, -0.47, [1, 1, 0.5]);
      break;
    case 'barbbat': {
      grip(); Z(0.04, 0.019, 0.42, iron, 0, 0, -0.26, 10); S(0.04, iron, 0, 0, -0.47, [1, 1, 0.5]);
      // barbed wire loops + spikes
      for (let k = 0; k < 4; k++) sh(mesh(torGeo(0.04, 0.004, 4, 12), steel, 0, 0, -0.2 - k * 0.07, g, [0, 0, k * 0.7]));
      for (let k = 0; k < 7; k++) { const a = k * 2.4; R(0.008, 0.035, 0.008, steel, Math.cos(a) * 0.04, Math.sin(a) * 0.04, -0.17 - k * 0.045, 0.002, [0, 0, a - Math.PI / 2]); }
      break;
    }
    case 'cricket':
      Z(0.016, 0.016, 0.16, tape, 0, 0, 0.02);
      R(0.085, 0.03, 0.36, wood, 0, 0, -0.24, 0.012); R(0.05, 0.024, 0.34, M('willow', 0xd8b07a), 0, 0.012, -0.24, 0.01);
      break;
    case 'pan':
      grip(0.2, 0.014); Z(0.015, 0.015, 0.02, iron, 0, 0, -0.11);
      sh(mesh(cylGeo(0.13, 0.11, 0.035, 20), black, 0, 0, -0.24, g));
      sh(mesh(cylGeo(0.115, 0.115, 0.006, 20), M('panin', 0x30333a, { metalness: 0.6, roughness: 0.3 }), 0, 0.016, -0.24, g));
      break;
    case 'fish': {
      const scales = M('fish', 0x7fa8a0, { metalness: 0.35, roughness: 0.25 }), belly = M('belly', 0xe6e0c8, { roughness: 0.4 });
      grip(0.06); S(0.06, scales, 0, 0, -0.24, [0.55, 0.85, 3.3]); S(0.045, belly, 0, -0.018, -0.24, [0.5, 0.6, 3]);
      R(0.008, 0.09, 0.07, scales, 0, 0, -0.03, 0.004); // tail (by the grip)
      S(0.012, M('eye', 0xffffff), 0.026, 0.02, -0.41); S(0.006, black, 0.032, 0.022, -0.415);
      R(0.004, 0.05, 0.12, scales, 0, 0.05, -0.22, 0.002); // dorsal fin
      break;
    }
    case 'chicken': {
      const rub = M('rubber', 0xffe14d, { roughness: 0.5 }), red = M('comb', 0xff3d3d, { roughness: 0.5 }), orange = M('beak', 0xff8a1f);
      for (const s of [-1, 1]) Z(0.009, 0.009, 0.08, orange, s * 0.015, 0, 0.02, 6); // legs as the handle
      S(0.055, rub, 0, 0, -0.1, [0.9, 0.9, 1.4]);
      Z(0.022, 0.03, 0.2, rub, 0, 0, -0.27, 10); S(0.04, rub, 0, 0.01, -0.4);
      R(0.008, 0.04, 0.05, red, 0, 0.055, -0.4, 0.004); sh(mesh(coneGeo(0.016, 0.05, 8), orange, 0, 0.005, -0.45, g, [-Math.PI / 2, 0, 0]));
      for (const s of [-1, 1]) S(0.008, black, s * 0.026, 0.025, -0.41);
      break;
    }
    case 'plunger':
      Z(0.014, 0.014, 0.4, M('handle', 0xc58a4a), 0, 0, -0.14);
      sh(mesh(cached('plungerCup', () => new THREE.SphereGeometry(0.08, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2)), M('cup', 0xc4152b, { roughness: 0.45, side: THREE.DoubleSide }), 0, 0, -0.38, g, [Math.PI / 2, 0, 0], [1, 1, 0.75]));
      Z(0.016, 0.016, 0.08, tape, 0, 0, 0.02);
      break;
    case 'baguette': {
      const crust = M('crust', 0xd4974a), crumb = M('crumb', 0xf0d9a8);
      S(0.045, crust, 0, 0, -0.2, [0.85, 0.75, 6]);
      for (let k = 0; k < 4; k++) R(0.03, 0.006, 0.045, crumb, 0, 0.033, -0.07 - k * 0.09, 0.003, [0, 0.5, 0]);
      Z(0.042, 0.042, 0.06, M('paper', 0xe8e2d0), 0, 0, 0.0); // paper sleeve as the grip
      break;
    }
    case 'lollipop': {
      Z(0.011, 0.011, 0.36, M('stick', 0xf4f6fb), 0, 0, -0.13);
      const disc = new THREE.Group(); disc.position.set(0, 0, -0.38); g.add(disc);
      const cols = [0xff4d8d, 0xffffff, tint];
      for (let k = 0; k < 3; k++) sh(mesh(torGeo(0.03 + k * 0.032, 0.017, 8, 20), M('candy' + cols[k], cols[k], { roughness: 0.25 }), 0, 0, 0, disc));
      S(0.02, M('candyc', 0xff4d8d, { roughness: 0.25 }), 0, 0, -0.38);
      disc.rotation.y = Math.PI / 2;
      break;
    }
    case 'hammer': {
      const red = M('toyred', 0xff3d4a, { roughness: 0.45 }), yel = M('toyyel', 0xffd23d, { roughness: 0.45 });
      Z(0.02, 0.02, 0.36, yel, 0, 0, -0.12);
      sh(mesh(cylGeo(0.065, 0.065, 0.2, 16), red, 0, 0, -0.36, g, [0, 0, Math.PI / 2]));
      for (const s of [-1, 1]) sh(mesh(cylGeo(0.07, 0.07, 0.02, 16), yel, s * 0.1, 0, -0.36, g, [0, 0, Math.PI / 2]));
      break;
    }
    default: { // combat knife
      grip(0.11, 0.018);
      for (const z of [-0.06, 0.06]) R(0.044, 0.044, 0.012, black, 0, 0, z, 0.004);
      R(0.09, 0.022, 0.016, iron, 0, 0, -0.07, 0.004); // guard
      R(0.008, 0.05, 0.26, steel, 0, 0.004, -0.2, 0.004); // blade
      sh(mesh(coneGeo(0.025, 0.06, 4), steel, 0, 0.004, -0.355, g, [-Math.PI / 2, Math.PI / 4, 0], [0.32, 1, 1]));
      R(0.009, 0.006, 0.22, wm('ml_edge' + tint, tint, { emissive: tint, emissiveIntensity: viewmodel ? 0.5 : 1.6 }), 0, -0.02, -0.2, 0.002);
    }
  }
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0, -0.4); g.add(muzzle);
  g.userData.muzzle = muzzle;
  g.userData.sight = { ret: 'none' };
  g.userData.melee = true;
  return g;
}

function buildGrenadeModel(viewmodel) {
  const g = new THREE.Group();
  const sh = (m) => { m.castShadow = !viewmodel; return m; };
  const body = wm('gren', 0x3b4a3a, { roughness: 0.6, metalness: 0.3 }), metal = wm('light', 0x9aa3b8, { metalness: 0.85, roughness: 0.28 });
  const glow = wm('grenglow' + (viewmodel ? 'v' : ''), 0xff7a2a, { emissive: 0xff7a2a, emissiveIntensity: viewmodel ? 0.8 : 2.2 });
  sh(mesh(sphGeo(0.06, 16, 12), body, 0, 0, -0.02, g, null, [1, 1.15, 1]));
  for (let k = 0; k < 3; k++) sh(mesh(torGeo(0.061, 0.004, 4, 20), glow, 0, -0.03 + k * 0.03, -0.02, g, [Math.PI / 2, 0, 0]));
  sh(mesh(cylGeo(0.022, 0.026, 0.04, 10), metal, 0, 0.08, -0.02, g));
  sh(mesh(rbox(0.016, 0.1, 0.02, 0.004), metal, 0.03, 0.05, -0.02, g, [0, 0, -0.25])); // spoon
  sh(mesh(torGeo(0.016, 0.003, 4, 12), metal, -0.03, 0.09, -0.02, g, [0, Math.PI / 2, 0])); // pin ring
  const muzzle = new THREE.Object3D(); g.add(muzzle);
  g.userData.muzzle = muzzle; g.userData.sight = { ret: 'none' };
  return g;
}

export function buildWeapon(id, viewmodel = true, opts = {}) {
  if (id === 'knife') return buildMelee(opts.skin, viewmodel, opts.tint);
  if (id === 'grenade') return buildGrenadeModel(viewmodel);
  const def = WEAPONS[id] || WEAPONS.rifle;
  const g = new THREE.Group();
  const body = wm('body', 0x2c3446, { roughness: 0.45 }), dark = wm('dark', 0x14181f, { roughness: 0.6 });
  const light = wm('light', 0x9aa3b8, { metalness: 0.85, roughness: 0.28 }), accent = wm('accent', 0x4a5468, { metalness: 0.5 });
  const glowColor = def.tracer ?? (id === 'rocket' ? 0xff5a1f : 0x7df9ff);
  const glow = wm('glow' + id + (viewmodel ? 'v' : ''), glowColor, { emissive: glowColor, emissiveIntensity: viewmodel ? 0.7 : 2.6 });
  const lens = wm('lens' + id, glowColor, { emissive: glowColor, emissiveIntensity: 0.4, transparent: true, opacity: 0.12, roughness: 0.05, depthWrite: false });
  const muzzle = new THREE.Object3D();
  const sh = (m) => { m.castShadow = !viewmodel; return m; };
  const R = (w, h, d, mat, x, y, z, r = 0.012, rot) => sh(mesh(rbox(w, h, d, r), mat, x, y, z, g, rot));
  const C = (r1, r2, len, mat, x, y, z, seg = 12) => sh(mesh(cylGeo(r1, r2, len, seg), mat, x, y, z, g, [Math.PI / 2, 0, 0]));
  const strip = (len, y, z) => { for (const s of [-1, 1]) R(0.004, 0.012, len, glow, s * 0.041, y, z, 0.002); };
  // open holographic sight frame you can actually look through when aiming
  const holo = (cx, cy, cz, w, h) => {
    R(w + 0.012, 0.012, 0.055, dark, cx, cy - h / 2 - 0.006, cz, 0.004);
    for (const s of [-1, 1]) R(0.006, h, 0.05, dark, cx + s * (w / 2 + 0.003), cy, cz, 0.002);
    R(w + 0.012, 0.007, 0.05, dark, cx, cy + h / 2 + 0.003, cz, 0.002);
    R(w, h, 0.002, lens, cx, cy, cz - 0.02, 0.001);
  };
  // sight = point to align with the screen centre while aiming; d = its distance from the eye; ret = HUD reticle
  const sight = (x, y, z, d, ret) => { g.userData.sight = { x, y, z, d, ret }; };
  switch (id) {
    case 'pistol':
      R(0.05, 0.055, 0.22, light, 0, 0.035, -0.06, 0.01);
      R(0.046, 0.04, 0.19, body, 0, -0.005, -0.05);
      R(0.046, 0.13, 0.065, dark, 0, -0.08, 0.035, 0.015, [0.25, 0, 0]);
      sh(mesh(torGeo(0.022, 0.006, 6, 10, Math.PI), dark, 0, -0.035, -0.035, g, [0, Math.PI / 2, Math.PI]));
      for (const s of [-1, 1]) R(0.004, 0.01, 0.16, glow, s * 0.026, 0.045, -0.06, 0.002);
      for (let k = 0; k < 4; k++) R(0.052, 0.04, 0.006, dark, 0, 0.035, 0.02 + k * 0.012, 0.002);
      C(0.012, 0.012, 0.04, dark, 0, 0.03, -0.18);
      R(0.008, 0.015, 0.012, glow, 0, 0.07, -0.16, 0.003);
      for (const s of [-1, 1]) R(0.008, 0.016, 0.012, dark, s * 0.012, 0.07, 0.02, 0.002);
      sight(0, 0.074, -0.16, 0.44, 'post');
      muzzle.position.set(0, 0.03, -0.21); break;
    case 'smg':
      R(0.07, 0.1, 0.3, body, 0, 0, -0.06, 0.015);
      R(0.05, 0.02, 0.24, dark, 0, 0.06, -0.06, 0.006);
      R(0.04, 0.22, 0.05, dark, 0, -0.15, -0.1, 0.01, [0.12, 0, 0]);
      R(0.045, 0.12, 0.055, dark, 0, -0.09, 0.05, 0.012, [0.3, 0, 0]);
      for (const s of [-1, 1]) R(0.008, 0.008, 0.18, light, s * 0.025, 0.0, 0.17, 0.003);
      R(0.06, 0.08, 0.012, dark, 0, -0.01, 0.26, 0.004);
      C(0.026, 0.026, 0.16, dark, 0, 0.0, -0.29);
      holo(0, 0.1, -0.045, 0.042, 0.034);
      sight(0, 0.1, -0.065, 0.3, 'dot');
      strip(0.22, 0.02, -0.06);
      muzzle.position.set(0, 0, -0.38); break;
    case 'shotgun':
      R(0.09, 0.12, 0.34, body, 0, 0, -0.02, 0.018);
      C(0.024, 0.024, 0.46, light, -0.023, 0.03, -0.42); C(0.024, 0.024, 0.46, light, 0.023, 0.03, -0.42);
      R(0.11, 0.075, 0.2, dark, 0, -0.045, -0.38, 0.02);
      for (let k = 0; k < 5; k++) R(0.115, 0.012, 0.012, accent, 0, -0.045, -0.46 + k * 0.035, 0.004);
      R(0.06, 0.13, 0.24, accent, 0, -0.06, 0.24, 0.02, [0.22, 0, 0]);
      R(0.05, 0.11, 0.06, dark, 0, -0.1, 0.07, 0.012, [0.3, 0, 0]);
      for (let k = 0; k < 4; k++) C(0.012, 0.012, 0.05, glow, 0.048, -0.005, -0.06 + k * 0.03, 8);
      R(0.014, 0.016, 0.02, glow, 0, 0.068, -0.62, 0.004);
      sight(0, 0.078, -0.62, 0.86, 'ring');
      muzzle.position.set(0, 0.03, -0.66); break;
    case 'sniper':
      R(0.07, 0.1, 0.52, body, 0, 0, -0.08, 0.015);
      C(0.019, 0.023, 0.6, light, 0, 0.012, -0.64);
      R(0.05, 0.05, 0.08, dark, 0, 0.012, -0.97, 0.008);
      C(0.036, 0.036, 0.32, dark, 0, 0.1, -0.06); C(0.046, 0.04, 0.05, dark, 0, 0.1, -0.24); C(0.042, 0.04, 0.04, dark, 0, 0.1, 0.11);
      C(0.034, 0.034, 0.005, lens, 0, 0.1, -0.267);
      sight(0, 0.1, -0.06, 0.2, 'scope');
      R(0.03, 0.04, 0.06, dark, 0, 0.06, -0.06, 0.008);
      R(0.06, 0.14, 0.3, accent, 0, -0.03, 0.31, 0.02, [0.12, 0, 0]);
      R(0.05, 0.05, 0.14, accent, 0, 0.06, 0.29, 0.015);
      R(0.04, 0.12, 0.06, dark, 0, -0.1, -0.04, 0.01);
      R(0.045, 0.12, 0.055, dark, 0, -0.1, 0.1, 0.012, [0.3, 0, 0]);
      for (const s of [-1, 1]) R(0.012, 0.012, 0.22, dark, s * 0.02, -0.04, -0.42, 0.004, [0.1, 0, 0]);
      strip(0.4, 0.02, -0.1);
      muzzle.position.set(0, 0.012, -1.02); break;
    case 'rocket':
      C(0.085, 0.085, 0.95, body, 0, 0.02, -0.15, 16);
      C(0.11, 0.088, 0.14, dark, 0, 0.02, -0.68, 16);
      C(0.1, 0.12, 0.1, dark, 0, 0.02, 0.36, 16);
      for (const z of [-0.5, 0.15]) C(0.09, 0.09, 0.04, glow, 0, 0.02, z, 16);
      for (let k = 0; k < 3; k++) C(0.087, 0.087, 0.02, accent, 0, 0.02, -0.3 + k * 0.08, 16);
      R(0.05, 0.14, 0.07, dark, 0, -0.12, -0.05, 0.012);
      R(0.045, 0.12, 0.06, dark, 0, -0.11, 0.12, 0.012, [0.25, 0, 0]);
      R(0.03, 0.04, 0.08, dark, 0.085, 0.07, -0.2, 0.008);
      holo(0.085, 0.12, -0.22, 0.05, 0.045);
      sight(0.085, 0.12, -0.24, 0.34, 'chevron');
      muzzle.position.set(0, 0.02, -0.76); break;
    case 'minigun': {
      R(0.17, 0.17, 0.36, body, 0, 0, 0.05, 0.03);
      R(0.12, 0.14, 0.18, dark, 0.15, -0.03, 0.06, 0.02); R(0.124, 0.02, 0.12, glow, 0.15, 0.04, 0.06, 0.006);
      sh(mesh(torGeo(0.08, 0.016, 8, 16, Math.PI), dark, 0, 0.09, 0.02, g, [0, Math.PI / 2, 0]));
      R(0.06, 0.15, 0.1, dark, 0, -0.15, 0.12, 0.015);
      const spin = new THREE.Group(); spin.position.set(0, 0, -0.14); g.add(spin);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const c = sh(mesh(cylGeo(0.018, 0.018, 0.64, 8), light, Math.cos(a) * 0.052, Math.sin(a) * 0.052, -0.3, spin)); c.rotation.x = Math.PI / 2;
      }
      for (const z of [-0.1, -0.56]) { const ring = sh(mesh(cylGeo(0.085, 0.085, 0.035, 16), dark, 0, 0, z, spin)); ring.rotation.x = Math.PI / 2; }
      const core = sh(mesh(cylGeo(0.022, 0.022, 0.62, 8), glow, 0, 0, -0.3, spin)); core.rotation.x = Math.PI / 2;
      g.userData.spin = spin;
      g.userData.sight = { ret: 'none' };
      muzzle.position.set(0, 0, -0.8); break;
    }
    default: // rifle
      R(0.08, 0.11, 0.42, body, 0, 0, -0.06, 0.016);
      R(0.05, 0.02, 0.36, dark, 0, 0.068, -0.08, 0.006);
      R(0.072, 0.075, 0.2, dark, 0, 0.005, -0.36, 0.018);
      C(0.017, 0.017, 0.16, light, 0, 0.015, -0.52);
      R(0.04, 0.04, 0.06, dark, 0, 0.015, -0.61, 0.008);
      R(0.045, 0.16, 0.07, dark, 0, -0.12, -0.13, 0.012, [-0.25, 0, 0]);
      R(0.045, 0.12, 0.06, dark, 0, -0.1, 0.07, 0.012, [0.3, 0, 0]);
      R(0.055, 0.09, 0.2, accent, 0, -0.01, 0.26, 0.018);
      R(0.062, 0.12, 0.03, dark, 0, -0.01, 0.37, 0.01);
      holo(0, 0.11, -0.045, 0.05, 0.04);
      sight(0, 0.11, -0.065, 0.32, 'dot');
      strip(0.3, 0.02, -0.08);
      muzzle.position.set(0, 0.015, -0.65);
  }
  muzzle.name = 'muzzle';
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

// ---------------- pickups ----------------
export function buildPickupModel(type) {
  const def = PICKUPS[type];
  const g = new THREE.Group();
  const col = def.color;
  const glow = std({ color: col, emissive: col, emissiveIntensity: 2.4, roughness: 0.3 });
  const white = std({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.6 });
  if (def.weapon) {
    const w = buildWeapon(def.weapon, false);
    w.scale.setScalar(1.25);
    w.rotation.y = Math.PI / 2;
    g.add(w);
  } else if (type === 'health' || type === 'mega') {
    const s = type === 'mega' ? 1.5 : 1;
    if (type === 'mega') { const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), std({ color: col, emissive: col, emissiveIntensity: 1.2, transparent: true, opacity: 0.45 })); g.add(orb); }
    g.add(mesh(rbox(0.16 * s, 0.5 * s, 0.16 * s, 0.03), type === 'mega' ? white : glow));
    g.add(mesh(rbox(0.5 * s, 0.16 * s, 0.16 * s, 0.03), type === 'mega' ? white : glow));
  } else if (type === 'armor') {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.32); shape.lineTo(0.26, 0.2); shape.lineTo(0.22, -0.12); shape.lineTo(0, -0.34); shape.lineTo(-0.22, -0.12); shape.lineTo(-0.26, 0.2); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 });
    geo.center();
    g.add(new THREE.Mesh(geo, glow));
  } else if (type === 'quad') {
    g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), glow));
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 0), std({ color: col, emissive: col, emissiveIntensity: 0.8, wireframe: true }));
    g.add(shell); g.userData.shell = shell;
  } else if (type === 'haste') {
    const bolt = new THREE.Shape();
    bolt.moveTo(0.08, 0.36); bolt.lineTo(-0.16, 0.0); bolt.lineTo(0.0, 0.0); bolt.lineTo(-0.08, -0.36); bolt.lineTo(0.18, 0.06); bolt.lineTo(0.02, 0.06); bolt.closePath();
    const geo = new THREE.ExtrudeGeometry(bolt, { depth: 0.08, bevelEnabled: false }); geo.center();
    g.add(new THREE.Mesh(geo, glow));
  } else if (type === 'ammo') {
    g.add(mesh(rbox(0.5, 0.3, 0.32, 0.03), std({ color: 0x3a4a2a, roughness: 0.7 })));
    g.add(mesh(boxGeo(0.52, 0.06, 0.34), glow, 0, 0.1, 0));
  } else if (type === 'grenades') {
    for (const [x, z] of [[-0.12, 0], [0.12, 0], [0, 0.14]]) {
      const n = new THREE.Mesh(sphGeo(0.1, 10, 8), std({ color: 0x3d4a2a, roughness: 0.6 }));
      n.position.set(x, 0, z); g.add(n);
      g.add(mesh(boxGeo(0.04, 0.06, 0.04), glow, x, 0.11, z));
    }
  }
  return g;
}

// Free GPU resources of a model, skipping cached/shared geometry and materials.
export function disposeObject(root) {
  root.traverse((o) => {
    if (o.geometry && !o.geometry.userData.cached) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) if (!m.userData.shared) m.dispose();
  });
}

export function charColorHex(id) { return '#' + (CHARACTERS[id]?.color ?? 0xffffff).toString(16).padStart(6, '0'); }
