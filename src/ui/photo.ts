// Photo mode (GAME_PLAN §27): orbit the board, pick a filter, save a PNG. It draws over the canvas and
// moves only the Stage's camera; the caller pauses the game while it is open.
import { Capacitor } from '@capacitor/core';
import { sharePictureNative } from '../app/platform';
import { damp, reducedMotion } from '../anim/motion';
import {
  GAME_PITCH, type PhotoFilter, type Stage, VIGNETTE_CSS, WORDMARK, filterCss, wordmarkLayout,
} from '../render/scene';
import './photo.css';

export interface PhotoHandlers {
  onSaved(): void;
  onClose(): void;
  /** Level reference for the file name ('L07', 'daily:2026-12-12'). */
  level?(): string;
  /** The shutter was pressed (sound, haptics). */
  onShutter?(): void;
}

const FILTERS: readonly [PhotoFilter, string][] = [['none', 'Plain'], ['warm', 'Warm'], ['dusk', 'Dusk'], ['mono', 'Mono']];

/** [min, max, how far it gives past the end while a finger is down]. */
const YAW = [-50, 50, 7] as const;
const PITCH = [20, 60, 5] as const;
const ZOOM = [0.7, 2.6, 0.15] as const;
const DEG_PER_PX = { yaw: 0.22, pitch: 0.18 };

type Range = readonly [number, number, number];
const clamp = (v: number, [lo, hi]: Range) => Math.min(hi, Math.max(lo, v));
/** Soft limit: past the end the view follows less and less, and settles back on release. */
const soft = (v: number, r: Range) => {
  const end = clamp(v, r), over = Math.abs(v - end);
  return end + Math.sign(v - end) * r[2] * (1 - Math.exp(-over / (r[2] * 2)));
};

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const pad2 = (n: number) => String(n).padStart(2, '0');

