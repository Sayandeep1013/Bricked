// What badges have in common (GAME_PLAN §33.1): which rank a level has, how large each is, and their colours.
// The pictures are in badgeLevels.ts and badgeDeeds.ts, the shapes of the badges themselves in badge.ts.
//
// Every badge keeps to three colours: its field, cream, and one accent.

/** Heraldic colours, as fired clay and glaze would give them: deep, and never neon. */
export const PAINT = {
  r: '#C63C2C', // brick
  y: '#E3AC2E', // mustard
  c: '#F3E6C6', // cream
  g: '#1F5740', // bottle green
  i: '#8CC7A6', // mint
  n: '#1E3358', // navy
  s: '#86BBD8', // sky
  p: '#4A2750', // plum
  a: '#E5836C', // coral
  q: '#B5AD9F', // stone
  k: '#2B2726', // coal
} as const;
export type Paint = keyof typeof PAINT;

// ---------------------------------------------------------------- ranks

/** The shape says how important it is: a pin, a house badge, a captain, a crest, and the one Head Brick.
 *  Rosettes stand to the side: they are for deeds, never for levels. */
export type Rank = 'class' | 'house' | 'captain' | 'crest' | 'head' | 'rosette';

/** The rank of a level's badge. `levelIndex` is 0-based within its chapter. */
export function rankOf(levelIndex: number, chapterLength: number): 'class' | 'house' | 'captain' {
  if (levelIndex === chapterLength - 1) return 'captain';
  return (levelIndex + 1) % 3 === 0 ? 'house' : 'class';
}

/** Sizes to show the ranks at side by side: what matters more is bigger. */
export const RANK_SIZE: Readonly<Record<Rank, number>> = { class: 0.58, house: 0.82, captain: 0.95, crest: 1.1, head: 1.22, rosette: 0.66 };

// ---------------------------------------------------------------- their colours

/** The one dark colour of each chapter's class badges. */
export const PIN_BASE: readonly Paint[] = ['k', 'n', 'g', 'p'];
/** The larger ranks wear the pin's own colour, and pleats in the same hue, light and dark. Mustard's are the
 *  red of the brick, a step darker: coal pleats look like mourning, and yellow ones belong to the Head Brick. */
export const HUE: readonly { field: string; light: string; dark: string }[] = [
  { field: PAINT.k, light: '#A62F26', dark: '#7F211D' },
  { field: PAINT.n, light: '#37598F', dark: '#274270' },
  { field: PAINT.g, light: '#3B8262', dark: '#2A664B' },
  { field: PAINT.p, light: '#774A8D', dark: '#59346B' },
];

// ---------------------------------------------------------------- rosettes

/** Everyday deeds get one ring of pleats, hard ones two, and rare ones two and a third tail. */
export type Grade = 'everyday' | 'hard' | 'rare';
/** Skill is blue, stubbornness orange, making and exploring green, and the daily purple. */
export type Kind = 'skill' | 'stubborn' | 'making' | 'daily';
export const KIND_PAINT: Readonly<Record<Kind, { light: string; dark: string; field: string }>> = {
  skill: { light: '#3C78B8', dark: '#2A5B94', field: '#1F4A7E' },
  stubborn: { light: '#E5812F', dark: '#C9651E', field: '#A94A16' },
  making: { light: '#4E9A57', dark: '#377D43', field: '#25603A' },
  daily: { light: '#8657B0', dark: '#6A4093', field: '#4E2B73' },
};
