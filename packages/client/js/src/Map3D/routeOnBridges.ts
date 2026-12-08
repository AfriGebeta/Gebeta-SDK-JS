import { HALF_WIDTH } from './bridgeNetwork';
import type { Bridge, DeckRow } from './bridgeNetwork';
import { boundsOf, direction, distance, overlaps, resample } from './polyline';
import type { Box, Point } from './polyline';

const STEP = 2.5;
/** The deck has to run the same way as the route: crossing over it doesn't count. */
const PARALLEL = 0.85;

/** A stretch of the route that runs over a bridge. */
export interface BridgeSpan {
  /** Meters from the start of the line */
  from: number;
  to: number;
  /** The route on the deck, one row every few meters */
  rows: Array<DeckRow & { along: number }>;
}

/**
 * Find where a route runs over bridges, so it can be drawn on the deck instead of on the ground
 * below it.
 * @param line The route in the bridges' local meters
 */
export function routeOnBridges(bridges: Bridge[], line: Point[]): BridgeSpan[] {
  const decks = bridges
    .filter(bridge => bridge.rows.length > 1)
    .map(bridge => ({
      bridge,
      box: grow(boundsOf(bridge.rows.map(row => row.p)), HALF_WIDTH[bridge.roadClass] + 2),
    }));
  const spans: BridgeSpan[] = [];
  let open: BridgeSpan | null = null;
  let start = 0;

  for (let i = 1; i < line.length; i++) {
    const segment = [line[i - 1], line[i]];
    const length = distance(segment[0], segment[1]);
    const near = decks.filter(({ box }) => overlaps(box, boundsOf(segment)));
    const d = direction(segment[0], segment[1]);
    const points = near.length && length > 0 ? resample(segment, STEP) : segment;
    points.forEach((p, k) => {
      if (k === 0 && i > 1) return;
      const along = start + (length * k) / (points.length - 1);
      const row = near.length ? nearestRow(near, p, d) : null;
      if (!row) {
        open = null;
        return;
      }
      const last = open?.rows[open.rows.length - 1];
      if (!open) spans.push((open = { from: along, to: along, rows: [] }));
      open.to = along;
      if (last?.p !== row.p) open.rows.push({ ...row, along });
    });
    start += length;
  }
  return spans.filter(span => span.rows.length > 1).map(trim);
}

/** A deck's end is found from a few meters away: start the span where the deck really does. */
function trim({ rows }: BridgeSpan): BridgeSpan {
  const n = rows.length;
  const from = rows[1].along - distance(rows[0].p, rows[1].p);
  const to = rows[n - 2].along + distance(rows[n - 2].p, rows[n - 1].p);
  rows[0].along = from;
  rows[n - 1].along = to;
  return { from, to, rows };
}

/** Deck height under the route at `along` meters. */
export function heightOnBridge(spans: BridgeSpan[], along: number): number {
  const span = spans.find(({ from, to }) => along >= from && along <= to);
  if (!span) return 0;
  const i = span.rows.findIndex(row => row.along >= along);
  if (i <= 0) return span.rows[i === 0 ? 0 : span.rows.length - 1].h;
  const [a, b] = [span.rows[i - 1], span.rows[i]];
  return a.h + ((b.h - a.h) * (along - a.along)) / (b.along - a.along || 1);
}

function nearestRow(decks: Array<{ bridge: Bridge }>, p: Point, d: Point): DeckRow | null {
  let best: DeckRow | null = null;
  let nearest = Infinity;
  for (const { bridge } of decks) {
    const reach = HALF_WIDTH[bridge.roadClass] + 1;
    for (const row of bridge.rows) {
      const away = distance(row.p, p);
      if (away >= nearest || away > reach) continue;
      const along = row.d[0] * d[0] + row.d[1] * d[1];
      if (Math.abs(along) < PARALLEL) continue;
      nearest = away;
      best = along > 0 ? row : { p: row.p, h: row.h, d: [-row.d[0], -row.d[1]] };
    }
  }
  return best;
}

const grow = (box: Box, by: number): Box => [box[0] - by, box[1] - by, box[2] + by, box[3] + by];
