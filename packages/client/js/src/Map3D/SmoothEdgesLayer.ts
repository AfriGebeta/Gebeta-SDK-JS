import { createProgram } from './frame';
import type { SceneMap } from './frame';

const VERTEX = `#version 300 es
out vec2 v_uv;
void main() {
  v_uv = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0;
  gl_Position = vec4(v_uv * 2.0 - 1.0, 0.0, 1.0);
}`;

// FXAA: find edges by brightness and blur along them. Flat areas, most of the map, leave early.
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_image;
uniform sampler2D u_before; // the map before labels and towers
uniform bool u_towers;
uniform vec2 u_texel;
out vec4 color;
// The sky is transparent: colors are blended with their alpha, or it would count as black.
float luma(vec4 c) { return dot(c.rgb, vec3(0.299, 0.587, 0.114)); }
vec4 at(vec2 offset) { return texture(u_image, v_uv + offset * u_texel); }
void main() {
  vec4 middle = at(vec2(0.0));
  float m = luma(middle);
  if (u_towers && distance(middle, texture(u_before, v_uv)) < 0.02) discard;
  float nw = luma(at(vec2(-1.0, -1.0))), ne = luma(at(vec2(1.0, -1.0)));
  float sw = luma(at(vec2(-1.0, 1.0))), se = luma(at(vec2(1.0, 1.0)));
  float low = min(m, min(min(nw, ne), min(sw, se)));
  float high = max(m, max(max(nw, ne), max(sw, se)));
  if (high - low < max(0.04, high * 0.1)) {
    discard;
  }
  // Letters are smooth already: their edge pixels lie between text and outline, and strokes stand
  // out from both sides. The stairs of a tower have the color of one side.
  if (u_towers && (min(m - low, high - m) > 0.12 * (high - low) || high - low > 0.45)) discard;
  vec2 dir = vec2((sw + se) - (nw + ne), (nw + sw) - (ne + se));
  float reduce = max((nw + ne + sw + se) * 0.03125, 0.0078125);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0);
  vec4 a = 0.5 * (at(dir * (1.0 / 3.0 - 0.5)) + at(dir * (2.0 / 3.0 - 0.5)));
  vec4 b = a * 0.5 + 0.25 * (at(dir * -0.5) + at(dir * 0.5));
  float l = luma(b);
  color = l < low || l > high ? a : b;
}`;

interface GpuState {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  uniforms: Record<string, WebGLUniformLocation | null>;
  /** The canvas before the labels, and at the end */
  images: [WebGLTexture, WebGLTexture];
  sizes: [string, string];
  empty: WebGLVertexArrayObject;
}

const TOWERS_ID = 'gebeta-smooth-towers';

/**
 * Smooths edges on maps without multisampling (see `multisamplingIsCheap`): once the ground, the
 * buildings, trees and bridges, before any label is drawn, so letters stay crisp; then, on top of
 * everything, the towers and landmarks that cover labels.
 */
export class SmoothEdgesLayer {
  readonly id = 'gebeta-smooth-edges';
  private gpu: GpuState | null = null;

  constructor(private readonly map: SceneMap) {}

  /** @param beforeId The first label layer */
  attach(beforeId?: string): void {
    if (this.map.getLayer(this.id)) return;
    this.map.addLayer(
      {
        id: this.id,
        type: 'custom',
        renderingMode: '2d',
        onAdd: (_map: unknown, gl: WebGL2RenderingContext) => {
          if (typeof gl.createVertexArray !== 'function') return;
          if (!gl.getContextAttributes()?.antialias) this.gpu = createGpuState(gl);
        },
        onRemove: () => {
          if (!this.gpu) return;
          const { gl, program, images, empty } = this.gpu;
          gl.deleteProgram(program);
          images.forEach(image => gl.deleteTexture(image));
          gl.deleteVertexArray(empty);
          this.gpu = null;
        },
        render: () => this.render(0),
      },
      beforeId
    );
    if (!this.gpu) {
      this.map.removeLayer(this.id);
      return;
    }
    this.map.addLayer({
      id: TOWERS_ID,
      type: 'custom',
      renderingMode: '2d',
      render: () => this.render(1),
    });
    this.map.on('styledata', this.stayOnTop);
  }

  detach(): void {
    this.map.off('styledata', this.stayOnTop);
    for (const id of [TOWERS_ID, this.id]) if (this.map.getLayer(id)) this.map.removeLayer(id);
  }

  /** Landmarks are added later. */
  private stayOnTop = (): void => {
    if (!this.map.getLayer(TOWERS_ID)) return;
    const order = this.map.getLayersOrder();
    if (order[order.length - 1] !== TOWERS_ID) this.map.moveLayer(TOWERS_ID);
  };

  private render(pass: 0 | 1): void {
    if (!this.gpu) return;
    const { gl, program, uniforms, images, empty } = this.gpu;
    const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, images[0]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, images[pass]);
    const size = `${width}x${height}`;
    if (this.gpu.sizes[pass] !== size) {
      this.gpu.sizes[pass] = size;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
        gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
      }
      for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
        gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
      }
    }
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(program);
    gl.uniform1i(uniforms.u_image, 0);
    gl.uniform1i(uniforms.u_before, 1);
    gl.uniform1i(uniforms.u_towers, pass);
    gl.uniform2f(uniforms.u_texel, 1 / width, 1 / height);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
  }
}

function createGpuState(gl: WebGL2RenderingContext): GpuState {
  const program = createProgram(gl, VERTEX, FRAGMENT);
  return {
    gl,
    program,
    uniforms: Object.fromEntries(
      ['u_image', 'u_before', 'u_towers', 'u_texel'].map(name => [
        name,
        gl.getUniformLocation(program, name),
      ])
    ),
    images: [gl.createTexture()!, gl.createTexture()!],
    sizes: ['', ''],
    empty: gl.createVertexArray()!,
  };
}
