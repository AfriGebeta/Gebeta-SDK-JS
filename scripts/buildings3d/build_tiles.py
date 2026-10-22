#!/usr/bin/env python3
"""
Build the 3D buildings vector tileset for Addis Ababa.

Source: GlobalBuildingAtlas LoD1 (TUM, https://github.com/zhu-xlab/GlobalBuildingAtlas),
Parquet copy on Source Cooperative (CC BY 4.0). Every footprint carries a height estimate.

GBA heights come from 3 m satellite imagery and saturate around 50 m, so towers come out far
too short (Addis' ~209 m CBE HQ reads under 50 m). Gebeta's own OSM building tiles carry
surveyed heights (`render_height`, from height/levels tags) for the notable buildings; where a
footprint overlaps one of those, the taller of the two wins.

Pipeline:
  0. Fetch Gebeta building tiles (z15) over Addis; keep buildings with a non-default height.
     Fetch facade materials (OSM building:material) from Overture, if reachable.
  1. Read the Parquet footer and pick the row groups whose bbox stats touch Addis.
  2. Download only those byte ranges (resumable, parallel) into a sparse local copy.
     The full 5x5 degree file is 1.8 GB and the host is slow; Addis needs ~150 MB.
  3. Clean heights and write GeoJSONSeq.
  4. tippecanoe -> z/x/y .pbf directory (layer `buildings`, props `height`, `min_height`).

Usage:
  pip install duckdb pyarrow shapely mapbox-vector-tile   # tippecanoe must be on PATH
  GEBETA_API_KEY=... python3 scripts/buildings3d/build_tiles.py --out build/buildings3d

Upload the resulting `tiles/` directory to `tiles.gebeta.app/tiles/buildings3d/`
(served as `application/x-protobuf`, uncompressed).
"""
import argparse
import gzip
import json
import math
import os
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

OVERTURE_RELEASE = '2026-10-21.0'
OVERTURE_URL = (
    f's3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=buildings/type=building/*'
)
GEBETA_BUILDINGS_URL = 'https://tiles.gebeta.app/tiles/l1/{z}/{x}/{y}.pbf'
GEBETA_ZOOM = 15
# OSM buildings without height/levels tags get this render_height in Gebeta tiles.
OSM_DEFAULT_HEIGHT = 3.66
SOURCE_URL = (
    'https://data.source.coop/tge-labs/globalbuildingatlas-lod1/e035_n10_e040_n05.parquet'
)
# Keep in sync with BUILDINGS_3D.BOUNDS in packages/api/src/constants/index.ts
BOUNDS = (38.63, 8.82, 38.95, 9.12)
# Buildings render from z14; z13 tiles were never requested. Keep in sync with BUILDINGS_3D.
MIN_ZOOM, MAX_ZOOM = 14, 16
# Per-tile cap: tippecanoe drops the smallest footprints at low zooms until tiles fit.
MAX_TILE_BYTES = 250_000
# GBA marks unknown heights as -999. One storey is a sensible floor for Addis.
FALLBACK_HEIGHT = 3.5
MIN_HEIGHT, MAX_HEIGHT = 3.0, 220.0  # tallest building in Addis is ~209 m (CBE HQ)


def log(*args):
    print('[buildings3d]', *args, file=sys.stderr, flush=True)


def row_groups(con):
    """Row groups with their bbox stats and byte ranges, read from the remote footer."""
    return con.sql(f"""
        SELECT row_group_id,
          min(CASE WHEN path_in_schema = 'bbox, xmin' THEN TRY_CAST(stats_min AS DOUBLE) END),
          max(CASE WHEN path_in_schema = 'bbox, xmin' THEN TRY_CAST(stats_max AS DOUBLE) END),
          min(CASE WHEN path_in_schema = 'bbox, ymin' THEN TRY_CAST(stats_min AS DOUBLE) END),
          max(CASE WHEN path_in_schema = 'bbox, ymin' THEN TRY_CAST(stats_max AS DOUBLE) END),
          min(coalesce(dictionary_page_offset, data_page_offset)),
          sum(total_compressed_size)
        FROM parquet_metadata('{SOURCE_URL}') GROUP BY 1 ORDER BY 1
    """).fetchall()


