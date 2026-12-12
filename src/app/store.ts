// Settings and progress: shapes, defaults, migration from the first version, and the backup code.
// Nothing here throws on bad data. Every field is checked by itself, so one broken value costs only
// that value and the rest of the save survives.
import { Preferences } from '@capacitor/preferences';
import { LEVELS } from '../../levels';
import { seal, unseal } from '../core/codec';
import { type Counters, addInto, emptyCounters } from '../core/counters';
import { cleanCounters, clearSession } from '../core/session';

export type ThemeId = 'auto' | 'mustard' | 'coral' | 'mint' | 'night';
export type SkinId = 'terracotta' | 'domino' | 'toast' | 'glass' | 'tofu' | 'ice' | 'gold' | 'marble' | 'sushi'
  | 'chocolate' | 'honeycomb' | 'watermelon' | 'galaxy' | 'disco' | 'diamond';
/** What the brick leaves behind it; `trail` says whether it leaves anything. 'dust' is the plain footprint. */
export type TrailStyle = 'dust' | 'petals' | 'bubbles' | 'stardust' | 'paint' | 'comet';

export interface SettingsV2 {
  v: 2;
  /** Volumes, 0..100. */
  master: number; music: number; effects: number;
  musicalMoves: boolean;
  haptics: 'off' | 'gentle' | 'strong';
  theme: ThemeId;
  reduceMotion: 'system' | 'on' | 'off';
  largerText: boolean; highContrast: boolean;
  showMoves: boolean; showPar: boolean;
  trail: boolean; trailStyle: TrailStyle;
  input: 'swipe' | 'pad';
  /** Swipe lock distance: 24 / 18 / 12 px. */
  sensitivity: 'low' | 'normal' | 'high';
  ghost: boolean;
  leftHanded: boolean;
  /** Restart the level on a fall instead of the soft rewind (GAME_PLAN §4.7). */
  classic: boolean;
  hints: 'stuck' | 'always' | 'off';
  confirmLeave: boolean;
  /** Look for a new version when the app opens (the Android app only). */
  updates: boolean;
  /** One notification a day for the daily puzzle, at this local time (GAME_PLAN §38). */
  reminder: boolean; reminderAt: string;
  skin: SkinId;
}

export interface LevelRecord { best: number; medals: { solved: boolean; par: boolean; flawless: boolean }; bestTime?: number }
/** `lastSolved` and the keys of `results` are plain UTC dates: '2026-12-12'. */
export interface DailyState {
  lastSolved: string | null; streak: number; best: number;
  results: Record<string, { moves: number; par: number; flawless: boolean; time: number }>;
}
export interface CustomLevel { id: string; name: string; code: string; par: number; createdAt: string; best?: number }
export interface ProgressV2 {
  v: 2;
  /** By level id: L01…, C01… */
  levels: Record<string, LevelRecord>;
  stats: Record<string, Counters>; totals: Counters;
  /** Achievement id → ISO date it was unlocked. */
  achievements: Record<string, string>;
  daily: DailyState; custom: CustomLevel[]; photos: number; petted: number;
  /** The first day of play, and the day each chapter (1…) was finished: '2026-12-12' (GAME_PLAN §34). */
  began: string | null; finished: Record<string, string>;
  /** What the player calls their brick; null until asked, '' if they'd rather not say. */
  brickName: string | null;
}
export const NAME_MAX = 14;
/** A name fit to print: one line, trimmed, short. */
export const cleanName = (s: string) => [...s.replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, NAME_MAX).join('');

export const DEFAULT_SETTINGS: SettingsV2 = {
  v: 2, master: 80, music: 60, effects: 80, musicalMoves: true, haptics: 'gentle', theme: 'auto', reduceMotion: 'system',
  largerText: false, highContrast: false, showMoves: true, showPar: true, trail: true, trailStyle: 'dust', input: 'swipe', sensitivity: 'normal',
  ghost: true, leftHanded: false, classic: false, hints: 'stuck', confirmLeave: false, updates: true, reminder: false, reminderAt: '19:00', skin: 'terracotta',
};
/** Read-only. For a fresh save that can be changed, use `migrateProgress(null)`. */
export const DEFAULT_PROGRESS: ProgressV2 = {
  v: 2, levels: {}, stats: {}, totals: emptyCounters(), achievements: {},
  daily: { lastSolved: null, streak: 0, best: 0, results: {} }, custom: [], photos: 0, petted: 0,
  began: null, finished: {}, brickName: null,
};

