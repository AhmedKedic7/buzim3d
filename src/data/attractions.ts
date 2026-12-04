import type { Attraction } from '@/lib/map/types';

/**
 * Attractions with their own 3D model and info panel.
 * Position: `lat`/`lon` (right-click a spot in Google Maps to copy coordinates),
 * or `osmWay` = id of the area in OpenStreetMap (openstreetmap.org/way/<id>).
 * Set `wiki: 'bs:Article title'` to show a Wikipedia summary.
 */
export const ATTRACTIONS: Attraction[] = [
  {
    id: 'fiskija',
    name: 'Fiskija',
    kind: 'Javna česma · atrakcija',
    // next to Centar za kulturu, sport i informisanje (approximate position)
    lat: 45.06084,
    lon: 16.03247,
    description:
      'Javna česma u centru Bužima, odmah kod Centra za kulturu, sport i informisanje. Jedna od atrakcija grada.',
    wiki: null,
    model: 'fountain',
    links: [
      { label: 'Google Maps', url: 'https://www.google.com/maps/search/?api=1&query=45.06084,16.03247' },
    ],
  },
  {
    id: 'turbe-izeta-nanica',
    name: 'Turbe generala Izeta Nanića',
    kind: 'Turbe · spomen-obilježje',
    osmWay: 304077095,
    description: 'Turbe generala Izeta Nanića i šehida 505. viteške brigade.',
    wiki: 'bs:Izet Nanić',
    model: 'turbe',
  },
  {
    id: 'gradski-stadion',
    name: 'Gradski stadion Bužim',
    kind: 'Stadion · NK Vitez Bužim',
    osmWay: 258741542,
    description: 'Gradski stadion u Bužimu, domaći teren NK Vitez Bužim (oko 500 mjesta).',
    wiki: 'bs:NK Vitez Bužim',
    model: 'stadium',
  },
  {
    id: 'igraliste-osnovna-skola',
    name: 'Igralište Osnovne škole',
    kind: 'Školsko igralište · beton, golovi',
    osmWay: 304073177,
    description: 'Betonsko igralište sa golovima kod Osnovne škole Bužim.',
    wiki: null,
    model: 'court',
  },
  {
    id: 'igraliste-srednja-skola',
    name: 'Igralište Srednje škole',
    kind: 'Školsko igralište · golovi i koševi',
    // not in OpenStreetMap: asphalt court across the road from the school, below Caffe Bar Alli
    lat: 45.071835,
    lon: 16.019678,
    angle: 112,   // along the road
    size: [24, 18],
    hoops: true,
    description: 'Betonsko igralište sa golovima i košarkaškim koševima kod Mješovite srednje škole Bužim, ispod Caffe Bara Alli.',
    wiki: null,
    model: 'court',
  },
];
