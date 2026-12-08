import type { API } from '@gebeta/api';
import {
  BRIDGE_CLASSES,
  BRIDGE_PALETTES,
  BRIDGE_VERTEX_BYTES,
  buildBridgeMesh,
  createRouteMesh,
} from './bridgeMesh';
import type { BridgeMesh } from './bridgeMesh';
import { DEFAULT_BRIDGE_OPTIONS, HALF_WIDTH, shapeBridges } from './bridgeNetwork';
import type { Bridge, RoadPiece } from './bridgeNetwork';
import {
  LocalFrame,
  createProgram,
  mercatorBounds,
  mercatorLines,
  onSettled,
  tileOf,
  hexToRgb,
} from './frame';
import type { LngLat, SceneFeature, SceneMap, TileId } from './frame';
import { routeOnBridges } from './routeOnBridges';
import type { BridgeSpan } from './routeOnBridges';
import { boundsOf, clipLine, lineLength, overlaps } from './polyline';
import type { Box, Point } from './polyline';
import { metersPerPixel, roadWidth } from './roadWidth';
import type { Work } from './slices';

export const BRIDGES_MIN_ZOOM = 15;
const ROADS = { source: 'roads', sourceLayer: 'transportation' };
/** Flat bridge drawings in the 3D style; the decks replace them from BRIDGES_MIN_ZOOM. */
const FLAT_BRIDGE = /^(road|lane|edge-line)-.*-bridge$|^bridge-railing-/;
const IS_BRIDGE = ['==', ['get', 'brunnel'], 'bridge'];
/** One of these is in every tile of a city, so they tell which tiles are loaded. */
const TILE_PROBE_CLASSES = ['primary', 'secondary', 'tertiary'];
const AT_GROUND = ['!', ['in', ['get', 'brunnel'], ['literal', ['bridge', 'tunnel']]]];

/** Decks in the air stay close to their real width, so neighbours don't run into each other. */
const MAX_WIDEN = 1.25;

const VERTEX = `#version 300 es
in vec3 a_position;
in vec4 a_color; // a: 1 plain, 0.5 two-way deck, 0 one-way deck
in vec3 a_road; // meters right of the centre, meters along, half width between the parapets
in vec2 a_right; // unit vector to the right
in vec2 a_class; // road class, 1 at the ground end
uniform mat4 u_matrix;
// How much wider the map draws each class of road than it is. The deck starts at that width.
uniform float u_widen[${BRIDGE_CLASSES.length + 1}];
uniform vec3 u_sun; // x, y, 1 when drawing the shadow
out vec4 v_color;
out vec3 v_road;
void main() {
  v_color = u_sun.z > 0.0 ? vec4(1.0) : a_color;
  v_road = a_road;
  float widen = u_widen[int(a_class.x + 0.5)];
  widen = mix(min(widen, ${MAX_WIDEN.toFixed(2)}), widen, a_class.y / 255.0);
  vec3 p = a_position;
  p.xy += a_right * a_road.x * (widen - 1.0);
  if (u_sun.z > 0.0) p = vec3(p.xy + p.z * u_sun.xy, 0.0);
  gl_Position = u_matrix * vec4(p, 1.0);
}`;

// Lines thinner than a pixel get fainter instead of breaking up into dots.
const FRAGMENT = `#version 300 es
precision highp float;
in vec4 v_color;
in vec3 v_road;
uniform vec3 u_white, u_yellow;
out vec4 color;
float stripe(float x, float width) {
  float px = max(fwidth(v_road.x), 0.001);
  return clamp((width * 0.5 - abs(x)) / px + 0.5, 0.0, 1.0) * min(1.0, width / px);
}
void main() {
  vec3 c = v_color.rgb;
  if (v_color.a < 0.75) {
    float x = v_road.x, half_ = v_road.z;
    float white = stripe(abs(x) - (half_ - 0.35), 0.16);
    float px = fwidth(v_road.y);
    float dash = smoothstep(0.0, max(px, 0.05), 1.5 - abs(mod(v_road.y, 9.0) - 4.5));
    dash = mix(dash, 0.33, clamp(px / 4.0, 0.0, 1.0));
    if (v_color.a < 0.25) {
      if (half_ > 3.0) white = max(white, stripe(abs(x) - half_ / 3.0, 0.16) * dash);
      else white = max(white, stripe(x, 0.16) * dash);
    } else {
      c = mix(c, u_yellow, stripe(abs(x) - 0.14, 0.12));
      if (half_ > 3.0) white = max(white, stripe(abs(x) - half_ / 2.0, 0.16) * dash);
    }
    c = mix(c, u_white, white);
  }
  color = vec4(c, 1.0);
}`;

