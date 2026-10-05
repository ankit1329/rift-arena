// Procedural low-poly models: operatives, weapons, pickups.
import * as THREE from 'three';
import { CHARACTERS, WEAPONS, PICKUPS } from '/shared/constants.js';

const geoCache = new Map();
function boxGeo(w, h, d) {
  const k = `b${w},${h},${d}`;
  if (!geoCache.has(k)) { const g = new THREE.BoxGeometry(w, h, d); g.userData.cached = true; geoCache.set(k, g); }
  return geoCache.get(k);
}
function cylGeo(rt, rb, h, seg = 12) {
  const k = `c${rt},${rb},${h},${seg}`;
  if (!geoCache.has(k)) { const g = new THREE.CylinderGeometry(rt, rb, h, seg); g.userData.cached = true; geoCache.set(k, g); }
  return geoCache.get(k);
}
function mesh(geo, mat, x = 0, y = 0, z = 0, parent = null) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  if (parent) parent.add(m);
  return m;
}

// ---------------- operatives ----------------
export function buildCharacter(charId, opts = {}) {
  const ch = CHARACTERS[charId] || CHARACTERS.vanguard;
  const heavy = ch.build === 'heavy', slim = ch.build === 'slim';
  const W = heavy ? 1.18 : slim ? 0.9 : 1;
  const mats = {
    main: new THREE.MeshStandardMaterial({ color: ch.color, roughness: 0.45, metalness: 0.35 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1b2133, roughness: 0.7, metalness: 0.3 }),
    accent: new THREE.MeshStandardMaterial({ color: ch.accent, roughness: 0.4, metalness: 0.2 }),
    visor: new THREE.MeshStandardMaterial({ color: opts.visor ?? ch.visor, emissive: opts.visor ?? ch.visor, emissiveIntensity: 2.2, roughness: 0.2 }),
    glow: new THREE.MeshStandardMaterial({ color: ch.color, emissive: ch.color, emissiveIntensity: 1.6 }),
  };
  const root = new THREE.Group();
  const hips = new THREE.Group(); hips.position.y = 0.95; root.add(hips);
  mesh(boxGeo(0.36 * W, 0.18, 0.22), mats.dark, 0, 0, 0, hips);
  mesh(boxGeo(0.4 * W, 0.05, 0.25), mats.glow, 0, 0.06, 0, hips);
  const torso = new THREE.Group(); hips.add(torso);
  mesh(boxGeo(0.3 * W, 0.24, 0.2), mats.dark, 0, 0.16, 0, torso);
  const chest = mesh(boxGeo(0.48 * W, 0.34, 0.3), mats.main, 0, 0.43, 0, torso);
  mesh(boxGeo(0.3 * W, 0.18, 0.04), mats.accent, 0, 0.45, -0.165, torso);
  mesh(boxGeo(0.06, 0.12, 0.02), mats.glow, 0, 0.36, -0.19, torso);
  const pack = mesh(boxGeo(0.32 * W, 0.36, 0.14), mats.dark, 0, 0.42, 0.21, torso);
  mesh(boxGeo(0.04, 0.26, 0.02), mats.glow, 0.08, 0.42, 0.29, torso);
  mesh(boxGeo(0.04, 0.26, 0.02), mats.glow, -0.08, 0.42, 0.29, torso);
  if (heavy) {
    mesh(boxGeo(0.2, 0.12, 0.3), mats.accent, 0.33, 0.6, 0, torso);
    mesh(boxGeo(0.2, 0.12, 0.3), mats.accent, -0.33, 0.6, 0, torso);
  } else {
    mesh(boxGeo(0.14, 0.08, 0.22), mats.accent, 0.29 * W, 0.6, 0, torso);
    mesh(boxGeo(0.14, 0.08, 0.22), mats.accent, -0.29 * W, 0.6, 0, torso);
  }
  if (slim) mesh(cylGeo(0.015, 0.015, 0.5, 5), mats.glow, 0.12, 0.85, 0.24, torso).rotation.x = -0.2; // antenna
  // head
  const head = new THREE.Group(); head.position.y = 0.66; torso.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 14, 10), mats.main);
  helmet.scale.set(1, 1.08, 1.05); helmet.position.y = 0.04; helmet.castShadow = true; head.add(helmet);
  mesh(boxGeo(0.27, 0.085, 0.12), mats.visor, 0, 0.05, -0.12, head);
  mesh(boxGeo(0.2, 0.06, 0.1), mats.dark, 0, -0.08, -0.08, head);
  if (heavy) mesh(boxGeo(0.06, 0.12, 0.26), mats.accent, 0, 0.17, 0, head);
  // arms
  const arms = [];
  for (const s of [1, -1]) {
    const sh = new THREE.Group(); sh.position.set(0.29 * W * s, 0.53, 0); torso.add(sh);
    mesh(boxGeo(0.12 * W, 0.32, 0.13), mats.main, 0, -0.15, 0, sh);
    const fore = new THREE.Group(); fore.position.y = -0.3; sh.add(fore);
    mesh(boxGeo(0.11 * W, 0.3, 0.12), mats.dark, 0, -0.14, 0, fore);
    mesh(boxGeo(0.12 * W, 0.08, 0.13), mats.accent, 0, -0.26, 0, fore);
    arms.push({ sh, fore, s });
  }
  // legs
  const legs = [];
  for (const s of [1, -1]) {
    const th = new THREE.Group(); th.position.set(0.11 * W * s, -0.05, 0); hips.add(th);
    mesh(boxGeo(0.15 * W, 0.44, 0.17), mats.main, 0, -0.21, 0, th);
    const shin = new THREE.Group(); shin.position.y = -0.44; th.add(shin);
    mesh(boxGeo(0.13 * W, 0.42, 0.15), mats.dark, 0, -0.2, 0, shin);
    mesh(boxGeo(0.14 * W, 0.16, 0.05), mats.accent, 0, -0.12, -0.08, shin);
    mesh(boxGeo(0.15 * W, 0.09, 0.27), mats.dark, 0, -0.415, -0.05, shin);
    legs.push({ th, shin, s });
  }
  // weapon mount (in front of chest)
  const mount = new THREE.Group(); mount.position.set(0.12, 0.38, -0.32); torso.add(mount);
  const model = { root, hips, torso, head, arms, legs, mount, mats, weaponId: null, weapon: null, phase: Math.random() * 6, charId };
  setHeldWeapon(model, 'rifle');
  return model;
}

