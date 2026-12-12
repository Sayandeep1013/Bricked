// The rules of GAME_PLAN §4: roll table, the body × tile matrix of §4.6, and edge cases E1–E17; then
// sandstone and ice (§26): the same matrix for the two new tiles, and edge cases N1–N20.
import { describe, expect, it } from 'vitest';
import { type Brick, type Dir, type Move, type State, roll, stateKey } from '../src/core/grid';
import { type LevelDef, initialState, parseLevel } from '../src/core/level';
import { type GameEvent, type Outcome, play, step } from '../src/core/step';
import { nextMove, solve } from '../src/core/solver';
import { countEvents, emptyCounters } from '../src/core/counters';

const lvl = (map: string[], extra: Partial<LevelDef> = {}) =>
  parseLevel({ id: 'T', name: 'test', par: 1, solution: 'R', shortest: 1, map, ...extra });
const kinds = (ev: GameEvent[]) => ev.map((e) => e.t);

describe('roll table (§4.2)', () => {
  const cases: [Brick, Dir, Brick][] = [
    [{ k: 'S', x: 5, y: 5 }, 'R', { k: 'H', x: 6, y: 5 }],
    [{ k: 'S', x: 5, y: 5 }, 'L', { k: 'H', x: 3, y: 5 }],
    [{ k: 'S', x: 5, y: 5 }, 'D', { k: 'V', x: 5, y: 6 }],
    [{ k: 'S', x: 5, y: 5 }, 'U', { k: 'V', x: 5, y: 3 }],
    [{ k: 'H', x: 5, y: 5 }, 'R', { k: 'S', x: 7, y: 5 }],
    [{ k: 'H', x: 5, y: 5 }, 'L', { k: 'S', x: 4, y: 5 }],
    [{ k: 'H', x: 5, y: 5 }, 'D', { k: 'H', x: 5, y: 6 }],
    [{ k: 'H', x: 5, y: 5 }, 'U', { k: 'H', x: 5, y: 4 }],
    [{ k: 'V', x: 5, y: 5 }, 'R', { k: 'V', x: 6, y: 5 }],
    [{ k: 'V', x: 5, y: 5 }, 'L', { k: 'V', x: 4, y: 5 }],
    [{ k: 'V', x: 5, y: 5 }, 'D', { k: 'S', x: 5, y: 7 }],
    [{ k: 'V', x: 5, y: 5 }, 'U', { k: 'S', x: 5, y: 4 }],
  ];
  it.each(cases)('%o %s → %o', (from, d, to) => expect(roll(from, d)).toEqual(to));

  it('a roll never lands on a tile it covered before (§4.2)', () => {
    for (const k of ['S', 'H', 'V'] as const) for (const d of ['R', 'L', 'D', 'U'] as const) {
      const from = { k, x: 5, y: 5 };
      const to = roll(from, d);
      const cells = (b: Brick) => (b.k === 'S' ? [[b.x, b.y]] : b.k === 'H' ? [[b.x, b.y], [b.x + 1, b.y]] : [[b.x, b.y], [b.x, b.y + 1]]);
      const before = cells(from).map(String);
      expect(cells(to).some((c) => before.includes(String(c)))).toBe(false);
    }
  });
});

// A strip with the tile under test where the brick lands: standing at x=3 (RR) or lying on x=1..2 (R).
const tileLegend: LevelDef['legend'] = {
  o: { type: 'soft', links: [{ bridge: 'A', mode: 'toggle' }] },
  x: { type: 'firm', links: [{ bridge: 'A', mode: 'toggle' }] },
  A: { type: 'bridge', id: 'A' },
  Z: { type: 'bridge', id: 'Z' },
  '%': { type: 'split', to: [[0, 2], [6, 2]] },
};
const withTile = (at: number, ch: string) => {
  const row = 'S#####G'.split('');
  row[at] = ch;
  return lvl([row.join(''), '.A...Z.', '#.....#'], { legend: tileLegend, bridges: { A: true, Z: false } });
};

