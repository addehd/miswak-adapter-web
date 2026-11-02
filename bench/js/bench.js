// Parametric model of "Träbänk med hylla" (wooden bench with shelf).
// Units: millimetres. Axes: X = bench length (left→right), Y = up, Z = depth (+Z = front).
import * as THREE from 'three';

export const DEFAULTS = Object.freeze({
  length: 1600,      // seat length (sits)
  depth: 350,        // seat depth
  height: 450,       // total height, floor to top of seat
  thickness: 25,     // board thickness: seat, side panels, apron
  shelfThickness: 20,
  shelfHeight: 120,  // floor to TOP of lower shelf
  overhang: 75,      // seat overhang past the outer face of each side panel
  apronHeight: 80,
  seatFrontBack: 25, // seat overhang past side panels at front and back (fixed)
  shelfInset: 10,    // shelf set back from front and back edge of side panels (fixed)
});

export const LIMITS = {
  length: [800, 2400, 10],
  depth: [250, 500, 5],
  height: [350, 600, 5],
  thickness: [15, 40, 1],
  shelfThickness: [15, 30, 1],
  shelfHeight: [60, 300, 5],
  overhang: [0, 200, 5],
  apronHeight: [40, 150, 5],
};

/** Derive every dimension from the parameters, clamping to keep parts consistent. */
export function derive(input) {
  const p = { ...DEFAULTS, ...input };
  const warnings = [];
  const t = p.thickness;
  const sideH = p.height - t;
  const sideD = p.depth - 2 * p.seatFrontBack;
  let overhang = p.overhang;
  // inner span between side panels must stay >= 300 mm
  const maxOver = (p.length - 2 * t - 300) / 2;
  if (overhang > maxOver) { overhang = Math.max(0, maxOver); warnings.push(`Overhang limited to ${overhang} mm so the shelf stays ≥ 300 mm long.`); }
  const inner = p.length - 2 * overhang - 2 * t;
  const shelfD = sideD - 2 * p.shelfInset;
  const apronH = Math.min(p.apronHeight, sideH - 150);
  if (apronH < p.apronHeight) warnings.push(`Apron height limited to ${apronH} mm.`);
  // shelf must sit above the foot notch and well below the apron
  const notchHWanted = Math.round(sideH * 0.14);            // 60 mm at default size
  let shelfTop = p.shelfHeight;
  const shelfTopMax = sideH - apronH - 60;
  const shelfTopMin = p.shelfThickness + 40;
  if (shelfTop > shelfTopMax) { shelfTop = shelfTopMax; warnings.push(`Shelf height limited to ${shelfTop} mm (clearance under apron).`); }
  if (shelfTop < shelfTopMin) { shelfTop = shelfTopMin; warnings.push(`Shelf height raised to ${shelfTop} mm.`); }
  const notchH = Math.max(20, Math.min(notchHWanted, shelfTop - p.shelfThickness - 15));
  const notchWBottom = Math.round(sideD * 0.5);            // 150 mm at default
  const notchWTop = Math.round(sideD * 0.4);               // 120 mm at default (slanted cheeks)
  return {
    ...p, overhang, t, sideH, sideD, inner, shelfD, apronH, shelfTop,
    notchH, notchWBottom, notchWTop, warnings,
    sideX: p.length / 2 - overhang - t, // inner face of right side panel (x)
  };
}

