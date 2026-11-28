// Procedural block textures. Every pixel of the 16x16-tile atlas is written here, in code, with no
// image file anywhere: meadow turf, loam, greycliff, bark, canopy, sunsand, springwater, cloudrock,
// skycrystal, flipstone, worldroot and emberstone. One canvas is both the WebGL texture and the
// source for the hotbar icons.

import { BLOCKS } from './config.js';
import { mulberry32 } from './rng.js';

export const TILE_PX = 16;
export const ATLAS_TILES = 16;
export const ATLAS_PX = TILE_PX * ATLAS_TILES;

const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function buildAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_PX;
  canvas.height = ATLAS_PX;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(ATLAS_PX, ATLAS_PX);
  const px = image.data;

  const put = (tx, ty, x, y, color) => {
    const ax = tx * TILE_PX + x;
    const ay = ty * TILE_PX + y;
    const i = (ay * ATLAS_PX + ax) * 4;
    px[i] = clamp(color[0]);
    px[i + 1] = clamp(color[1]);
    px[i + 2] = clamp(color[2]);
    px[i + 3] = color[3] === undefined ? 255 : clamp(color[3]);
  };

  const tile = (index, paint) => {
    const tx = index % ATLAS_TILES;
    const ty = (index / ATLAS_TILES) | 0;
    const rnd = mulberry32(9001 + index * 7717);
    for (let y = 0; y < TILE_PX; y += 1) {
      for (let x = 0; x < TILE_PX; x += 1) {
        let color = paint(x, y, rnd);
        // A soft edge shadow so adjoining blocks keep a visible seam at any distance.
        const edge = x === 0 || y === 0 ? 0.86 : x === TILE_PX - 1 || y === TILE_PX - 1 ? 0.92 : 1;
        color = [color[0] * edge, color[1] * edge, color[2] * edge, color[3]];
        put(tx, ty, x, y, color);
      }
    }
  };

  const grainy = (base, spread, rnd, extra = 0) => {
    const n = (rnd() - 0.5) * spread + (rnd() < 0.13 ? (rnd() - 0.5) * extra : 0);
    return [base[0] + n, base[1] + n, base[2] + n, 255];
  };

  // Meadow turf, from above: dense blades, a few pale florets.
  tile(0, (x, y, rnd) => {
    const n = rnd();
    let c = grainy([64, 126, 64], 26, rnd, 38);
    if (n > 0.9) c = [98, 164, 78, 255];
    if (n < 0.06) c = [40, 86, 46, 255];
    if (n > 0.965) c = [190, 214, 120, 255];
    return c;
  });

  // Meadow turf from the side: a ragged green lip over dark loam.
  tile(1, (x, y, rnd) => {
    const lip = 3 + Math.round(2.2 * Math.abs(Math.sin(x * 1.7 + 0.6)) + rnd() * 1.4);
    if (y < lip) {
      return grainy([62, 120, 60], 26, rnd, 30);
    }
    if (y < lip + 2) return grainy([48, 88, 48], 16, rnd);
    const c = grainy([120, 83, 54], 30, rnd, 26);
    if (rnd() < 0.14) return [96, 68, 44, 255];
    return c;
  });

  // Loam.
  tile(2, (x, y, rnd) => {
    const n = rnd();
    if (n < 0.08) return [86, 58, 38, 255];
    if (n > 0.94) return [154, 112, 76, 255];
    return grainy([122, 84, 55], 28, rnd, 24);
  });

  // Greycliff stone: mottled rock with hairline cracks.
  tile(3, (x, y, rnd) => {
    let c = grainy([124, 131, 138], 24, rnd, 34);
    if ((x * 3 + y * 5) % 23 === 0) c = [94, 100, 108, 255];
    if ((x + y * 2) % 31 === 0) c = [150, 157, 164, 255];
    if (x > 6 && x < 9 && y > 10 && y < 13 && rnd() < 0.6) c = [98, 104, 112, 255];
    return c;
  });

  // Worldroot: the unbreakable floor of the isles.
  tile(4, (x, y, rnd) => {
    const c = grainy([48, 50, 60], 18, rnd, 12);
    if (rnd() < 0.1) return [30, 32, 41, 255];
    if (x === y && rnd() < 0.4) return [72, 64, 96, 255];
    return c;
  });

  // Pillar bark, from the side: vertical ridges and knots.
  tile(5, (x, y, rnd) => {
    const ridge = Math.sin(x * 0.9) * 8 + Math.sin(x * 2.3 + y) * 4;
    const c = grainy([110, 76, 46], 12, rnd, 14);
    const shade = 1 + ridge / 150;
    if (rnd() < 0.07) return [74, 50, 30, 255];
    return [c[0] * shade, c[1] * shade, c[2] * shade, 255];
  });

  // Pillar bark, from above: growth rings.
  tile(6, (x, y, rnd) => {
    const dx = x - 7.5;
    const dy = y - 7.5;
    const d = Math.sqrt(dx * dx + dy * dy);
    const ring = Math.sin(d * 2.6) * 12;
    const c = grainy([134, 96, 58], 10, rnd, 8);
    return [c[0] + ring, c[1] + ring * 0.8, c[2] + ring * 0.5, 255];
  });

  // Canopy leaves: clumped greens with dark gaps.
  tile(7, (x, y, rnd) => {
    const clump = Math.sin(x * 0.8) * Math.cos(y * 0.9);
    let c = grainy([54, 108, 60], 30, rnd, 30);
    c = mix(c, [86, 150, 74], clump * 0.35 + 0.2);
    if (rnd() < 0.1) c = [34, 72, 42, 255];
    if (rnd() > 0.95) c = [116, 172, 88, 255];
    return c;
  });

  // Sunsand: pale, wind-rippled grains.
  tile(8, (x, y, rnd) => {
    const c = grainy([220, 201, 146], 20, rnd, 18);
    if ((x + y * 3) % 9 === 0) return [236, 220, 170, 255];
    if (rnd() < 0.05) return [188, 166, 112, 255];
    return c;
  });

  // Springwater: translucent blue with drifting highlights.
  tile(9, (x, y, rnd) => {
    const wave = Math.sin(x * 0.5 + y * 0.9) * 10;
    let c = grainy([54, 122, 176, 210], 14, rnd, 10);
    if (wave > 6) c = [92, 166, 212, 210];
    if (rnd() < 0.04) c = [150, 214, 236, 220];
    return c;
  });

  // Cloudrock: the pale underside stone of the floating isles.
  tile(10, (x, y, rnd) => {
    let c = grainy([224, 236, 247], 14, rnd, 10);
    if (Math.sin(x * 0.9 + y * 1.4) > 0.8) c = [206, 221, 236, 255];
    if (rnd() < 0.05) c = [244, 250, 255, 255];
    return c;
  });

  // Skycrystal: faceted cyan gems in a dark host rock, bright enough to read from below.
  tile(11, (x, y, rnd) => {
    const cx = x - 7.5;
    const cy = y - 7.5;
    const d = Math.abs(cx * 0.8) + Math.abs(cy * 0.6);
    const facet = Math.sin((x + y) * 1.3) * 0.5 + Math.sin((x - y) * 0.9) * 0.5;
    if (d < 5.5 + facet * 1.2) {
      let c = mix([56, 184, 212], [156, 246, 255], (5.5 - d) / 5.5);
      if (((x + y) & 3) === 0) c = [198, 132, 255, 255];
      if (d < 1.6) c = [236, 254, 255, 255];
      return c;
    }
    return grainy([70, 80, 96], 18, rnd, 12);
  });

  // Flipstone: a split rune, amber above the diagonal and cyan below it.
  tile(12, (x, y, rnd) => {
    const dx = Math.abs(x - 7.5);
    const dy = Math.abs(y - 7.5);
    const edge = dx + dy;
    if (edge > 6.2) return grainy([52, 48, 62], 16, rnd, 14);
    const line = Math.abs(x - 7.5) + Math.abs(y - 7.5);
    if (line > 5 && line < 6) return [246, 248, 255, 255];
    if (y < 7.5) return mix([255, 150, 74], [255, 208, 120], (8 - y) / 8);
    return mix([70, 224, 226], [180, 250, 255], (y - 8) / 8);
  });

  // Emberstone: dark rock cracked with live orange light.
  tile(13, (x, y, rnd) => {
    const crack = Math.abs(Math.sin(x * 0.8 + y * 0.45) * Math.cos(y * 0.7));
    const c = grainy([62, 48, 46], 16, rnd, 12);
    if (crack > 0.86) return [255, 158, 66, 255];
    if (crack > 0.8) return [190, 92, 42, 255];
    return c;
  });

  // Skycrystal, from above: a cluster of bright shards.
  tile(14, (x, y, rnd) => {
    const dx = x - 7.5;
    const dy = y - 7.5;
    const d = Math.sqrt(dx * dx + dy * dy) + Math.sin(x * 1.7 + y) * 0.8;
    if (d < 2.4) return [240, 255, 255, 255];
    if (d < 5.6) {
      const c = mix([74, 210, 236], [178, 150, 255], (x + y) / 30);
      return [c[0], c[1], c[2], 255];
    }
    return grainy([76, 86, 102], 16, rnd, 10);
  });

  // Voidstone: the dark band at the world's rim.
  tile(15, (x, y, rnd) => {
    const c = grainy([36, 38, 50], 14, rnd, 8);
    if ((x * 7 + y * 3) % 29 === 0) return [58, 62, 80, 255];
    return c;
  });

  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Texture coordinates of one atlas tile, inset by a sliver to stop neighbouring tiles bleeding. */
