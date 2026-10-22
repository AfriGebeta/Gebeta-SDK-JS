import { API } from '@gebeta/api';
import { BUILDINGS_3D_PALETTES, BASEMAP_PALETTES } from './themes';
import type { BasemapPalette } from './themes';
import type { Buildings3DPalette } from './themes';

type Buildings3DOptions = API.Map.Types.Buildings3DOptions;

export const BUILDINGS_3D_SOURCE_ID = 'gebeta-buildings-3d';
export const BUILDINGS_3D_LAYER_IDS = {
  walls: 'gebeta-buildings-3d',
  glass: 'gebeta-buildings-3d-glass',
  roof: 'gebeta-buildings-3d-roof',
} as const;

/** Feature-state key that hides a building's extrusion (set where a landmark model stands). */
export const LANDMARK_FEATURE_STATE = 'landmark';

/** Default glass rule: buildings at or above this height (meters) are glass. */
export const GLASS_MIN_HEIGHT = 40;

/**
 * Turn a glass rule into a MapLibre filter expression selecting glass buildings.
 * @returns The filter, or `null` when no building is glass.
 */
export function glassFilter(rule: API.Map.Types.GlassRule | false = {}): unknown[] | null {
  if (rule === false) return null;
  if (rule.filter) return rule.filter;
  const minHeight = rule.minHeight === undefined ? GLASS_MIN_HEIGHT : rule.minHeight;
  const byHeight: unknown =
    minHeight === null ? false : ['>=', ['to-number', ['get', 'height'], 0], minHeight];
  if (rule.useMaterial === false) return byHeight === false ? null : (byHeight as unknown[]);
  // Known material wins: tagged glass is always glass, any other material never is.
  return ['case', ['has', 'material'], ['==', ['get', 'material'], 'glass'], byHeight];
}

/** Sprite id of the generated facade texture for a theme. */
export function glassFacadeImageId(theme: API.Map.Types.Buildings3DTheme): string {
  return `gebeta-glass-facade-${theme}`;
}

