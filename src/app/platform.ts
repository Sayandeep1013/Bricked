// Native bridges (Capacitor) with web fallbacks: haptics, sharing, status bar, back button.
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Share, type ShareOptions } from '@capacitor/share';
import { StatusBar } from '@capacitor/status-bar';

export const isNative = Capacitor.isNativePlatform();

export type HapticLevel = 'off' | 'gentle' | 'strong';
let hapticsOn = true;
let strong = false;
export const setHaptics = (level: HapticLevel) => { hapticsOn = level !== 'off'; strong = level === 'strong'; };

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

/** The impact for each kind: [gentle, strong]. */
const IMPACT: Partial<Record<HapticKind, readonly [ImpactStyle, ImpactStyle]>> = {
  light: [ImpactStyle.Light, ImpactStyle.Medium],
  medium: [ImpactStyle.Medium, ImpactStyle.Heavy],
  heavy: [ImpactStyle.Heavy, ImpactStyle.Heavy],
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
    if (kind === 'tick') p = strong ? Haptics.impact({ style: ImpactStyle.Light }) : nativeTick();
    else if (kind === 'success') p = Haptics.notification({ type: NotificationType.Success });
    else if (kind === 'warning') p = Haptics.notification({ type: NotificationType.Warning });
    else p = Haptics.impact({ style: IMPACT[kind]?.[strong ? 1 : 0] ?? ImpactStyle.Light });
    void p.catch(() => {});
  } else {
    const w = WEB_PATTERN[kind];
    // Only the pulses grow (even places in a pattern); the gaps between them stay.
    const p = strong ? [w].flat().map((ms, i) => (i % 2 ? ms : ms * 2)) : w;
    try { navigator.vibrate?.(p); } catch { /* unsupported */ }
  }
}

export function hapticSelectionStart() {
  if (hapticsOn && isNative) void Haptics.selectionStart().then(() => { selecting = true; }).catch(() => {});
}

export function hapticSelectionEnd() {
  selecting = false;
  if (hapticsOn && isNative) void Haptics.selectionEnd().catch(() => {});
}

// Android's WebView has no navigator.share and ignores downloads, so the app shares natively.
export type Shared = 'shared' | 'cancelled' | 'failed';

async function nativeShare(opts: ShareOptions): Promise<Shared> {
  try { await Share.share(opts); return 'shared'; } catch (e) {
    return /cancel/i.test(e instanceof Error ? e.message : String(e)) ? 'cancelled' : 'failed';
  }
}

/** Where the web version lives: links shared from inside the app point there. */
export const WEB_URL = 'https://sayandeep1013.github.io/Bricked/';

export const shareTextNative = (text: string) => nativeShare({ text });

/** The share sheet needs a real file: write one to the app's cache, which Android clears by itself. */
export async function sharePictureNative(blob: Blob, name: string): Promise<Shared> {
  try {
    const data = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result).split(',')[1]);
      r.onerror = () => rej(r.error);
      r.readAsDataURL(blob);
    });
    const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
    return await nativeShare({ files: [uri] });
  } catch { return 'failed'; }
}

/** Hands a small text file to the share sheet (Drive, mail, a chat), or downloads it on the web. */
export async function shareFile(text: string, name: string): Promise<Shared> {
  const blob = new Blob([text], { type: 'text/plain' });
  if (isNative) return sharePictureNative(blob, name);
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return 'shared';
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
