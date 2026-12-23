import type { StyleLayer, StyleSpec } from '../Buildings3D';

/**
 * Whether a style layer draws names: places, streets, water, road numbers, and points of interest
 * with their icons. Symbols without text, such as one-way arrows, are not labels.
 */
export function isLabelLayer(layer: Pick<StyleLayer, 'type' | 'layout'>): boolean {
  return layer.type === 'symbol' && layer.layout?.['text-field'] !== undefined;
}

/** Return a copy of `style` with its labels hidden. The input is not mutated. */
export function hideLabels(style: StyleSpec): StyleSpec {
  return {
    ...style,
    layers: style.layers?.map(layer =>
      isLabelLayer(layer) ? { ...layer, layout: { ...layer.layout, visibility: 'none' } } : layer
    ),
  };
}
