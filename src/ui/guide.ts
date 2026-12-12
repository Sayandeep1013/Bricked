// The tile guide: an overlay of cards, each with a live looping demo (a real Game on a tiny Stage)
// and a few lines on what the tile does and what it works with. Opened from the HUD/Settings, and
// shown as "New" cards before a level that introduces a tile.
//
// Frame loop: the guide runs its own requestAnimationFrame loop that only calls `game.update(dt)`
// and `stage.render()` for the demo. Tweens are global (src/anim/motion.ts) and main.ts already
// calls `updateTweens(dt)` every frame, so the guide must NOT tick them as well (they would run at
// double speed). Pass `{ tickTweens: true }` only if the guide is used where nothing else ticks them.
import './guide.css';
import { Game, type GameHandlers } from '../app/game';
import { reducedMotion, updateTweens } from '../anim/motion';
import type { Move } from '../core/grid';
import { Stage } from '../render/scene';
import { ALL_TOPICS, TOPICS, type Topic } from './guideTopics';
import { themeName } from './myLevels';

export type { Topic } from './guideTopics';
export { ALL_TOPICS, topicsFor } from './guideTopics';

export interface GuideOptions {
  /** Tick the global tweens from the guide's own loop. Off by default: main.ts ticks them. */
  tickTweens?: boolean;
}

const NOOP: GameHandlers = {
  onWin() {}, onMoves() {}, onHintAvailable() {}, onStuck() {}, onTip() {},
};

/** Pauses in the demo script (ms); doubled under reduced motion so every step can be followed. */
const BEAT = 380;
const LEAD_IN = 650;
const END_HOLD = 1200;
/** Wait this long after a card change before building its demo, so fast flicking doesn't churn WebGL contexts. */
const BUILD_DELAY = 140;
const SWIPE_PX = 44;

const svg = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  prev: svg('<path d="m15 5-7 7 7 7"/>'),
  next: svg('<path d="m9 5 7 7-7 7"/>'),
  close: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
};

interface Demo {
  stage: Stage;
  game: Game;
  canvas: HTMLCanvasElement;
  /** Resolves when the demo is torn down, so a pending `idle()` never strands the script. */
  stopped: Promise<void>;
  stop: () => void;
  w: number;
  h: number;
}

let uid = 0;

export class Guide {
  private el: HTMLElement;
  private card: HTMLElement;
  private stageBox: HTMLElement;
  private titleEl: HTMLElement;
  private linesEl: HTMLElement;
  private chipsEl: HTMLElement;
  private chipsRow: HTMLElement;
  private dotsEl: HTMLElement;
  private badge: HTMLElement;
  private prevBtn: HTMLButtonElement;
  private nextBtn: HTMLButtonElement;
  private doneBtn: HTMLButtonElement;
  private body: HTMLElement;

  private deck: Topic[] = [];
  private index = 0;
  private intro = false;
  private onDone: (() => void) | null = null;
  private open_ = false;
  private demo: Demo | null = null;
  private buildTimer = 0;
  private raf = 0;
  private last = 0;
  private returnFocus: HTMLElement | null = null;
  private swipe: { id: number; x: number; y: number } | null = null;
  private swallowClick = false;
  private readonly tickTweens: boolean;
  private readonly id = ++uid;

