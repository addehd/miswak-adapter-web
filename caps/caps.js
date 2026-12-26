import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { toCreasedNormals } from '../vendor/BufferGeometryUtils.js';

const $ = (s) => document.querySelector(s);
const status = (t, err = false) => {
  const e = $('#status');
  e.textContent = t;
  e.classList.toggle('err', err);
};

const COLOURWAYS = {
  forest: { body: 0x394b3a, cap: 0xf9b47f, label: 'Forest + peach' },
  sand: { body: 0xd9b27a, cap: 0x6fa8dc, label: 'Sand + blue' },
  rose: { body: 0xc0566a, cap: 0xcc96f8, label: 'Rose + lilac' },
  tangerine: { body: 0xff7a00, cap: 0xfdc0f3, label: 'Tangerine + blossom' },
  mint: { body: 0xacd4b8, cap: 0xb6a72a, label: 'Mint + olive' },
  ice: { body: 0xc5dffe, cap: 0x560040, label: 'Ice + plum' },
  mustard: { body: 0xd6c668, cap: 0xba4c38, label: 'Mustard + brick' },
  sky: { body: 0x66adff, cap: 0x205638, label: 'Sky + pine' },
  lemon: { body: 0xffdb00, cap: 0xfdb1f0, label: 'Lemon + bubblegum' },
  lavender: { body: 0xb6b1df, cap: 0x006e6e, label: 'Lavender + teal' },
};

function parseStl(buf) {
  const dv = new DataView(buf);
  const n = dv.getUint32(80, true);
  const pos = new Float32Array(n * 9);
  for (let i = 0, o = 84, p = 0; i < n; i++, o += 2) {
    o += 12;
    for (let k = 0; k < 9; k++, p++, o += 4) pos[p] = dv.getFloat32(o, true);
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g = toCreasedNormals(g, THREE.MathUtils.degToRad(38));
  g.computeBoundingBox();
  return g;
}

async function loadStl(url) {
  const r = await fetch(url + '?t=' + Date.now());
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return parseStl(await r.arrayBuffer());
}

// Print-frame STL (Z along the part) → model frame (head axis +X).
function printToModel() {
  const m = new THREE.Matrix4();
  m.makeRotationY(Math.PI / 2); // (x,y,z) → (z, y, −x)
  return m;
}

// --- stick (port of the viewer's Salvadora twig, axis +X) ---
function rng32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const sstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
function buildStick(x0, D, capFront, exposed = 8) {
  const rnd = rng32(7), R = D / 2;
  const exp = Math.max(0, Number(exposed) || 0);
  const bristleLen = Math.min(7, Math.max(2.4, exp * 0.32 + 2.4));
  const uEnd = capFront - x0 + exp;
  const uBody = Math.max(capFront - x0 + 0.4, uEnd - bristleLen + 2);
  const capU = capFront - x0;
  const nu = Math.floor(uBody / 0.25) + 1, nth = 40, P = [], C = [], F = [];
  const cy = (u) => sstep(capU + 1, capU + 9, u) * (0.18 * Math.sin(u * 0.11 + 0.6));
  const cz = (u) => sstep(capU + 1, capU + 9, u) * (0.14 * Math.sin(u * 0.09 + 2.0));
  const p1 = rnd() * 6.28, p2 = rnd() * 6.28;
  for (let i = 0; i < nu; i++) {
    const u = Math.min(i * 0.25, uBody);
    const r0 = R * (1 - 0.035 * u / uEnd) * (1 - 0.10 * sstep(uBody - 3.5, uBody, u));
    for (let j = 0; j < nth; j++) {
      const th = 2 * Math.PI * j / nth;
      const r = r0 + 0.03 * Math.sin(7 * th + p1 + 0.012 * u) + 0.02 * Math.sin(13 * th + p2) + 0.012 * Math.sin(23 * th + 0.2 * u);
      P.push(x0 + u, cy(u) + r * Math.cos(th), cz(u) + r * Math.sin(th));
      const peel = sstep(0.05, 0.95, Math.min(1, Math.max(0, sstep(capU + 5, capU + 12, u) + 0.25 * Math.sin(5 * th + u * 0.5))));
      const st = 0.5 + 0.3 * Math.sin(9 * th + p1) + 0.2 * Math.sin(17 * th + 0.4 * u), g = 0.5 + 0.5 * Math.sin(3 * th + u * 1.3);
      const b = [0.72 - 0.18 * st, 0.54 - 0.16 * st, 0.33 - 0.11 * st], w = [0.86 - 0.10 * g, 0.70 - 0.12 * g, 0.47 - 0.11 * g];
      for (let k = 0; k < 3; k++) C.push(b[k] * (1 - peel) + w[k] * peel);
    }
  }
  for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nth; j++) {
    const a = i * nth + j, b = i * nth + (j + 1) % nth, c = (i + 1) * nth + j, d = (i + 1) * nth + (j + 1) % nth;
    F.push(a, c, b, b, c, d);
  }
  const lin = (c) => c.map((v) => Math.pow(v, 2.2));
  const toGeo = (pos, col, idx) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const BP = [], BC = [], BF = [], u0 = uBody - 1.2, seg = 12, sides = 4, nS = 160;
  for (let s = 0; s < nS; s++) {
    const a0 = rnd() * 6.283, r0 = s > nS * 0.55 ? R * (0.45 + 0.28 * rnd()) : R * 0.72 * Math.sqrt(rnd());
    const L = (uEnd - u0) * (0.62 + 0.28 * rnd()), fan = 0.06 + 0.18 * rnd(), curl = (rnd() - 0.5) * 0.8, lean = (rnd() - 0.5) * 0.18, rad = 0.08 + 0.04 * rnd(), shade = 0.88 + 0.18 * rnd();
    const pts = [];
    for (let k = 0; k <= seg; k++) {
      const t = k / seg, uu = u0 + L * t, rr = r0 * (1 + fan * Math.pow(t, 1.4)), an = a0 + 0.1 * t * curl;
      pts.push([x0 + uu, cy(Math.min(uu, uBody)) + rr * Math.cos(an) + lean * t * t, cz(Math.min(uu, uBody)) + rr * Math.sin(an)]);
    }
    const base = BP.length / 3;
    for (let k = 0; k <= seg; k++) {
      const rk = rad * (1 - 0.65 * Math.pow(k / seg, 1.5)) + 0.01, t = k / seg;
      for (let q = 0; q < sides; q++) {
        const ph = 2 * Math.PI * q / sides;
        BP.push(pts[k][0], pts[k][1] + rk * Math.cos(ph), pts[k][2] + rk * Math.sin(ph));
        BC.push(...lin([(0.82 + 0.08 * t) * shade, (0.68 + 0.10 * t) * shade, (0.46 + 0.09 * t) * shade]));
      }
    }
    for (let k = 0; k < seg; k++) for (let q = 0; q < sides; q++) {
      const a = base + k * sides + q, b = base + k * sides + (q + 1) % sides, c = base + (k + 1) * sides + q, d = base + (k + 1) * sides + (q + 1) % sides;
      BF.push(a, c, b, b, c, d);
    }
  }
  return { body: toGeo(P, lin(C), F), fibres: toGeo(BP, BC, BF) };
}

