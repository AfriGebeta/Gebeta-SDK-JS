/*! Contains the meshoptimizer decoder, Copyright (c) 2016-2026 Arseny Kapoulkine, MIT License:
https://github.com/zeux/meshoptimizer/blob/master/LICENSE.md */
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { IDENTITY, boxAround, compose, multiply } from './matrix';
import type { Box, Mat4 } from './matrix';

/** A glTF model, read and unpacked but not on the GPU yet. */
export interface Model {
  parts: Part[];
  textures: Texture[];
}

/** One shape in one material at one place in the model. Shapes used more than once are shared. */
export interface Part {
  geometry: Geometry;
  material: Material;
  matrix: Mat4;
}

export interface Geometry {
  attributes: Partial<Record<AttributeName, Attribute>>;
  indices: Uint8Array | Uint16Array | Uint32Array | null;
  /** Vertices or indices to draw */
  count: number;
  /** `gl.TRIANGLES`, `TRIANGLE_STRIP` or `TRIANGLE_FAN` */
  mode: number;
  box: Box;
}

export type AttributeName = 'POSITION' | 'NORMAL' | 'TEXCOORD_0' | 'TEXCOORD_1' | 'COLOR_0';

/** Numbers of vertices inside `bytes`, which attributes can share */
export interface Attribute {
  bytes: Uint8Array;
  offset: number;
  stride: number;
  /** Numbers per vertex, and their WebGL type */
  size: number;
  type: number;
  normalized: boolean;
}

export type TextureSlot = 'color' | 'metalRough' | 'normal' | 'occlusion' | 'emissive';

export interface Material {
  name: string;
  color: [number, number, number, number];
  metalness: number;
  roughness: number;
  emissive: [number, number, number];
  normalScale: number;
  occlusionStrength: number;
  alphaMode: 'OPAQUE' | 'MASK' | 'BLEND';
  alphaCutoff: number;
  doubleSided: boolean;
  /** Drawn in its own color, without light */
  unlit: boolean;
  textures: Partial<Record<TextureSlot, TextureUse>>;
  /** How far a scrolling sign has moved, 0 to 1 of its texture */
  scroll: number;
}

export interface TextureUse {
  /** In `Model.textures` */
  index: number;
  /** Which texture coordinates */
  uv: 0 | 1;
  /** Turns, scales and moves them: a 3×3 matrix by columns */
  matrix: number[];
}

export interface Texture {
  /** `null` when it could not be read: the material is drawn without it. */
  image: ImageBitmap | HTMLImageElement | null;
  /** Holds colors rather than numbers */
  srgb: boolean;
  magFilter: number;
  minFilter: number;
  wrapS: number;
  wrapT: number;
}

/** Extensions a file may insist on. Others can't be drawn right, so such a file is refused. */
const SUPPORTED = [
  'EXT_meshopt_compression',
  'EXT_texture_webp',
  'KHR_materials_emissive_strength',
  'KHR_materials_unlit',
  'KHR_mesh_quantization',
  'KHR_texture_transform',
];

interface NumbersConstructor<T> {
  readonly BYTES_PER_ELEMENT: number;
  new (buffer: ArrayBufferLike, byteOffset: number, length: number): T;
}

type Numbers = Int8Array | Int16Array | Float32Array | NonNullable<Geometry['indices']>;

const ARRAYS: Record<number, NumbersConstructor<Numbers>> = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
/** What a normalized integer stands for 1 */
const ONE: Record<number, number> = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const ATTRIBUTES: AttributeName[] = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'TEXCOORD_1', 'COLOR_0'];
const TRIANGLES = 4;
const LINEAR = 9729;
const LINEAR_MIPMAP_LINEAR = 9987;
const REPEAT = 10497;

type Extensions = Record<string, Record<string, unknown> | undefined>;

interface TextureInfo {
  index: number;
  texCoord?: number;
  scale?: number;
  strength?: number;
  extensions?: {
    KHR_texture_transform?: {
      offset?: [number, number];
      rotation?: number;
      scale?: [number, number];
      texCoord?: number;
    };
  };
}

interface MeshoptView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride: number;
  count: number;
  mode: string;
  filter?: string;
}

interface SparseView {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
}