const svg = (body: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
/** A tiny brick on the mustard ground, so each filter button shows what it does. */
const SWATCH = `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" fill="#E3DC4E"/><path d="M20 17.5 33 25 20 32.5 7 25Z" fill="#F7EE5C"/><path d="M20 7.5 26.5 11.25 20 15 13.5 11.25Z" fill="#E2463A"/><path d="M13.5 11.25 20 15V28.5L13.5 24.75Z" fill="#D3261E"/><path d="M26.5 11.25 20 15V28.5L26.5 24.75Z" fill="#A81C16"/></svg>`;

export class PhotoMode {
  private readonly el: HTMLElement;
  private readonly view: HTMLElement;
  private readonly mark: HTMLElement;
  private readonly note: HTMLElement;
  private readonly sheet: HTMLElement;
  private isOpen = false;
  private busy = false;
  private filter: PhotoFilter = 'none';
  private watermark = true;
  /** Where the camera is going (may be past a limit while dragging) and where it is now. */
  private goal = { yaw: 0, pitch: GAME_PITCH, zoom: 1 };
  private now = { yaw: 0, pitch: GAME_PITCH, zoom: 1 };
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private press: { x: number; y: number; t: number } | null = null;
  private lastTap: { x: number; y: number; t: number } | null = null;
  private raf = 0;
  private last = 0;
  private noteTimer = 0;
  private imageUrl = '';
  private returnFocus: HTMLElement | null = null;

  constructor(root: HTMLElement, private readonly stage: () => Stage, private readonly h: PhotoHandlers) {
    const el = this.el = document.createElement('div');
    el.className = 'photo';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Photo mode');
    el.innerHTML = `
      <div class="photo-view"></div>
      <div class="photo-mark" aria-hidden="true">${WORDMARK}</div>
      <div class="photo-flash"></div>
      <button type="button" class="photo-btn photo-close" aria-label="Close photo mode">${svg('<path d="M6 6l12 12M18 6L6 18"/>')}</button>
      <button type="button" class="photo-btn photo-mark-btn" aria-label="Bricked wordmark" aria-pressed="true">${svg('<path d="M6 7V5h12v2M12 5v14M9.5 19h5"/>')}</button>
      <div class="photo-dock">
        <p class="photo-note" role="status"></p>
        <div class="photo-filters" role="group" aria-label="Filter">${FILTERS.map(([id, name]) => `
          <button type="button" data-filter="${id}" aria-pressed="${id === 'none'}"><span class="photo-swatch">${SWATCH}</span>${name}</button>`).join('')}
        </div>
        <button type="button" class="photo-shutter" aria-label="Take the picture"><span></span></button>
      </div>
      <div class="photo-sheet" role="dialog" aria-label="Your picture">
        <img alt="Your picture of the board" />
        <p>Press and hold the picture to save it. If nothing happens, take a screenshot.</p>
        <button type="button">Done</button>
      </div>`;
    root.appendChild(el);
    const q = (s: string) => el.querySelector<HTMLElement>(s)!;
    this.view = q('.photo-view');
    this.mark = q('.photo-mark');
    this.note = q('.photo-note');
    this.sheet = q('.photo-sheet');
    this.view.style.background = VIGNETTE_CSS;
    for (const b of el.querySelectorAll<HTMLElement>('[data-filter]')) {
      const id = b.dataset.filter as PhotoFilter;
      b.querySelector<HTMLElement>('.photo-swatch')!.style.filter = filterCss(id);
      b.addEventListener('click', () => this.setFilter(id));
    }
    q('.photo-close').addEventListener('click', () => this.close());
    q('.photo-shutter').addEventListener('click', () => { void this.shoot(); });
    q('.photo-sheet button').addEventListener('click', () => this.closeSheet());
    const markBtn = q('.photo-mark-btn');
    markBtn.addEventListener('click', () => {
      this.watermark = !this.watermark;
      markBtn.setAttribute('aria-pressed', String(this.watermark));
      this.mark.classList.toggle('off', !this.watermark);
    });

    const v = this.view;
    v.addEventListener('pointerdown', (e) => this.down(e));
    v.addEventListener('pointermove', (e) => this.move(e));
    v.addEventListener('pointerup', (e) => this.up(e));
    v.addEventListener('pointercancel', (e) => this.lift(e));
    v.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
  }

  get active() { return this.isOpen; }

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.goal = { yaw: 0, pitch: GAME_PITCH, zoom: 1 };
    this.now = { ...this.goal };
    this.fingers.clear();
    this.press = this.lastTap = null;
    this.returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.documentElement.toggleAttribute('data-photo', true);
    this.el.classList.toggle('still', reducedMotion());
    this.el.classList.add('on');
    this.setFilter(this.filter);
    this.layoutMark();
    this.say('Drag to look around, pinch to zoom, double-tap to reset', 5000);
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('resize', this.layoutMark);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
    this.el.querySelector<HTMLElement>('.photo-shutter')!.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.noteTimer);
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('resize', this.layoutMark);
    this.closeSheet();
    this.el.classList.remove('on');
    document.documentElement.toggleAttribute('data-photo', false);
    this.stage().renderer.domElement.style.filter = '';
    this.stage().resetOrbit(true);
    this.returnFocus?.focus({ preventScroll: true });
    this.h.onClose();
  }

  /** Android back / Esc: the picture first, then photo mode itself. */
  back() {
    if (this.sheet.classList.contains('on')) this.closeSheet(); else this.close();
  }

  // ---------------------------------------------------------------- camera

  private tick = (t: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(Math.max(t - this.last, 0) / 1000, 0.1);
    this.last = t;
    const to = { yaw: soft(this.goal.yaw, YAW), pitch: soft(this.goal.pitch, PITCH), zoom: soft(this.goal.zoom, ZOOM) };
    const n = this.now;
    if (n.yaw === to.yaw && n.pitch === to.pitch && n.zoom === to.zoom) return;
    const near = Math.abs(to.yaw - n.yaw) + Math.abs(to.pitch - n.pitch) + Math.abs(to.zoom - n.zoom) * 50 < 0.01;
    this.now = near || reducedMotion() ? to : {
      yaw: damp(n.yaw, to.yaw, 11, dt), pitch: damp(n.pitch, to.pitch, 11, dt), zoom: damp(n.zoom, to.zoom, 11, dt),
    };
    this.stage().setOrbit(this.now.yaw, this.now.pitch, this.now.zoom);
  };

  private settle() {
    const g = this.goal;
    this.goal = { yaw: clamp(g.yaw, YAW), pitch: clamp(g.pitch, PITCH), zoom: clamp(g.zoom, ZOOM) };
  }

  private home() { this.goal = { yaw: 0, pitch: GAME_PITCH, zoom: 1 }; }

  private down(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.view.setPointerCapture(e.pointerId);
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Only a lone finger can be a tap; a second one makes it a pinch.
    this.press = this.fingers.size === 1 ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
  }

  private move(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    if (this.fingers.size === 1) {
      // The board turns with the finger, so the camera goes the other way; dragging down looks from above.
      this.goal.yaw -= dx * DEG_PER_PX.yaw;
      this.goal.pitch += dy * DEG_PER_PX.pitch;
      f.x = e.clientX; f.y = e.clientY;
    } else {
      const before = this.spread();
      f.x = e.clientX; f.y = e.clientY;
      if (before > 10) this.goal.zoom *= this.spread() / before;
    }
    if (this.press && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > 10) this.press = null;
  }

  private spread() {
    const [a, b] = [...this.fingers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private up(e: PointerEvent) {
    const p = this.press;
    this.lift(e);
    if (!p || e.timeStamp - p.t > 300) { this.lastTap = null; return; }
    const l = this.lastTap;
    if (l && e.timeStamp - l.t < 350 && Math.hypot(e.clientX - l.x, e.clientY - l.y) < 40) {
      this.lastTap = null;
      this.home();
    } else this.lastTap = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  }

  private lift(e: PointerEvent) {
    this.fingers.delete(e.pointerId);
    this.press = null;
    if (!this.fingers.size) this.settle();
  }

  private wheel(e: WheelEvent) {
    e.preventDefault(); // a trackpad pinch would zoom the page
    const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    this.goal.zoom = clamp(this.goal.zoom * Math.exp(-px * (e.ctrlKey ? 0.01 : 0.0015)), ZOOM);
  }

  private onKey = (e: KeyboardEvent) => {
    // Nothing typed here may reach the paused game or the HUD. Tab, Enter and Space still work.
    e.stopImmediatePropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const g = this.goal;
    if (e.key === 'Escape') this.back();
    else if (this.sheet.classList.contains('on')) return;
    else if (e.key === 'ArrowLeft') g.yaw -= 6;
    else if (e.key === 'ArrowRight') g.yaw += 6;
    else if (e.key === 'ArrowUp') g.pitch += 4;
    else if (e.key === 'ArrowDown') g.pitch -= 4;
    else if (e.key === '+' || e.key === '=') g.zoom *= 1.12;
    else if (e.key === '-') g.zoom /= 1.12;
    else if (e.key === '0') this.home();
    else return;
    e.preventDefault();
    this.settle();
  };

  // ---------------------------------------------------------------- look

  private setFilter(f: PhotoFilter) {
    this.filter = f;
    for (const b of this.el.querySelectorAll<HTMLElement>('[data-filter]')) {
      b.setAttribute('aria-pressed', String(b.dataset.filter === f));
    }
    this.stage().renderer.domElement.style.filter = f === 'none' ? '' : filterCss(f);
  }

  /** The wordmark preview uses the export's own layout, so what you see is what is saved. */
  private layoutMark = () => {
    const { size, y, spacing } = wordmarkLayout(window.innerWidth, window.innerHeight);
    Object.assign(this.mark.style, {
      fontSize: `${size}px`, top: `${y - size / 2}px`, letterSpacing: `${spacing}em`, paddingLeft: `${spacing}em`,
    });
  };

  private say(text: string, ms = 2600) {
    clearTimeout(this.noteTimer);
    this.note.textContent = text;
    this.note.classList.add('on');
    this.noteTimer = window.setTimeout(() => this.note.classList.remove('on'), ms);
  }

  // ---------------------------------------------------------------- saving

  private async shoot() {
    if (this.busy || !this.isOpen) return;
    this.busy = true;
    this.el.classList.add('busy', 'blink');
    this.h.onShutter?.();
    try {
      // Let the press and the flash paint before the big render blocks a few frames.
      await frame();
      await frame();
      const blob = await this.stage().capture(2, { filter: this.filter, watermark: this.watermark });
      this.el.classList.remove('blink');
      const done = await this.save(blob);
      if (done) this.h.onSaved();
    } catch {
      if (this.isOpen) this.say('The picture didn’t work. Please try again.');
    } finally {
      this.busy = false;
      this.el.classList.remove('busy', 'blink');
    }
  }

  private fileName() {
    const d = new Date();
    const level = (this.h.level?.() ?? '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    return `bricked-${level ? `${level}-` : ''}${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}.png`;
  }

  /** Share sheet, else a download, else (app WebViews without either) the picture itself to long-press.
   *  True only when the picture is known to have left the game. */
  private async save(blob: Blob): Promise<boolean> {
    if (Capacitor.isNativePlatform()) {
      const r = await sharePictureNative(blob, this.fileName());
      if (r !== 'failed') this.say(r === 'shared' ? 'Shared. The brick’s good side, too.' : 'Not saved');
      if (r !== 'failed') return r === 'shared';
    }
    const file = new File([blob], this.fileName(), { type: 'image/png' });
    const data = { files: [file] };
    if (typeof navigator.share === 'function' && navigator.canShare?.(data)) {
      try {
        await navigator.share(data);
        this.say('Shared. The brick’s good side, too.');
        return true;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') { this.say('Not saved'); return false; }
        // Refused (for example, the tap expired during a slow render): use the next way.
      }
    }
    const url = URL.createObjectURL(blob);
    if (!Capacitor.isNativePlatform()) {
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000); // some browsers read it late
      this.say('Saved to your downloads');
      return true;
    }
    if (!this.isOpen) { URL.revokeObjectURL(url); return false; }
    this.imageUrl = url;
    this.sheet.querySelector('img')!.src = url;
    this.sheet.classList.add('on');
    this.sheet.querySelector('button')!.focus({ preventScroll: true });
    return false;
  }

  private closeSheet() {
    this.sheet.classList.remove('on');
    if (!this.imageUrl) return;
    this.sheet.querySelector('img')!.removeAttribute('src');
    URL.revokeObjectURL(this.imageUrl);
    this.imageUrl = '';
  }
}
