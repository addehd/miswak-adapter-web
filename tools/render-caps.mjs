// Contact sheet of the five slim caps.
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
  id: d.id, n: d.n, name: d.name, subtitle: d.subtitle, od: d.front_od_design ?? d.front_od,
})));
const cells = [];
for (let i = 0; i < designs.length; i++) {
  await page.evaluate(async (i) => {
    window.caps.setMiswak(true);
    window.caps.setLock('locked');
    await window.caps.selectDesign(i);
  }, i);
  await page.waitForTimeout(500);
  await page.evaluate(() => window.caps.setView('front'));
  await page.waitForTimeout(250);
  const front = await shot();
  await page.evaluate(() => window.caps.setView('iso'));
  await page.waitForTimeout(250);
  const iso = await shot();
  cells.push({ ...designs[i], front, iso });
  console.log('shot', designs[i].id);
}

await mkdir(path.dirname(OUT), { recursive: true });
const sheet = await page.evaluate((cells) => {
  const W = 3840, H = 2160, pad = 72, gap = 28;
  const header = 168, footer = 64, labelH = 86;
  const cols = 5, rows = 2;
  const gridW = W - pad * 2;
  const cellW = (gridW - gap * (cols - 1)) / cols;
  const gridH = H - pad - header - footer;
  const cellH = (gridH - gap - labelH * 2) / rows;

  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#f3efe7';
  g.fillRect(0, 0, W, H);

  g.fillStyle = '#1c1916';
  g.font = '600 54px Georgia, "Iowan Old Style", Palatino, serif';
  g.fillText('Magic Stick  —  five slim caps', pad, 78);
  g.fillStyle = '#5c564e';
  g.font = '400 22px system-ui, sans-serif';
  g.fillText('Size M  ·  Ø5 mm miswak  ·  neck Ø3.7 mm  ·  locked  ·  forest + peach', pad, 114);
  g.font = '650 16px system-ui, sans-serif';
  g.fillStyle = '#7a746c';
  g.fillText('TOP  front circle (looking into the stick)          BOTTOM  3/4 locked on the neck', pad, 148);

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
    const y = header + pad * 0.15 + row * (cellH + labelH + gap);
    g.fillStyle = '#d9d4cc';
    roundRect(x, y, cellW, cellH, 18);
    g.fill();
    // cover-fit the square-ish render into the cell
    const iw = img.width, ih = img.height;
    const scale = Math.max(cellW / iw, cellH / ih);
    const dw = iw * scale, dh = ih * scale;
    g.save();
    roundRect(x, y, cellW, cellH, 18);
    g.clip();
    g.drawImage(img, x + (cellW - dw) / 2, y + (cellH - dh) / 2, dw, dh);
    g.restore();

    const ly = y + cellH + 10;
    g.fillStyle = '#1c1916';
    g.font = '700 15px system-ui, sans-serif';
    g.fillText(String(cells[i].n), x, ly + 18);
    g.font = '650 20px Georgia, Palatino, serif';
    g.fillText(cells[i].name, x + 22, ly + 20);
    g.fillStyle = '#5c564e';
    g.font = '400 15px system-ui, sans-serif';
    g.fillText('Front Ø ' + Number(cells[i].od).toFixed(1) + ' mm', x + 22, ly + 42);
  };

  const load = (url) => new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im);
    im.src = url;
  });

  return Promise.all(cells.map(async (cell, i) => {
    const [front, iso] = await Promise.all([load(cell.front), load(cell.iso)]);
    drawCell(front, i, 0);
    drawCell(iso, i, 1);
  })).then(() => c.toDataURL('image/png'));
}, cells.map(({ front, iso, n, name, subtitle, od }) => ({ front, iso, n, name, subtitle, od })));

await writeFile(OUT, Buffer.from(sheet.split(',')[1], 'base64'));
console.log('wrote', OUT);
await browser.close();
