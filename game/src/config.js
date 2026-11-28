// Every tuning number for Skyflip Isles lives here: the world's size, the block catalogue and its
// face tiles, the flip clock, and the player's body, speed and reach. One block is one world unit.

export const STEP = 1 / 60;
export const WORLD = { x: 128, y: 96, z: 128, chunk: 16, water: 30 };
export const SEED = 0x51f11979;

/** Gravity turns over every this many seconds; the last INVERT_WARN of them are the warning. */
export const FLIP_PERIOD = 40;
export const INVERT_WARN = 5;
export const ROLL_TIME = 0.72;

export const GOAL_CRYSTALS = 10;

export const AIR = 0;
export const TURF = 1; // meadow turf
export const LOAM = 2;
export const STONE = 3;
export const BARK = 4;
export const CANOPY = 5;
export const SAND = 6;
export const WATER = 7;
export const CLOUDROCK = 8;
export const SKYCRYSTAL = 9;
export const FLIPSTONE = 10;
export const WORLDROOT = 11;
export const EMBER = 12;

/** Atlas tile numbers (16 tiles across, 16 pixels each) for the top, side and bottom of a block. */
export const TILE = {
  turfTop: 0,
  turfSide: 1,
  loam: 2,
  stone: 3,
  worldroot: 4,
  barkSide: 5,
  barkTop: 6,
  canopy: 7,
  sand: 8,
  water: 9,
  cloudrock: 10,
  skycrystal: 11,
  flipstone: 12,
  ember: 13,
  crystalTop: 14,
  voidstone: 15,
};

/**
 * The block catalogue: its name, the three atlas tiles its faces use, whether it stops the player,
 * how long it takes to mine in seconds, whether it glows, and what mining it leaves behind.
 * `drop: null` means the block is a resource and is not carried as a placeable block.
 */
export const BLOCKS = [
  { name: 'Air', tiles: null, solid: false, placeable: false, hardness: 0, emissive: 0 },
  { name: 'Meadow Turf', tiles: [TILE.turfTop, TILE.turfSide, TILE.loam], solid: true, placeable: false, hardness: 0.42, emissive: 0, drop: LOAM },
  { name: 'Loam', tiles: [TILE.loam, TILE.loam, TILE.loam], solid: true, placeable: true, hardness: 0.36, emissive: 0, drop: LOAM },
  { name: 'Greycliff', tiles: [TILE.stone, TILE.stone, TILE.stone], solid: true, placeable: true, hardness: 0.85, emissive: 0, drop: STONE },
  { name: 'Pillar Bark', tiles: [TILE.barkTop, TILE.barkSide, TILE.barkTop], solid: true, placeable: true, hardness: 0.55, emissive: 0, drop: BARK },
  { name: 'Canopy', tiles: [TILE.canopy, TILE.canopy, TILE.canopy], solid: true, placeable: true, hardness: 0.18, emissive: 0, drop: CANOPY },
  { name: 'Sunsand', tiles: [TILE.sand, TILE.sand, TILE.sand], solid: true, placeable: true, hardness: 0.3, emissive: 0, drop: SAND },
  { name: 'Springwater', tiles: [TILE.water, TILE.water, TILE.water], solid: false, placeable: false, hardness: 0, emissive: 0, liquid: true },
  { name: 'Cloudrock', tiles: [TILE.cloudrock, TILE.cloudrock, TILE.cloudrock], solid: true, placeable: true, hardness: 0.5, emissive: 0, drop: CLOUDROCK },
  { name: 'Skycrystal', tiles: [TILE.skycrystal, TILE.skycrystal, TILE.crystalTop], solid: true, placeable: false, hardness: 0.9, emissive: 1.25, drop: null },
  { name: 'Flipstone', tiles: [TILE.flipstone, TILE.flipstone, TILE.flipstone], solid: true, placeable: false, hardness: 0.7, emissive: 0.75, drop: null },
  { name: 'Worldroot', tiles: [TILE.worldroot, TILE.worldroot, TILE.worldroot], solid: true, placeable: false, hardness: Infinity, emissive: 0, drop: null },
  { name: 'Emberstone', tiles: [TILE.ember, TILE.ember, TILE.ember], solid: true, placeable: true, hardness: 0.6, emissive: 0.9, drop: EMBER },
];

/** The placeable blocks in hotbar order; keys 1 to 7 select them. */
export const HOTBAR = [LOAM, STONE, BARK, CANOPY, SAND, CLOUDROCK, EMBER];

export const PLAYER = {
  halfWidth: 0.3,
  height: 1.78,
  eyeDown: 1.62, // eye above the feet when gravity pulls down
  eyeUp: 1.52, // eye below the "feet" (the top of the body) when gravity pulls up
  walk: 5.4,
  sprint: 8.2,
  groundAccel: 46,
  airAccel: 15,
  jump: 8.4,
  gravity: 27,
  terminalDown: 46,
  terminalUp: 24,
  waterGravity: 0.28,
  waterDrag: 3.2,
  reach: 6,
  maxHealth: 100,
  hurtSpeed: 17,
  regen: 3.5,
  regenDelay: 5,
};

/** Per-face brightness, so a block reads as a solid object even without a light model. */
export const FACE_LIGHT = {
  top: 1.0,
  sideX: 0.8,
  sideZ: 0.68,
  bottom: 0.52,
};
