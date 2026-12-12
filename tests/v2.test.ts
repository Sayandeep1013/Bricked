// The v2 core systems (GAME_PLAN §20–§25): saves, sessions, medals, achievements, level codes,
// the generator and the daily puzzle. Chapter levels are only used through LEVELS, never pinned here.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LEVELS } from '../levels';
import {
  type DailyState, type ProgressV2, DEFAULT_PROGRESS, DEFAULT_SETTINGS,
  cleanName, exportCode, importCode, loadAll, mergeProgress, migrateProgress, migrateSettings, resetAll, saveProgress, saveSettings,
} from '../src/app/store';
import { type AttemptEnd, ACHIEVEMENTS, checkAchievements } from '../src/core/achievements';
import { decodeLevel, encodeLevel } from '../src/core/codec';
import { emptyCounters } from '../src/core/counters';
import {
  applyDailyResult, currentStreak, dailyLevel, dailyNumber, dailyRef, dayIndex, playableDailies, shareLine,
} from '../src/core/daily';
import { TEMPLATE_COUNT, generateLevel, templateLevel } from '../src/core/generate';
import { type LevelDef, initialState, parseLevel } from '../src/core/level';
import { type AttemptFacts, medalCount, medalsFor, mergeRecord } from '../src/core/medals';
import { checkLevel } from '../src/core/quality';
import { clearSession, loadSession, replayState, saveSession } from '../src/core/session';
import { solve } from '../src/core/solver';
import { play } from '../src/core/step';

const stored = vi.hoisted(() => new Map<string, string>());
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async ({ key }: { key: string }) => ({ value: stored.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => { stored.set(key, value); },
  },
}));

const local = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => local.get(k) ?? null,
  setItem: (k: string, v: string) => { local.set(k, v); },
  removeItem: (k: string) => { local.delete(k); },
});
beforeEach(() => { stored.clear(); local.clear(); });

const facts = (o: Partial<AttemptFacts> = {}): AttemptFacts =>
  ({ moves: 10, par: 10, undos: 0, hints: 0, restarts: 0, rewinds: 0, watched: false, ...o });

describe('level codes', () => {
  const padded = (def: LevelDef) => { const w = Math.max(...def.map.map((r) => r.length)); return def.map.map((r) => r.padEnd(w, '.')); };
  const same = (def: LevelDef) => {
    const back = decodeLevel(encodeLevel(def));
    expect(back).not.toBeNull();
    expect(back!.map).toEqual(padded(def));
    expect(back!.legend ?? {}).toEqual(def.legend ?? {});
    expect(back!.bridges ?? {}).toEqual(def.bridges ?? {});
    expect(back!.name).toBe(def.name);
    expect(back!.par).toBe(def.par);
  };
  const busy: LevelDef = {
    id: 'T', name: 'Busy', par: 9, solution: '', shortest: 0,
    map: ['S#%AB', '#o#x', '##g#G'],
    legend: {
      A: { type: 'bridge', id: 'A' }, B: { type: 'bridge', id: 'long id' },
      o: { type: 'soft', links: [{ bridge: 'A', mode: 'toggle' }, { bridge: 'long id', mode: 'close' }] },
      x: { type: 'firm', links: [] },
      '%': { type: 'split', to: [[0, 2], [3, 2]] },
    },
    bridges: { A: true, 'long id': false },
  };

  it.each(LEVELS.map((d) => [d.id, d] as const))('%s survives the round trip', (_id, def) => same(def));
  it('keeps every link mode, beams that start in, long bridge ids and short rows', () => same(busy));

  it('is short enough to paste', () => {
    for (const def of LEVELS) expect(encodeLevel(def).length).toBeLessThan(200);
  });

  it('refuses any single mistyped character', () => {
    const code = encodeLevel(LEVELS[0]);
    for (let i = 5; i < code.length; i++) {
      for (const ch of 'Ab3_') if (code[i] !== ch) expect(decodeLevel(code.slice(0, i) + ch + code.slice(i + 1))).toBeNull();
    }
  });

  it('refuses anything that is not a code', () => {
    const code = encodeLevel(LEVELS[0]);
    for (const bad of ['', 'BRK1-', 'BRK1-AAAA', 'hello', 'BRK2-' + code.slice(5), code.slice(0, -4), code + 'AAAA', code.toLowerCase()]) {
      expect(decodeLevel(bad)).toBeNull();
    }
  });

  it('accepts a link and stray line breaks', () => {
    const code = encodeLevel(LEVELS[0]);
    expect(decodeLevel(`https://example.com/bricked/#play=${code}`)?.map).toEqual(LEVELS[0].map);
    expect(decodeLevel(` ${code.slice(0, 12)}\n${code.slice(12)} `)?.map).toEqual(LEVELS[0].map);
  });

  it('cuts names at 24 characters, and will not encode a broken level', () => {
    expect(decodeLevel(encodeLevel({ ...busy, name: 'é'.repeat(40) }))?.name).toBe('é'.repeat(24));
    expect(() => encodeLevel({ ...busy, map: ['S#'] })).toThrow();
  });
});