def remote_size():
    out = subprocess.run(['curl', '-sIL', SOURCE_URL], capture_output=True, text=True).stdout
    sizes = [int(l.split(':')[1]) for l in out.lower().splitlines() if l.startswith('content-length')]
    return sizes[-1]


def download_ranges(ranges, sparse_path, done_path, workers):
    """Fetch byte ranges into a sparse file; finished ranges are recorded so reruns resume."""
    done = set(json.load(open(done_path))) if os.path.exists(done_path) else set()
    todo = [r for r in ranges if f'{r[0]}-{r[1]}' not in done]
    log(f'{len(ranges) - len(todo)}/{len(ranges)} ranges cached, fetching {len(todo)}')
    part_dir = sparse_path + '.parts'
    os.makedirs(part_dir, exist_ok=True)

    def fetch(r):
        a, b = r
        part = os.path.join(part_dir, str(a))
        for _ in range(20):
            # Resume from what the part already has; drop stalled connections and retry.
            have = os.path.getsize(part) if os.path.exists(part) else 0
            subprocess.run(['curl', '-s', '-L', '--speed-limit', '1024', '--speed-time', '30',
                            '-r', f'{a + have}-{b}', '-o', part + '.tmp', SOURCE_URL])
            if os.path.exists(part + '.tmp'):
                with open(part, 'ab') as dst, open(part + '.tmp', 'rb') as src:
                    shutil.copyfileobj(src, dst)
                os.remove(part + '.tmp')
            if os.path.exists(part) and os.path.getsize(part) >= b - a + 1:
                with open(sparse_path, 'r+b') as f, open(part, 'rb') as src:
                    f.seek(a)
                    f.write(src.read(b - a + 1))
                os.remove(part)
                return r
        raise RuntimeError(f'failed to download bytes {a}-{b}')

    with ThreadPoolExecutor(workers) as pool:
        for i, (a, b) in enumerate(pool.map(fetch, todo), 1):
            done.add(f'{a}-{b}')
            json.dump(sorted(done), open(done_path, 'w'))
            if i % 10 == 0 or i == len(todo):
                log(f'  {i}/{len(todo)} ranges')


def lnglat_to_tile(lng, lat, z):
    n = 2 ** z
    x = int((lng + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return x, y


def gebeta_surveyed_heights(api_key, cache_path, workers):
    """(wkb, height) for Gebeta/OSM buildings in BOUNDS that have a surveyed height."""
    if os.path.exists(cache_path):
        return [(bytes.fromhex(g), h) for g, h in json.load(open(cache_path))]

    import urllib.request
    import mapbox_vector_tile
    from shapely.geometry import shape as to_shape
    from shapely.ops import transform

    z = GEBETA_ZOOM
    x0, y0 = lnglat_to_tile(BOUNDS[0], BOUNDS[3], z)
    x1, y1 = lnglat_to_tile(BOUNDS[2], BOUNDS[1], z)
    tiles = [(x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)]
    log(f'  {len(tiles)} Gebeta building tiles at z{z}')

    def fetch(tile):
        x, y = tile
        url = GEBETA_BUILDINGS_URL.format(z=z, x=x, y=y) + f'?apiKey={api_key}'
        for _ in range(5):
            try:
                with urllib.request.urlopen(url, timeout=60) as r:
                    data = r.read()
                break
            except Exception:
                continue
        else:
            raise RuntimeError(f'failed to fetch Gebeta tile {z}/{x}/{y}')
        if data[:2] == b'\x1f\x8b':  # served gzip-encoded
            data = gzip.decompress(data)
        out = []
        layer = mapbox_vector_tile.decode(data).get('building')
        if not layer:
            return out
        extent = layer.get('extent', 4096)
        n = 2 ** z

        def to_lnglat(px, py, *_):
            lng = (x + px / extent) / n * 360 - 180
            lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1 - py / extent) / n))))
            return lng, lat

        for f in layer['features']:
            h = f['properties'].get('render_height') or 0
            if h <= OSM_DEFAULT_HEIGHT + 0.01 or f['geometry']['type'] not in ('Polygon', 'MultiPolygon'):
                continue
            geom = transform(lambda xs, ys: tuple(zip(*[to_lnglat(a, b) for a, b in zip(xs, ys)])),
                             to_shape(f['geometry']))
            if geom.is_valid:
                out.append((geom.wkb, float(h)))
        return out

    surveyed = []
    with ThreadPoolExecutor(workers) as pool:
        for found in pool.map(fetch, tiles):
            surveyed.extend(found)
    json.dump([(g.hex(), h) for g, h in surveyed], open(cache_path, 'w'))
    return surveyed