/** The parts of a glTF file that matter here */
interface Gltf {
  extensionsRequired?: string[];
  scene?: number;
  scenes?: Array<{ nodes?: number[] }>;
  nodes?: Array<{
    children?: number[];
    mesh?: number;
    matrix?: Mat4;
    translation?: number[];
    rotation?: number[];
    scale?: number[];
  }>;
  meshes?: Array<{
    primitives: Array<{
      attributes: Record<string, number>;
      indices?: number;
      material?: number;
      mode?: number;
    }>;
  }>;
  accessors?: Array<{
    bufferView?: number;
    byteOffset?: number;
    componentType: number;
    normalized?: boolean;
    count: number;
    type: string;
    sparse?: { count: number; indices: SparseView; values: SparseView };
  }>;
  bufferViews?: Array<{
    buffer: number;
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
    extensions?: { EXT_meshopt_compression?: MeshoptView };
  }>;
  buffers?: Array<{ uri?: string; byteLength: number }>;
  materials?: Array<{
    name?: string;
    pbrMetallicRoughness?: {
      baseColorFactor?: [number, number, number, number];
      baseColorTexture?: TextureInfo;
      metallicFactor?: number;
      roughnessFactor?: number;
      metallicRoughnessTexture?: TextureInfo;
    };
    normalTexture?: TextureInfo;
    occlusionTexture?: TextureInfo;
    emissiveTexture?: TextureInfo;
    emissiveFactor?: [number, number, number];
    alphaMode?: Material['alphaMode'];
    alphaCutoff?: number;
    doubleSided?: boolean;
    extensions?: Extensions;
  }>;
  textures?: Array<{ source?: number; sampler?: number; extensions?: Extensions }>;
  samplers?: Array<Partial<Pick<Texture, 'magFilter' | 'minFilter' | 'wrapS' | 'wrapT'>>>;
  images?: Array<{ uri?: string; bufferView?: number; mimeType?: string }>;
}

/** Download and read a glTF model. */
export async function loadModel(url: string): Promise<Model> {
  const { href } = new URL(url, window.location.href);
  return parseModel(await download(href), href);
}

async function download(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  return response.arrayBuffer();
}

/** @param base Where other files it names are relative to */
export async function parseModel(file: ArrayBuffer, base: string): Promise<Model> {
  const { gltf, bin } = unpack(file);
  const refused = gltf.extensionsRequired?.filter(name => !SUPPORTED.includes(name)) ?? [];
  if (refused.length > 0) throw new Error(`the model needs ${refused.join(', ')}`);

  const fetched = (uri: string) => download(new URL(uri, base).href);
  const buffers = new Map<number, Promise<ArrayBuffer>>();
  const buffer = (index: number): Promise<ArrayBuffer> => {
    let data = buffers.get(index);
    if (!data) {
      const { uri } = gltf.buffers![index];
      data = uri === undefined ? Promise.resolve(bin) : fetched(uri);
      buffers.set(index, data);
    }
    return data;
  };
  const slice = async (at: { buffer: number; byteOffset?: number; byteLength: number }) =>
    new Uint8Array(await buffer(at.buffer), at.byteOffset ?? 0, at.byteLength);

  const views = await Promise.all(
    (gltf.bufferViews ?? []).map(async view => {
      const packed = view.extensions?.EXT_meshopt_compression;
      if (!packed) return slice(view);
      await MeshoptDecoder.ready;
      const out = new Uint8Array(packed.count * packed.byteStride);
      const { count, byteStride, mode, filter } = packed;
      MeshoptDecoder.decodeGltfBuffer(out, count, byteStride, await slice(packed), mode, filter);
      return out;
    })
  );

  const materials = (gltf.materials ?? []).map(readMaterial);
  const used = new Set(
    materials.flatMap(material => Object.values(material.textures).map(use => use.index))
  );
  const colored = new Set(
    materials.flatMap(({ textures }) => [textures.color?.index, textures.emissive?.index])
  );
  const textures = await Promise.all(
    (gltf.textures ?? []).map(async (texture, index): Promise<Texture> => {
      const { magFilter, minFilter, wrapS, wrapT } = gltf.samplers?.[texture.sampler ?? -1] ?? {};
      const source = (texture.extensions?.EXT_texture_webp?.source as number) ?? texture.source;
      const file = gltf.images?.[source ?? -1];
      let image: Texture['image'] = null;
      if (file && used.has(index)) {
        try {
          const bytes = file.uri === undefined ? views[file.bufferView!] : await fetched(file.uri);
          image = await decodeImage(new Blob([bytes], { type: file.mimeType }));
        } catch (error) {
          console.warn(`[Gebeta] a texture of ${base}:`, error);
        }
      }
      return {
        image,
        srgb: colored.has(index),
        magFilter: magFilter ?? LINEAR,
        minFilter: minFilter ?? LINEAR_MIPMAP_LINEAR,
        wrapS: wrapS ?? REPEAT,
        wrapT: wrapT ?? REPEAT,
      };
    })
  );
  return { parts: readParts(gltf, views, materials), textures };
}

