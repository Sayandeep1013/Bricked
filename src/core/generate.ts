// Level generator (GAME_PLAN §23): the same seed gives the same level on every device.
// A wandering brick carves a board, special tiles go where its walk stays possible, then small random
// edits climb towards the wanted par. The climb needs hundreds of searches, so it uses its own compact
// search over typed arrays. Nothing is returned on that search's word: the real solver and the level
// checker (quality.ts) both have to agree at the end.
import type { Cell } from './grid';
import { type LegendEntry, type LevelDef, type Link, parseLevel } from './level';
import { LIMITS, checkLevel } from './quality';
import { solve } from './solver';

// ---------------------------------------------------------------------------------------------------
// Randomness. Integer maths only, so every JS engine agrees.

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a, for turning text (a date, a level id) into a seed. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Gives a whole number from 0 to n - 1. */
type PickFn = (n: number) => number;

// ---------------------------------------------------------------------------------------------------
// The compact board: one byte per cell, with a two-cell rim of void so no move needs a bounds check.

const W = 9, H = 7, PAD = 2;
const ROW = W + PAD * 2;
const N = ROW * (H + PAD * 2);
const at = (x: number, y: number) => (y + PAD) * ROW + x + PAD;
const xOf = (c: number) => (c % ROW) - PAD;
const yOf = (c: number) => Math.floor(c / ROW) - PAD;

const VOID = 0, FLOOR = 1, GOAL = 2, GLASS = 3, BEAM = 4, PLATE = 6, SPLIT = 8; // BEAM and PLATE use two codes each
const INSIDE: number[] = [];
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) INSIDE.push(at(x, y));
const IS_INSIDE = new Uint8Array(N);
for (const c of INSIDE) IS_INSIDE[c] = 1;
const STEPS = [1, -1, ROW, -ROW] as const;

/** What a plate does to the two beams, as bit masks. */
interface Plate { firm: boolean; open: number; close: number; flip: number }
interface Board {
  t: Uint8Array;
  start: number;
  goal: number;
  /** Split targets, when `split`. */
  a: number;
  b: number;
  split: boolean;
  glass: boolean;
  plates: Plate[];
}

/** A brick as one number: cell × 3 + pose (0 standing, 1 lying along x, 2 lying along y). d: R L D U. */
function rollTo(body: number, d: number): number {
  const p = Math.floor(body / 3), k = body % 3;
  if (k === 0) return d === 0 ? (p + 1) * 3 + 1 : d === 1 ? (p - 2) * 3 + 1 : d === 2 ? (p + ROW) * 3 + 2 : (p - 2 * ROW) * 3 + 2;
  if (k === 1) return d === 0 ? (p + 2) * 3 : d === 1 ? (p - 1) * 3 : d === 2 ? (p + ROW) * 3 + 1 : (p - ROW) * 3 + 1;
  return d === 0 ? (p + 1) * 3 + 2 : d === 1 ? (p - 1) * 3 + 2 : d === 2 ? (p + 2 * ROW) * 3 : (p - ROW) * 3;
}
const firstCell = (body: number) => Math.floor(body / 3);
const lastCell = (body: number) => { const p = Math.floor(body / 3), k = body % 3; return k === 0 ? p : k === 1 ? p + 1 : p + ROW; };

// ---------------------------------------------------------------------------------------------------
// Compact search.

const CUBES = N * 3 * 4;                  // brick states come first: body × 4 beam settings
const STATES = CUBES + N * N * 2 * 4;     // then both cubes × active cube × beams
const MANY = 9999;
interface Scratch { seen: Int32Array; dist: Int32Array; ways: Int32Array; queue: Int32Array; stamp: number }
let scratch: Scratch | null = null;       // 2.6 MB, so only made when a level is first generated
const touched = new Uint8Array(N);        // cells any reachable position uses (from the latest search)

