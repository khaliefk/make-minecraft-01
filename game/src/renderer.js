// The 3D renderer: one WebGL program for the block chunks, one for the procedural sky, one for the
// block highlight, one for the break particles. Nothing here loads a file: the atlas is a canvas
// painted in textures.js and every buffer is built from the world in memory.

import { WORLD } from './config.js';
import { createProgram, perspective, lookAt, multiply, invert } from './glutil.js';
import { buildChunkMesh } from './mesher.js';

const CHUNK = WORLD.chunk;
const CHUNKS_X = WORLD.x / CHUNK;
const CHUNKS_Y = WORLD.y / CHUNK;
const CHUNKS_Z = WORLD.z / CHUNK;

const WORLD_VS = `
attribute vec3 aPos;
attribute vec2 aUV;
attribute float aLight;
uniform mat4 uViewProj;
varying vec2 vUV;
varying float vLight;
varying float vDist;
void main() {
  vec4 p = uViewProj * vec4(aPos, 1.0);
  vUV = aUV;
  vLight = aLight;
  vDist = p.w;
  gl_Position = p;
}`;

const WORLD_FS = `
precision mediump float;
uniform sampler2D uTex;
uniform vec3 uFogColor;
uniform vec2 uFog;
uniform float uAlpha;
varying vec2 vUV;
varying float vLight;
varying float vDist;
void main() {
  vec4 c = texture2D(uTex, vUV);
  if (c.a < 0.04) discard;
  vec3 col = c.rgb * vLight;
  float f = clamp((vDist - uFog.x) / (uFog.y - uFog.x), 0.0, 1.0);
  f = f * f * (3.0 - 2.0 * f);
  col = mix(col, uFogColor, f * 0.88);
  gl_FragColor = vec4(col, c.a * uAlpha);
}`;

const SKY_VS = `
attribute vec2 aPos;
varying vec2 vNdc;
void main() {
  vNdc = aPos;
  gl_Position = vec4(aPos, 0.9999, 1.0);
}`;

const SKY_FS = `
precision highp float;
varying vec2 vNdc;
uniform mat4 uInvViewProj;
uniform vec3 uCam;
uniform float uTime;
uniform float uRoll;
void main() {
  vec4 far = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(far.xyz / far.w - uCam);
  float y = dir.y;
  vec3 horizon = vec3(1.00, 0.78, 0.58);
  vec3 lower = vec3(0.28, 0.40, 0.55);
  vec3 mid = vec3(0.51, 0.77, 0.95);
  vec3 zenith = vec3(0.09, 0.25, 0.55);
  vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, y));
  col = mix(col, zenith, smoothstep(0.16, 0.92, y));
  if (y < 0.0) col = mix(horizon, lower, smoothstep(0.0, -0.55, y));

  vec3 sunDir = normalize(vec3(0.42, 0.46, -0.78));
  float sd = max(dot(dir, sunDir), 0.0);
  col += vec3(1.0, 0.86, 0.62) * pow(sd, 380.0) * 2.0;
  col += vec3(1.0, 0.70, 0.44) * pow(sd, 10.0) * 0.22;

  if (y > 0.01) {
    vec2 cp = dir.xz / max(y, 0.03);
    vec2 q = cp * 0.55 + vec2(uTime * 0.0045, uTime * 0.0019);
    float n = sin(q.x * 0.75 + sin(q.y * 0.9) * 1.6) + sin(q.y * 1.35 + sin(q.x * 0.6) * 1.2) * 0.75;
    n += sin((q.x + q.y) * 2.3 + uTime * 0.01) * 0.18;
    float cl = smoothstep(0.62, 1.42, n) * smoothstep(0.0, 0.22, y) * 0.6;
    col = mix(col, vec3(0.98, 0.99, 1.0), cl);
  }

  float star = step(0.99935, fract(sin(dot(floor(dir.xz * 620.0 + dir.y * 60.0), vec2(12.9898, 78.233))) * 43758.5453));
  col += vec3(star) * smoothstep(0.34, 0.85, y) * 0.5;
  col += vec3(0.04, 0.06, 0.12) * uRoll;
  gl_FragColor = vec4(col, 1.0);
}`;

const LINE_VS = `
attribute vec3 aPos;
uniform mat4 uViewProj;
uniform vec3 uPos;
uniform float uScale;
void main() {
  gl_Position = uViewProj * vec4(aPos * uScale + uPos, 1.0);
}`;

const LINE_FS = `
precision mediump float;
uniform vec4 uColor;
void main() { gl_FragColor = uColor; }`;

