/**
 * Where the trains of a light rail route are at a given time. Not live positions: every train runs
 * the same trip (speed up, cruise, brake, wait at each stop), spaced evenly along the route.
 */

export interface TripOptions {
  /** Top speed between stops, m/s */
  cruise: number;
  /** Acceleration and braking, m/s² */
  acceleration: number;
  /** Seconds at each stop */
  dwell: number;
  /** Seconds at the end of the line before the train counts as starting again */
  layover: number;
}

/** Addis Ababa LRT: stops about 800 m apart, an end-to-end trip of about 40 minutes. */
export const ADDIS_TRIP: TripOptions = { cruise: 12, acceleration: 1, dwell: 20, layover: 90 };

interface Leg {
  /** Metres along the route where the leg starts, and its length */
  from: number;
  length: number;
  /** Seconds into the trip when the train leaves, and how long it is on the way */
  start: number;
  duration: number;
  /** Highest speed reached on it (lower than cruise on short legs) */
  peak: number;
  /** Seconds speeding up (and as long braking) */
  ramp: number;
}

export interface Trip {
  legs: Leg[];
  /** Seconds from leaving the first stop to leaving the last one again */
  cycle: number;
  length: number;
  acceleration: number;
}

/**
 * The trip along a route of `length` metres stopping at `stops` (metres along it). The train
 * waits at both ends too.
 */
export function planTrip(length: number, stops: number[], options = ADDIS_TRIP): Trip {
  const { cruise, acceleration: a, dwell, layover } = options;
  const at = [...new Set([0, ...stops.filter(s => s > 1 && s < length - 1), length])].sort(
    (x, y) => x - y
  );
  const legs: Leg[] = [];
  let time = dwell;
  for (let i = 1; i < at.length; i++) {
    const length = at[i] - at[i - 1];
    // Speeding up to cruise and braking from it takes cruise²/a metres.
    const peak = Math.min(cruise, Math.sqrt(length * a));
    const ramp = peak / a;
    const duration = 2 * ramp + (length - peak * ramp) / peak;
    legs.push({ from: at[i - 1], length, start: time, duration, peak, ramp });
    time += duration + (i === at.length - 1 ? layover : dwell);
  }
  return { legs, cycle: time, length, acceleration: a };
}

/** Metres along the route at `t` seconds into the trip (any `t`: it repeats). */
export function distanceAt(trip: Trip, t: number): number {
  const { legs, cycle, acceleration: a } = trip;
  if (legs.length === 0) return 0;
  const time = ((t % cycle) + cycle) % cycle;
  if (time < legs[0].start) return 0;
  for (const leg of legs) {
    const into = time - leg.start;
    if (into < 0) return leg.from; // waiting at the stop the leg starts from
    if (into >= leg.duration) continue;
    const { from, length, peak, ramp, duration } = leg;
    if (into < ramp) return from + 0.5 * a * into * into;
    const braking = duration - into;
    if (braking < ramp) return from + length - 0.5 * a * braking * braking;
    return from + 0.5 * peak * ramp + peak * (into - ramp);
  }
  return trip.length;
}

/** How many trains run on a route, about one every `spacing` metres each way. */
export function trainCount(length: number, spacing = 2200): number {
  return Math.max(1, Math.round(length / spacing));
}

/** A route as a 3D line in local metres, quick to sample by distance. */
export class RouteLine {
  readonly length: number;
  private readonly cumulative: Float64Array;

  constructor(private readonly points: Array<[number, number, number]>) {
    this.cumulative = new Float64Array(points.length);
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      this.cumulative[i] = this.cumulative[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    this.length = this.cumulative[points.length - 1] ?? 0;
  }

  /** The point `s` metres along, clamped to the ends. */
  at(s: number): [number, number, number] {
    const { points, cumulative } = this;
    if (points.length === 1 || s <= 0) return points[0];
    if (s >= this.length) return points[points.length - 1];
    let [lo, hi] = [0, points.length - 1];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] <= s) lo = mid;
      else hi = mid;
    }
    const span = cumulative[hi] - cumulative[lo];
    const t = span > 0 ? (s - cumulative[lo]) / span : 0;
    const [a, b] = [points[lo], points[hi]];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
}

/** One car of a train, placed: centre, heading and slope. */
export interface PlacedCar {
  x: number;
  y: number;
  z: number;
  /** Unit vector of the way it faces, in local metres (y south) */
  dx: number;
  dy: number;
  /** Radians, positive when its front is higher */
  pitch: number;
}

/**
 * The cars of a train whose front is `head` metres along `line`: lengths from the front, with
 * `gap` metres between. Each car's ends sit on the line, so cars follow curves and ramps.
 */
export function placeCars(
  line: RouteLine,
  head: number,
  lengths: number[],
  gap: number
): PlacedCar[] {
  const cars: PlacedCar[] = [];
  let front = head;
  for (const length of lengths) {
    const [a, b] = [line.at(front - length), line.at(front)];
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    cars.push({
      x: (a[0] + b[0]) / 2,
      y: (a[1] + b[1]) / 2,
      z: (a[2] + b[2]) / 2,
      dx: (b[0] - a[0]) / run,
      dy: (b[1] - a[1]) / run,
      pitch: Math.atan2(b[2] - a[2], run),
    });
    front -= length + gap;
  }
  return cars;
}
