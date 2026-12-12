// The daily reminder (GAME_PLAN §38). Pure: which notifications should be waiting, given what the
// player has done. src/app/reminder.ts hands the result to Android. Planning a week ahead and
// replanning at every visit is what makes it stop by itself when someone stays away.
import { dailyDate, dailyRef } from './daily';

export const REMINDER_DAYS = 7;
export interface Reminder { at: Date; title: string; body: string }

const LINES: readonly ((name: string) => string)[] = [
  () => 'Today’s puzzle is out of the kiln.',
  (n) => `${n} is standing by the door.`,
  () => 'One small puzzle. Two minutes. No rush.',
  (n) => `${n} found a new hole and would like your opinion.`,
  () => 'A fresh board is waiting, and it’s a nice one.',
  (n) => `${n} has been practising. Not well.`,
];

/** The next week of reminders at `time` ('19:00', local), none for a day whose puzzle is solved.
 *  `streakOn` is the streak as it will stand on that day if nothing is solved before it. */
export function planReminders(now: Date, time: string, solved: (date: string) => boolean, streakOn: (ref: string) => number, name: string): Reminder[] {
  const [h, m] = time.split(':').map(Number);
  const brick = name || 'The brick';
  const out: Reminder[] = [];
  for (let d = 0; d <= REMINDER_DAYS && out.length < REMINDER_DAYS; d++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, h, m);
    // Dailies turn over at midnight UTC, so ask about the puzzle that is out at that very moment.
    if (at.getTime() <= now.getTime() || solved(dailyDate(dailyRef(at)))) continue;
    const last = out.length === REMINDER_DAYS - 1, streak = streakOn(dailyRef(at));
    out.push({
      at, title: 'Bricked',
      // Only the first one can know the streak is still alive.
      body: last ? `${brick} will stop knocking now. The door’s always open.`
        : !out.length && streak >= 2 ? `Day ${streak + 1} of your streak is ready when you are.`
          : LINES[(at.getDate() + at.getMonth()) % LINES.length](brick),
    });
  }
  return out;
}
