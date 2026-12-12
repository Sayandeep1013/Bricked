// Main menu (GAME_PLAN §18): sits over the idling board. The wordmark takes the top, every action is
// in thumb reach at the bottom, and the middle stays clear so the board shows through.
import { reducedMotion } from '../anim/motion';
import { sound } from '../audio/sound';
import { houseGlyph } from './home';
import { slab } from './map';
import './shell.css';

export interface MenuState {
  /** The level in progress, e.g. { label: 'L7 In Order' }; null shows Play instead. */
  continue: { label: string } | null;
  dailySolved: boolean; streak: number;
  medals: number; totalMedals: number; newAchievements: number;
  /** How much of the street is built, 0..1. */
  built: number;
  /** A newer version of the app is waiting. */
  update: boolean;
  /** A greeting or a bit of small talk, asked for each time the menu opens or the line is tapped. */
  line(): string;
}
export interface MenuHandlers {
  onContinue(): void; onPlay(): void; onChapters(): void; onDaily(): void; onHome(): void; onCreate(): void;
  onSettings(): void; onStats(): void; onAchievements(): void; onWardrobe(): void; onGuide(): void;
}

const line = (d: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

const icon = {
  settings: line('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>'),
  stats: line('<path d="M5 20v-6M12 20V5M19 20v-10"/>'),
  achievements: line('<path d="M8 4h8v6a4 4 0 0 1-8 0z"/><path d="M8 6H4.5c0 3 1.2 4.6 3.7 4.9M16 6h3.5c0 3-1.2 4.6-3.7 4.9M12 14v3.5M8.5 20h7"/>'),
  wardrobe: line('<path d="M9.8 7.2a2.2 2.2 0 1 1 3.3 1.9c-.8.4-1.1.9-1.1 1.7v.5"/><path d="m12 11.3 8.3 5.2c1 .7.6 2-.6 2H4.3c-1.2 0-1.6-1.3-.6-2z"/>'),
  guide: line('<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.7"/><path d="M12 17.2h.01"/>'),
  check: line('<path d="m5 12.5 4.2 4L19 7"/>'),
};

const flame = `<svg class="flame" viewBox="0 0 12 15" aria-hidden="true">
  <path class="flame-out" d="M6.2.6c.4 2.8 4.7 4.4 4.7 8.8A4.9 4.9 0 0 1 6 14.3a4.9 4.9 0 0 1-4.9-4.9c0-2 1.2-3.2 1.9-4.5.5.9 1 1.3 1.6 1.6C4.4 4.4 4.9 2 6.2.6z"/>
  <path class="flame-in" d="M6.1 7.6c.3 1.3 2.2 1.9 2.2 4A2.3 2.3 0 0 1 6 13.8a2.3 2.3 0 0 1-2.3-2.2c0-1.7 1.7-2.2 2.4-4z"/></svg>`;

const glyph = (body: string) => `<svg class="menu-glyph" width="60" height="46" viewBox="0 0 60 46" aria-hidden="true">${body}</svg>`;
const glyphs = {
  // A stone with today's date on it; its red edge is the calendar's binding.
  daily: glyph(`<g>${slab(30, 22, 23, 9)}</g><g class="iso-brick">${slab(30, 18, 23, 4)}</g><g>${slab(30, 16, 23, 3)}</g>
    <text class="menu-date" x="30" y="16" dy="0.35em" text-anchor="middle"></text>`),
  chapters: glyph(`<g>${slab(44, 12, 12, 5)}</g><g>${slab(27, 22, 12, 5)}</g><g>${slab(14, 34, 12, 5)}</g>`),
  create: glyph(`<g>${slab(30, 19, 23, 10)}</g><path class="menu-plus" d="M30 13v12M24 19h12"/>`),
};

type Action = 'start' | 'daily' | 'chapters' | 'home' | 'create' | 'settings' | 'stats' | 'achievements' | 'wardrobe' | 'guide' | 'line';

const small = (a: Action, label: string) =>
  `<button class="btn" data-m="${a}" aria-label="${label}" title="${label}">${icon[a as keyof typeof icon]}${a === 'achievements' ? '<i class="menu-badge" aria-hidden="true" hidden></i>' : a === 'settings' ? '<i class="menu-new" aria-hidden="true" hidden></i>' : ''}</button>`;

export class Menu {
  private el: HTMLElement;
  private resume = false;
  private shownAt = 0;
  private nextLine: () => string = () => '';

  constructor(root: HTMLElement, h: MenuHandlers) {
    this.el = document.createElement('section');
    this.el.className = 'screen menu hidden';
    this.el.setAttribute('aria-label', 'Main menu');
    this.el.innerHTML = `
      <header class="menu-head">
        <h1 class="menu-word"><span class="sr">Bricked</span><span aria-hidden="true">BR<svg class="iso-brick" viewBox="0 0 18 31">${slab(9, 5.6, 8.6, 20)}</svg>CKED</span></h1>
        <p class="menu-medals"></p>
        <button class="menu-line" data-m="line"></button>
      </header>
      <nav class="menu-actions" aria-label="Main menu">
        <button class="menu-primary" data-m="start"><b></b><span></span></button>
        <div class="menu-row">
          <button class="menu-slab" data-m="daily">${glyphs.daily}<b>Daily</b><i class="menu-tag" aria-hidden="true"></i></button>
          <button class="menu-slab" data-m="chapters">${glyphs.chapters}<b>Chapters</b></button>
          <button class="menu-slab" data-m="home"><span class="menu-house"></span><b>Home</b></button>
          <button class="menu-slab" data-m="create">${glyphs.create}<b>Create</b></button>
        </div>
        <div class="menu-foot">
          ${small('settings', 'Settings')}${small('stats', 'Stats')}${small('achievements', 'Achievements')}${small('wardrobe', 'Wardrobe')}${small('guide', 'How tiles work')}
        </div>
      </nav>`;
    root.append(this.el);

    const go: Record<Action, () => void> = {
      start: () => (this.resume ? h.onContinue() : h.onPlay()),
      daily: () => h.onDaily(),
      chapters: () => h.onChapters(),
      home: () => h.onHome(),
      create: () => h.onCreate(),
      settings: () => h.onSettings(),
      stats: () => h.onStats(),
      achievements: () => h.onAchievements(),
      wardrobe: () => h.onWardrobe(),
      guide: () => h.onGuide(),
      line: () => this.say(),
    };
    this.el.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest<HTMLElement>('[data-m]')?.dataset.m as Action | undefined;
      if (!a) return;
      // The tap that dismisses the title can land its click here, on a button that just appeared.
      // Keyboard clicks have detail 0 and are always meant.
      if (e.detail !== 0 && performance.now() - this.shownAt < 300) return;
      sound.tap();
      go[a]();
    });
    // Arrow keys walk the buttons in reading order; Tab and Enter work as usual.
    this.el.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const all = [...this.el.querySelectorAll<HTMLElement>('button')];
      const i = all.indexOf(document.activeElement as HTMLElement);
      all[(i + step + all.length) % all.length].focus();
    });
  }

  private say(): void {
    const el = this.el.querySelector<HTMLElement>('.menu-line')!;
    el.textContent = this.nextLine();
    el.classList.remove('swap');
    void el.offsetWidth; // restarts the fade
    el.classList.add('swap');
  }

  get visible(): boolean {
    return !this.el.classList.contains('hidden');
  }

  /** Safe to call again while visible: it refreshes the numbers without replaying the entrance. */
  show(s: MenuState): void {
    const q = (sel: string) => this.el.querySelector<HTMLElement>(sel)!;
    this.resume = s.continue !== null;
    this.el.classList.toggle('rm', reducedMotion());

    q('.menu-primary b').textContent = this.resume ? 'Continue' : 'Play';
    q('.menu-primary span').textContent = s.continue?.label ?? '';
    q('.menu-medals').innerHTML =
      `<i class="menu-pips" aria-hidden="true"><i></i><i></i><i></i></i><span aria-hidden="true"><b>${s.medals}</b> / ${s.totalMedals}</span>` +
      `<span class="sr">${s.medals} of ${s.totalMedals} medals</span>`;

    // Dailies turn over at midnight UTC, so the date on the stone has to be the UTC one too.
    q('.menu-date').textContent = String(new Date().getUTCDate());
    const tag = q('.menu-tag');
    tag.classList.toggle('has-streak', s.streak > 0);
    tag.innerHTML = (s.streak > 0 ? `${flame}<b>${s.streak}</b>` : '') +
      (s.dailySolved ? (s.streak > 0 ? '' : icon.check) : '<i class="menu-dot"></i>');
    q('[data-m="daily"]').setAttribute('aria-label',
      `Daily puzzle, ${s.dailySolved ? 'solved today' : 'not solved yet'}${s.streak > 0 ? `, ${s.streak} day streak` : ''}`);

    q('.menu-house').innerHTML = houseGlyph(s.built);

    const badge = q('.menu-badge');
    badge.hidden = s.newAchievements <= 0;
    badge.textContent = s.newAchievements > 9 ? '9+' : String(s.newAchievements);
    q('[data-m="achievements"]').setAttribute('aria-label', `Achievements${s.newAchievements > 0 ? `, ${s.newAchievements} new` : ''}`);

    q('.menu-new').hidden = !s.update;
    q('[data-m="settings"]').setAttribute('aria-label', `Settings${s.update ? ', a new version is ready' : ''}`);

    this.nextLine = s.line;
    if (this.visible) return;
    this.say();
    this.shownAt = performance.now();
    this.el.classList.remove('hidden');
    q('.menu-primary').focus({ preventScroll: true });
  }

  hide(): void {
    this.el.classList.add('hidden');
    if (this.el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }
}
