// Builds all static/dynamic visuals of the arena from the shared map definition.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  SOLIDS, TREES, terrainHeight, LAVA_Y, LAVA_RECT, ICE_RECT, JUMP_PADS, TELEPORTERS, UPLINKS, PICKUP_SPOTS, BARRELS, BOUND,
} from '/shared/map.js';
import { PICKUPS, RULES } from '/shared/constants.js';
import { buildPickupModel, disposeObject } from './models.js';

// ---------- procedural textures ----------
function canvasTex(size, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function noiseFill(g, s, base, amt, count = 6000, size = 2) {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let i = 0; i < count; i++) {
    const v = Math.random();
    g.fillStyle = v > 0.5 ? `rgba(255,255,255,${amt * Math.random()})` : `rgba(0,0,0,${amt * Math.random()})`;
    g.fillRect(Math.random() * s, Math.random() * s, size, size);
  }
}
const TEX = {};
function makeTextures() {
  TEX.panel = canvasTex(256, (g, s) => {
    noiseFill(g, s, '#c4c8d2', 0.08);
    g.strokeStyle = 'rgba(40,45,60,0.35)'; g.lineWidth = 3;
    g.strokeRect(1, 1, s - 2, s - 2);
    g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.stroke();
    g.fillStyle = 'rgba(40,45,60,0.25)';
    for (const [x, y] of [[12, 12], [s - 16, 12], [12, s - 16], [s - 16, s - 16]]) g.fillRect(x, y, 4, 4);
  });
  TEX.metal = canvasTex(256, (g, s) => {
    noiseFill(g, s, '#8a92a6', 0.06, 3000, 1);
    for (let y = 0; y < s; y += 2) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.04})`; g.fillRect(0, y, s, 1); }
    g.strokeStyle = 'rgba(20,24,34,0.6)'; g.lineWidth = 4; g.strokeRect(2, 2, s - 4, s - 4);
    g.fillStyle = 'rgba(20,24,34,0.5)';
    for (let i = 16; i < s; i += 56) { g.beginPath(); g.arc(i, 10, 3, 0, 7); g.fill(); g.beginPath(); g.arc(i, s - 10, 3, 0, 7); g.fill(); }
  });
  TEX.crate = canvasTex(256, (g, s) => {
    noiseFill(g, s, '#b07a3e', 0.1, 4000);
    g.fillStyle = 'rgba(70,40,15,0.35)';
    for (let y = 0; y < s; y += 32) g.fillRect(0, y, s, 2);
    g.strokeStyle = '#6b4220'; g.lineWidth = 22; g.strokeRect(11, 11, s - 22, s - 22);
    g.lineWidth = 18; g.beginPath(); g.moveTo(20, 20); g.lineTo(s - 20, s - 20); g.stroke();
    g.fillStyle = '#ff9a3d'; g.font = 'bold 26px sans-serif'; g.fillText('▲', s - 52, 50);
  });
  TEX.brick = canvasTex(256, (g, s) => {
    noiseFill(g, s, '#3a1d18', 0.06);
    for (let y = 0; y < s; y += 32) for (let x = (y / 32) % 2 ? -32 : 0; x < s; x += 64) {
      g.fillStyle = `rgb(${90 + Math.random() * 40},${40 + Math.random() * 15},${30 + Math.random() * 10})`;
      g.fillRect(x + 3, y + 3, 58, 26);
    }
  });
  TEX.sand = canvasTex(256, (g, s) => {
    noiseFill(g, s, '#cdb489', 0.1, 6000);
    g.strokeStyle = 'rgba(90,70,40,0.25)'; g.lineWidth = 2;
    for (let y = 0; y < s; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke(); }
    for (let i = 0; i < 6; i++) { g.beginPath(); let x = Math.random() * s, y = Math.random() * s; g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 40; y += Math.random() * 30; g.lineTo(x, y); } g.stroke(); }
  });
  TEX.planks = canvasTex(256, (g, s) => {
    noiseFill(g, s, '#7a5534', 0.08);
    for (let x = 0; x < s; x += 32) { g.fillStyle = 'rgba(30,18,8,0.5)'; g.fillRect(x, 0, 2, s); }
    for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(40,24,10,0.25)'; g.fillRect(Math.random() * s, Math.random() * s, 1, 20 + Math.random() * 40); }
  });
  TEX.hazard = canvasTex(128, (g, s) => {
    g.fillStyle = '#1a1a1a'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#ffb21f';
    for (let i = -s; i < s * 2; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 16, 0); g.lineTo(i + 16 - s, s); g.lineTo(i - s, s); g.fill(); }
  });
  TEX.ground = canvasTex(512, (g, s) => {
    noiseFill(g, s, '#808080', 0.16, 30000, 2);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; g.beginPath(); g.arc(Math.random() * s, Math.random() * s, 2 + Math.random() * 8, 0, 7); g.fill(); }
  });
  TEX.ground.colorSpace = THREE.NoColorSpace;
  TEX.ice = canvasTex(512, (g, s) => {
    const gr = g.createLinearGradient(0, 0, s, s); gr.addColorStop(0, '#9cc8e4'); gr.addColorStop(0.5, '#b8dcf0'); gr.addColorStop(1, '#8cbcdc');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.15})`; g.fillRect(Math.random() * s, Math.random() * s, 2, 2); }
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1.5;
    for (let i = 0; i < 26; i++) { let x = Math.random() * s, y = Math.random() * s; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 90; y += (Math.random() - 0.5) * 90; g.lineTo(x, y); } g.stroke(); }
    g.strokeStyle = 'rgba(40,90,130,0.35)'; g.lineWidth = 1;
    for (let i = 0; i < 20; i++) { let x = Math.random() * s, y = Math.random() * s; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 60; y += (Math.random() - 0.5) * 60; g.lineTo(x, y); } g.stroke(); }
  });
  TEX.glowDot = canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }, false);
  TEX.chevron = canvasTex(128, (g, s) => {
    g.clearRect(0, 0, s, s);
    g.strokeStyle = '#fff'; g.lineWidth = 10; g.lineCap = 'round';
    for (let y = 20; y < s; y += 42) { g.beginPath(); g.moveTo(24, y + 20); g.lineTo(s / 2, y); g.lineTo(s - 24, y + 20); g.stroke(); }
  });
}