function search(b: Board): { par: number; ways: number; states: number } {
  scratch ??= { seen: new Int32Array(STATES), dist: new Int32Array(STATES), ways: new Int32Array(STATES), queue: new Int32Array(STATES), stamp: 0 };
  const { seen, dist, ways, queue } = scratch;
  const stamp = ++scratch.stamp;          // a new stamp empties `seen` without clearing it
  const t = b.t;
  touched.fill(0);
  let tail = 0, par = -1, wins = 0;

  const holds = (c: number, beams: number) =>
    t[c] !== VOID && (t[c] !== BEAM || (beams & 1) !== 0) && (t[c] !== BEAM + 1 || (beams & 2) !== 0);
  const fire = (c: number, standing: boolean, beams: number) => {
    const i = t[c] - PLATE;
    if (i !== 0 && i !== 1) return beams;
    const p = b.plates[i];
    return p.firm && !standing ? beams : ((beams | p.open) & ~p.close) ^ p.flip;
  };
  const visit = (s: number, d: number, w: number) => {
    if (seen[s] !== stamp) { seen[s] = stamp; dist[s] = d; ways[s] = w; queue[tail++] = s; }
    else if (dist[s] === d) ways[s] = Math.min(MANY, ways[s] + w);
  };

  visit(b.start * 12, 0, 1);
  touched[b.start] = 1;
  for (let head = 0; head < tail; head++) {
    const s = queue[head], d = dist[s] + 1, w = ways[s], beams = s & 3;
    if (s < CUBES) {
      for (let m = 0; m < 4; m++) {
        const to = rollTo(s >> 2, m), q = firstCell(to), q2 = lastCell(to), standing = to % 3 === 0;
        if (!holds(q, beams) || !holds(q2, beams) || (standing && t[q] === GLASS)) continue;
        let after = fire(q, standing, beams);
        if (!standing) after = fire(q2, false, after);
        if (!holds(q, after) || !holds(q2, after)) continue;
        touched[q] = touched[q2] = 1;
        if (standing && t[q] === GOAL) {
          if (par < 0) par = d;
          if (par === d) wins = Math.min(MANY, wins + w);
        } else if (standing && t[q] === SPLIT) {
          after = fire(Math.max(b.a, b.b), false, fire(Math.min(b.a, b.b), false, after)); // reading order
          touched[b.a] = touched[b.b] = 1;
          visit(CUBES + (b.a * N + b.b) * 8 + after, d, w);
        } else visit(to * 4 + after, d, w);
      }
    } else {
      const c = s - CUBES, act = (c >> 2) & 1, ab = c >> 3;
      const me = act === 0 ? Math.floor(ab / N) : ab % N, other = act === 0 ? ab % N : Math.floor(ab / N);
      visit(CUBES + (c ^ 4), d, w); // switch cubes
      for (const v of STEPS) {
        const q = me + v;
        if (q === other || !holds(q, beams)) continue;
        const after = fire(q, false, beams);
        if (!holds(q, after) || !holds(other, after)) continue;
        touched[q] = 1;
        const gap = Math.abs(q - other), lo = Math.min(q, other);
        if (gap === 1) visit((lo * 3 + 1) * 4 + after, d, w);
        else if (gap === ROW) visit((lo * 3 + 2) * 4 + after, d, w);
        else visit(CUBES + ((act === 0 ? q * N + other : other * N + q) * 2 + act) * 4 + after, d, w);
      }
    }
  }
  return { par, ways: wins, states: tail };
}

// ---------------------------------------------------------------------------------------------------
// Building a board.

type Feature = 'glass' | 'bridge' | 'bridges' | 'split';
/** At least one special tile each, so no daily is bare floor. */
const RECIPES: readonly (readonly Feature[])[] = [
  ['glass'], ['bridge'], ['glass', 'bridge'], ['bridges'], ['split'], ['split', 'glass'], ['split', 'bridge'],
];

const neighbours = (c: number) => STEPS.map((v) => c + v).filter((q) => IS_INSIDE[q]);
const oneOf = (list: readonly number[], pick: PickFn) => list[pick(list.length)];

/** Roll a brick about, laying floor under it. It prefers new ground and stops standing. */
function wander(b: Board, body: number, length: number, pick: PickFn, trail: number[]): number {
  let cur = body, last = -1;
  for (let n = 0; n < length + 12; n++) {
    const options: number[] = [];
    for (let d = 0; d < 4; d++) {
      const to = rollTo(cur, d), q = firstCell(to), q2 = lastCell(to);
      if (!IS_INSIDE[q] || !IS_INSIDE[q2] || d === (last ^ 1)) continue; // last ^ 1 is the way back
      const fresh = Number(b.t[q] === VOID) + Number(b.t[q2] === VOID);
      for (let i = 0; i <= fresh; i++) options.push(d);
    }
    if (!options.length) break;
    last = oneOf(options, pick);
    cur = rollTo(cur, last);
    const q = firstCell(cur), q2 = lastCell(cur);
    if (b.t[q] === VOID) b.t[q] = FLOOR;
    if (b.t[q2] === VOID) b.t[q2] = FLOOR;
    trail.push(cur);
    if (n >= length - 1 && cur % 3 === 0 && q !== b.start) break;
  }
  return cur;
}

