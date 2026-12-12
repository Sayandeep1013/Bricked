// The street's own little timeline. Not the shared tweens, for two reasons: a tap may hurry it along
// (GAME_PLAN §33: any tap skips ahead), and when the street is left in the middle of something every
// promise still has to end, so nobody waits for ever.
import { ease } from '../../anim/motion';

interface Item { t: number; dur: number; delay: number; set: (v: number) => void; e: (t: number) => number; done: (whole: boolean) => void }

export class Clock {
  /** 1 = normal speed. Falls back to 1 once everything is done. */
  rate = 1;
  private items: Item[] = [];

  get busy() { return this.items.length > 0; }

  /** Runs `set` from `from` to `to`. Resolves true at the end, false if it was cut short. */
  go(from: number, to: number, dur: number, set: (v: number) => void, e: (t: number) => number = ease.inOutSine, delay = 0): Promise<boolean> {
    return new Promise((done) => {
      this.items.push({ t: 0, dur: Math.max(dur, 1e-4), delay, e, done, set: (k) => set(from + (to - from) * k) });
    });
  }

  wait(s: number) { return this.go(0, 1, s, () => {}, ease.linear); }

  update(dt: number) {
    if (!this.items.length) { this.rate = 1; return; }
    const step = dt * this.rate, now = this.items;
    for (const it of now) {
      if (it.delay > 0) { it.delay -= step; continue; }
      it.t = Math.min(1, it.t + step / it.dur);
      it.set(it.e(it.t));
    }
    // Anything that `set` started or cleared meanwhile is already in (or out of) this.items.
    if (this.items === now) this.items = now.filter((it) => it.t < 1);
    for (const it of now) if (it.t === 1) it.done(true);
  }

  /** Stop where things are; everyone waiting hears about it. */
  clear() {
    const cut = this.items;
    this.items = [];
    this.rate = 1;
    for (const it of cut) it.done(false);
  }
}
