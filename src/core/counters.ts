// Every kind of interaction, counted (GAME_PLAN §5). Counters are fed only from step events and
// from the game's own actions (undo, restart, hint, time), so each interaction is counted exactly once.
import type { GameEvent } from './step';

export const COUNTER_KEYS = [
  'rolls', 'steps', 'switches', 'falls', 'cracks', 'softPresses', 'firmPresses', 'beamMoves',
  'splits', 'rejoins', 'undos', 'restarts', 'hints', 'refused', 'time',
] as const;
export type CounterKey = (typeof COUNTER_KEYS)[number];
export type Counters = Record<CounterKey, number>;

export const COUNTER_LABELS: Record<CounterKey, string> = {
  rolls: 'Rolls', steps: 'Cube steps', switches: 'Switches', falls: 'Falls', cracks: 'Glass cracked',
  softPresses: 'Soft plates pressed', firmPresses: 'Firm plates pressed', beamMoves: 'Bridges moved',
  splits: 'Splits', rejoins: 'Rejoins', undos: 'Undos', restarts: 'Restarts', hints: 'Hints', refused: 'Refused moves',
  time: 'Time',
};

export const emptyCounters = (): Counters =>
  Object.fromEntries(COUNTER_KEYS.map((k) => [k, 0])) as Counters;

/** Count the events of one move. A fall's roll/step didn't land, so it isn't counted as one (§5.2). */
export function countEvents(c: Counters, events: GameEvent[]) {
  const fell = events.some((e) => e.t === 'fall');
  for (const e of events) {
    switch (e.t) {
      case 'roll': if (!fell) c.rolls++; break;
      case 'step': if (!fell) c.steps++; break;
      case 'switch': c.switches++; break;
      case 'refused': c.refused++; break;
      case 'plate': if (!fell) { if (e.kind === 'soft') c.softPresses++; else c.firmPresses++; } break;
      case 'beam': if (!fell) c.beamMoves++; break;
      case 'crack': c.cracks++; break;
      case 'fall': c.falls++; break;
      case 'split': c.splits++; break;
      case 'rejoin': c.rejoins++; break;
      case 'win': break;
    }
  }
}

export function addInto(into: Counters, c: Counters) {
  for (const k of COUNTER_KEYS) into[k] = (into[k] ?? 0) + c[k];
}

export const formatTime = (s: number) => {
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return m ? `${m}:${String(r).padStart(2, '0')}` : `${r}s`;
};
