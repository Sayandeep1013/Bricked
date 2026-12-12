// Chapter map (GAME_PLAN §18): one stepping stone per level on a path that climbs the screen, a page
// per chapter. Plain SVG and DOM. Both scroll directions are native, so momentum and the axis lock
// come from the platform: chapters snap sideways, each chapter scrolls vertically.
import { reducedMotion } from '../anim/motion';
import { sound } from '../audio/sound';
import type { ThemeName } from '../render/palette';
import './shell.css';
import { CHAPTER_LINES } from './words';

export interface StoneInfo {
  id: string; index: number; name: string;
  medals: { solved: boolean; par: boolean; flawless: boolean } | null;
  unlocked: boolean; current: boolean; newTile?: string;
}
export interface ChapterInfo { name: string; theme: ThemeName; stones: StoneInfo[]; locked?: string }
export interface MapHandlers {
  /** Both are 0-based: the chapter's place in the list given to show(), and the stone's place in it. */
  onPick(chapter: number, index: number): void;
  onBack(): void;
}

/* ---------- isometric shapes ---------- */
const FLAT = 0.577; // height / width of a square seen in true isometric
const ROUND = 0.025; // how far along each edge a corner is cut: barely, like a brick
const f1 = (v: number) => v.toFixed(1);

/** Rounded top face of an isometric square, centred on (cx, cy), `r` = half its width. */
function rhombus(cx: number, cy: number, r: number): string {
  const q = r * FLAT, u = r * ROUND, v = q * ROUND;
  const p = (x: number, y: number) => `${f1(cx + x)} ${f1(cy + y)}`;
  return `M${p(u - r, -v)}L${p(-u, v - q)}Q${p(0, -q)} ${p(u, v - q)}L${p(r - u, -v)}Q${p(r, 0)} ${p(r - u, v)}` +
    `L${p(u, q - v)}Q${p(0, q)} ${p(-u, q - v)}L${p(u - r, v)}Q${p(-r, 0)} ${p(u - r, -v)}Z`;
}

/** One visible side of the solid below that face (s = -1 left, 1 right), following its rounded corners. */
function side(cx: number, cy: number, r: number, h: number, s: -1 | 1): string {
  const q = r * FLAT, u = r * ROUND, v = q * ROUND;
  const p = (x: number, y: number) => `${f1(cx + s * x)} ${f1(cy + y)}`;
  // The left side runs slightly past the middle, so no hairline of ground shows between the two.
  const mid = s < 0 ? -0.6 : 0;
  return `M${p(r - u / 2, 0)}L${p(r - u / 2, h)}Q${p(r - u / 2, h + v / 2)} ${p(r - u, h + v)}L${p(u, h + q - v)}` +
    `Q${p(u / 2, h + q - v / 2)} ${p(mid, h + q - v / 2)}L${p(mid, 0)}Z`;
}

/** A rounded isometric block: the stones, the small brick and the menu's glyphs are all this shape. */
export function slab(cx: number, cy: number, r: number, h: number): string {
  return `<path class="f-left" d="${side(cx, cy, r, h, -1)}"/><path class="f-right" d="${side(cx, cy, r, h, 1)}"/>` +
    `<path class="f-top" d="${rhombus(cx, cy, r)}"/>`;
}

/* ---------- layout, in px around the path's centre line ---------- */
const GAP = 84; // vertical distance between stones
const SWING = 96; // sideways reach; a stone still fits inside a 320 px screen
const PAD_TOP = 64;
const PAD_BOTTOM = 72;
const STONE = 40; // half a stone's width
const PRESS_MS = 150;

const xAt = (i: number, chapter: number) => Math.round(SWING * Math.sin(i * 1.05 + 0.5 + chapter * Math.PI));
const yAt = (i: number, n: number) => PAD_TOP + (n - 1 - i) * GAP;

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ENTITIES[c] ?? c);

const line = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const BACK = line('<path d="m15 5-7 7 7 7"/>');
const LOCK = line('<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>');

export class ChapterMap {
  private el: HTMLElement;
  private tabs: HTMLElement;
  private count: HTMLElement;
  private pages: HTMLElement;
  private chapters: ChapterInfo[] = [];
  private chapter = 0;
  /** Where the keyboard is in each chapter (roving tabindex). */
  private cursor: number[] = [];
  private pickTimer = 0;

