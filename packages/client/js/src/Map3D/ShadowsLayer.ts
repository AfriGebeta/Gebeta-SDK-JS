import { API } from '@gebeta/api';
import { BUILDINGS_3D_LAYER_IDS, BUILDINGS_3D_SOURCE_ID, NATURE_3D_LAYER_IDS } from '@gebeta/core';
import { LocalFrame, createProgram, hexToRgb, mercatorLines, onSettled, tileOf } from './frame';
import type { SceneFeature, SceneMap, TileId } from './frame';
import type { Work } from './slices';

const MIN_ZOOM = 15;
const FULL_ZOOM = 15.8;
/** Where the top of something 1 m high throws its shadow, in meters east and south. */
export const SUN: [number, number] = [0.62, 0.44];
/** Shadows fade out between these distances from the view centre, in meters. */
const FADE: [number, number] = [900, 1500];
/** Size of the mask relative to the canvas. Half is enough: the edges are blurred anyway. */
const MASK_SCALE = 0.5;

const COLORS = {
  modern: { color: '#3a3142', strength: 0.3 },
  light: { color: '#33435c', strength: 0.26 },
  dark: { color: '#0b1a3a', strength: 0.5 },
} as const;

const FLAT_SHADOWS = [BUILDINGS_3D_LAYER_IDS.shadow, NATURE_3D_LAYER_IDS.treesShadow];

const CASTER_VERTEX = `#version 300 es
in vec3 a_position;
uniform mat4 u_matrix;
uniform vec2 u_sun, u_centre;
out float v_shade;
void main() {
  vec2 p = a_position.xy + a_position.z * u_sun;
  v_shade = 1.0 - smoothstep(${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, distance(p, u_centre));
  gl_Position = u_matrix * vec4(p, 0.0, 1.0);
}`;
const CASTER_FRAGMENT = `#version 300 es
precision mediump float;
in float v_shade;
out vec4 color;
void main() { color = vec4(v_shade); }`;