const PART_VS = `
attribute vec3 aPos;
attribute vec3 aColor;
attribute float aSize;
uniform mat4 uViewProj;
uniform float uPointScale;
varying vec3 vColor;
void main() {
  vec4 p = uViewProj * vec4(aPos, 1.0);
  gl_Position = p;
  gl_PointSize = clamp(aSize * uPointScale / max(1.0, p.w), 2.0, 30.0);
  vColor = aColor;
}`;

const PART_FS = `
precision mediump float;
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  if (dot(d, d) > 0.25) discard;
  gl_FragColor = vec4(vColor, 0.92);
}`;

function edgeGeometry() {
  const e = [
    [0, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 1], [1, 0, 1, 0, 0, 1], [0, 0, 1, 0, 0, 0],
    [0, 1, 0, 1, 1, 0], [1, 1, 0, 1, 1, 1], [1, 1, 1, 0, 1, 1], [0, 1, 1, 0, 1, 0],
    [0, 0, 0, 0, 1, 0], [1, 0, 0, 1, 1, 0], [1, 0, 1, 1, 1, 1], [0, 0, 1, 0, 1, 1],
  ];
  return new Float32Array(e.flat());
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const options = { antialias: false, alpha: false, depth: true, powerPreference: 'high-performance' };
    const gl = canvas.getContext('webgl', options) || canvas.getContext('experimental-webgl', options);
    if (!gl) throw new Error('Skyflip Isles needs WebGL, which this browser did not provide.');
    this.gl = gl;

    this.worldProgram = createProgram(gl, WORLD_VS, WORLD_FS, 'world');
    this.skyProgram = createProgram(gl, SKY_VS, SKY_FS, 'sky');
    this.lineProgram = createProgram(gl, LINE_VS, LINE_FS, 'line');
    this.partProgram = createProgram(gl, PART_VS, PART_FS, 'particle');

    this.worldLoc = this.locations(this.worldProgram, ['aPos', 'aUV', 'aLight'], ['uViewProj', 'uTex', 'uFogColor', 'uFog', 'uAlpha']);
    this.skyLoc = this.locations(this.skyProgram, ['aPos'], ['uInvViewProj', 'uCam', 'uTime', 'uRoll']);
    this.lineLoc = this.locations(this.lineProgram, ['aPos'], ['uViewProj', 'uPos', 'uScale', 'uColor']);
    this.partLoc = this.locations(this.partProgram, ['aPos', 'aColor', 'aSize'], ['uViewProj', 'uPointScale']);

    this.skyQuad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyQuad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    this.edgeBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, edgeGeometry(), gl.STATIC_DRAW);

    this.particleBuffer = gl.createBuffer();
    this.particleCapacity = 0;

    this.atlasTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.chunks = [];
    this.chunkMap = new Map();
    this.width = 1;
    this.height = 1;
    this.fov = 1.2;
    this.view = new Float32Array(16);
    this.proj = new Float32Array(16);
    this.viewProj = new Float32Array(16);
    this.invViewProj = new Float32Array(16);
    this.frustum = [new Float32Array(4), new Float32Array(4), new Float32Array(4), new Float32Array(4), new Float32Array(4), new Float32Array(4)];
    this.stats = { chunksDrawn: 0, facesDrawn: 0 };
  }

  locations(program, attribs, uniforms) {
    const out = { attrib: {}, uniform: {} };
    for (const name of attribs) out.attrib[name] = this.gl.getAttribLocation(program, name);
    for (const name of uniforms) out.uniform[name] = this.gl.getUniformLocation(program, name);
    return out;
  }

  setAtlas(canvas) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  }

  resize(width, height) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.gl.viewport(0, 0, this.width, this.height);
  }

  // ------------------------------------------------------------------ chunk meshes
  buildWorld(world) {
    this.world = world;
    this.releaseChunks();
    for (let cy = 0; cy < CHUNKS_Y; cy += 1) {
      for (let cz = 0; cz < CHUNKS_Z; cz += 1) {
        for (let cx = 0; cx < CHUNKS_X; cx += 1) {
          this.uploadChunk(world, cx, cy, cz);
        }
      }
    }
  }

  uploadChunk(world, cx, cy, cz) {
    const gl = this.gl;
    const key = `${cx},${cy},${cz}`;
    let entry = this.chunkMap.get(key);
    if (!entry) {
      entry = { key, cx, cy, cz };
      this.chunkMap.set(key, entry);
      this.chunks.push(entry);
    }
    const mesh = buildChunkMesh(world, cx, cy, cz);
    for (const kind of ['opaque', 'water']) {
      const data = mesh[kind];
      const slot = entry[kind];
      if (!data.length) {
        if (slot) {
          gl.deleteBuffer(slot.buffer);
          entry[kind] = null;
        }
        continue;
      }
      const buffer = slot ? slot.buffer : gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      entry[kind] = { buffer, count: data.length / 6 };
    }
    entry.center = [(cx + 0.5) * CHUNK, (cy + 0.5) * CHUNK, (cz + 0.5) * CHUNK];
    entry.radius = CHUNK * 0.87;
  }

  /** Rebuild one chunk; callers also rebuild neighbours when a block sits on a chunk seam. */
  markChunkDirty(world, bx, by, bz) {
    const set = new Set();
    const cx = Math.floor(bx / CHUNK);
    const cy = Math.floor(by / CHUNK);
    const cz = Math.floor(bz / CHUNK);
    set.add(`${cx},${cy},${cz}`);
    if (bx % CHUNK === 0) set.add(`${cx - 1},${cy},${cz}`);
    if (bx % CHUNK === CHUNK - 1) set.add(`${cx + 1},${cy},${cz}`);
    if (by % CHUNK === 0) set.add(`${cx},${cy - 1},${cz}`);
    if (by % CHUNK === CHUNK - 1) set.add(`${cx},${cy + 1},${cz}`);
    if (bz % CHUNK === 0) set.add(`${cx},${cy},${cz - 1}`);
    if (bz % CHUNK === CHUNK - 1) set.add(`${cx},${cy},${cz + 1}`);
    for (const key of set) {
      const [x, y, z] = key.split(',').map(Number);
      if (x < 0 || y < 0 || z < 0 || x >= CHUNKS_X || y >= CHUNKS_Y || z >= CHUNKS_Z) continue;
      this.uploadChunk(world, x, y, z);
    }
  }

  releaseChunks() {
    const gl = this.gl;
    for (const entry of this.chunks) {
      if (entry.opaque) gl.deleteBuffer(entry.opaque.buffer);
      if (entry.water) gl.deleteBuffer(entry.water.buffer);
    }
    this.chunks = [];
    this.chunkMap.clear();
  }

  // ------------------------------------------------------------------ camera and draw
  setCamera(eye, forward, up, fov, near = 0.08, far = 240) {
    this.fov = fov;
    const aspect = this.width / this.height;
    perspective(this.proj, fov, aspect, near, far);
    const center = [eye[0] + forward[0], eye[1] + forward[1], eye[2] + forward[2]];
    lookAt(this.view, eye, center, up);
    multiply(this.viewProj, this.proj, this.view);
    invert(this.invViewProj, this.viewProj);
    this.extractFrustum(this.viewProj, this.frustum);
    this.eye = eye;
  }

  extractFrustum(m, planes) {
    const rows = [
      [m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]],
      [m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]],
      [m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]],
      [m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]],
      [m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]],
      [m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]],
    ];
    for (let i = 0; i < 6; i += 1) planes[i].set(rows[i]);
  }

  chunkVisible(entry, farSq) {
    if (!entry.center) return false;
    const c = entry.center;
    const dx = c[0] - this.eye[0];
    const dy = c[1] - this.eye[1];
    const dz = c[2] - this.eye[2];
    if (dx * dx + dy * dy + dz * dz > farSq) return false;
    const minX = entry.cx * CHUNK;
    const minY = entry.cy * CHUNK;
    const minZ = entry.cz * CHUNK;
    const maxX = minX + CHUNK;
    const maxY = minY + CHUNK;
    const maxZ = minZ + CHUNK;
    for (let i = 0; i < 6; i += 1) {
      const p = this.frustum[i];
      const px = p[0] > 0 ? maxX : minX;
      const py = p[1] > 0 ? maxY : minY;
      const pz = p[2] > 0 ? maxZ : minZ;
      if (p[0] * px + p[1] * py + p[2] * pz + p[3] < 0) return false;
    }
    return true;
  }

  drawWorld(state, transparent) {
    const gl = this.gl;
    const loc = this.worldLoc;
    gl.useProgram(this.worldProgram);
    gl.uniformMatrix4fv(loc.uniform.uViewProj, false, this.viewProj);
    gl.uniform3fv(loc.uniform.uFogColor, state.fogColor);
    gl.uniform2f(loc.uniform.uFog, state.fogNear, state.fogFar);
    gl.uniform1f(loc.uniform.uAlpha, transparent ? 0.8 : 1.0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTexture);
    gl.uniform1i(loc.uniform.uTex, 0);

    gl.enableVertexAttribArray(loc.attrib.aPos);
    gl.enableVertexAttribArray(loc.attrib.aUV);
    gl.enableVertexAttribArray(loc.attrib.aLight);

    const farSq = state.drawDistance * state.drawDistance;
    let drawn = 0;
    let faces = 0;
    for (const entry of this.chunks) {
      const slot = entry[transparent ? 'water' : 'opaque'];
      if (!slot) continue;
      if (!this.chunkVisible(entry, farSq)) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, slot.buffer);
      gl.vertexAttribPointer(loc.attrib.aPos, 3, gl.FLOAT, false, 24, 0);
      gl.vertexAttribPointer(loc.attrib.aUV, 2, gl.FLOAT, false, 24, 12);
      gl.vertexAttribPointer(loc.attrib.aLight, 1, gl.FLOAT, false, 24, 20);
      gl.drawArrays(gl.TRIANGLES, 0, slot.count);
      drawn += 1;
      faces += slot.count / 6;
    }

    gl.disableVertexAttribArray(loc.attrib.aPos);
    gl.disableVertexAttribArray(loc.attrib.aUV);
    gl.disableVertexAttribArray(loc.attrib.aLight);
    if (!transparent) {
      this.stats.chunksDrawn = drawn;
      this.stats.facesDrawn = faces;
    }
  }

  drawSky(state) {
    const gl = this.gl;
    const loc = this.skyLoc;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.skyProgram);
    gl.uniformMatrix4fv(loc.uniform.uInvViewProj, false, this.invViewProj);
    gl.uniform3fv(loc.uniform.uCam, this.eye);
    gl.uniform1f(loc.uniform.uTime, state.time);
    gl.uniform1f(loc.uniform.uRoll, state.roll);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyQuad);
    gl.enableVertexAttribArray(loc.attrib.aPos);
    gl.vertexAttribPointer(loc.attrib.aPos, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(loc.attrib.aPos);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }

  drawHighlight(target) {
    if (!target) return;
    const gl = this.gl;
    const loc = this.lineLoc;
    gl.useProgram(this.lineProgram);
    gl.uniformMatrix4fv(loc.uniform.uViewProj, false, this.viewProj);
    gl.uniform3f(loc.uniform.uPos, target.x, target.y, target.z);
    gl.uniform1f(loc.uniform.uScale, 1.004);
    gl.uniform4f(loc.uniform.uColor, 0.85, 0.98, 1.0, 0.85);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeBuffer);
    gl.enableVertexAttribArray(loc.attrib.aPos);
    gl.vertexAttribPointer(loc.attrib.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.LINES, 0, 24);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(loc.attrib.aPos);
  }

  drawParticles(particles) {
    if (!particles || particles.length === 0) return;
    const gl = this.gl;
    const count = Math.min(particles.length, 700);
    const data = new Float32Array(count * 7);
    for (let i = 0; i < count; i += 1) {
      const p = particles[i];
      const o = i * 7;
      data[o] = p.x; data[o + 1] = p.y; data[o + 2] = p.z;
      data[o + 3] = p.r; data[o + 4] = p.g; data[o + 5] = p.b;
      data[o + 6] = p.size;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuffer);
    if (this.particleCapacity < data.length) {
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      this.particleCapacity = data.length;
    } else {
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    }
    const loc = this.partLoc;
    gl.useProgram(this.partProgram);
    gl.uniformMatrix4fv(loc.uniform.uViewProj, false, this.viewProj);
    gl.uniform1f(loc.uniform.uPointScale, this.height / (2 * Math.tan(this.fov / 2)));
    gl.enableVertexAttribArray(loc.attrib.aPos);
    gl.enableVertexAttribArray(loc.attrib.aColor);
    gl.enableVertexAttribArray(loc.attrib.aSize);
    gl.vertexAttribPointer(loc.attrib.aPos, 3, gl.FLOAT, false, 28, 0);
    gl.vertexAttribPointer(loc.attrib.aColor, 3, gl.FLOAT, false, 28, 12);
    gl.vertexAttribPointer(loc.attrib.aSize, 1, gl.FLOAT, false, 28, 24);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(loc.attrib.aPos);
    gl.disableVertexAttribArray(loc.attrib.aColor);
    gl.disableVertexAttribArray(loc.attrib.aSize);
  }

  render(state) {
    const gl = this.gl;
    gl.clearColor(state.fogColor[0], state.fogColor[1], state.fogColor[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    this.drawSky(state);
    this.drawWorld(state, false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    this.drawWorld(state, true);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    this.drawHighlight(state.target);
    this.drawParticles(state.particles);
  }
}