/** A `.glb` holds the JSON and the binary data one after the other. */
function unpack(file: ArrayBuffer): { gltf: Gltf; bin: ArrayBuffer } {
  const text = (bytes: ArrayBuffer) => new TextDecoder().decode(bytes);
  const data = new DataView(file);
  if (file.byteLength < 20 || data.getUint32(0, true) !== 0x46546c67) {
    return { gltf: JSON.parse(text(file)), bin: new ArrayBuffer(0) };
  }
  const chunks: ArrayBuffer[] = [];
  for (let at = 12; at + 8 <= file.byteLength; ) {
    const length = data.getUint32(at, true);
    chunks.push(file.slice(at + 8, at + 8 + length));
    at += 8 + length;
  }
  return { gltf: JSON.parse(text(chunks[0])), bin: chunks[1] ?? new ArrayBuffer(0) };
}

type MaterialDefinition = NonNullable<Gltf['materials']>[number];

function readMaterial(definition: MaterialDefinition): Material {
  const { extensions = {}, normalTexture, occlusionTexture, emissiveTexture } = definition;
  const { pbrMetallicRoughness: pbr = {}, emissiveFactor = [0, 0, 0] } = definition;
  const strength = Number(extensions.KHR_materials_emissive_strength?.emissiveStrength ?? 1);
  const textures: Material['textures'] = {};
  const use = (slot: TextureSlot, info?: TextureInfo) => {
    if (info) textures[slot] = readTextureUse(info);
  };
  use('color', pbr.baseColorTexture);
  use('metalRough', pbr.metallicRoughnessTexture);
  use('normal', normalTexture);
  use('occlusion', occlusionTexture);
  use('emissive', emissiveTexture);
  return {
    name: definition.name ?? '',
    color: pbr.baseColorFactor ?? [1, 1, 1, 1],
    metalness: pbr.metallicFactor ?? 1,
    roughness: pbr.roughnessFactor ?? 1,
    emissive: [
      emissiveFactor[0] * strength,
      emissiveFactor[1] * strength,
      emissiveFactor[2] * strength,
    ],
    normalScale: normalTexture?.scale ?? 1,
    occlusionStrength: occlusionTexture?.strength ?? 1,
    alphaMode: definition.alphaMode ?? 'OPAQUE',
    alphaCutoff: definition.alphaCutoff ?? 0.5,
    doubleSided: definition.doubleSided ?? false,
    unlit: 'KHR_materials_unlit' in extensions,
    textures,
    scroll: 0,
  };
}

function readTextureUse({ index, texCoord, extensions }: TextureInfo): TextureUse {
  const transform = extensions?.KHR_texture_transform ?? {};
  const { offset = [0, 0], rotation = 0, scale = [1, 1] } = transform;
  const [sin, cos] = [Math.sin(rotation), Math.cos(rotation)];
  return {
    index,
    uv: (transform.texCoord ?? texCoord) === 1 ? 1 : 0,
    matrix: [
      cos * scale[0],
      -sin * scale[0],
      0,
      sin * scale[1],
      cos * scale[1],
      0,
      offset[0],
      offset[1],
      1,
    ],
  };
}