describe('generator', () => {
  const ranges = [[9, 13], [11, 16], [14, 19], [18, 24]] as const;

  it.each(Array.from({ length: 20 }, (_, i) => i * 7919 + 1))('seed %i: passes the checker, in range, same every time', (seed) => {
    const [minPar, maxPar] = ranges[seed % ranges.length];
    const def = generateLevel(seed, { minPar, maxPar });
    const report = checkLevel(def);
    expect(report.findings.filter((f) => !f.pass)).toEqual([]);
    expect(report.pass).toBe(true);
    expect(def.par).toBeGreaterThanOrEqual(minPar);
    expect(def.par).toBeLessThanOrEqual(maxPar);

    const L = parseLevel(def), s = solve(L);
    expect([s.par, s.shortest]).toEqual([def.par, def.shortest]);
    expect(s.shortest).toBeLessThanOrEqual(3);
    expect(play(L, initialState(L), def.solution).outcome).toBe('win');
    expect(L.W).toBeLessThanOrEqual(9);
    expect(L.H).toBeLessThanOrEqual(7);

    expect(generateLevel(seed, { minPar, maxPar })).toEqual(def);
  });

  it('every fallback template passes the checker, whichever way it is mirrored', () => {
    for (let n = 0; n < TEMPLATE_COUNT; n++) {
      const t = templateLevel(n, `template-${n}`, 'Template');
      expect(t, `template ${n}`).not.toBeNull();
      expect(checkLevel(t!).pass).toBe(true);
    }
  });
});

