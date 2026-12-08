import type { API } from '@gebeta/api';
import { HALF_WIDTH } from './bridgeNetwork';
import type { Bridge, DeckRow } from './bridgeNetwork';
import { hexToRgb } from './frame';
import { boundsOf, distance, distanceToLine, offset, overlaps } from './polyline';
import type { BridgeSpan } from './routeOnBridges';
import type { Point } from './polyline';

type Rgb = [number, number, number];

export const BRIDGE_PALETTES = {
  modern: {
    major: '#55575e',
    minor: '#65676e',
    side: '#e9e5e3',
    wall: '#fdfcfb',
    under: '#a09ca2',
    pier: '#d5d0cf',
    white: '#e9e9ec',
    yellow: '#e3b94a',
  },
  light: {
    major: '#9aabc0',
    minor: '#aab8c8',
    side: '#d9dde2',
    wall: '#eef0f3',
    under: '#a8afb8',
    pier: '#d2d6dc',
    white: '#ffffff',
    yellow: '#f3c246',
  },
  dark: {
    major: '#303748',
    minor: '#394154',
    side: '#7f8aa7',
    wall: '#97a2be',
    under: '#2a3140',
    pier: '#66718a',
    white: '#98a4bd',
    yellow: '#b39a5b',
  },
} as const;

const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary']);
const PARAPET = 0.75;
/** Depth of the deck's edge, and of the girder under its middle */
const EDGE = 0.45;
const GIRDER = 1.5;
/** Lower than this, the ramp stands on retaining walls instead of on columns. */
const SOLID = 2.6;
/** Meters over which parapets rise from the ground and the deck narrows from the road's width */
const PARAPET_START = 14;
export const FLARE = 26;
/** Towards the light: north-west, with y pointing south */
const LIGHT: Point = [-0.866, -0.5];

/**
 * Bytes per vertex: x, y, z as floats, RGBA as bytes, then as floats the meters right of the
 * centre line, the meters along it and half the width of the carriageway; then the direction to the
 * right as two shorts, the road class and how close to the ground end it is as bytes.
 */
export const BRIDGE_VERTEX_BYTES = 36;
/** Order of the road classes in the vertices. One more means: never widened. */
export const BRIDGE_CLASSES = Object.keys(HALF_WIDTH);
/** Alpha of deck vertices: the shader paints lane lines on them. */
const [ONE_WAY, TWO_WAY, PLAIN] = [0, 128, 255];

export interface BridgeMesh {
  vertices: ArrayBuffer;
  indices: Uint32Array;
}

