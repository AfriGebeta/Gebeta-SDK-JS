import * as MapLibre from '@maplibre/maplibre-react-native';

/**
 * Style layer types that only exist in the Gebeta build of MapLibre Native. A stock core rejects
 * layer types it does not know.
 */
const GEBETA_LAYER_TYPES = [
  'gebeta-model',
  'gebeta-trees',
  'gebeta-shadows',
  'gebeta-bridges',
  'gebeta-rail',
];

/**
 * The version of the Gebeta native core the app runs on, or `null` on stock MapLibre.
 *
 * Our MapLibre fork, which is bundled in 2.x (see scripts/pack-rn-beta.mjs), exports
 * `getGebetaCoreVersion`, which asks the native side. The stock package has no such export.
 */
export function getGebetaCoreVersion(): string | null {
  const fork = MapLibre as { getGebetaCoreVersion?: () => string | null };
  return fork.getGebetaCoreVersion?.() ?? null;
}

const warned = new Set<string>();

/** Logs once per feature, in development only. */
export function warnStockCore(feature: string): void {
  if (!__DEV__ || warned.has(feature)) return;
  warned.add(feature);
  console.warn(
    `[@gebeta/react-native] ${feature} needs the 3D engine in @gebeta/react-native 2.x, and is ignored here.`
  );
}

/** How much memory and power the 3D layers may use. */
export type GebetaMapQuality = 'low' | 'medium' | 'high';

/** Sets `properties.quality` of the style's 3D layers, except where the style already has one. */
export function applyQuality(styleJson: string, quality: GebetaMapQuality): string {
  if (!/"type"\s*:\s*"gebeta-/.test(styleJson)) return styleJson;
  const style = JSON.parse(styleJson);
  for (const layer of style.layers) {
    if (!GEBETA_LAYER_TYPES.includes(layer.type)) continue;
    layer.properties = { quality, ...layer.properties };
  }
  return JSON.stringify(style);
}

/** Drops the Gebeta-only layers from a style when the app runs on a stock core. */
export function dropUnsupportedLayers(styleJson: string): string {
  if (!/"type"\s*:\s*"gebeta-/.test(styleJson) || getGebetaCoreVersion()) return styleJson;
  const style = JSON.parse(styleJson);
  style.layers = style.layers.filter(
    (layer: { type: string }) => !GEBETA_LAYER_TYPES.includes(layer.type)
  );
  warnStockCore(`The style's ${GEBETA_LAYER_TYPES.join(' / ')} layers`);
  return JSON.stringify(style);
}
