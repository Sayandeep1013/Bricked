// DOM overlay for a portrait phone (from Seamline): title, level select, HUD, result card with every
// counter (GAME_PLAN §5.3), settings (incl. Classic restart-on-fall) and Stats. Polish pass: the
// "Level complete" moment, level intro card, guide entry points and calm micro-interactions.
import { reducedMotion } from '../anim/motion';
import type { Settings } from '../app/platform';
import { sound } from '../audio/sound';
import { COUNTER_KEYS, COUNTER_LABELS, type Counters, formatTime } from '../core/counters';

const svg = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

const icon = {
  back: svg('<path d="m15 5-7 7 7 7"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  restart: svg('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>'),
  hint: svg('<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>'),
  settings: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  close: svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.7"/><path d="M12 17.2h.01"/>'),
  check: svg('<path d="m5 12.5 4.2 4L19 7"/>'),
};

/** `newTile` (optional): the name of a tile this level introduces, e.g. "Glass" — shows a small dot. */
export interface LevelTile { id: string; name: string; par: number; best: number | null; unlocked: boolean; newTile?: string }

export interface UiHandlers {
  onBegin(): void;
  onPick(index: number): void;
  onBack(): void;
  onUndo(): void;
  onRestart(): void;
  onHint(): void;
  onNext(): void;
  onReplay(): void;
  onSettings(s: Settings): void;
  /** Open the tile guide (from the level select, the HUD or Settings). */
  onGuide(): void;
}

const fmt = (k: (typeof COUNTER_KEYS)[number], v: number) => (k === 'time' ? formatTime(v) : String(v));

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ENTITIES[c] ?? c);

/** Restart a CSS animation that is keyed on a class (remove, force a reflow, add). */
const replay = (el: HTMLElement, cls: string) => {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
};

const RESTART_HOLD_MS = 400;

export class Ui {
  private el: Record<string, HTMLElement> = {};
  private tipTimer = 0;
  private resultTimer = 0;
  private bannerTimer = 0;
  private settings: Settings;
  private par = 0;
  private levelIndex = 0;
  private levelName = '';
  private moves = -1;
  private hintOn = false;
  private canUndo = true;
  /** Once main drives undo state explicitly, stop deriving it from the move count. */
  private undoDriven = false;

