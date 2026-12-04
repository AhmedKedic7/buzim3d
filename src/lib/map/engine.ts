import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import {
  castleTowers, centroidOf, dashes, densify, fountain, hipRoof, merge, minaret, obb, paint, pairs, ribbon, ribbonMesh,
  court, stadium, strip, turbe, type RibbonBuffer,
} from './geometry';
import { NightLights } from './nightlights';
import type { Terrain } from './terrain';
import { HIDDEN_PINS, NAMED_BUILDINGS } from '@/data/places';
import { ROAD, ROAD_LIFT, Traffic, type Car } from './traffic';
import type { Attraction, BuildingData, Landmark, MapData, WaterData, XY } from './types';

export interface EngineEvents {
  onSelect(l: Landmark | null): void;
  onFollowChange(following: boolean): void;
}
export interface EngineOptions {
  /** jump camera moves instead of animating (used for headless screenshots) */
  snap?: boolean;
}

const NAME_FIXES: Record<string, string> = { 'Gradska džamijia': 'Gradska džamija' };
const fixName = (n: string) => NAME_FIXES[n] ?? n;
export const slugify = (s: string) =>
  s.toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const DAY = { sky: 0xbcd3dc, fog: 0xc9dbe0, hemi: 1.0, sun: 2.2, amb: 0.35 };
const NIGHT = { sky: 0x0d1626, fog: 0x0d1626, hemi: 0.18, sun: 0.12, amb: 0.12 };
const SUN_OFFSET = new THREE.Vector3(-380, 620, 300);
const WALLS = [0xf1ece1, 0xe9e2d2, 0xf4f1ea, 0xe6dccb, 0xdcd6cb, 0xefe5d3];
const ROOFS = [0xa4472c, 0x9b3f28, 0xb0563a, 0x8a3b27, 0x6e4a3a, 0x9d4a33];
const LAND: Record<string, string> = {
  base: '#8fa868', forest: '#5a7a40', wood: '#5a7a40', grass: '#9bb874', meadow: '#9db56d', farmland: '#b3b77a',
  orchard: '#9fb46a', residential: '#a3ad88', retail: '#bfb7a5', commercial: '#bfb7a5', industrial: '#b2aa9d',
  quarry: '#c9c2b4', cemetery: '#86a273', school: '#cdc3a3', park: '#8db86a', pitch: '#6fa055',
};
const WOODEN_MOSQUE = 'Stara drvena džamija';

export class MapEngine {
  readonly landmarks: Landmark[] = [];
  private renderer: THREE.WebGLRenderer;
  private labelRenderer: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: MapControls;
  private hemi: THREE.HemisphereLight;
  private amb: THREE.AmbientLight;
  private sun: THREE.DirectionalLight;
  private buildingMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  private triIndex: [number, number][] = [];   // [first triangle, building index]
  private bBase: number[] = [];                // per building: wall foot (lowest ground) and roof height
  private bTop: number[] = [];
  private pickables: THREE.Object3D[] = [];
  private labels: { l: Landmark; obj: CSS2DObject; always: boolean }[] = [];
  private highlight: THREE.Mesh | null = null;
  private hlMat = new THREE.MeshBasicMaterial({
    color: 0xffb347, transparent: true, opacity: 0.45, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  });
  private traffic: Traffic;
  private night!: NightLights;
  private trafficOn = true;
  private follow: Car | null = null;
  private flight: { t: number; fromT: THREE.Vector3; toT: THREE.Vector3; fromC: THREE.Vector3; toC: THREE.Vector3 } | null = null;
  private home: { target: THREE.Vector3; offset: THREE.Vector3 };
  private streams: THREE.Mesh[] = [];
  private clock = new THREE.Clock();
  private raf = 0;
  private ray = new THREE.Raycaster();
  private downAt: [number, number] | null = null;
  private cleanup: (() => void)[] = [];
  private H: (x: number, y: number) => number;
  private centre: XY;

