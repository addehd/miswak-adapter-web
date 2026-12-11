import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { toCreasedNormals } from './vendor/BufferGeometryUtils.js';

const $ = (s) => document.querySelector(s);
const status = (t, err = false) => { const e = $('#status'); e.textContent = t; e.classList.toggle('err', err); };

// ---------- parameter spec (names = Kotlin Params fields) ----------
// v5.2 size presets (mirror of SIZES in miswak_adapter.py / Params.kt): body only, thread/cone/bore/cap identical
const SIZES = { 0: { k: 'S', handleDBottom: 6.0, neckD: 3.5 }, 1: { k: 'M', handleDBottom: 7.0, neckD: 3.7 }, 2: { k: 'L', handleDBottom: 8.0, neckD: 3.9 } };
const SPEC = [
  { g: 'main', n: 'size', ui: true, l: 'Size', type: 'select', opts: [[0, 'S – slim (Ø6 handle, Ø3.5 neck)'], [1, 'M – medium (Ø7, Ø3.7)'], [2, 'L – v5.1 (Ø8, Ø3.9)']], d: 2 },
  { g: 'main', n: 'neckD', l: 'Neck diameter', min: 2.5, max: 8, step: 0.1, d: 3.9 },
  { g: 'main', n: 'miswakD', l: 'Miswak stick diameter', min: 3, max: 9, step: 0.1, d: 5 },
  { g: 'main', n: 'threadPitch', l: 'Thread pitch', min: 0.8, max: 2.5, step: 0.05, d: 1.25 },
  { g: 'main', n: 'threadClear', l: 'Thread clearance', min: 0, max: 0.6, step: 0.05, d: 0.4 },
  { g: 'main', n: 'handleLen', l: 'Handle length', min: 20, max: 140, step: 1, d: 85 },
  { g: 'main', n: 'sleek', l: 'Body profile', type: 'select', opts: [[1, 'v5 sleek (one taper + one arc)'], [0, 'v4 legacy']], d: 1 },
  { g: 'main', n: 'boreRound', l: 'Bore shape', type: 'select', opts: [[0, 'hex'], [1, 'round']], d: 0 },
  { g: 'adv', n: 'boreFit', l: 'Bore fit (af − stick Ø)', min: -0.5, max: 0.6, step: 0.05, d: -0.15 },
  { g: 'adv', n: 'boreDepth', l: 'Bore depth', min: 4, max: 14, step: 0.5, d: 8.5 },
  { g: 'adv', n: 'headD', l: 'Head diameter', min: 7, max: 14, step: 0.1, d: 9 },
  { g: 'adv', n: 'neckHold', l: 'Straight neck length (v4; v5: adds to taper length)', min: 2, max: 30, step: 1, d: 6 },
  { g: 'adv', n: 'bendR', l: 'Bend radius', min: 6, max: 20, step: 0.5, d: 10 },
  { g: 'adv', n: 'neckFilletR', l: 'v4 only: neck→head fillet R (0 = v3 flare)', min: 0, max: 6, step: 0.1, d: 2.5 },
  { g: 'adv', n: 'handleDBottom', l: 'Handle Ø bottom', min: 5, max: 16, step: 0.1, d: 8 },
  { g: 'adv', n: 'handleDTop', l: 'v4 only: handle Ø top', min: 4, max: 12, step: 0.5, d: 6 },
  { g: 'adv', n: 'threadLen', l: 'Thread length', min: 4, max: 12, step: 0.5, d: 5.5 },
  { g: 'adv', n: 'coneAngle', l: 'Head cone angle °', min: 12, max: 45, step: 1, d: 20 },
  { g: 'adv', n: 'coneBaseR', l: 'Cone base radius', min: 3, max: 4.5, step: 0.05, d: 3.7 },
  { g: 'adv', n: 'fingerTipR', l: 'Finger tip radius', min: 2.8, max: 4, step: 0.05, d: 3.15 },
  { g: 'adv', n: 'clampTravel', l: 'Clamp travel', min: 0, max: 2.5, step: 0.1, d: 1.2 },
  { g: 'adv', n: 'slitW', l: 'Slit width', min: 0.4, max: 1.6, step: 0.05, d: 0.8 },
  { g: 'adv', n: 'slitLen', l: 'Slit length', min: 3, max: 11, step: 0.5, d: 6.5 },
  { g: 'cap', n: 'capFlutes', l: 'Cap flutes', min: 0, max: 16, step: 1, d: 8 },
  { g: 'cap', n: 'capThreadDepth', l: 'Cap thread depth', min: 3, max: 9, step: 0.1, d: 5.0 },
  { g: 'cap', n: 'capOdBase', l: 'Cap OD base', min: 10, max: 18, step: 0.1, d: 13.3 },
  { g: 'cap', n: 'capOdTop', l: 'Cap OD top', min: 9.2, max: 18, step: 0.1, d: 11.6 },
  { g: 'cap', n: 'capWallMin', l: 'Cap wall over thread', min: 0.4, max: 1.6, step: 0.05, d: 0.90 },
  { g: 'cap', n: 'capProfilePow', l: 'Cap outer curve', min: 0.5, max: 6, step: 0.1, d: 1.6 },
  { g: 'cap', n: 'capTopLand', l: 'Cap outer extra', min: 0, max: 3, step: 0.1, d: 0 },
  { g: 'cap', n: 'capHoleClear', l: 'Cap hole clear (H)', min: 0, max: 2, step: 0.1, d: 0.7 },
  { g: 'el', n: 'stemD', l: 'Stem Ø (electric)', min: 6, max: 16, step: 0.1, d: 11 },
  { g: 'el', n: 'stemClear', l: 'Stem clearance', min: 0, max: 0.5, step: 0.05, d: 0.2 },
  { g: 'el', n: 'socketDepth', l: 'Socket depth', min: 8, max: 28, step: 1, d: 18 },
  { g: 'el', n: 'stemFlat', l: 'Stem flat', min: 0, max: 3, step: 0.1, d: 0 },
  { g: 'q', n: 'threadN', l: 'Mesh quality (nodes/turn)', min: 36, max: 160, step: 4, d: 72 },
];
const GROUPS = { main: null, adv: 'Advanced head / handle', cap: 'Cap', el: 'Electric socket (placeholder)', q: 'Quality' };
const vals = Object.fromEntries(SPEC.map((s) => [s.n, s.d]));
const explode = { v: 22 };
// Cap rim / ?cap= = wall over the thread of the tapered open collar (no front face). 0.90 mm = print/magic-stick-cap-v5.1.stl.
const CAP_RIM_MIN = 0.4, CAP_RIM_MAX = 1.6, CAP_RIM_DEFAULT = 0.90;
vals.capRim = CAP_RIM_DEFAULT;
const capRimOf = () => Number(vals.capRim ?? CAP_RIM_DEFAULT);
function syncCapRimUI() {
  const v = Math.round(capRimOf() * 100) / 100;
  const r = $('#r_capRim'), n = $('#n_capRim');
  if (r) r.value = v; if (n && document.activeElement !== n) n.value = v;
  const wR = $('#r_capWallMin'), wN = $('#n_capWallMin');
  if (wR) wR.value = v; if (wN && document.activeElement !== wN) wN.value = v;
}
function setCapRim(v) {
  v = Math.min(CAP_RIM_MAX, Math.max(CAP_RIM_MIN, Number(v)));
  if (!isFinite(v)) return;
  vals.capRim = Math.round(v * 100) / 100;
  vals.capWallMin = vals.capRim;
  // Wall floors the tip rim only; the outer taper stays Ø13.3 -> Ø11.6.
  syncCapRimUI();
  schedule();
}

