"""Convert raw OSM data (data/osm_raw.json) into the scene file the app loads (public/data/buzim.json).

Usage:  python3 tools/build_data.py
Re-download raw data with:
  curl -A "Buzim3D" "https://api.openstreetmap.org/api/0.6/map.json?bbox=15.985,45.035,16.065,45.102" -o data/osm_raw.json
"""
import json, math, os, random, zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "osm_raw.json")
OUT = os.path.join(ROOT, "public", "data", "buzim.json")

LAT0, LON0 = 45.0525, 16.0335          # scene origin (town centre)
KX = math.cos(math.radians(LAT0)) * 111320.0
KY = 110574.0

def proj(lat, lon):
    return (round((lon - LON0) * KX, 1), round((lat - LAT0) * KY, 1))

# Landmarks that get a Wikipedia article. Key = OSM way/node id.
# Anything tagged wikipedia=* in OSM is picked up automatically as well.
WIKI_OVERRIDES = {
    "Bužim":   {"wiki": "bs:Bužim"},
    "Općina Bužim": {"wiki": "bs:Bužim"},
}
# Friendly descriptions for named places without their own article.
KIND_LABELS = {
    "mosque": "Džamija", "place_of_worship": "Bogomolja", "townhall": "Općina",
    "clinic": "Dom zdravlja", "school": "Škola", "community_centre": "Kulturni centar",
    "restaurant": "Restoran", "cafe": "Kafić", "post_office": "Pošta",
    "pharmacy": "Apoteka", "fire_station": "Vatrogasci", "castle": "Tvrđava",
    "motel": "Motel", "fitness_centre": "Fitness", "retail": "Trgovina",
    "commercial": "Poslovni objekat", "religion": "Vjerska institucija",
    "town": "Grad", "village": "Selo", "hamlet": "Zaseok", "forest": "Park / šuma", "shop": "Prodavnica", "furniture": "Namještaj",
}

def h32(s):
    return zlib.crc32(str(s).encode())

def area(poly):
    a = 0.0
    for i in range(len(poly)):
        x1, y1 = poly[i]; x2, y2 = poly[(i + 1) % len(poly)]
        a += x1 * y2 - x2 * y1
    return a / 2.0

def centroid(poly):
    a = area(poly)
    if abs(a) < 1e-6:
        return (sum(p[0] for p in poly) / len(poly), sum(p[1] for p in poly) / len(poly))
    cx = cy = 0.0
    for i in range(len(poly)):
        x1, y1 = poly[i]; x2, y2 = poly[(i + 1) % len(poly)]
        f = x1 * y2 - x2 * y1
        cx += (x1 + x2) * f; cy += (y1 + y2) * f
    return (cx / (6 * a), cy / (6 * a))

def obb(poly):
    """Minimum-area oriented bounding box -> (cx, cy, angle, length, width)."""
    best = None
    for i in range(len(poly)):
        x1, y1 = poly[i]; x2, y2 = poly[(i + 1) % len(poly)]
        ang = math.atan2(y2 - y1, x2 - x1)
        c, s = math.cos(-ang), math.sin(-ang)
        xs = [p[0] * c - p[1] * s for p in poly]
        ys = [p[0] * s + p[1] * c for p in poly]
        w, h = max(xs) - min(xs), max(ys) - min(ys)
        if best is None or w * h < best[0]:
            mx, my = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
            ci, si = math.cos(ang), math.sin(ang)
            best = (w * h, mx * ci - my * si, mx * si + my * ci, ang, w, h)
    _, cx, cy, ang, w, h = best
    if h > w:
        ang += math.pi / 2; w, h = h, w
    return (round(cx, 1), round(cy, 1), round(ang, 4), round(w, 1), round(h, 1))

