// Lifetime stats (GAME_PLAN §22): time played, medals by chapter, daily streaks and every counter.
import type { ProgressV2 } from '../app/store';
import { COUNTER_KEYS, COUNTER_LABELS } from '../core/counters';
import { MEDALS, Overlay, esc, icon, pageHtml } from './hud';
import { inOtherWords } from './words';

const count = (n: number) => n.toLocaleString('en');

/** "3 h 12 min": lifetime play needs coarser steps than a level's clock. */
function played(s: number): string {
  const min = Math.floor(s / 60);
  if (min < 1) return `${Math.floor(s)} s`;
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

const big = (value: string, label: string) => `<div class="pn-fig"><b>${value}</b><small>${label}</small></div>`;

export class StatsPage {
  private ov: Overlay;

  constructor(root: HTMLElement, h: { onClose(): void }) {
    this.ov = new Overlay(root, 'pn-page pn-stats', 'Stats', pageHtml('Stats', ''), () => h.onClose());
    this.ov.q('[data-p="close"]').addEventListener('click', () => h.onClose());
  }

  get visible() { return this.ov.visible; }

  show(p: ProgressV2, chapters: { name: string; levels: { id: string; par: number }[] }[]) {
    const all = chapters.flatMap((c) => c.levels);
    const solved = all.filter((l) => p.levels[l.id]?.medals.solved).length;
    const dailies = Object.keys(p.daily.results).length;

    const chapterRows = chapters.map((c) => {
      const bars = MEDALS.map(({ id, name }) => {
        const n = c.levels.filter((l) => p.levels[l.id]?.medals[id]).length;
        const share = c.levels.length ? n / c.levels.length : 0;
        return `<div class="pn-tally">
          <span class="pn-medal ${id} ${n ? 'earned' : ''}"><i>${icon[id]}</i></span>
          <span class="pn-tally-name">${name}</span>
          <span class="pn-bar" aria-hidden="true"><i style="transform:scaleX(${share.toFixed(3)})"></i></span>
          <span class="pn-value">${n} / ${c.levels.length}</span></div>`;
      }).join('');
      return `<div class="pn-row pn-stack"><b class="pn-sub">${esc(c.name)}</b>${bars}</div>`;
    }).join('');

    const words = inOtherWords({ rolls: p.totals.rolls ?? 0, falls: p.totals.falls ?? 0, time: p.totals.time ?? 0, undos: p.totals.undos ?? 0 });

    const body = this.ov.q('.pn-body');
    body.innerHTML = `
      <div class="pn-figs">
        ${big(`${solved}<s>/${all.length}</s>`, 'levels solved')}
        ${big(played(p.totals.time ?? 0), 'played')}
      </div>
      ${words.length ? `<section class="pn-group"><h3>In other words</h3><div class="pn-card pn-words">${words.map((w) => `<p>${w}</p>`).join('')}</div></section>` : ''}
      <section class="pn-group"><h3>Medals</h3><div class="pn-card">${chapterRows}</div></section>
      <section class="pn-group"><h3>Daily</h3><div class="pn-figs three">
        ${big(count(p.daily.streak), 'streak now')}${big(count(p.daily.best), 'best streak')}${big(count(dailies), 'dailies solved')}
      </div></section>
      <section class="pn-group"><h3>All time</h3><dl class="pn-card pn-list">
        ${COUNTER_KEYS.filter((k) => k !== 'time').map((k) => `<dt>${COUNTER_LABELS[k]}</dt><dd>${count(p.totals[k] ?? 0)}</dd>`).join('')}
        <dt>Photos taken</dt><dd>${count(p.photos)}</dd>
        <dt>Levels created</dt><dd>${count(p.custom.length)}</dd>
      </dl></section>`;
    body.scrollTop = 0;
    this.ov.show();
  }

  hide() { this.ov.hide(); }
}
