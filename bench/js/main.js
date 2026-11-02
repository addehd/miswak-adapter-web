import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { STLExporter } from 'three/addons/STLExporter.js';
import { GLTFExporter } from 'three/addons/GLTFExporter.js';
import { DEFAULTS, LIMITS, buildBench, cutList, PART_COLORS } from './bench.js';

const SLIDERS = [
  ['length', 'Length (seat)'], ['depth', 'Depth (seat)'], ['height', 'Total height'],
  ['thickness', 'Board thickness'], ['shelfThickness', 'Shelf thickness'], ['shelfHeight', 'Shelf height (top)'],
  ['overhang', 'Seat overhang (ends)'], ['apronHeight', 'Apron height'],
];
const params = { ...DEFAULTS };

// ---------- renderer / scene ----------
const canvas = document.getElementById('c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
} catch (e) {
  window.__benchError?.('WebGL is not available in this browser, so the 3D bench cannot be shown. (' + e.message + ')');
  throw e;
}
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xf3ede3);
const persp = new THREE.PerspectiveCamera(30, 1, 10, 50000);
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 50000); // elevations (front/side/top)
let camera = persp;
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xfff6e8, 0x9a8466, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(-1100, 1800, 1300); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -1500, right: 1500, top: 1500, bottom: -1500, near: 100, far: 6000 });
sun.shadow.bias = -0.0005;
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), new THREE.ShadowMaterial({ opacity: 0.18 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const grid = new THREE.GridHelper(4000, 40, 0xcbbca5, 0xe0d5c4); grid.position.y = 0.5; scene.add(grid);

let bench = null, materials = null;
let exploded = false, explodeT = 0, showPlugs = true;

function rebuild() {
  if (bench) {
    scene.remove(bench.group);
    bench.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
  bench = buildBench(params, materials ? { materials } : {});
  materials = bench.materials;
  bench.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } if (o.name === 'plug') o.visible = showPlugs; });
  scene.add(bench.group);
  applyExplode();
  updateUI();
}

function applyExplode() {
  for (const k in bench.parts) {
    const p = bench.parts[k];
    p.object.position.copy(p.explode).multiplyScalar(explodeT);
  }
}

// ---------- views ----------
const VIEWS = {
  iso: [-1, 0.75, 1.25], front: [0, 0, 1], side: [-1, 0, 0], top: [0, 1, 0.0001], exploded: [-1, 0.95, 1.35],
};
const ORTHO = new Set(['front', 'side', 'top']);
function setView(name) {
  currentView = name;
  const box = new THREE.Box3().setFromObject(bench.group);
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const dir = new THREE.Vector3(...VIEWS[name]).normalize();
  const radius = size.length() / 2;
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  if (ORTHO.has(name)) {
    camera = ortho;
    // fit the projected extents with a margin
    const w = name === 'side' ? size.z : size.x, h = name === 'top' ? size.z : size.y;
    let halfH = Math.max(h / 2, w / 2 / aspect) * 1.3;
    Object.assign(ortho, { left: -halfH * aspect, right: halfH * aspect, top: halfH, bottom: -halfH, zoom: 1 });
    ortho.position.copy(center).addScaledVector(dir, radius * 6);
    ortho.near = 1; ortho.far = radius * 20;
  } else {
    camera = persp;
    const fovV = THREE.MathUtils.degToRad(persp.fov);
    // fit the 8 box corners into the frustum (works for wide desktops and portrait phones)
    const tanV = Math.tan(fovV / 2) / 1.12, tanH = tanV * aspect; // 12% margin
    const fwd = dir.clone().negate(), right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd);
    let dist = 0;
    for (let i = 0; i < 8; i++) {
      const c = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(center);
      const depth = c.dot(dir); // toward camera
      dist = Math.max(dist, depth + Math.abs(c.dot(right)) / tanH, depth + Math.abs(c.dot(up)) / tanV);
    }
    persp.position.copy(center).addScaledVector(dir, dist);
    persp.near = dist / 50; persp.far = dist * 20;
  }
  camera.updateProjectionMatrix();
  controls.object = camera;
  controls.target.copy(center);
  controls.update();
}

