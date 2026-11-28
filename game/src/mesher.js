// Turns a 16x16x16 chunk of blocks into two triangle soups: the opaque blocks and the water. Faces
// between two solid blocks are never emitted; each remaining face carries its atlas tile and a baked
// light from its direction plus a small ambient-occlusion test at each corner, so blocks read as
// solid without any runtime lighting pass.

import { AIR, WATER, BLOCKS, FACE_LIGHT, WORLD } from './config.js';
import { tileUV } from './textures.js';

// Faces, in the order +X, -X, +Y, -Y, +Z, -Z. Each corner is [x, y, z, u, v]; v runs 0 at the top of
// the tile so side textures keep their grass lip up. Winding is counter-clockwise seen from outside.
const FACES = [
  {
    n: [1, 0, 0], kind: 1, shade: FACE_LIGHT.sideX,
    corners: [[1, 0, 1, 0, 1], [1, 0, 0, 1, 1], [1, 1, 0, 1, 0], [1, 1, 1, 0, 0]],
  },
  {
    n: [-1, 0, 0], kind: 1, shade: FACE_LIGHT.sideX,
    corners: [[0, 0, 0, 0, 1], [0, 0, 1, 1, 1], [0, 1, 1, 1, 0], [0, 1, 0, 0, 0]],
  },
  {
    n: [0, 1, 0], kind: 0, shade: FACE_LIGHT.top,
    corners: [[0, 1, 1, 0, 0], [1, 1, 1, 1, 0], [1, 1, 0, 1, 1], [0, 1, 0, 0, 1]],
  },
  {
    n: [0, -1, 0], kind: 2, shade: FACE_LIGHT.bottom,
    corners: [[0, 0, 0, 0, 1], [1, 0, 0, 1, 1], [1, 0, 1, 1, 0], [0, 0, 1, 0, 0]],
  },
  {
    n: [0, 0, 1], kind: 1, shade: FACE_LIGHT.sideZ,
    corners: [[0, 0, 1, 0, 1], [1, 0, 1, 1, 1], [1, 1, 1, 1, 0], [0, 1, 1, 0, 0]],
  },
  {
    n: [0, 0, -1], kind: 1, shade: FACE_LIGHT.sideZ,
    corners: [[1, 0, 0, 0, 1], [0, 0, 0, 1, 1], [0, 1, 0, 1, 0], [1, 1, 0, 0, 0]],
  },
];

const AO_LEVEL = [0.5, 0.68, 0.85, 1];

class FloatBuffer {
  constructor(capacity = 1 << 14) {
    this.array = new Float32Array(capacity);
    this.length = 0;
  }

  ensure(extra) {
    if (this.length + extra <= this.array.length) return;
    let size = this.array.length * 2;
    while (size < this.length + extra) size *= 2;
    const next = new Float32Array(size);
    next.set(this.array.subarray(0, this.length));
    this.array = next;
  }

  push(x, y, z, u, v, light) {
    this.ensure(6);
    const a = this.array;
    let i = this.length;
    a[i] = x; a[i + 1] = y; a[i + 2] = z;
    a[i + 3] = u; a[i + 4] = v; a[i + 5] = light;
    this.length += 6;
  }

  result() {
    return this.array.subarray(0, this.length);
  }
}

/** Baked light for one face corner: face shade, sky ambient by height, and corner occlusion. */
function cornerLight(world, x, y, z, face, corner, outdoor) {
  const sx = corner[0] ? 1 : -1;
  const sy = corner[1] ? 1 : -1;
  const sz = corner[2] ? 1 : -1;
  const n = face.n;
  let light = face.shade * outdoor;

  if (n[0] !== 0) {
    const s1 = world.isSolid(x + n[0], y + sy, z) ? 1 : 0;
    const s2 = world.isSolid(x + n[0], y, z + sz) ? 1 : 0;
    const c = world.isSolid(x + n[0], y + sy, z + sz) ? 1 : 0;
    light *= AO_LEVEL[s1 && s2 ? 0 : 3 - (s1 + s2 + c)];
  } else if (n[1] !== 0) {
    const s1 = world.isSolid(x + sx, y + n[1], z) ? 1 : 0;
    const s2 = world.isSolid(x, y + n[1], z + sz) ? 1 : 0;
    const c = world.isSolid(x + sx, y + n[1], z + sz) ? 1 : 0;
    light *= AO_LEVEL[s1 && s2 ? 0 : 3 - (s1 + s2 + c)];
  } else {
    const s1 = world.isSolid(x + sx, y, z + n[2]) ? 1 : 0;
    const s2 = world.isSolid(x, y + sy, z + n[2]) ? 1 : 0;
    const c = world.isSolid(x + sx, y + sy, z + n[2]) ? 1 : 0;
    light *= AO_LEVEL[s1 && s2 ? 0 : 3 - (s1 + s2 + c)];
  }

  if (face.kind === 0 || face.kind === 2) light *= 1.02;
  return Math.min(1.45, light);
}

/** Mesh one chunk. Returns { opaque, water } as Float32Array vertex buffers (x, y, z, u, v, light). */
export function buildChunkMesh(world, cx, cy, cz) {
  const opaque = new FloatBuffer(16384);
  const water = new FloatBuffer(1024);
  const chunk = WORLD.chunk;
  const SX = WORLD.x;
  const SY = WORLD.y;
  const SZ = WORLD.z;
  const x0 = cx * chunk;
  const y0 = cy * chunk;
  const z0 = cz * chunk;
  const maxX = Math.min(x0 + chunk, SX);
  const maxY = Math.min(y0 + chunk, SY);
  const maxZ = Math.min(z0 + chunk, SZ);

  for (let y = y0; y < maxY; y += 1) {
    const outdoor = 0.8 + 0.2 * Math.min(1, y / 46);
    for (let z = z0; z < maxZ; z += 1) {
      for (let x = x0; x < maxX; x += 1) {
        const block = world.get(x, y, z);
        if (block === AIR) continue;
        const def = BLOCKS[block];
        const isWater = block === WATER;
        const target = isWater ? water : opaque;

        for (let f = 0; f < 6; f += 1) {
          const face = FACES[f];
          const nx = x + face.n[0];
          const ny = y + face.n[1];
          const nz = z + face.n[2];
          const neighbor = world.get(nx, ny, nz);
          if (isWater) {
            if (neighbor !== AIR) continue;
          } else if (neighbor !== AIR && neighbor !== WATER) {
            continue;
          }
          const uv = tileUV(def.tiles[face.kind]);
          const cs = face.corners;
          const lights = [0, 0, 0, 0];
          for (let k = 0; k < 4; k += 1) {
            let l = cornerLight(world, x, y, z, face, cs[k], outdoor);
            if (def.emissive) l = Math.min(1.6, l * (1 + def.emissive * 0.9));
            lights[k] = l;
          }
          const tri = [0, 1, 2, 0, 2, 3];
          for (let t = 0; t < 6; t += 1) {
            const k = tri[t];
            const c = cs[k];
            target.push(
              x + c[0], y + c[1], z + c[2],
              c[3] ? uv.u1 : uv.u0,
              c[4] ? uv.v1 : uv.v0,
              lights[k],
            );
          }
        }
      }
    }
  }

  return { opaque: opaque.result(), water: water.result() };
}
