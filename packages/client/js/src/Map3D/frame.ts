import { groundLoaded } from './groundFirst';
import { inSlices } from './slices';
import type { Work } from './slices';

/** A position `[lng, lat]`. */
export type LngLat = [number, number];

/** The maplibre-gl `Map` surface the 3D scene needs (works with v4 and v5). */
export interface SceneMap {
  addLayer(layer: object, beforeId?: string): unknown;
  addSource(id: string, source: object): unknown;
  addImage(id: string, image: unknown, options?: { pixelRatio?: number }): unknown;
  hasImage(id: string): boolean;
  getLayer(id: string): unknown;
  getLayersOrder(): string[];
  moveLayer(id: string, beforeId?: string): unknown;
  getSource(id: string): unknown;
  removeImage(id: string): unknown;
  removeLayer(id: string): unknown;
  removeSource(id: string): unknown;
  getStyle(): { layers?: SceneStyleLayer[] } | undefined;
  setLayoutProperty(id: string, name: string, value: unknown): unknown;
  setLayerZoomRange(id: string, minzoom: number, maxzoom: number): unknown;
  getZoom(): number;
  getBearing(): number;
  getPitch(): number;
  getPixelRatio(): number;
  setPixelRatio(ratio: number): unknown;
  isMoving(): boolean;
  getCenter(): { lng: number; lat: number };
  isStyleLoaded(): boolean | void;
  isSourceLoaded(id: string): boolean;
  on(event: string, listener: (event?: { sourceId?: string }) => void): unknown;
  off(event: string, listener: (event?: { sourceId?: string }) => void): unknown;
  triggerRepaint(): void;
  queryRenderedFeatures(options: { layers: string[] }): SceneFeature[];
  querySourceFeatures(
    source: string,
    options: { sourceLayer: string; filter?: unknown }
  ): SceneFeature[];
}

export interface SceneStyleLayer {
  id: string;
  type: string;
  source?: string;
  minzoom?: number;
  maxzoom?: number;
  paint?: Record<string, unknown>;
}

export interface SceneFeature {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates: unknown };
}

/** A vector tile feature as maplibre-gl keeps it behind a queried feature. */
interface RawFeature {
  _z?: number;
  _x?: number;
  _y?: number;
  extent?: number;
  loadGeometry?(): Array<Array<{ x: number; y: number }>>;
  bbox?(): number[];
}

function rawOf(feature: SceneFeature): RawFeature {
  return (
    (feature as unknown as { _vectorTileFeature?: RawFeature })._vectorTileFeature ??
    (feature as unknown as RawFeature)
  );
}

export interface TileId {
  z: number;
  x: number;
  y: number;
}

/** The tile a queried feature came from. */
export function tileOf(feature: SceneFeature): TileId | null {
  const { _z: z, _x: x, _y: y } = rawOf(feature);
  return z === undefined || x === undefined || y === undefined ? null : { z, x, y };
}

/**
 * A feature's lines (or points, as one-point lines) in mercator units. Reads the tile's own
 * integer coordinates when it can: converting to GeoJSON and back is most of the cost otherwise.
 */
export function mercatorLines(feature: SceneFeature): LngLat[][] {
  const raw = rawOf(feature);
  const tile = tileOf(feature);
  if (tile && raw.loadGeometry && raw.extent) {
    const { extent } = raw;
    const n = 2 ** tile.z;
    return raw
      .loadGeometry()
      .map(line =>
        line.map((p): LngLat => [(tile.x + p.x / extent) / n, (tile.y + p.y / extent) / n])
      );
  }
  const { type, coordinates } = feature.geometry;
  const toMercator = ([lng, lat]: LngLat): LngLat => [mercatorX(lng), mercatorY(lat)];
  if (type === 'Point') return [[toMercator(coordinates as LngLat)]];
  if (type === 'MultiPoint') return (coordinates as LngLat[]).map(p => [toMercator(p)]);
  if (type === 'LineString') return [(coordinates as LngLat[]).map(toMercator)];
  if (type === 'MultiLineString') {
    return (coordinates as LngLat[][]).map(line => line.map(toMercator));
  }
  return [];
}

/** A feature's bounds in mercator units, or `null` when they aren't cheap to get. */
export function mercatorBounds(feature: SceneFeature): [number, number, number, number] | null {
  const raw = rawOf(feature);
  const tile = tileOf(feature);
  if (!tile || !raw.bbox || !raw.extent) return null;
  const n = 2 ** tile.z;
  const [x0, y0, x1, y1] = raw.bbox();
  const { extent } = raw;
  return [
    (tile.x + x0 / extent) / n,
    (tile.y + y0 / extent) / n,
    (tile.x + x1 / extent) / n,
    (tile.y + y1 / extent) / n,
  ];
}

const SETTLE_MS = 150;
const MAX_WAIT_MS = 1000;
/** While the map keeps moving, moves smaller than this many meters or zoom levels can wait. */
const FAR_ENOUGH = { meters: 60, zoom: 0.3 };