let currentView = 'iso', lastAspect = null;
function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false); persp.aspect = w / h; persp.updateProjectionMatrix();
    const a = w / h, refit = lastAspect === null || (lastAspect < 1) !== (a < 1); lastAspect = a;
    if (refit && bench) { setView(currentView); return; }
    if (camera === ortho) { const hh = (ortho.top - ortho.bottom) / 2; ortho.left = -hh * w / h; ortho.right = hh * w / h; ortho.updateProjectionMatrix(); }
  }
}
function frame() {
  resize();
  const target = exploded ? 1 : 0;
  if (Math.abs(explodeT - target) > 1e-3) { explodeT += (target - explodeT) * 0.15; applyExplode(); }
  else if (explodeT !== target) { explodeT = target; applyExplode(); }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ---------- UI ----------
const slidersEl = document.getElementById('sliders');
const inputs = {};
for (const [key, label] of SLIDERS) {
  const [min, max, step] = LIMITS[key];
  const row = document.createElement('div'); row.className = 'slider';
  row.innerHTML = `<label for="s-${key}">${label}</label><input type="range" id="s-${key}" min="${min}" max="${max}" step="${step}" value="${params[key]}"><output id="o-${key}">${params[key]}</output>`;
  slidersEl.appendChild(row);
  const input = row.querySelector('input');
  input.addEventListener('input', () => { params[key] = Number(input.value); row.querySelector('output').textContent = input.value; rebuild(); });
  inputs[key] = input;
}

const fmt = (n, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
function updateUI() {
  const cl = cutList(params), d = cl.derived;
  const sw = { 'Seat': PART_COLORS.seat, 'Side': PART_COLORS.side, 'Apron': PART_COLORS.apron, 'Lower': PART_COLORS.shelf };
  let h = '<tr><th>Part</th><th>Qty</th><th>L × W × T</th><th>Total</th></tr>';
  for (const r of cl.rows) {
    const c = sw[r.part.split(' ')[0]];
    h += `<tr><td><span class="swatch" style="background:${c}"></span>${r.part}${r.note ? `<br><small>${r.note}</small>` : ''}</td>
      <td class="n">${r.qty}</td><td class="n">${fmt(r.L)} × ${fmt(r.W)} × ${fmt(r.T)}</td>
      <td class="n">${fmt(r.totalLen, 2)} m<br><small>${fmt(r.area, 3)} m²</small></td></tr>`;
  }
  for (const r of cl.hardware) h += `<tr><td><span class="swatch" style="background:${PART_COLORS.plug}"></span>${r.part}</td><td class="n">${r.qty}</td><td></td><td></td></tr>`;
  h += `<tr class="tot"><td>Total timber</td><td></td><td class="n">${fmt(cl.totals.volume * 1000, 1)} dm³</td><td class="n">${fmt(cl.totals.totalLen, 2)} m<br><small>${fmt(cl.totals.area, 3)} m²</small></td></tr>`;
  document.getElementById('cutlist').innerHTML = h;
  document.getElementById('warnings').innerHTML = d.warnings.map((w) => `⚠ ${w}`).join('<br>');
  document.getElementById('dims').innerHTML =
    `${d.length} × ${d.depth} × ${d.height} mm · sides ${d.sideH} × ${d.sideD} · shelf ${d.inner} × ${d.shelfD} × ${d.shelfThickness} at ${d.shelfTop} · apron ${d.apronH}`;
}

document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
document.getElementById('explode').addEventListener('change', (e) => { exploded = e.target.checked; });
document.getElementById('plugs').addEventListener('change', (e) => { showPlugs = e.target.checked; rebuild(); });
document.getElementById('reset').addEventListener('click', () => {
  Object.assign(params, DEFAULTS);
  for (const k in inputs) { inputs[k].value = params[k]; document.getElementById('o-' + k).textContent = params[k]; }
  rebuild(); setView('iso');
});

// ---------- export ----------
function exportGroup() {
  // fresh, assembled copy without outline edges; mm units
  return buildBench(params, { edges: false, materials }).group;
}
function exportSTL() {
  const g = exportGroup(); g.updateMatrixWorld(true);
  return new STLExporter().parse(g, { binary: true }); // DataView, millimetres
}
function exportGLB() {
  const g = exportGroup();
  g.scale.setScalar(0.001); // glTF uses metres
  g.updateMatrixWorld(true);
  return new Promise((res, rej) => new GLTFExporter().parse(g, res, rej, { binary: true }));
}
function download(data, name, type) {
  const blob = new Blob([data], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const tag = () => `bench_${params.length}x${params.depth}x${params.height}`;
document.getElementById('stl').addEventListener('click', () => download(exportSTL(), tag() + '.stl', 'model/stl'));
document.getElementById('glb').addEventListener('click', async () => download(await exportGLB(), tag() + '.glb', 'model/gltf-binary'));

// ---------- start + small automation API (used by tools/render.mjs) ----------
rebuild();
resize();
setView('iso');
frame();
window.bench = {
  params, setView,
  setParams(p) { Object.assign(params, p); for (const k in inputs) { inputs[k].value = params[k]; document.getElementById('o-' + k).textContent = params[k]; } rebuild(); },
  setExploded(v, instant = true) { exploded = v; document.getElementById('explode').checked = v; if (instant) { explodeT = v ? 1 : 0; applyExplode(); } },
  render() { controls.update(); renderer.render(scene, camera); },
  exportSTL, exportGLB, cutList: () => cutList(params),
  ready: true,
};