interface GpuState {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
  decks: GpuMesh;
  route: GpuMesh;
}

interface GpuMesh {
  vao: WebGLVertexArrayObject;
  vertices: WebGLBuffer;
  indices: WebGLBuffer;
  indexCount: number;
}

/** Roads further than this many meters from every bridge can't affect one. */
const NEAR_BRIDGE = 20;

/** Bridges as sloped 3D decks with ramps, parapets, lane markings and piers. */
export class BridgesLayer {
  readonly id = 'gebeta-bridges-3d';
  private gpu: GpuState | null = null;
  private frame: LocalFrame | null = null;
  private bridges: Bridge[] = [];
  private mesh: BridgeMesh | null = null;
  private routeMesh: BridgeMesh | null = null;
  private signature = '';
  private stop: (() => void) | null = null;
  private hidden: Array<{ id: string; minzoom: number; maxzoom: number }> = [];

  constructor(
    private readonly map: SceneMap,
    private readonly theme: API.Map.Types.Buildings3DTheme = 'modern',
    private readonly options: API.Map.Types.Bridges3DOptions = {}
  ) {}

  attach(beforeId?: string): void {
    if (!this.map.getSource(ROADS.source) || this.map.getLayer(this.id)) return;
    const flat = (this.map.getStyle()?.layers ?? []).filter(layer => FLAT_BRIDGE.test(layer.id));
    // Other styles draw bridges as part of the roads: a deck would float over its own flat copy.
    if (flat.length === 0) return;

    this.map.addLayer(this.customLayer(), beforeId);
    if (!this.gpu) return; // WebGL 1: keep the flat bridges
    this.hidden = flat.map(({ id, minzoom = 0, maxzoom = 24 }) => ({ id, minzoom, maxzoom }));
    for (const { id, minzoom } of this.hidden) {
      this.map.setLayerZoomRange(id, Math.min(minzoom, BRIDGES_MIN_ZOOM), BRIDGES_MIN_ZOOM);
    }
    this.stop = onSettled(this.map, ROADS.source, () => this.update());
  }

  detach(): void {
    this.stop?.();
    this.stop = null;
    if (this.map.getLayer(this.id)) this.map.removeLayer(this.id);
    for (const { id, minzoom, maxzoom } of this.hidden) {
      if (this.map.getLayer(id)) this.map.setLayerZoomRange(id, minzoom, maxzoom);
    }
    this.hidden = [];
    this.signature = '';
    this.bridges = [];
    this.frame = null;
  }

  /** Changes whenever other bridges are shown: time to call `showRoute` again. */
  get version(): unknown {
    return this.frame;
  }

  /** Paint a route on the decks it runs over. `null` removes it. */
  showRoute(
    line: LngLat[] | null,
    style = { color: '#0a7cff', outlineColor: '#0a50c8', width: 6 }
  ): BridgeSpan[] {
    const { frame } = this;
    const spans =
      line && frame
        ? routeOnBridges(
            this.bridges,
            line.map(([lng, lat]): Point => [frame.x(lng), frame.y(lat)])
          )
        : [];
    this.routeMesh = createRouteMesh(spans, style);
    this.map.triggerRepaint();
    return spans;
  }