/** Decks, parapets and piers as one mesh. */
export function* buildBridgeMesh(
  bridges: Bridge[],
  theme: API.Map.Types.Buildings3DTheme,
  options: API.Map.Types.Bridges3DOptions
): Generator<void, BridgeMesh, void> {
  const color = bridgeColors(theme, options);
  const { parapets = true, piers = true, laneLines = true } = options;
  const mesh = new MeshBuilder();
  const decks = bridges.map(bridge => ({
    bridge,
    box: boundsOf(bridge.rows.map(row => row.p)),
    line: bridge.rows.map(row => row.p),
  }));

  for (const { bridge, box: own } of decks) {
    yield;
    const { rows, roadClass, oneway, step } = bridge;
    const half = HALF_WIDTH[roadClass];
    const wallWidth = Math.min(0.3, half * 0.12);
    const inner = half - wallWidth;
    const top = MAJOR.has(roadClass) ? color.major : color.minor;
    const kind = laneLines && half >= 2.5 ? (oneway ? ONE_WAY : TWO_WAY) : PLAIN;
    mesh.roadClass = BRIDGE_CLASSES.indexOf(roadClass);

    const others = decks.filter(
      ({ bridge: other, box: [x0, y0, x1, y1] }) =>
        other !== bridge && overlaps(own, [x0 - 10, y0 - 10, x1 + 10, y1 + 10])
    );
    /** Where two decks merge there is no wall between them. */
    const merges = (row: DeckRow, right: number): boolean => {
      const p = offset(row.p, row.d, 0, right);
      return others.some(({ bridge: other, box, line }) => {
        const reach = HALF_WIDTH[other.roadClass] + 0.2;
        if (p[0] < box[0] - reach || p[0] > box[2] + reach) return false;
        if (p[1] < box[1] - reach || p[1] > box[3] + reach) return false;
        if (distanceToLine(p, line) > reach) return false;
        const nearest = other.rows.reduce((a, b) => (distance(p, b.p) < distance(p, a.p) ? b : a));
        return Math.abs(nearest.h - row.h) < 1.5;
      });
    };
    const walls = [-1, 1].map(side =>
      rows.map(row =>
        !parapets || merges(row, side * half)
          ? 0.02
          : 0.02 + PARAPET * smoothstep((row.toGround ?? Infinity) / PARAPET_START)
      )
    );

    for (let i = 0; i < rows.length - 1; i++) {
      const [a, b] = [rows[i], rows[i + 1]];
      mesh.strip(a, b, [-inner, 0, 0], [inner, 0, 0], top, top, {
        kind,
        along: [i * step, (i + 1) * step],
        half: inner,
      });
      const solid = Math.min(a.h, b.h) < SOLID;
      for (const side of [-1, 1]) {
        const [wa, wb] = [walls[(side + 1) / 2][i], walls[(side + 1) / 2][i + 1]];
        const [edge, face] = [side * half, side * inner];
        /** A face looking sideways: lit by the direction it has at each row, so curves are smooth. */
        const upright = (
          from: [number, number, number],
          to: [number, number, number],
          fill: Rgb,
          facing: number,
          k = 1
        ) => {
          const shade = ({ d }: DeckRow) => lit(fill, [-d[1] * facing, d[0] * facing], k);
          mesh.strip(a, b, from, to, shade(a), shade(b));
        };
        upright([face, 0, 0], [face, wa, wb], color.wall, -side);
        mesh.strip(a, b, [face, wa, wb], [edge, wa, wb], color.wall, color.wall);
        const [ea, eb] = [-Math.min(EDGE, a.h), -Math.min(EDGE, b.h)];
        upright([edge, wa, wb], [edge, ea, eb], color.side, side);
        if (solid) {
          const wall = side * (half - 0.12);
          upright([wall, ea, eb], [wall, -a.h, -b.h], color.pier, side, 0.92);
        } else {
          const [web, foot] = [side * half * 0.6, side * half * 0.5];
          mesh.strip(a, b, [edge, ea, eb], [web, -0.75, -0.75], color.side, color.side);
          upright([web, -0.75, -0.75], [foot, -GIRDER, -GIRDER], color.pier, side, 0.85);
        }
      }
      if (!solid) {
        const foot = half * 0.5;
        const [from, to] = [-GIRDER, -GIRDER];
        mesh.strip(a, b, [-foot, from, from], [foot, to, to], color.under, color.under);
      }
      // The wall the open span rests on.
      const before = i > 0 && Math.min(rows[i - 1].h, a.h) < SOLID;
      if (i > 0 && before !== solid) mesh.abutment(a, half - 0.12, color.under);
    }
    if (piers) bridge.piers.forEach(i => mesh.pier(rows[i], half, rows[i].h - GIRDER, color.pier));
  }
  return mesh.finish();
}

