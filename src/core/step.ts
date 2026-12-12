// One move, resolved in the exact order of GAME_PLAN §4.6 (and §26 for sandstone and ice). Returns the new state and the list of
// events that happened, which rendering, sound, haptics and counters all consume (§11.3).
import { type Body, type Brick, type Cell, type Dir, type Move, type State, DELTA, cellsOf, roll, sameCell } from './grid';
import { type Level, tileAt } from './level';

export type GameEvent =
  | { t: 'roll'; from: Brick; to: Brick; dir: Dir }
  | { t: 'step'; cube: 0 | 1; from: Cell; to: Cell; dir: Dir }
  | { t: 'switch'; act: 0 | 1 }
  | { t: 'refused'; cube: 0 | 1; dir: Dir }
  | { t: 'plate'; at: Cell; kind: 'soft' | 'firm' }
  | { t: 'beam'; id: string; on: boolean }
  | { t: 'crack'; at: Cell }
  /** who: the brick, or which cube. `reason` says why it fell. `held`: the cells under the falling
   *  piece that still hold it (a lying brick with one end over the edge tips about the held cell). */
  | { t: 'fall'; who: 'brick' | 0 | 1; reason: 'edge' | 'beam' | 'crack'; held: Cell[] }
  | { t: 'split'; from: Brick; a: Cell; b: Cell }
  | { t: 'rejoin'; to: Brick }
  | { t: 'win' }
  /** One cell of gliding over ice, after the roll or step. The last one may end over nothing: a fall follows. */
  | { t: 'slide'; who: 'brick' | 0 | 1; from: Brick | Cell; to: Brick | Cell; dir: Dir }
  /** Sandstone giving way behind the moved piece: always last, even after a win. */
  | { t: 'crumble'; at: Cell };

export type Outcome = 'ok' | 'win' | 'fall' | 'refused';

export interface StepResult {
  outcome: Outcome;
  /** The state after the move. On a fall this is the state *before* the move (the soft rewind, E15). */
  state: State;
  events: GameEvent[];
}

/** Does the tile at (x,y) hold something, given the beams and the crumbled sandstone? (§4.3, §26) */
export function holds(L: Level, beams: string, gone: string, x: number, y: number): boolean {
  const t = tileAt(L, x, y);
  if (t.t === 'void') return false;
  if (t.t === 'bridge') return beams[t.i] === '1';
  if (t.t === 'sand') return gone[t.i] !== '1';
  return true;
}

/** Fire the plates under freshly landed cells, in reading order (E1). Returns the new beam string. */
function firePlates(L: Level, beams: string, landed: Cell[], standing: boolean, ev: GameEvent[]): string {
  const hits = landed
    .map(([x, y]) => ({ x, y, t: tileAt(L, x, y) }))
    .filter((h) => h.t.t === 'soft' || (h.t.t === 'firm' && standing))
    .sort((p, q) => p.y - q.y || p.x - q.x);
  const out = beams.split('');
  for (const h of hits) {
    if (h.t.t !== 'soft' && h.t.t !== 'firm') continue;
    ev.push({ t: 'plate', at: [h.x, h.y], kind: h.t.t });
    for (const ln of h.t.links) {
      const i = L.beamIds.indexOf(ln.bridge);
      const was = out[i];
      out[i] = ln.mode === 'open' ? '1' : ln.mode === 'close' ? '0' : was === '1' ? '0' : '1';
      if (out[i] !== was) ev.push({ t: 'beam', id: ln.bridge, on: out[i] === '1' });
    }
  }
  return out.join('');
}

const onIce = (L: Level, cells: readonly Cell[]) => cells.every(([x, y]) => tileAt(L, x, y).t === 'ice');

/** Ice (§26): while every cell under the brick is ice, it glides one more cell. */
function slideBrick(L: Level, b: Brick, dir: Dir, ev: GameEvent[]): Brick {
  const [dx, dy] = DELTA[dir];
  while (onIce(L, cellsOf(b))) {
    const to: Brick = { k: b.k, x: b.x + dx, y: b.y + dy };
    ev.push({ t: 'slide', who: 'brick', from: b, to, dir });
    b = to;
  }
  return b;
}

/** The same for a cube, which also stops right before the other cube. */
function slideCube(L: Level, c: Cell, other: Cell, who: 0 | 1, dir: Dir, ev: GameEvent[]): Cell {
  const [dx, dy] = DELTA[dir];
  while (onIce(L, [c])) {
    const to: Cell = [c[0] + dx, c[1] + dy];
    if (sameCell(to, other)) break;
    ev.push({ t: 'slide', who, from: c, to, dir });
    c = to;
  }
  return c;
}

/** Sandstone (§26): the cells the moved piece has left crumble. A roll, step or slide never ends on a
 *  cell it started from, so that is simply every cell it stood on before the move. */
function crumble(L: Level, gone: string, left: Cell[], ev: GameEvent[]): string {
  if (!gone) return gone;
  const out = gone.split('');
  for (const [x, y] of left) {
    const t = tileAt(L, x, y);
    if (t.t !== 'sand' || out[t.i] === '1') continue;
    out[t.i] = '1';
    ev.push({ t: 'crumble', at: [x, y] });
  }
  return out.join('');
}