  constructor(root: HTMLElement, opts: GuideOptions = {}) {
    this.tickTweens = opts.tickTweens ?? false;
    const t = `guide-title-${this.id}`, d = `guide-desc-${this.id}`;
    this.el = document.createElement('div');
    this.el.className = 'guide hidden';
    this.el.setAttribute('inert', '');
    this.el.innerHTML = `
      <div class="guide-scrim" data-a="close"></div>
      <div class="guide-card" role="dialog" aria-modal="true" aria-labelledby="${t}" aria-describedby="${d}" tabindex="-1">
        <button class="guide-btn guide-close" data-a="close" aria-label="Close the tile guide">${ICON.close}</button>
        <div class="guide-stage"></div>
        <div class="guide-body" aria-live="polite">
          <span class="guide-badge" hidden>New</span>
          <h2 class="guide-title" id="${t}"></h2>
          <div class="guide-lines" id="${d}"></div>
          <div class="guide-chips-row">
            <span class="guide-chips-label">Works with</span>
            <div class="guide-chips"></div>
          </div>
        </div>
        <nav class="guide-nav" aria-label="Guide cards">
          <button class="guide-btn" data-a="prev" aria-label="Previous card">${ICON.prev}</button>
          <div class="guide-dots"></div>
          <button class="guide-btn" data-a="next" aria-label="Next card">${ICON.next}</button>
        </nav>
        <button class="guide-done" data-a="done" hidden>Got it</button>
      </div>`;
    root.appendChild(this.el);
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector(s) as T;
    this.card = q('.guide-card');
    this.stageBox = q('.guide-stage');
    this.body = q('.guide-body');
    this.titleEl = q('.guide-title');
    this.linesEl = q('.guide-lines');
    this.chipsEl = q('.guide-chips');
    this.chipsRow = q('.guide-chips-row');
    this.dotsEl = q('.guide-dots');
    this.badge = q('.guide-badge');
    this.prevBtn = q<HTMLButtonElement>('[data-a="prev"]');
    this.nextBtn = q<HTMLButtonElement>('[data-a="next"]');
    this.doneBtn = q<HTMLButtonElement>('[data-a="done"]');

    this.el.addEventListener('click', this.onClick, true);
    this.el.addEventListener('click', this.onAction);
    this.card.addEventListener('pointerdown', this.onDown);
    this.card.addEventListener('pointerup', this.onUp);
    this.card.addEventListener('pointercancel', () => { this.swipe = null; });
    // Keep pointer input inside the overlay away from the game's window-level listeners.
    for (const type of ['pointerdown', 'pointermove', 'pointerup'] as const) {
      this.el.addEventListener(type, (e) => e.stopPropagation());
    }
  }

  get isOpen() { return this.open_; }

  /** The full guide: every topic in teaching order, starting at `topic`. */
  open(topic?: Topic) {
    this.intro = false;
    this.onDone = null;
    this.show([...ALL_TOPICS], Math.max(0, topic ? ALL_TOPICS.indexOf(topic) : 0));
  }

  /** "New" cards before a level; `onDone` runs once when the player dismisses them (Got it, close or Esc). */
  introduce(topics: Topic[], onDone: () => void) {
    const deck = ALL_TOPICS.filter((t) => topics.includes(t));
    if (!deck.length) { onDone(); return; }
    this.intro = true;
    this.onDone = onDone;
    this.show(deck, 0);
  }

  close() {
    if (!this.open_) return;
    this.open_ = false;
    this.teardown();
    window.removeEventListener('keydown', this.onKey, true);
    this.el.classList.add('hidden');
    this.el.setAttribute('inert', '');
    const done = this.onDone;
    this.onDone = null;
    this.intro = false;
    this.returnFocus?.focus?.();
    this.returnFocus = null;
    done?.();
  }

  // ---------------------------------------------------------------- cards

  private show(deck: Topic[], index: number) {
    this.deck = deck;
    if (!this.open_) {
      this.open_ = true;
      this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.el.classList.remove('hidden');
      this.el.removeAttribute('inert');
      this.el.classList.toggle('guide-reduced', reducedMotion());
      window.addEventListener('keydown', this.onKey, true);
      this.go(index, 0);
      // Focus once the overlay is visible (visibility transitions block focus on the same frame).
      requestAnimationFrame(() => { if (this.open_) this.card.focus({ preventScroll: true }); });
    } else {
      this.go(index, 0);
    }
  }

