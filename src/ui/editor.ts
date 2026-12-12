// The level editor (GAME_PLAN §25): paint tiles on the real Board, see at once whether the level can
// be solved, watch the solution, try it, save it.
//
// Frame loop: like the guide, the editor runs its own requestAnimationFrame loop on its own Stage.
// Tweens are global and main.ts ticks them, so the editor must not tick them as well. Pass
// `{ tickTweens: true }` only where nothing else does.
import './editor.css';
import * as THREE from 'three';
import { Game, type GameHandlers } from '../app/game';
import { reducedMotion, updateTweens } from '../anim/motion';
import { type Move, type State, stateKey } from '../core/grid';
import { type BeamMode, type LegendEntry, type Level, type LevelDef, type Link, initialState, parseLevel } from '../core/level';
import { type Finding, LIMITS, checkLevel } from '../core/quality';
import { step } from '../core/step';
import { Board } from '../render/board';
import { backgroundMesh } from '../render/materials';
import { PALETTES, type Palette } from '../render/palette';
import { Stage } from '../render/scene';
import { BRICK_L, BRICK_W, TILE_H, squareFrame } from '../render/shapes';
import { BACK, askConfirm, cancelDialog, dialogOpen, el, icon, themeName } from './myLevels';

// ---------------------------------------------------------------- the board being edited

const GRID_W = 12, GRID_H = 10;
const NAME_MAX = 24;
const UNDO_MAX = 200;
const BRIDGES = ['A', 'B', 'C', 'D'] as const;
/** Bridge letters for levels that came with other ids ('S' and 'G' mean start and goal on the map). */
const BRIDGE_CHARS = 'ABCDEFHIJKLMNOPQRTUVWXYZ';
/** Map characters for plates and split tiles: everything the map format doesn't already use. */
const LEGEND_CHARS = 'abdefhjklmnopqrstuvwxyz0123456789%&@$*+=?!';
/** A share code can list this many different bridges, plates and split tiles (core/codec.ts). */
const LEGEND_MAX = 31;
/** How far below the grid a draft's spare row sits (see toDef): well outside any view. */
const SPARE_GAP = 60;

type Piece =
  | { readonly k: 'floor' | 'start' | 'goal' | 'glass' | 'sand' | 'ice' }
  | { readonly k: 'bridge'; readonly id: string }
  | { readonly k: 'soft' | 'firm'; readonly links: readonly Link[] }
  /** `to`: cell indices of the two landing spots; fewer while they are still being picked. */
  | { readonly k: 'split'; readonly to: readonly number[] };

/** One version of the board. Never changed in place, so undo only has to keep the old ones. */
interface Doc {
  readonly W: number;
  readonly H: number;
  readonly cells: readonly (Piece | null)[];
  /** Bridge letter → starts in. */
  readonly starts: Readonly<Record<string, boolean>>;
}

const put = (d: Doc, i: number, piece: Piece | null): Doc => {
  const cells = d.cells.slice();
  cells[i] = piece;
  return { ...d, cells };
};
const find = (d: Doc, k: Piece['k']) => d.cells.findIndex((c) => c?.k === k);
const blank = (W = GRID_W, H = GRID_H): Doc => ({ W, H, cells: new Array<Piece | null>(W * H).fill(null), starts: {} });
/** Where half a brick may land: tiles that always hold (edge case E8). */
const canLand = (c: Piece | null | undefined) => !!c && ['floor', 'start', 'glass', 'soft', 'firm'].includes(c.k);
/** Pieces that took a decision to place, so a passing brush leaves them alone. */
const isSpecial = (c: Piece | null) => !!c && ['start', 'goal', 'soft', 'firm', 'split'].includes(c.k);
const bridgesOn = (d: Doc) => new Set(d.cells.flatMap((c) => (c?.k === 'bridge' ? [c.id] : [])));

/** A tiny solvable level to start from: easier to grow than an empty grid. */
function starter(): Doc {
  const d = blank();
  const at = 5 * GRID_W + 4;
  const cells = d.cells.slice();
  cells[at] = { k: 'start' };
  cells[at + 1] = cells[at + 2] = { k: 'floor' };
  cells[at + 3] = { k: 'goal' };
  return { ...d, cells };
}

function fromDef(def: LevelDef): Doc {
  const L = parseLevel(def);
  const W = Math.max(GRID_W, L.W), H = Math.max(GRID_H, L.H);
  const ox = Math.floor((W - L.W) / 2), oy = Math.floor((H - L.H) / 2);
  const at = (x: number, y: number) => (y + oy) * W + x + ox;
  // Keep plain letters as they are; otherwise hand out letters in order.
  const known = L.beamIds.every((id) => id.length === 1 && BRIDGE_CHARS.includes(id));
  const letter = (id: string) => (known ? id : BRIDGE_CHARS[L.beamIds.indexOf(id)] ?? 'A');
  const cells = blank(W, H).cells.slice();
  L.tiles.forEach((row, y) => row.forEach((t, x) => {
    if (t.t === 'void') return;
    let c: Piece;
    if (t.t === 'bridge') c = { k: 'bridge', id: letter(t.id) };
    else if (t.t === 'soft' || t.t === 'firm') c = { k: t.t, links: t.links.map((l) => ({ bridge: letter(l.bridge), mode: l.mode })) };
    else if (t.t === 'split') c = { k: 'split', to: t.to.map(([a, b]) => at(a, b)) };
    else c = { k: t.t };
    cells[at(x, y)] = c;
  }));
  cells[at(L.start[0], L.start[1])] = { k: 'start' };
  const starts: Record<string, boolean> = {};
  L.beamIds.forEach((id, i) => { starts[letter(id)] = L.initBeams[i] === '1'; });
  return { W, H, cells, starts };
}

/**
 * The board as a level. `draft` is for drawing only: it keeps the whole grid (so cells and world
 * coordinates match) and adds the pieces an unfinished level still lacks on a row far out of sight,
 * because parseLevel and Board both need a start, a goal and whole links.
 */
function toDef(d: Doc, name: string, draft: boolean): LevelDef {
  let x0 = 0, y0 = 0, x1 = d.W - 1, y1 = d.H - 1;
  if (!draft) {
    x0 = d.W; y0 = d.H; x1 = y1 = -1;
    d.cells.forEach((c, i) => {
      if (!c) return;
      const x = i % d.W, y = Math.floor(i / d.W);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    });
  }
  const spareY = d.H + SPARE_GAP;
  const legend: Record<string, LegendEntry> = {};
  const chars = new Map<string, string>();
  const charFor = (e: LegendEntry) => {
    const key = JSON.stringify(e);
    let ch = chars.get(key);
    if (!ch) {
      ch = LEGEND_CHARS[chars.size] ?? String.fromCharCode(0x100 + chars.size);
      chars.set(key, ch);
      legend[ch] = e;
    }
    return ch;
  };
  const beams = bridgesOn(d);
  const onMap = new Set(beams);
  const charOf = (c: Piece | null): string => {
    if (!c) return '.';
    switch (c.k) {
      case 'floor': return '#';
      case 'start': return 'S';
      case 'goal': return 'G';
      case 'glass': return 'g';
      case 'sand': return 'c';
      case 'ice': return 'i';
      case 'bridge':
        legend[c.id] = { type: 'bridge', id: c.id };
        return c.id;
      case 'soft': case 'firm':
        for (const l of c.links) beams.add(l.bridge);
        return charFor({ type: c.k, links: c.links.map((l) => ({ ...l })) });
      case 'split': {
        const spot = (n: number): [number, number] => {
          const i = c.to[n];
          if (i === undefined || (draft && !canLand(d.cells[i]))) return [4 + 2 * n, spareY];
          return [(i % d.W) - x0, Math.floor(i / d.W) - y0];
        };
        return charFor({ type: 'split', to: [spot(0), spot(1)] });
      }
    }
  };
  const map: string[] = [];
  for (let y = y0; y <= y1; y++) {
    let row = '';
    for (let x = x0; x <= x1; x++) row += charOf(d.cells[y * d.W + x]);
    map.push(row);
  }
  if (draft) {
    const spare = [find(d, 'start') < 0 ? 'S' : '#', '.', find(d, 'goal') < 0 ? 'G' : '#', '.', '#', '.', '#'];
    for (const id of [...beams].sort()) {
      if (onMap.has(id)) continue;
      legend[id] = { type: 'bridge', id };
      spare.push('.', id);
    }
    while (map.length < spareY) map.push('.');
    map.push(spare.join(''));
  }
  const bridges: Record<string, boolean> = {};
  for (const id of [...beams].sort()) bridges[id] = d.starts[id] ?? false;
  const def: LevelDef = { id: 'custom', name, map, par: 0, solution: '', shortest: 0 };
  if (Object.keys(legend).length) def.legend = legend;
  if (beams.size) def.bridges = bridges;
  return def;
}

/** What stops the board from being a level, in the player's words, and where. */
interface Problem { text: string; at: number }

function problemOf(d: Doc): Problem | null {
  const s = find(d, 'start'), g = find(d, 'goal');
  if (s < 0 && g < 0) return { text: 'Needs a start and a goal', at: -1 };
  if (s < 0) return { text: 'Needs a start', at: -1 };
  if (g < 0) return { text: 'Needs a goal', at: -1 };
  const on = bridgesOn(d);
  for (let i = 0; i < d.cells.length; i++) {
    const c = d.cells[i];
    if (c?.k === 'soft' || c?.k === 'firm') {
      const lost = c.links.find((l) => !on.has(l.bridge));
      if (lost) return { text: `A plate needs a Bridge ${lost.bridge} on the board`, at: i };
      if (!c.links.length) return { text: 'A plate has no bridge to move', at: i };
    } else if (c?.k === 'split') {
      if (c.to.length < 2) return { text: 'The split tile needs two landing spots', at: i };
      if (!c.to.every((t) => canLand(d.cells[t]))) return { text: 'A split half has nowhere to land', at: i };
    }
  }
  return null;
}

// ---------------------------------------------------------------- live solver

type Verdict =
  | { k: 'solved'; par: number; moves: string; routes: number; states: number }
  | { k: 'none'; boxedIn: boolean }
  | { k: 'big' };

