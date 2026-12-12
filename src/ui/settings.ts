// The full-screen settings page (GAME_PLAN §19). Every change is handed to main at once, so sound,
// theme and the HUD answer while the player is still dragging.
import type { SettingsV2, ThemeId } from '../app/store';
import { canUpdate } from '../app/updates';
import { canRemind } from '../app/reminder';
import { sound } from '../audio/sound';
import { PALETTES } from '../render/palette';
import { Overlay, pageHtml } from './hud';

export interface SettingsHandlers {
  onChange(s: SettingsV2): void;
  onExport(): string;
  onImport(code: string): boolean;
  /** Hand a file with everything in it to the share sheet. */
  onSaveCopy(): Promise<'shared' | 'cancelled' | 'failed'>;
  /** The player turned reminders on: may we? Asks Android if needed. */
  onRemind(): Promise<boolean>;
  onReset(): void;
  onClose(): void;
  /** "Check now": asks, opens the update panel if there is one, and says how it went. */
  onCheckUpdate(): Promise<'new' | 'current' | 'offline'>;
}

type Key = keyof SettingsV2;
type Value = string | boolean;

const lab = (label: string, hint: string, id = '') =>
  `<span class="pn-lab"${id ? ` id="${id}"` : ''}><b>${label}</b><small>${hint}</small></span>`;

const slider = (k: Key, label: string, hint: string) => `
  <label class="pn-row pn-stack">${lab(label, hint)}
    <span class="pn-slide"><input type="range" min="0" max="100" step="5" data-k="${k}" aria-label="${label}"><output aria-hidden="true"></output></span>
  </label>`;

const toggle = (k: Key, label: string, hint: string) => `
  <label class="pn-row">${lab(label, hint)}
    <input type="checkbox" role="switch" data-k="${k}"><i class="pn-switch" aria-hidden="true"></i>
  </label>`;

/** The values behind each segmented control; a radio's value is its index here. */
const CHOICES: Partial<Record<Key, readonly [Value, string][]>> = {
  haptics: [['off', 'Off'], ['gentle', 'Gentle'], ['strong', 'Strong']],
  theme: [['auto', 'Auto'], ['mustard', 'Mustard'], ['coral', 'Coral'], ['mint', 'Mint'], ['night', 'Night']],
  reduceMotion: [['system', 'Follow system'], ['on', 'On'], ['off', 'Off']],
  input: [['swipe', 'Swipe'], ['pad', 'On-screen pad']],
  sensitivity: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High']],
  classic: [[false, 'Rewind'], [true, 'Classic restart']],
  hints: [['stuck', 'When stuck'], ['always', 'Always'], ['off', 'Off']],
};

const choice = (k: Key, label: string, hint: string, cls = 'pn-seg', face = (_v: Value, name: string) => name) => `
  <div class="pn-row pn-stack" role="radiogroup" aria-labelledby="pn-l-${k}">${lab(label, hint, `pn-l-${k}`)}
    <div class="${cls}">${CHOICES[k]!.map(([v, name], i) =>
      `<label><input type="radio" name="pn-${k}" data-k="${k}" value="${i}"><span>${face(v, name)}</span></label>`).join('')}</div>
  </div>`;

/** A tiny board in the theme's own colours. "Auto" shows both chapters, split down the middle. */
function swatch(id: ThemeId): string {
  const scene = (t: Exclude<ThemeId, 'auto'>) => {
    const p = PALETTES[t];
    return `<rect width="44" height="44" fill="${p.bgTop}"/>
      <path fill="${p.top}" d="M22 20 36 28 22 36 8 28z"/><path fill="${p.left}" d="M8 28 22 36V40L8 32z"/><path fill="${p.right}" d="M36 28 22 36V40L36 32z"/>
      <path fill="${p.brickTop}" d="M22 10 28 13.5 22 17 16 13.5z"/><path fill="${p.brickLeft}" d="M16 13.5 22 17V31L16 27.5z"/><path fill="${p.brickRight}" d="M28 13.5 22 17V31L28 27.5z"/>`;
  };
  const body = id === 'auto' ? `${scene('mustard')}<svg x="22" width="22" height="44" viewBox="22 0 22 44">${scene('coral')}</svg>` : scene(id);
  return `<svg viewBox="0 0 44 44" aria-hidden="true">${body}</svg>`;
}

