// Achievements (GAME_PLAN §22). Pure checks over the saved progress and the attempt that just ended.
// Call `checkAchievements` after the attempt has been added to the progress (level record, counters,
// daily result), so the totals already include it.
//
// Where the saved data can't say exactly what §22 describes:
//   - Monk: "without the hint button" means the level's lifetime hint count is still 0.
//   - Architect: sharing a code can't be seen from here, so a first level in My levels earns it.
//   - Speed Brick: custom levels don't count, or a two-tile level would do.
import { CHAPTERS, LEVELS } from '../../levels';
import type { LevelRecord, ProgressV2 } from '../app/store';
import type { Counters } from './counters';
import { dayIndex } from './daily';
import type { AttemptFacts } from './medals';

export interface AchievementDef { id: string; title: string; blurb: string; hidden?: boolean; progress?: (p: ProgressV2) => [number, number] }
/** hour: the local hour, 0..23, when the attempt ended. */
export interface AttemptEnd { kind: 'win' | 'leave'; ref: string; facts: AttemptFacts; counters: Counters; time: number; firstMoveFell: boolean; hour: number }

type Count = (p: ProgressV2) => [number, number];
/** Earned either by filling a count in the saved progress, or by something in one attempt. */
type Rule = AchievementDef & ({ progress: Count } | { earned: (e: AttemptEnd) => boolean });

const upTo = (n: number, goal: number): [number, number] => [Math.min(n, goal), goal];
const total = (key: keyof Counters, goal: number): Count => (p) => upTo(p.totals[key], goal);
const inMustard = (p: ProgressV2, has: (r: LevelRecord) => boolean) =>
  upTo(LEVELS.filter((l) => l.id in p.levels && has(p.levels[l.id])).length, LEVELS.length);

/** How many of these chapters' levels are solved. */
const finished = (...chapters: number[]): Count => (p) => {
  const ids = CHAPTERS.filter((c) => chapters.includes(c.id)).flatMap((c) => c.levels.map((l) => l.id));
  return upTo(ids.filter((id) => id in p.levels).length, Math.max(1, ids.length));
};

/** The longest run of consecutive days whose daily was flawless. */
function flawlessRun(p: ProgressV2): number {
  const days = Object.entries(p.daily.results).filter(([, r]) => r.flawless).map(([date]) => dayIndex(date)).sort((a, b) => a - b);
  let best = 0, run = 0;
  days.forEach((d, i) => { run = i && d === days[i - 1] + 1 ? run + 1 : 1; best = Math.max(best, run); });
  return best;
}

const RULES: readonly Rule[] = [
  { id: 'first-roll', title: 'First Roll', blurb: 'Finish the first level.', progress: (p) => upTo('L01' in p.levels ? 1 : 0, 1) },
  { id: 'lemming', title: 'Lemming', blurb: 'Fall 50 times.', progress: total('falls', 50) },
  { id: 'glassblower', title: 'Glassblower', blurb: 'Crack 25 panes of glass.', progress: total('cracks', 25) },
  { id: 'butterfingers', title: 'Butterfingers', blurb: 'Fall on your very first move.', earned: (e) => e.firstMoveFell },
  { id: 'ambidextrous', title: 'Ambidextrous', blurb: 'Switch halves 10 times in one level.', earned: (e) => e.counters.switches >= 10 },
  { id: 'bridge-troll', title: 'Bridge Troll', blurb: 'Move bridges 200 times. No toll.', progress: total('beamMoves', 200) },
  {
    id: 'speed-brick', title: 'Speed Brick', blurb: 'Solve a level at par in under 20 seconds.',
    earned: (e) => e.kind === 'win' && !e.ref.startsWith('custom:') && e.facts.moves <= e.facts.par && e.time < 20,
  },
  {
    id: 'monk', title: 'Monk', blurb: 'Solve 10 levels without ever taking a hint in them.',
    progress: (p) => upTo(Object.keys(p.levels).filter((id) => !p.stats[id]?.hints).length, 10),
  },
  {
    id: 'night-owl', title: 'Night Owl', blurb: 'Play the daily between midnight and four.',
    earned: (e) => e.ref.startsWith('daily:') && e.hour < 4,
  },
  { id: 'hat-trick', title: 'Hat Trick', blurb: 'Three dailies in a row, all flawless.', progress: (p) => upTo(flawlessRun(p), 3) },
  { id: 'regular', title: 'The Regular', blurb: 'Solve the daily seven days running.', progress: (p) => upTo(p.daily.best, 7) },
  { id: 'architect', title: 'Architect', blurb: 'Put a first level in My levels.', progress: (p) => upTo(p.custom.length, 1) },
  { id: 'tourist', title: 'Tourist', blurb: 'Take 10 photos.', progress: (p) => upTo(p.photos, 10) },
  { id: 'rolling-stone', title: 'Rolling Stone', blurb: 'Roll 1,000 times. Still no moss.', progress: total('rolls', 1000) },
  { id: 'couples-therapy', title: 'Couples Therapy', blurb: 'Bring two halves back together 25 times.', progress: total('rejoins', 25) },
  {
    id: 'nine-lives', title: 'Nine Lives', blurb: 'Fall nine times in one level, then solve it anyway.',
    earned: (e) => e.kind === 'win' && e.counters.falls >= 9,
  },
  { id: 'cutting-the-mustard', title: 'Cutting the Mustard', blurb: 'Finish chapter 1.', progress: (p) => inMustard(p, (r) => r.medals.solved) },
  {
    id: 'beachcomber', title: 'Beachcomber', blurb: 'Finish chapter 2, sand in every seam.',
    progress: finished(2),
  },
  { id: 'mint-condition', title: 'Mint Condition', blurb: 'Finish chapter 3. Not a chip on you.', progress: finished(3) },
  { id: 'night-shift', title: 'Night Shift', blurb: 'Finish chapter 4, and then get some sleep.', progress: finished(4) },
  { id: 'brick-by-brick', title: 'Brick by Brick', blurb: 'Solve every level in all four chapters.', progress: finished(1, 2, 3, 4) },
  { id: 'spotless', title: 'Spotless', blurb: 'Every chapter 1 level, flawless.', progress: (p) => inMustard(p, (r) => r.medals.flawless) },
  { id: 'good-brick', title: 'Good Brick', blurb: 'Pet the brick 10 times. It noticed.', hidden: true, progress: (p) => upTo(p.petted, 10) },
];

export const ACHIEVEMENTS: readonly AchievementDef[] = RULES;

/** Ids earned now and not before. `null` checks only what the saved progress shows (a photo, a pet, app start). */
export function checkAchievements(p: ProgressV2, e: AttemptEnd | null): string[] {
  return RULES.filter((r) => {
    if (r.id in p.achievements) return false;
    if ('earned' in r) return !!e && r.earned(e);
    const [have, need] = r.progress(p);
    return have >= need;
  }).map((r) => r.id);
}