function construct(recipe: readonly Feature[], length: number, pick: PickFn): Board | null {
  const b: Board = { t: new Uint8Array(N), start: oneOf(INSIDE, pick), goal: 0, a: 0, b: 0, split: false, glass: false, plates: [] };
  b.t[b.start] = FLOOR;
  const trail: number[] = [];

  if (recipe.includes('split')) {
    const p = wander(b, b.start * 3, 2 + pick(Math.max(2, length >> 2)), pick, trail);
    if (p % 3) return null;
    const splitAt = p / 3;
    // Choose where the halves meet, walk from there to the goal, then walk each half backwards.
    const j = oneOf(INSIDE.filter((c) => b.t[c] === VOID), pick), pose = 1 + pick(2);
    const j2 = pose === 1 ? j + 1 : j + ROW;
    if (!IS_INSIDE[j2] || j2 === splitAt) return null;
    for (const c of [j, j2]) if (b.t[c] === VOID) b.t[c] = FLOOR;
    const g = wander(b, j * 3 + pose, 1 + pick(5), pick, trail);
    if (g % 3) return null;
    b.goal = g / 3;
    [b.a, b.b] = [j, j2].map((from) => {
      let c = from;
      for (let n = 1 + pick(5); n > 0; n--) {
        const near = neighbours(c), fresh = near.filter((q) => b.t[q] === VOID);
        c = oneOf(fresh.length && pick(4) ? fresh : near, pick);
        if (b.t[c] === VOID) b.t[c] = FLOOR;
      }
      return c;
    });
    b.split = true;
    if (new Set([b.start, splitAt, b.goal]).size < 3 || [splitAt, b.goal].some((c) => c === b.a || c === b.b)) return null;
    b.t[splitAt] = SPLIT;
  } else {
    const g = wander(b, b.start * 3, length, pick, trail);
    if (g % 3 || g / 3 === b.start) return null;
    b.goal = g / 3;
  }
  b.t[b.goal] = GOAL;

  const beams = recipe.includes('bridges') ? 2 : recipe.includes('bridge') ? 1 : 0;
  for (let i = 0; i < beams; i++) {
    // The plate goes on ground walked before its beam is first needed, so the walk stays possible.
    const before = new Uint8Array(N);
    before[b.start] = 1;
    for (const body of trail.slice(0, 1 + pick(Math.max(1, trail.length - 3)))) before[firstCell(body)] = before[lastCell(body)] = 1;
    const plain = INSIDE.filter((c) => b.t[c] === FLOOR && c !== b.start && c !== b.a && c !== b.b);
    const early = plain.filter((c) => before[c]), late = plain.filter((c) => !before[c]);
    if (!early.length || !late.length) return null;
    const slot = oneOf(late, pick);
    b.t[oneOf(early, pick)] = PLATE + i;
    b.t[slot] = BEAM + i;
    const more = neighbours(slot).filter((c) => late.includes(c));
    if (more.length && pick(3)) b.t[oneOf(more, pick)] = BEAM + i;
    const flips = beams === 1 && pick(4) === 0;
    const crosses = beams === 2 && pick(2) === 0; // each plate also shuts the other's bridge
    b.plates.push({ firm: pick(2) === 0, open: flips ? 0 : 1 << i, close: crosses ? 2 >> i : 0, flip: flips ? 1 << i : 0 });
  }

  if (recipe.includes('glass')) {
    b.glass = true;
    const isPlain = (c: number) => b.t[c] === FLOOR && c !== b.start;
    const plain = INSIDE.filter(isPlain);
    if (!plain.length) return null;
    let c = oneOf(plain, pick);
    for (let n = 2 + pick(5); n > 0; n--) {
      b.t[c] = GLASS;
      const near = neighbours(c).filter(isPlain);
      if (!near.length) break;
      c = oneOf(near, pick);
    }
  }
  return b;
}

