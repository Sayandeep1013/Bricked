// The wardrobe (GAME_PLAN §24): the chosen skin turns on a small plinth, over a row of skins to try.
// Locked ones can be looked at, but not worn. The preview's WebGL context lives only while the page is
// open. Like the guide, its own frame loop renders the stage but never ticks the tweens: main does.
import * as THREE from 'three';
import type { ProgressV2, SkinId } from '../app/store';
import { reducedMotion } from '../anim/motion';
import { BrickView } from '../render/brick';
import { backgroundMesh, toneMaterial } from '../render/materials';
import { PALETTES, type Palette, type ThemeName } from '../render/palette';
import { Stage } from '../render/scene';
import { withFace } from '../render/shapes';
import { SKINS, type SkinInfo } from '../render/skins';
import { Overlay, esc, icon, pageHtml } from './hud';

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
};

const thumb = (id: SkinId) => {
  const { c, extra = '' } = LOOK[id];
  return `<svg viewBox="0 0 40 48" aria-hidden="true"><path fill="${c[0]}" d="M20 4 32 11 20 18 8 11z"/>
    <path fill="${c[1]}" d="M8 11 20 18V44L8 37z"/><path fill="${c[2]}" d="M32 11 20 18V44L32 37z"/>${extra}</svg>`;
};

/** Stage never zooms closer than 5 world units tall, so the preview is scaled up to fill its frame. */
const SCALE = 1.45;
/** Turntable speed, rad/s, and how fast a flick settles back to it. */
const TURN = 0.5;
const SETTLE = 2.2;
const RAD_PER_PX = 0.011;
const TAP_PX = 8;

interface Preview {
  stage: Stage;
  view: BrickView;
  table: THREE.Group;
  canvas: HTMLCanvasElement;
  trash: { dispose(): void }[];
  w: number;
  h: number;
}

export class Wardrobe {
  private ov: Overlay;
  private box: HTMLElement;
  private wear: HTMLButtonElement;
  private current: SkinId = 'terracotta';
  private chosen: SkinId = 'terracotta';
  private p: ProgressV2 | null = null;
  private preview: Preview | null = null;
  private raf = 0;
  private last = 0;
  private spin = TURN;
  private drag: { id: number; x: number; t: number; moved: number } | null = null;

  constructor(root: HTMLElement, private h: { onPick(id: SkinId): void; onClose(): void }) {
    this.ov = new Overlay(root, 'pn-page pn-wardrobe', 'Wardrobe', pageHtml('Wardrobe', `
      <div class="pn-show" role="img"></div>
      <div class="pn-skin-text" aria-live="polite"><h3></h3><p></p></div>
      <div class="pn-skins" role="radiogroup" aria-label="Skins"></div>
      <button class="pn-btn strong wide" data-p="wear">Wear it</button>`), () => h.onClose());
    this.box = this.ov.q('.pn-show');
    this.wear = this.ov.q<HTMLButtonElement>('[data-p="wear"]');
    this.ov.q('[data-p="close"]').addEventListener('click', () => h.onClose());
    this.wear.addEventListener('click', () => {
      if (this.wear.disabled) return;
      this.current = this.chosen;
      this.h.onPick(this.chosen);
      this.render();
      this.preview?.view.wiggle();
    });
    this.ov.q('.pn-skins').addEventListener('change', (e) => this.choose((e.target as HTMLInputElement).value as SkinId));
    this.box.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || !this.preview) return;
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

  show(p: ProgressV2, current: SkinId) {
    this.p = p;
    this.current = this.chosen = current;
    this.ov.q('.pn-skins').innerHTML = SKINS.map((s) => {
      const open = s.unlock(p);
      return `<label class="pn-skin${open ? '' : ' locked'}">
        <input type="radio" name="pn-skin" value="${s.id}" aria-label="${esc(s.name)}${open ? '' : `, locked. ${esc(s.unlockText)}`}">
        <span>${thumb(s.id)}${open ? '' : `<i>${icon.lock}</i>`}</span><small>${esc(s.name)}</small></label>`;
    }).join('');
    this.render();
    if (this.visible) { this.preview?.view.setSkin(current); return; }
    this.ov.show();
    this.ov.q('.pn-skins input:checked')?.closest('label')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    this.build();
  }

