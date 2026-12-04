import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { XY } from './types';

export const pairs = (p: number[]): XY[] => {
  const out: XY[] = [];
  for (let i = 0; i < p.length; i += 2) out.push([p[i], p[i + 1]]);
  return out;
};

export function centroidOf(p: number[]): XY {
  let x = 0, y = 0;
  const n = p.length / 2;
  for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; }
  return [x / n, y / n];
}

/** Give every vertex the same colour (merged meshes use vertex colours). */
export function paint<T extends THREE.BufferGeometry>(g: T, hex: number): T {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Make geometries merge-compatible: non-indexed, position + normal (+ colour) only. */
export function strip(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (g.index) g = g.toNonIndexed();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  g.clearGroups();
  return g;
}

export function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: number) {
  return paint(strip(new THREE.BoxGeometry(w, h, d).translate(x, y, z)), hex);
}

export const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs) as THREE.BufferGeometry;

// ------------------------------------------------------------------ ribbons draped on the terrain (roads, rivers, markings)
export interface RibbonBuffer { pos: number[]; col: number[] }
/** ground height at map coords */
export type HeightFn = (x: number, y: number) => number;

/** insert points so no segment is longer than `maxStep` metres (lets ribbons follow the terrain) */
export function densify(pts: XY[], maxStep = 5): XY[] {
  const out: XY[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / maxStep);
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

export function ribbon(pts: XY[], width: number, lift: number, out: RibbonBuffer, color: THREE.Color, hf: HeightFn) {
  const hw = width / 2, n = pts.length;
  if (n < 2) return;
  const put = (x: number, y: number) => { out.pos.push(x, hf(x, y) + lift, -y); out.col.push(color.r, color.g, color.b); };
  const L: XY[] = [], R: XY[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, n - 1)];
    let d1x = p[0] - a[0], d1y = p[1] - a[1], d2x = b[0] - p[0], d2y = b[1] - p[1];
    const l1 = Math.hypot(d1x, d1y) || 1, l2 = Math.hypot(d2x, d2y) || 1;
    d1x /= l1; d1y /= l1; d2x /= l2; d2y /= l2;
    if (i === 0) { d1x = d2x; d1y = d2y; }
    if (i === n - 1) { d2x = d1x; d2y = d1y; }
    let tx = d1x + d2x, ty = d1y + d2y;
    const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const nx = -ty, ny = tx;
    const miter = Math.min(1 / Math.max(nx * -d2y + ny * d2x, 0.35), 2.5);
    L.push([p[0] + nx * hw * miter, p[1] + ny * hw * miter]);
    R.push([p[0] - nx * hw * miter, p[1] - ny * hw * miter]);
  }
  for (let i = 0; i < n - 1; i++) for (const [x, y] of [L[i], R[i], R[i + 1], L[i], R[i + 1], L[i + 1]]) put(x, y);
  // round end caps hide gaps at junctions
  for (const p of [pts[0], pts[n - 1]]) {
    const seg = 8;
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      put(p[0], p[1]);
      put(p[0] + Math.cos(a1) * hw, p[1] + Math.sin(a1) * hw);
      put(p[0] + Math.cos(a0) * hw, p[1] + Math.sin(a0) * hw);
    }
  }
}

export function ribbonMesh(out: RibbonBuffer, mat: THREE.Material) {
  const P = out.pos;   // make every triangle face up (consistent winding)
  for (let i = 0; i < P.length; i += 9) {
    const ux = P[i + 3] - P[i], uz = P[i + 5] - P[i + 2], vx = P[i + 6] - P[i], vz = P[i + 8] - P[i + 2];
    if (uz * vx - ux * vz < 0) for (let k = 0; k < 3; k++) { const t = P[i + 3 + k]; P[i + 3 + k] = P[i + 6 + k]; P[i + 6 + k] = t; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  return m;
}

export function dashes(pts: XY[], lift: number, out: RibbonBuffer, color: THREE.Color, hf: HeightFn) {
  let carry = 0;
  const DASH = 3, GAP = 6;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 0.01) continue;
    const ux = (bx - ax) / len, uy = (by - ay) / len;
    let s = carry;
    while (s < len) {
      const e = Math.min(s + DASH, len);
      ribbon([[ax + ux * s, ay + uy * s], [ax + ux * e, ay + uy * e]], 0.18, lift, out, color, hf);
      s += DASH + GAP;
    }
    carry = s - len;
  }
}

