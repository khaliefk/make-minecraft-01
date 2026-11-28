// Screenshot staging for ?shot=start|play|sky|win|lose. Each staged scene is a real state of the game
// (same world, same HUD, same renderer); it just picks the player's spot and the clock so a still frame
// shows the moment it is meant to show. The page sets window.__shotReady once a few frames have drawn.

import {
  FLIP_PERIOD, LOAM, BARK, STONE, CLOUDROCK, CANOPY, SAND, SKYCRYSTAL, AIR,
} from './config.js';

export function shotName() {
  const params = new URLSearchParams(window.location.search);
  return params.get('shot');
}

function playing(game) {
  game.state = 'playing';
  game.hud.setVisible(true);
  game.hud.screen(null);
  game.hud.setHint(null);
}

function faceTowards(game, x, z) {
  const p = game.player.pos;
  game.player.yaw = Math.atan2(x - p[0], z - p[2]);
}

export function stageShot(game, name) {
  const world = game.world;
  const player = game.player;

  if (name === 'start') {
    game.state = 'title';
    game.hud.setVisible(false);
    game.hud.screen('title');
    game.time = 0;
    return;
  }

  if (name === 'play') {
    playing(game);
    player.spawnAt(world, world.spawn);
    const h = Math.floor(world.spawn.y) - 1;
    const sx = Math.floor(world.spawn.x);
    const sz = Math.floor(world.spawn.z);
    // A short built stair of cloudrock and a dug pit, so the shot shows both halves of the loop.
    for (let i = 0; i < 4; i += 1) {
      const x = sx + 3 + i;
      const z = sz - 2;
      const top = world.surfaceHeight(x, z);
      world.set(x, top + 1 + i, z, CLOUDROCK);
      if (i < 2) world.set(x, top + 1 + i + 1, z, STONE);
      world.set(x, top, z, LOAM);
    }
    for (let x = -2; x <= -1; x += 1) {
      for (let z = -1; z <= 1; z += 1) {
        world.set(sx + x, h, sz + z, AIR);
        world.set(sx + x, h - 1, sz + z, AIR);
      }
    }
    game.renderer.markChunkDirty(world, sx, h, sz);
    game.renderer.markChunkDirty(world, sx + 3, h + 2, sz - 2);
    game.renderer.markChunkDirty(world, sx, h - 1, sz);

    game.inventory = { [LOAM]: 9, [STONE]: 23, [BARK]: 6, [CANOPY]: 4, [SAND]: 2, [CLOUDROCK]: 11 };
    game.selected = 5;
    game.crystals = 2;
    game.mined = 19;
    game.score = 214;
    game.flips = 1;
    game.flipTime = 13.4;
    game.runTime = 52;
    player.pitch = 0.2;
    faceTowards(game, world.islands[0].x, world.islands[0].z);
    game.syncHud();
    game.hud.toast('CLOUDRACK PLACED · 8 TO GO', '', 4000);
    return;
  }

  if (name === 'sky') {
    playing(game);
    const isle = world.islands[0];
    let spot = null;
    for (let dz = -3; dz <= 3 && !spot; dz += 1) {
      for (let dx = -3; dx <= 3 && !spot; dx += 1) {
        const x = isle.x + dx;
        const z = isle.z + dz;
        const y = isle.bottom;
        if (world.get(x, y, z) === SKYCRYSTAL && world.get(x, y - 3, z) === AIR) spot = { x, y, z };
      }
    }
    if (!spot) spot = { x: isle.x, y: isle.bottom, z: isle.z };
    player.pos = [spot.x + 2.5, isle.bottom, spot.z + 2.5];
    player.vel = [0, 0, 0];
    player.gravityDir = 1;
    player.onGround = true;
    player.yaw = Math.atan2(spot.x - player.pos[0], spot.z - player.pos[2]);
    player.pitch = 0.95;
    player.updateEye();
    game.roll = Math.PI;
    game.rollTarget = Math.PI;
    game.flipTime = FLIP_PERIOD - 3.6;
    game.runTime = 96;
    game.crystals = 7;
    game.mined = 46;
    game.score = 1180;
    game.flips = 4;
    game.inventory = { [LOAM]: 5, [STONE]: 12, [BARK]: 3, [CANOPY]: 7, [SAND]: 4, [CLOUDROCK]: 9 };
    game.selected = 3;
    game.syncHud();
    return;
  }

  if (name === 'win') {
    playing(game);
    player.spawnAt(world, world.spawn);
    faceTowards(game, world.islands[0].x, world.islands[0].z);
    player.pitch = 0.42;
    game.crystals = 9;
    game.mined = 64;
    game.score = 1490;
    game.flips = 6;
    game.runTime = 188;
    game.addCrystal(1);
    game.hud.setVisible(true);
    return;
  }

  if (name === 'lose') {
    playing(game);
    player.spawnAt(world, world.spawn);
    game.crystals = 4;
    game.mined = 31;
    game.score = 402;
    game.flips = 3;
    game.runTime = 121;
    faceTowards(game, world.islands[0].x, world.islands[0].z);
    game.lose('void');
    return;
  }
}