def overlap_lookup(items):
    """Return f(shape) -> values of `items` ((wkb, value) pairs) whose footprint is the same
    building, i.e. shares at least half of the smaller footprint."""
    from shapely import STRtree, wkb

    shapes = [wkb.loads(g) for g, _ in items]
    values = [v for _, v in items]
    tree = STRtree(shapes) if shapes else None

    def lookup(shape):
        if tree is None:
            return []
        found = []
        for i in tree.query(shape):
            other = shapes[i]
            if other.is_valid and shape.intersection(other).area >= 0.5 * min(shape.area, other.area):
                found.append(values[i])
        return found

    return lookup


def surveyed_height_lookup(surveyed):
    """Return f(shape) -> surveyed height of an overlapping OSM footprint, or None."""
    lookup = overlap_lookup(surveyed)
    return lambda shape: max(lookup(shape), default=None)


def overture_materials(cache_path):
    """(wkb, material) for Addis buildings whose facade material is known (OSM
    `building:material` via Overture). Returns [] if Overture can't be reached: materials are
    an enhancement, the tiles build without them."""
    import duckdb

    con = duckdb.connect()
    if not os.path.exists(cache_path):
        con.sql("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial;"
                "SET s3_region='us-west-2'; SET http_retries=10;")
        w, s, e, n = BOUNDS
        query = f"""
            COPY (
              SELECT lower(facade_material) AS material, ST_AsWKB(geometry) AS geometry
              FROM read_parquet('{OVERTURE_URL}', hive_partitioning=1)
              WHERE bbox.xmin BETWEEN {w} AND {e} AND bbox.ymin BETWEEN {s} AND {n}
                AND facade_material IS NOT NULL
            ) TO '{cache_path}' (FORMAT parquet)
        """
        for attempt in range(3):
            try:
                con.sql(query)
                break
            except duckdb.Error as error:
                log(f'  overture query failed ({str(error)[:80]}), attempt {attempt + 1}/3')
        else:
            log('  skipping materials: Overture unreachable')
            return []
    rows = con.sql(f"SELECT geometry, material FROM '{cache_path}'").fetchall()
    return [(bytes(g), m) for g, m in rows]


def clean_height(h):
    if h is None or not math.isfinite(h) or h <= 0:
        return FALLBACK_HEIGHT
    # Whole meters: estimates are only good to a few meters, and ints encode smaller.
    return int(round(min(max(h, MIN_HEIGHT), MAX_HEIGHT)))


def fill_empty_tiles(tiles_dir):
    """tippecanoe skips tiles with no buildings. Inside BOUNDS the map still requests them, and
    a 404 shows up as an error in the browser console, so write 0-byte (valid, empty) tiles."""
    added = 0
    for z in range(MIN_ZOOM, MAX_ZOOM + 1):
        x0, y0 = lnglat_to_tile(BOUNDS[0], BOUNDS[3], z)
        x1, y1 = lnglat_to_tile(BOUNDS[2], BOUNDS[1], z)
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                path = os.path.join(tiles_dir, str(z), str(x), f'{y}.pbf')
                if not os.path.exists(path):
                    os.makedirs(os.path.dirname(path), exist_ok=True)
                    open(path, 'wb').close()
                    added += 1
    return added


