import {
  boundsOf,
  direction,
  distance,
  distanceToLine,
  intersection,
  lineLength,
  offset,
  overlaps,
  pointAlong,
  resample,
  smooth,
} from './polyline';
import type { Box, Point } from './polyline';

/** Half the deck width in metres, by road class. Classes not listed have no 3D bridge. */
export const HALF_WIDTH: Record<string, number> = {
  motorway: 4.3,
  trunk: 4.05,
  primary: 3.7,
  secondary: 3.1,
  tertiary: 2.8,
  minor: 2.2,
  service: 1.6,
};

export interface RoadPiece {
  line: Point[];
  roadClass: string;
  oneway: boolean;
}

/** One cross-section of a deck. */
export interface DeckRow {
  p: Point;
  /** Unit vector along the bridge */
  d: Point;
  /** Deck height above the ground in metres */
  h: number;
  /** Meters along the bridge to where it meets the ground; `Infinity` further than a ramp */
  toGround?: number;
}

export interface Bridge {
  roadClass: string;
  oneway: boolean;
  /** At street level (over a river or an underpass) instead of raised like a flyover */
  level: boolean;
  rows: DeckRow[];
  /** Metres between rows */
  step: number;
  /** Rows that stand on a column */
  piers: number[];
}

export interface BridgeOptions {
  /** Deck height of raised bridges in metres */
  deckHeight: number;
  /** Metres from the ground to full height */
  rampLength: number;
  /** Deck height of level bridges in metres */
  levelHeight: number;
  /** Metres between deck rows */
  sample: number;
  /** Centre-line smoothing radius in metres */
  smooth: number;
}

export const DEFAULT_BRIDGE_OPTIONS: BridgeOptions = {
  deckHeight: 6,
  rampLength: 50,
  levelHeight: 0.15,
  sample: 2.5,
  smooth: 5,
};

/** Meters over which a crest is rounded */
const CREST = 10;

interface Row extends DeckRow {
  links: Array<[Row, number]>;
  toGround: number;
}

interface End {
  atStart: boolean;
  /** The road on the ground it meets, leading away from the bridge */
  approach?: Point[];
  /** Touches the ground here (as opposed to carrying on into another bridge) */
  grounded: boolean;
  joins: Chain | null;
}

interface Chain extends RoadPiece {
  length: number;
  box: Box;
  ends: End[];
  level: boolean;
  rows: Row[];
}

/**
 * Work out every bridge's shape: which ends touch the ground, which bridges are raised, and the
 * deck height along each of them. Ported from the 3d-experiment prototype.
 *
 * @param bridges Road pieces tagged as bridges
 * @param ground Roads at ground level: bridges ramp down to them
 * @param crossable Roads and railways at ground level that raise a bridge passing over them
 * @param tiles Extent of the loaded tiles. A bridge cut off at the edge of the loaded area
 *   continues outside it, so it must not ramp down there.
 */
export function* shapeBridges(
  bridges: RoadPiece[],
  ground: RoadPiece[],
  crossable: Point[][],
  tiles: Box[],
  options: BridgeOptions = DEFAULT_BRIDGE_OPTIONS
): Generator<void, Bridge[], void> {
  const chains: Chain[] = stitch(bridges)
    .map(piece => ({
      ...piece,
      length: lineLength(piece.line),
      box: boundsOf(piece.line),
      ends: [],
      level: false,
      rows: [],
    }))
    .filter(chain => chain.length >= 2);
  if (chains.length === 0) return [];

  yield;
  const roadsAtGround = stitch(ground);
  yield;
  yield* findEnds(chains, roadsAtGround, tiles, ground);
  findLevel(chains, crossable);
  extendRamps(chains, crossable, options);
  yield;
  const step = createRows(chains, options);
  yield;
  setHeights(chains, options);
  yield;
  const roads = crossable.map(line => ({ line, box: boundsOf(line) }));
  const result: Bridge[] = [];
  for (const [i, { roadClass, oneway, level, rows }] of chains.entries()) {
    yield;
    const piers = level ? [] : findPiers(rows, step[i], roads);
    result.push({ roadClass, oneway, level, rows, step: step[i], piers });
  }
  return result;
}

