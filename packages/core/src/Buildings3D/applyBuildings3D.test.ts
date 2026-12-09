import { API } from '@gebeta/api';
import {
  applyBuildings3D,
  resolveBuildings3DOptions,
  BUILDINGS_3D_SOURCE_ID,
  BUILDINGS_3D_LAYER_IDS,
  NATURE_3D_LAYER_IDS,
  glassFacadeImageId,
  glassFilter,
} from './applyBuildings3D';
import { createExpression } from '@maplibre/maplibre-gl-style-spec';
import type { StyleSpec } from './applyBuildings3D';
import { createGlassFacadeImage } from './facade';
import { LABEL_PALETTES } from './labels';
import { BASEMAP_PALETTES } from './themes';

function baseStyle(): StyleSpec {
  return {
    version: 8,
    sources: { buildings: { type: 'vector' } },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f4f3f2' } },
      { id: 'water', type: 'fill', source: 'water', paint: { 'fill-color': '#aac' } },
      { id: 'building', type: 'fill', source: 'buildings', paint: { 'fill-color': '#eaeaea' } },
      { id: 'building-top', type: 'fill', source: 'buildings', paint: { 'fill-color': '#d7e0eb' } },
      { id: 'highway-primary', type: 'line', source: 'roads', paint: { 'line-color': '#fff' } },
      { id: 'place-town', type: 'symbol', source: 'pois', paint: { 'text-color': '#333' } },
      { id: 'poi-cafe', type: 'symbol', source: 'pois', paint: { 'text-color': '#795548' } },
    ],
  };
}

describe('resolveBuildings3DOptions', () => {
  it('returns null when disabled', () => {
    expect(resolveBuildings3DOptions(false)).toBeNull();
    expect(resolveBuildings3DOptions(undefined)).toBeNull();
  });

  it('fills defaults for the `true` shorthand', () => {
    expect(resolveBuildings3DOptions(true)).toEqual({
      theme: 'modern',
      tilesUrl: API.Map.Constants.BUILDINGS_3D.TILES_URL,
      minZoom: 14,
      heightScale: 1,
      glass: {},
      glassFacades: false,
      sky: true,
      occludeLabels: true,
      trees: true,
      bridges: true,
      railway: true,
      laneArrows: true,
      laneLines: true,
      adaptiveResolution: true,
      labels: {},
      shadows: true,
    });
  });
});

describe('applyBuildings3D', () => {
  it('adds the source, light, sky and extrusion layers under the first label', () => {
    const style = applyBuildings3D(baseStyle());
    const ids = style.layers!.map(l => l.id);

    expect(style.sources![BUILDINGS_3D_SOURCE_ID]).toMatchObject({
      type: 'vector',
      tiles: [API.Map.Constants.BUILDINGS_3D.TILES_URL],
    });
    expect(style.light).toMatchObject({ anchor: 'map' });
    expect(style.sky).toBeDefined();
    expect(ids.indexOf(BUILDINGS_3D_LAYER_IDS.walls)).toBeLessThan(ids.indexOf('place-town'));
    expect(ids.indexOf(BUILDINGS_3D_LAYER_IDS.walls)).toBeGreaterThan(
      ids.indexOf('highway-primary')
    );
    expect(ids).toContain(BUILDINGS_3D_LAYER_IDS.glass);
    expect(applyBuildings3D(baseStyle(), { glassFacades: true }).layers!.map(l => l.id)).toContain(
      BUILDINGS_3D_LAYER_IDS.roof
    );
  });

  it('draws buildings above roads even when a label layer comes before them', () => {
    const input = baseStyle();
    input.layers!.splice(1, 0, { id: 'place-squares', type: 'symbol', source: 'pois' });
    const ids = applyBuildings3D(input).layers!.map(l => l.id);
    expect(ids.indexOf(BUILDINGS_3D_LAYER_IDS.walls)).toBeGreaterThan(
      ids.indexOf('highway-primary')
    );
    expect(ids.indexOf(BUILDINGS_3D_LAYER_IDS.walls)).toBeLessThan(ids.indexOf('place-town'));
  });

  it('draws towers over labels by default and under them when occludeLabels is off', () => {
    const ids = (input: object) => applyBuildings3D(baseStyle(), input).layers!.map(l => l.id);
    const occluding = ids({});
    expect(occluding.indexOf(BUILDINGS_3D_LAYER_IDS.glass)).toBeGreaterThan(
      occluding.indexOf('poi-cafe')
    );
    expect(occluding.indexOf(BUILDINGS_3D_LAYER_IDS.walls)).toBeLessThan(
      occluding.indexOf('place-town')
    );
    const plain = ids({ occludeLabels: false });
    expect(plain.indexOf(BUILDINGS_3D_LAYER_IDS.glass)).toBeLessThan(plain.indexOf('place-town'));
  });

  it('does not mutate the input and is idempotent', () => {
    const input = baseStyle();
    const snapshot = JSON.stringify(input);
    const once = applyBuildings3D(input);
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(applyBuildings3D(once)).toBe(once);
  });

  it('stops the fake-depth building layer at minZoom', () => {
    const style = applyBuildings3D(baseStyle(), { minZoom: 15 });
    expect(style.layers!.find(l => l.id === 'building-top')!.maxzoom).toBe(15);
  });

  it('uses a plain glass color when facade textures are off', () => {
    const style = applyBuildings3D(baseStyle(), { glassFacades: false, sky: false });
    const glass = style.layers!.find(l => l.id === BUILDINGS_3D_LAYER_IDS.glass)!;
    expect(glass.paint!['fill-extrusion-pattern']).toBeUndefined();
    expect(glass.paint!['fill-extrusion-color']).toBeDefined();
    expect(style.layers!.some(l => l.id === BUILDINGS_3D_LAYER_IDS.roof)).toBe(false);
    expect(style.sky).toBeUndefined();
  });

  it('references the themed facade texture', () => {
    const style = applyBuildings3D(baseStyle(), { theme: 'dark', glassFacades: true });
    const glass = style.layers!.find(l => l.id === BUILDINGS_3D_LAYER_IDS.glass)!;
    expect(glass.paint!['fill-extrusion-pattern']).toBe(glassFacadeImageId('dark'));
  });

  it('recolors the base map and its labels for the dark theme', () => {
    const input = baseStyle();
    for (const layer of input.layers!) {
      if (layer.type === 'symbol') layer.layout = { 'text-field': ['get', 'name'] };
    }
    const style = applyBuildings3D(input, { theme: 'dark' });
    const byId = Object.fromEntries(style.layers!.map(l => [l.id, l]));
    expect(byId['background'].paint!['background-color']).not.toBe('#f4f3f2');
    expect(byId['water'].paint!['fill-color']).not.toBe('#aac');
    expect(byId['place-town'].paint!['text-color']).not.toBe('#333');
    expect(byId['poi-cafe'].paint!['text-color']).toBe(LABEL_PALETTES.dark.food);
  });

  it('uses a custom tiles URL', () => {
    const style = applyBuildings3D(baseStyle(), {
      tilesUrl: 'http://localhost:8080/{z}/{x}/{y}.pbf',
    });
    expect((style.sources![BUILDINGS_3D_SOURCE_ID] as { tiles: string[] }).tiles).toEqual([
      'http://localhost:8080/{z}/{x}/{y}.pbf',
    ]);
  });
});

