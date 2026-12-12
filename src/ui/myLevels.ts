// My levels (GAME_PLAN §25): the list of levels the player made, with play, edit, share and delete,
// plus a box for codes from friends. Also home to the few DOM helpers the editor shares.
import './editor.css';
import { Capacitor } from '@capacitor/core';
import { WEB_URL, shareTextNative } from '../app/platform';
import type { CustomLevel } from '../app/store';
import { reducedMotion } from '../anim/motion';
import { decodeLevel } from '../core/codec';
import { type Level, type Tile, parseLevel } from '../core/level';
import { PALETTES, type Palette, type ThemeName } from '../render/palette';

// ---------------------------------------------------------------- shared helpers

export const icon = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const BACK = icon('<path d="m15 5-7 7 7 7"/>');

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** The theme on screen now (main sets it on <html>). */
export function themeName(): ThemeName {
  const t = document.documentElement.dataset.theme;
  return t && t in PALETTES ? (t as ThemeName) : 'mustard';
}

/** Cancels the open question, if there is one. */
let cancelOpen: (() => void) | null = null;
export const dialogOpen = () => cancelOpen !== null;
/** For the back button: answers "no" to an open question. False when there is none. */
export function cancelDialog(): boolean {
  if (!cancelOpen) return false;
  cancelOpen();
  return true;
}

let uid = 0;

/** A small yes/no question over `root`. Resolves false on cancel, Esc or a tap outside. */
export function askConfirm(root: HTMLElement, o: { title: string; text: string; ok: string; cancel: string }): Promise<boolean> {
  cancelOpen?.();
  return new Promise((resolve) => {
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const id = `ed-ask-${++uid}`;
    const wrap = el('div', 'ed-ask');
    const card = el('div', 'ed-ask-card');
    card.setAttribute('role', 'alertdialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', `${id}-t`);
    card.setAttribute('aria-describedby', `${id}-d`);
    const title = el('h3', '', o.title), text = el('p', '', o.text);
    title.id = `${id}-t`;
    text.id = `${id}-d`;
    const row = el('div', 'ed-ask-row');
    const no = el('button', 'ed-pill', o.cancel), yes = el('button', 'ed-pill ed-danger', o.ok);
    no.type = yes.type = 'button';
    row.append(no, yes);
    card.append(title, text, row);
    wrap.append(card);

    const finish = (ok: boolean) => {
      if (cancelOpen !== cancel) return;
      cancelOpen = null;
      window.removeEventListener('keydown', onKey, true);
      wrap.remove();
      if (back?.isConnected) back.focus({ preventScroll: true });
      resolve(ok);
    };
    const cancel = () => finish(false);
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      // Only two stops, so Tab just swaps between them.
      else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === no ? yes : no).focus(); }
    };
    cancelOpen = cancel;
    no.addEventListener('click', cancel);
    yes.addEventListener('click', () => finish(true));
    wrap.addEventListener('click', (e) => { if (e.target === wrap) cancel(); });
    window.addEventListener('keydown', onKey, true);
    root.append(wrap);
    no.focus({ preventScroll: true });
  });
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older WebViews and plain http: the selection way still works there.
    const t = el('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0;user-select:text;-webkit-user-select:text';
    document.body.append(t);
    t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* the code stays on screen to copy by hand */ }
    t.remove();
    return ok;
  }
}

// ---------------------------------------------------------------- thumbnails

const topColour = (t: Tile, p: Palette): string => {
  switch (t.t) {
    case 'goal': return p.holeWall;
    case 'glass': return p.glassTop;
    case 'bridge': return p.beamTop;
    case 'soft': return p.softSide;
    case 'firm': return p.firmRight;
    case 'split': return p.marker;
    case 'sand': return p.sandTop;
    case 'ice': return p.iceTop;
    default: return p.top;
  }
};