// ---------- Kotlin/Wasm ----------
let K = null, io = null, wasmMem = null;
async function loadKotlin() {
  if (typeof WebAssembly === 'undefined') throw new Error('WebAssembly unavailable');
  K = await import('./kotlin/miswak.mjs');
  io = await import('./kotlin/miswak.import-object.mjs');
  wasmMem = io.importObject.intrinsics.memory; // avoids the deprecated `memory` re-export proxy
}

function build(kind) {
  for (const s of SPEC) if (!s.ui) K.setParam(s.n, Number(vals[s.n]));
  K.setParam('capRim', Number(vals.capRim ?? CAP_RIM_DEFAULT));
  const t0 = performance.now();
  K.generate(kind);
  let pos, idx;
  K.copyOut((pv, nf, pi, ni) => {
    pos = new Float32Array(wasmMem.buffer, pv, nf).slice();
    idx = new Int32Array(wasmMem.buffer, pi, ni).slice();
  });
  const info = JSON.parse(K.infoJson());
  info.ms = performance.now() - t0;
  return { kind, pos, idx, info };
}

// ---------- three.js scene ----------
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14161a);
const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 2000);
camera.up.set(0, 0, 1);
camera.position.set(220, -260, 150);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x303038, 1.1); scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(150, -200, 250); scene.add(key);
const rim = new THREE.DirectionalLight(0x88aaff, 0.9); rim.position.set(-200, 150, 50); scene.add(rim);
const fill = new THREE.DirectionalLight(0xfff2e4, 0); fill.position.set(-40, 180, 80); scene.add(fill);
const grid = new THREE.GridHelper(200, 20, 0x39404c, 0x262b34); grid.rotation.x = Math.PI / 2; scene.add(grid);
const group = new THREE.Group(); scene.add(group);
const matBody = new THREE.MeshStandardMaterial({ color: 0xd9b27a, roughness: 0.55, metalness: 0.05 });
const matCap = new THREE.MeshStandardMaterial({ color: 0x6fa8dc, roughness: 0.45, metalness: 0.05 });
// v5.3 colourways (shaft = adapter, top = cap) + a procedural miswak stick (Salvadora persica twig) seated in the bore
// sand + green hex values stay as they were; extra ways are for the shop and ?colour=
const COLOURWAYS = {
  sand: { body: 0xd9b27a, cap: 0x6fa8dc, label: 'Sand shaft + blue cap' },
  green: { body: 0x2f9e4f, cap: 0xf06a1a, label: 'Green shaft + orange cap' },
  forest: { body: 0x394b3a, cap: 0xf9b47f, label: 'Forest shaft + peach cap' },
  rose: { body: 0xc0566a, cap: 0xcc96f8, label: 'Rose shaft + lilac cap' },
  tangerine: { body: 0xff7a00, cap: 0xfdc0f3, label: 'Tangerine shaft + blossom cap' },
  mint: { body: 0xacd4b8, cap: 0xb6a72a, label: 'Mint shaft + olive cap' },
  ice: { body: 0xc5dffe, cap: 0x560040, label: 'Ice shaft + plum cap' },
  mustard: { body: 0xd6c668, cap: 0xba4c38, label: 'Mustard shaft + brick cap' },
  sky: { body: 0x66adff, cap: 0x205638, label: 'Sky shaft + pine cap' },
  lemon: { body: 0xffdb00, cap: 0xfdb1f0, label: 'Lemon shaft + bubblegum cap' },
  lavender: { body: 0xb6b1df, cap: 0x006e6e, label: 'Lavender shaft + teal cap' },
};
function setColourway(k) {
  const c = COLOURWAYS[k] || COLOURWAYS.sand;
  matBody.color.setHex(c.body); matCap.color.setHex(c.cap);
  colourway.k = COLOURWAYS[k] ? k : 'sand';
  const sel = $('#colourway'); if (sel && COLOURWAYS[colourway.k]) sel.value = colourway.k;
}
const colourway = { k: 'sand' };
const studio = { on: false, ground: null };
function setStudio(on) {
  studio.on = !!on;
  grid.visible = !studio.on;
  scene.background.setHex(studio.on ? 0xd9d4cc : 0x14161a);
  renderer.toneMapping = studio.on ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
  renderer.toneMappingExposure = studio.on ? 1.06 : 1;
  renderer.shadowMap.enabled = studio.on;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if (studio.on) {
    hemi.color.setHex(0xfff4e8); hemi.groundColor.setHex(0xc4b9a8); hemi.intensity = 1.05;
    key.color.setHex(0xffffff); key.intensity = 2.35; key.position.set(90, -200, 240);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 10; key.shadow.camera.far = 600;
    key.shadow.camera.left = -140; key.shadow.camera.right = 140;
    key.shadow.camera.top = 140; key.shadow.camera.bottom = -140;
    key.shadow.bias = -0.0005;
    rim.color.setHex(0xfff8f0); rim.intensity = 0.65; rim.position.set(-180, 120, 90);
    fill.intensity = 0.5;
    if (!studio.ground) {
      studio.ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.ShadowMaterial({ opacity: 0.2 }));
      studio.ground.receiveShadow = true;
      scene.add(studio.ground);
    }
    studio.ground.visible = true;
  } else {
    hemi.color.setHex(0xdfe8ff); hemi.groundColor.setHex(0x303038); hemi.intensity = 1.1;
    key.color.setHex(0xffffff); key.intensity = 2.2; key.position.set(150, -200, 250); key.castShadow = false;
    rim.color.setHex(0x88aaff); rim.intensity = 0.9; rim.position.set(-200, 150, 50);
    fill.intensity = 0;
    if (studio.ground) studio.ground.visible = false;
  }
  applyStudioShadows();
  key.shadow.camera.updateProjectionMatrix();
}
function applyStudioShadows() {
  for (const mesh of group.children) {
    if (mesh.isMesh) { mesh.castShadow = studio.on; mesh.receiveShadow = studio.on; }
  }
}
const matStick = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 });
const matFibre = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
function rng32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Port of render/miswak_stick.py. Model frame (mm): axis +X from the head axis (xe,ye,ze); bottom of the stick = bore bottom.
function buildStick(xe, ye, ze, D, stubLen, boreDepth, capTopX, exposed = 8) {
  const rnd = rng32(7), R = D / 2, x0 = xe + stubLen - boreDepth;
  const exp = Math.max(0, Number(exposed) || 0);
  // Keep a short bristle tuft even at exposed=0 (just a frayed tip at the cap mouth); shrink it for short sticks.
  const bristleLen = Math.min(10, Math.max(3, exp * 0.45 + 3));
  const uEnd = capTopX - x0 + exp, uBody = Math.max(capTopX - x0 + 0.4, uEnd - bristleLen + 2), capU = capTopX - x0;
  const nu = Math.floor(uBody / 0.25) + 1, nth = 40, P = [], C = [], F = [];
  const cy = (u) => sstep(capU + 1, capU + 9, u) * (0.18 * Math.sin(u * 0.11 + 0.6)), cz = (u) => sstep(capU + 1, capU + 9, u) * (0.14 * Math.sin(u * 0.09 + 2.0));
  const p1 = rnd() * 6.28, p2 = rnd() * 6.28;
  for (let i = 0; i < nu; i++) {
    const u = Math.min(i * 0.25, uBody);
    const r0 = R * (1 - 0.035 * u / uEnd) * (1 - 0.10 * sstep(uBody - 3.5, uBody, u));
    for (let j = 0; j < nth; j++) {
      const th = 2 * Math.PI * j / nth;
      const r = r0 + 0.03 * Math.sin(7 * th + p1 + 0.012 * u) + 0.02 * Math.sin(13 * th + p2) + 0.012 * Math.sin(23 * th + 0.2 * u);
      P.push(x0 + u, ye + cy(u) + r * Math.cos(th), ze + cz(u) + r * Math.sin(th));
      const peel = sstep(0.05, 0.95, Math.min(1, Math.max(0, sstep(capU + 5, capU + 12, u) + 0.25 * Math.sin(5 * th + u * 0.5))));
      const st = 0.5 + 0.3 * Math.sin(9 * th + p1) + 0.2 * Math.sin(17 * th + 0.4 * u), g = 0.5 + 0.5 * Math.sin(3 * th + u * 1.3);
      const b = [0.72 - 0.18 * st, 0.54 - 0.16 * st, 0.33 - 0.11 * st], w = [0.86 - 0.10 * g, 0.70 - 0.12 * g, 0.47 - 0.11 * g];
      for (let k = 0; k < 3; k++) C.push(b[k] * (1 - peel) + w[k] * peel);
    }
  }
  for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nth; j++) {
    const a = i * nth + j, b = i * nth + (j + 1) % nth, c = (i + 1) * nth + j, d = (i + 1) * nth + (j + 1) % nth; F.push(a, c, b, b, c, d);
  }
  const lin = (c) => c.map((v) => Math.pow(v, 2.2)); // vertex colours are linear in three.js
  const toGeo = (pos, col, idx) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const bodyGeo = toGeo(P, lin(C), F);
  // fibres: frayed bristles fanning out of the end
  const BP = [], BC = [], BF = [], u0 = uBody - 1.2, seg = 12, sides = 4, nS = 260;
  for (let s = 0; s < nS; s++) {
    const a0 = rnd() * 6.283, r0 = s > nS * 0.55 ? R * (0.55 + 0.33 * rnd()) : R * 0.8 * Math.sqrt(rnd());
    const L = (uEnd - u0) * (0.7 + 0.33 * rnd()), fan = 0.15 + 0.4 * rnd(), curl = (rnd() - 0.5) * 1.4, lean = (rnd() - 0.5) * 0.3, rad = 0.09 + 0.045 * rnd(), shade = 0.88 + 0.18 * rnd();
    const pts = [];
    for (let k = 0; k <= seg; k++) {
      const t = k / seg, uu = u0 + L * t, rr = r0 * (1 + fan * Math.pow(t, 1.4)), an = a0 + 0.1 * t * curl;
      pts.push([x0 + uu, ye + cy(Math.min(uu, uBody)) + rr * Math.cos(an) + lean * t * t, ze + cz(Math.min(uu, uBody)) + rr * Math.sin(an)]);
    }
    const base = BP.length / 3;
    for (let k = 0; k <= seg; k++) {
      const rk = rad * (1 - 0.65 * Math.pow(k / seg, 1.5)) + 0.01, t = k / seg;
      for (let q = 0; q < sides; q++) { const ph = 2 * Math.PI * q / sides; BP.push(pts[k][0], pts[k][1] + rk * Math.cos(ph), pts[k][2] + rk * Math.sin(ph)); BC.push(...lin([(0.82 + 0.08 * t) * shade, (0.68 + 0.10 * t) * shade, (0.46 + 0.09 * t) * shade])); }
    }
    for (let k = 0; k < seg; k++) for (let q = 0; q < sides; q++) { const a = base + k * sides + q, b = base + k * sides + (q + 1) % sides, c = base + (k + 1) * sides + q, d = base + (k + 1) * sides + (q + 1) % sides; BF.push(a, c, b, b, c, d); }
  }
  return { body: bodyGeo, fibres: toGeo(BP, BC, BF) };
}
const miswakOpt = { on: true, exposed: 8 };  // exposed = mm of stick past the cap (diameter stays MISWAK_D / bore Ø5)
const stick = { geo: null, key: '', shown: false };

