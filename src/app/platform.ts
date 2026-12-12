// Native bridges (Capacitor) with web fallbacks: storage, haptics, status bar, back button.
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Preferences } from '@capacitor/preferences';
import { StatusBar } from '@capacitor/status-bar';
import { type Counters, emptyCounters } from '../core/counters';

export const isNative = Capacitor.isNativePlatform();

/** classic = restart the level on a fall instead of the soft rewind (GAME_PLAN §4.7). */
export interface Settings { sound: boolean; music: boolean; haptics: boolean; reduceMotion: boolean | null; classic: boolean }
/** solved: best moves per level; stats: lifetime counters per level; totals: all levels (GAME_PLAN §5). */
export interface Progress { solved: Record<string, number>; stats: Record<string, Counters>; totals: Counters }

const DEFAULT_SETTINGS: Settings = { sound: true, music: true, haptics: true, reduceMotion: null, classic: false };

async function load<T>(key: string, fallback: T): Promise<T> {
  try {
    const { value } = await Preferences.get({ key });
    return value ? { ...fallback, ...JSON.parse(value) } : fallback;
  } catch {
    return fallback;
  }
}

async function save(key: string, value: unknown) {
  try { await Preferences.set({ key, value: JSON.stringify(value) }); } catch { /* storage unavailable */ }
}

export const loadSettings = () => load<Settings>('bricked.settings', DEFAULT_SETTINGS);
export const saveSettings = (s: Settings) => save('bricked.settings', s);
export const loadProgress = () => load<Progress>('bricked.progress', { solved: {}, stats: {}, totals: emptyCounters() });
export const saveProgress = (p: Progress) => save('bricked.progress', p);

let hapticsOn = true;
export const setHaptics = (on: boolean) => { hapticsOn = on; };

export type HapticKind = 'tick' | 'light' | 'medium' | 'heavy' | 'success' | 'warning';

// Web fallback: short, soft pulses; the two-part ones read as a gentle double tap, not a buzz.
const WEB_PATTERN: Record<HapticKind, number | number[]> = {
  tick: 4,
  light: 8,
  medium: 14,
  heavy: 22,
  success: [10, 70, 16],
  warning: [14, 50, 10],
};

const IMPACT: Partial<Record<HapticKind, ImpactStyle>> = {
  light: ImpactStyle.Light,
  medium: ImpactStyle.Medium,
  heavy: ImpactStyle.Heavy,
};

// Both native plugins ignore selectionChanged() unless a selection session is open, so a bare
// tick used to be silent. Open one lazily and keep it until hapticSelectionEnd().
let selecting = false;
function nativeTick(): Promise<void> {
  const ready = selecting ? Promise.resolve() : Haptics.selectionStart().then(() => { selecting = true; });
  return ready.then(() => Haptics.selectionChanged());
}

/**
 * tick: the faintest detent (each roll); light/medium/heavy: impacts of rising weight;
 * success/warning: notification feedback (level complete, a fall). Respects the haptics setting.
 */
export function haptic(kind: HapticKind = 'light') {
  if (!hapticsOn) return;
  if (isNative) {
    let p: Promise<void>;
    if (kind === 'tick') p = nativeTick();
    else if (kind === 'success') p = Haptics.notification({ type: NotificationType.Success });
    else if (kind === 'warning') p = Haptics.notification({ type: NotificationType.Warning });
    else p = Haptics.impact({ style: IMPACT[kind] ?? ImpactStyle.Light });
    void p.catch(() => {});
  } else {
    try { navigator.vibrate?.(WEB_PATTERN[kind]); } catch { /* unsupported */ }
  }
}

export function hapticSelectionStart() {
  if (hapticsOn && isNative) void Haptics.selectionStart().then(() => { selecting = true; }).catch(() => {});
}

export function hapticSelectionEnd() {
  selecting = false;
  if (hapticsOn && isNative) void Haptics.selectionEnd().catch(() => {});
}

export async function setupNative(onBack: () => boolean, onPause: () => void, onResume: () => void) {
  if (!isNative) return;
  try { await StatusBar.hide(); } catch { /* not available */ }
  // main() awaits this before starting the render loop, so a missing plugin must not throw.
  try {
    await App.addListener('backButton', () => { if (!onBack()) void App.exitApp(); });
    await App.addListener('pause', onPause);
    await App.addListener('resume', onResume);
  } catch { /* App plugin not available */ }
}
