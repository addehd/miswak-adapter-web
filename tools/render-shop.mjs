// Shop stills from the live viewer with the real Python cap.stl swapped in.
// Usage: node tools/render-shop.mjs [--base URL] [--out DIR] [--colours forest,rose,...] [--close-only]
//        [--style exploded|seated] [--explode MM] [--frame '{"az":-40,"el":20,"half":14.5}'] [--tag SUFFIX]
// Needs playwright-core and a Chrome at /usr/local/bin/google-chrome; serve the repo root at --base.
import { chromium } from 'playwright-core';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALL = ['forest', 'rose', 'tangerine', 'mint', 'ice', 'mustard', 'sky', 'lemon', 'lavender'];
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', 'http://127.0.0.1:8765/');
const OUT = path.resolve(arg('--out', path.join(ROOT, '.playwright-mcp')));
const COLOURS = arg('--colours', ALL.join(',')).split(',');
const CLOSE_ONLY = process.argv.includes('--close-only');
// Close-up presets: 'exploded' matches the approved CAD preview (cap slid off, thread visible); 'seated' = screwed home.
const STYLES = {
  exploded: { explode: 7, frame: { az: -40, el: 20, half: 14.5, dx: -4.5, dz: -2.0 } },
  seated: { explode: 0, frame: { az: -45, el: 22, half: 12.5, dx: -1.6, dz: -1.6 } },
};
const STYLE = STYLES[arg('--style', 'exploded')];
const FRAME = { ...STYLE.frame, ...JSON.parse(arg('--frame', '{}')) };
const EXPLODE = Number(arg('--explode', String(STYLE.explode)));
const TAG = arg('--tag', '');
const CAP_STL = 'print/magic-stick-cap-v5.1.stl';

async function shot(page, dest) {
  const data = await page.evaluate(() => {
    window.miswak.controls.update();
    window.miswak.renderer.render(window.miswak.scene, window.miswak.camera);
    return document.getElementById('c').toDataURL('image/png');
  });
  await writeFile(dest, Buffer.from(data.split(',')[1], 'base64'));
  console.log('wrote', dest);
}

// The viewer's own cap is the Kotlin port; stills use the Python STL so they match the CAD exactly.
// Creased normals (like the viewer's own parts) keep the dash grooves from shading as stepped facets.
async function swapCap(page) {
  return page.evaluate(async (url) => {
    const { toCreasedNormals } = await import('./vendor/BufferGeometryUtils.js');
    const buf = await (await fetch(url + '?t=' + Date.now())).arrayBuffer();
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-1', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const dv = new DataView(buf), n = dv.getUint32(80, true), pos = new Float32Array(n * 9);
    for (let i = 0, o = 84, p = 0; i < n; i++, o += 2) { o += 12; for (let k = 0; k < 9; k++, p++, o += 4) pos[p] = dv.getFloat32(o, true); }
    const mesh = window.miswak.group.children.find((m) => m.isMesh && m.matrixAutoUpdate === false);
    let g = new mesh.geometry.constructor();
    g.setAttribute('position', new mesh.geometry.attributes.position.constructor(pos, 3));
    g.computeBoundingBox();
    const bb = g.boundingBox;
    g.translate(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, -bb.min.z);
    g = toCreasedNormals(g, (30 * Math.PI) / 180);
    g.computeBoundingBox();
    mesh.geometry.dispose();
    mesh.geometry = g;
    return { tris: n, sha1: hash };
  }, CAP_STL);
}

// Seat and scale as placed in the scene: cap OD/length in world mm, cap front vs the collet tip.
async function seatReport(page) {
  return page.evaluate(() => {
    const m = window.miswak, cap = m.group.children.find((x) => x.isMesh && x.matrixAutoUpdate === false);
    const head = m.group.children.find((x) => x.isMesh && x !== cap && x.matrixAutoUpdate !== false);
    const T = cap.geometry.boundingBox.clone().applyMatrix4(cap.matrixWorld);
    const hi = m.cache.manual.info, ci = m.cache.cap.info;
    const p = head.geometry.attributes.position, ze = hi.ze, ye = hi.ye;
    const q = cap.geometry.attributes.position, v = new T.min.constructor();
    let capR = 0, rRear = 0, rFront = 0;
    for (let i = 0; i < q.count; i++) {
      v.fromBufferAttribute(q, i).applyMatrix4(cap.matrixWorld);
      const r = Math.hypot(v.y - ye, v.z - ze);
      capR = Math.max(capR, r);
      if (v.x < T.min.x + 1.0) rRear = Math.max(rRear, r);
      if (v.x > T.max.x - 0.02) rFront = Math.max(rFront, r);
    }
    let tip = -1e9, ring = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), r = Math.hypot(p.getY(i) - ye, p.getZ(i) - ze);
      if (r < 6 && Math.abs(p.getZ(i) - ze) < 6 && x > hi.xe - 0.01) { tip = Math.max(tip, x); ring = Math.max(ring, r); }
    }
    return {
      capLen: +(T.max.x - T.min.x).toFixed(3), capOD: +(2 * capR).toFixed(2), capODrear: +(2 * rRear).toFixed(2), capODtip: +(2 * rFront).toFixed(2),
      capRear: +T.min.x.toFixed(3), capFront: +T.max.x.toFixed(3), colletTip: +tip.toFixed(3),
      headThreadOD: +(2 * ring).toFixed(2), neckD: m.vals.neckD ?? null, capDelta: ci.capDelta, xe: hi.xe,
    };
  });
}

