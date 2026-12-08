import type { API } from '@gebeta/api';

type LngLat = [number, number];
type RouteInstruction = API.Routing.Types.RouteInstruction;
type LocationData = API.Platform.Types.LocationData;
type ViewOptions = API.Navigation.Types.ViewOptions;

const METERS_PER_DEGREE = 111_320;
/** Further from the route than this, show the real position instead of the one on the route. */
const SNAP_METERS = 30;
/** How far ahead the road direction is read: long enough to smooth out kinks in the geometry. */
const LOOK_AHEAD = 22;

export interface RoutePose {
  lngLat: LngLat;
  /** Direction of travel in degrees from north */
  bearing: number;
  /** Meters driven along the route */
  along: number;
  /** Meters per second */
  speed: number;
  onRoute: boolean;
}

export interface NextManeuver {
  instruction: RouteInstruction;
  /** Meters from the vehicle */
  distance: number;
  /** Meters from the start of the route */
  along: number;
}

/**
 * Puts a vehicle on its route and moves it smoothly: GPS gives a position about once a second, a
 * screen wants one sixty times a second. Knows nothing about maps or timers, so web and native
 * share it.
 */
export class RouteFollower {
  /** Length of the route in meters */
  readonly length: number;
  private readonly points: LngLat[];
  private readonly distances: number[] = [0];
  private readonly scaleX: number;
  private readonly maneuvers: Array<{ instruction: RouteInstruction; along: number }>;
  private readonly locatedAll: boolean;
  private from: RoutePose | null = null;
  private to: RoutePose | null = null;
  private fixTime = 0;
  private duration = 1000;

  constructor(
    private readonly coordinates: LngLat[],
    instructions: RouteInstruction[] = []
  ) {
    this.scaleX = METERS_PER_DEGREE * Math.cos(((coordinates[0]?.[1] ?? 0) * Math.PI) / 180);
    this.points = coordinates.map(c => this.toMeters(c));
    for (let i = 1; i < this.points.length; i++) {
      this.distances.push(this.distances[i - 1] + distance(this.points[i - 1], this.points[i]));
    }
    this.length = this.distances[this.distances.length - 1];
    let last = 0;
    this.maneuvers = instructions.flatMap(instruction => {
      if (!instruction.coord) return [];
      // In route order, so a road driven twice doesn't mix up its turns.
      last = this.project(instruction.coord, last, Infinity).along;
      return [{ instruction, along: last }];
    });
    this.locatedAll = this.maneuvers.length > 0 && this.maneuvers.length === instructions.length;
  }

  /** The step being driven at `along` meters, or `undefined` when steps have no coordinates. */
  stepIndexAt(along: number): number | undefined {
    if (!this.locatedAll) return undefined;
    let index = 0;
    while (index + 1 < this.maneuvers.length && this.maneuvers[index + 1].along <= along + 3)
      index++;
    return index;
  }

  /** The instruction of the step being driven. */
  currentStep(along: number): RouteInstruction | undefined {
    const index = this.stepIndexAt(along);
    return index === undefined ? undefined : this.maneuvers[index].instruction;
  }

  /** A new GPS position at time `now` (milliseconds). */
  update(location: LocationData, now: number): void {
    const before = this.pose(now);
    const here: LngLat = [location.lng, location.lat];
    let hit = this.project(here, (this.to?.along ?? 0) - 60, 600);
    if (hit.offset > SNAP_METERS) hit = this.project(here, 0, Infinity);
    const onRoute = hit.offset <= SNAP_METERS;

    const elapsed = this.to ? now - this.fixTime : 1000;
    const moved = this.to ? Math.max(0, hit.along - this.to.along) : 0;
    const speed = location.speed ?? (elapsed > 0 ? (moved / elapsed) * 1000 : 0);
    const bearing = onRoute
      ? this.bearingAt(hit.along)
      : (location.heading ?? before?.bearing ?? this.bearingAt(hit.along));
    this.to = {
      lngLat: onRoute ? this.pointAt(hit.along) : here,
      bearing,
      along: hit.along,
      speed,
      onRoute,
    };
    this.from = before ?? this.to;
    this.fixTime = now;
    // Arrive a little after the next fix is due: waiting at a standstill looks like stutter.
    this.duration = Math.min(1600, Math.max(80, elapsed * 1.1));
  }

  /** Where to draw the vehicle at time `now`, or `null` before the first position. */
  pose(now: number): RoutePose | null {
    const { from, to } = this;
    if (!from || !to) return null;
    const t = Math.min(1, Math.max(0, (now - this.fixTime) / this.duration));
    if (from.onRoute && to.onRoute) {
      const along = from.along + (to.along - from.along) * t;
      return { ...to, along, lngLat: this.pointAt(along), bearing: this.bearingAt(along) };
    }
    return {
      ...to,
      along: from.along + (to.along - from.along) * t,
      lngLat: [
        from.lngLat[0] + (to.lngLat[0] - from.lngLat[0]) * t,
        from.lngLat[1] + (to.lngLat[1] - from.lngLat[1]) * t,
      ],
      bearing: from.bearing + turn(from.bearing, to.bearing) * t,
    };
  }

  /** The last known position, where the vehicle is moving to. */
  get target(): RoutePose | null {
    return this.to;
  }

  /** Has the vehicle reached its last known position? */
  isSettled(now: number): boolean {
    return now - this.fixTime >= this.duration;
  }

  /** The first maneuver after `along` meters. */
  nextManeuver(along: number): NextManeuver | null {
    const next = this.maneuvers.find(maneuver => maneuver.along > along + 3);
    return next ? { ...next, distance: next.along - along } : null;
  }