const MOVES: readonly Move[] = ['R', 'L', 'D', 'U', 'T'];
const ROUTES_MAX = 1_000_000;
/** Stop after this much work even under the state limit: on a slow phone a later verdict is no use. */
const SOLVE_MAX_MS = 5000;
const SOLVE_SLICE_MS = 6;

/**
 * The solver's search (core/solver.ts), cut into slices so a big open board never holds up a frame.
 * It visits every position, not just those before the first win: the game does the same when a level
 * loads, so one that is too big here would be too big to play.
 */
class Search {
  verdict: Verdict | null = null;
  private readonly dist = new Map<string, number>();
  private readonly ways = new Map<string, number>();
  private readonly prev = new Map<string, [string, Move]>();
  private readonly queue: (State | null)[];
  private readonly keys: string[];
  private at = 0;
  private spent = 0;
  private par = -1;
  private routes = 0;
  private winFrom: [string, Move] | null = null;

  constructor(private readonly L: Level) {
    const s = initialState(L), k = stateKey(s);
    this.queue = [s];
    this.keys = [k];
    this.dist.set(k, 0);
    this.ways.set(k, 1);
  }

  /** Works for about `ms`. True once there is a verdict. */
  run(ms: number): boolean {
    const t0 = performance.now();
    while (!this.verdict) {
      if (this.at >= this.queue.length) { this.finish(); break; }
      if (this.queue.length > LIMITS.maxStates) { this.verdict = { k: 'big' }; break; }
      this.expand(this.at++);
      if ((this.at & 15) === 0 && performance.now() - t0 > ms) break;
    }
    this.spent += performance.now() - t0;
    if (!this.verdict && this.spent > SOLVE_MAX_MS) this.verdict = { k: 'big' };
    return this.verdict !== null;
  }

  private expand(i: number) {
    const st = this.queue[i]!, k = this.keys[i];
    this.queue[i] = null; // only the keys are needed from here on
    const d = this.dist.get(k)!, w = this.ways.get(k)!;
    for (const m of MOVES) {
      const r = step(this.L, st, m);
      if (r.outcome === 'win') {
        if (this.par < 0 || d + 1 === this.par) {
          this.par = d + 1;
          this.routes = Math.min(ROUTES_MAX, this.routes + w);
          this.winFrom ??= [k, m];
        }
        continue;
      }
      if (r.outcome !== 'ok') continue;
      const nk = stateKey(r.state);
      const nd = this.dist.get(nk);
      if (nd === undefined) {
        this.dist.set(nk, d + 1);
        this.ways.set(nk, w);
        this.prev.set(nk, [k, m]);
        this.queue.push(r.state);
        this.keys.push(nk);
      } else if (nd === d + 1) this.ways.set(nk, Math.min(ROUTES_MAX, this.ways.get(nk)! + w));
    }
  }

  private finish() {
    if (!this.winFrom) { this.verdict = { k: 'none', boxedIn: this.queue.length === 1 }; return; }
    const moves: Move[] = [this.winFrom[1]];
    for (let p = this.prev.get(this.winFrom[0]); p; p = this.prev.get(p[0])) moves.push(p[1]);
    this.verdict = { k: 'solved', par: this.par, moves: moves.reverse().join(''), routes: this.routes, states: this.queue.length };
  }
}

// ---------------------------------------------------------------- friendly tips (core/quality.ts)

const PART_NAMES: Record<string, string | undefined> = {
  soft: 'a soft plate', firm: 'a firm plate', split: 'the split tile', sand: 'the sandstone', glass: 'the glass', ice: 'the ice',
};

/** The checker is written for level designers; these say the same things to a player. */
function tipFor(f: Finding, par: number): string {
  switch (f.rule) {
    case 'M6': return 'Some tiles can never be touched. They are safe to remove.';
    case 'Q1': return par < LIMITS.par[0]
      ? 'It’s over very quickly. A few more moves would give it room.'
      : 'It’s a long one. Trimming some moves would keep it fresh.';
    case 'Q2': return 'There are many equally short routes. Fewer tiles would make the answer clearer.';
    case 'Q3': {
      // The detail reads "could be plain floor: glass, soft at 3,1, bridge A".
      const names = new Set<string>();
      for (const [, what, id] of f.detail.matchAll(/\b(glass|sand|ice|soft|firm|split|bridge)\b(?: ([A-Z])\b)?/g)) {
        names.add(what === 'bridge' ? `Bridge ${id ?? ''}`.trim() : PART_NAMES[what] ?? what);
      }
      return `Some special tiles could be plain floor${names.size ? `: ${[...names].join(', ')}` : ''}.`;
    }
    case 'Q4': return 'It’s mostly a straight line. A turn or two would liven it up.';
    case 'Q5': return 'There is often only one safe move. A side path would give a real choice.';
    case 'Q6': return 'Rolling at random solves it quite often. A trap or a detour would make it need thought.';
    case 'Q7': return 'It heads straight for the goal. Make the brick step away first, or add a special tile.';
    case 'Q8': return 'Many wrong moves can’t be recovered from. A little more floor would be kinder.';
    case 'Q10': return 'The board is wide, so its tiles will look small on a phone.';
    case 'Q11': return 'A shorter name would be easier to read.';
    default: return `${f.title}.`;
  }
}
/** The check solves the level again without each special tile; past this much work it would stall the screen. */
const TIPS_MAX_WORK = 400_000;

// ---------------------------------------------------------------- tools

type Bridge = (typeof BRIDGES)[number];
type Single = 'start' | 'goal' | 'soft' | 'firm' | 'split';
type Surface = 'floor' | 'glass' | 'sand' | 'ice';
type Tool = 'hand' | 'erase' | Surface | Single | Bridge;
interface ToolInfo { id: Tool; label: string; key: string; blurb: string }

const TOOLS: readonly ToolInfo[] = [
  { id: 'floor', label: 'Floor', key: '1', blurb: 'Plain floor. Tap or drag to lay it.' },
  { id: 'erase', label: 'Erase', key: '2', blurb: 'Tap or drag to clear tiles.' },
  { id: 'start', label: 'Start', key: '3', blurb: 'The brick stands here first. There is only one.' },
  { id: 'goal', label: 'Goal', key: '4', blurb: 'The brick wins by standing here. There is only one.' },
  { id: 'glass', label: 'Glass', key: '5', blurb: 'Holds a lying brick, cracks under a standing one.' },
  { id: 'sand', label: 'Sandstone', key: '6', blurb: 'Crumbles once the brick leaves it.' },
  { id: 'ice', label: 'Ice', key: '7', blurb: 'The brick slides on until it reaches something else.' },
  { id: 'soft', label: 'Soft plate', key: '8', blurb: 'Anything landing on it moves its bridges.' },
  { id: 'firm', label: 'Firm plate', key: '9', blurb: 'Only a standing brick moves its bridges.' },
  { id: 'A', label: 'Bridge A', key: 'A', blurb: 'Bridge A starts' },
  { id: 'B', label: 'Bridge B', key: 'B', blurb: 'Bridge B starts' },
  { id: 'C', label: 'Bridge C', key: 'C', blurb: 'Bridge C starts' },
  { id: 'D', label: 'Bridge D', key: 'D', blurb: 'Bridge D starts' },
  { id: 'split', label: 'Split', key: '0', blurb: 'Splits a standing brick. Place it, then pick two landing spots.' },
  { id: 'hand', label: 'Move view', key: 'H', blurb: 'Drag to move around. Two fingers always do.' },
];
const isBridge = (t: Tool): t is Bridge => (BRIDGES as readonly string[]).includes(t);
/** Tools that place one thing per stroke; the rest paint. */
const isSingle = (t: Tool): t is Single => ['start', 'goal', 'soft', 'firm', 'split'].includes(t);
const brushPiece = (t: 'erase' | Surface | Bridge): Piece | null =>
  (t === 'erase' ? null : isBridge(t) ? { k: 'bridge', id: t } : { k: t });

const pieceName = (c: Piece | null) =>
  (!c ? 'empty' : c.k === 'bridge' ? `Bridge ${c.id}` : (TOOLS.find((t) => t.id === c.k)?.label ?? c.k).toLowerCase());

