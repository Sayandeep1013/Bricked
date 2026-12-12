// Onboarding coach (GAME_PLAN §6–§8): a soft finger swipe, a tap ring or a small note, one at a time.
// The director decides when, sparingly: each lesson shows once ever (remembered in localStorage).
import './coach.css';
import { LEVELS } from '../../levels';
import { reducedMotion } from '../anim/motion';
import { type Cell, type Dir, DIRS } from '../core/grid';
import type { GameEvent } from '../core/step';

type Pt = { x: number; y: number };

const SWIPE_PX = 70;
const FADE_MS = 280;
const NOTE_MS = 4800;

const ARROW =
  '<i class="coach-start"></i><svg class="coach-arrow" viewBox="0 0 70 20" fill="none" stroke="currentColor" ' +
  'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 10H64M55 3l9 7-9 7"/></svg>';

export class Coach {
  private layer: HTMLDivElement;
  private cur: HTMLElement | null = null;
  private timer = 0;

  constructor(root: HTMLElement) {
    this.layer = document.createElement('div');
    this.layer.className = 'coach';
    this.layer.setAttribute('aria-live', 'polite');
    // First child, so the HUD's cards and sheets paint over a lingering hint.
    root.prepend(this.layer);
  }

  get showing(): boolean { return this.cur !== null; }

  /** A finger dot that presses at `at` and slides ~70 px along `dir`, looping until hide(). */
  swipe(at: Pt, dir: Pt, label?: string): void {
    const len = Math.hypot(dir.x, dir.y) || 1;
    const ux = dir.x / len, uy = dir.y / len;
    const el = this.mount('coach-swipe', at, label);
    el.style.setProperty('--dx', `${(ux * SWIPE_PX).toFixed(1)}px`);
    el.style.setProperty('--dy', `${(uy * SWIPE_PX).toFixed(1)}px`);
    el.style.setProperty('--len', `${SWIPE_PX}px`);
    el.style.setProperty('--ang', `${Math.atan2(uy, ux).toFixed(4)}rad`);
    // The label sits behind the start point, away from the path of the finger.
    el.style.setProperty('--lx', `${(-ux * 62).toFixed(1)}px`);
    el.style.setProperty('--ly', `${(-uy * 62).toFixed(1)}px`);
    el.insertAdjacentHTML('afterbegin', reducedMotion() ? ARROW : '<i class="coach-trail"></i><i class="coach-finger"></i>');
  }

  /** A pulsing tap ring at `at`. */
  tap(at: Pt, label?: string): void {
    const el = this.mount('coach-tap', at, label);
    el.insertAdjacentHTML('afterbegin', '<i class="coach-ring"></i><i class="coach-dot"></i>');
  }

  /** A small note pill above the bottom bar; fades after `ms`. */
  note(text: string, ms = NOTE_MS): void {
    const el = this.mount('coach-note', null);
    el.setAttribute('role', 'status');
    el.textContent = text;
    this.timer = window.setTimeout(() => this.hide(), ms);
  }

  hide(): void {
    clearTimeout(this.timer);
    const el = this.cur;
    if (!el) return;
    this.cur = null;
    el.classList.add('out');
    window.setTimeout(() => el.remove(), FADE_MS);
  }

  private mount(kind: string, at: Pt | null, label?: string): HTMLElement {
    clearTimeout(this.timer);
    // Never more than one coach element: drop whatever is still showing or fading.
    this.layer.replaceChildren();
    const el = document.createElement('div');
    el.className = `coach-el ${kind}${reducedMotion() ? ' still' : ''}`;
    if (at) {
      el.style.left = `${Math.round(at.x)}px`;
      el.style.top = `${Math.round(at.y)}px`;
    }
    if (label) {
      const s = document.createElement('span');
      s.className = 'coach-label';
      s.textContent = label;
      el.append(s);
    }
    this.layer.append(el);
    this.cur = el;
    return el;
  }
}

/** What main hands the director. `screenOfCell` is an optional extra (centre of a cell at height h, CSS px). */
export interface CoachGame {
  screenOfBody(): Pt | null;
  screenDir(d: Dir): Pt;
  screenOfCell?(c: Cell, h?: number): Pt | null;
}

type Lesson = 'L01-swipe' | 'L02-lying' | 'L11-switch' | 'L12-rejoin' | 'falls';

const KEY = 'bricked.coach';
const CUBE_H = 0.45; // a cube's centre height (BRICK_W / 2)

function loadSeen(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);
  } catch {
    return new Set();
  }
}

interface Snapshot { lying: boolean; cubes: [Cell, Cell] | null; act: 0 | 1 }

/** Decides what to coach: main forwards game events and the level id here. */
export class CoachDirector {
  private seen = loadSeen();
  private level: string | null = null;
  private live = false;
  private lesson: Lesson | null = null; // what is on screen now
  private timers: number[] = [];
  private quiet = 0; // seconds since the last game event
  private moved = false;
  private lying = false;
  private cubes: [Cell, Cell] | null = null;
  private act: 0 | 1 = 0;
  private before: Snapshot = { lying: false, cubes: null, act: 0 }; // state before the move in flight
  private moveOk = false; // the previous move did not fall
  private streak = 0; // falls in a row

  constructor(private coach: Coach, private game: () => CoachGame) {}

  start(levelId: string): void {
    this.stop();
    this.level = levelId;
    this.live = true;
    this.quiet = 0;
    this.moved = false;
    this.lying = false;
    this.cubes = null;
    this.act = 0;
    this.moveOk = false;
    this.streak = 0;
  }

