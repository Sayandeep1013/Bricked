// The update panel (GAME_PLAN §30): what's new, a download bar and the switch, all over the game.
import { canUpdate, putOff, updater } from '../app/updates';
import type { Update } from '../core/release';
import { Overlay } from './hud';

export interface UpdateHandlers {
  /** Just before the game reloads as the new version: save everything. */
  onSwitch(): void;
  /** This version needs a whole new app: open the page that has it. */
  onGetApp(version: string): void;
  onClose(): void;
}

type Step = 'offer' | 'app' | 'download' | 'switch' | 'problem';

const mb = (n: number) => `${(n / 1_000_000).toFixed(1)} MB`;
const PROBLEM: Record<string, string> = {
  network: 'The download stopped. Check your connection and try again.',
  damaged: 'The download arrived damaged, so it was thrown away. Try again.',
  invalid: 'This update didn’t pass its checks, so it wasn’t used. Your game is unchanged.',
};

export class UpdatePanel {
  private ov: Overlay;
  private step: Step = 'offer';
  private u: Update | null = null;

  constructor(root: HTMLElement, private h: UpdateHandlers) {
    this.ov = new Overlay(root, 'pn-sheet-wrap pn-update', 'Update', `
      <div class="pn-scrim"></div>
      <div class="pn-sheet">
        <header><small></small><h2></h2></header>
        <ul class="pn-notes"></ul>
        <p class="pn-say" role="status"></p>
        <div class="pn-bar" role="progressbar" aria-label="Download" aria-valuemin="0" aria-valuemax="100"><i></i></div>
        <div class="pn-ask"><div class="pn-line">
          <button class="pn-btn" data-u="back"></button>
          <button class="pn-btn strong" data-u="go"></button>
        </div></div>
      </div>`, () => this.back());
    this.ov.el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-u]')?.dataset.u;
      if (b === 'back') this.back();
      else if (b === 'go') void this.go();
    });
    if (!canUpdate) return; // a browser tab: there is no plugin to listen to
    void updater.addListener('progress', ({ done, total }) => {
      if (this.step === 'download') this.bar(done, total > 0 ? total : this.u?.size ?? 0);
    });
  }

  get visible() { return this.ov.visible; }

  show(u: Update) {
    this.u = u;
    this.set(u.url ? 'offer' : 'app');
    this.ov.show();
  }

  private set(step: Step, text = '') {
    this.step = step;
    const u = this.u!;
    const words: Record<Step, [small: string, title: string, say: string, back: string, go: string]> = {
      offer: ['New version', `Bricked ${u.version}`, `${u.size ? `${mb(u.size)}. ` : ''}Your progress stays as it is.`, 'Later', 'Update now'],
      app: ['New version', `Bricked ${u.version}`, 'This one is bigger than usual and needs a fresh copy of the app. Your progress stays as it is.', 'Later', 'Get the app'],
      download: ['Downloading', `Bricked ${u.version}`, '', 'Cancel', ''],
      switch: ['Almost there', 'Fresh bricks', 'Bricked will blink, and then you’re up to date.', '', ''],
      problem: ['Update', 'That didn’t work', text, 'Close', 'Try again'],
    };
    const [small, title, say, back, go] = words[step];
    this.ov.q('small').textContent = small;
    this.ov.q('h2').textContent = title;
    this.say(say);
    for (const [b, label] of [['back', back], ['go', go]]) {
      const n = this.ov.q<HTMLButtonElement>(`[data-u="${b}"]`);
      n.textContent = label;
      n.hidden = !label;
    }
    const notes = this.ov.q('.pn-notes');
    notes.hidden = (step !== 'offer' && step !== 'app') || !u.notes.length;
    notes.replaceChildren(...u.notes.map((t) => { const li = document.createElement('li'); li.textContent = t; return li; }));
    const bar = this.ov.q('.pn-bar');
    bar.hidden = step !== 'download' && step !== 'switch';
    bar.classList.toggle('busy', step === 'switch');
    if (step === 'download') this.bar(0, u.size);
  }

  private say(text: string) { this.ov.q('.pn-say').textContent = text; }

  private bar(done: number, total: number) {
    const pc = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    const bar = this.ov.q('.pn-bar');
    bar.setAttribute('aria-valuenow', String(pc));
    bar.querySelector('i')!.style.transform = `scaleX(${pc / 100})`;
    // Read out by the bar, not line by line.
    const p = this.ov.q('.pn-say');
    p.setAttribute('aria-live', 'off');
    p.textContent = `${mb(done)} of ${mb(total)}`;
  }

  private problem(code: string) { this.set('problem', PROBLEM[code] ?? PROBLEM.invalid); }

  private async go() {
    const u = this.u!;
    if (this.step === 'app') { this.h.onGetApp(u.version); return; }
    if (this.step !== 'offer' && this.step !== 'problem') return;
    try {
      this.set('download');
      await updater.download({ url: u.url, sha256: u.sha256, version: u.version });
      if ((this.step as Step) !== 'download') return; // cancelled just as it finished
      this.set('switch');
      this.h.onSwitch();
      await updater.apply({ version: u.version });
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'invalid';
      if (code !== 'cancelled') this.problem(code);
    }
  }

  /** The left button, Escape and Android back. The switch itself can't be stopped. */
  private back() {
    if (this.step === 'switch') return;
    if (this.step === 'download') { this.set('offer'); void updater.cancel(); return; }
    if (this.step !== 'problem') putOff(this.u!.version);
    this.ov.hide();
    this.h.onClose();
  }
}