const group = (title: string, rows: string) => `<section class="pn-group"><h3>${title}</h3><div class="pn-card">${rows}</div></section>`;

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to
whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this
permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS
IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const BODY = `
  ${group('Sound', `
    ${slider('master', 'Master volume', 'Everything at once')}
    ${slider('music', 'Music', 'A quiet tune for each chapter')}
    ${slider('effects', 'Effects', 'Clay, glass, bridges and buttons')}
    ${toggle('musicalMoves', 'Musical moves', 'Each move plays the next note of the level’s tune')}`)}
  ${group('Haptics', choice('haptics', 'Vibration', 'A small tap when the brick lands'))}
  ${group('Display', `
    ${choice('theme', 'Theme', 'Auto wears each chapter’s own colours', 'pn-themes',
      (v, name) => `${swatch(v as ThemeId)}<small>${name}</small>`)}
    ${choice('reduceMotion', 'Reduce motion', 'Fades instead of slides and bounces')}
    ${toggle('largerText', 'Larger text', 'Bigger words on every screen')}
    ${toggle('highContrast', 'High contrast', 'Darker ink and clear outlines; no falling faces')}
    ${toggle('showMoves', 'Show move counter', 'Your moves, under the level name')}
    ${toggle('showPar', 'Show par', 'The fewest moves that solve the level')}
    ${toggle('trail', 'Footprint trail', 'Faint marks where the brick has been')}`)}
  ${group('Controls', `
    ${choice('input', 'Input', 'Swipe the board, or press four arrows')}
    ${choice('sensitivity', 'Swipe sensitivity', 'High needs a shorter swipe')}
    ${toggle('ghost', 'Drag preview ghost', 'Shows where the brick will land before you let go')}
    ${toggle('leftHanded', 'Left-handed HUD', 'Swaps the bottom buttons and the pad')}`)}
  ${group('Gameplay', `
    ${choice('classic', 'On a fall', 'Step back one move, or start the level again')}
    ${choice('hints', 'Hints', 'When the light bulb shows up')}
    ${toggle('confirmLeave', 'Confirm leaving', 'Ask before leaving a level in progress')}`)}
  ${canRemind ? group('Daily reminder', `
    ${toggle('reminder', 'Remind me', 'One quiet knock a day, and never once you’ve solved it')}
    <label class="pn-row" data-v="reminder-at" hidden>${lab('At', 'Around this time')}
      <input class="pn-time" type="time" data-k="reminderAt" aria-label="Reminder time"></label>
    <p class="pn-msg" data-m="reminder" role="status"></p>`) : ''}
  ${group('Your progress', `
    <div class="pn-row pn-stack">
      <div class="pn-line">${lab('Save a copy', 'A small file. Put it on Drive, or mail it to yourself')}
        <button class="pn-btn" data-p="save-copy">Save</button></div>
      <p class="pn-msg" data-m="save-copy" role="status"></p>
    </div>
    <div class="pn-row pn-stack">
      <div class="pn-line">${lab('Bring it back', 'Adds to what’s here. You never lose a medal')}
        <button class="pn-btn" data-p="pick-copy">Choose file</button></div>
      <input type="file" accept=".txt,text/plain" data-f2="copy" hidden aria-hidden="true" tabindex="-1">
      <p class="pn-msg" data-m="pick-copy" role="status"></p>
    </div>
    ${canRemind ? `<div class="pn-row">${lab('Google backup', 'Android also keeps a copy in your Google account, if backup is on in your phone’s settings. A new phone gets it back when you install Bricked')}</div>` : ''}
    <div class="pn-row pn-stack">
      <div class="pn-line">${lab('Copy as a code', 'The same thing as text, for a message')}
        <button class="pn-btn" data-p="export">Show code</button></div>
      <div class="pn-fold" data-f="export" hidden>
        <textarea class="pn-input" readonly rows="3" aria-label="Your progress code"></textarea>
        <button class="pn-btn strong" data-p="copy">Copy</button>
      </div>
      <p class="pn-msg" data-m="export" role="status"></p>
    </div>
    <div class="pn-row pn-stack">
      <div class="pn-line">${lab('Paste a code', 'From this phone or another one')}
        <button class="pn-btn" data-p="import-open" aria-expanded="false">Paste code</button></div>
      <div class="pn-fold" data-f="import" hidden>
        <textarea class="pn-input" rows="3" placeholder="BRKSAVE-…" aria-label="Paste a progress code"
          autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
        <button class="pn-btn strong" data-p="import" disabled>Import</button>
      </div>
      <p class="pn-msg" data-m="import" role="status"></p>
    </div>
    <div class="pn-row pn-stack">
      <div class="pn-line">${lab('Reset progress', 'Back to the very first roll. This can’t be undone')}
        <button class="pn-btn" data-p="reset-open" aria-expanded="false">Reset</button></div>
      <div class="pn-fold" data-f="reset" hidden>
        <input class="pn-input" type="text" placeholder="Type RESET" aria-label="Type RESET to confirm"
          autocomplete="off" autocapitalize="characters" spellcheck="false">
        <button class="pn-btn danger" data-p="reset" disabled>Erase</button>
      </div>
      <p class="pn-msg" data-m="reset" role="status"></p>
    </div>`)}
  ${group('About', `
    <div class="pn-row">${lab('Bricked', 'Made with calm, and one very patient brick')}<span class="pn-value" data-v="version"></span></div>
    ${canUpdate ? `<div class="pn-row pn-stack">
      <div class="pn-line">${lab('Updates', 'New versions load right here, in a few seconds')}
        <button class="pn-btn" data-p="update">Check now</button></div>
      <p class="pn-msg" data-m="update" role="status"></p>
    </div>
    ${toggle('updates', 'Look for updates', 'Asks GitHub when the app opens, a few times a day at most')}` : ''}
    <div class="pn-row">${lab('Privacy', canUpdate ? 'Your progress stays on this device. Only update checks use the internet.' : 'No data leaves your device.')}</div>
    <details class="pn-row pn-stack">
      <summary>${lab('Credits and licences', 'The open-source work this game stands on')}</summary>
      <ul class="pn-licences">
        <li><b>Three.js</b> MIT. Copyright © 2010–2026 three.js authors</li>
        <li><b>Capacitor</b> MIT. Copyright © 2017–present Drifty Co.</li>
        <li><b>Vite</b> MIT. Copyright © 2019–present VoidZero Inc. and Vite contributors</li>
        <li><b>Outfit</b> SIL Open Font License 1.1. Copyright 2021 The Outfit Project Authors</li>
      </ul>
      <p class="pn-legal">${MIT}</p>
    </details>`)}`;