def write_geojsonseq(sparse_path, group_ids, out_path, surveyed_height, material_of):
    import pyarrow.parquet as pq
    from shapely import wkb
    from shapely.geometry import box, mapping

    clip = box(*BOUNDS)
    pf = pq.ParquetFile(sparse_path)
    count = known = raised = with_material = 0
    with open(out_path, 'w') as out:
        for gid in group_ids:
            table = pf.read_row_group(gid, columns=['height', 'bbox', 'geometry'])
            heights = table.column('height').to_pylist()
            bboxes = table.column('bbox').to_pylist()
            geoms = table.column('geometry').to_pylist()
            for h, bb, g in zip(heights, bboxes, geoms):
                if bb['xmax'] < BOUNDS[0] or bb['xmin'] > BOUNDS[2] or bb['ymax'] < BOUNDS[1] or bb['ymin'] > BOUNDS[3]:
                    continue
                shape = wkb.loads(g)
                if not shape.is_valid or not shape.intersects(clip):
                    continue
                known += h is not None and h > 0
                count += 1
                height = clean_height(h)
                surveyed = surveyed_height(shape)
                # Values past MAX_HEIGHT are mistagged masts or typos, not buildings.
                if surveyed and height < surveyed <= MAX_HEIGHT:
                    height = clean_height(surveyed)
                    raised += 1
                # min_height is always 0 here; the style defaults it, so it isn't stored.
                properties = {'height': height}
                materials = material_of(shape)
                if materials:
                    # The SDK's glass rule reads this: `glass` forces glass, others rule it out.
                    properties['material'] = materials[0]
                    with_material += 1
                feature = {
                    'type': 'Feature',
                    'properties': properties,
                    'geometry': mapping(shape),
                }
                out.write(json.dumps(feature, separators=(',', ':')) + '\n')
    log(f'{count} buildings, {known} with GBA height ({known / max(count, 1):.1%}), '
        f'{raised} raised to surveyed OSM height, {with_material} with a facade material')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--out', default='build/buildings3d', help='output directory')
    parser.add_argument('--workers', type=int, default=24)
    parser.add_argument('--skip-materials', action='store_true',
                        help="don't fetch facade materials from Overture")
    args = parser.parse_args()

    import duckdb

    os.makedirs(args.out, exist_ok=True)
    con = duckdb.connect()
    con.sql('INSTALL httpfs; LOAD httpfs;')

    meta_cache = os.path.join(args.out, 'gba-row-groups.json')
    if os.path.exists(meta_cache):
        groups, size = json.load(open(meta_cache))
    else:
        log('reading remote parquet footer')
        groups, size = row_groups(con), remote_size()
        json.dump([groups, size], open(meta_cache, 'w'))
    hits = [g for g in groups if g[1] is not None and g[2] >= BOUNDS[0] and g[1] <= BOUNDS[2]
            and g[4] >= BOUNDS[1] and g[3] <= BOUNDS[3]]
    log(f'{len(hits)}/{len(groups)} row groups intersect Addis ({sum(g[6] for g in hits) / 1e6:.0f} MB)')

    data_end = max(g[5] + g[6] for g in groups)
    ranges = [(g[5], g[5] + g[6] - 1) for g in hits] + [(data_end, size - 1)]  # + footer

    sparse = os.path.join(args.out, 'gba-sparse.parquet')
    if not os.path.exists(sparse):
        with open(sparse, 'wb') as f:
            f.truncate(size)
    download_ranges(ranges, sparse, sparse + '.done.json', args.workers)

    api_key = os.environ.get('GEBETA_API_KEY', '').strip()
    if not api_key:
        sys.exit('Set GEBETA_API_KEY to read surveyed heights from Gebeta building tiles')
    log('fetching surveyed heights from Gebeta building tiles')
    surveyed = gebeta_surveyed_heights(
        api_key, os.path.join(args.out, 'surveyed-heights.json'), args.workers)
    log(f'{len(surveyed)} surveyed buildings')

    materials = []
    if not args.skip_materials:
        log('fetching facade materials from Overture')
        materials = overture_materials(os.path.join(args.out, 'overture-materials.parquet'))
        log(f'{len(materials)} buildings with a known facade material')

    seq = os.path.join(args.out, 'addis-buildings.geojsonseq')
    log('extracting buildings')
    write_geojsonseq(sparse, [g[0] for g in hits], seq, surveyed_height_lookup(surveyed),
                     overlap_lookup(materials))

    tiles = os.path.join(args.out, 'tiles')
    shutil.rmtree(tiles, ignore_errors=True)
    log('tiling')
    subprocess.run([
        'tippecanoe', '-e', tiles, '-l', 'buildings', '-Z', str(MIN_ZOOM), '-z', str(MAX_ZOOM),
        '--no-tile-compression', '--drop-smallest-as-needed', '--simplify-only-low-zooms',
        f'--maximum-tile-bytes={MAX_TILE_BYTES}', '--generate-ids', '--force', '--quiet', '-P', seq,
    ], check=True)
    log(f'{fill_empty_tiles(tiles)} empty tiles written for areas without buildings')
    log(f'done: {tiles}')


if __name__ == '__main__':
    main()
