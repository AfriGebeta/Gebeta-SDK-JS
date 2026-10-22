#!/usr/bin/env node
// Writes a placeholder landmark model for the CBE headquarters tower (Addis Ababa) as glTF
// binary. It stands in until a designer delivers the real model and shows the contract a
// landmark .glb must follow: meters, +Y up, origin at the ground-floor center, long axis on +X.
//
// Usage: node scripts/buildings3d/make_placeholder_landmark.mjs [out.glb]
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] ?? 'packages/assets/models/landmarks/cbe-hq-placeholder.glb';

// Footprint from OSM: ~57 x 38 m. Slight taper toward the roof, crown and mast to 209 m.
const ROOF = 196;
const BAND_EVERY = 12;
const BAND_HEIGHT = 0.9;

/** Chamfered rectangle, counter-clockwise seen from above (+Y), in the XZ plane. */
function outline(width, depth, chamfer) {
  const w = width / 2;
  const d = depth / 2;
  const c = chamfer;
  return [
    [w - c, -d], [w, -d + c], [w, d - c], [w - c, d],
    [-w + c, d], [-w, d - c], [-w, -d + c], [-w + c, -d],
  ];
}

const lerp = (a, b, t) => a + (b - a) * t;
function footprintAt(y, grow = 0) {
  const t = Math.min(y / ROOF, 1);
  return outline(lerp(55, 47, t) + grow, lerp(36, 29, t) + grow, lerp(9, 8, t));
}

class Mesh {
  positions = [];
  normals = [];
  indices = [];

  quad(a, b, c, d) {
    const n = normal(a, b, c);
    const i = this.positions.length / 3;
    for (const p of [a, b, c, d]) {
      this.positions.push(...p);
      this.normals.push(...n);
    }
    // glTF front faces are counter-clockwise seen from outside, i.e. opposite to a, b, c here.
    this.indices.push(i, i + 2, i + 1, i, i + 3, i + 2);
  }

  cap(ring, y, up) {
    const n = [0, up ? 1 : -1, 0];
    const i = this.positions.length / 3;
    for (const [x, z] of ring) {
      this.positions.push(x, y, z);
      this.normals.push(...n);
    }
    // Wind triangles so their front face points along n, whatever the ring's orientation.
    const [a, b, c] = [ring[0], ring[1], ring[2]];
    const crossY = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
    const flip = crossY > 0 !== up;
    for (let k = 1; k < ring.length - 1; k++) {
      if (flip) this.indices.push(i, i + k + 1, i + k);
      else this.indices.push(i, i + k, i + k + 1);
    }
  }

  /** Walls between two outlines at y0 and y1, optionally capped. */
  prism(bottom, top, y0, y1, { capTop = false, capBottom = false } = {}) {
    for (let k = 0; k < bottom.length; k++) {
      const j = (k + 1) % bottom.length;
      this.quad(
        [bottom[k][0], y0, bottom[k][1]],
        [bottom[j][0], y0, bottom[j][1]],
        [top[j][0], y1, top[j][1]],
        [top[k][0], y1, top[k][1]]
      );
    }
    if (capTop) this.cap(top, y1, true);
    if (capBottom) this.cap(bottom, y0, false);
  }
}

function normal(a, b, c) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  // Outward for counter-clockwise rings walked bottom-to-top.
  const n = [u[2] * v[1] - u[1] * v[2], u[0] * v[2] - u[2] * v[0], u[1] * v[0] - u[0] * v[1]];
  const len = Math.hypot(...n) || 1;
  return n.map(x => x / len);
}

const glass = new Mesh();
const bands = new Mesh();
const crown = new Mesh();

// Glass shaft in segments between floor bands; bands stand slightly proud of the glass.
for (let y = 0; y < ROOF; y += BAND_EVERY) {
  const top = Math.min(y + BAND_EVERY, ROOF);
  glass.prism(footprintAt(y), footprintAt(top), y, top);
  bands.prism(footprintAt(top, 0.6), footprintAt(top + BAND_HEIGHT, 0.6), top, top + BAND_HEIGHT, {
    capTop: true,
    capBottom: true,
  });
}
// Podium, roof crown and mast.
bands.prism(outline(64, 46, 10), outline(64, 46, 10), 0, 14, { capTop: true });
crown.prism(footprintAt(ROOF, -6), outline(30, 16, 5), ROOF + BAND_HEIGHT, ROOF + 7, { capTop: true });
crown.prism(outline(2.2, 2.2, 0.4), outline(0.8, 0.8, 0.2), ROOF + 7, 209, { capTop: true });

const materials = [
  // Low roughness + high metalness: picks up the sky environment like curtain-wall glass.
  { name: 'glass', pbrMetallicRoughness: { baseColorFactor: [0.2, 0.42, 0.72, 1], metallicFactor: 0.5, roughnessFactor: 0.2 } },
  { name: 'bands', pbrMetallicRoughness: { baseColorFactor: [0.93, 0.93, 0.92, 1], metallicFactor: 0.1, roughnessFactor: 0.6 } },
  { name: 'crown', pbrMetallicRoughness: { baseColorFactor: [0.82, 0.84, 0.88, 1], metallicFactor: 0.6, roughnessFactor: 0.3 } },
];

// Pack every attribute into one buffer.
const chunks = [];
const bufferViews = [];
const accessors = [];
let offset = 0;
function addView(typed, target) {
  const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  const pad = (4 - (bytes.length % 4)) % 4;
  chunks.push(bytes, Buffer.alloc(pad));
  bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
  offset += bytes.length + pad;
  return bufferViews.length - 1;
}
function addAccessor(view, componentType, count, type, extra = {}) {
  accessors.push({ bufferView: view, componentType, count, type, ...extra });
  return accessors.length - 1;
}

const primitives = [glass, bands, crown].map((mesh, material) => {
  const pos = new Float32Array(mesh.positions);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], pos[i + k]);
      max[k] = Math.max(max[k], pos[i + k]);
    }
  }
  const count = pos.length / 3;
  return {
    attributes: {
      POSITION: addAccessor(addView(pos, 34962), 5126, count, 'VEC3', { min, max }),
      NORMAL: addAccessor(addView(new Float32Array(mesh.normals), 34962), 5126, count, 'VEC3'),
    },
    indices: addAccessor(addView(new Uint32Array(mesh.indices), 34963), 5125, mesh.indices.length, 'SCALAR'),
    material,
  };
});

const bin = Buffer.concat(chunks);
const json = {
  asset: { version: '2.0', generator: 'gebeta make_placeholder_landmark' },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: 'cbe-hq-placeholder' }],
  meshes: [{ primitives }],
  materials,
  buffers: [{ byteLength: bin.length }],
  bufferViews,
  accessors,
};

let jsonBytes = Buffer.from(JSON.stringify(json));
jsonBytes = Buffer.concat([jsonBytes, Buffer.alloc((4 - (jsonBytes.length % 4)) % 4, 0x20)]);
const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0); // 'glTF'
header.writeUInt32LE(2, 4);
header.writeUInt32LE(12 + 8 + jsonBytes.length + 8 + bin.length, 8);
const chunkHeader = (length, type) => {
  const b = Buffer.alloc(8);
  b.writeUInt32LE(length, 0);
  b.writeUInt32LE(type, 4);
  return b;
};

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(
  out,
  Buffer.concat([header, chunkHeader(jsonBytes.length, 0x4e4f534a), jsonBytes, chunkHeader(bin.length, 0x004e4942), bin])
);
console.log(`wrote ${out} (${(fs.statSync(out).size / 1024).toFixed(1)} KB)`);