// --- scene ---
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd9d4cc);
const camera = new THREE.PerspectiveCamera(28, 1, 0.4, 2000);
camera.up.set(0, 0, 1);
camera.position.set(40, -55, 22);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

const hemi = new THREE.HemisphereLight(0xfff4e8, 0xc4b9a8, 1.05);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(90, -200, 240);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.near = 10;
key.shadow.camera.far = 600;
key.shadow.camera.left = -140;
key.shadow.camera.right = 140;
key.shadow.camera.top = 140;
key.shadow.camera.bottom = -140;
key.shadow.bias = -0.0005;
scene.add(key);
const rim = new THREE.DirectionalLight(0xfff8f0, 0.65);
rim.position.set(-180, 120, 90);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xfff2e4, 0.5);
fill.position.set(-40, 180, 80);
scene.add(fill);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), new THREE.ShadowMaterial({ opacity: 0.18 }));
ground.receiveShadow = true;
scene.add(ground);

const group = new THREE.Group();
scene.add(group);

const matBody = new THREE.MeshStandardMaterial({ color: 0x394b3a, roughness: 0.55, metalness: 0.05 });
const matCap = new THREE.MeshStandardMaterial({ color: 0xf9b47f, roughness: 0.45, metalness: 0.05 });
const matStick = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 });
const matFibre = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, side: THREE.DoubleSide });

const state = {
  colour: 'forest',
  lock: 'locked',
  view: 'iso',
  miswak: false,
  exposed: 8,
  design: 0,
  manifest: null,
  handle: null,
  cache: {},
  stick: { geo: null, key: '' },
};

function setColourway(k) {
  const c = COLOURWAYS[k] || COLOURWAYS.forest;
  matBody.color.setHex(c.body);
  matCap.color.setHex(c.cap);
  state.colour = COLOURWAYS[k] ? k : 'forest';
  const sel = $('#colourway');
  if (sel) sel.value = state.colour;
}

function capFrontX(d) {
  return Number(d.seat) + Number(d.cap_len);
}