// The print cap (CAD STL) is shown and downloaded as-is while every cap-shaping input is at its default;
// the Kotlin heightfield cap samples the slim dashes too coarsely to stand in for it.
const CAP_STL_URL = 'print/magic-stick-cap-v5.1.stl';
const CAP_INPUTS = new Set(['threadPitch', 'threadClear', 'headD', 'threadLen', 'coneAngle', 'coneBaseR', 'fingerTipR']);
const capStl = { bytes: null, geo: null, ext: null, vol: 0 };
async function loadCapStl() {
  try {
    const r = await fetch(CAP_STL_URL);
    if (!r.ok) return;
    const bytes = new Uint8Array(await r.arrayBuffer()), dv = new DataView(bytes.buffer);
    const n = dv.getUint32(80, true), pos = new Float32Array(n * 9);
    let vol = 0;
    for (let i = 0, o = 84, p = 0; i < n; i++, o += 2) {
      o += 12;
      for (let k = 0; k < 9; k++, p++, o += 4) pos[p] = dv.getFloat32(o, true);
      const q = p - 9, [ax, ay, az, bx, by, bz, cx, cy, cz] = pos.subarray(q, q + 9);
      vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    }
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.computeBoundingBox();
    const b = g.boundingBox;
    g.translate(-(b.min.x + b.max.x) / 2, -(b.min.y + b.max.y) / 2, -b.min.z);
    capStl.ext = b.getSize(new THREE.Vector3());
    capStl.vol = Math.abs(vol);
    g = toCreasedNormals(g, THREE.MathUtils.degToRad(38));
    g.computeBoundingBox();
    capStl.geo = g; capStl.bytes = bytes;
  } catch (e) { console.warn('cap STL not loaded', e); }
}
function capIsPrintFile(part) {
  if (!capStl.geo || !part || part.kind !== 'cap') return false;
  if (Math.abs(capRimOf() - CAP_RIM_DEFAULT) > 1e-6) return false;
  for (const s of SPEC) if ((s.g === 'cap' || CAP_INPUTS.has(s.n)) && Number(vals[s.n]) !== Number(s.d)) return false;
  const b = part.info.bounds, e = [b[3] - b[0], b[4] - b[1], b[5] - b[2]];
  return Math.abs(e[0] - capStl.ext.x) < 0.02 && Math.abs(e[1] - capStl.ext.y) < 0.02 && Math.abs(e[2] - capStl.ext.z) < 0.02
    && Math.abs(part.info.volume - capStl.vol) / capStl.vol < 0.005;
}

