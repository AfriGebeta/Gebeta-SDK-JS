import { LocalFrame, hexToRgb } from './frame';
import {
  CARS,
  RAIL_VERTEX_BYTES,
  TRAIN_LENGTH,
  buildCarMesh,
  buildRailMesh,
  createRailMesh,
  railColors,
  readRailway,
} from './railMesh';
import type { RailwayData } from './railMesh';
import { RouteLine, distanceAt, placeCars, planTrip } from './railSchedule';

const options = { cruise: 10, acceleration: 1, dwell: 20, layover: 60 };

describe('planTrip', () => {
  it('speeds up, cruises and brakes between stops', () => {
    // 1000 m: 10 s to reach 10 m/s (50 m), 900 m at 10 m/s, 10 s braking.
    const trip = planTrip(1000, [], options);
    expect(trip.legs).toHaveLength(1);
    expect(trip.legs[0].duration).toBeCloseTo(110);
    expect(trip.cycle).toBeCloseTo(20 + 110 + 60);
  });

  it('never reaches cruising speed between close stops', () => {
    const trip = planTrip(100, [], options);
    expect(trip.legs[0].peak).toBeCloseTo(10); // sqrt(100 * 1)
    expect(trip.legs[0].duration).toBeCloseTo(20);
  });

  it('ignores stops at the ends and sorts the others', () => {
    const trip = planTrip(1000, [700, 0, 300, 1000], options);
    expect(trip.legs.map(leg => leg.from)).toEqual([0, 300, 700]);
  });
});

describe('distanceAt', () => {
  const trip = planTrip(1000, [500], options);

  it('waits at the first stop, then moves smoothly to the end', () => {
    expect(distanceAt(trip, 0)).toBe(0);
    expect(distanceAt(trip, 19)).toBe(0);
    let last = 0;
    for (let t = 20; t < trip.cycle; t += 0.5) {
      const s = distanceAt(trip, t);
      expect(s).toBeGreaterThanOrEqual(last - 1e-9);
      // never faster than cruise
      expect(s - last).toBeLessThanOrEqual(10 * 0.5 + 1e-6);
      last = s;
    }
    expect(last).toBeCloseTo(1000);
  });

  it('stands at the middle stop for the dwell time', () => {
    const arrive = trip.legs[0].start + trip.legs[0].duration;
    expect(distanceAt(trip, arrive + 1)).toBeCloseTo(500);
    expect(distanceAt(trip, arrive + 19)).toBeCloseTo(500);
  });

  it('repeats every cycle', () => {
    expect(distanceAt(trip, 77 + trip.cycle)).toBeCloseTo(distanceAt(trip, 77));
    expect(distanceAt(trip, 77 - trip.cycle)).toBeCloseTo(distanceAt(trip, 77));
  });
});

describe('placeCars', () => {
  it('lines the cars up behind the front, on a ramp tilted upwards', () => {
    const line = new RouteLine([
      [0, 0, 0],
      [100, 0, 10],
    ]);
    const cars = placeCars(line, 60, [CARS.cab, CARS.middle, CARS.cab], CARS.gap);
    expect(cars).toHaveLength(3);
    expect(cars[0].x).toBeCloseTo(60 - CARS.cab / 2);
    expect(cars[2].x).toBeCloseTo(60 - TRAIN_LENGTH + CARS.cab / 2);
    expect(cars[0].dx).toBeCloseTo(1);
    expect(cars[0].pitch).toBeCloseTo(Math.atan(0.1));
  });
});

