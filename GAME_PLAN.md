# BRICKED — Game Plan & Handoff Document

> **Working title:** *Bricked* (a calm rolling-block puzzle in Seamline's world).
> **Status:** v0.2.0 (2026-12-12): Part II is built. 27 levels in two chapters, all passing the level checker (§29), and the
> whole v2 feature set (§17). 386 tests green. Chapter 2 and the v2 features have not been playtested by a person yet.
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
| 5 | Glass | Glass holds you lying, not standing | 6 | 1 | 0 |
| 6 | Thin Ice | Thread floor islands through glass | 10 | 1 | 0 |
| 7 | First Bridge | A plate slides a bridge in | 6 | 1 | 0 |
| 8 | Heavy Step | Firm plates need you standing | 10 | 1 | 0 |
| 9 | In Order | Plates can close bridges too | 16 | 1 | 0 |
| 10 | Glasshouse | Stand on a plate inside glass | 15 | 1 | 0 |
| 11 | Halves | The split | 8 | 1 | 7 |
| 12 | Rejoin | Where and how the halves meet | 13 | 1 | 14 |
| 13 | Two Hands | Each half opens the other's way | 14 | 2 | 16 |
| 14 | Light Feet | Cubes can cross glass | 13 | 1 | 9 |
| 15 | Keystone | Everything | 26 | 4 | 14 |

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
......##
......##
.......G
```
- **Solution (par 11):** `D R U` (shift footing on the pad, as in L2) → `R R R R` (along the ledge, arriving **standing** on the
  corner `(7,0)`) → `D D D D` (down the column into the goal).
- **Decoy:** run straight, `R R R R R`: the brick reaches the corner lying across it and tips off the end.
- The wide spot near the end lets you change footing at the wrong moment.

### L5 — Glass *(teaches: glass holds you lying, not standing)*
```
S##g##G
####g##
##.....
```
- **Solution (par 6):** `R D R` (lie down, roll down a row, stand at `(3,1)`) → `R` (lie **across the glass** `(4,1)`) →
  `U R` (roll back up, stand in the goal).
- **Decoy:** straight on, `R R`: the brick stands on glass `(3,0)` and cracks it. Without the glass, straight on would win in 4,
  so the glass is the whole puzzle. (In the first version the glass changed nothing: the checker's rule Q3 found it.)
- **Caption:** *"Glass holds you lying down. Not standing."*

### L6 — Thin Ice *(twist: a glass field with floor islands; every crossing is made lying)*
```
S###g#..
###ggg..
###g##g#
..#ggggG
```
- **Solution (par 10):** `D R U R D D R R D R`. The brick stands only on floor, and crosses the glass lying down.
- **Decoys:** `R R D D` tips up onto glass and cracks it; `D R U R D R` stands up one pane too early.
- Softened from par 14: it was a spike between L5 and L7 (rule C6).

### L7 — First Bridge *(teaches: a plate slides a bridge in)*
```
S##AA#G
##o....
###....
```
- Beam **A** starts **out**. Soft plate **o** `(2,1)`: opens A.
- **Solution (par 6):** `R D U R R R`. Lie along x, roll down onto the plate (the beam slides in with a chime), roll back up,
  stand at `(3,0)` on the new beam, then roll into the goal.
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
......###....
S######AA#BBG
...#.........
...2.........
```
- Beams **A** and **B** start **out**. Soft plate **1** `(6,0)`: opens B **and closes A**. Soft plate **2** `(3,4)`: opens A.
- **Solution (par 16):** `R R R R U D` (skip the first spur, go up the far spur onto plate 1: B in, A stays out) →
  `L L D U` (back to the first spur, down onto plate 2: A in) → `R R R R R R` (over A, over B, into the goal).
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

### L11 — Halves *(teaches: the split, and switching halves)*
```
S##%..##
.......#
.......#
.......#
.......G
```
- Split tile `(3,0)`: cubes go to **a** `(7,2)` and **b** `(6,0)`.
- **Solution (par 8):** `R R` (stand on the split tile: the brick parts, the halves glide to their markers) → `D` (a makes room) →
  `T` (switch) → `R D D` (b comes over and down until it meets a: they rejoin lying along y) → `D` (stand up in the goal).
- **Decoy:** `R R T R D D D`: bring only one half over; they rejoin too high and the brick reaches the goal lying.
- You can't finish without switching halves, which the first version allowed.
- **Caption:** *"The split tile parts you. Halves rejoin side by side."*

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
..#..g#..
..gggg...
....g....
....#....
....G....
```
- Split tile `(3,0)`: cubes go to **a** `(2,3)` and **b** `(6,3)`.
- **Solution (par 13):** `R R` (split) → `D R R D D` (a crosses the glass to the floor tile `(4,6)`) → `T` → `L D L D` (b follows
  down the other side; they rejoin lying along y on glass + floor) → `D` (stand up in the goal).
- **Decoy:** `R R D R R D D T L D L D U`: rejoined correctly, then tipping up backwards stands the brick on glass: crack.

### L15 — Keystone *(finale: everything)*
```
S##ggg##AA%......
.###g#x#.........
....####..#.....q
..........#BB####
.............#...
.............#...
.............G...
```
- Beams **A**, **B** start **out**. Firm plate **x** `(6,1)`: opens A. Soft plate **q** `(16,2)`: opens B.
  Split tile `(10,0)`: cubes go to **a** `(10,2)` and **b** `(16,3)`.
- **Solution (par 26), in three acts:**
  1. `R D R R R` (drop to the lower row, cross its glass lying, stand up on the firm plate: A in) → `L U R D R U R R` (back up, shift
     footing, over A, onto the split tile).
  2. `D` (a steps down to the bridge head) → `T` → `U D` (b onto q and back: B in) → `L L L L` (b walks the lower ledge onto B).
  3. `T` → `R` (a joins b on the bridge, lying along x) → `R` (stand at `(13,3)`) → `D D` (into the goal).
- **Decoys:** `R R` stands on the first glass: crack; after the split, `D R` walks cube a onto the closed bridge.
- Four shortest solutions (a's first step can come at several points).
- The heavy plate is now a detour. In the first version it lay on the only path, so you pressed it without noticing.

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
| 2026-12-12 | Chapter 2 has two new tiles, crumbling sandstone and ice, in 12 levels. | Owner: "i like the crumbling sandstone and ice both". |
| 2026-12-12 | Every level must pass the checker (§29). When one fails, the level changes, never the limit. L04–L07, L09, L11, L14 and L15 were reworked for it. | Owner: "make each level go through the checker so that it passes properly". |
| 2026-12-12 | With the on-screen pad on a portrait screen, the board lifts just clear of the buttons. | Browser check: the pad hid the goal on a small phone. |
| 2026-12-12 | In the app, photos and texts go through Android's share sheet, and shared level links point at the web version. | A WebView has no `navigator.share` and ignores downloads. |
| 2026-12-12 | The app updates itself from GitHub releases (§30). | Owner's request: never leave the app to update. |
| 2026-12-12 | Updates swap signed web files instead of installing APKs. | Play Protect blocked the APK way; this needs no permissions and no restart of the app. |
| 2026-12-12 | Two new chapters with no new tiles: toggles get their own chapter, then everything meets. | The combinations were barely used; new tiles can wait. |
| 2026-12-12 | Progress becomes a street of four houses, one brick per level; the brick can be named. | Owner asked for rewards and progress you feel attached to. |
| 2026-12-12 | Medals are school badges built of bricks, one per level, upgraded by par and flawless. | Owner rejected glossy tokens and sent school crests as the reference. |
| 2026-12-12 | Square-cut brick edges for the 3D world: brick, tiles, badges. | Owner: "i dont like the round smooth edges". |
| 2026-12-12 | Buttons went back to the original flat, soft shapes, and sink below the surface when pressed (§36). Two raised versions were tried and dropped. | Owner: "plane with the rest of the elements but when u press it goes down below the surface level". |
| 2026-12-12 | A warm, dry voice for greetings, results, pauses and stats (§31). | Owner's request: livelier, with a human touch. |
| 2026-12-12 | The website is built only by hand. | Owner's choice: the app comes first. |

---

# Part II: v2, from a polished draft to a full game

> **Status:** approved and built (2026-12-12), awaiting the owner's playtest. The owner chose all three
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
  Events: `slide { who, from, to, dir }`, one per cell, and `crumble { at }`.
- **12 levels** (C01–C12): five for sandstone, five for ice, two finales with both. Written up in §26.3.
- Coral palette: warm coral ground, sand tiles, teal accents and a pale-gold goal rim.

### 26.1 What the rules above left open, decided
| Question | Rule (the simplest that fits the rest) |
|---|---|
| Does sandstone crumble on a winning move? | Yes, after the `win` event. `crumble` is always the last thing in a move, whatever the move did. |
| Does a fall crumble anything? | No. A fall has no `crumble` event and the state goes back to before the move (E15). |
| Do a switch and a refused step crumble anything? | No. Nothing moved. |
| Does a rejoin on ice slide? | No. A rejoin isn't a landing (as in E11), so the joined brick stays put even with both halves on ice. Its next roll slides as usual. |
| Can split targets be sandstone or ice? | No; the list in E8 is unchanged. Sandstone may be gone by a second split, and a half set down on ice has no direction to slide in. |
| What does the fall after a slide look like? | The last `slide` event ends over the void, then `fall` with reason `'edge'`. `held` lists the cells still holding the piece where it stopped. |
| What counts as a roll? | A roll that slides is one roll (§5). Slides and crumbles have no counter of their own. |

**Order of events for one move** (§4.6 with the new steps): 1 land · **1b slide** · 2 support · 3 crack · 4 plates · 5 support
again · 6 win or split · 7 rejoin · **8 crumble**.

### 26.2 Interactions, defined
**Matrix: the new tiles**

| Tile ↓ / Body → | Standing brick | Lying brick | Moving cube | Idle cube |
|---|---|---|---|---|
| Sandstone, whole | rests | rests | rests | rests, stays whole |
| Sandstone, when the piece leaves | crumbles | every sandstone cell it covered crumbles | crumbles | – |
| Sandstone, crumbled | falls | falls (even with the other end held) | falls | – (it can't be there) |
| Ice, under every cell | slides | slides | slides, stops before the other cube | – (it can't be there) |
| Ice, under one end only | – | rests | – | – |

**Matrix: where a slide ends**

| Stops on ↓ / Body → | Standing brick | Lying brick (any cell) | Cube |
|---|---|---|---|
| Empty space, beam out, crumbled sandstone | falls | falls | falls |
| Floor, beam in, whole sandstone | rests | rests | rests |
| Glass | **cracks, falls** | rests | rests |
| Soft plate | fires | fires | fires |
| Firm plate | fires | nothing | nothing |
| Goal | **wins** | no win | nothing |
| Split tile | **splits** | nothing | nothing |
| Right before the other cube | – | – | stops, rejoins |

**Edge cases (each one has a unit test)**
| # | Situation | Rule |
|---|---|---|
| N1 | Sliding off the ice into a void | Falls: standing, lying (even if the rear end is still on ice) or as a cube. |
| N2 | Sliding onto a beam slot | Beam in: rests. Beam out: falls. |
| N3 | Sliding onto glass | Standing: cracks it and falls. Lying or as a cube: rests. |
| N4 | Sliding onto a plate | It fires where the piece stops, by the usual rule (soft: anything; firm: only standing). |
| N5 | Sliding onto the goal | Standing: wins. Lying or as a cube: no win. |
| N6 | Sliding onto the split tile | Standing: splits. Lying or as a cube: nothing. |
| N7 | Sliding onto sandstone | Whole: stops and rests. Crumbled: falls. |
| N8 | Sliding sideways while lying | Goes on until *either* end leaves the ice. If one end is then over a void, it falls. |
| N9 | A cube slides at the other cube | Stops on the cell before it, and they rejoin. If the other cube is right behind the first ice cell, there is no slide at all. |
| N10 | A cube slides past the other cube | No rejoin on the way. If it *stops* beside it, they rejoin. |
| N11 | Rejoin with both halves on ice | No slide (a rejoin isn't a landing). |
| N12 | A cube leaves sandstone while the other stands on sandstone elsewhere | Only the cell that was left crumbles. An idle cube or a switch never crumbles anything. |
| N13 | A refused step from sandstone | Nothing crumbles. |
| N14 | Rolling back onto sandstone you left | Impossible: it's empty, so the piece falls. |
| N15 | A fall from sandstone | The sandstone is whole again after the rewind. |
| N16 | Sliding off sandstone | The slide happens first; the sandstone crumbles at the end of the move. |
| N17 | Leaving sandstone onto a plate, the split tile or into a rejoin | Plates, beams, split and rejoin come first, the crumble last. A joined brick keeps the sandstone it lies on. |
| N18 | Winning from sandstone | Win, then crumble. |
| N19 | Split target on sandstone or ice | Rejected when the level is loaded. |
| N20 | Sandstone that has to be crossed twice | The level can't be solved; the solver says so, and positions lost this way count as dead (stuck nudge, §6.4). |

**Solver size:** every sandstone cell can double the number of positions, so a board paved with it would never finish. The solver is
linear in positions and gives up at 60,000 (`capped`); positions it never opened are never called dead. The largest chapter 2 level
has 552 positions.

### 26.3 The 12 levels
Maps read as in §8, plus `c` sandstone and `i` ice. All 12 were verified on 2026-12-12 with the reference solver **and** the game's own
solver (§29's checker): same par, same solution, same count. Every level has exactly one shortest solution.

**Teaching arc:** it crumbles behind you → a loop has a right way round → you can't come back for what you skipped → spend it wisely → only one half can
cross → ice: you slide → what waits at the end → ice and glass → ice and a firm plate → halves on ice → both → everything.

| # | Name | Idea | Par | Shortest solutions | Dead states |
|---|---|---|---|---|---|
| C01 | Sandcastle | It crumbles behind you | 9 | 1 | 26 |
| C02 | Once Around | A loop has a right way round | 12 | 1 | 25 |
| C03 | No Way Back | No coming back for what you skipped | 15 | 1 | 15 |
| C04 | Low Tide | Spend it wisely | 16 | 1 | 19 |
| C05 | After You | Only one half can cross | 15 | 1 | 222 |
| C06 | Slide | Ice: you slide | 8 | 1 | 0 |
| C07 | Slippery Edge | What waits at the end of the ice | 15 | 1 | 0 |
| C08 | Frosted Glass | Ice and glass | 15 | 1 | 0 |
| C09 | Icy Ledges | Ice and a firm plate | 18 | 1 | 0 |
| C10 | Long Glide | Halves on ice | 17 | 1 | 20 |
| C11 | Meltwater | Both tiles | 18 | 1 | 54 |
| C12 | High Tide | Everything | 20 | 1 | 273 |

The drop at C06 is on purpose: ice is new there.

### C01 — Sandcastle *(teaches: sandstone holds you once; find another way back)*
```
S###AAG
.cc#...
.o##...
.###...
```
- Beam **A** starts **out**. Soft plate **o** `(1,2)`: opens A.
- **Solution (par 9):** `R D D D R U U R R`. Lie along x, roll down three rows (the first lands on the sandstone, the second leaves it and presses the plate), stand up at `(3,3)`, tip up, stand at `(3,0)`, and roll over the beam into the bowl.
- **Decoys:** `R D D U`, back the way you came: the sandstone has gone; `R R R`, skip the plate: no bridge.
- **Caption:** *"Sandstone crumbles behind you. Find another way back."*

### C02 — Once Around *(develops: the shortcut can only be used once, so use it last)*
```
S##cc.
#.####
#.##.#
####.#
.....G
```
- **Solution (par 12):** `D D R R U L U R D R D D`. Go round the loop the long way: down the left side, along the bottom, up the middle. That stands the brick on `(2,0)`, one tile over from where the straight road would put it, with the sandstone still whole. Then cross it and drop down the right side.
- **Decoy:** `R R D L U R`, over the sandstone first, then back for a better footing: it has gone.
- **Caption:** *"Sandstone lets you cross only once."*

### C03 — No Way Back *(develops: the sandstone on top is spent on the way in, so the plate has to be reached from below)*
```
Scc...
.cccc.
.####.
.x###.
....A.
....G.
```
- Beam **A** starts **out**. Firm plate **x** `(1,3)`: opens A.
- **Solution (par 15):** `R D D D R U R D L L R U R D D`. Cross the sandstone down to the floor, stand at `(3,3)`, and shift right on the last sandstone while it is there: that puts the brick on `(4,3)`, from where two rolls left stand it on the plate. Then back up one row and over to the bridge.
- **Decoys:** `R D D D R U L`, back over the top for the plate: the sandstone has gone; `R D D D R U R D D`, down to the bowl before the plate: no bridge.

### C04 — Low Tide *(develops: the top row is gone after one pass; find the footing on the floor below)*
```
Sccc#..
#.cc###
##c####
.#c##..
...###G
```
- **Solution (par 16):** `R R D R D L U R R U L D L D R R`. Out along the top row, down to the floor on the right, then a small circle there (`L U R R U L`) to change footing, and down to the bowl. Every sandstone tile is stepped on once or left alone.
- **Decoy:** `R R D R U L`, turn back on the top row: it crumbled on the way out.

### C05 — After You *(twist: one half uses up the crossing; the other goes round)*
```
S##%...
.......
#..####
##cc#..
...##..
...#...
...G...
```
- Split tile `(3,0)`: cubes go to **a** `(0,2)` and **b** `(6,2)`.
- **Solution (par 15):** `R R D R R R D D T L L D D L D`. `R R` (split) → `D R R R D D` (a crosses the sandstone and goes down the shaft to `(3,5)`) → `T` → `L L D D L` (b comes round over the floor and they rejoin lying along y) → `D` (stand up in the bowl).
- **Decoy:** `R R D R T L L L D L R`, bring the second half over the sandstone: nothing left to go back on.

### C06 — Slide *(teaches: on ice you slide until another tile catches you)*
```
S###...
####...
####...
..#iiiG
```
- **Solution (par 8):** `D R U R D D D R`. `D R U R` changes footing on the pad, `D D D` brings the brick down lying half on floor, half on ice (one end on floor holds it), and `R` stands it up on the ice: it slides upright, all the way into the bowl.
- **Decoy:** `D R R D R R`, slide in lying down: you stop across the bowl, then tip off the end.
- **Caption:** *"On ice you slide until something else catches you."*

### C07 — Slippery Edge *(develops: the same ice is a trap in one direction and a help in the other)*
```
S#####
..i##.
..i##.
..###.
...##G
```
- **Solution (par 15):** `R R D R D L U R U L L D R D R`. Sideways off the ice there is nothing; down the ice there is floor. Circle on the floor until the brick lies along y across the top two rows, roll it left onto the top end of the ice, and stand it up: it slides down the ice to `(2,3)`. Three more rolls reach the bowl.
- **Decoy:** `R R D L`, onto the ice sideways: nothing waits there to stop you.
- **Caption:** *"Look at what waits at the end of the ice."*

### C08 — Frosted Glass *(twist: glass wants you lying, the ice wants you upright)*
```
S###..
..##..
.##gg.
.##gg.
.##iiG
```
- **Solution (par 15):** `R R D L D R U L D L U R D D R`. Cross the glass lying down only, change footing on the two floor columns (`L D L U`), and come down over the glass with one end on floor, so the last roll stands the brick on the ice and it slides into the bowl.
- **Decoys:** `R R D D`, stand up on the glass; `R R D L D R D`, onto the ice sideways, below the glass.

### C09 — Icy Ledges *(twist: the plate is easy to press and hard to leave)*
```
S.....
####i.
#####.
iixii.
....A.
....G.
```
- Beam **A** starts **out**. Firm plate **x** `(2,3)`: opens A.
- **Solution (par 18):** `D R R D U R R D U L L L U R D R D D`. `D R R D` stands on the plate (A slides in). The ledges beside it are ice, so go back up, and use the right-hand ice on purpose: it slides the brick down onto the new beam. From there the way back over the floor has the footing the bowl needs.
- **Decoy:** `D R R D U L D`, tip down onto the ice by the plate: you slide off standing.

### C10 — Long Glide *(twist: one half glides the whole way, if the other is not in its way)*
```
S##%...
.......
#iiiii#
#..i...
#.##...
####...
...G...
```
- Split tile `(3,0)`: cubes go to **a** `(0,2)` and **b** `(6,2)`.
- **Solution (par 17):** `R R D D D R R U T L D D D R R R D`. `R R` (split) → `D D D R R U` (a walks round to the island tile `(2,4)`, clear of the ice) → `T` → `L` (b glides over all five ice tiles to the far shore) → `D D D R R` (b follows, and they rejoin lying along y) → `R D` (one over, and stand up in the bowl).
- **Decoys:** `R R R D`, slide straight to the other half: you join on the far shore, with nowhere to go; `R R D D D R R R U U`, up the middle over the ice: the half slides off the far side.

### C11 — Meltwater *(finale: the sandstone breaks under the first footing change, the ice edge makes the second)*
```
S##....
####...
cc###i.
.cx#ii.
...#iA.
.....G.
```
- Beam **A** starts **out**. Firm plate **x** `(2,3)`: opens A.
- **Solution (par 18):** `D R R D U U L D R D R D R U L D R D`. Over the sandstone to the plate (A slides in), back up, and change footing on the top two rows, which are floor (`U L D R`). Then down to `(3,4)`, up over the ice until the floor catches one end, and last across the ice to the right, where beam A catches one end. Stand up in the bowl.
- **Decoys:** `D R R D U R D L U`, back over the sandstone for a better footing: it has gone; `D R R D R U R`, onto the ice sideways from the plate.

### C12 — High Tide *(finale: both tiles, the split, a plate and a bridge)*
```
S###ii%...
cc........
cc.#...#.#
...###c###
...i..##..
...i..A...
...q..G...
```
- Beam **A** starts **out**. Soft plate **q** `(3,6)`: opens A. Split tile `(6,0)`: cubes go to **a** `(3,2)` and **b** `(9,2)`.
- **Solution (par 20):** `D R U R R D D U R R R D D T D L L D L D`. Three acts:
  1. `D R U` (change footing on the sandstone pad, which is gone after that) → `R R` (stand up on the ice and slide onto the split tile).
  2. `D D` (a slides down the chute onto plate q: A in) → `U` (and back up) → `R R R D D` (a crosses the one sandstone tile and turns down onto the beam).
  3. `T` → `D L L D L` (b comes round the other side, since the sandstone is gone, and they rejoin lying along y) → `D` (stand up in the bowl).
- **Decoys:** `R R R R`, straight onto the ice: you stop lying across the split tile, then tip off; `D R U R R D D U R R R R T D L L`, take the first half right over the sandstone: you join on the wrong side of the gap.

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

## 29. The level checker
Every level, in both chapters, passes every rule below before it ships. The checker is `src/core/quality.ts`; CI runs it through
`tests/quality.test.ts`, and `npm run check:levels` prints the report (`-- L09` for one level). The daily generator accepts only
levels that pass, and the editor shows the Q rules as tips.

**Must be correct**
| Rule | Checks |
|---|---|
| M1 Well formed | One start, one goal, every plate linked to a real bridge, split targets on solid tiles |
| M2 Solvable | A route to the goal exists |
| M3 Physics holds everywhere | All five moves from **every reachable position**, against a second, separately written set of physics rules: an unsupported end always falls, solid ground never drops you, you land exactly one tip away, only the right plates fire, bridges move only when pressed, glass breaks under a standing brick, halves rejoin when they touch, ice and sandstone act as §26 says, and a fall rewinds exactly |
| M4 Par is true | The stored solution wins at par; the solver and a second search agree |
| M5 Wrong turns fail as written | Every decoy falls on its last move |
| M6 No unreachable tiles | Nothing on the board is out of reach |

**Must be well made**
| Rule | Checks | Limit |
|---|---|---|
| Q1 A sensible length | par | 4–26 |
| Q2 A clear answer | number of shortest solutions | ≤ 4 |
| Q3 Every special tile matters | turning it into plain floor must change the puzzle | all |
| Q4 Not a straight march | longest run of one move; share of turns | ≤ 6; ≥ 20% |
| Q5 Real choices | moves with another safe way to go | ≥ 30% |
| Q6 Needs thought, not luck | chance that random safe moves win within 3 × par | ≤ 25% (50% when a tile is new) |
| Q7 Has an idea | at least one move away from the goal, or a special tile | yes |
| Q8 Fair | positions from which the level is lost | ≤ 60% |
| Q9 A tempting mistake | wrong turns written down | ≥ 1 |
| Q10 Readable on a small phone | tile width on a 360 px screen | ≥ 34 px |
| Q11 Short, clear words | name; caption | ≤ 24; ≤ 60 characters |
| Q12 Teaches one thing at a time | new elements, and a caption for them | ≤ 1 |

L1–L3 are the on-ramp: Q4–Q7 don't apply, because simple is the point there.

**Must work as a chapter**
| Rule | Checks | Limit |
|---|---|---|
| C1 Gets harder as it goes | rank correlation of play order and difficulty | ≥ 0.75 |
| C2 No sudden easy level | drop from the level before, unless it teaches a new tile | ≤ 30% |
| C3 The last level is the peak | hardest of the chapter | yes |
| C4 No two levels alike | matching cells, over every turn and mirror image | ≤ 85% |
| C5 Own name and id | | unique |
| C6 No sudden spike | rise from the level before, except the last | ≤ 15 |

**Difficulty** = par + 2 × the luck needed, in coin flips (−log₂ of Q6's chance, capped at 20) + 2 × kinds of special tile.

**What it can't tell:** whether a level is *fun*. The rules catch the things that make a puzzle dull, unfair or broken; a person
still plays each one. If a level fails, change the level, not the limit.

## 30. In-app updates

The Android app updates itself: the player never leaves it, installs a file or turns on a switch.

The game is web files inside a small Android shell. An update downloads new web files, checks them and reloads the game as
the new version. The first try installed whole APKs; Play Protect blocked that on the owner's phone ("Harmful app blocked"),
most likely because an app from outside the Play Store asked to install packages. **Never add an install permission**: CI refuses.

- **Finding one.** When the app opens or comes back (at most every 6 hours; Settings › About › Look for updates turns it off),
  or at once from Settings › About › Check now. It reads the repo's latest GitHub release. Drafts and pre-releases don't count.
- **Offering it.** A panel on the main menu, never over a level, once per version. After "Later", a dot stays on Settings.
- **Checking it.** The bundle must come from this repo's releases, be newer, match its SHA-256, and carry a signature by the
  app's own signing key over its version, native level and checksum. A release file that was
  swapped or tampered with is refused. (The key is also in the repo's secrets, so keep the GitHub account safe.)
- **If it doesn't start.** A new version is on trial until it has drawn its first frame. Otherwise the one before it comes back,
  after 20 seconds or at the next launch, and isn't offered by itself again.
- **When the Android code changes.** Raise `NATIVE_LEVEL` in `src/core/release.ts` and `UpdaterPlugin.java`. Older apps then say
  "needs a fresh copy of the app" and open the release page. Keep this rare. Installing any new APK drops downloaded files.
- **Publishing one.** Bump the version in `package.json`, write `docs/release-notes.md` (its first five bullets show in the
  panel), and push the tag `vX.Y.Z`. CI builds and signs the APK and the bundle, and refuses a tag that doesn't match.
- Code: `src/core/release.ts` (pure, tested), `src/app/updates.ts`, `src/ui/update.ts`, `UpdaterPlugin.java`,
  `WebBundle.java` (tested in CI). In a dev build `?update-test` fakes a release (`=fail`, `=app` for the other endings).

## 31. The voice

Small talk lives in `src/ui/words.ts` so it keeps one voice: warm, a little dry, never pushy, never mean about a mistake.

- **Where:** a line under the title (tap it for another), the pause sheet, the result card's title and note, the chapter's
  line on the map, now and then after a few falls, and "In other words" in Stats.
- **Where not:** rules, tile cards, errors and anything the player must act on stay plain and exact.
- **True:** every fact is checked. Notes about a win only say what happened: Flawless allows falls (§22), so a bumpy
  flawless win is never told it had none.
- **Short:** 80 characters at most, so two lines on a 320 px phone. No exclamation marks. The same line never comes up twice running.

## 32. Chapters 3 and 4
Chapter 3 "Mint" (15 levels): bridges that change their mind; the toggle plate. Chapter 4 "Night" (15 levels): every tile meets every other.
Solving two thirds of a chapter opens the next. Boards, solutions and wrong turns are in `levels/chapter3/` and `levels/chapter4/`.

**How they were made:** designed against the checker (§29), then reviewed blind for fun by someone who hadn't designed them, fixed, and reviewed again by the
designer of the other chapter. Anything under 7 out of 10 was redrawn.

### 32.1 Mint
| | Name | Par | The idea |
|---|---|---|---|
| M01 | Light Switch | 8 | Stop on the switch, don't cross it |
| M02 | Already Open | 9 | You shut it on the way in, so press it again on purpose |
| M03 | Butterfingers | 12 | Turning round costs a touch, so you need three |
| M04 | Tiptoe | 14 | The corner you want to turn in is the switch: cross it lying down |
| M05 | Seesaw | 13 | Fix your footing on the far side before you tip it |
| M06 | Nothing Happened | 16 | Lying on both plates cancels out: come at one end-on |
| M07 | Airlock | 17 | Turn round in the far room, then swap the doors from inside |
| M08 | Glass Floor | 15 | Press lying down, then find your footing on the frame |
| M09 | Doorman | 15 | Your foot shuts the door, so your other half rings the bell |
| M10 | Behind You | 17 | The bowl is under the door you came in by: open it from above |
| M11 | Combination | 19 | The switch that looks like a nuisance puts the step back |
| M12 | Trading Places | 19 | The halves free each other in turn |
| M13 | Featherweight | 17 | Rock off the plate and on again, so you wait there with the door open |
| M14 | There and Back | 20 | Opening the last bridge removes the floor you need, so put it back |
| M15 | Change of Heart | 25 | One half keeps ringing so the other can cross |

### 32.2 Night
| | Name | Par | The idea |
|---|---|---|---|
| N01 | One Good Press | 9 | Two lanes of sand: one to go, one to come back |
| N02 | Night Skating | 10 | The bridge is your brake, so you need it in |
| N03 | Skimming Stones | 12 | The lane to the bowl starts beside you, but you must enter it lying the right way |
| N04 | Stepping Softly | 14 | Go up and away to the far stone to turn |
| N05 | Backstop | 13 | Park one half as the other's brake |
| N06 | Snowflake | 14 | The bowl is in the middle of the ice: open the one shore where you can take a run-up |
| N07 | Running Out | 14 | Press once early, so the press on your way out opens the bridge |
| N08 | Heavy Landing | 15 | Slide onto the plate standing |
| N09 | Burning Bridges | 17 | North first, because the south crossing is the way home |
| N10 | Last Foothold | 16 | Use the one stone to turn, then it's gone |
| N11 | Two Roads | 18 | Join on the ice and glide into the bowl standing up |
| N12 | Back to Square One | 18 | Rejoin by the start and split a second time |
| N13 | Lantern Glass | 18 | Where the halves meet decides whether you stand on glass |
| N14 | Stay Put | 20 | One half must wait in exactly the right spot |
| N15 | First Light | 25 | The last press lights a cross of bridges around the bowl |

## 33. Rewards: what a solve gives you
**The promise:** every first solve gives you three things you can see: a badge of its own, a brick in your house, and a step towards the next gift.
Nothing is ever taken away, nothing is sold, and nothing makes you wait.

**The moment (first win of a medal), all in one take, any tap skips ahead:**
1. The bowl rings, as now. The level softens behind a veil.
2. **The badge**, in three beats. It drops in and lands with its picture and an empty place for its name. The name is pressed on: cream for *solved*, gold for *at par*, and then
   the thin line inside the edge runs gold too. For *flawless* a plain brass crown comes down and sits on the shield. A replay plays only what is new. About 2.4 s for one step,
   3 s for all three. All badges live in the **badge book**, with empty places for the ones still to earn (it took the place of the achievements page).
3. **The brick** for your house drops into place (first solve of a level only, 1.2 s).
4. **The card**: the same badge, the note, and a bar to the next gift ("2 more medals to Chocolate").
5. If the bar fills: **the gift** opens, the new brick turns in the light, and you can wear it at once.
A win that earns nothing new keeps the short banner. Reduced motion: no spin or flight, things fade in where they end up.

### 33.1 The ranks
**One rule, readable at a glance: the shape says how important it is, the metal says how well you did it.** Bigger, more layers and more ribbon always mean more important. Nothing
low in rank may borrow a sign of a higher one.

| Rank | Badge | For | Looks like | How many |
|---|---|---|---|---|
| 1 | **Class badge** | an ordinary level | A small pin: the swept, pointed "class captain" shield in the chapter's dark colour, one picture, the name | 38 |
| 2 | **House badge** | every third level | The same shield, larger, in a heavy bevelled frame | 15 |
| 3 | **Captain** | the last level of a chapter | That shield on a pleated rosette of one colour, with two tails | 4 |
| 4 | **Crest** | a finished chapter | The largest shield on a double rosette, with three tails and the chapter's house | 4 |
| 5 | **Head Brick** | every level in the game | The only one with brass pleats, and the red brick standing alone in the middle | 1 |
| side | **Rosettes** | achievements | Round and pleated, never a shield: so a deed is never mistaken for a level | 18 |

- **Important means one large gesture, not more parts.** Size, depth and one big move per rank. At most three colours, and a mostly empty field.
- **Smooth solid pieces.** Pictures are a few large cut shapes with square edges, like the brick and the tiles. No brick-grid patterns, no rings, no borders laid on top.
- **How well you did it, the same on every rank:** solved = cream name; at par = gold name and edge line; flawless = a plain brass crown as well. On a crest it means *the whole chapter* at par, or flawless.
- **Order when several come at once:** the level's badge, the piece of the house, the chapter's crest. After the very last level: badge, crest, the last roof, the ending, the Head Brick.
- **Rosettes** have three sizes: everyday (one pleat, two short tails), hard (two pleats), rare (two pleats, three long tails). Colour says the kind: blue skill, orange stubbornness,
  green making and exploring, purple the daily.
- **In the badge book** the ranks are visible too: the crest at the top of each chapter's page, the captain under it, house badges larger than class badges; rosettes have their own page.

**Gifts by medals** (171 in all): Domino 5 · Toast 10 · Glass 15 · Tofu 20 · Ice 25 · *petals trail* 30 · Gold 35 · Chocolate 42 · *bubbles* 50 · Honeycomb 60 ·
*stardust* 72 · Watermelon 85 · *paint* 100 · Galaxy 115 · Disco 135 · *comet* 150 · Diamond, every medal. Marble and Sushi keep their own rules.

## 34. The street: why the progress is yours
- **Every level you solve for the first time lays one piece of a house.** Four chapters, four houses on one street: a mustard cottage, a coral beach house, a mint
  greenhouse, a night lighthouse. The last level of a chapter puts on the roof and lights the windows.
- It is on the main menu as **Home**: turn the street with a finger, see what's still missing, and read small plaques: "Began 12 December 2026",
  "Mustard finished 3 January". What is still missing is a faint outline, so you can see what it will become.
- **Your brick has a name.** Asked once, kindly, after the third level; "Brick" if you'd rather not. It is used now and then: menu lines, the ending, the reminder.

## 35. The ending
After the last level of the last chapter: medals, the last piece, then the street at dusk. The lamps come on one house at a time, the brick rolls the length of the street and stands up at
its own door. Over it, quietly: your brick's name, the day you began, rolls, falls ("and every one of them got back up"), time together, medals. Then "Thank you for playing",
the credits, and back to a menu where the sky over the street stays full of lights. It can be watched again from Home. Finishing a chapter has a smaller
version: the house finished and lit, one line, and the next chapter's plot of land.

## 36. Buttons sink
A button lies flush with the screen, in the original soft shapes. Pressed, its face slides down **below** the surface, the way the brick goes into the goal.
- **What stays, what moves.** The hole never moves and has the button's own outline. Only the face moves, with its label. The near edge of the hole covers the bottom of the face; labels never reach it.
- **The hole is solid.** Its walls are the surface's own colour in three flat shades, lit from the left like the tiles: left wall dark, back wall middle, right wall light, and a thin lit front edge.
  The hole's edge throws a clean shadow on the face. Never black, never blurred: a few pixels deep is not a pit, and a dark gap makes the button look hollow.
- **Feel.** Quick down, slower up. A quick tap still shows the whole trip. Slide a finger off and it comes up, slide back and it goes down. A locked one gives 2 px and stops; a chosen tool stays a little way down.
- Small icons have no outline until pressed. Depth is about a sixth of the height (5 to 13 px). The whole resting outline takes the tap, even while the face is down. 48 px targets, high contrast and reduced motion
  keep working. All of it lives in `src/ui/press.css` and `press.ts`.

**Brick edges, in 3D.** The brick, the tiles and the badges are cut square, with only a hairline chamfer that catches the light (1.4% of the brick). Round parts of the board become eight-sided cuts.
The flat screens keep their original rounded cards.

## 37. Music
Four tracks, generated like the pad (no files), all in the notes of §24 so moves and music never clash: **Mustard** kalimba in the sun; **Coral** slow marimba with the swell of waves;
**Mint** a music box with light wooden ticks, a little playful; **Night** a soft felt piano, far apart, crickets. Menus play the chapter you're in, quieter. Medals, bricks, gifts and the ending have
their own sounds, and the music steps back for them.

## 38. Keeping it safe, and the reminder
- **Backup.** Android already copies app data to the player's Google account; the rules now say exactly what (settings, progress, levels) and what not (downloaded game files). A new phone with the
  same account gets it all back on install, and the game says so: "Welcome back. Everything's here." On top of that, Settings has **Save a copy** (a file to Drive, mail, anywhere) and **Bring it back**.
- Bringing back **merges**: the best of both, never fewer medals. The last good save is kept beside the current one in case a write is cut short.
- **Reminder.** Off until the player turns it on, in Settings or when offered once after their second daily. One quiet notification a day at a time they choose (19:00), never if today's puzzle is
  done, and it stops by itself after seven days without a visit. No other notifications, ever.

## 39. The first two minutes
1. First launch: no menu, no cards. One tap, the music starts and L01 is there to play.
2. A finger shows one swipe. L01 is won within 20 seconds: the first badge, the first piece of the house. No result card: the next level simply comes.
3. L02 and L03 follow with no menu between them, each showing one thing by doing. Guide cards for rolling and the goal are not shown; they stay in the guide.
4. After L03: the plot with three pieces laid, and "What's your brick called?". Then the menu, for the first time, and only now the news of achievements and skins.
Measure: from opening the app to the first roll under 8 seconds, to the first medal under 40.
