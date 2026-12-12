// The wardrobe (GAME_PLAN §24, §33): two racks, skins and trails. The chosen skin turns on a small plinth;
// a chosen trail is shown by the brick rolling a loop on a few tiles. Locked ones can be looked at, but
// not worn. The preview's WebGL context lives only while the page is open. Like the guide, its own frame
// loop renders the stage but never ticks the tweens: main does.
import * as THREE from 'three';
import type { ProgressV2, SkinId, TrailStyle } from '../app/store';
import { reducedMotion } from '../anim/motion';
import { type Brick, type Dir, DELTA, cellsOf, roll } from '../core/grid';
import { medalCount } from '../core/medals';
import { GIFTS, nextGift } from '../core/rewards';
import { BrickView } from '../render/brick';
import { Fx } from '../render/fx';
import { backgroundMesh, toneMaterial } from '../render/materials';
import { PALETTES, type Palette, type ThemeName } from '../render/palette';
import { Stage } from '../render/scene';
import { disc, slab } from '../render/shapes';
import { SKINS, TRAILS, priceOf } from '../render/skins';
import { Overlay, esc, icon, pageHtml } from './hud';
import './wardrobe.css';

// ---------------------------------------------------------------- the small flat pictures

type Pt = readonly [number, number];
const path = (pts: readonly Pt[]) => `M${pts.map(([x, y]) => `${+x.toFixed(1)} ${+y.toFixed(1)}`).join(' ')}z`;
/** Places on the little brick's faces; u runs across (0..1), v down (0..1). */
const onLeft = (u: number, v: number): Pt => [8 + 12 * u, 11 + 7 * u + 26 * v];
const onRight = (u: number, v: number): Pt => [20 + 12 * u, 18 - 7 * u + 26 * v];
const onTop = (u: number, v: number): Pt => [8 + 12 * u + 12 * v, 11 - 7 * u + 7 * v];
type Face = (u: number, v: number) => Pt;
const quad = (f: Face, u0: number, v0: number, u1: number, v1: number) => path([f(u0, v0), f(u1, v0), f(u1, v1), f(u0, v1)]);
const fill = (d: string, c: string) => `<path d="${d}" fill="${c}"/>`;

const CHOC = [onLeft, onRight].map((f, k) => [0, 1, 2, 3].flatMap((i) => [0, 1].map((j) =>
  fill(quad(f, j / 2 + 0.07, i / 4 + 0.035, j / 2 + 0.43, i / 4 + 0.215), k ? '#5A2A16' : '#7F4327')).join('')).join('')).join('')
  + [0, 1].flatMap((i) => [0, 1].map((j) => fill(quad(onTop, i / 2 + 0.07, j / 2 + 0.07, i / 2 + 0.43, j / 2 + 0.43), '#A5643E'))).join('');

/** Six-sided cells on a face; the brick is twice as tall as it is wide, so v counts half. */
const cells = (f: Face, tall: number, tones: readonly string[]) => {
  let out = '', n = 0;
  for (let row = 0; row * 0.3 < tall + 0.1; row++) for (let k = 0; k < 4 - (row % 2); k++) {
    const cu = (k + (row % 2) / 2) / 3, cv = 0.08 + row * 0.29;
    const pts = [0, 1, 2, 3, 4, 5].map((i) => {
      const a = (i + 0.5) * (Math.PI / 3);
      return f(Math.min(0.97, Math.max(0.03, cu + 0.15 * Math.cos(a))), Math.min(0.985 * tall, Math.max(0.015, cv + 0.15 * Math.sin(a))) / tall);
    });
    out += fill(path(pts), tones[(n++ * 7 + row) % tones.length]);
  }
  return out;
};

const jag = (f: Face, u: number) => {
  const a: Pt[] = [], b: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const w = i % 2 ? 0.17 : 0.09;
    a.push(f(u - w, i / 8));
    b.unshift(f(u + w, i / 8));
  }
  return path([...a, ...b]);
};

