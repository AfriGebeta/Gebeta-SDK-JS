import { API } from '@gebeta/api';
import { NATURE_3D_SOURCE_ID, NATURE_3D_LAYER_IDS } from '@gebeta/core';
import { LocalFrame, createProgram, hexToRgb, mercatorLines, onSettled, tileOf } from './frame';
import type { LngLat, SceneMap, SceneStyleLayer } from './frame';
import type { Work } from './slices';
import { CROWN_CENTER, CROWN_HALF_HEIGHT, createTreeMesh } from './treeMesh';

/** Zoom at which 3D trees start to grow; below it the style's flat crowns are shown. */
export const TREES_MIN_ZOOM = 15.3;
const FULL_SIZE_ZOOM = 15.9;
/** Hard cap on trees drawn per frame, nearest tiles first. */
const DEFAULT_MAX_TREES = 12000;
/** Trees in tiles closer than this many meters get the detailed crown. */
const NEAR = 500;
/** x, y, crown radius, random seed */
const FLOATS_PER_TREE = 4;

const COLORS = {
  modern: { top: '#9ccf7c', bottom: '#5f9a52', trunk: '#a5806a' },
  light: { top: '#a5d99a', bottom: '#5fa56c', trunk: '#9a7b62' },
  dark: { top: '#34a68a', bottom: '#125c4e', trunk: '#7a4636' },
} as const;

/** @param faceted Flat facets like folded paper, instead of round crowns */
const vertexShader = (faceted: boolean) => `#version 300 es
in vec4 a_vertex;
in vec4 a_tree;
uniform mat4 u_matrix;
uniform float u_grow;
uniform vec3 u_sun; // x, y, 1 when drawing the shadow
uniform vec3 u_top, u_bottom, u_trunk;
${faceted ? 'flat ' : ''}out vec3 v_color;
void main() {
  float seed = a_tree.w;
  float angle = seed * 6.2832;
  float c = cos(angle), s = sin(angle);
  vec3 p = a_vertex.xyz;
  vec3 normal = normalize(vec3(p.xy, (p.z - ${CROWN_CENTER.toFixed(2)}) / ${CROWN_HALF_HEIGHT.toFixed(2)}));
  p.xy = mat2(c, s, -s, c) * p.xy;
  normal.xy = mat2(c, s, -s, c) * normal.xy;
  // Wide crowns stand for several trees: they spread, they don't turn into giants.
  float height = min(a_tree.z, 2.0 + a_tree.z * 0.45) * (0.85 + 0.35 * fract(seed * 7.3));
  vec3 world = vec3(a_tree.xy + p.xy * a_tree.z, p.z * height) ;
  world.z *= u_grow;
  if (u_sun.z > 0.0) world = vec3(world.xy + world.z * u_sun.xy, 0.0);
  // Sun from the north-west, as on buildings and bridges (y points south).
  float light = 0.5 + 0.5 * dot(normal, normalize(vec3(-0.55, -0.35, 0.76)));
  vec3 crown = mix(u_bottom, u_top, smoothstep(0.1, 0.95, light)) * (0.93 + 0.14 * fract(seed * 13.7));
  v_color = u_sun.z > 0.0 ? vec3(1.0) : mix(u_trunk, crown, a_vertex.w);
  gl_Position = u_matrix * vec4(world, 1.0);
}`;

const fragmentShader = (faceted: boolean) => `#version 300 es
precision mediump float;
${faceted ? 'flat ' : ''}in vec3 v_color;
out vec4 color;
void main() { color = vec4(v_color, 1.0); }`;

interface TileTrees {
  z: number;
  /** Mercator x, y and radius in meters per tree */
  trees: Float64Array;
  center: LngLat;
}

interface Batch {
  vao: WebGLVertexArrayObject;
  /** The same trees as simple crowns: a blurred shadow shows no detail. */
  shadow: { vao: WebGLVertexArrayObject; indexCount: number };
  instances: WebGLBuffer;
  indexCount: number;
  count: number;
}

export interface TreesLayerOptions extends API.Map.Types.Trees3DOptions {
  theme?: API.Map.Types.Buildings3DTheme;
}

/**
 * Trees as instanced 3D crowns: one small mesh on the GPU, 16 bytes per tree, two draw calls.
 *
 * The positions come from the style's own nature source, so nothing is downloaded twice and
 * requests are signed like every other tile.
 */
export class TreesLayer {
  readonly id = 'gebeta-trees-3d';
  private readonly maxTrees: number;
  private readonly scale: number;
  private readonly faceted: boolean;
  private readonly colors: { top: string; bottom: string; trunk: string };
  private tiles = new Map<string, TileTrees>();
  private frame: LocalFrame | null = null;
  private pending: { near: Float32Array; far: Float32Array } | null = null;
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private near: Batch | null = null;
  private far: Batch | null = null;
  private buffers: WebGLBuffer[] = [];
  private signature = '';
  private stop: (() => void) | null = null;