const PREVIEW_MS = 110;

export class SettingsPage {
  private ov: Overlay;
  private s!: SettingsV2;
  private lastPreview = 0;

  constructor(root: HTMLElement, private h: SettingsHandlers) {
    this.ov = new Overlay(root, 'pn-page pn-settings', 'Settings', pageHtml('Settings', BODY), () => h.onClose());
    const el = this.ov.el;
    el.addEventListener('input', (e) => this.onInput(e.target as HTMLInputElement));
    el.addEventListener('change', (e) => this.onPicked(e.target as HTMLInputElement));
    el.addEventListener('click', (e) => this.onClick((e.target as HTMLElement).closest<HTMLButtonElement>('[data-p]')));
  }

  get visible() { return this.ov.visible; }

  /** Calling this while open only refreshes the values (main does so after an import or a reset). */
  show(s: SettingsV2, about: { version: string }) {
    this.s = { ...s };
    this.sync();
    this.ov.q('[data-v="version"]').textContent = `v${about.version}`;
    if (!this.ov.visible) {
      for (const f of ['export', 'import', 'reset']) { this.fold(f, false); this.say(f, ''); }
      for (const f of ['save-copy', 'pick-copy', ...(canRemind ? ['reminder'] : [])]) this.say(f, '');
      if (canUpdate) this.say('update', '');
      this.ov.q<HTMLDetailsElement>('details').open = false;
      this.ov.q('.pn-body').scrollTop = 0;
    }
    this.ov.show();
  }

