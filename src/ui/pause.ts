// The pause sheet (GAME_PLAN §18): a bottom sheet from the HUD's ⋯ button, Escape or Android back.
// It hides itself before any action, so whatever main opens next never sits under it.
import { Overlay, icon } from './hud';
import { smallTalk } from './words';

export interface PauseHandlers {
  onResume(): void;
  onRestart(): void;
  onHint(): void;
  onGuide(): void;
  onPhoto(): void;
  onSettings(): void;
  onLeave(): void;
}

/** Movement before a press becomes a drag. */
const SLOP_PX = 8;
/** Pulled down this far, or flicked this fast (px per ms), the sheet closes. */
const CLOSE_PX = 90;
const CLOSE_SPEED = 0.5;

const tile = (p: string, svg: string, label: string) => `<button class="pn-tile" data-p="${p}">${svg}<span>${label}</span></button>`;

export class PauseSheet {
  private ov: Overlay;
  private sheet: HTMLElement;
  private drag: { id: number; y0: number; y: number; t: number; speed: number; on: boolean } | null = null;
  private swallowClick = false;
  private confirm = false;

  constructor(root: HTMLElement, private h: PauseHandlers) {
    this.ov = new Overlay(root, 'pn-sheet-wrap', 'Paused', `
      <div class="pn-scrim" data-p="resume"></div>
      <div class="pn-sheet">
        <i class="pn-grab" aria-hidden="true"></i>
        <header><small>Paused</small><h2></h2><p class="pn-aside"></p></header>
        <div class="pn-menu">
          <button class="pn-btn strong wide" data-p="resume">${icon.play}Resume</button>
          <div class="pn-tiles">
            ${tile('restart', icon.restart, 'Restart')}
            ${tile('hint', icon.hint, 'Hint')}
            ${tile('guide', icon.help, 'How tiles work')}
            ${tile('photo', icon.photo, 'Photo')}
            ${tile('settings', icon.settings, 'Settings')}
            ${tile('leave', icon.leave, 'Leave')}
          </div>
        </div>
        <div class="pn-ask" hidden>
          <p>Leave this level? Your moves are kept for next time.</p>
          <div class="pn-line">
            <button class="pn-btn" data-p="stay">Stay</button>
            <button class="pn-btn strong" data-p="leave-now">Leave</button>
          </div>
        </div>
      </div>`, () => this.resume());
    this.sheet = this.ov.q('.pn-sheet');
    const el = this.ov.el;
    el.addEventListener('click', (e) => {
      if (!this.swallowClick) return;
      this.swallowClick = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
    el.addEventListener('click', (e) => this.act((e.target as HTMLElement).closest<HTMLElement>('[data-p]')?.dataset.p));
    this.sheet.addEventListener('pointerdown', (e) => this.down(e));
    this.sheet.addEventListener('pointermove', (e) => this.move(e));
    this.sheet.addEventListener('pointerup', (e) => this.up(e, false));
    this.sheet.addEventListener('pointercancel', (e) => this.up(e, true));
  }

  get visible() { return this.ov.visible; }

  /** `confirmLeave` makes Leave ask first; `ask` opens straight on that question (the HUD's back arrow). */
  show(title: string, opts: { confirmLeave?: boolean; ask?: boolean } = {}) {
    this.ov.q('h2').textContent = title;
    this.ov.q('.pn-aside').textContent = smallTalk();
    this.confirm = opts.confirmLeave ?? false;
    this.ask(opts.ask ?? false);
    this.ov.show();
  }

  hide() { this.ov.hide(); }

  private ask(on: boolean) {
    this.ov.q('.pn-menu').hidden = on;
    this.ov.q('.pn-ask').hidden = !on;
    if (on && this.visible) this.ov.q('[data-p="stay"]').focus({ preventScroll: true });
  }

  private resume() { this.hide(); this.h.onResume(); }

  private act(p: string | undefined) {
    if (!p) return;
    if (p === 'leave' && this.confirm) { this.ask(true); return; }
    if (p === 'resume' || p === 'stay') { this.resume(); return; }
    this.hide();
    switch (p) {
      case 'restart': this.h.onRestart(); break;
      case 'hint': this.h.onHint(); break;
      case 'guide': this.h.onGuide(); break;
      case 'photo': this.h.onPhoto(); break;
      case 'settings': this.h.onSettings(); break;
      case 'leave': case 'leave-now': this.h.onLeave(); break;
    }
  }

  // ---------------------------------------------------------------- drag down to close

  private down(e: PointerEvent) {
    this.swallowClick = false;
    if (!e.isPrimary || e.button !== 0) return;
    this.drag = { id: e.pointerId, y0: e.clientY, y: e.clientY, t: e.timeStamp, speed: 0, on: false };
  }

  private move(e: PointerEvent) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const dt = Math.max(e.timeStamp - d.t, 1);
    d.speed = d.speed * 0.6 + ((e.clientY - d.y) / dt) * 0.4; // smoothed: the last event alone is noisy
    d.y = e.clientY;
    d.t = e.timeStamp;
    const dy = e.clientY - d.y0;
    if (!d.on) {
      if (dy < SLOP_PX) return;
      d.on = true;
      this.sheet.setPointerCapture(e.pointerId);
      this.sheet.classList.add('dragging');
    }
    this.sheet.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }

  private up(e: PointerEvent, cancelled: boolean) {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    this.drag = null;
    if (!d.on) return;
    // The release may land on a button: it must not press it.
    this.swallowClick = true;
    window.setTimeout(() => { this.swallowClick = false; }, 0);
    // Dropping the inline transform lets the CSS transition carry on from where the finger left it.
    this.sheet.classList.remove('dragging');
    this.sheet.style.transform = '';
    const still = e.timeStamp - d.t > 80; // paused before letting go: not a flick
    if (!cancelled && (e.clientY - d.y0 > CLOSE_PX || (!still && d.speed > CLOSE_SPEED))) this.resume();
  }
}
