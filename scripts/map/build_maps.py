#!/usr/bin/env python3
"""Base map for the site pages (LOD-AM/planning#18).

One relief map of the whole area of the LOD-AM research database, in Web Mercator. No borders,
settlements, roads or reservoirs.
- Relief: Copernicus DEM GLO-90 (read at 15" from the files' overviews; hillshade + earthy tint)
- Rivers: HydroRIVERS v1.0 (HydroSHEDS), line width by upstream area
- Natural lakes and sea: Natural Earth 10m (public domain); reservoirs are left out (owner).

The area is the bounding box of all sites in the research database with a margin (EXTENT below).
Only this box is used here, no site coordinates from the private database. Markers are placed by the
website build (_data/lodam.js), so the tiles don't change when sites are released.

    pip install -r scripts/map/requirements.txt
    python3 scripts/map/build_maps.py        # downloads into .cache/maps/ (~1.3 GB), then ~10 minutes
Needs: copernicus-dem-90m.s3.amazonaws.com, data.hydrosheds.org, raw.githubusercontent.com.
Writes public/img/maps/overview.webp, the tiles public/img/maps/tiles/{z}/{x}/{y}.webp and _data/siteMaps.json.

Zoomable map (owner, 2026-12-12, planning#64): standard Web Mercator tiles, served from the site itself,
from zoom 5 (the whole area in about 2300 px) to 8 (about 0.45 km per pixel). Zoom 8, 7 and 5 are drawn
separately (LEVELS: the smaller the scale, the fewer rivers); 6 is scaled down from 7. The
overview image is the canvas of zoom 5: the map without JavaScript, and the zoomable map further out than zoom 5. The maps are drawn in blocks, because
zoom 8 in one piece doesn't fit in memory.
"""
import hashlib, io, json, math, multiprocessing, os, sys, time, urllib.request, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from rasterio.enums import Resampling
import shapefile
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / ".cache" / "maps"
OUT_DIR = ROOT / "public" / "img" / "maps"
OUT_JSON = ROOT / "_data" / "siteMaps.json"
TILE_DIR = OUT_DIR / "tiles"

# Bounding box of all sites in the research database (ingest export of 2026-12-23: 21.0–109.8° E,
# 27.3–63.9° N) with a margin of 3–6 degrees: room for new sites, and a site
# page opens zoomed to its site without a blank strip at the edge. West, south, east, north.
# Widen it when the database grows beyond it; npm run check fails for a released site outside.
EXTENT = (15, 23, 116, 67)
ZOOM, TILE = 5, 256                  # zoom of the overview image and of siteMaps.json "canvas"
DEM_PPD = 240                        # DEM as downloaded: 240 px per degree = 15"
# Per drawn zoom: DEM sampling (a divisor of DEM_PPD), vertical exaggeration of the hillshade,
# rivers with a smaller catchment (km²) left out
LEVELS = {5: {"px_per_deg": 60, "exaggeration": 4.5, "min_upland": 12000},
          7: {"px_per_deg": 120, "exaggeration": 3.0, "min_upland": 2000},
          8: {"px_per_deg": 240, "exaggeration": 2.0, "min_upland": 1000}}
SCALED = {6: 7}                # tiles scaled down from a drawn zoom
MIN_ZOOM, MAX_ZOOM = 5, 8
MIN_UPLAND_KM2 = LEVELS[ZOOM]["min_upland"]
HYDRO_REGIONS = ["eu", "as", "si", "af"]
SUPER = 2                            # draw at 2x, then scale down
BLOCK, MARGIN = 8, 16                # drawn in blocks of 8 x 8 tiles, with a margin (px) so that no seam shows

SOURCES = [
    # Licences (owner, 2026-11-19): COP-DEM-GLO-90-F, free of charge, worldwide, non-exclusive, no time limit.
    # HydroRIVERS v1.0 is under the HydroSHEDS License Agreement (free for non-commercial and commercial use,
    # citation required; HydroRIVERS Technical Documentation v1.0, section 4). The CC-BY 4.0 licence of
    # HydroSHEDS v2 core products does not cover v1.0.
    {"name": "Copernicus DEM GLO-90", "text": "Produced using Copernicus WorldDEM™-90 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. Licence: COP-DEM-GLO-90-F Global 90m Full, Free & Open (Licence for the use of the Copernicus WorldDEM™-90).", "url": "https://doi.org/10.5270/ESA-c5d3d65"},
    {"name": "HydroRIVERS v1.0", "text": "Lehner, B., Grill, G. (2013): Global river hydrography and network routing: baseline data and new approaches to study the world’s large river systems. Hydrological Processes 27(15): 2171–2186. Data: www.hydrosheds.org, under the HydroSHEDS License Agreement.", "url": "https://www.hydrosheds.org"},
    {"name": "Natural Earth", "text": "Natural lakes and sea: Natural Earth (public domain). Reservoirs are left out.", "url": "https://www.naturalearthdata.com"},
]