  hide() { this.ov.hide(); }

  // ---------------------------------------------------------------- values

  private sync() {
    this.ov.el.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((n) => {
      const k = n.dataset.k as Key;
      const v = this.s[k];
      if (n.type === 'range') { n.value = String(v); this.paint(n); }
      else if (n.type === 'time') n.value = String(v);
      else if (n.type === 'checkbox') n.checked = Boolean(v);
      else n.checked = CHOICES[k]![Number(n.value)][0] === v;
    });
    if (canRemind) this.ov.q('[data-v="reminder-at"]').hidden = !this.s.reminder;
  }

  /** The filled part of a slider's track, and its number. */
  private paint(n: HTMLInputElement) {
    n.style.setProperty('--v', `${n.value}%`);
    n.setAttribute('aria-valuetext', `${n.value}%`);
    n.nextElementSibling!.textContent = n.value;
  }

  private set(k: Key, v: unknown) {
    this.s = { ...this.s, [k]: v };
    this.h.onChange({ ...this.s });
    this.ov.syncMotion();
  }

  private onInput(n: HTMLInputElement) {
    const k = n.dataset.k as Key | undefined;
    if (k && n.type === 'range') {
      this.paint(n);
      this.set(k, Number(n.value));
      // The pad is already playing, so Music previews itself; the others need a knock to judge by.
      const now = performance.now();
      if (k !== 'music' && now - this.lastPreview > PREVIEW_MS) { this.lastPreview = now; sound.thock(0.8); }
      return;
    }
    const f = n.closest<HTMLElement>('[data-f]')?.dataset.f;
    if (f === 'reset') this.button('reset').disabled = n.value.trim().toUpperCase() !== 'RESET';
    else if (f === 'import') {
      const code = this.code();
      this.button('import').disabled = !code;
      const wrong = code !== '' && !code.startsWith('BRKSAVE-'.slice(0, code.length));
      this.say('import', wrong ? 'Progress codes start with BRKSAVE-' : '', wrong);
    }
  }

  private onPicked(n: HTMLInputElement) {
    if (n.type === 'file') { void this.bringBack(n); return; }
    const k = n.dataset.k as Key | undefined;
    if (!k || n.type === 'range') return;
    if (k === 'reminder') { void this.remind(n); return; }
    if (n.type === 'time') { if (n.value) this.set(k, n.value); return; }
    this.set(k, n.type === 'checkbox' ? n.checked : CHOICES[k]![Number(n.value)][0]);
    sound.tap(); // after the change, so a theme or volume choice is heard as it now is
  }

  // ---------------------------------------------------------------- data