describe('daily puzzle', () => {
  // If one of these fails, the generator or the checker changed, and players on the old and the new
  // version would get different puzzles on the same day. Update them only on purpose.
  it.each([
    ['2026-12-12', ['.....###', '.....A##', '...#G##o', '....##..', '.A##.##.', '#######.', 'S###.##.'], 'RRULDLURRRUURLURRDLL'],
    ['2026-12-14', ['gg#Sg##', 'ggg#G..', '##g#...', '.g.....', '.#.....'], 'LDDLURDRUR'],
    ['2026-12-16', ['##.G...S', '###A...#', '####...#', 'x##.%###'], 'DDLLDTLDDURRRU'],
  ])('%s is always this level', (date, map, solution) => {
    const def = dailyLevel(`daily:${date}`);
    expect(def.map).toEqual(map);
    expect(def.solution).toBe(solution);
    expect(def.id).toBe(`daily:${date}`);
    expect(dailyLevel(`daily:${date}`)).toBe(def); // cached
  });

  it('names days in UTC and numbers them from 2026-12-01', () => {
    expect(dailyRef(new Date('2026-12-12T23:59:59Z'))).toBe('daily:2026-12-12');
    expect(dailyRef(new Date('2026-12-13T00:30:00+02:00'))).toBe('daily:2026-12-12');
    expect(dailyNumber('daily:2026-12-01')).toBe(1);
    expect(dailyNumber('daily:2027-01-11')).toBe(42);
    expect(dayIndex('daily:2026-02-30')).toBeNaN();
    expect(dayIndex('daily:soon')).toBeNaN();
  });

  it('offers today and the seven days before, but nothing before the first puzzle', () => {
    const all = playableDailies('daily:2026-12-12');
    expect(all).toHaveLength(8);
    expect([all[0], all[7]]).toEqual(['daily:2026-12-12', 'daily:2026-12-05']);
    expect(playableDailies('daily:2026-12-02')).toEqual(['daily:2026-12-02', 'daily:2026-12-01']);
  });

  const none: DailyState = { lastSolved: null, streak: 0, best: 0, results: {} };
  const r = { moves: 12, par: 12, flawless: true, time: 60 };
  const solved = (d: DailyState, day: string, today = day, res = r) => applyDailyResult(d, `daily:${day}`, res, `daily:${today}`);

  it('counts days in a row, and each day once', () => {
    const a = solved(none, '2026-12-10');
    expect([a.streak, a.best, a.lastSolved]).toEqual([1, 1, '2026-12-10']);
    expect(solved(a, '2026-12-10').streak).toBe(1);
    const b = solved(a, '2026-12-11');
    expect([b.streak, b.best, b.lastSolved]).toEqual([2, 2, '2026-12-11']);
    expect(none.results).toEqual({}); // the old state is left alone
  });

  it('starts again after a gap and keeps the best streak', () => {
    const d = solved(solved(solved(none, '2026-12-08'), '2026-12-09'), '2026-12-11');
    expect([d.streak, d.best]).toEqual([1, 2]);
  });

  it('crosses a month and a year', () => {
    expect(solved(solved(none, '2026-12-31'), '2027-01-01').streak).toBe(2);
  });

  it('records a past daily without touching the streak', () => {
    const a = solved(none, '2026-12-11');
    const b = solved(a, '2026-12-09', '2026-12-12');
    expect([b.streak, b.best, b.lastSolved]).toEqual([1, 1, '2026-12-11']);
    expect(b.results['2026-12-09']).toEqual(r);
    expect(solved(a, '2026-12-04', '2026-12-12')).toBe(a); // too old
    expect(solved(a, '2026-12-13', '2026-12-12')).toBe(a); // not out yet
    expect(applyDailyResult(a, 'daily:soon', r, 'daily:2026-12-12')).toBe(a);
  });

  it('keeps the best result of a day', () => {
    const a = solved(none, '2026-12-12', '2026-12-12', { moves: 14, par: 12, flawless: false, time: 50 });
    const b = solved(a, '2026-12-12');
    expect(b.results['2026-12-12']).toEqual(r);
    const c = solved(b, '2026-12-12', '2026-12-12', { moves: 12, par: 12, flawless: false, time: 30 });
    expect(c.results['2026-12-12']).toEqual({ ...r, time: 30 });
    expect(solved(c, '2026-12-12', '2026-12-12', { moves: 20, par: 12, flawless: false, time: 5 }).results['2026-12-12']).toEqual({ ...r, time: 30 });
  });

  it('shows a streak only while it is still alive', () => {
    const d = solved(solved(none, '2026-12-10'), '2026-12-11');
    expect(currentStreak(d, 'daily:2026-12-11')).toBe(2);
    expect(currentStreak(d, 'daily:2026-12-12')).toBe(2);
    expect(currentStreak(d, 'daily:2026-12-13')).toBe(0);
    expect(currentStreak(none, 'daily:2026-12-13')).toBe(0);
  });

  it('writes the share line', () => {
    expect(shareLine('daily:2027-01-11', { moves: 12, par: 12, flawless: false }, 5)).toBe('Bricked Daily #42 · 12/12 · 🟥🟥⬜ · 🔥5');
    expect(shareLine('daily:2027-01-11', { moves: 14, par: 12, flawless: false }, 0)).toBe('Bricked Daily #42 · 14/12 · 🟥⬜⬜');
    expect(shareLine('daily:2026-12-12', { moves: 12, par: 12, flawless: true }, 1)).toBe('Bricked Daily #12 · 12/12 · 🟥🟥🟥 · 🔥1');
  });
});