// ---------------------------------------------------------------------------------------------------
// Checking values

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Raw => (isObj(v) ? v : {});
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const whole = (v: unknown) => (isNum(v) && v > 0 ? Math.floor(v) : 0);
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const oneOf = <T extends string>(v: unknown, all: readonly T[], or: T): T => all.find((x) => x === v) ?? or;
/** Keep the entries of an object that `read` can make sense of. */
const entries = <T>(v: unknown, read: (value: unknown, key: string) => T | null): Record<string, T> =>
  Object.fromEntries(Object.entries(obj(v)).flatMap(([k, x]): [string, T][] => {
    const r = read(x, k);
    return r === null ? [] : [[k, r]];
  }));

const THEMES: readonly ThemeId[] = ['auto', 'mustard', 'coral', 'mint', 'night'];
const SKIN_IDS: readonly SkinId[] = ['terracotta', 'domino', 'toast', 'glass', 'tofu', 'ice', 'gold', 'marble', 'sushi',
  'chocolate', 'honeycomb', 'watermelon', 'galaxy', 'disco', 'diamond'];
const TRAIL_STYLES: readonly TrailStyle[] = ['dust', 'petals', 'bubbles', 'stardust', 'paint', 'comet'];

// ---------------------------------------------------------------------------------------------------
// Migration. Pure, and safe on anything JSON.parse can return, including null.

/**
 * Any stored settings → v2. The first version used booleans ({ sound, music, haptics, reduceMotion,
 * classic }), so a boolean in one of those fields is an old value. Unknown keys are kept.
 */
export function migrateSettings(raw: unknown): SettingsV2 {
  const { sound, ...s } = obj(raw);
  const d = DEFAULT_SETTINGS;
  const volume = (v: unknown, or: number) => (isNum(v) ? Math.min(100, Math.max(0, v)) : or);
  const flag = (v: unknown, or: boolean) => (typeof v === 'boolean' ? v : or);
  return {
    ...s,
    v: 2,
    master: volume(s.master, d.master),
    music: s.music === false ? 0 : volume(s.music, d.music),
    effects: sound === false ? 0 : volume(s.effects, d.effects),
    musicalMoves: flag(s.musicalMoves, d.musicalMoves),
    haptics: s.haptics === false ? 'off' : oneOf(s.haptics, ['off', 'gentle', 'strong'], d.haptics),
    theme: oneOf(s.theme, THEMES, d.theme),
    reduceMotion: s.reduceMotion === true ? 'on' : s.reduceMotion === false ? 'off' : oneOf(s.reduceMotion, ['system', 'on', 'off'], d.reduceMotion),
    largerText: flag(s.largerText, d.largerText),
    highContrast: flag(s.highContrast, d.highContrast),
    showMoves: flag(s.showMoves, d.showMoves),
    showPar: flag(s.showPar, d.showPar),
    trail: flag(s.trail, d.trail),
    trailStyle: oneOf(s.trailStyle, TRAIL_STYLES, d.trailStyle),
    input: oneOf(s.input, ['swipe', 'pad'], d.input),
    sensitivity: oneOf(s.sensitivity, ['low', 'normal', 'high'], d.sensitivity),
    ghost: flag(s.ghost, d.ghost),
    leftHanded: flag(s.leftHanded, d.leftHanded),
    classic: flag(s.classic, d.classic),
    hints: oneOf(s.hints, ['stuck', 'always', 'off'], d.hints),
    confirmLeave: flag(s.confirmLeave, d.confirmLeave),
    updates: flag(s.updates, d.updates),
    reminder: flag(s.reminder, d.reminder),
    reminderAt: typeof s.reminderAt === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.reminderAt) ? s.reminderAt : d.reminderAt,
    skin: oneOf(s.skin, SKIN_IDS, d.skin),
  };
}

