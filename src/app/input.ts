// Swipes, flicks, taps and keys for one Game (GAME_PLAN §6.1). The Game owns it and disposes it;
// a demo Game never makes one, so nothing is bound.
import type { Dir, Move } from '../core/grid';

export interface InputHandlers {
  /** False while a menu covers the level. */
  enabled(): boolean;
  move(m: Move): void;
  undo(): void;
  restart(): void;
  hint(): void;
  /** Unit screen vector (CSS px, y down) of a grid direction. */
  screenDir(d: Dir): { x: number; y: number };
  /** Show the drag ghost for a direction, or hide it (null). */
  ghost(d: Dir | null): void;
  /** A tap at client coordinates (tap a cube to switch to it). */
  tap(x: number, y: number): void;
  /** Tab only switches cubes while the brick is split; otherwise it keeps its browser meaning. */
  canSwitch?(): boolean;
  /** Any press on the board or key. True = it was used up (it ended "watch it solved"). */
  touch(): boolean;
}

export type Sensitivity = 'low' | 'normal' | 'high';
export interface InputOptions {
  sensitivity?: Sensitivity;
  /** False with the on-screen pad: drags on the canvas do nothing, taps still pick cubes. */
  swipe?: boolean;
}

interface Feel {
  /** A drag this long locks its direction (§6.1, §19). */
  lock: number;
  /** Dragging back this close to the start unlocks, so the player can cancel or pick again. */
  unlock: number;
  /** A drag that leans no clear way waits for this much travel before it locks anyway. */
  tie: number;
  /** A locked drag pulled back under this (along its direction) is disarmed: release does nothing. */
  arm: number;
  /** A quick flick counts even under `lock`: at least this long (px) and this fast (px per ms). */
  flick: number;
  flickSpeed: number;
}
/** Everything shrinks with the lock distance, but a flick always stays at least as long as a tap. */
const FEEL: Record<Sensitivity, Feel> = {
  low: { lock: 24, unlock: 12, tie: 44, arm: 14, flick: 12, flickSpeed: 0.45 },
  normal: { lock: 18, unlock: 9, tie: 36, arm: 11, flick: 11, flickSpeed: 0.4 },
  high: { lock: 12, unlock: 6, tie: 28, arm: 8, flick: 10, flickSpeed: 0.34 },
};
/** In true isometric the grid diagonals sit at ±30° from the screen axes, so a swipe straight along
 *  an axis is a coin flip between two directions. Until the drag leans one way, wait for more travel. */
const TIE_MARGIN = 0.12;
/** Shorter than this, with no lock, a release is a tap. */
const TAP_PX = 10;
/** Velocity is measured over the last part of the gesture only. */
const FLICK_WINDOW_MS = 90;
const SAMPLES = 8;

const DIRS: readonly Dir[] = ['R', 'L', 'D', 'U'];
const KEYS: Record<string, Move> = {
  ArrowRight: 'R', KeyD: 'R', ArrowLeft: 'L', KeyA: 'L', ArrowDown: 'D', KeyS: 'D', ArrowUp: 'U', KeyW: 'U', Tab: 'T',
};

interface Drag {
  id: number; x0: number; y0: number;
  lock: Dir | null;
  armed: boolean;
  /** Ring of recent [time, x, y] samples for the flick velocity. */
  st: Float64Array; sx: Float64Array; sy: Float64Array; n: number;
}

export class Input {
  private drag: Drag | null = null;
  private listeners: [EventTarget, string, EventListener][] = [];
  private feel: Feel = FEEL.normal;
  private swipe = true;

  constructor(private canvas: HTMLCanvasElement, private h: InputHandlers, opts: InputOptions = {}) {
    this.setOptions(opts);
    this.on(window, 'pointerdown', ((e: PointerEvent) => this.down(e)) as EventListener);
    this.on(window, 'pointermove', ((e: PointerEvent) => this.moved(e)) as EventListener);
    this.on(window, 'pointerup', ((e: PointerEvent) => this.up(e, false)) as EventListener);
    this.on(window, 'pointercancel', ((e: PointerEvent) => this.up(e, true)) as EventListener);
    this.on(window, 'blur', (() => this.cancel()) as EventListener);
    this.on(window, 'keydown', ((e: KeyboardEvent) => this.key(e)) as EventListener);
  }

  private on(t: EventTarget, type: string, fn: EventListener) {
    t.addEventListener(type, fn);
    this.listeners.push([t, type, fn]);
  }

  /** Live changes from the settings page. A drag in progress is dropped. */
  setOptions(o: InputOptions) {
    if (o.sensitivity) this.feel = FEEL[o.sensitivity];
    if (o.swipe !== undefined) this.swipe = o.swipe;
    this.cancel();
  }

  // ---------------------------------------------------------------- pointer

