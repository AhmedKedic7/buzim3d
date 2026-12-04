import * as THREE from 'three';
import { box, merge, paint, pairs, strip, type HeightFn } from './geometry';
import type { MapData, XY } from './types';

export interface RoadSpec { w: number; v: number; y: number; c: number; wt: number }

/** roads are drawn this far above the terrain (plus spec.y per road class) */
export const ROAD_LIFT = 0.35;

/** width (m), speed (m/s), draw height, colour, traffic weight */
export const ROAD: Record<string, RoadSpec> = {
  primary: { w: 8.5, v: 13.5, y: 0.32, c: 0x55585c, wt: 4 },
  primary_link: { w: 6, v: 9, y: 0.3, c: 0x55585c, wt: 3 },
  secondary: { w: 7.5, v: 12, y: 0.3, c: 0x5b5e62, wt: 3 },
  tertiary: { w: 7, v: 11, y: 0.28, c: 0x606367, wt: 3 },
  unclassified: { w: 5.5, v: 9, y: 0.26, c: 0x67696c, wt: 2 },
  residential: { w: 5.2, v: 8, y: 0.24, c: 0x6a6c6f, wt: 2 },
  living_street: { w: 4.5, v: 5, y: 0.24, c: 0x6f7173, wt: 1 },
  service: { w: 3.8, v: 5, y: 0.22, c: 0x76787a, wt: 0.5 },
  path: { w: 1.6, v: 0, y: 0.2, c: 0xb9a888, wt: 0 },
};

interface Edge {
  id: number; a: number; b: number; pts: XY[]; cum: number[]; len: number;
  spec: RoadSpec; oneway: boolean; w: number;
}
interface Move { e: Edge; dir: 1 | -1; respawn?: boolean }

type Kind = 'car' | 'van' | 'bus';
export interface Car {
  obj: THREE.Group; len: number; kind: Kind; e: Edge; dir: 1 | -1;
  s: number; speed: number; heading: number | null; vmax: number;
}