/** One small random edit, or null if this one isn't possible. */
function mutate(b: Board, pick: PickFn): Board | null {
  const m: Board = { ...b, t: b.t.slice() };
  const solid = INSIDE.filter((c) => b.t[c] !== VOID);
  const isTarget = (c: number) => b.split && (c === b.a || c === b.b);
  const kind = pick(b.glass ? 12 : 9);
  const c = oneOf(solid, pick);
  if (kind < 3) {
    const open = neighbours(c).filter((q) => b.t[q] === VOID);
    if (!open.length) return null;
    m.t[oneOf(open, pick)] = FLOOR;
  } else if (kind < 6) {
    if ((b.t[c] !== FLOOR && b.t[c] !== GLASS) || c === b.start || isTarget(c)) return null;
    m.t[c] = VOID;
  } else if (kind < 9) {
    // Swap something special with plain floor.
    const from = oneOf(solid.filter((q) => b.t[q] >= BEAM || b.t[q] === GOAL || q === b.start || isTarget(q)), pick);
    const spots = solid.filter((q) => b.t[q] === FLOOR && q !== b.start && !isTarget(q));
    if (!spots.length) return null;
    const to = oneOf(spots, pick);
    if (from === b.start) m.start = to;
    else if (b.split && from === b.a) m.a = to;
    else if (b.split && from === b.b) m.b = to;
    else {
      m.t[to] = b.t[from];
      m.t[from] = FLOOR;
      if (from === b.goal) m.goal = to;
    }
  } else {
    if (c === b.start || (b.t[c] !== FLOOR && b.t[c] !== GLASS)) return null;
    m.t[c] = b.t[c] === FLOOR ? GLASS : FLOOR;
  }
  return m;
}

// ---------------------------------------------------------------------------------------------------
// Judging a board. 0 = ready for the real checks; lower is better.

const MIN_CELLS = 18, MAX_CELLS = 40, MAX_WAYS = 3;
/** Two loose halves on a big board reach thousands of positions, and the final check visits them all. */
const MAX_STATES = 900;
const HOPELESS = 1e6;

/** Special tiles that could be floor (or a bridge that could always be in) without changing par. */
function idleParts(b: Board, par: number): number {
  const same = (change: (m: Board) => void) => {
    const m: Board = { ...b, t: b.t.slice(), plates: b.plates.map((p) => ({ ...p })) };
    change(m);
    return search(m).par === par;
  };
  const toFloor = (m: Board, tile: number) => { for (const c of INSIDE) if (m.t[c] === tile) m.t[c] = FLOOR; };
  let idle = 0;
  if (b.glass && same((m) => toFloor(m, GLASS))) idle++;
  if (b.split && same((m) => toFloor(m, SPLIT))) idle++;
  for (let i = 0; i < b.plates.length; i++) {
    if (same((m) => toFloor(m, PLATE + i))) idle++;
    if (same((m) => toFloor(m, BEAM + i))) idle++;
  }
  return idle;
}

function score(b: Board, min: number, max: number): number {
  if (b.split) {
    const gap = Math.abs(b.a - b.b);
    if (gap <= 1 || gap === ROW) return HOPELESS; // the halves would start out touching
  }
  const r = search(b);
  if (r.par < 0) return HOPELESS;
  let cells = 0, lost = b.plates.length; // lost: bridges nobody can ever stand on
  for (const c of INSIDE) cells += touched[c];
  for (let i = 0; i < b.plates.length; i++) if (INSIDE.some((c) => touched[c] && b.t[c] === BEAM + i)) lost--;
  const off = r.par < min ? min - r.par : r.par > max ? r.par - max : 0;
  const shape = off * 10 + lost * 4
    + Math.max(0, Math.min(r.ways, 9) - MAX_WAYS) * 2
    + Math.max(0, MIN_CELLS - cells, cells - MAX_CELLS) * 2
    + Math.ceil(Math.max(0, r.states - MAX_STATES) / 200);
  // Idle tiles cost several more searches, so they are only looked at once the length is right.
  return shape + (off ? 12 : idleParts(b, r.par) * 4);
}

// ---------------------------------------------------------------------------------------------------
// From board to level.

