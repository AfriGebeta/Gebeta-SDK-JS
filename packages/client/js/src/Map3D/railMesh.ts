import type { API } from '@gebeta/api';
import { hexToRgb } from './frame';
import type { LocalFrame } from './frame';
import type { Work } from './slices';

type Rgb = [number, number, number];
type Vec3 = [number, number, number];

/**
 * Bytes per vertex: position as 3 floats; normal as 3 signed bytes and the surface kind as a byte;
 * RGBA as bytes; then 2 floats, metres across and along a track (for sleepers and rails).
 */
export const RAIL_VERTEX_BYTES = 28;

/** How the fragment shader paints a surface. */
export const KIND = {
  plain: 0,
  /** Ballast with sleepers and two rails, from the across/along coordinates */
  trackBed: 1,
  /** Glass: a little sky on the side towards the sun */
  glass: 2,
  /** Painted in the train's line color */
  stripe: 3,
} as const;

/** Track gauge 1435 mm: rails this far either side of the centre line. */
export const RAIL_OFFSET = 0.7175;
/** Height of the top of the bed and rails above the ground or deck the track is on. */
export const BED_TOP = 0.12;

const BED_HALF = 1.55;
/** Half the deck of one track; with a second track beside it the decks meet halfway. */
const DECK_HALF = 2.25;
const PARAPET = 1.0;
const PARAPET_WIDTH = 0.22;
const SLAB = 0.55;
const GIRDER_TOP = 0.85;
const GIRDER_DEPTH = 2.0;
const GIRDER_HALF = 0.95;
/** Below this the track runs on a filled ramp between walls instead of on columns. */
const SOLID = 3.2;
const PIER_SPACING = 32;
const MAST_SPACING = 48;
/** Contact wire above the rails */
export const WIRE_HEIGHT = 5.6;
/** Tracks closer than this (centre to centre) share a deck, masts and piers. */
const PAIR_MAX = 6.5;
const PAIR_MIN = 2.2;
const PLATFORM_HALF = 1.6;
const CANOPY = 3.3;

export const RAIL_PALETTES = {
  modern: {
    ballast: '#a39d98',
    sleeper: '#e2ddd8',
    rail: '#6d6f77',
    deck: '#d9d4d2',
    wall: '#fdfcfb',
    side: '#e9e5e3',
    under: '#a09ca2',
    pier: '#d5d0cf',
    platform: '#ece7e3',
    tactile: '#e3b94a',
    canopy: '#f7f5f3',
    post: '#8c8f98',
    portal: '#2d2f36',
    wire: '#55575e',
    body: '#f7f6f3',
    roof: '#dcdce0',
    glass: '#2f3946',
    skirt: '#4f535c',
    bellows: '#3b3e46',
  },
  light: {
    ballast: '#b3b0aa',
    sleeper: '#eceae6',
    rail: '#7f8590',
    deck: '#e1e4e8',
    wall: '#eef0f3',
    side: '#d9dde2',
    under: '#a8afb8',
    pier: '#d2d6dc',
    platform: '#eceef1',
    tactile: '#f3c246',
    canopy: '#ffffff',
    post: '#9aa1ad',
    portal: '#3a3f4a',
    wire: '#7d8592',
    body: '#ffffff',
    roof: '#e3e6eb',
    glass: '#3a4757',
    skirt: '#5d6470',
    bellows: '#454b56',
  },
  dark: {
    ballast: '#3a4152',
    sleeper: '#5f6880',
    rail: '#8b95ad',
    deck: '#6c7792',
    wall: '#97a2be',
    side: '#7f8aa7',
    under: '#2a3140',
    pier: '#66718a',
    platform: '#7a849d',
    tactile: '#b39a5b',
    canopy: '#a3adc5',
    post: '#4c5468',
    portal: '#121621',
    wire: '#1f2533',
    body: '#c9d0de',
    roof: '#8e98ae',
    glass: '#1b2333',
    skirt: '#343b4b',
    bellows: '#262c39',
  },
} as const;

export const LINE_COLORS = { green: '#1f9d55', blue: '#2b6fd6' } as const;

export type RailColors = Record<keyof (typeof RAIL_PALETTES)['modern'], Rgb>;

export function railColors(theme: API.Map.Types.Buildings3DTheme): RailColors {
  return Object.fromEntries(
    Object.entries(RAIL_PALETTES[theme]).map(([name, hex]) => [name, hexToRgb(hex)])
  ) as RailColors;
}

/** Growable interleaved vertices with triangle and line indices. */
export class MeshWriter {
  private buffer = new ArrayBuffer(RAIL_VERTEX_BYTES * 8192);
  private floats = new Float32Array(this.buffer);
  private bytes = new Uint8Array(this.buffer);
  private signed = new Int8Array(this.buffer);
  count = 0;
  readonly triangles: number[] = [];
  readonly lines: number[] = [];
  /** Where each area's triangles and lines start: `[area, first triangle index, first line index]` */
  private marks: Array<[string, number, number]> = [];

  /** @param areaOf Which area a point belongs to, so each can be shown once its map tiles are there */
  constructor(private readonly areaOf: (x: number, y: number) => string = () => '') {}

  /** What is written next stands at (x, y). */
  place(x: number, y: number): void {
    const area = this.areaOf(x, y);
    const last = this.marks[this.marks.length - 1];
    if (last?.[0] === area) return;
    this.marks.push([area, this.triangles.length, this.lines.length]);
  }

  vertex(p: Vec3, n: Vec3, color: Rgb, kind: number = KIND.plain, uv: [number, number] = [0, 0]) {
    if ((this.count + 1) * RAIL_VERTEX_BYTES > this.buffer.byteLength) this.grow();
    const at = this.count * RAIL_VERTEX_BYTES;
    const f = at / 4;
    this.floats[f] = p[0];
    this.floats[f + 1] = p[1];
    this.floats[f + 2] = p[2];
    const length = Math.hypot(n[0], n[1], n[2]) || 1;
    this.signed[at + 12] = Math.round((n[0] / length) * 127);
    this.signed[at + 13] = Math.round((n[1] / length) * 127);
    this.signed[at + 14] = Math.round((n[2] / length) * 127);
    this.bytes[at + 15] = kind;
    this.bytes.set([color[0], color[1], color[2], 255], at + 16);
    this.floats[f + 5] = uv[0];
    this.floats[f + 6] = uv[1];
    return this.count++;
  }

