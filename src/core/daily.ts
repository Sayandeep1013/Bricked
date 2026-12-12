// The daily puzzle (GAME_PLAN §23): one level per UTC date, the streak, and the line to share.
// `DailyState.lastSolved` and the keys of `results` are plain dates ('2026-12-12'); refs carry the
// 'daily:' prefix. Every function that takes a ref also accepts the plain date.
import type { DailyState } from '../app/store';
import { generateLevel, hashString } from './generate';
import type { LevelDef } from './level';

const PREFIX = 'daily:';
const DAY_MS = 86_400_000;
const FIRST_DAY = Date.UTC(2026, 11, 1) / DAY_MS;
/** How far back a daily can still be played. */
export const REPLAY_DAYS = 7;

/** Par range by weekday, Sunday first: gentle on Monday, longest at the weekend. */
const PAR: readonly (readonly [number, number])[] = [[18, 24], [9, 13], [10, 14], [11, 16], [12, 17], [14, 19], [18, 24]];

export const dailyRef = (d: Date = new Date()): string => PREFIX + d.toISOString().slice(0, 10);
export const dailyDate = (ref: string): string => (ref.startsWith(PREFIX) ? ref.slice(PREFIX.length) : ref);

/** Days since 1970 for a ref or a date, or NaN if it isn't a real date. */
export function dayIndex(ref: string): number {
  const date = dailyDate(ref);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const ms = Date.parse(`${date}T00:00:00Z`);
  // Some engines roll 02-30 over into March, so the date has to survive the trip back.
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date ? ms / DAY_MS : NaN;
}

export const dailyNumber = (ref: string): number => dayIndex(ref) - FIRST_DAY + 1;

const cache = new Map<string, LevelDef>();

/** The level of that day. Treat it as read-only: the same object is handed out every time. */
export function dailyLevel(ref: string): LevelDef {
  const date = dailyDate(ref);
  let def = cache.get(date);
  if (!def) {
    const day = dayIndex(ref);
    const [minPar, maxPar] = PAR[Number.isNaN(day) ? 1 : new Date(day * DAY_MS).getUTCDay()];
    def = { ...generateLevel(hashString(`bricked-daily-${date}`), { minPar, maxPar }), id: PREFIX + date };
    cache.set(date, def);
  }
  return def;
}

/** Today's ref and the ones before it that can still be played, newest first. */
export function playableDailies(today: string = dailyRef()): string[] {
  const day = dayIndex(today);
  return Array.from({ length: REPLAY_DAYS + 1 }, (_, i) => day - i)
    .filter((d) => d >= FIRST_DAY)
    .map((d) => dailyRef(new Date(d * DAY_MS)));
}

/** The streak to show: it is only still alive if today's or yesterday's puzzle was solved. */
export function currentStreak(d: DailyState, today: string = dailyRef()): number {
  const since = d.lastSolved ? dayIndex(today) - dayIndex(d.lastSolved) : NaN;
  return since === 0 || since === 1 ? d.streak : 0;
}

/**
 * Record a solved daily. Only today's puzzle moves the streak; one from the last 7 days just keeps its
 * best result, and any other ref changes nothing. `today` is there for tests, and for a puzzle that was
 * opened before midnight: pass the ref it was opened as, and it still counts for that day.
 */
export function applyDailyResult(
  d: DailyState, ref: string, r: { moves: number; par: number; flawless: boolean; time: number }, today: string = dailyRef(),
): DailyState {
  const age = dayIndex(today) - dayIndex(ref);
  if (!(age >= 0 && age <= REPLAY_DAYS)) return d; // also catches NaN
  const date = dailyDate(ref);
  const old = d.results[date];
  let best = { moves: r.moves, par: r.par, flawless: r.flawless, time: r.time };
  if (old && old.moves < r.moves) best = old;
  else if (old && old.moves === r.moves) best = { ...old, flawless: old.flawless || r.flawless, time: Math.min(old.time, r.time) };
  const next: DailyState = { ...d, results: { ...d.results, [date]: best } };
  if (age > 0 || d.lastSolved === date) return next;
  next.streak = currentStreak(d, date) + 1;
  next.best = Math.max(d.best, next.streak);
  next.lastSolved = date;
  return next;
}

/** e.g. `Bricked Daily #42 · 14/12 · 🟥🟥⬜ · 🔥5`: moves/par, then solved, at par, flawless, then the streak. */
export function shareLine(ref: string, r: { moves: number; par: number; flawless: boolean }, streak: number): string {
  const medals = [true, r.moves <= r.par, r.flawless].map((m) => (m ? '🟥' : '⬜')).join('');
  return `Bricked Daily #${dailyNumber(ref)} · ${r.moves}/${r.par} · ${medals}${streak > 0 ? ` · 🔥${streak}` : ''}`;
}
