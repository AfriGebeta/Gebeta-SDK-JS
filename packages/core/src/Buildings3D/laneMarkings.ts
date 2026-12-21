import type { API } from '@gebeta/api';
import type { StyleLayer } from './applyBuildings3D';

type Theme = API.Map.Types.Buildings3DTheme;

export const LANE_MARKINGS_PREFIX = 'gebeta-lane-line-';

const COLORS: Record<Theme, { white: string; yellow: string } | null> = {
  modern: { white: '#e9e9ec', yellow: '#e3b94a' },
  light: null,
  dark: { white: '#98a4bd', yellow: '#b39a5b' },
};

const ONEWAY = ['!=', ['to-number', ['get', 'oneway'], 0], 0];

/** Dashed lane lines and a yellow centre line, scaled from each road layer's own width. */
export function addLaneMarkings(
  layers: StyleLayer[],
  theme: Theme,
  options: API.Map.Types.LaneLinesOptions = {}
): StyleLayer[] {
  const defaults = COLORS[theme];
  const white = options.color ?? defaults?.white;
  const yellow = options.centerColor ?? defaults?.yellow ?? white;
  if (!white || !yellow) return layers;
  const colors = { white, yellow };
  const lines = ['tertiary', 'secondary', 'primary', 'trunk', 'motorway'].flatMap(roadClass => {
    const road = layers.find(layer => layer.id === `road-${roadClass}`);
    if (!road || !Array.isArray(road.paint?.['line-width'])) return [];
    const width = road.paint['line-width'] as unknown[];
    const line = (
      name: string,
      filter: unknown,
      offset: number,
      color: string,
      dashed: boolean
    ): StyleLayer => ({
      id: `${LANE_MARKINGS_PREFIX}${roadClass}-${name}`,
      type: 'line',
      source: road.source,
      'source-layer': road['source-layer'],
      minzoom: 16,
      filter: ['all', road.filter, filter],
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': color,
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 16, 0.6, 20, 3.2],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 16, 0, 16.7, 0.9],
        ...(offset ? { 'line-offset': scaled(width, offset) } : {}),
        ...(dashed ? { 'line-dasharray': [7, 9] } : {}),
      },
    });
    const twoWay = ['!', ONEWAY];
    if (roadClass === 'tertiary') return [line('centre', twoWay, 0, colors.white, true)];
    return [
      line('centre', twoWay, 0, colors.yellow, false),
      line('left', ONEWAY, -1 / 6, colors.white, true),
      line('right', ONEWAY, 1 / 6, colors.white, true),
      ...(roadClass === 'secondary'
        ? []
        : [
            line('left-two-way', twoWay, -1 / 4, colors.white, true),
            line('right-two-way', twoWay, 1 / 4, colors.white, true),
          ]),
    ];
  });
  // On top of every road, so no side street paints over them at a junction.
  let at = -1;
  layers.forEach((layer, i) => {
    if (/^road-.*(?<!-bridge)$/.test(layer.id) && layer.type === 'line') at = i;
  });
  return [...layers.slice(0, at + 1), ...lines, ...layers.slice(at + 1)];
}

/** An `interpolate` over zoom with every output multiplied by `k`. */
function scaled(expression: unknown[], k: number): unknown[] {
  return expression.map((value, i) => (i > 3 && i % 2 === 0 ? (value as number) * k : value));
}
