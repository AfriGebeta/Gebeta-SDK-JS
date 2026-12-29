import { BUILDINGS_3D_LAYER_IDS } from '@gebeta/core';
import { LandmarksLayer } from './LandmarksLayer';
import type { Landmark } from './LandmarksLayer';
import { loadModel } from './gltf';
import type { Model } from './gltf';

jest.mock('./gltf');

const { walls } = BUILDINGS_3D_LAYER_IDS;
const HERE: [number, number] = [38.754, 9.016];
const tower: Landmark = { id: 'tower', url: '/tower.glb', lngLat: HERE, buildings: [7, 8] };

const model = (): Model => ({
  textures: [],
  parts: [
    {
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      geometry: {
        attributes: {},
        indices: null,
        count: 3,
        mode: 4,
        box: { min: [0, 0, 0], max: [1, 9, 1] },
      },
      material: { name: '', textures: {} } as Model['parts'][0]['material'],
    },
  ],
});

function createMap(webgl2 = true) {
  const listeners = new Map<string, Set<() => void>>();
  const layers = new Map<string, { onAdd?(map: unknown, gl: unknown): void }>([[walls, {}]]);
  const filters: Record<string, unknown> = { [walls]: null };
  return {
    filters,
    center: HERE,
    getStyle: () => ({ layers: [] }),
    getLayer: (id: string) => layers.get(id),
    addLayer(layer: { id: string; onAdd?(map: unknown, gl: unknown): void }) {
      layers.set(layer.id, layer);
      layer.onAdd?.(this, webgl2 ? { createVertexArray() {}, deleteTexture() {} } : {});
    },
    removeLayer: (id: string) => layers.delete(id),
    getSource: () => undefined,
    getZoom: () => 16,
    getCenter() {
      return { lng: this.center[0], lat: this.center[1] };
    },
    areTilesLoaded: () => true,
    getFilter: (id: string) => filters[id],
    setFilter: (id: string, filter: unknown) => (filters[id] = filter),
    on: (event: string, fn: () => void) =>
      listeners.set(event, (listeners.get(event) ?? new Set()).add(fn)),
    off: (event: string, fn: () => void) => listeners.get(event)?.delete(fn),
    fire: (event: string) => [...(listeners.get(event) ?? [])].forEach(fn => fn()),
    triggerRepaint() {
      setTimeout(() => this.fire('render'));
    },
  };
}

const load = jest.mocked(loadModel);
const flush = () => new Promise(resolve => setTimeout(resolve, 20));

describe('LandmarksLayer', () => {
  beforeEach(() => {
    load.mockReset();
    load.mockImplementation(async () => model());
  });

  it('leaves out the buildings a model replaces, and puts them back', async () => {
    const map = createMap();
    const layer = new LandmarksLayer(map);
    await layer.add(tower);
    expect(map.filters[walls]).toEqual(['!', ['in', ['id'], ['literal', [7, 8]]]]);
    layer.remove('tower');
    expect(map.filters[walls]).toBeNull();
    layer.destroy();
    expect(map.getLayer(layer.id)).toBeUndefined();
  });

  it('keeps the buildings where models can not be drawn', async () => {
    const map = createMap(false);
    const layer = new LandmarksLayer(map);
    await layer.add(tower);
    expect(map.filters[walls]).toBeNull();
    layer.destroy();
  });

  it('downloads a model once for all landmarks that use it, and again after the last is gone', async () => {
    const layer = new LandmarksLayer(createMap());
    const buses = ['a', 'b'].map(id => ({ ...tower, id, replaceBuilding: false }));
    await Promise.all(buses.map(bus => layer.add(bus)));
    layer.remove('a');
    await layer.add(buses[0]);
    expect(load).toHaveBeenCalledTimes(1);
    layer.remove('a');
    layer.remove('b');
    await layer.add(buses[0]);
    expect(load).toHaveBeenCalledTimes(2);
    layer.destroy();
  });

  it('tries a failed download again', async () => {
    const layer = new LandmarksLayer(createMap());
    load.mockRejectedValueOnce(new Error('offline'));
    await expect(layer.add(tower)).rejects.toThrow('offline');
    await layer.add(tower);
    expect(load).toHaveBeenCalledTimes(2);
    layer.destroy();
  });

  it('downloads the models of a list when the camera comes near', async () => {
    const list = [
      { ...tower, url: 'tower.glb' },
      { id: 'far', url: 'far.glb', lngLat: [38.9, 9.016] },
    ];
    window.fetch = jest.fn(async () => ({ ok: true, json: async () => list }) as Response);
    const map = createMap();
    const layer = new LandmarksLayer(map, { modelsUrl: 'https://tiles.test/models/models.json' });
    await flush();
    expect(load.mock.calls).toEqual([['https://tiles.test/models/tower.glb']]);
    map.center = [38.9, 9.016];
    map.fire('moveend');
    await flush();
    expect(load).toHaveBeenLastCalledWith('https://tiles.test/models/far.glb');
    layer.destroy();
  });
});