const CAR_COLORS = [0xd8d8d8, 0x1f1f22, 0xb8bcc2, 0x2a4f8c, 0x9e1b1b, 0xf3f3f0, 0x3e4a3d, 0x6b6f75, 0xc9a227, 0x7b2f3b, 0x1d6f8a];
const lerpAngle = (a: number, b: number, t: number) => {
  const d = ((((b - a + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
  return a + d * t;
};

/** Vehicles driving on the OSM road graph: right-hand traffic, random turns, simple car-following. */
export class Traffic {
  readonly group = new THREE.Group();
  readonly cars: Car[] = [];
  readonly lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: 0xbbbbbb });
  private bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private edges: Edge[] = [];
  private adj = new Map<number, Move[]>();
  private totalW = 0;
  private cache = new Map<string, { body: THREE.BufferGeometry; lights: THREE.BufferGeometry; len: number }>();

  constructor(data: MapData, centre: XY, private hf: HeightFn, maxCars = 300) {
    this.buildGraph(data);
    for (const e of this.edges) {
      const m = e.pts[Math.floor(e.pts.length / 2)];
      e.w = e.len * e.spec.wt * (1 + 4 * Math.exp(-Math.hypot(m[0] - centre[0], m[1] - centre[1]) / 500));
    }
    this.totalW = this.edges.reduce((s, e) => s + e.w, 0);
    const n = Math.min(maxCars, Math.round(this.edges.reduce((s, e) => s + e.len, 0) / 120));
    for (let i = 0; i < n; i++) {
      const e = this.randomEdge();
      const kind: Kind = i % 37 === 0 ? 'bus' : i % 7 === 0 ? 'van' : 'car';
      const v = this.makeVehicle(kind);
      v.obj.rotation.order = 'YZX';   // heading, then pitch along the slope
      this.group.add(v.obj);
      this.cars.push({
        ...v, kind, e, dir: e.oneway ? 1 : Math.random() < 0.5 ? 1 : -1, s: Math.random() * e.len,
        speed: 0, heading: null, vmax: (0.85 + Math.random() * 0.3) * (kind === 'bus' ? 0.8 : 1),
      });
    }
  }

  private buildGraph(data: MapData) {
    const use = new Map<number, number>();
    const drivable = data.roads.filter(r => ROAD[r.t] && ROAD[r.t].v > 0 && r.n.length * 2 === r.p.length);
    for (const r of drivable) {
      r.n.forEach((id, i) => use.set(id, (use.get(id) ?? 0) + (i === 0 || i === r.n.length - 1 ? 2 : 1)));
    }
    const addAdj = (node: number, v: Move) => {
      if (!this.adj.has(node)) this.adj.set(node, []);
      this.adj.get(node)!.push(v);
    };
    for (const r of drivable) {
      const pts = pairs(r.p);
      let start = 0;
      for (let i = 1; i < r.n.length; i++) {
        if ((use.get(r.n[i]) ?? 0) > 1 || i === r.n.length - 1) {
          const seg = pts.slice(start, i + 1);
          const cum = [0];
          for (let k = 1; k < seg.length; k++) cum.push(cum[k - 1] + Math.hypot(seg[k][0] - seg[k - 1][0], seg[k][1] - seg[k - 1][1]));
          const len = cum[cum.length - 1];
          if (len > 0.5) {
            const e: Edge = { id: this.edges.length, a: r.n[start], b: r.n[i], pts: seg, cum, len, spec: ROAD[r.t], oneway: !!r.ow, w: 0 };
            this.edges.push(e);
            addAdj(e.a, { e, dir: 1 });
            if (!e.oneway) addAdj(e.b, { e, dir: -1 });
          }
          start = i;
        }
      }
    }
  }

  get edgeCount() { return this.edges.length; }

  private randomEdge(): Edge {
    let r = Math.random() * this.totalW;
    for (const e of this.edges) { r -= e.w; if (r <= 0) return e; }
    return this.edges[0];
  }

  private vehicleGeo(kind: Kind, hex: number) {
    const key = kind + hex;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const GLASS = 0x27323d, TYRE = 0x151515;
    const parts: THREE.BufferGeometry[] = [], lights: THREE.BufferGeometry[] = [];
    let len = 4.2, wid = 1.8;
    if (kind === 'bus') {
      len = 11; wid = 2.5;
      parts.push(box(11, 2.8, 2.5, 0, 1.8, 0, hex), box(10.4, 0.8, 2.56, 0, 2.4, 0, GLASS), box(0.05, 1.2, 2.2, 5.51, 2.2, 0, GLASS));
    } else if (kind === 'van') {
      len = 5.2; wid = 2.0;
      parts.push(box(5.2, 2.1, 2.0, 0, 1.35, 0, hex), box(0.9, 0.7, 2.02, 1.9, 1.85, 0, GLASS));
    } else {
      parts.push(box(4.2, 0.9, 1.8, 0, 0.75, 0, hex), box(2.2, 0.7, 1.6, -0.25, 1.55, 0, GLASS), box(1.9, 0.08, 1.5, -0.3, 1.94, 0, hex));
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const w = new THREE.CylinderGeometry(0.36, 0.36, 0.3, 10).rotateX(Math.PI / 2).translate(sx * (len / 2 - 0.9), 0.36, (sz * wid) / 2);
      parts.push(paint(strip(w), TYRE));
    }
    for (const sz of [-1, 1]) {
      lights.push(box(0.08, 0.22, 0.4, len / 2 + 0.02, 0.85, sz * (wid / 2 - 0.35), 0xfff6d8));
      lights.push(box(0.08, 0.22, 0.4, -len / 2 - 0.02, 0.85, sz * (wid / 2 - 0.35), 0xd01818));
    }
    const v = { body: merge(parts), lights: merge(lights), len };
    this.cache.set(key, v);
    return v;
  }

  private makeVehicle(kind: Kind) {
    const hex = kind === 'bus' ? (Math.random() < 0.5 ? 0xe8e4d8 : 0x2b6aa8)
      : kind === 'van' && Math.random() < 0.6 ? 0xf3f3f0 : CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)];
    const v = this.vehicleGeo(kind, hex);
    const obj = new THREE.Group();
    const body = new THREE.Mesh(v.body, this.bodyMat);
    body.castShadow = true;
    obj.add(body, new THREE.Mesh(v.lights, this.lightMat));
    return { obj, len: v.len };
  }

  private sample(e: Edge, dist: number): [number, number, number, number] {
    const cum = e.cum;
    let lo = 0, hi = cum.length - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cum[mid] <= dist) lo = mid; else hi = mid - 1; }
    const a = e.pts[lo], b = e.pts[lo + 1], segLen = cum[lo + 1] - cum[lo] || 1;
    const t = Math.min(Math.max((dist - cum[lo]) / segLen, 0), 1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / segLen, (b[1] - a[1]) / segLen];
  }

  private next(car: Car): Move {
    const node = car.dir > 0 ? car.e.b : car.e.a;
    const opts = (this.adj.get(node) ?? []).filter(o => !(o.e === car.e && o.dir === -car.dir));
    if (!opts.length) {
      if (!car.e.oneway) return { e: car.e, dir: car.dir > 0 ? -1 : 1 };   // dead end: turn around
      return { e: this.randomEdge(), dir: 1, respawn: true };
    }
    const tot = opts.reduce((s, o) => s + o.e.spec.wt + 0.2, 0);
    let r = Math.random() * tot;
    for (const o of opts) { r -= o.e.spec.wt + 0.2; if (r <= 0) return o; }
    return opts[0];
  }

  update(dt: number) {
    const lanes = new Map<number, Car[]>();
    for (const c of this.cars) {
      const k = c.e.id * 2 + (c.dir > 0 ? 1 : 0);
      if (!lanes.has(k)) lanes.set(k, []);
      lanes.get(k)!.push(c);
    }
    for (const lane of lanes.values()) {
      lane.sort((a, b) => a.s - b.s);
      for (let i = 0; i < lane.length; i++) {
        const c = lane[i], ahead = lane[i + 1];
        let target = c.e.spec.v * c.vmax;
        const remain = c.e.len - c.s;
        if (remain < 12 && c.e.len > 15) target = Math.min(target, 4 + remain * 0.5);   // slow at junctions
        if (ahead) {
          const gap = ahead.s - c.s - (ahead.len + c.len) / 2;
          target = Math.min(target, Math.max(0, (gap - 2.5) * 1.2));
        }
        c.speed += Math.max(Math.min(target - c.speed, 4 * dt), -9 * dt);
        c.s += Math.max(c.speed, 0) * dt;
        while (c.s >= c.e.len) {
          const over = c.s - c.e.len, n = this.next(c);
          c.e = n.e; c.dir = n.dir;
          c.s = n.respawn ? Math.random() * n.e.len : over;
          if (n.respawn) c.heading = null;
        }
        const dist = c.dir > 0 ? c.s : c.e.len - c.s;
        let [x, y, tx, ty] = this.sample(c.e, dist);
        if (c.dir < 0) { tx = -tx; ty = -ty; }
        const off = c.e.oneway ? 0 : c.e.spec.w * 0.25;
        x += ty * off; y += -tx * off;   // drive on the right
        const h = Math.atan2(ty, tx);
        c.heading = c.heading == null ? h : lerpAngle(c.heading, h, 1 - Math.exp(-dt * 9));
        const half = c.len / 2, hf = this.hf;
        const front = hf(x + tx * half, y + ty * half), rear = hf(x - tx * half, y - ty * half);
        c.obj.position.set(x, (front + rear) / 2 + ROAD_LIFT + c.e.spec.y, -y);
        c.obj.rotation.set(0, c.heading, Math.atan2(front - rear, c.len));
      }
    }
  }

  setNight(night: boolean) { this.lightMat.color.set(night ? 0xffffff : 0xbbbbbb); }

  pickFollowTarget(): Car {
    const pool = this.cars.filter(c => c.kind !== 'bus' && c.e.spec.wt >= 2);
    const from = pool.length ? pool : this.cars;
    return from[Math.floor(Math.random() * from.length)];
  }
}