export function setHeldWeapon(model, id) {
  if (model.weaponId === id) return;
  if (model.weapon) model.mount.remove(model.weapon);
  model.weapon = buildWeapon(id, false);
  model.weapon.scale.setScalar(0.85);
  model.mount.add(model.weapon);
  model.weaponId = id;
}

/** Animate a character model. st: {speed, crouch, onGround, slide, pitch, dead, deadT, dt, fwdSpeed, sideSpeed} */
export function animateCharacter(m, st) {
  const dt = st.dt;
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
  m.head.rotation.x = pitch * 0.45;
  // arms hold weapon forward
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
  if (!wmats[key]) { wmats[key] = new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.6, ...opts }); wmats[key].userData.shared = true; }
  return wmats[key];
}
export function buildWeapon(id, viewmodel = true) {
  const def = WEAPONS[id] || WEAPONS.rifle;
  const g = new THREE.Group();
  const body = wm('body', 0x2a3142), dark = wm('dark', 0x151923), light = wm('light', 0x8a93a8, { metalness: 0.8, roughness: 0.3 });
  const glowColor = def.tracer ?? (id === 'rocket' ? 0xff5a1f : 0x7df9ff);
  const glow = wm('glow' + id + (viewmodel ? 'v' : ''), glowColor, { emissive: glowColor, emissiveIntensity: viewmodel ? 0.55 : 2.5 });
  const muzzle = new THREE.Object3D();
  const sh = (m) => { m.castShadow = !viewmodel; return m; };
  const B = (w, h, d, mat, x, y, z) => sh(mesh(boxGeo(w, h, d), mat, x, y, z, g));
  const C = (r1, r2, len, mat, x, y, z, seg = 10) => { const c = sh(mesh(cylGeo(r1, r2, len, seg), mat, x, y, z, g)); c.rotation.x = Math.PI / 2; return c; };
  switch (id) {
    case 'pistol':
      B(0.055, 0.075, 0.24, body, 0, 0.02, -0.05); B(0.05, 0.13, 0.07, dark, 0, -0.07, 0.03).rotation.x = 0.2;
      B(0.058, 0.012, 0.18, glow, 0, 0.062, -0.06); C(0.014, 0.014, 0.06, light, 0, 0.03, -0.2);
      muzzle.position.set(0, 0.03, -0.24); break;
    case 'smg':
      B(0.07, 0.1, 0.36, body, 0, 0, -0.08); B(0.045, 0.2, 0.06, dark, 0, -0.14, -0.12); B(0.05, 0.12, 0.06, dark, 0, -0.1, 0.04).rotation.x = 0.3;
      B(0.04, 0.04, 0.16, dark, 0, 0.0, 0.17); B(0.072, 0.015, 0.25, glow, 0, 0.058, -0.1); C(0.02, 0.02, 0.12, light, 0, 0.0, -0.31);
      muzzle.position.set(0, 0, -0.37); break;
    case 'shotgun':
      B(0.09, 0.12, 0.5, body, 0, 0, -0.05); C(0.025, 0.025, 0.42, light, -0.022, 0.03, -0.42); C(0.025, 0.025, 0.42, light, 0.022, 0.03, -0.42);
      B(0.1, 0.07, 0.18, dark, 0, -0.05, -0.36); B(0.06, 0.12, 0.2, dark, 0, -0.06, 0.22).rotation.x = 0.25;
      B(0.092, 0.02, 0.3, glow, 0, 0.07, -0.05);
      muzzle.position.set(0, 0.03, -0.64); break;
    case 'sniper':
      B(0.07, 0.11, 0.7, body, 0, 0, -0.1); C(0.018, 0.022, 0.55, light, 0, 0.01, -0.7); B(0.06, 0.14, 0.24, dark, 0, -0.03, 0.34).rotation.x = 0.15;
      C(0.035, 0.035, 0.26, dark, 0, 0.1, -0.1); C(0.04, 0.035, 0.03, glow, 0, 0.1, -0.24); B(0.04, 0.12, 0.06, dark, 0, -0.1, -0.05);
      B(0.072, 0.012, 0.45, glow, 0, 0.058, -0.2);
      muzzle.position.set(0, 0.01, -0.98); break;
    case 'rocket': {
      C(0.085, 0.085, 0.95, body, 0, 0.02, -0.15, 14); C(0.1, 0.085, 0.12, dark, 0, 0.02, -0.66, 14); C(0.095, 0.095, 0.05, glow, 0, 0.02, -0.5, 14);
      C(0.1, 0.1, 0.06, dark, 0, 0.02, 0.33, 14); B(0.05, 0.14, 0.07, dark, 0, -0.12, -0.05); B(0.06, 0.06, 0.12, dark, 0.07, 0.12, -0.2);
      muzzle.position.set(0, 0.02, -0.75); break;
    }
    case 'minigun': {
      B(0.16, 0.16, 0.36, body, 0, 0, 0.05); B(0.06, 0.14, 0.1, dark, 0, -0.14, 0.1); B(0.17, 0.02, 0.3, glow, 0, 0.09, 0.05);
      const spin = new THREE.Group(); spin.position.set(0, 0, -0.15); g.add(spin);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const c = sh(mesh(cylGeo(0.018, 0.018, 0.62, 6), light, Math.cos(a) * 0.05, Math.sin(a) * 0.05, -0.28, spin)); c.rotation.x = Math.PI / 2;
      }
      const ring = sh(mesh(cylGeo(0.08, 0.08, 0.03, 12), dark, 0, 0, -0.5, spin)); ring.rotation.x = Math.PI / 2;
      g.userData.spin = spin;
      muzzle.position.set(0, 0, -0.78); break;
    }
    default: // rifle
      B(0.075, 0.12, 0.52, body, 0, 0, -0.08); C(0.02, 0.02, 0.24, light, 0, 0.015, -0.45); B(0.05, 0.16, 0.08, dark, 0, -0.12, -0.12).rotation.x = -0.2;
      B(0.05, 0.13, 0.07, dark, 0, -0.1, 0.06).rotation.x = 0.3; B(0.06, 0.09, 0.2, dark, 0, -0.01, 0.27);
      B(0.03, 0.04, 0.1, dark, 0, 0.085, -0.05); B(0.077, 0.015, 0.34, glow, 0, 0.062, -0.1);
      muzzle.position.set(0, 0.015, -0.58);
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
  const glow = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.6, roughness: 0.3 });
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.6 });
  if (def.weapon) {
    const w = buildWeapon(def.weapon, false);
    w.scale.setScalar(1.25);
    w.rotation.y = Math.PI / 2;
    g.add(w);
  } else if (type === 'health' || type === 'mega') {
    const s = type === 'mega' ? 1.5 : 1;
    if (type === 'mega') { const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 1), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.2, transparent: true, opacity: 0.45 })); g.add(orb); }
    g.add(mesh(boxGeo(0.16 * s, 0.5 * s, 0.16 * s), type === 'mega' ? white : glow));
    g.add(mesh(boxGeo(0.5 * s, 0.16 * s, 0.16 * s), type === 'mega' ? white : glow));
  } else if (type === 'armor') {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.32); shape.lineTo(0.26, 0.2); shape.lineTo(0.22, -0.12); shape.lineTo(0, -0.34); shape.lineTo(-0.22, -0.12); shape.lineTo(-0.26, 0.2); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 });
    geo.center();
    g.add(new THREE.Mesh(geo, glow));
  } else if (type === 'quad') {
    g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), glow));
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 0), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.8, wireframe: true }));
    g.add(shell); g.userData.shell = shell;
  } else if (type === 'haste') {
    const bolt = new THREE.Shape();
    bolt.moveTo(0.08, 0.36); bolt.lineTo(-0.16, 0.0); bolt.lineTo(0.0, 0.0); bolt.lineTo(-0.08, -0.36); bolt.lineTo(0.18, 0.06); bolt.lineTo(0.02, 0.06); bolt.closePath();
    const geo = new THREE.ExtrudeGeometry(bolt, { depth: 0.08, bevelEnabled: false }); geo.center();
    g.add(new THREE.Mesh(geo, glow));
  } else if (type === 'ammo') {
    g.add(mesh(boxGeo(0.5, 0.3, 0.32), new THREE.MeshStandardMaterial({ color: 0x3a4a2a, roughness: 0.7 })));
    g.add(mesh(boxGeo(0.52, 0.06, 0.34), glow, 0, 0.1, 0));
  } else if (type === 'grenades') {
    for (const [x, z] of [[-0.12, 0], [0.12, 0], [0, 0.14]]) {
      const n = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshStandardMaterial({ color: 0x3d4a2a, roughness: 0.6 }));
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
