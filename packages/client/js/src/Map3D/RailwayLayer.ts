import { API } from '@gebeta/api';
import { BUILDINGS_3D_SOURCE_ID } from '@gebeta/core';
import { LocalFrame, createProgram, hexToRgb, tileOf } from './frame';
import type { SceneMap } from './frame';
import {
  BED_TOP,
  CARS,
  KIND,
  LINE_COLORS,
  RAIL_OFFSET,
  RAIL_VERTEX_BYTES,
  TRAIN_LENGTH,
  buildCarMesh,
  buildRailMesh,
  railColors,
  readRailway,
} from './railMesh';
import type { RailArea, RailMesh, Railway, RailwayData } from './railMesh';
import { ADDIS_TRIP, RouteLine, distanceAt, placeCars, planTrip, trainCount } from './railSchedule';
import type { Trip } from './railSchedule';
import { inSlices } from './slices';
import type { Work } from './slices';

/** Viaducts, tracks and trains show from this zoom (as the bridges do). */
export const RAILWAY_MIN_ZOOM = 15;
/** Thin parts (the contact wire) only from close by: further out they break up into dots. */
const WIRE_ZOOM = 16.4;
/** Frames per second while trains move in view: smooth enough at their speed, and half the work. */
const TRAIN_FPS = 30;
/** Origin of the local frame: the middle of Addis Ababa */
const ORIGIN: [number, number] = [38.7613, 9.0107];
/**
 * The rail is shown area by area, as the map's tiles arrive: zoom 14 tiles, about 2.4 km across.
 * Each area rises out of the ground like the buildings and landmarks do.
 */
const AREA_ZOOM = 14;
const RISE_MS = 450;
const ROADS = { source: 'roads', sourceLayer: 'transportation' };
/** Every tile in the city has some of these: they tell which tiles are loaded. */
const TILE_PROBE = [
  'in',
  ['get', 'class'],
  ['literal', ['primary', 'secondary', 'tertiary', 'minor']],
];
/** x, y, z, pitch, dx, dy, r, g, b */
const INSTANCE_FLOATS = 9;

const VERTEX = `#version 300 es
in vec3 a_position;
in vec3 a_normal;
in float a_kind;
in vec4 a_color;
in vec2 a_uv;
in vec4 a_place; // trains: centre of the car and its pitch
in vec2 a_dir;   // trains: the way the car faces
in vec3 a_stripe; // trains: the line's color
uniform mat4 u_matrix;
uniform vec3 u_sun; // x, y, 1 when drawing the shadow
uniform float u_cars;
uniform float u_grow; // 0 to 1 while an area rises
out vec3 v_color;
out vec2 v_uv;
out float v_light;
flat out int v_kind;
void main() {
  vec3 p = a_position;
  vec3 n = a_normal;
  vec3 c = a_color.rgb;
  if (u_cars > 0.5) {
    float cp = cos(a_place.w), sp = sin(a_place.w);
    vec2 right = vec2(-a_dir.y, a_dir.x);
    float forward = p.y * cp - p.z * sp;
    float up = p.y * sp + p.z * cp;
    p = vec3(a_place.xy + right * p.x + a_dir * forward, a_place.z + up);
    n = vec3(right * n.x + a_dir * n.y, n.z);
    if (int(a_kind + 0.5) == ${KIND.stripe}) c = a_stripe;
  }
  // The bridges' light: from the north-west (y points south), dimmer underneath.
  float k = 0.84 + 0.16 * dot(normalize(n.xy + 1e-5), vec2(-0.866, -0.5)) * (1.0 - abs(n.z));
  if (n.z < -0.3) k *= 0.78;
  if (n.z > 0.7) k = 0.9;
  v_light = k;
  v_color = c;
  v_uv = a_uv;
  v_kind = int(a_kind + 0.5);
  p.z *= u_grow;
  if (u_sun.z > 0.0) p = vec3(p.xy + max(p.z, 0.0) * u_sun.xy, 0.0);
  gl_Position = u_matrix * vec4(p, 1.0);
}`;

