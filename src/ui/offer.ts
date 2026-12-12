// One small question at a time, on a sheet: "Shall I knock tomorrow?" (GAME_PLAN §38).
import { Overlay } from './hud';

export interface Offer { small: string; title: string; text: string; no: string; yes: string }

export class OfferSheet {
  private ov: Overlay;
  private done: ((yes: boolean) => void) | null = null;

  constructor(root: HTMLElement) {
    this.ov = new Overlay(root, 'pn-sheet-wrap pn-update', 'A question', `
      <div class="pn-scrim"></div>
      <div class="pn-sheet">
        <header><small></small><h2></h2></header>
        <p class="pn-say"></p>
        <div class="pn-ask"><div class="pn-line">
          <button class="pn-btn" data-o="no"></button>
          <button class="pn-btn strong" data-o="yes"></button>
        </div></div>
      </div>`, () => this.answer(false));
    this.ov.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-o]')?.dataset.o;
      if (b) this.answer(b === 'yes');
      else if ((e.target as HTMLElement).classList.contains('pn-scrim')) this.answer(false);
    });
  }

  get visible() { return this.ov.visible; }

  ask(o: Offer): Promise<boolean> {
    this.ov.q('small').textContent = o.small;
    this.ov.q('h2').textContent = o.title;
    this.ov.q('.pn-say').textContent = o.text;
    this.ov.q('[data-o="no"]').textContent = o.no;
    this.ov.q('[data-o="yes"]').textContent = o.yes;
    this.ov.show();
    return new Promise((r) => { this.done = r; });
  }

  private answer(yes: boolean) {
    const r = this.done;
    this.done = null;
    this.ov.hide();
    r?.(yes);
  }
}
