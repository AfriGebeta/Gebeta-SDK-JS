#!/usr/bin/env bash
# Run the 3D map demo locally against a tile server on this machine (SERVER, by default
# GebetaTiles' tools/map-3d/preview.py), with the local SDK build until you press Ctrl+C.
set -euo pipefail

cd "$(dirname "$0")/../.."

PAGE=apps/js/buildings-3d.html
CDN_SDK='https://tiles.gebeta.app/static/current/gebeta-maps.umd.js'
LOCAL_SDK='../../packages/client/js/dist/gebeta-maps.umd.js'
SERVER=${SERVER:-http://127.0.0.1:8766}
PAGE_PORT=8090

[ -f apps/js/config.js ] || { echo "Missing apps/js/config.js (copy the template from an example page and add your API key)"; exit 1; }
curl -sf -o /dev/null "$SERVER/styles/standard/3d.json" || { echo "No 3D style at $SERVER; start GebetaTiles/tools/map-3d/preview.py first"; exit 1; }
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

npx -y http-server . -p "$PAGE_PORT" -c-1 -s &

URL="http://localhost:$PAGE_PORT/$PAGE?server=$SERVER"
until curl -sf -o /dev/null "http://localhost:$PAGE_PORT/$PAGE"; do
  sleep 0.5
done

echo "3D demo running: $URL"
echo "Press Ctrl+C to stop."
xdg-open "$URL" >/dev/null 2>&1 || open "$URL" >/dev/null 2>&1 || true

wait
