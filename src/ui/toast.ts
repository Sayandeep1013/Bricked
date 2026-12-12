// Small stacked notices for achievements, medals and "copied" (GAME_PLAN §22). Never in the way of play:
// they sit under the HUD's top bar, leave on their own and go at a tap.
import './panels.css';
import { reducedMotion } from '../anim/motion';
import { icon } from './hud';

export interface Toast { icon?: string; title: string; text?: string }

const SHOW_MS = 4200;
const LEAVE_MS = 320;
/** More than this at once would cover the board; the rest wait their turn. */
const MAX = 3;

export class Toasts {
  private box: HTMLElement;
  private queue: Toast[] = [];
  private up = 0;

  constructor(root: HTMLElement) {
    this.box = document.createElement('div');
    this.box.className = 'pn-toasts';
    this.box.setAttribute('role', 'status');
    this.box.setAttribute('aria-live', 'polite');
    root.append(this.box);
  }

  /** `icon` is an emoji or an inline `<svg>`; a small spark without it. */
  push(t: Toast) {
    this.queue.push(t);
    this.next();
  }

  private next() {
    if (this.up >= MAX) return;
    const t = this.queue.shift();
    if (!t) return;
    this.up++;
    const el = document.createElement('div');
    el.className = `pn-toast${reducedMotion() ? ' pn-rm' : ''}`;
    const mark = document.createElement('i');
    mark.setAttribute('aria-hidden', 'true');
    if (!t.icon || t.icon.startsWith('<svg')) mark.innerHTML = t.icon || icon.flawless;
    else mark.textContent = t.icon;
    const words = document.createElement('div');
    const title = document.createElement('b');
    title.textContent = t.title;
    words.append(title);
    if (t.text) {
      const text = document.createElement('small');
      text.textContent = t.text;
      words.append(text);
    }
    el.append(mark, words);
    this.box.append(el);

    let gone = false;
    const leave = () => {
      if (gone) return;
      gone = true;
      clearTimeout(timer);
      el.classList.add('out');
      window.setTimeout(() => { el.remove(); this.up--; this.next(); }, LEAVE_MS);
    };
    const timer = window.setTimeout(leave, SHOW_MS);
    el.addEventListener('click', leave);
  }
}
