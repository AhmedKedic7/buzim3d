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
}

export const NAMED_BUILDINGS: Record<number, NamedBuilding> = {
  491586315: {
    name: 'Salon namještaja Amir',
    kind: 'Poslovni objekat · namještaj',
    description: 'Salon namještaja Amir u Bužimu.',
  },
};

/** OSM points (by name) to hide, e.g. when they are in the wrong place and replaced above. */
export const HIDDEN_PINS = ['Salon namještaja Amir Bužim'];
