// Hand-in program for Skyflip Isles (make-minecraft-01). Node 24, standard library only.
//
// The game itself is the plain static folder game/ (index.html and its ES modules): no build step, no
// library, and no network request. This program copies game/ and screenshots/ from beside this file
// into /output and writes /output/dossier.json with the kit's vendored buildDossier, so the judge sees
// the game's source outline and its screenshots.
//
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Serve the game locally with `node serve.ts`, then open http://localhost:8080.
// Run `node tools/playtest.mjs` (with that server up) to repeat the headless Chrome play-test.

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const gameSource = join(here, 'game');
const shotsSource = join(here, 'screenshots');

if (!existsSync(join(gameSource, 'index.html'))) {
  throw new Error('game/index.html is missing: the hand-in needs the game folder beside main.ts.');
}
if (!existsSync(shotsSource)) {
  throw new Error('screenshots/ is missing: the hand-in needs real screenshots of the game.');
}

// The judge reads screenshots first, so the hand-in refuses to run with fewer than three of the
// four scenes the game can stage (title, ground, upside-down, victory).
const shots = readdirSync(shotsSource).filter((name) => /\.(jpe?g|png)$/i.test(name) && !name.startsWith('.'));
if (shots.length < 3 || shots.length > 4) {
  throw new Error(`screenshots/ holds ${shots.length} images; the hand-in needs 3 or 4.`);
}

mkdirSync(out, { recursive: true });

// Copy only the game and its screenshots, and replace an earlier copy so two runs write the same bytes.
for (const name of ['game', 'screenshots']) {
  rmSync(join(out, name), { recursive: true, force: true });
}
cpSync(gameSource, join(out, 'game'), { recursive: true });
cpSync(shotsSource, join(out, 'screenshots'), { recursive: true });

// The scorer's own caps: text_max_bytes shapes the dossier's source text; the rest refuse an entry the
// gate would refuse (more than four screenshots, one over 256 KiB, more than 993 files or 48 MiB in
// game/, or a path under game/ over 1,000 bytes).
const dossier = buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(out, 'dossier.json'), dossier);

// Read back what was just written so a half-copied hand-in fails here, not at the gate.
const written = statSync(join(out, 'dossier.json'));
if (written.size === 0 || written.size > 1.5 * 1024 * 1024) {
  throw new Error(`dossier.json is ${written.size} bytes; the gate caps it at 1.5 MiB.`);
}
const gameFiles = readdirSync(join(out, 'game'), { recursive: true }).length;
console.log(`Skyflip Isles handed in at ${out}: ${gameFiles} game files, ${shots.length} screenshots, dossier ${written.size} bytes.`);