describe('matrix: standing brick (§4.6)', () => {
  const standOn = (ch: string) => { const L = withTile(3, ch); const a = step(L, initialState(L), 'R'); return step(L, a.state, 'R'); };
  it('empty space: falls', () => expect(standOn('.').outcome).toBe('fall'));
  it('floor: rests', () => expect(standOn('#').outcome).toBe('ok'));
  it('glass: cracks and falls', () => { const r = standOn('g'); expect(r.outcome).toBe('fall'); expect(kinds(r.events)).toContain('crack'); });
  it('soft plate: fires', () => expect(kinds(standOn('o').events)).toContain('plate'));
  it('firm plate: fires', () => expect(kinds(standOn('x').events)).toContain('plate'));
  it('beam in: rests', () => expect(standOn('A').outcome).toBe('ok'));
  it('beam out: falls', () => expect(standOn('Z').outcome).toBe('fall'));
  it('split tile: splits', () => { const r = standOn('%'); expect(kinds(r.events)).toContain('split'); expect(r.state.body.k).toBe('C'); });
  it('goal: wins', () => {
    const L = lvl(['S##G']);
    const r = step(L, step(L, initialState(L), 'R').state, 'R');
    expect(r.outcome).toBe('win');
  });
});

describe('matrix: lying brick (§4.6)', () => {
  const lieOn = (ch: string) => { const L = withTile(2, ch); return step(L, initialState(L), 'R'); };
  it('empty space under one end: falls', () => expect(lieOn('.').outcome).toBe('fall'));
  it('glass: rests', () => expect(lieOn('g').outcome).toBe('ok'));
  it('soft plate: fires', () => expect(kinds(lieOn('o').events)).toContain('plate'));
  it('firm plate: nothing', () => { const r = lieOn('x'); expect(r.outcome).toBe('ok'); expect(kinds(r.events)).not.toContain('plate'); });
  it('beam out: falls', () => expect(lieOn('Z').outcome).toBe('fall'));
  it('split tile: nothing', () => { const r = lieOn('%'); expect(r.state.body.k).toBe('H'); expect(kinds(r.events)).not.toContain('split'); });
  it('goal: rests, no win (E10)', () => {
    const L = lvl(['SG#.']); // roll R → lying on the goal (1) and floor (2)
    const r = step(L, initialState(L), 'R');
    expect(r.outcome).toBe('ok');
    expect(kinds(r.events)).toEqual(['roll']);
  });
});

// Cubes: split at (3,0) sends cube a to (0,2) and cube b to (6,2).
const cubeLevel = (row2: string, legend: LevelDef['legend'] = {}, bridges: Record<string, boolean> = {}) =>
  lvl(['S##%..G', '.......', row2], { legend: { '%': { type: 'split', to: [[0, 2], [6, 2]] }, ...legend }, bridges });
const split = (L: ReturnType<typeof lvl>) => step(L, step(L, initialState(L), 'R').state, 'R').state;

describe('matrix: cube (§4.6)', () => {
  it('empty space: falls', () => { const L = cubeLevel('#.....#'); expect(step(L, split(L), 'R').outcome).toBe('fall'); });
  it('glass: rests', () => { const L = cubeLevel('#g....#'); expect(step(L, split(L), 'R').outcome).toBe('ok'); });
  it('soft plate: fires', () => {
    const L = cubeLevel('#o...A#', { o: { type: 'soft', links: [{ bridge: 'A', mode: 'open' }] }, A: { type: 'bridge', id: 'A' } }, { A: false });
    expect(kinds(step(L, split(L), 'R').events)).toEqual(['step', 'plate', 'beam']);
  });
  it('firm plate: nothing', () => {
    const L = cubeLevel('#x...A#', { x: { type: 'firm', links: [{ bridge: 'A', mode: 'open' }] }, A: { type: 'bridge', id: 'A' } }, { A: false });
    expect(kinds(step(L, split(L), 'R').events)).toEqual(['step']);
  });
  it('goal and split tile: nothing (cubes can\'t win or split)', () => {
    const L = lvl(['S##%...', '.......', '#G%...#'], { legend: { '%': { type: 'split', to: [[0, 2], [6, 2]] } } });
    let st = split(L);
    let r = step(L, st, 'R'); expect(r.outcome).toBe('ok'); st = r.state;
    r = step(L, st, 'R'); expect(r.outcome).toBe('ok'); expect(r.state.body.k).toBe('C');
  });
  it('switch flips the active cube and is a move', () => {
    const L = cubeLevel('#.....#');
    const r = step(L, split(L), 'T');
    expect(r.state.body.k === 'C' && r.state.body.act).toBe(1);
    expect(kinds(r.events)).toEqual(['switch']);
  });
});

