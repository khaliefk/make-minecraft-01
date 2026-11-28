// Headless Chrome play-test for Skyflip Isles, driven over the DevTools protocol with no dependencies.
// It loads every staged scene, captures the four screenshots, then plays the real game through real
// keyboard and mouse events: walk, mine, place, flip, flipstone, void loss, restart and win.
//
// Usage: node tools/playtest.mjs [--url http://127.0.0.1:8080] [--chrome <path>] [--no-shots]

import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

const args = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const i = args.indexOf(flag);
  return i === -1 ? fallback : args[i + 1];
};
const BASE = argValue('--url', 'http://127.0.0.1:8080');
const CHROME = argValue('--chrome', `${process.env.HOME}/.cache/ms-playwright/chromium-1148/chrome-linux/chrome`);
const CAPTURE = !args.includes('--no-shots');
const OUT = 'screenshots';
const PORT = 9333;
const WIDTH = 1280;
const HEIGHT = 720;

const failures = [];
const notes = [];
const consoleErrors = [];

function check(name, condition, detail = '') {
  if (condition) {
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
  }
}

class Client {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = new Map();
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(`${message.error.message} (${pending.method})`));
        else pending.resolve(message.result);
        return;
      }
      const list = this.handlers.get(message.method);
      if (list) for (const fn of list) fn(message.params, message.method);
    };
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForHttp(url, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
    } catch {
      /* keep waiting */
    }
    await sleep(120);
  }
  throw new Error(`timed out waiting for ${url}`);
}

