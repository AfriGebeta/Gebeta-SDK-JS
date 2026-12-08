import { LocalFrame } from './frame';
import { findTurns, straightArrows } from './LaneArrowsLayer';
import { clipLine } from './polyline';
import type { Point } from './polyline';
import { createTreeMesh } from './treeMesh';

describe('LocalFrame', () => {
  it('measures meters east and south, and converts back', () => {
    const frame = new LocalFrame([38.76, 9.01]);
    expect(frame.x(38.77)).toBeCloseTo(1099.5, 0);
    expect(frame.y(9.0)).toBeGreaterThan(1100);
    const [lng, lat] = frame.toLngLat(frame.x(38.7712), frame.y(9.0234));
    expect(lng).toBeCloseTo(38.7712, 8);
    expect(lat).toBeCloseTo(9.0234, 8);
  });
});

describe('clipLine', () => {
  it('splits a line that leaves the box and comes back', () => {
    const line: Point[] = [
      [5, 5],
      [15, 5],
      [15, 8],
      [5, 8],
    ];
    expect(clipLine(line, [0, 0, 10, 10])).toEqual([
      [
        [5, 5],
        [10, 5],
      ],
      [
        [10, 8],
        [5, 8],
      ],
    ]);
    expect(clipLine(line, [20, 20, 30, 30])).toEqual([]);
  });
});

describe('findTurns', () => {
  it('paints a right arrow where a road branches right, and none into a no-entry road', () => {
    const road = (line: Point[], oneway = 0) => ({
      line,
      roadClass: 'primary',
      oneway,
      ramp: false,
    });
    // Heading north (-y) to a junction at the origin; one road goes on, one turns east.
    const arriving = road(
      [
        [0, 50],
        [0, 0],
      ],
      1
    );
    const ahead = road(
      [
        [0, 0],
        [0, -50],
      ],
      1
    );
    const east: Point[] = [
      [0, 0],
      [50, 0],
    ];
    expect(findTurns([arriving, ahead, road(east)]).map(turn => turn.image)).toEqual([
      'gebeta-lane-turn-right',
    ]);
    // The one-way road from the east gets its own arrow; the arriving one must not point into it.
    const turns = findTurns([arriving, ahead, road(east, -1)]);
    expect(turns.filter(turn => turn.d[1] < -0.9)).toEqual([]);
  });
});

describe('createTreeMesh', () => {
  it('keeps the far tree cheap', () => {
    expect(createTreeMesh(0).indices.length / 3).toBe(20);
    expect(createTreeMesh(1).indices.length / 3).toBe(88);
  });
});

describe('straightArrows', () => {
  it('spreads arrows along a road and points them the way traffic goes', () => {
    const road = (oneway: number, length: number) => ({
      properties: { class: 'primary', oneway },
      geometry: {
        type: 'LineString',
        coordinates: [
          [38.76, 9],
          [38.76, 9 + length / 110_600],
        ],
      },
    });
    const bearings = (oneway: number, length: number) =>
      (
        straightArrows([road(oneway, length)], 120) as Array<{ properties: { bearing: number } }>
      ).map(({ properties }) => Math.round(Math.abs(properties.bearing)));
    expect(bearings(1, 360)).toEqual([0, 0, 0]); // north
    expect(bearings(-1, 100)).toEqual([180]);
    expect(bearings(1, 30)).toEqual([]);
  });
});