describe('medals', () => {
  it('gives flawless only for a clean solve at par', () => {
    expect(medalsFor(facts())).toEqual({ solved: true, par: true, flawless: true });
    expect(medalsFor(facts({ moves: 11 }))).toEqual({ solved: true, par: false, flawless: false });
    for (const help of [{ undos: 1 }, { hints: 1 }, { restarts: 1 }, { rewinds: 1 }, { watched: true }]) {
      expect(medalsFor(facts(help))).toEqual({ solved: true, par: true, flawless: false });
    }
  });

  it('keeps the best of every attempt', () => {
    const a = mergeRecord(undefined, facts({ moves: 14 }), 40);
    expect(a).toEqual({ best: 14, medals: { solved: true, par: false, flawless: false }, bestTime: 40 });
    const b = mergeRecord(a, facts(), 55);
    expect(b).toEqual({ best: 10, medals: { solved: true, par: true, flawless: true }, bestTime: 40 });
    expect(mergeRecord(b, facts({ moves: 20, undos: 3 }), 90)).toEqual(b);
  });

  it('counts them all', () => {
    const p = migrateProgress(null);
    expect(medalCount(p)).toBe(0);
    p.levels.L01 = mergeRecord(undefined, facts(), 9);
    p.levels.C01 = mergeRecord(undefined, facts({ undos: 1 }), 9);
    expect(medalCount(p)).toBe(5);
  });
});

describe('achievements', () => {
  const end = (o: Partial<AttemptEnd> = {}): AttemptEnd =>
    ({ kind: 'win', ref: 'L05', facts: facts(), counters: emptyCounters(), time: 60, firstMoveFell: false, hour: 12, ...o });
  const after = (change: (p: ProgressV2) => void, e: AttemptEnd | null = null) => {
    const p = migrateProgress(null);
    change(p);
    return checkAchievements(p, e);
  };
  const nothing = () => {};

  it('has 23, each with its own id and title', () => {
    expect(ACHIEVEMENTS).toHaveLength(23);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(23);
    expect(new Set(ACHIEVEMENTS.map((a) => a.title)).size).toBe(23);
    expect(ACHIEVEMENTS.filter((a) => a.hidden).map((a) => a.id)).toEqual(['good-brick']);
  });

  it('gives a new player nothing, and nothing twice', () => {
    expect(after(nothing)).toEqual([]);
    expect(after(nothing, end())).toEqual([]);
    expect(after((p) => { p.photos = 10; })).toEqual(['tourist']);
    expect(after((p) => { p.photos = 10; p.achievements.tourist = '2026-12-12'; })).toEqual([]);
  });

  it('reads the saved totals', () => {
    expect(after((p) => { p.totals.falls = 49; })).toEqual([]);
    expect(after((p) => { p.totals.falls = 50; })).toEqual(['lemming']);
    expect(after((p) => { p.totals.beamMoves = 200; })).toEqual(['bridge-troll']);
    expect(after((p) => { p.petted = 10; })).toEqual(['good-brick']);
  });

  it('reads the attempt', () => {
    expect(after(nothing, end({ kind: 'leave', firstMoveFell: true }))).toEqual(['butterfingers']);
    expect(after(nothing, end({ counters: { ...emptyCounters(), switches: 10 } }))).toEqual(['ambidextrous']);
    expect(after(nothing, end({ counters: { ...emptyCounters(), falls: 9 } }))).toEqual(['nine-lives']);
    expect(after(nothing, end({ time: 19 }))).toEqual(['speed-brick']);
    expect(after(nothing, end({ time: 19, kind: 'leave' }))).toEqual([]);
    expect(after(nothing, end({ time: 19, ref: 'custom:abc' }))).toEqual([]);
    expect(after(nothing, end({ ref: 'daily:2026-12-12', hour: 3 }))).toEqual(['night-owl']);
    expect(after(nothing, end({ ref: 'daily:2026-12-12', hour: 4 }))).toEqual([]);
  });

  it('wants three flawless dailies on consecutive days', () => {
    const days = (list: [string, boolean][]) => after((p) => {
      for (const [date, flawless] of list) p.daily.results[date] = { moves: 9, par: 9, flawless, time: 1 };
    });
    expect(days([['2026-12-30', true], ['2027-01-01', true], ['2026-12-31', true]])).toEqual(['hat-trick']);
    expect(days([['2026-12-10', true], ['2026-12-11', false], ['2026-12-12', true], ['2026-12-13', true]])).toEqual([]);
  });

  it('knows a finished chapter, a spotless one, and a monk', () => {
    const finish = (f: AttemptFacts, hints: number) => (p: ProgressV2) => {
      for (const l of LEVELS) {
        p.levels[l.id] = mergeRecord(undefined, f, 60);
        p.stats[l.id] = { ...emptyCounters(), hints };
      }
    };
    expect(after(finish(facts(), 0)).sort()).toEqual(['cutting-the-mustard', 'first-roll', 'monk', 'spotless']);
    expect(after(finish(facts({ hints: 1 }), 1)).sort()).toEqual(['cutting-the-mustard', 'first-roll']);
  });
});

