<div align="center">

# Bricked

**Tip it, roll it, stand it home.**

A calm isometric puzzle for your phone. A red brick tips end over end across floating tiles, and it only counts
when it drops *standing* into the square hole. Lie it across glass, press plates to raise bridges, split it in two
and bring the halves back together. Falls are a soft rewind, never a game over.

**[Play it in your browser](https://sayandeep1013.github.io/Bricked/)** · Android APKs are built by
[GitHub Actions](https://github.com/Sayandeep1013/Bricked/actions/workflows/android.yml)

<img src="docs/screenshots/04-high-tide.jpg" width="360" alt="High Tide, the last level of Chapter 2: sandstone, ice, a split tile, a plate and a bridge">

</div>

---

## Screenshots

| Menu | Your street | A badge for every level |
|---|---|---|
| ![Main menu](docs/screenshots/01-menu.jpg) | ![The finished street at dusk: a cottage, a beach house, a greenhouse and a lighthouse](docs/screenshots/13-street.jpg) | ![A flawless badge with its crown](docs/screenshots/15-badge.jpg) |

| Thin Ice | Two Hands | Snowflake |
|---|---|---|
| ![The brick lying across glass](docs/screenshots/03-thin-ice.jpg) | ![The brick split into two cubes](docs/screenshots/05-two-hands.jpg) | ![A frozen pond with the goal in the middle](docs/screenshots/11-night.jpg) |

| Chapter map | Solved | Badge album | Change of Heart |
|---|---|---|---|
| ![The Coral chapter map](docs/screenshots/02-map.jpg) | ![Result card with the level's badge and the bar to the next gift](docs/screenshots/07-level-complete.jpg) | ![The badge album](docs/screenshots/14-badges.jpg) | ![The last Mint level](docs/screenshots/12-mint.jpg) |

| Tile guide | Level editor | Wardrobe | Settings |
|---|---|---|---|
| ![The tile guide: a live demo with the rule written below](docs/screenshots/06-tile-guide.jpg) | ![The level editor saying the level is solvable, with its par](docs/screenshots/10-editor.jpg) | ![The brick dressed as toast](docs/screenshots/09-wardrobe.jpg) | ![Settings](docs/screenshots/08-settings.jpg) |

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
  | Sandstone | Holds you once. Roll off it and it crumbles away. |
  | Ice | With nothing but ice under it, the brick keeps sliding until any part of it reaches another tile. |

- **Fifty-seven levels in four chapters**, each teaching or twisting one idea. Solving two thirds of a chapter opens the next.

  | | Mustard | Par | Coral | Par | Mint | Par | Night | Par |
  |---|---|---|---|---|---|---|---|---|
  | 1 | First Roll | 4 | Sandcastle | 9 | Light Switch | 8 | One Good Press | 9 |
  | 2 | Stand Up | 5 | Once Around | 12 | Already Open | 9 | Night Skating | 10 |
  | 3 | The Long Way Round | 6 | No Way Back | 15 | Butterfingers | 12 | Skimming Stones | 12 |
  | 4 | Narrow Way | 11 | Low Tide | 16 | Tiptoe | 14 | Stepping Softly | 14 |
  | 5 | Glass | 6 | After You | 15 | Seesaw | 13 | Backstop | 13 |
  | 6 | Thin Ice | 10 | Slide | 8 | Nothing Happened | 16 | Snowflake | 14 |
  | 7 | First Bridge | 6 | Slippery Edge | 15 | Airlock | 17 | Running Out | 14 |
  | 8 | Heavy Step | 10 | Frosted Glass | 15 | Glass Floor | 15 | Heavy Landing | 15 |
  | 9 | In Order | 16 | Icy Ledges | 18 | Doorman | 15 | Burning Bridges | 17 |
  | 10 | Glasshouse | 15 | Long Glide | 17 | Behind You | 17 | Last Foothold | 16 |
  | 11 | Halves | 8 | Meltwater | 18 | Combination | 19 | Two Roads | 18 |
  | 12 | Rejoin | 13 | High Tide | 20 | Trading Places | 19 | Back to Square One | 18 |
  | 13 | Two Hands | 14 |  |  | Featherweight | 17 | Lantern Glass | 18 |
  | 14 | Light Feet | 13 |  |  | There and Back | 20 | Stay Put | 20 |
  | 15 | Keystone | 26 |  |  | Change of Heart | 25 | First Light | 25 |

- **Every level is proven fair.** A breadth-first solver checks each one: the stored solution wins at exactly par,
  the number of shortest solutions matches the design, and every documented wrong turn fails the way it should.
  Hints and the stuck nudge (the undo button breathes when no solution is left) come from the same solver.
- **And every level passes a checker** of 24 rules: the physics is re-checked by separately written code, nothing on the board is
  idle, random play rarely wins, mistakes teach instead of trapping you, and each chapter gets harder without sudden jumps.
- **Explained, not lectured.** A tile guide with live looping demos and the rule written below, a "New tile" card the first
  time a level introduces one, and short coach hints on the first levels.
- **Everything is counted.** Moves against par, plus rolls, falls, cracks, plate presses, bridge moves, splits, rejoins,
  undos, hints and time, per attempt and for life. The result card shows the short version; "Details" shows the rest.
- **Soft by design.** Procedural shader textures (stone tiles, clay brick, frosted glass, wooden beams, a brass rim), soft warm
  shadows and depth haze; a soft thock on every landing, a ringing goal, and a generative ambient pad.
- **Reasons to come back.** Every level has its own badge, and it gets better: solved, at par, flawless. Every first solve lays a piece of
  a house on your street, and the last one of all plays the ending. Badges and achievements live in the
  badge album, medals open new bricks and trails, and there is a daily puzzle with a streak, a
  line to share and a reminder if you want one. Close the game mid-level and Continue puts you back on the same move.
- **Help in steps.** A hint shows the next move, and "Watch best route" plays a shortest solution. Hold undo to rewind.
- **Dress the brick.** Fifteen skins to earn, each with its own sound, six trails, and four themes: Mustard, Coral, Mint and Night.
- **Make your own levels.** The editor tells you as you build whether the level can be solved, its par and how many shortest
  routes it has. Share it as a short code or a link.
- **Photo mode.** Turn the board, zoom, pick a filter, save the picture.
- **Settings:** separate volumes, musical moves, vibration strength, theme, reduced motion, larger text, high contrast, swipe or
  an on-screen pad, swipe sensitivity, left-handed layout, hints, Classic restart-on-fall, and progress export and import.

## Download (Android)

1. Get the APK: from [Releases](https://github.com/Sayandeep1013/Bricked/releases) once there is one, or the `bricked-apk`
   artifact of the latest [Android run](https://github.com/Sayandeep1013/Bricked/actions/workflows/android.yml) (needs a GitHub login).
2. Open it. Android asks once to allow installs from your browser or file manager; allow it, then install.
3. Play in portrait. Swipe to roll, tap a cube to switch.

Progress, stats and settings stay on the phone. The APK is built by GitHub Actions from this repository.
Nothing native is built locally.

**Updates happen inside the app.** When a new version is out, Bricked tells you on the main menu (or tap Settings › About ›
Check now), downloads the new files, checks that they are signed with its own key, and reloads. No switches, no installer, and your progress
stays. A rare bigger change needs a new APK, and 0.4.0 is one: install it once by hand, over the version you have.

## Building from source

Node 22.

```bash
npm install
npm run dev          # play in the browser at http://localhost:5173 (also on your LAN, so you can open it on your phone)
npm test             # roll table, every body × tile rule, the edge cases, every level at par, every decoy
npm run check:levels # the level checker: physics, solvability, quality and difficulty rules for every level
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
               counters, BFS solver (par, shortest-solution count, dead states, hints), level checker (quality.ts),
               medals, achievements, daily puzzle generator, share codes
src/render/    orthographic iso camera, three-tone shading, procedural textures, brick, glass, plates, bridges, effects
src/anim/      frame-rate-independent damping, tweens and springs
src/audio/     Web Audio synthesis: thocks, chimes, the goal ring, generative ambient pad
src/app/       level controller (input, swipe diagonals, ghost, undo, hints), platform bridges (haptics, storage)
src/ui/        menu, chapter map, HUD, pause, settings, stats, badge album, gifts, wardrobe, the street and the ending, level editor, photo mode, tile guide, coach
levels/        one JSON file per level, with its par, solution and decoys (Coral, Mint and Night in levels/chapter2/ to chapter4/)
tools/         the level checker's command line, the icon maker
tests/         rule truth tables and edge cases, every level solved at par
```

The design lives in [`GAME_PLAN.md`](GAME_PLAN.md): the rules (§4), every interaction (§4.6), Chapter 1's 15 levels with their
solutions (§8), the decision log (§16), Chapter 2 (§26) and the level checker (§29).

## Status

| | |
|---|---|
| v0.1.0 | Chapter 1 (15 levels), glass, soft and firm plates, bridges, split and rejoin, soft rewind and Classic mode, hints and the stuck nudge, tile guide and coach, counters and stats, the "Level complete" moment |
| v0.4.0 | Chapters 3 "Mint" and 4 "Night" (30 levels), a street that grows with every solve, a badge for every level and the badge album, the ending, a gentler first two minutes, a tune per chapter, six more skins and five trails, buttons that sink, a daily reminder, and progress kept by Android's backup |
| v0.3.2 | One more brick fact, and the first update delivered inside the app |
| v0.3.1 | Updates load inside the app in seconds, with nothing to install |
| v0.3.0 | Updates from inside the app, and livelier words all over: greetings, true brick facts, and a result card that notices how you played |
| v0.2.0 | Chapter 2 "Coral" (12 levels, sandstone and ice), main menu and chapter maps, medals, achievements, daily puzzle, skins and themes, level editor with share codes, photo mode, full settings, the web version, and the level checker |
| Next | Feedback from friends who play it |

## Credits

- Everything (geometry, shaders, textures, sound, music) is generated in code in this repository. No image or audio assets. The pictures in `media/` are drawn by the game too.
- Font: [Outfit](https://fonts.google.com/specimen/Outfit) by Rodrigo Fuenzalida (SIL Open Font License 1.1), bundled for offline play.
- Rendering: [three.js](https://threejs.org) (MIT). App shell: [Capacitor](https://capacitorjs.com) (MIT).
- Gameplay from the classic rolling-block puzzle genre; the tile set, rules and all 57 levels are original designs.
- Look, feel and structure from [Seamline](https://github.com/Sayandeep1013/Seamline), its sister game.