  constructor(
    private readonly map: SceneMap,
    options: TreesLayerOptions = {}
  ) {
    this.maxTrees = options.maxTrees ?? DEFAULT_MAX_TREES;
    this.scale = options.scale ?? 1;
    this.faceted = options.faceted ?? options.theme === 'dark';
    const defaults = COLORS[options.theme ?? 'modern'];
    this.colors = {
      top: options.color ?? defaults.top,
      bottom: options.shadeColor ?? defaults.bottom,
      trunk: options.trunkColor ?? defaults.trunk,
    };
  }

  attach(beforeId?: string): void {
    if (!this.map.getSource(NATURE_3D_SOURCE_ID) || this.map.getLayer(this.id)) return;
    this.map.addLayer(this.customLayer(), beforeId);
    const flat = this.flatLayer();
    if (flat) this.map.setLayerZoomRange(flat.id, flat.minzoom ?? 0, TREES_MIN_ZOOM + 0.2);
    this.stop = onSettled(this.map, NATURE_3D_SOURCE_ID, () => this.updateTrees());
  }

  detach(): void {
    this.stop?.();
    this.stop = null;
    if (this.map.getLayer(this.id)) this.map.removeLayer(this.id);
    const flat = this.flatLayer();
    if (flat) this.map.setLayerZoomRange(flat.id, flat.minzoom ?? 0, 24);
    this.tiles.clear();
    this.signature = '';
  }

  private flatLayer(): SceneStyleLayer | undefined {
    return this.map.getStyle()?.layers?.find(layer => layer.id === NATURE_3D_LAYER_IDS.treesFlat);
  }

  /** Collect the trees of the tiles in view. Each tile is decoded once. */
  private *updateTrees(): Work {
    if (this.map.getZoom() < TREES_MIN_ZOOM - 0.3) {
      if (this.tiles.size) {
        this.tiles.clear();
        this.signature = '';
        this.pending = { near: new Float32Array(0), far: new Float32Array(0) };
      }
      return;
    }
    const features = this.map.querySourceFeatures(NATURE_3D_SOURCE_ID, { sourceLayer: 'tree' });
    const next = new Map<string, TileTrees>();
    const fresh = new Map<string, { z: number; trees: number[] }>();
    yield;
    let n = 0;
    for (const feature of features) {
      if (++n % 500 === 0) yield;
      const tile = tileOf(feature);
      if (!tile) continue;
      const key = `${tile.z}/${tile.x}/${tile.y}`;
      const known = this.tiles.get(key);
      if (known) {
        next.set(key, known);
        continue;
      }
      let entry = fresh.get(key);
      if (!entry) fresh.set(key, (entry = { z: tile.z, trees: [] }));
      const radius = Number(feature.properties.r) || 3;
      for (const [[x, y]] of mercatorLines(feature)) entry.trees.push(x, y, radius);
    }
    fresh.forEach(({ z, trees }, key) =>
      next.set(key, { z, trees: new Float64Array(trees), center: centerOf(trees) })
    );
    this.tiles = next;

    const signature = [...next.keys()].sort().join();
    if (signature === this.signature) return;
    this.signature = signature;
    yield;
    this.fill();
    this.map.triggerRepaint();
  }

  private fill(): void {
    const { lng, lat } = this.map.getCenter();
    const frame = (this.frame = new LocalFrame([lng, lat]));
    const distance = (tile: TileTrees) =>
      Math.hypot(frame.fromMercatorX(tile.center[0]), frame.fromMercatorY(tile.center[1]));
    const tiles = [...this.tiles.values()].sort((a, b) => distance(a) - distance(b));
    const maxZoom = Math.max(...tiles.map(tile => tile.z));

    const near: number[] = [];
    const far: number[] = [];
    let budget = this.maxTrees;
    for (const tile of tiles) {
      const detailed = tile.z === maxZoom && distance(tile) < NEAR;
      const target = detailed ? near : far;
      const { trees } = tile;
      for (let i = 0; i < trees.length && budget > 0; i += 3, budget--) {
        // Seeded by position, so a tree looks the same every time its tile comes back.
        const seed = Math.abs(Math.sin(trees[i] * 3.29e7 + trees[i + 1] * 1.72e7) * 43758.5) % 1;
        target.push(
          frame.fromMercatorX(trees[i]),
          frame.fromMercatorY(trees[i + 1]),
          trees[i + 2] * this.scale,
          seed
        );
      }
      if (budget <= 0) break;
    }
    this.pending = { near: new Float32Array(near), far: new Float32Array(far) };
  }