  /** A flat quad a-b-c-d (in order around it), one normal, one color. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, n: Vec3, color: Rgb, kind: number = KIND.plain) {
    const i = this.vertex(a, n, color, kind);
    this.vertex(b, n, color, kind);
    this.vertex(c, n, color, kind);
    this.vertex(d, n, color, kind);
    this.triangles.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }

  /** A box from `a` to `b` (its axis), `width` wide and `height` tall around that axis. */
  beam(a: Vec3, b: Vec3, width: number, height: number, color: Rgb): void {
    const axis = sub(b, a);
    const length = Math.hypot(axis[0], axis[1], axis[2]) || 1;
    const f = scale(axis, 1 / length);
    // Across: horizontal and square to the axis; up: square to both.
    let side: Vec3 = [-f[1], f[0], 0];
    if (Math.hypot(side[0], side[1]) < 1e-3) side = [1, 0, 0];
    side = scale(side, 1 / Math.hypot(side[0], side[1]));
    const up = cross(side, f);
    const [w, h] = [width / 2, height / 2];
    const corner = (p: Vec3, s: number, u: number) =>
      add(add(p, scale(side, s * w)), scale(up, u * h));
    const faces: Array<[number, number, number, number, Vec3]> = [
      [1, -1, 1, 1, side],
      [-1, 1, -1, -1, scale(side, -1)],
      [-1, 1, 1, 1, up],
      [1, -1, -1, -1, scale(up, -1)],
    ];
    for (const [s0, s1, u0, u1, n] of faces) {
      this.quad(
        corner(a, s0, u0),
        corner(a, s1, u1),
        corner(b, s1, u1),
        corner(b, s0, u0),
        n,
        color
      );
    }
    for (const [p, n] of [
      [a, scale(f, -1)],
      [b, f],
    ] as Array<[Vec3, Vec3]>) {
      this.quad(corner(p, -1, -1), corner(p, 1, -1), corner(p, 1, 1), corner(p, -1, 1), n, color);
    }
  }

  line(a: Vec3, b: Vec3, color: Rgb): void {
    const i = this.vertex(a, [0, 0, 1], color);
    this.vertex(b, [0, 0, 1], color);
    this.lines.push(i, i + 1);
  }

  /** Indices grouped by area: each area is one range of triangles and one of lines. */
  finish(): RailMesh {
    const marks = this.marks.length ? this.marks : [['', 0, 0] as [string, number, number]];
    const triangles: number[][] = [];
    const lines: number[][] = [];
    const order: string[] = [];
    marks.forEach(([area, t0, l0], i) => {
      const [, t1, l1] = marks[i + 1] ?? ['', this.triangles.length, this.lines.length];
      let at = order.indexOf(area);
      if (at === -1) {
        at = order.push(area) - 1;
        triangles.push([]);
        lines.push([]);
      }
      for (let k = t0; k < t1; k++) triangles[at].push(this.triangles[k]);
      for (let k = l0; k < l1; k++) lines[at].push(this.lines[k]);
    });
    const areas: RailArea[] = [];
    let [t, l] = [0, 0];
    order.forEach((key, i) => {
      areas.push({ key, triangles: [t, triangles[i].length], lines: [l, lines[i].length] });
      t += triangles[i].length;
      l += lines[i].length;
    });
    return {
      vertices: this.buffer.slice(0, this.count * RAIL_VERTEX_BYTES),
      triangles: new Uint32Array(triangles.flat()),
      lines: new Uint32Array(lines.flat()),
      areas,
    };
  }

  private grow(): void {
    const grown = new ArrayBuffer(this.buffer.byteLength * 2);
    new Uint8Array(grown).set(this.bytes);
    this.buffer = grown;
    this.floats = new Float32Array(grown);
    this.bytes = new Uint8Array(grown);
    this.signed = new Int8Array(grown);
  }
}

export interface RailMesh {
  vertices: ArrayBuffer;
  triangles: Uint32Array;
  /** Pairs of vertices: the contact wires */
  lines: Uint32Array;
  /** What stands in each area: `[first index, count]` into `triangles` and `lines` */
  areas: RailArea[];
}

export interface RailArea {
  key: string;
  triangles: [number, number];
  lines: [number, number];
}

// ---------------------------------------------------------------- data

/** `lrt.json` (GebetaTiles `tools/map-3d/lrt.py`): a GeoJSON FeatureCollection. */
export interface RailwayData {
  features: Array<{
    properties: Record<string, unknown>;
    geometry: { type: string; coordinates: unknown };
  }>;
}

export interface Track {
  line: string;
  level: 'elevated' | 'ground' | 'tunnel';
  /** OSM service: crossover, yard, siding… (none on the main line) */
  service?: string;
  points: Vec3[];
}

export interface Platform {
  station: string;
  shelter: boolean;
  points: Vec3[];
}

export interface Route {
  line: 'green' | 'blue';
  stops: number[];
  points: Vec3[];
}

export interface Railway {
  tracks: Track[];
  platforms: Platform[];
  routes: Route[];
  /** Road bridges over the rail: centrelines, a segment each */
  overpasses?: Array<[Vec3, Vec3]>;
}

/** The data in local metres (x east, y south, z up). */
export function readRailway(data: RailwayData, frame: LocalFrame): Railway {
  const local = (coordinates: unknown): Vec3[] =>
    (coordinates as number[][]).map(([lng, lat, z = 0]) => [frame.x(lng), frame.y(lat), z]);
  const railway: Railway = { tracks: [], platforms: [], routes: [] };
  for (const { properties: p, geometry } of data.features ?? []) {
    if (geometry?.type !== 'LineString') continue;
    const points = local(geometry.coordinates);
    if (points.length < 2) continue;
    if (p.kind === 'track') {
      railway.tracks.push({
        line: String(p.line),
        level: p.level as Track['level'],
        ...(p.service ? { service: String(p.service) } : {}),
        points,
      });
    } else if (p.kind === 'platform') {
      railway.platforms.push({ station: String(p.station ?? ''), shelter: !!p.shelter, points });
    } else if (p.kind === 'overpass') {
      (railway.overpasses ??= []).push([points[0], points[points.length - 1]]);
    } else if (p.kind === 'route' && (p.line === 'green' || p.line === 'blue')) {
      railway.routes.push({ line: p.line, stops: (p.stops as number[]) ?? [], points });
    }
  }
  return railway;
}

// ---------------------------------------------------------------- tracks

interface Row {
  x: number;
  y: number;
  z: number;
  /** Unit direction along the track and the mitred vector to its right */
  dx: number;
  dy: number;
  rx: number;
  ry: number;
  along: number;
  /** Metres to the other track of the pair on the left (-1) or right (+1) side, if any */
  pair: [number | null, number | null];
  /** Index of that track, so shared parts are built once */
  pairTrack: [number, number];
  /**
   * Another track runs beside it on the left or right, paired or not (at a junction or a switch):
   * no wall or mast on that side, they would stand in its way.
   */
  busy: [boolean, boolean];
}