/** Cut list rows for the given parameters. */
export function cutList(input) {
  const d = derive(input);
  const plugs = plugPositions(d);
  const rows = [
    { part: 'Seat (sits / toppskiva)', qty: 1, L: d.length, W: d.depth, T: d.t, note: '' },
    { part: 'Side panel (sidoben / gavel)', qty: 2, L: d.sideH, W: d.sideD, T: d.t,
      note: `foot notch ${d.notchWBottom}→${d.notchWTop} × ${d.notchH} high` },
    { part: 'Apron (stödregel / sarg), back', qty: 1, L: d.inner, W: d.apronH, T: d.t, note: '' },
    { part: 'Lower shelf (nedre hylla)', qty: 1, L: d.inner, W: d.shelfD, T: d.shelfThickness, note: '' },
  ];
  for (const r of rows) {
    r.totalLen = r.qty * r.L / 1000;                  // m
    r.area = r.qty * r.L * r.W / 1e6;                 // m²
    r.volume = r.qty * r.L * r.W * r.T / 1e9;         // m³
  }
  const hardware = [
    { part: 'Wood screws, 4.5 × 50 (approx.)', qty: plugs.length },
    { part: 'Wooden plugs ø10 mm', qty: plugs.length },
  ];
  const totals = rows.reduce((a, r) => ({ totalLen: a.totalLen + r.totalLen, area: a.area + r.area, volume: a.volume + r.volume }),
    { totalLen: 0, area: 0, volume: 0 });
  return { rows, hardware, totals, derived: d };
}

/** Plug (screw) positions: {pos:[x,y,z], normal:[x,y,z], owner}. Owner decides how it moves in exploded view. */
export function plugPositions(d) {
  const out = [];
  const top = d.height;
  const sxC = d.length / 2 - d.overhang - d.t / 2; // centre of side panel thickness
  const zs = [-d.sideD / 2 + 45, 0, d.sideD / 2 - 45];
  for (const s of [-1, 1]) {
    // seat → side panels: 3 per side
    for (const z of zs) out.push({ pos: [s * sxC, top, z], normal: [0, 1, 0], owner: 'seat' });
    const xo = s * (d.length / 2 - d.overhang); // outer face of side
    // side → shelf: 2 per side
    const yShelf = d.shelfTop - d.shelfThickness / 2;
    for (const z of [-d.shelfD / 4, d.shelfD / 4]) out.push({ pos: [xo, yShelf, z], normal: [s, 0, 0], owner: s < 0 ? 'sideL' : 'sideR' });
    // side → apron: 2 per side
    const zA = -d.sideD / 2 + d.t / 2;
    for (const y of [d.sideH - d.apronH * 0.28, d.sideH - d.apronH * 0.72]) out.push({ pos: [xo, y, zA], normal: [s, 0, 0], owner: s < 0 ? 'sideL' : 'sideR' });
  }
  // seat → apron: spaced along the back
  const n = Math.max(2, Math.round(d.inner / 400) + 1);
  const zA = -d.sideD / 2 + d.t / 2;
  for (let i = 0; i < n; i++) {
    const x = -d.inner / 2 + 60 + (d.inner - 120) * i / (n - 1);
    out.push({ pos: [x, top, zA], normal: [0, 1, 0], owner: 'seat' });
  }
  return out;
}

// ---------- wood textures (procedural, canvas) ----------
function woodTexture(base, seed, vertical = false) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 512, 512);
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 70; i++) {
    const y0 = rnd() * 512, amp = 2 + rnd() * 6, freq = 0.004 + rnd() * 0.01, ph = rnd() * 6;
    g.strokeStyle = `rgba(${90 + rnd() * 40},${50 + rnd() * 25},${20},${0.06 + rnd() * 0.12})`;
    g.lineWidth = 0.6 + rnd() * 2.2;
    g.beginPath();
    for (let x = 0; x <= 512; x += 8) {
      const y = y0 + Math.sin(x * freq + ph) * amp;
      vertical ? (x ? g.lineTo(y, x) : g.moveTo(y, x)) : (x ? g.lineTo(x, y) : g.moveTo(x, y));
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export const PART_COLORS = { seat: '#d9a96a', side: '#c98f4f', apron: '#b9773c', shelf: '#e3bd85', plug: '#7a4a22' };

function material(kind, seed, vertical) {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff, map: woodTexture(PART_COLORS[kind], seed, vertical), roughness: 0.75, metalness: 0,
    name: kind,
  });
}

function boxMesh(name, lx, ly, lz, mat) {
  const geo = new THREE.BoxGeometry(lx, ly, lz);
  const m = new THREE.Mesh(geo, mat); m.name = name; return m;
}

