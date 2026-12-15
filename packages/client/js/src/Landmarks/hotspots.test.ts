import { withoutOverlaps } from './hotspots';
import { toScreen } from './picture';

const size = () => ({ width: 100, height: 100 });
const ids = (anchors: Array<{ id: string }>) => anchors.map(({ id }) => id);

describe('withoutOverlaps', () => {
  it('keeps the nearest of two hotspots that cover each other', () => {
    const far = { id: 'far', x: 200, y: 200, depth: 9 };
    const near = { id: 'near', x: 240, y: 220, depth: 2 };
    expect(ids(withoutOverlaps([far, near], size))).toEqual(['near']);
  });

  it('keeps hotspots side by side', () => {
    const a = { id: 'a', x: 200, y: 200, depth: 1 };
    const b = { id: 'b', x: 320, y: 200, depth: 2 };
    expect(ids(withoutOverlaps([a, b], size))).toEqual(['a', 'b']);
  });
});

describe('toScreen', () => {
  it('turns the picture over and keeps the color of half-transparent edges', () => {
    const white = [255, 255, 255, 255];
    const edge = [128, 128, 128, 128];
    const empty = [0, 0, 0, 0];
    const out = toScreen(new Uint8Array([...white, ...empty, ...edge, ...empty]), 2);
    expect([...out]).toEqual([255, 255, 255, 128, ...empty, ...white, ...empty]);
  });
});