interface Shape { map: string[]; legend?: Record<string, LegendEntry>; bridges?: Record<string, boolean> }

function toShape(b: Board): Shape {
  search(b); // fills `touched`: cells nobody can reach are left out
  const used = INSIDE.filter((c) => touched[c]);
  const x0 = Math.min(...used.map(xOf)), x1 = Math.max(...used.map(xOf));
  const y0 = Math.min(...used.map(yOf)), y1 = Math.max(...used.map(yOf));
  const plateChar = b.plates.map((p, i) => (p.firm ? 'xy' : 'op')[i]);
  const glyph = (c: number) => {
    const t = b.t[c];
    if (!touched[c]) return '.';
    if (c === b.start) return 'S';
    if (t >= SPLIT) return '%';
    if (t >= PLATE) return plateChar[t - PLATE];
    return t >= BEAM ? 'AB'[t - BEAM] : '.#Gg'[t];
  };
  const map: string[] = [];
  for (let y = y0; y <= y1; y++) {
    let row = '';
    for (let x = x0; x <= x1; x++) row += glyph(at(x, y));
    map.push(row);
  }
  const legend: Record<string, LegendEntry> = {};
  const bridges: Record<string, boolean> = {};
  b.plates.forEach((p, i) => {
    legend['AB'[i]] = { type: 'bridge', id: 'AB'[i] };
    bridges['AB'[i]] = false;
    const links: Link[] = [];
    for (let j = 0; j < 2; j++) {
      const bit = 1 << j;
      if (p.open & bit) links.push({ bridge: 'AB'[j], mode: 'open' });
      if (p.close & bit) links.push({ bridge: 'AB'[j], mode: 'close' });
      if (p.flip & bit) links.push({ bridge: 'AB'[j], mode: 'toggle' });
    }
    legend[plateChar[i]] = { type: p.firm ? 'firm' : 'soft', links };
  });
  if (b.split) legend['%'] = { type: 'split', to: [[xOf(b.a) - x0, yOf(b.a) - y0], [xOf(b.b) - x0, yOf(b.b) - y0]] };
  return { map, ...(Object.keys(legend).length ? { legend } : {}), ...(b.plates.length ? { bridges } : {}) };
}

/** Let the real solver fill in par, solution and shortest, then put the level through the checker. */
function finish(shape: Shape, id: string, name: string): LevelDef | null {
  const draft: LevelDef = { id, name, ...shape, par: 0, solution: '', shortest: 0 };
  const s = solve(parseLevel(draft));
  if (!s.solvable) return null;
  const def: LevelDef = { ...draft, par: s.par, solution: s.moves, shortest: s.shortest };
  return checkLevel(def).pass ? def : null;
}

// ---------------------------------------------------------------------------------------------------
// Fallback: known good shapes, mirrored, for the rare seed that finds nothing.

const bridgeA: LegendEntry = { type: 'bridge', id: 'A' };
const opensA: Link[] = [{ bridge: 'A', mode: 'open' }];
const TEMPLATES: readonly (Shape & { par: number })[] = [
  { // Heavy Step
    par: 10,
    map: ['S###AAG', '.###...', '.##x...'],
    legend: { A: bridgeA, x: { type: 'firm', links: opensA } },
    bridges: { A: false },
  },
  { // Rejoin
    par: 13,
    map: ['S##%.......', '...........', '....#####..', '......#....', '......#....', '......#....', '......G....'],
    legend: { '%': { type: 'split', to: [[4, 2], [8, 2]] } },
  },
  { // Glasshouse
    par: 15,
    map: ['S###......', '#######AAG', '...ggg#...', '...gx#....'],
    legend: { A: bridgeA, x: { type: 'firm', links: opensA } },
    bridges: { A: false },
  },
  // The long ones came from this generator: no chapter 1 shape of this length fits the checker.
  {
    par: 20,
    map: ['###G....', '.o######', '.#..#.#.', '#######S', '..######', '....##A.', '....##A.'],
    legend: { A: bridgeA, o: { type: 'soft', links: opensA } },
    bridges: { A: false },
  },
  {
    par: 22,
    map: ['#G##A.#.', 'BA..p###', '########', '.#S##x#.', '..#.....'],
    legend: {
      A: bridgeA,
      B: { type: 'bridge', id: 'B' },
      x: { type: 'firm', links: opensA },
      p: { type: 'soft', links: [{ bridge: 'A', mode: 'close' }, { bridge: 'B', mode: 'open' }] },
    },
    bridges: { A: false, B: false },
  },
];
export const TEMPLATE_COUNT = TEMPLATES.length * 4;

