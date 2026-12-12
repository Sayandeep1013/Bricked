// DOM overlay for a portrait phone (from Seamline): title, in-game HUD, level intro, tips, the "Level
// complete" banner and the result card (GAME_PLAN §5.3, §18, §21, §22). Menus, the chapter map and the
// settings live in their own files; this one also holds the small kit they share: icons and `Overlay`.
import './panels.css';
import type { WebGLRenderer } from 'three';
import { reducedMotion } from '../anim/motion';
import { sound } from '../audio/sound';
import { COUNTER_KEYS, COUNTER_LABELS, type Counters, formatTime } from '../core/counters';
import { nextGift } from '../core/rewards';
import type { BadgeSpec } from '../render/badge';
import { BadgePictures } from '../render/badgePictures';
import { badgeRatio, hangBadge, takeDown } from './badgeImage';

const svg = (d: string, width = 1.7) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const icon = {
  back: svg('<path d="m15 5-7 7 7 7"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  restart: svg('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>'),
  hint: svg('<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>'),
  settings: svg('<path d="M4 7h9"/><path d="M17 7h3"/><circle cx="15" cy="7" r="2"/><path d="M4 17h3"/><path d="M11 17h9"/><circle cx="9" cy="17" r="2"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.7"/><path d="M12 17.2h.01"/>'),
  more: svg('<path d="M5.5 12h.01"/><path d="M12 12h.01"/><path d="M18.5 12h.01"/>', 3),
  play: svg('<path d="M8 5.5v13l10.5-6.5z"/>'),
  photo: svg('<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2.5h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.4"/>'),
  leave: svg('<path d="M10 4H6a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 6 20h4"/><path d="M10 12h10"/><path d="m16.5 8.5 3.5 3.5-3.5 3.5"/>'),
  share: svg('<path d="M12 15V4"/><path d="m8 7.5 4-3.5 4 3.5"/><path d="M6 12v6.5A1.5 1.5 0 0 0 7.5 20h9a1.5 1.5 0 0 0 1.5-1.5V12"/>'),
  // The three medals (GAME_PLAN §22): a tick, a pennant and a spark.
  solved: svg('<path d="m6 12.6 4 3.9L18 8"/>', 2.2),
  par: svg('<path d="M8 20V4.5"/><path d="M8 5.2c3-1.6 5 1.4 9-.2v7c-4 1.6-6-1.4-9 .2"/>', 2),
  flawless: svg('<path d="M12 4c.7 4.6 2.6 7.3 8 8-5.4.7-7.3 3.4-8 8-.7-4.6-2.6-7.3-8-8 5.4-.7 7.3-3.4 8-8z"/>', 2),
};

export type Medal = 'solved' | 'par' | 'flawless';
export const MEDALS: readonly { id: Medal; name: string }[] = [
  { id: 'solved', name: 'Solved' }, { id: 'par', name: 'At par' }, { id: 'flawless', name: 'Flawless' },
];

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ENTITIES[c] ?? c);

/** Restart a CSS animation that is keyed on a class (remove, force a reflow, add). */
const replay = (el: HTMLElement, cls: string) => {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
};

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), textarea, summary, [tabindex="0"]';

/**
 * Anything that covers the game: shows and hides, owns the keyboard while it is on top (nothing
 * reaches the game's window-level key listener), traps Tab, and gives focus back afterwards.
 * Panels mark their buttons with `data-p`, never `data-a`, which belongs to the HUD.
 */
export class Overlay {
  private static stack: Overlay[] = [];
  private static listening = false;
  readonly el: HTMLElement;
  private returnFocus: HTMLElement | null = null;

  constructor(
    root: HTMLElement, cls: string, label: string, html: string,
    private onDismiss: () => void, private onKey?: (e: KeyboardEvent) => void,
  ) {
    const el = document.createElement('section');
    el.className = `pn ${cls} hidden`;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', label);
    el.tabIndex = -1;
    el.inert = true;
    el.innerHTML = html;
    el.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button')) sound.tap(); });
    root.append(el);
    this.el = el;
    if (!Overlay.listening) {
      Overlay.listening = true;
      window.addEventListener('keydown', (e) => Overlay.stack[Overlay.stack.length - 1]?.key(e), true);
    }
  }

