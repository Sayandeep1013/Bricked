// Tile guide content: one card per idea, each with a tiny demo level and the moves it plays.
// Every script was checked with the reference rules (claude-workspace/level-lab/rules.mjs):
// falls rewind in soft mode, so a failing move is shown and the script carries on from before it.
// `|` in a script means: pause, reset to the start, play on (used to show a wrong try, then the right one).
import { CHAPTER2 } from '../../levels';
import type { LegendEntry, LevelDef } from '../core/level';

export type Topic = 'roll' | 'goal' | 'glass' | 'soft' | 'bridge' | 'firm' | 'close' | 'flip' | 'split' | 'rejoin' | 'fall' | 'sand' | 'ice';

export interface TopicCard {
  title: string;
  /** Short label used on "Works with" chips. */
  chip: string;
  /** 1–3 short sentences: what it does and how it meets the other tiles. */
  lines: string[];
  /** The topics it interacts with (shown as chips). */
  chips: Topic[];
  /** The demo board. par/solution/shortest are the solver's real answers for it. */
  def: LevelDef;
  /** The moves the demo plays (R L D U T, and `|` = reset and continue). */
  script: string;
}

const soft = (bridge: string, mode: 'open' | 'close' | 'toggle'): LegendEntry => ({ type: 'soft', links: [{ bridge, mode }] });
const firm = (bridge: string): LegendEntry => ({ type: 'firm', links: [{ bridge, mode: 'open' }] });
const beam = (id: string): LegendEntry => ({ type: 'bridge', id });