/** The same without pauses. */
export function createBridgeMesh(
  bridges: Bridge[],
  theme: API.Map.Types.Buildings3DTheme = 'modern',
  options: API.Map.Types.Bridges3DOptions = {}
): BridgeMesh {
  const work = buildBridgeMesh(bridges, theme, options);
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

type BridgeColors = Record<keyof (typeof BRIDGE_PALETTES)['modern'], Rgb>;

function bridgeColors(
  theme: API.Map.Types.Buildings3DTheme,
  { roadColor, structureColor }: API.Map.Types.Bridges3DOptions
): BridgeColors {
  const colors = Object.fromEntries(
    Object.entries(BRIDGE_PALETTES[theme]).map(([name, hex]) => [name, hexToRgb(hex)])
  ) as BridgeColors;
  if (roadColor) colors.major = colors.minor = hexToRgb(roadColor);
  if (structureColor) {
    const base = hexToRgb(structureColor);
    const shade = (k: number) => base.map(v => Math.min(255, Math.round(v * k))) as Rgb;
    Object.assign(colors, { side: base, wall: shade(1.1), pier: shade(0.9), under: shade(0.65) });
  }
  return colors;
}

const smoothstep = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

/** A route painted on the decks: a ribbon with darker edges. */
export function createRouteMesh(
  spans: BridgeSpan[],
  style: { color: string; outlineColor: string; width: number }
): BridgeMesh {
  const mesh = new MeshBuilder();
  const [color, edge] = [hexToRgb(style.color), hexToRgb(style.outlineColor)];
  const half = style.width / 2;
  for (const { rows } of spans) {
    for (let i = 0; i < rows.length - 1; i++) {
      const strip = (from: number, to: number, fill: Rgb) =>
        mesh.strip(rows[i], rows[i + 1], [from, 0.05, 0.05], [to, 0.05, 0.05], fill, fill);
      strip(-half, -half * 0.84, edge);
      strip(-half * 0.84, half * 0.84, color);
      strip(half * 0.84, half, edge);
    }
  }
  return mesh.finish();
}

function lit(color: Rgb, normal: Point, brightness = 1): Rgb {
  const k = brightness * (0.82 + 0.18 * (normal[0] * LIGHT[0] + normal[1] * LIGHT[1]));
  return color.map(v => Math.min(255, Math.round(v * k))) as Rgb;
}

/** Growable interleaved vertex and index buffers. */
class MeshBuilder {
  private buffer = new ArrayBuffer(BRIDGE_VERTEX_BYTES * 4096);
  private floats = new Float32Array(this.buffer);
  private bytes = new Uint8Array(this.buffer);
  private shorts = new Int16Array(this.buffer);
  private count = 0;
  /** Index in `BRIDGE_CLASSES` of what is being built; past the end, its width is fixed. */
  roadClass = BRIDGE_CLASSES.length;
  private readonly indices: number[] = [];

  /**
   * A quad between two rows. `from` and `to` are its long edges:
   * `[metres right of centre, height above deck at a, height above deck at b]`.
   */
  strip(
    a: DeckRow,
    b: DeckRow,
    from: [number, number, number],
    to: [number, number, number],
    colorA: Rgb,
    colorB: Rgb,
    road?: { kind: number; along: [number, number]; half: number }
  ): void {
    const base = this.count;
    const corner = (row: DeckRow, [right, up]: [number, number], end: 0 | 1) =>
      this.vertex(
        offset(row.p, row.d, 0, right),
        row.h + up,
        end ? colorB : colorA,
        row,
        right,
        road && [road.kind, road.along[end], road.half]
      );
    corner(a, [from[0], from[1]], 0);
    corner(a, [to[0], to[1]], 0);
    corner(b, [to[0], to[2]], 1);
    corner(b, [from[0], from[2]], 1);
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** A wall across the bridge, from the ground to the deck. */
  abutment(row: DeckRow, half: number, color: Rgb): void {
    const base = this.count;
    for (const [right, z] of [[-half, 0], [half, 0], [half, row.h - 0.1], [-half, row.h - 0.1]]) {
      this.vertex(offset(row.p, row.d, 0, right), z, color, row, right);
    } // prettier-ignore
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** A round column that spreads into a head as wide as the girder. */
  pier(row: DeckRow, half: number, height: number, color: Rgb): void {
    const radius = Math.min(0.75, half * 0.22);
    const rings = [
      { z: 0, across: radius },
      { z: Math.max(0.5, height - 1.6), across: radius },
      { z: Math.max(0.8, height - 0.7), across: half * 0.36 },
      { z: height, across: half * 0.5 },
    ];
    const sides = 12;
    const base = this.count;
    rings.forEach(({ z, across }, ring) => {
      for (let i = 0; i < sides; i++) {
        const angle = (i / sides) * Math.PI * 2;
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        const normal = offset([0, 0], row.d, c, s);
        // Darker under the deck, where little light gets.
        const shade = lit(color, normal, ring === 3 ? 0.78 : ring === 0 ? 1 : 0.94);
        this.vertex(offset(row.p, row.d, c * radius, s * across), z, shade, row, s * across);
        if (ring === 0) continue;
        const [a, b] = [(ring - 1) * sides + i, (ring - 1) * sides + ((i + 1) % sides)];
        this.indices.push(base + a, base + b, base + b + sides);
        this.indices.push(base + a, base + b + sides, base + a + sides);
      }
    });
  }

  finish(): BridgeMesh {
    return {
      vertices: this.buffer.slice(0, this.count * BRIDGE_VERTEX_BYTES),
      indices: new Uint32Array(this.indices),
    };
  }

  private vertex(
    p: Point,
    z: number,
    color: Rgb,
    row: DeckRow,
    right: number,
    [kind, along, half] = [PLAIN, 0, 0]
  ): void {
    if ((this.count + 1) * BRIDGE_VERTEX_BYTES > this.buffer.byteLength) {
      const grown = new ArrayBuffer(this.buffer.byteLength * 2);
      new Uint8Array(grown).set(this.bytes);
      this.buffer = grown;
      this.floats = new Float32Array(grown);
      this.bytes = new Uint8Array(grown);
      this.shorts = new Int16Array(grown);
    }
    const at = (this.count++ * BRIDGE_VERTEX_BYTES) / 4;
    this.floats[at] = p[0];
    this.floats[at + 1] = p[1];
    this.floats[at + 2] = z;
    this.bytes.set([color[0], color[1], color[2], kind], at * 4 + 12);
    this.floats[at + 4] = right;
    this.floats[at + 5] = along;
    this.floats[at + 6] = half;
    this.shorts[at * 2 + 14] = Math.round(-row.d[1] * 32767);
    this.shorts[at * 2 + 15] = Math.round(row.d[0] * 32767);
    const flare = 1 - smoothstep((row.toGround ?? Infinity) / FLARE);
    this.bytes.set([this.roadClass, Math.round(flare * 255), 0, 0], at * 4 + 32);
  }
}