const MIRRORS = [onLeft, onRight].map((f, k) => Array.from({ length: 24 }, (_, i) => {
  const hue = (i * 5 + k * 3) % 11, c = hue === 1 ? '#F0559B' : hue === 4 ? '#38BFD6' : hue === 8 ? '#FFC043' : (i * 3) % 4 === 0 ? (k ? '#A9AFC6' : '#E8EAF3') : k ? '#7E849D' : '#B6BBCF';
  const x = i % 3, y = Math.floor(i / 3);
  return fill(quad(f, x / 3 + 0.04, y / 8 + 0.016, (x + 1) / 3 - 0.04, (y + 1) / 8 - 0.016), c);
}).join('')).join('') + [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) =>
  fill(quad(onTop, i / 3 + 0.04, j / 3 + 0.04, (i + 1) / 3 - 0.04, (j + 1) / 3 - 0.04), i === j ? '#FFFFFF' : (i + j) % 3 === 0 ? '#FFC043' : '#DDE0EC'))).join('');

const STARS = [[11, 18], [15, 37], [10, 30], [17, 23], [23, 38], [29, 34], [30, 17], [25, 22], [14, 11], [25, 8]]
  .map(([x, y], i) => `<path d="M${x} ${y - (i % 3 ? 0.8 : 1.7)}l${i % 3 ? '.8 .8-.8 .8-.8-.8' : '.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5'}z" fill="#FFF8E6"/>`).join('');