// Sleepers and rails are painted, not modelled: thinner than a pixel they fade to their average
// color instead of shimmering.
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 v_color;
in vec2 v_uv;
in float v_light;
flat in int v_kind;
uniform vec3 u_sleeper, u_rail;
uniform float u_shadow;
out vec4 color;
float band(float d, float width, float px) {
  return clamp((width * 0.5 - d) / px + 0.5, 0.0, 1.0) * min(1.0, width / px);
}
void main() {
  if (u_shadow > 0.5) { color = vec4(1.0); return; }
  vec3 c = v_color;
  if (v_kind == ${KIND.trackBed}) {
    float across = abs(v_uv.x), along = v_uv.y;
    float pa = max(fwidth(along), 1e-4), px = max(fwidth(v_uv.x), 1e-4);
    float sleeper = band(abs(mod(along, 0.6) - 0.3), 0.26, pa);
    sleeper = mix(sleeper, 0.43, clamp(pa / 0.4, 0.0, 1.0)) * step(across, 1.3);
    c = mix(c, u_sleeper, sleeper);
    float rail = band(abs(across - ${RAIL_OFFSET.toFixed(4)}), 0.075, px);
    c = mix(c, u_rail, rail);
  } else if (v_kind == ${KIND.glass}) {
    c = mix(c, vec3(0.72, 0.8, 0.9), 0.35 * smoothstep(0.86, 1.0, v_light));
  }
  color = vec4(c * v_light, 1.0);
}`;

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  triangles: number;
  lines: number;
}

interface GpuState {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
  rail: GpuMesh | null;
  cab: GpuMesh;
  middle: GpuMesh;
  /** Per-car data of the cabs and middle cars */
  cabInstances: WebGLBuffer;
  middleInstances: WebGLBuffer;
}

interface RunningRoute {
  line: RouteLine;
  trip: Trip;
  trains: number;
  color: [number, number, number];
  /** Seconds the first train is ahead of the clock, so lines and directions don't move in step */
  offset: number;
}

const loading = new Map<string, Promise<RailwayData>>();

function load(url: string): Promise<RailwayData> {
  if (!loading.has(url)) {
    const promise = fetch(url).then(response => {
      if (!response.ok) throw new Error(`${url} returned ${response.status}`);
      return response.json() as Promise<RailwayData>;
    });
    promise.catch(() => loading.delete(url));
    loading.set(url, promise);
  }
  return loading.get(url)!;
}

/**
 * The light rail in 3D: viaducts on columns, ramps, cuttings and tunnel mouths, tracks with
 * sleepers and rails, masts and the contact wire, platforms with canopies, and trains moving along
 * both lines. One mesh for what stands still, two instanced draws for the trains.
 */
export class RailwayLayer {
  readonly id = 'gebeta-railway-3d';
  private gpu: GpuState | null = null;
  private readonly frame = new LocalFrame(ORIGIN);
  private railway: Railway | null = null;
  private mesh: RailMesh | null = null;
  private routes: RunningRoute[] = [];
  private stopBuilding: (() => void) | null = null;
  private repaint: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;
  private cabData = new Float32Array(0);
  private middleData = new Float32Array(0);
  private carCount = { cab: 0, middle: 0 };
  private placedAt = -1;
  /** Areas whose map tiles are there, and when they started to rise (ms) */
  private readonly shown = new Map<string, number>();
  private areas: RailArea[] = [];
  private stopWatching: (() => void) | null = null;
  private readonly lineColors: Record<string, [number, number, number]>;

  constructor(
    private readonly map: SceneMap,
    private readonly theme: API.Map.Types.Buildings3DTheme = 'modern',
    private readonly options: API.Map.Types.Railway3DOptions = {}
  ) {
    const green = hexToRgb(options.lineColors?.green ?? LINE_COLORS.green);
    const blue = hexToRgb(options.lineColors?.blue ?? LINE_COLORS.blue);
    this.lineColors = { green, blue, both: green, depot: green };
  }

  attach(beforeId?: string): void {
    if (this.map.getLayer(this.id)) return;
    this.destroyed = false;
    this.map.addLayer(this.customLayer(), beforeId);
    this.stopWatching = this.watchTiles();
    const url = this.options.url ?? API.Map.Constants.BUILDINGS_3D.RAILWAY_URL;
    load(url)
      .then(data => {
        if (this.destroyed) return;
        this.railway = readRailway(data, this.frame);
        this.routes = this.railway.routes.map((route, i) => this.running(route, i));
        this.build();
      })
      .catch(error => console.warn('[Gebeta] railway:', error));
  }

  detach(): void {
    this.destroyed = true;
    this.stopBuilding?.();
    this.stopBuilding = null;
    this.stopWatching?.();
    this.stopWatching = null;
    this.shown.clear();
    clearTimeout(this.repaint);
    this.repaint = undefined;
    if (this.map.getLayer(this.id)) this.map.removeLayer(this.id);
  }

  private running(route: Railway['routes'][number], index: number): RunningRoute {
    const line = new RouteLine(route.points);
    // The front of the train runs from one train length in; it stops with its middle at the stop.
    const usable = Math.max(1, line.length - TRAIN_LENGTH);
    const stops = route.stops
      .map(s => s + TRAIN_LENGTH / 2 - TRAIN_LENGTH)
      .filter(s => s > 0 && s < usable);
    const trip = planTrip(usable, stops, ADDIS_TRIP);
    return {
      line,
      trip,
      trains: trainCount(line.length),
      color: this.lineColors[route.line],
      offset: trip.cycle * ((index * 0.37) % 1),
    };
  }

  private build(): void {
    const railway = this.railway;
    if (!railway) return;
    const colors = railColors(this.theme);
    const work = function* (this: RailwayLayer): Work {
      const mesh = yield* buildRailMesh(railway, colors, this.lineColors, this.areaOf);
      this.mesh = mesh;
      this.areas = mesh.areas;
      this.stopBuilding = null;
      this.map.triggerRepaint();
    }.call(this);
    this.stopBuilding = inSlices(work);
  }

  /** The area (a zoom 14 tile) a point in local metres is in. */
  private areaOf = (x: number, y: number): string => {
    const [lng, lat] = this.frame.toLngLat(x, y);
    const n = 2 ** AREA_ZOOM;
    const sin = Math.sin((lat * Math.PI) / 180);
    const tx = Math.floor(((lng + 180) / 360) * n);
    const ty = Math.floor((0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * n);
    return `${tx}/${ty}`;
  };

  /**
   * Look for newly loaded areas whenever road or building tiles arrive. Not in the shared work
   * queue: behind trees and bridges the rail would come seconds after the buildings.
   */
  private watchTiles(): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      timer = undefined;
      this.findLoadedAreas();
    };
    const soon = (event?: { sourceId?: string }) => {
      const id = event?.sourceId;
      if (id !== undefined && id !== ROADS.source && id !== BUILDINGS_3D_SOURCE_ID) return;
      timer ??= setTimeout(check, 100);
    };
    this.map.on('sourcedata', soon);
    this.map.on('idle', soon);
    soon();
    return () => {
      clearTimeout(timer);
      this.map.off('sourcedata', soon);
      this.map.off('idle', soon);
    };
  }

  /** Show the areas whose road tiles have loaded, once the buildings have too. */
  private findLoadedAreas(): void {
    if (this.map.getZoom() < RAILWAY_MIN_ZOOM - 0.5 || !this.map.getSource(ROADS.source)) return;
    if (!this.map.isSourceLoaded(ROADS.source)) return;
    const buildings = this.map.getSource(BUILDINGS_3D_SOURCE_ID);
    if (buildings && !this.map.isSourceLoaded(BUILDINGS_3D_SOURCE_ID)) return;
    const features = this.map.querySourceFeatures(ROADS.source, {
      sourceLayer: ROADS.sourceLayer,
      filter: TILE_PROBE,
    });
    const now = performance.now();
    let added = false;
    const seen = new Set<string>();
    for (const feature of features) {
      const tile = tileOf(feature);
      if (!tile || tile.z < AREA_ZOOM) continue;
      const shift = tile.z - AREA_ZOOM;
      const key = `${tile.x >> shift}/${tile.y >> shift}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!this.shown.has(key)) {
        this.shown.set(key, now);
        added = true;
      }
    }
    if (added) this.map.triggerRepaint();
  }

  /** 0 (not shown yet) to 1 (fully risen). */
  private grown(key: string, now: number): number {
    if (!this.map.getSource(ROADS.source)) return 1; // another style: nothing to wait for
    const since = this.shown.get(key);
    if (since === undefined) return 0;
    const t = Math.min(1, (now - since) / RISE_MS);
    return 1 - (1 - t) ** 3;
  }

  private customLayer() {
    return {
      id: this.id,
      type: 'custom',
      renderingMode: '3d',
      onAdd: (_map: unknown, gl: WebGL2RenderingContext) => {
        if (typeof gl.createVertexArray === 'function') this.gpu = this.createGpu(gl);
      },
      onRemove: () => this.release(),
      render: (_gl: unknown, args: unknown) => this.render(args),
    };
  }

  drawShadow(args: unknown, sun: [number, number]): void {
    this.draw(args, sun);
  }

  private render(args: unknown): void {
    const { gpu } = this;
    if (!gpu) return;
    const { gl } = gpu;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    this.draw(args);
    gl.enable(gl.BLEND);
  }

  private draw(args: unknown, sun?: [number, number]): void {
    const { gpu } = this;
    const zoom = this.map.getZoom();
    if (!gpu || zoom < RAILWAY_MIN_ZOOM) return;
    const { gl, uniforms } = gpu;
    if (this.mesh) {
      gpu.rail = upload(gl, gpu.program, gpu.rail, this.mesh);
      this.mesh = null; // the GPU has it now
    }
    const matrix = this.frame.matrix(args);
    gl.useProgram(gpu.program);
    gl.uniformMatrix4fv(uniforms.u_matrix, false, matrix);
    gl.uniform3f(uniforms.u_sun, sun?.[0] ?? 0, sun?.[1] ?? 0, sun ? 1 : 0);
    gl.uniform1f(uniforms.u_shadow, sun ? 1 : 0);
    const colors = railColors(this.theme);
    gl.uniform3fv(
      uniforms.u_sleeper,
      colors.sleeper.map(v => v / 255)
    );
    gl.uniform3fv(
      uniforms.u_rail,
      colors.rail.map(v => v / 255)
    );

    gl.uniform1f(uniforms.u_cars, 0);
    const now = performance.now();
    if (gpu.rail) {
      gl.bindVertexArray(gpu.rail.vao);
      let rising = false;
      for (const area of this.areas) {
        const grow = this.grown(area.key, now);
        if (grow <= 0) continue;
        rising ||= grow < 1;
        gl.uniform1f(uniforms.u_grow, Math.max(0.01, grow));
        const [first, count] = area.triangles;
        if (count) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
        const [line, lines] = area.lines;
        if (!sun && lines && zoom >= WIRE_ZOOM && grow === 1) {
          gl.drawElements(gl.LINES, lines, gl.UNSIGNED_INT, (gpu.rail.triangles + line) * 4);
        }
      }
      if (rising && !sun) this.map.triggerRepaint();
    }
    gl.uniform1f(uniforms.u_grow, 1);
    if (this.options.trains !== false && this.routes.length) {
      // The shadow pass comes first in a frame; both passes use the same positions.
      const clock = Date.now() / 1000;
      if (sun || clock - this.placedAt > 0.005) this.placeTrains(clock, gl, gpu);
      gl.uniform1f(uniforms.u_cars, 1);
      for (const [mesh, count] of [
        [gpu.cab, this.carCount.cab],
        [gpu.middle, this.carCount.middle],
      ] as const) {
        if (!count) continue;
        gl.bindVertexArray(mesh.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, mesh.triangles, gl.UNSIGNED_INT, 0, count);
      }
      if (!sun) this.keepMoving(matrix);
    }
    gl.bindVertexArray(null);
  }

  /** Where every car is at `now` (seconds), into the instance buffers. */
  private placeTrains(now: number, gl: WebGL2RenderingContext, gpu: GpuState): void {
    this.placedAt = now;
    const cabs: number[] = [];
    const middles: number[] = [];
    for (const route of this.routes) {
      const { line, trip, trains, color } = route;
      for (let k = 0; k < trains; k++) {
        const s = distanceAt(trip, now + route.offset + (k * trip.cycle) / trains);
        const head = TRAIN_LENGTH + s;
        const [front, middle, back] = placeCars(
          line,
          head,
          [CARS.cab, CARS.middle, CARS.cab],
          CARS.gap
        );
        // In the tunnel: not drawn (the map's ground hides nothing under it).
        if (middle.z < -0.3) continue;
        // Not before the rail under it has risen
        if (this.grown(this.areaOf(middle.x, middle.y), performance.now()) < 1) continue;
        const rgb = color.map(v => v / 255);
        const put = (to: number[], car: typeof front, reverse: boolean) =>
          to.push(
            car.x,
            car.y,
            car.z + BED_TOP,
            reverse ? -car.pitch : car.pitch,
            reverse ? -car.dx : car.dx,
            reverse ? -car.dy : car.dy,
            rgb[0],
            rgb[1],
            rgb[2]
          );
        put(cabs, front, false);
        put(cabs, back, true);
        put(middles, middle, false);
      }
    }
    this.cabData = new Float32Array(cabs);
    this.middleData = new Float32Array(middles);
    this.carCount = {
      cab: cabs.length / INSTANCE_FLOATS,
      middle: middles.length / INSTANCE_FLOATS,
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.cabInstances);
    gl.bufferData(gl.ARRAY_BUFFER, this.cabData, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.middleInstances);
    gl.bufferData(gl.ARRAY_BUFFER, this.middleData, gl.DYNAMIC_DRAW);
  }

  /** Ask for the next frame while a train is in view; nothing to do when none is. */
  private keepMoving(matrix: Float32Array): void {
    if (this.repaint !== undefined || !this.anyInView(matrix)) return;
    this.repaint = setTimeout(() => {
      this.repaint = undefined;
      if (!this.destroyed) this.map.triggerRepaint();
    }, 1000 / TRAIN_FPS);
  }

  private anyInView(m: Float32Array): boolean {
    const data = this.middleData;
    for (let i = 0; i < data.length; i += INSTANCE_FLOATS) {
      const [x, y, z] = [data[i], data[i + 1], data[i + 2]];
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (w <= 0) continue;
      const cx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
      const cy = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
      if (Math.abs(cx) < 1.3 && Math.abs(cy) < 1.3) return true;
    }
    return false;
  }

  private createGpu(gl: WebGL2RenderingContext): GpuState {
    const program = createProgram(gl, VERTEX, FRAGMENT);
    const uniforms = Object.fromEntries(
      ['u_matrix', 'u_sun', 'u_cars', 'u_grow', 'u_sleeper', 'u_rail', 'u_shadow'].map(name => [
        name,
        gl.getUniformLocation(program, name),
      ])
    );
    const colors = railColors(this.theme);
    const cabInstances = gl.createBuffer()!;
    const middleInstances = gl.createBuffer()!;
    const gpu: GpuState = {
      gl,
      program,
      uniforms,
      rail: null,
      cab: null as unknown as GpuMesh,
      middle: null as unknown as GpuMesh,
      cabInstances,
      middleInstances,
    };
    gpu.cab = upload(gl, program, null, buildCarMesh(true, colors), cabInstances);
    gpu.middle = upload(gl, program, null, buildCarMesh(false, colors), middleInstances);
    return gpu;
  }

  private release(): void {
    const { gpu } = this;
    if (!gpu) return;
    const { gl } = gpu;
    for (const mesh of [gpu.rail, gpu.cab, gpu.middle]) {
      if (!mesh) continue;
      gl.deleteVertexArray(mesh.vao);
      mesh.buffers.forEach(buffer => gl.deleteBuffer(buffer));
    }
    gl.deleteBuffer(gpu.cabInstances);
    gl.deleteBuffer(gpu.middleInstances);
    gl.deleteProgram(gpu.program);
    this.gpu = null;
    // A new context gets the mesh again.
    if (this.railway && !this.destroyed) this.build();
  }
}

