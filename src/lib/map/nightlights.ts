import * as THREE from 'three';
import { pairs, type HeightFn } from './geometry';
import { ROAD, ROAD_LIFT } from './traffic';
import type { MapData } from './types';

/** Streets that get street lights (OSM `name` of the road). */
export const LIT_STREETS = ['Obilaznica', 'Generala Izeta Nanića', '505. viteške brigade'];
const LAMP_SPACING = 32;   // metres
const POLE_H = 8.5;

function rng(seed: number) {
  let s = (seed % 2147483646) + 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function radialTexture(inner: string, outer: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Night-time lighting: lit house windows and street lamps on the main streets.
 * Lamp poles are always visible; windows, lamp glow and light pools only at night.
 */
export class NightLights {
  readonly group = new THREE.Group();            // always visible (poles)
  private nightOnly = new THREE.Group();         // windows, halos, light pools
  private headMat = new THREE.MeshBasicMaterial({ color: 0x55585c });

  constructor(data: MapData, hf: HeightFn, bTop: number[]) {
    this.group.add(this.nightOnly);
    this.nightOnly.visible = false;
    this.buildWindows(data, hf, bTop);
    this.buildStreetLamps(data, hf);
  }

  setNight(night: boolean) {
    this.nightOnly.visible = night;
    this.headMat.color.set(night ? 0xfff0c8 : 0x55585c);
  }

  /** Window quads on each wall, per floor; ~half lit, some houses completely dark. */
  private buildWindows(data: MapData, hf: HeightFn, bTop: number[]) {
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const warm = [0xffd27a, 0xffc35c, 0xffe3a3, 0xffb24a, 0xdfe8ff].map(h => new THREE.Color(h));
    data.buildings.forEach((b, bi) => {
      if (b.castle || b.h < 3.2 || bTop[bi] == null) return;
      const r = rng(b.id);
      if (r() < 0.18) return;                       // nobody home
      const pts = pairs(b.p);
      const hi = bTop[bi];                          // roof line
      const floors = Math.max(1, Math.min(6, Math.floor(b.h / 2.9)));
      const groundY = hi - b.h;                     // highest ground point under the house
      const homeColour = warm[Math.floor(r() * warm.length)];
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 2.5) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len;
        const ox = uy, oy = -ux;                      // outward normal (polygons are counter-clockwise)
        const n = Math.max(1, Math.floor((len - 0.8) / 3.2));
        for (let f = 0; f < floors; f++) {
          const yc = groundY + 1.5 + f * 2.9;
          if (yc + 0.7 > hi) break;
          for (let k = 0; k < n; k++) {
            if (r() > 0.5) continue;
            const s = ((k + 0.5) / n) * len;
            const cx = ax + ux * s + ox * 0.07, cy = ay + uy * s + oy * 0.07;
            if (hf(cx, cy) > yc - 0.6) continue;    // window would be under the hillside
            const c = r() < 0.12 ? warm[4] : homeColour;
            const v = pos.length / 3;
            for (const [du, dv] of [[-0.6, -0.65], [0.6, -0.65], [0.6, 0.7], [-0.6, 0.7]]) {
              pos.push(cx + ux * du, yc + dv, -(cy + uy * du));
              col.push(c.r, c.g, c.b);
            }
            idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
          }
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    this.nightOnly.add(mesh);
  }

  private buildStreetLamps(data: MapData, hf: HeightFn) {
    type Lamp = { x: number; y: number; px: number; py: number; ang: number; road: number };
    const lamps: Lamp[] = [];
    for (const r of data.roads) {
      if (!r.name || !LIT_STREETS.includes(r.name)) continue;
      const spec = ROAD[r.t] ?? ROAD.residential;
      const pts = pairs(r.p);
      let next = LAMP_SPACING / 2, acc = 0, side = r.id % 2 ? 1 : -1;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
        const len = Math.hypot(bx - ax, by - ay);
        if (len < 0.01) continue;
        const ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy, ny = ux;
        while (next <= acc + len) {
          const s = next - acc, rx = ax + ux * s, ry = ay + uy * s;
          const off = spec.w / 2 + 1.3;
          // pole at the kerb, lamp head hangs over the lane
          lamps.push({
            x: rx + nx * off * side, y: ry + ny * off * side,
            px: rx + nx * (spec.w / 4) * side, py: ry + ny * (spec.w / 4) * side,
            ang: Math.atan2(-ny * side, -nx * side), road: spec.y,
          });
          side = -side as 1 | -1;
          next += LAMP_SPACING;
        }
        acc += len;
      }
    }
    // drop lamps that land almost on top of each other where two lit ways meet
    const kept: Lamp[] = [];
    for (const l of lamps) if (!kept.some(k => Math.hypot(k.x - l.x, k.y - l.y) < 12)) kept.push(l);
    const n = kept.length;
    if (!n) return;

    const poleMat = new THREE.MeshLambertMaterial({ color: 0x4a4f55 });
    const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.14, POLE_H, 6).translate(0, POLE_H / 2, 0), poleMat, n);
    const armLen = 2.4;
    const arms = new THREE.InstancedMesh(new THREE.BoxGeometry(armLen, 0.08, 0.08).translate(armLen / 2, POLE_H - 0.1, 0), poleMat, n);
    const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.75, 0.16, 0.34).translate(armLen, POLE_H - 0.2, 0), this.headMat, n);
    const poolTex = radialTexture('rgba(255,214,140,0.55)', 'rgba(255,190,100,0)');
    const pools = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
      n,
    );
    const halo = new Float32Array(n * 3);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    kept.forEach((l, i) => {
      const g = hf(l.x, l.y);
      q.setFromAxisAngle(up, l.ang);
      m.compose(new THREE.Vector3(l.x, g, -l.y), q, one);
      poles.setMatrixAt(i, m); arms.setMatrixAt(i, m); heads.setMatrixAt(i, m);
      // light pool on the road under the head, tilted with the slope
      const hx = l.x + Math.cos(l.ang) * armLen, hy = l.y + Math.sin(l.ang) * armLen;
      const gh = hf(hx, hy);
      const sx = hf(hx + 1, hy) - hf(hx - 1, hy), sy = hf(hx, hy + 1) - hf(hx, hy - 1);
      const normal = new THREE.Vector3(-sx / 2, 1, sy / 2).normalize();
      m.compose(new THREE.Vector3(hx, gh + ROAD_LIFT + l.road + 0.12, -hy), new THREE.Quaternion().setFromUnitVectors(up, normal), new THREE.Vector3(20, 1, 20));
      pools.setMatrixAt(i, m);
      halo.set([hx, g + POLE_H - 0.35, -hy], i * 3);
    });
    poles.castShadow = arms.castShadow = true;
    this.group.add(poles, arms, heads);

    const haloGeo = new THREE.BufferGeometry();
    haloGeo.setAttribute('position', new THREE.BufferAttribute(halo, 3));
    const halos = new THREE.Points(haloGeo, new THREE.PointsMaterial({
      size: 7, map: radialTexture('rgba(255,240,200,0.95)', 'rgba(255,200,120,0)'), transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    }));
    this.nightOnly.add(pools, halos);
  }
}
