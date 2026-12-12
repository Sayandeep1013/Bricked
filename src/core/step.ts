// One move, resolved in the exact order of GAME_PLAN §4.6. Returns the new state and the list of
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
  | { t: 'win' };

export type Outcome = 'ok' | 'win' | 'fall' | 'refused';

export interface StepResult {
  outcome: Outcome;
  /** The state after the move. On a fall this is the state *before* the move (the soft rewind, E15). */
  state: State;
  events: GameEvent[];
}

/** Does the tile at (x,y) hold something, given the beams? (§4.3) */
export function holds(L: Level, beams: string, x: number, y: number): boolean {
  const t = tileAt(L, x, y);
  if (t.t === 'void') return false;
  if (t.t === 'bridge') return beams[t.i] === '1';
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

export function step(L: Level, st: State, m: Move): StepResult {
  const ev: GameEvent[] = [];
  const fall = (who: 'brick' | 0 | 1, reason: 'edge' | 'beam' | 'crack', held: Cell[] = []): StepResult => {
    ev.push({ t: 'fall', who, reason, held });
    return { outcome: 'fall', state: st, events: ev };
  };
  const body = st.body;

  if (body.k !== 'C') {
    if (m === 'T') return { outcome: 'refused', state: st, events: [] };
    const to = roll(body, m);
    ev.push({ t: 'roll', from: body, to, dir: m });
    const occ = cellsOf(to);
    // 2. support against the beams as they are now
    if (!occ.every(([x, y]) => holds(L, st.beams, x, y))) return fall('brick', 'edge', occ.filter(([x, y]) => holds(L, st.beams, x, y)));
    // 3. a standing brick cracks glass
    if (to.k === 'S' && tileAt(L, to.x, to.y).t === 'glass') { ev.push({ t: 'crack', at: [to.x, to.y] }); return fall('brick', 'crack'); }
    // 4. plates
    const beams = firePlates(L, st.beams, occ, to.k === 'S', ev);
    // 5. support again: a beam may have slid out from under the brick (E2)
    if (!occ.every(([x, y]) => holds(L, beams, x, y))) return fall('brick', 'beam', occ.filter(([x, y]) => holds(L, beams, x, y)));
    // 6. win or split
    const here = tileAt(L, to.x, to.y);
    if (to.k === 'S' && here.t === 'goal') {
      ev.push({ t: 'win' });
      return { outcome: 'win', state: { body: to, beams }, events: ev };
    }
    if (to.k === 'S' && here.t === 'split') {
      const [a, b] = here.to;
      ev.push({ t: 'split', from: to, a, b });
      const b2 = firePlates(L, beams, [a, b], false, ev);
      return { outcome: 'ok', state: { body: { k: 'C', a, b, act: 0 }, beams: b2 }, events: ev };
    }
    return { outcome: 'ok', state: { body: to, beams }, events: ev };
  }

  // Split mode.
  if (m === 'T') {
    const act = (1 - body.act) as 0 | 1;
    return { outcome: 'ok', state: { body: { ...body, act }, beams: st.beams }, events: [{ t: 'switch', act }] };
  }
  const [dx, dy] = DELTA[m];
  const me = body.act === 0 ? body.a : body.b;
  const other = body.act === 0 ? body.b : body.a;
  const np: Cell = [me[0] + dx, me[1] + dy];
  // E13: a cube can't move into the other cube.
  if (sameCell(np, other)) return { outcome: 'refused', state: st, events: [{ t: 'refused', cube: body.act, dir: m }] };
  ev.push({ t: 'step', cube: body.act, from: me, to: np, dir: m });
  if (!holds(L, st.beams, np[0], np[1])) return fall(body.act, 'edge');
  const beams = firePlates(L, st.beams, [np], false, ev);
  if (!holds(L, beams, np[0], np[1])) return fall(body.act, 'beam');
  // E3: a beam slid out from under the other cube.
  if (!holds(L, beams, other[0], other[1])) return fall((1 - body.act) as 0 | 1, 'beam');
  // 7. rejoin when side by side
  const adx = Math.abs(np[0] - other[0]), ady = Math.abs(np[1] - other[1]);
  if (adx + ady === 1) {
    const to: Brick = { k: adx ? 'H' : 'V', x: Math.min(np[0], other[0]), y: Math.min(np[1], other[1]) };
    ev.push({ t: 'rejoin', to });
    return { outcome: 'ok', state: { body: to, beams }, events: ev };
  }
  const next: Body = body.act === 0 ? { k: 'C', a: np, b: other, act: 0 } : { k: 'C', a: other, b: np, act: 1 };
  return { outcome: 'ok', state: { body: next, beams }, events: ev };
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