TINT = [(-100, (196, 208, 176)), (0, (203, 212, 178)), (400, (218, 214, 172)), (800, (222, 204, 160)),
        (1200, (210, 186, 142)), (1700, (190, 164, 124)), (2300, (170, 148, 118)), (3000, (160, 146, 132)),
        (3800, (214, 210, 202)), (5000, (240, 238, 234))]
WATER, WATER_LINE = (157, 190, 214), (52, 104, 156)
OUTSIDE = (226, 222, 210)            # beyond the database box
UA = {"User-Agent": "lod-am-map-builder"}   # data.hydrosheds.org refuses Python's default User-Agent


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def fetch(url, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        log(f"  download {url}")
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r, open(path, "wb") as f:
            f.write(r.read())
    return path


# --- Web Mercator ----------------------------------------------------------------------------
def world(zoom): return TILE * 2 ** zoom
def lon2px(lon, zoom=ZOOM): return (lon + 180) / 360 * world(zoom)
def lat2py(lat, zoom=ZOOM): return (1 - math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / math.pi) / 2 * world(zoom)


def tile_range(zoom):
    """Tiles (x0, x1, y0, y1, end exclusive) that cover the database box at this zoom."""
    west, south, east, north = EXTENT
    return (math.floor(lon2px(west, zoom) / TILE), math.ceil(lon2px(east, zoom) / TILE),
            math.floor(lat2py(north, zoom) / TILE), math.ceil(lat2py(south, zoom) / TILE))


# --- Relief ----------------------------------------------------------------------------------
def dem_tiles():
    """Names of all GLO-90 tiles; a cell that is not listed is open sea."""
    return set(fetch("https://copernicus-dem-90m.s3.amazonaws.com/tileList.txt", CACHE / "dem_tileList.txt").read_text().split())


def dem_cell(lat, lon, ppd, tiles):
    """One 1x1 degree GLO-90 tile at ppd px per degree, read from the file's overviews over HTTP; None for sea.
    A tile that is listed but can't be read stops the script: it must not turn into sea."""
    ns, ew = ("N" if lat >= 0 else "S"), ("E" if lon >= 0 else "W")
    name = f"Copernicus_DSM_COG_30_{ns}{abs(lat):02d}_00_{ew}{abs(lon):03d}_00_DEM"
    if name not in tiles:
        return None
    cache = CACHE / f"dem{3600 // ppd}" / f"{lat}_{lon}.npy"
    if cache.exists():
        a = np.load(cache)
        if a.shape == (ppd, ppd): return a
    for attempt in range(4):
        try:
            with rasterio.open(f"/vsicurl/https://copernicus-dem-90m.s3.amazonaws.com/{name}/{name}.tif") as ds:
                a = ds.read(1, out_shape=(ppd, ppd), resampling=Resampling.average).astype("float32")
            break
        except rasterio.errors.RasterioIOError:
            if attempt == 3: raise
            time.sleep(2 ** attempt)
    cache.parent.mkdir(parents=True, exist_ok=True)
    np.save(cache, a)
    return a


def dem_mosaic():
    """The whole box at DEM_PPD (float32, lat/lon grid, north up)."""
    west, south, east, north = EXTENT
    ppd = DEM_PPD
    m = np.zeros(((north - south) * ppd, (east - west) * ppd), "float32")
    cells = [(lat, lon) for lat in range(south, north) for lon in range(west, east)]
    os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
    if Path("/root/.ccr/ca-bundle.crt").exists():
        os.environ.setdefault("CURL_CA_BUNDLE", "/root/.ccr/ca-bundle.crt")
    tiles = dem_tiles()
    with ThreadPoolExecutor(16) as ex:
        for i, ((lat, lon), a) in enumerate(zip(cells, ex.map(lambda c: dem_cell(*c, ppd, tiles), cells))):
            if a is not None:
                r0, c0 = (north - lat - 1) * ppd, (lon - west) * ppd
                m[r0:r0 + ppd, c0:c0 + ppd] = a
            if (i + 1) % 500 == 0:
                log(f"  DEM {i + 1}/{len(cells)}")
    m[m < -1000] = 0
    return m


def coarser(m, ppd):
    """The mosaic averaged to ppd px per degree."""
    f = DEM_PPD // ppd
    return m if f == 1 else m.reshape(m.shape[0] // f, f, m.shape[1] // f, f).mean(axis=(1, 3))


def relief_rgb(z, ppd, exaggeration, north):
    """Hillshade with a weaker second light, multiplied with the elevation tint (lat/lon grid
    whose upper edge is at latitude north)."""
    lats = north - (np.arange(z.shape[0]) + 0.5) / ppd
    dx = (1 / ppd) * 111320 * np.cos(np.radians(lats))[:, None]
    dy = (1 / ppd) * 110574
    ze = z * exaggeration
    gy = np.gradient(ze, axis=0) / dy
    gx = np.gradient(ze, axis=1) / dx

    def shade(azimuth, altitude=45.0):
        slope = np.arctan(np.hypot(gx, gy)); aspect = np.arctan2(-gx, gy)
        az, alt = math.radians(360 - azimuth + 90), math.radians(altitude)
        return np.clip(np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect), 0, 1)

    s = 0.45 + 0.55 * (0.75 * shade(315) + 0.25 * shade(270))
    zs = np.array([t[0] for t in TINT], float)
    tint = np.stack([np.interp(z, zs, [t[1][i] for t in TINT]) for i in range(3)], axis=-1)
    return np.clip(tint * s[..., None], 0, 255).astype("uint8")


# --- Vectors ---------------------------------------------------------------------------------
def natural_earth(layer):
    return json.loads(fetch(f"https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_{layer}.geojson",
                            CACHE / f"ne_10m_{layer}.geojson").read_text())


def polygons(geom):
    if geom["type"] == "Polygon": yield geom["coordinates"]
    elif geom["type"] == "MultiPolygon": yield from geom["coordinates"]


def unit(pts):
    """lon/lat pairs as Web Mercator coordinates in 0..1 (n x 2)."""
    a = np.asarray([p[:2] for p in pts], float)
    lat = np.radians(np.clip(a[:, 1], -85, 85))
    return np.column_stack([(a[:, 0] + 180) / 360, (1 - np.log(np.tan(np.pi / 4 + lat / 2)) / np.pi) / 2])


def box_of(a):
    return (*a.min(axis=0), *a.max(axis=0))


def rivers():
    """(upstream area, line, its box) of all rivers in the area, for the smallest limit of LEVELS."""
    west, south, east, north = EXTENT
    least = min(lv["min_upland"] for lv in LEVELS.values())
    out = []
    for region in HYDRO_REGIONS:
        z = fetch(f"https://data.hydrosheds.org/file/HydroRIVERS/HydroRIVERS_v10_{region}_shp.zip", CACHE / f"HydroRIVERS_v10_{region}_shp.zip")
        with zipfile.ZipFile(z) as zf:
            names = {Path(n).suffix: n for n in zf.namelist() if Path(n).stem == f"HydroRIVERS_v10_{region}"}
            r = shapefile.Reader(**{k: io.BytesIO(zf.read(names["." + k])) for k in ("shp", "shx", "dbf")})
            large = [(i, rec[0]) for i, rec in enumerate(r.iterRecords(fields=["UPLAND_SKM"])) if rec[0] >= least]
            for i, up in large:
                sh = r.shape(i); bx = sh.bbox
                if bx[2] < west or bx[0] > east or bx[3] < south or bx[1] > north: continue
                line = unit(smooth(sh.points))
                out.append((up, line, box_of(line)))
        log(f"  rivers {region}: {len(out)} segments so far")
    return sorted(out, key=lambda x: x[0])


def water():
    """Sea and natural lakes: (rings, box) per polygon, the first ring outside, the others islands."""
    west, south, east, north = EXTENT
    out, n_res = [], 0
    for layer in ("ocean", "lakes"):
        for f in natural_earth(layer)["features"]:
            if f["properties"].get("featurecla") == "Reservoir":
                n_res += 1; continue       # owner, 2026-11-19: no modern reservoirs
            for rings in polygons(f["geometry"]):
                a = np.asarray([c[:2] for c in rings[0]], float)
                if a[:, 0].max() < west - 1 or a[:, 0].min() > east + 1 or a[:, 1].max() < south - 1 or a[:, 1].min() > north + 1: continue
                rings = [unit(r) for r in rings]
                out.append((rings, box_of(rings[0])))
    log(f"  {len(out)} sea and lake polygons, {n_res} reservoirs left out")
    return out


def smooth(pts, passes=2):
    """Chaikin corner cutting, for drawing only (HydroRIVERS follows a 15" raster)."""
    for _ in range(passes):
        if len(pts) < 3: return pts
        out = [pts[0]]
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            out += [(0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1), (0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1)]
        out.append(pts[-1]); pts = out
    return pts


# --- Build -----------------------------------------------------------------------------------
DATA = {}                            # dem, rivers, water: read once, shared with the drawing processes (fork)


def draw_block(job):
    """One block of tiles (tile range x0..x1, y0..y1) of a zoom, as a 1x RGB array."""
    zoom, x0, x1, y0, y1 = job
    west, south, east, north = EXTENT
    lv = LEVELS[zoom]; ppd = lv["px_per_deg"]; dem = DATA["dem"]
    WORLD = world(zoom)
    ox, oy = x0 * TILE - MARGIN, y0 * TILE - MARGIN
    W, H = (x1 - x0) * TILE + 2 * MARGIN, (y1 - y0) * TILE + 2 * MARGIN
    lon = ((np.arange(W * SUPER) + 0.5) / SUPER + ox) / WORLD * 360 - 180
    lat = np.degrees(2 * np.arctan(np.exp((1 - 2 * ((np.arange(H * SUPER) + 0.5) / SUPER + oy) / WORLD) * np.pi)) - np.pi / 2)
    # relief: the part of the lat/lon grid under the block, resampled into Mercator (bilinear)
    ci = np.clip((lon - west) * ppd - 0.5, 0, dem.shape[1] - 1.001)
    ri = np.clip((north - lat) * ppd - 0.5, 0, dem.shape[0] - 1.001)
    ca, cb = max(0, int(ci[0]) - 2), min(dem.shape[1], int(ci[-1]) + 4)
    ra, rb = max(0, int(ri[0]) - 2), min(dem.shape[0], int(ri[-1]) + 4)
    src = relief_rgb(dem[ra:rb, ca:cb], ppd, lv["exaggeration"], north - ra / ppd).astype("float32")
    ci -= ca; ri -= ra
    c0 = ci.astype(int); fc = (ci - c0).astype("float32")[None, :, None]
    r0 = ri.astype(int); fr = (ri - r0).astype("float32")[:, None, None]
    top = src[r0][:, c0] * (1 - fc) + src[r0][:, c0 + 1] * fc
    bot = src[r0 + 1][:, c0] * (1 - fc) + src[r0 + 1][:, c0 + 1] * fc
    canvas = (top * (1 - fr) + bot * fr).astype("uint8")
    del src, top, bot
    img = Image.fromarray(canvas)

    box = (ox / WORLD, oy / WORLD, (ox + W) / WORLD, (oy + H) / WORLD)
    here = lambda b: b[0] <= box[2] and b[2] >= box[0] and b[1] <= box[3] and b[3] >= box[1]
    px = lambda a: ((a * WORLD - (ox, oy)) * SUPER).ravel().tolist()
    # Rivers first, water on top: HydroRIVERS runs its centre lines through lakes (and into the sea),
    # and a line across a lake must not show (owner, 2026-12-12)
    draw = ImageDraw.Draw(img)
    for upland, line, b in DATA["rivers"]:
        if upland < lv["min_upland"] or not here(b): continue
        w = min(4.0, 0.6 + 0.8 * math.log10(upland / lv["min_upland"])) * SUPER
        draw.line(px(line), fill=WATER_LINE, width=max(1, round(w)), joint="curve")
    # Water as a mask: outer rings filled, holes (islands) cut out again, so islands keep their relief
    mask = Image.new("L", img.size, 0)
    md = ImageDraw.Draw(mask)
    for rings, b in DATA["water"]:
        if not here(b): continue
        for i, ring in enumerate(rings):
            md.polygon(px(ring), fill=0 if i else 255)
    img.paste(Image.new("RGB", img.size, WATER), (0, 0), mask)
    # outside the database box: plain background
    out = np.array(img)
    out[((lon < west) | (lon > east))[None, :] | ((lat < south) | (lat > north))[:, None]] = OUTSIDE
    img = Image.fromarray(out).resize((W, H), Image.LANCZOS)
    return job, np.asarray(img.crop((MARGIN, MARGIN, W - MARGIN, H - MARGIN)))


def render(zoom, dem):
    """The map of the database box at one zoom, on a canvas aligned to that zoom's tile grid.
    Returns the image and the canvas origin in global pixels."""
    tx0, tx1, ty0, ty1 = tile_range(zoom)
    W, H = (tx1 - tx0) * TILE, (ty1 - ty0) * TILE
    log(f"zoom {zoom}: {tx1 - tx0} x {ty1 - ty0} tiles ({W} x {H} px), DEM at {3600 // LEVELS[zoom]['px_per_deg']}\"")
    DATA["dem"] = coarser(dem, LEVELS[zoom]["px_per_deg"])
    jobs = [(zoom, x, min(x + BLOCK, tx1), y, min(y + BLOCK, ty1)) for y in range(ty0, ty1, BLOCK) for x in range(tx0, tx1, BLOCK)]
    img = Image.new("RGB", (W, H), OUTSIDE)
    with multiprocessing.get_context("fork").Pool(min(4, os.cpu_count() or 1)) as pool:
        for (_, x0, _, y0, _), a in pool.imap_unordered(draw_block, jobs):
            img.paste(Image.fromarray(a), ((x0 - tx0) * TILE, (y0 - ty0) * TILE))
    return img, tx0 * TILE, ty0 * TILE


def write_tiles(img, zoom, ox, oy):
    """Cut a canvas (origin ox, oy in global pixels of this zoom) into the zoom's tiles that touch the box."""
    tx0, tx1, ty0, ty1 = tile_range(zoom)
    # place the canvas on this zoom's own tile grid (a scaled-down canvas need not start on it)
    grid = Image.new("RGB", ((tx1 - tx0) * TILE, (ty1 - ty0) * TILE), OUTSIDE)
    grid.paste(img, (round(ox - tx0 * TILE), round(oy - ty0 * TILE)))
    def save(xy):
        x, y = xy
        out = TILE_DIR / str(zoom) / str(x) / f"{y}.webp"
        out.parent.mkdir(parents=True, exist_ok=True)
        grid.crop(((x - tx0) * TILE, (y - ty0) * TILE, (x - tx0 + 1) * TILE, (y - ty0 + 1) * TILE)).save(out, "WEBP", quality=78, method=6)
        return out.stat().st_size
    with ThreadPoolExecutor(4) as ex:
        sizes = list(ex.map(save, [(x, y) for x in range(tx0, tx1) for y in range(ty0, ty1)]))
    log(f"  zoom {zoom}: {len(sizes)} tiles, {sum(sizes) // 1024} KB")
    return len(sizes), sum(sizes)


def version():
    """Changes with any tile: the pages add it to the addresses, so browsers don't mix old and new tiles."""
    h = hashlib.sha256()
    for f in sorted(TILE_DIR.rglob("*.webp")):
        h.update(f"{f.relative_to(TILE_DIR)}".encode() + f.read_bytes())
    return h.hexdigest()[:12]


def main():
    dem = dem_mosaic()
    DATA["rivers"], DATA["water"] = rivers(), water()
    if TILE_DIR.exists():                  # tiles of an older extent must not stay behind
        for f in sorted(TILE_DIR.rglob("*"), reverse=True):
            f.unlink() if f.is_file() else f.rmdir()
    total = [0, 0]
    for zoom in LEVELS:
        img, ox, oy = render(zoom, dem)
        done = [write_tiles(img, zoom, ox, oy)]
        for z in [z for z, source in SCALED.items() if source == zoom]:
            f = 2 ** (zoom - z)
            done.append(write_tiles(img.resize((round(img.width / f), round(img.height / f)), Image.LANCZOS), z, ox / f, oy / f))
        for n, size in done:
            total[0] += n; total[1] += size
        if zoom == ZOOM:
            W, H, ox0, oy0 = img.width, img.height, ox, oy
            img.save(OUT_DIR / "overview.webp", "WEBP", quality=80, method=6)
            log(f"  overview {W} x {H} px, {(OUT_DIR / 'overview.webp').stat().st_size // 1024} KB")
    log(f"tiles: {total[0]}, {total[1] / 2**20:.1f} MB")

    OUT_JSON.write_text(json.dumps({
        "zoom": ZOOM, "tileSize": TILE, "extent": dict(zip(["west", "south", "east", "north"], EXTENT)),
        "canvas": {"originX": ox0, "originY": oy0, "width": W, "height": H},
        "overview": {"src": "/img/maps/overview.webp", "width": W, "height": H},
        "tiles": {"url": "/img/maps/tiles/{z}/{x}/{y}.webp", "minZoom": MIN_ZOOM, "maxZoom": MAX_ZOOM, "version": version()},
        "minUplandKm2": MIN_UPLAND_KM2, "sources": SOURCES,
    }, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    log(f"wrote {OUT_JSON.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
