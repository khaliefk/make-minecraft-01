// The one seeded world: a lake-strewn ground world under a scatter of floating isles. The isles have
// flat undersides you can stand on when gravity turns up, and their skycrystals only grow on the
// underside, so the flip is the only way to reach them. Flipstone grows just under the turf and in
// some island keels, and emberstone glows in the deep rock.

import {
  AIR, TURF, LOAM, STONE, BARK, CANOPY, SAND, WATER, CLOUDROCK, SKYCRYSTAL,
  FLIPSTONE, WORLDROOT, EMBER, WORLD, SEED, BLOCKS,
} from './config.js';
import { fbm2, fbm3, hash2, hash3, mulberry32, noise2 } from './rng.js';

const SX = WORLD.x;
const SY = WORLD.y;
const SZ = WORLD.z;
const WATER_Y = WORLD.water;

export class World {
  constructor(seed = SEED) {
    this.seed = seed;
    this.data = new Uint8Array(SX * SY * SZ);
    this.heights = new Int16Array(SX * SZ);
    this.islands = [];
    this.spawn = { x: SX / 2 + 0.5, y: 60, z: SZ / 2 + 0.5 };
    this.crystalTotal = 0;
    this.flipstoneTotal = 0;
    this.generate();
    this.meshes = new Map();
    this.dirty = new Set();
  }

  index(x, y, z) {
    return x + SX * (z + SZ * y);
  }

  inBounds(x, y, z) {
    return x >= 0 && x < SX && y >= 0 && y < SY && z >= 0 && z < SZ;
  }

  get(x, y, z) {
    if (!this.inBounds(x, y, z)) return AIR;
    return this.data[this.index(x, y, z)];
  }

  set(x, y, z, block) {
    if (!this.inBounds(x, y, z)) return false;
    const i = this.index(x, y, z);
    if (this.data[i] === block) return false;
    this.data[i] = block;
    return true;
  }

  setIfAir(x, y, z, block) {
    if (this.get(x, y, z) === AIR) return this.set(x, y, z, block);
    return false;
  }

  isSolid(x, y, z) {
    return BLOCKS[this.get(x, y, z)].solid === true;
  }

  isLiquid(x, y, z) {
    return BLOCKS[this.get(x, y, z)].liquid === true;
  }

  surfaceHeight(x, z) {
    if (x < 0 || x >= SX || z < 0 || z >= SZ) return 0;
    return this.heights[x + z * SX];
  }

  /** True when a solid block sits anywhere above the given point: the next up-flip has a landing. */
  canopyAbove(x, y, z) {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    for (let by = Math.floor(y) + 1; by < SY; by += 1) {
      if (this.isSolid(bx, by, bz)) return by;
    }
    return 0;
  }

