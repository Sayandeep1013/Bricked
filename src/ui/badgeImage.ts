// A badge on a flat page (the result card, the badge book): its picture once it is earned, and until then the
// empty place where it goes. What it can still get is there as well: the crown, as a faint outline.
import type { BadgeSpec } from '../render/badge';
import { type BadgePictures, frameOf } from '../render/badgePictures';

/** Pixels to draw for something `css` pixels high: never fewer than two to one, so small lettering stays clean,
 *  and past three nobody sees the difference. */
const sharp = (css: number) => css * Math.min(3, Math.max(2, devicePixelRatio || 1));

/** Keeps the room for it, so that nothing moves when the picture arrives. Its height is CSS's to say. */
export const badgeRatio = (spec: BadgeSpec) => { const f = frameOf(spec); return (f.w / f.h).toFixed(4); };

/** Whether there is a crown to be won: not on rosettes. */
export const hasCrown = (spec: BadgeSpec) => spec.rank !== 'rosette';

/** Draws it into `el` (class `bdg`), `css` pixels high. It fades in when it is ready. */
export async function hangBadge(el: HTMLElement, spec: BadgeSpec, pictures: BadgePictures, css: number): Promise<void> {
  const { solved, flawless } = spec.earned, px = sharp(css);
  const still = (el.dataset.hung = `${spec.levelId}/${+solved}${+spec.earned.par}${+flawless}`);
  const [url, crown] = await Promise.all([
    solved ? pictures.picture(spec, px) : pictures.place(spec, px),
    solved && !flawless && hasCrown(spec) ? pictures.crown(spec, px) : '',
  ]);
  if (!url || el.dataset.hung !== still) return; // let go of, or something else hangs here by now
  const mask = (cls: string, from: string) => {
    const i = document.createElement('i');
    i.className = cls;
    i.style.setProperty('--shape', `url("${from}")`);
    return i;
  };
  if (solved) {
    const img = new Image();
    img.alt = '';
    img.src = url;
    await img.decode().catch(() => {});
    if (el.dataset.hung !== still) return;
    el.replaceChildren(img, ...(crown ? [mask(spec.rank === 'captain' || spec.rank === 'crest' ? 'bdg-crown on-cloth' : 'bdg-crown', crown)] : []));
  } else el.replaceChildren(mask('bdg-place', url));
  void el.offsetWidth; // so that the fade has somewhere to start
  el.classList.add('on');
}

/** Empties it: the picture may be let go of. */
export function takeDown(el: HTMLElement) {
  delete el.dataset.hung;
  el.classList.remove('on');
  el.replaceChildren();
}