/** The same without pauses. */
export function buildBridges(...args: Parameters<typeof shapeBridges>): Bridge[] {
  const work = shapeBridges(...args);
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

/** Join pieces that meet end to end (tile seams, split OSM ways) where exactly two of a class meet. */
export function stitch(pieces: RoadPiece[], tolerance = 1): RoadPiece[] {
  interface Node {
    p: Point;
    pieces: number[];
  }
  const cell = 10;
  const grid = new Map<string, Node[]>();
  const nodeAt = (p: Point): Node => {
    const [gx, gy] = [Math.floor(p[0] / cell), Math.floor(p[1] / cell)];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const found = grid
          .get(`${gx + dx}:${gy + dy}`)
          ?.find(node => distance(node.p, p) < tolerance);
        if (found) return found;
      }
    }
    const node: Node = { p, pieces: [] };
    const key = `${gx}:${gy}`;
    const list = grid.get(key);
    if (list) list.push(node);
    else grid.set(key, [node]);
    return node;
  };

  const ends = pieces.map(({ line }, i) => {
    const [a, b] = [nodeAt(line[0]), nodeAt(line[line.length - 1])];
    a.pieces.push(i);
    if (b !== a) b.pieces.push(i);
    return { a, b };
  });
  const used = new Set<number>();
  const nextAt = (node: Node, roadClass: string): number | undefined =>
    node.pieces.length === 2 && node.pieces.every(i => pieces[i].roadClass === roadClass)
      ? node.pieces.find(i => !used.has(i))
      : undefined;

  const out: RoadPiece[] = [];
  pieces.forEach((piece, i) => {
    if (used.has(i)) return;
    used.add(i);
    let line = piece.line.slice();
    for (const forwards of [true, false]) {
      let node = forwards ? ends[i].b : ends[i].a;
      for (
        let j = nextAt(node, piece.roadClass);
        j !== undefined;
        j = nextAt(node, piece.roadClass)
      ) {
        used.add(j);
        const leaves = ends[j].a === node;
        const next = leaves ? pieces[j].line : pieces[j].line.slice().reverse();
        line = forwards ? [...line, ...next.slice(1)] : [...next.slice(1).reverse(), ...line];
        node = leaves ? ends[j].b : ends[j].a;
      }
    }
    out.push({ ...piece, line });
  });
  return out;
}

function* findEnds(
  chains: Chain[],
  ground: RoadPiece[],
  tiles: Box[],
  pieces: RoadPiece[] = ground
): Generator<void, void, void> {
  const endsOf = (roads: RoadPiece[]) =>
    roads.flatMap(({ line }) => {
      const reach = Math.min(5, lineLength(line) / 2);
      const reversed = line.slice().reverse();
      return [line, reversed].map(l => ({
        p: l[0],
        d: direction(l[0], pointAlong(l, reach)),
        line: l,
      }));
    });
  const roadEnds = endsOf(ground);
  // Unstitched too: where a road runs on past the bridge's end, stitching hides that end.
  const pieceEnds = endsOf(pieces);

  for (const chain of chains) {
    yield;
    for (const atStart of [true, false]) {
      const line = atStart ? chain.line : chain.line.slice().reverse();
      const end = line[0];
      const outward = direction(pointAlong(line, Math.min(5, chain.length / 2)), end);
      const meets = roadEnds.find(
        ({ p, d }) => distance(p, end) < 6 && d[0] * outward[0] + d[1] * outward[1] > Math.SQRT1_2
      );
      if (meets) {
        chain.ends.push({ atStart, grounded: true, joins: null, approach: meets.line });
        continue;
      }
      // A road that bends away at the end still carries the ramp's foot, if it goes the same way.
      const bends = [...roadEnds, ...pieceEnds]
        .filter(({ p, d }) => distance(p, end) < 6 && d[0] * outward[0] + d[1] * outward[1] > 0.3)
        .sort(
          (a, b) =>
            b.d[0] * outward[0] + b.d[1] * outward[1] - (a.d[0] * outward[0] + a.d[1] * outward[1])
        )[0];
      const beyond = offset(end, outward, 5);
      let joins: Chain | null = null;
      let nearest = Infinity;
      let continues = false;
      for (const other of chains) {
        if (other === chain || !near(end, other.box, 15)) continue;
        const gap = distanceToLine(end, other.line);
        continues ||=
          gap < HALF_WIDTH[other.roadClass] + HALF_WIDTH[chain.roadClass] ||
          distanceToLine(beyond, other.line) < 2;
        if (gap < nearest) [nearest, joins] = [gap, other];
      }
      if (continues) chain.ends.push({ atStart, grounded: false, joins });
      else {
        const grounded = !onLoadedEdge(end, beyond, tiles);
        chain.ends.push({
          atStart,
          grounded,
          joins: null,
          approach: grounded ? bends?.line : undefined,
        });
      }
    }
  }
}

/** Does the line leave the loaded tiles at `end`? */
function onLoadedEdge(end: Point, beyond: Point, tiles: Box[]): boolean {
  const inside = (p: Point, margin: number) => tiles.some(box => near(p, box, margin));
  return tiles.length > 0 && inside(end, 0.5) && !inside(beyond, 0);
}

const near = (p: Point, box: Box, margin: number): boolean =>
  p[0] >= box[0] - margin &&
  p[0] <= box[2] + margin &&
  p[1] >= box[1] - margin &&
  p[1] <= box[3] + margin;