export function tileUV(index) {
  const tx = index % ATLAS_TILES;
  const ty = (index / ATLAS_TILES) | 0;
  const inset = 0.03;
  return {
    u0: (tx * TILE_PX + inset) / ATLAS_PX,
    u1: ((tx + 1) * TILE_PX - inset) / ATLAS_PX,
    v0: (ty * TILE_PX + inset) / ATLAS_PX,
    v1: ((ty + 1) * TILE_PX - inset) / ATLAS_PX,
  };
}

/** The atlas tile a block shows for a given face direction: 0 top, 1 side, 2 bottom. */
export function blockTile(block, faceKind) {
  const def = BLOCKS[block];
  if (!def || !def.tiles) return TILE.stone;
  return def.tiles[faceKind];
}

/** Draw a block's side texture into a small canvas for the hotbar. */
export function drawBlockIcon(canvas, atlas, block) {
  const def = BLOCKS[block];
  if (!def || !def.tiles) return;
  const ctx = canvas.getContext('2d');
  const index = def.tiles[1];
  const sx = (index % ATLAS_TILES) * TILE_PX;
  const sy = ((index / ATLAS_TILES) | 0) * TILE_PX;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(atlas, sx, sy, TILE_PX, TILE_PX, 0, 0, canvas.width, canvas.height);
}