function rowsOf(points: Vec3[]): Row[] {
  const rows: Row[] = [];
  let along = 0;
  for (let i = 0; i < points.length; i++) {
    const [p, prev, next] = [
      points[i],
      points[Math.max(0, i - 1)],
      points[Math.min(points.length - 1, i + 1)],
    ];
    if (i > 0) along += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    const unit = (a: Vec3, b: Vec3): [number, number] => {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    const d0 = unit(prev, p === prev ? next : p);
    const d1 = unit(p === next ? prev : p, next === p ? p : next);
    const [ix, iy] = i === 0 ? d1 : i === points.length - 1 ? d0 : [d0[0] + d1[0], d0[1] + d1[1]];
    const l = Math.hypot(ix, iy) || 1;
    const [dx, dy] = [ix / l, iy / l];
    // Mitre: the offset lines stay parallel through a bend (capped for sharp ones).
    const miter =
      i === 0 || i === points.length - 1
        ? 1
        : Math.min(1.6, 1 / Math.max(0.3, dx * d1[0] + dy * d1[1]));
    rows.push({
      x: p[0],
      y: p[1],
      z: p[2],
      dx,
      dy,
      rx: -dy * miter,
      ry: dx * miter,
      along,
      pair: [null, null],
      pairTrack: [-1, -1],
      busy: [false, false],
    });
  }
  return rows;
}

/** Fill in `pair`: the other track running beside each row, at about the same height. */
function findPairs(tracks: Row[][]): void {
  const cell = 20;
  const grid = new Map<string, Array<{ track: number; row: Row }>>();
  const key = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  tracks.forEach((rows, track) =>
    rows.forEach(row => {
      const k = key(row.x, row.y);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k)!.push({ track, row });
    })
  );
  tracks.forEach((rows, track) => {
    for (const row of rows) {
      const best: Array<{ d: number; track: number } | null> = [null, null];
      const [cx, cy] = [Math.floor(row.x / cell), Math.floor(row.y / cell)];
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          for (const other of grid.get(`${gx},${gy}`) ?? []) {
            if (other.track === track || Math.abs(other.row.z - row.z) > 1.5) continue;
            const [ox, oy] = [other.row.x - row.x, other.row.y - row.y];
            const along = ox * row.dx + oy * row.dy;
            // Only nearly parallel tracks: a crossing or a switch is not a pair.
            if (
              Math.abs(along) > 14 ||
              Math.abs(other.row.dx * row.dx + other.row.dy * row.dy) < 0.94
            )
              continue;
            const across = ox * -row.dy + oy * row.dx;
            const d = Math.abs(across);
            if (d < PAIR_MIN || d > PAIR_MAX) continue;
            const side = across < 0 ? 0 : 1;
            if (!best[side] || d < best[side]!.d) best[side] = { d, track: other.track };
          }
        }
      }
      row.pair = [best[0]?.d ?? null, best[1]?.d ?? null];
      row.pairTrack = [best[0]?.track ?? -1, best[1]?.track ?? -1];
    }
  });
  findBusySides(tracks);
}

/** Closer than this, two decks touch: no wall or mast between them. */
const BUSY_REACH = 2 * DECK_HALF + 0.6;