/** Thumbnails: [top, left, right] faces and a little extra drawing for the ones that need it. */
const LOOK: Record<SkinId, { c: readonly [string, string, string]; extra?: string }> = {
  terracotta: { c: ['#E6513D', '#D5332A', '#AB241B'] },
  domino: {
    c: ['#4A443E', '#37322D', '#26221E'],
    extra: '<path d="M8 24 20 31 32 24" stroke="#F4EEDC" fill="none"/><g fill="#F4EEDC"><circle cx="14" cy="20" r="1.7"/><circle cx="11" cy="31" r="1.7"/><circle cx="17" cy="38" r="1.7"/><circle cx="23" cy="22" r="1.7"/><circle cx="29" cy="16" r="1.7"/><circle cx="26" cy="33" r="1.7"/></g>',
  },
  toast: { c: ['#F7DCA4', '#D2914C', '#AE6F30'], extra: '<path d="M20 6 29 11 20 16 11 11z" fill="#FBEBC6"/>' },
  glass: { c: ['#DDF5EE', '#A9DCD2', '#83C0B6'], extra: '<path d="M11 16 17 20V36L11 32z" fill="#fff" opacity=".35"/>' },
  tofu: { c: ['#FCF8EA', '#EEE6D0', '#DACFB2'] },
  ice: { c: ['#E6F6FC', '#B8DEEC', '#8FC4D8'], extra: '<path d="m11 34 6-12M24 38l5-14" stroke="#fff" opacity=".7"/>' },
  gold: { c: ['#FBE07A', '#DFB23C', '#B4851E'], extra: '<path d="M11 17 17 21" stroke="#FFF6CF"/>' },
  marble: { c: ['#F6F3EE', '#DDD8D0', '#BDB6AC'], extra: '<path d="M9 18c4 4 3 9 11 16M32 18c-5 4-4 9-10 14" stroke="#9B948B" fill="none" opacity=".6"/>' },
  sushi: {
    c: ['#F58B5C', '#F7F3E7', '#DED7C5'],
    extra: '<path d="M8 11 20 18 32 11V17L20 24 8 17z" fill="#EE7443"/><path d="M8 24 20 31 32 24V30L20 37 8 30z" fill="#24382D"/>',
  },
  chocolate: { c: ['#8C4F2F', '#5F2F1A', '#401C0F'], extra: CHOC },
  honeycomb: {
    c: ['#FFC957', '#F0AC33', '#C9801A'],
    extra: cells(onTop, 1, ['#F29A16', '#F7AC2C', '#E88A0C']) + cells(onLeft, 2.04, ['#E98D10', '#D97A08', '#8C4306', '#EE9A1C']) + cells(onRight, 2.04, ['#BE6A08', '#AA5A05', '#CB760D', '#6E3204']),
  },
  watermelon: {
    c: ['#2C6B30', '#8FC654', '#5E8E35'],
    extra: fill(quad(onTop, 0.05, 0.05, 0.95, 0.95), '#DCEBAC') + fill(quad(onTop, 0.14, 0.14, 0.86, 0.86), '#E8404A')
      + [[0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7]].map(([u, v]) => fill(quad(onTop, u - 0.045, v - 0.045, u + 0.045, v + 0.045), '#33201A')).join('')
      + [0.25, 0.75].map((u) => fill(jag(onLeft, u), '#2A6B33') + fill(jag(onRight, u), '#1D4D24')).join(''),
  },
  galaxy: {
    c: ['#33246F', '#251A57', '#181040'],
    extra: fill(path([onLeft(0, 0.3), onLeft(0.5, 0.42), onLeft(1, 0.5), onRight(0.6, 0.6), onRight(1, 0.5), onRight(1, 0.82), onRight(0.5, 0.9), onLeft(1, 0.8), onLeft(0.5, 0.68), onLeft(0, 0.62)]), '#7A38AE')
      + fill(path([onLeft(0, 0.38), onLeft(0.5, 0.5), onLeft(1, 0.58), onRight(0.6, 0.68), onRight(1, 0.6), onRight(1, 0.74), onRight(0.5, 0.82), onLeft(1, 0.71), onLeft(0.5, 0.6), onLeft(0, 0.53)]), '#E0588F')
      + fill(quad(onTop, 0.25, 0.25, 0.75, 0.75), '#7A38AE') + fill(quad(onTop, 0.39, 0.39, 0.61, 0.61), '#FFD3A0') + STARS,
  },
  disco: { c: ['#4A4A68', '#40405C', '#33334C'], extra: MIRRORS },
  diamond: {
    c: ['#EAF8FF', '#A9D7EC', '#6BA8CB'],
    extra: [[onLeft, '#DDF3FC', '#86C0DD', '#FFFFFF', '#C4E6F4'], [onRight, '#8EC3DF', '#4E8FB8', '#BFE2F1', '#7DB5D4']].map(([f, a, b, c, d]) => {
      const at = f as Face;
      const p = (u: number, v: number) => at(u, v);
      // The steps of an emerald cut: four mitred sides and a ridge.
      return fill(path([p(0.14, 0.07), p(0.86, 0.07), p(0.5, 0.26)]), a as string) + fill(path([p(0.86, 0.07), p(0.86, 0.93), p(0.5, 0.74), p(0.5, 0.26)]), b as string)
        + fill(path([p(0.14, 0.07), p(0.5, 0.26), p(0.5, 0.74), p(0.14, 0.93)]), c as string) + fill(path([p(0.14, 0.93), p(0.5, 0.74), p(0.86, 0.93)]), d as string);
    }).join('')
      + fill(path([onTop(0, 0), onTop(0.5, 0.2), onTop(1, 0), onTop(0.8, 0.5), onTop(1, 1), onTop(0.5, 0.8), onTop(0, 1), onTop(0.2, 0.5)]), '#BFE2F2')
      + fill(quad(onTop, 0.33, 0.33, 0.67, 0.67), '#FFFFFF'),
  },
};

/** A skin as a small flat picture. */
export const skinThumb = (id: SkinId) => {
  const { c, extra = '' } = LOOK[id];
  return `<svg viewBox="0 0 40 48" aria-hidden="true"><path fill="${c[0]}" d="M20 4 32 11 20 18 8 11z"/>
    <path fill="${c[1]}" d="M8 11 20 18V44L8 37z"/><path fill="${c[2]}" d="M32 11 20 18V44L32 37z"/>${extra}</svg>`;
};

