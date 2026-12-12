// The level in progress (GAME_PLAN §20): saved after every move and rebuilt by replaying the moves.
import { COUNTER_KEYS, type Counters } from './counters';
import type { Move, State } from './grid';
import { type Level, initialState } from './level';
import { step } from './step';

/** ref: 'L07', 'C03', 'daily:2026-12-12' or 'custom:<CustomLevel.id>'. */
export interface Session { ref: string; moves: string; counters: Counters; time: number; usedHelp: boolean; savedAt: string }

const KEY = 'bricked.session';
const MOVES = /^[RLDUT]*$/;

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/** Every counter present and a sane number, whatever was stored. */
export function cleanCounters(raw: unknown): Counters {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(COUNTER_KEYS.map((k) => [k, count(from[k])])) as Counters;
}

// localStorage rather than Preferences: it is synchronous, so it finishes even while the app is being closed.
export function saveSession(s: Session): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode or full */ }
}

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Session> | null;
    if (!s || typeof s.ref !== 'string' || !s.ref || typeof s.moves !== 'string' || !MOVES.test(s.moves)) return null;
    return {
      ref: s.ref, moves: s.moves, counters: cleanCounters(s.counters), time: count(s.time),
      usedHelp: s.usedHelp === true, savedAt: typeof s.savedAt === 'string' ? s.savedAt : '',
    };
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}

/** The state after `moves`, or null if any of them isn't a plain 'ok' move (the level changed since it was saved). */
export function replayState(L: Level, moves: string): State | null {
  if (!MOVES.test(moves)) return null;
  let st = initialState(L);
  for (const m of moves) {
    const r = step(L, st, m as Move);
    if (r.outcome !== 'ok') return null;
    st = r.state;
  }
  return st;
}