describe('migration', () => {
  it('turns v1 settings into v2', () => {
    expect(migrateSettings({ sound: false, music: false, haptics: false, reduceMotion: null, classic: true }))
      .toEqual({ ...DEFAULT_SETTINGS, effects: 0, music: 0, haptics: 'off', reduceMotion: 'system', classic: true });
    expect(migrateSettings({ sound: true, music: true, haptics: true, reduceMotion: true, classic: false }))
      .toEqual({ ...DEFAULT_SETTINGS, reduceMotion: 'on' });
    expect(migrateSettings({ reduceMotion: false }).reduceMotion).toBe('off');
  });

  it('leaves v2 settings alone, keeps unknown keys and repairs bad values', () => {
    const s = { ...DEFAULT_SETTINGS, master: 10, theme: 'night' as const, later: { a: 1 } };
    expect(migrateSettings(s)).toEqual(s);
    expect(migrateSettings({ ...DEFAULT_SETTINGS, master: 900, music: 'loud', theme: 'beige', ghost: 1 }))
      .toEqual({ ...DEFAULT_SETTINGS, master: 100 });
  });

  it('turns v1 progress into v2 without losing anything', () => {
    const [a, b] = LEVELS;
    const stats = { [a.id]: { ...emptyCounters(), rolls: 7, hints: 2 } };
    const totals = { ...emptyCounters(), rolls: 99, falls: 3 };
    const p = migrateProgress({ solved: { [a.id]: a.par, [b.id]: b.par + 3, X99: 5 }, stats, totals });
    expect(p.levels).toEqual({
      [a.id]: { best: a.par, medals: { solved: true, par: true, flawless: false } },
      [b.id]: { best: b.par + 3, medals: { solved: true, par: false, flawless: false } },
      X99: { best: 5, medals: { solved: true, par: false, flawless: false } },
    });
    expect(p.stats).toEqual(stats);
    expect(p.totals).toEqual(totals);
    expect({ ...p, levels: {}, stats: {}, totals: emptyCounters() }).toEqual(DEFAULT_PROGRESS);
    expect(migrateProgress(p)).toEqual(p); // doing it again changes nothing
  });

  it('falls back to defaults on junk and keeps what still makes sense', () => {
    for (const junk of [null, undefined, 5, 'x', [], {}, { v: 2 }, { v: 2, levels: 3, daily: [], custom: {} }]) {
      expect(migrateProgress(junk)).toEqual(DEFAULT_PROGRESS);
      expect(migrateSettings(junk).master).toBe(80);
    }
    const p = migrateProgress({
      v: 2, levels: { L01: { best: 4 }, L02: 'no', L03: { best: -1 } }, stats: { L01: { rolls: 6, falls: 'x' } },
      daily: { lastSolved: 'yesterday', streak: 3, results: { '2026-12-12': { moves: 9, par: 9 }, nope: { moves: 1, par: 1 } } },
      custom: [{ id: 'a', code: 'BRK1-x' }, { id: 1 }, null], photos: 2.5,
    });
    expect(Object.keys(p.levels)).toEqual(['L01']);
    expect(p.totals.rolls).toBe(6); // rebuilt from the levels, because the stored totals are missing
    expect(p.daily).toEqual({ lastSolved: null, streak: 3, best: 3, results: { '2026-12-12': { moves: 9, par: 9, flawless: false, time: 0 } } });
    expect(p.custom).toEqual([{ id: 'a', name: '', code: 'BRK1-x', par: 0, createdAt: '' }]);
    expect(p.photos).toBe(2);
  });
});