function toGeometry(part) {
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(part.pos, 3));
  g.setIndex(new THREE.BufferAttribute(part.idx, 1));
  g = toCreasedNormals(g, THREE.MathUtils.degToRad(38));
  g.computeBoundingBox();
  return g;
}

let mode = 'manual';
let variant = 'manual';
const cache = {};
let current = {};
let framed = false;

function capMatrix(head, cap, exploded) {
  const xe = head.info.xe, ye = head.info.ye, ze = head.info.ze;
  const dX = cap.info.capDelta, al = cap.info.capAlpha;
  // cap local (x,y,z) -> model (z, y, -x), spun by capAlpha about the head axis (+X), moved onto the thread
  const B = new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1);
  const R = new THREE.Matrix4().makeRotationX(al);
  const T = new THREE.Matrix4().makeTranslation(xe + dX + (exploded ? explode.v : 0), ye, ze);
  return T.multiply(R).multiply(B);
}

function partsFor(m) {
  if (m === 'manual' || m === 'electric') return [m];
  if (m === 'cap') return ['cap'];
  return [variant, 'cap'];
}

let pending = null, timer = 0;
function schedule() { clearTimeout(timer); timer = setTimeout(refresh, 60); }

function refresh() {
  if (!K) return;
  try {
    const kinds = partsFor(mode);
    const needed = new Set([...kinds, 'manual', 'electric', 'cap']); // keep exports current
    for (const k of needed) if (kinds.includes(k) || !cache[k]) { /* build lazily below */ }
    for (const k of kinds) cache[k] = build(k);
    for (const k of ['manual', 'electric', 'cap']) if (!kinds.includes(k)) delete cache[k]; // stale
    render();
  } catch (e) { console.error(e); status('error: ' + e.message, true); }
}

