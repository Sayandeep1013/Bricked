// The game's small talk (GAME_PLAN §31), all in one place so it keeps one voice: warm, a little dry,
// never pushy, never mean about a mistake. Rules, instructions and errors live with their screens and
// stay plain. Everything under FACTS is true; check before adding one.

/** Real ones, about bricks and the things in this game. Short enough for two lines on a small phone. */
export const FACTS: readonly string[] = [
  'A brick standing on its end is called a soldier. Wide side out, it’s a sailor.',
  'A brick laid with its long side showing is called a stretcher.',
  'The dent in the top of a brick is called a frog.',
  'Red bricks are red because there is iron in the clay.',
  'The oldest bricks we know of were mud, about 10,000 years ago.',
  'Some Ming dynasty mortar had sticky rice in it. It still holds.',
  'Most bricks are about twice as long as they are wide. So is yours.',
  'Toast lands butter side down because tables are the wrong height.',
  'A domino can knock over one half as big again as itself.',
  'Glass isn’t a slow liquid. Old windows were just made uneven.',
  'The very top of ice is almost liquid. That’s why you slide.',
  'Sandstone is sand that stayed put for a very, very long time.',
  'The city of Petra was carved straight into sandstone cliffs.',
  'A standard big gold bar weighs about 12.4 kilos. Lift with your knees.',
  'The Empire State Building has about ten million bricks in it.',
  'Six 2×4 Lego bricks fit together in 915,103,765 ways.',
];

/** True too, about the game itself. */
export const GAME_NOTES: readonly string[] = [
  'A computer has solved every level here. It didn’t enjoy the view.',
  'There are no lives to run out of. Roll away.',
  'Every fall ends with an undo. Real bricks get no such deal.',
  'Standing on one tile, lying on two. That’s the whole trick.',
  'Rumour has it the brick likes a gentle tap.',
  'Stuck? Put it down for a minute. The brick isn’t going anywhere.',
];

const last = new Map<readonly string[], string>();
/** One at random, but never the same one twice running. */
export function pick(from: readonly string[], random: () => number = Math.random): string {
  const pool = from.length > 1 ? from.filter((x) => x !== last.get(from)) : from;
  const got = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  last.set(from, got);
  return got;
}

const SMALL_TALK = [...FACTS, ...GAME_NOTES];
/** A fact or a thought, for a quiet moment. */
export const smallTalk = () => pick(SMALL_TALK);

// ---------------------------------------------------------------- the main menu

export interface Visit { solved: number; medals: number; totalMedals: number; streak: number; hour: number; daysAway: number }

/** The first line of a visit. */
export function greeting(v: Visit): string {
  if (!v.solved) return 'This is a brick. It would like to be in that hole.';
  if (v.medals >= v.totalMedals) return 'Every medal there is. The brick has nothing left to teach you.';
  if (v.daysAway >= 3) return pick(BACK);
  if (v.streak >= 3) return `${v.streak} dailies in a row. The brick is starting to expect you.`;
  if (v.hour < 4) return pick(LATE);
  if (v.hour < 8) return pick(EARLY);
  return smallTalk();
}
const BACK = ['Welcome back. The brick hasn’t moved an inch.', 'Oh, hello again. Everything is where you left it.'];
const LATE = ['Still up? The brick won’t tell.', 'One more level, then bed. Probably.'];
const EARLY = ['Up early. The brick was already standing.', 'Good morning. A gentle roll to start the day?'];

// ---------------------------------------------------------------- the result card

export interface Outcome {
  moves: number; par: number; falls: number; undos: number; hints: number;
  flawless: boolean; watched: boolean;
  /** The best before this one, or null. */
  prevBest: number | null;
}

const TITLES = {
  flawless: ['Not a scratch', 'Spotless', 'Textbook', 'Smooth as clay'],
  par: ['Right on par', 'Exactly right', 'Neatly done'],
  near: ['So close to par', 'Home safe', 'Nicely rolled'],
  far: ['Home at last', 'Made it', 'The scenic route'],
  falls: ['Still standing', 'Worth the bruises', 'Up you get'],
};

const kindOf = (o: Outcome): keyof typeof TITLES =>
  o.flawless && !o.falls ? 'flawless' : o.moves <= o.par ? 'par' : o.falls >= 5 ? 'falls' : o.moves - o.par <= 3 ? 'near' : 'far';

export const resultTitle = (o: Outcome) => (o.watched ? 'Solved' : pick(TITLES[kindOf(o)]));

