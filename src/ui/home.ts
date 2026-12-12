// Home (GAME_PLAN §34): the player's street, with the words on it. The street itself is drawn by
// render/street.ts on the game's canvas; this is the name plate, the plaque and the gestures over it.
// Also here, because they belong to the same idea: asking the brick's name, and the little house for
// the menu's button that fills in as the real ones do.
import type { SkinId } from '../app/store';
import { NAME_MAX, cleanName } from '../app/store';
import { sound } from '../audio/sound';
import type { ThemeName } from '../render/palette';
import type { Stage } from '../render/scene';
import { CHAPTER_NAMES, HOUSE_COUNT, HOUSE_NAMES, type Street, streetFor } from '../render/street';
import { Overlay, esc } from './hud';
import './home.css';

export interface HomeHouse {
  /** Levels solved in this chapter, of how many. */
  solved: number; total: number;
  /** The day it was finished, '2027-01-03'. */
  finished: string | null;
}
export interface HomeInfo {
  theme: ThemeName;
  skin: SkinId;
  /** null or '' if it has none. */
  name: string | null;
  /** The first day of play, '2026-12-12'. */
  began: string | null;
  /** One per chapter, in order. */
  houses: readonly HomeHouse[];
}
export interface HomeHandlers {
  /** Back, Escape or the Android back button. Call `hide()` from here. */
  onBack(): void;
  /** Already cleaned; '' means it has no name. Save it. */
  onRename(name: string): void;
  onWatchEnding(): void;
}

/** '2027-01-03' as 3 January 2027. Read by parts, so no time zone can move it a day. */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(y, m - 1, d));
}

const svg = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" aria-hidden="true">${d}</svg>`;
const ICON = {
  back: svg('<path d="M14.5 5.5 8 12l6.5 6.5"/>'),
  next: svg('<path d="M9.5 5.5 16 12l-6.5 6.5"/>'),
  street: svg('<path d="M3 11l4.5-4 4.5 4v8H3zM12 11l4.5-4 4.5 4v8h-9"/>'),
  pen: svg('<path d="M5 19l1-4L16 5l3 3L9 18z"/>'),
};

/** A flick this long (px) within this time (ms) goes to the next house; anything slower turns the street. */
const FLICK_PX = 48;
const FLICK_MS = 280;
const TAP_PX = 9;
/** The stops a flick walks along: -1 is the whole street. */
const FIRST = -1;

export class Home {
  private readonly box: Overlay;
  private readonly prompt: NamePrompt;
  private info: HomeInfo | null = null;
  private street: Street | null = null;
  private at = FIRST;
  /** Goes up with every show and hide, so a slow fade knows when it is out of date. */
  private turn = 0;
  private finger: { id: number; x: number; x0: number; y0: number; t0: number; far: number } | null = null;

  constructor(root: HTMLElement, private readonly stage: Stage, private readonly on: HomeHandlers) {
    this.prompt = new NamePrompt(root);
    this.box = new Overlay(root, 'home', 'Home', `
      <header class="home-head">
        <button class="pn-icon" data-h="back" aria-label="Back">${ICON.back}</button>
        <button class="home-plate" data-h="name"><b></b>${ICON.pen}</button>
        <button class="pn-icon" data-h="all" aria-label="The whole street">${ICON.street}</button>
      </header>
      <footer class="home-foot">
        <button class="pn-btn strong home-watch" data-h="watch" hidden>Watch the ending</button>
        <div class="home-row">
          <button class="pn-icon" data-h="prev" aria-label="Previous house">${ICON.back}</button>
          <div class="home-plaque" aria-live="polite"><h2></h2><p></p><div class="home-course" aria-hidden="true"></div></div>
          <button class="pn-icon" data-h="next" aria-label="Next house">${ICON.next}</button>
        </div>
        <div class="home-dots" aria-hidden="true">${'<i></i>'.repeat(HOUSE_COUNT + 1)}</div>
      </footer>`, () => this.on.onBack(), (e) => this.key(e));
    const el = this.box.el;
    el.addEventListener('click', (e) => {
      const what = (e.target as HTMLElement).closest<HTMLElement>('[data-h]')?.dataset.h;
      if (what === 'back') this.on.onBack();
      else if (what === 'name') void this.rename();
      else if (what === 'all') this.go(this.at === FIRST ? (this.street?.newest ?? 0) : FIRST);
      else if (what === 'prev') this.go(this.at - 1);
      else if (what === 'next') this.go(this.at + 1);
      else if (what === 'watch') this.on.onWatchEnding();
    });
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    el.addEventListener('pointerup', (e) => this.up(e, true));
    el.addEventListener('pointercancel', (e) => this.up(e, false));
    window.addEventListener('resize', () => { if (this.visible) this.fit(); });
  }

