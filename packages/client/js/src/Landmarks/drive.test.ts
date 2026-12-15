import { distanceAt, haversine, makeDrive, pointAt, poseAt } from './drive';
import type { LngLat } from './drive';

// plain meters for the shapes below
const flat = (a: LngLat, b: LngLat) => Math.hypot(b[0] - a[0], b[1] - a[1]);

describe('drive', () => {
  // 100 m north, then 100 m east
  const corner = makeDrive(
    [
      [0, 0],
      [0, -100],
      [100, -100],
    ],
    10,
    0,
    6,
    flat
  )!;

  it('measures the path and skips repeated points', () => {
    const drive = makeDrive(
      [
        [0, 0],
        [0, 0],
        [3, 4],
      ],
      1,
      0,
      2,
      flat
    )!;
    expect(drive.length).toBeCloseTo(5);
    expect(drive.points).toHaveLength(2);
  });

  it('refuses a path without length or speed', () => {
    expect(makeDrive([[1, 1]], 5, 0, 6, flat)).toBeNull();
    expect(makeDrive([[0, 0], [0, 10]], 0, 0, 6, flat)).toBeNull(); // prettier-ignore
  });

  it('finds points along the path and clamps at its ends', () => {
    expect(pointAt(corner, 50)).toEqual([0, -50]);
    expect(pointAt(corner, 150)).toEqual([50, -100]);
    expect(pointAt(corner, -5)).toEqual([0, 0]);
    expect(pointAt(corner, 999)).toEqual([100, -100]);
  });

  it('drives with the clock, facing the way it goes', () => {
    const north = poseAt(corner, 2); // 3 m (half its wheelbase) + 20 m along
    expect(north.x).toBeCloseTo(0);
    expect(north.z).toBeCloseTo(-23);
    expect(north.rotation).toBeCloseTo(0); // north: no turn
    const east = poseAt(corner, 15); // 153 m along
    expect(east.x).toBeCloseTo(53);
    expect(east.z).toBeCloseTo(-100);
    expect(east.rotation).toBeCloseTo(-Math.PI / 2); // bearing 90°
  });

  it('turns half way at the corner, its axles on both legs', () => {
    const pose = poseAt(corner, 9.7); // 100 m along: rear axle 3 m before the corner, front 3 m after
    expect(pose.rotation).toBeCloseTo(-Math.PI / 4);
    expect(pose.x).toBeCloseTo(1.5);
    expect(pose.z).toBeCloseTo(-98.5);
  });

  it('starts over at the beginning, spread by start', () => {
    const lap = (200 - 6) / 10;
    expect(poseAt(corner, lap + 2).z).toBeCloseTo(poseAt(corner, 2).z);
    const ahead = makeDrive(
      [
        [0, 0],
        [0, -100],
        [100, -100],
      ],
      10,
      20,
      6,
      flat
    )!;
    expect(poseAt(ahead, 0).z).toBeCloseTo(-23);
  });

  it('measures routes on the earth, whatever frame the map draws in', () => {
    // 0.001° of latitude is 111.2 m anywhere; of longitude, 111.2 m × cos(latitude)
    expect(haversine([38.76, 9], [38.76, 9.001])).toBeCloseTo(111.195, 2);
    expect(haversine([38.76, 9], [38.761, 9])).toBeCloseTo(109.826, 2);
    const route = makeDrive(
      [
        [38.76, 9],
        [38.76, 9.01],
      ],
      8,
      0,
      6
    )!;
    expect(route.length).toBeCloseTo(1111.95, 1);
    // the same on every map: where it is after a long time depends only on the route
    expect(distanceAt(route, 1.8e9)).toBeCloseTo(3 + ((8 * 1.8e9) % (route.length - 6)), 3);
  });
});