def point_in_poly(x, y, poly):
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]; xj, yj = poly[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi:
            inside = not inside
        j = i
    return inside

# Roads that are newer than OpenStreetMap. Points are (lat, lon) or {"node": <OSM node id>}.
# End points snap onto the nearest drivable road (a junction node is inserted if needed),
# so cars can drive on them.
CUSTOM_ROADS = [
    {   # new link from Obilaznica (by the Bužimica) to the road behind Sportska dvorana
        "highway": "unclassified",
        "name": None,
        "points": [(45.071043, 16.018541), {"node": 7173328776}],
    },
]
DRIVABLE = {"primary", "primary_link", "secondary", "tertiary", "unclassified", "residential", "living_street", "service"}


def add_custom_roads(nodes, ways):
    next_id = -1
    def new_node(lat, lon):
        nonlocal next_id
        nodes[next_id] = (lat, lon); next_id -= 1
        return next_id + 1

    def snap(lat, lon):
        """existing node within 4 m, else a new node inserted into the closest road segment (<= 30 m)"""
        px, py = proj(lat, lon)
        best = None
        for w in ways:
            if w.get("tags", {}).get("highway") not in DRIVABLE:
                continue
            ns = [n for n in w["nodes"] if n in nodes]
            for i in range(len(ns) - 1):
                (ax, ay), (bx, by) = proj(*nodes[ns[i]]), proj(*nodes[ns[i + 1]])
                dx, dy = bx - ax, by - ay
                L = dx * dx + dy * dy or 1
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L))
                d = math.hypot(px - ax - t * dx, py - ay - t * dy)
                if best is None or d < best[0]:
                    best = (d, w, ns[i], ns[i + 1], t)
        if best is None or best[0] > 30:
            return new_node(lat, lon)
        d, w, na, nb, t = best
        for n, tt in ((na, 0.0), (nb, 1.0)):
            if math.hypot(*(a - b for a, b in zip(proj(*nodes[n]), proj(lat, lon)))) < 4:
                return n
        (la, oa), (lb, ob) = nodes[na], nodes[nb]
        nid = new_node(la + (lb - la) * t, oa + (ob - oa) * t)
        idx = w["nodes"].index(nb)
        w["nodes"].insert(idx, nid)
        return nid

    for k, r in enumerate(CUSTOM_ROADS):
        ids = []
        for i, p in enumerate(r["points"]):
            if isinstance(p, dict):
                ids.append(p["node"])
            elif i in (0, len(r["points"]) - 1):
                ids.append(snap(*p))
            else:
                ids.append(new_node(*p))
        tags = {"highway": r["highway"]}
        if r.get("name"):
            tags["name"] = r["name"]
        ways.append({"type": "way", "id": -(k + 1), "nodes": ids, "tags": tags})