  /** Dismiss the topmost panel, as Escape would (the Android back button). False if none is open. */
  static closeTop(): boolean {
    const top = Overlay.stack[Overlay.stack.length - 1];
    top?.onDismiss();
    return !!top;
  }

  static get anyOpen() { return Overlay.stack.length > 0; }

  get visible() { return Overlay.stack.includes(this); }

  q<T extends HTMLElement = HTMLElement>(sel: string) { return this.el.querySelector(sel) as T; }

  show(focus: HTMLElement = this.el) {
    this.syncMotion();
    if (this.visible) return;
    const at = document.activeElement;
    // Only a keyboard player wants focus back: after a tap, a focused HUD button would eat Tab in play.
    this.returnFocus = at instanceof HTMLElement && at !== document.body && at.matches(':focus-visible') ? at : null;
    Overlay.stack.push(this);
    this.el.inert = false;
    this.el.classList.remove('hidden');
    sound.open();
    // Focus once visible: a visibility transition blocks focus on the same frame.
    requestAnimationFrame(() => { if (this.visible) focus.focus({ preventScroll: true }); });
  }

  hide() {
    if (!this.visible) return;
    Overlay.stack = Overlay.stack.filter((o) => o !== this);
    if (this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    this.el.inert = true;
    this.el.classList.add('hidden');
    this.returnFocus?.focus({ preventScroll: true });
    this.returnFocus = null;
  }

  /** The in-app setting can override the OS, so CSS keys reduced motion on a class. */
  syncMotion() { this.el.classList.toggle('pn-rm', reducedMotion()); }

  private key(e: KeyboardEvent) {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); if (!e.repeat) this.onDismiss(); }
    else if (e.key === 'Tab') this.trap(e);
    else this.onKey?.(e);
  }

  private trap(e: KeyboardEvent) {
    // A radio group is one Tab stop: its checked button.
    const items = [...this.el.querySelectorAll<HTMLElement>(FOCUSABLE)]
      .filter((n) => n.getClientRects().length > 0 && n.tabIndex >= 0 && !n.closest('[inert]') && !n.matches('input[type=radio]:not(:checked)'));
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    const at = document.activeElement;
    const outside = !this.el.contains(at) || at === this.el;
    if (e.shiftKey && (at === first || outside)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || outside)) { e.preventDefault(); first.focus(); }
  }
}

/** Header and scrolling body of a full-screen panel. */
export const pageHtml = (title: string, body: string) => `
  <header class="pn-head">
    <button class="pn-icon" data-p="close" aria-label="Back">${icon.back}</button>
    <h2>${title}</h2><i></i>
  </header>
  <div class="pn-body">${body}</div>`;

export interface UiHandlers {
  onBegin(): void;
  onBack(): void;
  /** The ⋯ button, or Escape during play. */
  onPause(): void;
  onUndo(): void;
  /** Undo was held: open the rewind scrubber. */
  onScrubStart(): void;
  /** The switch chip: make the other cube active. */
  onSwitch(): void;
  onRestart(): void;
  onHint(): void;
  onNext(): void;
  onReplay(): void;
  /** "Watch best route" on the result card (already hidden here; `reshowResult()` brings it back). */
  onWatch(): void;
  onShare(text: string): void;
  /** Open the tile guide. */
  onGuide(): void;
}

export interface ResultExtra {
  medals: Record<Medal, boolean>;
  /** Earned for the first time by this solve: these stamp in. */
  newMedals: Medal[];
  /** Text for the Share button; no button without it. */
  share?: string;
  streak?: number;
  /** This is the chapter's last level and another chapter follows. */
  lastInChapter?: boolean;
  /** How it went, in a few friendly words (words.ts). */
  title?: string;
  note?: string;
  /** Straight to the card: the badge and the street have already said it is done. */
  quick?: boolean;
  /** Overrides the main button's wording (the daily and custom levels have no next level). */
  nextLabel?: string;
  /** The level's badge takes the place of the three medals. Only the chapters' levels have one. */
  badge?: Omit<BadgeSpec, 'earned'>;
  /** All the medals there were before this solve, and now: the bar to the next gift. */
  gift?: {
    before: number; now: number;
    /** Opens what those medals won. Called once, when the bar is full, or as soon as the player moves on. */
    open?(): Promise<void>;
  };
}