/** minimum-area oriented box of a polygon: [cx, cy, angle of long side, length, width] */
export function obb(pts: XY[]): [number, number, number, number, number] {
  let best: [number, number, number, number, number, number] | null = null;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    const ang = Math.atan2(y2 - y1, x2 - x1), c = Math.cos(-ang), s = Math.sin(-ang);
    const xs = pts.map(p => p[0] * c - p[1] * s), ys = pts.map(p => p[0] * s + p[1] * c);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    if (!best || w * h < best[0]) {
      const mx = (Math.max(...xs) + Math.min(...xs)) / 2, my = (Math.max(...ys) + Math.min(...ys)) / 2;
      best = [w * h, mx * Math.cos(ang) - my * Math.sin(ang), mx * Math.sin(ang) + my * Math.cos(ang), ang, w, h];
    }
  }
  let [, cx, cy, ang, L, Wd] = best!;
  if (Wd > L) { ang += Math.PI / 2; [L, Wd] = [Wd, L]; }
  return [cx, cy, ang, L, Wd];
}

// ------------------------------------------------------------------ building parts
export function hipRoof([cx, cy, ang, L, Wd]: [number, number, number, number, number], h0: number, hex: number) {
  const o = 0.45; L += o * 2; Wd += o * 2;
  const rh = Math.min(Wd * 0.38, 4.2), ridge = Math.max(L - Wd, 0) / 2;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const P = (u: number, v: number, h: number) => [cx + u * ca - v * sa, h, -(cy + u * sa + v * ca)];
  const c1 = P(-L / 2, -Wd / 2, h0), c2 = P(L / 2, -Wd / 2, h0), c3 = P(L / 2, Wd / 2, h0), c4 = P(-L / 2, Wd / 2, h0);
  const r1 = P(-ridge, 0, h0 + rh), r2 = P(ridge, 0, h0 + rh);
  const tris = [c1, c2, r2, c1, r2, r1, c2, c3, r2, c3, c4, r1, c3, r1, r2, c4, c1, r1];
  const pos = new Float32Array(tris.flat());
  // the y-flip reverses winding; make the sloped faces point up/out
  for (let i = 0; i < pos.length; i += 9) {
    const ux = pos[i + 3] - pos[i], uz = pos[i + 5] - pos[i + 2], vx = pos[i + 6] - pos[i], vz = pos[i + 8] - pos[i + 2];
    if (uz * vx - ux * vz < 0) for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = t; }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return paint(g, hex);
}

export function minaret(pts: XY[], wooden: boolean, base: number) {
  let cx = 0, cy = 0;
  pts.forEach(p => { cx += p[0]; cy += p[1]; });
  cx /= pts.length; cy /= pts.length;
  const [px, py] = pts[0];
  const mx = px + (cx - px) * 0.18, my = py + (cy - py) * 0.18;
  const H = wooden ? 17 : 32, r = wooden ? 1.3 : 1.25;
  const c = wooden ? 0x6b4a30 : 0xf6f4ee;
  const shaft = new THREE.CylinderGeometry(r, r * 1.1, H, 12).translate(mx, H / 2, -my);
  const balc = new THREE.CylinderGeometry(r * 1.6, r * 1.6, 0.6, 12).translate(mx, H * 0.78, -my);
  const cone = new THREE.ConeGeometry(r * 1.15, wooden ? 5 : 7, 12).translate(mx, H + (wooden ? 2.5 : 3.5), -my);
  return merge([paint(strip(shaft), c), paint(strip(balc), c), paint(strip(cone), wooden ? 0x3f3128 : 0x5c6670)]).translate(0, base, 0);
}

