// Contact sheet of the five short open-collar caps (no miswak stick).
// Usage: node tools/render-caps.mjs [--base URL] [--out PATH]
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--base', 'http://127.0.0.1:8766/caps/');
const OUT = path.resolve(arg('--out', '/opt/cursor/artifacts/slim-caps-comparison.png'));

const browser = await chromium.launch({
  executablePath: '/usr/local/bin/google-chrome',
  args: ['--use-gl=angle', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 933 }, deviceScaleFactor: 2 });
await page.goto(BASE + '?colour=forest&t=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.waitForFunction(() => window.__ready && window.caps, null, { timeout: 120000 });
await page.evaluate(() => {
  const panel = document.getElementById('panel');
  if (panel) panel.style.display = 'none';
  const app = document.getElementById('app'), view = document.getElementById('view');
  if (app) { app.style.display = 'block'; app.style.height = '100vh'; }
  if (view) Object.assign(view.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh' });
  window.dispatchEvent(new Event('resize'));
  window.caps.renderer.setPixelRatio(2);
});
await page.waitForTimeout(400);

async function shot() {
  return page.evaluate(() => {
    window.caps.controls.update();
    window.caps.renderer.render(window.caps.scene, window.caps.camera);
    return document.getElementById('c').toDataURL('image/png');
  });
}

const designs = await page.evaluate(() => window.caps.designs().map((d) => ({
  id: d.id, n: d.n, name: d.name, subtitle: d.subtitle,
  od: d.front_od_design ?? d.front_od,
  len: d.cap_len,
})));
const cells = [];
for (let i = 0; i < designs.length; i++) {
  await page.evaluate(async (i) => {
    window.caps.setMiswak(false);
    window.caps.setLock('locked');
    await window.caps.selectDesign(i);
  }, i);
  await page.waitForTimeout(400);
  await page.evaluate(() => window.caps.setView('front'));
  await page.waitForTimeout(220);
  const front = await shot();
  await page.evaluate(() => window.caps.setView('side'));
  await page.waitForTimeout(220);
  const side = await shot();
  await page.evaluate(() => window.caps.setView('iso'));
  await page.waitForTimeout(220);
  const iso = await shot();
  cells.push({ ...designs[i], front, side, iso });
  console.log('shot', designs[i].id);
}

await mkdir(path.dirname(OUT), { recursive: true });
const sheet = await page.evaluate((cells) => {
  const W = 3840, H = 2480, pad = 64, gap = 22;
  const header = 156, footer = 48, labelH = 72;
  const cols = 5, rows = 3;
  const gridW = W - pad * 2;
  const cellW = (gridW - gap * (cols - 1)) / cols;
  const gridH = H - pad - header - footer;
  const cellH = (gridH - gap * (rows - 1) - labelH * rows) / rows;

  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#f3efe7';
  g.fillRect(0, 0, W, H);

  g.fillStyle = '#1c1916';
  g.font = '600 50px Georgia, "Iowan Old Style", Palatino, serif';
  g.fillText('Magic Stick  —  five razor collars', pad, 72);
  g.fillStyle = '#5c564e';
  g.font = '400 22px system-ui, sans-serif';
  g.fillText('Size M  ·  Ø5 mm bore  ·  neck Ø3.7 mm  ·  closed / locked  ·  no stick  ·  forest + peach', pad, 108);
  g.font = '650 15px system-ui, sans-serif';
  g.fillStyle = '#7a746c';
  g.fillText('ROW 1  front (closed)          ROW 2  side (closed)          ROW 3  3/4 (closed)', pad, 140);

  function roundRect(x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  const drawCell = (img, i, row) => {
    const x = pad + i * (cellW + gap);
    const y = header + pad * 0.1 + row * (cellH + labelH + gap);
    g.fillStyle = '#d9d4cc';
    roundRect(x, y, cellW, cellH, 16);
    g.fill();
    const iw = img.width, ih = img.height;
    const scale = Math.max(cellW / iw, cellH / ih);
    const dw = iw * scale, dh = ih * scale;
    g.save();
    roundRect(x, y, cellW, cellH, 16);
    g.clip();
    g.drawImage(img, x + (cellW - dw) / 2, y + (cellH - dh) / 2, dw, dh);
    g.restore();

    const ly = y + cellH + 8;
    g.fillStyle = '#1c1916';
    g.font = '700 14px system-ui, sans-serif';
    g.fillText(String(cells[i].n), x, ly + 16);
    g.font = '650 18px Georgia, Palatino, serif';
    g.fillText(cells[i].name, x + 20, ly + 18);
    g.fillStyle = '#5c564e';
    g.font = '400 14px system-ui, sans-serif';
    g.fillText('Front Ø ' + Number(cells[i].od).toFixed(1) + ' mm  ·  ' + Number(cells[i].len).toFixed(1) + ' mm', x + 20, ly + 40);
  };

  const load = (url) => new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im);
    im.src = url;
  });

  return Promise.all(cells.map(async (cell, i) => {
    const [front, side, iso] = await Promise.all([load(cell.front), load(cell.side), load(cell.iso)]);
    drawCell(front, i, 0);
    drawCell(side, i, 1);
    drawCell(iso, i, 2);
  })).then(() => c.toDataURL('image/png'));
}, cells.map(({ front, side, iso, n, name, subtitle, od, len }) => ({ front, side, iso, n, name, subtitle, od, len })));

await writeFile(OUT, Buffer.from(sheet.split(',')[1], 'base64'));
console.log('wrote', OUT);
await browser.close();
