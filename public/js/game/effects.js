// Visual effects: particles, tracers, explosions, decals, flashes.
import * as THREE from 'three';
import { LAVA_RECT, LAVA_Y, JUMP_PADS, TELEPORTERS } from '/shared/map.js';

class Particles {
  constructor(scene, max, blending) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.idx = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending, vertexColors: true,
      uniforms: { scale: { value: 600 } },
      vertexShader: `
        attribute float size; attribute float alpha; varying vec3 vC; varying float vA; uniform float scale;
        void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `
        varying vec3 vC; varying float vA;
        void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard; float f = smoothstep(0.5, 0.0, r); gl_FragColor = vec4(vC, vA * f);
        #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }
  spawn(x, y, z, vx, vy, vz, color, life, s0, s1 = s0 * 0.2, grav = 0, drag = 0, a0 = 1) {
    const i = this.idx; this.idx = (this.idx + 1) % this.max;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.life[i] = life; this.maxLife[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.grav[i] = grav; this.drag[i] = drag; this.a0[i] = a0;
    this.size[i] = s0; this.alpha[i] = a0;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; this.size[i] = 0; } continue; }
      this.life[i] -= dt;
      const k = 1 - this.life[i] / this.maxLife[i];
      const dr = 1 - this.drag[i] * dt;
      this.vel[i * 3] *= dr; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * dr - this.grav[i] * dt; this.vel[i * 3 + 2] *= dr;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * k;
      this.alpha[i] = this.a0[i] * (1 - k * k);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.color.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = true;
  }
  setScale(h) { this.points.material.uniforms.scale.value = h / 2; }
}

const C = (hex) => new THREE.Color(hex);
// Muzzle flash per weapon: hot core + petal star (sizes in metres at the muzzle), light pulse, sparks, smoke.
// Fast-firing guns get small, quick flashes; heavy single shots get bigger ones with a smoke puff.
const MUZZLE = {
  rifle: { core: 0.04, star: 0.15, petals: 4, life: 0.045, light: 6, sparks: 2, smoke: 0 },
  pistol: { core: 0.036, star: 0.125, petals: 4, life: 0.045, light: 5, sparks: 2, smoke: 0 },
  smg: { core: 0.03, star: 0.105, petals: 4, life: 0.035, light: 4, sparks: 1, smoke: 0 },
  shotgun: { core: 0.065, star: 0.24, petals: 6, life: 0.06, light: 10, sparks: 7, smoke: 2 },
  sniper: { core: 0.055, star: 0.21, petals: 3, life: 0.06, light: 9, sparks: 4, smoke: 2 },
  rocket: { core: 0.08, star: 0.2, petals: 0, life: 0.07, light: 10, sparks: 5, smoke: 4 },
  minigun: { core: 0.032, star: 0.11, petals: 4, life: 0.03, light: 4, sparks: 1, smoke: 0 },
};
const WARM = new THREE.Color(1, 0.85, 0.6), SPARK = new THREE.Color(1, 0.8, 0.45);
const tmpC = new THREE.Color();

