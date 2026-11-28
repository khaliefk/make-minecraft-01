// Voxel ray tracing (Amanatides and Woo): walks the grid from the eye along the view direction and
// reports the first solid block it enters, with the face normal needed to place a new block on it.

import { WORLD } from './config.js';

export function raycast(world, origin, direction, maxDistance) {
  const len = Math.hypot(direction[0], direction[1], direction[2]) || 1;
  const dx = direction[0] / len;
  const dy = direction[1] / len;
  const dz = direction[2] / len;

  let x = Math.floor(origin[0]);
  let y = Math.floor(origin[1]);
  let z = Math.floor(origin[2]);

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = stepX === 0 ? Infinity : Math.abs(1 / dx);
  const tDeltaY = stepY === 0 ? Infinity : Math.abs(1 / dy);
  const tDeltaZ = stepZ === 0 ? Infinity : Math.abs(1 / dz);

  let tMaxX = stepX === 0 ? Infinity : (stepX > 0 ? x + 1 - origin[0] : origin[0] - x) * tDeltaX;
  let tMaxY = stepY === 0 ? Infinity : (stepY > 0 ? y + 1 - origin[1] : origin[1] - y) * tDeltaY;
  let tMaxZ = stepZ === 0 ? Infinity : (stepZ > 0 ? z + 1 - origin[2] : origin[2] - z) * tDeltaZ;

  let nx = 0;
  let ny = 0;
  let nz = 0;
  let t = 0;

  if (world.isSolid(x, y, z)) {
    return { x, y, z, nx: 0, ny: 1, nz: 0, distance: 0, block: world.get(x, y, z) };
  }

  while (t <= maxDistance) {
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      t = tMaxX;
      tMaxX += tDeltaX;
      nx = -stepX; ny = 0; nz = 0;
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      t = tMaxY;
      tMaxY += tDeltaY;
      nx = 0; ny = -stepY; nz = 0;
    } else {
      z += stepZ;
      t = tMaxZ;
      tMaxZ += tDeltaZ;
      nx = 0; ny = 0; nz = -stepZ;
    }
    if (t > maxDistance) break;
    if (y < 0 || y >= WORLD.y) break;
    if (x < 0 || x >= WORLD.x || z < 0 || z >= WORLD.z) continue;
    if (world.isSolid(x, y, z)) {
      return { x, y, z, nx, ny, nz, distance: t, block: world.get(x, y, z) };
    }
  }
  return null;
}
