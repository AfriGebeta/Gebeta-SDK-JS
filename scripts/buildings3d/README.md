# 3D buildings tileset

Builds the vector tiles behind `buildings3D` from
[GlobalBuildingAtlas LoD1](https://source.coop/tge-labs/globalbuildingatlas-lod1)
(TUM, CC BY 4.0). Coverage is Addis Ababa.

Why this source: Gebeta's own building tiles come from OpenStreetMap, where almost no building
in Ethiopia has a height or level count (in Bole, 2,490 of 2,495 buildings carry the 3.66 m
default). Overture (≈0.1% with heights) and Microsoft footprints (none) were checked too.
GlobalBuildingAtlas estimates a height for nearly every footprint.

## Build

```bash
pip install duckdb pyarrow shapely mapbox-vector-tile   # tippecanoe must be on PATH
GEBETA_API_KEY=... python3 scripts/buildings3d/build_tiles.py --out build/buildings3d
```

The source file is 1.8 GB and its host is slow, so the script reads the Parquet footer and
downloads only the row groups that touch Addis (~150 MB). Downloads resume if interrupted.

GlobalBuildingAtlas heights saturate around 50 m, so towers come out too short. The script also
reads Gebeta's own building tiles (z15) and, where a footprint overlaps an OSM building with a
surveyed height (`render_height` from `height`/`building:levels` tags), uses the taller value.
Adding height or levels tags to tall buildings in OpenStreetMap directly improves the skyline.

Output: `build/buildings3d/tiles/{z}/{x}/{y}.pbf`, z14–16, layer `buildings`, properties
`height` (whole meters) and, where OpenStreetMap tags it, `material` (facade material via
Overture; drives the SDK's glass rule), feature ids for landmark replacement. Tiles with no
buildings inside the bounds are written as empty files so the map doesn't log 404s. Pass
`--skip-materials` if Overture's S3 bucket is unreachable. Tiles are capped at 250 KB:
at z14–15 the smallest footprints are dropped to fit; z16 keeps every building.

## Adding facade materials (run overnight)

The material step queries Overture's public S3 bucket, which can be very slow (a run on
2026-10-22 timed out after 25 minutes). It is safe to leave running unattended:

```bash
GEBETA_API_KEY=... python3 scripts/buildings3d/build_tiles.py --out build/buildings3d \
  2>&1 | tee build/buildings3d/run.log
```

- Every step caches its download in `build/buildings3d/`, so rerunning picks up where it
  stopped. Once `overture-materials.parquet` exists, materials are never fetched again; delete
  it to refresh them.
- If Overture fails three times the script logs `skipping materials` and still builds the tiles
  without them. Check `run.log` for `with a facade material` to see how many buildings got one.
- The finished tiles replace `build/buildings3d/tiles`; upload them as below. No SDK change is
  needed: `buildings3D.glass` uses `material` whenever the tiles have it.

## Deploy

Upload `tiles/` so it serves at `https://tiles.gebeta.app/tiles/buildings3d/{z}/{x}/{y}.pbf`
(the SDK default, signed like the other Gebeta tiles). Files are uncompressed; serve them with
`Content-Type: application/x-protobuf` and enable gzip or brotli on the server (tiles compress
to ~55%), plus a long `Cache-Control` max-age since a build never changes in place.

## Try it locally before deploying

```bash
npx http-server build/buildings3d/tiles -p 8091 --cors
```

Then open `apps/js/buildings-3d.html?tiles=http://localhost:8091/{z}/{x}/{y}.pbf`, or pass
`buildings3D: { tilesUrl: 'http://localhost:8091/{z}/{x}/{y}.pbf' }` to `init()`.

## Extending coverage

Change `BOUNDS` in `build_tiles.py` and `BUILDINGS_3D.BOUNDS` in
`packages/api/src/constants/index.ts`. Areas outside 35–40°E / 5–10°N need a different
GlobalBuildingAtlas tile (`SOURCE_URL`).