export const TOPICS: Record<Topic, TopicCard> = {
  roll: {
    title: 'Rolling',
    chip: 'Rolling',
    lines: [
      'Swipe to tip the brick over one of its edges.',
      'Standing, it falls flat across two tiles. Lying, it rolls sideways or stands back up.',
    ],
    chips: ['goal', 'fall'],
    // lie down, roll sideways, stand up on the goal
    def: { id: 'guide-roll', name: 'Rolling', map: ['S###', '###G'], par: 3, solution: 'RDR', shortest: 1 },
    script: 'RDR',
  },
  goal: {
    title: 'The goal',
    chip: 'Goal',
    lines: [
      'Stand the brick upright on the goal and it sinks home.',
      'Lying across it does nothing: it is just another tile.',
    ],
    chips: ['roll', 'split'],
    // lie across the goal (nothing), back off, come round and stand on it
    def: { id: 'guide-goal', name: 'The goal', map: ['S#G', '###', '###'], par: 4, solution: 'DRRU', shortest: 1 },
    script: 'RLDRRU',
  },
  fall: {
    title: 'Edges',
    chip: 'Edges',
    lines: [
      'Roll off an edge and the brick tips over and falls.',
      'Nothing is lost: the move rewinds, and you try another way.',
    ],
    chips: ['roll', 'bridge', 'glass'],
    // tip over the edge of the short ledge, rewind, then roll home
    def: { id: 'guide-fall', name: 'Edges', map: ['S##G', '#...'], par: 2, solution: 'RR', shortest: 1 },
    script: 'DRR',
  },
  glass: {
    title: 'Glass',
    chip: 'Glass',
    lines: [
      'Lying flat is safe: your weight is spread over two tiles.',
      'Stand on it and it cracks. Single halves are light enough to cross it.',
    ],
    chips: ['roll', 'split', 'fall'],
    // stand on the glass (crack, rewind), then step down a row and cross it lying
    def: { id: 'guide-glass', name: 'Glass', map: ['S##g...', '.###g#G'], par: 5, solution: 'RDRRR', shortest: 1 },
    script: 'RRDRRR',
  },
  soft: {
    title: 'Soft plate',
    chip: 'Soft plate',
    lines: [
      'Anything that lands on it presses it: standing, lying, or a single half.',
      'Each press moves the bridges it is linked to.',
    ],
    chips: ['bridge', 'firm', 'split'],
    // one end of the lying brick lands on the plate: the beam slides in
    def: {
      id: 'guide-soft', name: 'Soft plate', map: ['S#oAA#G'],
      legend: { o: soft('A', 'open'), A: beam('A') }, bridges: { A: false },
      par: 4, solution: 'RRRR', shortest: 1,
    },
    script: 'RRRR',
  },
  bridge: {
    title: 'Bridges',
    chip: 'Bridge',
    lines: [
      'A bridge slot holds you only while its beam is in. Out, you fall through.',
      'Plates slide the beams in and out.',
    ],
    chips: ['soft', 'firm', 'flip', 'fall'],
    // stand on the empty slot (fall, rewind), press the plate, come back and cross
    def: {
      id: 'guide-bridge', name: 'Bridges', map: ['S##AA#G', '.#o....'],
      legend: { o: soft('A', 'open'), A: beam('A') }, bridges: { A: false },
      par: 6, solution: 'RDURRR', shortest: 1,
    },
    script: 'RRDURRR',
  },
  firm: {
    title: 'Firm plate',
    chip: 'Firm plate',
    lines: [
      'It needs your full weight: only a standing brick presses it.',
      'Lying across it, or a single half on it, does nothing.',
    ],
    chips: ['soft', 'bridge', 'split'],
    // lie across the plate (nothing), fall through the slot, then come round and stand on it
    def: {
      id: 'guide-firm', name: 'Firm plate', map: ['S#xAAG', '###...', '###...'],
      legend: { x: firm('A'), A: beam('A') }, bridges: { A: false },
      par: 6, solution: 'DRRURR', shortest: 1,
    },
    script: 'RRLDRRURR',
  },
  close: {
    title: 'Closing plate',
    chip: 'Closing',
    lines: [
      'Some plates shut a bridge instead of opening it. The arrow on the plate points down.',
      'Mind the order: the last plate you press has the final word.',
    ],
    chips: ['soft', 'firm', 'bridge', 'flip'],
    // press the plate (the beam slides out), fall through the gap; then leave the plate alone and cross
    def: {
      id: 'guide-close', name: 'Closing plate', map: ['S##AA#G', '.k#....'],
      legend: { k: soft('A', 'close'), A: beam('A') }, bridges: { A: true },
      par: 4, solution: 'RRRR', shortest: 1,
    },
    script: 'RDUR|RRRR',
  },
  flip: {
    title: 'Toggle plate',
    chip: 'Toggle',
    lines: [
      'Every press flips the bridge: in if it was out, out if it was in.',
      'Press it twice and you are back where you started. Two arrows mark it.',
    ],
    chips: ['soft', 'firm', 'bridge', 'close'],
    // press (in), press again (out), fall through, press once more and cross
    def: {
      id: 'guide-flip', name: 'Toggle plate', map: ['S#tAA#G'],
      legend: { t: soft('A', 'toggle'), A: beam('A') }, bridges: { A: false },
      par: 4, solution: 'RRRR', shortest: 1,
    },
    script: 'RLRRLRRRR',
  },
  split: {
    title: 'Split tile',
    chip: 'Split',
    lines: [
      'Stand on it and the brick parts into two halves that glide to their marks.',
      'Tap a half, or press Tab, to choose which one moves. Halves can’t win alone.',
    ],
    chips: ['rejoin', 'glass', 'soft', 'goal'],
    // split, switch to the right half, walk it over the goal (nothing) to meet the other, stand up
    def: {
      id: 'guide-split', name: 'Split tile', map: ['S##%...', '.......', '.##G##.'],
      legend: { '%': { type: 'split', to: [[1, 2], [5, 2]] } },
      par: 6, solution: 'RRRRRL', shortest: 1,
    },
    script: 'RRTLLLR',
  },
  rejoin: {
    title: 'Rejoining',
    chip: 'Rejoin',
    lines: [
      'When the halves stand side by side, they snap back into a lying brick.',
      'Where and which way they meet decides where you can roll next.',
    ],
    chips: ['split', 'goal', 'fall'],
    // wrong: they meet across the shaft and the brick tips off; right: they meet along it
    def: {
      id: 'guide-rejoin', name: 'Rejoining', map: ['S##%..', '...###', '.....#', '.....G'],
      legend: { '%': { type: 'split', to: [[3, 1], [5, 2]] } },
      par: 5, solution: 'RRRRD', shortest: 1,
    },
    script: 'RRRTUD|RRRRD',
  },
  sand: {
    title: 'Sandstone',
    chip: 'Sandstone',
    lines: [
      'Sandstone holds you once. Roll off it and it crumbles away.',
      'There is no going back the same way, unless you undo.',
    ],
    chips: ['roll', 'ice', 'split'],
    // cross it, try to go back (nothing there), carry on to the goal
    def: { id: 'guide-sand', name: 'Sandstone', map: ['Scc###G'], par: 4, solution: 'RRRR', shortest: 1 },
    script: 'RRLRR',
  },
  ice: {
    title: 'Ice',
    chip: 'Ice',
    lines: [
      'With nothing but ice under it, the brick keeps sliding the way it was going.',
      'It stops as soon as any part of it reaches another tile.',
    ],
    chips: ['roll', 'sand', 'glass'],
    // slide the length of the ice, catch the floor, stand up on the goal
    def: { id: 'guide-ice', name: 'Ice', map: ['Siiii#G'], par: 2, solution: 'RR', shortest: 1 },
    script: 'RR',
  },
};

/** Teaching order (the order of GAME_PLAN §8, §26 and §32). */
export const ALL_TOPICS: readonly Topic[] = ['roll', 'goal', 'fall', 'glass', 'soft', 'bridge', 'firm', 'close', 'split', 'rejoin', 'sand', 'ice', 'flip'];

/** The first Chapter 2 level with this map character. */
const firstWith = (ch: string) => CHAPTER2.find((l) => l.map.some((r) => r.includes(ch)))?.id ?? '';

/** Where each idea first appears. */
const FIRST_SEEN: Record<string, Topic[]> = {
  L01: ['roll', 'goal'],
  L02: ['fall'], // L02's straight-at-it try ends off the edge: the first fall most players meet
  L05: ['glass'],
  L07: ['soft', 'bridge'],
  L08: ['firm'],
  L09: ['close'],
  L11: ['split'],
  L12: ['rejoin'],
  [firstWith('c')]: ['sand'],
  [firstWith('i')]: ['ice'],
  M01: ['flip'],
};

/** The topics a level introduces for the first time (empty for most levels). */
export function topicsFor(levelId: string): Topic[] {
  return [...(FIRST_SEEN[levelId] ?? [])];
}
