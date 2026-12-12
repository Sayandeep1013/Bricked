// Offline support for the web build (GAME_PLAN §27). The APK already ships every file, so there the
// service worker would only add a second, stale copy.
import { Capacitor } from '@capacitor/core';

export function registerPwa(): void {
  if (import.meta.env.DEV || Capacitor.isNativePlatform() || !('serviceWorker' in navigator)) return;
  // After load, so filling the cache never competes with the first frame.
  const go = () => { navigator.serviceWorker.register('./sw.js').catch(() => { /* just not offline */ }); };
  if (document.readyState === 'complete') go(); else window.addEventListener('load', go, { once: true });
}
