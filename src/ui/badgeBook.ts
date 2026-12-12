// The badge book (GAME_PLAN §33.1): every badge there is, a page for each chapter and one for the rosettes,
// with an empty place for each one still to earn. Tap one to see it large, what it is for and what is missing.
// The achievements live here too: their badges are the crests, the Head Brick and the rosettes.
//
// The pictures are drawn once each as they come into view (badgePictures.ts), and let go of when it closes.
import { CHAPTERS } from '../../levels';
import type { ProgressV2 } from '../app/store';
import { reducedMotion } from '../anim/motion';
import { sound } from '../audio/sound';
import { ACHIEVEMENTS, type AchievementDef } from '../core/achievements';
import { type BadgeSpec, type Rank, rankOf } from '../render/badge';
import { BadgePictures } from '../render/badgePictures';
import type { Stage } from '../render/scene';
import { badgeRatio, hangBadge, hasCrown } from './badgeImage';
import { type Medal, MEDALS, Overlay, esc, icon, pageHtml } from './hud';
import './badgeBook.css';

/** The chapters' own achievements, in their order: those are the crests. */
const CRESTS = ['cutting-the-mustard', 'beachcomber', 'mint-condition', 'night-shift'];
const HEAD = 'brick-by-brick';
const FLAWLESS = 'At par, with no undo, hint or restart';

interface Entry {
  spec: BadgeSpec;
  /** What it is called here. */
  name: string;
  /** What it is, in a word or two, and in a sentence. */
  what: string;
  about: string;
  /** What to do for each of the three, and how far that is: [now, goal]. */
  steps: { medal: Medal; todo: string; at?: readonly [number, number] }[];
  /** A rosette's own way there. */
  at?: readonly [number, number];
  /** When it was earned, where that is known. */
  date?: string;
  best?: number;
}
interface Page { tab: string; entries: Entry[] }

const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Earned' : `Earned ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`;
};
const moves = (n: number) => `${n} ${n === 1 ? 'move' : 'moves'}`;
const deed = (id: string): AchievementDef => ACHIEVEMENTS.find((a) => a.id === id) ?? { id, title: '', blurb: '' };
const bar = ([now, goal]: readonly [number, number]) =>
  `<span class="pn-bar" aria-hidden="true"><i style="transform:scaleX(${(Math.min(now, goal) / Math.max(1, goal)).toFixed(3)})"></i></span>`;

/** The whole book, from what is saved. */
function pagesOf(p: ProgressV2): Page[] {
  type Level = (typeof CHAPTERS)[number]['levels'][number];
  const has = (levels: readonly Level[], m: Medal) => levels.filter((l) => p.levels[l.id]?.medals[m]).length;
  /** A crest, or the Head Brick: all of them solved, at par, flawless. */
  const whole = (id: string, rank: Rank, name: string, what: string, levels: readonly Level[], chapter: number): Entry => {
    const n = levels.length, at = (m: Medal) => [has(levels, m), n] as const, d = deed(id);
    const solved = !!p.achievements[id] || has(levels, 'solved') === n;
    return {
      spec: { rank, levelId: id, levelName: rank === 'crest' ? CHAPTERS[chapter].name : d.title, chapter, earned: { solved, par: has(levels, 'par') === n, flawless: has(levels, 'flawless') === n } },
      name, what, about: d.blurb, date: p.achievements[id],
      steps: [
        { medal: 'solved', todo: 'Every level', at: at('solved') },
        { medal: 'par', todo: 'Every level', at: at('par') },
        { medal: 'flawless', todo: 'Every level', at: at('flawless') },
      ],
    };
  };
  const chapters = CHAPTERS.map(({ name, levels }, k): Page => {
    const each = levels.map((l, i): Entry => {
      const rank = rankOf(i, levels.length), r = p.levels[l.id];
      return {
        spec: { rank, levelId: l.id, levelName: l.name, chapter: k, earned: r?.medals ?? { solved: false, par: false, flawless: false } },
        name: l.name, what: `${name}, level ${i + 1}`, about: rank === 'captain' ? `The last level of ${name}.` : '', best: r?.best,
        steps: [
          { medal: 'solved', todo: 'Stand the brick on the goal' },
          { medal: 'par', todo: `${moves(l.par)} or fewer` },
          { medal: 'flawless', todo: FLAWLESS },
        ],
      };
    });
    const of = (rank: Rank) => each.filter((e) => e.spec.rank === rank);
    const id = CRESTS[k];
    return { tab: name, entries: [...(id ? [whole(id, 'crest', deed(id).title, `The ${name} crest`, levels, k)] : []), ...of('captain'), ...of('house'), ...of('class')] };
  });
  const deeds = ACHIEVEMENTS.filter((a) => a.id !== HEAD && !CRESTS.includes(a.id)).map((a): Entry => {
    const date = p.achievements[a.id], secret = !!a.hidden && !date, at = !date && !secret ? a.progress?.(p) : undefined;
    return {
      spec: { rank: 'rosette', levelId: a.id, levelName: a.title, chapter: 0, earned: { solved: !!date, par: false, flawless: false } },
      name: secret ? '???' : a.title, what: 'A rosette', about: secret ? 'A secret. Keep rolling.' : a.blurb,
      steps: [], date, at: at && at[1] > 1 ? [Math.max(0, at[0]), at[1]] : undefined,
    };
  });
  const head = whole(HEAD, 'head', deed(HEAD).title, 'The Head Brick', CHAPTERS.flatMap((c) => c.levels), 0);
  return [...chapters, { tab: 'Rosettes', entries: [head, ...deeds] }];
}