function render() {
  while (group.children.length) { const o = group.children.pop(); if (o.material !== matStick && o.material !== matFibre && o.geometry !== capStl.geo) o.geometry.dispose(); }
  const kinds = partsFor(mode);
  current = {};
  let tris = 0, ms = 0;
  for (const k of kinds) {
    const part = cache[k]; tris += part.info.triangles; ms += part.info.ms;
    const mesh = new THREE.Mesh(k === 'cap' && capIsPrintFile(part) ? capStl.geo : toGeometry(part), k === 'cap' ? matCap : matBody);
    if ((mode === 'assembled' || mode === 'exploded') && k === 'cap') {
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(capMatrix(cache[variant], part, mode === 'exploded'));
    }
    group.add(mesh); current[k] = part;
  }
  // miswak stick: only with the manual adapter (the electric socket has a placeholder bore)
  const hk = (mode === 'manual' || ((mode === 'assembled' || mode === 'exploded') && variant === 'manual')) ? cache.manual : null;
  if (miswakOpt.on && hk) {
    const hi = hk.info, ci = cache.cap && (mode === 'assembled' || mode === 'exploded') ? cache.cap.info : null;
    const fT = hi.fingerTipR || vals.fingerTipR, stubLen = vals.threadLen + (vals.coneBaseR - fT) / Math.tan(THREE.MathUtils.degToRad(vals.coneAngle));
    const capH = ci ? ci.bounds[5] - ci.bounds[2] : 6.9, capTop = hi.xe + (ci ? ci.capDelta : 0.5) + capH;
    const key = [hi.xe, hi.ye, hi.ze, vals.miswakD, stubLen, vals.boreDepth, capTop, miswakOpt.exposed].map((v) => (+v).toFixed(2)).join();
    if (!stick.geo || stick.key !== key) {
      if (stick.geo) { stick.geo.body.dispose(); stick.geo.fibres.dispose(); }
      stick.geo = buildStick(hi.xe, hi.ye, hi.ze, Number(vals.miswakD), stubLen, Number(vals.boreDepth), capTop, miswakOpt.exposed);
      stick.key = key;
    }
    group.add(new THREE.Mesh(stick.geo.body, matStick), new THREE.Mesh(stick.geo.fibres, matFibre));
    stick.shown = true;
  } else stick.shown = false;
  applyStudioShadows();
  const box = new THREE.Box3().setFromObject(group);
  if (studio.on && studio.ground && !box.isEmpty()) studio.ground.position.z = box.min.z - 0.15;
  if (!framed) {
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()).length();
    controls.target.copy(c);
    const dist = (box.getSize(new THREE.Vector3()).length() / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.15;
    camera.position.copy(c).add(new THREE.Vector3(0.9, -1.2, 0.55).normalize().multiplyScalar(dist));
    framed = true;
  }
  grid.position.z = box.min.z - 0.01;
  updateClip();
  const lines = [];
  for (const k of kinds) {
    const i = cache[k].info, b = i.bounds;
    lines.push(`${k}: ${i.triangles.toLocaleString()} tris, ${(i.volume / 1000).toFixed(2)} cm³, built in ${i.ms.toFixed(0)} ms`,
      `  size ${(b[3] - b[0]).toFixed(1)} × ${(b[4] - b[1]).toFixed(1)} × ${(b[5] - b[2]).toFixed(1)} mm (x,y,z model)`,
      `  closed surface: ${i.boundaryEdges === 0 && i.nonManifoldEdges === 0 && i.orientationErrors === 0 ? 'yes (watertight, consistent)' : 'NO — ' + i.boundaryEdges + ' open / ' + i.nonManifoldEdges + ' non-manifold'}`);
    if (k !== 'cap' && (i.headD !== vals.headD || Math.abs(i.fingerTipR - vals.fingerTipR) > 1e-6)) lines.push(`  effective head Ø ${i.headD.toFixed(2)}, finger tip R ${i.fingerTipR.toFixed(2)} (auto-fitted to the bore)`);
  }
  $('#info').textContent = lines.join('\n');
  updateFit();
  status(`Kotlin/Wasm · ${tris.toLocaleString()} triangles · ${ms.toFixed(0)} ms`);
  window.__ready = true;
}

