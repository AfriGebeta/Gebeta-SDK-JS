import { BUILDINGS_3D_LAYER_IDS } from '@gebeta/core';

/** The map itself comes first, then what stands on it. */
const GROUND_SOURCES = ['landuse', 'water', 'roads'];
const EXTRUSIONS = [
  BUILDINGS_3D_LAYER_IDS.walls,
  BUILDINGS_3D_LAYER_IDS.glass,
  BUILDINGS_3D_LAYER_IDS.roof,
];
const OPACITY = 'fill-extrusion-opacity';
/** Show the buildings after this long even if the ground is still loading. */
const TIMEOUT_MS = 10_000;

interface GroundMap {
  getSource(id: string): unknown;
  isSourceLoaded(id: string): boolean;
}

interface BuildingsMap extends GroundMap {
  getLayer(id: string): unknown;
  getPaintProperty(id: string, name: string): unknown;
  setPaintProperty(id: string, name: string, value: unknown): unknown;
  on(event: string, listener: () => void): unknown;
  off(event: string, listener: () => void): unknown;
}

export const groundLoaded = (map: GroundMap): boolean =>
  GROUND_SOURCES.every(id => !map.getSource(id) || map.isSourceLoaded(id));

/**
 * Call on `style.load`: keeps the 3D buildings invisible until streets and parks are there, then
 * fades them in. Otherwise they arrive first and float on an empty page.
 */
export function showGroundFirst(map: BuildingsMap): void {
  if (groundLoaded(map)) return;
  const held = EXTRUSIONS.filter(id => map.getLayer(id)).map(id => ({
    id,
    opacity: map.getPaintProperty(id, OPACITY),
  }));
  if (held.length === 0) return;
  held.forEach(({ id }) => map.setPaintProperty(id, OPACITY, 0));

  const stop = () => {
    clearTimeout(timer);
    map.off('sourcedata', check);
    map.off('idle', check);
    map.off('remove', stop);
    map.off('style.load', stop);
  };
  const show = () => {
    stop();
    for (const { id, opacity } of held) {
      if (map.getLayer(id)) map.setPaintProperty(id, OPACITY, opacity ?? 1);
    }
  };
  const check = () => {
    if (groundLoaded(map)) show();
  };
  const timer = setTimeout(show, TIMEOUT_MS);
  map.on('sourcedata', check);
  map.on('idle', check);
  map.on('remove', stop);
  // Another style replaced these layers. Not during the event this was called from.
  setTimeout(() => map.on('style.load', stop));
}
