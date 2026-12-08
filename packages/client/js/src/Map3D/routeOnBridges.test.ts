import type { Bridge } from './bridgeNetwork';
import type { Point } from './polyline';
import { heightOnBridge, routeOnBridges } from './routeOnBridges';

// 100 m along x, 6 m high in the middle
const rows = Array.from({ length: 41 }, (_, i) => ({
  p: [100 + i * 2.5, 0] as Point,
  d: [1, 0] as Point,
  h: 6 * Math.sin((Math.PI * i) / 40),
}));
const bridge: Bridge = {
  roadClass: 'primary',
  oneway: false,
  level: false,
  rows,
  step: 2.5,
  piers: [],
};
const along: Point[] = [
  [0, 1],
  [300, 1],
];

describe('routeOnBridges', () => {
  it('lifts the route onto the deck, and only there', () => {
    const spans = routeOnBridges([bridge], along);
    expect(spans).toHaveLength(1);
    expect(spans[0].from).toBeGreaterThan(90);
    expect(spans[0].to).toBeLessThan(210);
    expect(heightOnBridge(spans, 50)).toBe(0);
    expect(heightOnBridge(spans, 150)).toBeCloseTo(6, 0);
    expect(heightOnBridge(spans, 250)).toBe(0);
  });

  it('follows the direction of travel', () => {
    const [span] = routeOnBridges([bridge], [...along].reverse());
    expect(span.rows[0].p[0]).toBeGreaterThan(span.rows[span.rows.length - 1].p[0]);
    expect(span.rows[0].d[0]).toBe(-1);
  });

  it('stays on the ground when it crosses below a bridge', () => {
    const under: Point[] = [
      [150, -100],
      [150, 100],
    ];
    expect(routeOnBridges([bridge], under)).toEqual([]);
  });

  it('has nothing to do without bridges', () => {
    expect(routeOnBridges([], along)).toEqual([]);
  });
});
