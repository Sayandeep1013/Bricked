// A gift (GAME_PLAN §33): enough medals win a new skin or a trail. A parcel drops in front of the player,
// wobbles, and opens: the brick hops out in its new skin and turns in the light, or rolls a loop to show its
// new trail. Then "Wear it" or "Later". A tap goes straight to that; with motion reduced it simply fades in.
import * as THREE from 'three';
import { ease } from '../anim/motion';
import type { SkinId, TrailStyle } from '../app/store';
import { haptic } from '../app/platform';
import { sound } from '../audio/sound';
import { type Brick, type Dir, DELTA, cellsOf, roll } from '../core/grid';
import type { Gift } from '../core/rewards';
import { BrickView } from '../render/brick';
import { Fx } from '../render/fx';
import { applyTheme, toneMaterial } from '../render/materials';
import type { Palette } from '../render/palette';
import type { Stage } from '../render/scene';
import { box, disc, slab } from '../render/shapes';
import { SKINS, TRAILS } from '../render/skins';
import { useStreetLight } from '../render/street/paint';
import { esc } from './hud';
import { Moment, clamp01, give, play } from './moment';
import './gift.css';

export interface GiftMoment {
  /** The game's #ui. */
  root: HTMLElement;
  stage: Stage;
  gift: Gift;
  /** The skin the brick wears now: it is the one to show a trail. */
  skin: SkinId;
}

/** When the parcel lands, wobbles (the first knock in `sound.gift()`), opens, and when it can be answered. */
const LAND = 0.42, WOBBLE = 0.5, KNOCKS = [0, 0.27, 0.52], POP = WOBBLE + 0.8, HOP = 0.55, WORDS = POP + 0.35, READY = 2.2;
/** A turn every twelve seconds, as in the wardrobe. */
const TURN = 0.5;
const LOOP: readonly Dir[] = ['R', 'D', 'L', 'U'];
const START: Brick = { k: 'S', x: 0, y: 0 };
const VIEW = new THREE.Vector3(1, 1, 1).normalize();
const SUN = new THREE.Vector3(-2.5, 20, -4);
/** Across the screen: what the parcel rocks about. */
const ROCK = new THREE.Vector3(1, 0, 1).normalize();

class GiftBox extends Moment {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
  protected over = Infinity;
  /** What the player chose. Left before that (it can't be, but the app may close): later. */
  wear = false;
  private readonly trail: boolean;
  private readonly words: string;
  private readonly view: BrickView;
  private readonly fx = new Fx(this.palette);
  private readonly light = new THREE.DirectionalLight(0xffffff, 1);
  private readonly table = new THREE.Group();
  private readonly parcel;
  private readonly trash: { dispose(): void }[] = [];
  private readonly target = new THREE.Vector3();
  private readonly buttons: HTMLButtonElement[];
  private said = false;
  private asked = false;
  private landed = false;
  private rang = false;
  private open_ = false;
  private strolling = false;
  private gone = false;

  constructor(o: GiftMoment) {
    const { gift } = o, info = (gift.kind === 'skin' ? SKINS : TRAILS).find((s) => s.id === gift.id);
    super(o.root, o.stage, undefined, `
      <div class="gift-words" aria-live="polite"></div>
      <div class="gift-go"><button class="pn-btn" data-g="later">Later</button><button class="pn-btn strong" data-g="wear">${gift.kind === 'skin' ? 'Wear it' : 'Use it'}</button></div>`);
    this.trail = gift.kind === 'trail';
    this.el.classList.add('gift');
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', 'A gift');
    this.words = `<p>${gift.kind === 'skin' ? 'A new skin' : 'A new trail'}</p><h2>${esc(gift.name)}</h2><p class="gift-blurb">${esc(info?.blurb ?? '')}</p>`;
    this.buttons = [...this.el.querySelectorAll('button')];
    for (const b of this.buttons) b.addEventListener('click', () => this.answer(b.dataset.g === 'wear'));
    this.el.querySelector<HTMLElement>('.gift-go')!.inert = true;

    const p = this.palette, stone = toneMaterial(p.top, p.left, p.right, { grain: 'stone' });
    this.trash.push(stone);
    const ground = (g: THREE.BufferGeometry, x = 0, z = 0) => {
      const m = new THREE.Mesh(g, stone);
      m.position.set(x, 0, z);
      m.receiveShadow = true;
      this.scene.add(m);
    };
    if (this.trail) {
      const tile = slab();
      this.trash.push(tile);
      for (let x = -1; x <= 2; x++) for (let z = -1; z <= 2; z++) ground(tile, x, z);
      this.target.set(0.5, 0.35, 0.5);
    } else {
      const base = disc(1.45, 0.3).translate(0, -0.3, 0), face = base.getAttribute('aFace'), nor = base.getAttribute('normal');
      for (let i = 0; i < face.count; i++) if (nor.getY(i) > 0.5) face.setX(i, 0); // no square-tile bevel here
      this.trash.push(base);
      ground(base);
      this.target.set(0, 0.85, 0);
    }
    this.view = new BrickView(p, { skin: this.trail ? o.skin : gift.id as SkinId });
    this.view.set(START);
    if (this.trail) this.fx.setTrail(gift.id as TrailStyle);
    this.table.add(this.view.group);
    this.parcel = wrap(p);
    this.scene.add(this.table, this.parcel.group, this.fx.group, this.light, this.light.target);
    this.camera.position.copy(this.target).addScaledVector(VIEW, 30);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();

    const { light } = this, c = light.shadow.camera;
    light.position.copy(this.target).add(SUN);
    light.target.position.copy(this.target);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 0.03;
    light.shadow.radius = 4;
    Object.assign(c, { left: -4.5, right: 4.5, top: 4.5, bottom: -4.5, near: 1, far: 40 });
    c.updateProjectionMatrix();
    this.pose(0);
  }