export function castleTowers(pts: XY[], h: number, top: number, hf: HeightFn) {
  const out: THREE.BufferGeometry[] = [];
  pts.forEach(([x, y], i) => {
    if (i % 3) return;
    const base = hf(x, y) - 1, th = top + 5 - base;   // towers reach from their own footing to above the walls
    const t = new THREE.CylinderGeometry(5.2, 5.8, th, 16).translate(x, base + th / 2, -y);
    const r = new THREE.ConeGeometry(6.2, 6, 16).translate(x, top + 8, -y);
    out.push(paint(strip(t), 0x948c7e), paint(strip(r), 0x7c4a34));
  });
  return out;
}

/** Stone public fountain (česma): paved circle, octagonal basin, pillar with four spouts. */
export function fountain(): { solid: THREE.BufferGeometry; water: THREE.BufferGeometry; streams: THREE.BufferGeometry } {
  const STONE = 0xc4bcae, DARK = 0xa59c8c, PAVE = 0xd8d1c4, METAL = 0x5e5e5e;
  const parts = [
    paint(strip(new THREE.CylinderGeometry(4.5, 4.5, 0.12, 32).translate(0, 0.36, 0)), PAVE),
    paint(strip(new THREE.CylinderGeometry(2.0, 2.2, 0.75, 8).translate(0, 0.79, 0)), STONE),
    paint(strip(new THREE.BoxGeometry(0.8, 2.6, 0.8).translate(0, 1.6, 0)), DARK),
    paint(strip(new THREE.BoxGeometry(1.1, 0.25, 1.1).translate(0, 3.0, 0)), STONE),
    paint(strip(new THREE.ConeGeometry(0.75, 0.6, 4).rotateY(Math.PI / 4).translate(0, 3.42, 0)), DARK),
  ];
  const streams: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    const spout = new THREE.CylinderGeometry(0.06, 0.06, 0.45, 6).rotateZ(Math.PI / 2).rotateY(-a)
      .translate(dx * 0.6, 2.2, dz * 0.6);
    parts.push(paint(strip(spout), METAL));
    streams.push(strip(new THREE.CylinderGeometry(0.045, 0.07, 1.1, 6).translate(dx * 0.85, 1.67, dz * 0.85)));
  }
  const water = strip(new THREE.CylinderGeometry(1.8, 1.8, 0.04, 8).translate(0, 1.1, 0));
  return { solid: merge(parts), water, streams: merge(streams) };
}

/** Turbe (memorial): granite platform with steps, white octagonal pavilion, roof with a golden finial, marble nišans. */
export function turbe(pts: XY[], base: number): THREE.BufferGeometry {
  const GRANITE = 0x7f7c78, STEP = 0x9a9792, WHITE = 0xf3f1ec, MARBLE = 0xfafafa, GOLD = 0xc9a64a, ROOF = 0xe9e6df;
  let cx = 0, cy = 0;
  pts.forEach(p => { cx += p[0]; cy += p[1]; });
  cx /= pts.length; cy /= pts.length;
  const r = Math.max(3.5, pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cy), 0) / pts.length);
  const oct = (rad: number, h: number, y: number, hex: number) =>
    paint(strip(new THREE.CylinderGeometry(rad, rad, h, 8).rotateY(Math.PI / 8).translate(0, y + h / 2, 0)), hex);
  const parts = [
    oct(r + 1.6, 1.2, -1.0, STEP),           // lowest step (sinks into slopes)
    oct(r + 0.9, 0.35, 0.2, STEP),
    oct(r + 0.3, 0.35, 0.55, GRANITE),        // platform top at +0.9
  ];
  const ring = r - 0.6, colH = 3.4, top = 0.9 + colH;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    parts.push(paint(strip(new THREE.BoxGeometry(0.45, colH, 0.45).translate(Math.cos(a) * ring, 0.9 + colH / 2, Math.sin(a) * ring)), WHITE));
  }
  parts.push(
    oct(ring + 0.5, 0.55, top, WHITE),                                                       // ring beam
    paint(strip(new THREE.ConeGeometry(ring + 0.9, 1.8, 8).rotateY(Math.PI / 8).translate(0, top + 0.55 + 0.9, 0)), ROOF),
    paint(strip(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 6).translate(0, top + 2.35 + 0.55, 0)), GOLD),
    paint(strip(new THREE.SphereGeometry(0.22, 10, 8).translate(0, top + 2.35 + 0.75, 0)), GOLD),
    // two marble nišans (headstones) in the middle
    paint(strip(new THREE.BoxGeometry(0.55, 2.0, 0.22).translate(-0.6, 0.9 + 1.0, 0)), MARBLE),
    paint(strip(new THREE.BoxGeometry(0.5, 1.7, 0.2).translate(0.6, 0.9 + 0.85, 0)), MARBLE),
    paint(strip(new THREE.BoxGeometry(2.2, 0.3, 1.0).translate(0, 0.9 + 0.15, 0)), GRANITE),
  );
  return merge(parts).translate(cx, base, -cy);
}

