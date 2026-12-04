export type XY = [number, number];

/** Info block attached to named OSM features (produced by tools/build_data.py). */
export interface Info {
  name: string;
  kind: string;
  wiki: string | null;
  addr: string | null;
}

export interface BuildingData {
  id: number;
  /** flat polygon [x0,y0,x1,y1,...] in metres, x = east, y = north */
  p: number[];
  h: number;
  /** oriented box for a hipped roof: cx, cy, angle, length, width */
  r?: [number, number, number, number, number];
  c?: number;
  m?: 1;
  castle?: 1;
  info?: Info;
}

export interface RoadData { id: number; t: string; n: number[]; p: number[]; name: string | null; ow: 0 | 1 }
/** tn = 1: covered (tunnel/culvert), the river flows under a road or platform */
export interface WaterData { t: string; p: number[]; name: string | null; tn?: 1 }
export interface AreaData { id: number; t: string; sp?: string | null; p: number[]; name: string | null }
export interface PointInfo extends Info { x: number; y: number; area?: 1; osm?: number; place?: string | null }

export interface TerrainMeta { x0: number; y0: number; step: number; nx: number; ny: number; h0: number; min: number; max: number }

export interface MapData {
  origin: [number, number];
  bounds: number[];
  buildings: BuildingData[];
  roads: RoadData[];
  water: WaterData[];
  areas: AreaData[];
  pins: PointInfo[];
  landmarks: PointInfo[];
  trees: number[];
}

export type LandmarkCategory = 'attraction' | 'wiki' | 'building' | 'poi' | 'town';

/** Anything clickable on the map: a building, a point of interest or a custom attraction. */
export interface Landmark {
  id: string;
  name: string;
  kind: string;
  category: LandmarkCategory;
  wiki: string | null;
  addr?: string | null;
  description?: string;
  links?: { label: string; url: string }[];
  /** label anchor in world space [x, y(up), z] */
  pos: [number, number, number];
  buildingIndex?: number;
  osmUrl?: string;
  /** shown in the sidebar list */
  listed: boolean;
  /** label always visible (named via src/data/places.ts) */
  pinned?: boolean;
}

/** Custom attraction defined in src/data/attractions.ts */
export interface Attraction {
  id: string;
  name: string;
  kind: string;
  /** where it is: either a point, or the id of an OSM area (way) in the map data */
  lat?: number;
  lon?: number;
  osmWay?: number;
  description: string;
  /** e.g. "bs:Article title" — set when a Wikipedia article exists */
  wiki: string | null;
  model: 'fountain' | 'turbe' | 'stadium' | 'court';
  /** court: direction of the long side in degrees (0 = east, 90 = north) and size in metres; ignored with osmWay */
  angle?: number;
  size?: [number, number];
  /** court: basketball hoops at both ends */
  hoops?: boolean;
  links?: { label: string; url: string }[];
}

export interface WikiSummary {
  title: string;
  description: string | null;
  extract: string | null;
  image: string | null;
  url: string;
  en: string | null;
}