  private onClick(b: HTMLButtonElement | null) {
    switch (b?.dataset.p) {
      case 'close': this.h.onClose(); break;
      case 'export':
        this.ov.q<HTMLTextAreaElement>('[data-f="export"] textarea').value = this.h.onExport();
        this.fold('export', true);
        this.say('export', '');
        break;
      case 'copy': void this.copy(); break;
      case 'update': void this.update(b); break;
      case 'save-copy': void this.saveCopy(); break;
      case 'pick-copy': this.ov.q<HTMLInputElement>('[data-f2="copy"]').click(); break;
      case 'import-open': this.fold('import', !!this.ov.q('[data-f="import"]').hidden, true); break;
      case 'import': {
        const ok = this.h.onImport(this.code());
        this.say('import', ok ? 'Welcome back. Your progress is here.' : 'That code doesn’t work. Check that you copied all of it.', !ok);
        if (ok) this.fold('import', false);
        break;
      }
      case 'reset-open': this.fold('reset', !!this.ov.q('[data-f="reset"]').hidden, true); break;
      case 'reset':
        this.fold('reset', false);
        this.h.onReset();
        this.say('reset', 'All clear. A fresh start.');
        break;
    }
  }

  private async saveCopy() {
    const r = await this.h.onSaveCopy();
    this.say('save-copy', r === 'shared' ? 'Copied. Keep it somewhere that isn’t this phone.' : r === 'failed' ? 'Couldn’t make the file. Try the code below.' : '', r === 'failed');
  }

  private async bringBack(n: HTMLInputElement) {
    const f = n.files?.[0];
    n.value = ''; // so the same file can be chosen again
    if (!f) return;
    // A save is a few kilobytes; anything huge is the wrong file, not worth reading.
    const ok = f.size < 4_000_000 && this.h.onImport(await f.text().catch(() => ''));
    this.say('pick-copy', ok ? 'Welcome back. It’s all here.' : 'That isn’t a Bricked file, or part of it is missing.', !ok);
  }

  private async remind(n: HTMLInputElement) {
    const ok = !n.checked || (await this.h.onRemind());
    this.say('reminder', ok ? '' : 'Notifications are off for Bricked. Turn them on in your phone’s settings first.', !ok);
    this.set('reminder', n.checked && ok);
    this.sync();
    sound.tap();
  }

  private async update(b: HTMLButtonElement) {
    b.disabled = true;
    this.say('update', 'Checking…');
    const r = await this.h.onCheckUpdate();
    b.disabled = false;
    this.say('update', r === 'new' ? 'A new version is ready.' : r === 'current' ? 'You have the newest version, fresh from the kiln.' : 'Couldn’t check. Are you online?', r === 'offline');
  }

  /** The pasted code; messengers like to wrap long lines, so whitespace is dropped. */
  private code() { return this.ov.q<HTMLTextAreaElement>('[data-f="import"] textarea').value.replace(/\s+/g, ''); }

  private button(p: string) { return this.ov.q<HTMLButtonElement>(`[data-p="${p}"]`); }

  private fold(f: string, open: boolean, focus = false) {
    const box = this.ov.q(`[data-f="${f}"]`);
    const field = box.querySelector<HTMLInputElement | HTMLTextAreaElement>('.pn-input')!;
    box.hidden = !open;
    if (f === 'export') return;
    this.button(`${f}-open`).setAttribute('aria-expanded', String(open));
    // A code or a typed RESET never lingers for the next visit.
    field.value = '';
    this.button(f).disabled = true;
    if (open) this.say(f, '');
    if (open && focus) field.focus();
  }

  private say(f: string, text: string, bad = false) {
    const p = this.ov.q(`[data-m="${f}"]`);
    p.textContent = text;
    p.classList.toggle('bad', bad);
  }

  private async copy() {
    const t = this.ov.q<HTMLTextAreaElement>('[data-f="export"] textarea');
    let ok = false;
    try { await navigator.clipboard.writeText(t.value); ok = true; } catch {
      // Older WebViews and plain http have no async clipboard.
      t.select();
      try { ok = document.execCommand('copy'); } catch { /* the text stays selected to copy by hand */ }
    }
    this.say('export', ok ? 'Copied. Keep it somewhere safe.' : 'Couldn’t copy. Press and hold the code to copy it.', !ok);
  }
}