  hide() {
    if (!this.visible) return;
    this.ov.hide();
    this.teardown();
  }

  private choose(id: SkinId) {
    if (id === this.chosen) return;
    this.chosen = id;
    this.render();
    this.preview?.view.setSkin(id);
    this.ov.q('.pn-skins input:checked').closest('label')!
      .scrollIntoView({ inline: 'center', block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  /** Name, words and button for the chosen skin. */
  private render() {
    const s: SkinInfo = SKINS.find((x) => x.id === this.chosen) ?? SKINS[0];
    const open = this.p !== null && s.unlock(this.p);
    this.ov.q('.pn-skin-text h3').textContent = s.name;
    this.ov.q('.pn-skin-text p').textContent = open ? s.blurb : s.unlockText;
    this.ov.q('.pn-skin-text').classList.toggle('locked', !open);
    this.box.setAttribute('aria-label', `A turning brick in the ${s.name} skin`);
    const worn = this.chosen === this.current;
    this.wear.disabled = !open || worn;
    this.wear.textContent = !open ? 'Locked' : worn ? 'Wearing it' : 'Wear it';
    this.ov.el.querySelectorAll<HTMLInputElement>('.pn-skins input').forEach((n) => {
      n.checked = n.value === this.chosen;
      n.closest('label')!.classList.toggle('worn', n.value === this.current);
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

      // A round plinth: it looks the same from every side, so only the brick needs to turn.
      const disc = withFace(new THREE.CylinderGeometry(1.15, 1.15, 0.3, 56).translate(0, -0.15, 0));
      const face = disc.getAttribute('aFace'), nor = disc.getAttribute('normal');
      for (let i = 0; i < face.count; i++) if (nor.getY(i) > 0.5) face.setX(i, 0); // no square-tile bevel glint on a disc
      const stone = toneMaterial(p.top, p.left, p.right, { grain: 'stone' });
      trash.push(disc, stone);
      const plinth = new THREE.Mesh(disc, stone);
      plinth.receiveShadow = true;

      view = new BrickView(p, { skin: this.chosen });
      view.set({ k: 'S', x: 0, y: 0 });
      const table = new THREE.Group();
      table.rotation.y = -0.35;
      table.add(view.group);
      const scene = new THREE.Group();
      scene.scale.setScalar(SCALE);
      scene.add(plinth, table);
      stage.scene.add(bg, scene);
      const points: THREE.Vector3[] = [];
      for (const x of [-1, 1]) for (const z of [-1, 1]) {
        points.push(new THREE.Vector3(x * 0.82, -0.3, z * 0.82).multiplyScalar(SCALE)); // the disc's own corners
        points.push(new THREE.Vector3(x * 0.45, 1.9, z * 0.45).multiplyScalar(SCALE));
      }
      stage.fit(points);
      this.preview = { stage, view, table, canvas, trash, ...size() };
    } catch (err) {
      // No WebGL: the thumbnails and words still work.
      console.warn('wardrobe preview failed', err);
      view?.dispose();
      trash.forEach((t) => t.dispose());
      stage?.dispose();
      canvas.remove();
      this.box.classList.add('empty');
      return;
    }
    requestAnimationFrame(() => canvas.classList.add('on')); // fade in
    this.spin = reducedMotion() ? 0 : TURN;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    const v = this.preview;
    if (!v) return;
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    const w = v.canvas.clientWidth, h = v.canvas.clientHeight;
    if (w && h && (w !== v.w || h !== v.h)) { v.w = w; v.h = h; v.stage.resize(); }
    if (!this.drag) {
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