const SCREEN_VERTEX = `#version 300 es
out vec2 v_uv;
void main() {
  v_uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0);
}`;
// Nine taps: a soft edge of about two screen pixels.
const SCREEN_FRAGMENT = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_mask;
uniform vec2 u_texel;
uniform vec4 u_color;
out vec4 color;
void main() {
  float s = texture(u_mask, v_uv).r * 4.0;
  s += (texture(u_mask, v_uv + vec2(u_texel.x, 0.0)).r + texture(u_mask, v_uv - vec2(u_texel.x, 0.0)).r
      + texture(u_mask, v_uv + vec2(0.0, u_texel.y)).r + texture(u_mask, v_uv - vec2(0.0, u_texel.y)).r) * 2.0;
  s += texture(u_mask, v_uv + u_texel).r + texture(u_mask, v_uv - u_texel).r
     + texture(u_mask, v_uv + u_texel * vec2(1.0, -1.0)).r + texture(u_mask, v_uv + u_texel * vec2(-1.0, 1.0)).r;
  float a = s / 16.0 * u_color.a;
  color = vec4(u_color.rgb * a, a);
}`;

/** Something else in the scene that throws a shadow. */
export interface ShadowCaster {
  /** Draw it flattened onto the ground, in white. */
  drawShadow(renderArgs: unknown, sun: [number, number]): void;
}

interface TileMesh {
  frame: LocalFrame;
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  count: number;
}

interface GpuState {
  gl: WebGL2RenderingContext;
  caster: WebGLProgram;
  screen: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
  empty: WebGLVertexArrayObject;
  mask: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
}

/**
 * Sun shadows of buildings, trees and bridges on the ground.
 *
 * Everything is drawn flattened along the sun into a half-size mask, which then darkens the map
 * once. Overlapping shadows don't add up, and there is no shadow map to flicker.
 */
export class ShadowsLayer {
  readonly id = 'gebeta-shadows-3d';
  private gpu: GpuState | null = null;
  private tiles = new Map<string, TileMesh>();
  private stop: (() => void) | null = null;
  private hidden: string[] = [];
  private hasMask = false;

  constructor(
    private readonly map: SceneMap,
    private readonly theme: API.Map.Types.Buildings3DTheme,
    private readonly casters: ShadowCaster[],
    private readonly options: API.Map.Types.Shadows3DOptions = {}
  ) {}

  attach(beforeId?: string): void {
    if (!this.map.getSource(BUILDINGS_3D_SOURCE_ID) || this.map.getLayer(this.id)) return;
    this.map.addLayer(
      {
        id: this.id,
        type: 'custom',
        renderingMode: '2d',
        onAdd: (_map: unknown, gl: WebGL2RenderingContext) => {
          if (typeof gl.createVertexArray === 'function') this.gpu = createGpuState(gl);
        },
        onRemove: () => this.release(),
        prerender: (_gl: unknown, args: unknown) => this.drawMask(args),
        render: () => this.drawScreen(),
      },
      beforeId
    );
    if (!this.gpu) return; // WebGL 1: the style's flat shadows stay
    this.hidden = FLAT_SHADOWS.filter(id => this.map.getLayer(id));
    this.hidden.forEach(id => this.map.setLayoutProperty(id, 'visibility', 'none'));
    this.stop = onSettled(this.map, BUILDINGS_3D_SOURCE_ID, () => this.update());
  }

  detach(): void {
    this.stop?.();
    this.stop = null;
    if (this.map.getLayer(this.id)) this.map.removeLayer(this.id);
    for (const id of this.hidden) {
      if (this.map.getLayer(id)) this.map.setLayoutProperty(id, 'visibility', 'visible');
    }
    this.hidden = [];
    this.release();
  }

  /** Build the walls of tiles that came into view. Each tile is built once. */
  private *update(): Work {
    const { gpu } = this;
    if (!gpu) return;
    const { lng, lat } = this.map.getCenter();
    const centre = new LocalFrame([lng, lat]);
    const groups = new Map<string, { tile: TileId; features: SceneFeature[] }>();
    if (this.map.getZoom() >= MIN_ZOOM - 0.3) {
      const features = this.map.querySourceFeatures(BUILDINGS_3D_SOURCE_ID, {
        sourceLayer: API.Map.Constants.BUILDINGS_3D.SOURCE_LAYER,
      });
      for (const feature of features) {
        const tile = tileOf(feature);
        if (!tile) continue;
        const key = `${tile.z}/${tile.x}/${tile.y}`;
        const group = groups.get(key);
        if (group) group.features.push(feature);
        else groups.set(key, { tile, features: [feature] });
      }
    }
    yield;
    for (const [key, { tile }] of groups)
      if (distanceTo(tile, centre) > FADE[1]) groups.delete(key);

    let changed = false;
    for (const [key, mesh] of this.tiles) {
      if (groups.has(key)) continue;
      deleteMesh(gpu.gl, mesh);
      this.tiles.delete(key);
      changed = true;
    }
    for (const [key, { tile, features }] of groups) {
      if (this.tiles.has(key)) continue;
      const mesh = yield* createMesh(gpu, tile, features);
      this.tiles.set(key, mesh);
      changed = true;
      yield;
    }
    if (changed) this.map.triggerRepaint();
  }

  private drawMask(args: unknown): void {
    const { gpu } = this;
    this.hasMask = false;
    if (!gpu || this.map.getZoom() < MIN_ZOOM) return;
    const { gl } = gpu;
    resizeMask(gpu);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.framebuffer);
    gl.viewport(0, 0, gpu.width, gpu.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(gpu.caster);
    gl.uniform2fv(gpu.uniforms.u_sun, SUN);
    const { lng, lat } = this.map.getCenter();
    for (const { frame, vao, count } of this.tiles.values()) {
      gl.uniform2f(gpu.uniforms.u_centre, frame.x(lng), frame.y(lat));
      gl.uniformMatrix4fv(gpu.uniforms.u_matrix, false, frame.matrix(args));
      gl.bindVertexArray(vao);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    }
    gl.bindVertexArray(null);
    this.casters.forEach(caster => caster.drawShadow(args, SUN));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.hasMask = true;
  }

  private drawScreen(): void {
    const { gpu } = this;
    if (!gpu || !this.hasMask) return;
    const { gl, uniforms } = gpu;
    const { color = COLORS[this.theme].color, opacity = COLORS[this.theme].strength } =
      this.options;
    const fade = Math.min(1, (this.map.getZoom() - MIN_ZOOM) / (FULL_ZOOM - MIN_ZOOM));
    gl.useProgram(gpu.screen);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gpu.mask);
    gl.uniform1i(uniforms.u_mask, 0);
    gl.uniform2f(uniforms.u_texel, 1 / gpu.width, 1 / gpu.height);
    const [r, g, b] = hexToRgb(color).map(v => v / 255);
    gl.uniform4f(uniforms.u_color, r, g, b, opacity * fade);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(gpu.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  private release(): void {
    const { gpu } = this;
    if (!gpu) return;
    const { gl } = gpu;
    this.tiles.forEach(mesh => deleteMesh(gl, mesh));
    this.tiles.clear();
    gl.deleteProgram(gpu.caster);
    gl.deleteProgram(gpu.screen);
    gl.deleteVertexArray(gpu.empty);
    gl.deleteTexture(gpu.mask);
    gl.deleteFramebuffer(gpu.framebuffer);
    this.gpu = null;
  }
}

function distanceTo({ z, x, y }: TileId, frame: LocalFrame): number {
  const n = 2 ** z;
  const gap = (low: number, high: number) => Math.max(low, -high, 0);
  return Math.hypot(
    gap(frame.fromMercatorX(x / n), frame.fromMercatorX((x + 1) / n)),
    gap(frame.fromMercatorY(y / n), frame.fromMercatorY((y + 1) / n))
  );
}

/**
 * Walls only. A ground point in a building's shadow but outside its footprint is always under one
 * of the swept walls, and nobody sees the ground inside the footprint.
 */
export function createWalls(rings: Array<{ ring: Array<[number, number]>; height: number }>): {
  vertices: Float32Array;
  indices: Uint32Array;
} {
  const corners = rings.reduce((sum, { ring }) => sum + ring.length, 0);
  const vertices = new Float32Array(corners * 6);
  const indices = new Uint32Array(corners * 6);
  let [v, n] = [0, 0];
  for (const { ring, height } of rings) {
    for (let i = 0; i < ring.length; i++) {
      const base = v / 3;
      vertices.set([ring[i][0], ring[i][1], 0, ring[i][0], ring[i][1], height], v);
      v += 6;
      if (i < ring.length - 1) {
        indices.set([base, base + 1, base + 3, base, base + 3, base + 2], n);
        n += 6;
      }
    }
  }
  return { vertices, indices: indices.subarray(0, n) };
}

function* createMesh(
  gpu: GpuState,
  { z, x, y }: TileId,
  features: SceneFeature[]
): Generator<void, TileMesh, void> {
  const { gl } = gpu;
  const n = 2 ** z;
  const frame = LocalFrame.fromMercator((x + 0.5) / n, (y + 0.5) / n);
  const rings: Parameters<typeof createWalls>[0] = [];
  for (let i = 0; i < features.length; i++) {
    if (i % 200 === 199) yield;
    const height = Number(features[i].properties.height) || 3;
    for (const line of mercatorLines(features[i])) {
      const ring = line.map(([mx, my]): [number, number] => [
        frame.fromMercatorX(mx),
        frame.fromMercatorY(my),
      ]);
      rings.push({ height, ring });
    }
  }
  yield;
  const { vertices, indices } = createWalls(rings);
  const vao = gl.createVertexArray()!;
  const buffers = [gl.createBuffer()!, gl.createBuffer()!];
  const position = gl.getAttribLocation(gpu.caster, 'a_position');
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[1]);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { frame, vao, buffers, count: indices.length };
}

function deleteMesh(gl: WebGL2RenderingContext, { vao, buffers }: TileMesh): void {
  gl.deleteVertexArray(vao);
  buffers.forEach(buffer => gl.deleteBuffer(buffer));
}

function createGpuState(gl: WebGL2RenderingContext): GpuState {
  const caster = createProgram(gl, CASTER_VERTEX, CASTER_FRAGMENT);
  const screen = createProgram(gl, SCREEN_VERTEX, SCREEN_FRAGMENT);
  const uniforms: GpuState['uniforms'] = {};
  for (const name of ['u_matrix', 'u_sun', 'u_centre'])
    uniforms[name] = gl.getUniformLocation(caster, name);
  for (const name of ['u_mask', 'u_texel', 'u_color']) {
    uniforms[name] = gl.getUniformLocation(screen, name);
  }
  return {
    gl,
    caster,
    screen,
    uniforms,
    empty: gl.createVertexArray()!,
    mask: gl.createTexture()!,
    framebuffer: gl.createFramebuffer()!,
    width: 0,
    height: 0,
  };
}

function resizeMask(gpu: GpuState): void {
  const { gl } = gpu;
  const width = Math.max(1, Math.round(gl.drawingBufferWidth * MASK_SCALE));
  const height = Math.max(1, Math.round(gl.drawingBufferHeight * MASK_SCALE));
  if (width === gpu.width && height === gpu.height) return;
  [gpu.width, gpu.height] = [width, height];
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gpu.mask);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gpu.framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gpu.mask, 0);
}