function placeCap(mesh, d, exploded) {
  const T = printToModel();
  const x = Number(d.seat) + (exploded ? Number(d.explode) || 12 : 0);
  const P = new THREE.Matrix4().makeTranslation(x, 0, 0);
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(P.multiply(T));
}

function placeHead(mesh) {
  mesh.matrixAutoUpdate = false;
  // overlap the neck face by 0.04 mm so the handle/head seam disappears
  const P = new THREE.Matrix4().makeTranslation(-0.04, 0, 0);
  mesh.matrix.copy(P.multiply(printToModel()));
}

async function ensureDesign(d) {
  if (state.cache[d.id]) return state.cache[d.id];
  const [head, cap] = await Promise.all([loadStl(d.head_file), loadStl(d.cap_file)]);
  state.cache[d.id] = { head, cap };
  return state.cache[d.id];
}

function render() {
  while (group.children.length) {
    const o = group.children.pop();
    if (o.material !== matStick && o.material !== matFibre && o.material !== matBody && o.material !== matCap) {
      o.geometry.dispose();
    }
  }
  const d = state.manifest.designs[state.design];
  const parts = state.cache[d.id];
  if (!parts || !state.handle) return;

  const handle = new THREE.Mesh(state.handle, matBody);
  handle.castShadow = handle.receiveShadow = true;
  group.add(handle);

  const head = new THREE.Mesh(parts.head, matBody);
  placeHead(head);
  head.castShadow = head.receiveShadow = true;
  group.add(head);

  const cap = new THREE.Mesh(parts.cap, matCap);
  placeCap(cap, d, state.lock === 'exploded');
  cap.castShadow = cap.receiveShadow = true;
  group.add(cap);

  if (state.miswak) {
    const x0 = Number(d.bore_start) || 1.7;
    const capTop = capFrontX(d);
    const key = [d.id, x0, capTop, state.exposed].join();
    if (!state.stick.geo || state.stick.key !== key) {
      if (state.stick.geo) {
        state.stick.geo.body.dispose();
        state.stick.geo.fibres.dispose();
      }
      state.stick.geo = buildStick(x0, 5, capTop, state.exposed);
      state.stick.key = key;
    }
    const sb = new THREE.Mesh(state.stick.geo.body, matStick);
    const sf = new THREE.Mesh(state.stick.geo.fibres, matFibre);
    sb.castShadow = sf.castShadow = true;
    group.add(sb, sf);
  }

  const box = new THREE.Box3().setFromObject(group);
  if (!box.isEmpty()) ground.position.z = box.min.z - 0.15;
}

const VIEWS = {
  front: { dir: [1, 0, 0], fov: 16, tight: true },
  side: { dir: [0, -1, 0], fov: 22, tight: true },
  iso: { dir: [0.82, -1.38, 0.36], fov: 20, tight: true },
};

function focusBox() {
  const box = new THREE.Box3();
  const cap = group.children.find((m) => m.material === matCap);
  const extras = group.children.filter((m) => m.material === matStick || m.material === matFibre);
  const head = group.children.find((m) => m.material === matBody && m.matrixAutoUpdate === false);
  const focus = [cap, head, ...extras].filter(Boolean);
  for (const m of focus) box.expandByObject(m);
  if (box.isEmpty()) box.setFromObject(group);
  return box;
}

function setView(name) {
  const v = VIEWS[name] || VIEWS.iso;
  state.view = name;
  const box = v.tight ? focusBox() : new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) return;
  const c = box.getCenter(new THREE.Vector3());
  const d = state.manifest.designs[state.design];
  const exploded = state.lock === 'exploded';
  const ex = exploded ? Number(d.explode) || 12 : 0;
  // Front view: look straight into the cap hole (head axis +X)
  if (name === 'front') {
    c.set(capFrontX(d) + 0.6 + ex, 0, 0);
  } else if (name === 'iso') {
    c.set(capFrontX(d) - 2.2 + ex * 0.45, 0, -0.6);
  } else if (name === 'side') {
    c.set(capFrontX(d) - 1.6 + ex * 0.45, 0, -0.4);
  }
  camera.fov = v.fov;
  camera.updateProjectionMatrix();
  const size = box.getSize(new THREE.Vector3());
  const half = name === 'front'
    ? Math.max(size.y, size.z) * 0.62
    : (exploded ? 12.5 : 8.2);
  const dist = half / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  controls.enableDamping = false;
  controls.target.copy(c);
  camera.up.set(0, 0, 1);
  camera.position.copy(c).add(new THREE.Vector3(...v.dir).normalize().multiplyScalar(dist * (name === 'front' ? 1.05 : 1.15)));
  camera.lookAt(c);
  controls.update();
  document.querySelectorAll('#views button').forEach((x) => x.classList.toggle('on', x.dataset.view === name));
  // keep studio lights aimed at the cap
  key.target.position.copy(c);
  fill.target.position.copy(c);
  rim.target.position.copy(c);
  [key, fill, rim].forEach((l) => { scene.add(l.target); l.target.updateMatrixWorld(); });
}

