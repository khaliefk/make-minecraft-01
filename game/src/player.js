// The player's body: an axis-aligned box that walks, jumps and falls, and whose feet swap ends of the
// box when gravity reverses. Horizontal movement is camera-relative (and stays that way when the view
// rolls upside down); jumping always pushes away from whichever way gravity currently pulls.

import { PLAYER, WATER, WORLD } from './config.js';

const EPS = 1e-4;

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = [0, 0, 0];
    this.vel = [0, 0, 0];
    this.yaw = 0;
    this.pitch = -0.08;
    this.gravityDir = -1;
    this.onGround = false;
    this.inWater = false;
    this.health = PLAYER.maxHealth;
    this.sinceHurt = 10;
    this.coyote = 0;
    this.airTime = 0;
    this.impact = 0;
    this.stepped = false;
    this.stepAccum = 0;
    this.distanceWalked = 0;
    this.bob = 0;
    this.eye = [0, 0, 0];
    this.spawn = { x: 0, y: 0, z: 0 };
  }

  spawnAt(world, point) {
    this.world = world;
    this.pos = [point.x, point.y, point.z];
    this.vel = [0, 0, 0];
    this.yaw = Math.PI * 0.25;
    this.pitch = -0.06;
    this.gravityDir = -1;
    this.onGround = false;
    this.health = PLAYER.maxHealth;
    this.sinceHurt = 10;
    this.impact = 0;
    this.spawn = { ...point };
    this.updateEye();
  }

  get height() {
    return PLAYER.height;
  }

  bounds() {
    const w = PLAYER.halfWidth;
    const h = PLAYER.height;
    return {
      minX: this.pos[0] - w,
      maxX: this.pos[0] + w,
      minY: this.gravityDir < 0 ? this.pos[1] : this.pos[1] - h,
      maxY: this.gravityDir < 0 ? this.pos[1] + h : this.pos[1],
      minZ: this.pos[2] - w,
      maxZ: this.pos[2] + w,
    };
  }

  eyeOffset() {
    return this.gravityDir < 0 ? PLAYER.eyeDown : -PLAYER.eyeUp;
  }

  updateEye() {
    this.eye = [this.pos[0], this.pos[1] + this.eyeOffset(), this.pos[2]];
  }

  forward() {
    const cp = Math.cos(this.pitch);
    return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp];
  }

  right() {
    const f = this.forward();
    return [-f[2], 0, f[0]];
  }

  look(dx, dy, rollSign, sensitivity = 0.0024) {
    this.yaw -= dx * sensitivity * rollSign;
    this.pitch -= dy * sensitivity * rollSign;
    const limit = 1.48;
    if (this.pitch > limit) this.pitch = limit;
    if (this.pitch < -limit) this.pitch = -limit;
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
  }

  setGravity(direction) {
    if (direction === this.gravityDir) return;
    // Keep the body exactly where it is; only its ends swap, so it never ends up inside the ground.
    this.pos[1] += direction > 0 ? PLAYER.height : -PLAYER.height;
    this.gravityDir = direction;
    this.vel[1] = direction * 4.2;
    this.onGround = false;
    this.coyote = 0;
    this.updateEye();
  }

  hurt(amount) {
    this.health = Math.max(0, this.health - amount);
    this.sinceHurt = 0;
  }

  heal(amount) {
    this.health = Math.min(PLAYER.maxHealth, this.health + amount);
  }

  /** One fixed step. Returns an event record the game uses for sound and feedback. */
  update(dt, keys, rollSign) {
    const world = this.world;
    const g = this.gravityDir;
    const active = (code) => keys.has(code);
    this.stepped = false;
    this.impact = 0;

    const fwd = (active('KeyW') ? 1 : 0) - (active('KeyS') ? 1 : 0);
    const strafe = (active('KeyD') ? 1 : 0) - (active('KeyA') ? 1 : 0);
    const sprint = active('ShiftLeft') || active('ShiftRight');

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const forwardFlat = [sinY, 0, cosY];
    const rightFlat = [-cosY, 0, sinY];

    let wishX = forwardFlat[0] * fwd + rightFlat[0] * strafe * rollSign;
    let wishZ = forwardFlat[2] * fwd + rightFlat[2] * strafe * rollSign;
    const wishLen = Math.hypot(wishX, wishZ);
    if (wishLen > 0) {
      wishX /= wishLen;
      wishZ /= wishLen;
    }

    const bodyY = this.pos[1] + (g < 0 ? PLAYER.height * 0.5 : -PLAYER.height * 0.5);
    this.inWater = world.get(Math.floor(this.pos[0]), Math.floor(bodyY), Math.floor(this.pos[2])) === WATER;
    const speed = (sprint ? PLAYER.sprint : PLAYER.walk) * (this.inWater ? 0.6 : 1);
    const accel = this.onGround ? PLAYER.groundAccel : PLAYER.airAccel;
    const targetX = wishX * speed;
    const targetZ = wishZ * speed;
    const maxDv = accel * dt;
    const dvx = targetX - this.vel[0];
    const dvz = targetZ - this.vel[2];
    this.vel[0] += Math.max(-maxDv, Math.min(maxDv, dvx));
    this.vel[2] += Math.max(-maxDv, Math.min(maxDv, dvz));

    if (this.onGround && wishLen === 0) {
      const damp = Math.max(0, 1 - 13 * dt);
      this.vel[0] *= damp;
      this.vel[2] *= damp;
    }

    // Jumping and swimming.
    if (active('Space') && (this.onGround || this.coyote > 0)) {
      this.vel[1] = -g * PLAYER.jump;
      this.onGround = false;
      this.coyote = 0;
      this.jumpSound = true;
    } else if (active('Space') && this.inWater) {
      this.vel[1] = -g * 3.4;
    }

    // Gravity: g is -1 when it pulls down and +1 when it pulls up.
    const gravityScale = this.inWater ? PLAYER.waterGravity : 1;
    this.vel[1] += g * PLAYER.gravity * gravityScale * dt;
    if (this.inWater) {
      const drag = Math.max(0, 1 - PLAYER.waterDrag * dt);
      this.vel[1] *= drag;
    }
    if (g < 0 && this.vel[1] < -PLAYER.terminalDown) this.vel[1] = -PLAYER.terminalDown;
    if (g > 0 && this.vel[1] > PLAYER.terminalUp) this.vel[1] = PLAYER.terminalUp;

    // Move and collide one axis at a time so walls and floors resolve cleanly.
    const wasGround = this.onGround;
    this.onGround = false;
    const fallSpeed = this.vel[1];
    this.moveAxis(0, this.vel[0] * dt);
    this.moveAxis(2, this.vel[2] * dt);
    this.moveAxis(1, this.vel[1] * dt);

    if (this.onGround) {
      this.airTime = 0;
      this.coyote = 0.11;
      if (!wasGround) {
        const impact = Math.abs(fallSpeed);
        if (impact > 5) {
          this.impact = impact;
          if (impact > PLAYER.hurtSpeed) {
            this.hurt((impact - PLAYER.hurtSpeed) * 2.4);
          }
        }
        this.landSound = impact > 8;
      }
    } else {
      this.airTime += dt;
      this.coyote = Math.max(0, this.coyote - dt);
    }

    // Footsteps and view bob, only while actually moving along the ground.
    const horizSpeed = Math.hypot(this.vel[0], this.vel[2]);
    if (this.onGround && horizSpeed > 0.6) {
      this.stepAccum += horizSpeed * dt;
      this.bob += horizSpeed * dt * 1.8;
      this.distanceWalked += horizSpeed * dt;
      if (this.stepAccum > 2.1) {
        this.stepAccum = 0;
        this.stepped = true;
      }
    }
    this.impactY = fallSpeed;

    // Slow recovery once nothing has hurt you for a while.
    this.sinceHurt += dt;
    if (this.sinceHurt > PLAYER.regenDelay && this.onGround) this.heal(PLAYER.regen * dt);

    this.updateEye();
  }

  moveAxis(axis, amount) {
    if (amount === 0) return;
    this.pos[axis] += amount;
    const world = this.world;
    const b = this.bounds();

    let minA;
    let maxA;
    if (axis === 0) { minA = b.minX; maxA = b.maxX; }
    else if (axis === 1) { minA = b.minY; maxA = b.maxY; }
    else { minA = b.minZ; maxA = b.maxZ; }

    const minX = Math.floor(b.minX + EPS);
    const maxX = Math.floor(b.maxX - EPS);
    const minY = Math.floor(b.minY + EPS);
    const maxY = Math.floor(b.maxY - EPS);
    const minZ = Math.floor(b.minZ + EPS);
    const maxZ = Math.floor(b.maxZ - EPS);

    let hit = false;
    let clamp = amount > 0 ? Infinity : -Infinity;
    for (let y = minY; y <= maxY; y += 1) {
      for (let z = minZ; z <= maxZ; z += 1) {
        for (let x = minX; x <= maxX; x += 1) {
          if (!world.isSolid(x, y, z)) continue;
          hit = true;
          if (axis === 0) {
            const face = amount > 0 ? x : x + 1;
            clamp = amount > 0 ? Math.min(clamp, face - PLAYER.halfWidth) : Math.max(clamp, face + PLAYER.halfWidth);
          } else if (axis === 1) {
            const face = amount > 0 ? y : y + 1;
            if (this.gravityDir < 0) {
              clamp = amount > 0 ? Math.min(clamp, face - PLAYER.height) : Math.max(clamp, face);
            } else {
              clamp = amount > 0 ? Math.min(clamp, face) : Math.max(clamp, face + PLAYER.height);
            }
          } else {
            const face = amount > 0 ? z : z + 1;
            clamp = amount > 0 ? Math.min(clamp, face - PLAYER.halfWidth) : Math.max(clamp, face + PLAYER.halfWidth);
          }
        }
      }
    }

    if (hit) {
      if (axis === 0) {
        this.pos[0] = clamp;
        this.vel[0] = 0;
      } else if (axis === 2) {
        this.pos[2] = clamp;
        this.vel[2] = 0;
      } else {
        this.pos[1] = clamp;
        if (amount * this.gravityDir > 0) this.onGround = true;
        this.vel[1] = 0;
      }
    }

    // Keep the body inside the world's footprint: the rim is a fall into the void.
    const worldW = WORLD.x;
    if (this.pos[0] < 0.4) { this.pos[0] = 0.4; this.vel[0] = 0; }
    if (this.pos[0] > worldW - 0.4) { this.pos[0] = worldW - 0.4; this.vel[0] = 0; }
    if (this.pos[2] < 0.4) { this.pos[2] = 0.4; this.vel[2] = 0; }
    if (this.pos[2] > WORLD.z - 0.4) { this.pos[2] = WORLD.z - 0.4; this.vel[2] = 0; }
  }

  intersectsBlock(x, y, z) {
    const b = this.bounds();
    return (
      b.maxX > x && b.minX < x + 1 &&
      b.maxY > y && b.minY < y + 1 &&
      b.maxZ > z && b.minZ < z + 1
    );
  }
}