  /** Rebuild the decks when other bridges came into view. Nothing to do on most moves. */
  private *update(): Work {
    if (this.map.getZoom() < BRIDGES_MIN_ZOOM - 0.3) return;
    const probe = this.map.querySourceFeatures(ROADS.source, {
      sourceLayer: ROADS.sourceLayer,
      filter: ['any', IS_BRIDGE, ['in', ['get', 'class'], ['literal', TILE_PROBE_CLASSES]]],
    });
    const signature = tileKeys(probe);
    if (signature === this.signature) return;
    yield;
    const bridges = probe.filter(feature => feature.properties.brunnel === 'bridge');

    const { lng, lat } = this.map.getCenter();
    const frame = new LocalFrame([lng, lat]);
    const tiles = new Map<string, Box>();
    const decks = (yield* toPieces(bridges, frame, tiles)).filter(
      piece => piece.roadClass in HALF_WIDTH
    );
    const near = decks.map(piece => grow(boundsOf(piece.line), NEAR_BRIDGE));
    yield;
    const atGround = yield* toPieces(
      this.map.querySourceFeatures(ROADS.source, {
        sourceLayer: ROADS.sourceLayer,
        filter: AT_GROUND,
      }),
      frame,
      tiles,
      near
    );
    const roads = atGround.filter(piece => piece.roadClass in HALF_WIDTH);
    const rails = atGround.filter(piece => /^(rail|transit)$/.test(piece.roadClass));
    yield;
    const shapes = yield* shapeBridges(
      decks,
      roads,
      [...roads, ...rails].map(piece => piece.line),
      [...tiles.values()],
      {
        ...DEFAULT_BRIDGE_OPTIONS,
        deckHeight: this.options.height ?? DEFAULT_BRIDGE_OPTIONS.deckHeight,
        rampLength: this.options.rampLength ?? DEFAULT_BRIDGE_OPTIONS.rampLength,
      }
    );
    const mesh = yield* buildBridgeMesh(shapes, this.theme, this.options);
    // All at once: frame, shapes and mesh belong together.
    this.signature = signature;
    this.bridges = shapes;
    this.mesh = mesh;
    // Its vertices were relative to the old frame.
    this.routeMesh = createRouteMesh([], { color: '#000000', outlineColor: '#000000', width: 0 });
    this.frame = frame;
    this.map.triggerRepaint();
  }

  private customLayer() {
    return {
      id: this.id,
      type: 'custom',
      renderingMode: '3d',
      onAdd: (_map: unknown, gl: WebGL2RenderingContext) => {
        if (typeof gl.createVertexArray === 'function') this.gpu = createGpuState(gl);
      },
      onRemove: () => {
        if (!this.gpu) return;
        const { gl, program, decks, route } = this.gpu;
        gl.deleteProgram(program);
        for (const { vao, vertices, indices } of [decks, route]) {
          gl.deleteVertexArray(vao);
          gl.deleteBuffer(vertices);
          gl.deleteBuffer(indices);
        }
        this.gpu = null;
      },
      render: (_gl: unknown, args: unknown) => this.render(args),
    };
  }

  drawShadow(args: unknown, sun: [number, number]): void {
    this.draw(args, sun);
  }

  private render(args: unknown): void {
    if (!this.gpu) return;
    const { gl } = this.gpu;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    this.draw(args);
    gl.enable(gl.BLEND);
  }

  private draw(args: unknown, sun?: [number, number]): void {
    const { gpu, frame } = this;
    if (!gpu || !frame || this.map.getZoom() < BRIDGES_MIN_ZOOM) return;
    const { gl, uniforms } = gpu;
    // Once the GPU has a mesh there is no need to keep it.
    if (this.mesh) upload(gl, gpu.decks, this.mesh);
    if (this.routeMesh) upload(gl, gpu.route, this.routeMesh);
    this.mesh = this.routeMesh = null;
    if (gpu.decks.indexCount) {
      const { white, yellow } = BRIDGE_PALETTES[this.theme];
      gl.useProgram(gpu.program);
      gl.uniformMatrix4fv(uniforms.u_matrix, false, frame.matrix(args));
      gl.uniform3f(uniforms.u_sun, sun?.[0] ?? 0, sun?.[1] ?? 0, sun ? 1 : 0);
      const scale = metersPerPixel(this.map.getZoom(), this.map.getCenter().lat);
      const widen = BRIDGE_CLASSES.map(roadClass =>
        clamp(
          (roadWidth(roadClass, this.map.getZoom()) * scale) / (2 * HALF_WIDTH[roadClass]),
          1,
          3
        )
      );
      gl.uniform1fv(uniforms.u_widen, [...widen, 1]);
      gl.uniform3fv(
        uniforms.u_white,
        hexToRgb(white).map(v => v / 255)
      );
      gl.uniform3fv(
        uniforms.u_yellow,
        hexToRgb(yellow).map(v => v / 255)
      );
      gl.bindVertexArray(gpu.decks.vao);
      gl.drawElements(gl.TRIANGLES, gpu.decks.indexCount, gl.UNSIGNED_INT, 0);
      if (gpu.route.indexCount && !sun) {
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-2, -2);
        gl.bindVertexArray(gpu.route.vao);
        gl.drawElements(gl.TRIANGLES, gpu.route.indexCount, gl.UNSIGNED_INT, 0);
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
    }
    gl.bindVertexArray(null);
  }
}