describe("applyBuildings3D on Gebeta's 3D style", () => {
  const tiles = ['http://localhost/l6/{z}/{x}/{y}.pbf'];
  function style3D(): StyleSpec {
    const style = baseStyle();
    style.light = { intensity: 0.2 };
    style.sources![BUILDINGS_3D_SOURCE_ID] = { type: 'vector', tiles };
    style.layers!.splice(
      5,
      0,
      { id: NATURE_3D_LAYER_IDS.treesFlat, type: 'circle', paint: { 'circle-color': '#9fd49a' } },
      {
        id: BUILDINGS_3D_LAYER_IDS.walls,
        type: 'fill-extrusion',
        source: BUILDINGS_3D_SOURCE_ID,
        paint: { 'fill-extrusion-color': '#abcdef' },
      }
    );
    return style;
  }
  const byId = (style: StyleSpec) => Object.fromEntries(style.layers!.map(l => [l.id, l]));

  it('replaces the plain buildings once and keeps the style colors, light and tiles', () => {
    const style = applyBuildings3D(style3D(), { theme: 'light', heightScale: 2 });
    const walls = style.layers!.filter(l => l.id === BUILDINGS_3D_LAYER_IDS.walls);
    expect(walls).toHaveLength(1);
    expect(walls[0].paint!['fill-extrusion-color']).toBe('#abcdef');
    expect(JSON.stringify(walls[0].paint!['fill-extrusion-height'])).toContain('["*",2');
    expect(byId(style)[BUILDINGS_3D_LAYER_IDS.glass]).toBeDefined();
    expect(byId(style)['water'].paint!['fill-color']).toBe('#aac');
    expect(style.light).toEqual({ intensity: 0.2 });
    expect(style.sources![BUILDINGS_3D_SOURCE_ID]).toMatchObject({ tiles });
    expect(applyBuildings3D(style)).toBe(style);
  });

  it('recolors everything, trees included, for the dark theme', () => {
    const dark = byId(applyBuildings3D(style3D(), { theme: 'dark' }));
    expect(dark['water'].paint!['fill-color']).not.toBe('#aac');
    expect(dark[NATURE_3D_LAYER_IDS.treesFlat].paint!['circle-color']).not.toBe('#9fd49a');
    expect(dark[BUILDINGS_3D_LAYER_IDS.walls].paint!['fill-extrusion-color']).not.toBe('#abcdef');
  });
});