  pointAt(along: number): LngLat {
    const i = this.segmentAt(along);
    const [a, b] = [this.coordinates[i], this.coordinates[i + 1] ?? this.coordinates[i]];
    const length = (this.distances[i + 1] ?? 0) - this.distances[i];
    const t = length > 0 ? Math.min(1, Math.max(0, (along - this.distances[i]) / length)) : 0;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  bearingAt(along: number): number {
    const end = Math.min(this.length, along + LOOK_AHEAD);
    const a = this.toMeters(this.pointAt(Math.max(0, Math.min(along, end - 2))));
    const b = this.toMeters(this.pointAt(end));
    return ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
  }

  /** The stretch of route between two distances. */
  slice(from: number, to: number): LngLat[] {
    const [a, b] = [Math.max(0, from), Math.min(this.length, to)];
    if (b <= a) return [];
    const inside = this.coordinates.filter(
      (_, i) => this.distances[i] > a && this.distances[i] < b
    );
    return [this.pointAt(a), ...inside, this.pointAt(b)];
  }

  /** `meters` from a position, `bearing` degrees from north. */
  offset([lng, lat]: LngLat, bearing: number, meters: number): LngLat {
    const angle = (bearing * Math.PI) / 180;
    return [
      lng + (Math.sin(angle) * meters) / this.scaleX,
      lat + (Math.cos(angle) * meters) / METERS_PER_DEGREE,
    ];
  }

  private segmentAt(along: number): number {
    let [low, high] = [0, Math.max(0, this.distances.length - 2)];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.distances[middle] <= along) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  /** The nearest point on the stretch of route starting at `start`, `reach` meters long. */
  private project(at: LngLat, start: number, reach: number): { along: number; offset: number } {
    const p = this.toMeters(at);
    const best = { along: Math.max(0, start), offset: Infinity };
    for (let i = this.segmentAt(Math.max(0, start)); i < this.points.length - 1; i++) {
      if (this.distances[i] > start + reach) break;
      const [a, b] = [this.points[i], this.points[i + 1]];
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const length2 = dx * dx + dy * dy;
      const t = length2
        ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2))
        : 0;
      const offset = distance(p, [a[0] + dx * t, a[1] + dy * t]);
      const along = this.distances[i] + Math.sqrt(length2) * t;
      if (offset < best.offset && along >= start) Object.assign(best, { along, offset });
    }
    return best;
  }

  private toMeters([lng, lat]: LngLat): LngLat {
    return [lng * this.scaleX, lat * METERS_PER_DEGREE];
  }
}

const distance = (a: LngLat, b: LngLat): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** The shortest turn from one bearing to another, -180 to 180. */
export const turn = (from: number, to: number): number => ((((to - from) % 360) + 540) % 360) - 180;

export const NAVIGATION_VIEW_DEFAULTS: Required<ViewOptions> = {
  pitch: 66,
  zoom: 18.7,
  dynamicZoom: true,
  vehiclePosition: 0.72,
  color: '#0a7cff',
  outlineColor: '#0a50c8',
  passedColor: '#0d4ea3',
  routeWidth: 1,
  turnFlag: true,
  pointsOfInterest: false,
};

/** Closer before a turn, further out when driving fast. */
export function navigationZoom(
  options: Required<ViewOptions>,
  speed: number,
  distanceToTurn: number
): number {
  if (!options.dynamicZoom) return options.zoom;
  const fast = Math.min(1, Math.max(0, (speed - 10) / 18));
  const turning = Math.min(1, Math.max(0, (160 - distanceToTurn) / 100));
  return options.zoom - 0.9 * fast * (1 - turning) + 0.35 * turning;
}

/** Route line width in pixels by zoom: about as wide as the road. */
export function navigationRouteWidth(scale: number, extra = 0): unknown[] {
  const stops = [12, 4, 15, 8, 16, 11, 17, 15, 18, 22, 20, 60];
  return [
    'interpolate',
    ['exponential', 1.4],
    ['zoom'],
    ...stops.map((value, i) => (i % 2 ? value * scale + extra : value)),
  ];
}

/** Where to insert: above everything painted on the ground, and above the 3D but below labels. */
export function navigationAnchors(all: Array<{ id: string; type: string }>): {
  ground?: string;
  labels?: string;
} {
  const layers = all.filter(({ id }) => !id.startsWith('gebeta-navigation-'));
  const is3D = ({ type }: { type: string }) => type === 'fill-extrusion' || type === 'custom';
  const first3D = layers.findIndex(is3D);
  const flat = first3D === -1 ? layers : layers.slice(0, first3D);
  const lastPainted = flat.reduce(
    (last, { id, type }, i) => (type === 'line' || /^gebeta-lane-/.test(id) ? i : last),
    -1
  );
  const from = Math.max(first3D, lastPainted + 1);
  return {
    ground: layers[lastPainted + 1]?.id,
    labels: layers.slice(from).find(({ type }) => type === 'symbol')?.id,
  };
}

/** A white arrow painted through a turn: a line and the triangle at its end. */
export function maneuverArrow(follower: RouteFollower, along: number): GeoJSON.FeatureCollection {
  const end = Math.min(along + 26, follower.length);
  const tip = follower.pointAt(end);
  const bearing = follower.bearingAt(end - 6);
  const point = (angle: number, meters: number) => follower.offset(tip, bearing + angle, meters);
  const [head, left, right] = [point(0, 8), point(-90, 5), point(90, 5)];
  const feature = (geometry: GeoJSON.Geometry): GeoJSON.Feature => ({
    type: 'Feature',
    properties: {},
    geometry,
  });
  return {
    type: 'FeatureCollection',
    features: [
      feature({ type: 'LineString', coordinates: follower.slice(along - 24, end) }),
      feature({ type: 'Polygon', coordinates: [[head, left, right, head]] }),
    ],
  };
}
