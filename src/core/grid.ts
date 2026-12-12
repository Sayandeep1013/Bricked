// Grid, directions and the brick's states (GAME_PLAN §4.1–4.2).
// Map coordinates: x = column (right on the map), y = row (down on the map).

export type Dir = 'R' | 'L' | 'D' | 'U';
/** A player move: a roll/step in a direction, or T = switch the active cube. */
export type Move = Dir | 'T';
export const DIRS: readonly Dir[] = ['R', 'L', 'D', 'U'];
export const DELTA: Record<Dir, readonly [number, number]> = { R: [1, 0], L: [-1, 0], D: [0, 1], U: [0, -1] };

export type Cell = readonly [number, number];

/** S = standing on (x,y); H = lying on (x,y),(x+1,y); V = lying on (x,y),(x,y+1). */
export interface Brick { k: 'S' | 'H' | 'V'; x: number; y: number }
/** Split mode: two cubes, one active. */
export interface Cubes { k: 'C'; a: Cell; b: Cell; act: 0 | 1 }
export type Body = Brick | Cubes;

export interface State {
  body: Body;
  /** Beam states as a string of '1' (in) / '0' (out), one char per beam in sorted id order. */
  beams: string;
  /** Sandstone (§26): one char per sandstone cell in row-major order, '0' = whole, '1' = crumbled. */
  gone: string;
}

export const isBrick = (b: Body): b is Brick => b.k !== 'C';

export function cellsOf(b: Body): Cell[] {
  switch (b.k) {
    case 'S': return [[b.x, b.y]];
    case 'H': return [[b.x, b.y], [b.x + 1, b.y]];
    case 'V': return [[b.x, b.y], [b.x, b.y + 1]];
    case 'C': return [b.a, b.b];
  }
}

/** The roll table of GAME_PLAN §4.2. */
export function roll(b: Brick, d: Dir): Brick {
  const { x, y } = b;
  switch (b.k) {
    case 'S': return { R: { k: 'H', x: x + 1, y }, L: { k: 'H', x: x - 2, y }, D: { k: 'V', x, y: y + 1 }, U: { k: 'V', x, y: y - 2 } }[d] as Brick;
    case 'H': return { R: { k: 'S', x: x + 2, y }, L: { k: 'S', x: x - 1, y }, D: { k: 'H', x, y: y + 1 }, U: { k: 'H', x, y: y - 1 } }[d] as Brick;
    case 'V': return { R: { k: 'V', x: x + 1, y }, L: { k: 'V', x: x - 1, y }, D: { k: 'S', x, y: y + 2 }, U: { k: 'S', x, y: y - 1 } }[d] as Brick;
  }
}

export function stateKey(s: State): string {
  const b = s.body;
  const key = b.k === 'C' ? `C${b.a[0]},${b.a[1]}|${b.b[0]},${b.b[1]}|${b.act}|${s.beams}` : `${b.k}${b.x},${b.y}|${s.beams}`;
  return s.gone ? `${key}|${s.gone}` : key;
}

export const sameCell = (p: Cell, q: Cell) => p[0] === q[0] && p[1] === q[1];