/** A tiny isometric drawing of the level (numbers and palette colours only, so it is safe as HTML). */
function thumbnail(L: Level, p: Palette): string {
  const s: string[] = [];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const cells: [number, number][] = [];
  for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) if (L.tiles[y][x].t !== 'void') cells.push([x, y]);
  cells.sort((a, b) => a[0] + a[1] - b[0] - b[1]); // far to near
  for (const [x, y] of cells) {
    const cx = (x - y) * 10, cy = (x + y) * 5.8;
    x0 = Math.min(x0, cx - 10); x1 = Math.max(x1, cx + 10);
    y0 = Math.min(y0, cy - 6); y1 = Math.max(y1, cy + 10);
    const out = (t: Tile) => t.t === 'bridge' && L.initBeams[t.i] === '0';
    const a = out(L.tiles[y][x]) ? ' opacity=".45"' : '';
    s.push(`<g${a}><path d="M${cx - 9.6} ${cy}L${cx} ${cy + 5.6}V${cy + 9.6}L${cx - 9.6} ${cy + 4}Z" fill="${p.left}"/>`
      + `<path d="M${cx + 9.6} ${cy}L${cx} ${cy + 5.6}V${cy + 9.6}L${cx + 9.6} ${cy + 4}Z" fill="${p.right}"/>`
      + `<path d="M${cx} ${cy - 5.6}L${cx + 9.6} ${cy}L${cx} ${cy + 5.6}L${cx - 9.6} ${cy}Z" fill="${topColour(L.tiles[y][x], p)}"/></g>`);
    if (x === L.start[0] && y === L.start[1]) {
      y0 = Math.min(y0, cy - 23);
      s.push(`<path d="M${cx - 8} ${cy - 18}L${cx} ${cy - 13.4}V${cy + 4.6}L${cx - 8} ${cy}Z" fill="${p.brickLeft}"/>`
        + `<path d="M${cx + 8} ${cy - 18}L${cx} ${cy - 13.4}V${cy + 4.6}L${cx + 8} ${cy}Z" fill="${p.brickRight}"/>`
        + `<path d="M${cx} ${cy - 22.6}L${cx + 8} ${cy - 18}L${cx} ${cy - 13.4}L${cx - 8} ${cy - 18}Z" fill="${p.brickTop}"/>`);
    }
  }
  return `<svg viewBox="${x0 - 2} ${y0 - 2} ${x1 - x0 + 4} ${y1 - y0 + 4}" aria-hidden="true">${s.join('')}</svg>`;
}

function thumbFor(code: string): string {
  try {
    const def = decodeLevel(code);
    return def ? thumbnail(parseLevel(def), PALETTES[themeName()]) : '';
  } catch {
    return ''; // a damaged save still lists, just without a picture
  }
}

// ---------------------------------------------------------------- the screen

export interface MyLevelsHandlers {
  onNew(): void;
  onEdit(l: CustomLevel): void;
  onPlay(l: CustomLevel): void;
  onDelete(id: string): void;
  /** True when the code was good (main then plays the level). */
  onCode(code: string): boolean;
  onClose(): void;
}

const niceDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

export class MyLevels {
  private readonly el: HTMLElement;
  private readonly list: HTMLElement;
  private readonly form: HTMLFormElement;
  private readonly input: HTMLInputElement;
  private readonly msg: HTMLElement;
  private readonly live: HTMLElement;
  private levels: CustomLevel[] = [];
  private open_ = false;