  get visible() { return this.box.visible; }

  /** Fades in over whatever the canvas shows, at the house being built. If the street is there already
   *  (straight after the ending) only the words come in. */
  show(info: HomeInfo) {
    this.info = info;
    this.turn++;
    const was = this.stage.overlay;
    const street = (this.street = streetFor({
      theme: info.theme, skin: info.skin, counts: info.houses.map((h) => h.solved), total: info.houses.map((h) => h.total),
    }));
    const whole = street.complete;
    street.evening(whole, false);
    // At dusk the words need the night's colours, whatever the theme.
    if (whole) this.box.el.dataset.theme = 'night'; else delete this.box.el.dataset.theme;
    this.at = whole ? FIRST : street.newest;
    void street.focus(whole ? 'all' : this.at, false);
    street.showMissing(true);
    if (was === street) street.open();
    else {
      this.stage.overlay = street;
      void street.enter();
    }
    this.box.q('.home-watch').hidden = !whole;
    this.label();
    this.fill();
    this.fit();
    this.box.show();
  }

  /** The street gets exactly the room between the words, whatever their size. */
  private fit() {
    const h = this.box.el.clientHeight;
    if (!h || !this.street) return;
    const head = this.box.q('.home-head').offsetHeight + 12, foot = this.box.q('.home-foot').offsetHeight + 14;
    this.street.insets = { top: Math.min(0.3, head / h), bottom: Math.min(0.58, foot / h) };
  }

  /** Fades out and gives the canvas back. With `keepStreet` the street stays (for the ending). */
  async hide(keepStreet = false): Promise<void> {
    if (!this.box.visible) return;
    const me = ++this.turn, street = this.street;
    this.finger = null;
    this.box.hide();
    street?.showMissing(false);
    if (keepStreet || !street) return;
    await street.leave();
    if (me === this.turn && this.stage.overlay === street) this.stage.overlay = null;
  }

  private go(to: number) {
    const at = Math.max(FIRST, Math.min(HOUSE_COUNT - 1, to));
    if (at === this.at || !this.street) return;
    this.at = at;
    void this.street.focus(at === FIRST ? 'all' : at, true);
    this.fill();
  }

  private key(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft') this.go(this.at - 1);
    else if (e.key === 'ArrowRight') this.go(this.at + 1);
    else if (e.key === 'Home' || e.key === 'ArrowUp') this.go(FIRST);
    else return;
    e.preventDefault();
  }

  private async rename() {
    const now = this.info?.name ?? '';
    const name = await this.prompt.ask(now, this.box.el.dataset.theme);
    if (!this.info || name === now) return;
    this.info = { ...this.info, name };
    this.label();
    this.street?.hop(2);
    this.on.onRename(name);
  }

  private label() {
    const name = this.info?.name || 'Brick', plate = this.box.q('.home-plate');
    plate.querySelector('b')!.textContent = name;
    plate.classList.toggle('long', name.length > 9);
    plate.setAttribute('aria-label', `${name}. Change the name`);
  }

  private fill() {
    const info = this.info, box = this.box;
    if (!info) return;
    const all = this.at === FIRST, h = info.houses[this.at];
    const title = all ? 'The street' : HOUSE_NAMES[this.at];
    let text: string, course: string;
    if (all) {
      const sum = (k: 'solved' | 'total') => info.houses.reduce((n, x) => n + x[k], 0);
      text = [info.began && `Began ${longDate(info.began)}`, `${sum('solved')} of ${sum('total')} laid`].filter(Boolean).join('<br>');
      // One short course per house.
      course = info.houses.map((x) => `<span class="home-bar"><i style="width:${pct(x)}%"></i></span>`).join('');
    } else {
      const done = h.solved >= h.total;
      text = done ? `${CHAPTER_NAMES[this.at]}, finished${h.finished ? ` ${longDate(h.finished)}` : ''}`
        : h.solved ? `${h.solved} of ${h.total} laid` : 'Nothing here yet. The string is a good start.';
      course = Array.from({ length: h.total }, (_, i) => `<i class="${i < h.solved ? 'on' : ''}"></i>`).join('');
    }
    box.q('.home-plaque h2').textContent = title;
    box.q('.home-plaque p').innerHTML = text;
    const row = box.q('.home-course');
    row.classList.toggle('all', all);
    row.innerHTML = course;
    (box.q('[data-h=prev]') as HTMLButtonElement).disabled = all;
    (box.q('[data-h=next]') as HTMLButtonElement).disabled = this.at === HOUSE_COUNT - 1;
    box.q('[data-h=all]').setAttribute('aria-pressed', String(all));
    box.el.querySelectorAll('.home-dots i').forEach((d, i) => d.classList.toggle('on', i === this.at + 1));
  }

