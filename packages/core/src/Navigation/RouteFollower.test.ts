import { RouteFollower, navigationZoom, NAVIGATION_VIEW_DEFAULTS, turn } from './RouteFollower';
import { maneuverIcon, maneuverStreet } from './maneuver';

// 500 m east, then 500 m north, at the latitude of Addis Ababa.
const lng = (m: number) => 38.76 + m / (111320 * Math.cos((9 * Math.PI) / 180));
const lat = (m: number) => 9 + m / 111320;
const route: [number, number][] = [
  [lng(0), lat(0)],
  [lng(500), lat(0)],
  [lng(500), lat(500)],
];
const left = { type: 15, instruction: 'Turn left onto Bole Road.', coord: route[1] };
const follower = () => new RouteFollower(route, [left]);

describe('RouteFollower', () => {
  it('snaps a noisy position to the route and glides between two fixes', () => {
    const f = follower();
    expect(f.pose(0)).toBeNull();
    f.update({ lng: lng(100), lat: lat(6) }, 0);
    f.update({ lng: lng(120), lat: lat(-5) }, 1000);
    expect(f.pose(1000)!.along).toBeCloseTo(100, 0);
    expect(f.pose(1550)!.along).toBeCloseTo(110, 0);
    expect(f.pose(5000)!.along).toBeCloseTo(120, 0);
    expect(f.pose(5000)!.lngLat[1]).toBeCloseTo(lat(0), 6);
    expect(f.pose(5000)!.speed).toBeCloseTo(20, 0);
    expect(f.pose(5000)!.bearing).toBeCloseTo(90, 0);
  });

  it('shows the real position when the vehicle has left the route', () => {
    const f = follower();
    f.update({ lng: lng(100), lat: lat(0) }, 0);
    f.update({ lng: lng(100), lat: lat(-200), heading: 180 }, 1000);
    const pose = f.pose(9000)!;
    expect(pose.onRoute).toBe(false);
    expect(pose.lngLat[1]).toBeCloseTo(lat(-200), 6);
    expect(pose.bearing).toBeCloseTo(180, 0);
  });

  it('knows the next maneuver and when it has passed', () => {
    const f = follower();
    expect(f.nextManeuver(100)).toMatchObject({ instruction: left });
    expect(f.nextManeuver(100)!.distance).toBeCloseTo(400, 0);
    expect(f.nextManeuver(510)).toBeNull();
  });

  it('cuts out a stretch of the route', () => {
    expect(follower().slice(250, 600)).toHaveLength(3);
    expect(follower().slice(-50, 100)[0]).toEqual(route[0]);
    expect(follower().slice(900, 800)).toEqual([]);
  });

  it('knows the step being driven', () => {
    const start = { type: 1, coord: route[0] };
    const f = new RouteFollower(route, [start, left]);
    expect(f.stepIndexAt(100)).toBe(0);
    expect(f.stepIndexAt(501)).toBe(1);
    expect(new RouteFollower(route, [{ type: 1 }]).stepIndexAt(100)).toBeUndefined();
  });

  it('turns the short way round', () => {
    expect(turn(350, 10)).toBe(20);
    expect(turn(10, 350)).toBe(-20);
  });
});

it('zooms out at speed and in before a turn', () => {
  const zoom = (speed: number, distance: number) =>
    navigationZoom(NAVIGATION_VIEW_DEFAULTS, speed, distance);
  expect(zoom(28, 2000)).toBeLessThan(zoom(8, 2000));
  expect(zoom(8, 40)).toBeGreaterThan(zoom(8, 2000));
});

it('reads the direction and street of a maneuver', () => {
  expect(maneuverIcon(left)).toBe('left');
  expect(maneuverIcon({ instruction: 'Keep right at the fork' })).toBe('slight-right');
  expect(maneuverStreet(left)).toBe('Bole Road');
  expect(maneuverStreet({ instruction: 'Turn left.' })).toBe('');
});
