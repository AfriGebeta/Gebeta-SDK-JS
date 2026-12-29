/** @jest-environment node */
import { parseModel, valuesOf } from './gltf';
import type { Attribute } from './gltf';

const FLOAT = 5126;
const SHORT = 5122;
const UNSIGNED_SHORT = 5123;

/** A `.glb` with one mesh, from its JSON and its binary data */
function glb(gltf: object, bin: ArrayBufferView = new Uint8Array(0)): ArrayBuffer {
  let json = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: bin.byteLength }],
    ...gltf,
  });
  json = json.padEnd(Math.ceil(json.length / 4) * 4);
  const file = new Uint8Array(28 + json.length + bin.byteLength);
  const header = new DataView(file.buffer);
  [0x46546c67, 2, file.length, json.length, 0x4e4f534a].forEach((v, i) =>
    header.setUint32(i * 4, v, true)
  );
  file.set(new TextEncoder().encode(json), 20);
  header.setUint32(20 + json.length, bin.byteLength, true);
  header.setUint32(24 + json.length, 0x004e4942, true);
  file.set(new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength), 28 + json.length);
  return file.buffer;
}

const read = (gltf: object, bin?: ArrayBufferView) => parseModel(glb(gltf, bin), 'http://a/b.glb');
const all = (attribute: Attribute | undefined, count: number) => [...valuesOf(attribute!, count)];

const TRIANGLE = new Float32Array([0, 0, 0, 2, 0, 0, 0, 3, 0]);
const triangle = {
  accessors: [{ bufferView: 0, componentType: FLOAT, count: 3, type: 'VEC3' }],
  bufferViews: [{ buffer: 0, byteLength: 36 }],
};

