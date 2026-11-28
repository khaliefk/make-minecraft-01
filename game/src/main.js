// Entry point: build the procedural atlas and the world, wire input, run the fixed-step loop, and
// expose a small debug handle used by the game's own play-test and screenshot tooling.

import { STEP } from './config.js';
import { buildAtlas } from './textures.js';
import { Renderer } from './renderer.js';
import { Hud } from './hud.js';
import { AudioEngine } from './audio.js';
import { Game } from './game.js';
import { Input } from './input.js';
import { shotName, stageShot } from './shots.js';

const canvas = document.getElementById('scene');
const boot = document.getElementById('boot');
const shot = shotName();
let framesDrawn = 0;

try {
  const atlas = buildAtlas();
  const renderer = new Renderer(canvas);
  const hud = new Hud(atlas);
  const audio = new AudioEngine();
  const game = new Game({ canvas, renderer, hud, audio, atlas });
  const input = new Input(canvas, game);
  input.attach();

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.resize(Math.floor(window.innerWidth * dpr), Math.floor(window.innerHeight * dpr));
  };
  resize();
  window.addEventListener('resize', resize);

  if (shot) stageShot(game, shot);
  if (boot) boot.classList.add('hidden');

  // A compact handle for automated checks: it can look, walk, flip the sky and inspect the world.
  window.__skyflip = {
    version: '1.0',
    get state() { return game.state; },
    get gravity() { return game.player.gravityDir; },
    get shot() { return shot; },
    stats() {
      return {
        state: game.state,
        crystals: game.crystals,
        score: game.score,
        mined: game.mined,
        flips: game.flips,
        gravity: game.player.gravityDir,
        health: game.player.health,
        pos: [...game.player.pos],
        eye: [...game.player.eye],
        yaw: game.player.yaw,
        pitch: game.player.pitch,
        forward: game.player.forward(),
        onGround: game.player.onGround,
        inWater: game.player.inWater,
        target: game.target ? { ...game.target } : null,
        inventory: { ...game.inventory },
        selected: game.selected,
        flipRemaining: game.flipTime ? 40 - game.flipTime : 40,
        roll: game.roll,
        particles: game.particles.length,
        islands: game.world.islands.length,
        pointerLocked: game.pointerLocked,
      };
    },
    start() { game.start(); },
    pause() { game.pause(); },
    resume() { game.resume(); },
    restart() { game.restart(); },
    teleport(x, y, z) {
      game.player.pos = [x, y, z];
      game.player.vel = [0, 0, 0];
      game.player.updateEye();
      game.target = null;
    },
    look(yaw, pitch) {
      game.player.yaw = yaw;
      game.player.pitch = pitch;
      game.player.updateEye();
    },
    lookAt(x, y, z) {
      const eye = game.player.eye;
      const dx = x - eye[0];
      const dy = y - eye[1];
      const dz = z - eye[2];
      game.player.yaw = Math.atan2(dx, dz);
      const horiz = Math.hypot(dx, dz) || 1;
      game.player.pitch = Math.atan2(dy, horiz);
      game.player.updateEye();
    },
    flip() { game.doFlip('debug'); },
    setFlipRemaining(seconds) { game.flipTime = Math.max(0, 40 - seconds); game.syncHud(); },
    giveCrystals(n = 1) { game.addCrystal(n); },
    setHealth(n) { game.player.health = n; game.syncHud(); },
    setMining(on) { game.leftDown = Boolean(on); },
    mine() { return game.breakTarget(); },
    place() { return game.placeSelected(); },
    key(code) { game.keys.add(code); },
    keyUp(code) { game.keys.delete(code); },
    step(count = 1) {
      for (let i = 0; i < count; i += 1) game.tick(STEP);
    },
    world: {
      get: (x, y, z) => game.world.get(x, y, z),
      set: (x, y, z, block) => {
        const ok = game.world.set(x, y, z, block);
        game.renderer.markChunkDirty(game.world, x, y, z);
        return ok;
      },
    },
    nearestCrystal() {
      const p = game.player.pos;
      let best = null;
      let bestD = Infinity;
      const w = game.world;
      for (let y = 0; y < w.data.length; y += 1) {
        if (w.data[y] !== 9) continue;
        const x = y % 128;
        const z = Math.floor(y / 128) % 128;
        const yy = Math.floor(y / (128 * 128));
        const d = Math.hypot(x - p[0], yy - p[1], z - p[2]);
        if (d < bestD) { bestD = d; best = { x, y: yy, z }; }
      }
      return best;
    },
    skyPerch() { return game.world.findSkyPerch(); },
    islands() { return game.world.islands.map((i) => ({ ...i })); },
    spawn() { return { ...game.world.spawn }; },
    crystalTotal() { return game.world.crystalTotal; },
    viewport() { return { width: renderer.width, height: renderer.height }; },
    frames() { return framesDrawn; },
    bench() {
      const times = [];
      for (let i = 0; i < 3; i += 1) {
        const t0 = performance.now();
        game.draw();
        times.push(performance.now() - t0);
      }
      return times;
    },
    stepTimed(count = 10) {
      const t0 = performance.now();
      for (let i = 0; i < count; i += 1) game.tick(STEP);
      return performance.now() - t0;
    },
    rendererStats() { return { ...renderer.stats }; },
  };

  let last = performance.now();
  let accumulator = 0;

  function frame(now) {
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (game.state === 'playing') {
      accumulator += dt;
      let steps = 0;
      while (accumulator >= STEP && steps < 8) {
        game.tick(STEP);
        accumulator -= STEP;
        steps += 1;
      }
      if (steps >= 8) accumulator = 0;
    } else {
      accumulator = 0;
      game.tick(Math.min(dt, 0.05));
    }
    game.draw();
    framesDrawn += 1;
    if (framesDrawn === 7) window.__shotReady = true;
    requestAnimationFrame(frame);
  }

  requestAnimationFrame((now) => {
    last = now;
    frame(now);
  });
} catch (error) {
  if (boot) {
    boot.classList.remove('hidden');
    boot.textContent = `THE ISLES COULD NOT FORM: ${error.message}`;
  }
  throw error;
}
