// The rules of Skyflip Isles: the title/play/pause/win/lose states, the forty-second flip clock, the
// mining and building loop, crystal and flipstone effects, score, vigor and the two ways to lose.
// The renderer draws; this module decides what is true.

import {
  BLOCKS, HOTBAR, LOAM, BARK, CANOPY, STONE, SAND, CLOUDROCK, EMBER,
  SKYCRYSTAL, FLIPSTONE, WORLDROOT, WATER, AIR,
  FLIP_PERIOD, INVERT_WARN, ROLL_TIME, GOAL_CRYSTALS, SEED, WORLD,
} from './config.js';
import { World } from './world.js';
import { Player } from './player.js';
import { raycast } from './raycast.js';

const FOG = [0.93, 0.82, 0.69];
const BASE_FOV = 1.29;

const PARTICLE_COLORS = {
  [LOAM]: [0.5, 0.35, 0.22],
  [3]: [0.55, 0.58, 0.62],
  [BARK]: [0.43, 0.31, 0.19],
  [CANOPY]: [0.28, 0.5, 0.3],
  [SAND]: [0.86, 0.79, 0.56],
  [CLOUDROCK]: [0.9, 0.94, 0.99],
  [SKYCRYSTAL]: [0.4, 0.8, 1.0],
  [FLIPSTONE]: [1.0, 0.66, 0.34],
  [EMBER]: [1.0, 0.5, 0.18],
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class Game {
  constructor({ canvas, renderer, hud, audio, atlas }) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.hud = hud;
    this.audio = audio;
    this.atlas = atlas;

    this.world = new World(SEED);
    this.renderer.setAtlas(atlas);
    this.renderer.buildWorld(this.world);

    this.player = new Player(this.world);
    this.player.spawnAt(this.world, this.world.spawn);

    this.state = 'title';
    this.time = 0;
    this.runTime = 0;
    this.flipTime = 0;
    this.roll = 0;
    this.rollTarget = 0;
    this.cameraShake = 0;
    this.fov = BASE_FOV;

    this.crystals = 0;
    this.score = 0;
    this.mined = 0;
    this.flips = 0;
    this.inventory = { [LOAM]: 12, [BARK]: 6, [CANOPY]: 4 };
    this.selected = 0;

    this.keys = new Set();
    this.leftDown = false;
    this.target = null;
    this.mining = { progress: 0, key: '', tick: 0 };
    this.particles = [];
    this.pointerLocked = false;
    this.hadLock = false;
    this.flashTimer = 0;
    this.onScreenChange = null;

    this.bindButtons();
    this.hud.setVisible(false);
    this.hud.screen('title');
    this.hud.setHotbar(this.inventory, this.selected);
  }

  // ------------------------------------------------------------------ screens and lifecycle
  bindButtons() {
    const on = (id, fn) => {
      const node = document.getElementById(id);
      if (node) node.addEventListener('click', (e) => {
        e.stopPropagation();
        fn();
      });
    };
    on('btn-start', () => this.start());
    on('btn-resume', () => this.resume());
    on('btn-pause-restart', () => this.restart());
    on('btn-restart-win', () => this.restart());
    on('btn-restart-lose', () => this.restart());
  }

  start() {
    if (this.state !== 'title') return;
    this.audio.ensure();
    this.audio.setWind(0.25);
    this.state = 'playing';
    this.runTime = 0;
    this.hud.screen(null);
    this.hud.setVisible(true);
    this.hud.setHint('MINE WITH LMB · PLACE WITH RMB · DIG FLIPSTONE TO TURN THE SKY');
    this.requestLock();
    this.hud.toast('THE ISLES ARE YOURS TO STRIP · FIND 10 SKYCRYSTALS', '', 3200);
  }

  requestLock() {
    if (document.pointerLockElement === this.canvas) return;
    try {
      const result = this.canvas.requestPointerLock?.();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch {
      /* A browser may refuse pointer lock outside a gesture; keyboard play still works. */
    }
  }

  onLockChange(locked) {
    this.pointerLocked = locked;
    if (locked) {
      this.hadLock = true;
      return;
    }
    if (this.hadLock && this.state === 'playing') this.pause();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.leftDown = false;
    this.keys.clear();
    this.hud.showPause(this.stats());
    this.hud.setHint(null);
    if (document.pointerLockElement) document.exitPointerLock?.();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.hud.screen(null);
    this.audio.ensure();
    this.requestLock();
  }

  togglePause() {
    if (this.state === 'playing') this.pause();
    else if (this.state === 'paused') this.resume();
  }

  restart() {
    if (this.state === 'loading') return;
    this.state = 'loading';
    this.keys.clear();
    this.leftDown = false;
    this.hud.screen(null);
    this.hud.setVisible(false);
    this.setBoot('RAISING THE ISLES AGAIN…');
    if (document.pointerLockElement) document.exitPointerLock?.();
    const build = () => {
      this.world = new World(SEED);
      this.renderer.buildWorld(this.world);
      this.player = new Player(this.world);
      this.player.spawnAt(this.world, this.world.spawn);
      this.crystals = 0;
      this.score = 0;
      this.mined = 0;
      this.flips = 0;
      this.flipTime = 0;
      this.runTime = 0;
      this.roll = 0;
      this.rollTarget = 0;
      this.inventory = { [LOAM]: 12, [BARK]: 6, [CANOPY]: 4 };
      this.selected = 0;
      this.particles = [];
      this.target = null;
      this.mining = { progress: 0, key: '', tick: 0 };
      this.state = 'playing';
      this.setBoot('');
      this.hud.setVisible(true);
      this.hud.screen(null);
      this.audio.ensure();
      this.requestLock();
      this.hud.toast('A FRESH RUN · THE SAME TURNING SKY', '', 2600);
      this.syncHud();
    };
    // Let the boot screen paint before the world is rebuilt.
    setTimeout(() => {
      if (this.state === 'loading') build();
    }, 60);
  }

  setBoot(text) {
    const boot = document.getElementById('boot');
    if (!boot) return;
    if (!text) {
      boot.classList.add('hidden');
      return;
    }
    boot.textContent = text;
    boot.classList.remove('hidden');
  }

  win() {
    if (this.state !== 'playing') return;
    this.state = 'won';
    this.keys.clear();
    this.leftDown = false;
    this.hud.showWin(this.stats());
    this.hud.setHint(null);
    this.audio.win();
    this.audio.setTension(0);
    if (document.pointerLockElement) document.exitPointerLock?.();
  }

  lose(kind) {
    if (this.state !== 'playing') return;
    this.state = 'lost';
    this.keys.clear();
    this.leftDown = false;
    const reason = kind === 'hurt'
      ? {
        eyebrow: 'YOUR VIGOR RAN OUT',
        title: 'BROKEN ON THE ROCKS',
        copy: 'The landing was too hard. The crystals are still up there, glowing under the isles.',
      }
      : {
        eyebrow: 'THE SKY TOOK YOU',
        title: 'LOST TO THE VOID',
        copy: 'You slipped past the rim of the world with the skycrystals still unclaimed.',
      };
    this.hud.showLose(reason, this.stats());
    this.hud.setHint(null);
    this.audio.lose();
    this.audio.setTension(0);
    if (document.pointerLockElement) document.exitPointerLock?.();
  }

  stats() {
    const minutes = Math.floor(this.runTime / 60);
    const seconds = Math.floor(this.runTime % 60);
    return [
      { label: 'SKYCRYSTALS', value: `${this.crystals}/${GOAL_CRYSTALS}` },
      { label: 'SCORE', value: String(this.score) },
      { label: 'MINED', value: String(this.mined) },
      { label: 'FLIPS', value: String(this.flips) },
      { label: 'TIME', value: `${minutes}:${String(seconds).padStart(2, '0')}` },
    ];
  }

  // ------------------------------------------------------------------ input entry points
  keyDown(event) {
    const code = event.code;
    if (code === 'Escape') {
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused') this.resume();
      return;
    }
    if (code === 'KeyM') {
      this.audio.ensure();
      this.audio.setMuted(!this.audio.muted);
      this.hud.toast(this.audio.muted ? 'SOUND OFF' : 'SOUND ON', '', 1200);
      return;
    }
    if (code === 'KeyR' && (this.state === 'won' || this.state === 'lost')) {
      this.restart();
      return;
    }
    if (this.state === 'title' && (code === 'Enter' || code === 'Space')) {
      this.start();
      return;
    }
    if (this.state !== 'playing') return;
    if (/^Digit[1-7]$/.test(code)) {
      this.selectSlot(Number(code.slice(5)) - 1);
      return;
    }
    if (code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' || code === 'Space' ||
        code === 'ShiftLeft' || code === 'ShiftRight') {
      this.keys.add(code);
      event.preventDefault();
    }
  }

  keyUp(event) {
    this.keys.delete(event.code);
  }

  look(dx, dy) {
    if (this.state !== 'playing') return;
    const rollSign = Math.cos(this.roll);
    this.player.look(dx, dy, Math.abs(rollSign) < 0.2 ? Math.sign(rollSign) || 1 : rollSign);
  }

  mouseDown(button) {
    if (this.state !== 'playing') return;
    if (button === 0) this.leftDown = true;
    else if (button === 2) this.placeSelected();
  }

  mouseUp(button) {
    if (button === 0) this.leftDown = false;
  }

  selectSlot(index) {
    if (index >= 0 && index < HOTBAR.length) {
      this.selected = index;
      this.syncHud();
    }
  }

  cycleSlot(direction) {
    if (this.state !== 'playing') return;
    this.selected = (this.selected + direction + HOTBAR.length) % HOTBAR.length;
    this.syncHud();
  }

  addCrystal(count = 1) {
    this.crystals += count;
    this.score += count * 100;
    this.syncHud();
    if (this.crystals >= GOAL_CRYSTALS) this.win();
  }

  // ------------------------------------------------------------------ simulation
  tick(dt) {
    this.time += dt;
    this.rollTarget = this.player.gravityDir > 0 ? Math.PI : 0;
    const rollSpeed = Math.PI / ROLL_TIME;
    if (this.roll < this.rollTarget) this.roll = Math.min(this.rollTarget, this.roll + rollSpeed * dt);
    else if (this.roll > this.rollTarget) this.roll = Math.max(this.rollTarget, this.roll - rollSpeed * dt);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 1.8);
    this.updateParticles(dt);

    if (this.state === 'playing') {
      this.runTime += dt;
      this.flipTime += dt;
      this.player.update(dt, this.keys, Math.cos(this.roll));

      if (this.player.stepped) this.audio.step();
      if (this.player.jumpSound) {
        this.player.jumpSound = false;
        this.audio.jump();
      }
      if (this.player.impact > 12) {
        this.audio.hurt();
        this.cameraShake = Math.max(this.cameraShake, 0.5);
      }

      const eye = this.player.eye;
      const forward = this.player.forward();
      this.target = raycast(this.world, eye, forward, 6.0);

      this.updateMining(dt);

      const remaining = FLIP_PERIOD - this.flipTime;
      const warning = remaining <= INVERT_WARN;
      this.audio.setTension(warning ? 1 - Math.max(0, remaining) / INVERT_WARN : 0);
      this.audio.setWind(clamp(0.2 + this.player.pos[1] / 90, 0.15, 1));
      if (remaining <= 0) this.doFlip('clock');

      if (this.player.health <= 0) this.lose('hurt');
      if (this.player.pos[1] < -5 || this.player.pos[1] > WORLD.y + 3) this.lose('void');

      // Splash-like feedback for landing in water.
      if (this.player.inWater && Math.abs(this.player.vel[1]) > 12 && this.flashTimer <= 0) {
        this.flashTimer = 1;
        this.audio.noise({ dur: 0.4, freq: 900, gain: 0.14, type: 'lowpass', sweepTo: 220 });
      }
      this.flashTimer = Math.max(0, this.flashTimer - dt);

      this.syncHud();
    } else if (this.state === 'title') {
      this.updateTitleCamera();
    } else if (this.state === 'paused') {
      this.audio.setTension(0);
    }
  }

  updateMining(dt) {
    const target = this.target;
    const key = target ? `${target.x},${target.y},${target.z}` : '';
    if (key !== this.mining.key) {
      this.mining.key = key;
      this.mining.progress = 0;
    }
    if (!this.leftDown || !target || this.state !== 'playing') {
      this.mining.progress = Math.max(0, this.mining.progress - dt * 1.6);
      return;
    }
    const block = this.world.get(target.x, target.y, target.z);
    const def = BLOCKS[block];
    if (!def || def.hardness === Infinity) {
      if (this.mining.progress === 0) this.hud.toast('WORLDROOT · THE ISLE KEEPS ITS FLOOR', 'rose', 1800);
      this.mining.progress = 0;
      return;
    }
    this.mining.progress += dt / def.hardness;
    this.mining.tick += dt;
    if (this.mining.tick > 0.24) {
      this.mining.tick = 0;
      this.audio.mineTick();
      this.spawnBlockParticles(target.x, target.y, target.z, block, 2, 0.55);
    }
    if (this.mining.progress >= 1) {
      this.breakTarget();
      this.mining.progress = 0;
      this.mining.key = '';
    }
  }

  breakTarget() {
    const t = this.target;
    if (!t) return false;
    const block = this.world.get(t.x, t.y, t.z);
    if (block === AIR || block === WATER) return false;
    const def = BLOCKS[block];
    if (def.hardness === Infinity) return false;

    this.world.set(t.x, t.y, t.z, AIR);
    this.renderer.markChunkDirty(this.world, t.x, t.y, t.z);
    this.spawnBlockParticles(t.x + 0.5, t.y + 0.5, t.z + 0.5, block, 16, 1);
    this.mined += 1;
    this.score += 1;
    this.audio.blockBreak();

    if (block === SKYCRYSTAL) {
      this.crystals += 1;
      this.score += 100;
      this.audio.crystal();
      this.hud.flash('rgba(150, 240, 255, 0.35)');
      this.hud.toast(`SKYCRYSTAL ${this.crystals}/${GOAL_CRYSTALS} · THE SKY PAYS FOR ITS SECRETS`, 'gold', 2600);
      if (this.crystals >= GOAL_CRYSTALS) this.win();
    } else if (block === FLIPSTONE) {
      this.score += 75;
      this.audio.flipstone();
      this.doFlip('flipstone');
    } else if (block === EMBER) {
      this.score += 10;
    }

    if (def.drop !== null && def.drop !== undefined) {
      this.inventory[def.drop] = (this.inventory[def.drop] || 0) + 1;
    }
    this.syncHud();
    return true;
  }

  placeSelected() {
    if (this.state !== 'playing') return false;
    const t = this.target;
    if (!t) return false;
    const x = t.x + t.nx;
    const y = t.y + t.ny;
    const z = t.z + t.nz;
    if (!this.world.inBounds(x, y, z)) return false;
    const existing = this.world.get(x, y, z);
    if (existing !== AIR && existing !== WATER) return false;
    const block = HOTBAR[this.selected];
    if ((this.inventory[block] || 0) <= 0) {
      this.hud.toast(`OUT OF ${BLOCKS[block].name.toUpperCase()} · MINE MORE`, 'rose', 1500);
      return false;
    }
    if (this.player.intersectsBlock(x, y, z)) {
      this.hud.toast('NO ROOM FOR THAT HERE', '', 1200);
      return false;
    }
    this.world.set(x, y, z, block);
    this.renderer.markChunkDirty(this.world, x, y, z);
    this.inventory[block] -= 1;
    this.audio.place();
    this.spawnBlockParticles(x + 0.5, y + 0.5, z + 0.5, block, 4, 0.5);
    this.syncHud();
    return true;
  }

  doFlip(source) {
    if (this.state !== 'playing') return;
    this.flips += 1;
    this.flipTime = 0;
    this.player.setGravity(-this.player.gravityDir);
    this.rollTarget = this.player.gravityDir > 0 ? Math.PI : 0;
    this.cameraShake = 0.85;
    this.audio.flip();
    this.hud.flash(this.player.gravityDir > 0
      ? 'rgba(255, 203, 138, 0.5)'
      : 'rgba(160, 238, 255, 0.45)');
    this.audio.setTension(0);
    if (source === 'flipstone') {
      this.hud.toast('FLIPSTONE · THE SKY ANSWERS · FALLING ' + (this.player.gravityDir > 0 ? 'UP' : 'DOWN'), 'gold', 2600);
    } else {
      this.hud.toast(this.player.gravityDir > 0
        ? 'GRAVITY FLIPS · FALL UP ONTO THE ISLES'
        : 'GRAVITY FLIPS · THE GROUND PULLS YOU HOME', 'gold', 2800);
    }
    const p = this.player.pos;
    for (let i = 0; i < 46; i += 1) {
      const ang = (i / 46) * Math.PI * 2;
      this.particles.push({
        x: p[0] + Math.cos(ang) * 0.8,
        y: p[1] + this.player.height * 0.5 + Math.sin(ang * 3) * 0.4,
        z: p[2] + Math.sin(ang) * 0.8,
        vx: Math.cos(ang) * 2.6,
        vy: (this.player.gravityDir > 0 ? 1 : -1) * (1 + (i % 5) * 0.4),
        vz: Math.sin(ang) * 2.6,
        life: 0.9 + (i % 4) * 0.12,
        max: 1.2,
        size: 0.09,
        r: this.player.gravityDir > 0 ? 1 : 0.5,
        g: this.player.gravityDir > 0 ? 0.8 : 0.9,
        b: this.player.gravityDir > 0 ? 0.45 : 1,
      });
    }
    this.syncHud();
  }

  spawnBlockParticles(x, y, z, block, count, scale = 1) {
    const color = PARTICLE_COLORS[block] || [0.7, 0.7, 0.7];
    for (let i = 0; i < count; i += 1) {
      const ang = Math.random() * Math.PI * 2;
      const speed = (0.6 + Math.random() * 2.1) * scale;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.6,
        y: y + (Math.random() - 0.5) * 0.6,
        z: z + (Math.random() - 0.5) * 0.6,
        vx: Math.cos(ang) * speed,
        vy: (Math.random() - 0.3) * speed,
        vz: Math.sin(ang) * speed,
        life: 0.45 + Math.random() * 0.5,
        max: 0.95,
        size: (0.06 + Math.random() * 0.08) * scale,
        r: color[0],
        g: color[1],
        b: color[2],
      });
    }
    if (this.particles.length > 700) this.particles.splice(0, this.particles.length - 700);
  }

  updateParticles(dt) {
    const g = this.player.gravityDir;
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= g * 16 * dt;
      p.vx *= 0.985;
      p.vz *= 0.985;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (this.world.isSolid(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))) {
        p.vy = -p.vy * 0.25;
        p.y += g * 0.02;
        p.vx *= 0.4;
        p.vz *= 0.4;
      }
    }
  }

  // ------------------------------------------------------------------ HUD and camera
  syncHud() {
    const remaining = FLIP_PERIOD - this.flipTime;
    const warning = remaining <= INVERT_WARN;
    const p = this.player.pos;
    this.hud.update({
      crystals: this.crystals,
      score: this.score,
      mined: this.mined,
      flipRemaining: remaining,
      flipPeriod: FLIP_PERIOD,
      warning,
      flipping: Math.abs(this.roll - this.rollTarget) > 0.01,
      gravityDir: this.player.gravityDir,
      health: this.player.health,
      sheltered: this.world.canopyAbove(p[0], this.player.eye[1], p[2]) > 0,
      counts: this.inventory,
      selected: this.selected,
      mining: this.mining.progress,
      target: Boolean(this.target),
    });

    if (this.state === 'playing') {
      if (!this.pointerLocked) this.hud.setHint('CLICK THE WORLD TO CAPTURE THE MOUSE · ESC PAUSES');
      else if (this.runTime < 13) this.hud.setHint('LMB MINE · RMB PLACE · DIG FLIPSTONE TO TURN THE SKY');
      else this.hud.setHint(null);
    }
  }

  updateTitleCamera() {
    const isle = this.world.islands[0] || { x: 64, y: 62, z: 64 };
    const angle = this.time * 0.055 + 0.4;
    const radius = 58;
    this.titleEye = [
      isle.x + Math.cos(angle) * radius,
      isle.y + 17 + Math.sin(this.time * 0.21) * 3.4,
      isle.z + Math.sin(angle) * radius,
    ];
    const target = [isle.x, isle.y - 8, isle.z];
    const dx = target[0] - this.titleEye[0];
    const dy = target[1] - this.titleEye[1];
    const dz = target[2] - this.titleEye[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    this.titleForward = [dx / len, dy / len, dz / len];
  }

  camera() {
    if (this.state === 'title') {
      const eye = this.titleEye || [64, 70, 64];
      const forward = this.titleForward || [0, -0.3, -1];
      return { eye, forward, up: [0, 1, 0], fov: 1.16 };
    }
    const player = this.player;
    const eye = [player.eye[0], player.eye[1], player.eye[2]];
    if (player.onGround) eye[1] += Math.sin(player.bob * 2.1) * 0.035;
    const shake = this.cameraShake;
    let forward = player.forward();
    if (shake > 0.001) {
      const t = this.time * 61;
      forward = [
        forward[0] + Math.sin(t) * shake * 0.018,
        forward[1] + Math.cos(t * 1.7) * shake * 0.018,
        forward[2] + Math.cos(t * 1.3) * shake * 0.018,
      ];
      const l = Math.hypot(forward[0], forward[1], forward[2]) || 1;
      forward = [forward[0] / l, forward[1] / l, forward[2] / l];
      eye[0] += Math.sin(t * 0.7) * shake * 0.05;
      eye[1] += Math.cos(t * 0.9) * shake * 0.05;
    }
    let right = [-forward[2], 0, forward[0]];
    const rl = Math.hypot(right[0], right[2]) || 1;
    right = [right[0] / rl, 0, right[2] / rl];
    const up0 = [
      right[1] * forward[2] - right[2] * forward[1],
      right[2] * forward[0] - right[0] * forward[2],
      right[0] * forward[1] - right[1] * forward[0],
    ];
    const c = Math.cos(this.roll);
    const s = Math.sin(this.roll);
    const up = [
      up0[0] * c + right[0] * s,
      up0[1] * c + right[1] * s,
      up0[2] * c + right[2] * s,
    ];
    const moving = Math.hypot(player.vel[0], player.vel[2]);
    const wantFov = BASE_FOV + (moving > 6.5 ? 0.045 : 0) + (this.state === 'playing' ? 0 : 0.02);
    this.fov += (wantFov - this.fov) * 0.08;
    return { eye, forward, up, fov: this.fov };
  }

  draw() {
    const cam = this.camera();
    this.renderer.setCamera(cam.eye, cam.forward, cam.up, cam.fov);
    this.renderer.render({
      eye: cam.eye,
      forward: cam.forward,
      up: cam.up,
      fogColor: FOG,
      fogNear: 52,
      fogFar: 138,
      drawDistance: 150,
      time: this.time,
      roll: this.roll / Math.PI,
      target: this.state === 'playing' ? this.target : null,
      particles: this.particles,
    });
  }
}