describe('edge cases (§4.6)', () => {
  it('E1: a lying brick on two soft plates fires both, in reading order', () => {
    const L = lvl(['Sop#', '....'], {
      legend: {
        o: { type: 'soft', links: [{ bridge: 'A', mode: 'toggle' }] }, p: { type: 'soft', links: [{ bridge: 'A', mode: 'toggle' }] },
        A: { type: 'bridge', id: 'A' },
      },
      bridges: { A: false },
      map: ['Sop#G', '...A.'],
    });
    const r = step(L, initialState(L), 'R');
    const plates = r.events.filter((e) => e.t === 'plate').map((e) => (e.t === 'plate' ? e.at[0] : -1));
    expect(plates).toEqual([1, 2]);
    expect(r.state.beams).toBe('0'); // toggled twice
  });

  it('E2: a plate that closes the beam under the brick drops it', () => {
    const L = lvl(['SoA#G'], {
      legend: { o: { type: 'soft', links: [{ bridge: 'A', mode: 'close' }] }, A: { type: 'bridge', id: 'A' } }, bridges: { A: true },
    });
    const r = step(L, initialState(L), 'R');
    expect(r.outcome).toBe('fall');
    expect(r.events.at(-1)).toEqual({ t: 'fall', who: 'brick', reason: 'beam', held: [[1, 0]] });
  });

  it('E3: a cube\'s plate closes the beam under the other cube: the other cube falls', () => {
    const L = lvl(['S##%..G', '.......', '#o...A#'], {
      legend: {
        '%': { type: 'split', to: [[0, 2], [6, 2]] }, o: { type: 'soft', links: [{ bridge: 'A', mode: 'close' }] },
        A: { type: 'bridge', id: 'A' },
      },
      bridges: { A: true },
    });
    let st = split(L);
    st = step(L, st, 'T').state;
    st = step(L, st, 'L').state; // cube b onto the beam
    st = step(L, st, 'T').state;
    const r = step(L, st, 'R'); // cube a onto the plate that slides the beam out
    expect(r.outcome).toBe('fall');
    expect(r.events.at(-1)).toEqual({ t: 'fall', who: 1, reason: 'beam', held: [] });
  });

  it('E4: pressing again re-applies (open stays open, toggle flips)', () => {
    const L = lvl(['#o#Sp#'], {
      legend: { o: { type: 'soft', links: [{ bridge: 'A', mode: 'open' }] }, p: { type: 'soft', links: [{ bridge: 'B', mode: 'toggle' }] },
        A: { type: 'bridge', id: 'A' }, B: { type: 'bridge', id: 'B' } },
      bridges: { A: false, B: false },
      map: ['#o#Sp#G', 'A....B.'],
    });
    let st: State = initialState(L);
    st = step(L, st, 'R').state; expect(st.beams).toBe('01'); // lying on p (4) + 5
    st = step(L, st, 'L').state; // stand at 3
    st = step(L, st, 'R').state; expect(st.beams).toBe('00');
    st = step(L, st, 'L').state;
    st = step(L, st, 'L').state; expect(st.beams).toBe('10'); // lying on 1,2: o opens A
    st = step(L, st, 'R').state;
    st = step(L, st, 'L').state; expect(st.beams).toBe('10'); // stays open
  });

  it('E6: lying half on a plate, half on glass: plate fires, glass holds', () => {
    const L = lvl(['Sog#'], { legend: { o: { type: 'soft', links: [{ bridge: 'A', mode: 'open' }] }, A: { type: 'bridge', id: 'A' } }, bridges: { A: false }, map: ['Sog#G', 'A....'] });
    const r = step(L, initialState(L), 'R');
    expect(r.outcome).toBe('ok');
    expect(r.state.beams).toBe('1');
  });

  it('E8: split targets must hold', () => {
    expect(() => lvl(['S##%G', '.....'], { legend: { '%': { type: 'split', to: [[0, 1], [1, 0]] } } })).toThrow(/split target/);
  });

  it('E9: rejoining on glass makes a lying brick; nothing fires again', () => {
    const L = lvl(['S##%..G', '.......', '#ggg..#'], { legend: { '%': { type: 'split', to: [[1, 2], [3, 2]] } } });
    const r = step(L, split(L), 'R');
    expect(r.state.body).toEqual({ k: 'H', x: 2, y: 2 });
    expect(kinds(r.events)).toEqual(['step', 'rejoin']);
  });

  it('E13: a cube can\'t move into the other: refused, nothing changes', () => {
    const L = lvl(['S##%..G', '.......', '##....#'], { legend: { '%': { type: 'split', to: [[0, 2], [6, 2]] } } });
    // Cubes can't normally end up side by side (they rejoin), so place them directly.
    const st: State = { body: { k: 'C', a: [0, 2], b: [1, 2], act: 0 }, beams: '', gone: '' };
    const r = step(L, st, 'R');
    expect(r.outcome).toBe('refused');
    expect(r.state).toBe(st);
    expect(r.events).toEqual([{ t: 'refused', cube: 0, dir: 'R' }]);
  });

  it('E15: a fall returns the state from before the move', () => {
    const L = lvl(['S#.G']);
    const st = initialState(L);
    const r = step(L, st, 'R');
    expect(r.outcome).toBe('fall');
    expect(r.state).toBe(st);
  });

  it('E10/E17: lying across the goal next to a plate: the plate fires, no win', () => {
    const L = lvl(['SoG'], { legend: { o: { type: 'soft', links: [{ bridge: 'A', mode: 'close' }] }, A: { type: 'bridge', id: 'A' } }, bridges: { A: true }, map: ['SoG', '..A'] });
    const r = step(L, initialState(L), 'R');
    expect(r.outcome).toBe('ok');
    expect(kinds(r.events)).toEqual(['roll', 'plate', 'beam']);
  });

  it('T while whole is refused and not counted', () => {
    const L = lvl(['S##G']);
    const r = step(L, initialState(L), 'T');
    expect(r.outcome).toBe('refused');
    const c = emptyCounters();
    countEvents(c, r.events);
    expect(c.refused + c.switches).toBe(0);
  });
});