describe('label contrast', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };

  it.each(['modern', 'light', 'dark'] as const)('is at least 4.5:1 in the %s theme', theme => {
    const { halo, street, streetHalo, ...texts } = LABEL_PALETTES[theme];
    const ground = BASEMAP_PALETTES[theme].background ?? '#f4f3f2';
    const pairs = [
      [street, streetHalo],
      ...Object.values(texts).flatMap(text => [
        [text, halo],
        [text, ground],
      ]),
    ];
    expect(pairs.filter(([a, b]) => contrast(a, b) < 4.5)).toEqual([]);
  });
});

describe('glassFilter', () => {
  /** Evaluate a filter the way MapLibre does, against a feature with these properties. */
  function isGlass(rule: Parameters<typeof glassFilter>[0], properties: Record<string, unknown>) {
    const filter = glassFilter(rule);
    if (!filter) return false;
    const expression = createExpression(filter, { type: 'boolean' } as never);
    if (expression.result !== 'success') throw new Error(JSON.stringify(expression.value));
    return expression.value.evaluate({ zoom: 16 }, { type: 'Polygon', properties } as never);
  }

  it('defaults to 40 m and taller', () => {
    expect(isGlass({}, { height: 45 })).toBe(true);
    expect(isGlass({}, { height: 30 })).toBe(false);
  });

  it('honours a custom height', () => {
    expect(isGlass({ minHeight: 60 }, { height: 45 })).toBe(false);
    expect(isGlass({ minHeight: 20 }, { height: 25 })).toBe(true);
  });

  it('lets material data override height', () => {
    expect(isGlass({}, { height: 12, material: 'glass' })).toBe(true);
    expect(isGlass({}, { height: 80, material: 'concrete' })).toBe(false);
    expect(isGlass({ useMaterial: false }, { height: 80, material: 'concrete' })).toBe(true);
  });

  it('can be material-only, custom, or off', () => {
    expect(isGlass({ minHeight: null }, { height: 80 })).toBe(false);
    expect(isGlass({ minHeight: null }, { height: 8, material: 'glass' })).toBe(true);
    expect(isGlass({ filter: ['>=', ['get', 'height'], 25] }, { height: 26 })).toBe(true);
    expect(glassFilter(false)).toBeNull();
    expect(glassFilter({ minHeight: null, useMaterial: false })).toBeNull();
  });

  it('drops the glass layers when nothing is glass', () => {
    const ids = applyBuildings3D(baseStyle(), { glass: false }).layers!.map(l => l.id);
    expect(ids).toContain(BUILDINGS_3D_LAYER_IDS.walls);
    expect(ids).not.toContain(BUILDINGS_3D_LAYER_IDS.glass);
    expect(ids).not.toContain(BUILDINGS_3D_LAYER_IDS.roof);
  });
});

describe('createGlassFacadeImage', () => {
  it('produces an opaque RGBA texture', () => {
    const image = createGlassFacadeImage('light');
    expect(image.data.length).toBe(image.width * image.height * 4);
    expect(image.data[3]).toBe(255);
  });
});

describe('mergePlaces', () => {
  const place = (id: string, filter: unknown[], icon: string, minzoom: number) => ({
    id,
    type: 'symbol',
    source: 'pois',
    'source-layer': 'poi',
    minzoom,
    filter,
    layout: { 'icon-image': icon, 'text-field': ['get', 'name'] },
    paint: {},
  });

  it('draws all places as one layer with their own icons, colors and zooms', () => {
    const { layers } = applyBuildings3D({
      sources: {},
      layers: [
        { id: 'background', type: 'background', paint: {} },
        place('poi-park', ['==', 'class', 'park'], 'tree', 12),
        place(
          'poi-hotel',
          ['all', ['==', 'class', 'tourism'], ['==', 'subclass', 'hotel']],
          'bed',
          13
        ),
      ],
    });
    const places = layers!.filter(layer => layer.id.startsWith('poi-'));
    expect(places).toHaveLength(1);
    const isPark = ['==', ['get', 'class'], 'park'];
    expect(places[0].minzoom).toBe(12);
    expect(places[0].layout!['icon-image']).toEqual(['case', isPark, 'tree', 'bed']);
    expect(places[0].paint!['text-color']).toEqual([
      'case',
      isPark,
      LABEL_PALETTES.modern.park,
      LABEL_PALETTES.modern.hotel,
    ]);
  });

  it('puts street names under the buildings', () => {
    const ids = applyBuildings3D({
      sources: {},
      layers: [
        { id: 'background', type: 'background', paint: {} },
        { id: 'highway-name-major', type: 'symbol', layout: { 'text-field': 'x' }, paint: {} },
        { id: 'place-town', type: 'symbol', layout: { 'text-field': 'x' }, paint: {} },
      ],
    }).layers!.map(layer => layer.id);
    const walls = ids.indexOf('gebeta-buildings-3d');
    expect(ids.indexOf('highway-name-major')).toBeLessThan(walls);
    expect(ids.indexOf('place-town')).toBeGreaterThan(walls);
  });
});