/** Marks on a tile seen from straight above, a square of ±50; the picture lays them flat. */
const sq = (x: number, y: number, r: number, c: string, turn = 0) => `<rect x="${x - r}" y="${y - r}" width="${2 * r}" height="${2 * r}" fill="${c}"${turn ? ` transform="rotate(${turn} ${x} ${y})"` : ''}/>`;
const star = (x: number, y: number, r: number, c: string) => `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}z" fill="${c}"/>`;
const oct = (x: number, y: number, r: number) => {
  const k = r * 0.414;
  return `<path d="M${x - k} ${y - r}h${2 * k}l${r - k} ${r - k}v${2 * k}l${k - r} ${r - k}h${-2 * k}l${k - r} ${k - r}v${-2 * k}z" fill="#fff" fill-opacity=".45" stroke="#3E9CC4" stroke-width="4"/>${sq(x - r * 0.35, y - r * 0.35, r * 0.18, '#fff')}`;
};
const TRAIL_ART: Record<TrailStyle, string> = {
  dust: '<rect x="-34" y="-34" width="68" height="68" fill="rgb(var(--stone-ink-rgb))" opacity=".2"/><rect x="-32" y="-32" width="64" height="64" fill="none" stroke="rgb(var(--stone-ink-rgb))" stroke-width="5" opacity=".22"/>',
  petals: sq(-28, -26, 10, '#EE7F9E', 20) + sq(8, -34, 9, '#FFC3CF', 50) + sq(33, -12, 10, '#EE7F9E', 70) + sq(28, 26, 9, '#FFC3CF', 15) + sq(-6, 33, 10, '#EE7F9E', 35) + sq(-34, 12, 9, '#FFC3CF', 60) + sq(4, 2, 8, '#EE7F9E', 10),
  bubbles: oct(-22, -20, 17) + oct(22, -26, 11) + oct(26, 16, 18) + oct(-10, 24, 12),
  stardust: star(-20, -18, 24, '#DE6E12') + star(24, 18, 20, '#7A58CF') + sq(20, -26, 5, '#DE6E12', 45) + sq(-30, 22, 5, '#7A58CF', 45) + sq(-4, 34, 4, '#DE6E12', 45) + sq(36, -6, 4, '#7A58CF', 45) + sq(4, 4, 4, '#DE6E12', 45),
  paint: '<path d="M-40-40H36v20h4v20h-6v20h6v20H-36V20h-4V0h5v-20h-5z" fill="#D9452F"/><path d="M-12-40h12L-30 40h-6v-20z" fill="#fff" opacity=".45"/>',
  comet: star(26, 26, 24, '#EF5F1E') + sq(8, 8, 10, '#E0683F', 45) + sq(-9, -9, 8, '#9A6F86', 45) + sq(-23, -23, 6, '#5F76B4', 45) + sq(-34, -34, 4, '#3B78CC', 45),
};
/** A trail as a small flat picture: one tile that the brick has crossed. */
export const trailThumb = (id: TrailStyle) => `<svg viewBox="0 0 40 48" aria-hidden="true"><path fill="var(--stone-left)" d="M2 25 20 35.500V43L2 32.500z"/>
  <path fill="var(--stone-right)" d="M38 25 20 35.500V43L38 32.500z"/><path fill="var(--stone-top)" d="M20 14.500 38 25 20 35.500 2 25z"/>
  <g transform="matrix(.18 .105 -.18 .105 20 25)">${TRAIL_ART[id]}</g></svg>`;

/** Stage never zooms closer than 5 world units tall, so the preview is scaled up to fill its frame. */
const SCALE = 1.45;
/** Turntable speed, rad/s, and how fast a flick settles back to it. */
const TURN = 0.5;
const SETTLE = 2.2;
const RAD_PER_PX = 0.011;
const TAP_PX = 8;

/** A roll a beat on a few tiles, back where it began after twelve: every side of the brick comes up. */
const LOOP: readonly Dir[] = ['R', 'D', 'L', 'U'];
const LOOP_START: Brick = { k: 'S', x: 0, y: 0 };
const REST_S = 0.16;