/** v1 kept only the best move count: whether that was at par can be worked out, flawless can't. */
function recordFromV1(solved: unknown, id: string): LevelRecord | null {
  const best = whole(solved);
  if (!best) return null;
  const par = LEVELS.find((l) => l.id === id)?.par;
  return { best, medals: { solved: true, par: par !== undefined && best <= par, flawless: false } };
}

function cleanRecord(v: unknown): LevelRecord | null {
  const r = obj(v), m = obj(r.medals), best = whole(r.best);
  if (!best) return null;
  return {
    best,
    medals: { solved: true, par: m.par === true, flawless: m.flawless === true },
    ...(isNum(r.bestTime) && r.bestTime > 0 ? { bestTime: r.bestTime } : {}),
  };
}

/** Any stored progress → a fresh v2 object: v1 ({ solved, stats, totals }) is converted, v2 is checked. */
export function migrateProgress(raw: unknown): ProgressV2 {
  const p = obj(raw), d = obj(p.daily);
  const stats = entries(p.stats, (c) => (isObj(c) ? cleanCounters(c) : null));
  const totals = cleanCounters(p.totals);
  // Totals are the sum of the levels, so they can be rebuilt if they are the part that broke.
  if (!isObj(p.totals)) for (const c of Object.values(stats)) addInto(totals, c);
  return {
    v: 2,
    levels: p.v === 2 ? entries(p.levels, cleanRecord) : entries(p.solved, recordFromV1),
    stats,
    totals,
    achievements: entries(p.achievements, (when) => (typeof when === 'string' ? when : null)),
    daily: {
      lastSolved: isDate(d.lastSolved) ? d.lastSolved : null,
      streak: whole(d.streak),
      best: Math.max(whole(d.best), whole(d.streak)),
      results: entries(d.results, (v, date) => {
        const r = obj(v), moves = whole(r.moves), par = whole(r.par);
        return isDate(date) && moves && par ? { moves, par, flawless: r.flawless === true, time: isNum(r.time) ? Math.max(0, r.time) : 0 } : null;
      }),
    },
    custom: (Array.isArray(p.custom) ? p.custom : []).flatMap((v): CustomLevel[] => {
      const c = obj(v), best = whole(c.best);
      if (typeof c.id !== 'string' || typeof c.code !== 'string') return [];
      return [{
        id: c.id, name: typeof c.name === 'string' ? c.name : '', code: c.code, par: whole(c.par),
        createdAt: typeof c.createdAt === 'string' ? c.createdAt : '', ...(best ? { best } : {}),
      }];
    }),
    photos: whole(p.photos),
    petted: whole(p.petted),
    began: isDate(p.began) ? p.began : null,
    finished: entries(p.finished, (when) => (isDate(when) ? when : null)),
    brickName: typeof p.brickName === 'string' ? cleanName(p.brickName) : null,
  };
}

// ---------------------------------------------------------------------------------------------------
// Storage

const SETTINGS_KEY = 'bricked.settings';
const PROGRESS_KEY = 'bricked.progress';
/** The progress as it was when the app last opened, in case the current one can't be read. */
const SPARE_KEY = 'bricked.progress.spare';

