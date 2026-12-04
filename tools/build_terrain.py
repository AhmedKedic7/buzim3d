"""Download elevation tiles and build the terrain height grid the app loads.

Source: AWS Terrain Tiles ("terrarium" PNG encoding, mostly SRTM ~30 m in this region), public, no key.
Output: public/data/terrain.bin (Int16, decimetres relative to the town centre) + public/data/terrain.json

Usage:  python3 tools/build_terrain.py
"""
import io, json, math, os, struct, urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "data", "dem_tiles")
OUT_DIR = os.path.join(ROOT, "public", "data")

# must match tools/build_data.py
LAT0, LON0 = 45.0525, 16.0335
KX = math.cos(math.radians(LAT0)) * 111320.0
KY = 110574.0

# terrain extent (a little larger than the OSM download so the edges are out of sight)
LAT_MIN, LAT_MAX = 45.0275, 45.115   # z14 tiles south of ~45.027 are blank in the source
LON_MIN, LON_MAX = 15.970, 16.080
STEP = 20.0       # metres between grid samples (source data is ~30 m)
ZOOM = 14
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"


def tile_xy(lat, lon, z):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
    return x, y


def get_tile(x, y):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, f"{ZOOM}_{x}_{y}.png")
    if not os.path.exists(path):
        req = urllib.request.Request(URL.format(z=ZOOM, x=x, y=y), headers={"User-Agent": "Buzim3D/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        with open(path, "wb") as f:
            f.write(data)
    img = Image.open(path).convert("RGB")
    if img.size != (256, 256):
        raise ValueError(f"unexpected tile size {img.size}")
    if len(set(img.getdata())) == 1:
        raise ValueError(f"elevation tile {ZOOM}/{x}/{y} is blank (no data) - shrink the extent")
    px = img.load()
    return [[px[i, j][0] * 256 + px[i, j][1] + px[i, j][2] / 256 - 32768 for i in range(256)] for j in range(256)]


def main():
    x0f, y0f = tile_xy(LAT_MAX, LON_MIN, ZOOM)
    x1f, y1f = tile_xy(LAT_MIN, LON_MAX, ZOOM)
    tx0, ty0, tx1, ty1 = int(x0f), int(y0f), int(x1f), int(y1f)
    tiles = {}
    for f in os.listdir(CACHE) if os.path.isdir(CACHE) else []:
        if os.path.getsize(os.path.join(CACHE, f)) < 1000:   # drop cached blank tiles
            os.remove(os.path.join(CACHE, f))
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            tiles[(tx, ty)] = get_tile(tx, ty)
    print(f"{len(tiles)} elevation tiles")

    def elev(lat, lon):
        fx, fy = tile_xy(lat, lon, ZOOM)
        gx, gy = fx * 256 - 0.5, fy * 256 - 0.5       # global pixel coords (pixel centres)
        ix, iy = int(math.floor(gx)), int(math.floor(gy))
        ax, ay = gx - ix, gy - iy

        def px(x, y):
            t = tiles[(x // 256, y // 256)]
            return t[y % 256][x % 256]
        return (px(ix, iy) * (1 - ax) * (1 - ay) + px(ix + 1, iy) * ax * (1 - ay)
                + px(ix, iy + 1) * (1 - ax) * ay + px(ix + 1, iy + 1) * ax * ay)

    x_min = (LON_MIN - LON0) * KX; x_max = (LON_MAX - LON0) * KX
    y_min = (LAT_MIN - LAT0) * KY; y_max = (LAT_MAX - LAT0) * KY
    nx = int((x_max - x_min) / STEP) + 1
    ny = int((y_max - y_min) / STEP) + 1
    h0 = elev(LAT0, LON0)
    grid = []
    for j in range(ny):                 # row j: y = y_min + j*STEP (south -> north)
        y = y_min + j * STEP
        lat = LAT0 + y / KY
        for i in range(nx):
            x = x_min + i * STEP
            grid.append(elev(lat, LON0 + x / KX) - h0)

    # light 3x3 smoothing to soften SRTM stair-steps
    sm = grid[:]
    for j in range(1, ny - 1):
        for i in range(1, nx - 1):
            s = 0.0
            for dj in (-1, 0, 1):
                for di in (-1, 0, 1):
                    s += grid[(j + dj) * nx + i + di] * (2 if di == 0 and dj == 0 else 1)
            sm[j * nx + i] = s / 10.0

    os.makedirs(OUT_DIR, exist_ok=True)
    with open(os.path.join(OUT_DIR, "terrain.bin"), "wb") as f:
        f.write(struct.pack(f"<{len(sm)}h", *[max(-32768, min(32767, round(h * 10))) for h in sm]))
    meta = {"x0": round(x_min, 2), "y0": round(y_min, 2), "step": STEP, "nx": nx, "ny": ny,
            "h0": round(h0, 1), "min": round(min(sm), 1), "max": round(max(sm), 1),
            "source": "AWS Terrain Tiles (terrarium), SRTM/Copernicus-derived"}
    with open(os.path.join(OUT_DIR, "terrain.json"), "w") as f:
        json.dump(meta, f)
    print(f"grid {nx}x{ny} ({nx * ny} samples), centre elevation {h0:.0f} m, "
          f"relief {meta['min']:.0f}..{meta['max']:.0f} m")


if __name__ == "__main__":
    main()