/**
 * Run `update` shortly after the view or the tiles of `source` change, once they are loaded. It is
 * done in slices between frames; tiles may be gone by the time it goes on.
 *
 * `idle` alone is not enough: maplibre-gl can finish loading without another frame and then not
 * fire it, and a camera that follows a vehicle never lets the map go idle. For the vehicle, updates
 * come only every so many meters: each one reads all visible tiles.
 * @returns A function that stops it.
 */
export function onSettled(map: SceneMap, source: string, update: () => Work): () => void {
  let drop: (() => void) | null = null;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline = 0;
  let newTiles = true;
  let groundSeen = false;
  let last = { lng: 0, lat: 0, zoom: 0, turned: 0 };
  const turned = () => map.getBearing() + 1000 * map.getPitch();

  const moved = () => {
    const { lng, lat } = map.getCenter();
    const meters = 111_320 * Math.hypot(lng - last.lng, lat - last.lat);
    const zoom = Math.abs(map.getZoom() - last.zoom);
    return {
      any: meters + zoom > 0 || turned() !== last.turned,
      far: meters > FAR_ENOUGH.meters || zoom > FAR_ENOUGH.zoom,
    };
  };
  const work = function* (): Work {
    yield* update();
    drop = null;
    if (again) schedule();
    again = false;
  };
  const run = () => {
    timer = undefined;
    if (drop) {
      again = true;
      return;
    }
    if (!map.getSource(source) || !map.isSourceLoaded(source)) return;
    if (!groundSeen && !(groundSeen = groundLoaded(map))) return;
    const { any, far } = moved();
    if (!newTiles && !far && (map.isMoving() || !any)) return;
    newTiles = false;
    const { lng, lat } = map.getCenter();
    last = { lng, lat, zoom: map.getZoom(), turned: turned() };
    drop = inSlices(work());
  };
  const schedule = () => {
    const now = Date.now();
    if (timer === undefined) deadline = now + MAX_WAIT_MS;
    clearTimeout(timer);
    timer = setTimeout(run, Math.max(0, Math.min(SETTLE_MS, deadline - now)));
  };
  const onData = (event?: { sourceId?: string }) => {
    if (event?.sourceId !== source) {
      if (!groundSeen) schedule();
      return;
    }
    newTiles = true;
    schedule();
  };
  map.on('move', schedule);
  map.on('idle', schedule);
  map.on('sourcedata', onData);
  schedule();
  return () => {
    clearTimeout(timer);
    drop?.();
    map.off('move', schedule);
    map.off('idle', schedule);
    map.off('sourcedata', onData);
  };
}

const EARTH_CIRCUMFERENCE = 40075016.686;

/**
 * Local metres around an origin: x east, y south, z up. Vertices stay small enough for 32-bit
 * floats, so nothing jitters when the camera is close.
 */
export class LocalFrame {
  private readonly ox: number;
  private readonly oy: number;
  /** Mercator units per metre at the origin */
  private readonly unit: number;

  constructor(readonly origin: LngLat) {
    this.ox = mercatorX(origin[0]);
    this.oy = mercatorY(origin[1]);
    this.unit = 1 / (EARTH_CIRCUMFERENCE * Math.cos((origin[1] * Math.PI) / 180));
  }

  static fromMercator(x: number, y: number): LocalFrame {
    return new LocalFrame([x * 360 - 180, latitudeOf(y)]);
  }

  x(lng: number): number {
    return this.fromMercatorX(mercatorX(lng));
  }

  y(lat: number): number {
    return this.fromMercatorY(mercatorY(lat));
  }

  fromMercatorX(x: number): number {
    return (x - this.ox) / this.unit;
  }

  fromMercatorY(y: number): number {
    return (y - this.oy) / this.unit;
  }

  toLngLat(x: number, y: number): LngLat {
    const my = this.oy + y * this.unit;
    return [(this.ox + x * this.unit) * 360 - 180, latitudeOf(my)];
  }

  /** The map's view-projection matrix, for vertices in this frame. Computed in 64-bit. */
  matrix(renderArgs: unknown): Float32Array {
    const m = viewProjection(renderArgs);
    const out = new Float32Array(16);
    for (let r = 0; r < 4; r++) {
      out[r] = m[r] * this.unit;
      out[4 + r] = m[4 + r] * this.unit;
      out[8 + r] = m[8 + r] * this.unit;
      out[12 + r] = m[r] * this.ox + m[4 + r] * this.oy + m[12 + r];
    }
    return out;
  }
}

/** v3/v4 pass the matrix itself to a custom layer, v5 an object holding it. */
export function viewProjection(args: unknown): ArrayLike<number> {
  if ((args as ArrayLike<number>).length === 16) return args as ArrayLike<number>;
  return (args as { defaultProjectionData: { mainMatrix: ArrayLike<number> } })
    .defaultProjectionData.mainMatrix;
}

const latitudeOf = (y: number): number =>
  (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

function mercatorX(lng: number): number {
  return (lng + 180) / 360;
}

function mercatorY(lat: number): number {
  const sin = Math.sin((lat * Math.PI) / 180);
  return 0.5 - (0.25 * Math.log((1 + sin) / (1 - sin))) / Math.PI;
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string
): WebGLProgram {
  const program = gl.createProgram()!;
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`Gebeta 3D shader: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

export function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