function createGpuState(gl: WebGL2RenderingContext): GpuState {
  const program = createProgram(gl, VERTEX, FRAGMENT);
  const uniforms = Object.fromEntries(
    ['u_matrix', 'u_sun', 'u_widen', 'u_white', 'u_yellow'].map(name => [
      name,
      gl.getUniformLocation(program, name),
    ])
  );
  return {
    gl,
    program,
    uniforms,
    decks: createGpuMesh(gl, program),
    route: createGpuMesh(gl, program),
  };
}

function upload(gl: WebGL2RenderingContext, to: GpuMesh, mesh: BridgeMesh): void {
  gl.bindVertexArray(to.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, to.vertices);
  gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
  to.indexCount = mesh.indices.length;
}

function createGpuMesh(gl: WebGL2RenderingContext, program: WebGLProgram): GpuMesh {
  const vao = gl.createVertexArray()!;
  const [vertices, indices] = [gl.createBuffer()!, gl.createBuffer()!];
  const position = gl.getAttribLocation(program, 'a_position');
  const color = gl.getAttribLocation(program, 'a_color');
  const road = gl.getAttribLocation(program, 'a_road');
  const right = gl.getAttribLocation(program, 'a_right');
  const roadClass = gl.getAttribLocation(program, 'a_class');
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 3, gl.FLOAT, false, BRIDGE_VERTEX_BYTES, 0);
  gl.enableVertexAttribArray(color);
  gl.vertexAttribPointer(color, 4, gl.UNSIGNED_BYTE, true, BRIDGE_VERTEX_BYTES, 12);
  gl.enableVertexAttribArray(road);
  gl.vertexAttribPointer(road, 3, gl.FLOAT, false, BRIDGE_VERTEX_BYTES, 16);
  gl.enableVertexAttribArray(right);
  gl.vertexAttribPointer(right, 2, gl.SHORT, true, BRIDGE_VERTEX_BYTES, 28);
  gl.enableVertexAttribArray(roadClass);
  gl.vertexAttribPointer(roadClass, 2, gl.UNSIGNED_BYTE, false, BRIDGE_VERTEX_BYTES, 32);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bindVertexArray(null);
  return { vao, vertices, indices, indexCount: 0 };
}

function tileKeys(features: SceneFeature[]): string {
  const keys = new Set<string>();
  for (const feature of features) {
    const tile = tileOf(feature);
    keys.add(tile ? `${tile.z}/${tile.x}/${tile.y}` : '');
  }
  return [...keys].sort().join();
}

/**
 * Features as lines in local meters, each clipped to its own tile: tiles overlap their neighbours
 * by a margin, which would give every bridge at a seam a second deck.
 * @param tiles Collects the extent of every tile seen
 * @param near Skip features outside all of these boxes
 */
function* toPieces(
  features: SceneFeature[],
  frame: LocalFrame,
  tiles: Map<string, Box>,
  near?: Box[]
): Generator<void, RoadPiece[], void> {
  const pieces: RoadPiece[] = [];
  let n = 0;
  for (const feature of features) {
    if (++n % 200 === 0) yield;
    const tile = tileOf(feature);
    let box: Box | undefined;
    if (tile) {
      const key = `${tile.z}/${tile.x}/${tile.y}`;
      box = tiles.get(key);
      if (!box) tiles.set(key, (box = tileBox(tile, frame)));
    }
    if (near) {
      const bounds = mercatorBounds(feature);
      if (bounds) {
        const local = toLocalBox(bounds, frame);
        if (!near.some(other => overlaps(other, local))) continue;
      }
    }
    const { class: roadClass, oneway } = feature.properties;
    for (const line of mercatorLines(feature)) {
      const local = line.map(([x, y]): Point => [frame.fromMercatorX(x), frame.fromMercatorY(y)]);
      for (const part of box ? clipLine(local, box) : [local]) {
        if (part.length < 2 || lineLength(part) < 0.5) continue;
        pieces.push({
          line: part,
          roadClass: String(roadClass),
          oneway: Math.abs(Number(oneway)) === 1,
        });
      }
    }
  }
  return pieces;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const grow = (box: Box, by: number): Box => [box[0] - by, box[1] - by, box[2] + by, box[3] + by];

const toLocalBox = ([x0, y0, x1, y1]: Box, frame: LocalFrame): Box => [
  frame.fromMercatorX(x0),
  frame.fromMercatorY(y0),
  frame.fromMercatorX(x1),
  frame.fromMercatorY(y1),
];

function tileBox({ z, x, y }: TileId, frame: LocalFrame): Box {
  const n = 2 ** z;
  return toLocalBox([x / n, y / n, (x + 1) / n, (y + 1) / n], frame);
}