  constructor(root: HTMLElement, private h: MapHandlers) {
    this.el = document.createElement('section');
    this.el.className = 'screen map hidden';
    this.el.setAttribute('aria-label', 'Chapters');
    this.el.innerHTML = `
      <div class="map-pages"></div>
      <header class="map-head">
        <button class="btn" data-map="back" aria-label="Back to the menu">${BACK}</button>
        <div class="map-tabs" role="tablist" aria-label="Chapter"></div>
        <p class="map-count" aria-live="polite"></p>
      </header>`;
    root.append(this.el);
    this.tabs = this.el.querySelector('.map-tabs')!;
    this.count = this.el.querySelector('.map-count')!;
    this.pages = this.el.querySelector('.map-pages')!;

    this.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const stone = t.closest<HTMLElement>('.stone');
      const tab = t.closest<HTMLElement>('[data-tab]');
      if (stone) this.pick(stone);
      else if (tab) { sound.tap(); this.scrollToChapter(Number(tab.dataset.tab), true); }
      else if (t.closest('[data-map="back"]')) this.back();
    });
    // The page nearest the middle owns the header, so its colours change halfway through a swipe.
    this.pages.addEventListener('scroll', () => {
      const w = this.pages.clientWidth;
      const c = w ? Math.round(this.pages.scrollLeft / w) : 0;
      if (this.visible && c !== this.chapter && this.chapters[c]) this.setChapter(c);
    }, { passive: true });
    document.addEventListener('keydown', (e) => this.key(e));
  }

  get visible(): boolean {
    return !this.el.classList.contains('hidden');
  }

  show(chapters: ChapterInfo[], at: { chapter: number; index: number }): void {
    this.cancelPick();
    this.chapters = chapters;
    this.cursor = chapters.map((c, k) => (k === at.chapter ? at.index : this.restingStone(c)));
    this.el.classList.toggle('rm', reducedMotion());
    this.tabs.innerHTML = chapters.map((c, k) => `
      <button class="map-tab" role="tab" id="map-tab-${k}" data-tab="${k}" aria-controls="map-page-${k}">
        ${c.locked ? LOCK : ''}<span>${esc(c.name)}</span>${c.locked ? '<span class="sr">, locked</span>' : ''}
      </button>`).join('');
    this.pages.innerHTML = chapters.map((c, k) => this.page(c, k)).join('');
    this.el.classList.remove('hidden');

    const chapter = Math.min(Math.max(at.chapter, 0), chapters.length - 1);
    this.scrollToChapter(chapter, false);
    this.setChapter(chapter);
    const calm = reducedMotion();
    chapters.forEach((_, k) => {
      // Arrive from slightly further down the path, so opening the map reads as walking up to the stone.
      const top = this.center(k, this.cursor[k], false, k === chapter && !calm ? 120 : 0);
      if (k === chapter && !calm) this.scroller(k).scrollTo({ top, behavior: 'smooth' });
    });
    this.stone(chapter, this.cursor[chapter])?.focus({ preventScroll: true });
  }

  hide(): void {
    this.cancelPick();
    this.el.classList.add('hidden');
    if (this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  /* ---------- building ---------- */

  /** The stone to look at in a chapter the player isn't in: the next one to solve, else the last. */
  private restingStone(c: ChapterInfo): number {
    if (c.locked) return 0;
    const i = c.stones.findIndex((s) => !s.medals?.solved);
    return i < 0 ? Math.max(0, c.stones.length - 1) : i;
  }

  private page(c: ChapterInfo, k: number): string {
    const n = c.stones.length;
    const height = PAD_TOP + Math.max(0, n - 1) * GAP + PAD_BOTTOM;
    return `
      <section class="map-page${c.locked ? ' is-locked' : ''}" id="map-page-${k}" role="tabpanel" aria-labelledby="map-tab-${k}" data-theme="${c.theme}">
        <div class="map-scroll" tabindex="-1">
          <div class="map-path" role="group" aria-label="Levels in ${esc(c.name)}" style="height:${height}px">
            <svg class="map-ground" width="360" height="${height}" viewBox="-180 0 360 ${height}" aria-hidden="true">${this.ground(c, k)}</svg>
            ${c.stones.map((s, i) => this.stoneHtml(c, k, s, i)).join('')}
          </div>
          <p class="map-start"><small>Chapter ${k + 1}</small><b>${esc(c.name)}</b>${CHAPTER_LINES[c.name] ? `<span>${esc(CHAPTER_LINES[c.name])}</span>` : ''}</p>
        </div>
        ${c.locked ? `<p class="map-lock">${LOCK}<span>${esc(c.locked)}</span></p>` : ''}
      </section>`;
  }

  /** Pebbles between the stones, and a few low slabs off the path so the ground isn't empty. */
  private ground(c: ChapterInfo, k: number): string {
    const n = c.stones.length;
    const at = (i: number): [number, number] => [xAt(i, k), yAt(i, n)];
    const covered = (x: number, y: number, i: number) => {
      const [sx, sy] = at(i);
      const dx = Math.abs(x - sx), dy = y - sy;
      const reach = 28 * (1 - dx / 48); // the stone's outline narrows toward its left and right corners
      return (reach > 0 && dy > -reach && dy < 13 + reach) || (dx < 28 && dy > 34 && dy < 57); // or under its medals
    };
    let out = '';
    for (let i = 0; i < n; i++) {
      const [x, y] = at(i);
      if (i % 3 === 1) {
        const r = 11 + ((i * 7) % 9);
        out += `<g class="map-scenery">${slab(-Math.sign(x) * (142 + ((i * 5) % 14)), y + 44, r, 5)}</g>`;
      }
      if (i === n - 1) break;
      const [x2, y2] = at(i + 1);
      const walked = !c.locked && !!c.stones[i].medals?.solved && c.stones[i + 1].unlocked;
      for (let t = 0.15; t < 0.9; t += 0.1) {
        // An S-curve that leaves and reaches each stone vertically.
        const bend = t * t * (3 - 2 * t);
        const rise = 1.5 * t * (1 - t) + t ** 3;
        const px = x + (x2 - x) * bend;
        const py = y + (y2 - y) * rise;
        if (covered(px, py, i) || covered(px, py, i + 1)) continue;
        out += `<ellipse class="pebble${walked ? ' walked' : ''}" cx="${f1(px)}" cy="${f1(py)}" rx="3.6" ry="2.1"/>`;
      }
    }
    return out;
  }

  private stoneHtml(c: ChapterInfo, k: number, s: StoneInfo, i: number): string {
    const n = c.stones.length;
    const x = xAt(i, k);
    const open = s.unlocked && !c.locked;
    const m = s.medals;
    const fresh = open && s.newTile && !m?.solved ? s.newTile : '';
    const here = open && s.current;
    const cls = ['stone', open ? '' : 'locked', m?.solved ? 'solved' : '', here ? 'current' : '', x > 0 ? 'name-left' : 'name-right']
      .filter(Boolean).join(' ');
    const won = m ? [m.solved && 'solved', m.par && 'at par', m.flawless && 'flawless'].filter(Boolean).join(', ') : '';
    const label = open
      ? `Level ${i + 1}, ${s.name}${won ? `, ${won}` : ', not solved yet'}${fresh ? `, new tile: ${fresh}` : ''}`
      : `Level ${i + 1}, locked`;
    const art = open
      ? `<g class="stone-slab">${slab(0, 0, STONE, 13)}<path class="stone-rim" d="${rhombus(0, 0, STONE - 7)}"/></g>` +
        (here ? `<ellipse class="brick-shade" cx="2" cy="-11" rx="12" ry="5.5"/><g class="iso-brick">${slab(0, -34, 8.5, 20)}</g>` : '')
      : `<path class="stone-flat" d="${rhombus(0, 4, STONE - 2)}"/>`;
    const pips = [m?.solved, m?.par, m?.flawless]
      .map((on, j) => `<path class="pip pip-${j}${on ? ' on' : ''}" d="${rhombus((j - 1) * 15, 6, 6)}"/>`).join('');
    // Nearer stones overlap the ones behind them, like tiles on the board.
    return `
      <button class="${cls}" data-c="${k}" data-k="${i}" tabindex="${i === this.cursor[k] ? 0 : -1}"
        style="left:calc(50% + ${x}px);top:${yAt(i, n)}px;z-index:${n - i};--d:${Math.min(8, Math.abs(i - this.cursor[k]))}"
        aria-label="${esc(label)}"${here ? ' aria-current="true"' : ''}${open ? '' : ' aria-disabled="true"'}>
        <span class="stone-body" aria-hidden="true">
          ${open ? '<i class="stone-shade"></i>' : ''}${here ? '<i class="stone-glow"></i>' : ''}
          <svg class="stone-art" width="104" height="100" viewBox="-52 -50 104 100">${art}</svg>
          <b class="stone-n">${open ? i + 1 : LOCK}</b>
          ${fresh ? '<i class="stone-new"></i>' : ''}
        </span>
        ${open ? `<svg class="stone-pips" width="46" height="12" viewBox="-23 0 46 12" aria-hidden="true">${pips}</svg>
        <span class="stone-name" aria-hidden="true">${esc(s.name)}${fresh ? `<small>New: ${esc(fresh)}</small>` : ''}</span>` : ''}
      </button>`;
  }

  /* ---------- state ---------- */

  private stone(c: number, i: number): HTMLElement | null {
    return this.pages.querySelector<HTMLElement>(`.stone[data-c="${c}"][data-k="${i}"]`);
  }

  private scroller(c: number): HTMLElement {
    return this.pages.children[c].querySelector<HTMLElement>('.map-scroll')!;
  }

  private setChapter(c: number) {
    this.chapter = c;
    const info = this.chapters[c];
    this.el.dataset.theme = info.theme;
    const won = info.stones.map((s) => s.medals);
    const solved = won.filter((m) => m?.solved).length;
    const medals = won.reduce((n, m) => n + (m ? Number(m.solved) + Number(m.par) + Number(m.flawless) : 0), 0);
    this.count.textContent = info.locked ? 'Not open yet' : `${solved} / ${info.stones.length} solved · ${medals} medal${medals === 1 ? '' : 's'}`;
    this.tabs.querySelectorAll<HTMLElement>('[data-tab]').forEach((tab, k) => {
      tab.setAttribute('aria-selected', String(k === c));
      tab.tabIndex = k === c ? 0 : -1;
    });
    // Off-screen chapters stay out of the Tab order and away from screen readers.
    [...this.pages.children].forEach((p, k) => { (p as HTMLElement).inert = k !== c; });
  }

  private scrollToChapter(c: number, smooth: boolean) {
    if (!this.chapters[c]) return;
    this.pages.scrollTo({ left: c * this.pages.clientWidth, behavior: smooth && !reducedMotion() ? 'smooth' : 'instant' });
  }

  /** Bring a stone to the middle of the free area below the header. Returns the resting scroll position. */
  private center(c: number, i: number, smooth: boolean, offset = 0): number {
    const s = this.scroller(c);
    const path = s.querySelector<HTMLElement>('.map-path')!;
    const top = path.offsetTop + yAt(i, this.chapters[c].stones.length) - s.clientHeight * 0.55;
    s.scrollTo({ top: top + offset, behavior: smooth && !reducedMotion() ? 'smooth' : 'instant' });
    return top;
  }

  private pick(stone: HTMLElement) {
    const c = Number(stone.dataset.c);
    const i = Number(stone.dataset.k);
    this.moveCursor(c, i);
    if (stone.classList.contains('locked')) {
      sound.refuse();
      stone.classList.remove('nope');
      void stone.offsetWidth; // restart the shake
      stone.classList.add('nope');
      return;
    }
    if (this.pickTimer) return;
    sound.tap();
    // Let the stone sink and come back before the screen changes, or the press is never seen.
    stone.classList.add('pressed');
    this.pickTimer = window.setTimeout(() => {
      this.pickTimer = 0;
      stone.classList.remove('pressed');
      this.h.onPick(c, i);
    }, reducedMotion() ? 0 : PRESS_MS);
  }

  private cancelPick() {
    clearTimeout(this.pickTimer);
    this.pickTimer = 0;
  }

  private back() {
    this.cancelPick();
    sound.tap();
    this.h.onBack();
  }

  private moveCursor(c: number, i: number) {
    const old = this.stone(c, this.cursor[c]);
    const next = this.stone(c, i);
    if (!next) return;
    if (old) old.tabIndex = -1;
    next.tabIndex = 0;
    this.cursor[c] = i;
  }

  private key(e: KeyboardEvent) {
    if (!this.visible || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); this.back(); return; }

    if ((document.activeElement as HTMLElement | null)?.closest('.map-tabs')) {
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      const tab = step ? this.tabs.querySelector<HTMLElement>(`[data-tab="${this.chapter + step}"]`) : null;
      if (tab) { e.preventDefault(); this.scrollToChapter(this.chapter + step, true); tab.focus({ preventScroll: true }); }
      if (tab || step) return;
    }

    const c = this.chapter;
    const n = this.chapters[c].stones.length;
    const i = this.cursor[c];
    const x = xAt(i, c);
    // Up and Down walk the path. Left and Right go to whichever neighbour really lies that way.
    const toward = (dir: number) => [i + 1, i - 1].find((j) => j >= 0 && j < n && (xAt(j, c) - x) * dir > 0) ?? i;
    let to: number;
    switch (e.key) {
      case 'ArrowUp': to = i + 1; break;
      case 'ArrowDown': to = i - 1; break;
      case 'ArrowLeft': to = toward(-1); break;
      case 'ArrowRight': to = toward(1); break;
      case 'Home': to = 0; break;
      case 'End': to = n - 1; break;
      case 'PageUp': case 'PageDown': {
        e.preventDefault();
        this.scrollToChapter(c + (e.key === 'PageDown' ? 1 : -1), true);
        return;
      }
      default: return;
    }
    e.preventDefault();
    to = Math.min(n - 1, Math.max(0, to));
    this.moveCursor(c, to);
    this.stone(c, to)?.focus({ preventScroll: true });
    this.center(c, to, true);
  }
}
