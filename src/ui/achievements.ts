// The achievements list (GAME_PLAN §22). Hidden ones keep their secret until they are earned.
import type { ProgressV2 } from '../app/store';
import { ACHIEVEMENTS, type AchievementDef } from '../core/achievements';
import { Overlay, esc, icon, pageHtml } from './hud';

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'Earned' : `Earned ${d.toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

function row(a: AchievementDef, p: ProgressV2): string {
  const earned = p.achievements[a.id];
  if (a.hidden && !earned) {
    return `<li class="pn-ach secret"><i class="pn-ach-mark" aria-hidden="true">?</i>
      <div><b>???</b><small>A secret. Keep rolling.</small></div></li>`;
  }
  // An earned one needs no bar, and a bar at 0 of 1 says nothing a lock doesn't.
  const [now, goal] = !earned && a.progress ? a.progress(p) : [0, 0];
  const at = Math.min(Math.max(now, 0), goal);
  const bar = goal > 1 ? `<span class="pn-ach-bar"><span class="pn-bar" role="progressbar" aria-label="Progress" aria-valuemin="0"
    aria-valuemax="${goal}" aria-valuenow="${at}"><i style="transform:scaleX(${(at / goal).toFixed(3)})"></i></span>
    <span class="pn-value" aria-hidden="true">${at} / ${goal}</span></span>` : '';
  return `<li class="pn-ach ${earned ? 'earned' : ''}"><i class="pn-ach-mark" aria-hidden="true">${earned ? icon.solved : icon.lock}</i>
    <div><b>${esc(a.title)}</b><small>${esc(a.blurb)}</small>${bar}${earned ? `<em>${when(earned)}</em>` : '<span class="pn-sr">Locked</span>'}</div></li>`;
}

export class AchievementsPage {
  private ov: Overlay;

  constructor(root: HTMLElement, h: { onClose(): void }) {
    this.ov = new Overlay(root, 'pn-page pn-achievements', 'Achievements', pageHtml('Achievements', ''), () => h.onClose());
    this.ov.q('[data-p="close"]').addEventListener('click', () => h.onClose());
  }

  get visible() { return this.ov.visible; }

  show(p: ProgressV2) {
    const got = ACHIEVEMENTS.filter((a) => p.achievements[a.id]).length;
    const body = this.ov.q('.pn-body');
    body.innerHTML = `
      <div class="pn-total"><b>${got} of ${ACHIEVEMENTS.length}</b>
        <span class="pn-bar" aria-hidden="true"><i style="transform:scaleX(${(got / Math.max(1, ACHIEVEMENTS.length)).toFixed(3)})"></i></span></div>
      <ul class="pn-achs">${ACHIEVEMENTS.map((a) => row(a, p)).join('')}</ul>`;
    body.scrollTop = 0;
    this.ov.show();
  }

  hide() { this.ov.hide(); }
}