type Rack = 'skin' | 'trail';
/** Under the two that medals don't buy, where the others have a price. */
const OTHER_WAY: Record<string, string> = { marble: 'Chapter 1', sushi: 'A secret' };

interface Preview {
  stage: Stage;
  view: BrickView;
  fx: Fx;
  /** The skin's plinth, and the trail's tiles. */
  plinth: THREE.Object3D;
  floor: THREE.Object3D;
  scene: THREE.Group;
  table: THREE.Group;
  canvas: HTMLCanvasElement;
  trash: { dispose(): void }[];
  w: number;
  h: number;
}

export interface WardrobeHandlers {
  onPick(id: SkinId): void;
  /** Without it there is no rack of trails. Choosing a trail also means wanting one: turn `trail` on. */
  onPickTrail?(id: TrailStyle): void;
  onClose(): void;
}

export class Wardrobe {
  private ov: Overlay;
  private box: HTMLElement;
  private wear: HTMLButtonElement;
  private rack: Rack = 'skin';
  private current: SkinId = 'terracotta';
  private chosen: SkinId = 'terracotta';
  /** The trail in use (null: the footprints are switched off), and the one being looked at. */
  private trail: TrailStyle | null = 'dust';
  private chosenTrail: TrailStyle = 'dust';
  private p: ProgressV2 | null = null;
  private preview: Preview | null = null;
  /** Goes up whenever the rolling loop has to stop. */
  private gen = 0;
  private raf = 0;
  private last = 0;
  private spin = TURN;
  private drag: { id: number; x: number; t: number; moved: number } | null = null;

