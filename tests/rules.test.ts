// The rules of GAME_PLAN §4: roll table, the body × tile matrix of §4.6, and edge cases E1–E17.
import { describe, expect, it } from 'vitest';
import { type Brick, type Dir, type State, roll } from '../src/core/grid';
import { type LevelDef, initialState, parseLevel } from '../src/core/level';
import { type GameEvent, step } from '../src/core/step';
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
    const st: State = { body: { k: 'C', a: [0, 2], b: [1, 2], act: 0 }, beams: '' };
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