/** Shorter bridges have no room to climb: what they cross lies lower than the street. */
const MIN_RAISED_LENGTH = 80;

/** The two carriageways of one road: side by side for most of their length. */
function areTwins(a: Chain, b: Chain): boolean {
  if (a.roadClass !== b.roadClass || !near(a.line[0], b.box, a.length + 20)) return false;
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return [0.25, 0.5, 0.75].every(
    t => distanceToLine(pointAlong(short.line, t * short.length), long.line) < 18
  );
}

/**
 * A connected group of bridges is raised if any of them passes over a road or railway. Both
 * carriageways of a road belong to one group.
 */
function findLevel(chains: Chain[], crossable: Point[][]): void {
  const lines = crossable.map(line => ({ line, box: boundsOf(line) }));
  const parent = new Map<Chain, Chain>(chains.map(chain => [chain, chain]));
  const root = (chain: Chain): Chain => {
    const up = parent.get(chain)!;
    return up === chain ? chain : root(up);
  };
  for (const chain of chains) {
    for (const { joins } of chain.ends) if (joins) parent.set(root(chain), root(joins));
  }
  chains.forEach((chain, i) => {
    for (const other of chains.slice(i + 1)) {
      if (areTwins(chain, other)) parent.set(root(chain), root(other));
    }
  });
  const raised = new Set<Chain>();
  for (const chain of chains) {
    if (chain.length < MIN_RAISED_LENGTH) continue;
    if (lines.some(({ line, box }) => overlaps(box, chain.box) && passesOver(chain.line, line))) {
      raised.add(root(chain));
    }
  }
  for (const chain of chains) chain.level = !raised.has(root(chain));
}

/** Meters from the foot of a ramp to a road it passes over, for the deck to clear it */
const CLEARANCE_RUN = 35;

/**
 * Where a road the bridge passes over lies close to its end, the ramp starts further back on the
 * road it comes from: map data often marks only the span as a bridge, not the ramps up to it.
 */
function extendRamps(chains: Chain[], crossable: Point[][], options: BridgeOptions): void {
  const lines = crossable.map(line => ({ line, box: boundsOf(line) }));
  for (const chain of chains) {
    if (chain.level) continue;
    const crossings = lines
      .filter(({ box }) => overlaps(box, chain.box))
      .flatMap(({ line }) => crossingsAlong(chain.line, line));
    if (crossings.length === 0) continue;
    for (const end of chain.ends) {
      if (!end.grounded || !end.approach) continue;
      const first = end.atStart ? Math.min(...crossings) : chain.length - Math.max(...crossings);
      const want = Math.min(CLEARANCE_RUN, options.rampLength) - first;
      const extra = Math.min(want, lineLength(end.approach) - 1);
      if (extra < 2) continue;
      // The approach leaves the bridge's end: its first metres become the foot of the ramp.
      const foot = cut(end.approach, extra);
      chain.line = end.atStart
        ? [...foot.slice(1).reverse(), ...chain.line]
        : [...chain.line, ...foot.slice(1)];
    }
    chain.length = lineLength(chain.line);
    chain.box = boundsOf(chain.line);
  }
}

/** Metres along `line` where `other` crosses it, leaving out the very ends (roads it joins). */
function crossingsAlong(line: Point[], other: Point[]): number[] {
  const found: number[] = [];
  const total = lineLength(line);
  let along = 0;
  for (let i = 1; i < line.length; i++) {
    for (let j = 1; j < other.length; j++) {
      const x = intersection(line[i - 1], line[i], other[j - 1], other[j]);
      if (!x) continue;
      const s = along + distance(line[i - 1], x);
      if (s > 1 && s < total - 1) found.push(s);
    }
    along += distance(line[i - 1], line[i]);
  }
  return found;
}

/** The first `length` metres of a line. */
function cut(line: Point[], length: number): Point[] {
  const out: Point[] = [line[0]];
  let left = length;
  for (let i = 1; i < line.length && left > 0; i++) {
    const step = distance(line[i - 1], line[i]);
    out.push(step <= left ? line[i] : pointAlong([line[i - 1], line[i]], left));
    left -= step;
  }
  return out;
}

/** Crossings within 8 m of the bridge's own ends are junctions, not underpasses. */
function passesOver(bridge: Point[], line: Point[]): boolean {
  const [start, end] = [bridge[0], bridge[bridge.length - 1]];
  for (let i = 1; i < bridge.length; i++) {
    for (let j = 1; j < line.length; j++) {
      const x = intersection(bridge[i - 1], bridge[i], line[j - 1], line[j]);
      if (x && distance(x, start) > 8 && distance(x, end) > 8) return true;
    }
  }
  return false;
}

