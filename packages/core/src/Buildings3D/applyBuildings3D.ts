import { API } from '@gebeta/api';
import { BUILDINGS_3D_PALETTES, BASEMAP_PALETTES } from './themes';
import type { BasemapPalette } from './themes';
import type { Buildings3DPalette } from './themes';
import { mergePlaces, restyleLabel } from './labels';
import { addLaneMarkings } from './laneMarkings';

type Buildings3DOptions = API.Map.Types.Buildings3DOptions;

export const BUILDINGS_3D_SOURCE_ID = 'gebeta-buildings-3d';
export const BUILDINGS_3D_LAYER_IDS = {
  walls: 'gebeta-buildings-3d',
  glass: 'gebeta-buildings-3d-glass',
  roof: 'gebeta-buildings-3d-roof',
  /** Ground shadow, part of the 3D style */
  shadow: 'gebeta-buildings-3d-shadow',
} as const;

/** Trees and lawns, part of the 3D style. */
export const NATURE_3D_SOURCE_ID = 'gebeta-nature-3d';
export const NATURE_3D_LAYER_IDS = {
  grass: 'gebeta-grass',
  treesShadow: 'gebeta-trees-shadow',
  treesFlat: 'gebeta-trees-flat',
} as const;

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
    theme: options.theme ?? 'modern',
    tilesUrl: options.tilesUrl ?? API.Map.Constants.BUILDINGS_3D.TILES_URL,
    // No building tiles exist below the tileset's min zoom.
    minZoom: Math.max(options.minZoom ?? 14, API.Map.Constants.BUILDINGS_3D.MIN_ZOOM),
    heightScale: options.heightScale ?? 1,
    glass: options.glass ?? {},
    glassFacades: options.glassFacades ?? false,
    sky: options.sky ?? true,
    occludeLabels: options.occludeLabels ?? true,
    trees: options.trees ?? true,
    bridges: options.bridges ?? true,
    railway: options.railway ?? true,
    laneArrows: options.laneArrows ?? true,
    laneLines: options.laneLines ?? true,
    adaptiveResolution: options.adaptiveResolution ?? true,
    labels: options.labels ?? {},
    shadows: options.shadows ?? true,
  };
}

/** Marks a style this function has already been applied to. */
const APPLIED = 'gebeta:buildings3D';