  constructor(root: HTMLElement, private h: MyLevelsHandlers) {
    this.el = el('section', 'ml hidden');
    this.el.setAttribute('aria-label', 'My levels');
    this.el.setAttribute('inert', '');
    this.el.innerHTML = `
      <div class="ml-col">
        <header class="ml-head">
          <button type="button" class="ed-btn" data-a="close" aria-label="Back to the menu">${BACK}</button>
          <h2 tabindex="-1">My levels</h2>
          <button type="button" class="ed-pill ed-primary" data-a="new">New level</button>
        </header>
        <form class="ml-code" novalidate>
          <label for="ml-code-in">Enter a code</label>
          <div class="ml-code-row">
            <input id="ml-code-in" type="text" placeholder="BRK1-…" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-describedby="ml-code-msg">
            <button type="submit" class="ed-pill">Open</button>
          </div>
          <p id="ml-code-msg" class="ml-msg" role="status"></p>
        </form>
        <div class="ml-list"></div>
        <p class="ed-sr" role="status"></p>
      </div>`;
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector(s) as T;
    this.list = q('.ml-list');
    this.form = q<HTMLFormElement>('form');
    this.input = q<HTMLInputElement>('input');
    this.msg = q('.ml-msg');
    this.live = q('.ed-sr');
    q('[data-a="close"]').addEventListener('click', () => this.h.onClose());
    q('[data-a="new"]').addEventListener('click', () => this.h.onNew());
    this.form.addEventListener('submit', (e) => { e.preventDefault(); this.submitCode(); });
    this.input.addEventListener('input', () => this.say('', false));
    root.append(this.el);
  }

  get visible() { return this.open_; }

  show(levels: CustomLevel[]): void {
    this.levels = [...levels];
    this.render();
    if (this.open_) return;
    this.open_ = true;
    this.el.classList.toggle('rm', reducedMotion());
    this.say('', false);
    this.input.value = '';
    this.el.classList.remove('hidden');
    this.el.removeAttribute('inert');
    this.el.scrollTop = 0;
    window.addEventListener('keydown', this.onKey, true);
    requestAnimationFrame(() => { if (this.open_) this.el.querySelector('h2')?.focus({ preventScroll: true }); });
  }

  hide(): void {
    if (!this.open_) return;
    this.open_ = false;
    cancelDialog();
    window.removeEventListener('keydown', this.onKey, true);
    this.el.classList.add('hidden');
    this.el.setAttribute('inert', '');
  }

  /** The Android back button (or Esc): closes a question first, then the screen. */
  back(): boolean {
    if (!this.open_) return false;
    if (!cancelDialog()) this.h.onClose();
    return true;
  }

  private onKey = (e: KeyboardEvent) => {
    if (dialogOpen()) return; // the question handles its own keys
    e.stopPropagation(); // typing a code must never move the brick behind the screen
    if (e.key === 'Escape') { e.preventDefault(); this.back(); }
  };

  // ---------------------------------------------------------------- codes

  private say(text: string, bad: boolean) {
    this.msg.textContent = text;
    this.form.classList.toggle('bad', bad);
    this.input.setAttribute('aria-invalid', String(bad));
  }

  private submitCode() {
    const raw = this.input.value.trim();
    if (!raw) { this.say('Paste a code first.', true); this.input.focus(); return; }
    // A whole link, or a code inside a chat message, works too.
    const m = /brk1-([\w-]+)/i.exec(raw);
    if (!m) { this.say('Level codes start with BRK1-. Check that you copied all of it.', true); return; }
    if (this.h.onCode(`BRK1-${m[1]}`)) { this.say('', false); this.input.value = ''; return; }
    this.say('That code doesn’t open. A piece may be missing, so try copying it again.', true);
  }

  // ---------------------------------------------------------------- the list

  private render() {
    if (!this.levels.length) {
      const box = el('div', 'ml-empty');
      const pic = el('div', 'ml-empty-pic');
      pic.innerHTML = thumbnail(EMPTY_PICTURE, PALETTES[themeName()]);
      const go = el('button', 'ed-pill ed-primary', 'Make your first level');
      go.type = 'button';
      go.addEventListener('click', () => this.h.onNew());
      box.append(pic, el('h3', '', 'Nothing here yet'), el('p', '', 'Lay a few tiles, add a start and a goal, and see if a friend can roll through it.'), go);
      this.list.replaceChildren(box);
      return;
    }
    const newest = [...this.levels].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const ul = el('ul');
    ul.append(...newest.map((l) => this.card(l)));
    this.list.replaceChildren(ul);
  }

