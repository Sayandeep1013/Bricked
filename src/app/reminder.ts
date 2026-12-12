// Hands the planned reminders (core/reminder.ts) to Android. Does nothing anywhere else.
import { LocalNotifications } from '@capacitor/local-notifications';
import { planReminders } from '../core/reminder';
import { currentStreak } from '../core/daily';
import { isNative } from './platform';
import type { ProgressV2, SettingsV2 } from './store';

export const canRemind = isNative;
const FIRST_ID = 100;
const IDS = Array.from({ length: 10 }, (_, i) => ({ id: FIRST_ID + i }));
const CHANNEL = 'daily';

/** Whether Android lets us remind right now, without asking. */
export async function mayRemind(): Promise<boolean> {
  try { return canRemind && (await LocalNotifications.checkPermissions()).display === 'granted'; } catch { return false; }
}

/** Asks Android's permission; only ever called because the player just asked for reminders. */
export async function allowReminders(): Promise<boolean> {
  try { return (await LocalNotifications.requestPermissions()).display === 'granted'; } catch { return false; }
}

/** Replace whatever was waiting with what should be. Call after a daily, a settings change and on every visit. */
export async function refreshReminders(s: SettingsV2, p: ProgressV2): Promise<void> {
  if (!canRemind) return;
  try {
    await LocalNotifications.cancel({ notifications: IDS });
    if (!s.reminder || (await LocalNotifications.checkPermissions()).display !== 'granted') return;
    await LocalNotifications.createChannel({ id: CHANNEL, name: 'Daily puzzle', description: 'One a day, at the time you chose', importance: 3, vibration: false });
    const plan = planReminders(new Date(), s.reminderAt, (d) => d in p.daily.results, (ref) => currentStreak(p.daily, ref), p.brickName ?? '');
    if (!plan.length) return;
    await LocalNotifications.schedule({
      notifications: plan.map((r, i) => ({
        id: FIRST_ID + i, title: r.title, body: r.body, channelId: CHANNEL, smallIcon: 'ic_stat_brick', iconColor: '#D9402F',
        schedule: { at: r.at, allowWhileIdle: true },
        isExactNotification: false, // a few minutes either way is fine, and needs no extra permission
      })),
    });
  } catch { /* a reminder that can't be set must never get in the way of the game */ }
}

/** `open` runs when the player arrives by tapping a reminder. */
export function onReminderTap(open: () => void): void {
  if (canRemind) void LocalNotifications.addListener('localNotificationActionPerformed', open).catch(() => {});
}