// Close-up: 3/4 view from the cap mouth side (the preview's elev 20 / azim -35), long lens so the
// collar does not balloon against the neck, soft wrap-around light so the taper and rear round read.
async function frameCloseup(page, opt = {}) {
  await page.evaluate((opt) => {
    const m = window.miswak, THREE_V = m.camera.position.constructor;
    const cap = m.group.children.find((x) => x.isMesh && x.matrixAutoUpdate === false);
    const box = cap.geometry.boundingBox.clone().applyMatrix4(cap.matrixWorld);
    const c = box.getCenter(new THREE_V());
    c.x += opt.dx ?? -1.5; c.z += opt.dz ?? -2.6;
    const el = ((opt.el ?? 20) * Math.PI) / 180, az = ((opt.az ?? -35) * Math.PI) / 180;
    const dir = new THREE_V(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el));
    m.camera.fov = 16; m.camera.updateProjectionMatrix();
    const dist = (opt.half ?? 26) / Math.tan((m.camera.fov / 2) * Math.PI / 180);
    m.controls.enableDamping = false;
    m.controls.target.copy(c);
    m.camera.up.set(0, 0, 1);
    m.camera.position.copy(c).addScaledVector(dir, dist);
    m.camera.lookAt(c); m.controls.update();

    const L = m.scene.children.filter((o) => o.isLight);
    const hemi = L.find((o) => o.isHemisphereLight), dirs = L.filter((o) => o.isDirectionalLight);
    const [key, rim, fill] = dirs;
    hemi.intensity = 1.35; hemi.color.setHex(0xfff6ec); hemi.groundColor.setHex(0xb9ad9c);
    const right = new THREE_V().crossVectors(dir, new THREE_V(0, 0, 1)).normalize();
    const at = (u, r, v, d) => new THREE_V().addScaledVector(dir, u).addScaledVector(right, r).add(new THREE_V(0, 0, v)).normalize().multiplyScalar(d).add(c);
    key.position.copy(at(0.55, -0.75, 0.85, 220)); key.target.position.copy(c); key.intensity = 1.9; key.castShadow = true;
    key.shadow.camera.left = -30; key.shadow.camera.right = 30; key.shadow.camera.top = 30; key.shadow.camera.bottom = -30;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 6; key.shadow.camera.updateProjectionMatrix();
    fill.position.copy(at(0.8, 0.9, 0.15, 220)); fill.target.position.copy(c); fill.intensity = 0.9;
    rim.position.copy(at(-0.9, 0.2, 0.6, 220)); rim.target.position.copy(c); rim.intensity = 0.8;
    [key, fill, rim].forEach((l) => { m.scene.add(l.target); l.target.updateMatrixWorld(); });
    m.renderer.toneMappingExposure = 1.0;
  }, opt);
  await page.waitForTimeout(300);
}

const browser = await chromium.launch({ executablePath: '/usr/local/bin/google-chrome', args: ['--use-gl=angle', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1067 }, deviceScaleFactor: 1 });
await mkdir(OUT, { recursive: true });
await page.goto(BASE + '?size=M&stick=8&colour=forest&t=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__ready && window.miswak, null, { timeout: 120000 });
await page.evaluate(() => {
  for (const id of ['panel']) { const e = document.getElementById(id); if (e) e.style.display = 'none'; }
  const app = document.getElementById('app'), view = document.getElementById('view');
  if (app) { app.style.display = 'block'; app.style.height = '100vh'; }
  if (view) Object.assign(view.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh' });
  window.dispatchEvent(new Event('resize'));
  window.miswak.setMode('assembled');
});
await page.waitForTimeout(800);
await page.evaluate(() => { window.miswak.setStickLen(8); window.miswak.setStudio(true); window.miswak.renderer.setPixelRatio(2); window.dispatchEvent(new Event('resize')); });
await page.waitForTimeout(300);

const local = createHash('sha1').update(await readFile(path.join(ROOT, CAP_STL))).digest('hex');

if (!CLOSE_ONLY) {
  const cap = await swapCap(page);
  console.log('hero cap', JSON.stringify(cap), cap.sha1 === local ? 'STL matches repo' : 'STL MISMATCH');
  await page.evaluate(() => window.miswak.frameHero());
  await page.waitForTimeout(300);
  for (const c of COLOURS) {
    await page.evaluate((id) => window.miswak.setColourway(id), c);
    await page.waitForTimeout(120);
    await shot(page, path.join(OUT, `hero-${c}.png`));
  }
}

await page.setViewportSize({ width: 1400, height: 933 });
await page.evaluate(() => { window.miswak.miswakOpt.on = false; window.miswak.refresh(); window.dispatchEvent(new Event('resize')); });
await page.waitForTimeout(800);
const cap = await swapCap(page);
console.log('close cap', JSON.stringify(cap), cap.sha1 === local ? 'STL matches repo' : 'STL MISMATCH');
console.log('seat', JSON.stringify(await seatReport(page)));
// --explode N: slide the cap N mm forward off the thread (exploded product shot); 0 = seated
if (EXPLODE) await page.evaluate((d) => {
  const cap = window.miswak.group.children.find((x) => x.isMesh && x.matrixAutoUpdate === false);
  cap.matrix.premultiply(new cap.matrix.constructor().makeTranslation(d, 0, 0)); cap.matrixWorldNeedsUpdate = true;
}, EXPLODE);
await frameCloseup(page, FRAME);
for (const c of COLOURS) {
  await page.evaluate((id) => window.miswak.setColourway(id), c);
  await page.waitForTimeout(150);
  await shot(page, path.join(OUT, `close-${c}${TAG}.png`));
}
await browser.close();