function readParts(gltf: Gltf, views: Uint8Array[], materials: Material[]): Part[] {
  const plain = readMaterial({});
  const meshes = (gltf.meshes ?? []).map(({ primitives }) =>
    primitives
      // Points and lines are not drawn.
      .filter(({ mode = TRIANGLES }) => mode >= TRIANGLES)
      .map(({ attributes, indices, material, mode = TRIANGLES }) => ({
        geometry: readGeometry(gltf, views, attributes, indices, mode),
        material: materials[material ?? -1] ?? plain,
      }))
  );
  const parts: Part[] = [];
  const visit = (index: number, parent: Mat4) => {
    const { children = [], mesh, matrix, translation, rotation, scale } = gltf.nodes![index];
    const own =
      matrix ?? compose(translation ?? [0, 0, 0], rotation ?? [0, 0, 0, 1], scale ?? [1, 1, 1]);
    const world = multiply(parent, own);
    if (mesh !== undefined) parts.push(...meshes[mesh].map(part => ({ ...part, matrix: world })));
    children.forEach(child => visit(child, world));
  };
  gltf.scenes?.[gltf.scene ?? 0]?.nodes?.forEach(node => visit(node, IDENTITY));
  return parts;
}

function readGeometry(
  gltf: Gltf,
  views: Uint8Array[],
  accessors: Record<string, number>,
  indexAccessor: number | undefined,
  mode: number
): Geometry {
  const attributes: Geometry['attributes'] = {};
  for (const name of ATTRIBUTES) {
    if (name in accessors) attributes[name] = readAttribute(gltf, views, accessors[name]);
  }
  if (!attributes.POSITION) throw new Error('a mesh has no positions');
  const { count } = gltf.accessors![accessors.POSITION];
  let indices: Geometry['indices'] = null;
  if (indexAccessor !== undefined) {
    const { type, bytes, offset } = readAttribute(gltf, views, indexAccessor);
    const Indices = ARRAYS[type];
    const { buffer, byteOffset } = bytes;
    indices = new Indices(
      buffer,
      byteOffset + offset,
      gltf.accessors![indexAccessor].count
    ) as Geometry['indices'];
  }
  const box = boxAround(valuesOf(attributes.POSITION, count));
  return { attributes, indices, count: indices?.length ?? count, mode, box };
}

function readAttribute(gltf: Gltf, views: Uint8Array[], index: number): Attribute {
  const accessor = gltf.accessors![index];
  const { bufferView, count, componentType: type, normalized = false, sparse } = accessor;
  const size = SIZES[accessor.type];
  const packed = size * ARRAYS[type].BYTES_PER_ELEMENT;
  const attribute: Attribute =
    bufferView === undefined
      ? { bytes: new Uint8Array(count * packed), offset: 0, stride: packed, size, type, normalized }
      : {
          bytes: views[bufferView],
          offset: accessor.byteOffset ?? 0,
          stride: gltf.bufferViews![bufferView].byteStride ?? packed,
          size,
          type,
          normalized,
        };
  if (!sparse) return attribute;

  // Some vertices differ from the rest: put them into a copy.
  const { stride, offset } = attribute;
  const bytes = attribute.bytes.slice();
  const at = views[sparse.indices.bufferView];
  const Indices = ARRAYS[sparse.indices.componentType];
  const vertices = new Indices(
    at.buffer,
    at.byteOffset + (sparse.indices.byteOffset ?? 0),
    sparse.count
  );
  const from = sparse.values.byteOffset ?? 0;
  const values = views[sparse.values.bufferView];
  vertices.forEach((vertex, i) => {
    bytes.set(
      values.subarray(from + i * packed, from + (i + 1) * packed),
      offset + vertex * stride
    );
  });
  return { ...attribute, bytes };
}

/** The numbers of each vertex */
export function* valuesOf(attribute: Attribute, count: number): Generator<number[]> {
  const { bytes, offset, stride, size, type, normalized } = attribute;
  const Numbers = ARRAYS[type];
  const width = Numbers.BYTES_PER_ELEMENT;
  const start = bytes.byteOffset + offset;
  const numbers = new Numbers(bytes.buffer, start, ((count - 1) * stride) / width + size);
  const one = normalized ? ONE[type] : 1;
  for (let i = 0; i < count; i++) {
    const at = (i * stride) / width;
    yield Array.from({ length: size }, (_, j) => numbers[at + j] / one);
  }
}

async function decodeImage(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  try {
    // As stored: numbers in normal maps are not colors to convert.
    return await createImageBitmap(file, {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
  } catch {
    // Older Safari and Firefox don't know these options.
    const image = new Image();
    image.src = URL.createObjectURL(file);
    await image.decode().finally(() => URL.revokeObjectURL(image.src));
    return image;
  }
}