  constructor(root: HTMLElement, private h: WardrobeHandlers) {
    const tab = (id: Rack, name: string) => `<label><input type="radio" name="wd-rack" value="${id}"><span>${name}</span></label>`;
    this.ov = new Overlay(root, 'pn-page pn-wardrobe', 'Wardrobe', pageHtml('Wardrobe', `
      <div class="pn-show" role="img"></div>
      <div class="pn-skin-text" aria-live="polite"><h3></h3><p></p></div>
      ${h.onPickTrail ? `<div class="pn-seg wd-racks" role="radiogroup" aria-label="What to look at">${tab('skin', 'Skins')}${tab('trail', 'Trails')}</div>` : ''}
      <div class="pn-skins" role="radiogroup"></div>
      <div class="wd-next"><p></p><i><b></b></i></div>
      <button class="pn-btn strong wide" data-p="wear">Wear it</button>`), () => h.onClose());
    this.box = this.ov.q('.pn-show');
    this.wear = this.ov.q<HTMLButtonElement>('[data-p="wear"]');
    this.ov.q('[data-p="close"]').addEventListener('click', () => h.onClose());
    this.wear.addEventListener('click', () => {
      if (this.wear.disabled) return;
      if (this.rack === 'skin') {
        this.current = this.chosen;
        this.h.onPick(this.chosen);
        this.preview?.view.wiggle();
      } else {
        this.trail = this.chosenTrail;
        this.h.onPickTrail?.(this.chosenTrail);
      }
      this.render();
    });
    this.ov.el.querySelector('.wd-racks')?.addEventListener('change', (e) => this.open((e.target as HTMLInputElement).value as Rack));
    this.ov.q('.pn-skins').addEventListener('change', (e) => this.choose((e.target as HTMLInputElement).value));
    this.box.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || !this.preview || this.rack !== 'skin') return;
      this.drag = { id: e.pointerId, x: e.clientX, t: e.timeStamp, moved: 0 };
      this.box.setPointerCapture(e.pointerId);
    });
    this.box.addEventListener('pointermove', (e) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId || !this.preview) return;
      const dx = e.clientX - d.x;
      this.preview.table.rotation.y += dx * RAD_PER_PX;
      this.spin = THREE.MathUtils.clamp((dx * RAD_PER_PX * 1000) / Math.max(e.timeStamp - d.t, 8), -8, 8);
      d.x = e.clientX;
      d.t = e.timeStamp;
      d.moved += Math.abs(dx);
    });
    this.box.addEventListener('pointerup', (e) => {
      const d = this.drag;
      if (!d || d.id !== e.pointerId) return;
      this.drag = null;
      if (d.moved < TAP_PX) this.preview?.view.wiggle();
    });
    this.box.addEventListener('pointercancel', () => { this.drag = null; });
  }

  get visible() { return this.ov.visible; }

  /** `trail`: the style in use, or null while the footprints are switched off. `rack`: which one to open on. */
  show(p: ProgressV2, current: SkinId, trail: TrailStyle | null = 'dust', rack: Rack = 'skin') {
    this.p = p;
    this.current = this.chosen = current;
    this.trail = trail;
    this.chosenTrail = trail ?? 'dust';
    this.rack = this.h.onPickTrail ? rack : 'skin';
    const was = this.visible;
    this.fill();
    this.showNext();
    if (was) { this.preview?.view.setSkin(current); this.setScene(); return; }
    this.ov.show();
    this.toChosen('auto');
    this.build();
  }

  hide() {
    if (!this.visible) return;
    this.ov.hide();
    this.teardown();
  }

  /** The other rack. */
  private open(rack: Rack) {
    if (rack === this.rack) return;
    this.rack = rack;
    // Each rack starts from what is in use.
    this.chosen = this.current;
    this.chosenTrail = this.trail ?? 'dust';
    this.fill();
    this.toChosen('auto');
    this.preview?.view.setSkin(this.chosen);
    this.setScene();
  }

  /** The row of pictures of this rack. */
  private fill() {
    const skins = this.rack === 'skin', p = this.p!;
    const row = this.ov.q('.pn-skins');
    row.setAttribute('aria-label', skins ? 'Skins' : 'Trails');
    row.innerHTML = (skins ? SKINS : TRAILS).map((s) => {
      const open = s.unlock(p), price = priceOf(this.rack, s.id);
      const art = skins ? skinThumb(s.id as SkinId) : trailThumb(s.id as TrailStyle);
      return `<label class="pn-skin${open ? '' : ' locked'}">
        <input type="radio" name="pn-skin" value="${s.id}" aria-label="${esc(s.name)}${open ? '' : `, locked. ${esc(s.unlockText)}`}">
        <span>${art}${open ? '' : `<i>${icon.lock}</i>`}</span><small>${esc(s.name)}</small>${open ? '' : `<em>${Number.isFinite(price) ? `${price} medals` : OTHER_WAY[s.id] ?? ''}</em>`}</label>`;
    }).join('');
    row.scrollLeft = 0;
    this.ov.el.querySelectorAll<HTMLInputElement>('.wd-racks input').forEach((n) => { n.checked = n.value === this.rack; });
    this.render();
  }

  /** How far it is to the next gift, whichever rack that hangs on. */
  private showNext() {
    const have = medalCount(this.p!), next = nextGift(have), el = this.ov.q('.wd-next');
    el.classList.toggle('done', !next);
    const bar = el.querySelector('b')!;
    el.querySelector('p')!.textContent = next
      ? `${next.left} more ${next.left === 1 ? 'medal' : 'medals'} to ${next.gift.name}${next.gift.kind === 'trail' ? ', a trail' : ''}`
      : `All ${GIFTS.length} gifts are yours. Wear them in any order.`;
    bar.style.width = next ? `${Math.round((100 * (have - next.from)) / (next.gift.medals - next.from))}%` : '100%';
  }

  private toChosen(behavior: ScrollBehavior) {
    this.ov.el.querySelector('.pn-skins input:checked')?.closest('label')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior });
  }

  private choose(id: string) {
    if (this.rack === 'skin') {
      if (id === this.chosen) return;
      this.chosen = id as SkinId;
      this.preview?.view.setSkin(this.chosen);
    } else {
      if (id === this.chosenTrail) return;
      this.chosenTrail = id as TrailStyle;
      this.setScene();
    }
    this.render();
    this.toChosen(reducedMotion() ? 'auto' : 'smooth');
  }

  /** Name, words and button for the chosen one. */
  private render() {
    const skins = this.rack === 'skin', id: string = skins ? this.chosen : this.chosenTrail, used = skins ? this.current : this.trail;
    const s = skins ? SKINS.find((x) => x.id === id) ?? SKINS[0] : TRAILS.find((x) => x.id === id) ?? TRAILS[0];
    const open = this.p !== null && s.unlock(this.p);
    this.ov.q('.pn-skin-text h3').textContent = s.name;
    this.ov.q('.pn-skin-text p').textContent = !open ? s.unlockText : !skins && used === null ? 'Trails are switched off at the moment. Using one turns them on.' : s.blurb;
    this.ov.q('.pn-skin-text').classList.toggle('locked', !open);
    this.box.setAttribute('aria-label', skins ? `A turning brick in the ${s.name} skin` : `A brick rolling in a loop, leaving the ${s.name} trail`);
    this.box.classList.toggle('still', !skins);
    const worn = id === used;
    this.wear.disabled = !open || worn;
    this.wear.textContent = !open ? 'Locked' : skins ? (worn ? 'Wearing it' : 'Wear it') : worn ? 'In use' : 'Use it';
    this.ov.el.querySelectorAll<HTMLInputElement>('.pn-skins input').forEach((n) => {
      n.checked = n.value === id;
      n.closest('label')!.classList.toggle('worn', n.value === used);
    });
  }

  // ---------------------------------------------------------------- preview

  private build() {
    const theme = document.documentElement.dataset.theme as ThemeName | undefined;
    const p: Palette = (theme && PALETTES[theme]) || PALETTES.mustard;
    const canvas = document.createElement('canvas');
    this.box.replaceChildren(canvas);
    this.box.classList.remove('empty');
    const size = () => ({ w: canvas.clientWidth || 320, h: canvas.clientHeight || 260 });
    let stage: Stage | null = null;
    let view: BrickView | null = null;
    const trash: { dispose(): void }[] = [];
    try {
      stage = new Stage(canvas, { size, hudFraction: 0.94 });
      const bg = backgroundMesh(p);
      trash.push(bg.geometry, bg.material as THREE.Material);

      // An eight-sided plinth: much the same from every side, so only the brick needs to turn.
      const base = disc(1.2, 0.3).translate(0, -0.3, 0);
      const face = base.getAttribute('aFace'), nor = base.getAttribute('normal');
      for (let i = 0; i < face.count; i++) if (nor.getY(i) > 0.5) face.setX(i, 0); // no square-tile bevel glint here
      const stone = toneMaterial(p.top, p.left, p.right, { grain: 'stone' });
      const tile = slab();
      trash.push(base, stone, tile);
      const plinth = new THREE.Mesh(base, stone);
      plinth.receiveShadow = true;
      // Sixteen tiles, the ground a trail is made for.
      const floor = new THREE.Group();
      for (let x = -1; x <= 2; x++) for (let z = -1; z <= 2; z++) {
        const m = new THREE.Mesh(tile, stone);
        m.position.set(x, 0, z);
        m.receiveShadow = true;
        floor.add(m);
      }

      view = new BrickView(p, { skin: this.chosen });
      const fx = new Fx(p);
      trash.push(fx);
      view.set(LOOP_START);
      const table = new THREE.Group();
      table.add(view.group);
      const scene = new THREE.Group();
      scene.add(plinth, floor, table, fx.group);
      stage.scene.add(bg, scene);
      this.preview = { stage, view, fx, plinth, floor, scene, table, canvas, trash, ...size() };
      this.setScene();
    } catch (err) {
      // No WebGL: the thumbnails and words still work.
      console.warn('wardrobe preview failed', err);
      this.preview = null;
      view?.dispose();
      trash.forEach((t) => t.dispose());
      stage?.dispose();
      canvas.remove();
      this.box.classList.add('empty');
      return;
    }
    requestAnimationFrame(() => canvas.classList.add('on')); // fade in
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  /** Set the stage for the rack in view: the plinth that turns, or the tiles and the rolling brick. */
  private setScene() {
    const v = this.preview;
    if (!v) return;
    const gen = ++this.gen, trail = this.rack === 'trail';
    this.drag = null;
    v.plinth.visible = !trail;
    v.floor.visible = v.fx.group.visible = trail;
    v.scene.scale.setScalar(trail ? 1 : SCALE);
    v.table.rotation.y = trail ? 0 : -0.35;
    this.spin = reducedMotion() ? 0 : TURN;
    v.fx.clear();
    v.fx.clearFootprints();
    v.view.set(LOOP_START);
    const pts: THREE.Vector3[] = [];
    if (trail) {
      for (const x of [-1.48, 2.48]) for (const z of [-1.48, 2.48]) pts.push(new THREE.Vector3(x, -0.2, z));
      for (const x of [0, 1]) for (const z of [0, 1]) pts.push(new THREE.Vector3(x, 1.9, z));
    } else {
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        pts.push(new THREE.Vector3(x * 0.82, -0.3, z * 0.82).multiplyScalar(SCALE)); // the disc's own corners
        pts.push(new THREE.Vector3(x * 0.45, 1.9, z * 0.45).multiplyScalar(SCALE));
      }
    }
    v.stage.fit(pts);
    if (trail) void this.stroll(v, gen);
  }

  /** The brick goes round and round, leaving the chosen trail. With motion reduced, it already has. */
  private async stroll(v: Preview, gen: number) {
    const { view, fx } = v;
    fx.setTrail(this.chosenTrail);
    let at = LOOP_START;
    const print = () => fx.footprint(cellsOf(at), at.k === 'S');
    print();
    if (reducedMotion()) {
      for (let i = 0; i < 5; i++) { at = roll(at, LOOP[i % 4]); print(); }
      view.set(at);
      return;
    }
    const centre = new THREE.Vector3();
    for (let i = 0; ; i++) {
      await view.pause(i % 4 ? REST_S : REST_S * 3);
      if (gen !== this.gen) return;
      const d = LOOP[i % 4], to = roll(at, d);
      await view.roll(at, to, d);
      if (gen !== this.gen) return;
      at = to;
      view.land();
      const standing = at.k === 'S', [dx, dz] = DELTA[d];
      centre.copy(view.centre('brick'));
      fx.dust(centre, standing ? 0.6 : 1, new THREE.Vector3(dx, 0, dz), { lying: !standing, axis: at.k === 'H' ? 'x' : 'z' });
      print();
    }
  }

  private frame = (now: number) => {
    const v = this.preview;
    if (!v) return;
    // A frame's time is when it began, which can be before a slow build ended: never step backwards.
    const dt = THREE.MathUtils.clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    const w = v.canvas.clientWidth, h = v.canvas.clientHeight;
    if (w && h && (w !== v.w || h !== v.h)) { v.w = w; v.h = h; v.stage.resize(); }
    if (this.rack === 'trail') v.fx.update(dt);
    else if (!this.drag) {
      // A flick runs on, then eases back into the slow turn (or to a stop, with motion reduced).
      const rest = reducedMotion() ? 0 : TURN;
      this.spin += (rest - this.spin) * (1 - Math.exp(-SETTLE * dt));
      v.table.rotation.y += this.spin * dt;
    }
    v.view.update(dt);
    v.stage.render();
    this.raf = requestAnimationFrame(this.frame);
  };

  /** Frees the preview's WebGL context, so the guide or the editor can have the next one. */
  private teardown() {
    cancelAnimationFrame(this.raf);
    this.gen++;
    this.drag = null;
    const v = this.preview;
    this.preview = null;
    if (!v) return;
    v.view.dispose();
    v.trash.forEach((t) => t.dispose());
    v.stage.dispose();
    v.canvas.remove();
  }
}