describe('rail mesh', () => {
  const frame = new LocalFrame([38.76, 9.01]);
  // Two tracks 4 m apart: 300 m on a viaduct 9 m up, then down a ramp to the street.
  const metre = 1 / 110574;
  const track = (
    south: number,
    line: string,
    level: string,
    from: number,
    to: number,
    z0: number,
    z1: number
  ) => ({
    properties: { kind: 'track', line, level },
    geometry: {
      type: 'LineString',
      coordinates: [
        [38.76 + from * metre, 9.01 - south * metre, z0],
        [38.76 + to * metre, 9.01 - south * metre, z1],
      ],
    },
  });
  const data: RailwayData = {
    features: [
      track(0, 'green', 'elevated', 0, 300, 9, 9),
      track(4, 'green', 'elevated', 0, 300, 9, 9),
      track(0, 'green', 'ground', 300, 500, 9, 0),
      track(4, 'green', 'ground', 300, 500, 9, 0),
      track(0, 'green', 'tunnel', -200, 0, -7, -7),
    ],
  };

  it('reads tracks in local metres with their heights', () => {
    const railway = readRailway(data, frame);
    expect(railway.tracks).toHaveLength(5);
    expect(railway.tracks[0].points[0][2]).toBe(9);
  });

  it('builds structures for the viaduct and nothing for the tunnel', () => {
    const railway = readRailway(data, frame);
    const mesh = createRailMesh(railway);
    const count = mesh.vertices.byteLength / RAIL_VERTEX_BYTES;
    expect(count).toBeGreaterThan(500);
    expect(mesh.triangles.length % 3).toBe(0);
    expect(Math.max(...mesh.triangles)).toBeLessThan(count);
    const z = new Float32Array(mesh.vertices);
    const heights: number[] = [];
    for (let i = 0; i < count; i++) heights.push(z[(i * RAIL_VERTEX_BYTES) / 4 + 2]);
    // columns stand on the ground, the parapet is above the deck
    expect(Math.min(...heights)).toBeLessThanOrEqual(0);
    expect(Math.max(...heights)).toBeGreaterThan(9 + 5);
    // the tunnel at -7 m is not drawn, only its mouth reaches down to the street
    expect(heights.some(h => h < -1)).toBe(false);
    expect(mesh.lines.length).toBeGreaterThan(0);
  });

  it('builds one column per pair of tracks, not one each', () => {
    const one = createRailMesh(readRailway({ features: [data.features[0]] }, frame));
    const pair = createRailMesh(readRailway({ features: data.features.slice(0, 2) }, frame));
    // A pair has twice the decks; the columns are shared.
    expect(pair.vertices.byteLength).toBeLessThan(one.vertices.byteLength * 2);
  });

  it('builds cars', () => {
    const colors = railColors('modern');
    for (const cab of [true, false]) {
      const car = buildCarMesh(cab, colors);
      expect(car.triangles.length).toBeGreaterThan(0);
      expect(Math.max(...car.triangles)).toBeLessThan(car.vertices.byteLength / RAIL_VERTEX_BYTES);
    }
  });

  it('groups everything by area, so each can be shown when its tiles load', () => {
    const railway = readRailway(data, frame);
    const green = hexToRgb('#1f9d55');
    const work = buildRailMesh(railway, railColors('modern'), { green }, x =>
      x < 150 ? 'west' : 'east'
    );
    let step = work.next();
    while (!step.done) step = work.next();
    const mesh = step.value;
    expect(mesh.areas.map(area => area.key).sort()).toEqual(['east', 'west']);
    const triangles = mesh.areas.reduce((sum, area) => sum + area.triangles[1], 0);
    const lines = mesh.areas.reduce((sum, area) => sum + area.lines[1], 0);
    expect(triangles).toBe(mesh.triangles.length);
    expect(lines).toBe(mesh.lines.length);
    for (const area of mesh.areas) expect(area.triangles[1] % 3).toBe(0);
  });

  it('leaves out masts and wire under a road bridge', () => {
    const street: RailwayData = {
      features: [
        track(0, 'green', 'ground', 0, 600, 0, 0),
        track(4, 'green', 'ground', 0, 600, 0, 0),
      ],
    };
    const road = {
      properties: { kind: 'overpass' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [38.76 + 312 * metre, 9.01 + 30 * metre],
          [38.76 + 312 * metre, 9.01 - 30 * metre],
        ],
      },
    };
    // On a mast: they stand every 48 m from 24 m
    const bridgeX = frame.x(38.76 + 312 * metre);
    // Vertices higher than the bed within reach of the road: masts and wire
    const raised = (data: RailwayData) => {
      const mesh = createRailMesh(readRailway(data, frame));
      const v = new Float32Array(mesh.vertices);
      let n = 0;
      for (let i = 0; i < mesh.vertices.byteLength / RAIL_VERTEX_BYTES; i++) {
        const [x, , z] = [v[(i * RAIL_VERTEX_BYTES) / 4], 0, v[(i * RAIL_VERTEX_BYTES) / 4 + 2]];
        if (z > 3 && Math.abs(x - bridgeX) < 10) n++;
      }
      return n;
    };
    expect(raised(street)).toBeGreaterThan(0);
    expect(raised({ features: [...street.features!, road] })).toBe(0);
  });
});
