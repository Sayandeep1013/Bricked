import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../levels';
import { CHAPTER_DONE, CHAPTER_LINES, FACTS, GAME_NOTES, fallNote, greeting, inOtherWords, type Outcome, pick, resultNote, resultTitle, type Visit } from '../src/ui/words';

const visit = (o: Partial<Visit> = {}): Visit => ({ solved: 5, medals: 9, totalMedals: 81, streak: 0, hour: 14, daysAway: 0, ...o });
const win = (o: Partial<Outcome> = {}): Outcome => ({ moves: 12, par: 10, falls: 0, undos: 0, hints: 0, flawless: false, watched: false, prevBest: null, ...o });

describe('small talk', () => {
  it('fits on two lines, in one voice: no shouting, straight quotes or dashes', () => {
    for (const s of [...FACTS, ...GAME_NOTES, ...Object.values(CHAPTER_LINES)]) {
      expect(s.length, s).toBeLessThanOrEqual(80);
      expect(s, s).not.toMatch(/['"!—–]/);
      expect(s, s).toMatch(/[.?]$/);
    }
  });
  it('never repeats itself straight away', () => {
    let last = '';
    for (let i = 0; i < 200; i++) { const now = pick(GAME_NOTES); expect(now).not.toBe(last); last = now; }
  });
  it('knows every chapter', () => {
    for (const c of CHAPTERS) { expect(CHAPTER_LINES[c.name]).toBeTruthy(); expect(CHAPTER_DONE[c.name]).toBeTruthy(); }
  });
});

describe('greeting', () => {
  it('fits the visit', () => {
    expect(greeting(visit({ solved: 0 }))).toMatch(/This is a brick/);
    expect(greeting(visit({ medals: 81 }))).toMatch(/Every medal/);
    expect(greeting(visit({ daysAway: 4 }))).toMatch(/back|again/);
    expect(greeting(visit({ streak: 6 }))).toMatch(/^6 dailies/);
  });
});

describe('the result card', () => {
  it.each([
    [{ moves: 10, prevBest: 14 }, '4 rolls better than last time.'],
    [{ moves: 13, prevBest: 14 }, 'One roll better than last time.'],
    [{ moves: 11 }, 'One roll over par. It’s in there somewhere.'],
    [{ moves: 12 }, 'Just 2 rolls over par. There’s a shortcut hiding.'],
    [{ moves: 20, falls: 6 }, '6 falls. Gravity says hello.'],
    [{ moves: 20, falls: 12 }, '12 falls, and you still got up. That’s the spirit.'],
    [{ moves: 10, hints: 1 }, 'At par, with a little help from a friend.'],
    [{ moves: 10, undos: 2 }, 'At par. Now once more without the wobble?'],
    [{ moves: 10, watched: true }, 'Now that you’ve seen it, fancy a go yourself?'],
  ])('%o', (o, text) => expect(resultNote(win(o))).toBe(text));
  it('never tells a bumpy win it was clean', () => {
    for (let i = 0; i < 40; i++) {
      const o = win({ moves: 10, flawless: true, falls: 5 });
      expect(resultNote(o)).toBe('Flawless, 5 tumbles and all. Falls don’t count against you.');
      expect(resultTitle(o)).not.toMatch(/scratch|Spotless|Smooth/);
    }
  });
  it('always has something to say', () => {
    for (const moves of [10, 11, 14, 30]) for (const falls of [0, 1, 5, 40]) for (const watched of [true, false]) {
      const o = win({ moves, falls, watched });
      expect(resultTitle(o)).toBeTruthy();
      expect(resultNote(o)).toBeTruthy();
    }
  });
});

describe('falls', () => {
  it('speaks up now and then, and offers a hint only if there is one', () => {
    expect(fallNote(1, true)).toBeNull();
    expect(fallNote(4, true)).toBeTruthy();
    expect(fallNote(13, true)).toMatch(/hint/);
    expect(fallNote(13, false)).not.toMatch(/hint/);
  });
});

describe('stats in other words', () => {
  it('says nothing until there is something to say', () => expect(inOtherWords({ rolls: 3, falls: 0, time: 20, undos: 0 })).toEqual([]));
  it('compares', () => {
    expect(inOtherWords({ rolls: 1000, falls: 1, time: 500, undos: 25 })).toEqual([
      'A real brick would have rolled about 130 m. Longer than a football pitch.',
      'Time enough to brew 2 cups of tea.',
      '1 fall, and not one chipped corner.',
      '25 undos. Second thoughts are free here.',
    ]);
  });
});