  // ---------------------------------------------------------------- a finger on the street

  private down(e: PointerEvent) {
    if (this.finger || e.button || (e.target as HTMLElement).closest('button, .home-plaque')) return;
    this.finger = { id: e.pointerId, x: e.clientX, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, far: 0 };
    try { this.box.el.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer has nothing to capture */ }
  }

  private move(e: PointerEvent) {
    const f = this.finger;
    if (!f || f.id !== e.pointerId) return;
    f.far = Math.max(f.far, Math.hypot(e.clientX - f.x0, e.clientY - f.y0));
    if (f.far > TAP_PX) this.street?.orbit(e.clientX - f.x);
    f.x = e.clientX;
  }

  private up(e: PointerEvent, meant: boolean) {
    const f = this.finger, street = this.street;
    if (!f || f.id !== e.pointerId) return;
    this.finger = null;
    if (!street) return;
    const dx = e.clientX - f.x0, dy = e.clientY - f.y0, flick = e.timeStamp - f.t0 < FLICK_MS;
    if (meant && flick && Math.abs(dx) > FLICK_PX && Math.abs(dx) > 1.4 * Math.abs(dy)) {
      street.release(true);
      this.go(this.at + (dx < 0 ? 1 : -1));
      return;
    }
    street.release();
    if (!meant || f.far > TAP_PX) return;
    const hit = street.houseAt(e.clientX, e.clientY);
    if (hit === null) return;
    if (hit === this.at) street.hop(); else { sound.tap(); this.go(hit); }
  }
}

const pct = (h: HomeHouse) => Math.round((100 * Math.min(h.solved, h.total)) / Math.max(1, h.total));

// ---------------------------------------------------------------- the brick's name

/** "What’s your brick called?": asked once, after the third level, and from Home's name plate. */
export class NamePrompt {
  private readonly box: Overlay;
  private done: ((name: string) => void) | null = null;
  private was = '';

  constructor(root: HTMLElement) {
    this.box = new Overlay(root, 'naming', 'What’s your brick called?', `
      <div class="pn-scrim"></div>
      <form class="name-card" autocomplete="off" novalidate>
        <svg class="name-brick" viewBox="14 7 32 54" aria-hidden="true">${block([30, 42], 11, [0, 0, 0], [1.5, 3, 1.5], 'brick')}</svg>
        <h2>What’s your brick called?</h2>
        <input class="pn-input" name="brick" type="text" maxlength="${NAME_MAX * 2}" enterkeyhint="done" autocapitalize="words" spellcheck="false" aria-label="Your brick’s name">
        <button class="pn-btn strong wide" type="submit">That’s the one</button>
        <button class="pn-btn wide" type="button" data-h="none">Just Brick</button>
      </form>`, () => this.finish(this.was));
    const input = this.input;
    this.box.q('form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = cleanName(input.value);
      if (name) this.finish(name);
    });
    input.addEventListener('input', () => {
      // Counted in letters as people see them, so an emoji is one; the field's own limit counts halves.
      const all = [...input.value];
      if (all.length > NAME_MAX) input.value = all.slice(0, NAME_MAX).join('');
      this.ready();
    });
    this.box.q('[data-h=none]').addEventListener('click', () => this.finish(''));
    this.box.q('.pn-scrim').addEventListener('click', () => { if (this.was) this.finish(this.was); });
  }

  private get input() { return this.box.q<HTMLInputElement>('input'); }
  private ready() { this.box.q<HTMLButtonElement>('[type=submit]').disabled = !cleanName(this.input.value); }

  get visible() { return this.box.visible; }

  /** The name, cleaned; '' for Just Brick. Leaving it alone gives back `current`. `theme` dresses the
   *  card in another theme's colours than the page's (Home at dusk). */
  ask(current = '', theme?: string): Promise<string> {
    this.done?.(this.was);
    if (theme) this.box.el.dataset.theme = theme; else delete this.box.el.dataset.theme;
    this.was = current;
    this.input.value = current;
    this.ready();
    // The first time the question comes first; the keyboard waits until the field is tapped.
    this.box.show(current ? this.input : undefined);
    return new Promise((r) => { this.done = r; });
  }

  private finish(name: string) {
    const done = this.done;
    this.done = null;
    this.box.hide();
    if (name && name !== this.was) sound.name();
    done?.(name);
  }
}

