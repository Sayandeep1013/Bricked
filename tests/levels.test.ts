// Every level: parses, its stored solution wins at exactly par, the solver agrees on par and on the
// number of shortest solutions, and every decoy fails on its last move (GAME_PLAN §8, §11.5, §26).
import { describe, expect, it } from 'vitest';
import { CHAPTER2, CHAPTER3, CHAPTER4, CHAPTERS, LEVELS } from '../levels';
import { initialState, parseLevel } from '../src/core/level';
import { stateKey } from '../src/core/grid';
import { solve } from '../src/core/solver';
import { play } from '../src/core/step';

describe.each(CHAPTERS.flatMap((c) => c.levels).map((d) => [d.id, d] as const))('%s', (_id, def) => {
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

describe('chapters', () => {
  it('are Mustard, Coral, Mint and Night, in order', () => {
    expect(CHAPTERS.map((c) => [c.id, c.name, c.theme])).toEqual([[1, 'Mustard', 'mustard'], [2, 'Coral', 'coral'], [3, 'Mint', 'mint'], [4, 'Night', 'night']]);
    expect(CHAPTERS[0].levels).toBe(LEVELS);
    expect(CHAPTERS[1].levels).toBe(CHAPTER2);
    expect(CHAPTERS[2].levels).toBe(CHAPTER3);
    expect(CHAPTERS[3].levels).toBe(CHAPTER4);
  });

  it('Coral has C01–C12; sandstone comes first, then ice, then both', () => {
    expect(CHAPTER2.map((d) => d.id)).toEqual(Array.from({ length: 12 }, (_, i) => `C${String(i + 1).padStart(2, '0')}`));
    const has = (ch: string) => CHAPTER2.filter((d) => d.map.join('').includes(ch)).map((d) => +d.id.slice(1));
    expect(has('c')).toEqual([1, 2, 3, 4, 5, 11, 12]);
    expect(has('i')).toEqual([6, 7, 8, 9, 10, 11, 12]);
  });

  it('Mint has M01–M15 and Night N01–N15; every Mint level has a switch that works both ways', () => {
    const ids = (c: string) => Array.from({ length: 15 }, (_, i) => `${c}${String(i + 1).padStart(2, '0')}`);
    expect(CHAPTER3.map((d) => d.id)).toEqual(ids('M'));
    expect(CHAPTER4.map((d) => d.id)).toEqual(ids('N'));
    for (const d of CHAPTER3) expect(JSON.stringify(d.legend), d.id).toContain('"toggle"');
  });

  it('every level in the game has its own name', () => {
    const names = CHAPTERS.flatMap((c) => c.levels).map((d) => d.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('only levels with sandstone carry its state', () => {
    for (const d of LEVELS) expect(initialState(parseLevel(d)).gone).toBe('');
    for (const d of CHAPTER2) expect(initialState(parseLevel(d)).gone.length).toBe([...d.map.join('')].filter((ch) => ch === 'c').length);
  });
});