const won = (list: readonly Entry[]) => list.filter((e) => e.spec.earned.solved).length;

/** How it stands, for a screen reader. */
function standing({ spec, at }: Entry): string {
  const e = spec.earned;
  if (!e.solved) return at ? `not yet, ${at[0]} of ${at[1]}` : 'not yet';
  if (!hasCrown(spec)) return 'earned';
  return MEDALS.filter((m) => e[m.id]).map((m) => m.name.toLowerCase()).join(', ');
}

export interface BadgeBookHandlers { onBack(): void }

export class BadgeBook {
  private readonly ov: Overlay;
  private readonly big: Overlay;
  private readonly tabs: HTMLElement;
  private readonly sheets: HTMLElement;
  private readonly pictures: BadgePictures;
  /** The large one has its own, so that only one of those is kept. */
  private readonly close: BadgePictures;
  private pages: Page[] = [];
  private page = 0;
  /** Draws what comes into view, on the page in front and the ones beside it. */
  private watchers: IntersectionObserver[] = [];

  /** `stage`: the game's own, whose renderer draws the pictures. */
  constructor(root: HTMLElement, stage: Stage, h: BadgeBookHandlers) {
    this.pictures = new BadgePictures(stage.renderer);
    this.close = new BadgePictures(stage.renderer);
    this.ov = new Overlay(root, 'pn-page bb', 'Badges', pageHtml('Badges<small class="bb-all"></small>', ''), () => h.onBack(), (e) => this.key(e));
    const body = this.ov.q('.pn-body');
    body.className = 'bb-body';
    body.innerHTML = '<div class="map-tabs bb-tabs" role="tablist" aria-label="Page"></div><div class="bb-pages"></div>';
    this.tabs = this.ov.q('.bb-tabs');
    this.sheets = this.ov.q('.bb-pages');
    this.ov.q('[data-p="close"]').addEventListener('click', () => h.onBack());
    this.tabs.addEventListener('click', (e) => {
      const tab = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
      if (tab) this.turnTo(Number(tab.dataset.tab));
    });
    this.sheets.addEventListener('click', (e) => {
      const at = (e.target as HTMLElement).closest<HTMLElement>('[data-at]');
      if (at) this.open(this.pages[this.page].entries[Number(at.dataset.at)]);
    });
    // The page nearest the middle is the one in front.
    this.sheets.addEventListener('scroll', () => {
      const w = this.sheets.clientWidth, k = w ? Math.round(this.sheets.scrollLeft / w) : 0;
      if (this.visible && k !== this.page && this.pages[k]) this.setPage(k);
    }, { passive: true });
    // Turned on its side, the page in front stays in front.
    window.addEventListener('resize', () => { if (this.visible) this.sheets.scrollLeft = this.page * this.sheets.clientWidth; });

    this.big = new Overlay(root, 'bb-big', 'Badge', '<div class="pn-scrim"></div><div class="bb-card"></div>', () => this.shut());
    this.big.el.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-p="close"]') || !t.closest('.bb-card')) this.shut();
    });
  }

  get visible() { return this.ov.visible; }

  /** Opens it on the page it was left at. */
  show(p: ProgressV2) {
    this.drop();
    this.pages = pagesOf(p);
    const all = this.pages.flatMap((x) => x.entries);
    this.ov.q('.bb-all').textContent = `${won(all)} of ${all.length}`;
    this.tabs.innerHTML = this.pages.map((x, k) => `<button class="map-tab" role="tab" id="bb-tab-${k}" data-tab="${k}" aria-controls="bb-page-${k}">${esc(x.tab)}</button>`).join('');
    this.sheets.innerHTML = this.pages.map((x, k) => `<section class="bb-page" id="bb-page-${k}" role="tabpanel" aria-labelledby="bb-tab-${k}">
      <p class="bb-count"><span>${won(x.entries)} of ${x.entries.length}</span>${bar([won(x.entries), x.entries.length])}</p>
      <ul>${x.entries.map((e, i) => this.cell(e, i)).join('')}</ul></section>`).join('');
    this.ov.show();
    this.page = Math.min(this.page, this.pages.length - 1);
    this.sheets.scrollLeft = this.page * this.sheets.clientWidth;
    this.setPage(this.page);
  }

  hide() {
    if (!this.visible) return;
    this.shut();
    this.ov.hide();
    this.drop();
    // Once it has faded, nothing of it is kept.
    setTimeout(() => { if (!this.visible) this.sheets.replaceChildren(); }, 320);
  }

  private cell(e: Entry, i: number) {
    const { spec, name, at } = e;
    return `<li class="${spec.rank}${spec.earned.solved ? '' : ' empty'}"><button data-at="${i}" aria-label="${esc(name)}. ${e.what}, ${standing(e)}">
      <span class="bdg" style="aspect-ratio:${badgeRatio(spec)}"></span><b>${esc(name)}</b>
      ${at ? `<small>${at[0].toLocaleString('en')} of ${at[1].toLocaleString('en')}</small>` : ''}</button></li>`;
  }

  // ---------------------------------------------------------------- pages

  private turnTo(k: number) {
    this.sheets.scrollTo({ left: k * this.sheets.clientWidth, behavior: reducedMotion() ? 'auto' : 'smooth' });
    this.setPage(k);
  }

  private setPage(k: number) {
    this.page = k;
    [...this.tabs.children].forEach((t, i) => {
      t.setAttribute('aria-selected', String(i === k));
      (t as HTMLElement).tabIndex = i === k ? 0 : -1;
    });
    const tab = this.tabs.children[k] as HTMLElement;
    this.tabs.scrollLeft = tab.offsetLeft - (this.tabs.clientWidth - tab.offsetWidth) / 2;
    [...this.sheets.children].forEach((s, i) => { (s as HTMLElement).inert = i !== k; });
    this.watch();
  }

  private watch() {
    for (const w of this.watchers) w.disconnect();
    // The page in front first: they are drawn in the order they are asked for.
    this.watchers = [this.page, this.page + 1, this.page - 1].filter((k) => this.pages[k]).map((k) => {
      const root = this.sheets.children[k];
      const seen = new IntersectionObserver((list) => {
        for (const { isIntersecting, target } of list) {
          if (!isIntersecting) continue;
          seen.unobserve(target);
          const el = target as HTMLElement, i = Number(el.parentElement!.dataset.at);
          void hangBadge(el, this.pages[k].entries[i].spec, this.pictures, el.clientHeight);
        }
      }, { root, rootMargin: k === this.page ? '400px 0px' : '0px' });
      root.querySelectorAll('.bdg:not(.on)').forEach((el) => seen.observe(el));
      return seen;
    });
  }

  private drop() {
    for (const w of this.watchers) w.disconnect();
    this.watchers = [];
    this.pictures.free();
  }

  private key(e: KeyboardEvent) {
    const last = this.pages.length - 1;
    if (!this.tabs.contains(document.activeElement)) return;
    const k = e.key === 'ArrowRight' ? Math.min(last, this.page + 1) : e.key === 'ArrowLeft' ? Math.max(0, this.page - 1)
      : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (k < 0) return;
    e.preventDefault();
    sound.tap();
    this.turnTo(k);
    (this.tabs.children[k] as HTMLElement).focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- one of them, large

  private open(e: Entry) {
    const { spec } = e, { solved } = spec.earned, card = this.big.q('.bb-card');
    const steps = e.steps.map(({ medal, todo, at }) => {
      const got = spec.earned[medal], name = MEDALS.find((m) => m.id === medal)!.name;
      return `<li class="${got ? 'got' : ''}"><i aria-hidden="true">${got ? icon.solved : ''}</i><div><b>${name}</b><span class="pn-sr">${got ? ', done' : ', still to do'}.</span>
        <small>${esc(todo)}</small></div>${at && !got ? `<span class="pn-value">${at[0]} of ${at[1]}</span>` : ''}</li>`;
    }).join('');
    const note = e.date ? when(e.date) : e.best ? `Your best: ${moves(e.best)}` : solved || e.at ? '' : 'Not yet';
    card.innerHTML = `
      <button class="pn-icon" data-p="close" aria-label="Close">${icon.back}</button>
      <div class="bb-hang ${spec.rank}${solved ? '' : ' empty'}"><span class="bdg" style="aspect-ratio:${badgeRatio(spec)}"></span></div>
      <div class="bb-text">
        <h2>${esc(e.name)}</h2><p class="bb-what">${esc(e.what)}</p>
        ${e.about ? `<p>${esc(e.about)}</p>` : ''}
        ${e.at ? `<p class="bb-at">${bar(e.at)}<span class="pn-value">${e.at[0].toLocaleString('en')} of ${e.at[1].toLocaleString('en')}</span></p>` : ''}
        ${steps ? `<ul>${steps}</ul>` : ''}
        ${note ? `<p class="bb-note">${note}</p>` : ''}
      </div>`;
    card.scrollTop = 0;
    this.big.el.setAttribute('aria-label', e.name);
    this.big.show();
    const el = card.querySelector<HTMLElement>('.bdg')!;
    this.close.free();
    void hangBadge(el, spec, this.close, el.clientHeight);
  }

  private shut() {
    this.big.hide();
    this.close.free();
  }
}