const NOTES = {
  flawless: ['No falls, no undos, no help. Did you even blink?', 'The brick would like your autograph.', 'It can’t be done in fewer. People have checked. Well, a computer has.'],
  par: ['Not one roll wasted.', 'That’s as short as it gets.', 'The brick felt very well looked after.'],
  far: ['You saw more of the level than most.', 'The brick enjoyed the walk.', 'Every tile deserves a visit.'],
};

/** One line about how it went. The specific ones come first; the rest only when nothing stands out. */
export function resultNote(o: Outcome): string {
  const over = o.moves - o.par;
  if (o.watched) return 'Now that you’ve seen it, fancy a go yourself?';
  // Flawless allows falls (GAME_PLAN §22), so a bumpy one is never told it had none.
  if (o.flawless) return o.falls ? `Flawless, ${o.falls === 1 ? 'one tumble' : `${o.falls} tumbles`} and all. Falls don’t count against you.` : pick(NOTES.flawless);
  if (o.prevBest !== null && o.moves < o.prevBest) {
    const n = o.prevBest - o.moves;
    return `${n === 1 ? 'One roll' : `${n} rolls`} better than last time.`;
  }
  if (o.falls >= 10) return `${o.falls} falls, and you still got up. That’s the spirit.`;
  if (over <= 0 && o.hints) return 'At par, with a little help from a friend.';
  if (over <= 0 && o.undos + o.falls > 0) return 'At par. Now once more without the wobble?';
  if (over <= 0) return pick(NOTES.par);
  if (over === 1) return 'One roll over par. It’s in there somewhere.';
  if (over <= 3) return `Just ${over} rolls over par. There’s a shortcut hiding.`;
  if (o.falls >= 5) return `${o.falls} falls. Gravity says hello.`;
  return pick(NOTES.far);
}

// ---------------------------------------------------------------- along the way

const FALLS: Record<number, string> = {
  4: 'Four falls. The brick is fine. It’s a brick.',
  8: 'Eight falls. Gravity is having a lovely day.',
  13: 'Thirteen. Lucky for some. A hint might be luckier.',
  21: 'Twenty-one falls. We admire the commitment.',
  34: 'Thirty-four. Maybe a cup of tea, then back to it?',
};
/** After this many falls in one level, or null for most. `hints`: whether a hint can be offered. */
export const fallNote = (falls: number, hints: boolean): string | null =>
  (falls === 13 && !hints ? 'Thirteen falls. Lucky for some.' : FALLS[falls] ?? null);

export const CHAPTER_LINES: Record<string, string> = {
  Mustard: 'Fifteen ways to get a brick into a hole.',
  Coral: 'Sand, ice, and good reasons to look before you roll.',
  Mint: 'Bridges that can’t make up their minds.',
  Night: 'Every tile you know, out after dark.',
};
export const CHAPTER_DONE: Record<string, string> = {
  Mustard: 'That’s all of Mustard. The brick is very proud, in its way.',
  Coral: 'That’s all of Coral. There’s sand in everything now.',
  Mint: 'That’s all of Mint. Last one out, flip the switch.',
  Night: 'That’s the whole game. Goodnight, brick.',
};

// ---------------------------------------------------------------- stats, in other words

/** A real brick is about 10 cm wide and moves one or one and a half widths a roll: 13 cm, roughly. */
const METRES_PER_ROLL = 0.13;
const TEA_SECONDS = 4 * 60;
const FAR: readonly [metres: number, text: string][] = [
  [8849, 'Farther than Everest is tall'], [828, 'Farther than the Burj Khalifa is tall'], [330, 'Farther than the Eiffel Tower is tall'],
  [105, 'Longer than a football pitch'], [25, 'Longer than a swimming pool'],
];

export function inOtherWords(t: { rolls: number; falls: number; time: number; undos: number }): string[] {
  const out: string[] = [];
  const m = t.rolls * METRES_PER_ROLL;
  if (m >= 1) {
    const what = FAR.find(([far]) => m >= far)?.[1];
    out.push(`A real brick would have rolled about ${m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`}.${what ? ` ${what}.` : ''}`);
  }
  const tea = Math.floor(t.time / TEA_SECONDS);
  if (tea >= 1) out.push(`Time enough to brew ${tea === 1 ? 'one cup of tea' : `${tea.toLocaleString('en')} cups of tea`}.`);
  if (t.rolls >= 30) out.push(t.falls ? `${t.falls.toLocaleString('en')} ${t.falls === 1 ? 'fall' : 'falls'}, and not one chipped corner.` : 'No falls at all. Suspicious.');
  if (t.undos >= 20) out.push(`${t.undos.toLocaleString('en')} undos. Second thoughts are free here.`);
  return out;
}
