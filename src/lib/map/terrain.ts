import * as THREE from 'three';
import { pairs } from './geometry';
import type { AreaData, TerrainMeta } from './types';

/**
 * Height grid (from tools/build_terrain.py) + the ground mesh.
 * heightAt() interpolates over exactly the same triangles the mesh uses, so anything
 * placed with it sits on the rendered surface.
 */
export class Terrain {
  readonly width: number;
  readonly depth: number;

  constructor(readonly meta: TerrainMeta, readonly h: Float32Array) {
    this.width = (meta.nx - 1) * meta.step;
    this.depth = (meta.ny - 1) * meta.step;
  }

  static async load(base = '/data'): Promise<Terrain> {
    const [meta, buf] = await Promise.all([
      fetch(`${base}/terrain.json`).then(r => r.json() as Promise<TerrainMeta>),
      fetch(`${base}/terrain.bin`).then(r => r.arrayBuffer()),
    ]);
    const raw = new Int16Array(buf);
    const h = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) h[i] = raw[i] / 10;
    return new Terrain(meta, h);
  }

  /** ground height at map coords (x = east, y = north) */
  heightAt(x: number, y: number): number {
    const { x0, y0, step, nx, ny } = this.meta;
    let fi = (x - x0) / step, fj = (y - y0) / step;
    fi = Math.min(Math.max(fi, 0), nx - 1.0001);
    fj = Math.min(Math.max(fj, 0), ny - 1.0001);
    const i = Math.floor(fi), j = Math.floor(fj), fx = fi - i, fy = fj - j;
    const H = this.h, k = j * nx + i;
    const a = H[k], b = H[k + 1], c = H[k + nx], d = H[k + nx + 1];
    // cells are split along the b-c diagonal (see buildMesh)
    return fx + fy <= 1 ? a + (b - a) * fx + (c - a) * fy : d + (c - d) * (1 - fx) + (b - d) * (1 - fy);
  }

  /** min / max ground height under a flat polygon */
  range(p: number[]): [number, number] {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      const h = this.heightAt(p[i], p[i + 1]);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    return [lo, hi];
  }

  buildMesh(texture: THREE.Texture): THREE.Mesh {
    const { x0, y0, step, nx, ny } = this.meta;
    const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      pos[k * 3] = x0 + i * step; pos[k * 3 + 1] = this.h[k]; pos[k * 3 + 2] = -(y0 + j * step);
      uv[k * 2] = i / (nx - 1); uv[k * 2 + 1] = j / (ny - 1);
    }
    const idx = new Uint32Array((nx - 1) * (ny - 1) * 6);
    let n = 0;
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx[n++] = a; idx[n++] = b; idx[n++] = c;     // both triangles face up (north = -z)
      idx[n++] = b; idx[n++] = d; idx[n++] = c;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: texture }));
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Land-use texture: forests, fields, residential areas, cemeteries, pitches... painted onto a canvas. */
  paintTexture(areas: AreaData[], colours: Record<string, string>, size = 4096): THREE.CanvasTexture {
    const { x0, y0 } = this.meta;
    const cw = size, ch = Math.round(size * (this.depth / this.width));
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    const sx = cw / this.width, sy = ch / this.depth;
    const toPx = (x: number, y: number): [number, number] => [(x - x0) * sx, ch - (y - y0) * sy];

    ctx.fillStyle = colours.base;
    ctx.fillRect(0, 0, cw, ch);
    // meadow variation so large open areas aren't flat colour
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 9000; k++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(120,150,80,0.10)' : 'rgba(175,185,110,0.10)';
      const r = 8 + rnd() * 40;
      ctx.beginPath(); ctx.arc(rnd() * cw, rnd() * ch, r, 0, Math.PI * 2); ctx.fill();
    }

    const order = ['farmland', 'meadow', 'grass', 'orchard', 'residential', 'retail', 'commercial', 'industrial',
      'quarry', 'school', 'park', 'cemetery', 'forest', 'wood', 'pitch'];
    const sorted = [...areas].sort((a, b) => order.indexOf(a.t) - order.indexOf(b.t));
    for (const a of sorted) {
      const fill = colours[a.t];
      if (!fill) continue;
      const pts = pairs(a.p);
      ctx.beginPath();
      pts.forEach(([x, y], i) => { const [px, py] = toPx(x, y); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (a.t === 'cemetery') {   // little grave stones
        ctx.save(); ctx.clip();
        ctx.fillStyle = 'rgba(240,240,235,0.85)';
        const xs = pts.map(p => toPx(...p));
        const [minX, maxX] = [Math.min(...xs.map(p => p[0])), Math.max(...xs.map(p => p[0]))];
        const [minY, maxY] = [Math.min(...xs.map(p => p[1])), Math.max(...xs.map(p => p[1]))];
        for (let x = minX; x < maxX; x += 2.2) for (let y = minY; y < maxY; y += 1.6) ctx.fillRect(x, y, 0.7, 0.5);
        ctx.restore();
      }
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }
}