/**
 * Return a copy of `style` with 3D buildings added: a building source, wall/glass/roof
 * `fill-extrusion` layers placed above every road/fill layer and below the labels, light, and
 * (optionally) sky.
 * The base map and its labels are restyled to match the theme.
 *
 * Gebeta's 3D style already has plain 3D buildings, for clients that can't run this code. There
 * the options are applied to those, and with the light theme the style keeps its own colors.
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
  const metadata = style.metadata as Record<string, unknown> | undefined;
  if (!options || metadata?.[APPLIED]) return style;

  const palette = BUILDINGS_3D_PALETTES[options.theme];
  const { BUILDINGS_3D } = API.Map.Constants;
  const own = (style.layers ?? []).find(layer => layer.id === BUILDINGS_3D_LAYER_IDS.walls);
  const keepColors = own !== undefined && options.theme === 'light';

  const nextId = own && style.layers![style.layers!.indexOf(own) + 1]?.id;
  let layers: StyleLayer[] = (style.layers ?? [])
    .filter(layer => layer !== own)
    .map(layer => ({
      ...layer,
      ...(layer.paint ? { paint: { ...layer.paint } } : {}),
      ...(layer.layout ? { layout: { ...layer.layout } } : {}),
    }));

  if (!keepColors) {
    layers = layers.map(layer => recolorBasemap(layer, BASEMAP_PALETTES[options.theme]));
    layers = layers.map(layer => adaptFlatBuildings(layer, palette, options.minZoom));
  }

  layers = layers.map(layer => restyleLabel(layer, options.theme, options.labels));
  layers = mergePlaces(layers);
  if (own && options.laneLines) {
    const colors = options.laneLines === true ? {} : options.laneLines;
    layers = addLaneMarkings(layers, options.theme, colors);
  }

  const [walls, ...towers] = createExtrusionLayers(options, palette);
  if (keepColors && own.paint?.['fill-extrusion-color']) {
    walls.paint!['fill-extrusion-color'] = own.paint['fill-extrusion-color'];
  }
  // After the last non-label layer: the standard style has a few label layers early in the
  // list, and any road or fill drawn after the extrusions paints over the buildings.
  let insertAt = own ? layers.findIndex(layer => layer.id === nextId) : layers.length;
  if (insertAt === -1) insertAt = layers.length;
  while (!own && insertAt > 0 && layers[insertAt - 1].type === 'symbol') insertAt--;
  // Street names are paint on the road: buildings stand in front of them.
  const isStreetName = (layer: StyleLayer) => layer.id.startsWith('highway-name');
  const names = layers.filter(isStreetName);
  const before = layers.slice(0, insertAt).filter(layer => !isStreetName(layer));
  layers = [...before, ...names, ...layers.slice(insertAt).filter(layer => !isStreetName(layer))];
  insertAt = before.length + names.length;
  if (options.occludeLabels) {
    // MapLibre draws labels with no depth test, so labels behind a tower show through it.
    // Towers drawn after the labels cover them; low-rise walls stay below, because most
    // places sit inside them and would disappear under their own roof.
    layers.splice(insertAt, 0, walls);
    layers.push(...towers);
  } else {
    layers.splice(insertAt, 0, walls, ...towers);
  }

  const customTiles = typeof input === 'object' && input.tilesUrl !== undefined;
  const ownSource = customTiles ? undefined : style.sources?.[BUILDINGS_3D_SOURCE_ID];
  const {
    [BUILDINGS_3D_SOURCE_ID]: _buildings,
    [NATURE_3D_SOURCE_ID]: nature,
    ...groundSources
  } = style.sources ?? {};
  const next: StyleSpec = {
    ...style,
    metadata: { ...metadata, [APPLIED]: true },
    sources: {
      // Tiles are requested in this order: the map itself before what stands on it.
      ...groundSources,
      [BUILDINGS_3D_SOURCE_ID]: ownSource ?? {
        type: 'vector',
        tiles: [options.tilesUrl],
        bounds: [...BUILDINGS_3D.BOUNDS],
        minzoom: BUILDINGS_3D.MIN_ZOOM,
        maxzoom: BUILDINGS_3D.MAX_ZOOM,
        attribution: BUILDINGS_3D.ATTRIBUTION,
      },
      ...(nature ? { [NATURE_3D_SOURCE_ID]: nature } : {}),
    },
    layers,
  };
  if (!keepColors || !style.light) next.light = { anchor: 'map', ...palette.light };
  if (!options.sky) delete next.sky;
  else if (!keepColors || !style.sky) next.sky = palette.sky;
  return next;
}

function createExtrusionLayers(
  options: ResolvedBuildings3DOptions,
  palette: Buildings3DPalette
): StyleLayer[] {
  const { minZoom, heightScale, glassFacades, theme, glass: glassRule } = options;
  const sourceLayer = API.Map.Constants.BUILDINGS_3D.SOURCE_LAYER;
  const height = ['*', heightScale, ['to-number', ['get', 'height'], 3]];
  const minHeight = ['*', heightScale, ['to-number', ['get', 'min_height'], 0]];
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
      'fill-extrusion-color': wallColor(palette),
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

function wallColor({ walls, tints }: Buildings3DPalette): unknown[] {
  const height = ['to-number', ['get', 'height'], 0];
  const byHeight = (colors: Array<[number, string]>) => [
    'interpolate',
    ['linear'],
    height,
    ...colors.flat(),
  ];
  if (!tints?.length) return byHeight(walls);
  // Neighbours differ slightly, so blocks read as separate houses without outlines.
  const tint = (color: string) => byHeight([[0, color], ...walls.slice(1)]);
  return [
    'match',
    ['%', ['to-number', ['id'], 0], tints.length + 1],
    ...tints.flatMap((color, i) => [i, tint(color)]),
    byHeight(walls),
  ];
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

/** From this zoom roads are wide enough to read as asphalt. */
export const ASPHALT_ZOOM = 15;
const MAJOR_ROAD = /motorway|trunk|primary/;
const MEDIUM_ROAD = /secondary|tertiary/;
const GREEN = /park|wood|grass|cemetery/;