/** A small isometric tile for the palette, in the theme's colours. */
function swatch(t: Tool, p: Palette): string {
  const tile = (top: string, left: string, right: string, extra = '', a = 1) =>
    `<g opacity="${a}"><path d="M3 22 20 31v6L3 28Z" fill="${left}"/><path d="M37 22 20 31v6l17-9Z" fill="${right}"/>`
    + `<path d="M20 13 37 22 20 31 3 22Z" fill="${top}"/></g>${extra}`;
  const floor = (extra = '') => tile(p.top, p.left, p.right, extra);
  const line = (d: string, color: string, w: number, more = '') =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${more}/>`;
  let s: string;
  switch (t) {
    case 'hand':
      s = line('M20 10v24M8 22h24M16 14l4-4 4 4M16 30l4 4 4-4M12 18l-4 4 4 4M28 18l4 4-4 4', 'currentColor', 1.8);
      break;
    case 'erase':
      s = line('M20 13 37 22 20 31 3 22Z', 'currentColor', 1.4, 'stroke-dasharray="2 3.4"') + line('m15 18 10 8m0-8-10 8', 'currentColor', 1.8);
      break;
    case 'floor': s = floor(); break;
    case 'start':
      s = floor(`<path d="M12 6 20 10.2V26l-8-4.2Z" fill="${p.brickLeft}"/><path d="M28 6 20 10.2V26l8-4.2Z" fill="${p.brickRight}"/>`
        + `<path d="M20 1.8 28 6 20 10.2 12 6Z" fill="${p.brickTop}"/>`);
      break;
    case 'goal':
      s = floor(`<path d="M20 15.6 32 22 20 28.4 8 22Z" fill="${p.holeDeep}" stroke="${p.goalFrame}" stroke-width="1.6"/>`
        + `<path d="M20 21.5 28 25.8 20 28.4 12 25.8Z" fill="${p.glow}" opacity=".55"/>`);
      break;
    case 'glass':
      s = tile(p.glassTop, p.glassLeft, p.glassRight, line('M20 13 37 22 20 31 3 22Z', p.glassEdge, 1.2) + line('m13 22 8-4', p.glassEdge, 1.6), 0.8);
      break;
    case 'sand': s = tile(p.sandTop, p.sandLeft, p.sandRight, line('m12 20 5 2 2 4M25 17l-3 3 4 3', p.sandRight, 1.3)); break;
    case 'ice': s = tile(p.iceTop, p.iceLeft, p.iceRight, line('m12 23 9-5M18 26l10-5.4', p.iceGlint, 1.8)); break;
    case 'soft':
      s = floor(`<ellipse cx="20" cy="22.6" rx="9" ry="4.8" fill="${p.seam}" opacity=".5"/>`
        + `<ellipse cx="20" cy="21.6" rx="8" ry="4.2" fill="${p.softTop}" stroke="${p.softSide}"/>`);
      break;
    case 'firm':
      s = floor(`<path d="M9 20 20 25.8v3L9 23Z" fill="${p.firmLeft}"/><path d="M31 20 20 25.8v3L31 23Z" fill="${p.firmRight}"/>`
        + `<path d="M20 14.2 31 20 20 25.8 9 20Z" fill="${p.firmTop}" stroke="${p.firmRight}" stroke-width=".8"/>`);
      break;
    case 'split':
      s = floor(line('M11.5 26.5 28.5 17.5', p.seam, 1.6, 'stroke-dasharray="2 3"')
        + line('m14.5 17.5-.7 2.7 2.9.4M25.5 26.5l.7-2.7-2.9-.4', p.marker, 1.6));
      break;
    default: // a bridge: its letter is the thing to read
      s = tile(p.beamTop, p.beamLeft, p.beamRight, `<circle cx="20" cy="20" r="8.5" fill="${p.bowlTop}"/>`
        + `<text x="20" y="24" text-anchor="middle" font-size="11.5" font-weight="600" fill="${p.accents[BRIDGES.indexOf(t) % p.accents.length]}">${t}</text>`);
  }
  return `<svg viewBox="0 0 40 40" aria-hidden="true">${s}</svg>`;
}

// ---------------------------------------------------------------- everything drawn on top of the Board

const MAT = new THREE.Matrix4();

/** Cell outlines, the start marker, bridge letters, paint previews and highlights. */
class Overlay {
  readonly group = new THREE.Group();
  private readonly outlines: THREE.InstancedMesh;
  private readonly marks: THREE.InstancedMesh;
  private readonly spots: THREE.InstancedMesh;
  private readonly spotMat: THREE.MeshBasicMaterial;
  private readonly hover: THREE.Mesh;
  private readonly frame: THREE.Mesh;
  private readonly brick = new THREE.Group();
  private readonly letters = new THREE.Group();
  private readonly letterMats = new Map<string, THREE.SpriteMaterial>();
  private readonly disposables: { dispose(): void }[] = [];
  private time = 0;

  constructor(private readonly p: Palette, private readonly W: number, H: number) {
    const n = W * H;
    const flat = (color: string, opacity: number, onTop: boolean) => this.keep(new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, depthTest: !onTop,
    }));
    const many = (g: THREE.BufferGeometry, m: THREE.Material, y: number) => {
      const im = new THREE.InstancedMesh(g, m, n);
      im.count = 0;
      im.position.y = y;
      im.frustumCulled = false; // its bounds change with every edit
      this.disposables.push(im);
      return im;
    };
    const quad = this.keep(new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2));
    // A hair under the tile tops, so neighbouring tiles cover the lines that run behind them.
    this.outlines = many(this.keep(squareFrame(0.94, 0.9)), flat(p.rail, 0.34, false), -0.01);
    this.marks = many(quad, flat('#FFFFFF', 0.8, true), 0.01);
    this.marks.renderOrder = 5;
    this.spotMat = flat(p.nudge, 0.4, true);
    this.spots = many(quad, this.spotMat, 0.012);
    this.spots.renderOrder = 4;
    this.hover = new THREE.Mesh(quad, flat(p.ghost, 0.38, true));
    this.hover.renderOrder = 6;
    this.frame = new THREE.Mesh(this.keep(squareFrame(1, 0.87)), flat(p.marker, 0.95, true));
    this.frame.renderOrder = 7;
    this.hover.visible = this.frame.visible = false;

    // The start: a see-through brick, so it never hides the tiles behind it.
    const side = (c: string) => flat(c, 0.5, false);
    const right = side(p.brickRight), top = side(p.brickTop), left = side(p.brickLeft);
    const body = new THREE.Mesh(this.keep(new THREE.BoxGeometry(BRICK_W, BRICK_L, BRICK_W)), [right, right, top, top, left, left]);
    body.position.y = BRICK_L / 2 + 0.01;
    const foot = new THREE.Mesh(this.keep(squareFrame(BRICK_W, BRICK_W - 0.1)), flat(p.brickLeft, 0.9, false));
    foot.position.y = 0.006;
    this.brick.add(foot, body);
    this.brick.visible = false;

    this.group.add(this.outlines, this.spots, this.marks, this.hover, this.frame, this.brick, this.letters);
  }

  private keep<T extends { dispose(): void }>(x: T): T {
    this.disposables.push(x);
    return x;
  }

  private place(o: THREE.Object3D, i: number, y: number) {
    o.visible = i >= 0;
    if (i >= 0) o.position.set(i % this.W, y, Math.floor(i / this.W));
  }

  private fill(im: THREE.InstancedMesh, cells: readonly number[]) {
    cells.forEach((i, n) => im.setMatrixAt(n, MAT.makeTranslation(i % this.W, 0, Math.floor(i / this.W))));
    im.count = cells.length;
    im.instanceMatrix.needsUpdate = true;
  }

  /** Match a freshly built board; the paint previews have done their job. */
  sync(d: Doc, beamIds: readonly string[]) {
    this.fill(this.outlines, d.cells.flatMap((c, i) => (c ? [] : [i])));
    this.marks.count = 0;
    this.place(this.brick, find(d, 'start'), 0);
    this.letters.clear();
    d.cells.forEach((c, i) => {
      const slot = c?.k === 'bridge';
      const ids = c?.k === 'bridge' ? [c.id] : c?.k === 'soft' || c?.k === 'firm' ? c.links.map((l) => l.bridge) : [];
      ids.forEach((id, n) => {
        const s = new THREE.Sprite(this.letterMat(id, beamIds.indexOf(id)));
        const off = (n - (ids.length - 1) / 2) * 0.34 * Math.SQRT1_2;
        // Plates carry their own glyphs, so their letters float just above.
        s.position.set((i % this.W) + off, slot ? 0.02 : 0.5, Math.floor(i / this.W) - off);
        s.scale.setScalar(slot ? 0.42 : 0.32);
        s.renderOrder = 8;
        this.letters.add(s);
      });
    });
  }

  /** A letter on a small disc, in the accent the Board gives that bridge. */
  private letterMat(id: string, index: number): THREE.SpriteMaterial {
    const color = this.p.accents[Math.max(0, index) % this.p.accents.length];
    const key = id + color;
    let m = this.letterMats.get(key);
    if (!m) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const g = cv.getContext('2d')!;
      g.fillStyle = this.p.bowlTop;
      g.beginPath();
      g.arc(32, 32, 30, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = color;
      g.font = '600 40px Outfit, system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(id, 32, 35);
      const tex = this.keep(new THREE.CanvasTexture(cv));
      tex.colorSpace = THREE.SRGBColorSpace;
      m = this.keep(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true }));
      this.letterMats.set(key, m);
    }
    return m;
  }

  /** Shows a painted cell at once; the real tile follows with the next rebuild. */
  mark(i: number, color: string) {
    const n = this.marks.count;
    if (n >= this.marks.instanceMatrix.count) return;
    this.marks.setMatrixAt(n, MAT.makeTranslation(i % this.W, 0, Math.floor(i / this.W)));
    this.marks.setColorAt(n, new THREE.Color(color));
    this.marks.count = n + 1;
    this.marks.instanceMatrix.needsUpdate = true;
    if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
  }

  setHover(i: number) { this.place(this.hover, i, 0.014); }
  /** The selected cell, or the one with a problem. */
  setFrame(i: number) { this.place(this.frame, i, 0.016); }
  setSpots(cells: readonly number[]) { this.fill(this.spots, cells); }

  update(dt: number) {
    this.time += dt;
    this.spotMat.opacity = reducedMotion() ? 0.4 : 0.34 + 0.14 * Math.sin(this.time * 3);
  }

  dispose() {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }
}

// ---------------------------------------------------------------- the editor

export interface EditorHandlers {
  /** `id` is always set (the editor makes one for a new level): main adds or replaces by id. */
  onSave(l: { id?: string; name: string; def: LevelDef; par: number }): void;
  /** The editor has already hidden itself; `resume()` (or `open(def)`) brings it back. */
  onPlayTest(def: LevelDef): void;
  onClose(): void;
}

type Gesture =
  /** A finger is down but may still become a pinch. */
  | { k: 'wait'; x: number; y: number }
  | { k: 'stroke'; tool: Tool; base: Doc; last: number; cells: number; t0: number; x: number; y: number }
  | { k: 'pan'; x: number; y: number }
  | { k: 'pinch'; d: number; x: number; y: number }
  /** Ignored until every finger is up. */
  | { k: 'dead' };

interface View { z: number; x: number; y: number }
const HOME: View = { z: 1, x: 0, y: 0 };
interface Preview { game: Game; at: number; total: number; stop: () => void; stopped: Promise<void> }

const NOOP: GameHandlers = { onWin() {}, onMoves() {}, onHintAvailable() {}, onStuck() {}, onTip() {} };
/** A rebuild waits for a pause in painting, but never longer than the second number. */
const REBUILD_MS = 60, REBUILD_MAX_MS = 180;
const SOLVE_DELAY_MS = 250;
const TOUCH_SLOP = 7;
/** A second finger this soon after the first means a pinch, not paint: the stroke is taken back. */
const PINCH_GRACE_MS = 300;
const ARROWS: Record<string, readonly [number, number] | undefined> = {
  ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1],
};

const ICON = {
  undo: icon('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: icon('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  clear: icon('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  plus: icon('<path d="M12 6v12M6 12h12"/>'),
  minus: icon('<path d="M6 12h12"/>'),
  fit: icon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
};

let uid = 0;

export class Editor {
  private readonly el: HTMLElement;
  private readonly host: HTMLElement;
  private readonly nameIn: HTMLInputElement;
  private readonly statusEl: HTMLElement;
  private readonly tipsBtn: HTMLButtonElement;
  private readonly tipsEl: HTMLElement;
  private readonly context: HTMLElement;
  private readonly palette: HTMLElement;
  private readonly live: HTMLElement;
  private readonly pop: HTMLElement;
  private readonly btn: Record<'save' | 'undo' | 'redo' | 'clear' | 'watch' | 'test', HTMLButtonElement>;
  private readonly tickTweens: boolean;

  private open_ = false;
  private loaded = false;
  private id: string | undefined;
  private doc: Doc = blank();
  private savedDoc: Doc = this.doc;
  private savedName = '';
  private undoStack: Doc[] = [];
  private redoStack: Doc[] = [];
  private tool: Tool = 'floor';
  private lastLink: Link = { bridge: 'A', mode: 'open' };
  /** The split tile whose landing spots are being picked, or -1. */
  private pick = -1;
  /** The plate whose popover is open, or -1. */
  private popAt = -1;
  /** The keyboard cursor's cell, or -1. */
  private cursor = -1;
  private testDef: LevelDef | null = null;

  private problem: Problem | null = null;
  private verdict: Verdict | null = null;
  private search: Search | null = null;
  private searchAt = 0;
  private noteTimer = 0;
  private tipsTimer = 0;

  private stage: Stage | null = null;
  private board: Board | null = null;
  private bg: THREE.Mesh | null = null;
  private overlay: Overlay | null = null;
  private p: Palette = PALETTES.mustard;
  private preview: Preview | null = null;
  /** When the first edit not yet drawn was made (0 = the board is up to date), and the latest one. */
  private dirtySince = 0;
  private editedAt = 0;
  private raf = 0;
  private last = 0;
  private frameNo = 0;
  private busyUntil = 0;
  private size = '';
  /** The view now, and the one it glides to. */
  private cam: View = { ...HOME };
  private aimAt: View = { ...HOME };

  private readonly touches = new Map<number, { x: number; y: number }>();
  private gesture: Gesture | null = null;

  constructor(root: HTMLElement, private h: EditorHandlers, opts: { tickTweens?: boolean } = {}) {
    this.tickTweens = opts.tickTweens ?? false;
    const n = ++uid;
    this.el = el('section', 'ed hidden');
    this.el.setAttribute('aria-label', 'Level editor');
    this.el.setAttribute('inert', '');
    this.el.innerHTML = `
      <header class="ed-top">
        <button type="button" class="ed-btn" data-a="back" aria-label="Back to My levels">${BACK}</button>
        <input class="ed-name" type="text" maxlength="${NAME_MAX}" placeholder="Name your level" aria-label="Level name" autocomplete="off" spellcheck="false" enterkeyhint="done">
        <button type="button" class="ed-pill ed-primary" data-a="save" title="Save (Ctrl+S)">Save</button>
      </header>
      <div class="ed-view">
        <div class="ed-host" tabindex="0" role="application" aria-label="Level board. Arrow keys move the cursor, Enter uses the chosen tile."></div>
        <div class="ed-status-row">
          <p class="ed-status" role="status"></p>
          <button type="button" class="ed-pill ed-small" data-a="tips" aria-controls="ed-tips-${n}" aria-expanded="false" hidden>Check my level</button>
        </div>
        <div class="ed-tips" id="ed-tips-${n}" role="region" aria-label="Tips for this level" hidden></div>
        <div class="ed-zoom">
          <button type="button" class="ed-btn" data-a="in" aria-label="Zoom in" title="Zoom in (+)">${ICON.plus}</button>
          <button type="button" class="ed-btn" data-a="out" aria-label="Zoom out" title="Zoom out (−)">${ICON.minus}</button>
          <button type="button" class="ed-btn" data-a="fit" aria-label="Fit the board to the screen" title="Fit (F)">${ICON.fit}</button>
        </div>
        <div class="ed-pop" role="dialog" hidden></div>
      </div>
      <div class="ed-dock">
        <div class="ed-context"></div>
        <div class="ed-actions">
          <button type="button" class="ed-btn" data-a="undo" aria-label="Undo" title="Undo (Ctrl+Z)">${ICON.undo}</button>
          <button type="button" class="ed-btn" data-a="redo" aria-label="Redo" title="Redo (Ctrl+Shift+Z)">${ICON.redo}</button>
          <button type="button" class="ed-btn" data-a="clear" aria-label="Clear the board" title="Clear">${ICON.clear}</button>
          <span class="ed-gap"></span>
          <button type="button" class="ed-pill" data-a="watch" title="Watch the solution (P)">Watch</button>
          <button type="button" class="ed-pill" data-a="test" title="Test play (T)">Test play</button>
        </div>
        <div class="ed-tools" role="toolbar" aria-label="Tiles"></div>
      </div>
      <p class="ed-sr" role="status"></p>`;
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector(s) as T;
    const b = (a: string) => q<HTMLButtonElement>(`[data-a="${a}"]`);
    this.host = q('.ed-host');
    this.nameIn = q<HTMLInputElement>('.ed-name');
    this.statusEl = q('.ed-status');
    this.tipsBtn = b('tips');
    this.tipsEl = q('.ed-tips');
    this.context = q('.ed-context');
    this.palette = q('.ed-tools');
    this.live = q('.ed-sr');
    this.pop = q('.ed-pop');
    this.btn = { save: b('save'), undo: b('undo'), redo: b('redo'), clear: b('clear'), watch: b('watch'), test: b('test') };

    this.el.addEventListener('click', this.onClick);
    this.host.addEventListener('pointerdown', this.onDown);
    this.host.addEventListener('pointermove', this.onMove);
    this.host.addEventListener('pointerup', this.onUp);
    this.host.addEventListener('pointercancel', this.onCancel);
    this.host.addEventListener('pointerleave', () => { if (!this.gesture) this.overlay?.setHover(-1); });
    this.host.addEventListener('contextmenu', (e) => e.preventDefault());
    this.host.addEventListener('wheel', this.onWheel, { passive: false });
    this.host.addEventListener('blur', () => { this.cursor = -1; this.overlay?.setHover(-1); });
    root.append(this.el);
  }

  get visible() { return this.open_; }

  // ---------------------------------------------------------------- open and close

  /**
   * Opens a level, or a new one. Called with the very def that was given to onPlayTest, it goes back
   * to the edits as they were (undo history, name and view included), like `resume()`.
   */
  open(def?: LevelDef, id?: string): void {
    if (def && def === this.testDef) { this.resume(); return; }
    this.testDef = null;
    let doc = starter();
    let failed = false;
    if (def) {
      try { doc = fromDef(def); } catch (err) { failed = true; console.warn('editor: level could not be opened', err); }
    }
    this.stopPreview();
    this.closePop();
    this.gesture = null;
    this.loaded = true;
    this.id = id;
    this.doc = this.savedDoc = doc;
    this.undoStack = [];
    this.redoStack = [];
    this.pick = -1;
    this.nameIn.value = this.savedName = (def?.name ?? '').slice(0, NAME_MAX).trim();
    if (!def) this.tool = 'floor';
    this.reveal();
    this.frameContent(false);
    if (failed) this.note('That level couldn’t be opened, so here is a fresh one.', 5000);
    else if (!def) this.note('A tiny level to start from. Make it yours!', 5000);
  }

  /** Back to the level that was being edited before `hide()` (after a test play). */
  resume(): void {
    if (!this.loaded) { this.open(); return; }
    this.testDef = null;
    this.reveal();
  }

  hide(): void {
    if (!this.open_) return;
    cancelDialog();
    this.endStroke(false);
    this.closePop();
    this.closeTips();
    this.open_ = false;
    this.unmount();
    this.clearNote();
    this.searchAt = 0;
    this.search = null;
    window.removeEventListener('keydown', this.onKey, true);
    this.el.classList.add('hidden');
    this.el.setAttribute('inert', '');
  }

  /** The Android back button (or Esc): undoes the innermost thing first, then leaves (asking if needed). */
  back(): boolean {
    if (!this.open_) return false;
    if (cancelDialog()) return true;
    if (this.preview) this.stopPreview();
    else if (this.popAt >= 0) this.closePop();
    else if (!this.tipsEl.hidden) this.closeTips();
    else if (this.pick >= 0) this.setPick(-1);
    else void this.leave();
    return true;
  }

  private get dirty() { return this.doc !== this.savedDoc || this.nameIn.value.trim() !== this.savedName; }

  private async leave() {
    this.endStroke(true);
    if (this.dirty) {
      const ok = await askConfirm(this.el, {
        title: 'Leave without saving?', text: 'Your latest changes will be lost.', ok: 'Leave', cancel: 'Keep editing',
      });
      if (!ok || !this.open_) return;
    }
    this.loaded = false;
    this.hide();
    this.h.onClose();
  }

  private reveal() {
    this.p = PALETTES[themeName()];
    this.el.classList.toggle('rm', reducedMotion());
    this.renderPalette();
    if (!this.open_) {
      this.open_ = true;
      this.el.classList.remove('hidden');
      this.el.removeAttribute('inert');
      window.addEventListener('keydown', this.onKey, true);
    }
    this.mount();
    this.docChanged();
    this.renderContext();
  }

  // ---------------------------------------------------------------- stage

  private dims() {
    return { w: this.host.clientWidth || 320, h: this.host.clientHeight || 320 };
  }

  private mount() {
    this.unmount();
    const canvas = el('canvas', 'ed-canvas');
    canvas.setAttribute('aria-hidden', 'true');
    this.host.replaceChildren(canvas);
    try {
      this.stage = new Stage(canvas, { size: () => this.dims(), hudFraction: 0.96 });
      this.bg = backgroundMesh(this.p);
      this.overlay = new Overlay(this.p, this.doc.W, this.doc.H);
      this.stage.scene.add(this.bg, this.overlay.group);
      this.fitGrid();
      this.rebuild();
    } catch (err) {
      console.warn('editor: no 3D view', err);
      this.unmount();
      this.host.append(el('p', 'ed-nogl', 'This device can’t draw the board right now. Close other apps or tabs and try again.'));
    }
    // The loop also runs the solver, so it is needed even without a picture.
    this.size = '';
    this.last = performance.now();
    this.wake();
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Frees the WebGL context: only one screen may hold a second one at a time. */
  private unmount() {
    this.stopPreview();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.board?.dispose();
    this.board = null;
    this.overlay?.dispose();
    this.overlay = null;
    if (this.bg) {
      this.bg.removeFromParent();
      this.bg.geometry.dispose();
      (this.bg.material as THREE.Material).dispose();
      this.bg = null;
    }
    this.stage?.dispose();
    this.stage = null;
    this.host.replaceChildren();
    this.gesture = null;
    this.touches.clear();
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    this.think(now);
    const stage = this.stage;
    if (!stage) return;
    // Nothing is moving but the goal's glow: half rate saves a phone's battery.
    if (!this.preview && !this.gesture && now > this.busyUntil && (++this.frameNo & 1)) return;
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    if (this.tickTweens) updateTweens(dt);
    const { w, h } = this.dims();
    if (this.size !== `${w}x${h}`) {
      this.size = `${w}x${h}`;
      stage.resize();
      this.placePop();
    }
    let stale: Board | null = null;
    if (this.preview) {
      this.preview.game.update(dt);
      this.aim(HOME);
    } else {
      if (this.dirtySince && (now - this.editedAt > REBUILD_MS || now - this.dirtySince > REBUILD_MAX_MS)) stale = this.rebuild();
      this.glide(dt);
      this.aim(this.cam);
      this.board?.update(dt);
      this.overlay?.update(dt);
    }
    stage.render();
    // Only now: while the old board lives, three keeps its shaders, so a rebuild never recompiles them.
    stale?.dispose();
  };

  /** Draws the current doc with the real Board. Returns the old board, for the caller to dispose after the next render. */
  private rebuild(): Board | null {
    this.dirtySince = 0;
    const { stage, overlay } = this;
    if (!stage || !overlay) return null;
    let next: Board;
    let L: Level;
    try {
      L = parseLevel(toDef(this.doc, '', true));
      next = new Board(L, this.p);
    } catch (err) {
      console.warn('editor: board could not be drawn', err);
      return null;
    }
    // The spare row is far out of sight anyway; not drawing it is cheaper still.
    for (const c of next.group.children) if (c.position.z > this.doc.H) c.visible = false;
    const old = this.board;
    if (old) old.group.visible = false;
    this.board = next;
    stage.scene.add(next.group);
    overlay.sync(this.doc, L.beamIds);
    return old;
  }

  // ---------------------------------------------------------------- camera

  /** Zoom and pan on top of the Stage's own fit: plain screen-space, so picking stays exact. */
  private aim(v: View) {
    if (!this.stage) return;
    const cam = this.stage.camera;
    const { w, h } = this.dims();
    cam.zoom = v.z;
    cam.setViewOffset(w, h, -v.x, -v.y, w, h); // also updates the projection
  }

  private fitGrid() {
    const { W, H } = this.doc;
    const pts: THREE.Vector3[] = [];
    for (const x of [-0.5, W - 0.5]) for (const z of [-0.5, H - 0.5]) for (const y of [-TILE_H, 0.4]) pts.push(new THREE.Vector3(x, y, z));
    this.stage?.fit(pts, 1.04);
    this.aim(this.cam);
  }

  private glide(dt: number) {
    const c = this.cam, g = this.aimAt;
    const k = reducedMotion() ? 1 : 1 - Math.exp(-14 * dt);
    c.z += (g.z - c.z) * k;
    c.x += (g.x - c.x) * k;
    c.y += (g.y - c.y) * k;
  }

  /** CSS px of a point on the tile tops within the canvas, for a given view. */
  private screenOf(x: number, z: number, v: View) {
    this.aim(v);
    const s = this.stage?.screenPoint(new THREE.Vector3(x, 0, z)) ?? new THREE.Vector2();
    this.aim(this.cam);
    return s;
  }

  /** Shows all tiles (with a little room to grow) as large as they fit. */
  private frameContent(animate: boolean) {
    if (!this.stage) return;
    const { W, cells } = this.doc;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    cells.forEach((c, i) => {
      if (!c) return;
      const x = i % W, y = Math.floor(i / W);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    });
    if (x1 < 0) this.aimAt = { ...HOME };
    else {
      let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
      for (const x of [x0 - 1.5, x1 + 1.5]) for (const z of [y0 - 1.5, y1 + 1.5]) {
        const s = this.screenOf(x, z, HOME);
        l = Math.min(l, s.x); r = Math.max(r, s.x);
        t = Math.min(t, s.y); b = Math.max(b, s.y);
      }
      const { w, h } = this.dims();
      // Stop at a comfortable tile size: a three-tile level shouldn't fill the screen.
      const z = Math.max(1, Math.min(w / (r - l), (h * 0.86) / (b - t), 84 / this.tileWidth()));
      this.aimAt = this.clamp({ z, x: -((l + r) / 2 - w / 2) * z, y: -((t + b) / 2 - h / 2) * z });
    }
    if (!animate) this.cam = { ...this.aimAt };
    this.wake();
  }

  /** On-screen width of one tile at zoom 1. */
  private tileWidth() {
    return Math.max(1, this.screenOf(1, 0, HOME).x - this.screenOf(0, 1, HOME).x);
  }

  private clamp(v: View): View {
    const { w, h } = this.dims();
    const z = Math.min(Math.max(v.z, 0.85), Math.max(2, 120 / this.tileWidth()));
    // The middle of the screen always stays over the grid.
    const mx = (w / 2) * z, my = (h / 2) * z;
    return { z, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) };
  }

  /** Zoom by k about a point of the canvas, and shift by (dx, dy). */
  private zoomAt(k: number, px: number, py: number, dx = 0, dy = 0, animate = false) {
    const { w, h } = this.dims();
    const g = this.aimAt;
    const { z } = this.clamp({ ...g, z: g.z * k });
    const r = z / g.z;
    const cx = px - w / 2, cy = py - h / 2;
    this.aimAt = this.clamp({ z, x: cx - (cx - g.x) * r + dx, y: cy - (cy - g.y) * r + dy });
    if (!animate) this.cam = { ...this.aimAt };
    this.placePop();
    this.wake();
  }

  /** The zoom buttons: about the middle of the view. */
  private zoomBy(k: number) {
    const { w, h } = this.dims();
    this.zoomAt(k, w / 2, h / 2, 0, 0, true);
  }

  /** Full frame rate for a moment. */
  private wake(ms = 600) { this.busyUntil = performance.now() + ms; }

  /** The cell under a client position, or -1 outside the grid. */
  private cellAt(clientX: number, clientY: number): number {
    if (!this.stage) return -1;
    const r = this.host.getBoundingClientRect();
    const cam = this.stage.camera;
    const at = new THREE.Vector3(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2, -1).unproject(cam);
    const dir = cam.getWorldDirection(new THREE.Vector3());
    at.addScaledVector(dir, -at.y / dir.y); // down to the tile tops, y = 0
    const x = Math.round(at.x), y = Math.round(at.z);
    return x >= 0 && y >= 0 && x < this.doc.W && y < this.doc.H ? y * this.doc.W + x : -1;
  }

  // ---------------------------------------------------------------- pointers

  private onDown = (e: PointerEvent) => {
    if (this.touches.size >= 2) return;
    this.host.focus({ preventScroll: true });
    try { this.host.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.closeTips();
    if (this.touches.size === 2) {
      const g = this.gesture;
      if (g?.k === 'dead') return;
      if (g?.k === 'stroke') this.endStroke(performance.now() - g.t0 > PINCH_GRACE_MS);
      this.gesture = { k: 'pinch', ...this.spread() };
      return;
    }
    if (this.preview) { this.stopPreview(); this.gesture = { k: 'dead' }; return; }
    if (this.popAt >= 0) { this.closePop(); this.gesture = { k: 'dead' }; return; }
    if (e.button === 1 || (this.tool === 'hand' && e.button !== 2)) {
      e.preventDefault(); // no autoscroll on a middle click
      this.gesture = { k: 'pan', x: e.clientX, y: e.clientY };
    } else if (e.pointerType === 'touch') {
      this.gesture = { k: 'wait', x: e.clientX, y: e.clientY };
    } else this.startStroke(e.clientX, e.clientY, e.button === 2 ? 'erase' : this.tool);
  };

  private onMove = (e: PointerEvent) => {
    const t = this.touches.get(e.pointerId);
    if (!t) {
      if (e.pointerType !== 'touch' && !this.preview) { this.overlay?.setHover(this.cellAt(e.clientX, e.clientY)); this.wake(); }
      return;
    }
    t.x = e.clientX;
    t.y = e.clientY;
    const g = this.gesture;
    if (!g) return;
    switch (g.k) {
      case 'wait':
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < TOUCH_SLOP) return;
        this.startStroke(g.x, g.y, this.tool);
        this.strokeTo(e.clientX, e.clientY);
        break;
      case 'stroke':
        this.strokeTo(e.clientX, e.clientY);
        break;
      case 'pan':
        this.zoomAt(1, 0, 0, e.clientX - g.x, e.clientY - g.y);
        g.x = e.clientX;
        g.y = e.clientY;
        break;
      case 'pinch': {
        if (this.touches.size < 2) return;
        const s = this.spread();
        const r = this.host.getBoundingClientRect();
        this.zoomAt(s.d / g.d, g.x - r.left, g.y - r.top, s.x - g.x, s.y - g.y);
        Object.assign(g, s);
        break;
      }
      case 'dead': break;
    }
  };

  private onUp = (e: PointerEvent) => {
    if (!this.touches.delete(e.pointerId)) return;
    const g = this.gesture;
    if (g?.k === 'wait') { this.startStroke(g.x, g.y, this.tool); this.endStroke(true); } // a tap
    else if (g?.k === 'stroke') this.endStroke(true);
    if (e.pointerType === 'touch') this.overlay?.setHover(-1);
    // One finger of a pinch lifted: the other must not start painting.
    this.gesture = this.touches.size ? { k: 'dead' } : null;
  };

  private onCancel = (e: PointerEvent) => {
    if (!this.touches.delete(e.pointerId)) return;
    this.endStroke(false);
    this.gesture = this.touches.size ? { k: 'dead' } : null;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (this.preview) return;
    const r = this.host.getBoundingClientRect();
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    this.zoomAt(Math.exp(-Math.max(-80, Math.min(80, d)) * (e.ctrlKey ? 0.01 : 0.003)), e.clientX - r.left, e.clientY - r.top);
  };

  /** Distance between two fingers and the point midway. */
  private spread() {
    const [a, b] = [...this.touches.values()];
    return { d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  // ---------------------------------------------------------------- painting

  private startStroke(x: number, y: number, tool: Tool) {
    const i = this.cellAt(x, y);
    if (this.pick >= 0 && tool === 'split') {
      this.gesture = { k: 'dead' };
      if (i >= 0) this.pickSpot(i);
      return;
    }
    this.gesture = { k: 'stroke', tool, base: this.doc, last: i, cells: 0, t0: performance.now(), x, y };
    if (i >= 0) this.paint(i);
  }

  private strokeTo(x: number, y: number) {
    const g = this.gesture;
    if (g?.k !== 'stroke') return;
    // A quick drag skips pixels: walk the line so no cell is missed.
    const n = Math.max(1, Math.ceil(Math.hypot(x - g.x, y - g.y) / 8));
    for (let s = 1; s <= n; s++) {
      const i = this.cellAt(g.x + ((x - g.x) * s) / n, g.y + ((y - g.y) * s) / n);
      if (i >= 0 && i !== g.last) this.paint(i);
    }
    g.x = x;
    g.y = y;
  }

  private paint(i: number) {
    const g = this.gesture;
    if (g?.k !== 'stroke') return;
    g.cells++;
    g.last = i;
    this.overlay?.setHover(i);
    const { tool } = g;
    if (tool === 'hand') return;
    if (isSingle(tool)) {
      // Placed afresh from the start of the stroke, so dragging slides it along instead of smearing.
      this.setDoc(this.placeOne(g.base, tool, i));
      return;
    }
    const was = this.doc.cells[i];
    // Dragging floor out from the start, or past a plate, mustn't wipe it out. Tapping right on it
    // does replace it: see endStroke.
    if (tool !== 'erase' && isSpecial(was)) return;
    const piece = brushPiece(tool);
    if (was?.k === piece?.k && (was?.k !== 'bridge' || was.id === tool)) return;
    this.setDoc(put(this.doc, i, piece));
    this.overlay?.mark(i, this.paintColour(tool));
  }

  private paintColour(t: 'erase' | Surface | Bridge) {
    const { p } = this;
    return t === 'erase' ? p.bgTop : t === 'glass' ? p.glassTop : t === 'sand' ? p.sandTop : t === 'ice' ? p.iceTop : isBridge(t) ? p.beamTop : p.top;
  }

  private placeOne(base: Doc, tool: Single, i: number): Doc {
    const was = base.cells[i];
    switch (tool) {
      case 'start': case 'goal': {
        if (was?.k === tool) return base;
        const old = find(base, tool);
        // There is only ever one: the old one leaves plain floor behind.
        return put(old >= 0 ? put(base, old, { k: 'floor' }) : base, i, { k: tool });
      }
      case 'soft': case 'firm': {
        if (was?.k === tool) return base;
        if (was?.k === 'soft' || was?.k === 'firm') return put(base, i, { k: tool, links: was.links });
        const on = [...bridgesOn(base)].sort();
        const bridge = on.length && !on.includes(this.lastLink.bridge) ? on[0] : this.lastLink.bridge;
        return put(base, i, { k: tool, links: [{ bridge, mode: this.lastLink.mode }] });
      }
      case 'split': return was?.k === 'split' ? base : put(base, i, { k: 'split', to: [] });
    }
  }

  /** The stroke is over: keep it as one undo step (or take it back), then ask what the tile still needs. */
  private endStroke(keep: boolean) {
    const g = this.gesture;
    if (g?.k !== 'stroke') return;
    this.gesture = null;
    if (!keep) { this.setDoc(g.base); return; }
    if (this.doc !== g.base) this.remember(g.base);
    if (!g.cells) return;
    const { tool, last: i } = g;
    const c = this.doc.cells[i];
    if (tool === 'soft' || tool === 'firm') { if (c?.k === tool) this.openPop(i); return; }
    if (tool === 'split') {
      if (c?.k !== 'split') return;
      if (c.to.length >= 2) this.commit(put(this.doc, i, { k: 'split', to: [] })); // tapped again: choose afresh
      this.setPick(i);
      return;
    }
    // A single tap that painted nothing: on its own bridge it flips the start, on a special tile it replaces it.
    if (g.cells > 1 || this.doc !== g.base || isSingle(tool) || tool === 'hand' || tool === 'erase') return;
    if (c?.k === 'bridge') this.toggleStart(c.id);
    else if (isSpecial(c)) this.commit(put(this.doc, i, brushPiece(tool)));
  }

  private toggleStart(id: string, to = !this.doc.starts[id]) {
    if ((this.doc.starts[id] ?? false) === to) return;
    this.commit({ ...this.doc, starts: { ...this.doc.starts, [id]: to } });
    this.clearNote();
    this.renderContext();
    this.say(`Bridge ${id} starts ${to ? 'in' : 'out'}`);
  }

  // ---------------------------------------------------------------- split landing spots

  private setPick(i: number) {
    this.pick = i;
    this.clearNote();
    this.refreshMarks();
    this.renderContext();
  }

  private pickSpot(i: number) {
    const tile = this.doc.cells[this.pick];
    if (tile?.k !== 'split') { this.setPick(-1); return; }
    const c = this.doc.cells[i];
    if (tile.to.includes(i)) { this.note('The halves need two different spots.'); return; }
    if (i === this.pick || (c && !canLand(c))) { this.note('Halves can land on floor, glass or a plate.'); return; }
    // Picking empty space lays floor there: that is what was meant, and it saves a trip to the palette.
    const base = c ? this.doc : put(this.doc, i, { k: 'floor' });
    const to = [...tile.to, i];
    this.commit(put(base, this.pick, { k: 'split', to }));
    this.setPick(to.length < 2 ? this.pick : -1);
    if (to.length >= 2) this.note('Both landing spots are set.');
  }

  // ---------------------------------------------------------------- history

  private setDoc(d: Doc) {
    if (d === this.doc) return;
    this.doc = d;
    this.editedAt = performance.now();
    this.dirtySince ||= this.editedAt;
    this.wake();
    this.docChanged();
  }

  private remember(prev: Doc) {
    this.undoStack.push(prev);
    if (this.undoStack.length > UNDO_MAX) this.undoStack.shift();
    this.redoStack = [];
    this.refreshButtons();
  }

  /** One edit, one undo step. */
  private commit(d: Doc) {
    if (d === this.doc) return;
    const prev = this.doc;
    this.setDoc(d);
    this.remember(prev);
  }

  private travel(from: Doc[], to: Doc[], word: string) {
    this.stopPreview();
    this.endStroke(true);
    const d = from.pop();
    if (!d) return;
    to.push(this.doc);
    this.closePop();
    this.setDoc(d);
    // Stepping back into a half-set split tile picks up where that left off; otherwise stop picking.
    const split = this.pick >= 0 ? this.doc.cells[this.pick] : null;
    this.setPick(split?.k === 'split' && split.to.length < 2 ? this.pick : -1);
    this.refreshButtons();
    this.say(word);
  }

  private undo() { this.travel(this.undoStack, this.redoStack, 'Undone'); }
  private redo() { this.travel(this.redoStack, this.undoStack, 'Redone'); }

  private async clear() {
    this.stopPreview();
    this.endStroke(true);
    if (!this.doc.cells.some(Boolean)) return;
    const ok = await askConfirm(this.el, { title: 'Clear the board?', text: 'Every tile goes. Undo brings them back.', ok: 'Clear', cancel: 'Keep it' });
    if (!ok || !this.open_) return;
    this.closePop();
    this.commit(blank(this.doc.W, this.doc.H));
    this.setPick(-1);
  }

  // ---------------------------------------------------------------- status and solver

  /** Everything that depends on the tiles. The solver itself waits for a pause in editing. */
  private docChanged() {
    this.verdict = null;
    this.search = null;
    this.closeTips();
    this.problem = problemOf(this.doc);
    this.searchAt = this.problem ? 0 : performance.now() + SOLVE_DELAY_MS;
    this.refreshMarks();
    this.renderStatus();
    this.refreshButtons();
  }

  /** Called every frame: starts the solver once editing pauses, and gives it a few ms. */
  private think(now: number) {
    if (this.searchAt && now >= this.searchAt) {
      this.searchAt = 0;
      try {
        const def = toDef(this.doc, '', false);
        if (Object.keys(def.legend ?? {}).length > LEGEND_MAX) this.problem = { text: 'Too many different plates and split tiles', at: -1 };
        else this.search = new Search(parseLevel(def));
      } catch (err) {
        console.warn('editor: level could not be read', err);
        this.problem = { text: 'Something here doesn’t fit together. Try undoing the last change', at: -1 };
      }
      if (this.problem) { this.renderStatus(); this.refreshButtons(); }
    }
    if (!this.search?.run(SOLVE_SLICE_MS)) return;
    this.verdict = this.search.verdict;
    this.search = null;
    this.renderStatus();
    this.refreshButtons();
  }

  private renderStatus() {
    const { problem, verdict: v } = this;
    let text: string, kind: 'wait' | 'todo' | 'bad' | 'ok';
    if (problem) { text = problem.text; kind = 'todo'; }
    else if (!v) { text = 'Checking…'; kind = 'wait'; }
    else if (v.k === 'big') { text = 'Too big to check'; kind = 'todo'; }
    else if (v.k === 'none') { text = v.boxedIn ? 'Start is boxed in' : 'No way through'; kind = 'bad'; }
    else {
      const routes = v.routes === 1 ? '1 route' : v.routes > 99 ? '99+ routes' : `${v.routes} routes`;
      text = `Solvable · par ${v.par} · ${routes}`;
      kind = 'ok';
    }
    this.statusEl.dataset.kind = kind;
    if (this.statusEl.textContent !== text) this.statusEl.textContent = text;
    this.tipsBtn.hidden = v?.k !== 'solved';
  }

  /** Why the level can't be saved, tested or watched yet; '' when it can. */
  private blocker(need: 'solved' | 'valid'): string {
    if (this.problem) return this.problem.text;
    const v = this.verdict;
    if (!v) return 'Still checking. One moment';
    if (v.k === 'big') return 'Too big to check. Try fewer tiles, above all less sandstone';
    if (v.k === 'none' && need === 'solved') return v.boxedIn ? 'The brick can’t move from the start yet' : 'There is no way to the goal yet';
    return '';
  }

  private refreshButtons() {
    const { btn } = this;
    btn.undo.disabled = !this.undoStack.length;
    btn.redo.disabled = !this.redoStack.length;
    btn.clear.disabled = !this.doc.cells.some(Boolean);
    // Not `disabled`: a tap on a greyed-out Save explains what is missing.
    const solved = String(!!this.blocker('solved'));
    btn.save.setAttribute('aria-disabled', solved);
    btn.watch.setAttribute('aria-disabled', solved);
    btn.test.setAttribute('aria-disabled', String(!!this.blocker('valid')));
    btn.watch.textContent = this.preview ? 'Stop' : 'Watch';
    btn.watch.setAttribute('aria-label', this.preview ? 'Stop watching' : 'Watch the solution');
  }

  /** True if something is missing; says so, and draws the eye to the status line. */
  private refuse(need: 'solved' | 'valid'): boolean {
    const why = this.blocker(need);
    if (!why) return false;
    this.note(`${why}.`);
    this.statusEl.classList.remove('nudge');
    void this.statusEl.offsetWidth; // restart the animation
    this.statusEl.classList.add('nudge');
    return true;
  }

  /** The finished level, with what the solver found. */
  private finished(v: Verdict | null, id: string): LevelDef {
    const def = toDef(this.doc, this.nameIn.value.trim() || 'Untitled', false);
    def.id = id;
    if (v?.k === 'solved') Object.assign(def, { par: v.par, solution: v.moves, shortest: v.routes });
    return def;
  }

  private save() {
    this.stopPreview();
    this.endStroke(true);
    const v = this.verdict;
    if (this.refuse('solved') || v?.k !== 'solved') return;
    // The id is made here so that saving twice updates the level instead of adding a copy.
    this.id ??= `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const def = this.finished(v, `custom:${this.id}`);
    this.nameIn.value = def.name;
    this.h.onSave({ id: this.id, name: def.name, def, par: v.par });
    this.savedDoc = this.doc;
    this.savedName = def.name;
    this.note('Saved to My levels.');
  }

  private test() {
    this.stopPreview();
    this.endStroke(true);
    if (this.refuse('valid')) return;
    const def = this.finished(this.verdict, 'custom:test');
    this.testDef = def;
    this.hide();
    this.h.onPlayTest(def);
  }

  // ---------------------------------------------------------------- tips

  private closeTips() {
    clearTimeout(this.tipsTimer);
    if (this.tipsEl.hidden) return;
    const inside = this.tipsEl.contains(document.activeElement);
    this.tipsEl.hidden = true;
    this.tipsBtn.setAttribute('aria-expanded', 'false');
    if (inside && this.open_) (this.tipsBtn.hidden ? this.host : this.tipsBtn).focus({ preventScroll: true });
  }

  /** "Check my level": advice only, and only when asked, because it explores every position again. */
  private toggleTips() {
    if (!this.tipsEl.hidden) { this.closeTips(); return; }
    const v = this.verdict;
    if (v?.k !== 'solved') return;
    this.stopPreview();
    this.closePop();
    this.tipsEl.hidden = false;
    this.tipsBtn.setAttribute('aria-expanded', 'true');
    const tooBig = () => this.fillTips('This one is too big for tips', [], 'It still works: you can save it as it is.');
    // Glass, sandstone and ice are each tried once as a whole; plates, split tiles and bridges one by one.
    const parts = new Set(this.doc.cells.flatMap((c, i) =>
      (!c || ['floor', 'start', 'goal'].includes(c.k) ? [] : c.k === 'bridge' ? [c.id] : isSpecial(c) ? [`${i}`] : [c.k])));
    if (v.states * (parts.size + 5) > TIPS_MAX_WORK) { tooBig(); return; }
    this.fillTips('Looking it over…', [], '');
    // Let that line appear first: the check itself runs in one go.
    const { doc } = this;
    this.tipsTimer = window.setTimeout(() => {
      if (!this.open_ || this.doc !== doc || this.tipsEl.hidden) return;
      try {
        const report = checkLevel(this.finished(v, 'custom'));
        if (!report.metrics) { tooBig(); return; }
        // M6 is a must for the game's own levels, but for a player's level it is advice like the rest.
        const tips = report.findings.filter((f) => !f.pass && (f.level === 'should' || f.rule === 'M6')).map((f) => tipFor(f, v.par));
        if (tips.length) this.fillTips(tips.length === 1 ? 'One idea' : `${tips.length} ideas`, tips, 'Just ideas. You can save it as it is.');
        else this.fillTips('Looks great', [], 'Nothing to suggest. Send it to a friend!');
      } catch (err) {
        console.warn('editor: check failed', err);
        this.fillTips('Couldn’t check this one', [], 'You can still save it as it is.');
      }
    }, 60);
  }

  private fillTips(title: string, tips: string[], foot: string) {
    const close = el('button', 'ed-pill ed-small', 'Close');
    close.type = 'button';
    close.dataset.a = 'tips';
    const list = el('ul');
    list.append(...tips.map((t) => el('li', '', t)));
    this.tipsEl.replaceChildren(el('h3', '', title), ...(tips.length ? [list] : []), ...(foot ? [el('p', '', foot)] : []), close);
    this.say([title, ...tips, foot].join(' '));
  }

  // ---------------------------------------------------------------- watching the solution

  private watch() {
    if (this.preview) { this.stopPreview(); return; }
    this.endStroke(true);
    const { stage, verdict: v } = this;
    if (this.refuse('solved') || v?.k !== 'solved') return;
    if (!stage) { this.note('There is no picture to show it on right now.'); return; }
    this.closePop();
    this.closeTips();
    this.setPick(-1);
    let game: Game;
    try {
      // The Game brings its own board, brick and background, and frames them itself.
      game = new Game(stage, this.finished(v, 'custom:preview'), NOOP, { classic: false, firstLevel: false, demo: true, theme: themeName() });
    } catch (err) {
      console.warn('editor: preview failed', err);
      this.note('The preview couldn’t start. Try again in a moment.');
      return;
    }
    let stop = () => {};
    const stopped = new Promise<void>((res) => { stop = () => res(); });
    const pv: Preview = { game, at: 0, total: v.moves.length, stop, stopped };
    this.preview = pv;
    this.showScene(false);
    this.el.classList.add('watching');
    this.refreshButtons();
    this.renderContext();
    void this.play(pv, v.moves);
  }

  private async play(pv: Preview, moves: string) {
    const alive = () => this.preview === pv;
    const slow = reducedMotion() ? 2 : 1;
    const wait = (ms: number) => Promise.race([new Promise<void>((res) => { window.setTimeout(res, ms * slow); }), pv.stopped]);
    await wait(500);
    for (const m of moves) {
      if (!alive()) return;
      pv.game.move(m as Move);
      pv.at++;
      this.renderContext();
      await Promise.race([pv.game.idle(), pv.stopped]);
      if (!alive()) return;
      await wait(140);
    }
    await wait(900);
    if (alive()) this.stopPreview();
  }

  private stopPreview() {
    const pv = this.preview;
    if (!pv) return;
    this.preview = null;
    pv.stop();
    pv.game.dispose();
    this.el.classList.remove('watching');
    this.showScene(true);
    this.fitGrid(); // the Game had framed its own board
    this.refreshButtons();
    this.renderContext();
  }

  private showScene(on: boolean) {
    for (const o of [this.bg, this.overlay?.group, this.board?.group]) if (o) o.visible = on;
    this.wake();
  }

  // ---------------------------------------------------------------- plate popover

  private openPop(i: number) {
    this.popAt = i;
    this.pop.hidden = false;
    this.renderPop();
    this.placePop();
    this.refreshMarks();
    this.pop.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }

  private closePop() {
    if (this.popAt < 0) return;
    const inside = this.pop.contains(document.activeElement);
    this.popAt = -1;
    this.pop.hidden = true;
    this.refreshMarks();
    if (inside && this.open_) this.host.focus({ preventScroll: true });
  }

  private renderPop() {
    const c = this.doc.cells[this.popAt];
    if (c?.k !== 'soft' && c?.k !== 'firm') { this.closePop(); return; }
    const title = c.k === 'soft' ? 'Soft plate' : 'Firm plate';
    this.pop.setAttribute('aria-label', `${title}: which bridges it moves`);
    const on = bridgesOn(this.doc);
    // Bridges on the board, the ones this plate uses, and one fresh letter: no more rows than needed.
    const show = new Set([...on, ...c.links.map((l) => l.bridge)]);
    const fresh = BRIDGES.find((b) => !show.has(b));
    if (fresh) show.add(fresh);
    const rows = [...show].sort().map((id) => {
      const row = el('div', 'ed-link');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', `Bridge ${id}`);
      const cur = c.links.find((l) => l.bridge === id)?.mode ?? null;
      row.append(el('b', on.has(id) ? '' : 'off', id));
      for (const [mode, label] of [[null, 'Off'], ['open', 'Open'], ['close', 'Close'], ['toggle', 'Toggle']] as const) {
        const b = el('button', '', label);
        b.type = 'button';
        b.dataset.bridge = id;
        b.dataset.mode = mode ?? '';
        b.setAttribute('aria-pressed', String(cur === mode));
        row.append(b);
      }
      return row;
    });
    const missing = c.links.filter((l) => !on.has(l.bridge)).map((l) => l.bridge);
    const head = el('div', 'ed-pop-head');
    const done = el('button', 'ed-pill ed-small ed-primary', 'Done');
    done.type = 'button';
    done.dataset.a = 'pop-done';
    head.append(el('h3', '', title), done);
    const hint = missing.length
      ? `Bridge ${missing.join(' and ')} isn’t on the board yet. Pick it below to lay it.`
      : 'Open slides a bridge in, Close takes it away, Toggle swaps it.';
    this.pop.replaceChildren(head, ...rows, el('p', '', hint));
  }

  private setLink(bridge: string, mode: BeamMode | null) {
    const i = this.popAt, c = this.doc.cells[i];
    if (c?.k !== 'soft' && c?.k !== 'firm') return;
    const had = c.links.findIndex((l) => l.bridge === bridge);
    if ((c.links[had]?.mode ?? null) === mode) return;
    // Links fire in order, so a changed one keeps its place.
    const rest = c.links.filter((l) => l.bridge !== bridge);
    const links = mode === null ? rest
      : had < 0 ? [...rest, { bridge, mode }]
        : [...rest.slice(0, had), { bridge, mode }, ...rest.slice(had)];
    if (mode) this.lastLink = { bridge, mode };
    this.commit(put(this.doc, i, { k: c.k, links }));
    this.renderPop();
    this.placePop();
    this.pop.querySelector<HTMLElement>(`[data-bridge="${bridge}"][data-mode="${mode ?? ''}"]`)?.focus({ preventScroll: true });
  }

  /** Beside its tile, always fully inside the view, and off the tile itself when there is room. */
  private placePop() {
    if (this.popAt < 0 || !this.stage) return;
    const s = this.screenOf(this.popAt % this.doc.W, Math.floor(this.popAt / this.doc.W), this.aimAt);
    const { w, h } = this.dims();
    const pw = this.pop.offsetWidth, ph = this.pop.offsetHeight;
    const gap = (this.tileWidth() * this.aimAt.z) / 2;
    const above = s.y - gap - ph, below = s.y + gap;
    const top = above >= 8 ? above : below + ph <= h - 8 ? below : s.y > h / 2 ? 8 : h - ph - 8;
    this.pop.style.left = `${Math.round(Math.max(8, Math.min(w - pw - 8, s.x - pw / 2)))}px`;
    this.pop.style.top = `${Math.round(Math.max(8, top))}px`;
  }

  // ---------------------------------------------------------------- palette and context line

  private renderPalette() {
    this.palette.replaceChildren(...TOOLS.map((t) => {
      const b = el('button', 'ed-tool');
      b.type = 'button';
      b.dataset.tool = t.id;
      b.title = `${t.label} (${t.key})`;
      b.setAttribute('aria-label', t.label);
      b.setAttribute('aria-pressed', String(t.id === this.tool));
      b.innerHTML = swatch(t.id, this.p);
      b.append(el('span', '', t.label));
      return b;
    }));
  }

  private setTool(t: Tool) {
    this.stopPreview();
    this.endStroke(true);
    this.closePop();
    this.tool = t;
    for (const b of this.palette.querySelectorAll<HTMLElement>('[data-tool]')) {
      const on = b.dataset.tool === t;
      b.setAttribute('aria-pressed', String(on));
      if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
    this.setPick(t === 'split' ? this.pick : -1);
  }

  /** The line above the tools: what to do next, or what the chosen tile does. */
  private renderContext() {
    const line = (text: string, ...more: HTMLElement[]) => this.context.replaceChildren(el('p', '', text), ...more);
    const pv = this.preview;
    if (pv) { line(`Move ${Math.max(1, pv.at)} of ${pv.total}`); return; }
    if (this.noteTimer) return; // it comes back here when the note is over
    const split = this.pick >= 0 ? this.doc.cells[this.pick] : null;
    if (split?.k === 'split') {
      const later = el('button', 'ed-pill ed-small', 'Later');
      later.type = 'button';
      later.dataset.a = 'pick-stop';
      line(`Tap where the ${split.to.length ? 'second' : 'first'} half lands`, later);
      return;
    }
    const t = TOOLS.find((x) => x.id === this.tool)!;
    if (!isBridge(t.id)) { line(t.blurb); return; }
    const inNow = this.doc.starts[t.id] ?? false;
    const seg = el('div', 'ed-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', t.blurb);
    for (const [v, label] of [['1', 'In'], ['0', 'Out']] as const) {
      const b = el('button', '', label);
      b.type = 'button';
      b.dataset.start = v;
      b.setAttribute('aria-pressed', String((v === '1') === inNow));
      seg.append(b);
    }
    line(t.blurb, seg);
  }

  /** A short message in the context line. */
  private note(text: string, ms = 3200) {
    this.clearNote();
    this.noteTimer = window.setTimeout(() => { this.noteTimer = 0; this.renderContext(); }, ms);
    if (!this.preview) this.context.replaceChildren(el('p', 'ed-note', text));
    this.say(text);
  }

  private clearNote() {
    clearTimeout(this.noteTimer);
    this.noteTimer = 0;
  }

  private say(text: string) { this.live.textContent = text; }

  /** The framed cell (selected, being split, or in trouble) and the glowing landing spots. */
  private refreshMarks() {
    const o = this.overlay;
    if (!o) return;
    o.setFrame(this.popAt >= 0 ? this.popAt : this.pick >= 0 ? this.pick : this.problem?.at ?? -1);
    const split = this.pick >= 0 ? this.doc.cells[this.pick] : null;
    o.setSpots(split?.k === 'split' ? this.doc.cells.flatMap((c, i) => (canLand(c) && !split.to.includes(i) ? [i] : [])) : []);
    this.wake();
  }

  // ---------------------------------------------------------------- buttons and keys

  private onClick = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button');
    if (!b) return;
    const { a, tool, start, bridge, mode } = b.dataset;
    if (tool) { this.setTool(tool as Tool); return; }
    if (start !== undefined) {
      if (isBridge(this.tool)) this.toggleStart(this.tool, start === '1');
      this.context.querySelector<HTMLElement>(`[data-start="${start}"]`)?.focus({ preventScroll: true });
      return;
    }
    if (bridge) { this.setLink(bridge, mode ? (mode as BeamMode) : null); return; }
    switch (a) {
      case 'back': void this.leave(); break;
      case 'save': this.save(); break;
      case 'tips': this.toggleTips(); break;
      case 'undo': this.undo(); break;
      case 'redo': this.redo(); break;
      case 'clear': void this.clear(); break;
      case 'watch': this.watch(); break;
      case 'test': this.test(); break;
      case 'in': this.zoomBy(1.35); break;
      case 'out': this.zoomBy(1 / 1.35); break;
      case 'fit': this.closePop(); this.frameContent(true); break;
      case 'pop-done': this.closePop(); break;
      case 'pick-stop': this.setPick(-1); break;
    }
  };

  /** Capture phase on window: while the editor is open, no key reaches the game behind it. */
  private onKey = (e: KeyboardEvent) => {
    if (!this.open_ || dialogOpen()) return; // a question handles its own keys
    e.stopPropagation();
    const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
    if (e.ctrlKey || e.metaKey) {
      if (k === 'S') { e.preventDefault(); this.save(); return; }
      if (e.target === this.nameIn) return; // the name field has its own undo
      if (k === 'Z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); }
      else if (k === 'Y') { e.preventDefault(); this.redo(); }
      return;
    }
    if (e.target === this.nameIn) {
      if (k === 'Enter' || k === 'Escape') { e.preventDefault(); this.host.focus({ preventScroll: true }); }
      return;
    }
    if (k === 'Escape') { e.preventDefault(); this.back(); return; }
    if (e.altKey || k === 'Tab') return;
    if (e.target === this.host && this.cursorKey(k)) { e.preventDefault(); return; }
    const tool = TOOLS.find((t) => t.key === k);
    if (tool) { e.preventDefault(); this.setTool(tool.id); return; }
    switch (k) {
      case 'P': this.watch(); break;
      case 'T': this.test(); break;
      case 'F': this.closePop(); this.frameContent(true); break;
      case 'Z': if (e.shiftKey) this.redo(); else this.undo(); break;
      case '+': case '=': this.zoomBy(1.2); break;
      case '-': this.zoomBy(1 / 1.2); break;
      default: return;
    }
    e.preventDefault();
  };

  /** Painting without a pointer: arrows move a cursor along the same diagonals the brick rolls. */
  private cursorKey(k: string): boolean {
    const { W, H } = this.doc;
    const move = ARROWS[k];
    if (!move && k !== 'Enter' && k !== ' ') return false;
    if (this.preview || this.gesture) return true;
    if (this.cursor < 0) {
      const s = find(this.doc, 'start');
      this.cursor = s >= 0 ? s : Math.floor(H / 2) * W + Math.floor(W / 2);
    } else if (move) {
      const x = Math.min(W - 1, Math.max(0, (this.cursor % W) + move[0]));
      const y = Math.min(H - 1, Math.max(0, Math.floor(this.cursor / W) + move[1]));
      this.cursor = y * W + x;
    } else if (this.pick >= 0 && this.tool === 'split') this.pickSpot(this.cursor);
    else {
      this.gesture = { k: 'stroke', tool: this.tool, base: this.doc, last: this.cursor, cells: 0, t0: 0, x: 0, y: 0 };
      this.paint(this.cursor);
      this.endStroke(true);
    }
    // Opening a plate's popover moves focus away, and the cursor with it.
    const i = this.cursor;
    if (i < 0) return true;
    this.overlay?.setHover(i);
    this.wake();
    this.say(`Column ${(i % W) + 1}, row ${Math.floor(i / W) + 1}: ${pieceName(this.doc.cells[i])}`);
    return true;
  }
}