export type HintTier = 1 | 2 | 3 | 'undo';
const TIER_TEXT: Record<HintTier, string> = { 1: 'Nudge', 2: 'Next move', 3: 'Watch it solved', undo: 'Undo first' };

const fmt = (k: (typeof COUNTER_KEYS)[number], v: number) => (k === 'time' ? formatTime(v) : String(v));

const HOLD_MS = 400;
const STAMP_FIRST_MS = 380;
const STAMP_GAP_MS = 260;
/** The bar to the next gift: when it starts to fill, and when it has been full for a moment. */
const FILL_MS = 420;
const FULL_MS = 1250;

/** What the level's badge can still get, the nearest first. */
const stillToWin = (m: Record<Medal, boolean>, par: number) =>
  !m.par ? `At par: ${par} ${par === 1 ? 'move' : 'moves'} or fewer`
  : !m.flawless ? 'Flawless: at par, with no undo, hint or restart' : '';

/** One small isometric cube of the switch chip; CSS lights the active one. */
const cube = (x: number, i: 0 | 1) => `<g class="cube c${i}" transform="translate(${x} 0)">
  <path class="t" d="M12 3 21 8 12 13 3 8z"/><path class="l" d="M3 8 12 13V23L3 18z"/><path class="r" d="M21 8 12 13V23L21 18z"/></g>`;

type Screen = 'title' | 'hud';
const SCREENS: readonly Screen[] = ['title', 'hud'];

export class Ui {
  private el: Record<string, HTMLElement> = {};
  private tipTimer = 0;
  private resultTimer = 0;
  private bannerTimer = 0;
  private stampTimers: number[] = [];
  private par = 0;
  /** What the HUD calls this level: "7", or a word for the daily and custom levels. */
  private levelLabel = '';
  private levelName = '';
  private moves = -1;
  private showMoves = true;
  private showPar = true;
  private hintOn = false;
  private canUndo = true;
  /** Once main drives undo state explicitly, stop deriving it from the move count. */
  private undoDriven = false;
  private shareText = '';
  private newMedals: Medal[] = [];
  private readonly pictures: BadgePictures | null;
  private gift: ResultExtra['gift'] | null = null;
  private giftTimers: number[] = [];
  /** A gift being opened, and a button that waits for it. */
  private opening: Promise<void> | null = null;
  private leaving = false;