  event(e: GameEvent): void {
    if (!this.live) return;
    this.quiet = 0;
    switch (e.t) {
      case 'roll':
        this.beginMove();
        this.moved = true;
        this.lying = e.to.k !== 'S';
        if (this.lesson === 'L01-swipe') { this.mark('L01-swipe'); this.clear(); }
        if (this.lesson === 'L02-lying') this.clear();
        break;
      case 'step': {
        this.beginMove();
        this.moved = true;
        if (!this.cubes) break;
        this.cubes[e.cube] = e.to;
        if (this.level === 'L12' && this.want('L12-rejoin') && this.gap() === 2) {
          // Wait for the step to land; a fall in between rewinds the cubes and the gap check fails.
          this.later(500, () => {
            if (this.gap() !== 2 || !this.want('L12-rejoin')) return;
            this.mark('L12-rejoin');
            this.note('L12-rejoin', 'Bring the halves side by side to rejoin');
          });
        }
        break;
      }
      case 'split':
        this.cubes = [e.a, e.b];
        this.act = 0;
        this.lying = false;
        if (this.level === 'L11' && this.want('L11-switch')) this.later(900, () => this.showSwitch());
        break;
      case 'switch':
        this.act = e.act;
        if (this.lesson === 'L11-switch') this.clear();
        else if (this.level === 'L11') this.mark('L11-switch'); // found it alone: nothing to teach
        break;
      case 'rejoin':
        this.cubes = null;
        this.lying = e.to.k !== 'S';
        if (this.lesson === 'L11-switch') this.clear();
        break;
      case 'fall':
        // Soft rewind: the piece goes back to where it was before this move.
        this.lying = this.before.lying;
        this.cubes = this.before.cubes;
        this.act = this.before.act;
        break;
      case 'win':
        // The result screen follows: no coaching from here until the next start().
        this.stop();
        break;
      default:
        break;
    }
  }

  /** Call once per fall (main's fall handler). Counts falls in a row; events alone don't. */
  fell(): void {
    if (!this.live) return;
    this.moveOk = false;
    this.streak++;
    if (this.streak >= 2 && this.want('falls')) {
      // After the rewind has played out; marked only once it really shows.
      this.later(1100, () => {
        if (!this.want('falls')) return;
        this.mark('falls');
        this.note('falls', 'No harm done: a fall puts you back where you were');
      });
    }
  }

  /** Call every frame with the frame's dt in seconds, while the level is playable. */
  idle(seconds: number): void {
    if (!this.live || !(seconds > 0)) return;
    this.quiet += seconds;
    if (this.lesson) return;
    if (this.level === 'L01' && !this.moved && this.quiet >= 1.4 && this.want('L01-swipe')) this.showFirstSwipe();
    else if (this.level === 'L02' && this.lying && this.quiet >= 6 && this.want('L02-lying')) {
      this.mark('L02-lying');
      this.note('L02-lying', 'Lying down, it rolls sideways along its length');
    }
  }

  stop(): void {
    this.live = false;
    this.level = null;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.clear();
  }

  private beginMove() {
    if (this.moveOk) this.streak = 0; // the last move landed, so the run of falls is over
    this.moveOk = true;
    this.before = { lying: this.lying, cubes: this.cubes ? [this.cubes[0], this.cubes[1]] : null, act: this.act };
  }

  private showFirstSwipe() {
    const d = LEVELS.find((l) => l.id === this.level)?.solution[0] as Dir | undefined;
    if (!d || !DIRS.includes(d)) return;
    const g = this.game();
    const at = g.screenOfBody();
    if (!at) return; // not placed yet: try again next frame
    this.coach.swipe(at, g.screenDir(d));
    this.lesson = 'L01-swipe'; // marked seen on the first roll, so leaving early shows it again
  }

  private showSwitch() {
    if (!this.cubes || !this.want('L11-switch')) return;
    this.mark('L11-switch');
    const text = 'Tap a half to switch';
    const at = this.game().screenOfCell?.(this.cubes[this.act === 0 ? 1 : 0], CUBE_H) ?? null;
    if (at) this.coach.tap(at, text);
    else this.coach.note(text, 7000);
    this.lesson = 'L11-switch';
    this.later(10000, () => { if (this.lesson === 'L11-switch') this.clear(); });
  }

  private note(lesson: Lesson, text: string) {
    if (!this.live) return;
    this.coach.note(text, NOTE_MS);
    this.lesson = lesson;
    this.later(NOTE_MS, () => { if (this.lesson === lesson) this.lesson = null; });
  }

  private clear() {
    this.coach.hide();
    this.lesson = null;
  }

  private gap(): number {
    const c = this.cubes;
    return c ? Math.abs(c[0][0] - c[1][0]) + Math.abs(c[0][1] - c[1][1]) : Infinity;
  }

  private later(ms: number, fn: () => void) {
    const id = window.setTimeout(() => {
      this.timers = this.timers.filter((t) => t !== id);
      if (this.live) fn();
    }, ms);
    this.timers.push(id);
  }

  private want(l: Lesson): boolean { return !this.seen.has(l); }

  private mark(l: Lesson) {
    this.seen.add(l);
    try { localStorage.setItem(KEY, JSON.stringify([...this.seen])); } catch { /* private mode: coach again next time */ }
  }
}