export function step(L: Level, st: State, m: Move): StepResult {
  const ev: GameEvent[] = [];
  const fall = (who: 'brick' | 0 | 1, reason: 'edge' | 'beam' | 'crack', held: Cell[] = []): StepResult => {
    ev.push({ t: 'fall', who, reason, held });
    return { outcome: 'fall', state: st, events: ev };
  };
  const body = st.body;

  if (body.k !== 'C') {
    if (m === 'T') return { outcome: 'refused', state: st, events: [] };
    const landed = roll(body, m);
    ev.push({ t: 'roll', from: body, to: landed, dir: m });
    // 1b. ice carries it on; every check below is for where it stops
    const to = slideBrick(L, landed, m, ev);
    const occ = cellsOf(to);
    const held = (beams: string) => occ.filter(([x, y]) => holds(L, beams, st.gone, x, y));
    // 2. support against the beams as they are now
    if (held(st.beams).length < occ.length) return fall('brick', 'edge', held(st.beams));
    // 3. a standing brick cracks glass
    if (to.k === 'S' && tileAt(L, to.x, to.y).t === 'glass') { ev.push({ t: 'crack', at: [to.x, to.y] }); return fall('brick', 'crack'); }
    // 4. plates
    const beams = firePlates(L, st.beams, occ, to.k === 'S', ev);
    // 5. support again: a beam may have slid out from under the brick (E2)
    if (held(beams).length < occ.length) return fall('brick', 'beam', held(beams));
    // 6. win or split
    const here = tileAt(L, to.x, to.y);
    if (to.k === 'S' && here.t === 'goal') {
      ev.push({ t: 'win' });
      return { outcome: 'win', state: { body: to, beams, gone: crumble(L, st.gone, cellsOf(body), ev) }, events: ev };
    }
    if (to.k === 'S' && here.t === 'split') {
      const [a, b] = here.to;
      ev.push({ t: 'split', from: to, a, b });
      const b2 = firePlates(L, beams, [a, b], false, ev);
      return { outcome: 'ok', state: { body: { k: 'C', a, b, act: 0 }, beams: b2, gone: crumble(L, st.gone, cellsOf(body), ev) }, events: ev };
    }
    return { outcome: 'ok', state: { body: to, beams, gone: crumble(L, st.gone, cellsOf(body), ev) }, events: ev };
  }

  // Split mode.
  if (m === 'T') {
    const act = (1 - body.act) as 0 | 1;
    return { outcome: 'ok', state: { body: { ...body, act }, beams: st.beams, gone: st.gone }, events: [{ t: 'switch', act }] };
  }
  const [dx, dy] = DELTA[m];
  const me = body.act === 0 ? body.a : body.b;
  const other = body.act === 0 ? body.b : body.a;
  const first: Cell = [me[0] + dx, me[1] + dy];
  // E13: a cube can't move into the other cube.
  if (sameCell(first, other)) return { outcome: 'refused', state: st, events: [{ t: 'refused', cube: body.act, dir: m }] };
  ev.push({ t: 'step', cube: body.act, from: me, to: first, dir: m });
  const np = slideCube(L, first, other, body.act, m, ev);
  if (!holds(L, st.beams, st.gone, np[0], np[1])) return fall(body.act, 'edge');
  const beams = firePlates(L, st.beams, [np], false, ev);
  if (!holds(L, beams, st.gone, np[0], np[1])) return fall(body.act, 'beam');
  // E3: a beam slid out from under the other cube.
  if (!holds(L, beams, st.gone, other[0], other[1])) return fall((1 - body.act) as 0 | 1, 'beam');
  // 7. rejoin when side by side, where the cube stopped (not while it slides past)
  const adx = Math.abs(np[0] - other[0]), ady = Math.abs(np[1] - other[1]);
  if (adx + ady === 1) {
    const to: Brick = { k: adx ? 'H' : 'V', x: Math.min(np[0], other[0]), y: Math.min(np[1], other[1]) };
    ev.push({ t: 'rejoin', to });
    return { outcome: 'ok', state: { body: to, beams, gone: crumble(L, st.gone, [me], ev) }, events: ev };
  }
  const next: Body = body.act === 0 ? { k: 'C', a: np, b: other, act: 0 } : { k: 'C', a: other, b: np, act: 1 };
  return { outcome: 'ok', state: { body: next, beams, gone: crumble(L, st.gone, [me], ev) }, events: ev };
}

/** Play a move string from a state; stops at the first non-ok outcome. */
export function play(L: Level, from: State, moves: string): { outcome: Outcome | 'none'; state: State; at: number; events: GameEvent[][] } {
  let st = from;
  const all: GameEvent[][] = [];
  for (let i = 0; i < moves.length; i++) {
    const r = step(L, st, moves[i] as Move);
    all.push(r.events);
    if (r.outcome !== 'ok') return { outcome: r.outcome, state: r.state, at: i, events: all };
    st = r.state;
  }
  return { outcome: 'none', state: st, at: moves.length, events: all };
}