  private customLayer() {
    return {
      id: this.id,
      type: 'custom',
      renderingMode: '3d',
      onAdd: (_map: unknown, gl: WebGL2RenderingContext) => this.onAdd(gl),
      onRemove: () => this.onRemove(),
      render: (_gl: unknown, args: unknown) => this.render(args),
    };
  }

  private onAdd(gl: WebGL2RenderingContext): void {
    if (typeof gl.createVertexArray !== 'function') return; // WebGL 1: flat crowns stay
    this.gl = gl;
    this.program = createProgram(gl, vertexShader(this.faceted), fragmentShader(this.faceted));
    for (const name of ['u_matrix', 'u_grow', 'u_sun', 'u_top', 'u_bottom', 'u_trunk']) {
      this.uniforms[name] = gl.getUniformLocation(this.program, name);
    }
    this.near = this.createBatch(gl, this.program, 1);
    this.far = this.createBatch(gl, this.program, 0);
  }

  private createBatch(gl: WebGL2RenderingContext, program: WebGLProgram, detail: 0 | 1): Batch {
    const instances = gl.createBuffer()!;
    this.buffers.push(instances);
    const crown = this.createCrown(gl, program, detail, instances);
    const shadow = detail ? this.createCrown(gl, program, 0, instances) : crown;
    return { ...crown, shadow, instances, count: 0 };
  }

  private createCrown(
    gl: WebGL2RenderingContext,
    program: WebGLProgram,
    detail: 0 | 1,
    instances: WebGLBuffer
  ): { vao: WebGLVertexArrayObject; indexCount: number } {
    const mesh = createTreeMesh(detail, this.faceted);
    const vao = gl.createVertexArray()!;
    const [vertices, indices] = [gl.createBuffer()!, gl.createBuffer()!];
    this.buffers.push(vertices, indices);
    const vertex = gl.getAttribLocation(program, 'a_vertex');
    const tree = gl.getAttribLocation(program, 'a_tree');

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(vertex);
    gl.vertexAttribPointer(vertex, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    gl.enableVertexAttribArray(tree);
    gl.vertexAttribPointer(tree, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(tree, 1);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, indexCount: mesh.indices.length };
  }

  private onRemove(): void {
    const { gl } = this;
    if (!gl) return;
    this.buffers.forEach(buffer => gl.deleteBuffer(buffer));
    for (const batch of [this.near, this.far]) {
      if (!batch) continue;
      gl.deleteVertexArray(batch.vao);
      gl.deleteVertexArray(batch.shadow.vao);
    }
    gl.deleteProgram(this.program);
    this.buffers = [];
    this.near = this.far = this.program = this.gl = null;
  }

  drawShadow(args: unknown, sun: [number, number]): void {
    this.draw(args, sun);
  }

  private render(args: unknown): void {
    const { gl } = this;
    if (!gl) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    this.draw(args);
    gl.enable(gl.BLEND);
  }

  private draw(args: unknown, sun?: [number, number]): void {
    const { gl, program, near, far, frame, uniforms, colors } = this;
    const zoom = this.map.getZoom();
    if (!gl || !program || !near || !far || !frame || zoom < TREES_MIN_ZOOM) return;
    if (this.pending) {
      this.upload(gl, near, this.pending.near);
      this.upload(gl, far, this.pending.far);
      this.pending = null;
    }
    if (near.count + far.count === 0) return;

    const t = Math.min(1, (zoom - TREES_MIN_ZOOM) / (FULL_SIZE_ZOOM - TREES_MIN_ZOOM));
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.u_matrix, false, frame.matrix(args));
    gl.uniform1f(uniforms.u_grow, 0.05 + 0.95 * t);
    gl.uniform3f(uniforms.u_sun, sun?.[0] ?? 0, sun?.[1] ?? 0, sun ? 1 : 0);
    for (const part of ['top', 'bottom', 'trunk'] as const) {
      gl.uniform3fv(
        uniforms[`u_${part}`],
        hexToRgb(colors[part]).map(v => v / 255)
      );
    }
    for (const batch of [near, far]) {
      if (!batch.count) continue;
      const { vao, indexCount } = sun ? batch.shadow : batch;
      gl.bindVertexArray(vao);
      gl.drawElementsInstanced(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0, batch.count);
    }
    gl.bindVertexArray(null);
  }

  private upload(gl: WebGL2RenderingContext, batch: Batch, data: Float32Array): void {
    gl.bindBuffer(gl.ARRAY_BUFFER, batch.instances);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    batch.count = data.length / FLOATS_PER_TREE;
  }
}

function centerOf(trees: number[]): LngLat {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < trees.length; i += 3) {
    west = Math.min(west, trees[i]);
    east = Math.max(east, trees[i]);
    south = Math.min(south, trees[i + 1]);
    north = Math.max(north, trees[i + 1]);
  }
  return [(west + east) / 2, (south + north) / 2];
}