def main():
    raw = json.load(open(RAW, encoding="utf-8"))
    nodes = {}
    ways = []
    named_nodes = []
    for e in raw["elements"]:
        if e["type"] == "node":
            nodes[e["id"]] = (e["lat"], e["lon"])
            if "name" in e.get("tags", {}):
                named_nodes.append(e)
        elif e["type"] == "way":
            ways.append(e)

    add_custom_roads(nodes, ways)

    def coords(w):
        return [proj(*nodes[n]) for n in w["nodes"] if n in nodes]

    buildings, roads, water, areas, landmarks = [], [], [], [], []
    forest_polys = []
    rng = random.Random(7)

    def landmark_info(tags, kind):
        wiki = tags.get("wikipedia") or WIKI_OVERRIDES.get(tags.get("name", ""), {}).get("wiki")
        return {
            "name": tags.get("name"),
            "kind": KIND_LABELS.get(kind, kind.replace("_", " ").capitalize() if kind else "Objekat"),
            "wiki": wiki,
            "addr": " ".join(filter(None, [tags.get("addr:street"), tags.get("addr:housenumber")])) or None,
        }

    for w in ways:
        t = w.get("tags", {})
        pts = coords(w)
        if len(pts) < 2:
            continue
        closed = w["nodes"][0] == w["nodes"][-1]

        if "building" in t and closed and len(pts) >= 4:
            poly = pts[:-1]
            if area(poly) < 0:
                poly.reverse()
            a = area(poly)
            if a < 6:
                continue
            levels = t.get("building:levels")
            try:
                levels = float(levels)
            except (TypeError, ValueError):
                levels = None
            btype = t.get("building")
            hv = h32(w["id"])
            if levels:
                height = levels * 3.0 + 0.6
            elif btype in ("garage", "garages", "shed", "roof", "carport"):
                height = 2.6
            elif btype in ("mosque",):
                height = 9.0
            elif a > 600:
                height = 7.0 + (hv % 5)
            else:
                height = [3.4, 5.8, 6.2, 6.4, 8.8][hv % 5] if a > 40 else 3.0
            b = {"id": w["id"], "p": [c for xy in poly for c in xy], "h": round(height, 1)}
            # hipped roof for house-like, near-rectangular buildings
            box = obb(poly)
            if a < 450 and a / max(box[3] * box[4], 1) > 0.82 and btype not in ("garage", "garages", "industrial", "retail", "commercial"):
                b["r"] = box
            b["c"] = hv % 6  # colour variant
            if btype == "mosque" or t.get("religion") == "muslim" and t.get("amenity") == "place_of_worship":
                b["m"] = 1  # gets a minaret
            if "name" in t:
                kind = t.get("amenity") or t.get("office") or (btype if btype != "yes" else None) or t.get("shop")
                b["info"] = landmark_info(t, kind)
            buildings.append(b)
            continue

        if t.get("historic") == "castle" and closed:
            poly = pts[:-1]
            if area(poly) < 0:
                poly.reverse()
            info = landmark_info(t, "castle")
            buildings.append({"id": w["id"], "p": [c for xy in poly for c in xy], "h": 11.0,
                              "castle": 1, "info": info})
            continue

        hw = t.get("highway")
        if hw:
            if hw in ("path", "footway", "track", "steps", "cycleway", "pedestrian"):
                kind = "path"
            else:
                kind = hw
            roads.append({
                "id": w["id"], "t": kind, "n": w["nodes"], "p": [c for xy in pts for c in xy],
                "name": t.get("name"), "ow": 1 if t.get("oneway") in ("yes", "1") else 0,
            })
            continue

        ww = t.get("waterway")
        if ww:
            wd = {"t": ww, "p": [c for xy in pts for c in xy], "name": t.get("name")}
            if t.get("tunnel") in ("yes", "culvert"):
                wd["tn"] = 1  # covered: flows under a road/platform, not drawn
            water.append(wd)
            continue

        lu = t.get("landuse") or t.get("natural") or t.get("leisure")
        if lu and closed:
            poly = pts[:-1]
            areas.append({"id": w["id"], "t": lu, "sp": t.get("sport"), "p": [c for xy in poly for c in xy], "name": t.get("name")})
            if lu in ("forest", "wood"):
                forest_polys.append(poly)
            if "name" in t:
                cx, cy = centroid(poly)
                kind = t.get("amenity") or lu
                info = landmark_info(t, kind)
                info.update({"x": round(cx, 1), "y": round(cy, 1), "area": 1, "osm": w["id"]})
                landmarks.append(info)
            continue

        if t.get("amenity") and "name" in t and closed:
            poly = pts[:-1]
            cx, cy = centroid(poly)
            info = landmark_info(t, t["amenity"])
            info.update({"x": round(cx, 1), "y": round(cy, 1), "area": 1, "osm": w["id"]})
            areas.append({"id": w["id"], "t": t["amenity"], "p": [c for xy in poly for c in xy], "name": t.get("name")})
            landmarks.append(info)

    # Named points (shops, cafés, places) become pins; places with Wikipedia are highlighted.
    pins = []
    for n in named_nodes:
        t = n["tags"]
        if "highway" in t:
            continue
        x, y = proj(n["lat"], n["lon"])
        kind = t.get("amenity") or t.get("shop") or t.get("tourism") or t.get("leisure") or t.get("place")
        info = landmark_info(t, kind)
        info.update({"x": x, "y": y, "place": t.get("place")})
        pins.append(info)

    # Trees: scatter in forests + sparse around the countryside.
    trees = []
    for poly in forest_polys:
        xs = [p[0] for p in poly]; ys = [p[1] for p in poly]
        a = abs(area(poly))
        n = min(int(a / 110), 1500)
        tries = 0
        while n > 0 and tries < n * 6:
            tries += 1
            x = rng.uniform(min(xs), max(xs)); y = rng.uniform(min(ys), max(ys))
            if point_in_poly(x, y, poly):
                trees.append(round(x, 1)); trees.append(round(y, 1)); n -= 1

    # Bounding box of everything that matters
    allx = [b["p"][i] for b in buildings for i in range(0, len(b["p"]), 2)]
    ally = [b["p"][i] for b in buildings for i in range(1, len(b["p"]), 2)]
    bounds = [min(allx), min(ally), max(allx), max(ally)]

    # Garden trees: sprinkle around houses (deterministic) but not on roads/buildings — cheap heuristic.
    for b in buildings:
        if b.get("castle") or rng.random() > 0.45:
            continue
        p = b["p"]
        cx = sum(p[0::2]) / (len(p) / 2); cy = sum(p[1::2]) / (len(p) / 2)
        ang = rng.uniform(0, 2 * math.pi); d = rng.uniform(11, 18)
        trees.append(round(cx + math.cos(ang) * d, 1)); trees.append(round(cy + math.sin(ang) * d, 1))

    data = {
        "origin": [LAT0, LON0], "bounds": bounds,
        "buildings": buildings, "roads": roads, "water": water, "areas": areas,
        "pins": pins, "landmarks": landmarks, "trees": trees,
    }
    data["attribution"] = "Generated by tools/build_data.py from OpenStreetMap data (c) OpenStreetMap contributors, ODbL."
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"buildings={len(buildings)} roads={len(roads)} water={len(water)} areas={len(areas)} "
          f"pins={len(pins)} trees={len(trees)//2} -> {OUT} ({os.path.getsize(OUT)//1024} KB)")

if __name__ == "__main__":
    main()
