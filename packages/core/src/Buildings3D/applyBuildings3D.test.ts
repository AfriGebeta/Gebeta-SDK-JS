import { API } from '@gebeta/api';
import {
  applyBuildings3D,
  resolveBuildings3DOptions,
  BUILDINGS_3D_SOURCE_ID,
  BUILDINGS_3D_LAYER_IDS,
  glassFacadeImageId,
} from './applyBuildings3D';
import type { StyleSpec } from './applyBuildings3D';
import { createGlassFacadeImage } from './facade';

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
      theme: 'light',
      tilesUrl: API.Map.Constants.BUILDINGS_3D.TILES_URL,
      minZoom: 14,
      heightScale: 1,
      glassFacades: true,
      sky: true,
      occludeLabels: true,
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
    expect(ids).toEqual(
      expect.arrayContaining([BUILDINGS_3D_LAYER_IDS.glass, BUILDINGS_3D_LAYER_IDS.roof])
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
    const style = applyBuildings3D(baseStyle(), { theme: 'dark' });
    const glass = style.layers!.find(l => l.id === BUILDINGS_3D_LAYER_IDS.glass)!;
    expect(glass.paint!['fill-extrusion-pattern']).toBe(glassFacadeImageId('dark'));
  });

  it('recolors the base map for the dark theme but keeps POI colors', () => {
    const style = applyBuildings3D(baseStyle(), { theme: 'dark' });
    const byId = Object.fromEntries(style.layers!.map(l => [l.id, l]));
    expect(byId['background'].paint!['background-color']).not.toBe('#f4f3f2');
    expect(byId['water'].paint!['fill-color']).not.toBe('#aac');
    expect(byId['place-town'].paint!['text-color']).not.toBe('#333');
    expect(byId['poi-cafe'].paint!['text-color']).toBe('#795548');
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

describe('createGlassFacadeImage', () => {
  it('produces an opaque RGBA texture', () => {
    const image = createGlassFacadeImage('light');
    expect(image.data.length).toBe(image.width * image.height * 4);
    expect(image.data[3]).toBe(255);
  });
});
