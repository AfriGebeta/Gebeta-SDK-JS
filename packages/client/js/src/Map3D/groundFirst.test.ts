import { BUILDINGS_3D_LAYER_IDS } from '@gebeta/core';
import { showGroundFirst } from './groundFirst';

const { walls } = BUILDINGS_3D_LAYER_IDS;

function createMap(loaded: boolean) {
  const listeners = new Map<string, Set<() => void>>();
  const opacity: Record<string, unknown> = { [walls]: 0.9 };
  return {
    loaded,
    opacity,
    getSource: () => ({}),
    isSourceLoaded() {
      return this.loaded;
    },
    getLayer: (id: string) => (id in opacity ? {} : undefined),
    getPaintProperty: (id: string) => opacity[id],
    setPaintProperty: (id: string, _name: string, value: unknown) => (opacity[id] = value),
    on: (event: string, fn: () => void) =>
      listeners.set(event, (listeners.get(event) ?? new Set()).add(fn)),
    off: (event: string, fn: () => void) => listeners.get(event)?.delete(fn),
    fire: (event: string) => [...(listeners.get(event) ?? [])].forEach(fn => fn()),
  };
}

describe('showGroundFirst', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('shows the buildings once the ground is loaded', () => {
    const map = createMap(false);
    showGroundFirst(map);
    map.fire('sourcedata');
    expect(map.opacity[walls]).toBe(0);
    map.loaded = true;
    map.fire('sourcedata');
    expect(map.opacity[walls]).toBe(0.9);
  });

  it('does not wait forever, and leaves a loaded map alone', () => {
    const map = createMap(false);
    showGroundFirst(map);
    jest.advanceTimersByTime(11_000);
    expect(map.opacity[walls]).toBe(0.9);
    const ready = createMap(true);
    showGroundFirst(ready);
    expect(ready.opacity[walls]).toBe(0.9);
  });
});
