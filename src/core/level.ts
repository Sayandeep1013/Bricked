// Level schema, parsing and validation (GAME_PLAN §11.4, edge case E8).
import type { Cell, State } from './grid';

export type BeamMode = 'open' | 'close' | 'toggle';
export interface Link { bridge: string; mode: BeamMode }

export type LegendEntry =
  | { type: 'bridge'; id: string }
  | { type: 'soft' | 'firm'; links: Link[] }
  | { type: 'split'; to: [[number, number], [number, number]] };

export interface LevelDef {
  id: string;
  name: string;
  caption?: string;
  /** Rows of the map. `.` empty · `#` floor · `S` start · `G` goal · `g` glass ·
   *  `c` crumbling sandstone · `i` ice · others via `legend`. */
  map: string[];
  legend?: Record<string, LegendEntry>;
  /** Start state of each beam: true = in. */
  bridges?: Record<string, boolean>;
  par: number;
  /** The intended solution (R L D U T). Must win at exactly `par`. */
  solution: string;
  /** How many different move sequences reach par (from the solver; tests check it). */
  shortest: number;
  /** Wrong attempts and what they show: description → moves (tests check each one fails as described). */
  decoys?: Record<string, string>;
}

export type Tile =
  | { t: 'void' }
  | { t: 'floor' }
  | { t: 'goal' }
  | { t: 'glass' }
  /** Crumbling sandstone; `i` is its index into `State.gone`. */
  | { t: 'sand'; i: number }
  | { t: 'ice' }
  | { t: 'bridge'; id: string; i: number }
  | { t: 'soft' | 'firm'; links: Link[] }
  | { t: 'split'; to: [Cell, Cell] };

export interface Level {
  def: LevelDef;
  W: number;
  H: number;
  tiles: Tile[][];
  start: Cell;
  goal: Cell;
  beamIds: string[];
  beamCells: Record<string, Cell[]>;
  initBeams: string;
  /** Every sandstone cell, row-major: the order of `State.gone`. */
  sandCells: Cell[];
}

const VOID: Tile = { t: 'void' };

export function tileAt(L: Level, x: number, y: number): Tile {
  return y >= 0 && y < L.H && x >= 0 && x < L.W ? L.tiles[y][x] : VOID;
}

export function parseLevel(def: LevelDef): Level {
  const H = def.map.length;
  const W = Math.max(...def.map.map((r) => r.length));
  const beamIds = Object.keys(def.bridges ?? {}).sort();
  const beamCells: Record<string, Cell[]> = {};
  const sandCells: Cell[] = [];
  const tiles: Tile[][] = [];
  let start: Cell | null = null, goal: Cell | null = null;
  const fail = (msg: string): never => { throw new Error(`${def.id}: ${msg}`); };

  for (let y = 0; y < H; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < W; x++) {
      const ch = def.map[y][x] ?? '.';
      const leg = def.legend?.[ch];
      let tile: Tile;
      if (ch === '.' || ch === ' ') tile = VOID;
      else if (ch === '#') tile = { t: 'floor' };
      else if (ch === 'S') { tile = { t: 'floor' }; if (start) fail('two starts'); start = [x, y]; }
      else if (ch === 'G') { tile = { t: 'goal' }; if (goal) fail('two goals'); goal = [x, y]; }
      else if (ch === 'g') tile = { t: 'glass' };
      else if (ch === 'c') { tile = { t: 'sand', i: sandCells.length }; sandCells.push([x, y]); }
      else if (ch === 'i') tile = { t: 'ice' };
      else if (leg?.type === 'bridge') {
        const i = beamIds.indexOf(leg.id);
        if (i < 0) fail(`beam ${leg.id} has no start state in "bridges"`);
        tile = { t: 'bridge', id: leg.id, i };
        (beamCells[leg.id] ??= []).push([x, y]);
      } else if (leg?.type === 'soft' || leg?.type === 'firm') {
        for (const l of leg.links) if (!beamIds.includes(l.bridge)) fail(`plate '${ch}' links unknown beam ${l.bridge}`);
        tile = { t: leg.type, links: leg.links };
      } else if (leg?.type === 'split') tile = { t: 'split', to: [leg.to[0], leg.to[1]] };
      else return fail(`unknown map character '${ch}' at ${x},${y}`);
      row.push(tile);
    }
    tiles.push(row);
  }
  if (!start) fail('no start (S)');
  if (!goal) fail('no goal (G)');
  for (const id of beamIds) if (!beamCells[id]) fail(`beam ${id} has no cells on the map`);
  const L: Level = {
    def, W, H, tiles, start: start!, goal: goal!, beamIds, beamCells, sandCells,
    initBeams: beamIds.map((id) => (def.bridges![id] ? '1' : '0')).join(''),
  };
  // E8: split targets must always hold (floor, glass or a plate), and differ. Not sandstone, which may
  // be gone by a second split, and not ice, where a half set down has no direction to slide in (§26).
  for (const row of tiles) for (const t of row) {
    if (t.t !== 'split') continue;
    for (const [x, y] of t.to) {
      const k = tileAt(L, x, y).t;
      if (!['floor', 'glass', 'soft', 'firm'].includes(k)) fail(`split target ${x},${y} is ${k}; it must be floor, glass or a plate`);
    }
    if (t.to[0][0] === t.to[1][0] && t.to[0][1] === t.to[1][1]) fail('split targets are the same tile');
  }
  return L;
}

export function initialState(L: Level): State {
  return { body: { k: 'S', x: L.start[0], y: L.start[1] }, beams: L.initBeams, gone: '0'.repeat(L.sandCells.length) };
}
