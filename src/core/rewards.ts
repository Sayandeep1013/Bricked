// What medals buy (GAME_PLAN §33). One list, so the skins, the trails, the bar on the result card and
// the gift all agree. Pure: no rendering, no storage.
import { CHAPTERS } from '../../levels';

export const ALL_MEDALS = CHAPTERS.reduce((n, c) => n + c.levels.length * 3, 0);

export interface Gift { medals: number; kind: 'skin' | 'trail'; id: string; name: string }
/** In the order they are earned. Marble and Sushi have rules of their own (skins.ts). */
export const GIFTS: readonly Gift[] = [
  { medals: 5, kind: 'skin', id: 'domino', name: 'Domino' },
  { medals: 10, kind: 'skin', id: 'toast', name: 'Toast' },
  { medals: 15, kind: 'skin', id: 'glass', name: 'Glass brick' },
  { medals: 20, kind: 'skin', id: 'tofu', name: 'Tofu' },
  { medals: 25, kind: 'skin', id: 'ice', name: 'Ice' },
  { medals: 30, kind: 'trail', id: 'petals', name: 'Petals' },
  { medals: 35, kind: 'skin', id: 'gold', name: 'Gold bar' },
  { medals: 42, kind: 'skin', id: 'chocolate', name: 'Chocolate' },
  { medals: 50, kind: 'trail', id: 'bubbles', name: 'Bubbles' },
  { medals: 60, kind: 'skin', id: 'honeycomb', name: 'Honeycomb' },
  { medals: 72, kind: 'trail', id: 'stardust', name: 'Stardust' },
  { medals: 85, kind: 'skin', id: 'watermelon', name: 'Watermelon' },
  { medals: 100, kind: 'trail', id: 'paint', name: 'Wet paint' },
  { medals: 115, kind: 'skin', id: 'galaxy', name: 'Galaxy' },
  { medals: 135, kind: 'skin', id: 'disco', name: 'Disco' },
  { medals: 150, kind: 'trail', id: 'comet', name: 'Comet' },
  { medals: Math.max(ALL_MEDALS, 151), kind: 'skin', id: 'diamond', name: 'Diamond' },
];

/** The gift being worked towards, and how far along: `from` is the medals the last one took. Null when all are won. */
export function nextGift(medals: number): { gift: Gift; from: number; left: number } | null {
  const i = GIFTS.findIndex((g) => g.medals > medals);
  return i < 0 ? null : { gift: GIFTS[i], from: i ? GIFTS[i - 1].medals : 0, left: GIFTS[i].medals - medals };
}
/** Gifts won by going from `before` to `after` medals. */
export const giftsBetween = (before: number, after: number): Gift[] => GIFTS.filter((g) => g.medals > before && g.medals <= after);