/**
 * Football stadium on an OSM pitch polygon: levelled pitch with markings (own texture),
 * goals, a covered stand in the club colours (green / white) on `standSide`, and floodlights.
 */
export function stadium(pts: XY[], hf: HeightFn, standSide: 1 | -1) {
  const [cx, cy, ang, L, Wd] = obb(pts);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [cx + (u * L) / 2 * ca - (v * Wd) / 2 * sa, cy + (u * L) / 2 * sa + (v * Wd) / 2 * ca]);
  const hs = corners.map(([x, y]) => hf(x, y));
  const level = Math.max(...hs) + 0.15, low = Math.min(...hs) - 1;

  // pitch markings texture
  const cv = document.createElement('canvas');
  const PX = 8;   // pixels per metre
  cv.width = Math.round(L * PX); cv.height = Math.round(Wd * PX);
  const c = cv.getContext('2d')!;
  for (let i = 0; i < 12; i++) { c.fillStyle = i % 2 ? '#4f8f3c' : '#5a9c45'; c.fillRect((i * cv.width) / 12, 0, cv.width / 12 + 1, cv.height); }
  c.strokeStyle = '#f4f4ee'; c.lineWidth = 0.12 * PX * 1.5;
  const m = 3 * PX, fw = cv.width - 2 * m, fh = cv.height - 2 * m, midY = cv.height / 2;
  c.strokeRect(m, m, fw, fh);
  c.beginPath(); c.moveTo(cv.width / 2, m); c.lineTo(cv.width / 2, m + fh); c.stroke();
  c.beginPath(); c.arc(cv.width / 2, midY, 9.15 * PX, 0, Math.PI * 2); c.stroke();
  for (const side of [0, 1]) {
    const x0 = side ? m + fw : m, dir = side ? -1 : 1;
    const box = (d: number, w: number) => c.strokeRect(Math.min(x0, x0 + dir * d * PX), midY - (w * PX) / 2, d * PX, w * PX);
    box(16.5, Math.min(40.3, fh / PX - 2)); box(5.5, 18.3);
    c.beginPath(); c.arc(x0 + dir * 11 * PX, midY, 0.3 * PX, 0, Math.PI * 2); c.fillStyle = '#f4f4ee'; c.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const pitchGeo = new THREE.PlaneGeometry(L, Wd).rotateX(-Math.PI / 2);
  const pitch = new THREE.Mesh(pitchGeo, new THREE.MeshLambertMaterial({ map: tex }));
  pitch.receiveShadow = true;

  // everything else is built in pitch-local space: x along the length, z across, y up from `level`
  const parts: THREE.BufferGeometry[] = [];
  const WHITE = 0xf6f6f2, GREEN = 0x2f8a46, CONCRETE = 0xb7b3ab, STEEL = 0x8c9196;
  // embankment under the levelled pitch
  parts.push(paint(strip(new THREE.BoxGeometry(L + 1, level - low, Wd + 1).translate(0, -(level - low) / 2 - 0.02, 0)), 0x6f8f50));
  for (const s of [-1, 1]) {   // goals
    const gx = s * (L / 2 - 3);
    parts.push(
      box(0.12, 2.44, 0.12, gx, 1.22, -3.66, WHITE), box(0.12, 2.44, 0.12, gx, 1.22, 3.66, WHITE),
      box(0.12, 0.12, 7.44, gx, 2.44, 0, WHITE), box(1.6, 0.05, 7.3, gx + s * 0.8, 2.3, 0, 0xdedede),
    );
  }
  // covered stand on one long side, ~500 seats
  const SL = 44, rows = 6, rowD = 0.85, rowH = 0.45, zEdge = standSide * (Wd / 2 + 1.5);
  for (let r = 0; r < rows; r++) {
    const z = zEdge + standSide * (r * rowD + rowD / 2);
    parts.push(box(SL, rowH * (r + 1), rowD, 0, (rowH * (r + 1)) / 2, z, CONCRETE));
    for (let k = 0; k < 2; k++) parts.push(box(SL / 2 - 0.4, 0.35, 0.45, (k ? 1 : -1) * SL / 4, rowH * (r + 1) + 0.18, z, (r + k) % 2 ? WHITE : GREEN));
  }
  const back = zEdge + standSide * rows * rowD;
  parts.push(box(SL, rowH * rows + 3.2, 0.3, 0, (rowH * rows + 3.2) / 2, back, GREEN));               // back wall
  parts.push(box(SL + 2, 0.25, rows * rowD + 2.2, 0, rowH * rows + 3.3, zEdge + standSide * (rows * rowD) / 2, WHITE)); // roof
  for (const px of [-SL / 2, 0, SL / 2]) parts.push(box(0.25, rowH * rows + 3.3, 0.25, px, (rowH * rows + 3.3) / 2, zEdge, STEEL));
  // floodlights at the corners
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = u * (L / 2 + 1.5), z = v * (Wd / 2 + (v === standSide ? 8 : 2.5));
    parts.push(box(0.4, 18, 0.4, x, 9, z, STEEL), box(2.6, 1.2, 0.5, x, 18.4, z, 0xe8e8e0));
  }
  const solid = merge(parts);

  const group = new THREE.Group();
  group.add(pitch);
  const solidMesh = new THREE.Mesh(solid, new THREE.MeshLambertMaterial({ vertexColors: true }));
  solidMesh.castShadow = solidMesh.receiveShadow = true;
  group.add(solidMesh);
  group.position.set(cx, level, -cy);
  group.rotation.y = ang;
  return { group, level, centre: [cx, cy] as XY, length: L, width: Wd, angle: ang };
}

