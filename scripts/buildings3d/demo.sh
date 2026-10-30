#!/usr/bin/env bash
# Run the 3D buildings demo locally: serves the locally built tiles and the example page, and
# points the page at the local SDK build until you press Ctrl+C.
set -euo pipefail

cd "$(dirname "$0")/../.."

PAGE=apps/js/buildings-3d.html
CDN_SDK='https://tiles.gebeta.app/static/current/gebeta-maps.umd.js'
LOCAL_SDK='../../packages/client/js/dist/gebeta-maps.umd.js'
TILES_PORT=8091
PAGE_PORT=8090

[ -f apps/js/config.js ] || { echo "Missing apps/js/config.js (copy the template from an example page and add your API key)"; exit 1; }
[ -d build/buildings3d/tiles ] || { echo "Missing build/buildings3d/tiles; run scripts/buildings3d/build_tiles.py first"; exit 1; }
[ -f packages/client/js/dist/gebeta-maps.umd.js ] || { echo "Missing the SDK build; run yarn build first"; exit 1; }

cleanup() {
  # Put the CDN script back so the page is never committed pointing at the local build
  sed -i "s#$LOCAL_SDK#$CDN_SDK#" "$PAGE"
  # npx starts node as a grandchild, so stop the whole process group, not just the jobs
  trap - EXIT INT TERM
  kill 0 2>/dev/null || true
}
trap cleanup EXIT INT TERM

sed -i "s#$CDN_SDK#$LOCAL_SDK#" "$PAGE"

npx -y http-server build/buildings3d/tiles -p "$TILES_PORT" --cors -s &
npx -y http-server . -p "$PAGE_PORT" -c-1 -s &

URL="http://localhost:$PAGE_PORT/$PAGE?tiles=http://localhost:$TILES_PORT/{z}/{x}/{y}.pbf"
until curl -sf -o /dev/null "http://localhost:$PAGE_PORT/$PAGE" && curl -sf -o /dev/null "http://localhost:$TILES_PORT/metadata.json"; do
  sleep 0.5
done

echo "3D demo running: $URL"
echo "Press Ctrl+C to stop."
xdg-open "$URL" >/dev/null 2>&1 || open "$URL" >/dev/null 2>&1 || true

wait
