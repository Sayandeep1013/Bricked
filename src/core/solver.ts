// BFS solver (GAME_PLAN §11.5): par, one shortest solution, how many shortest solutions,
// reachable states, and the dead states (from which the goal can no longer be reached).
import { type Move, type State, stateKey } from './grid';
import { type Level, initialState } from './level';
import { step } from './step';

const MOVES: Move[] = ['R', 'L', 'D', 'U', 'T'];
const CAP = 1_000_000;

export interface Solution {
  solvable: boolean;
  par: number;
  moves: string;
  shortest: number;
  reachable: number;
  /** Keys of reachable states that can't reach the goal any more. */
  dead: Set<string>;
}

export function solve(L: Level, from: State = initialState(L)): Solution {
  const k0 = stateKey(from);
  const dist = new Map([[k0, 0]]);
  const ways = new Map([[k0, 1]]);
  const prev = new Map<string, [string, Move]>();
  const states = new Map([[k0, from]]);
  const edges = new Map<string, string[]>();
  const queue = [k0];
  let par = -1, winWays = 0;
  let winFrom: [string, Move] | null = null;

  for (let qi = 0; qi < queue.length; qi++) {
    const k = queue[qi], st = states.get(k)!, d = dist.get(k)!;
    const out: string[] = [];
    for (const m of MOVES) {
      const r = step(L, st, m);
      if (r.outcome === 'win') {
        out.push('WIN');
        if (par < 0 || d + 1 === par) { par = d + 1; winWays = Math.min(CAP, winWays + ways.get(k)!); winFrom ??= [k, m]; }
        continue;
      }
      if (r.outcome !== 'ok') continue;
      const nk = stateKey(r.state);
      out.push(nk);
      if (!dist.has(nk)) {
        dist.set(nk, d + 1); ways.set(nk, ways.get(k)!); prev.set(nk, [k, m]); states.set(nk, r.state); queue.push(nk);
      } else if (dist.get(nk) === d + 1) ways.set(nk, Math.min(CAP, ways.get(nk)! + ways.get(k)!));
    }
    edges.set(k, out);
  }

  // Dead states: fixed point of "can reach WIN".
  const alive = new Set<string>();
  for (let changed = true; changed;) {
    changed = false;
    for (const [k, out] of edges) {
      if (!alive.has(k) && out.some((n) => n === 'WIN' || alive.has(n))) { alive.add(k); changed = true; }
    }
  }
  const dead = new Set([...edges.keys()].filter((k) => !alive.has(k)));

  if (!winFrom) return { solvable: false, par: -1, moves: '', shortest: 0, reachable: dist.size, dead };
  const moves: Move[] = [winFrom[1]];
  for (let k = winFrom[0]; prev.has(k);) { const [pk, m] = prev.get(k)!; moves.unshift(m); k = pk; }
  return { solvable: true, par, moves: moves.join(''), shortest: winWays, reachable: dist.size, dead };
}

/** The next move of a shortest solution from `st`, or null if the goal can't be reached (hints, §6.3). */
export function nextMove(L: Level, st: State): Move | null {
  const s = solve(L, st);
  return s.solvable ? (s.moves[0] as Move) : null;
}