describe('counters (§5)', () => {
  it('a fall counts as a fall, not a roll; a crack counts both', () => {
    const L = lvl(['S##gG']);
    const c = emptyCounters();
    const a = step(L, initialState(L), 'R');
    countEvents(c, a.events);
    countEvents(c, step(L, a.state, 'R').events);
    expect(c).toMatchObject({ rolls: 1, falls: 1, cracks: 1 });
  });
});

// Sandstone and ice (§26). One row per case: where the piece is, the moves, and the events of the last
// move in order. Plain data on purpose: claude-workspace/level-lab/matrix.mjs runs this same table
// against the reference engine. Every map gets a last row `#S.A.G#` when it has no start of its own;
// beam A starts out, `o` (soft) and `x` (firm) open it, and `%` sends the halves to the two corners.
interface Case {
  what: string; map: string[]; body: State['body']; moves: string; kinds: GameEvent['t'][];
  outcome?: Outcome; to?: State['body']; beams?: string; gone?: [before: string, after: string]; last?: GameEvent;
}
const NEW_TILES: Case[] = [
  // Ice: a brick landing standing. From lying on (0..1), R stands it at x = 2.
  { what: 'ice, standing: glides to the first floor', map: ['##i#...'], body: { k: 'H', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide'], to: { k: 'S', x: 3, y: 0 } },
  { what: 'ice, standing: one slide event per cell', map: ['##iii#.'], body: { k: 'H', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'slide', 'slide'], to: { k: 'S', x: 5, y: 0 } },
  { what: 'N1 standing, off the ice into a void: falls', map: ['##i....'], body: { k: 'H', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'fall'], outcome: 'fall', last: { t: 'fall', who: 'brick', reason: 'edge', held: [] } },
  { what: 'N2 standing, onto a slot whose beam is out: falls', map: ['##iA...', '#S...G#'], body: { k: 'H', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'fall'], outcome: 'fall' },
  { what: 'N2 standing, onto a beam that is in: rests', map: ['##iA...', '#S...G#'], body: { k: 'H', x: 0, y: 0 }, beams: '1', moves: 'R', kinds: ['roll', 'slide'], to: { k: 'S', x: 3, y: 0 } },
  { what: 'N3 standing, onto glass: cracks it', map: ['##ig...'], body: { k: 'H', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'crack', 'fall'], outcome: 'fall', last: { t: 'fall', who: 'brick', reason: 'crack', held: [] } },
  { what: 'N4 standing, onto a soft plate: fires where it stops', map: ['##io...'], body: { k: 'H', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'plate', 'beam'], to: { k: 'S', x: 3, y: 0 } },
  { what: 'N4 standing, onto a firm plate: fires', map: ['##ix...'], body: { k: 'H', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'plate', 'beam'], to: { k: 'S', x: 3, y: 0 } },
  { what: 'N5 standing, onto the goal: wins', map: ['##iG...', '#S.A..#'], body: { k: 'H', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'win'], outcome: 'win' },
  { what: 'N6 standing, onto the split tile: splits', map: ['##i%...'], body: { k: 'H', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'split'], to: { k: 'C', a: [0, 1], b: [6, 1], act: 0 } },
  { what: 'N7 standing, onto whole sandstone: rests', map: ['##ic...'], body: { k: 'H', x: 0, y: 0 }, gone: ['0', '0'], moves: 'R', kinds: ['roll', 'slide'], to: { k: 'S', x: 3, y: 0 } },
  { what: 'N7 standing, onto crumbled sandstone: falls', map: ['##ic...'], body: { k: 'H', x: 0, y: 0 }, gone: ['1', '1'], moves: 'R', kinds: ['roll', 'slide', 'fall'], outcome: 'fall' },
  // Ice: lying, moving lengthways. From standing at 0, R lies it on 1..2.
  { what: 'ice, lying: only one end on it: no slide', map: ['#i#....'], body: { k: 'S', x: 0, y: 0 }, moves: 'R', kinds: ['roll'], to: { k: 'H', x: 1, y: 0 } },
  { what: 'ice, lying lengthways: the front end catches', map: ['#iii#..'], body: { k: 'S', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'slide'], to: { k: 'H', x: 3, y: 0 } },
  { what: 'N1 lying, front end over a void: falls, held by the ice behind', map: ['#ii....'], body: { k: 'S', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'fall'], outcome: 'fall', last: { t: 'fall', who: 'brick', reason: 'edge', held: [[2, 0]] } },
  { what: 'N3 lying, onto glass: rests', map: ['#iig...'], body: { k: 'S', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide'], to: { k: 'H', x: 2, y: 0 } },
  { what: 'N4 lying, onto a soft plate: fires', map: ['#iio...'], body: { k: 'S', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide', 'plate', 'beam'], to: { k: 'H', x: 2, y: 0 } },
  { what: 'N4 lying, onto a firm plate: nothing', map: ['#iix...'], body: { k: 'S', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide'], to: { k: 'H', x: 2, y: 0 } },
  { what: 'N5 lying, onto the goal: no win', map: ['#iiG...', '#S.A..#'], body: { k: 'S', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide'], to: { k: 'H', x: 2, y: 0 } },
  { what: 'N6 lying, onto the split tile: nothing', map: ['#ii%...'], body: { k: 'S', x: 0, y: 0 }, moves: 'R', kinds: ['roll', 'slide'], to: { k: 'H', x: 2, y: 0 } },
  // Ice: lying, moving sideways.
  { what: 'ice, lying sideways: glides until either end leaves the ice', map: ['##.....', 'ii.....', 'ii.....', 'i#.....'], body: { k: 'H', x: 0, y: 0 }, moves: 'D', kinds: ['roll', 'slide', 'slide'], to: { k: 'H', x: 0, y: 3 } },
  { what: 'N8 lying sideways, one end over a void: falls', map: ['##.....', 'ii.....', 'i......'], body: { k: 'H', x: 0, y: 0 }, moves: 'D', kinds: ['roll', 'slide', 'fall'], outcome: 'fall', last: { t: 'fall', who: 'brick', reason: 'edge', held: [[0, 2]] } },
  { what: 'ice: every direction works (up)', map: ['#......', 'i......', 'i......', '#......', '#......'], body: { k: 'V', x: 0, y: 3 }, moves: 'U', kinds: ['roll', 'slide', 'slide'], to: { k: 'S', x: 0, y: 0 } },
  { what: 'ice: every direction works (left)', map: ['#ii#...'], body: { k: 'S', x: 3, y: 0 }, moves: 'L', kinds: ['roll', 'slide'], to: { k: 'H', x: 0, y: 0 } },
  // Ice: a cube.
  { what: 'ice, cube: glides to the first floor', map: ['#ii#...'], body: { k: 'C', a: [0, 0], b: [6, 1], act: 0 }, moves: 'R', kinds: ['step', 'slide', 'slide'], to: { k: 'C', a: [3, 0], b: [6, 1], act: 0 } },
  { what: 'N1 cube, off the ice into a void: falls', map: ['#i.....'], body: { k: 'C', a: [6, 1], b: [0, 0], act: 1 }, moves: 'R', kinds: ['step', 'slide', 'fall'], outcome: 'fall', last: { t: 'fall', who: 1, reason: 'edge', held: [] } },
  { what: 'N3 cube, onto glass: rests', map: ['#ig....'], body: { k: 'C', a: [0, 0], b: [6, 1], act: 0 }, moves: 'R', kinds: ['step', 'slide'] },
  { what: 'N4 cube, onto a soft plate: fires', map: ['#io....'], body: { k: 'C', a: [0, 0], b: [6, 1], act: 0 }, moves: 'R', kinds: ['step', 'slide', 'plate', 'beam'] },
  { what: 'N4 cube, onto a firm plate: nothing', map: ['#ix....'], body: { k: 'C', a: [0, 0], b: [6, 1], act: 0 }, moves: 'R', kinds: ['step', 'slide'] },
  { what: 'N5 cube, onto the goal: nothing', map: ['#iG....', '#S.A..#'], body: { k: 'C', a: [0, 0], b: [6, 1], act: 0 }, moves: 'R', kinds: ['step', 'slide'] },
  { what: 'N6 cube, onto the split tile: nothing', map: ['#i%....'], body: { k: 'C', a: [0, 0], b: [6, 1], act: 0 }, moves: 'R', kinds: ['step', 'slide'] },
  { what: 'N9 cube gliding at the other cube: stops before it, and they rejoin', map: ['#iii#..'], body: { k: 'C', a: [0, 0], b: [4, 0], act: 0 }, moves: 'R', kinds: ['step', 'slide', 'slide', 'rejoin'], to: { k: 'H', x: 3, y: 0 } },
  { what: 'N9 the other cube right behind the first ice cell: no slide, they rejoin', map: ['#i#....'], body: { k: 'C', a: [0, 0], b: [2, 0], act: 0 }, moves: 'R', kinds: ['step', 'rejoin'], to: { k: 'H', x: 1, y: 0 } },
  { what: 'N10 cube gliding past the other cube: no rejoin on the way', map: ['#iii#..', '..#....'], body: { k: 'C', a: [0, 0], b: [2, 1], act: 0 }, moves: 'R', kinds: ['step', 'slide', 'slide', 'slide'], to: { k: 'C', a: [4, 0], b: [2, 1], act: 0 } },
  { what: 'N10 cube coming to a stop beside the other: they rejoin', map: ['#ii#...', '...#...'], body: { k: 'C', a: [0, 0], b: [3, 1], act: 0 }, moves: 'R', kinds: ['step', 'slide', 'slide', 'rejoin'], to: { k: 'V', x: 3, y: 0 } },
  { what: 'N11 rejoining with both halves on ice: a rejoin is not a landing, so no slide', map: ['#iii#..'], body: { k: 'C', a: [0, 0], b: [3, 0], act: 0 }, moves: 'R', kinds: ['step', 'slide', 'rejoin'], to: { k: 'H', x: 2, y: 0 } },
  // Sandstone holds everything while it is whole, and landing on it does nothing.
  { what: 'sandstone, standing: rests', map: ['##c....'], body: { k: 'H', x: 0, y: 0 }, gone: ['0', '0'], moves: 'R', kinds: ['roll'], to: { k: 'S', x: 2, y: 0 } },
  { what: 'sandstone, lying: rests', map: ['#cc....'], body: { k: 'S', x: 0, y: 0 }, gone: ['00', '00'], moves: 'R', kinds: ['roll'], to: { k: 'H', x: 1, y: 0 } },
  { what: 'sandstone, cube: rests', map: ['#c.....'], body: { k: 'C', a: [0, 0], b: [6, 1], act: 0 }, gone: ['0', '0'], moves: 'R', kinds: ['step'] },
  // Leaving it.
  { what: 'sandstone, standing brick leaves: crumbles', map: ['c##....'], body: { k: 'S', x: 0, y: 0 }, gone: ['0', '1'], moves: 'R', kinds: ['roll', 'crumble'], last: { t: 'crumble', at: [0, 0] } },
  { what: 'sandstone, lying brick leaves: both cells crumble, in reading order', map: ['cc#....'], body: { k: 'H', x: 0, y: 0 }, gone: ['00', '11'], moves: 'R', kinds: ['roll', 'crumble', 'crumble'], last: { t: 'crumble', at: [1, 0] } },
  { what: 'N12 cube leaves while the other cube stands on sandstone: only the left cell crumbles', map: ['c#....c'], body: { k: 'C', a: [0, 0], b: [6, 0], act: 0 }, gone: ['00', '10'], moves: 'R', kinds: ['step', 'crumble'] },
  { what: 'N12 an idle cube and a switch leave sandstone whole', map: ['c.....c'], body: { k: 'C', a: [0, 0], b: [6, 0], act: 0 }, gone: ['00', '00'], moves: 'T', kinds: ['switch'] },
  { what: 'N13 a refused step leaves sandstone whole', map: ['cc.....'], body: { k: 'C', a: [0, 0], b: [1, 0], act: 0 }, gone: ['00', '00'], moves: 'R', kinds: ['refused'], outcome: 'refused' },
  { what: 'N14 going back: the sandstone is not there any more', map: ['cc#....'], body: { k: 'H', x: 0, y: 0 }, gone: ['00', '11'], moves: 'RL', kinds: ['roll', 'fall'], outcome: 'fall', last: { t: 'fall', who: 'brick', reason: 'edge', held: [] } },
  { what: 'N14 one end on crumbled sandstone: falls, held by the other end', map: ['.#c#...'], body: { k: 'S', x: 3, y: 0 }, gone: ['1', '1'], moves: 'L', kinds: ['roll', 'fall'], outcome: 'fall', last: { t: 'fall', who: 'brick', reason: 'edge', held: [[1, 0]] } },
  { what: 'N14 cube onto crumbled sandstone: falls', map: ['#c.....'], body: { k: 'C', a: [0, 0], b: [6, 1], act: 0 }, gone: ['1', '1'], moves: 'R', kinds: ['step', 'fall'], outcome: 'fall' },
  { what: 'N15 a fall leaves the sandstone it started from whole', map: ['c......'], body: { k: 'S', x: 0, y: 0 }, gone: ['0', '0'], moves: 'R', kinds: ['roll', 'fall'], outcome: 'fall', to: { k: 'S', x: 0, y: 0 } },
  // Sandstone crumbles last, after everything the landing did.
  { what: 'N16 brick slides off sandstone: the slide, then the crumble', map: ['cii#...'], body: { k: 'S', x: 0, y: 0 }, gone: ['0', '1'], moves: 'R', kinds: ['roll', 'slide', 'crumble'], to: { k: 'H', x: 2, y: 0 } },
  { what: 'N16 cube slides off sandstone', map: ['ci#....'], body: { k: 'C', a: [0, 0], b: [6, 1], act: 0 }, gone: ['0', '1'], moves: 'R', kinds: ['step', 'slide', 'crumble'] },
  { what: 'N17 after a plate', map: ['cco....'], body: { k: 'H', x: 0, y: 0 }, gone: ['00', '11'], moves: 'R', kinds: ['roll', 'plate', 'beam', 'crumble', 'crumble'] },
  { what: 'N17 after a split', map: ['cc%....'], body: { k: 'H', x: 0, y: 0 }, gone: ['00', '11'], moves: 'R', kinds: ['roll', 'split', 'crumble', 'crumble'] },
  { what: 'N17 after a rejoin: the joined brick keeps the sandstone it lies on', map: ['ccc....'], body: { k: 'C', a: [0, 0], b: [2, 0], act: 0 }, gone: ['000', '100'], moves: 'R', kinds: ['step', 'rejoin', 'crumble'], to: { k: 'H', x: 1, y: 0 } },
  { what: 'N18 after a win', map: ['ccG....', '#S.A..#'], body: { k: 'H', x: 0, y: 0 }, gone: ['00', '11'], moves: 'R', kinds: ['roll', 'win', 'crumble', 'crumble'], outcome: 'win' },
];

describe('sandstone and ice: matrix and edge cases (§26)', () => {
  const build = (map: string[]) => {
    const full = map.some((r) => r.includes('S')) ? map : [...map, '#S.A.G#'];
    const y = full.length - 1;
    return lvl(full, {
      legend: {
        A: { type: 'bridge', id: 'A' }, '%': { type: 'split', to: [[0, y], [6, y]] },
        o: { type: 'soft', links: [{ bridge: 'A', mode: 'open' }] }, x: { type: 'firm', links: [{ bridge: 'A', mode: 'open' }] },
      },
      bridges: { A: false },
    });
  };
  it.each(NEW_TILES.map((c) => [c.what, c] as const))('%s', (_what, c) => {
    const L = build(c.map);
    const from: State = { body: c.body, beams: c.beams ?? '0', gone: c.gone?.[0] ?? '' };
    expect(from.gone.length).toBe(L.sandCells.length);
    const before = play(L, from, c.moves.slice(0, -1));
    const r = step(L, before.state, c.moves.at(-1) as Move);
    expect(kinds(r.events)).toEqual(c.kinds);
    expect(r.outcome).toBe(c.outcome ?? 'ok');
    if (c.to) expect(r.state.body).toEqual(c.to);
    if (c.gone) expect(r.state.gone).toBe(c.gone[1]);
    if (c.last) expect(r.events.at(-1)).toEqual(c.last);
    if (r.outcome === 'fall') expect(r.state).toBe(before.state);
  });

  it('slide events join up, cell by cell, from the landing to the stop', () => {
    const L = lvl(['S#iii#G']);
    const r = play(L, initialState(L), 'R');
    const st: State = { body: { k: 'H', x: 0, y: 0 }, beams: '', gone: '' };
    expect(step(L, st, 'R').events).toEqual([
      { t: 'roll', from: { k: 'H', x: 0, y: 0 }, to: { k: 'S', x: 2, y: 0 }, dir: 'R' },
      { t: 'slide', who: 'brick', from: { k: 'S', x: 2, y: 0 }, to: { k: 'S', x: 3, y: 0 }, dir: 'R' },
      { t: 'slide', who: 'brick', from: { k: 'S', x: 3, y: 0 }, to: { k: 'S', x: 4, y: 0 }, dir: 'R' },
      { t: 'slide', who: 'brick', from: { k: 'S', x: 4, y: 0 }, to: { k: 'S', x: 5, y: 0 }, dir: 'R' },
    ]);
    expect(kinds(r.events[0])).toEqual(['roll']); // lying half on floor, half on ice: no slide
  });

  it('N19: split targets can\'t be sandstone or ice', () => {
    for (const ch of ['c', 'i']) {
      expect(() => lvl(['S##%..G', `${ch}.....#`], { legend: { '%': { type: 'split', to: [[0, 1], [6, 1]] } } })).toThrow(/split target/);
    }
  });

  it('sandstone cells are numbered in reading order, start whole, and are part of the state key', () => {
    const L = lvl(['S#c..G', 'c..c..']);
    expect(L.sandCells).toEqual([[2, 0], [0, 1], [3, 1]]);
    const st = initialState(L);
    expect(st.gone).toBe('000');
    expect(stateKey({ ...st, gone: '010' })).not.toBe(stateKey(st));
    expect(initialState(lvl(['S##G'])).gone).toBe('');
  });

  it('N20: the solver sees that crossing twice is impossible, and says which positions are lost', () => {
    const spur = (row: string) => lvl([row, '.#o....'], {
      legend: { A: { type: 'bridge', id: 'A' }, o: { type: 'soft', links: [{ bridge: 'A', mode: 'open' }] } }, bridges: { A: false },
    });
    expect(solve(spur('S##AA#G')).par).toBe(6); // down to the plate and back up the same way
    expect(solve(spur('SccAA#G')).solvable).toBe(false);
    const L = lvl(['S##cc.', '#.####', '#.##.#', '####.#', '.....G']);
    const bad = play(L, initialState(L), 'RRDLU').state;
    expect(solve(L).dead.has(stateKey(bad))).toBe(true);
    expect(nextMove(L, bad)).toBeNull();
  });

  it('the solver gives up politely on a board paved with sandstone, and calls nothing lost on a guess', () => {
    const L = lvl(['Sccccccc', 'cccccccc', 'cccccccc', 'cccccccc', 'cccccccc', 'cccccccG']);
    const s = solve(L, initialState(L), 2000);
    expect(s.capped).toBe(true);
    expect(s.dead.has(stateKey(initialState(L)))).toBe(false);
  });
});

describe('counters with slides (§5)', () => {
  it('a roll that slides is one roll; one that slides into a void is a fall', () => {
    const c = emptyCounters();
    const ok = lvl(['S.G', '#..', 'i..', '#..']), st: State = { body: { k: 'V', x: 0, y: 0 }, beams: '', gone: '' };
    countEvents(c, step(ok, st, 'D').events);
    expect(c).toMatchObject({ rolls: 1, falls: 0 });
    const off = lvl(['S.G', '#..', 'i..']);
    countEvents(c, step(off, st, 'D').events);
    expect(c).toMatchObject({ rolls: 1, falls: 1 });
  });
});