  /** `renderer`: the game's own, which draws the badge on the result card. */
  constructor(private root: HTMLElement, h: UiHandlers, renderer?: WebGLRenderer) {
    this.pictures = renderer ? new BadgePictures(renderer) : null;
    // First in the root, so menus and panels always paint over it whatever order main builds them in.
    root.insertAdjacentHTML('afterbegin', `
      <section class="screen title" data-s="title">
        <div class="title-text"><h1>BRICKED</h1><p class="sub">tip it, roll it, stand it home</p></div>
        <p class="begin">tap to begin</p>
      </section>

      <section class="screen hud hidden" data-s="hud">
        <div class="top">
          <button class="btn" data-a="back" aria-label="Leave the level">${icon.back}</button>
          <div class="label"><b class="num"></b><span class="name"></span><small class="moves" aria-live="off"></small></div>
          <div class="top-right">
            <button class="btn" data-a="guide" aria-label="How tiles work">${icon.help}</button>
            <button class="btn" data-a="pause" aria-label="Pause">${icon.more}</button>
          </div>
        </div>
        <div class="tip" data-a="tip" role="status" aria-live="polite"></div>
        <div class="intro" aria-hidden="true">
          <b class="intro-n"></b><span class="intro-name"></span><small class="intro-new"></small>
        </div>
        <div class="bottom">
          <div class="group">
            <button class="btn undo-btn" data-a="undo" aria-label="Undo. Hold to rewind">${icon.undo}</button>
            <button class="btn" data-a="restart" aria-label="Restart">${icon.restart}</button>
          </div>
          <button class="switch-chip" data-a="switch" aria-label="Switch cube" inert>
            <svg viewBox="0 0 52 26" aria-hidden="true">${cube(0, 0)}${cube(28, 1)}</svg>
          </button>
          <div class="hint-wrap">
            <span class="hint-tier" role="status" aria-live="polite"></span>
            <button class="btn hint-btn" data-a="hint" aria-label="Hint">${icon.hint}</button>
          </div>
        </div>
        <div class="banner" data-a="skip-banner" role="status" aria-live="polite">
          <p class="banner-kicker"></p>
          <h2 class="banner-title"></h2>
          <span class="badge"></span>
        </div>
        <div class="card" role="dialog" aria-live="polite" aria-label="Result">
          <h2 class="card-title">Solved</h2>
          <p class="card-note" hidden></p>
          <span class="best-mark">New best</span>
          <div class="card-medals" role="img" hidden></div>
          <div class="card-badge" role="img" hidden><span class="bdg"></span></div>
          <p class="card-goal" hidden></p>
          <div class="stats"></div>
          <div class="quiet"></div>
          <div class="card-streak" hidden></div>
          <div class="card-gift" hidden><i aria-hidden="true"><b></b></i><p></p></div>
          <div class="card-links">
            <button data-a="watch">${icon.play}Watch best route</button>
            <button data-a="share" hidden>${icon.share}Share</button>
          </div>
          <button class="details-toggle" data-a="details" aria-expanded="false">Details</button>
          <dl class="details hidden"></dl>
          <div class="actions">
            <button class="ghost" data-a="replay">Replay</button>
            <button class="primary" data-a="next">Next</button>
          </div>
        </div>
      </section>`);
    for (const k of SCREENS) this.el[k] = root.querySelector(`[data-s="${k}"]`)!;
    const hud = this.el.hud;
    for (const c of [
      'tip', 'card', 'stats', 'quiet', 'details', 'num', 'name', 'moves', 'hint-btn', 'undo-btn', 'hint-tier', 'switch-chip',
      'card-title', 'intro', 'intro-n', 'intro-name', 'intro-new', 'banner', 'banner-kicker', 'banner-title', 'badge',
      'card-note', 'best-mark', 'details-toggle', 'card-medals', 'card-badge', 'card-goal', 'card-streak', 'card-gift',
    ]) {
      this.el[c] = hud.querySelector(`.${c}`)!;
    }
    this.el.next = hud.querySelector('[data-a="next"]')!;
    this.el.share = hud.querySelector('[data-a="share"]')!;
    root.dataset.screen = 'title';
    this.syncMotion();
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => this.syncMotion());

    // iOS Safari only applies :active on elements when a touch listener exists.
    root.addEventListener('touchstart', () => {}, { passive: true });

    // Begin on the first tap, or the first Enter / Space / arrow key on a desktop.
    let begun = false;
    const begin = () => { if (begun) return; begun = true; document.removeEventListener('keydown', beginKey); h.onBegin(); };
    const beginKey = (e: KeyboardEvent) => { if (/^(Enter| |Arrow)/.test(e.key)) { e.preventDefault(); begin(); } };
    this.el.title.addEventListener('pointerup', begin, { once: true });
    document.addEventListener('keydown', beginKey);

    // Restart can't be undone and sits next to Undo, so it needs a short hold (GAME_PLAN §6.1).
    this.hold(hud.querySelector<HTMLElement>('[data-a="restart"]')!, () => true, () => {
      sound.tap();
      this.hideResult();
      h.onRestart();
    }, () => this.tip('Hold to restart', 2.5));
    // A held Undo opens the scrubber; the click that follows the release must not also undo.
    const undoWasHeld = this.hold(this.el['undo-btn'], () => this.canUndo, () => h.onScrubStart());