/**
 * Concrete school court: levelled slab with handball/futsal markings, two small goals,
 * optional basketball hoops (with yellow basketball lines) at both ends.
 * `cx, cy` centre, `ang` direction of the long side (radians, map coords), size L x Wd.
 */
export function court(cx: number, cy: number, ang: number, L: number, Wd: number, hf: HeightFn, hoops: boolean) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const corner = (u: number, v: number): XY => [cx + u * ca - v * sa, cy + u * sa + v * ca];
  const hs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => hf(...corner((u * L) / 2, (v * Wd) / 2)));
  const level = Math.max(...hs) + 0.12, low = Math.min(...hs) - 1;

  const cv = document.createElement('canvas');
  const PX = 10;
  cv.width = Math.round(L * PX); cv.height = Math.round(Wd * PX);
  const c = cv.getContext('2d')!;
  c.fillStyle = '#b9b6ae'; c.fillRect(0, 0, cv.width, cv.height);
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2500; i++) {   // weathered concrete
    c.fillStyle = rnd() < 0.5 ? 'rgba(90,88,84,0.07)' : 'rgba(255,255,255,0.06)';
    c.fillRect(rnd() * cv.width, rnd() * cv.height, 2 + rnd() * 14, 2 + rnd() * 14);
  }
  c.strokeStyle = 'rgba(90,88,84,0.35)'; c.lineWidth = 1;   // slab joints
  for (let x = 5; x < L; x += 5) { c.beginPath(); c.moveTo(x * PX, 0); c.lineTo(x * PX, cv.height); c.stroke(); }
  for (let y = 5; y < Wd; y += 5) { c.beginPath(); c.moveTo(0, y * PX); c.lineTo(cv.width, y * PX); c.stroke(); }

  const m = 1 * PX, fw = cv.width - 2 * m, fh = cv.height - 2 * m, midY = cv.height / 2;
  c.strokeStyle = '#f4f4ee'; c.lineWidth = 0.08 * PX * 1.6;
  c.strokeRect(m, m, fw, fh);
  c.beginPath(); c.moveTo(cv.width / 2, m); c.lineTo(cv.width / 2, m + fh); c.stroke();
  c.beginPath(); c.arc(cv.width / 2, midY, 1.5 * PX, 0, Math.PI * 2); c.stroke();
  for (const side of [0, 1]) {   // handball goal area: 6 m quarter circles joined by a 3 m line
    const x0 = side ? m + fw : m, dir = side ? -1 : 1;
    for (const [r, dash] of [[6, []], [9, [0.6 * PX, 0.6 * PX]]] as [number, number[]][]) {
      c.setLineDash(dash);
      c.beginPath();
      // from the top of the upper quarter circle, round to the court side, down the 3 m line, round the lower one
      c.arc(x0, midY - 1.5 * PX, r * PX, -Math.PI / 2, side ? -Math.PI : 0, !!side);
      c.lineTo(x0 + dir * r * PX, midY + 1.5 * PX);
      c.arc(x0, midY + 1.5 * PX, r * PX, side ? Math.PI : 0, Math.PI / 2, !!side);
      c.stroke();
    }
    c.setLineDash([]);
  }
  if (hoops) {   // basketball key and three-point arc in yellow
    c.strokeStyle = '#e8c53a';
    for (const side of [0, 1]) {
      const x0 = side ? m + fw : m, dir = side ? -1 : 1, rim = x0 + dir * 1.6 * PX;
      c.strokeRect(Math.min(x0, x0 + dir * 5.8 * PX), midY - 2.45 * PX, 5.8 * PX, 4.9 * PX);
      c.beginPath(); c.arc(x0 + dir * 5.8 * PX, midY, 1.8 * PX, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.arc(rim, midY, Math.min(6.75, fh / PX / 2 - 0.3) * PX, side ? Math.PI / 2 : -Math.PI / 2, side ? Math.PI * 1.5 : Math.PI / 2, false); c.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(L, Wd).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tex }));
  surface.receiveShadow = true;

  // pitch-local space: x along the length, z across, y up from `level`
  const WHITE = 0xf2f2ee, STEEL = 0x6f757b, NET = 0xd9d9d4, BOARD = 0xf7f7f3, ORANGE = 0xe0662a;
  const parts: THREE.BufferGeometry[] = [
    paint(strip(new THREE.BoxGeometry(L + 0.6, level - low, Wd + 0.6).translate(0, -(level - low) / 2 - 0.02, 0)), 0x9d9a93),
  ];
  for (const s of [-1, 1]) {
    const gx = s * (L / 2 - 1);   // small 3 x 2 m goals on the end lines
    parts.push(
      box(0.08, 2, 0.08, gx, 1, -1.5, WHITE), box(0.08, 2, 0.08, gx, 1, 1.5, WHITE), box(0.08, 0.08, 3.08, gx, 2, 0, WHITE),
      box(1, 0.04, 3, gx + s * 0.5, 1.9, 0, NET), box(0.04, 1.9, 3, gx + s * 1, 0.95, 0, NET),
    );
    if (hoops) {   // pole behind the end line, board and rim over the court
      const px = s * (L / 2 + 0.3);
      parts.push(
        box(0.14, 3.6, 0.14, px, 1.8, 0, STEEL),
        box(1.3, 0.1, 0.1, px - s * 0.65, 3.55, 0, STEEL),
        box(0.06, 1.05, 1.8, s * (L / 2 - 1.0), 3.45, 0, BOARD),
        paint(strip(new THREE.TorusGeometry(0.23, 0.025, 6, 16).rotateX(Math.PI / 2).translate(s * (L / 2 - 1.3), 3.05, 0)), ORANGE),
      );
    }
  }
  const equip = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true }));
  equip.castShadow = equip.receiveShadow = true;

  const group = new THREE.Group();
  group.add(surface, equip);
  group.position.set(cx, level, -cy);
  group.rotation.y = ang;
  return { group, level };
}
