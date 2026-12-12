// The rewind scrubber (GAME_PLAN §21): a strip of move dots that slides up when Undo is held. The finger
// that opened it can slide straight up onto the strip, or let go and come back to it.
import { Overlay } from './hud';

export interface ScrubHandlers {
  /** Preview the position after `i` moves. Fires once per change. */
  onScrub(i: number): void;
  onCommit(): void;
  onCancel(): void;
}

/** Past this many moves, dots would merge: draw every second, third… one. */
const MAX_DOTS = 40;
/** Dragged this far above or below the strip, letting go cancels. */
const OFF_PX = 72;
/** While the strip slides up it passes under the resting thumb, which must not grab it. */
const SETTLE_MS = 300;

export class Scrubber {
  private ov: Overlay;
  private track: HTMLElement;
  private line: HTMLElement;
  private total = 0;
  private start = 0;
  private at = 0;
  /** The pointer steering the strip, and whether it has strayed off it. */
  private finger: number | null = null;
  private off = false;
  private openedAt = 0;

  constructor(root: HTMLElement, private h: ScrubHandlers) {
    this.ov = new Overlay(root, 'pn-scrub', 'Rewind', `
      <div class="pn-scrub-count"><b></b><small aria-hidden="true"></small></div>
      <div class="pn-track" role="slider" tabindex="0" aria-label="Moves" aria-valuemin="0">
        <div class="pn-track-line"><i class="pn-kept"></i><div class="pn-dots"></div><i class="pn-knob"></i></div>
      </div>
      <div class="pn-line"><small class="pn-scrub-hint"></small><button class="pn-btn" data-p="cancel">Cancel</button></div>`,
    () => this.cancel(), (e) => this.key(e));
    this.track = this.ov.q('.pn-track');
    this.line = this.ov.q('.pn-track-line');
    this.ov.q('[data-p="cancel"]').addEventListener('click', () => this.cancel());
  }

  get visible() { return this.ov.visible; }

  /** `total` committed moves, with the board now standing after move `at` (normally the last). */
  open(total: number, at: number) {
    if (this.visible) return;
    if (total < 1) { this.h.onCancel(); return; }
    this.total = total;
    this.start = this.at = Math.min(Math.max(at, 0), total);
    this.finger = null;
    this.off = false;
    this.openedAt = performance.now();
    const every = Math.ceil(total / MAX_DOTS);
    let dots = '';
    for (let i = 0; i <= total; i += every) dots += `<i data-i="${i}" style="left:${((i / total) * 100).toFixed(2)}%"></i>`;
    this.ov.q('.pn-dots').innerHTML = dots;
    this.track.setAttribute('aria-valuemax', String(total));
    this.paint();
    // The finger may still be down on the Undo button, which keeps its events: listen on the window.
    window.addEventListener('pointerdown', this.down, true);
    window.addEventListener('pointermove', this.move, true);
    window.addEventListener('pointerup', this.up, true);
    window.addEventListener('pointercancel', this.lost, true);
    this.ov.show(this.track);
  }

  close() {
    window.removeEventListener('pointerdown', this.down, true);
    window.removeEventListener('pointermove', this.move, true);
    window.removeEventListener('pointerup', this.up, true);
    window.removeEventListener('pointercancel', this.lost, true);
    this.finger = null;
    this.ov.hide();
  }

  private commit() {
    if (this.at === this.start) { this.cancel(); return; } // nothing to take back
    this.close();
    this.h.onCommit();
  }

  private cancel() {
    if (!this.visible) return;
    this.close();
    this.h.onCancel();
  }

  // ---------------------------------------------------------------- pointer

  private down = (e: PointerEvent) => {
    if (this.finger !== null || e.button !== 0 || !this.track.contains(e.target as Node)) return;
    this.finger = e.pointerId;
    this.follow(e);
  };

  private move = (e: PointerEvent) => {
    if (this.finger === null) {
      if (performance.now() - this.openedAt < SETTLE_MS) return;
      const r = this.track.getBoundingClientRect();
      const on = e.clientY >= r.top && e.clientY <= r.bottom;
      if (!e.buttons || !on) return;
      this.finger = e.pointerId;
    }
    if (e.pointerId === this.finger) this.follow(e);
  };

  private up = (e: PointerEvent) => {
    if (e.pointerId !== this.finger) return; // the Undo hold ended off the strip: stay open for a second touch
    this.finger = null;
    if (this.off) this.cancel(); else this.commit();
  };

  /** The system took the pointer away: back to the start, still open. */
  private lost = (e: PointerEvent) => {
    if (e.pointerId !== this.finger) return;
    this.finger = null;
    this.off = false;
    this.go(this.start);
    this.paint();
  };

  private follow(e: PointerEvent) {
    const t = this.track.getBoundingClientRect();
    const off = e.clientY < t.top - OFF_PX || e.clientY > t.bottom + OFF_PX;
    if (off !== this.off) { this.off = off; this.paint(); }
    if (off) { this.go(this.start); return; }
    const r = this.line.getBoundingClientRect();
    this.go(Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * this.total));
  }

  // ---------------------------------------------------------------- state

  private go(i: number) {
    const to = Math.min(Math.max(i, 0), this.total);
    if (to === this.at) return;
    this.at = to;
    this.paint();
    this.h.onScrub(to);
  }

  private paint() {
    const n = this.start - this.at;
    const words = n === 0 ? 'Now' : `${n > 0 ? '−' : '+'}${Math.abs(n)} ${Math.abs(n) === 1 ? 'move' : 'moves'}`;
    this.ov.q('.pn-scrub-count b').textContent = words;
    this.ov.q('.pn-scrub-count small').textContent = `${this.at} of ${this.total}`;
    this.ov.q('.pn-scrub-hint').textContent = this.off ? 'Let go to cancel' : n ? 'Let go to rewind here' : 'Drag back through your moves';
    this.ov.el.classList.toggle('off', this.off);
    this.line.style.setProperty('--at', `${((this.at / this.total) * 100).toFixed(2)}%`);
    this.ov.el.querySelectorAll<HTMLElement>('.pn-dots i').forEach((d) => d.classList.toggle('gone', Number(d.dataset.i) > this.at));
    this.track.setAttribute('aria-valuenow', String(this.at));
    this.track.setAttribute('aria-valuetext', `Move ${this.at} of ${this.total}`);
  }

  private key(e: KeyboardEvent) {
    const step: Record<string, number> = {
      ArrowLeft: this.at - 1, ArrowDown: this.at - 1, ArrowRight: this.at + 1, ArrowUp: this.at + 1, Home: 0, End: this.total,
    };
    if (e.key in step) { e.preventDefault(); this.go(step[e.key]); }
    // Enter on the Cancel button keeps its own meaning.
    else if ((e.key === 'Enter' || e.key === ' ') && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); this.commit(); }
  }
}
