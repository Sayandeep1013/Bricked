// The update panel (GAME_PLAN §30): what's new, a download bar, and the install, all over the game.
import { canUpdate, putOff, setResume, updater } from '../app/updates';
import type { Update } from '../core/release';
import { Overlay } from './hud';

export interface UpdateHandlers {
  /** Just before the app is replaced: save everything. */
  onInstall(): void;
  onClose(): void;
}

type Step = 'offer' | 'allow' | 'download' | 'install' | 'problem';

const mb = (n: number) => `${(n / 1_000_000).toFixed(1)} MB`;
const PROBLEM: Record<string, string> = {
  network: 'The download stopped. Check your connection and try again.',
  damaged: 'The download arrived damaged, so it was thrown away. Try again.',
  invalid: 'This update can’t be installed over your version. Nothing was changed.',
  access: 'Your phone doesn’t allow updates from inside the app.',
  install: 'Android couldn’t install the update. Your game is unchanged.',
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
    void updater.addListener('result', (r) => {
      if (this.step !== 'install') return;
      if (r.state === 'asking') this.say('Android is asking for your OK. Choose Update.');
      else if (r.state === 'cancelled') this.show(this.u!);
      else this.problem('install');
    });
  }

  get visible() { return this.ov.visible; }

  show(u: Update) {
    this.u = u;
    this.set('offer');
    this.ov.show();
  }

  /** Straight to the download: the player had already said yes before Android closed the app. */
  resume(u: Update) { this.show(u); void this.run(); }

  private set(step: Step, text = '') {
    this.step = step;
    const u = this.u!;
    const words: Record<Step, [small: string, title: string, say: string, back: string, go: string]> = {
      offer: ['New version', `Bricked ${u.version}`, `${u.size ? `${mb(u.size)}. ` : ''}Your progress stays as it is.`, 'Later', 'Update now'],
      allow: ['One time only', 'Allow updates', 'Android needs your permission before Bricked can update itself. Turn on the switch on the next screen, then go back.', 'Not now', 'Open the switch'],
      download: ['Downloading', `Bricked ${u.version}`, '', 'Cancel', ''],
      install: ['Almost there', 'Installing', 'Bricked closes for a moment while Android swaps in the new version.', '', ''],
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
    notes.hidden = step !== 'offer' || !u.notes.length;
    notes.replaceChildren(...u.notes.map((t) => { const li = document.createElement('li'); li.textContent = t; return li; }));
    const bar = this.ov.q('.pn-bar');
    bar.hidden = step !== 'download' && step !== 'install';
    bar.classList.toggle('busy', step === 'install');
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

  private problem(code: string) { this.set('problem', PROBLEM[code] ?? PROBLEM.install); }

  private async go() {
    if (this.step === 'allow') {
      setResume(this.u!.version);
      const { allowed } = await updater.requestAccess().catch(() => ({ allowed: false }));
      if (!this.visible) return;
      if (allowed) await this.run();
      else this.set('allow');
    } else if (this.step === 'offer' || this.step === 'problem') await this.run();
  }

  private async run() {
    const u = this.u!;
    try {
      if (!(await updater.access()).allowed) { this.set('allow'); return; }
      setResume(undefined);
      this.set('download');
      await updater.download({ url: u.url, sha256: u.sha256, version: u.version });
      if (this.step !== 'download') return; // cancelled just as it finished
      this.set('install');
      this.h.onInstall();
      await updater.install({ version: u.version });
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'install';
      if (code !== 'cancelled') this.problem(code);
    }
  }

  /** The left button, Escape and Android back. An install under way can't be stopped. */
  private back() {
    if (this.step === 'install') return;
    if (this.step === 'download') { this.set('offer'); void updater.cancel(); return; }
    setResume(undefined);
    if (this.step !== 'problem') putOff(this.u!.version);
    this.ov.hide();
    this.h.onClose();
  }
}