  private go(index: number, dir: -1 | 0 | 1) {
    if (index < 0 || index >= this.deck.length) return;
    this.index = index;
    const topic = this.deck[index];
    const c = TOPICS[topic];
    this.titleEl.textContent = c.title;
    this.linesEl.replaceChildren(...c.lines.map((l) => {
      const p = document.createElement('p');
      p.textContent = l;
      return p;
    }));
    this.chipsEl.replaceChildren(...c.chips.map((t) => {
      const inDeck = this.deck.includes(t);
      const chip = document.createElement(inDeck ? 'button' : 'span');
      chip.className = 'guide-chip';
      chip.textContent = TOPICS[t].chip;
      if (inDeck) {
        chip.dataset.topic = t;
        chip.setAttribute('aria-label', `Show the ${TOPICS[t].title} card`);
      }
      return chip;
    }));
    this.chipsRow.hidden = !c.chips.length;
    this.badge.hidden = !this.intro;
    const many = this.deck.length > 1;
    this.prevBtn.hidden = this.nextBtn.hidden = this.dotsEl.hidden = !many;
    this.prevBtn.disabled = index === 0;
    this.nextBtn.disabled = index === this.deck.length - 1;
    this.doneBtn.hidden = !this.intro;
    this.doneBtn.textContent = this.intro && index < this.deck.length - 1 ? 'Next' : 'Got it';
    this.renderDots();

    // A soft slide of the text in the direction of travel.
    this.body.classList.remove('swap-l', 'swap-r', 'swap');
    void this.body.offsetWidth; // restart the CSS animation
    this.body.classList.add(dir < 0 ? 'swap-l' : dir > 0 ? 'swap-r' : 'swap');

    this.teardown();
    this.stageBox.setAttribute('role', 'img');
    this.stageBox.setAttribute('aria-label', `Animation: ${c.title}. ${c.lines.join(' ')}`);
    this.buildTimer = window.setTimeout(() => this.build(topic), BUILD_DELAY);
  }

  private renderDots() {
    this.dotsEl.replaceChildren(...this.deck.map((t, i) => {
      const b = document.createElement('button');
      b.className = 'guide-dot';
      b.dataset.dot = String(i);
      b.setAttribute('aria-label', `Card ${i + 1} of ${this.deck.length}: ${TOPICS[t].title}`);
      if (i === this.index) b.setAttribute('aria-current', 'step');
      return b;
    }));
  }

  // ---------------------------------------------------------------- demo

  private build(topic: Topic) {
    this.buildTimer = 0;
    if (!this.open_ || this.deck[this.index] !== topic) return;
    const card = TOPICS[topic];
    const canvas = document.createElement('canvas');
    canvas.className = 'guide-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    this.stageBox.replaceChildren(canvas);
    const measure = () => ({ w: canvas.clientWidth || 300, h: canvas.clientHeight || 220 });
    let stage: Stage | null = null;
    let demo: Demo | null = null;
    try {
      stage = new Stage(canvas, { size: measure, hudFraction: 0.9, shadows: false });
      // demo: no input, sound, haptics, timers or board intro (GameOptions contract).
      const game = new Game(stage, card.def, NOOP, { classic: false, firstLevel: false, demo: true, theme: themeName() });
      game.enabled = true;
      let stop = () => {};
      const stopped = new Promise<void>((res) => { stop = () => res(); });
      const { w, h } = measure();
      demo = { stage, game, canvas, stopped, stop, w, h };
    } catch (err) {
      // No WebGL (or a broken demo): keep the card readable without the animation.
      console.warn('guide demo failed', err);
      if (stage) this.release(stage);
      this.stageBox.classList.add('guide-stage-off');
      return;
    }
    if (!demo) return;
    this.demo = demo;
    this.stageBox.classList.remove('guide-stage-off');
    requestAnimationFrame(() => canvas.classList.add('on')); // fade the board in
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    void this.play(demo, card.script);
  }