describe('parseModel', () => {
  it('reads a shape without a material, and the box around it', async () => {
    const { parts } = await read(triangle, TRIANGLE);
    expect(parts).toHaveLength(1);
    expect(parts[0].geometry).toMatchObject({
      count: 3,
      indices: null,
      box: { min: [0, 0, 0], max: [2, 3, 0] },
    });
    expect(parts[0].material).toMatchObject({ metalness: 1, roughness: 1, alphaMode: 'OPAQUE' });
  });

  it('places shapes by the nodes above them, and shares a shape that is used twice', async () => {
    const { parts } = await read(
      {
        ...triangle,
        nodes: [
          { translation: [10, 0, 0], scale: [2, 2, 2], children: [1, 2] },
          { mesh: 0, translation: [1, 0, 0] },
          { mesh: 0, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 5, 0, 1] },
        ],
      },
      TRIANGLE
    );
    expect(parts.map(({ matrix }) => matrix.slice(12, 15))).toEqual([
      [12, 0, 0],
      [10, 10, 0],
    ]);
    expect(parts[0].geometry).toBe(parts[1].geometry);
  });

  it('reads interleaved, normalized numbers', async () => {
    const bin = new Int16Array([0, 0, 0, 32767, 32767, 0, 0, 0, 0, -32767, 0, 0]);
    const { parts } = await read(
      {
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
        accessors: [
          { bufferView: 0, componentType: SHORT, normalized: true, count: 3, type: 'VEC3' },
          { bufferView: 1, componentType: UNSIGNED_SHORT, count: 3, type: 'SCALAR' },
        ],
        bufferViews: [
          { buffer: 0, byteLength: 24, byteStride: 8 },
          { buffer: 0, byteOffset: 12, byteLength: 6 },
        ],
      },
      bin
    );
    const { attributes, indices, box } = parts[0].geometry;
    expect(attributes.POSITION).toMatchObject({ stride: 8, size: 3, normalized: true });
    expect(all(attributes.POSITION, 3)).toEqual([
      [0, 0, 0],
      [1, 0, 0],
      [0, -1, 0],
    ]);
    expect(box).toEqual({ min: [0, -1, 0], max: [1, 0, 0] });
    expect(indices).toEqual(new Uint16Array([0, 0, 0]));
  });

  it('puts sparse vertices over the others', async () => {
    const bin = new Uint8Array(40);
    bin.set(new Uint8Array([1, 0, 0, 0]));
    bin.set(new Uint8Array(new Float32Array([7, 8, 9]).buffer), 4);
    const { parts } = await read(
      {
        accessors: [
          {
            componentType: FLOAT,
            count: 3,
            type: 'VEC3',
            sparse: {
              count: 1,
              indices: { bufferView: 0, componentType: 5121 },
              values: { bufferView: 1 },
            },
          },
        ],
        bufferViews: [
          { buffer: 0, byteLength: 1 },
          { buffer: 0, byteOffset: 4, byteLength: 12 },
        ],
      },
      bin
    );
    expect(all(parts[0].geometry.attributes.POSITION, 3)).toEqual([
      [0, 0, 0],
      [7, 8, 9],
      [0, 0, 0],
    ]);
  });

  it('unpacks Meshopt compression', async () => {
    // Four corners of 8 bytes and two triangles, packed by meshoptimizer
    const vertices = Buffer.from(
      'oAE8AAAAyMcAAQ8AAABvcAABAwAAAFcBAwAAAAMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      'base64'
    );
    const faces = Buffer.from('4fAAAHaHVmd4qYZliWiYAWkAAA==', 'base64');
    const packed = (at: object) => ({ EXT_meshopt_compression: { buffer: 0, ...at } });
    const { parts } = await read(
      {
        extensionsRequired: ['EXT_meshopt_compression', 'KHR_mesh_quantization'],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
        accessors: [
          { bufferView: 0, componentType: SHORT, count: 4, type: 'VEC3' },
          { bufferView: 1, componentType: UNSIGNED_SHORT, count: 6, type: 'SCALAR' },
        ],
        buffers: [{ byteLength: 82 }, { byteLength: 44 }],
        bufferViews: [
          {
            buffer: 1,
            byteLength: 32,
            byteStride: 8,
            extensions: packed({ byteLength: 63, byteStride: 8, count: 4, mode: 'ATTRIBUTES' }),
          },
          {
            buffer: 1,
            byteOffset: 32,
            byteLength: 12,
            extensions: packed({
              byteOffset: 63,
              byteLength: 19,
              byteStride: 2,
              count: 6,
              mode: 'TRIANGLES',
            }),
          },
        ],
      },
      Buffer.concat([vertices, faces])
    );
    const { attributes, indices } = parts[0].geometry;
    expect(all(attributes.POSITION, 4)).toEqual([
      [0, 0, 0],
      [100, 0, 0],
      [0, 200, 0],
      [0, 0, -300],
    ]);
    expect(indices).toEqual(new Uint16Array([0, 1, 2, 0, 2, 3]));
  });

  it('reads materials, and where their textures go', async () => {
    const { parts, textures } = await read(
      {
        ...triangle,
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
        materials: [
          {
            name: 'marquee',
            alphaMode: 'MASK',
            doubleSided: true,
            pbrMetallicRoughness: {
              metallicFactor: 0.5,
              baseColorTexture: {
                index: 0,
                extensions: { KHR_texture_transform: { offset: [0.5, 0.25], scale: [2, 3] } },
              },
            },
            normalTexture: { index: 1, texCoord: 1, scale: 0.5 },
            emissiveFactor: [0.5, 0, 1],
            extensions: { KHR_materials_emissive_strength: { emissiveStrength: 4 } },
          },
        ],
        textures: [{ sampler: 0 }, {}],
        samplers: [{ minFilter: 9729, wrapS: 33071 }],
      },
      TRIANGLE
    );
    expect(parts[0].material).toMatchObject({
      name: 'marquee',
      metalness: 0.5,
      roughness: 1,
      emissive: [2, 0, 4],
      alphaMode: 'MASK',
      alphaCutoff: 0.5,
      doubleSided: true,
      normalScale: 0.5,
      textures: {
        color: { index: 0, uv: 0, matrix: [2, -0, 0, 0, 3, 0, 0.5, 0.25, 1] },
        normal: { index: 1, uv: 1 },
      },
    });
    expect(textures).toMatchObject([
      { srgb: true, minFilter: 9729, magFilter: 9729, wrapS: 33071, wrapT: 10497 },
      { srgb: false, minFilter: 9987, wrapS: 10497 },
    ]);
  });

  it('refuses a model it would draw wrong', async () => {
    const draco = { ...triangle, extensionsRequired: ['KHR_draco_mesh_compression'] };
    await expect(read(draco, TRIANGLE)).rejects.toThrow('KHR_draco_mesh_compression');
  });
});
