<div align="center">

# Bricked

**Tip it, roll it, stand it home.**

A calm isometric puzzle for your phone. A red brick tips end over end across floating tiles, and it only counts
when it drops *standing* into the square hole. Lie it across glass, press plates to raise bridges, split it in two
and bring the halves back together. Falls are a soft rewind, never a game over.

**Android: the apk will be on [Releases](https://github.com/Sayandeep1013/Bricked/releases) (built by GitHub Actions).**

![Thin Ice](docs/screenshots/03-thin-ice.jpg)

</div>

---

## Screenshots

| Title | Chapter 1 | In Order |
|---|---|---|
| ![Title screen](docs/screenshots/01-title.jpg) | ![Level select](docs/screenshots/02-levels.jpg) | ![Two plates, two bridges, and the order matters](docs/screenshots/04-in-order.jpg) |

| Two Hands | Tile guide | Solved |
|---|---|---|
| ![The brick split into two cubes, each opening the other's bridge](docs/screenshots/05-two-hands.jpg) | ![The tile guide: a live demo with the rule written below](docs/screenshots/06-tile-guide.jpg) | ![Level complete banner](docs/screenshots/07-level-complete.jpg) |

## How it plays

- **One brick, three states.** The brick is a 1×1×2 block: standing on one tile, or lying along either axis across two.
  Each swipe tips it over an edge. Rolling straight, a standing brick can only stand on every third tile, so
  **footing** (which tiles you can stand on) is the heart of every puzzle.
- **Arrive standing.** The level is solved when the brick stands on the goal and slides down into it. Lying across
  the hole does nothing.
- **Calm, not twitchy.** No timers, no lives. If the brick tips off an edge, it falls slowly into the haze and the board
  rewinds to just before that move. Prefer the old stakes? "Classic: restart on fall" is in Settings.
- **Every interaction is defined.** Each move follows a fixed order: land, check support, check glass, fire plates,
  check support again, then win or split. If it looks safe, it is; if it looks fragile, it is. Every rule has a test.
- **Your moves:**
  - **swipe** along one of the four screen diagonals to roll (arrow keys or WASD on desktop); while you drag, a faint
    ghost shows where the brick will land;
  - **tap** a cube to switch halves in split mode (Tab);
  - **undo** any move (Z or Backspace); **restart** with a short hold on its button (R on desktop);
  - **hint** (H) shows the next move of a shortest solution from wherever you are.
- **The tiles:**

  | Tile | Rule |
  |---|---|
  | Floor | Holds everything. |
  | Goal | A square hole. The brick standing on it wins. |
  | Glass | Holds a lying brick and single cubes. A standing brick puts all its weight on one tile, cracks it and falls. |
  | Soft plate | Round and flush. Fires whenever anything lands on it. |
  | Firm plate | Square and raised. Fires only when the brick lands standing on it. |
  | Bridge | A slot that holds only while its beam is risen. Plates open, close or toggle it, and a glyph on each plate matches its bridge. |
  | Split tile | Stand on it and the brick parts into two cubes that glide to their markers. Move one cube at a time; when they end side by side they rejoin into a lying brick. |

- **Fifteen levels in Chapter 1, "Mustard"**, each teaching or twisting one idea:

  | | Level | Idea | Par |
  |---|---|---|---|
  | 1 | First Roll | swipe to roll | 4 |
  | 2 | Stand Up | arrive standing; shift your footing | 5 |
  | 3 | The Long Way Round | leave the goal line to come back right | 6 |
  | 4 | Narrow Way | you can only turn a corner standing | 11 |
  | 5 | Glass | glass holds you lying, not standing | 7 |
  | 6 | Thin Ice | thread floor islands through glass | 14 |
  | 7 | First Bridge | a plate slides a bridge in | 6 |
  | 8 | Heavy Step | firm plates need your full weight | 10 |
  | 9 | In Order | plates can close bridges too | 16 |
  | 10 | Glasshouse | stand on a plate inside glass | 15 |
  | 11 | Halves | the split | 5 |
  | 12 | Rejoin | where and how the halves meet | 13 |
  | 13 | Two Hands | each half opens the other's way | 14 |
  | 14 | Light Feet | cubes can cross glass | 13 |
  | 15 | Keystone | everything | 22 |

- **Every level is proven fair.** A breadth-first solver checks each one: the stored solution wins at exactly par,
  the number of shortest solutions matches the design, and every documented wrong turn fails the way it should.
  Hints and the stuck nudge (the undo button breathes when no solution is left) come from the same solver.
- **Explained, not lectured.** A tile guide with live looping demos and the rule written below, a "New tile" card the first
  time a level introduces one, and short coach hints on the first levels.
- **Everything is counted.** Moves against par, plus rolls, falls, cracks, plate presses, bridge moves, splits, rejoins,
  undos, hints and time, per attempt and for life. The result card shows the short version; "Details" shows the rest.
- **Soft by design.** Procedural shader textures (stone tiles, clay brick, frosted glass, wooden beams, a brass rim), soft warm
  shadows and depth haze; a soft thock on every landing, a ringing goal, and a generative ambient pad.
- **Settings:** sound effects, music, vibration, reduce motion, Classic restart-on-fall, the tile guide and lifetime stats.

## Download (Android)

1. Get `bricked-<version>.apk` from the latest [Release](https://github.com/Sayandeep1013/Bricked/releases) on your phone.
2. Open it. Android asks once to allow installs from your browser or file manager; allow it, then install.
3. Play in portrait. Swipe to roll, tap a cube to switch.

Progress, stats and settings stay on the phone. The APK is built and signed by GitHub Actions from this repository.
Nothing native is built locally.

## Building from source

Node 22.

```bash
npm install
npm run dev          # play in the browser at http://localhost:5173 (also on your LAN, so you can open it on your phone)
npm test             # roll table, every body × tile rule, the edge cases, every level at par, every decoy
npm run solve        # print each level's shortest solution
npm run build        # production web build in dist/
```

Android builds run in the cloud: pushes to `main` build an APK artifact, and a tag like `v0.1.0` publishes a Release with
the APK attached. Every level is open in dev builds (and with `?all`); release builds unlock in order, with the next two
always open.

## How it's built

TypeScript, Three.js and Capacitor. There's no game engine and no physics engine: the rules are a pure function from a
state and a move to a new state plus a list of events, which is what lets a solver prove every level fair. Rendering,
audio, haptics and counters all read the same event list, so every interaction is animated in the order the rules
applied it and counted exactly once.

```
src/core/      the rules, pure TypeScript: grid and map parsing, one move in the defined event order (step.ts),
               counters, level validation, BFS solver (par, shortest-solution count, dead states, hints)
src/render/    orthographic iso camera, three-tone shading, procedural textures, brick, glass, plates, bridges, effects
src/anim/      frame-rate-independent damping, tweens and springs
src/audio/     Web Audio synthesis: thocks, chimes, the goal ring, generative ambient pad
src/app/       level controller (input, swipe diagonals, ghost, undo, hints), platform bridges (haptics, storage)
src/ui/        title, level select, HUD, settings sheet, result card, tile guide, coach
levels/        one JSON file per level, with its par, solution and decoys
tests/         rule truth tables and edge cases, every level solved at par
```

The design lives in [`GAME_PLAN.md`](GAME_PLAN.md): the rules (§4), every interaction (§4.6), all 15 levels with their
solutions (§8), and the decision log (§16).

## Status

| | |
|---|---|
| v0.1.0 | Chapter 1 (15 levels), glass, soft and firm plates, bridges, split and rejoin, soft rewind and Classic mode, hints and the stuck nudge, tile guide and coach, counters and stats, the "Level complete" moment |
| Next | Android APK from CI, then Chapter 2 with a new palette and one new tile, chosen after playtests |

## Credits

- Everything (geometry, shaders, textures, sound, music) is generated in code in this repository. No image or audio assets.
- Font: [Outfit](https://fonts.google.com/specimen/Outfit) by Rodrigo Fuenzalida (SIL Open Font License 1.1), bundled for offline play.
- Rendering: [three.js](https://threejs.org) (MIT). App shell: [Capacitor](https://capacitorjs.com) (MIT).
- Gameplay from the classic rolling-block puzzle genre; the tile set, rules and all 15 levels are original designs.
- Look, feel and structure from [Seamline](https://github.com/Sayandeep1013/Seamline), its sister game.