  private down(e: PointerEvent) {
    // Only the canvas: HUD buttons sit on top of it and handle their own taps.
    if (e.target !== this.canvas || !this.h.enabled()) return;
    // One finger at a time: a second finger never starts or steers a swipe. A new *primary* pointer
    // means the old one's pointerup was lost (some WebViews), so it replaces the stale drag.
    if (!e.isPrimary) return;
    if (this.drag) this.cancel();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.h.touch()) return;
    this.drag = {
      id: e.pointerId, x0: e.clientX, y0: e.clientY, lock: null, armed: false,
      st: new Float64Array(SAMPLES), sx: new Float64Array(SAMPLES), sy: new Float64Array(SAMPLES), n: 0,
    };
    this.sample(this.drag, e);
  }

  private moved(e: PointerEvent) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.sample(d, e);
    if (!this.swipe) return;
    const f = this.feel;
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    const dist = Math.hypot(dx, dy);
    if (!d.lock) {
      if (dist < f.lock) return;
      if (dist < f.tie && this.margin(dx, dy) < TIE_MARGIN) return;
      d.lock = this.classify(dx, dy);
      d.armed = true;
      this.h.ghost(d.lock);
      return;
    }
    if (dist < f.unlock) {
      d.lock = null;
      d.armed = false;
      this.h.ghost(null);
      return;
    }
    // Locked: only the drag's extent along the locked direction matters, so a wobbly finger
    // never flips the roll to a neighbouring diagonal.
    const v = this.h.screenDir(d.lock);
    let armed = dx * v.x + dy * v.y >= f.arm;
    if (!armed && dist >= f.lock) {
      // Swung well away from the locked diagonal (or crossed back through the start too fast to
      // unlock): the finger has clearly chosen another direction.
      const next = this.classify(dx, dy);
      if (next !== d.lock) { d.lock = next; armed = true; d.armed = false; }
    }
    if (armed !== d.armed) { d.armed = armed; this.h.ghost(armed ? d.lock : null); }
  }

  private up(e: PointerEvent, cancelled: boolean) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    if (d.lock) this.h.ghost(null);
    if (cancelled || !this.h.enabled()) return;
    this.sample(d, e);
    if (d.lock) {
      if (d.armed) this.h.move(d.lock);
      return;
    }
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    const dist = Math.hypot(dx, dy);
    if (this.swipe && dist >= this.feel.flick && this.speed(d) >= this.feel.flickSpeed) { this.h.move(this.classify(dx, dy)); return; }
    if (dist < TAP_PX) this.h.tap(e.clientX, e.clientY);
  }

  private cancel() {
    if (!this.drag) return;
    this.drag = null;
    this.h.ghost(null);
  }

  private sample(d: Drag, e: PointerEvent) {
    const i = d.n % SAMPLES;
    d.st[i] = e.timeStamp; d.sx[i] = e.clientX; d.sy[i] = e.clientY;
    d.n++;
  }

  /** Speed (px/ms) over the last FLICK_WINDOW_MS of the gesture. */
  private speed(d: Drag): number {
    if (d.n < 2) return 0;
    const last = (d.n - 1) % SAMPLES;
    const t1 = d.st[last];
    let first = last;
    for (let k = 1; k < Math.min(d.n, SAMPLES); k++) {
      const i = (d.n - 1 - k) % SAMPLES;
      if (t1 - d.st[i] > FLICK_WINDOW_MS) break;
      first = i;
    }
    // No other sample in the window (the finger paused): measure from the one before.
    if (first === last) first = (d.n - 2) % SAMPLES;
    const dt = Math.max(t1 - d.st[first], 8);
    return Math.hypot(d.sx[last] - d.sx[first], d.sy[last] - d.sy[first]) / dt;
  }

  /** How clearly a drag picks one direction: the gap between the best two (normalised) dot products. */
  private margin(dx: number, dy: number): number {
    const len = Math.hypot(dx, dy) || 1;
    const dots = DIRS.map((d) => { const v = this.h.screenDir(d); return (v.x * dx + v.y * dy) / len; }).sort((a, b) => b - a);
    return dots[0] - dots[1];
  }

  /** The grid direction whose screen diagonal is closest to a drag. */
  private classify(dx: number, dy: number): Dir {
    let best: Dir = 'R', bestDot = -Infinity;
    for (const d of DIRS) {
      const v = this.h.screenDir(d);
      const dot = v.x * dx + v.y * dy;
      if (dot > bestDot) { bestDot = dot; best = d; }
    }
    return best;
  }

  // ---------------------------------------------------------------- keys

  private key(e: KeyboardEvent) {
    if (!this.h.enabled() || e.ctrlKey || e.metaKey || e.altKey) return; // leave browser shortcuts alone
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    // A held key (H, which may have started the watch) doesn't end it again.
    if (!e.repeat && this.h.touch()) { e.preventDefault(); return; }
    const m = KEYS[e.code];
    if (m === 'T' && (e.shiftKey || (t && t.tagName === 'BUTTON') || !(this.h.canSwitch?.() ?? true))) return;
    if (m) {
      e.preventDefault();
      // Holding a key must not roll the brick again and again off the edge.
      if (!e.repeat) this.h.move(m);
      return;
    }
    if (e.code === 'KeyZ' || e.code === 'Backspace') { e.preventDefault(); this.h.undo(); }
    else if (e.repeat) return;
    else if (e.code === 'KeyR') this.h.restart();
    else if (e.code === 'KeyH') this.h.hint();
  }

  dispose() {
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn);
    this.listeners = [];
    this.cancel();
  }
}
