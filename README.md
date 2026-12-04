# Bužim 3D

Interactive 3D map of Bužim (BiH), from the town to Varoška Rijeka. Next.js + Three.js, OpenStreetMap data and real terrain.

- Real terrain (hills and valleys from elevation data); roads, river and buildings follow the ground
- ~5,200 real buildings (hipped roofs, minarets, the fortress with towers), roads, the Bužimica river, forests
- ~300 cars, vans and buses driving on the real road network (right-hand traffic, turns, car-following)
- Click a landmark → Wikipedia summary (via the cached `/api/wiki` route) with a link to the full article
- Attractions with their own models: **Fiskija** (public fountain), **Turbe generala Izeta Nanića**, **Gradski stadion** (NK Vitez Bužim)
- Night mode: lit house windows, street lights on Obilaznica, Generala Izeta Nanića and 505. viteške brigade (`LIT_STREETS` in `src/lib/map/nightlights.ts`)
- Buttons: traffic, follow a car, day/night, home. Deep links: `/#fiskija`, `/#stari-grad-buzim`

## Run
```
npm install
npm run dev        # http://localhost:3000
npm run build && npm start   # production
```

## Project layout
| Path | What |
|---|---|
| `src/app/page.tsx` | page (loads the map client-side) |
| `src/app/api/wiki/route.ts` | Wikipedia summary proxy, cached 24 h |
| `src/components/` | React UI: map host, sidebar, toolbar, info panel |
| `src/lib/map/engine.ts` | Three.js scene, labels, picking, camera |
| `src/lib/map/traffic.ts` | road graph + vehicle simulation |
| `src/lib/map/geometry.ts` | roads, roofs, minarets, fortress, fountain, turbe, stadium models |
| `src/lib/map/terrain.ts` | height grid, terrain mesh, land-use texture |
| `src/lib/map/nightlights.ts` | window lights and street lamps |
| `src/data/attractions.ts` | **hand-added attractions (Fiskija); edit lat/lon/text here** |
| `public/data/buzim.json` | generated map data |
| `public/data/terrain.bin/.json` | generated height grid (20 m) |
| `tools/build_data.py` | OSM → `buzim.json` converter |
| `tools/build_terrain.py` | elevation tiles → terrain grid |
| `legacy/` | the original single-file HTML version |

## Update map data
```
curl -A "Buzim3D" "https://api.openstreetmap.org/api/0.6/map.json?bbox=15.985,45.035,16.065,45.102" -o data/osm_raw.json
npm run data
python3 tools/build_terrain.py   # only if the area changes (elevation: AWS Terrain Tiles)
```
To link a building to Wikipedia, tag it `wikipedia=bs:Title` in OpenStreetMap or add it to
`WIKI_OVERRIDES` in `tools/build_data.py`. For an attraction, set `wiki` in `src/data/attractions.ts`.

Data © OpenStreetMap contributors (ODbL). Summaries from Wikipedia (CC BY-SA).