// ---------- geometry helpers ----------
function boxWorldUV(w, h, d, scale) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    uv.setXY(i, uv.getX(i) * dims[f][0] / scale, uv.getY(i) * dims[f][1] / scale);
  }
  return geo;
}
function rampGeometry(s, scale) {
  const [x0, y0, z0] = s.min, [x1, y1, z1] = s.max;
  // corner heights
  const hAt = (x, z) => {
    let u;
    if (s.dir === '+x') u = (x - x0) / (x1 - x0); else if (s.dir === '-x') u = (x1 - x) / (x1 - x0);
    else if (s.dir === '+z') u = (z - z0) / (z1 - z0); else u = (z1 - z) / (z1 - z0);
    return y0 + (y1 - y0) * u;
  };
  const P = (x, z, top) => [x, top ? hAt(x, z) : y0, z];
  const c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  const pos = [], uvs = [];
  const quad = (a, b, cc, d, uvf) => {
    for (const v of [a, b, cc, a, cc, d]) { pos.push(...v); uvs.push(...uvf(v)); }
  };
  const top = c.map(([x, z]) => P(x, z, true)), bot = c.map(([x, z]) => P(x, z, false));
  const uvTop = (v) => [v[0] / scale, v[2] / scale];
  quad(top[3], top[2], top[1], top[0], uvTop);
  quad(bot[0], bot[1], bot[2], bot[3], uvTop);
  const uvX = (v) => [v[2] / scale, v[1] / scale], uvZ = (v) => [v[0] / scale, v[1] / scale];
  quad(bot[0], top[0], top[1], bot[1], uvZ); // -z side
  quad(bot[2], top[2], top[3], bot[3], uvZ); // +z
  quad(bot[3], top[3], top[0], bot[0], uvX); // -x
  quad(bot[1], top[1], top[2], bot[2], uvX); // +x
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  // drop degenerate triangles (zero height sides) are harmless
  return geo;
}

const smooth = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

export class WorldView {
  constructor(scene, quality) {
    this.scene = scene;
    this.quality = quality;
    this.time = 0;
    makeTextures();
    this.TEX = TEX;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.buildSky();
    this.buildLights();
    this.buildTerrain();
    this.buildSolids();
    this.buildLava();
    this.buildIce();
    this.buildPads();
    this.buildTeleporters();
    this.buildPickups();
    this.buildBarrels();
    this.buildUplink();
    this.buildDecor();
  }

