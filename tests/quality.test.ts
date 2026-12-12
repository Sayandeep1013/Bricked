// The level checker (GAME_PLAN §29): every shipped level passes every rule, and the checker itself
// really does notice broken physics and badly made levels.
import { describe, expect, it } from 'vitest';
import { CHAPTERS, LEVELS } from '../levels';
import type { Move, State } from '../src/core/grid';
import { type LevelDef, initialState, parseLevel } from '../src/core/level';
import { checkChapter, checkLevel, physicsFault } from '../src/core/quality';
import { solve } from '../src/core/solver';
import { type StepResult, play, step } from '../src/core/step';

const failures = (r: { findings: { pass: boolean; rule: string; title: string; detail: string }[] }) =>
  r.findings.filter((f) => !f.pass).map((f) => `${f.rule} ${f.title}: ${f.detail}`);

const seen = new Set<string>();
const reports = CHAPTERS.map((c, i) => {
  const r = checkChapter(c.name, c.levels, { seen: [...seen], onRamp: i === 0 ? 3 : 0 });
  r.levels.forEach((l) => l.metrics?.elements.forEach((e) => seen.add(e)));
  return r;
});

describe.each(reports.map((r) => [r.name, r] as const))('chapter %s', (_name, r) => {
  it.each(r.levels.map((l) => [l.id, l.name, l] as const))('%s %s passes every rule', (_id, _n, l) => {
    expect(failures(l)).toEqual([]);
  });
  it('works as a chapter', () => expect(failures(r)).toEqual([]));
});

describe('the checker notices broken physics', () => {
  const def = (map: string[], extra: Partial<LevelDef> = {}): LevelDef =>
    ({ id: 'T', name: 'T', map, par: 1, solution: 'R', shortest: 1, ...extra });
  const at = (d: LevelDef, moves: string): [ReturnType<typeof parseLevel>, State] => {
    const L = parseLevel(d);
    return [L, play(L, initialState(L), moves).state];
  };
  const bridge = { legend: { A: { type: 'bridge', id: 'A' }, x: { type: 'firm', links: [{ bridge: 'A', mode: 'open' }] } }, bridges: { A: false } } as Partial<LevelDef>;

  it('a lying brick left hanging with one end over nothing', () => {
    const [L, s] = at(def(['S#..G']), '');
    expect(physicsFault(L, s, 'R')).toBeNull();
    const hangs = (): StepResult => ({ outcome: 'ok', state: { ...s, body: { k: 'H', x: 1, y: 0 } }, events: [] });
    expect(physicsFault(L, s, 'R', hangs)).toContain('nothing under them');
  });
  it('a brick that falls through solid floor', () => {
    const [L, s] = at(def(['S###G']), '');
    const drops = (): StepResult => ({ outcome: 'fall', state: s, events: [{ t: 'fall', who: 'brick', reason: 'edge', held: [] }] });
    expect(physicsFault(L, s, 'R', drops)).toContain('every cell was held');
  });
  it('a brick standing on glass', () => {
    const [L, s] = at(def(['S##g##G']), 'R');
    const stands = (): StepResult => ({ outcome: 'ok', state: { ...s, body: { k: 'S', x: 3, y: 0 } }, events: [] });
    expect(physicsFault(L, s, 'R', stands)).toContain('glass');
  });
  it('a firm plate that fires under a lying brick, and a bridge that moves by itself', () => {
    const [L, s] = at(def(['Sx#AG'], bridge), '');
    const fires = (l: typeof L, b: State, m: Move): StepResult => { const r = step(l, b, m); return { ...r, events: [...r.events, { t: 'plate', at: [1, 0], kind: 'firm' }] }; };
    expect(physicsFault(L, s, 'R', fires)).toContain('firm plate');
    const ghost = (l: typeof L, b: State, m: Move): StepResult => { const r = step(l, b, m); return { ...r, state: { ...r.state, beams: '1' } }; };
    expect(physicsFault(L, s, 'R', ghost)).toContain('bridge moved');
  });
  it('a piece that lands in the wrong place, and a fall that does not rewind', () => {
    const [L, s] = at(def(['S####G']), '');
    const far = (): StepResult => ({ outcome: 'ok', state: { ...s, body: { k: 'H', x: 2, y: 0 } }, events: [] });
    expect(physicsFault(L, s, 'R', far)).toContain('one tip away');
    const lost = (): StepResult => ({ outcome: 'fall', state: { ...s, body: { k: 'S', x: 1, y: 0 } }, events: [] });
    expect(physicsFault(L, s, 'L', lost)).toContain('rewind');
  });
});

describe('the checker notices badly made levels', () => {
  const solved = (map: string[]): LevelDef => {
    const d: LevelDef = { id: 'T', name: 'T', map, par: 0, solution: '', shortest: 0 };
    const s = solve(parseLevel(d));
    return { ...d, par: s.par, solution: s.moves, shortest: s.shortest };
  };
  const rules = (d: LevelDef) => checkLevel(d).findings.filter((f) => !f.pass).map((f) => f.rule);

  it('no way to the goal', () => expect(rules(solved(['S#.#G']))).toContain('M2'));
  it('a wrong par', () => expect(rules({ ...LEVELS[3], par: LEVELS[3].par + 1 })).toContain('M4'));
  it('a wrong turn that is actually safe', () => expect(rules({ ...LEVELS[3], decoys: { safe: 'R' } })).toContain('M5'));
  it('tiles nobody can reach', () => expect(rules(solved(['S#####G', '.......', '##.....']))).toContain('M6'));
  it('glass that changes nothing (the first version of L05)', () => expect(rules(solved(['S##g##gG', '##......', '##......']))).toContain('Q3'));
  it('a plain straight march', () => expect(rules(solved(['S##############G']))).toContain('Q4'));
  it('a spike and a copy inside a chapter', () => {
    const r = checkChapter('T', [LEVELS[0], LEVELS[9], LEVELS[9], LEVELS[14]]);
    expect(r.findings.filter((f) => !f.pass).map((f) => f.rule)).toEqual(expect.arrayContaining(['C4', 'C5', 'C6']));
  });
});