/** A mesh into a vertex array, triangles first then lines in one index buffer. */
function upload(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  old: GpuMesh | null,
  mesh: RailMesh,
  instances?: WebGLBuffer
): GpuMesh {
  if (old) {
    gl.deleteVertexArray(old.vao);
    old.buffers.forEach(buffer => gl.deleteBuffer(buffer));
  }
  const vao = gl.createVertexArray()!;
  const [vertices, indices] = [gl.createBuffer()!, gl.createBuffer()!];
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
  const attribute = (
    name: string,
    size: number,
    type: number,
    normalized: boolean,
    stride: number,
    offset: number,
    divisor = 0
  ) => {
    const location = gl.getAttribLocation(program, name);
    if (location < 0) return;
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, type, normalized, stride, offset);
    gl.vertexAttribDivisor(location, divisor);
  };
  attribute('a_position', 3, gl.FLOAT, false, RAIL_VERTEX_BYTES, 0);
  attribute('a_normal', 3, gl.BYTE, true, RAIL_VERTEX_BYTES, 12);
  attribute('a_kind', 1, gl.UNSIGNED_BYTE, false, RAIL_VERTEX_BYTES, 15);
  attribute('a_color', 4, gl.UNSIGNED_BYTE, true, RAIL_VERTEX_BYTES, 16);
  attribute('a_uv', 2, gl.FLOAT, false, RAIL_VERTEX_BYTES, 20);
  if (instances) {
    const stride = INSTANCE_FLOATS * 4;
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    attribute('a_place', 4, gl.FLOAT, false, stride, 0, 1);
    attribute('a_dir', 2, gl.FLOAT, false, stride, 16, 1);
    attribute('a_stripe', 3, gl.FLOAT, false, stride, 24, 1);
  }
  const all = new Uint32Array(mesh.triangles.length + mesh.lines.length);
  all.set(mesh.triangles);
  all.set(mesh.lines, mesh.triangles.length);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, all, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return {
    vao,
    buffers: [vertices, indices],
    triangles: mesh.triangles.length,
    lines: mesh.lines.length,
  };
}