  constructor(
    private container: HTMLElement,
    private data: MapData,
    private terrain: Terrain,
    attractions: Attraction[],
    private events: EngineEvents,
    private opts: EngineOptions = {},
  ) {
    this.H = (x, y) => terrain.heightAt(x, y);
    const { clientWidth: w, clientHeight: h } = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(w, h);
    Object.assign(this.labelRenderer.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    container.appendChild(this.labelRenderer.domElement);

    this.scene.background = new THREE.Color(DAY.sky);
    this.scene.fog = new THREE.Fog(DAY.fog, 1800, 7000);
    this.camera = new THREE.PerspectiveCamera(45, w / h, 1, 14000);
    this.controls = new MapControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, {
      enableDamping: true, dampingFactor: 0.08, maxPolarAngle: 1.45, minDistance: 25, maxDistance: 5000, screenSpacePanning: false,
    });

    this.hemi = new THREE.HemisphereLight(0xeaf4ff, 0x5e6b48, DAY.hemi);
    this.amb = new THREE.AmbientLight(0xffffff, DAY.amb);
    this.sun = new THREE.DirectionalLight(0xfff1dc, DAY.sun);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -420, right: 420, top: 420, bottom: -420, near: 10, far: 2000 });
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.hemi, this.amb, this.sun, this.sun.target);

    const townHall = data.buildings.find(b => b.info?.name === 'Općina Bužim');
    this.centre = townHall ? centroidOf(townHall.p) : [0, 0];

    this.buildGround();
    this.buildRibbons();
    this.buildBuildings();
    this.night = new NightLights(data, this.H, this.bTop);
    this.scene.add(this.night.group);
    this.buildTrees();
    this.buildAttractions(attractions);
    this.buildLabels(attractions);

    this.traffic = new Traffic(data, this.centre, this.H);
    this.scene.add(this.traffic.group);

    const [cx, cy] = this.centre;
    this.home = { target: new THREE.Vector3(cx, this.H(cx, cy), -cy), offset: new THREE.Vector3(-520, 470, 640) };
    this.camera.position.copy(this.home.target).add(this.home.offset);
    this.controls.target.copy(this.home.target);

    this.bindEvents();
    this.frame();
  }

  // ---------------------------------------------------------------- public API
  focus(l: Landmark) {
    this.stopFollow();
    const CLOSE: Record<string, number> = { fiskija: 90, 'turbe-izeta-nanica': 75, 'gradski-stadion': 190 };
    if (l.id.startsWith('igraliste')) CLOSE[l.id] = 95;
    const dist = l.category === 'town' ? 1100 : CLOSE[l.id] ?? 260;
    this.flyTo(new THREE.Vector3(...l.pos), dist);
  }

  setSelected(l: Landmark | null) {
    if (this.highlight) {
      this.scene.remove(this.highlight);
      this.highlight.geometry.dispose();
      this.highlight = null;
    }
    const bi = l?.buildingIndex;
    if (bi == null) return;
    const b = this.data.buildings[bi];
    const shape = new THREE.Shape(pairs(b.p).map(([x, y]) => new THREE.Vector2(x, y)));
    const roof = b.r ? Math.min(b.r[4] * 0.38, 4.2) : 0;
    const g = new THREE.ExtrudeGeometry(shape, { depth: this.bTop[bi] - this.bBase[bi] + roof + 0.6, bevelEnabled: false });
    g.rotateX(-Math.PI / 2).translate(0, this.bBase[bi], 0);
    this.highlight = new THREE.Mesh(g, this.hlMat);
    this.scene.add(this.highlight);
  }

  setTraffic(on: boolean) {
    this.trafficOn = on;
    this.traffic.group.visible = on;
    if (!on) this.stopFollow();
  }

  setNight(night: boolean) {
    const P = night ? NIGHT : DAY;
    (this.scene.background as THREE.Color).set(P.sky);
    (this.scene.fog as THREE.Fog).color.set(P.fog);
    this.hemi.intensity = P.hemi;
    this.sun.intensity = P.sun;
    this.amb.intensity = P.amb;
    this.sun.color.set(night ? 0x9fb4ff : 0xfff1dc);
    this.buildingMat.emissive.set(night ? 0x0b0906 : 0x000000);
    this.traffic.setNight(night);
    this.night.setNight(night);
  }

  followRandomCar() {
    if (!this.trafficOn) this.setTraffic(true);
    this.follow = this.traffic.pickFollowTarget();
    this.flight = null;
    this.events.onFollowChange(true);
  }

  stopFollow() {
    if (!this.follow) return;
    this.follow = null;
    this.events.onFollowChange(false);
  }

  flyHome() {
    this.stopFollow();
    this.flight = {
      t: 0, fromT: this.controls.target.clone(), toT: this.home.target.clone(),
      fromC: this.camera.position.clone(), toC: this.home.target.clone().add(this.home.offset),
    };
  }

  get stats() { return { roadSegments: this.traffic.edgeCount, vehicles: this.traffic.cars.length }; }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach(f => f());
    this.controls.dispose();
    this.scene.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.MeshLambertMaterial | undefined;
      if (mat && 'map' in mat && mat.map) mat.map.dispose();
    });
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labelRenderer.domElement.remove();
  }

  // ---------------------------------------------------------------- scene building
  private buildGround() {
    const t = this.terrain;
    this.scene.add(t.buildMesh(t.paintTexture(this.data.areas, LAND)));
    // skirt far beyond the terrain so the edge never shows a void
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), new THREE.MeshLambertMaterial({ color: 0x8fa868 }));
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.y = t.meta.min - 3;
    this.scene.add(skirt);
  }

  private buildRibbons() {
    const H = this.H;
    const roads: RibbonBuffer = { pos: [], col: [] }, marks: RibbonBuffer = { pos: [], col: [] }, water: RibbonBuffer = { pos: [], col: [] };
    const white = new THREE.Color(0xf2f0e6);
    for (const r of this.data.roads) {
      const spec = ROAD[r.t] ?? ROAD.residential;
      const pts = densify(pairs(r.p), 5);
      ribbon(pts, spec.w, ROAD_LIFT + spec.y, roads, new THREE.Color(spec.c), H);
      if (['primary', 'secondary', 'tertiary'].includes(r.t)) dashes(pts, ROAD_LIFT + spec.y + 0.04, marks, white, H);
    }
    const widthOf = (w: WaterData) => (w.t === 'river' ? 11 : w.t === 'stream' ? (w.name === 'Bužimica' ? 7 : 3.5) : 2);
    const key = ([x, y]: XY) => `${Math.round(x)},${Math.round(y)}`;
    const openEnds = new Set<string>();
    for (const w of this.data.water) {
      if (w.tn) continue;   // covered sections run under the road/platform
      const pts = pairs(w.p);
      ribbon(densify(pts, 5), widthOf(w), 0.3, water, new THREE.Color(0x4f86ab), H);
      openEnds.add(key(pts[0])).add(key(pts[pts.length - 1]));
    }
    // concrete headwalls where the river enters / leaves a covered section
    const portals: THREE.BufferGeometry[] = [];
    for (const w of this.data.water) {
      if (!w.tn) continue;
      const pts = pairs(w.p), width = widthOf(w);
      const ends: [XY, XY][] = [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]];
      for (const [p, q] of ends) {
        if (!openEnds.has(key(p))) continue;
        let ox = p[0] - q[0], oy = p[1] - q[1];   // outward: from the tunnel towards the open water
        const l = Math.hypot(ox, oy) || 1; ox /= l; oy /= l;
        const rot = Math.atan2(ox, -oy), y0 = H(p[0], p[1]);
        const place = (g: THREE.BufferGeometry, out: number) =>
          g.rotateY(rot).translate(p[0] + ox * out, y0, -(p[1] + oy * out));
        portals.push(
          paint(strip(place(new THREE.BoxGeometry(width + 3, 2.2, 1.0).translate(0, 0.4, 0), -0.5)), 0xa9a69f),
          paint(strip(place(new THREE.BoxGeometry(width * 0.8, 1.0, 0.12).translate(0, 0.45, 0), 0.02)), 0x1b2023),
        );
      }
    }
    const off = (f: number) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    this.scene.add(
      ribbonMesh(roads, new THREE.MeshLambertMaterial({ vertexColors: true, ...off(-2) })),
      ribbonMesh(marks, new THREE.MeshBasicMaterial({ vertexColors: true, ...off(-4) })),
      ribbonMesh(water, new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 80, specular: 0x88aacc, ...off(-1) })),
    );
    if (portals.length) {
      const m = new THREE.Mesh(merge(portals), new THREE.MeshLambertMaterial({ vertexColors: true }));
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
    }
  }

  private buildBuildings() {
    const geos: THREE.BufferGeometry[] = [];
    let tri = 0;
    this.data.buildings.forEach((b, bi) => {
      const g = this.buildingGeometry(b, bi);
      if (!g) return;
      this.triIndex.push([tri, bi]);
      tri += g.attributes.position.count / 3;
      geos.push(g);
    });
    const mesh = new THREE.Mesh(merge(geos), this.buildingMat);
    mesh.castShadow = mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.pickables.push(mesh);
  }

  /** Walls run from the lowest ground point under the footprint; the roof sits `h` above the highest. */
  private buildingGeometry(b: BuildingData, bi: number): THREE.BufferGeometry | null {
    const named = NAMED_BUILDINGS[b.id];
    if (named?.height) b.h = named.height;
    const pts = pairs(b.p);
    const [lo, hi] = this.terrain.range(b.p);
    const base = lo - 0.4, top = hi + b.h;
    this.bBase[bi] = base; this.bTop[bi] = top;
    const wooden = b.info?.name === WOODEN_MOSQUE;
    const wallHex = b.castle ? 0x9c9486 : wooden ? 0x7a5236 : WALLS[b.c ?? 0];
    const parts: THREE.BufferGeometry[] = [];
    try {
      const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
      if (b.castle) {   // hollow fortress: outer wall around a courtyard
        const [cx, cy] = centroidOf(b.p);
        const r = Math.max(...pts.map(([x, y]) => Math.hypot(x - cx, y - cy)));
        const k = Math.max(0.5, 1 - 8 / r);
        shape.holes.push(new THREE.Path(pts.map(([x, y]) => new THREE.Vector2(cx + (x - cx) * k, cy + (y - cy) * k))));
      }
      const g = new THREE.ExtrudeGeometry(shape, { depth: top - base, bevelEnabled: false });
      g.rotateX(-Math.PI / 2).translate(0, base, 0);
      const n = g.attributes.normal, col = new Float32Array(n.count * 3);
      const wc = new THREE.Color(wallHex), rc = new THREE.Color(named?.roof ?? (b.castle ? 0x8b8478 : 0x8c8a86));
      for (let i = 0; i < n.count; i++) {
        const c = n.getY(i) > 0.5 ? rc : wc;
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts.push(strip(g));
    } catch {
      return null;
    }
    if (b.r) parts.push(hipRoof(b.r, top, wooden ? 0x4b3a2d : ROOFS[(b.id >> 3) % ROOFS.length]));
    if (b.m) parts.push(minaret(pts, wooden, hi));
    if (b.castle) parts.push(...castleTowers(pts, b.h, top, this.H));
    return parts.length > 1 ? merge(parts) : parts[0];
  }

  private buildTrees() {
    const T = this.data.trees, n = T.length / 2;
    const crownGeo = new THREE.ConeGeometry(2.6, 7, 7).translate(0, 6, 0);
    const trunkGeo = new THREE.CylinderGeometry(0.3, 0.4, 2.6, 5).translate(0, 1.3, 0);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x5b4330 }), n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const greens = [0x46663a, 0x557a3f, 0x3e5c35, 0x5f8445, 0x4c6e3a].map(h => new THREE.Color(h));
    for (let i = 0; i < n; i++) {
      const k = Math.sin(i * 12.9898) * 43758.5453, r = k - Math.floor(k);
      const sc = 0.7 + r * 0.8, x = T[i * 2], y = T[i * 2 + 1];
      p.set(x, this.H(x, y) - 0.3, -y);
      q.setFromAxisAngle(up, r * 6.28);
      s.set(sc, sc * (0.85 + r * 0.4), sc);
      m.compose(p, q, s);
      crowns.setMatrixAt(i, m);
      trunks.setMatrixAt(i, m);
      crowns.setColorAt(i, greens[Math.floor(r * greens.length)]);
    }
    crowns.castShadow = true;
    this.scene.add(crowns, trunks);
  }

  private project(lat: number, lon: number): XY {
    const [lat0, lon0] = this.data.origin;
    return [(lon - lon0) * Math.cos((lat0 * Math.PI) / 180) * 111320, (lat - lat0) * 110574];
  }

  /** Where an attraction is: its OSM area polygon, or a lat/lon point. */
  private locate(a: Attraction): { poly: XY[] | null; at: XY } | null {
    if (a.osmWay != null) {
      const area = this.data.areas.find(x => x.id === a.osmWay);
      if (!area) { console.warn(`Attraction ${a.id}: OSM way ${a.osmWay} not in map data`); return null; }
      const poly = pairs(area.p);
      return { poly, at: centroidOf(area.p) };
    }
    if (a.lat != null && a.lon != null) return { poly: null, at: this.project(a.lat, a.lon) };
    return null;
  }

  private buildAttractions(list: Attraction[]) {
    const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    for (const a of list) {
      const loc = this.locate(a);
      if (!loc) continue;
      const [x, y] = loc.at, ground = this.H(x, y);
      let group: THREE.Group, labelH = 7;

      if (a.model === 'stadium' && loc.poly) {
        // stand faces the town centre
        const [, , ang] = obb(loc.poly);
        const lz: XY = [Math.sin(ang), -Math.cos(ang)];      // map direction of the model's local +z
        const toTown: XY = [this.centre[0] - x, this.centre[1] - y];
        const s = stadium(loc.poly, this.H, lz[0] * toTown[0] + lz[1] * toTown[1] >= 0 ? 1 : -1);
        group = s.group;
        labelH = s.level - ground + 14;
      } else if (a.model === 'court') {
        let [cx, cy] = loc.at, ang = ((a.angle ?? 0) * Math.PI) / 180, [L, Wd] = a.size ?? [40, 20];
        if (loc.poly) [cx, cy, ang, L, Wd] = obb(loc.poly);
        const c = court(cx, cy, ang, L, Wd, this.H, !!a.hoops);
        group = c.group;
        labelH = c.level - ground + 9;
      } else if (a.model === 'turbe' && loc.poly) {
        group = new THREE.Group();
        const mesh = new THREE.Mesh(turbe(loc.poly, ground), solidMat);
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
        labelH = 10;
      } else {
        const f = fountain();
        group = new THREE.Group();
        group.position.set(x, ground, -y);
        const solid = new THREE.Mesh(f.solid, solidMat);
        solid.castShadow = solid.receiveShadow = true;
        const streams = new THREE.Mesh(f.streams, new THREE.MeshBasicMaterial({ color: 0xa9d8f0, transparent: true, opacity: 0.75 }));
        this.streams.push(streams);
        group.add(solid, new THREE.Mesh(f.water, new THREE.MeshPhongMaterial({ color: 0x5ea3c9, shininess: 90, specular: 0xbfe3ff })), streams);
      }

      const l: Landmark = {
        id: a.id, name: a.name, kind: a.kind, category: 'attraction', wiki: a.wiki,
        description: a.description, links: a.links, pos: [x, ground + labelH, -y], listed: true,
        osmUrl: a.osmWay ? `https://www.openstreetmap.org/way/${a.osmWay}` : undefined,
      };
      this.landmarks.push(l);
      group.traverse(o => { o.userData.landmark = l; });
      this.scene.add(group);
      this.pickables.push(group);
    }
  }

  private buildLabels(attractions: Attraction[]) {
    const D = this.data, H = this.H;
    const covered = new Set(attractions.map(a => a.osmWay).filter(Boolean));
    D.buildings.forEach((b, bi) => {
      const named = NAMED_BUILDINGS[b.id];
      if (!b.info && !named) return;
      const [x, y] = centroidOf(b.p);
      const name = named?.name ?? fixName(b.info!.name);
      const wiki = named ? named.wiki ?? null : b.info!.wiki;
      this.landmarks.push({
        id: slugify(name), name, kind: named?.kind ?? b.info!.kind, wiki, addr: b.info?.addr,
        description: named?.description, pinned: !!named,
        category: wiki ? 'wiki' : 'building', buildingIndex: bi, listed: true,
        pos: [x, this.bTop[bi] + (b.castle ? 16 : b.m ? 20 : 6), -y], osmUrl: `https://www.openstreetmap.org/way/${b.id}`,
      });
    });
    for (const p of D.landmarks) {
      if (p.osm && covered.has(p.osm)) continue;   // has its own attraction entry
      const name = fixName(p.name);
      this.landmarks.push({
        id: slugify(name), name, kind: p.kind, wiki: p.wiki, category: p.wiki ? 'wiki' : 'building',
        pos: [p.x, H(p.x, p.y) + 8, -p.y], listed: true, osmUrl: p.osm ? `https://www.openstreetmap.org/way/${p.osm}` : undefined,
      });
    }
    for (const p of D.pins) {
      if (p.name === 'Bužim' && !p.place) continue;   // duplicate untyped node
      if (HIDDEN_PINS.includes(p.name)) continue;
      const g = H(p.x, p.y);
      if (p.place === 'town') {
        this.landmarks.push({ id: 'buzim', name: 'Bužim', kind: 'Grad', wiki: p.wiki, category: 'town', pos: [p.x, g + 70, -p.y], listed: true });
      } else if (p.place && !p.wiki) {
        this.addLabel({ id: slugify(p.name), name: p.name, kind: p.kind, wiki: null, category: 'poi', pos: [p.x, g + 25, -p.y], listed: false }, 'place', true, false);
      } else {
        this.landmarks.push({
          id: slugify(p.name), name: p.name, kind: p.kind, wiki: p.wiki, category: p.wiki ? 'wiki' : 'poi',
          pos: [p.x, g + (p.place ? 30 : 7), -p.y], listed: !!p.wiki,
        });
      }
    }
    for (const l of this.landmarks) {
      const cls = l.category === 'town' ? 'place town' : l.category === 'attraction' ? `attraction ${l.id}`
        : l.wiki ? 'wiki' : l.pinned ? 'business' : 'minor';
      this.addLabel(l, cls, l.pinned || (l.category !== 'building' && l.category !== 'poi'), true);
    }
  }

  private addLabel(l: Landmark, cls: string, always: boolean, clickable: boolean) {
    const el = document.createElement('div');
    el.className = `map-label ${cls}`;
    el.textContent = l.name;
    if (clickable) {
      el.addEventListener('click', ev => { ev.stopPropagation(); this.events.onSelect(l); if (l.category === 'town') this.focus(l); });
    } else {
      el.style.pointerEvents = 'none';
    }
    const obj = new CSS2DObject(el);
    obj.position.set(...l.pos);
    this.scene.add(obj);
    this.labels.push({ l, obj, always });
  }

  // ---------------------------------------------------------------- interaction
  private pointer(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  private pick(e: PointerEvent): Landmark | { plain: BuildingData; index: number } | null {
    this.ray.setFromCamera(this.pointer(e), this.camera);
    const hit = this.ray.intersectObjects(this.pickables, true)[0];
    if (!hit) return null;
    if (hit.object.userData.landmark) return hit.object.userData.landmark as Landmark;
    const t = this.triIndex;
    let lo = 0, hi = t.length - 1;
    const f = hit.faceIndex ?? 0;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (t[mid][0] <= f) lo = mid; else hi = mid - 1; }
    const index = t[lo][1];
    return this.landmarks.find(l => l.buildingIndex === index) ?? { plain: this.data.buildings[index], index };
  }

  private bindEvents() {
    const el = this.renderer.domElement;
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(k, f as EventListener, o);
      this.cleanup.push(() => t.removeEventListener(k, f as EventListener));
    };
    on(el, 'pointerdown', e => {
      this.downAt = [e.clientX, e.clientY];
      if (e.button === 2) this.stopFollow();
    });
    on(el, 'pointerup', e => {
      if (!this.downAt || Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) > 5) return;
      const p = this.pick(e);
      if (!p) return this.events.onSelect(null);
      if ('plain' in p) {
        this.events.onSelect({
          id: `way-${p.plain.id}`, name: 'Stambeni objekat', kind: `Zgrada · visina ≈ ${Math.round(p.plain.h)} m`,
          category: 'building', wiki: null, buildingIndex: p.index, pos: [0, 0, 0], listed: false,
          osmUrl: `https://www.openstreetmap.org/way/${p.plain.id}`,
        });
      } else this.events.onSelect(p);
    });
    on(el, 'pointermove', e => {
      if (e.buttons) return;
      const p = this.pick(e);
      el.style.cursor = p && !('plain' in p) ? 'pointer' : '';
    });
    on(el, 'wheel', () => this.stopFollow(), { passive: true });
    const ro = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = this.container;
      if (!w || !h) return;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.labelRenderer.setSize(w, h);
    });
    ro.observe(this.container);
    this.cleanup.push(() => ro.disconnect());
  }

  private flyTo(pos: THREE.Vector3, dist: number) {
    const target = pos.clone().setY(this.H(pos.x, -pos.z));
    const dir = this.camera.position.clone().sub(this.controls.target).setY(0).normalize();
    if (!Number.isFinite(dir.x) || dir.lengthSq() < 0.5) dir.set(-0.6, 0, 0.8);
    const toC = target.clone().add(dir.multiplyScalar(dist * 0.85));
    toC.y = target.y + dist * 0.6;
    this.flight = { t: 0, fromT: this.controls.target.clone(), toT: target, fromC: this.camera.position.clone(), toC };
  }

  private frame = () => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const { camera, controls } = this;

    if (this.flight) {
      const f = this.flight;
      f.t = this.opts.snap ? 1 : Math.min(f.t + dt / 1.4, 1);
      const k = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
      controls.target.lerpVectors(f.fromT, f.toT, k);
      camera.position.lerpVectors(f.fromC, f.toC, k);
      if (f.t >= 1) this.flight = null;
    }
    if (this.trafficOn) this.traffic.update(dt);
    if (this.follow) {   // chase camera behind the followed car
      const p = this.follow.obj.position, h = this.follow.obj.rotation.y;
      const want = new THREE.Vector3(p.x - Math.cos(h) * 18, p.y + 8, p.z + Math.sin(h) * 18);
      camera.position.lerp(want, 1 - Math.exp(-dt * (this.opts.snap ? 1e3 : 3)));
      controls.target.lerp(p, 1 - Math.exp(-dt * (this.opts.snap ? 1e3 : 6)));
    } else if (!this.flight) {
      // keep the orbit pivot on the ground while panning over hills
      const g = this.H(controls.target.x, -controls.target.z);
      const dy = (g - controls.target.y) * Math.min(1, dt * 4);
      controls.target.y += dy;
      camera.position.y += dy;
    }
    controls.update();
    // never go below the terrain
    const minY = this.H(camera.position.x, -camera.position.z) + 6;
    if (camera.position.y < minY) camera.position.y = minY;

    const time = this.clock.elapsedTime;
    for (const s of this.streams) s.scale.set(1 + Math.sin(time * 23) * 0.08, 1, 1 + Math.cos(time * 19) * 0.08);

    this.sun.target.position.copy(controls.target);
    this.sun.position.copy(controls.target).add(SUN_OFFSET);

    const camDist = camera.position.distanceTo(controls.target);
    for (const { l, obj, always } of this.labels) {
      if (l.category === 'town' || (l.category === 'poi' && always)) continue;
      const d = camera.position.distanceTo(obj.position);
      obj.visible = always ? d < (l.category === 'attraction' ? 2400 : 3200) : d < 700 && camDist < 900;
    }

    this.renderer.render(this.scene, camera);
    this.labelRenderer.render(this.scene, camera);
  };
}