/** Minimal structural view of a MapLibre style; unknown keys are carried through untouched. */
export interface StyleLayer {
  id: string;
  type: string;
  source?: string;
  'source-layer'?: string;
  minzoom?: number;
  maxzoom?: number;
  filter?: unknown;
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface StyleSpec {
  sources?: Record<string, unknown>;
  layers?: StyleLayer[];
  [key: string]: unknown;
}

export type ResolvedBuildings3DOptions = Required<Buildings3DOptions>;

/**
 * Fill in defaults for `buildings3D` (accepts the `true` shorthand).
 * @returns Resolved options, or `null` when 3D buildings are disabled.
 */
export function resolveBuildings3DOptions(
  input: boolean | Buildings3DOptions | undefined | null
): ResolvedBuildings3DOptions | null {
  if (!input) return null;
  const options = input === true ? {} : input;
  return {
    theme: options.theme ?? 'light',
    tilesUrl: options.tilesUrl ?? API.Map.Constants.BUILDINGS_3D.TILES_URL,
    // No building tiles exist below the tileset's min zoom.
    minZoom: Math.max(options.minZoom ?? 14, API.Map.Constants.BUILDINGS_3D.MIN_ZOOM),
    heightScale: options.heightScale ?? 1,
    glass: options.glass ?? {},
    glassFacades: options.glassFacades ?? true,
    sky: options.sky ?? true,
    occludeLabels: options.occludeLabels ?? true,
  };
}

/**
 * Return a copy of `style` with 3D buildings added: a building source, wall/glass/roof
 * `fill-extrusion` layers placed above every road/fill layer and below the labels, light, and
 * (optionally) sky.
 * With `theme: 'dark'` the base map is recolored too.
 *
 * Pure: the input style is not mutated, and applying it twice is a no-op the second time.
 * Works for maplibre-gl (`setStyle(..., { transformStyle })`) and for native styles
 * built as JSON (React Native).
 */
export function applyBuildings3D(
  style: StyleSpec,
  input: boolean | Buildings3DOptions = true
): StyleSpec {
  const options = resolveBuildings3DOptions(input);
  if (!options || style.sources?.[BUILDINGS_3D_SOURCE_ID]) return style;

  const palette = BUILDINGS_3D_PALETTES[options.theme];
  const { BUILDINGS_3D } = API.Map.Constants;

  let layers: StyleLayer[] = (style.layers ?? []).map(layer => ({
    ...layer,
    ...(layer.paint ? { paint: { ...layer.paint } } : {}),
    ...(layer.layout ? { layout: { ...layer.layout } } : {}),
  }));

  layers = layers.map(layer => recolorBasemap(layer, BASEMAP_PALETTES[options.theme]));
  layers = layers.map(layer => adaptFlatBuildings(layer, palette, options.minZoom));

  const [walls, ...towers] = createExtrusionLayers(options, palette);
  // After the last non-label layer: the standard style has a few label layers early in the
  // list, and any road or fill drawn after the extrusions paints over the buildings.
  let insertAt = layers.length;
  while (insertAt > 0 && layers[insertAt - 1].type === 'symbol') insertAt--;
  if (options.occludeLabels) {
    // MapLibre draws labels with no depth test, so labels behind a tower show through it.
    // Towers drawn after the labels cover them; low-rise walls stay below, because most
    // places sit inside them and would disappear under their own roof.
    layers.splice(insertAt, 0, walls);
    layers.push(...towers);
  } else {
    layers.splice(insertAt, 0, walls, ...towers);
  }

  const next: StyleSpec = {
    ...style,
    sources: {
      ...style.sources,
      [BUILDINGS_3D_SOURCE_ID]: {
        type: 'vector',
        tiles: [options.tilesUrl],
        bounds: [...BUILDINGS_3D.BOUNDS],
        minzoom: BUILDINGS_3D.MIN_ZOOM,
        maxzoom: BUILDINGS_3D.MAX_ZOOM,
        attribution: BUILDINGS_3D.ATTRIBUTION,
      },
    },
    layers,
    light: { anchor: 'map', ...palette.light },
  };
  if (options.sky) {
    next.sky = palette.sky;
  }
  return next;
}

function createExtrusionLayers(
  options: ResolvedBuildings3DOptions,
  palette: Buildings3DPalette
): StyleLayer[] {
  const { minZoom, heightScale, glassFacades, theme, glass: glassRule } = options;
  const sourceLayer = API.Map.Constants.BUILDINGS_3D.SOURCE_LAYER;
  // A landmark model replaces its building: feature-state `landmark` flattens the extrusion.
  const unlessLandmark = (value: unknown) => [
    'case',
    ['boolean', ['feature-state', LANDMARK_FEATURE_STATE], false],
    0,
    value,
  ];
  const height = unlessLandmark(['*', heightScale, ['to-number', ['get', 'height'], 3]]);
  const minHeight = unlessLandmark(['*', heightScale, ['to-number', ['get', 'min_height'], 0]]);
  // Buildings rise out of the ground over the first half zoom level.
  const grow = (value: unknown) => [
    'interpolate',
    ['linear'],
    ['zoom'],
    minZoom,
    0,
    minZoom + 0.5,
    value,
  ];
  const fadeIn = ['interpolate', ['linear'], ['zoom'], minZoom, 0, minZoom + 0.3, 1];
  const isGlass = glassFilter(glassRule);
  const common = {
    type: 'fill-extrusion',
    source: BUILDINGS_3D_SOURCE_ID,
    'source-layer': sourceLayer,
    minzoom: minZoom,
  };

  const walls: StyleLayer = {
    ...common,
    id: BUILDINGS_3D_LAYER_IDS.walls,
    ...(isGlass ? { filter: ['!', isGlass] } : {}),
    paint: {
      'fill-extrusion-color': [
        'interpolate',
        ['linear'],
        ['to-number', ['get', 'height'], 0],
        ...palette.walls.flat(),
      ],
      'fill-extrusion-height': grow(height),
      'fill-extrusion-base': grow(minHeight),
      'fill-extrusion-opacity': fadeIn,
      'fill-extrusion-vertical-gradient': true,
    },
  };

  const glass: StyleLayer = {
    ...common,
    id: BUILDINGS_3D_LAYER_IDS.glass,
    filter: isGlass,
    paint: {
      ...(glassFacades
        ? { 'fill-extrusion-pattern': glassFacadeImageId(theme) }
        : { 'fill-extrusion-color': palette.glass }),
      'fill-extrusion-height': grow(height),
      'fill-extrusion-base': grow(minHeight),
      'fill-extrusion-opacity': fadeIn,
      'fill-extrusion-vertical-gradient': true,
    },
  };

  // Patterns tile across roofs too; a thin cap keeps tower roofs plain like the walls.
  const roof: StyleLayer = {
    ...common,
    id: BUILDINGS_3D_LAYER_IDS.roof,
    filter: isGlass,
    paint: {
      'fill-extrusion-color': palette.roof,
      'fill-extrusion-height': grow(['+', height, 0.6]),
      'fill-extrusion-base': grow(height),
      'fill-extrusion-opacity': fadeIn,
    },
  };

  if (!isGlass) return [walls];
  return glassFacades ? [walls, glass, roof] : [walls, glass];
}

/**
 * The standard style draws buildings flat with an offset "top" fill that fakes depth.
 * Under real extrusions that offset shows as ghost outlines, so it stops at `minZoom`,
 * and the base footprint is tinted to read as contact shadow.
 */
function adaptFlatBuildings(
  layer: StyleLayer,
  palette: Buildings3DPalette,
  minZoom: number
): StyleLayer {
  if (layer.source !== 'buildings' || layer.type !== 'fill') return layer;
  if (layer.id === 'building') {
    return { ...layer, paint: { ...layer.paint, 'fill-color': palette.footprint } };
  }
  return { ...layer, maxzoom: Math.min(layer.maxzoom ?? 24, minZoom) };
}

const MAJOR_ROAD = /motorway|trunk|primary/;
const MEDIUM_ROAD = /secondary|tertiary/;
const GREEN = /park|wood|grass|cemetery/;

/**
 * Map a Gebeta standard-style layer to the theme's base-map colors.
 * Colors the palette leaves out, and layers it doesn't recognise, pass through.
 */
function recolorBasemap(layer: StyleLayer, c: BasemapPalette): StyleLayer {
  const id = layer.id;
  const paint = { ...layer.paint };
  const set = (prop: string, color: string | undefined) => {
    if (color) paint[prop] = color;
  };

  switch (layer.type) {
    case 'background':
      set('background-color', c.background);
      break;
    case 'fill':
      if (id.startsWith('water')) set('fill-color', c.water);
      else if (GREEN.test(id)) set('fill-color', c.green);
      else if (id.startsWith('landuse') || id.startsWith('landcover')) set('fill-color', c.landuse);
      else if (id.startsWith('aeroway') || id === 'highway-area') set('fill-color', c.aeroway);
      if (c.landuse && 'fill-outline-color' in paint)
        paint['fill-outline-color'] = 'rgba(0, 0, 0, 0)';
      break;
    case 'line':
      if (id.startsWith('waterway')) set('line-color', c.waterway);
      else if (id === 'park-outline') set('line-color', c.greenOutline);
      else if (/boundary|admin/.test(id)) set('line-color', c.boundary);
      else if (/rail|cablecar/.test(id)) set('line-color', c.rail);
      else if (id.includes('casing')) set('line-color', c.roadCasing);
      else if (id.startsWith('aeroway')) set('line-color', c.aeroway);
      else if (MAJOR_ROAD.test(id)) set('line-color', c.roadMajor);
      else if (MEDIUM_ROAD.test(id)) set('line-color', c.roadMedium);
      else if (/highway|tunnel|bridge|ferry/.test(id)) set('line-color', c.roadMinor);
      break;
    case 'symbol':
      if (id.startsWith('highway-shield')) break;
      if ('text-halo-color' in paint || 'text-color' in paint || layer.layout?.['text-field']) {
        set('text-halo-color', c.halo);
      }
      if (id.startsWith('poi-')) break; // keep category colors
      if (id.startsWith('water')) set('text-color', c.textWater);
      else if (id.startsWith('highway-name')) set('text-color', c.textMuted);
      else set('text-color', c.text);
      break;
  }
  return { ...layer, paint };
}