    root.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      // Other screens live in the same root and handle their own buttons.
      if (!hud.contains(t)) return;
      const a = t.closest<HTMLElement>('[data-a]')?.dataset.a;
      const byPointer = (e as MouseEvent).detail !== 0;
      // A pointer click on restart is handled by the hold above; only the keyboard clicks it outright.
      if (a === 'restart' && byPointer) return;
      if (a === 'undo' && (!this.canUndo || (byPointer && undoWasHeld()))) return;
      if (a && a !== 'tip' && a !== 'skip-banner') sound.tap();
      switch (a) {
        case 'back': h.onBack(); break;
        case 'pause': h.onPause(); break;
        case 'undo': h.onUndo(); break;
        case 'switch': h.onSwitch(); break;
        case 'restart': this.hideResult(); h.onRestart(); break;
        case 'hint': h.onHint(); break;
        case 'next': this.leaveResult(() => h.onNext()); break;
        case 'replay': this.leaveResult(() => h.onReplay()); break;
        case 'watch': this.leaveResult(() => h.onWatch()); break;
        case 'share': h.onShare(this.shareText); break;
        case 'details': {
          const open = this.el.details.classList.toggle('hidden') === false;
          this.el['details-toggle'].setAttribute('aria-expanded', String(open));
          break;
        }
        case 'guide': h.onGuide(); break;
        case 'skip-banner': this.revealCard(); break;
        case 'tip': this.tip(null); break;
      }
    });
    // An open panel or the guide stops Escape before it gets here.
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !e.repeat && this.screen === 'hud' && !this.resultUp) { e.preventDefault(); h.onPause(); }
    });
  }

  /** A press-and-hold button. Returns a check for "the press that just ended was a hold". */
  private hold(b: HTMLElement, ready: () => boolean, fire: () => void, short?: () => void) {
    let timer = 0, held = false;
    const end = () => { clearTimeout(timer); timer = 0; b.classList.remove('holding'); };
    b.addEventListener('pointerdown', (e) => {
      end();
      held = false;
      if (e.button !== 0 || !ready()) return;
      b.classList.add('holding');
      timer = window.setTimeout(() => { end(); held = true; fire(); }, HOLD_MS);
    });
    b.addEventListener('pointerup', () => { if (timer) { end(); short?.(); } });
    b.addEventListener('pointerleave', end);
    b.addEventListener('pointercancel', end);
    // A long press must not open the WebView's context menu.
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    return () => held;
  }

  /** Call after `setReducedMotion()`: CSS keys reduced motion on a class, not the media query. */
  syncMotion() {
    this.root.classList.toggle('rm', reducedMotion());
  }

  /** 'none' hides both, while the menu or the chapter map is up. */
  show(screen: Screen | 'none') {
    for (const k of SCREENS) this.el[k].classList.toggle('hidden', k !== screen);
    this.root.dataset.screen = screen; // the on-screen pad shows only over the HUD
  }

  get screen(): Screen | 'none' {
    return SCREENS.find((k) => !this.el[k].classList.contains('hidden')) ?? 'none';
  }

  /** True from the win banner until the result is dismissed. */
  get resultUp() { return this.root.dataset.result !== undefined; }

  setPrefs(p: { showMoves: boolean; showPar: boolean; leftHanded: boolean }) {
    this.showMoves = p.showMoves;
    this.showPar = p.showPar;
    this.el.hud.classList.toggle('left-handed', p.leftHanded);
    this.renderMoves();
  }

  /** `index` is 0-based; pass a word instead for levels outside a chapter ("Daily", "My level"). */
  setLevel(index: number | string, name: string, par: number) {
    this.par = par;
    this.levelLabel = typeof index === 'number' ? String(index + 1) : index;
    this.levelName = name;
    this.el.num.textContent = this.levelLabel;
    this.el.name.textContent = name;
    this.moves = -1;
    this.setMoves(0);
    this.setHint(false);
    this.setStuck(false);
    this.setSplit(null);
    this.tip(null);
    this.hideResult();
  }

  setMoves(moves: number) {
    const changed = moves !== this.moves;
    this.moves = moves;
    this.renderMoves();
    if (changed) {
      this.setHintTier(null); // the label was about the position the player has just left
      // A small tick on the number whenever it changes (including an undo).
      const b = this.el.moves.querySelector('b');
      if (b) replay(b, 'tick');
    }
    if (!this.undoDriven) this.applyUndo(moves > 0);
  }

  private renderMoves() {
    const moves = Math.max(0, this.moves);
    const bits: string[] = [];
    if (this.showMoves && moves) bits.push(`moves <b>${moves}</b>`);
    if (this.showPar) bits.push(`par ${this.par}`);
    this.el.moves.innerHTML = bits.join(' · ');
    // With par hidden, the colour must not give it away.
    this.el.moves.classList.toggle('over', this.showPar && moves > this.par);
  }

  setHint(on: boolean) {
    const b = this.el['hint-btn'];
    b.classList.toggle('on', on);
    // Glow softly only at the moment a hint becomes available.
    if (on && !this.hintOn) replay(b, 'glow');
    if (!on) { b.classList.remove('glow'); this.setHintTier(null); }
    this.hintOn = on;
  }

  /** Name the help just given (what `game.hintTier()` returned). Clears itself on the next move. */
  setHintTier(t: HintTier | null) {
    const el = this.el['hint-tier'];
    el.classList.toggle('on', t !== null);
    if (t === null) return; // keep the words while it fades
    const pips = t === 'undo' ? '' : `<i aria-hidden="true">${[1, 2, 3].map((n) => `<s class="${n <= t ? 'lit' : ''}"></s>`).join('')}</i>`;
    el.innerHTML = `${TIER_TEXT[t]}${pips}`;
  }

  /** The switch chip: which cube is active, or null while the brick is whole. */
  setSplit(active: 0 | 1 | null) {
    const b = this.el['switch-chip'];
    b.classList.toggle('on', active !== null);
    b.inert = active === null;
    if (active === null) return;
    b.dataset.act = String(active);
    b.setAttribute('aria-label', `Switch cube. The ${active === 0 ? 'first' : 'second'} one is active`);
  }

  /** The stuck nudge (GAME_PLAN §6.4): the undo button breathes. */
  setStuck(on: boolean) {
    this.el['undo-btn'].classList.toggle('stuck', on);
  }

  /** Dim the undo button when there is nothing to undo. Calling this takes over from the move-count guess. */
  setCanUndo(on: boolean) {
    this.undoDriven = true;
    this.applyUndo(on);
  }

  private applyUndo(on: boolean) {
    this.canUndo = on;
    const b = this.el['undo-btn'];
    b.classList.toggle('disabled', !on);
    b.setAttribute('aria-disabled', String(!on));
  }

  tip(text: string | null, seconds = 7) {
    clearTimeout(this.tipTimer);
    const el = this.el.tip;
    if (text) el.style.setProperty('--below', `${this.el.moves.getBoundingClientRect().bottom + 10}px`);
    if (!text) { el.classList.remove('on'); return; }
    // Already showing: a quick re-settle so the change of text reads as new.
    if (el.classList.contains('on') && el.textContent !== text) replay(el, 'swap');
    el.textContent = text;
    el.classList.add('on');
    this.tipTimer = window.setTimeout(() => el.classList.remove('on'), seconds * 1000);
  }

  /** A quiet title card as a level starts. `index` as in setLevel; `isNew` names a new tile. */
  levelIntro(index: number | string, name: string, isNew?: string) {
    this.el['intro-n'].textContent = typeof index === 'number' ? String(index + 1) : index;
    this.el['intro-name'].textContent = name;
    this.el['intro-new'].textContent = isNew ? `New: ${isNew}` : '';
    replay(this.el.intro, 'play');
  }

  /**
   * The "Level complete" moment: a calm banner with the level and a par badge, then the result card
   * rises about 1.1 s later (tap the banner to skip) and new medals stamp in, with their sounds.
   * `last`: this solve completed the chapter. `prevBest` is the best before this solve.
   */
  showResult(moves: number, par: number, c: Counters, last: boolean, prevBest?: number | null, extra?: ResultExtra) {
    this.clearTimers();
    const atPar = moves <= par;
    this.root.dataset.result = '';

    this.el['banner-kicker'].textContent = [this.levelLabel, this.levelName].filter(Boolean).join(' · ');
    this.el['banner-title'].textContent = last ? 'Chapter complete' : 'Level complete';
    const badge = this.el.badge; // the small one under the banner
    badge.className = `badge ${atPar ? 'gold' : 'soft'}`;
    badge.textContent = atPar ? 'At par' : `${moves - par} over par`;

    this.el['card-title'].textContent = last ? 'Chapter complete' : extra?.title ?? 'Solved';
    this.el['card-note'].hidden = !extra?.note;
    this.el['card-note'].textContent = extra?.note ?? '';
    this.el['best-mark'].classList.toggle('on', typeof prevBest === 'number' && moves < prevBest);
    this.el.stats.innerHTML = `${moves} ${moves === 1 ? 'move' : 'moves'} · par ${par}${atPar ? ' <i class="par-dot" title="at par"></i>' : ''}`;
    this.el.quiet.textContent = `falls ${c.falls} · undos ${c.undos} · hints ${c.hints} · ${formatTime(c.time)}`;
    this.el.details.innerHTML = COUNTER_KEYS.map((k) => `<dt>${COUNTER_LABELS[k]}</dt><dd>${fmt(k, c[k] ?? 0)}</dd>`).join('');
    this.el.details.classList.add('hidden');
    this.el['details-toggle'].setAttribute('aria-expanded', 'false');
    this.el.next.textContent = extra?.nextLabel ?? (extra?.lastInChapter ? 'Next chapter' : last ? 'Chapters' : 'Next');

    this.renderMedals(extra);
    this.renderBadge(extra);
    this.gift = extra?.gift ?? null;
    this.renderGift(this.gift?.before ?? -1);
    const streak = extra?.streak ?? 0;
    this.el['card-streak'].hidden = !streak;
    this.el['card-streak'].textContent = streak === 1 ? 'Day one of a new streak' : streak === 7 ? 'A whole week in a row' : `${streak} days in a row`;
    this.shareText = extra?.share ?? '';
    this.el.share.hidden = !this.shareText;

    this.el.intro.classList.remove('play');
    this.tip(null);
    this.el.card.classList.remove('shown');
    this.el.card.scrollTop = 0;
    const b = this.el.banner;
    b.classList.remove('out');
    if (extra?.quick) {
      b.classList.remove('on');
      this.resultTimer = window.setTimeout(() => this.raiseCard(), 60);
    } else {
      replay(b, 'on');
      this.resultTimer = window.setTimeout(() => this.revealCard(), reducedMotion() ? 700 : 1100);
    }
    this.setHint(false);
    this.setStuck(false);
    this.setSplit(null);
  }

  private renderMedals(extra?: ResultExtra) {
    const row = this.el['card-medals'];
    row.hidden = !extra || !!this.badgeOf(extra);
    this.newMedals = extra && !row.hidden ? MEDALS.map((m) => m.id).filter((id) => extra.medals[id] && extra.newMedals.includes(id)) : [];
    if (!extra) return;
    row.innerHTML = MEDALS.map(({ id, name }) => {
      const state = this.newMedals.includes(id) ? 'waiting' : extra.medals[id] ? 'earned' : '';
      return `<span class="pn-medal ${id} ${state}"><i>${icon[id]}</i><small>${name}</small></span>`;
    }).join('');
    const got = MEDALS.filter((m) => extra.medals[m.id]).map((m) => m.name);
    row.setAttribute('aria-label', `Medals: ${got.join(', ') || 'none yet'}`);
  }

  private badgeOf(extra?: ResultExtra): BadgeSpec | null {
    return this.pictures && extra?.badge ? { ...extra.badge, earned: extra.medals } : null;
  }

  /** The level's badge as it is now, and what it can still get. */
  private renderBadge(extra?: ResultExtra) {
    const box = this.el['card-badge'], goal = this.el['card-goal'], frame = box.firstElementChild as HTMLElement;
    const spec = this.badgeOf(extra), m = spec?.earned;
    takeDown(frame);
    this.pictures?.free();
    box.hidden = !spec;
    const todo = m ? stillToWin(m, this.par) : '';
    goal.hidden = !todo;
    goal.textContent = todo;
    if (!spec || !m) return;
    const list = (won: boolean) => MEDALS.filter(({ id }) => m[id] === won).map((x) => x.name).join(', ').toLowerCase();
    box.setAttribute('aria-label', `${spec.levelName} badge. Won: ${list(true)}.${todo ? ` Still to win: ${list(false)}.` : ''}`);
    box.dataset.rank = spec.rank;
    frame.style.aspectRatio = badgeRatio(spec);
    void hangBadge(frame, spec, this.pictures!, frame.clientHeight || 124);
  }

  /** The bar to the gift after `medals` of them; with `full` it has just been filled. */
  private renderGift(medals: number, full = false) {
    const el = this.el['card-gift'], to = medals < 0 ? null : nextGift(medals);
    el.hidden = !to && !full;
    if (el.hidden) return;
    el.querySelector('b')!.style.transform = `scaleX(${full || !to ? 1 : (medals - to.from) / (to.gift.medals - to.from)})`;
    el.querySelector('p')!.textContent = full || !to ? 'A gift for you'
      : `${to.left} more ${to.left === 1 ? 'medal' : 'medals'} to ${to.gift.name}`;
  }

  /** The bar fills up as the card is read; when that wins something, it opens. */
  private fillGift() {
    const g = this.gift;
    if (!g) return;
    this.giftTimers.push(window.setTimeout(() => this.renderGift(g.now, !!g.open), FILL_MS));
    if (g.open) this.giftTimers.push(window.setTimeout(() => void this.openGift(), FULL_MS));
  }

  /** Opens the gift that is waiting, if one is, and goes on when it has been seen. */
  private openGift(): Promise<void> {
    const g = this.gift;
    this.gift = null;
    if (!g?.open) return this.opening ?? Promise.resolve();
    this.giftTimers.splice(0).forEach((t) => clearTimeout(t));
    this.renderGift(g.now, true);
    return (this.opening = g.open().catch((e) => console.error(e)).then(() => {
      this.opening = null;
      this.renderGift(g.now);
      // Back to the button the player was about to press.
      if (this.el.card.classList.contains('shown')) this.el.next.focus({ preventScroll: true });
    }));
  }

  /** A button that leaves the card. A gift that is still on its way comes first. */
  private leaveResult(then: () => void) {
    const go = () => { this.leaving = false; this.hideResult(); then(); };
    if (this.leaving) return;
    if (!this.gift?.open && !this.opening) { go(); return; }
    this.leaving = true;
    void this.openGift().then(go);
  }

  /** New medals land one after another, each with its own note. */
  private stampMedals() {
    this.newMedals.forEach((id, i) => {
      this.stampTimers.push(window.setTimeout(() => {
        this.el['card-medals'].querySelector(`.${id}`)?.classList.replace('waiting', 'stamp');
        sound.medal(MEDALS.findIndex((m) => m.id === id) as 0 | 1 | 2);
      }, STAMP_FIRST_MS + i * STAMP_GAP_MS));
    });
    this.newMedals = [];
  }

  /** Banner out, card up. Also the tap-to-skip path. */
  private revealCard() {
    clearTimeout(this.resultTimer);
    const b = this.el.banner;
    if (!b.classList.contains('on') || b.classList.contains('out')) return;
    b.classList.add('out');
    this.bannerTimer = window.setTimeout(() => b.classList.remove('on', 'out'), 600);
    this.raiseCard();
  }

  private raiseCard() {
    this.el.card.classList.add('shown');
    this.stampMedals();
    this.fillGift();
    // Move focus to the primary action for keyboard players, without scrolling anything.
    this.el.next.focus({ preventScroll: true });
  }

  /** Bring the last result card back as it was (after "Watch best route"). */
  reshowResult() {
    this.clearTimers();
    // A card dismissed mid-stamp comes back with its medals simply earned.
    this.el['card-medals'].querySelectorAll('.waiting, .stamp').forEach((m) => {
      m.classList.remove('waiting', 'stamp');
      m.classList.add('earned');
    });
    this.newMedals = [];
    this.root.dataset.result = '';
    this.raiseCard();
  }

  private clearTimers() {
    clearTimeout(this.resultTimer);
    clearTimeout(this.bannerTimer);
    this.stampTimers.forEach((t) => clearTimeout(t));
    this.stampTimers = [];
    this.giftTimers.splice(0).forEach((t) => clearTimeout(t));
  }

  hideResult() {
    this.clearTimers();
    delete this.root.dataset.result;
    this.el.banner.classList.remove('on', 'out');
    this.el.card.classList.remove('shown');
    // Left by the Back button before the bar was full: what it won is still shown.
    void this.openGift();
    // A hidden, still-focused Next button would answer a stray Enter during play.
    if (this.el.card.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }
}
