// Every level: parses, its stored solution wins at exactly par, the solver agrees on par and on the
// number of shortest solutions, and every decoy fails on its last move (GAME_PLAN §8, §11.5).
import { describe, expect, it } from 'vitest';
import { LEVELS } from '../levels';
import { initialState, parseLevel } from '../src/core/level';
import { stateKey } from '../src/core/grid';
import { solve } from '../src/core/solver';
import { play } from '../src/core/step';

describe.each(LEVELS.map((d) => [d.id, d] as const))('%s', (_id, def) => {
  const L = parseLevel(def);
  const s = solve(L);

  it('is solvable, and par matches the solver', () => {
    expect(s.solvable).toBe(true);
    expect(s.par).toBe(def.par);
    console.log(`${def.id} ${def.name}: par ${s.par}, ${s.shortest} shortest, ${s.reachable} states, ${s.dead.size} dead, solver ${s.moves}`);
  });

  it('the stored solution wins at par', () => {
    expect(def.solution.length).toBe(def.par);
    const r = play(L, initialState(L), def.solution);
    expect(r.outcome).toBe('win');
    expect(r.at).toBe(def.par - 1);
  });

  it('has the documented number of shortest solutions', () => {
    expect(s.shortest).toBe(def.shortest);
  });

  it('is not solved at the start, and the start is not dead', () => {
    expect(def.par).toBeGreaterThan(0);
    expect(s.dead.has(stateKey(initialState(L)))).toBe(false);
  });

  it.each(Object.entries(def.decoys ?? {}))('decoy fails on its last move: %s', (_what, moves) => {
    const r = play(L, initialState(L), moves);
    expect(r.outcome).toBe('fall');
    expect(r.at).toBe(moves.length - 1);
  });
});
