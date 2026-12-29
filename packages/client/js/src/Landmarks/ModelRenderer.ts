import { createProgram } from '../Map3D/frame';
import { linearRgb } from './color';
import {
  compose,
  determinant,
  isOffScreen,
  joinBoxes,
  multiply,
  normalMatrix,
  transform,
  transformBox,
} from './matrix';
import type { Box, Mat4, Vec3 } from './matrix';
import type { Attribute, AttributeName, Geometry, Material, Model, Part, Texture } from './gltf';
import { LOCATIONS, SLOTS, featuresOf, fragmentShader, glows, vertexShader } from './shaders';
import { createSkyTable } from './sky';

/** Light and reflections for one time of day. Colors are `0xrrggbb`. */
export interface Lighting {
  sun: { color: number; intensity: number };
  hemisphere: { sky: number; ground: number; intensity: number };
  sky: { zenith: number; horizon: number; ground: number };
  /** Strength of the reflections */
  reflections: number;
  glow: { color: number; intensity: number };
}

/** A model at a place: meters east, up and south of the layer's origin, turned about +Y */
export interface Instance {
  model: Model;
  position: Vec3;
  rotation: number;
  scale: Vec3;
  visible: boolean;
}

export interface View {
  /** From meters around the layer's origin to the screen */
  matrix: Mat4;
  /** Where the surfaces are seen from */
  eye: Vec3;
  lighting: Lighting;
  /** Is this part drawn? */
  shows?: (part: Part) => boolean;
}

/** Toward the sun: high in the west */
const SUN: Vec3 = [-0.6, 1, 0.4];
const SAMPLES = 4;
/** Texture unit of the sky table; those of the materials come after it */
const SKY_UNIT = 0;

interface Program {
  program: WebGLProgram;
  uniforms: Map<string, WebGLUniformLocation>;
}

/** A model's shapes and textures on the GPU */
interface Uploaded {
  buffers: Map<Uint8Array, WebGLBuffer>;
  shapes: Map<Geometry, { vao: WebGLVertexArrayObject; indices: WebGLBuffer | null }>;
  textures: Array<WebGLTexture | null>;
}

export function matrixOf({ position, rotation, scale }: Instance): Mat4 {
  return compose(position, [0, Math.sin(rotation / 2), 0, Math.cos(rotation / 2)], scale);
}

/** The upright box around a model where it stands */
export function boundsOf(instance: Instance): Box {
  const matrix = matrixOf(instance);
  return joinBoxes(
    instance.model.parts.map(part => transformBox(multiply(matrix, part.matrix), part.geometry.box))
  );
}

/**
 * Draws glTF models with the map's own WebGL context, into its depth buffer. Models go to the GPU
 * the first time they are drawn. Only draw between two of the map's layers: it expects its GL state
 * untouched otherwise.
 */
export class ModelRenderer {
  private readonly programs = new Map<string, Program>();
  private readonly uploaded = new Map<Model, Uploaded>();
  private sky: WebGLTexture | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  draw(instances: Instance[], view: View, linear = false): void {
    const { gl } = this;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    // Shapes without colors of their own are white.
    gl.vertexAttrib4f(LOCATIONS.COLOR_0, 1, 1, 1, 1);
    this.bindSky();

    const glass: Array<{ depth: number; draw: () => void }> = [];
    for (const instance of instances) {
      if (!instance.visible) continue;
      const { model } = instance;
      const place = matrixOf(instance);
      for (const part of model.parts) {
        if (view.shows?.(part) === false) continue;
        const world = multiply(place, part.matrix);
        const matrix = multiply(view.matrix, world);
        const { box } = part.geometry;
        if (isOffScreen(matrix, box)) continue;
        const draw = () => this.drawPart(model, part, world, matrix, view, linear);
        if (part.material.alphaMode === 'BLEND') {
          const middle = box.min.map((v, i) => (v + box.max[i]) / 2) as Vec3;
          glass.push({ depth: transform(matrix, middle)[3], draw });
        } else {
          draw();
        }
      }
    }

    // See-through parts last, the farthest first. They don't hide what is behind them.
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    glass.sort((a, b) => b.depth - a.depth).forEach(({ draw }) => draw());
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.frontFace(gl.CCW);
    gl.bindVertexArray(null);
  }