function sidePanelGeometry(d) {
  // Profile in (u = depth across panel, v = height); notch at bottom forms two feet.
  const D = d.sideD, H = d.sideH;
  const sh = new THREE.Shape();
  const wb = d.notchWBottom / 2, wt = d.notchWTop / 2, nh = d.notchH;
  sh.moveTo(-D / 2, 0);
  sh.lineTo(-wb, 0);
  sh.lineTo(-wt, nh);
  sh.lineTo(wt, nh);
  sh.lineTo(wb, 0);
  sh.lineTo(D / 2, 0);
  sh.lineTo(D / 2, H);
  sh.lineTo(-D / 2, H);
  sh.closePath();
  const geo = new THREE.ExtrudeGeometry(sh, { depth: d.t, bevelEnabled: false });
  // normalise UVs (ExtrudeGeometry uses raw mm) so the texture has a sensible scale
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 400, uv.getY(i) / 400);
  geo.translate(0, 0, -d.t / 2);
  geo.rotateY(Math.PI / 2); // extrusion now along X, profile u along -Z
  return geo;
}

/**
 * Build the bench. Returns { group, parts } where parts maps a key to {object, explode:Vector3}.
 * Parts are placed so the floor is y=0 and the bench is centred on x and z.
 */
export function buildBench(input, opts = {}) {
  const d = derive(input);
  const group = new THREE.Group(); group.name = 'bench';
  const mats = opts.materials || {
    seat: material('seat', 11), side: material('side', 23, true), apron: material('apron', 37), shelf: material('shelf', 51),
    plug: new THREE.MeshStandardMaterial({ color: PART_COLORS.plug, roughness: 0.6, name: 'plug' }),
  };
  const parts = {};
  const add = (key, obj, explode) => { const g = new THREE.Group(); g.name = key; g.add(obj); group.add(g); parts[key] = { object: g, explode }; return g; };

  // seat
  const seat = boxMesh('seat', d.length, d.t, d.depth, mats.seat);
  seat.position.set(0, d.height - d.t / 2, 0);
  add('seat', seat, new THREE.Vector3(0, 300, 0));

  // side panels
  const sg = sidePanelGeometry(d);
  for (const [key, s] of [['sideL', -1], ['sideR', 1]]) {
    const m = new THREE.Mesh(sg, mats.side); m.name = key === 'sideL' ? 'side_left' : 'side_right';
    m.position.set(s * (d.length / 2 - d.overhang - d.t / 2), 0, 0);
    add(key, m, new THREE.Vector3(s * 260, 0, 0));
  }

  // apron at the back, flush with back edge of the side panels, top under the seat
  const apron = boxMesh('apron_back', d.inner, d.apronH, d.t, mats.apron);
  apron.position.set(0, d.sideH - d.apronH / 2, -d.sideD / 2 + d.t / 2);
  add('apron', apron, new THREE.Vector3(0, -150, -380));

  // lower shelf between side panels
  const shelf = boxMesh('shelf', d.inner, d.shelfThickness, d.shelfD, mats.shelf);
  shelf.position.set(0, d.shelfTop - d.shelfThickness / 2, 0);
  add('shelf', shelf, new THREE.Vector3(0, -60, 260));

  // plugs: small ø10 discs proud by 1 mm, parented to the part they sit in
  const plugGeo = new THREE.CylinderGeometry(5, 5, 2, 20);
  for (const p of plugPositions(d)) {
    const m = new THREE.Mesh(plugGeo, mats.plug); m.name = 'plug';
    m.position.set(p.pos[0], p.pos[1], p.pos[2]);
    if (p.normal[0] !== 0) m.rotation.z = Math.PI / 2;
    parts[p.owner].object.add(m);
  }

  // dark outline edges (viewer only; tagged so exporters can skip them)
  if (opts.edges !== false) {
    const lineMat = new THREE.LineBasicMaterial({ color: 0x4a2c12, transparent: true, opacity: 0.55 });
    group.traverse((o) => {
      if (o.isMesh && o.name !== 'plug') {
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 20), lineMat);
        e.userData.isEdge = true; e.name = 'edge'; o.add(e);
      }
    });
  }
  return { group, parts, derived: d, materials: mats };
}