// ---------------------------------------------------------------- the little house on the menu

type P3 = readonly [x: number, y: number, z: number];
/** The three seen faces of a box in true isometric, as in the 3D view: +z is the left face, +x the right. */
function block(o: readonly [number, number], u: number, at: P3, size: P3, cls: string): string {
  const [x0, y0, z0] = at, [w, h, d] = size, x1 = x0 + w, y1 = y0 + h, z1 = z0 + d;
  const p = (x: number, y: number, z: number) => `${(o[0] + (x - z) * 0.866 * u).toFixed(1)} ${(o[1] + ((x + z) * 0.5 - y) * u).toFixed(1)}`;
  const face = (f: string, ...pts: string[]) => `<path class="${f}" d="M${pts.join('L')}Z"/>`;
  return `<g class="${cls}">` +
    face('f-left', p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)) +
    face('f-right', p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1)) +
    face('f-top', p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0)) + '</g>';
}

/** The menu button's picture, 60 by 46 like its neighbours: courses fill in from the ground up, and the
 *  roof and the light in the window come last. `progress` is the share of all pieces laid, 0..1. */
export function houseGlyph(progress: number): string {
  const p = Math.max(0, Math.min(1, progress)), o: [number, number] = [30, 31], u = 6.2;
  const courses = 5, h = 0.62, w = 3, half = w / 2;
  const at = (x: number, y: number, z: number) => `${(o[0] + (x - z) * 0.866 * u).toFixed(1)} ${(o[1] + ((x + z) * 0.5 - y) * u).toFixed(1)}`;
  const line = (cls: string, ...pts: [number, number, number][]) => `<path class="${cls}" d="M${pts.map((q) => at(...q)).join('L')}Z"/>`;
  // Five courses of wall, then the roof. At least one course once anything is laid.
  const laid = p >= 1 ? courses + 1 : p > 0 ? Math.max(1, Math.round(p * courses)) : 0;
  const top = courses * h, eave = top - 0.1, ridge = top + 1.75, e = half + 0.4;
  let out = line('hg-plot', [-half - 0.7, 0, half + 0.7], [half + 0.7, 0, half + 0.7], [half + 0.7, 0, -half - 0.7], [-half - 0.7, 0, -half - 0.7]);
  for (let i = 0; i < Math.min(laid, courses); i++) out += block(o, u, [-half, i * h, -half], [w, h, w], `hg-wall${i % 2 ? ' odd' : ''}`);
  // The gable looks right, as on the street.
  const slope: [number, number, number][] = [[-e, eave, e], [e, eave, e], [e, ridge, 0], [-e, ridge, 0]];
  const gable: [number, number, number][] = [[half, top, half], [half, top, -half], [half, ridge - 0.25, 0]];
  if (laid > courses) {
    out += line('hg-gable', ...gable) + line('hg-roof', ...slope) + line('hg-verge', [e, eave, e], [e, ridge, 0], [e, ridge - 0.3, 0], [e, eave - 0.3, e]) +
      line('hg-verge', [e, ridge, 0], [e, eave, -e], [e, eave - 0.3, -e], [e, ridge - 0.3, 0]) +
      line('hg-door', [-0.45, 0, half], [0.45, 0, half], [0.45, 1.75, half], [-0.45, 1.75, half]) +
      line('hg-light', [half, 0.95, 0.5], [half, 0.95, -0.5], [half, 2, -0.5], [half, 2, 0.5]);
  } else {
    const y = laid * h;
    if (laid < courses) {
      out += line('hg-todo', [-half, y, half], [half, y, half], [half, top, half], [-half, top, half]) +
        line('hg-todo', [half, y, half], [half, y, -half], [half, top, -half], [half, top, half]);
    }
    out += line('hg-todo', ...slope) + line('hg-todo', ...gable);
  }
  return `<svg class="menu-glyph house-glyph" width="60" height="46" viewBox="0 0 60 46" aria-hidden="true">${out}</svg>`;
}

/** For markup built as a string elsewhere: a name that is safe to print, or the plain word. */
export const brickName = (name: string | null, plain = 'Brick') => esc(name || plain);
