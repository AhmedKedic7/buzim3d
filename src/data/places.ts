/**
 * Names for buildings that OpenStreetMap has without a name (or with a wrong one).
 * Key = OSM way id of the building: click the building in the map → "OpenStreetMap" button
 * shows the id in the link (openstreetmap.org/way/<id>).
 */
export interface NamedBuilding {
  name: string;
  kind: string;
  description?: string;
  /** e.g. "bs:Article title" */
  wiki?: string | null;
  /** wall height in metres (overrides the estimate) */
  height?: number;
  /** flat-roof colour, e.g. 0xe4e2dc */
  roof?: number;
}

export const NAMED_BUILDINGS: Record<number, NamedBuilding> = {
  491586315: {
    name: 'Salon namještaja Amir',
    kind: 'Poslovni objekat · namještaj',
    description: 'Salon namještaja Amir u Bužimu.',
  },
  375421472: {
    name: 'Sportska dvorana Bužim',
    kind: 'Sportska dvorana',
    description: 'Gradska sportska dvorana pored Mješovite srednje škole Bužim.',
    height: 11,
    roof: 0xe6e4df,
  },
};

/** OSM points (by name) to hide, e.g. when they are in the wrong place and replaced above. */
export const HIDDEN_PINS = ['Salon namještaja Amir Bužim'];
