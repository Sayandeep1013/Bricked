// In-app updates (GAME_PLAN §30): ask GitHub for the newest release, download the game's new files and
// switch to them, without leaving the game. The native half (UpdaterPlugin.java) checks them first.
import { type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { type Update, newer, readRelease } from '../core/release';
import { isNative } from './platform';

const LATEST = 'https://api.github.com/repos/Sayandeep1013/Bricked/releases/latest';
const KEY = 'bricked.update';
/** Automatic checks are at least this far apart. */
const EVERY_MS = 6 * 60 * 60 * 1000;

export interface Updater {
  download(o: { url: string; sha256: string; version: string }): Promise<void>;
  cancel(): Promise<void>;
  /** Reloads the game as the downloaded version. */
  apply(o: { version: string }): Promise<void>;
  /** The game is running. Without this call soon after an update, the version before comes back. */
  ready(): Promise<{ updated?: string; undone?: string }>;
  addListener(e: 'progress', f: (p: { done: number; total: number }) => void): Promise<PluginListenerHandle>;
}

/** Dev only: `?update-test` fakes a release, so the whole panel can be tried in a browser. */
const FAKE = import.meta.env.DEV && typeof location !== 'undefined' && location.search.includes('update-test');
export const canUpdate = isNative || FAKE;
export const updater: Updater = FAKE ? fakeUpdater() : registerPlugin<Updater>('Updater');

interface Kept { at: number; found: Update | null; later?: string }
function kept(): Kept {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Kept> | null;
    return { at: Number(k?.at) || 0, found: k?.found ?? null, later: k?.later };
  } catch { return { at: 0, found: null }; }
}
function keep(k: Partial<Kept>) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...kept(), ...k })); } catch { /* checked again next time */ }
}

export type Check = { state: 'new'; update: Update } | { state: 'current' } | { state: 'offline' };

/** Is there a newer version? `force`: ask now, even if it was asked recently. Never throws. */
export async function checkForUpdate(force: boolean): Promise<Check> {
  if (!canUpdate) return { state: 'current' };
  const answer = (u: Update | null): Check => (u && newer(u.version, __APP_VERSION__) ? { state: 'new', update: u } : { state: 'current' });
  const k = kept();
  const age = Date.now() - k.at;
  if (!force && age >= 0 && age < EVERY_MS) return answer(k.found);
  if (FAKE) {
    await new Promise((r) => setTimeout(r, 700));
    return { state: 'new', update: { version: '9.9.0', url: location.search.includes('update-test=app') ? '' : 'x', sha256: '', size: 4_137_127, notes: ['A pretend update, to try this panel.', 'Nothing is really downloaded.'] } };
  }
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 8000);
  try {
    const res = await fetch(LATEST, { signal: stop.signal, cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
    if (res.status === 404) { keep({ at: Date.now(), found: null }); return { state: 'current' }; } // nothing released yet
    if (!res.ok) return { state: 'offline' };
    const found = readRelease(await res.json());
    keep({ at: Date.now(), found });
    return answer(found);
  } catch {
    return { state: 'offline' };
  } finally {
    clearTimeout(timer);
  }
}

/** "Later" was chosen for this version: don't open the panel by itself for it again. */
export const putOff = (version: string) => keep({ later: version });
export const wasPutOff = (version: string) => kept().later === version;

function fakeUpdater(): Updater {
  let stop = false;
  const hear: ((x: { done: number; total: number }) => void)[] = [];
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  return {
    download: async () => {
      stop = false;
      for (let i = 0; i <= 40; i++) {
        if (stop) throw Object.assign(new Error('Cancelled'), { code: 'cancelled' });
        hear.forEach((f) => f({ done: 103_428 * i, total: 4_137_127 }));
        await wait(60);
      }
    },
    cancel: async () => { stop = true; },
    apply: async () => {
      await wait(500);
      if (location.search.includes('update-test=fail')) throw Object.assign(new Error('pretend'), { code: 'invalid' });
      sessionStorage.setItem('updated', '9.9.0');
      location.reload();
    },
    ready: async () => {
      const updated = sessionStorage.getItem('updated') ?? undefined;
      sessionStorage.removeItem('updated');
      return { updated };
    },
    addListener: async (_: string, f: (x: { done: number; total: number }) => void) => { hear.push(f); return { remove: async () => {} }; },
  } as Updater;
}