  /** Back, Escape or a tap: first to the question, and then Back means later. */
  hurry() {
    if (this.t >= READY) { this.answer(false); return; }
    this.t = READY;
  }
  protected tap() { if (this.t < READY) this.hurry(); }

  protected key(e: KeyboardEvent) {
    if (!this.asked || e.key === 'Escape') return false;
    if (e.key === 'Tab') {
      e.preventDefault();
      this.buttons[this.buttons.indexOf(document.activeElement as HTMLButtonElement) === 1 ? 0 : 1].focus();
    }
    return true; // Enter and Space press the button that has the focus
  }

  private answer(wear: boolean) {
    if (this.gone) return;
    this.gone = true;
    this.wear = wear;
    sound.tap();
    this.over = this.t;
  }

  protected free() {
    this.gone = true;
    this.view.dispose();
    this.fx.dispose();
    this.parcel.dispose();
    this.light.dispose();
    for (const t of this.trash) t.dispose();
  }

  before() {
    // The tones and the light of these shaders are shared with the level, which sets its own again.
    applyTheme(this.palette);
    useStreetLight(this.camera, VIEW, this.target, 5, -5, SUN);
  }

  resize(w: number, h: number) {
    // Upright: the gift above, the words under it. Sideways: next to each other.
    const side = w > h * 1.15, cw = this.trail ? 5.9 : 3.5, ch = this.trail ? 5.2 : 4.6;
    const room = side ? { w: w * 0.5, h: h * 0.92 } : { w: w * 0.94, h: h * 0.56 };
    const unit = Math.min(room.w / cw, room.h / ch, 120), x = side ? w * 0.27 : w / 2, y = side ? h * 0.5 : h * 0.34;
    this.el.classList.toggle('side', side);
    Object.assign(this.camera, { left: -x / unit, right: (w - x) / unit, top: y / unit, bottom: -(h - y) / unit });
    this.camera.updateProjectionMatrix();
  }

  update(dt: number) {
    const { t: was, calm } = this, t = was + dt;
    if (!calm) {
      if (t >= LAND && !this.landed) {
        this.landed = true;
        if (t < WOBBLE) { haptic('medium'); sound.thock(0.5, 150); this.fx.dust(new THREE.Vector3(), 0.9); }
      }
      if (t >= WOBBLE && !this.rang) {
        this.rang = true;
        // Hurried past: there is nothing left to wobble.
        if (t < POP) sound.gift(); else sound.achievement();
      }
      if (t >= POP && !this.open_) { this.open_ = true; haptic('heavy'); }
    } else if (!this.rang) { this.rang = true; sound.achievement(); }
    if (t >= (calm ? 0.2 : WORDS) && !this.said) {
      this.said = true;
      this.el.querySelector('.gift-words')!.innerHTML = this.words;
      void this.el.offsetWidth; // so that the fade has somewhere to start
      this.el.classList.add('said');
    }
    if (t >= (calm ? 0.5 : READY) && !this.asked) {
      this.asked = true;
      if (calm) this.t = READY; // it can be answered
      this.el.classList.add('asked');
      this.el.querySelector<HTMLElement>('.gift-go')!.inert = false;
      this.buttons[1].focus({ preventScroll: true });
    }
    if (this.trail && !this.strolling && (calm || t >= POP + HOP + 0.2)) { this.strolling = true; void this.stroll(); }
    this.view.update(dt);
    this.fx.update(dt);
    super.update(dt);
  }