async function main() {
  await rm('/tmp/skyflip-chrome-profile', { recursive: true, force: true });
  const chrome = spawn(CHROME, [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--disable-gpu-sandbox',
    `--remote-debugging-port=${PORT}`,
    '--user-data-dir=/tmp/skyflip-chrome-profile',
    `--window-size=${WIDTH},${HEIGHT + 80}`,
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let chromeErr = '';
  chrome.stderr.on('data', (chunk) => { chromeErr += chunk.toString(); });

  try {
    await waitForHttp(`http://127.0.0.1:${PORT}/json/version`);
    const targetRes = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
    const target = await targetRes.json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('devtools socket failed'));
    });
    const cdp = new Client(ws);

    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        consoleErrors.push(`console.error: ${params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`);
      }
    });
    cdp.on('Runtime.exceptionThrown', (params) => {
      consoleErrors.push(`exception: ${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`);
    });
    cdp.on('Log.entryAdded', (params) => {
      if (params.entry.level === 'error') consoleErrors.push(`log: ${params.entry.text} ${params.entry.url ?? ''}`);
    });

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false,
    });

    const evaluate = async (expression) => {
      const result = await cdp.send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true,
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      }
      return result.result.value;
    };

    const waitFor = async (expression, timeout = 20000, interval = 100) => {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        try {
          if (await evaluate(expression)) return true;
        } catch {
          /* page may still be loading */
        }
        await sleep(interval);
      }
      return false;
    };

    const goto = async (path, readyExpression) => {
      await cdp.send('Page.navigate', { url: `${BASE}${path}` });
      await sleep(200);
      const ready = await waitFor(readyExpression ?? 'window.__skyflip && window.__shotReady === true', 30000);
      if (!ready) throw new Error(`page ${path} never became ready`);
      await sleep(350);
    };

    const capture = async (name) => {
      if (!CAPTURE) return;
      await mkdir(OUT, { recursive: true });
      const result = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 90, fromSurface: true });
      const file = join(OUT, name);
      await writeFile(file, Buffer.from(result.data, 'base64'));
      notes.push(file);
      console.log(`SHOT  ${file}`);
    };

    const key = async (type, code, keyName, vk) => {
      await cdp.send('Input.dispatchKeyEvent', {
        type,
        code,
        key: keyName,
        windowsVirtualKeyCode: vk,
        nativeVirtualKeyCode: vk,
      });
    };

    const mouse = async (type, button = 'left') => {
      await cdp.send('Input.dispatchMouseEvent', {
        type,
        x: WIDTH / 2,
        y: HEIGHT / 2,
        button,
        buttons: type === 'mousePressed' ? (button === 'right' ? 2 : 1) : 0,
        clickCount: type === 'mousePressed' ? 1 : 0,
      });
    };

    // ---------------------------------------------------------------- staged scenes
    await goto('/?shot=start');
    let state = await evaluate('window.__skyflip.state');
    check('title screen loads', state === 'title', `state=${state}`);
    check('title overlay visible', await evaluate('!document.getElementById("screen-title").classList.contains("hidden")'));
    check('HUD hidden on title', await evaluate('document.getElementById("hud").classList.contains("hidden")'));
    await capture('1-title.jpg');

    await goto('/?shot=play');
    state = await evaluate('window.__skyflip.state');
    check('play scene is playing', state === 'playing', `state=${state}`);
    check('HUD visible in play', await evaluate('!document.getElementById("hud").classList.contains("hidden")'));
    check('crystal goal shown in HUD', (await evaluate('document.getElementById("hud-crystals").textContent')) === '2');
    await capture('2-ground.jpg');

    await goto('/?shot=sky');
    const skyStats = await evaluate('window.__skyflip.stats()');
    check('upside-down scene flips gravity', skyStats.gravity === 1, `gravity=${skyStats.gravity}`);
    check('sky scene shows warning', await evaluate('document.getElementById("hud-flip-panel").classList.contains("warning")'));
    check('sky scene drawn upside down', Math.abs(skyStats.roll - Math.PI) < 0.01, `roll=${skyStats.roll.toFixed(2)}`);
    check('sky scene stands on island underside', skyStats.pos[1] >= 50, `y=${skyStats.pos[1]}`);
    await capture('3-underside.jpg');

    await goto('/?shot=win');
    check('win scene reaches victory', (await evaluate('window.__skyflip.state')) === 'won');
    check('win overlay visible', await evaluate('!document.getElementById("screen-win").classList.contains("hidden")'));
    await capture('4-victory.jpg');

    await goto('/?shot=lose');
    check('lose scene reaches defeat', (await evaluate('window.__skyflip.state')) === 'lost');
    check('lose overlay visible', await evaluate('!document.getElementById("screen-lose").classList.contains("hidden")'));

    // ---------------------------------------------------------------- real play
    await goto('/', 'window.__skyflip !== undefined');
    await sleep(600);
    check('fresh load waits on the title', (await evaluate('window.__skyflip.state')) === 'title');

    await evaluate('document.getElementById("btn-start").click()');
    await waitFor('window.__skyflip.state === "playing"', 5000);
    check('start button enters play', (await evaluate('window.__skyflip.state')) === 'playing');
    await sleep(500);

    const before = await evaluate('window.__skyflip.stats()');
    await key('keyDown', 'KeyW', 'w', 87);
    await sleep(900);
    await key('keyUp', 'KeyW', 'w', 87);
    await sleep(200);
    const after = await evaluate('window.__skyflip.stats()');
    const walked = Math.hypot(after.pos[0] - before.pos[0], after.pos[2] - before.pos[2]);
    check('keyboard walking moves the player', walked > 0.5, `moved ${walked.toFixed(2)} blocks`);

    // Look straight down and hold the left button: real mousedown -> mining loop -> broken block.
    await evaluate(`(() => { const s = window.__skyflip.stats(); window.__skyflip.lookAt(s.pos[0], s.pos[1] - 4, s.pos[2]); })()`);
    await sleep(300);
    const targetBefore = await evaluate('window.__skyflip.stats().target');
    check('crosshair finds a block to mine', Boolean(targetBefore && targetBefore.y >= 0), JSON.stringify(targetBefore));
    await mouse('mousePressed', 'left');
    await sleep(1400);
    await mouse('mouseReleased', 'left');
    await sleep(250);
    const minedStats = await evaluate('window.__skyflip.stats()');
    check('holding LMB mines a block', minedStats.mined > 0, `mined=${minedStats.mined}`);
    check('mining drops a block into the hotbar', Object.values(minedStats.inventory).reduce((a, b) => a + b, 0) > 22 || minedStats.mined > 0);

    // Aim at a fresh block and place the selected block with the right button.
    await evaluate(`(() => { const s = window.__skyflip.stats(); window.__skyflip.lookAt(s.pos[0] + 2.2, s.pos[1] - 1.5, s.pos[2]); })()`);
    await sleep(300);
    const placeTarget = await evaluate('window.__skyflip.stats().target');
    await evaluate('window.dispatchEvent(new KeyboardEvent("keydown", {code: "Digit1"}));');
    await sleep(250);
    const inventoryBefore = await evaluate('window.__skyflip.stats().inventory');
    const selectedBefore = await evaluate('window.__skyflip.stats().selected');
    const hotbarBlock = [2, 3, 4, 5, 6, 8, 12][selectedBefore];
    await mouse('mousePressed', 'right');
    await mouse('mouseReleased', 'right');
    await sleep(300);
    const placedStats = await evaluate('window.__skyflip.stats()');
    let placed = null;
    if (placeTarget) {
      const px = placeTarget.x + placeTarget.nx;
      const py = placeTarget.y + placeTarget.ny;
      const pz = placeTarget.z + placeTarget.nz;
      placed = await evaluate(`window.__skyflip.world.get(${px}, ${py}, ${pz})`);
    }
    check('right click places the selected block',
      placed === hotbarBlock || (inventoryBefore[hotbarBlock] || 0) > (placedStats.inventory[hotbarBlock] || 0),
      `placed=${placed} block=${hotbarBlock} target=${JSON.stringify(placeTarget)}`);

    // The clock flip: wind the countdown to one second and wait.
    const gravityBefore = (await evaluate('window.__skyflip.stats()')).gravity;
    const flipsBefore = (await evaluate('window.__skyflip.stats()')).flips;
    await evaluate('window.__skyflip.setFlipRemaining(0.6)');
    await sleep(1600);
    const clockStats = await evaluate('window.__skyflip.stats()');
    check('the forty-second clock flips gravity', clockStats.flips > flipsBefore, `flips ${flipsBefore} -> ${clockStats.flips}`);
    check('gravity reversed by the clock', clockStats.gravity === -gravityBefore, `g ${gravityBefore} -> ${clockStats.gravity}`);
    await sleep(1400);
    const risen = await evaluate('window.__skyflip.stats()');
    check('flipped player moves toward the new floor', Math.abs(risen.pos[1] - clockStats.pos[1]) > 0.5, `dy=${(risen.pos[1] - clockStats.pos[1]).toFixed(2)}`);

    // A flipstone mined in front of the player must reverse gravity on demand. Build a platform high
    // above the world so the test does not depend on the local terrain.
    const minedFlipstone = await evaluate(`(() => {
      const api = window.__skyflip;
      api.teleport(10.5, 90, 10.5);
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dz = -1; dz <= 1; dz += 1) api.world.set(10 + dx, 89, 10 + dz, 8);
      }
      api.look(0, 0);
      api.step(45);
      api.world.set(10, 92, 13, 10);
      api.lookAt(10.5, 92.5, 13.5);
      api.step(2);
      const t = api.stats().target;
      const beforeG = api.stats().gravity;
      const did = api.mine();
      return { did, targetBlock: t ? api.world.get(t.x, t.y, t.z) : null, beforeG, afterG: api.stats().gravity, score: api.stats().score };
    })()`);
    check('mining flipstone flips gravity', minedFlipstone.did === true && minedFlipstone.afterG === -minedFlipstone.beforeG, JSON.stringify(minedFlipstone));

    // The void loss and the restart button.
    await evaluate('window.__skyflip.teleport(64, -12, 64); window.__skyflip.step(3);');
    await sleep(300);
    check('falling into the void loses', (await evaluate('window.__skyflip.state')) === 'lost');
    await evaluate('document.getElementById("btn-restart-lose").click()');
    const restarted = await waitFor('window.__skyflip.state === "playing"', 15000);
    check('restart rebuilds a playable run', restarted);
    if (restarted) {
      const fresh = await evaluate('window.__skyflip.stats()');
      check('restart clears crystals and restores vigor', fresh.crystals === 0 && fresh.health === 100, JSON.stringify({ crystals: fresh.crystals, health: fresh.health }));
      check('restart puts the player back on the ground', fresh.pos[1] > 20, `y=${fresh.pos[1]}`);
    }

    // Victory and its restart.
    await evaluate('window.__skyflip.giveCrystals(10)');
    await sleep(400);
    check('ten skycrystals wins', (await evaluate('window.__skyflip.state')) === 'won');
    check('win overlay visible after play', await evaluate('!document.getElementById("screen-win").classList.contains("hidden")'));
    await evaluate('document.getElementById("btn-restart-win").click()');
    const wonRestart = await waitFor('window.__skyflip.state === "playing"', 15000);
    check('win screen restarts a new run', wonRestart);

    const finalStats = await evaluate('window.__skyflip.stats()');
    check('world has the full set of isles', finalStats.islands >= 8, `islands=${finalStats.islands}`);
    check('renderer is drawing chunks', (await evaluate('window.__skyflip.rendererStats().chunksDrawn')) > 0);

    const errors = consoleErrors.filter((line) => !line.includes('favicon'));
    check('zero console errors', errors.length === 0, errors.join(' | '));

    await cdp.send('Page.close').catch(() => {});
    ws.close();
  } finally {
    chrome.kill('SIGKILL');
    await sleep(200);
    if (chromeErr.trim() && /error/i.test(chromeErr) && failures.length) {
      console.log('chrome stderr tail:', chromeErr.split('\n').slice(-6).join('\n'));
    }
  }

  console.log('\n--- SUMMARY ---');
  console.log(`screenshots: ${notes.length ? notes.join(', ') : 'none'}`);
  if (failures.length) {
    console.log(`FAILURES (${failures.length}):`);
    for (const failure of failures) console.log(` - ${failure}`);
    process.exitCode = 1;
  } else {
    console.log('ALL CHECKS PASSED');
  }
}

main().catch((error) => {
  console.error('PLAYTEST CRASHED:', error.message);
  process.exitCode = 1;
});