  /** Render the demo. Tweens are ticked by main.ts unless `tickTweens` is set (see the header). */
  private frame = (now: number) => {
    const demo = this.demo;
    if (!demo) { this.raf = 0; return; }
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    const w = demo.canvas.clientWidth, h = demo.canvas.clientHeight;
    if (w && h && (w !== demo.w || h !== demo.h)) { demo.w = w; demo.h = h; demo.stage.resize(); }
    if (this.tickTweens) updateTweens(dt);
    demo.game.update(dt);
    demo.stage.render();
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Play the script move by move, forever: hold at the end, reset, go again. */
  private async play(demo: Demo, script: string) {
    const alive = () => this.demo === demo;
    const pace = () => (reducedMotion() ? 2 : 1);
    const wait = (ms: number) => Promise.race([
      new Promise<void>((res) => window.setTimeout(res, ms * pace())), demo.stopped,
    ]);
    while (alive()) {
      await wait(LEAD_IN);
      for (const ch of script) {
        if (!alive()) return;
        if (ch === '|') {
          await wait(END_HOLD);
          if (!alive()) return;
          demo.game.reset();
          await wait(LEAD_IN);
          continue;
        }
        demo.game.move(ch as Move);
        await Promise.race([demo.game.idle(), demo.stopped]);
        if (!alive()) return;
        await wait(BEAT);
      }
      await wait(END_HOLD);
      if (!alive()) return;
      demo.game.reset();
    }
  }

  /** Dispose the demo's Game and Stage so only one WebGL context is ever alive. */
  private teardown() {
    if (this.buildTimer) { clearTimeout(this.buildTimer); this.buildTimer = 0; }
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    const demo = this.demo;
    this.demo = null;
    if (!demo) return;
    demo.stop();
    demo.game.dispose();
    this.release(demo.stage);
    demo.canvas.remove();
  }

  private release(stage: Stage) {
    stage.dispose();
  }

  // ---------------------------------------------------------------- input

  private step(dir: -1 | 1) {
    const i = this.index + dir;
    if (i >= 0 && i < this.deck.length) this.go(i, dir);
  }

  private onAction = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    const btn = t.closest<HTMLElement>('[data-a], [data-dot], [data-topic]');
    if (!btn) return;
    if (btn.dataset.dot !== undefined) {
      const i = Number(btn.dataset.dot);
      if (i !== this.index) this.go(i, i < this.index ? -1 : 1);
      return;
    }
    if (btn.dataset.topic) {
      const i = this.deck.indexOf(btn.dataset.topic as Topic);
      if (i >= 0 && i !== this.index) this.go(i, i < this.index ? -1 : 1);
      return;
    }
    switch (btn.dataset.a) {
      case 'close': this.close(); break;
      case 'prev': this.step(-1); break;
      case 'next': this.step(1); break;
      case 'done':
        if (this.index < this.deck.length - 1) this.step(1);
        else this.close();
        break;
    }
  };

  /** A swipe that ended over a button must not also press it. */
  private onClick = (e: MouseEvent) => {
    if (!this.swallowClick) return;
    this.swallowClick = false;
    e.stopPropagation();
    e.preventDefault();
  };

  private onDown = (e: PointerEvent) => {
    if (!e.isPrimary || this.swipe) return;
    this.swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
    this.swallowClick = false;
  };

  private onUp = (e: PointerEvent) => {
    const s = this.swipe;
    if (!s || s.id !== e.pointerId) return;
    this.swipe = null;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.3) return;
    this.swallowClick = true;
    window.setTimeout(() => { this.swallowClick = false; }, 0);
    this.step(dx < 0 ? 1 : -1);
  };

  /** Capture-phase on window: the guide owns the keyboard while open; nothing reaches the game. */
  private onKey = (e: KeyboardEvent) => {
    if (!this.open_) return;
    e.stopPropagation();
    switch (e.key) {
      case 'Escape': e.preventDefault(); this.close(); return;
      case 'ArrowLeft': e.preventDefault(); this.step(-1); return;
      case 'ArrowRight': e.preventDefault(); this.step(1); return;
      case 'ArrowUp': case 'ArrowDown': e.preventDefault(); return;
      case 'Tab': this.trapFocus(e); return;
    }
  };

  private trapFocus(e: KeyboardEvent) {
    const items = [...this.card.querySelectorAll<HTMLElement>('button:not([disabled]):not([hidden])')]
      .filter((b) => b.offsetParent !== null);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === this.card)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !this.card.contains(at))) { e.preventDefault(); first.focus(); }
  }
}
