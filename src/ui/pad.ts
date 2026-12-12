// The on-screen pad (GAME_PLAN §19, Input): four buttons laid out and angled like the board's own
// diagonals. CSS hides it unless the HUD is up and no result card is showing.
import './panels.css';
import type { Dir } from '../core/grid';

/** In reading order, where each grid direction points on screen: in true isometric, ±30° from level. */
const KEYS: readonly { d: Dir; angle: number; label: string }[] = [
  { d: 'L', angle: 210, label: 'Roll up and left' },
  { d: 'U', angle: -30, label: 'Roll up and right' },
  { d: 'D', angle: 150, label: 'Roll down and left' },
  { d: 'R', angle: 30, label: 'Roll down and right' },
];

export class Pad {
  private el: HTMLElement;

  constructor(root: HTMLElement, h: { onPress(d: Dir): void }) {
    const el = document.createElement('div');
    el.className = 'pn-pad';
    el.hidden = true;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Roll the brick');
    el.innerHTML = KEYS.map((k) => `<button data-d="${k.d}" aria-label="${k.label}">
      <svg viewBox="0 0 24 24" style="transform:rotate(${k.angle}deg)" fill="none" stroke="currentColor" stroke-width="2"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15"/><path d="m13 6 6 6-6 6"/></svg></button>`).join('');
    el.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      const d = b.dataset.d as Dir;
      // Answer on the way down: waiting for the click would feel late next to a swipe.
      let pressed = false;
      b.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        pressed = true;
        h.onPress(d);
      });
      const release = () => { pressed = false; };
      b.addEventListener('pointerleave', release);
      b.addEventListener('pointercancel', release);
      // Keyboards and screen readers only send a click.
      b.addEventListener('click', () => { if (!pressed) h.onPress(d); pressed = false; });
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    root.append(el);
    this.el = el;
  }

  /** How much of the bottom of the screen it takes, in pixels, with a little air above it. */
  covers() { return this.el.hidden ? 0 : window.innerHeight - this.el.getBoundingClientRect().top + 10; }

  /** `left`: sit under the left thumb. */
  show(on: boolean, left: boolean) {
    this.el.hidden = !on;
    this.el.classList.toggle('left', left);
  }
}