  buildSky() {
    const geo = new THREE.SphereGeometry(900, 32, 16);
    this.sunDir = new THREE.Vector3(-0.5, 0.62, -0.55).normalize();
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { sunDir: { value: this.sunDir }, t: { value: 0 } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 sunDir; uniform float t;
        float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        void main(){
          vec3 d = normalize(vDir); float h = d.y;
          vec3 top = vec3(0.03,0.04,0.13), mid = vec3(0.17,0.13,0.36), hor = vec3(0.86,0.42,0.48), low = vec3(0.12,0.08,0.14);
          vec3 col = mix(hor, mid, smoothstep(0.0, 0.28, h));
          col = mix(col, top, smoothstep(0.25, 0.85, h));
          col = mix(col, low, smoothstep(0.0, -0.25, h));
          float s = max(dot(d, sunDir), 0.0);
          col += vec3(1.0,0.62,0.35) * (pow(s, 900.0) * 2.5 + pow(s, 40.0) * 0.35 + pow(s, 6.0) * 0.15);
          vec3 sp = floor(d * 300.0);
          float st = step(0.9975, hash(sp)) * smoothstep(0.15, 0.6, h);
          col += vec3(st) * (0.6 + 0.4 * sin(t * 2.0 + hash(sp) * 30.0));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.FogExp2(0x6a5680, 0.0036);
  }

  buildLights() {
    const hemi = new THREE.HemisphereLight(0xa8bcff, 0x6a5040, 1.4);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffd8b8, 2.6);
    sun.position.copy(this.sunDir).multiplyScalar(120);
    sun.target.position.set(0, 0, 0);
    const shadows = this.quality !== 'low';
    sun.castShadow = shadows;
    if (shadows) {
      const S = this.quality === 'high' ? 4096 : 2048;
      sun.shadow.mapSize.set(S, S);
      const c = sun.shadow.camera;
      c.left = -110; c.right = 110; c.top = 110; c.bottom = -110; c.near = 10; c.far = 300;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.04;
    }
    this.scene.add(sun, sun.target);
    this.sun = sun;
    const amb = new THREE.AmbientLight(0x404060, 0.35);
    this.scene.add(amb);
    // lava glow
    for (const x of [-30, 0, 30]) {
      const l = new THREE.PointLight(0xff5a1a, 60, 40, 1.6);
      l.position.set(x, LAVA_Y + 3, -48);
      this.scene.add(l);
    }
    const forge = new THREE.PointLight(0xff7a2a, 40, 30, 1.6);
    forge.position.set(0, 4, -64);
    this.scene.add(forge);
  }

  buildTerrain() {
    const SIZE = 220, SEG = this.quality === 'low' ? 140 : 220;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const sand = new THREE.Color(0xb59c74), grass = new THREE.Color(0x4f7a3a), grass2 = new THREE.Color(0x6a8a3e), plaza = new THREE.Color(0x8f8a86);
    const basalt = new THREE.Color(0x2a1a16), ember = new THREE.Color(0x7a2a10), rock = new THREE.Color(0x6a5a52), snow = new THREE.Color(0xc4ccd8), ice = new THREE.Color(0x6f9ab8);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      let h = terrainHeight(x, z);
      h = Math.min(h, 70);
      pos.setY(i, h);
      const n = (Math.sin(x * 0.37 + z * 0.11) * Math.cos(z * 0.29 - x * 0.07) + Math.sin(x * 1.3) * Math.sin(z * 1.1) * 0.4);
      c.copy(sand);
      const hillMix = smooth(-26, -36, x);
      if (hillMix > 0) c.lerp(n > 0 ? grass : grass2, hillMix);
      const pl = 1 - smooth(22, 30, Math.max(Math.abs(x), Math.abs(z)));
      if (pl > 0) c.lerp(plaza, pl * 0.7);
      if (x > ICE_RECT.x0 && x < ICE_RECT.x1 && z > ICE_RECT.z0 && z < ICE_RECT.z1) c.lerp(ice, 0.85);
      if (h < -0.3) { c.lerp(basalt, smooth(-0.3, -1.8, h)); c.lerp(ember, smooth(-2.0, -3.5, h) * 0.8); }
      const e = Math.max(Math.abs(x), Math.abs(z));
      if (e > 66) { c.lerp(rock, smooth(66, 72, e)); c.lerp(snow, smooth(28, 45, h + n * 4)); }
      c.multiplyScalar(0.92 + n * 0.08);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const tex = TEX.ground.clone();
    tex.repeat.set(SIZE / 6, SIZE / 6);
    tex.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0.02, map: tex });
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    this.root.add(m);
    this.terrain = m;
  }

  matFor(name) {
    if (!this.mats) this.mats = {};
    if (this.mats[name]) return this.mats[name];
    const M = (o) => new THREE.MeshStandardMaterial(o);
    const map = (t, rep = 1) => { const c = t.clone(); c.repeat.set(rep, rep); c.needsUpdate = true; return c; };
    const mats = {
      concrete: () => M({ map: map(TEX.panel), color: 0x8e95a6, roughness: 0.8, metalness: 0.05 }),
      metal: () => M({ map: map(TEX.metal), color: 0x7a8296, roughness: 0.45, metalness: 0.65 }),
      metalDark: () => M({ map: map(TEX.metal), color: 0x3a4152, roughness: 0.5, metalness: 0.7 }),
      crate: () => M({ map: map(TEX.crate), roughness: 0.8 }),
      pylon: () => M({ color: 0x252b3a, roughness: 0.4, metalness: 0.7 }),
      forge: () => M({ map: map(TEX.brick), roughness: 0.9 }),
      stack: () => M({ map: map(TEX.brick), color: 0x8a8a8a, roughness: 0.9 }),
      ruin: () => M({ map: map(TEX.sand), roughness: 0.95 }),
      column: () => M({ map: map(TEX.sand), color: 0xf2eadc, roughness: 0.6 }),
      wood: () => M({ map: map(TEX.planks), roughness: 0.85 }),
      rock: () => M({ color: 0x6f645a, roughness: 0.95, flatShading: true }),
      trunk: () => M({ color: 0x5a3d26, roughness: 0.95 }),
      leaves: () => M({ color: 0x3f6a32, roughness: 0.9, flatShading: true }),
      ice: () => M({ color: 0x8fcbe8, roughness: 0.35, metalness: 0, transparent: true, opacity: 0.8, emissive: 0x0b3a55, emissiveIntensity: 0.25 }),
      iceTower: () => M({ map: map(TEX.panel), color: 0x9fb6c8, roughness: 0.6 }),
      mover: () => M({ map: map(TEX.hazard), roughness: 0.6, metalness: 0.4, emissive: 0x332200 }),
    };
    this.mats[name] = (mats[name] || mats.concrete)();
    return this.mats[name];
  }

  buildSolids() {
    const groups = {};
    const trims = {};
    const add = (mat, geo) => (groups[mat] ||= []).push(geo);
    const addTrim = (color, geo) => (trims[color] ||= []).push(geo);
    this.movers = [];
    for (const s of SOLIDS) {
      if (s.mat === 'invisible') continue;
      if (s.t === 'box') {
        const w = s.max[0] - s.min[0], h = s.max[1] - s.min[1], d = s.max[2] - s.min[2];
        const scale = s.mat === 'crate' ? 2 : 4;
        const geo = boxWorldUV(w, h, d, scale);
        if (s.move) {
          const m = new THREE.Mesh(geo, this.matFor('mover'));
          m.castShadow = m.receiveShadow = true;
          const glow = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.08, d + 0.1), new THREE.MeshBasicMaterial({ color: 0xffa020 }));
          glow.position.y = -h / 2;
          m.add(glow);
          this.root.add(m);
          this.movers.push({ s, m, h });
          continue;
        }
        geo.translate((s.min[0] + s.max[0]) / 2, (s.min[1] + s.max[1]) / 2, (s.min[2] + s.max[2]) / 2);
        add(s.mat, geo);
        if (['concrete', 'metal', 'metalDark', 'iceTower', 'forge'].includes(s.mat) && h > 0.8 && w > 1.2 && d > 1.2) {
          const cx = (s.min[0] + s.max[0]) / 2, cz = (s.min[2] + s.max[2]) / 2;
          const col = cz < -35 ? 0xff7a2a : cz > 35 ? 0x9fe8ff : cx > 30 ? 0xffc65a : 0x7df9ff;
          const y = s.max[1] - 0.05, t = 0.07;
          for (const [gx, gz, gw, gd] of [[cx, s.min[2], w + t, t], [cx, s.max[2], w + t, t], [s.min[0], cz, t, d + t], [s.max[0], cz, t, d + t]]) {
            const tg = new THREE.BoxGeometry(gw, t, gd); tg.translate(gx, y, gz); addTrim(col, tg);
          }
        }
      } else if (s.t === 'ramp') {
        add(s.mat, rampGeometry(s, 4));
      } else if (s.t === 'cyl') {
        if (s.shape === 'tree') continue;
        if (s.shape === 'rock') {
          const geo = new THREE.IcosahedronGeometry(1, 1);
          const p = geo.attributes.position;
          for (let i = 0; i < p.count; i++) {
            const k = 0.78 + Math.abs(Math.sin(p.getX(i) * 4.1 + s.x) * Math.cos(p.getZ(i) * 3.3 + s.z)) * 0.4;
            p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
          }
          geo.scale(s.r * 1.05, (s.y1 - s.y0) * 0.62, s.r * 1.05);
          geo.translate(s.x, (s.y0 + s.y1) / 2, s.z);
          geo.computeVertexNormals();
          add('rock', geo);
          continue;
        }
        const h = s.y1 - s.y0;
        const geo = new THREE.CylinderGeometry(s.r, s.r * (s.mat === 'stack' ? 1.15 : 1), h, s.mat === 'stack' ? 20 : 14);
        geo.translate(s.x, (s.y0 + s.y1) / 2, s.z);
        add(s.mat, geo);
        if (s.mat === 'pylon') {
          for (let y = 1.5; y < h; y += 2.2) { const r = new THREE.TorusGeometry(s.r + 0.05, 0.06, 6, 20); r.rotateX(Math.PI / 2); r.translate(s.x, s.y0 + y, s.z); addTrim(0x7df9ff, r); }
          const cap = new THREE.SphereGeometry(0.45, 12, 8); cap.translate(s.x, s.y1 + 0.3, s.z); addTrim(0xff3d8b, cap);
        } else if (s.mat === 'stack') {
          const r = new THREE.TorusGeometry(s.r * 1.02, 0.18, 8, 24); r.rotateX(Math.PI / 2); r.translate(s.x, s.y1 - 0.4, s.z); addTrim(0xff6a1a, r);
        } else if (s.mat === 'column') {
          const cap = new THREE.BoxGeometry(s.r * 2.6, 0.35, s.r * 2.6); cap.translate(s.x, s.y1 - 0.17, s.z); add('column', cap);
          const base = new THREE.BoxGeometry(s.r * 2.6, 0.35, s.r * 2.6); base.translate(s.x, s.y0 + 0.17, s.z); add('column', base);
        }
      }
    }
    // trees
    for (const t of TREES) {
      const trunk = new THREE.CylinderGeometry(0.22 * t.s, 0.34 * t.s, t.h * 0.75, 7);
      trunk.translate(t.x, t.y + t.h * 0.375 - 0.3, t.z);
      add('trunk', trunk);
      for (let k = 0; k < 3; k++) {
        const r = (1.9 - k * 0.45) * t.s, hh = 1.9 * t.s;
        const cone = new THREE.ConeGeometry(r, hh, 7);
        cone.rotateY(k * 0.7 + t.x);
        cone.translate(t.x, t.y + t.h * 0.45 + k * hh * 0.55 + hh / 2, t.z);
        add('leaves', cone);
      }
    }
    for (const [mat, geos] of Object.entries(groups)) {
      const merged = mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)), false);
      const m = new THREE.Mesh(merged, this.matFor(mat));
      m.castShadow = true; m.receiveShadow = true;
      this.root.add(m);
    }
    for (const [col, geos] of Object.entries(trims)) {
      const merged = mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)), false);
      const m = new THREE.Mesh(merged, new THREE.MeshBasicMaterial({ color: new THREE.Color(+col).multiplyScalar(3.2) }));
      this.root.add(m);
    }
  }

  buildLava() {
    const w = LAVA_RECT.x1 - LAVA_RECT.x0, d = LAVA_RECT.z1 - LAVA_RECT.z0;
    const geo = new THREE.PlaneGeometry(w, d, 1, 1);
    geo.rotateX(-Math.PI / 2);
    geo.translate((LAVA_RECT.x0 + LAVA_RECT.x1) / 2, LAVA_Y, (LAVA_RECT.z0 + LAVA_RECT.z1) / 2);
    const mat = new THREE.ShaderMaterial({
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { t: { value: 0 } }]),
      vertexShader: `
        varying vec2 vW;
        #include <fog_pars_vertex>
        void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vW = wp.xz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float t; varying vec2 vW;
        #include <fog_pars_fragment>
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v+=a*n(p); p*=2.03; a*=0.5; } return v; }
        void main(){
          vec2 p = vW * 0.12;
          float a = fbm(p + vec2(t*0.05, t*0.03));
          float b = fbm(p*2.3 - vec2(t*0.08, -t*0.04) + a);
          float v = a*0.55 + b*0.45;
          vec3 col = mix(vec3(0.25,0.02,0.0), vec3(1.0,0.28,0.02), smoothstep(0.35,0.62,v));
          col = mix(col, vec3(1.0,0.82,0.35), smoothstep(0.62,0.78,v));
          gl_FragColor = vec4(col * 3.0, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.lavaMat = mat;
    this.root.add(new THREE.Mesh(geo, mat));
  }

  buildIce() {
    const w = ICE_RECT.x1 - ICE_RECT.x0, d = ICE_RECT.z1 - ICE_RECT.z0;
    const geo = new THREE.PlaneGeometry(w, d, Math.round(w), Math.round(d));
    geo.rotateX(-Math.PI / 2);
    geo.translate((ICE_RECT.x0 + ICE_RECT.x1) / 2, 0, (ICE_RECT.z0 + ICE_RECT.z1) / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, terrainHeight(p.getX(i), p.getZ(i)) + 0.03);
    geo.computeVertexNormals();
    const tex = TEX.ice.clone(); tex.repeat.set(w / 14, d / 14); tex.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ map: tex, color: 0x9ab8d0, roughness: 0.5, metalness: 0, transparent: true, opacity: 0.88 });
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    this.root.add(m);
  }

  buildPads() {
    this.padRings = [];
    const chev = TEX.chevron.clone(); chev.needsUpdate = true;
    this.chevTex = chev;
    for (const pad of JUMP_PADS) {
      const g = new THREE.Group();
      g.position.set(pad.x, pad.y + 0.02, pad.z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(pad.r + 0.25, pad.r + 0.45, 0.18, 24), this.matFor('metalDark'));
      base.position.y = 0.06; base.receiveShadow = true; g.add(base);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(pad.r, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3dff8b).multiplyScalar(1.3) }));
      disc.rotation.x = -Math.PI / 2; disc.position.y = 0.16; g.add(disc);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(pad.r + 0.15, 0.06, 6, 32), new THREE.MeshBasicMaterial({ color: 0xb8ffd9 }));
      ring.rotation.x = Math.PI / 2; ring.position.y = 0.3; g.add(ring);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(pad.r * 0.8, pad.r, 3, 20, 1, true), new THREE.MeshBasicMaterial({ map: chev, color: 0x3dff8b, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = 1.6; g.add(beam);
      this.padRings.push({ ring, base: pad.y });
      this.root.add(g);
    }
  }

  buildTeleporters() {
    this.teleFx = [];
    for (const t of TELEPORTERS) {
      const g = new THREE.Group();
      g.position.set(t.x, t.y, t.z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.9, 0.25, 6), this.matFor('metalDark'));
      base.position.y = 0.1; g.add(base);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.3, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xb44dff).multiplyScalar(2.8) }));
      disc.rotation.x = -Math.PI / 2; disc.position.y = 0.24; g.add(disc);
      const arch = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.12, 8, 32, Math.PI), new THREE.MeshStandardMaterial({ color: 0x2a2440, emissive: 0xb44dff, emissiveIntensity: 1.8 }));
      arch.position.y = 0.2; arch.rotation.y = t.exitYaw; g.add(arch);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 3.2, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xb44dff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = 1.8; g.add(beam);
      this.teleFx.push({ beam, disc });
      this.root.add(g);
    }
  }

  buildPickups() {
    this.pickups = PICKUP_SPOTS.map((s, i) => {
      const def = PICKUPS[s.type];
      const g = new THREE.Group();
      g.position.set(s.x, s.y, s.z);
      const big = def.dur || s.type === 'mega' || s.type === 'w_minigun';
      const base = new THREE.Mesh(new THREE.CylinderGeometry(big ? 1.0 : 0.7, big ? 1.15 : 0.8, 0.12, 6), this.matFor('metalDark'));
      base.position.y = 0.06; base.receiveShadow = true; g.add(base);
      const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(def.color).multiplyScalar(2.4) });
      const ring = new THREE.Mesh(new THREE.RingGeometry(big ? 0.75 : 0.5, big ? 0.88 : 0.6, 6), ringMat);
      ring.rotation.x = -Math.PI / 2; ring.position.y = 0.13; g.add(ring);
      const timerRing = new THREE.Mesh(new THREE.RingGeometry(big ? 0.75 : 0.5, big ? 0.88 : 0.6, 32, 1, 0, Math.PI * 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
      timerRing.rotation.x = -Math.PI / 2; timerRing.position.y = 0.14; timerRing.visible = false; g.add(timerRing);
      const model = buildPickupModel(s.type);
      model.position.y = 1.0;
      if (big) model.scale.setScalar(1.25);
      g.add(model);
      let glow = null;
      if (big) {
        glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glowDot, color: def.color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
        glow.scale.setScalar(3); glow.position.y = 1.0; g.add(glow);
      }
      // weapon spawns get a tall light beacon so they're easy to find from anywhere on the map
      let beacon = null;
      if (def.weapon) {
        beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.35, 16, 10, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(def.color).multiplyScalar(1.4), transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
        beacon.position.y = 8.2; g.add(beacon);
      }
      this.root.add(g);
      return { g, model, ring, ringMat, timerRing, glow, beacon, def, spot: s, active: true, respawnAt: 0, phase: i * 0.7, big };
    });
    this.drops = new Map();
  }

  setPickup(i, active, respawnAt) {
    const p = this.pickups[i];
    if (!p) return;
    p.active = active; p.respawnAt = respawnAt;
    p.model.visible = active;
    if (p.glow) p.glow.visible = active;
    if (p.beacon) p.beacon.visible = active;
    p.timerRing.visible = !active;
    p.ringMat.color.set(p.def.color).multiplyScalar(active ? 2.4 : 0.25);
  }

  addDrop(d) {
    const g = new THREE.Group();
    const model = buildPickupModel('w_' + d.w);
    model.position.y = 0.7;
    g.add(model);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glowDot, color: PICKUPS['w_' + d.w]?.color ?? 0xffffff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(2); glow.position.y = 0.7; g.add(glow);
    g.position.set(d.x, d.y, d.z);
    this.root.add(g);
    this.drops.set(d.id, { g, model, born: this.time, w: d.w });
  }
  removeDrop(id) {
    const d = this.drops.get(id);
    if (!d) return;
    this.root.remove(d.g);
    d.g.children[1].material.dispose();
    d.g.children[1].material = null;
    d.g.remove(d.g.children[1]);
    disposeObject(d.g);
    this.drops.delete(id);
  }
  clearDrops() { for (const id of [...this.drops.keys()]) this.removeDrop(id); }

  buildBarrels() {
    const body = new THREE.MeshStandardMaterial({ color: 0xc8261e, roughness: 0.5, metalness: 0.4 });
    const stripe = new THREE.MeshStandardMaterial({ color: 0xffd23d, emissive: 0x553300, roughness: 0.5 });
    const top = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff6a1a).multiplyScalar(2) });
    this.barrels = BARRELS.map((b) => {
      const g = new THREE.Group();
      g.position.set(b.x, b.y, b.z);
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 1.25, 16), body); c.position.y = 0.625; c.castShadow = true; g.add(c);
      for (const y of [0.3, 0.95]) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.515, 0.515, 0.1, 16), stripe); s.position.y = y; g.add(s); }
      const t = new THREE.Mesh(new THREE.CircleGeometry(0.3, 12), top); t.rotation.x = -Math.PI / 2; t.position.y = 1.26; g.add(t);
      this.root.add(g);
      return g;
    });
  }
  setBarrel(id, alive) { if (this.barrels[id]) this.barrels[id].visible = alive; }

  buildUplink() {
    const g = new THREE.Group();
    const R = RULES.uplinkRadius;
    this.uplinkRingMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(R - 0.25, R, 64), this.uplinkRingMat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.08; g.add(ring);
    this.uplinkDiscMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 64), this.uplinkDiscMat);
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.06; g.add(disc);
    this.uplinkBeamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.6, 60, 20, 1, true), this.uplinkBeamMat);
    beam.position.y = 30; g.add(beam);
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 2.5, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    wall.position.y = 1.25; g.add(wall);
    this.uplinkWall = wall;
    g.visible = false;
    this.uplink = g;
    this.root.add(g);
  }
  setUplink(i, color) {
    if (i == null || i < 0) { this.uplink.visible = false; return; }
    const u = UPLINKS[i];
    this.uplink.visible = true;
    this.uplink.position.set(u.x, u.y, u.z);
    this.uplinkRingMat.color.set(color).multiplyScalar(2.6);
    this.uplinkDiscMat.color.set(color);
    this.uplinkBeamMat.color.set(color);
    this.uplinkWall.material.color.set(color);
  }

  buildDecor() {
    const geos = { cyan: [], orange: [], pink: [] };
    const strip = (list, w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); list.push(g); };
    // Citadel tower: vertical light strips + bands on every face
    for (const s of [-1, 1]) {
      for (const o of [-2.6, 2.6]) {
        strip(geos.cyan, 0.22, 7.4, 0.06, o, 7.5, s * 4.53);
        strip(geos.cyan, 0.06, 7.4, 0.22, s * 4.53, 7.5, o);
      }
      strip(geos.pink, 9.1, 0.12, 0.06, 0, 5.2, s * 4.53);
      strip(geos.pink, 0.06, 0.12, 9.1, s * 4.53, 5.2, 0);
    }
    // forge furnace mouths
    strip(geos.orange, 7, 2.6, 0.08, -18, 1.4, -62.95);
    strip(geos.orange, 6, 2.0, 0.08, 18, 1.1, -62.95);
    for (const [k, col] of [['cyan', 0x7df9ff], ['orange', 0xff7a2a], ['pink', 0xff3d8b]]) {
      const m = new THREE.Mesh(mergeGeometries(geos[k]), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k === 'orange' ? 3.4 : 3.0) }));
      this.root.add(m);
    }
    // holographic crown above the Citadel
    this.crown = new THREE.Group();
    this.crown.position.set(0, 17, 0);
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7df9ff).multiplyScalar(2.8), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(3.2 - i * 0.7, 0.05, 6, 48), ringMat);
      r.rotation.x = Math.PI / 2 + i * 0.35;
      r.userData.spin = 0.4 + i * 0.3;
      this.crown.add(r);
    }
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.7, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3d8b).multiplyScalar(3) }));
    this.crown.add(core);
    this.crownCore = core;
    this.root.add(this.crown);
  }

  update(dt, clock, physWorld) {
    if (this.crown) {
      this.crown.children.forEach((r) => { if (r.userData.spin) { r.rotation.z += dt * r.userData.spin; r.rotation.y += dt * r.userData.spin * 0.5; } });
      this.crownCore.rotation.y += dt * 1.5;
      this.crownCore.position.y = Math.sin(this.time * 1.4) * 0.3;
    }
    this.time += dt;
    this.sky.material.uniforms.t.value = this.time;
    this.lavaMat.uniforms.t.value = this.time;
    this.chevTex.offset.y = -this.time * 0.8;
    for (const mv of this.movers) {
      const s = physWorld.solids[mv.s.id];
      mv.m.position.set((s.min[0] + s.max[0]) / 2, (s.min[1] + s.max[1]) / 2, (s.min[2] + s.max[2]) / 2);
    }
    for (const p of this.pickups) {
      if (p.active) {
        p.model.rotation.y += dt * 1.6;
        p.model.position.y = 1.0 + Math.sin(this.time * 2.2 + p.phase) * 0.15;
        if (p.model.userData.shell) p.model.userData.shell.rotation.x += dt;
      } else if (p.respawnAt) {
        const left = Math.max(0, p.respawnAt - clock);
        const frac = 1 - Math.min(1, left / p.def.respawn);
        p.timerRing.scale.setScalar(0.2 + 0.8 * frac);
        p.timerRing.material.opacity = 0.25 + 0.4 * frac;
      }
    }
    for (const d of this.drops.values()) {
      d.model.rotation.y += dt * 2;
      d.model.position.y = 0.7 + Math.sin((this.time - d.born) * 3) * 0.1;
    }
    for (const r of this.padRings) r.ring.position.y = 0.3 + ((this.time * 1.5) % 1) * 2.5, r.ring.material.opacity = 1;
    for (const t of this.teleFx) t.beam.rotation.y += dt * 1.5;
    if (this.uplink.visible) {
      this.uplinkWall.material.opacity = 0.05 + Math.sin(this.time * 4) * 0.03;
    }
  }
}