/** `far` when zoomed out, changing to `near` as roads get wide. */
const roadColor = (near?: string, far?: string): unknown =>
  near && far
    ? ['interpolate', ['linear'], ['zoom'], ASPHALT_ZOOM - 1.2, far, ASPHALT_ZOOM, near]
    : near;

/** Layers of the 3D style that need their own palette color: `[paint property, palette key]`. */
const NATURE_COLOR_KEYS: Record<string, [string, keyof BasemapPalette]> = {
  [NATURE_3D_LAYER_IDS.grass]: ['fill-color', 'green'],
  [NATURE_3D_LAYER_IDS.treesFlat]: ['circle-color', 'tree'],
  [NATURE_3D_LAYER_IDS.treesShadow]: ['circle-color', 'shadow'],
  [BUILDINGS_3D_LAYER_IDS.shadow]: ['fill-color', 'shadow'],
};

/**
 * Map a Gebeta standard-style layer to the theme's base-map colors.
 * Colors the palette leaves out, and layers it doesn't recognise, pass through.
 */
function recolorBasemap(layer: StyleLayer, c: BasemapPalette): StyleLayer {
  const id = layer.id;
  const paint = { ...layer.paint };
  const set = (prop: string, color: unknown) => {
    if (color) paint[prop] = color;
  };

  if (id in NATURE_COLOR_KEYS) {
    const [prop, key] = NATURE_COLOR_KEYS[id];
    set(prop, c[key]);
    return { ...layer, paint };
  }

  switch (layer.type) {
    case 'background':
      set('background-color', c.background);
      break;
    case 'fill':
      if (id.startsWith('water')) set('fill-color', c.water);
      else if (GREEN.test(id)) set('fill-color', c.green);
      else if (id === 'building' && c.footprint) set('fill-color', c.footprint);
      else if (id.startsWith('landuse') || id.startsWith('landcover')) set('fill-color', c.landuse);
      else if (id.startsWith('aeroway') || id === 'highway-area') set('fill-color', c.aeroway);
      if (c.landuse && 'fill-outline-color' in paint)
        paint['fill-outline-color'] = 'rgba(0, 0, 0, 0)';
      break;
    case 'line':
      if (id.startsWith('waterway')) set('line-color', c.waterway);
      else if (id === 'park-outline') set('line-color', c.greenOutline);
      else if (/boundary|admin/.test(id)) set('line-color', c.boundary);
      else if (id === 'highway-path') set('line-color', c.path ?? c.roadMinor);
      else if (/rail|cablecar/.test(id)) set('line-color', c.rail);
      else if (id.includes('casing')) set('line-color', roadColor(c.roadCasing, c.roadCasingFar));
      else if (id.startsWith('aeroway')) set('line-color', c.aeroway);
      else if (MAJOR_ROAD.test(id)) set('line-color', roadColor(c.roadMajor, c.roadMajorFar));
      else if (MEDIUM_ROAD.test(id)) set('line-color', roadColor(c.roadMedium, c.roadFar));
      else if (/highway|road|tunnel|bridge|ferry/.test(id))
        set('line-color', roadColor(c.roadMinor, c.roadFar));
      break;
  }
  return { ...layer, paint };
}
