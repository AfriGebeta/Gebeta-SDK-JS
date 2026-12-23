import type { API } from '@gebeta/api';
import type { StyleLayer } from './applyBuildings3D';

type Theme = API.Map.Types.Buildings3DTheme;

/** Label colors. Every one has at least 4.5:1 contrast (WCAG AA) with its halo and the ground. */
export interface LabelPalette {
  halo: string;
  text: string;
  muted: string;
  water: string;
  /** Street names, once the road is wide enough to write on, and the asphalt under them */
  street: string;
  streetHalo: string;
  food: string;
  shop: string;
  hotel: string;
  health: string;
  park: string;
  education: string;
  civic: string;
  transit: string;
}

const DAY = {
  halo: '#ffffff',
  text: '#2b2a30',
  muted: '#5a5660',
  water: '#0b5c87',
  food: '#a84300',
  shop: '#1a56b0',
  hotel: '#6a35c4',
  health: '#b81a2d',
  park: '#166127',
  education: '#75491b',
  civic: '#4c515d',
  transit: '#1a56b0',
};

export const LABEL_PALETTES: Record<Theme, LabelPalette> = {
  modern: { ...DAY, street: '#ffffff', streetHalo: '#4b4d54' },
  light: { ...DAY, street: '#33404f', streetHalo: '#ffffff' },
  dark: {
    halo: '#1a2233',
    text: '#ffffff',
    muted: '#dbe3f0',
    water: '#d3e6ff',
    street: '#ffffff',
    streetHalo: '#262c3a',
    food: '#ffd0a0',
    shop: '#c3dcff',
    hotel: '#e2d5ff',
    health: '#ffcaca',
    park: '#a8f3ca',
    education: '#f3d9b8',
    civic: '#e3e9f3',
    transit: '#c3dcff',
  },
};

const CATEGORY: Array<[RegExp, keyof LabelPalette]> = [
  [/restaurant|fast-food|cafe|bar/, 'food'],
  [/mall|supermarket|bank|shop/, 'shop'],
  [/hotel/, 'hotel'],
  [/hospital|pharmacy|wellness/, 'health'],
  [/park|recreation/, 'park'],
  [/school|college/, 'education'],
  [/railway|airport|bus/, 'transit'],
];

/** Everyday places wait until there is room for them. */
const LATE = /restaurant|fast-food|cafe|pharmacy|bank|supermarket|school|wellness|church|mosque/;
const LATE_ZOOM = 16;

/** Give a label layer readable colors and room around it. */
export function restyleLabel(
  layer: StyleLayer,
  theme: Theme,
  { scale = 1, pointsOfInterest = true }: API.Map.Types.Labels3DOptions = {}
): StyleLayer {
  if (layer.type !== 'symbol' || /shield/.test(layer.id) || !layer.layout?.['text-field']) {
    return layer;
  }
  const c = LABEL_PALETTES[theme];
  const { id } = layer;
  const layout = { ...layer.layout };
  const paint: Record<string, unknown> = {
    ...layer.paint,
    'text-halo-color': c.halo,
    'text-halo-width': 1.6,
    'text-halo-blur': 0.2,
  };

  if (id.startsWith('poi-') || id === 'office-labels') {
    const category = CATEGORY.find(([pattern]) => pattern.test(id));
    paint['text-color'] = c[category ? category[1] : 'civic'];
    // MapLibre enlarges labels near a tilted camera by up to half, so these start small.
    layout['text-size'] = ['interpolate', ['linear'], ['zoom'], 14, 10.5 * scale, 18, 12 * scale];
    if (scale !== 1 && typeof (layout['icon-size'] ?? 1) === 'number') {
      layout['icon-size'] = ((layout['icon-size'] as number | undefined) ?? 1) * scale;
    }
    if (!pointsOfInterest) layout.visibility = 'none';
    layout['text-padding'] = 10;
    layout['icon-padding'] = 8;
    const minzoom = LATE.test(id) ? Math.max(layer.minzoom ?? 0, LATE_ZOOM) : layer.minzoom;
    return { ...layer, ...(minzoom === undefined ? {} : { minzoom }), layout, paint };
  }
  if (id.startsWith('highway-name')) {
    layout['symbol-spacing'] = 500;
    const onRoad = !id.endsWith('path');
    paint['text-color'] = onRoad ? ['step', ['zoom'], c.text, 15, c.street] : c.muted;
    if (onRoad) paint['text-halo-color'] = ['step', ['zoom'], c.halo, 15, c.streetHalo];
  } else if (id.startsWith('water')) paint['text-color'] = c.water;
  else if (id === 'place-suburb') paint['text-color'] = c.muted;
  else paint['text-color'] = c.text;
  return { ...layer, layout, paint };
}

/**
 * Draw all kinds of places as one layer. MapLibre places and draws labels layer by layer, so twenty
 * layers cost twenty times as much in every frame as one that picks icon and color by category.
 */
export function mergePlaces(layers: StyleLayer[]): StyleLayer[] {
  const places = layers
    .filter(layer => layer.id.startsWith('poi-') && layer['source-layer'] === 'poi')
    .map(layer => ({ layer, filter: toExpression(layer.filter) }))
    .filter(
      ({ filter, layer }) => filter && layer.layout?.['icon-image'] && layer.layout['text-field']
    );
  if (places.length < 2) return layers;

  const pick = (value: (layer: StyleLayer) => unknown) => [
    'case',
    ...places.slice(0, -1).flatMap(({ filter, layer }) => [filter, value(layer)]),
    value(places[places.length - 1].layer),
  ];
  const { layer: last } = places[places.length - 1];
  const { layer: model } = places[0];
  const merged: StyleLayer = {
    ...model,
    id: PLACES_LAYER_ID,
    minzoom: Math.min(...places.map(({ layer }) => layer.minzoom ?? 0)),
    filter: [
      'any',
      ...places.map(({ filter, layer }) => ['all', ['>=', ['zoom'], layer.minzoom ?? 0], filter]),
    ],
    layout: {
      ...model.layout,
      'icon-image': pick(layer => layer.layout!['icon-image']),
      // Later layers used to be placed first.
      'symbol-sort-key': pick(layer => places.length - places.findIndex(p => p.layer === layer)),
    },
    paint: { ...model.paint, 'text-color': pick(layer => layer.paint?.['text-color']) },
  };
  const merge = new Set(places.map(({ layer }) => layer));
  return layers.flatMap(layer => (layer === last ? [merged] : merge.has(layer) ? [] : [layer]));
}

export const PLACES_LAYER_ID = 'poi-places';

/** `['==', 'class', 'bank']` and `all` of such comparisons, as an expression. */
function toExpression(filter: unknown): unknown[] | null {
  if (!Array.isArray(filter)) return null;
  if (filter[0] === '==' && typeof filter[1] === 'string') {
    return ['==', ['get', filter[1]], filter[2]];
  }
  if (filter[0] !== 'all') return null;
  const parts = filter.slice(1).map(toExpression);
  return parts.includes(null) ? null : ['all', ...parts];
}
