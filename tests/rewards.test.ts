// Gifts (GAME_PLAN §33) and the daily reminder's plan (§38).
import { describe, expect, it } from 'vitest';
import { ALL_MEDALS, GIFTS, giftsBetween, nextGift } from '../src/core/rewards';
import { REMINDER_DAYS, planReminders } from '../src/core/reminder';
import { currentStreak } from '../src/core/daily';

describe('gifts', () => {
  it('come in order, each once, the last for every medal there is', () => {
    const at = GIFTS.map((g) => g.medals);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(new Set(GIFTS.map((g) => g.id)).size).toBe(GIFTS.length);
    expect(GIFTS[GIFTS.length - 1].medals).toBe(ALL_MEDALS);
  });
  it('says what is next, and what a solve just won', () => {
    expect(nextGift(0)).toMatchObject({ gift: { id: 'domino' }, from: 0, left: 5 });
    expect(nextGift(24)).toMatchObject({ gift: { id: 'ice' }, from: 20, left: 1 });
    expect(nextGift(ALL_MEDALS)).toBeNull();
    expect(giftsBetween(24, 25).map((g) => g.id)).toEqual(['ice']);
    expect(giftsBetween(25, 25)).toEqual([]);
  });
});

describe('the daily reminder', () => {
  const now = new Date(2026, 11, 12, 10, 0);
  const plan = (o: { time?: string; solved?: string[]; streak?: number; name?: string } = {}) =>
    planReminders(now, o.time ?? '19:00', (d) => !!o.solved?.includes(d), () => o.streak ?? 0, o.name ?? '');
  it('knocks once a day for a week, then stops', () => {
    const p = plan();
    expect(p).toHaveLength(REMINDER_DAYS);
    expect(p.map((r) => r.at.getDate())).toEqual([12, 13, 14, 15, 16, 17, 18]);
    expect(p.every((r) => r.at.getHours() === 19 && r.at > now)).toBe(true);
    expect(p[6].body).toMatch(/stop knocking/);
  });
  it('skips a time that has passed and a puzzle that is done', () => {
    expect(plan({ time: '09:30' })[0].at.getDate()).toBe(13);
    const day = new Date(2026, 11, 12, 19, 0).toISOString().slice(0, 10);
    expect(plan({ solved: [day] })[0].at.getDate()).toBe(13);
  });
  it('never promises a streak that will be over by then', () => {
    const daily = { lastSolved: '2026-12-11', streak: 4, best: 4, results: {} };
    const at = (time: string) => planReminders(now, time, () => false, (ref) => currentStreak(daily, ref), '')[0];
    expect(at('19:00').body).toMatch(/Day 5/);
    expect(at('09:30').at.getDate()).toBe(13);
    expect(at('09:30').body).not.toMatch(/streak/);
  });
  it('mentions the streak once and uses the brick’s name', () => {
    expect(plan({ streak: 4 })[0].body).toMatch(/Day 5/);
    expect(plan({ streak: 4 }).slice(1).some((r) => /streak/.test(r.body))).toBe(false);
    expect(plan({ name: 'Rusty' }).some((r) => r.body.startsWith('Rusty'))).toBe(true);
  });
});