// ---------- preset views (front = looking down the head axis, -X; side = bend plane, from -Y) ----------
const VIEWS = { front: [1, 0, 0], side: [0, -1, 0], iso: [0.9, -1.2, 0.55] };
function setView(name) {
  const box = new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const dist = (box.getSize(new THREE.Vector3()).length() / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.15;
  controls.target.copy(c);
  camera.position.copy(c).add(new THREE.Vector3(...VIEWS[name]).normalize().multiplyScalar(dist));
  camera.up.set(0, 0, 1); camera.lookAt(c); controls.update();
  document.querySelectorAll('#views button').forEach((x) => x.classList.toggle('on', x.dataset.view === name));
}
function frameHero() {
  const box = new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const dist = (Math.max(size.x, size.z) / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.18;
  controls.enableDamping = false;
  controls.target.copy(c);
  camera.up.set(0.12, -0.18, 1);
  camera.position.copy(c).add(new THREE.Vector3(0.95, -1.25, 0.72).normalize().multiplyScalar(dist));
  camera.lookAt(c); controls.update();
}
function frameClose() {
  const box = new THREE.Box3();
  const meshes = group.children.filter((m) => m.isMesh);
  // cap (matrix locked onto the head) plus the stick if it's shown
  const cap = meshes.find((m) => m.matrixAutoUpdate === false);
  const extras = meshes.filter((m) => m.material === matStick || m.material === matFibre);
  const focus = cap ? [cap, ...extras] : meshes;
  for (const m of focus) box.expandByObject(m);
  if (box.isEmpty()) box.setFromObject(group);
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const dist = (size.length() / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 1.22;
  controls.enableDamping = false;
  controls.target.copy(c);
  camera.up.set(0, 0, 1);
  camera.position.copy(c).add(new THREE.Vector3(0.22, -1.38, 0.18).normalize().multiplyScalar(dist * 0.92));
  camera.lookAt(c); controls.update();
}

function resize() {
  const v = $('#view'), w = v.clientWidth, h = v.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
(function loop() { controls.update(); renderer.render(scene, camera); requestAnimationFrame(loop); })();

// ---------- fit test panel (analytic checks computed in Kotlin) ----------
const fit = { tol: 0 };
function updateFit() {
  if (!K) return;
  for (const s of SPEC) if (!s.ui) K.setParam(s.n, Number(vals[s.n]));
  const el = (mode === 'electric') || ((mode === 'assembled' || mode === 'exploded') && variant === 'electric');
  const rows = JSON.parse(K.fitCheckJson(fit.tol, el));
  const worst = Math.max(...rows.map((r) => r.s));
  const name = ['PASS', 'CHECK', 'FAIL'][worst];
  $('#fitSummary').className = 'badge s' + worst;
  $('#fitSummary').textContent = name;
  let g = '', h = '';
  for (const r of rows) {
    if (r.g !== g) { g = r.g; h += `<tr class="grp"><td colspan="2">${g}</td></tr>`; }
    h += `<tr class="s${r.s}"><td><span class="dot"></span>${r.l}<div class="note">${r.n}</div></td><td class="v">${r.v}</td></tr>`;
  }
  $('#fitTable').innerHTML = h;
  window.__fit = rows;
}

// ---------- section plane (cut through the bend plane / head axis) ----------
const clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
renderer.localClippingEnabled = true;
function setSection(on) {
  for (const m of [matBody, matCap, matStick, matFibre]) { m.clippingPlanes = on ? [clipPlane] : []; m.side = on ? THREE.DoubleSide : THREE.FrontSide; m.needsUpdate = true; }
  section.on = on;
  updateClip();
}
const section = { on: false };
function updateClip() {
  const h = cache[variant] || cache.manual || cache.electric;
  const ye = mode === 'cap' ? 0 : (h ? h.info.ye : 0);
  clipPlane.constant = -ye; // keep y >= ye: the cut face looks at the default camera (-y side)
}

// ---------- UI ----------
function makeUI() {
  const host = $('#controls');
  const groups = {};
  for (const g of Object.keys(GROUPS)) {
    let el;
    if (GROUPS[g]) { el = document.createElement('details'); el.innerHTML = `<summary>${GROUPS[g]}</summary>`; }
    else el = document.createElement('div');
    host.appendChild(el); groups[g] = el;
  }
  for (const s of SPEC) {
    const c = document.createElement('div'); c.className = 'ctl';
    if (s.type === 'select') {
      c.innerHTML = `<div class="top"><label>${s.l}</label><select id="p_${s.n}">${s.opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></div>`;
      groups[s.g].appendChild(c);
      c.querySelector('select').addEventListener('change', (e) => {
        vals[s.n] = Number(e.target.value);
        if (s.n === 'size') applySize(vals.size);
        schedule();
      });
    } else {
      c.innerHTML = `<div class="top"><label>${s.l}</label><input type="number" id="n_${s.n}" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.d}"></div><input type="range" id="r_${s.n}" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.d}">`;
      groups[s.g].appendChild(c);
      const r = c.querySelector('[type=range]'), n = c.querySelector('[type=number]');
      const set = (v) => { if (!isFinite(v)) return; vals[s.n] = v; r.value = v; if (document.activeElement !== n) n.value = v; if (s.n === 'capWallMin') { setCapRim(v); return; } if (['capOdTop','capOdBase','miswakD','capHoleClear'].includes(s.n)) syncCapRimUI(); schedule(); };
      r.addEventListener('input', () => { n.value = r.value; set(Number(r.value)); });
      n.addEventListener('input', () => set(Number(n.value)));
    }
  }
  // exploded distance
  const c = document.createElement('div'); c.className = 'ctl';
  c.innerHTML = `<div class="top"><label>Exploded distance (mm)</label><span id="exv">22</span></div><input type="range" min="5" max="60" step="1" value="22">`;
  c.querySelector('input').addEventListener('input', (e) => { explode.v = Number(e.target.value); $('#exv').textContent = explode.v; if (mode === 'exploded') render(); });
  c.id = 'exRow'; c.style.display = 'none'; $('#variantRow').after(c);

  document.querySelectorAll('#views button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  document.querySelectorAll('#modes button').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    document.querySelectorAll('#modes button').forEach((x) => x.classList.toggle('on', x === b));
    $('#variantRow').style.display = (mode === 'assembled' || mode === 'exploded') ? '' : 'none';
    $('#exRow').style.display = mode === 'exploded' ? '' : 'none';
    framed = false; refresh();
  }));
  $('#variant').addEventListener('change', (e) => { variant = e.target.value; framed = false; refresh(); });
  $('#reset').addEventListener('click', () => {
    for (const s of SPEC) { vals[s.n] = s.d; const r = $('#r_' + s.n), n = $('#n_' + s.n), p = $('#p_' + s.n); if (r) { r.value = s.d; n.value = s.d; } if (p) p.value = s.d; }
    vals.capRim = CAP_RIM_DEFAULT;
    syncCapRimUI();
    refresh();
  });
  $('#dlMain').addEventListener('click', () => download(mode === 'electric' || (variant === 'electric' && (mode === 'assembled' || mode === 'exploded')) ? 'electric' : 'manual'));
  $('#dlCap').addEventListener('click', () => download('cap'));
  const tr = $('#tol'), tv = $('#tolv');
  tr.addEventListener('input', () => { fit.tol = Number(tr.value); tv.textContent = (fit.tol > 0 ? '+' : fit.tol < 0 ? '−' : '±') + Math.abs(fit.tol).toFixed(2); updateFit(); });
  $('#section').addEventListener('change', (e) => setSection(e.target.checked));
  $('#miswak').addEventListener('change', (e) => { miswakOpt.on = e.target.checked; $('#stickLenRow').style.display = miswakOpt.on ? '' : 'none'; render(); });
  const colourSel = $('#colourway');
  if (colourSel) {
    colourSel.innerHTML = Object.entries(COLOURWAYS).map(([k, c]) => `<option value="${k}">${c.label}</option>`).join('');
    colourSel.value = colourway.k;
    colourSel.addEventListener('change', (e) => setColourway(e.target.value));
  }
  const setExposed = (v) => {
    v = Math.min(80, Math.max(0, Number(v)));
    if (!isFinite(v)) return;
    miswakOpt.exposed = v;
    const r = $('#r_stickLen'), n = $('#n_stickLen');
    if (r) r.value = v; if (n && document.activeElement !== n) n.value = v;
    render();
  };
  $('#r_stickLen').addEventListener('input', (e) => { $('#n_stickLen').value = e.target.value; setExposed(e.target.value); });
  $('#n_stickLen').addEventListener('input', (e) => setExposed(e.target.value));
  $('#r_capRim').addEventListener('input', (e) => { $('#n_capRim').value = e.target.value; setCapRim(e.target.value); });
  $('#n_capRim').addEventListener('input', (e) => setCapRim(e.target.value));
}

function applySize(i) {
  const z = SIZES[i]; if (!z) return;
  for (const n of ['handleDBottom', 'neckD']) { vals[n] = z[n]; const r = $('#r_' + n), x = $('#n_' + n); if (r) { r.value = z[n]; x.value = z[n]; } }
}
function sizeTag() {
  for (const i in SIZES) if (SIZES[i].handleDBottom === Number(vals.handleDBottom) && SIZES[i].neckD === Number(vals.neckD)) return SIZES[i].k;
  return 'custom';
}

// ---------- binary STL (print orientation as in the Python generator) ----------
function stlBytes(part) {
  const { pos, idx, kind } = part;
  const nv = pos.length / 3, P = new Float64Array(pos.length);
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (kind === 'cap') { P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; }
    else { P[i * 3] = x; P[i * 3 + 1] = -z; P[i * 3 + 2] = y; } // rotate 90° about X: lay the part flat, handle along +Y
  }
  const mn = [Infinity, Infinity, Infinity];
  for (let i = 0; i < nv; i++) for (let a = 0; a < 3; a++) mn[a] = Math.min(mn[a], P[i * 3 + a]);
  const nt = idx.length / 3, buf = new ArrayBuffer(84 + nt * 50), dv = new DataView(buf);
  const hdr = `miswak adapter ${kind} - Kotlin/Wasm generator`; for (let i = 0; i < hdr.length && i < 80; i++) dv.setUint8(i, hdr.charCodeAt(i));
  dv.setUint32(80, nt, true);
  let o = 84;
  for (let t = 0; t < nt; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    dv.setFloat32(o, nx, true); dv.setFloat32(o + 4, ny, true); dv.setFloat32(o + 8, nz, true); o += 12;
    for (const k of [a, b, c]) { for (let q = 0; q < 3; q++) dv.setFloat32(o + q * 4, P[k + q] - mn[q], true); o += 12; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}
function download(kind) {
  try {
    const part = cache[kind] || build(kind);
    const printCap = kind === 'cap' && capIsPrintFile(part);
    const bytes = printCap ? capStl.bytes : stlBytes(part);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type: 'model/stl' }));
    a.download = printCap ? 'magic-stick-cap-v5.1.stl' : kind === 'cap' ? `magic-stick-cap-wall${capRimOf().toFixed(2)}mm.stl` : kind === 'manual' ? `manual_adapter_${sizeTag()}.stl` : `${kind}_adapter.stl`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (e) { status('STL export failed: ' + e.message, true); }
}

// ---------- boot ----------
resize(); makeUI(); $('#p_size').value = String(vals.size);
{ // ?size=S|M|L opens that size directly (isolated view links)
  const q = (new URLSearchParams(location.search).get('size') || '').toUpperCase();
  const i = Object.keys(SIZES).find((k) => SIZES[k].k === q);
  if (i !== undefined) { vals.size = Number(i); $('#p_size').value = i; applySize(vals.size); }
}
{ // ?colour=green|sand, ?miswak=0, ?stick=35 (exposed mm past the cap; shareable)
  const qp = new URLSearchParams(location.search), c = (qp.get('colour') || qp.get('color') || '').toLowerCase();
  if (COLOURWAYS[c]) { setColourway(c); $('#colourway').value = c; }
  if (qp.get('miswak') === '0') { miswakOpt.on = false; $('#miswak').checked = false; $('#stickLenRow').style.display = 'none'; }
  const st = qp.get('stick') ?? qp.get('exposed');
  if (st !== null && isFinite(Number(st))) {
    const v = Math.min(80, Math.max(0, Number(st)));
    miswakOpt.exposed = v;
    const r = $('#r_stickLen'), n = $('#n_stickLen');
    if (r) r.value = v; if (n) n.value = v;
  }
  const cap = qp.get('cap') ?? qp.get('rim');
  if (cap !== null && isFinite(Number(cap))) setCapRim(cap);
}
try {
  await Promise.all([loadKotlin(), loadCapStl()]);
  status('Kotlin/Wasm module loaded');
  refresh();
  window.miswak = { K, build, stlBytes, vals, refresh, get cache() { return cache; }, COLOURWAYS, setColourway, setStudio, frameHero, frameClose, scene, renderer, grid, group, miswakOpt, setStickLen: (v) => { const r = $('#r_stickLen'); r.value = v; r.dispatchEvent(new Event('input')); }, setCapRim, capRimOf, setSection: (on) => { $('#section').checked = on; setSection(on); }, setTol: (t) => { const r = $('#tol'); r.value = t; r.dispatchEvent(new Event('input')); }, setMode: (m) => document.querySelector(`#modes [data-mode=${m}]`).click(), setView, camera, controls };
} catch (e) {
  console.error(e);
  const f = $('#fallback'); f.hidden = false;
  f.innerHTML = `<div><h2>Could not start the Kotlin/Wasm module</h2><p>${e.message}</p><p>This page needs a browser with WebAssembly GC support: Chrome / Edge 119+, Firefox 120+, Safari 18.2+.</p></div>`;
  status('Wasm failed to load', true);
}
