// Three medals per level (GAME_PLAN §22): solved, at par, flawless.
import type { LevelRecord, ProgressV2 } from '../app/store';

/** What happened in one attempt. `watched`: the player used "watch it solved". */
export interface AttemptFacts { moves: number; par: number; undos: number; hints: number; restarts: number; rewinds: number; watched: boolean }

/** The medals of an attempt that ended in a win. */
export function medalsFor(f: AttemptFacts): { solved: boolean; par: boolean; flawless: boolean } {
  const par = f.moves <= f.par;
  return { solved: true, par, flawless: par && !f.undos && !f.hints && !f.restarts && !f.rewinds && !f.watched };
}

/** The best of the old record and this win: medals are never lost. */
export function mergeRecord(prev: LevelRecord | undefined, f: AttemptFacts, time: number): LevelRecord {
  const m = medalsFor(f), old = prev?.medals;
  const times = [prev?.bestTime, time].filter((t): t is number => t !== undefined && t > 0);
  return {
    best: prev ? Math.min(prev.best, f.moves) : f.moves,
    medals: { solved: true, par: m.par || !!old?.par, flawless: m.flawless || !!old?.flawless },
    ...(times.length ? { bestTime: Math.min(...times) } : {}),
  };
}

/** All medals over all levels. */
export function medalCount(p: ProgressV2): number {
  return Object.values(p.levels).reduce((n, { medals: m }) => n + Number(m.solved) + Number(m.par) + Number(m.flawless), 0);
}