  private card(l: CustomLevel): HTMLElement {
    const name = l.name || 'Untitled';
    const li = el('li', 'ml-card');
    const pic = el('div', 'ml-pic');
    pic.innerHTML = thumbFor(l.code);
    const info = el('div', 'ml-info');
    info.append(
      el('h3', '', name),
      el('p', '', [`Par ${l.par}`, l.best !== undefined ? `Best ${l.best}` : 'Not solved yet'].join(' · ')),
      el('p', 'ml-date', niceDate(l.createdAt)),
    );
    const row = el('div', 'ml-actions');
    const share = el('div', 'ml-share');
    share.hidden = true;
    const button = (text: string, cls: string, fn: () => void) => {
      const b = el('button', `ed-pill ${cls}`.trim(), text);
      b.type = 'button';
      b.setAttribute('aria-label', `${text} ${name}`);
      b.addEventListener('click', fn);
      row.append(b);
      return b;
    };
    button('Play', 'ed-primary', () => this.h.onPlay(l));
    button('Edit', '', () => this.h.onEdit(l));
    const sb = button('Share', '', () => {
      const opening = share.hidden;
      share.hidden = !opening;
      sb.setAttribute('aria-expanded', String(opening));
      if (!opening) return;
      this.fillShare(share, l);
      void this.copy(share, l.code, 'Code copied. Send it to a friend.');
    });
    sb.setAttribute('aria-expanded', 'false');
    button('Delete', 'ed-quiet', () => { void this.remove(l, name); });
    li.append(pic, info, row, share);
    return li;
  }

  private fillShare(box: HTMLElement, l: CustomLevel) {
    const code = el('input', 'ml-share-code');
    code.readOnly = true;
    code.value = l.code;
    code.setAttribute('aria-label', 'Level code');
    code.addEventListener('focus', () => code.select());
    const row = el('div', 'ml-share-row');
    const copyCode = el('button', 'ed-pill', 'Copy code');
    copyCode.type = 'button';
    copyCode.addEventListener('click', () => { void this.copy(box, l.code, 'Code copied.'); });
    row.append(copyCode);
    if (Capacitor.isNativePlatform()) {
      // Inside the app the page itself lives at localhost, so the link points at the web version.
      const send = el('button', 'ed-pill', 'Share link');
      send.type = 'button';
      send.addEventListener('click', () => { void shareTextNative(`${l.name}, a Bricked level: ${WEB_URL}#play=${l.code}`); });
      row.append(send);
    } else {
      const url = `${location.origin}${location.pathname}#play=${l.code}`;
      const copyLink = el('button', 'ed-pill', 'Copy link');
      copyLink.type = 'button';
      copyLink.addEventListener('click', () => { void this.copy(box, url, 'Link copied. It opens straight into the level.'); });
      row.append(copyLink);
    }
    box.replaceChildren(code, row, el('p', 'ml-msg'));
  }

  private async copy(box: HTMLElement, text: string, done: string) {
    const ok = await copyText(text);
    const said = ok ? done : 'Couldn’t copy by itself. Press and hold the code to copy it.';
    const msg = box.querySelector('.ml-msg');
    if (msg) msg.textContent = said;
    this.live.textContent = said;
  }

  private async remove(l: CustomLevel, name: string) {
    const ok = await askConfirm(this.el, {
      title: `Delete “${name}”?`, text: 'It can’t be brought back unless you shared its code.', ok: 'Delete', cancel: 'Keep it',
    });
    if (!ok) return;
    this.levels = this.levels.filter((x) => x.id !== l.id);
    this.render();
    this.live.textContent = `${name} deleted.`;
    this.h.onDelete(l.id);
  }
}

/** The little board on the empty screen. */
const EMPTY_PICTURE = parseLevel({
  id: 'empty', name: '', map: ['S##.', '.###', '..#G'], par: 0, solution: '', shortest: 0,
});