describe('storage', () => {
  it('loads a v1 save, and gets back what it saves', async () => {
    const [a] = LEVELS;
    stored.set('bricked.settings', JSON.stringify({ sound: false, music: true, haptics: true, reduceMotion: null, classic: false }));
    stored.set('bricked.progress', JSON.stringify({ solved: { [a.id]: a.par }, stats: {}, totals: emptyCounters() }));
    const { settings, progress } = await loadAll();
    expect(settings.effects).toBe(0);
    expect(progress.levels[a.id].best).toBe(a.par);
    await Promise.all([saveSettings({ ...settings, skin: 'toast' }), saveProgress({ ...progress, photos: 4 })]);
    const again = await loadAll();
    expect(again.settings.skin).toBe('toast');
    expect(again.progress).toEqual({ ...progress, photos: 4 });
  });

  it('survives text that is not JSON', async () => {
    stored.set('bricked.settings', '{oops');
    stored.set('bricked.progress', 'undefined');
    expect(await loadAll()).toEqual({ settings: DEFAULT_SETTINGS, progress: DEFAULT_PROGRESS });
  });

  it('never hands out the shared defaults', async () => {
    const { progress } = await loadAll();
    progress.levels.L01 = mergeRecord(undefined, facts(), 1);
    progress.totals.falls = 9;
    expect(DEFAULT_PROGRESS.levels).toEqual({});
    expect(DEFAULT_PROGRESS.totals.falls).toBe(0);
  });

  it('exports a code that imports again, and refuses a damaged one', () => {
    const p = migrateProgress({ v: 2, photos: 3, levels: { L01: { best: 4, medals: { par: true } } }, custom: [{ id: 'a', name: 'Brücke 🧱', code: 'x' }] });
    const s = { ...DEFAULT_SETTINGS, theme: 'mint' as const };
    const code = exportCode(p, s);
    expect(code.startsWith('BRKSAVE-')).toBe(true);
    expect(importCode(code)).toEqual({ progress: p, settings: s });
    expect(importCode(` ${code.slice(0, 30)}\n${code.slice(30)}`)).toEqual({ progress: p, settings: s });
    for (const bad of ['', 'BRKSAVE-', code.slice(0, -2), code.replace('BRKSAVE-', 'BRK1-'), `${code.slice(0, 40)}${code[40] === 'A' ? 'B' : 'A'}${code.slice(41)}`]) {
      expect(importCode(bad)).toBeNull();
    }
  });

  it('brings a copy back without losing anything on either side', () => {
    const here = migrateProgress({ v: 2, photos: 2, began: '2026-12-12', brickName: 'Rusty', totals: { falls: 5, rolls: 9 }, custom: [{ id: 'a', name: 'A', code: 'x' }],
      levels: { L01: { best: 6, medals: {}, bestTime: 9 }, L02: { best: 5, medals: { par: true } } },
      daily: { lastSolved: '2026-12-14', streak: 1, best: 3, results: { '2026-12-14': { moves: 9, par: 9, flawless: false, time: 4 } } } });
    const there = migrateProgress({ v: 2, photos: 7, began: '2026-12-20', totals: { falls: 2, rolls: 30 }, custom: [{ id: 'b', name: 'same', code: 'x' }, { id: 'c', name: 'C', code: 'y' }],
      levels: { L01: { best: 4, medals: { par: true, flawless: true }, bestTime: 20 }, L03: { best: 8, medals: {} } }, finished: { 1: '2026-12-30' },
      daily: { lastSolved: '2026-12-13', streak: 8, best: 8, results: { '2026-12-14': { moves: 11, par: 9, flawless: false, time: 4 }, '2026-12-13': { moves: 9, par: 9, flawless: true, time: 4 } } } });
    const m = mergeProgress(here, there);
    expect(m.levels.L01).toEqual({ best: 4, medals: { solved: true, par: true, flawless: true }, bestTime: 9 });
    expect(Object.keys(m.levels).sort()).toEqual(['L01', 'L02', 'L03']);
    expect([m.totals.falls, m.totals.rolls, m.photos, m.began, m.brickName]).toEqual([5, 30, 7, '2026-12-12', 'Rusty']);
    expect([m.daily.streak, m.daily.best, m.daily.results['2026-12-14'].moves]).toEqual([1, 8, 9]);
    expect(m.custom.map((l) => l.id)).toEqual(['a', 'c']);
    expect(m.finished).toEqual({ 1: '2026-12-30' });
    expect(mergeProgress(m, m)).toEqual(m);
    expect(mergeProgress(migrateProgress(null), there)).toEqual(there);
  });

  it('falls back to the spare save when the current one cannot be read', async () => {
    await saveProgress({ ...migrateProgress(null), photos: 4 });
    await loadAll(); // opening the app keeps a spare
    localStorage.setItem('CapacitorStorage.bricked.progress', '{"v":2,"pho');
    expect((await loadAll()).progress.photos).toBe(4);
  });

  it('keeps names short and printable', () => {
    expect(cleanName('  Sir\n Rolls  ')).toBe('Sir Rolls');
    expect(cleanName('<b>Brickbert the Third')).toBe('bBrickbert the');
    expect(cleanName('   ')).toBe('');
  });

  it('resets everything, the level in progress included', async () => {
    saveSession({ ref: 'L02', moves: 'R', counters: emptyCounters(), time: 1, usedHelp: false, savedAt: '' });
    await saveProgress({ ...migrateProgress(null), photos: 8 });
    expect(await resetAll()).toEqual({ settings: DEFAULT_SETTINGS, progress: DEFAULT_PROGRESS });
    expect((await loadAll()).progress.photos).toBe(0);
    expect(loadSession()).toBeNull();
  });
});