  // ------------------------------------------------------------------ generation
  generate() {
    const seed = this.seed;
    const rnd = mulberry32(seed ^ 0x9e3779b9);

    // The ground: rolling hills, ridges and broad lakes.
    for (let z = 0; z < SZ; z += 1) {
      for (let x = 0; x < SX; x += 1) {
        const base = fbm2(x * 0.024, z * 0.024, 4, seed);
        const ridge = fbm2(x * 0.061, z * 0.061, 3, seed + 77);
        const detail = fbm2(x * 0.13, z * 0.13, 2, seed + 311);
        let h = Math.floor(36 + (base - 0.5) * 34 + (ridge - 0.5) * 12 + (detail - 0.5) * 3);
        if (h < 8) h = 8;
        if (h > 52) h = 52;
        this.heights[x + z * SX] = h;
      }
    }

    for (let z = 0; z < SZ; z += 1) {
      for (let x = 0; x < SX; x += 1) {
        const h = this.heights[x + z * SX];
        const beach = h <= WATER_Y + 1;
        this.set(x, 0, z, WORLDROOT);
        this.set(x, 1, z, WORLDROOT);
        this.set(x, 2, z, WORLDROOT);
        for (let y = 3; y <= h; y += 1) {
          if (y === h) this.set(x, y, z, beach ? SAND : TURF);
          else if (y > h - 4) this.set(x, y, z, beach ? SAND : LOAM);
          else this.set(x, y, z, STONE);
        }
        for (let y = h + 1; y <= WATER_Y; y += 1) this.set(x, y, z, WATER);
      }
    }

    // Caves: broad hollows under the hills, kept well clear of the surface and the worldroot.
    for (let z = 2; z < SZ - 2; z += 1) {
      for (let x = 2; x < SX - 2; x += 1) {
        const h = this.heights[x + z * SX];
        for (let y = 5; y < h - 3; y += 1) {
          const n = fbm3(x * 0.062, y * 0.075, z * 0.062, 2, seed + 404);
          if (n > 0.605) {
            this.set(x, y, z, AIR);
          }
        }
      }
    }

    // Trees, only on dry turf and never right at the rim.
    for (let z = 4; z < SZ - 4; z += 1) {
      for (let x = 4; x < SX - 4; x += 1) {
        const h = this.heights[x + z * SX];
        if (this.get(x, h, z) !== TURF || h <= WATER_Y + 2) continue;
        if (hash2(x, z, seed + 9) > 0.0062) continue;
        const trunk = 4 + Math.floor(hash2(x, z, seed + 19) * 3);
        const top = h + trunk;
        if (top > SY - 6) continue;
        for (let y = h + 1; y <= top; y += 1) this.set(x, y, z, BARK);
        for (let dy = -2; dy <= 2; dy += 1) {
          for (let dz = -2; dz <= 2; dz += 1) {
            for (let dx = -2; dx <= 2; dx += 1) {
              const dist = Math.abs(dx) + Math.abs(dy) + Math.abs(dz);
              if (dist > 3) continue;
              if (dist === 3 && hash3(x + dx, top + dy, z + dz, seed) < 0.35) continue;
              this.setIfAir(x + dx, top + dy, z + dz, CANOPY);
            }
          }
        }
        this.setIfAir(x, top + 1, z, CANOPY);
      }
    }

    // Flipstone: shallow veins under the turf (and a few outcrops) so it is findable by digging a
    // little, and it flips the player up into open sky rather than into a cave roof.
    let placedFlip = 0;
    for (let i = 0; i < 150; i += 1) {
      const x = 5 + Math.floor(rnd() * (SX - 10));
      const z = 5 + Math.floor(rnd() * (SZ - 10));
      const h = this.heights[x + z * SX];
      if (h <= WATER_Y + 1) continue;
      const depth = i < 12 ? 0 : 1 + Math.floor(rnd() * 4);
      const y = h - depth;
      const target = this.get(x, y, z);
      if (target === TURF || target === LOAM || target === STONE) {
        this.set(x, y, z, FLIPSTONE);
        placedFlip += 1;
        if (rnd() < 0.45 && this.get(x + 1, y, z) === STONE) {
          this.set(x + 1, y, z, FLIPSTONE);
          placedFlip += 1;
        }
      }
    }
    this.flipstoneTotal += placedFlip;

    // Emberstone: glowing pockets in the deep rock, a light to find while digging.
    for (let i = 0; i < 46; i += 1) {
      const x = 4 + Math.floor(rnd() * (SX - 8));
      const z = 4 + Math.floor(rnd() * (SZ - 8));
      const h = this.heights[x + z * SX];
      const y = 6 + Math.floor(rnd() * Math.max(3, h - 10));
      for (let k = 0; k < 1 + Math.floor(rnd() * 3); k += 1) {
        const bx = x + (k === 0 ? 0 : Math.floor(rnd() * 3) - 1);
        const by = y + Math.floor(rnd() * 2);
        if (this.get(bx, by, z) === STONE) this.set(bx, by, z, EMBER);
      }
    }

    // Choose a dry, flat landing for the player, then hang the home isle above it: the first flip
    // needs somewhere to land, and the player should be able to see it on the way down.
    this.findSpawn();
    this.carveIsland(
      Math.floor(this.spawn.x),
      this.spawn.y + 26,
      Math.floor(this.spawn.z),
      15, 13, 9, seed + 1, true,
    );

    // The rest of the sky isles.
    let tries = 0;
    while (this.islands.length < 19 && tries < 220) {
      tries += 1;
      const rx = 6 + rnd() * 7;
      const rz = 6 + rnd() * 6;
      const thickness = 6 + rnd() * 4;
      const cx = 16 + rnd() * (SX - 32);
      const cz = 16 + rnd() * (SZ - 32);
      const cy = 58 + rnd() * 18;
      const x = Math.round(cx);
      const z = Math.round(cz);
      // Keep clear of the seabed and the trees: the keel must hang in open air.
      let maxH = 0;
      for (let dz = -Math.round(rz); dz <= Math.round(rz); dz += 1) {
        for (let dx = -Math.round(rx); dx <= Math.round(rx); dx += 1) {
          maxH = Math.max(maxH, this.surfaceHeight(x + dx, z + dz));
        }
      }
      const bottom = Math.round(cy - thickness);
      if (bottom < maxH + 9 || cy + 4 > SY - 8) continue;
      let tooClose = false;
      for (const isle of this.islands) {
        const gap = Math.hypot(isle.x - x, isle.z - z);
        if (gap < (isle.rx + rx) * 0.62 && Math.abs(isle.y - Math.round(cy)) < 14) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      this.carveIsland(x, Math.round(cy), z, rx, rz, thickness, seed + 100 + tries, false);
    }

    // Crystal spires: free-floating lances of skycrystal high above the isles.
    for (let i = 0; i < 7; i += 1) {
      const x = 18 + Math.floor(rnd() * (SX - 36));
      const z = 18 + Math.floor(rnd() * (SZ - 36));
      const y = 78 + Math.floor(rnd() * 10);
      const length = 2 + Math.floor(rnd() * 3);
      for (let k = 0; k < length; k += 1) this.setIfAir(x, y - k, z, SKYCRYSTAL);
      this.crystalTotal += length;
    }
  }

  /** Build one flattened island, its underside crystals, flipstone keels and hanging ember lamps. */
  carveIsland(cx, cy, cz, rx, rz, thickness, seed, isSpawn) {
    const x0 = Math.round(cx);
    const z0 = Math.round(cz);
    const bottomAt = (dx, dz, d2) => {
      if (d2 > 0.72) return Math.round(cy - thickness + (d2 - 0.72) * 12);
      return Math.round(cy - thickness);
    };
    const topAt = (d2) => Math.round(cy + 2.1 * (1 - d2));

    for (let dz = -Math.ceil(rz); dz <= Math.ceil(rz); dz += 1) {
      for (let dx = -Math.ceil(rx); dx <= Math.ceil(rx); dx += 1) {
        const wobble = 0.85 + noise2((x0 + dx) * 0.35, (z0 + dz) * 0.35, seed) * 0.3;
        let d2 = ((dx / (rx + 0.5)) ** 2 + (dz / (rz + 0.5)) ** 2) * wobble;
        if (d2 > 1) continue;
        const top = topAt(d2);
        const bottom = bottomAt(dx, dz, d2);
        for (let y = bottom; y <= top; y += 1) {
          if (y > SY - 2) continue;
          let block = CLOUDROCK;
          if (y === top) block = TURF;
          else if (y > top - 3) block = LOAM;
          else if (y > bottom + 1) block = STONE;
          if (this.get(x0 + dx, y, z0 + dz) === AIR) this.set(x0 + dx, y, z0 + dz, block);
        }
      }
    }

    const isle = {
      x: x0,
      y: cy,
      z: z0,
      rx: Math.round(rx),
      rz: Math.round(rz),
      thickness: Math.round(thickness),
      bottom: Math.round(cy - thickness),
      crystals: 0,
      spawn: isSpawn,
    };
    this.islands.push(isle);

    const rnd = mulberry32(seed ^ 0x1234567);
    // Flat underside: locate the keel column and set gems flush into it, plus a few hanging shards.
    const columns = [];
    for (let i = 0; i < 26; i += 1) {
      const ang = rnd() * Math.PI * 2;
      const rad = Math.sqrt(rnd()) * 0.86;
      const dx = Math.round(Math.cos(ang) * rad * rx);
      const dz = Math.round(Math.sin(ang) * rad * rz);
      const x = x0 + dx;
      const z = z0 + dz;
      let y = isle.bottom + 4;
      let bottomY = 0;
      while (y > isle.bottom - 6) {
        if (this.get(x, y, z) === CLOUDROCK) {
          bottomY = y;
          break;
        }
        y -= 1;
      }
      if (bottomY > 0) columns.push({ x, z, y: bottomY });
    }

    const crystalSpots = isSpawn ? 4 : 2 + Math.floor(rnd() * 2);
    for (let i = 0; i < crystalSpots && i < columns.length; i += 1) {
      const spot = columns[i];
      this.set(spot.x, spot.y, spot.z, SKYCRYSTAL);
      isle.crystals += 1;
      this.crystalTotal += 1;
      if (rnd() < 0.5) {
        const below = spot.y - 1;
        if (this.get(spot.x, below, spot.z) === AIR) {
          this.set(spot.x, below, spot.z, SKYCRYSTAL);
          isle.crystals += 1;
          this.crystalTotal += 1;
        }
      }
    }

    const flipChance = isSpawn ? 1 : rnd() < 0.55 ? 1 : 0;
    for (let i = 0; i < flipChance && columns.length; i += 1) {
      const spot = columns[columns.length - 1 - i];
      this.set(spot.x, spot.y, spot.z, FLIPSTONE);
      this.flipstoneTotal += 1;
    }

    if (columns.length && rnd() < 0.65) {
      const spot = columns[Math.floor(columns.length / 2)];
      if (this.get(spot.x, spot.y - 1, spot.z) === AIR && this.get(spot.x, spot.y, spot.z) !== SKYCRYSTAL) {
        this.set(spot.x, spot.y - 1, spot.z, EMBER);
      }
    }
  }

  findSpawn() {
    let best = null;
    let bestScore = -Infinity;
    const cx = SX / 2;
    const cz = SZ / 2;
    for (let z = 44; z <= 84; z += 1) {
      for (let x = 44; x <= 84; x += 1) {
        const h = this.heights[x + z * SX];
        if (h <= WATER_Y + 2 || h > 46) continue;
        let flat = 0;
        for (let dz = -2; dz <= 2; dz += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            flat += Math.abs(this.heights[(x + dx) + (z + dz) * SX] - h);
          }
        }
        const top = this.get(x, h, z);
        if (top !== TURF) continue;
        const canopy = this.get(x, h + 2, z) !== AIR || this.get(x, h + 3, z) !== AIR;
        const score = -flat - Math.hypot(x - cx, z - cz) * 0.15 - (canopy ? 40 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = { x: x + 0.5, y: h + 1, z: z + 0.5 };
        }
      }
    }
    if (!best) best = { x: cx + 0.5, y: this.surfaceHeight(cx, cz) + 1, z: cz + 0.5 };
    // Clear the spawn column and its immediate headroom of trees.
    for (let dz = -1; dz <= 1; dz += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let y = Math.floor(best.y); y < Math.floor(best.y) + 6; y += 1) {
          const b = this.get(Math.floor(best.x) + dx, y, Math.floor(best.z) + dz);
          if (b === BARK || b === CANOPY) this.set(Math.floor(best.x) + dx, y, Math.floor(best.z) + dz, AIR);
        }
      }
    }
    this.spawn = best;
  }

  /** An air position just under a crystal-bearing island keel, for tests and the sky screenshot. */
  findSkyPerch() {
    for (const isle of this.islands) {
      if (isle.crystals < 2) continue;
      for (let dz = -isle.rz; dz <= isle.rz; dz += 1) {
        for (let dx = -isle.rx; dx <= isle.rx; dx += 1) {
          const x = isle.x + dx;
          const z = isle.z + dz;
          for (let y = isle.bottom - 1; y < isle.bottom + 6; y += 1) {
            if (this.get(x, y, z) === SKYCRYSTAL && this.get(x, y + 1, z) !== AIR) {
              return { x: x + 0.5, y: isle.bottom, z: z + 0.5, island: isle };
            }
          }
        }
      }
    }
    return { x: this.spawn.x, y: 56, z: this.spawn.z, island: null };
  }

  countBlocks() {
    const counts = new Array(BLOCKS.length).fill(0);
    for (let i = 0; i < this.data.length; i += 1) counts[this.data[i]] += 1;
    return counts;
  }
}