  constructor(private root: HTMLElement, settings: Settings, h: UiHandlers) {
    this.settings = { ...settings };
    root.innerHTML = `
      <section class="screen title" data-s="title">
        <div class="title-text"><h1>BRICKED</h1><p class="sub">tip it, roll it, stand it home</p></div>
        <p class="begin">tap to begin</p>
      </section>

      <section class="screen levels hidden" data-s="levels" aria-label="Choose a level">
        <header>
          <span class="chapter">Chapter 1</span><h2>Mustard</h2>
          <p class="progress"></p>
          <div class="pbar" aria-hidden="true"><i class="pbar-fill"></i></div>
        </header>
        <div class="grid"></div>
        <footer>
          <button class="btn" data-a="guide" aria-label="How tiles work">${icon.help}</button>
          <button class="btn" data-a="settings" aria-label="Settings">${icon.settings}</button>
        </footer>
      </section>

      <section class="screen hud hidden" data-s="hud">
        <div class="top">
          <button class="btn" data-a="back" aria-label="Levels">${icon.back}</button>
          <div class="label"><b class="num"></b><span class="name"></span><small class="moves" aria-live="off"></small></div>
          <button class="btn" data-a="guide" aria-label="How tiles work">${icon.help}</button>
        </div>
        <div class="tip" data-a="tip" role="status" aria-live="polite"></div>
        <div class="intro" aria-hidden="true">
          <b class="intro-n"></b><span class="intro-name"></span><small class="intro-new"></small>
        </div>
        <div class="bottom">
          <div class="group">
            <button class="btn undo-btn" data-a="undo" aria-label="Undo">${icon.undo}</button>
            <button class="btn" data-a="restart" aria-label="Restart">${icon.restart}</button>
          </div>
          <button class="btn hint-btn" data-a="hint" aria-label="Hint">${icon.hint}</button>
        </div>
        <div class="banner" data-a="skip-banner" role="status" aria-live="polite">
          <p class="banner-kicker"></p>
          <h2 class="banner-title"></h2>
          <span class="badge"></span>
        </div>
        <div class="card" role="dialog" aria-live="polite">
          <h2 class="card-title">Solved</h2>
          <span class="best-mark">New best</span>
          <div class="stats"></div>
          <div class="quiet"></div>
          <button class="details-toggle" data-a="details" aria-expanded="false">Details</button>
          <dl class="details hidden"></dl>
          <div class="actions">
            <button class="ghost" data-a="replay">Replay</button>
            <button class="primary" data-a="next">Next</button>
          </div>
        </div>
      </section>

      <div class="sheet-scrim hidden" data-a="close-settings"></div>
      <section class="sheet hidden" aria-label="Settings" role="dialog">
        <i class="grab" aria-hidden="true"></i>
        <header><h2>Settings</h2><button class="btn" data-a="close-settings" aria-label="Close">${icon.close}</button></header>
        ${this.toggle('sound', 'Sound effects')}
        ${this.toggle('music', 'Music')}
        ${this.toggle('haptics', 'Vibration')}
        ${this.toggle('reduceMotion', 'Reduce motion')}
        ${this.toggle('classic', 'Classic: restart on fall')}
        <button class="row link" data-a="guide-settings"><span>How tiles work</span><i>›</i></button>
        <button class="row link" data-a="stats" aria-expanded="false"><span>Stats</span><i>›</i></button>
        <dl class="totals hidden"></dl>
        <p class="credit">Bricked v${__APP_VERSION__} · made with calm</p>
      </section>`;
    for (const k of ['title', 'levels', 'hud']) this.el[k] = root.querySelector(`[data-s="${k}"]`)!;
    for (const c of [
      'grid', 'tip', 'card', 'stats', 'quiet', 'details', 'totals', 'num', 'name', 'moves', 'hint-btn', 'undo-btn', 'sheet',
      'sheet-scrim', 'card-title', 'progress', 'pbar-fill', 'intro', 'intro-n', 'intro-name', 'intro-new', 'banner',
      'banner-kicker', 'banner-title', 'badge', 'best-mark', 'details-toggle',
    ]) {
      this.el[c] = root.querySelector(`.${c}`)!;
    }
    this.syncToggles();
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
    const restartBtn = root.querySelector<HTMLElement>('[data-a="restart"]')!;
    let holdTimer = 0;
    const endHold = (fired: boolean) => {
      clearTimeout(holdTimer); holdTimer = 0;
      restartBtn.classList.remove('holding');
      if (!fired) this.tip('Hold to restart', 2.5);
    };
    restartBtn.addEventListener('pointerdown', () => {
      restartBtn.classList.add('holding');
      holdTimer = window.setTimeout(() => {
        holdTimer = -1;
        restartBtn.classList.remove('holding');
        sound.tap();
        this.hideResult();
        h.onRestart();
      }, RESTART_HOLD_MS);
    });
    const release = () => { if (holdTimer > 0) endHold(false); else if (holdTimer === -1) holdTimer = 0; };
    restartBtn.addEventListener('pointerup', release);
    restartBtn.addEventListener('pointerleave', () => { if (holdTimer > 0) { clearTimeout(holdTimer); holdTimer = 0; restartBtn.classList.remove('holding'); } });
    root.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const a = t.closest<HTMLElement>('[data-a]')?.dataset.a;
      const tile = t.closest<HTMLElement>('[data-i]');
      if (tile) {
        if (tile.classList.contains('locked')) {
          sound.refuse();
          replay(tile, 'nope');
        } else {
          sound.tap();
          h.onPick(Number(tile.dataset.i));
        }
        return;
      }
      // A pointer click on restart is handled by the hold above; only the keyboard clicks it outright.
      if (a === 'restart' && (e as MouseEvent).detail !== 0) return;
      if (a && a !== 'tip' && !(a === 'undo' && !this.canUndo)) sound.tap();
      switch (a) {
        case 'back': h.onBack(); break;
        case 'undo': if (this.canUndo) h.onUndo(); break;
        case 'restart': this.hideResult(); h.onRestart(); break;
        case 'hint': h.onHint(); break;
        case 'next': this.hideResult(); h.onNext(); break;
        case 'replay': this.hideResult(); h.onReplay(); break;
        case 'details': this.expand(this.el.details, this.el['details-toggle']); break;
        case 'stats': this.expand(this.el.totals, t.closest<HTMLElement>('[data-a]')!); break;
        case 'settings': this.openSettings(true); break;
        case 'close-settings': this.openSettings(false); break;
        case 'guide': h.onGuide(); break;
        case 'guide-settings': this.openSettings(false); h.onGuide(); break;
        case 'skip-banner': this.revealCard(); break;
        case 'tip': this.tip(null); break;
      }
    });
    root.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((box) =>
      box.addEventListener('change', () => {
        const k = box.name as keyof Settings;
        (this.settings as unknown as Record<string, boolean | null>)[k] = box.checked;
        sound.tap();
        h.onSettings({ ...this.settings });
        // main applies the reduce-motion override inside onSettings; mirror it in the CSS.
        this.syncMotion();
      }));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (this.settingsOpen) { e.preventDefault(); this.openSettings(false); }
      else if (this.screen === 'hud' && !this.el.card.classList.contains('shown')) { e.preventDefault(); h.onBack(); }
    });
  }

  private toggle(name: keyof Settings, label: string) {
    return `<label class="row"><span>${label}</span><input type="checkbox" name="${name}" role="switch"><i class="switch"></i></label>`;
  }

  private syncToggles() {
    this.root.querySelectorAll<HTMLInputElement>('input[type=checkbox]').forEach((box) => {
      const v = this.settings[box.name as keyof Settings];
      box.checked = box.name === 'reduceMotion' ? v === true || (v === null && matchMedia('(prefers-reduced-motion: reduce)').matches) : Boolean(v);
    });
  }

  /** The in-app setting can override the OS, so CSS keys reduced motion on a class, not the media query. */
  private syncMotion() {
    this.root.classList.toggle('rm', reducedMotion());
  }

  private expand(list: HTMLElement, toggle: HTMLElement) {
    const open = list.classList.toggle('hidden') === false;
    toggle.setAttribute('aria-expanded', String(open));
  }

  show(screen: 'title' | 'levels' | 'hud') {
    for (const k of ['title', 'levels', 'hud']) this.el[k].classList.toggle('hidden', k !== screen);
  }

  get screen() {
    return (['title', 'levels', 'hud'] as const).find((k) => !this.el[k].classList.contains('hidden'))!;
  }

  renderLevels(tiles: LevelTile[], current: number) {
    const solved = tiles.filter((t) => t.best !== null).length;
    const atPar = tiles.filter((t) => t.best !== null && t.best <= t.par).length;
    this.el.progress.textContent = `${solved} / ${tiles.length} solved · ${atPar} at par`;
    this.el['pbar-fill'].style.transform = `scaleX(${tiles.length ? solved / tiles.length : 0})`;

    this.el.grid.innerHTML = tiles.map((t, i) => {
      const done = t.best !== null;
      const par = done && t.best! <= t.par;
      const cls = ['tile', t.unlocked ? '' : 'locked', done ? 'solved' : '', par ? 'at-par' : '', i === current ? 'current' : '']
        .filter(Boolean).join(' ');
      const label = `Level ${i + 1}, ${t.name}${t.unlocked ? '' : ', locked'}${done ? `, best ${t.best} of par ${t.par}` : ''}` +
        `${par ? ', at par' : ''}${t.newTile && t.unlocked ? `, new tile: ${t.newTile}` : ''}`;
      const mark = par ? '<i class="mk par" aria-hidden="true"></i>' : done ? `<i class="mk ok" aria-hidden="true">${icon.check}</i>` : '';
      const fresh = t.newTile && t.unlocked && !done ? `<i class="new-dot" title="New: ${esc(t.newTile)}" aria-hidden="true"></i>` : '';
      return `
      <button class="${cls}" style="--i:${i}" data-i="${i}" ${t.unlocked ? '' : 'aria-disabled="true"'} aria-label="${esc(label)}"
        ${i === current ? 'aria-current="true"' : ''}>
        ${fresh}
        <span class="n">${t.unlocked ? i + 1 : icon.lock}</span>
        <span class="t">${t.unlocked ? esc(t.name) : ''}</span>
        <span class="b">${done ? `${t.best} / ${t.par}` : ''}${mark}</span>
      </button>`;
    }).join('');
  }

  setLevel(index: number, name: string, par: number) {
    this.par = par;
    this.levelIndex = index;
    this.levelName = name;
    this.el.num.textContent = String(index + 1);
    this.el.name.textContent = name;
    this.moves = -1;
    this.setMoves(0);
    this.setHint(false);
    this.setStuck(false);
    this.tip(null);
    this.hideResult();
  }

  setMoves(moves: number) {
    const el = this.el.moves;
    el.innerHTML = moves ? `moves <b>${moves}</b> · par ${this.par}` : `par ${this.par}`;
    el.classList.toggle('over', moves > this.par);
    // A small tick on the number whenever it changes (including an undo).
    if (moves && moves !== this.moves) replay(el.querySelector('b')!, 'tick');
    this.moves = moves;
    if (!this.undoDriven) this.applyUndo(moves > 0);
  }

  setHint(on: boolean) {
    const b = this.el['hint-btn'];
    b.classList.toggle('on', on);
    // Glow softly only at the moment a hint becomes available.
    if (on && !this.hintOn) replay(b, 'glow');
    if (!on) b.classList.remove('glow');
    this.hintOn = on;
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
    if (!text) { el.classList.remove('on'); return; }
    // Already showing: a quick re-settle so the change of text reads as new.
    if (el.classList.contains('on') && el.textContent !== text) replay(el, 'swap');
    el.textContent = text;
    el.classList.add('on');
    this.tipTimer = window.setTimeout(() => el.classList.remove('on'), seconds * 1000);
  }

  /** A quiet title card as a level starts. `index` is 0-based like setLevel; `isNew` names a new tile. */
  levelIntro(index: number, name: string, isNew?: string) {
    this.el['intro-n'].textContent = String(index + 1);
    this.el['intro-name'].textContent = name;
    this.el['intro-new'].textContent = isNew ? `New: ${isNew}` : '';
    replay(this.el.intro, 'play');
  }

  /**
   * The "Level complete" moment: a calm banner with the level and a par badge, then the result card
   * rises about 1.1 s later (tap the banner to skip). `prevBest` is the best before this solve.
   */
  showResult(moves: number, par: number, c: Counters, last: boolean, prevBest?: number | null) {
    clearTimeout(this.resultTimer);
    clearTimeout(this.bannerTimer);
    const atPar = moves <= par;

    this.el['banner-kicker'].textContent = `${this.levelIndex + 1} · ${this.levelName}`;
    this.el['banner-title'].textContent = last ? 'Chapter complete' : 'Level complete';
    const badge = this.el.badge;
    badge.className = `badge ${atPar ? 'gold' : 'soft'}`;
    badge.textContent = atPar ? 'At par' : `${moves - par} over par`;

    this.el['card-title'].textContent = last ? 'Chapter complete' : 'Solved';
    this.el['best-mark'].classList.toggle('on', typeof prevBest === 'number' && moves < prevBest);
    this.el.stats.innerHTML = `${moves} ${moves === 1 ? 'move' : 'moves'} · par ${par}${atPar ? ' <i class="par-dot" title="at par"></i>' : ''}`;
    this.el.quiet.textContent = `falls ${c.falls} · undos ${c.undos} · hints ${c.hints} · ${formatTime(c.time)}`;
    this.el.details.innerHTML = COUNTER_KEYS.map((k) => `<dt>${COUNTER_LABELS[k]}</dt><dd>${fmt(k, c[k])}</dd>`).join('');
    this.el.details.classList.add('hidden');
    this.el['details-toggle'].setAttribute('aria-expanded', 'false');
    (this.root.querySelector('[data-a="next"]') as HTMLElement).textContent = last ? 'Levels' : 'Next';

    this.el.intro.classList.remove('play');
    this.tip(null);
    this.el.card.classList.remove('shown');
    const b = this.el.banner;
    b.classList.remove('out');
    replay(b, 'on');
    this.resultTimer = window.setTimeout(() => this.revealCard(), reducedMotion() ? 700 : 1100);
    this.setHint(false);
    this.setStuck(false);
  }

  /** Banner out, card up. Also the tap-to-skip path. */
  private revealCard() {
    clearTimeout(this.resultTimer);
    const b = this.el.banner;
    if (!b.classList.contains('on') || b.classList.contains('out')) return;
    b.classList.add('out');
    this.el.card.classList.add('shown');
    this.bannerTimer = window.setTimeout(() => b.classList.remove('on', 'out'), 600);
    // Move focus to the primary action for keyboard players, without scrolling anything.
    (this.root.querySelector('[data-a="next"]') as HTMLElement).focus({ preventScroll: true });
  }

  hideResult() {
    clearTimeout(this.resultTimer);
    clearTimeout(this.bannerTimer);
    this.el.banner.classList.remove('on', 'out');
    this.el.card.classList.remove('shown');
    // A hidden, still-focused Next button would answer a stray Enter during play.
    if (this.el.card.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  /** Lifetime totals for the Stats list. */
  setTotals(c: Counters, solved: number, atPar: number, levels: number) {
    this.el.totals.innerHTML = `<dt>Levels solved</dt><dd>${solved} / ${levels}</dd><dt>Solved at par</dt><dd>${atPar}</dd>` +
      COUNTER_KEYS.map((k) => `<dt>${COUNTER_LABELS[k]}</dt><dd>${fmt(k, c[k] ?? 0)}</dd>`).join('');
  }

  openSettings(open: boolean) {
    if (open === this.settingsOpen) { if (open) this.syncToggles(); return; }
    this.syncToggles();
    if (open) sound.open();
    this.el.sheet.classList.toggle('hidden', !open);
    this.el['sheet-scrim'].classList.toggle('hidden', !open);
  }

  get settingsOpen() {
    return !this.el.sheet.classList.contains('hidden');
  }
}