/** Fill in `busy`: any other track (its line, not only its points) running close beside a row. */
function findBusySides(tracks: Row[][]): void {
  const cell = 25;
  const grid = new Map<string, Array<{ track: number; a: Row; b: Row }>>();
  tracks.forEach((rows, track) => {
    for (let i = 0; i + 1 < rows.length; i++) {
      const [a, b] = [rows[i], rows[i + 1]];
      const k = `${Math.floor((a.x + b.x) / 2 / cell)},${Math.floor((a.y + b.y) / 2 / cell)}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k)!.push({ track, a, b });
    }
  });
  tracks.forEach((rows, track) => {
    for (const row of rows) {
      const [cx, cy] = [Math.floor(row.x / cell), Math.floor(row.y / cell)];
      const len = Math.hypot(row.rx, row.ry) || 1;
      const [rx, ry] = [row.rx / len, row.ry / len];
      for (let gx = cx - 1; gx <= cx + 1; gx++) {
        for (let gy = cy - 1; gy <= cy + 1; gy++) {
          for (const { track: other, a, b } of grid.get(`${gx},${gy}`) ?? []) {
            if (other === track) continue;
            // nearest point of the other track's segment
            const [sx, sy] = [b.x - a.x, b.y - a.y];
            const l2 = sx * sx + sy * sy || 1;
            const t = Math.max(0, Math.min(1, ((row.x - a.x) * sx + (row.y - a.y) * sy) / l2));
            const [qx, qy, qz] = [a.x + sx * t, a.y + sy * t, a.z + (b.z - a.z) * t];
            if (Math.abs(qz - row.z) > 1.5) continue;
            const [ox, oy] = [qx - row.x, qy - row.y];
            if (Math.abs(ox * row.dx + oy * row.dy) > 3) continue;
            const across = ox * rx + oy * ry;
            // On top of it (a switch): neither side.
            if (Math.abs(across) < 0.3 || Math.abs(across) > BUSY_REACH) continue;
            row.busy[across < 0 ? 0 : 1] = true;
          }
        }
      }
    }
  });
}

type Structure = 'viaduct' | 'ramp' | 'trench' | 'street' | 'hidden';

function structureOf(track: Track, a: Row, b: Row): Structure {
  if (track.level === 'tunnel') return 'hidden';
  const low = Math.min(a.z, b.z);
  const high = Math.max(a.z, b.z);
  if (high < -0.25) return 'trench';
  if (low < -0.25) return 'trench';
  // By height, not by tag: OSM leaves the bridge tag off short crossovers up on the viaduct.
  if (low >= SOLID) return 'viaduct';
  if (high > 0.25) return 'ramp';
  return 'street';
}

/** Point `across` metres right of a row's centre line, `up` metres above `base`. */
const at = (row: Row, across: number, z: number): Vec3 => [
  row.x + row.rx * across,
  row.y + row.ry * across,
  z,
];
const normalAt = (row: Row, across: number, up: number): Vec3 => [
  row.rx * across,
  row.ry * across,
  up,
];

/** Everything that stands still: tracks, structures, platforms. */
export function* buildRailMesh(
  railway: Railway,
  colors: RailColors,
  lineColors: Record<string, Rgb>,
  areaOf?: (x: number, y: number) => string
): Generator<void, RailMesh, void> {
  const mesh = new MeshWriter(areaOf);
  const tracks = railway.tracks.map(track => rowsOf(track.points));
  findPairs(tracks);
  yield;

  const covered = underRoads(railway.overpasses ?? []);
  for (let t = 0; t < tracks.length; t++) {
    if (t % 10 === 0) yield;
    const track = railway.tracks[t];
    const rows = tracks[t];
    const half = (row: Row, side: 0 | 1) => {
      const gap = row.pair[side];
      return gap === null ? DECK_HALF : gap / 2;
    };
    for (let i = 0; i + 1 < rows.length; i++) {
      const [a, b] = [rows[i], rows[i + 1]];
      const kind = structureOf(track, a, b);
      if (kind === 'hidden') continue;
      mesh.place(a.x, a.y);
      // Where beds overlap (switches, junctions) one lies a little lower, so they don't flicker.
      bed(mesh, a, b, colors, track.service ? -0.04 : (t % 3) * 0.012);
      for (const side of [0, 1] as const) {
        const s = side === 0 ? -1 : 1;
        const open =
          (a.pair[side] === null && !a.busy[side]) || (b.pair[side] === null && !b.busy[side]);
        const [ha, hb] = [half(a, side) * s, half(b, side) * s];
        if (kind === 'viaduct' || kind === 'ramp') {
          // deck between the bed and the edge (or the other track's deck)
          const inner = s * BED_HALF;
          mesh.quad(
            at(a, inner, a.z),
            at(a, ha, a.z),
            at(b, hb, b.z),
            at(b, inner, b.z),
            [0, 0, 1],
            colors.deck
          );
          if (open)
            parapet(
              mesh,
              a,
              b,
              ha,
              hb,
              s,
              colors,
              kind === 'ramp' ? Math.min(1, Math.min(a.z, b.z) / 2) : 1
            );
        }
        if (kind === 'viaduct') girder(mesh, a, b, ha, hb, s, open, colors);
        if (kind === 'ramp' && open) {
          // filled ramp: a wall down to the street
          const n = normalAt(a, s, 0);
          mesh.quad(
            at(a, ha, a.z - 0.02),
            at(b, hb, b.z - 0.02),
            at(b, hb, 0),
            at(a, ha, 0),
            n,
            colors.pier
          );
        }
        if (kind === 'trench' && open) trenchWall(mesh, a, b, s * (BED_HALF + 0.35), s, colors);
      }
    }
    piersAndMasts(mesh, track, rows, t, colors, covered);
    wires(mesh, track, rows, colors, covered);
  }
  yield;
  portals(mesh, railway, tracks, colors);
  for (const platform of railway.platforms)
    platformMesh(mesh, platform, tracks, railway, colors, lineColors);
  return mesh.finish();
}

function bed(mesh: MeshWriter, a: Row, b: Row, colors: RailColors, lift = 0): void {
  const top = (row: Row) => row.z + BED_TOP + lift;
  const i = mesh.vertex(at(a, -BED_HALF, top(a)), [0, 0, 1], colors.ballast, KIND.trackBed, [
    -BED_HALF,
    a.along,
  ]);
  mesh.vertex(at(a, BED_HALF, top(a)), [0, 0, 1], colors.ballast, KIND.trackBed, [
    BED_HALF,
    a.along,
  ]);
  mesh.vertex(at(b, BED_HALF, top(b)), [0, 0, 1], colors.ballast, KIND.trackBed, [
    BED_HALF,
    b.along,
  ]);
  mesh.vertex(at(b, -BED_HALF, top(b)), [0, 0, 1], colors.ballast, KIND.trackBed, [
    -BED_HALF,
    b.along,
  ]);
  mesh.triangles.push(i, i + 1, i + 2, i, i + 2, i + 3);
  for (const s of [-1, 1]) {
    const e = s * BED_HALF;
    mesh.quad(
      at(a, e, top(a)),
      at(b, e, top(b)),
      at(b, e, b.z),
      at(a, e, a.z),
      normalAt(a, s, 0.3),
      colors.ballast
    );
  }
}

function parapet(
  mesh: MeshWriter,
  a: Row,
  b: Row,
  ha: number,
  hb: number,
  s: number,
  colors: RailColors,
  rise: number
): void {
  const height = PARAPET * Math.max(0.15, rise);
  const ia = ha - s * PARAPET_WIDTH;
  const ib = hb - s * PARAPET_WIDTH;
  mesh.quad(
    at(a, ia, a.z),
    at(b, ib, b.z),
    at(b, ib, b.z + height),
    at(a, ia, a.z + height),
    normalAt(a, -s, 0),
    colors.wall
  );
  mesh.quad(
    at(a, ia, a.z + height),
    at(b, ib, b.z + height),
    at(b, hb, b.z + height),
    at(a, ha, a.z + height),
    [0, 0, 1],
    colors.wall
  );
  mesh.quad(
    at(a, ha, a.z + height),
    at(b, hb, b.z + height),
    at(b, hb, b.z - SLAB),
    at(a, ha, a.z - SLAB),
    normalAt(a, s, 0),
    colors.side
  );
}

function girder(
  mesh: MeshWriter,
  a: Row,
  b: Row,
  ha: number,
  hb: number,
  s: number,
  open: boolean,
  colors: RailColors
): void {
  const soffit = (row: Row) => row.z - SLAB;
  const web = (row: Row) => row.z - GIRDER_TOP;
  const foot = (row: Row) => row.z - GIRDER_DEPTH;
  const w = s * (GIRDER_HALF + 0.35);
  const f = s * GIRDER_HALF;
  if (!open) {
    // Under the middle of a pair: the slab between the two girders.
    mesh.quad(
      at(a, ha, soffit(a)),
      at(b, hb, soffit(b)),
      at(b, w, web(b)),
      at(a, w, web(a)),
      [0, 0, -1],
      colors.under
    );
  } else {
    mesh.quad(
      at(a, ha, soffit(a)),
      at(b, hb, soffit(b)),
      at(b, w, web(b)),
      at(a, w, web(a)),
      normalAt(a, s * 0.3, -1),
      colors.under
    );
  }
  mesh.quad(
    at(a, w, web(a)),
    at(b, w, web(b)),
    at(b, f, foot(b)),
    at(a, f, foot(a)),
    normalAt(a, s, -0.3),
    colors.pier
  );
  if (s > 0) {
    mesh.quad(
      at(a, -GIRDER_HALF, foot(a)),
      at(b, -GIRDER_HALF, foot(b)),
      at(b, GIRDER_HALF, foot(b)),
      at(a, GIRDER_HALF, foot(a)),
      [0, 0, -1],
      colors.under
    );
  }
}

function trenchWall(
  mesh: MeshWriter,
  a: Row,
  b: Row,
  e: number,
  s: number,
  colors: RailColors
): void {
  const top = 0.9;
  mesh.quad(
    at(a, e, Math.min(a.z, 0)),
    at(b, e, Math.min(b.z, 0)),
    at(b, e, top),
    at(a, e, top),
    normalAt(a, -s, 0),
    colors.wall
  );
  const o = e + s * 0.3;
  mesh.quad(at(a, e, top), at(b, e, top), at(b, o, top), at(a, o, top), [0, 0, 1], colors.wall);
  mesh.quad(at(a, o, top), at(b, o, top), at(b, o, 0), at(a, o, 0), normalAt(a, s, 0), colors.side);
}

/** Columns every PIER_SPACING metres and masts for the wire every MAST_SPACING. */
/** Half a road bridge's deck, and room beside it: no mast or wire closer to the centreline. */
const UNDER_ROAD = 11;
/** Rail lower than this passes under a road bridge (6 m decks); higher, it goes over. */
const UNDER_HEIGHT = 4.5;

type Covered = (x: number, y: number, z: number) => boolean;

/** Whether a point on the rail is under one of the road bridges. */
function underRoads(overpasses: Array<[Vec3, Vec3]>): Covered {
  if (!overpasses.length) return () => false;
  return (x, y, z) => {
    if (z >= UNDER_HEIGHT) return false;
    return overpasses.some(([a, b]) => {
      const [sx, sy] = [b[0] - a[0], b[1] - a[1]];
      const l2 = sx * sx + sy * sy || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * sx + (y - a[1]) * sy) / l2));
      return Math.hypot(a[0] + sx * t - x, a[1] + sy * t - y) < UNDER_ROAD;
    });
  };
}

function piersAndMasts(
  mesh: MeshWriter,
  track: Track,
  rows: Row[],
  index: number,
  colors: RailColors,
  covered: Covered = () => false
): void {
  if (track.level === 'tunnel') return;
  let nextPier = PIER_SPACING / 2;
  let nextMast = MAST_SPACING / 2;
  for (let i = 0; i + 1 < rows.length; i++) {
    const [a, b] = [rows[i], rows[i + 1]];
    const kind = structureOf(track, a, b);
    while (nextPier <= b.along || nextMast <= b.along) {
      const pier = nextPier <= nextMast;
      const s = pier ? nextPier : nextMast;
      if (pier) nextPier += PIER_SPACING;
      else nextMast += MAST_SPACING;
      if (s < a.along) continue;
      const t = (s - a.along) / Math.max(1e-6, b.along - a.along);
      const row = lerpRow(a, b, t);
      mesh.place(row.x, row.y);
      // A pair is built once, by the track with the lower index, halfway between the two.
      const side = row.pair[1] !== null ? 1 : row.pair[0] !== null ? 0 : -1;
      if (side !== -1 && row.pairTrack[side] < index) continue;
      const gap = side === -1 ? 0 : row.pair[side]!;
      const centre = side === -1 ? 0 : (side === 1 ? 1 : -1) * (gap / 2);
      if (pier && kind === 'viaduct') column(mesh, row, centre, gap, colors);
      if (!pier && kind !== 'hidden' && track.line !== 'depot' && !covered(row.x, row.y, row.z))
        mast(mesh, row, side, gap, kind, colors);
    }
  }
}

function lerpRow(a: Row, b: Row, t: number): Row {
  const mix = (u: number, v: number) => u + (v - u) * t;
  return {
    ...a,
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
    z: mix(a.z, b.z),
    along: mix(a.along, b.along),
    pair: t < 0.5 ? a.pair : b.pair,
    pairTrack: t < 0.5 ? a.pairTrack : b.pairTrack,
    busy: t < 0.5 ? a.busy : b.busy,
  };
}

/** A column that spreads into a crosshead under both girders. */
function column(mesh: MeshWriter, row: Row, centre: number, gap: number, colors: RailColors): void {
  const top = row.z - GIRDER_DEPTH;
  if (top < 1.5) return;
  const head = gap / 2 + GIRDER_HALF + 0.25;
  const rings = [
    { z: 0, along: 0.8, across: 0.95 },
    { z: top - 1.5, along: 0.8, across: 0.95 },
    { z: top - 0.6, along: 0.85, across: head * 0.85 },
    { z: top, along: 0.9, across: head },
  ];
  const sides = 14;
  const base = mesh.count;
  const len = Math.hypot(row.rx, row.ry) || 1;
  const [rx, ry] = [row.rx / len, row.ry / len];
  const [cx, cy] = [row.x + rx * centre, row.y + ry * centre];
  rings.forEach(({ z, along, across }, ring) => {
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      // Squarish: a superellipse reads as a concrete column, not a pipe.
      const k = (v: number) => Math.sign(v) * Math.abs(v) ** 0.55;
      const [u, v] = [k(c) * along, k(s) * across];
      const p: Vec3 = [cx + row.dx * u + rx * v, cy + row.dy * u + ry * v, z];
      const n: Vec3 = [row.dx * c + rx * s, row.dy * c + ry * s, ring === 3 ? -0.6 : 0];
      mesh.vertex(p, n, ring === 3 ? colors.under : colors.pier);
      if (ring === 0) continue;
      const [p0, p1] = [(ring - 1) * sides + i, (ring - 1) * sides + ((i + 1) % sides)];
      mesh.triangles.push(
        base + p0,
        base + p1,
        base + p1 + sides,
        base + p0,
        base + p1 + sides,
        base + p0 + sides
      );
    }
  });
}

/** A pole with arms that hold the contact wire over each track. */
function mast(
  mesh: MeshWriter,
  row: Row,
  side: number,
  gap: number,
  kind: Structure,
  colors: RailColors
): void {
  const ground = kind === 'trench' ? Math.min(row.z, 0) : row.z;
  const top = row.z + WIRE_HEIGHT + 0.9;
  // Between a pair, else beside the track on a side no other track runs; on a viaduct on the
  // parapet. Where tracks run on both sides (a junction) there is no room for one.
  const free = !row.busy[1] ? 1 : !row.busy[0] ? -1 : 0;
  if (side === -1 && free === 0) return;
  const pole =
    side === -1
      ? free * (kind === 'viaduct' || kind === 'ramp' ? DECK_HALF - 0.35 : BED_HALF + 0.5)
      : ((side === 1 ? 1 : -1) * gap) / 2;
  const foot = at(row, pole, ground);
  mesh.beam(foot, at(row, pole, top), 0.24, 0.24, colors.post);
  const arm = row.z + WIRE_HEIGHT + 0.35;
  const ends = side === -1 ? [0] : [0, (side === 1 ? 1 : -1) * gap];
  for (const e of ends) mesh.beam(at(row, pole, arm), at(row, e, arm), 0.09, 0.12, colors.post);
}

function wires(
  mesh: MeshWriter,
  track: Track,
  rows: Row[],
  colors: RailColors,
  covered: Covered = () => false
): void {
  if (track.level === 'tunnel' || track.line === 'depot') return;
  const wire = (row: Row): Vec3 => [row.x, row.y, row.z + WIRE_HEIGHT];
  for (let i = 0; i + 1 < rows.length; i++) {
    const [a, b] = [rows[i], rows[i + 1]];
    if (structureOf(track, a, b) === 'hidden') continue;
    mesh.place(a.x, a.y);
    // Under a road bridge the wire is fixed to the deck: leave it out there.
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2));
    let from: Row | null = null;
    for (let k = 0; k <= steps; k++) {
      const row = lerpRow(a, b, k / steps);
      const open = !covered(row.x, row.y, row.z);
      if (open && !from) from = row;
      if (from && (!open || k === steps)) {
        if (row !== from) mesh.line(wire(from), wire(row), colors.wire);
        from = null;
      }
    }
  }
}

/** Where a track goes underground: a headwall with a dark mouth. */
function portals(mesh: MeshWriter, railway: Railway, tracks: Row[][], colors: RailColors): void {
  const ends: Array<{ row: Row; tunnel: boolean; inward: number }> = [];
  railway.tracks.forEach((track, t) => {
    const rows = tracks[t];
    ends.push({ row: rows[0], tunnel: track.level === 'tunnel', inward: 1 });
    ends.push({ row: rows[rows.length - 1], tunnel: track.level === 'tunnel', inward: -1 });
  });
  const done: Array<[number, number]> = [];
  for (const end of ends) {
    if (!end.tunnel) continue;
    const outside = ends.find(
      other => !other.tunnel && Math.hypot(other.row.x - end.row.x, other.row.y - end.row.y) < 1
    );
    // Both tracks of a pair end here: one mouth, as wide as both.
    if (!outside || done.some(([x, y]) => Math.hypot(x - end.row.x, y - end.row.y) < 8)) continue;
    done.push([end.row.x, end.row.y]);
    mesh.place(end.row.x, end.row.y);
    // At the height of the track coming out, not of the tunnel's depth.
    const row = { ...end.row, z: outside.row.z };
    // Facing out of the tunnel
    const out: Vec3 = [-row.dx * end.inward, -row.dy * end.inward, 0];
    const left = row.pair[0] ?? 0;
    const right = row.pair[1] ?? 0;
    const [l, r] = [-(left + DECK_HALF + 0.4), right + DECK_HALF + 0.4];
    const [ol, or] = [-(left + 2.0), right + 2.0];
    const z0 = Math.min(row.z, 0) - 0.2;
    const mouth = row.z + 4.6;
    const top = Math.max(row.z + 5.8, 1.0);
    const p = (across: number, z: number): Vec3 => at(row, across, z);
    // A solid concrete block: seen from the tunnel's side it is a wall, not a hole.
    const shift = (a: Vec3, by: number): Vec3 => [a[0] + out[0] * by, a[1] + out[1] * by, a[2]];
    const DEPTH = 0.8;
    const inside = (across: number, z: number) => shift(p(across, z), -DEPTH);
    const back: Vec3 = [-out[0], -out[1], 0];
    mesh.quad(p(l, z0), p(r, z0), p(r, top), p(l, top), out, colors.wall);
    mesh.quad(inside(l, z0), inside(r, z0), inside(r, top), inside(l, top), back, colors.side);
    mesh.quad(p(l, top), p(r, top), inside(r, top), inside(l, top), [0, 0, 1], colors.side);
    for (const [edge, side] of [
      [l, -1],
      [r, 1],
    ] as const) {
      const n = normalAt(row, side, 0);
      mesh.quad(p(edge, z0), inside(edge, z0), inside(edge, top), p(edge, top), n, colors.side);
    }
    // The dark mouth, painted just in front of the wall's face
    mesh.quad(
      shift(p(ol, row.z), 0.03),
      shift(p(or, row.z), 0.03),
      shift(p(or, mouth), 0.03),
      shift(p(ol, mouth), 0.03),
      out,
      colors.portal
    );
  }
}

/** From the track's centre to the platform edge: half a car and a hand's breadth. */
const PLATFORM_EDGE = 1.45;
/** Tracks further than this from the line OSM drew are not this platform's (an island's two tracks can
 * each be 9-10 m off when OSM drew the platform beside the middle, as at Megenagna). */
const PLATFORM_REACH = 12;

/**
 * OSM draws platforms about where they are, often close enough to the track that the cars would
 * run through them. Move each beside its track: a side platform with its edge PLATFORM_EDGE from
 * the track, an island one filling the space between its two tracks. Each point is fitted to the
 * track beside it, so a platform drawn straight next to a track that bends still never reaches it.
 */
function fitPlatform(rows: Row[], tracks: Row[][]): { rows: Row[]; half: number } | null {
  const offsets: [number[], number[]] = [[], []];
  for (const row of rows) {
    const len = Math.hypot(row.rx, row.ry) || 1;
    const [rx, ry] = [row.rx / len, row.ry / len];
    const near: [number, number] = [Infinity, Infinity];
    for (const track of tracks) {
      for (let i = 0; i + 1 < track.length; i++) {
        const [a, b] = [track[i], track[i + 1]];
        if (Math.abs(a.z - row.z) > 2.5) continue;
        const [sx, sy] = [b.x - a.x, b.y - a.y];
        const l2 = sx * sx + sy * sy || 1;
        const t = Math.max(0, Math.min(1, ((row.x - a.x) * sx + (row.y - a.y) * sy) / l2));
        const [ox, oy] = [a.x + sx * t - row.x, a.y + sy * t - row.y];
        if (Math.hypot(ox, oy) > PLATFORM_REACH) continue;
        const across = ox * rx + oy * ry;
        const side = across < 0 ? 0 : 1;
        near[side] = Math.min(near[side], Math.abs(across));
      }
    }
    near.forEach((d, side) => offsets[side].push(d));
  }
  const median = (list: number[]) => {
    const found = list.filter(Number.isFinite).sort((a, b) => a - b);
    // Beside a track for most of its length, or not at all
    return found.length * 2 >= list.length ? found[found.length >> 1] : Infinity;
  };
  const [left, right] = offsets.map(median);
  const island = Number.isFinite(left) && Number.isFinite(right);
  if (!island && !Number.isFinite(left) && !Number.isFinite(right))
    return { rows, half: PLATFORM_HALF };
  // A point with no track found beside it uses the platform's typical distance
  const offsetAt = (side: 0 | 1, i: number) =>
    Number.isFinite(offsets[side][i]) ? offsets[side][i] : side ? right : left;
  let half = PLATFORM_HALF;
  if (island) {
    // An island between two tracks: as wide as the narrowest gap leaves room for
    const gap = Math.min(...rows.map((_, i) => (offsetAt(0, i) + offsetAt(1, i)) / 2));
    half = gap - PLATFORM_EDGE;
    if (half < 0.8) return null;
    half = Math.min(half, PLATFORM_HALF * 1.6);
  }
  const moved = rows.map((row, i) => {
    const [l, r] = [offsetAt(0, i), offsetAt(1, i)];
    const shift = island
      ? (r - l) / 2
      : Number.isFinite(right)
        ? r - (PLATFORM_EDGE + half)
        : PLATFORM_EDGE + half - l;
    const len = Math.hypot(row.rx, row.ry) || 1;
    return { ...row, x: row.x + (row.rx / len) * shift, y: row.y + (row.ry / len) * shift };
  });
  return { rows: moved, half };
}

function platformMesh(
  mesh: MeshWriter,
  platform: Platform,
  tracks: Row[][],
  railway: Railway,
  colors: RailColors,
  lineColors: Record<string, Rgb>
): void {
  const fitted = fitPlatform(rowsOf(platform.points), tracks);
  if (!fitted) return;
  const { rows, half: PLATFORM_HALF } = fitted;
  const mid = rows[Math.floor(rows.length / 2)];
  mesh.place(mid.x, mid.y);
  // Which side the track is on, and whose line it is
  let best = { d: Infinity, side: 1, line: 'green' };
  tracks.forEach((trackRows, t) => {
    for (const row of trackRows) {
      const [ox, oy] = [row.x - mid.x, row.y - mid.y];
      const d = Math.hypot(ox, oy);
      if (d < best.d)
        best = { d, side: ox * mid.rx + oy * mid.ry > 0 ? 1 : -1, line: railway.tracks[t].line };
    }
  });
  const near = best.side * PLATFORM_HALF;
  const far = -near;
  const top = (row: Row) => row.z;
  const bottom = (row: Row) => (row.z > 2 ? row.z - 1.1 : Math.min(0, row.z - 0.4));
  const fascia = lineColors[best.line] ?? lineColors.green;
  for (let i = 0; i + 1 < rows.length; i++) {
    const [a, b] = [rows[i], rows[i + 1]];
    mesh.quad(
      at(a, -PLATFORM_HALF, top(a)),
      at(a, PLATFORM_HALF, top(a)),
      at(b, PLATFORM_HALF, top(b)),
      at(b, -PLATFORM_HALF, top(b)),
      [0, 0, 1],
      colors.platform
    );
    for (const s of [-1, 1]) {
      const e = s * PLATFORM_HALF;
      mesh.quad(
        at(a, e, top(a)),
        at(b, e, top(b)),
        at(b, e, bottom(b)),
        at(a, e, bottom(a)),
        normalAt(a, s, 0),
        colors.side
      );
    }
    // The yellow line to stay behind
    const [y0, y1] = [near - best.side * 0.5, near - best.side * 0.68];
    mesh.quad(
      at(a, y0, top(a) + 0.01),
      at(b, y0, top(b) + 0.01),
      at(b, y1, top(b) + 0.01),
      at(a, y1, top(a) + 0.01),
      [0, 0, 1],
      colors.tactile
    );
  }
  for (const [row, s] of [
    [rows[0], -1],
    [rows[rows.length - 1], 1],
  ] as Array<[Row, number]>) {
    const n: Vec3 = [row.dx * s, row.dy * s, 0];
    mesh.quad(
      at(row, -PLATFORM_HALF, bottom(row)),
      at(row, PLATFORM_HALF, bottom(row)),
      at(row, PLATFORM_HALF, top(row)),
      at(row, -PLATFORM_HALF, top(row)),
      n,
      colors.side
    );
  }
  if (!platform.shelter) return;

  // Canopy: posts along the back, a roof over the platform, its edge in the line's color.
  const length = rows[rows.length - 1].along;
  const [from, to] = [Math.min(3, length * 0.15), Math.max(length - 3, length * 0.85)];
  const roofRows = rows.filter(row => row.along >= from && row.along <= to);
  if (roofRows.length < 2) roofRows.splice(0, roofRows.length, rows[0], rows[rows.length - 1]);
  const postAt = far * 0.72;
  const [r0, r1] = [far * 1.12, near * 0.78];
  for (let i = 0; i + 1 < roofRows.length; i++) {
    const [a, b] = [roofRows[i], roofRows[i + 1]];
    const [za, zb] = [a.z + CANOPY, b.z + CANOPY];
    // a slight slope towards the back
    const tilt = 0.25;
    mesh.quad(
      at(a, r0, za - tilt),
      at(a, r1, za + tilt),
      at(b, r1, zb + tilt),
      at(b, r0, zb - tilt),
      [0, 0, 1],
      colors.canopy
    );
    mesh.quad(
      at(a, r0, za - tilt - 0.12),
      at(a, r1, za + tilt - 0.12),
      at(b, r1, zb + tilt - 0.12),
      at(b, r0, zb - tilt - 0.12),
      [0, 0, -1],
      colors.under
    );
    const ns = Math.sign(r1);
    mesh.quad(
      at(a, r1, za + tilt),
      at(b, r1, zb + tilt),
      at(b, r1, zb + tilt - 0.34),
      at(a, r1, za + tilt - 0.34),
      normalAt(a, ns, 0),
      fascia
    );
    mesh.quad(
      at(a, r0, za - tilt),
      at(b, r0, zb - tilt),
      at(b, r0, zb - tilt - 0.2),
      at(a, r0, za - tilt - 0.2),
      normalAt(a, -ns, 0),
      colors.canopy
    );
  }
  for (let s = from; s <= to + 0.01; s += 7) {
    const row = sampleRows(rows, s);
    mesh.beam(
      at(row, postAt, row.z),
      at(row, postAt, row.z + CANOPY - 0.2),
      0.16,
      0.16,
      colors.post
    );
  }
}

function sampleRows(rows: Row[], s: number): Row {
  for (let i = 0; i + 1 < rows.length; i++) {
    if (rows[i + 1].along >= s) {
      const span = rows[i + 1].along - rows[i].along;
      return lerpRow(rows[i], rows[i + 1], span > 0 ? (s - rows[i].along) / span : 0);
    }
  }
  return rows[rows.length - 1];
}

// ---------------------------------------------------------------- trains

/** Car lengths from the front (metres) and the gap between cars. Addis Ababa's CRRC cars: ~29 m. */
export const CARS = { cab: 10.4, middle: 7.6, gap: 0.35 } as const;
export const TRAIN_LENGTH = 2 * CARS.cab + CARS.middle + 2 * CARS.gap;

const BODY_HALF = 1.32;
const FLOOR = 0.3;
const ROOF = 3.45;

/** Bands up the side of a car: [from, to, which color]. */
const BANDS: Array<[number, number, 'skirt' | 'stripe' | 'body' | 'glass']> = [
  [FLOOR, 0.62, 'skirt'],
  [0.62, 1.0, 'stripe'],
  [1.0, 1.18, 'body'],
  [1.18, 2.55, 'glass'],
  [2.55, 2.98, 'body'],
];

interface Ring {
  y: number;
  /** half width */
  w: number;
  /** top of the side wall */
  top: number;
  /** roof height */
  roof: number;
}

/**
 * One car in its own frame: x to the right, y forward (its centre at 0), z up from the top of the
 * rails. `cab` cars have a sloped nose at +y.
 */
export function buildCarMesh(cab: boolean, colors: RailColors): RailMesh {
  const mesh = new MeshWriter();
  const half = (cab ? CARS.cab : CARS.middle) / 2;
  const rings: Ring[] = cab
    ? [
        { y: -half, w: BODY_HALF, top: 2.98, roof: ROOF },
        { y: half - 1.0, w: BODY_HALF, top: 2.98, roof: ROOF },
        { y: half - 0.45, w: BODY_HALF * 0.96, top: 2.9, roof: ROOF - 0.18 },
        { y: half, w: BODY_HALF * 0.86, top: 2.55, roof: 2.95 },
      ]
    : [
        { y: -half, w: BODY_HALF, top: 2.98, roof: ROOF },
        { y: half, w: BODY_HALF, top: 2.98, roof: ROOF },
      ];
  const paint = (band: (typeof BANDS)[number][2]): [Rgb, number] =>
    band === 'stripe'
      ? [colors.body, KIND.stripe]
      : band === 'glass'
        ? [colors.glass, KIND.glass]
        : [colors[band], KIND.plain];

  for (let i = 0; i + 1 < rings.length; i++) {
    const [a, b] = [rings[i], rings[i + 1]];
    for (const s of [-1, 1]) {
      for (const [z0, z1, band] of BANDS) {
        const [color, kind] = paint(band);
        // the nose: everything above the stripe is windscreen
        const [c, k] = cab && i > 0 && z0 >= 1.0 ? [colors.glass, KIND.glass] : [color, kind];
        const [ta, tb] = [Math.min(z1, a.top), Math.min(z1, b.top)];
        if (z0 >= ta && z0 >= tb) continue;
        const pa0: Vec3 = [s * a.w, a.y, z0];
        const pb0: Vec3 = [s * b.w, b.y, z0];
        const pb1: Vec3 = [s * b.w, b.y, Math.max(z0, tb)];
        const pa1: Vec3 = [s * a.w, a.y, Math.max(z0, ta)];
        mesh.quad(pa0, pb0, pb1, pa1, faceNormal(pa0, pb0, pb1, [s, 0, 0]), c, k);
      }
      // shoulder: from the side wall to the roof
      const pa: Vec3 = [s * a.w, a.y, a.top];
      const pb: Vec3 = [s * b.w, b.y, b.top];
      const qa: Vec3 = [s * a.w * 0.85, a.y, a.roof];
      const qb: Vec3 = [s * b.w * 0.85, b.y, b.roof];
      mesh.quad(
        pa,
        pb,
        qb,
        qa,
        faceNormal(pa, pb, qb, [s, 0, 1]),
        cab && i > 0 ? colors.glass : colors.body,
        cab && i > 0 ? KIND.glass : KIND.plain
      );
    }
    const r: Vec3[] = [
      [-a.w * 0.85, a.y, a.roof],
      [a.w * 0.85, a.y, a.roof],
      [b.w * 0.85, b.y, b.roof],
      [-b.w * 0.85, b.y, b.roof],
    ];
    mesh.quad(r[0], r[1], r[2], r[3], faceNormal(r[0], r[1], r[2], [0, 0, 1]), colors.roof);
  }
  // ends: the nose, or the bellows to the next car
  const end = (ring: Ring, facing: number, nose: boolean) => {
    const n: Vec3 = [0, facing, 0];
    if (!nose) {
      mesh.quad(
        [-ring.w, ring.y, FLOOR],
        [ring.w, ring.y, FLOOR],
        [ring.w * 0.85, ring.y, ring.roof],
        [-ring.w * 0.85, ring.y, ring.roof],
        n,
        colors.bellows
      );
      return;
    }
    for (const [z0, z1, band] of BANDS) {
      const top = Math.min(z1, ring.top);
      if (z0 >= top) continue;
      const [color, kind] = z0 >= 1.0 ? [colors.glass, KIND.glass] : paint(band);
      mesh.quad(
        [-ring.w, ring.y, z0],
        [ring.w, ring.y, z0],
        [ring.w, ring.y, top],
        [-ring.w, ring.y, top],
        n,
        color,
        kind
      );
    }
    mesh.quad(
      [-ring.w, ring.y, ring.top],
      [ring.w, ring.y, ring.top],
      [ring.w * 0.85, ring.y, ring.roof],
      [-ring.w * 0.85, ring.y, ring.roof],
      [0, facing, 0.5],
      colors.glass,
      KIND.glass
    );
  };
  end(rings[0], -1, false);
  end(rings[rings.length - 1], 1, cab);

  // Running gear in the dark under the floor
  mesh.beam([0, -half + 1.2, 0.18], [0, half - 1.2, 0.18], BODY_HALF * 1.7, 0.3, colors.bellows);
  // Roof: air conditioning on the cabs, the pantograph on the middle car
  if (cab) {
    mesh.beam([0, -2.6, ROOF + 0.15], [0, 0.6, ROOF + 0.15], 1.7, 0.3, colors.roof);
  } else {
    mesh.beam([0, -1.4, ROOF + 0.1], [0, 1.4, ROOF + 0.1], 1.5, 0.2, colors.roof);
    const pan = WIRE_HEIGHT - BED_TOP;
    mesh.beam([0, -0.9, ROOF + 0.25], [0, 0.5, (ROOF + pan) / 2], 0.08, 0.08, colors.skirt);
    mesh.beam([0, 0.5, (ROOF + pan) / 2], [0, -0.3, pan - 0.05], 0.06, 0.06, colors.skirt);
    mesh.beam([-0.85, -0.3, pan - 0.05], [0.85, -0.3, pan - 0.05], 0.1, 0.06, colors.skirt);
  }
  return mesh.finish();
}

function faceNormal(a: Vec3, b: Vec3, c: Vec3, outward: Vec3): Vec3 {
  const n = cross(sub(b, a), sub(c, a));
  return dot(n, outward) < 0 ? scale(n, -1) : n;
}

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** For tests and tools: the static mesh without pauses. */
export function createRailMesh(
  railway: Railway,
  theme: API.Map.Types.Buildings3DTheme = 'modern'
): RailMesh {
  const work = buildRailMesh(railway, railColors(theme), {
    green: hexToRgb(LINE_COLORS.green),
    blue: hexToRgb(LINE_COLORS.blue),
    both: hexToRgb(LINE_COLORS.green),
  });
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

export type { Work };
