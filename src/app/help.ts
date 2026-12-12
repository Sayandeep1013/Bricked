// Pure helpers behind the hint tiers and the footprint trail (GAME_PLAN §21, §24). No rendering here.
import { type Brick, type Cell, type Move, type State, cellsOf, sameCell } from '../core/grid';
import { type Level, tileAt } from '../core/level';
import { solve } from '../core/solver';
import { type GameEvent, step } from '../core/step';

/** What a press of the hint button did. */
export type HintTier = 1 | 2 | 3 | 'undo';

/** The cells under a brick, or under a cube (slide events carry either). */
export const cellsUnder = (p: Brick | Cell): Cell[] => ('k' in p ? cellsOf(p) : [p]);

/** A shortest move string from `s` to the win, or null when the goal can't be reached any more. */
export function shortestRoute(L: Level, s: State): string | null {
  const r = solve(L, s);
  return r.solvable ? r.moves : null;
}

/** Is there a tile to light up here right now? Not a void, an open slot or crumbled sandstone. */
function isThere(L: Level, s: State, [x, y]: Cell): boolean {
  const t = tileAt(L, x, y);
  if (t.t === 'void') return false;
  if (t.t === 'bridge') return s.beams[t.i] === '1';
  if (t.t === 'sand') return s.gone[t.i] !== '1';
  return true;
}

/** Where the piece comes to rest after a move (for a switch: the cube that becomes active). */
function restingCell(s: State, m: Move, events: readonly GameEvent[]): Cell | null {
  if (m === 'T') return s.body.k === 'C' ? (s.body.act === 0 ? s.body.b : s.body.a) : null;
  let at: Cell | null = null;
  for (const e of events) if (e.t === 'roll' || e.t === 'step' || e.t === 'slide') at = cellsUnder(e.to)[0];
  return at;
}

/** The first tile on the route that does something: ice, glass, a plate, the split tile or the goal. */
function nextInteractive(L: Level, s: State, route: string): Cell | null {
  let st = s;
  for (const m of route) {
    const r = step(L, st, m as Move);
    for (const e of r.events) {
      if (e.t === 'plate') return e.at;
      if (e.t === 'split') return [e.from.x, e.from.y];
      if (e.t === 'win') return L.goal;
      if (e.t === 'slide') return cellsUnder(e.from)[0];
      if (e.t === 'roll' || e.t === 'step') {
        const glass = cellsUnder(e.to).find(([x, y]) => tileAt(L, x, y).t === 'glass');
        if (glass) return glass;
      }
    }
    if (r.outcome !== 'ok') return null;
    st = r.state;
  }
  return null;
}

/** Tier 1: the 3×3 region around the next landing, plus the next interactive tile on the route. */
export function nudgeCells(L: Level, s: State, route: string): Cell[] {
  const m = route[0] as Move | undefined;
  if (!m) return [];
  const out: Cell[] = [];
  const at = restingCell(s, m, step(L, s, m).events);
  if (at) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const c: Cell = [at[0] + dx, at[1] + dy];
      if (isThere(L, s, c)) out.push(c);
    }
  }
  const next = nextInteractive(L, s, route);
  if (next && !out.some((c) => sameCell(c, next))) out.push(next);
  return out;
}

export interface Print { cells: Cell[]; standing: boolean }

/** The footprints event `i` of a move leaves (a slide only marks where it stops). `now` is the board
 *  they show on: a tile that has since gone keeps no mark, and neither does the goal, which is a hole. */
export function printsOf(L: Level, now: State, events: readonly GameEvent[], i: number): Print[] {
  const e = events[i];
  let prints: Print[] = [];
  if (e.t === 'roll') prints = [{ cells: cellsOf(e.to), standing: e.to.k === 'S' }];
  else if (e.t === 'step') prints = [{ cells: [e.to], standing: false }];
  else if (e.t === 'slide' && events[i + 1]?.t !== 'slide') prints = [{ cells: cellsUnder(e.to), standing: 'k' in e.to && e.to.k === 'S' }];
  else if (e.t === 'split') prints = [{ cells: [e.a], standing: false }, { cells: [e.b], standing: false }];
  return prints
    .map((p) => ({ ...p, cells: p.cells.filter((c) => isThere(L, now, c) && !sameCell(c, L.goal)) }))
    .filter((p) => p.cells.length > 0);
}