  protected pose(gone: number) {
    const { t, calm, parcel, table } = this, shown = this.curtain(gone), out = calm ? 0 : gone * gone;
    // The level is gone altogether: there are words to read here.
    if (!calm) this.veil = Math.min(1, this.veil * 1.1);
    const p = calm ? 1 : clamp01((t - POP) / HOP), inside = !calm && t < POP;
    for (const o of this.scene.children) if (o instanceof THREE.Mesh && o.geometry.type !== 'PlaneGeometry') o.visible = shown;
    // Everything leaves downwards, as the badge does.
    this.camera.position.copy(this.target).addScaledVector(VIEW, 30);
    this.camera.position.y += out * 9;
    this.fx.group.visible = shown;
    table.visible = shown && !inside;
    table.scale.setScalar(calm ? 1 : 0.45 + 0.55 * ease.outCubic(p) + 0.16 * Math.sin(p * Math.PI));
    table.position.y = calm ? 0 : 4 * p * (1 - p) * 0.9;
    if (!this.trail) table.rotation.y = -0.35 + (calm ? 0 : TURN * Math.max(0, t - POP) - (1 - ease.outCubic(clamp01((t - POP) / 1.1))) * Math.PI * 1.5);
    parcel.group.visible = shown && !calm && t < POP + 0.5;
    if (!parcel.group.visible) return;

    const fall = clamp01(t / LAND), drop = (1 - fall * fall) * 6.5, sat = give(t - LAND, 3.2, 9);
    parcel.group.position.set(0, drop, 0);
    parcel.group.scale.set(1 + sat * 0.09, 1 - sat * 0.16, 1 + sat * 0.09);
    let a = 0;
    KNOCKS.forEach((at, i) => { a += (i % 2 ? -1 : 1) * give(t - WOBBLE - at, 2.6, 7) * (0.13 + i * 0.05); });
    parcel.group.quaternion.setFromAxisAngle(ROCK, a);
    parcel.group.position.y += Math.abs(Math.sin(a)) * parcel.half; // it rocks on its edge
    parcel.burst(clamp01((t - POP) / 0.5));
  }

  /** The brick goes round, leaving its trail. With motion reduced, it already has. */
  private async stroll() {
    const { view, fx } = this;
    let at = START;
    const print = () => fx.footprint(cellsOf(at), at.k === 'S');
    print();
    if (this.calm) {
      for (let i = 0; i < 5; i++) { at = roll(at, LOOP[i % 4]); print(); }
      view.set(at);
      return;
    }
    const centre = new THREE.Vector3();
    for (let i = 0; !this.gone; i++) {
      const d = LOOP[i % 4], to = roll(at, d), [dx, dz] = DELTA[d];
      await view.roll(at, to, d);
      if (this.gone) return;
      at = to;
      view.land();
      const standing = at.k === 'S';
      fx.dust(centre.copy(view.centre('brick')), standing ? 0.6 : 1, new THREE.Vector3(dx, 0, dz), { lying: !standing, axis: at.k === 'H' ? 'x' : 'z' });
      print();
      await view.pause(i % 4 === 3 ? 0.48 : 0.16);
    }
  }
}

/** The parcel: cream walls that fold down, a red band round them, and a lid with a little brick for a knot. */
function wrap(p: Palette) {
  const W = 1.5, H = 1.2, T = 0.08, BAND = 0.3, half = W / 2;
  const paper = toneMaterial('#F6EBD0', '#E6D6B2', '#CBB88E'), red = toneMaterial(p.brickTop, p.brickLeft, p.brickRight);
  const made: THREE.BufferGeometry[] = [], group = new THREE.Group(), lid = new THREE.Group(), walls: THREE.Group[] = [];
  const piece = (to: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
    const g = box(w, h, d), mesh = new THREE.Mesh(g, m);
    made.push(g);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    to.add(mesh);
  };
  for (let i = 0; i < 4; i++) {
    const side = new THREE.Group(), wall = new THREE.Group();
    side.rotation.y = (i * Math.PI) / 2;
    wall.position.z = half;
    piece(wall, W - (i % 2 ? T * 2 : 0), H, T, 0, H / 2, -T / 2, paper);
    piece(wall, BAND, H, 0.03, 0, H / 2, 0.015, red);
    side.add(wall);
    group.add(side);
    walls.push(wall);
  }
  const L = W + 0.14;
  piece(lid, L, 0.3, L, 0, 0.15, 0, paper);
  piece(lid, BAND, 0.33, L + 0.06, 0, 0.165, 0, red);
  piece(lid, L + 0.06, 0.33, BAND, 0, 0.165, 0, red);
  piece(lid, 0.4, 0.34, 0.8, 0, 0.5, 0, red);
  group.add(lid);
  return {
    group, half,
    /** From whole (0) to gone (1): the lid flies up, the walls fold down and away under what was in them. */
    burst(k: number) {
      lid.position.set(-0.8 * k, H + k * 6 - k * k * 2, 0.8 * k); // always ahead of the brick, and out of its way
      lid.rotation.set(k * 1.1, 0, -k * 0.8);
      lid.scale.setScalar(Math.max(0.001, 1 - k * k));
      for (const w of walls) {
        w.rotation.x = ease.outCubic(clamp01(k / 0.7)) * (Math.PI / 2);
        w.scale.set(1, Math.max(0.001, 1 - ease.inOutCubic(clamp01((k - 0.35) / 0.65))), 1);
      }
    },
    dispose() {
      for (const g of made) g.dispose();
      paper.dispose();
      red.dispose();
    },
  };
}

/** Opens one gift. Resolves once it is answered and the screen is the level's again: true to wear it now. */
export async function showGift(o: GiftMoment): Promise<boolean> {
  const m = new GiftBox(o);
  await play(m);
  return m.wear;
}