export class Effects {
  constructor(scene, quality) {
    this.scene = scene;
    this.quality = quality;
    this.add = new Particles(scene, quality === 'low' ? 2000 : 5000, THREE.AdditiveBlending);
    this.norm = new Particles(scene, 1500, THREE.NormalBlending);
    this.tracers = [];
    this.tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
    this.tracerGeo.rotateX(Math.PI / 2);
    this.tracerGeo.translate(0, 0, 0.5);
    this.flashes = [];
    this.lights = [];
    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffaa55, 0, 18, 2);
      l.userData.t = 0;
      scene.add(l);
      this.lights.push(l);
    }
    this.lightIdx = 0;
    this.decals = [];
    this.decalGeo = new THREE.CircleGeometry(0.09, 8);
    this.decalMat = new THREE.MeshBasicMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.rings = [];
    this.shapeGeos = { sphere: new THREE.SphereGeometry(1, 16, 12), ring: new THREE.RingGeometry(0.85, 1, 48), wire: new THREE.SphereGeometry(1, 24, 16), ghost: new THREE.CapsuleGeometry(0.36, 1.05, 4, 10) };
    this.shapePool = [];
    this.flashPool = [];
    this.warm = 0;
    // pre-create (and pre-compile) pooled meshes so the first explosion doesn't hitch
    for (const k of ['sphere', 'ring', 'wire', 'sphere', 'ring']) { const s = this.getShape(k); s.m.visible = true; s.m.scale.setScalar(0.001); s.m.position.set(0, -400, 0); }
    this.shake = 0;
    this.ambientT = 0;
    this.coreTex = this.makeCoreTex();
    this.starTex = {};
    for (const n of [0, 3, 4, 6]) this.starTex[n] = this.makeStarTex(n);
  }
  getShape(kind) {
    let s = this.shapePool.find((x) => !x.busy && x.kind === kind);
    if (!s) {
      const m = new THREE.Mesh(this.shapeGeos[kind], new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, wireframe: kind === 'wire' }));
      m.frustumCulled = false;
      this.scene.add(m);
      s = { m, kind, busy: false };
      this.shapePool.push(s);
    }
    s.busy = true;
    s.m.visible = true;
    s.m.rotation.set(0, 0, 0);
    return s;
  }
  // white-hot centre that fades out quickly (tinted per gun through the sprite colour)
  makeCoreTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.85)'); gr.addColorStop(0.6, 'rgba(255,255,255,0.25)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  // tapered flame petals around a soft glow (0 petals = a round puff, used by the rocket launcher)
  makeStarTex(petals) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const glow = g.createRadialGradient(64, 64, 0, 64, 64, petals ? 34 : 60);
    glow.addColorStop(0, 'rgba(255,255,255,0.9)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2, len = 52 + ((i * 37) % 11), w = 0.22;
      const grad = g.createLinearGradient(64, 64, 64 + Math.cos(a) * len, 64 + Math.sin(a) * len);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)'); grad.addColorStop(0.55, 'rgba(255,255,255,0.45)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(64 + Math.cos(a - w) * 6, 64 + Math.sin(a - w) * 6);
      g.quadraticCurveTo(64 + Math.cos(a - 0.08) * len * 0.6, 64 + Math.sin(a - 0.08) * len * 0.6, 64 + Math.cos(a) * len, 64 + Math.sin(a) * len);
      g.quadraticCurveTo(64 + Math.cos(a + 0.08) * len * 0.6, 64 + Math.sin(a + 0.08) * len * 0.6, 64 + Math.cos(a + w) * 6, 64 + Math.sin(a + w) * 6);
      g.fill();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  light(x, y, z, color, intensity, dur) {
    const l = this.lights[this.lightIdx]; this.lightIdx = (this.lightIdx + 1) % this.lights.length;
    l.position.set(x, y, z); l.color.set(color); l.intensity = intensity; l.userData.i0 = intensity; l.userData.t = dur; l.userData.d = dur;
  }
  tracer(from, to, color, width = 0.025, life = 0.09, beam = false) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 0.5) return;
    let t = this.tracers.find((x) => x.life <= 0);
    if (!t) {
      if (this.tracers.length > 80) return;
      const m = new THREE.Mesh(this.tracerGeo, new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.frustumCulled = false;
      this.scene.add(m);
      t = { m, life: 0 };
      this.tracers.push(t);
    }
    t.m.visible = true;
    t.m.position.copy(from);
    t.m.lookAt(to);
    t.m.scale.set(width, width, beam ? len : Math.min(len, 6));
    t.m.material.color.set(color).multiplyScalar(beam ? 3 : 2.5);
    t.m.material.opacity = 1;
    t.life = life; t.max = life; t.beam = beam; t.from = from.clone(); t.dir = dir.normalize(); t.len = len; t.w = width;
    if (beam) {
      tmpC.set(color);
      for (let d = 0; d < len; d += 0.7) {
        const p = from.clone().addScaledVector(t.dir, d);
        this.add.spawn(p.x, p.y, p.z, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, tmpC, 0.5 + Math.random() * 0.4, 0.12, 0.02);
      }
    }
  }
  // Flash sprites at the muzzle. scene = the viewmodel scene for your own gun (drawn on top), otherwise the world.
  // sizeMul enlarges other players' flashes a little so they still read at a distance.
  muzzle(pos, weapon, color = 0xffd27a, scene = null, sizeMul = 1) {
    const p = MUZZLE[weapon] || MUZZLE.rifle;
    const parent = scene || this.scene;
    let f = this.flashPool.find((x) => x.life <= 0 && x.parent === parent);
    if (!f) {
      if (this.flashPool.length > 40) return;
      const mk = (map) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: !scene })); sp.renderOrder = 6; parent.add(sp); return sp; };
      f = { core: mk(this.coreTex), star: mk(this.starTex[4]), life: 0, parent };
      this.flashPool.push(f);
    }
    // the core runs hot (gun tint pushed towards white); the petals carry the gun's colour
    tmpC.set(color);
    f.core.material.color.setRGB(0.55 + tmpC.r * 0.45, 0.55 + tmpC.g * 0.45, 0.55 + tmpC.b * 0.45).multiplyScalar(1.6);
    f.star.material.color.copy(tmpC).lerp(WARM, 0.35).multiplyScalar(1.3);
    f.star.material.map = this.starTex[p.petals] || this.starTex[4];
    f.star.material.rotation = Math.random() * Math.PI * 2;
    f.core.position.copy(pos); f.star.position.copy(pos);
    f.core.visible = f.star.visible = true;
    f.sCore = p.core * sizeMul * (0.85 + Math.random() * 0.3);
    f.sStar = p.star * sizeMul * (0.8 + Math.random() * 0.4);
    f.life = f.max = p.life;
    this.animFlash(f, 0);
  }
  animFlash(f, k) {
    // quick bloom then fade: grows ~35% over its short life
    const g = 0.75 + k * 0.35, a = 1 - k * k;
    f.core.scale.setScalar(f.sCore * g); f.star.scale.setScalar(f.sStar * g);
    f.core.material.opacity = a * 0.85; f.star.material.opacity = a;
  }
  // World-side part of a shot: light pulse, sparks thrown forward, and a smoke puff for the heavy guns.
  muzzleFx(pos, weapon, color, dir) {
    const p = MUZZLE[weapon] || MUZZLE.rifle;
    this.light(pos.x, pos.y, pos.z, color, p.light, 0.05);
    tmpC.set(color).lerp(SPARK, 0.5);
    const dx = dir ? dir.x : 0, dy = dir ? dir.y : 0, dz = dir ? dir.z : 0;
    for (let i = 0; i < p.sparks; i++) {
      const sp = 4 + Math.random() * 6, j = sp * 0.35;
      this.add.spawn(pos.x, pos.y, pos.z, dx * sp + (Math.random() - 0.5) * j, dy * sp + (Math.random() - 0.5) * j + 0.5, dz * sp + (Math.random() - 0.5) * j, tmpC, 0.08 + Math.random() * 0.1, 0.035, 0.01, 6, 2);
    }
    for (let i = 0; i < p.smoke; i++) {
      const d = 0.15 + Math.random() * 0.25;
      this.norm.spawn(pos.x + dx * d, pos.y + dy * d, pos.z + dz * d, (Math.random() - 0.5) * 0.4 + dx * 0.6, 0.35 + Math.random() * 0.3, (Math.random() - 0.5) * 0.4 + dz * 0.6, C(0x8a8f99), 0.7 + Math.random() * 0.5, 0.12, 0.45, -0.1, 1.5, 0.28);
    }
  }
  impact(p, n, color = 0xfff0c0, count = 8) {
    tmpC.set(color);
    for (let i = 0; i < count; i++) {
      const v = 2 + Math.random() * 5;
      this.add.spawn(p.x, p.y, p.z, (n[0] + (Math.random() - 0.5) * 1.4) * v, (n[1] + (Math.random() - 0.5) * 1.4) * v + 1, (n[2] + (Math.random() - 0.5) * 1.4) * v, tmpC, 0.25 + Math.random() * 0.25, 0.09, 0.01, 14, 2);
    }
    tmpC.set(0x8a8070);
    this.norm.spawn(p.x + n[0] * 0.1, p.y + n[1] * 0.1, p.z + n[2] * 0.1, n[0] * 0.6, n[1] * 0.6 + 0.4, n[2] * 0.6, tmpC, 0.6, 0.25, 0.7, 0, 1.5, 0.5);
  }
  decal(p, n) {
    if (this.quality === 'low') return;
    let d;
    if (this.decals.length < 80) { d = new THREE.Mesh(this.decalGeo, this.decalMat); this.scene.add(d); this.decals.push(d); }
    else { d = this.decals.shift(); this.decals.push(d); }
    d.position.set(p.x + n[0] * 0.02, p.y + n[1] * 0.02, p.z + n[2] * 0.02);
    d.lookAt(p.x + n[0], p.y + n[1], p.z + n[2]);
  }
  blood(p, color = 0xff2a3a, count = 10) {
    tmpC.set(color);
    for (let i = 0; i < count; i++) this.add.spawn(p.x, p.y, p.z, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, tmpC, 0.35 + Math.random() * 0.3, 0.12, 0.03, 9, 1);
  }
  explosion(x, y, z, r, kind = 'rocket') {
    const fire = [C(0xffe08a), C(0xff8a2a), C(0xff3d10)];
    const n = this.quality === 'low' ? 40 : 90;
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 2 - 1);
      const v = (0.4 + Math.random()) * r * 2.2;
      const vx = Math.sin(ph) * Math.cos(th) * v, vy = Math.abs(Math.cos(ph)) * v * 0.8 + 1, vz = Math.sin(ph) * Math.sin(th) * v;
      this.add.spawn(x, y, z, vx, vy, vz, fire[i % 3], 0.35 + Math.random() * 0.5, 0.9 + Math.random() * 0.8, 0.2, -1, 4);
    }
    for (let i = 0; i < 30; i++) {
      const v = Math.random() * 14 + 6, th = Math.random() * Math.PI * 2;
      this.add.spawn(x, y, z, Math.cos(th) * v, Math.random() * 10 + 2, Math.sin(th) * v, fire[0], 0.6 + Math.random() * 0.6, 0.12, 0.03, 18, 0.5);
    }
    const smoke = C(kind === 'slam' ? 0xc8a070 : 0x3a3530);
    for (let i = 0; i < (this.quality === 'low' ? 10 : 24); i++) {
      this.norm.spawn(x + (Math.random() - 0.5) * r, y + Math.random() * r * 0.5, z + (Math.random() - 0.5) * r, (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 3, smoke, 1.5 + Math.random() * 1.5, 1.2, 3.5, -0.4, 1.2, 0.55);
    }
    // flash sphere
    const sp = this.getShape('sphere');
    sp.m.material.color.set(0xffa040).multiplyScalar(3);
    sp.m.position.set(x, y, z);
    this.rings.push({ s: sp, m: sp.m, life: 0.32, max: 0.32, r: r * 0.9, kind: 'sphere' });
    // ground shockwave
    const rg = this.getShape('ring');
    rg.m.material.color.set(0xffc080).multiplyScalar(2);
    rg.m.rotation.x = -Math.PI / 2; rg.m.position.set(x, y - 0.3, z);
    this.rings.push({ s: rg, m: rg.m, life: 0.45, max: 0.45, r: r * 1.4, kind: 'ring' });
    this.light(x, y + 1, z, 0xff8a3a, 120, 0.4);
  }
  ring(x, y, z, color, r, life = 0.6, vertical = false) {
    const rg = this.getShape('ring');
    rg.m.material.color.set(color).multiplyScalar(2);
    if (!vertical) rg.m.rotation.x = -Math.PI / 2;
    rg.m.position.set(x, y, z);
    this.rings.push({ s: rg, m: rg.m, life, max: life, r, kind: 'ring' });
  }
  sphereWave(x, y, z, color, r, life = 0.8) {
    const w = this.getShape('wire');
    w.m.material.color.set(color).multiplyScalar(1.5);
    w.m.position.set(x, y, z);
    this.rings.push({ s: w, m: w.m, life, max: life, r, kind: 'sphere' });
  }
  // translucent silhouette left behind by Blink
  afterimage(x, y, z, color) {
    const s = this.getShape('ghost');
    s.m.material.color.set(color).multiplyScalar(1.6);
    s.m.scale.setScalar(1);
    s.m.position.set(x, y + 0.9, z);
    this.rings.push({ s, m: s.m, life: 0.6, max: 0.6, r: 1, kind: 'ghost' });
  }
  burst(x, y, z, color, n = 30, speed = 5, life = 0.8, size = 0.15, grav = 2) {
    tmpC.set(color);
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 2 - 1), v = speed * (0.4 + Math.random() * 0.8);
      this.add.spawn(x, y, z, Math.sin(ph) * Math.cos(th) * v, Math.cos(ph) * v, Math.sin(ph) * Math.sin(th) * v, tmpC, life * (0.6 + Math.random() * 0.6), size, size * 0.2, grav, 1.5);
    }
  }
  column(x, y, z, color, n = 30, h = 3) {
    tmpC.set(color);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 0.3;
      this.add.spawn(x + Math.cos(a) * r, y + Math.random() * 0.4, z + Math.sin(a) * r, 0, h + Math.random() * h, 0, tmpC, 0.6 + Math.random() * 0.4, 0.16, 0.02, 0, 0.5);
    }
  }
  trail(p, color, size = 0.3, life = 0.4) {
    tmpC.set(color);
    this.add.spawn(p.x, p.y, p.z, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, tmpC, life, size, size * 0.2);
  }
  smoke(p, size = 0.4) {
    tmpC.set(0x6a6460);
    this.norm.spawn(p.x, p.y, p.z, (Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.4, (Math.random() - 0.5) * 0.4, tmpC, 0.9, size, size * 3, 0, 0.5, 0.4);
  }
  ambient(dt, camPos) {
    this.ambientT += dt;
    if (this.ambientT < 0.05) return;
    this.ambientT = 0;
    // lava embers near the camera
    const ember = C(0xff7a2a);
    for (let i = 0; i < 4; i++) {
      const x = LAVA_RECT.x0 + Math.random() * (LAVA_RECT.x1 - LAVA_RECT.x0), z = LAVA_RECT.z0 + 2 + Math.random() * (LAVA_RECT.z1 - LAVA_RECT.z0 - 4);
      if (Math.hypot(x - camPos.x, z - camPos.z) > 70) continue;
      this.add.spawn(x, LAVA_Y + 0.1, z, (Math.random() - 0.5) * 0.6, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 0.6, ember, 1.5 + Math.random() * 2, 0.14, 0.02, -0.2, 0.2);
    }
    for (const pad of JUMP_PADS) if (Math.random() < 0.6) {
      const a = Math.random() * Math.PI * 2;
      this.add.spawn(pad.x + Math.cos(a) * pad.r * 0.8, pad.y + 0.2, pad.z + Math.sin(a) * pad.r * 0.8, 0, 3 + Math.random() * 2, 0, C(0x3dff8b), 0.7, 0.12, 0.02);
    }
    for (const t of TELEPORTERS) if (Math.random() < 0.6) {
      const a = Math.random() * Math.PI * 2;
      this.add.spawn(t.x + Math.cos(a) * 1.1, t.y + 0.3, t.z + Math.sin(a) * 1.1, -Math.cos(a) * 0.3, 1 + Math.random() * 1.5, -Math.sin(a) * 0.3, C(0xb44dff), 1.2, 0.14, 0.02);
    }
    for (const sx of [-40, 40]) if (Math.random() < 0.5) this.norm.spawn(sx + (Math.random() - 0.5), 20.5, -68 + (Math.random() - 0.5), (Math.random() - 0.5) * 0.5 + 0.6, 2 + Math.random(), (Math.random() - 0.5) * 0.5, C(0x2a2626), 5, 1.5, 5, -0.05, 0.1, 0.5);
  }
  update(dt) {
    this.add.update(dt);
    this.norm.update(dt);
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) { t.m.visible = false; continue; }
      const k = t.life / t.max;
      if (t.beam) { t.m.material.opacity = k; t.m.scale.x = t.m.scale.y = t.w * (0.4 + k * 0.6); }
      else {
        // bullet streak travels along the ray
        const travel = (1 - k) * t.len;
        t.m.position.copy(t.from).addScaledVector(t.dir, Math.min(travel, Math.max(0, t.len - 3)));
        t.m.material.opacity = Math.min(1, k * 2);
      }
    }
    for (const f of this.flashPool) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) { f.core.visible = f.star.visible = false; continue; }
      this.animFlash(f, 1 - f.life / f.max);
    }
    if (this.warm < 3 && ++this.warm === 3) for (const s of this.shapePool) if (!s.life) { s.busy = false; s.m.visible = false; }
    for (const l of this.lights) {
      if (l.userData.t > 0) { l.userData.t -= dt; l.intensity = Math.max(0, l.userData.i0 * (l.userData.t / l.userData.d)); }
      else if (l.intensity) l.intensity = 0;
    }
    this.rings = this.rings.filter((r) => {
      r.life -= dt;
      const k = 1 - Math.max(0, r.life) / r.max;
      if (r.kind === 'ghost') { r.m.material.opacity = 0.55 * (1 - k); r.m.position.y += 0.002; if (r.life <= 0) { r.m.visible = false; r.s.busy = false; return false; } return true; }
      r.m.scale.setScalar(0.2 + r.r * (r.kind === 'sphere' ? Math.sqrt(k) : k));
      r.m.material.opacity = (1 - k) * (r.kind === 'sphere' ? 0.9 : 0.8);
      if (r.life <= 0) { r.m.visible = false; r.s.busy = false; return false; }
      return true;
    });
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }
}