  /** Draw into a square picture instead of onto the map. Rows start at the bottom. */
  drawPicture(instances: Instance[], view: View, pixels: number): Uint8Array {
    const { gl } = this;
    const before = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const viewport = gl.getParameter(gl.VIEWPORT);
    const createTarget = (
      samples: number,
      formats: Array<[attachment: number, format: number]>
    ) => {
      const framebuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      const buffers = formats.map(([attachment, format]) => {
        const buffer = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, pixels, pixels);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
        return buffer;
      });
      const remove = () => {
        gl.deleteFramebuffer(framebuffer);
        buffers.forEach(buffer => gl.deleteRenderbuffer(buffer));
      };
      return { framebuffer, remove };
    };

    const smooth = createTarget(SAMPLES, [
      [gl.COLOR_ATTACHMENT0, gl.RGBA8],
      [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24],
    ]);
    gl.viewport(0, 0, pixels, pixels);
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.draw(instances, view, true);

    const result = createTarget(0, [[gl.COLOR_ATTACHMENT0, gl.RGBA8]]);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, smooth.framebuffer);
    gl.blitFramebuffer(
      ...([0, 0, pixels, pixels] as const),
      ...([0, 0, pixels, pixels] as const),
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST
    );
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, result.framebuffer);
    const data = new Uint8Array(pixels * pixels * 4);
    gl.readPixels(0, 0, pixels, pixels, gl.RGBA, gl.UNSIGNED_BYTE, data);
    smooth.remove();
    result.remove();
    gl.bindFramebuffer(gl.FRAMEBUFFER, before);
    gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
    return data;
  }

  /** Free what a model takes up on the GPU. It goes there again if it is drawn again. */
  release(model: Model): void {
    const { gl } = this;
    const uploaded = this.uploaded.get(model);
    if (!uploaded) return;
    this.uploaded.delete(model);
    uploaded.buffers.forEach(buffer => gl.deleteBuffer(buffer));
    uploaded.shapes.forEach(({ vao, indices }) => {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(indices);
    });
    uploaded.textures.forEach(texture => gl.deleteTexture(texture));
  }

  dispose(): void {
    [...this.uploaded.keys()].forEach(model => this.release(model));
    this.programs.forEach(({ program }) => this.gl.deleteProgram(program));
    this.programs.clear();
    this.gl.deleteTexture(this.sky);
    this.sky = null;
  }

  private drawPart(
    model: Model,
    part: Part,
    world: Mat4,
    matrix: Mat4,
    { eye, lighting }: View,
    linear: boolean
  ): void {
    const { gl } = this;
    const { geometry, material } = part;
    const { shapes, textures } = this.upload(model);
    const hasImage = (slot: (typeof SLOTS)[number]) =>
      !!textures[material.textures[slot]?.index ?? -1];
    const { program, uniforms } = this.programFor(featuresOf(part, hasImage));
    const at = (name: string) => uniforms.get(name) ?? null;

    gl.useProgram(program);
    gl.uniformMatrix4fv(at('u_matrix'), false, matrix);
    gl.uniformMatrix4fv(at('u_model'), false, world);
    gl.uniformMatrix3fv(at('u_normalMatrix'), false, normalMatrix(world));
    gl.uniform3fv(at('u_eye'), eye);
    gl.uniform1i(at('u_linear'), linear ? 1 : 0);
    this.setLight(at, lighting);
    this.setMaterial(at, material, lighting);
    SLOTS.filter(hasImage).forEach(slot => {
      const { index, matrix: uv } = material.textures[slot]!;
      const unit = SKY_UNIT + 1 + SLOTS.indexOf(slot);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, textures[index]);
      gl.uniform1i(at(`u_${slot}Map`), unit);
      // A sign scrolls in every map that shares its picture.
      const scrolls = index === material.textures.color?.index;
      const [x, ...rest] = uv.slice(6);
      gl.uniformMatrix3fv(at(`u_${slot}Uv`), false, [
        ...uv.slice(0, 6),
        scrolls ? x + material.scroll : x,
        ...rest,
      ]);
    });

    const { vao, indices } = shapes.get(geometry)!;
    gl.bindVertexArray(vao);
    const drawFaces = () => {
      if (!indices) return gl.drawArrays(geometry.mode, 0, geometry.count);
      const type = { 1: gl.UNSIGNED_BYTE, 2: gl.UNSIGNED_SHORT, 4: gl.UNSIGNED_INT }[
        geometry.indices!.BYTES_PER_ELEMENT
      ]!;
      gl.drawElements(geometry.mode, geometry.count, type, 0);
    };
    gl.frontFace(determinant(world) < 0 ? gl.CW : gl.CCW);
    if (!material.doubleSided) {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      drawFaces();
    } else if (material.alphaMode === 'BLEND') {
      // The far side first, seen through the near one
      gl.enable(gl.CULL_FACE);
      for (const hidden of [gl.FRONT, gl.BACK]) {
        gl.cullFace(hidden);
        drawFaces();
      }
    } else {
      gl.disable(gl.CULL_FACE);
      drawFaces();
    }
  }

  private setLight(
    at: (name: string) => WebGLUniformLocation | null,
    { sun, hemisphere, sky, reflections }: Lighting
  ): void {
    const { gl } = this;
    const color = (name: string, hex: number, intensity: number) =>
      gl.uniform3fv(
        at(name),
        linearRgb(hex).map(v => v * intensity)
      );
    const length = Math.hypot(...SUN);
    gl.uniform3f(at('u_sunDirection'), SUN[0] / length, SUN[1] / length, SUN[2] / length);
    color('u_sunColor', sun.color, sun.intensity);
    color('u_skyLight', hemisphere.sky, hemisphere.intensity);
    color('u_groundLight', hemisphere.ground, hemisphere.intensity);
    color('u_zenith', sky.zenith, reflections);
    color('u_horizon', sky.horizon, reflections);
    color('u_ground', sky.ground, reflections);
    gl.uniform1i(at('u_sky'), SKY_UNIT);
  }

  private setMaterial(
    at: (name: string) => WebGLUniformLocation | null,
    material: Material,
    { glow }: Lighting
  ): void {
    const { gl } = this;
    gl.uniform4fv(at('u_color'), material.color);
    gl.uniform1f(at('u_metalness'), material.metalness);
    gl.uniform1f(at('u_roughness'), material.roughness);
    gl.uniform1f(at('u_alphaCutoff'), material.alphaCutoff);
    gl.uniform1f(at('u_normalScale'), material.normalScale);
    gl.uniform1f(at('u_occlusionStrength'), material.occlusionStrength);
    gl.uniform3fv(
      at('u_emissive'),
      glows(material) ? linearRgb(glow.color).map(v => v * glow.intensity) : material.emissive
    );
  }

  private programFor(features: string[]): Program {
    const { gl } = this;
    const key = features.join();
    let known = this.programs.get(key);
    if (!known) {
      const program = createProgram(gl, vertexShader, fragmentShader(features));
      const uniforms: Program['uniforms'] = new Map();
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) ?? 0;
      for (let i = 0; i < count; i++) {
        const { name } = gl.getActiveUniform(program, i)!;
        uniforms.set(name, gl.getUniformLocation(program, name)!);
      }
      this.programs.set(key, (known = { program, uniforms }));
    }
    return known;
  }

  private bindSky(): void {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + SKY_UNIT);
    if (this.sky) return gl.bindTexture(gl.TEXTURE_2D, this.sky);
    const { width, height, data } = createSkyTable();
    this.sky = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.sky);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, width, height, 0, gl.RG, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private upload(model: Model): Uploaded {
    let uploaded = this.uploaded.get(model);
    if (!uploaded) {
      uploaded = { buffers: new Map(), shapes: new Map(), textures: [] };
      for (const { geometry } of model.parts) {
        if (!uploaded.shapes.has(geometry)) {
          uploaded.shapes.set(geometry, this.uploadShape(geometry, uploaded.buffers));
        }
      }
      uploaded.textures = model.textures.map(texture => this.uploadTexture(texture));
      this.uploaded.set(model, uploaded);
    }
    return uploaded;
  }

  private uploadShape({ attributes, indices }: Geometry, buffers: Uploaded['buffers']) {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    for (const [name, attribute] of Object.entries(attributes) as [AttributeName, Attribute][]) {
      const { bytes, offset, stride, size, type, normalized } = attribute;
      let buffer = buffers.get(bytes);
      if (buffer) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      } else {
        buffers.set(bytes, (buffer = gl.createBuffer()!));
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
      }
      gl.enableVertexAttribArray(LOCATIONS[name]);
      gl.vertexAttribPointer(LOCATIONS[name], size, type, normalized, stride, offset);
    }
    const buffer = indices && gl.createBuffer();
    if (indices) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);
    return { vao, indices: buffer };
  }

  private uploadTexture(texture: Texture): WebGLTexture | null {
    const { gl } = this;
    const { image, srgb, magFilter, minFilter, wrapS, wrapT } = texture;
    if (!image) return null;
    const created = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + SKY_UNIT + 1);
    gl.bindTexture(gl.TEXTURE_2D, created);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    const format = srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8;
    gl.texImage2D(gl.TEXTURE_2D, 0, format, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, magFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
    if (minFilter !== gl.NEAREST && minFilter !== gl.LINEAR) gl.generateMipmap(gl.TEXTURE_2D);
    return created;
  }
}