describe('session', () => {
  const s = { ref: 'L07', moves: 'RDU', counters: { ...emptyCounters(), rolls: 3 }, time: 12.5, usedHelp: true, savedAt: '2026-12-12T10:00:00Z' };

  it('saves, loads and clears', () => {
    expect(loadSession()).toBeNull();
    saveSession(s);
    expect(loadSession()).toEqual(s);
    clearSession();
    expect(loadSession()).toBeNull();
  });

  it('ignores a damaged one', () => {
    for (const bad of ['{', '5', '[]', '{}', JSON.stringify({ ...s, moves: 'RXQ' }), JSON.stringify({ ...s, ref: 7 })]) {
      local.set('bricked.session', bad);
      expect(loadSession()).toBeNull();
    }
    local.set('bricked.session', JSON.stringify({ ref: 'L01', moves: '' }));
    expect(loadSession()).toEqual({ ref: 'L01', moves: '', counters: emptyCounters(), time: 0, usedHelp: false, savedAt: '' });
  });

  it.each(LEVELS.map((d) => [d.id, d] as const))('%s: replaying part of the solution gives the same state as playing it', (_id, def) => {
    const L = parseLevel(def);
    expect(replayState(L, '')).toEqual(initialState(L));
    for (const n of [1, def.par >> 1, def.par - 1]) {
      const moves = def.solution.slice(0, n);
      expect(replayState(L, moves)).toEqual(play(L, initialState(L), moves).state);
    }
  });

  it('gives null when a move no longer works', () => {
    const L = parseLevel({ id: 'T', name: 'T', par: 2, solution: 'RR', shortest: 1, map: ['S##G'] });
    expect(replayState(L, 'R')?.body).toEqual({ k: 'H', x: 1, y: 0 });
    expect(replayState(L, 'RR')).toBeNull(); // the win ends the level, so it is never saved
    expect(replayState(L, 'U')).toBeNull(); // falls
    expect(replayState(L, 'T')).toBeNull(); // refused: nothing to switch
    expect(replayState(L, 'RQ')).toBeNull();
  });
});
