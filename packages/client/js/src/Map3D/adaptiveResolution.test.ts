import { adaptResolution } from './adaptiveResolution';

function createMap(ratio: number) {
  const listeners = new Map<string, Set<() => void>>();
  const map = {
    ratio,
    getPixelRatio: () => map.ratio,
    setPixelRatio: (next: number) => {
      map.ratio = next;
      map.fire('move'); // as MapLibre's resize() does
    },
    on: (event: string, fn: () => void) =>
      listeners.set(event, (listeners.get(event) ?? new Set()).add(fn)),
    off: (event: string, fn: () => void) => listeners.get(event)?.delete(fn),
    fire: (event: string) => [...(listeners.get(event) ?? [])].forEach(fn => fn()),
  };
  return map;
}

describe('adaptResolution', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const pan = (map: ReturnType<typeof createMap>, ms: number, frames = 120) => {
    for (let i = 0; i < frames; i++) {
      map.fire('move');
      map.fire('render');
      jest.advanceTimersByTime(ms);
    }
  };

  it('draws fewer pixels while a slow map moves, and all of them at rest', () => {
    const map = createMap(2);
    adaptResolution(map);
    pan(map, 50);
    expect(map.ratio).toBe(1);
    jest.advanceTimersByTime(1500);
    expect(map.ratio).toBe(2);
  });

  it('leaves a fast map alone', () => {
    const map = createMap(1);
    adaptResolution(map);
    pan(map, 16);
    expect(map.ratio).toBe(1);
  });

  it('restores the resolution when stopped', () => {
    const map = createMap(1);
    const stop = adaptResolution(map);
    pan(map, 50);
    expect(map.ratio).toBe(0.75);
    stop();
    expect(map.ratio).toBe(1);
  });
});