async function read(key: string): Promise<unknown> {
  try {
    const { value } = await Preferences.get({ key });
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

async function write(key: string, value: unknown): Promise<void> {
  try { await Preferences.set({ key, value: JSON.stringify(value) }); } catch { /* storage unavailable */ }
}

export async function loadAll(): Promise<{ settings: SettingsV2; progress: ProgressV2 }> {
  const [settings, progress] = await Promise.all([read(SETTINGS_KEY), read(PROGRESS_KEY)]);
  if (isObj(progress)) void write(SPARE_KEY, progress);
  return { settings: migrateSettings(settings), progress: migrateProgress(isObj(progress) ? progress : await read(SPARE_KEY)) };
}
export const saveSettings = (s: SettingsV2): Promise<void> => write(SETTINGS_KEY, s);
export const saveProgress = (p: ProgressV2): Promise<void> => write(PROGRESS_KEY, p);

/** Back to a new game: settings, progress and the level in progress. */
export async function resetAll(): Promise<{ settings: SettingsV2; progress: ProgressV2 }> {
  const fresh = { settings: migrateSettings(null), progress: migrateProgress(null) };
  clearSession();
  await Promise.all([saveSettings(fresh.settings), saveProgress(fresh.progress), write(SPARE_KEY, fresh.progress)]);
  return fresh;
}

// ---------------------------------------------------------------------------------------------------
// Two saves into one (GAME_PLAN §38): the best of both, so bringing a copy back can never cost a medal.

const best = <T extends number>(a: T | undefined, b: T | undefined, pick: (...n: number[]) => number) =>
  (a === undefined ? b : b === undefined ? a : pick(a, b)) as T;
const join = <T>(a: Record<string, T>, b: Record<string, T>, both: (x: T, y: T) => T): Record<string, T> => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = k in a ? both(a[k], v) : v;
  return out;
};
/** Counters may share history, so adding them up would count it twice: keep the larger of each. */
const larger = (a: Counters, b: Counters): Counters =>
  Object.fromEntries(Object.entries(a).map(([k, v]) => [k, Math.max(v, b[k as keyof Counters] ?? 0)])) as unknown as Counters;
const earlier = (x: string, y: string) => (x < y ? x : y);

export function mergeProgress(a: ProgressV2, b: ProgressV2): ProgressV2 {
  const [last, older] = (a.daily.lastSolved ?? '') >= (b.daily.lastSolved ?? '') ? [a.daily, b.daily] : [b.daily, a.daily];
  return {
    v: 2,
    levels: join(a.levels, b.levels, (x, y) => {
      const bestTime = best(x.bestTime, y.bestTime, Math.min);
      return {
        best: Math.min(x.best, y.best),
        medals: { solved: true, par: x.medals.par || y.medals.par, flawless: x.medals.flawless || y.medals.flawless },
        ...(bestTime === undefined ? {} : { bestTime }),
      };
    }),
    stats: join(a.stats, b.stats, larger),
    totals: larger(a.totals, b.totals),
    achievements: join(a.achievements, b.achievements, earlier),
    daily: {
      lastSolved: last.lastSolved,
      streak: last.lastSolved === older.lastSolved ? Math.max(a.daily.streak, b.daily.streak) : last.streak,
      best: Math.max(a.daily.best, b.daily.best),
      results: join(a.daily.results, b.daily.results, (x, y) => ({ ...(x.moves <= y.moves ? x : y), flawless: x.flawless || y.flawless })),
    },
    custom: [...a.custom.map((l) => {
      const twin = b.custom.find((x) => x.code === l.code);
      return twin?.best !== undefined && (l.best === undefined || twin.best < l.best) ? { ...l, best: twin.best } : l;
    }), ...b.custom.filter((l) => !a.custom.some((x) => x.id === l.id || x.code === l.code))],
    photos: Math.max(a.photos, b.photos),
    petted: Math.max(a.petted, b.petted),
    began: a.began && b.began ? earlier(a.began, b.began) : a.began ?? b.began,
    finished: join(a.finished, b.finished, earlier),
    brickName: a.brickName || b.brickName || (a.brickName ?? b.brickName),
  };
}

// ---------------------------------------------------------------------------------------------------
// Backup code

const SAVE_PREFIX = 'BRKSAVE-';

export function exportCode(p: ProgressV2, s: SettingsV2): string {
  return SAVE_PREFIX + seal(new TextEncoder().encode(JSON.stringify({ p, s })));
}

/** Null unless the code is complete and undamaged. Doesn't save anything. */
export function importCode(code: string): { progress: ProgressV2; settings: SettingsV2 } | null {
  try {
    const text = code.replace(/\s+/g, '');
    const data = text.startsWith(SAVE_PREFIX) ? unseal(text.slice(SAVE_PREFIX.length)) : null;
    if (!data) return null;
    const save = obj(JSON.parse(new TextDecoder().decode(data)));
    if (!isObj(save.p) || !isObj(save.s)) return null;
    return { progress: migrateProgress(save.p), settings: migrateSettings(save.s) };
  } catch {
    return null;
  }
}
