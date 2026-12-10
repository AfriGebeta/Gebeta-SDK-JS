import { buildBridges, stitch } from './bridgeNetwork';
import type { RoadPiece } from './bridgeNetwork';
import { BRIDGE_VERTEX_BYTES, createBridgeMesh } from './bridgeMesh';
import type { Box, Point } from './polyline';

const road = (line: Point[], roadClass = 'primary'): RoadPiece => ({
  line,
  roadClass,
  oneway: false,
});
const tile: Box = [-1000, -1000, 1000, 1000];
// A 200 m bridge along x, with roads at both ends.
const bridge = road([
  [0, 0],
  [200, 0],
]);
const approaches = [
  road([
    [-100, 0],
    [0, 0],
  ]),
  road([
    [200, 0],
    [300, 0],
  ]),
];
const under: Point[] = [
  [100, -50],
  [100, 50],
];
const heights = (bridges: ReturnType<typeof buildBridges>, i = 0) =>
  bridges[i].rows.map(row => row.h);

describe('buildBridges', () => {
  it('ramps from the ground at both ends up to full height over a road', () => {
    const h = heights(buildBridges([bridge], approaches, [under], [tile]));
    expect(h[0]).toBe(0);
    expect(h[h.length - 1]).toBe(0);
    expect(Math.max(...h)).toBe(6);
    expect(h[Math.floor(h.length / 2)]).toBe(6);
  });

  it('stays at street level when it passes over no road or railway', () => {
    const [result] = buildBridges([bridge], approaches, [], [tile]);
    expect(result.level).toBe(true);
    expect(Math.max(...result.rows.map(row => row.h))).toBeLessThan(1);
  });

  it('keeps a street-level bridge as wide as its road, without parapets', () => {
    const [result] = buildBridges([bridge], approaches, [], [tile]);
    expect(result.rows.every(row => row.toGround === 0)).toBe(true);
  });

  it('keeps short bridges level and gives both carriageways the same height', () => {
    const short = road([
      [70, 0],
      [130, 0],
    ]);
    expect(buildBridges([short], [], [under], [tile])[0].level).toBe(true);
    const twin = road(bridge.line.map(([x, y]): Point => [x, y + 12]));
    const under2: Point[] = [
      [100, -50],
      [100, 5],
    ];
    const pair = buildBridges([bridge, twin], approaches, [under2], [tile]);
    expect(pair.map(({ level }) => level)).toEqual([false, false]);
  });

  it('rounds the crest of a bridge too short to level out, and keeps columns off the road', () => {
    const hump = road([
      [0, 0],
      [90, 0],
    ]);
    const crossing: Point[] = [
      [45, -50],
      [45, 50],
    ];
    const [result] = buildBridges([hump], [], [crossing], [tile]);
    const h = result.rows.map(row => row.h);
    const bends = h.slice(2).map((v, i) => Math.abs(v - 2 * h[i + 1] + h[i]));
    expect(Math.max(...h)).toBeGreaterThan(3);
    expect(Math.max(...bends)).toBeLessThan(0.12);
    for (const i of result.piers)
      expect(Math.abs(result.rows[i].p[0] - 45)).toBeGreaterThanOrEqual(6);
  });

  it('does not ramp down where the loaded tiles end', () => {
    const cut = road([
      [0, 0],
      [1000, 0],
    ]);
    const h = heights(buildBridges([cut], [approaches[0]], [under], [tile]));
    expect(h[0]).toBe(0);
    expect(h[h.length - 1]).toBe(6);
  });

  it('brings a slip ramp up to the deck it merges into', () => {
    const slip = road(
      [
        [40, 80],
        [80, 30],
        [100, 0],
      ],
      'tertiary'
    );
    const slipRoad = road(
      [
        [0, 130],
        [40, 80],
      ],
      'tertiary'
    );
    const result = buildBridges([bridge, slip], [...approaches, slipRoad], [under], [tile]);
    const h = heights(result, 1);
    expect(h[0]).toBe(0);
    expect(h[h.length - 1]).toBeCloseTo(6, 1);
  });
});

describe('stitch', () => {
  it('joins pieces of one class whatever their direction, and stops at junctions', () => {
    const a = road([
      [0, 0],
      [10, 0],
    ]);
    const b = road([
      [20, 0],
      [10, 0],
    ]);
    expect(stitch([a, b]).map(piece => piece.line)).toEqual([
      [
        [0, 0],
        [10, 0],
        [20, 0],
      ],
    ]);
    const branch = road([
      [10, 0],
      [10, 10],
    ]);
    expect(stitch([a, b, branch])).toHaveLength(3);
  });

  it('terminates on a closed ring', () => {
    const half = (sign: number) =>
      road([
        [0, 0],
        [50, 50 * sign],
        [100, 0],
      ]);
    expect(stitch([half(1), half(-1)])).toHaveLength(1);
  });
});

describe('createBridgeMesh', () => {
  it('produces finite vertices and indices in range', () => {
    const mesh = createBridgeMesh(buildBridges([bridge], approaches, [under], [tile]));
    const count = mesh.vertices.byteLength / BRIDGE_VERTEX_BYTES;
    const floats = new Float32Array(mesh.vertices);
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const at = (i * BRIDGE_VERTEX_BYTES) / 4;
      expect(Number.isFinite(floats[at] + floats[at + 1] + floats[at + 2])).toBe(true);
    }
    expect(Math.max(...mesh.indices)).toBe(count - 1);
  });
});
