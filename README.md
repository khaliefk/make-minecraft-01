# Skyflip Isles

[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/khaliefk/make-minecraft-01/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/khaliefk/make-minecraft-01/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

A voxel sandbox for desktop Chrome, played with keyboard and mouse. The world is one seeded place: a
lake-strewn ground of meadow turf, loam, greycliff, pillar bark and sunsand, with nineteen floating
isles overhead. Mine blocks, build with them, and gather **ten skycrystals** to claim the isles.

## The twist: gravity turns over

Every **40 seconds** gravity reverses. A five-second warning counts down on the HUD, then you fall
**up** onto the undersides of the floating isles, and the camera rolls with you. Skycrystals only grow
on those keels, so the flipped world is the only place to get them. Dig out **flipstone** — a rare ore
just under the turf and in some island keels — to reverse gravity on demand instead of waiting.

Both orientations are playable: the ground world for building and digging, the island undersides for
crystals and death-defying walks. Fall past the rim of the world, or land too hard with no vigor left,
and the run ends.

## Play

Serve the static `game/` folder with any file server and open `game/index.html`:

```bash
node serve.ts          # http://localhost:8080
```

Controls: **WASD** move, **Space** jump (away from gravity), **Shift** sprint, **mouse** look,
**LMB** mine, **RMB** place, **1–7 / wheel** choose a block, **M** mute, **Esc** pause.

## What is in here

- `game/` — the complete static game: `index.html`, a procedurally painted block atlas, a seeded
  voxel world, a raw WebGL renderer, player physics that flips, and a WebAudio score. No build step,
  no external library, no image, font or sound file, no network request.
- `screenshots/` — four real renders: the title, the ground world, the underside with the flip
  warning, and the victory screen.
- `main.ts` — the hand-in program: copies `game/` and `screenshots/` to `/output` and writes the
  dossier with the kit's `vendor/makefun-game.ts` (unchanged).
- `serve.ts` — a small static server for local play.
- `tools/playtest.mjs` — the headless Chrome play-test and screenshot tool used to verify the game.

Everything — names, blocks, textures, sounds and music — is original to this game. It is a remix of
the voxel sandbox genre, not a copy of any existing game.

Licensed under the MIT licence; see `LICENSE`.

[make.fun bounty page](https://make.fun/bounty/make-minecraft-01)