function fillDesigns() {
  const host = $('#designs');
  host.replaceChildren();
  state.manifest.designs.forEach((d, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.i = String(i);
    b.setAttribute('role', 'option');
    const od = d.front_od_design ?? d.front_od;
    const len = Number(d.cap_len);
    b.innerHTML = `<span class="n">${d.n}</span><span class="t">${d.name}</span><span class="d">Ø ${Number(od).toFixed(1)} · ${len.toFixed(1)} mm</span>`;
    b.addEventListener('click', () => selectDesign(i));
    host.appendChild(b);
  });
}

async function selectDesign(i) {
  const d = state.manifest.designs[i];
  if (!d) return;
  state.design = i;
  document.querySelectorAll('#designs button').forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === i));
  $('#d-num').textContent = String(d.n);
  $('#d-name').textContent = d.name;
  $('#d-sub').textContent = d.subtitle;
  $('#d-blurb').textContent = d.blurb;
  const od = d.front_od_design ?? d.front_od;
  $('#d-od').textContent = Number(od).toFixed(1) + ' mm';
  const lenEl = $('#d-len');
  if (lenEl) lenEl.textContent = Number(d.cap_len).toFixed(1) + ' mm';
  const a = $('#dl');
  a.href = d.cap_file;
  a.setAttribute('download', d.id + '-cap.stl');
  const h = $('#dl-head');
  if (h) { h.href = d.head_file; h.setAttribute('download', d.id + '-head.stl'); }
  try {
    await ensureDesign(d);
    render();
    setView(state.view);
    status(d.name + ' · watertight · Ø ' + Number(od).toFixed(1) + ' · ' + Number(d.cap_len).toFixed(1) + ' mm');
  } catch (e) {
    status(e.message, true);
  }
}

function resize() {
  const v = $('#view'), w = v.clientWidth, h = v.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
(function loop() {
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
})();

function wireUi() {
  document.querySelectorAll('#lock button').forEach((b) => b.addEventListener('click', () => {
    state.lock = b.dataset.lock;
    document.querySelectorAll('#lock button').forEach((x) => x.classList.toggle('on', x === b));
    render();
    setView(state.view);
  }));
  document.querySelectorAll('#views button').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
  $('#miswak').addEventListener('change', (e) => {
    state.miswak = e.target.checked;
    render();
    setView(state.view);
  });
  const sel = $('#colourway');
  sel.innerHTML = Object.entries(COLOURWAYS).map(([k, c]) => `<option value="${k}">${c.label}</option>`).join('');
  sel.value = state.colour;
  sel.addEventListener('change', (e) => setColourway(e.target.value));
}

try {
  const manifest = await (await fetch('manifest.json')).json();
  state.manifest = manifest;
  fillDesigns();
  wireUi();
  resize();
  setColourway('forest');
  state.handle = await loadStl(manifest.handle);
  const q = new URLSearchParams(location.search);
  const want = (q.get('cap') || q.get('design') || '').toLowerCase();
  const idx = manifest.designs.findIndex((d) => d.id === want || String(d.n) === want);
  if (q.get('lock') === 'exploded') {
    state.lock = 'exploded';
    document.querySelectorAll('#lock button').forEach((b) => b.classList.toggle('on', b.dataset.lock === 'exploded'));
  }
  if (q.get('view') && VIEWS[q.get('view')]) state.view = q.get('view');
  if ((q.get('colour') || q.get('color')) && COLOURWAYS[(q.get('colour') || q.get('color')).toLowerCase()]) {
    setColourway((q.get('colour') || q.get('color')).toLowerCase());
  }
  if (q.get('miswak') === '1') {
    state.miswak = true;
    $('#miswak').checked = true;
  } else {
    state.miswak = false;
    $('#miswak').checked = false;
  }
  await selectDesign(idx >= 0 ? idx : 0);
  window.__ready = true;
  window.caps = {
    state, scene, camera, controls, renderer, group, matBody, matCap,
    setColourway, setView, selectDesign, render,
    setLock: (k) => {
      state.lock = k;
      document.querySelectorAll('#lock button').forEach((b) => b.classList.toggle('on', b.dataset.lock === k));
      render();
      setView(state.view);
    },
    setMiswak: (on) => {
      state.miswak = !!on;
      $('#miswak').checked = !!on;
      render();
      setView(state.view);
    },
    designs: () => state.manifest.designs,
  };
} catch (e) {
  console.error(e);
  status('Could not load cap study: ' + e.message, true);
}