/** Template `n`, for 0 ≤ n < TEMPLATE_COUNT: each shape as drawn, mirrored, upside down, and both. */
export function templateLevel(n: number, id: string, name: string): LevelDef | null {
  const { map, legend = {}, bridges } = TEMPLATES[n >> 2];
  const flipX = (n & 1) === 1, flipY = (n & 2) === 2;
  const move = ([x, y]: Cell): [number, number] => [flipX ? map[0].length - 1 - x : x, flipY ? map.length - 1 - y : y];
  const rows = map.map((r) => (flipX ? [...r].reverse().join('') : r));
  const turned = Object.fromEntries(Object.entries(legend).map(([ch, e]): [string, LegendEntry] =>
    [ch, e.type === 'split' ? { type: 'split', to: [move(e.to[0]), move(e.to[1])] } : e]));
  return finish({ map: flipY ? rows.reverse() : rows, legend: turned, ...(bridges ? { bridges } : {}) }, id, name);
}

// ---------------------------------------------------------------------------------------------------

const MOODS = ['Quiet', 'Sleepy', 'Crooked', 'Warm', 'Humble', 'Stubborn', 'Slow', 'Dusty', 'Patient', 'Wobbly', 'Curious', 'Gentle', 'Sunlit', 'Tidy', 'Lazy', 'Polite'];
const PLACES = ['Ledge', 'Landing', 'Courtyard', 'Terrace', 'Corner', 'Crossing', 'Garden', 'Stairwell', 'Pantry', 'Rooftop', 'Alley', 'Doorstep', 'Harbour', 'Attic', 'Kiln', 'Balcony'];

const CLIMB = 90;          // edits per board before starting again
const MAX_SCORED = 2500;   // boards scored per level: counted, not timed, so slow phones get the same level
const MAX_CHECKED = 12;    // full checks per level; each one explores every position

/** A solver-verified level that passes the checker, with par between minPar and maxPar. */
export function generateLevel(seed: number, opts: { minPar: number; maxPar: number }): LevelDef {
  const rng = mulberry32(seed);
  const pick: PickFn = (n) => Math.floor(rng() * n);
  const min = Math.max(LIMITS.par[0], opts.minPar), max = Math.max(min, Math.min(LIMITS.par[1], opts.maxPar));
  const id = `gen-${seed >>> 0}`;
  const name = `${MOODS[pick(MOODS.length)]} ${PLACES[pick(PLACES.length)]}`;

  let recipe = RECIPES[0];
  let scored = 0, checked = 0;
  for (let attempt = 0; scored < MAX_SCORED && checked < MAX_CHECKED; attempt++) {
    // Stay with one recipe for a while: changing it every time would favour the easiest ones.
    if (attempt % 12 === 0) recipe = RECIPES[pick(RECIPES.length)];
    scored++;
    let board = construct(recipe, min + pick(6), pick);
    if (!board) continue;
    let best = score(board, min, max);
    for (let n = 0; n < CLIMB && best > 0 && best < HOPELESS; n++) {
      const next = mutate(board, pick);
      if (!next) continue;
      scored++;
      const s = score(next, min, max);
      if (s <= best) { board = next; best = s; } // equal scores are taken too, to drift off plateaus
    }
    if (best > 0) continue;
    checked++;
    const def = finish(toShape(board), id, name);
    if (def && def.par >= min && def.par <= max) return def;
  }

  // The nearest par wins; several at the same distance are chosen between at random.
  const miss = (n: number) => { const { par } = TEMPLATES[n >> 2]; return Math.max(0, min - par, par - max); };
  const all = Array.from({ length: TEMPLATE_COUNT }, (_, n) => n);
  const nearest = Math.min(...all.map(miss));
  const level = templateLevel(oneOf(all.filter((n) => miss(n) === nearest), pick), id, name);
  if (!level) throw new Error('a generator template fails the level checker'); // tests/v2.test.ts checks them all
  return level;
}
