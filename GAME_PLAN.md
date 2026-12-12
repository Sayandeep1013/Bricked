# BRICKED — Game Plan & Handoff Document

> **Working title:** *Bricked* (a calm rolling-block puzzle in Seamline's world).
> **Status:** v0.1.0 in progress (2026-12-12): all 15 levels playable in the browser with the polish pass (physical falls,
> square goal, one-piece brick, textures, tile guide, coach, level-complete moment). 126 tests green. Owner is playtesting.
> **Last updated:** 2026-12-12
> **Purpose of this file:** the single source of truth. Paste it into any new chat (or hand it to a developer) and they have
> everything: concept, rules, every interaction, all 15 levels with verified solutions, tech stack, milestones, open decisions.

---

## 0. How to continue from this document

- *"Read this plan. Start Milestone M0 in `D:\Projects\Bricked`."*
- *"Read this plan. I want to change X; update the plan first, then continue."*
- The level designs in §8 were built and verified with the reference rules and solver in
  `claude-workspace/level-lab/` (`node check.mjs` re-verifies all 15; `node deviations.mjs` lists every wrong move along each solution).
  M0 ports those rules to TypeScript in `src/core/`; from then on the TypeScript solver is the reference.
- The sister project **Seamline** (`D:\Projects\seamline`) is the source of the look, feel, structure and tech.
  Read its `GAME_PLAN.md` §7 (art), `research/FEEL_AND_ATMOSPHERE.md` (motion and audio) and `docs/LEVEL_DESIGN.md`.

Rules for whoever continues:
1. **This document wins.** If code and plan disagree, fix one on purpose and record it in §16.
2. **No mechanics outside §4** unless this plan is updated first.
3. **Every level must pass the solver** (§11.4) at its par before it counts as done.
4. **Every interaction in §4.6 has a test.** No behaviour is left undefined.

---

## 1. Origin & context

- **Gameplay source:** an Instagram reel (Oct 2026) of a classic browser puzzle, showing the
  **rolling-block puzzle**: a 1×1×2 block tips end over end across a floating tile grid and must drop upright into a square hole.
  (Identified from the reel's caption and comments; the video itself couldn't be fetched. The owner confirmed the direction.)
  This is a well-known puzzle *genre*. We use the genre's core mechanic only. **We do not copy any specific game's
  name, levels, art, sound or tile set.** Our tiles (§4.5) and all 15 levels (§8) are our own designs.
- **Theme, structure and feel source:** the owner's own game **Seamline**: the mustard palette, true isometric camera, three-tone
  flat shading, soft shadows and depth haze; calm play with no timers, lives or fail screens; synthesised pentatonic chimes and
  an ambient pad; chapters, one idea per level, par, solver-proven levels and solver hints; a TypeScript + Three.js + Capacitor
  stack with Android APKs built only on GitHub Actions.
- **Decided with the owner (2026-12-12):**
  - **Reskin, not fusion:** a pure rolling-block puzzle. Seamline's perspective-join rule is *not* used.
  - Tiles: **glass**, **plates + sliding bridges**, **split block**.
  - Falls: **soft rewind by default**, "Classic: restart on fall" in Settings.
  - Scope: **one chapter, 15 levels**.
  - **Counters for every kind of interaction** (§5) *and* **a written rule for every interaction** (§4.6).
  - Controls: **swipe** (arrow keys/WASD on desktop).
  - Every level is designed in full, with a verified solution, before it's built.

---

## 2. Evaluation

### 2.1 Verdict
A safe, proven core (the rolling-block genre has a large, loyal audience and is easy to understand in one look), made distinct
by Seamline's calm, premium presentation. The genre's usual versions are flash-era and fail-heavy; a beautiful, kind version
with honest hints and no punishment is a real gap.

### 2.2 Differentiators
1. **Calm.** Falling is a soft rewind, not a game over. No timers, no lives.
2. **Every level is proven fair** by a solver, with a unique (or near-unique) shortest solution, and hints come from it.
3. **Seamline's look and sound**: three-tone isometric tiles, chime bowl goal, every roll a soft musical thock.
4. **Full honesty about the rules**: every interaction is defined (§4.6), so nothing ever feels random.

### 2.3 Risks
| Risk | Severity | Mitigation |
|---|---|---|
| Reads as a clone of the genre's best-known game | Medium | Own name, own tile set, own levels, Seamline's art; never use the other game's name in store copy. |
| Long solutions feel like chores on a phone | Medium | Par 4–22, short animations (§9), undo always one tap away, hints. |
| Swipe direction confusion in isometric view | Medium | Swipe directions match the grid's screen diagonals; a tiny ghost shows where the block will land while you drag. |
| Split mode confusion (which cube moves?) | Medium | Active cube glows and breathes; tap a cube to select; L11 introduces it with par 5. |
| Players get stuck in a dead state | Low | Undo, restart, and a stuck nudge (§6.4) using the solver's precomputed dead states. |

---

## 3. Game pillars
1. **Calm, not twitchy.** No timers, no lives. A fall is a soft rewind.
2. **One idea per level.** Every level teaches or twists exactly one thing.
3. **Readable at a glance.** Three tones per face, a red brick that's always visible, tiles that say what they do.
4. **Fair rules.** Every interaction is defined and tested (§4.6). If it looks safe, it is; if it looks fragile, it is.
5. **Every solve is satisfying.** The last roll into the bowl rings it like a bell.

---

## 4. Core rules (the laws of Bricked)

### 4.1 World
- A **tile grid**. Map coordinates: `x` = column (to the right on the map), `y` = row (down on the map). One tile = one unit.
- The camera is Seamline's **orthographic true isometric** view, fixed (no view turning). On screen:
  `+x` (R) goes **down-right**, `−x` (L) **up-left**, `+y` (D) **down-left**, `−y` (U) **up-right**.
- Everything floats over a soft mustard void. Tiles are slabs; the brick sits on top.

### 4.2 The brick
- A **1×1×2 block**, always in one of three states:
  - **Standing** on one tile `(x,y)`;
  - **Lying along x** on `(x,y)` and `(x+1,y)`;
  - **Lying along y** on `(x,y)` and `(x,y+1)`.
- **Rolls** (one swipe = one roll):

  | From | R | L | D | U |
  |---|---|---|---|---|
  | Standing `(x,y)` | lying-x `(x+1,y)` | lying-x `(x−2,y)` | lying-y `(x,y+1)` | lying-y `(x,y−2)` |
  | Lying-x `(x,y)` | standing `(x+2,y)` | standing `(x−1,y)` | lying-x `(x,y+1)` | lying-x `(x,y−1)` |
  | Lying-y `(x,y)` | lying-y `(x+1,y)` | lying-y `(x−1,y)` | standing `(x,y+2)` | standing `(x,y−1)` |

- Consequence worth knowing (players discover it): rolling straight, a standing brick moves 3 tiles per two rolls, so on a line it
  can only stand on every third tile. **Footing** (which tiles you can stand on) is the heart of the puzzles.
- A roll never lands on any tile it covered before the roll (the brick always lands on fresh tiles). This makes "landing on a
  tile" a clean event for plates (§4.5).

### 4.3 Support and falling
- After a roll, **every tile under the brick must hold it**. Holds: floor, glass (unless it cracks, §4.5), plates, the split tile,
  the goal, a bridge beam that is **in**. Doesn't hold: empty space, a bridge slot whose beam is **out**.
- If any tile under it doesn't hold, the brick **tips off the edge and falls**.
- There is no overhang: a lying brick with one end over space falls (tipping over that edge).

### 4.4 Winning
- The brick wins when it is **standing on the goal** (the chime bowl socket). Lying across the goal does nothing; it's just a
  tile that holds. Single cubes (§4.5) on the goal do nothing.

### 4.5 Tiles (our own set)
| Tile | Look (Seamline style) | Rule |
|---|---|---|
| **Floor** | Mustard slab, three-tone | Holds everything. |
| **Goal: chime bowl** | Off-white bowl, gold rim, sunk in a slab | Holds. Brick **standing** on it wins. |
| **Glass** | Pale, translucent slab, faint frost, thin outline | Holds a lying brick and single cubes. A **standing** brick (all its weight on one tile) **cracks** it and falls. Glass is not damaged by anything else and never breaks permanently (the rewind restores it). |
| **Soft plate** | Round, flush disc | **Fires** whenever anything lands on it: standing brick, lying brick (either end), or a cube. |
| **Firm plate** | Square, raised, heavier rim | Fires **only** when the brick lands **standing** on it. Lying bricks and cubes do nothing. |
| **Bridge beam** | A slab that rises into its slot (in) or sinks, faded, below it (out); an empty slot shows a dashed outline | A slot that holds only while its beam is **in**. Each beam has a start state. Plates link to beams with an action: **open** (slide in), **close** (slide out), **toggle**. |
| **Split tile** | Slab with a fine seam line across it and two small markers | When the brick lands **standing** on it, it **splits** into two cubes that glide to the level's two target tiles. Lying bricks and cubes do nothing. |

**Split mode**
- Two **cubes** (each 1×1×1, the two halves of the brick, with the seam visible). One is **active** (glows softly).
- A swipe moves the active cube **one tile** (a small roll). **Tap a cube** (or press **Tab**) to switch; a switch is a move.
- **Rejoin:** the moment the moving cube ends next to the other cube (side by side, not diagonal), they snap back into a **lying
  brick** covering both tiles, along that axis.
- Cubes are light: they're safe on glass, they fire soft plates, they never fire firm plates or the split tile, and they can't win.
- A cube can't move into the other cube: the move is refused (gentle shake), not counted.

### 4.6 Every interaction, defined

**Order of events for one move** (rolls and cube steps):
1. Compute where the moving body lands.
2. **Support check** against the beams as they are *now*. Unsupported → **fall** (plates don't fire).
3. **Crack check:** a standing brick on glass → **crack + fall**.
4. **Plates fire**: every plate under the landed body that this body can fire, in reading order (row by row from the top of the
   map, then left to right). Each fired plate applies its actions to its beams, in the order listed in the level data.
5. **Support check again** for everything on the board (the brick, or *both* cubes). A beam that slid out from under anything →
   **fall**.
6. If the brick is standing on the goal → **win**. If it's standing on a split tile → **split**: cubes glide to their targets, and
   soft plates under the targets fire (step 4 rules).
7. In split mode, if the moved cube is now next to the other → **rejoin** (no plates fire again; the cube already fired on landing).

**Matrix: what each body does on each tile**

| Tile ↓ / Body → | Standing brick | Lying brick (each tile it covers) | Cube |
|---|---|---|---|
| Empty space | falls | falls | falls |
| Floor | rests | rests | rests |
| Goal | **wins** | rests (no win) | rests (no win) |
| Glass | **cracks, falls** | rests | rests |
| Soft plate | rests, **fires** | rests, **fires** | rests, **fires** |
| Firm plate | rests, **fires** | rests, nothing | rests, nothing |
| Beam slot, beam in | rests | rests | rests |
| Beam slot, beam out | falls | falls | falls |
| Split tile | **splits** | rests, nothing | rests, nothing |

**Edge cases (each one has a unit test)**
| # | Situation | Rule |
|---|---|---|
| E1 | A lying brick lands on two soft plates | Both fire, in reading order. |
| E2 | A plate closes the beam the brick is on | The brick falls (step 5). |
| E3 | A cube's plate closes the beam under the *other* cube | The other cube falls; the whole move rewinds. |
| E4 | A plate is pressed again | It fires again: **open** stays open, **close** stays closed, **toggle** flips. |
| E5 | Brick stays on a plate | Never re-fires; only landing fires (§4.2 guarantees every roll lands fresh). |
| E6 | Lying brick half on a plate, half on glass | Plate fires, glass holds. |
| E7 | Both cubes land on the same beam slot | Can't happen (cubes never share a tile). |
| E8 | Split targets | Must be floor, glass or plate tiles that always hold (level validation rejects beam slots or empty tiles). |
| E9 | Rejoin on glass | Fine: the result is a lying brick. Standing up on that glass later cracks it. |
| E10 | Rejoin across the goal | No win; it's a lying brick. Stand it up on the goal to win. |
| E11 | Rejoin on a soft plate | Doesn't re-fire (the cube fired when it landed). |
| E12 | Rejoin lands the brick over a beam slot that is out | Can't happen: a cube can't be on an out slot. |
| E13 | Cube moves into the other cube | Refused, shake, not counted. |
| E14 | Swipe during an animation | Queued (at most one move ahead), so fast swipers never lose a move. |
| E15 | A fall | Soft rewind (§4.7). Falls never change the board: beams, plates and glass return to before the move. |
| E16 | Any state the goal can't be reached from | The game still lets you play; the stuck nudge appears (§6.4). |
| E17 | Win check vs fall check | Support and crack come first: you can't win on a beam that slides away under you. |

### 4.7 Falls: soft rewind (default) and Classic
- **Soft rewind (default):** the brick tips over the edge, falls slowly into the haze with a falling tone and fades
  (~0.8 s); the board rewinds to **just before the move** (brick/cubes, beams). Nothing else is lost. The fall is counted (§5).
- **Classic: restart on fall** (Settings, off by default): the same fall, then the level resets to its start state. The current
  attempt's moves reset; the level's lifetime stats still count the fall.

---

## 5. Counters: every interaction is counted

### 5.1 Live HUD
- **Moves**: the length of the current path from the start (rolls + cube steps + switches). Undo takes one off; a rewound
  fall adds nothing. Shown as `Moves 7 · Par 6` at the top, low contrast, like Seamline's par line.

### 5.2 Event counters (per attempt, per level lifetime, and game totals)
| Counter | Counts |
|---|---|
| `rolls` | brick rolls that landed (not falls) |
| `steps` | cube moves that landed |
| `switches` | cube switches |
| `falls` | falls off edges or out slots (incl. E2/E3) |
| `cracks` | glass cracked (a crack is also a fall) |
| `platePresses` | plate firings (soft and firm, counted separately: `softPresses`, `firmPresses`) |
| `beamMoves` | beams that slid in or out |
| `splits` / `rejoins` | split and rejoin events |
| `undos` / `restarts` | undo taps, restart taps |
| `hints` | hints shown |
| `refused` | refused moves (E13) |
| `time` | active time in the level (paused when the app is in the background) |

### 5.3 Where they show
- **Result card** (on a win): Moves vs Par (a small gold dot when at par), then a quiet row: falls, undos, hints, time.
  "Details" expands every counter for that attempt.
- **Level select tile**: best moves / par (like Seamline's `3 / 4`) and a dot when solved at par.
- **Stats** (from Settings): lifetime totals of every counter, plus levels solved and levels at par.
- Everything is saved on the device (Capacitor Preferences, `localStorage` on web), with no network.

---

## 6. Controls, HUD and help

### 6.1 Controls
| Action | Phone | Desktop |
|---|---|---|
| Roll / step | **Swipe** in one of the 4 screen diagonals (nearest diagonal wins; > 24 px or a flick) | Arrow keys / WASD (mapped to the same diagonals) |
| Switch cube | **Tap** a cube | Tab |
| Undo | HUD button | Z / Backspace |
| Restart | HUD button (hold 0.4 s to avoid accidents) | R |
| Hint | HUD button (after idle, §6.3) | H |

- While a finger drags, a faint **ghost** outline of the brick shows where the roll will land, so the isometric swipe
  directions are never a guess. It never warns about falls or cracks (that would solve the puzzle for you). Release to
  roll, or drag back to cancel.
- Hit areas ≥ 48 dp; left-handed HUD option (from Seamline).

### 6.2 HUD
Seamline's layout: back (top left), level number + name + `Moves · Par` (top centre), undo and restart (bottom left), hint
(bottom right, appears when available). In split mode a small two-cube indicator shows which cube is active.

### 6.3 Hints
- From the **current state**, the solver finds a shortest path to the goal; the hint shows its **next move** as a gentle arrow
  on the brick (or a pulse on the cube to switch to). Each tap shows one more move.
- L1 shows its first move immediately; from L2 the hint button appears after 45 s idle (Seamline's rule) or after 3 falls.

### 6.4 Stuck nudge
- If the current state can't reach the goal (solver-precomputed dead states; e.g. cubes rejoined in the wrong place in L12),
  after 4 s the undo button breathes softly. Hint, in a dead state, shows "undo" first. No text pop-ups.

---

## 7. Experience flow
1. **Splash → Title**: the mustard scene idles, the brick rolls a small loop over a glass tile and stands in a bowl; "Tap to begin".
2. **Level select**: Chapter 1 "Mustard", 15 tiles (3×5 grid in portrait), each with best/par and a solved dot; locked tiles
   are silhouettes. Levels unlock in order; the next two are always open (so one stuck level never blocks play).
3. **Level**: one-line teaching caption for new ideas (Seamline style, e.g. *"Glass holds you lying down, not standing up"*),
   fading after the first move.
4. **Win**: the brick drops into the bowl, the bowl rings (pentatonic, level-keyed), the tiles ripple outward once, result card.
5. **Settings**: sound, music, haptics, reduce motion, left-handed HUD, Classic restart-on-fall, Stats, update check (as Seamline).
6. **Save**: progress, best results, all counters, settings.

---

## 8. Chapter 1 "Mustard": the 15 levels

**Reading the maps:** `.` empty · `#` floor · `S` start (floor, brick standing) · `G` goal bowl · `g` glass ·
`A`/`B` bridge beam slots · `x` firm plate · `o`/`p`/`q`/`1`/`2` soft plates · `%` split tile.
Coordinates are `(x,y)` = (column, row) from the top-left, starting at 0.
**Moves:** `R L D U` = roll toward `+x −x +y −y` (on screen: down-right, up-left, down-left, up-right); `T` = switch cube.
**Par** = the solver's minimum number of moves. All 15 were verified with the reference solver on 2026-12-12: every intended
solution wins at exactly par; "shortest solutions" counts how many different move sequences reach par.

**Teaching arc:** roll → stand up → detour → corners → glass → glass maze → bridge → firm plate → plate order →
glass + bridge → split → rejoin → two cubes, two plates → light feet → finale.

| # | Name | Idea | Par | Shortest solutions | Dead states |
|---|---|---|---|---|---|
| 1 | First Roll | Swipe to roll | 4 | 1 | 0 |
| 2 | Stand Up | Arrive standing; shift your footing | 5 | 1 | 0 |
| 3 | The Long Way Round | Leave the goal line to come back right | 6 | 1 | 0 |
| 4 | Narrow Way | You can only turn a corner standing | 11 | 1 | 0 |
| 5 | Glass | Glass holds you lying, not standing | 7 | 1 | 0 |
| 6 | Thin Ice | Thread floor islands through glass | 14 | 1 | 0 |
| 7 | First Bridge | A plate slides a bridge in | 6 | 1 | 0 |
| 8 | Heavy Step | Firm plates need you standing | 10 | 1 | 0 |
| 9 | In Order | Plates can close bridges too | 16 | 1 | 0 |
| 10 | Glasshouse | Stand on a plate inside glass | 15 | 1 | 0 |
| 11 | Halves | The split | 5 | 1 | 6 |
| 12 | Rejoin | Where and how the halves meet | 13 | 1 | 14 |
| 13 | Two Hands | Each half opens the other's way | 14 | 2 | 16 |
| 14 | Light Feet | Cubes can cross glass | 13 | 1 | 9 |
| 15 | Keystone | Everything | 22 | 4 | 14 |

Total first-chapter playtime: about 25–35 minutes.

---

### L1 — First Roll *(teaches: swipe to roll)*
```
######.
S#####G
```
- **Solution (par 4):** `R R R R`. Lie down, stand up, lie down, stand up in the bowl.
- **Wrong move:** `U` from the start tips the brick off the far side: the first soft rewind, shown safely.
- **Caption:** *"Swipe to roll."* The first move's hint shows at once.

### L2 — Stand Up *(teaches: you must arrive standing; shift your footing on a wide patch)*
```
S###G
##...
##...
```
- **Solution (par 5):** `D R U R R`. Tip down onto the pad (lying along y), roll sideways one tile, stand back up: you are now
  one tile further along, so two rolls land you standing in the bowl.
- **Decoy:** straight at it, `R R R`: after `R R` the brick stands beside the bowl, and the only roll lays it across the bowl and
  off the edge.
- **Caption:** *"The bowl wants you standing."*

### L3 — The Long Way Round *(teaches: leave the goal line to come back right)*
```
...###
...###
...###
S####G
```
- **Solution (par 6):** `R R U R R D`. Roll to `(3,3)`, tip up into the bay lying along y, roll sideways twice, tip down standing
  into the bowl.
- **Decoy:** straight along the floor, `R R R R`: the brick lies across the bowl, and the next roll tips it off the end.

### L4 — Narrow Way *(teaches: in a one-tile path you can only turn a corner standing; plan your footing before you enter)*
```
S#######
##.....#
##.....#
##.....#
.......#
.......#
.......G
```
- **Solution (par 11):** `D R U` (shift footing on the pad, as in L2) → `R R R R` (along the ledge, arriving **standing** on the
  corner `(7,0)`) → `D D D D` (down the column into the bowl).
- **Decoy:** run straight, `R R R R R`: the brick reaches the corner lying across it and tips off the end.

### L5 — Glass *(teaches: glass holds you lying, not standing)*
```
S##g##gG
##......
##......
```
- **Solution (par 7):** `D R U` (footing shift) → `R R R R`: lying over each glass tile, standing only on floor.
- **Decoy:** straight on, `R R`: the brick stands on `(3,0)`, glass, and cracks it.
- **Caption:** *"Glass holds you lying down, not standing up."*

### L6 — Thin Ice *(twist: a glass field with three floor islands; every crossing is made lying)*
```
S###g#..
###ggg..
..#g##g#
..#ggggG
```
- **Solution (par 14):** `R R D L D R U R U L D R D R`. The brick stands only on floor: `(3,0)` → `(2,3)` → `(5,2)` → `(4,2)` →
  the bowl, and every move between them is made lying across glass.
- **Decoys:** `R R D D` tips up onto glass `(3,3)` and cracks it; `R R D L D R R` stands up on the middle glass `(5,3)` and cracks it.

### L7 — First Bridge *(teaches: a plate slides a bridge in)*
```
S##AA#G
.#o....
.##....
```
- Beam **A** starts **out**. Soft plate **o** `(2,1)`: opens A.
- **Solution (par 6):** `R D U R R R`. Lie along x, roll down onto the plate (the beam slides in with a chime), roll back up,
  stand at `(3,0)` on the new beam, then roll into the bowl.
- **Decoy:** `R R` straight onto the empty slot: the brick falls through.

### L8 — Heavy Step *(teaches: firm plates need the brick standing)*
```
S###AAG
.###...
.##x...
```
- Beam **A** starts **out**. Firm plate **x** `(3,2)`: opens A.
- **Solution (par 10):** `R D D R` (lie along x, roll down two rows, stand up on the plate: A slides in) →
  `L U U R` (lie back down, roll up two rows, stand at `(3,0)`) → `R R` (over the beam into the bowl).
- **Decoy:** `R R D U R`: the obvious `R R D` lays the brick **across** the plate; nothing happens (the lesson). Then trying the
  bridge drops it through the empty slot.
- **Caption:** *"Some plates need your full weight."*

### L9 — In Order *(teaches: a plate can close a bridge too; order matters)*
```
......1......
......#......
S######AA#BBG
...#.........
...2.........
```
- Beams **A** and **B** start **out**. Soft plate **1** `(6,0)`: opens B **and closes A**. Soft plate **2** `(3,4)`: opens A.
- **Solution (par 16):** `R R R R U D` (skip the first spur, go up the far spur onto plate 1: B in, A stays out) →
  `L L D U` (back to the first spur, down onto plate 2: A in) → `R R R R R R` (over A, over B, into the bowl).
- **Decoys:** press them in the order you meet them, `R R D U R R U D R`: plate 1 slides A back out and the brick falls through;
  skip both, `R R R R R`: the brick falls through A's empty slot.
- No dead states: every wrong order can be fixed by pressing again.

### L10 — Glasshouse *(twist: a firm plate surrounded by glass)*
```
S###......
#######AAG
...ggg#...
...gx#....
```
- Beam **A** starts **out**. Firm plate **x** `(4,3)`: opens A.
- **Solution (par 15):** `R R D R D` (stand at `(3,0)`, lie down across glass `(3,1)-(3,2)`, roll sideways over glass, stand
  up on the plate: A in) → `U L U` (lie back across the glass, stand at `(3,0)`) → `L D R R R R` (lie along x on the top row, roll
  down a row, stand at `(3,1)`, and cross the beam into the bowl).
- **Decoys:** `R R D D` stands up on glass `(3,3)` and cracks it; `R D R R R R` heads for the bridge first and falls through the
  empty slot.

### L11 — Halves *(teaches: the split)*
```
S##%.#
.....#
.....#
.....#
.....G
```
- Split tile `(3,0)`: cubes go to **a** `(5,0)` and **b** `(5,3)`.
- **Solution (par 5):** `R R` (stand on the split tile: the brick parts along its seam, the halves glide to their markers) →
  `D D` (cube a down the column; it meets b and they rejoin lying along y) → `D` (stand up in the bowl).
- **Decoy:** `R R T U U D D D`: bring b up instead; they rejoin at the top, and the brick reaches the bowl lying and tips off
  the end.
- **Caption:** *"Tap a half to move it."*

### L12 — Rejoin *(teaches: where and which way the halves meet decides what you can do next)*
```
S##%.......
...........
....#####..
......#....
......#....
......#....
......G....
```
- Split tile `(3,0)`: cubes go to **a** `(4,2)` and **b** `(8,2)`.
- **Solution (par 13):** `R R` (split) → `R R D D D` (a walks to the shaft and down to `(6,5)`) → `T` → `L L D D` (b walks to
  the shaft and down until it meets a: they rejoin **lying along y** in the shaft) → `D` (stand up in the bowl).
- **Decoy:** `R R R R T L D`: walk them together on the ledge, and they rejoin **lying across** the top of the shaft; rolling down
  tips it off. (14 dead states in this level: the stuck nudge matters here.)

### L13 — Two Hands *(teaches: each half opens the way for the other)*
```
S##%.....
.........
.........
#pAA#BBq#
....#....
....#....
....G....
```
- Beams **A**, **B** start **out**. Soft plate **p** `(1,3)`: opens B. Soft plate **q** `(7,3)`: opens A.
  Split tile `(3,0)`: cubes go to **a** `(0,3)` and **b** `(8,3)`.
- **Solution (par 14):** `R R` (split) → `R` (a onto p: B in) → `T` → `L L L L L` (b onto q: A in; then across B, the middle
  and A) → `T` → `R` (a steps toward b: they rejoin lying along x) → `R` (stand in the middle) → `D D` (down into the bowl).
- **Decoy:** `R R R R`: one cube tries to cross alone and drops through the slot its own plate doesn't open.
- Two shortest solutions: pressing q before p is equally short.

### L14 — Light Feet *(teaches: cubes are light enough for glass; the brick isn't)*
```
S##%.....
.........
.........
..#g.g#..
...ggg...
....g....
....#....
....G....
```
- Split tile `(3,0)`: cubes go to **a** `(2,3)` and **b** `(6,3)`.
- **Solution (par 13):** `R R` (split) → `R D R D D` (a crosses the glass funnel to the floor tile `(4,6)`) → `T` →
  `L D L D` (b follows down the other side; they rejoin lying along y on glass + floor) → `D` (stand up in the bowl).
- **Decoy:** `R R R D R D D T L D L D U`: rejoined correctly, then tipping up backwards stands the brick on glass `(4,4)`: crack.
- **Caption:** *"Halves are light."*

### L15 — Keystone *(finale: everything)*
```
S#gg#ggxAA%......
##...............
##........#.....q
..........#BB####
.............#...
.............#...
.............G...
```
- Beams **A**, **B** start **out**. Firm plate **x** `(7,0)`: opens A. Soft plate **q** `(16,2)`: opens B.
  Split tile `(10,0)`: cubes go to **a** `(10,2)` and **b** `(16,3)`.
- **Solution (par 22), in three acts:**
  1. `D R U` (footing shift) → `R R R R` (lying over both glass pairs, standing up on the firm plate: A in) → `R R` (over A,
     onto the split tile).
  2. `D` (a steps down to the bridge head) → `T` → `U D` (b onto q and back: B in) → `L L L L` (b walks the lower ledge onto B).
  3. `T` → `R` (a steps onto B beside b: they rejoin lying along x on the bridge) → `R` (stand at `(13,3)`) → `D D` (into the bowl).
- **Decoys:** `R R` without the footing shift stands on glass `(3,0)`: crack; `D R U R R R R R R D R` sends cube a onto the
  closed bridge.
- Four shortest solutions (a's first step can come at several points).

### 8.1 Level definition of done
Seamline's `docs/LEVEL_DESIGN.md` §8 checklist, adapted: solver at par (unique, or every alternative is only a reordering of
independent cube moves) · all decoys fail legibly (fall, crack or knock) · fills the portrait screen · start, goal and all
tiles visible at the start · one idea, deducible by looking · solved on a phone by the owner.

---

## 9. Art direction (Seamline's, applied to tiles)
- **Palette "Mustard"** (Seamline §7): background `#E3DC4E` → `#D9CF3A`; tile tones top `#F7EE5C`, left `#E2CF2A`,
  right `#BFA81E`; **brick** `#D3261E` (Seamline's ball red) with a lighter seam band so rolls read; bowl `#F4F1E6` + gold
  rim `#C9A227`; rails `#8C7A12` at 50%.
- **Glass:** pale `#FFFBD6` at ~55% opacity, thin bright edge, frosted top; a crack plays as a fine white fracture, then
  the tile and brick drop together. **Soft plate:** round, flush, a shade darker than the floor. **Firm plate:** square,
  raised 0.08, with a heavy rim. **Beams:** Seamline beams on dotted rails, sliding in 220 ms. **Split tile:** a fine seam
  line and two target markers that light up.
- **Brick:** soft-bevelled 1×1×2 with a visible seam at the middle (it's where the split happens); cubes show the seam face.
- Three-tone flat shading, soft warm shadows, depth haze, drifting dust: all from Seamline's `render/` code.
- **Motion:** a roll is a 90° pivot about the leading edge, 160 ms, ease-in-out, settling with no bounce; cube steps 120 ms;
  falls 800 ms; rewind 350 ms. Reduce motion: rolls become 100 ms slides, falls fade in place.

## 10. Sound & feel
- Every landing a soft **thock**, pitched by state (standing lower, lying higher); a plate a muted click plus the beam's glide;
  glass a thin ring when walked on lying, a crisp tick + falling tone when cracked; the split a soft "shhk" and two notes; the
  rejoin the same two notes resolving; the win the chime bowl, keyed per level (Seamline's pentatonic scheme).
- Haptics: light tick per roll, medium on plates, a soft double-tap on a fall.
- Music: Seamline's generative pad, a new key for Bricked.

---

## 11. Technical design

### 11.1 Stack (same as Seamline)
TypeScript · Three.js (orthographic iso) · Vite · Capacitor (Android, portrait) · Vitest · GitHub Actions for CI and APKs.
**Nothing native is built locally** (no Java, Android SDK or Xcode on this PC).

### 11.2 What's reused from Seamline (copied, not shared)
| Seamline | Bricked use |
|---|---|
| `src/render/materials.ts`, `palette.ts`, `scene.ts` | three-tone shader, palette, iso camera, shadows, depth haze |
| `src/anim/motion.ts` | damping, tweens, springs |
| `src/audio/sound.ts` | synth chimes, thocks, ambient pad |
| `src/ui/` (hud, style.css) | HUD, title, level select, settings sheet, result card |
| `src/app/platform.ts`, `updates.ts` | haptics, storage, back button, update check |
| `.github/workflows/` | CI and signed APK pipeline (new keystore for Bricked) |
| Outfit font | UI type |

### 11.3 Architecture
```
bricked/
  GAME_PLAN.md
  src/
    core/        pure TS, no rendering, unit-tested
      grid.ts       directions, cells, map parsing
      block.ts      brick states, roll table (§4.2), cubes, rejoin
      tiles.ts      tile kinds and their rules (§4.5)
      step.ts       one move, in the §4.6 event order → { state, result, events[] }
      counters.ts   event → counter updates (§5)
      solver.ts     BFS: par, solution, number of shortest solutions, dead states, hint from any state
      level.ts      schema + validation (E8, start/goal present, beams linked)
    render/      tiles, brick and cube meshes, glass, plates, beams, fall/crack/split animations
    input/       swipe → diagonal, keyboard, tap-to-switch, drag ghost
    audio/  ui/  app/      (from Seamline)
  levels/        L01.json … L15.json
  tests/         rules truth tables, every §4.6 edge case, all levels at par, decoys fail as documented
  .github/workflows/  ci.yml, android.yml
```
`step()` returns a list of **events** (`roll`, `step`, `switch`, `plate`, `beam`, `crack`, `fall`, `split`, `rejoin`, `win`).
Rendering, audio, haptics and counters all consume the same event list, so every interaction is counted exactly once
and animated in the order the rules applied it.

### 11.4 Level format (JSON)
```jsonc
{
  "id": "L07", "name": "First Bridge", "palette": "mustard",
  "map": ["S##AA#G", ".#o....", ".##...."],
  "legend": {
    "A": { "type": "bridge", "id": "A" },
    "o": { "type": "soft", "links": [{ "bridge": "A", "mode": "open" }] }
  },
  "bridges": { "A": false },
  "par": 6,
  "solution": "RDURRR",
  "decoys": { "straight onto the missing bridge": "RR" },
  "caption": "Plates move bridges."
}
```
`"%": { "type": "split", "to": [[x,y],[x,y]] }` for split tiles; `"x": { "type": "firm", ... }` for firm plates.

### 11.5 Solver & tests
- BFS over `(brick or cubes + active cube, beam states)`. Largest Chapter 1 level: 286 reachable states, so it's instant, and the
  game runs it live for hints and the stuck nudge.
- `npm test`: roll table, the §4.6 matrix (every body × tile), every edge case E1–E17, and for every level: par matches,
  the stored solution wins at par, the shortest-solution count matches §8, every decoy ends as documented.
- Playwright later: each level solved through real input; screenshots of each level for review.

---

## 12. Build & environment
- Node 22, Git. Local work = `npm run dev` in a browser and single-file `vitest` runs only. Full test suites, builds and APKs
  run on **GitHub Actions** (owner's rule: no heavy local runs).
- `ci.yml`: install → typecheck → tests → solve-all → web build. `android.yml`: signed APK on `main`, GitHub Release on `v*` tags
  (copied from Seamline; **a new keystore** for Bricked, stored in GitHub Secrets).

---

## 13. Milestones
| # | Milestone | Deliverables | Exit check |
|---|---|---|---|
| **M0** | Core + first roll | Repo, Vite + Three.js scaffold from Seamline's renderer, `core/` (rolls, support, win), solver, tests; L1–L4 playable in a browser with swipe and keys | Rolling *feels* good on the owner's phone (LAN dev server). |
| **M1** | All tiles + rules | Glass, plates, beams, split/rejoin, falls + soft rewind + Classic, event list, counters; §4.6 tests all green | Sandbox level shows every tile; every edge case tested. |
| **M2** | 15 levels | L01–L15 JSON, solver green, decoys verified, captions, hints, stuck nudge | All levels meet §8.1. |
| **M3** | Polish | Title, level select, result card + Details, Stats, settings, sound, haptics, animations | The whole chapter plays start to finish. |
| **M4** | Android | Capacitor shell, icons/splash, CI workflows, signed APK | APK from CI runs on the owner's phone at 60 fps. |

---

## 14. Scope guardrails
- **In v1:** Chapter 1 (15 levels), Android + web, offline, English.
- **Out of v1:** more chapters, level editor, iOS, leaderboards, accounts, analytics, ads.
- **Next after v1:** Chapter 2 with a new palette ("Coral") and one new tile, chosen after playtests.

---

## 15. Open decisions (defaults in **bold**)
1. **Name:** **Bricked** (working; check stores for conflicts before M4).
2. **Repo:** **new GitHub repo, public** (free Actions minutes, like Seamline), or private.
3. **Monetisation:** **free, no ads** for v1, decide later (Seamline §12 options).
4. **Level unlocking:** **in order, with the next two always open**, or all open.
5. **Chapter 2 tiles:** decided: **crumbling sandstone and ice, both** (owner, 2026-12-12). See §26.

---

## 16. Decision log
| Date | Decision | Reason |
|---|---|---|
| 2026-12-12 | Rolling-block genre gameplay (from the reel) in Seamline's look, feel and structure. **Reskin only**: no perspective joins. | Owner's choice in the brainstorm. |
| 2026-12-12 | Tiles: glass, soft/firm plates with sliding bridge beams, split tile. Our own names, looks and rules. | Owner's choice; avoid copying any specific game's tile set. |
| 2026-12-12 | Falls: soft rewind by default; Classic restart-on-fall in Settings. | Owner's choice: Seamline's calm, with the genre's stakes available. |
| 2026-12-12 | One chapter, 15 levels. | Owner's choice; matches Seamline v1's scale. |
| 2026-12-12 | Count every kind of interaction (§5) and define every interaction (§4.6). | Owner's request. |
| 2026-12-12 | Swipe controls (4 screen diagonals), fixed isometric camera. | Owner's choice. |
| 2026-12-12 | Same stack as Seamline in a new project; Seamline's non-puzzle code copied, not shared. | Fastest route to Seamline's polish without touching the shipped game. |
| 2026-12-12 | All 15 levels designed with a reference solver; L3/L4 swapped for a smoother curve; L9 rebuilt so plate order truly matters; idle-cube fall rule (E3) added after the solver missed it. | Level design pass. |
| 2026-12-12 | Build started (owner: "check the levels directly in the game"): M0 and M1 together, so all 15 levels and every tile are playable at once. Every level is open in dev builds (and with `?all`); release builds keep "in order, next two open". | The owner reviews levels by playing them. |
| 2026-12-12 | Bridge beams **rise into their slots** (in) and sink, faded, below them (out), with a dashed outline marking an empty slot, instead of sliding along a rail. | Reads clearly in a fixed isometric view, and a sliding beam would have to travel over other tiles. |
| 2026-12-12 | Web storage keys are `bricked.settings` / `bricked.progress`. | Seamline and Bricked share `localhost:5173` in dev; plain keys made Bricked read Seamline's progress. |
| 2026-12-12 | Two decoys shortened (L04 `RRRRR`, L15 `RR`): the brick falls one move earlier than first written. | Caught by the new decoy test. |
| 2026-12-12 | Polish pass (owner playtest): falls are physical. A lying brick with one end unsupported tips about the held tile's edge under gravity, then falls freely, so it never drops through a tile. The fall event carries `held` cells. | Owner: "it glitches and falls through". |
| 2026-12-12 | Goal is a **square hole** with a dark shaft. The standing brick slides down into it (clipped inside the shaft), then a "Level complete" banner, then the result card. | Owner request. |
| 2026-12-12 | The brick is one seamless rounded piece (Seamline's two-block look was for its own mechanic). Halves show a lighter split face. | Owner request. |
| 2026-12-12 | Procedural shader textures (stone tiles, clay brick, frosted glass, wood beams, brushed brass rim); no image assets. Plates carry a coloured glyph that matches their bridge's slot pins, showing link and mode (open, close, toggle). | Owner: "proper textures"; the audit found the plate↔bridge link was invisible. |
| 2026-12-12 | Tile guide: live looping demos with text below (10 topics), a "New tile" card the first time a level introduces one, and `?` buttons in the level select, the HUD and Settings. Coach hints on L01, L02, L11 and L12. | Owner: "explain the tiles with an animation and text below". |
| 2026-12-12 | Restart is a 0.4 s hold. Undo animates, and undo during a move cancels that move. A solve is saved as soon as the rules say win. Swipes along a screen axis wait for a clear diagonal. Unlocking is "every solved level plus the first two unsolved". The sound-effects toggle no longer mutes the music. | Interaction audit. |

---

# Part II: v2, from a polished draft to a full game

> **Status:** design for the owner's review (2026-12-12). Nothing in Part II has been built yet. The owner chose all three
> passes plus the level editor, Chapter 2 and photo mode with web/PWA, at the **playful** quirk level. Part I (§1–§16)
> still holds unless a section below changes it. As in chapter 1, every new rule and level is defined and solver-verified
> before code.

## 17. What v2 adds, and in what order
| Pass | Contents | Why |
|---|---|---|
| **A. Polish** | Settings page (§19), pause sheet, Continue/auto-resume (§20), stepped hints and "watch it solved", rewind scrubber, cube-switch chip (§21) | Removes daily friction; this is what makes it feel finished. |
| **B. Progress** | Main menu and chapter map (§18), 3 medals per level, achievements (§22), daily puzzle with streak and share line (§23) | A reason to come back and a visible sense of progress. |
| **C. Delight** | Brick skins, themes including dark "Night", footprint trail, musical moves, idle life, falling faces (§24) | Character; the playful side. |
| **D. Create** | Level editor with live solver, share codes and "My levels" (§25) | Advanced: players make puzzles. |
| **E. Chapter 2 "Coral"** | One new tile and 10 levels, designed and verified first (§26) | More game. |
| **F. Show** | Photo mode, a web build on GitHub Pages, and an installable offline PWA (§27) | Sharing and reach. |

Build order: core first (§28), then A → B → C → D → E → F. Each pass is playable on its own.

## 18. App structure and navigation
```
Title ─▶ Main menu ─┬─ Continue (only when a level is in progress)  ─▶ Level
                    ├─ Chapters ─▶ Chapter map (1 Mustard, 2 Coral) ─▶ Level
                    ├─ Daily ─▶ Daily level ─▶ result + streak + share
                    ├─ Create ─▶ My levels / Editor / Enter a code
                    └─ footer: Settings · Stats · Achievements · Wardrobe · Guide
Level ── pause sheet: Resume · Restart · Hints · Guide · Photo · Settings · Leave
```
- **Main menu:** the board idles behind it as now. The large first button is **Continue · L7 In Order** when a level is in
  progress, otherwise **Play**. The daily button shows the streak (🔥 4) and a dot when today's puzzle isn't solved yet.
- **Chapter map** (replaces the 3×5 grid): a calm isometric path of stepping stones, drawn in DOM/SVG over the background,
  one stone per level. A solved stone is lit and carries its medals; the current stone breathes; locked stones are flat
  silhouettes. The path scrolls vertically, and chapters are swiped horizontally. Each chapter uses its own palette.
- **Pause sheet:** a bottom sheet, opened from the HUD's ⋯ button, the Android back button, or Esc.
- **Result card** (extends the current one): medals awarded with a small stamp animation, a "New best" mark, any achievement
  toasts, and Replay / Watch best route / Next.

## 19. Settings page (full screen, grouped, each row with a one-line explanation)
| Group | Setting | Values (default **bold**) |
|---|---|---|
| Sound | Master volume · Music · Effects | sliders, **80 / 60 / 80** |
| | Musical moves (§24) | **on** / off |
| Haptics | Vibration | off / **gentle** / strong |
| Display | Theme | **Auto (chapter)** / Mustard / Coral / Mint / Night |
| | Reduce motion | **Follow system** / on / off |
| | Larger text · High contrast | **off** / on |
| | Show move counter · Show par | **on** / off |
| | Footprint trail | **on** / off |
| Controls | Input | **Swipe** / on-screen pad (4 diagonal buttons) |
| | Swipe sensitivity | low / **normal** / high (24 / 18 / 12 px lock) |
| | Drag preview ghost | **on** / off |
| | Left-handed HUD | **off** / on |
| Gameplay | On a fall | **Rewind** / Classic restart |
| | Hints | **Offer when stuck** / Always visible / Off |
| | Confirm leaving a level in progress | **off** / on |
| Data | Export progress (a copyable code) · Import code · Reset progress (type RESET to confirm) | |
| About | Version, credits, licences, privacy ("no data leaves your device") | |

Settings are stored under `bricked.settings` (versioned and migrated; unknown keys are kept).

## 20. Continue and auto-save
- After every committed move, undo or restart, save `bricked.session` =
  `{ levelRef, moves: string, counters, time, hintsUsed, savedAt }`. Here `levelRef` is a chapter level id, `daily:YYYY-MM-DD`
  or `custom:<code>`.
- Restoring replays `moves` through `step()` (deterministic) to rebuild the state and the undo history; no rendering
  happens in between. The session is cleared when the level is solved or the player leaves with a fresh start.
- The session is saved on app pause (Capacitor `pause`) and on `visibilitychange`, so a killed app loses nothing.

## 21. Help: stepped hints, watch it solved, rewind, switch chip
- **Hints come in three tiers.** Each tap goes one tier deeper for the current position, and each tier is counted once per
  position.
  1. *Nudge:* a soft glow on the region (the 3×3 cells around the next move's landing) and on the next *interactive* tile the
     shortest solution uses (a plate, glass, the split tile or the goal).
  2. *Next move:* the ghost shows the next move (as now). For a switch, the cube to switch to pulses.
  3. *Watch it solved:* the shortest route from here plays at 1.5× speed in place. Then "Your turn" returns the board to
     exactly where you were. This costs the Flawless medal.
- **Rewind scrubber:** hold Undo for 0.4 s and a timeline strip of move dots slides up. Drag along it to scrub the board
  back and forth; it uses snapping, not animation. Release to commit (each removed move counts as an undo), or drag off the
  strip to cancel.
- **Switch chip:** in split mode the HUD shows a two-cube chip with the active cube lit. Tapping it switches cubes. Tapping
  on the board picks the nearest cube within 48 px (done).
- **Stuck:** as before (§6.4), plus a tier-1 hint in a dead state says "Undo first".

## 22. Medals and achievements
- **Medals per level:** ① **Solved** ② **At par** (moves ≤ par) ③ **Flawless** (solved at par with no undo, no hint, no
  rewind, no restart in that attempt). Stored per level as the best ever. They show on map stones and in the result card,
  and they unlock skins (§24).
- **Achievements:** 20 to start, playful, each with a check and a toast on unlock. Examples:
  - *First Roll*: finish L1.
  - *Lemming*: fall 50 times.
  - *Glassblower*: crack 25 panes.
  - *Butterfingers*: fall on your very first move of a level.
  - *Ambidextrous*: switch cubes 10 times in one level.
  - *Bridge Troll*: move bridges 200 times.
  - *Speed Brick*: solve any level at par in under 20 s.
  - *Monk*: solve 10 levels without the hint button.
  - *Night Owl*: play the daily between 00:00 and 04:00.
  - *Hat Trick*: 3 dailies in a row flawless.
  - *Architect*: publish your first level code.
  - *Tourist*: take 10 photos.
  - *Chapter 1 complete*, *All flawless*, and a handful more.
- **Stats screen:** lifetime totals (the existing counters), medals by chapter, the daily streak and best streak, and time
  played.

## 23. Daily puzzle
- **Generator** (`core/generate.ts`, pure and deterministic):
  - Seeded by the UTC date (`mulberry32(hash("bricked-daily-" + date))`).
  - It carves a connected board of about 18–40 cells inside 9×7 by a random walk.
  - It places S and G, then 0–2 features from the chapter 1 vocabulary: glass runs, a plate with a linked bridge, a split
    tile with targets.
  - It runs `solve()` and accepts the level if:
    - par is between 9 and 24
    - shortest solutions ≤ 3
    - the start is not dead
    - at least one feature lies on every shortest solution
  - Otherwise it advances the seed, for up to 400 tries, then falls back to a template set. The same date gives the same
    level on every device.
- **Difficulty by weekday:** par 9–13 Monday, rising to par 18–24 at the weekend.
- **Result:** streak (consecutive days solved), best streak, and a share line copied to the clipboard or the share sheet:
  `Bricked Daily #42 · 14/12 · 🟥🟥⬜ · 🔥5`. Past dailies (the last 7 days) are replayable without affecting the streak.

## 24. Delight: skins, themes, trail, music, idle life, faces
- **Skins** are cosmetic only, and each has its own material, grain, landing sound and fall face. Unlock rules:

  | Skin | Unlock |
  |---|---|
  | Terracotta | Start |
  | Domino | 5 medals |
  | Toast | 10 medals |
  | Glass brick | 15 medals |
  | Tofu | 20 medals |
  | Ice | 25 medals |
  | Gold bar | 35 medals |
  | Marble | all at-par medals in chapter 1 |
  | Sushi | a hidden achievement |

  Choose one in the **Wardrobe** (a rotating preview).
- **Themes:** Mustard (chapter 1), Coral (chapter 2), Mint, and **Night**, a dark theme: deep olive ground, warm lamp light
  and glowing goal. They affect the board, the background and the UI CSS variables. "Auto" follows the chapter.
- **Footprint trail:** faint marks on the tiles you've touched, fading over 6 moves. A standing brick leaves a square mark
  and a lying one a long mark.
- **Musical moves:** each level has a short pentatonic melody (seeded by its id). Each committed move plays the next note,
  undo steps back down the melody, and a solve at par lands the melody on its root.
- **Idle life:** after 10 s the brick leans slightly. After 25 s it does a slow "yawn" stretch. Tapping the brick (when
  whole) makes it wiggle; "pet" it 10 times for a hidden achievement.
- **Faces (playful):** during a fall the brick's top face shows a tiny "> <" or "O_O" face (a decal that fades in), and it
  "sighs" (a squash) when it settles back after a rewind. Faces are off under "High contrast".

## 25. Level editor ("Create")
- **Canvas:** a grid of up to 12×10, drawn with the real Board renderer in an edit mode (cell outlines, hover highlight).
- **Tools:** floor, erase, start, goal, glass, soft plate, firm plate, bridge (letters A–D, each starting in or out), and the
  split tile with its two targets. Placing a plate opens a small link picker (bridge letter plus open/close/toggle).
- **Live solver** (debounced at 250 ms on the main thread; levels are small): the status bar shows Solvable · par 14 · 2
  routes, or "Unsolvable", or "Start is a dead end", plus "Show solution".
- **Play test:** play the level in place; return keeps the edits.
- **My levels:** saved locally with a name and par. **Share code:** a compact binary encoding (map plus legend plus links),
  then base64url, for example `BRK1-…`. Codes are also links (`…/#play=BRK1-…`) on the web build. **Enter a code** opens the
  level. Codes are validated with `parseLevel` and the solver before play.

## 26. Chapter 2 "Coral" (design-first)
- **Two new tiles** (the owner picked both). Each is introduced alone, then they are combined with each other and with chapter 1
  tiles.
- **Crumbling sandstone** `c`: holds like floor. At the end of a move, every sandstone cell the moving piece *occupied
  before the move and no longer occupies* crumbles and becomes empty for the rest of the attempt. Undo, restart and a fall's
  rewind restore it (E15 holds: a fall changes nothing). A piece standing still on sandstone (the idle cube) does not crumble it.
  State: one bit per sandstone cell, like beams.
- **Ice** `i`: after a roll or step lands, if **every** cell under the piece is ice, the piece **slides** one cell further in the
  same direction, keeping its orientation, and repeats while that stays true. It stops on the first position with any
  non-ice cell, then the normal checks run there in order:
  1. support (a void or open slot means a fall)
  2. glass crack
  3. plates
  4. win or split
  
  Cells passed over while sliding do not fire plates (they are ice). A sliding cube stops before the other cube (no rejoin
  mid-slide; rejoin is checked where it stops). Sandstone left behind during a slide crumbles at the end of the move.
  Events: `slide { from, to, dir }`, one per cell, and `crumble { at }`.
- **12 levels** (C01–C12: about 5 for sandstone, about 5 for ice, 2 combined finales), designed in the level lab with the solver. Each one gets a written teaching point, an intended solution, par,
  the shortest-solution count and decoys, and is added to §8's format before any code.
- Coral palette: warm coral ground, sand tiles, teal accents and a pale-gold goal rim.

## 27. Photo mode, web and PWA
- **Photo mode** (from the pause sheet): the HUD fades. Drag to orbit (yaw ±50°, pitch 20–60°), pinch to zoom, and pick a
  filter (none, warm, dusk, mono) with a soft vignette. Save renders at 2× and exports a PNG: on native via the share sheet,
  on the web as a download. A small "Bricked" wordmark can be toggled on.
- **Web build:** GitHub Pages via a workflow on `main` (`vite build` with `base: './'`). It uses the same code as Android, and
  web storage via Preferences' web fallback.
- **PWA:** a manifest (name, icons, theme `#E3DC4E`, portrait) and a hand-written cache-first service worker, versioned by the
  build hash, so it is installable and playable offline. The service worker is not registered inside Capacitor.

## 28. Engineering plan
- **Core first, with tests:**
  - `core/session.ts` (serialise and replay)
  - `core/medals.ts`
  - `core/achievements.ts` (pure checks over counters and events)
  - `core/generate.ts` (deterministic; a test pins the levels for three known dates)
  - `core/codec.ts` (round-trip tests)
  - the Chapter 2 tile in `core/step.ts` plus solver support and rules tests
- **Storage:** versioned keys `bricked.settings`, `bricked.progress` (gains `medals`, `achievements`, `daily`, `skins`),
  `bricked.session`, `bricked.levels` (custom levels). Old saves are migrated on load.
- **UI:** split `hud.ts` into screens: `menu.ts`, `map.ts`, `settings.ts`, `pause.ts`, `result.ts`, `stats.ts`, `wardrobe.ts`,
  `editor.ts`, `photo.ts`, with a small router in `ui/router.ts`. Shared CSS tokens, with themes as CSS variable sets.
- **Delivery:** subagents work in parallel with file ownership and shared contracts (as in the polish pass). The
  orchestrator integrates, typechecks, runs the tests, plays every level in the browser, and CI builds the APK.
- **Out of scope still:** accounts, cloud saves, leaderboards, ads, iOS.