const PIER_SPACING = 28;
const PIER_MIN_HEIGHT = 3.2;
/** Columns keep this far from the middle of a road or railway under the bridge. */
const PIER_CLEARANCE = 6;

/** Evenly spaced columns, each moved along the deck if it would stand on a road. */
function findPiers(
  rows: DeckRow[],
  step: number,
  roads: Array<{ line: Point[]; box: Box }>
): number[] {
  const free = (i: number) =>
    rows[i]?.h >= PIER_MIN_HEIGHT &&
    !roads.some(
      ({ line, box }) =>
        near(rows[i].p, box, PIER_CLEARANCE) && distanceToLine(rows[i].p, line) < PIER_CLEARANCE
    );
  const piers: number[] = [];
  const reach = Math.floor(PIER_SPACING / 3 / step);
  const length = step * (rows.length - 1);
  const count = Math.max(1, Math.round(length / PIER_SPACING));
  for (let n = 0; n < count; n++) {
    const ideal = Math.round((((n + 0.5) / count) * length) / step);
    for (let by = 0; by <= reach; by++) {
      const i = [ideal + by, ideal - by].find(free);
      if (i === undefined) continue;
      piers.push(i);
      break;
    }
  }
  return piers;
}

function createRows(chains: Chain[], options: BridgeOptions): number[] {
  return chains.map(chain => {
    let points = resample(chain.line, options.sample);
    const step = chain.length / (points.length - 1);
    const radius = Math.round(options.smooth / step);
    points = smooth(smooth(points, radius), radius);
    chain.rows = points.map((p, i) => ({
      p,
      d: direction(points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]),
      h: 0,
      links: [],
      toGround: Infinity,
    }));
    for (let i = 1; i < chain.rows.length; i++) link(chain.rows[i - 1], chain.rows[i]);
    return step;
  });
}

function link(a: Row, b: Row): void {
  const length = distance(a.p, b.p);
  a.links.push([b, length]);
  b.links.push([a, length]);
}

/** Height follows the distance to the nearest ground end, measured along the bridges. */
function setHeights(chains: Chain[], options: BridgeOptions): void {
  const starts: Row[] = [];
  for (const chain of chains) {
    for (const end of chain.ends) {
      const row = end.atStart ? chain.rows[0] : chain.rows[chain.rows.length - 1];
      if (end.grounded) {
        row.toGround = 0;
        starts.push(row);
      } else if (end.joins) {
        // A slip ramp rises to the height of the deck it merges into.
        let best: Row | null = null;
        for (const other of end.joins.rows) {
          if (!best || distance(row.p, other.p) < distance(row.p, best.p)) best = other;
        }
        if (best && distance(row.p, best.p) < 10) link(row, best);
      }
    }
  }
  // Label-correcting search; heights stop changing past the ramp, so it never goes further.
  let queue = starts;
  while (queue.length) {
    const next: Row[] = [];
    for (const row of queue) {
      for (const [other, length] of row.links) {
        const d = row.toGround + length;
        if (d < other.toGround && d < options.rampLength) {
          other.toGround = d;
          next.push(other);
        }
      }
    }
    queue = next;
  }
  for (const chain of chains) {
    for (const row of chain.rows) {
      // At street level the deck is the road itself: full width with no parapets, end to end.
      if (chain.level) row.toGround = 0;
      const t = Math.min(1, row.toGround / options.rampLength);
      row.h = chain.level ? options.levelHeight : options.deckHeight * t * t * (3 - 2 * t);
    }
  }
  roundCrests(chains, options);
}

/** Short bridges climb and drop without a level part: round the crest, as real ones are. */
function roundCrests(chains: Chain[], options: BridgeOptions): void {
  for (const { rows, level } of chains) {
    if (level) continue;
    const radius = Math.round(CREST / options.sample);
    let heights = rows.map((row): Point => [row.h, 0]);
    for (let i = 0; i < 3; i++) heights = smooth(heights, radius);
    rows.forEach((row, i) => (row.h = heights[i][0]));
  }
  // Slip ramps meet the deck they join at its new height.
  for (const { rows, ends, level } of chains) {
    for (const { atStart, grounded, joins } of ends) {
      if (level || grounded || !joins) continue;
      const end = atStart ? 0 : rows.length - 1;
      const onto = joins.rows.reduce((a, b) =>
        distance(rows[end].p, b.p) < distance(rows[end].p, a.p) ? b : a
      );
      if (distance(rows[end].p, onto.p) >= 10) continue;
      const gap = onto.h - rows[end].h;
      const reach = Math.min(rows.length - 1, Math.round(20 / options.sample));
      for (let i = 0; i <= reach; i++) {
        rows[atStart ? i : end - i].h += gap * (1 - i / Math.max(1, reach));
      }
    }
  }
}
