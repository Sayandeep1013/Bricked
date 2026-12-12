// The moment a level earns something new (GAME_PLAN §33), in three beats: its badge drops in front of the
// player and lands with some weight, its name is pressed into it (in gold if it was done at par, and then
// the line along its edge runs gold too), and a flawless one gets its crown. A badge that was already there
// only gets what is new.
//
// Where everything is depends only on the time, so hurrying it along is nothing but a later time.
import * as THREE from 'three';
import { ease } from '../anim/motion';
import { haptic } from '../app/platform';
import { sound } from '../audio/sound';
import { type BadgeSpec, LINE_PIECE, POSE, type PartName, type Rank, badgeFonts, badgeLight, createBadge } from '../render/badge';
import type { Stage } from '../render/scene';
import { Moment, clamp01, give, hurryMoment, play, shadowPlane } from './moment';

export interface Earned { solved: boolean; par: boolean; flawless: boolean }
export interface MedalsMoment {
  /** Where the words go: the game's #ui. */
  root: HTMLElement;
  stage: Stage;
  /** Which badge; what is on it comes from `had` and `now`. */
  badge: Omit<BadgeSpec, 'earned'>;
  had: Earned;
  now: Earned;
}

/** `type` is cream lettering, `gold` the same at par. */
type Beat = 'land' | 'type' | 'gold' | 'crown';
const WORD: Partial<Record<Beat, string>> = { land: 'Solved', gold: 'At par', crown: 'Flawless' };

/** One beat alone takes about 1.8 s, all three 3 s. */
const FALL = 0.48, PRESS = 0.3, SIT = 0.36, RUN = 0.5, FIRST = 0.6, GAP = 0.62, HOLD = 0.86;
const { lean: LEAN, turn: TURN } = POSE;
/** A piece `z` in front of the badge, on the line towards the player and not along the badge's own turn. */
const before = (o: THREE.Object3D, y: number, z: number) => o.position.set(-TURN * z, y + LEAN * z, z);
const FOV = 24;

/** Pixels to one of the badge's units, as a share of the screen: what matters more is larger here too.
 *  `up` is how far the rank's tails push its middle down, `foot` where it ends. */
const FIT: Record<Rank, { size: number; up: number; foot: number }> = {
  class: { size: 0.25, up: 0.05, foot: 1.3 }, house: { size: 0.3, up: 0.05, foot: 1.3 },
  captain: { size: 0.265, up: 0.5, foot: 2.45 }, crest: { size: 0.212, up: 0.62, foot: 3.2 },
  head: { size: 0.212, up: 0, foot: 2.05 }, rosette: { size: 0.27, up: 0.3, foot: 1.75 },
};

class BadgeMoment extends Moment {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 80);
  private readonly badge;
  private readonly light = badgeLight(3.4);
  /** The wall the badge lands on. */
  private readonly wall = shadowPlane(this.palette);
  private readonly shade = this.wall.material.opacity;
  private readonly word: HTMLElement;
  private readonly beats: { beat: Beat; at: number; done: boolean }[];
  private home = 0;
  private unit = 1;
  protected over: number;

  constructor(private readonly o: MedalsMoment) {
    super(o.root, o.stage, undefined, '<p class="cer-word" aria-hidden="true"></p><p class="sr" role="status"></p>');
    const { had, now, badge } = o, fresh = !had.solved && now.solved, gold = now.par && !had.par;
    const order: Beat[] = [];
    if (fresh) order.push('land');
    if (gold) order.push('gold');
    else if (fresh && badge.rank !== 'head') order.push('type'); // the Head Brick has no name on him
    if (now.flawless && !had.flawless) order.push('crown');
    this.beats = order.map((beat, i) => ({ beat, at: FIRST + (fresh ? 0 : 0.16) + i * GAP, done: false }));
    this.over = this.beats[this.beats.length - 1].at + HOLD;
    this.badge = createBadge({ ...o.badge, earned: o.had }, true);
    // Ribbons have no back, which nobody sees, but here they throw a shadow on a wall.
    this.badge.object.traverse((o) => { if (o instanceof THREE.Mesh && o.castShadow) (o.material as THREE.Material).shadowSide = THREE.DoubleSide; });
    this.scene.add(this.badge.object, this.light, this.light.target, this.wall);
    this.word = this.el.querySelector('.cer-word')!;
    this.pose(0);
  }

  open() {
    super.open();
    // How it ends, so a screen reader hears it once and whole.
    const word = this.beats.map((b) => WORD[b.beat]).filter(Boolean).pop();
    this.el.querySelector('.sr')!.textContent = `${this.o.badge.levelName || 'New'} badge: ${word?.toLowerCase()}.`;
  }

  protected free() {
    this.badge.dispose();
    this.light.dispose();
    this.wall.geometry.dispose();
    this.wall.material.dispose();
  }

  hurry() {
    const last = this.beats[this.beats.length - 1];
    if (this.t >= last.at) { this.over = Math.min(this.over, this.t); return; }
    for (const b of this.beats) if (b !== last) b.done = true;
    this.t = last.at;
    this.over = last.at + 0.5;
  }

  resize(w: number, h: number) {
    const fit = FIT[this.o.badge.rank];
    // 100 CSS px to a world unit on the wall.
    this.camera.aspect = w / h;
    this.camera.position.z = h / 200 / Math.tan((FOV / 2) * (Math.PI / 180));
    this.camera.updateProjectionMatrix();
    this.unit = (Math.min(w, h * 0.62) * fit.size) / 100;
    this.home = fit.up * this.unit + 0.28;
    this.wall.position.z = -0.72 * this.unit;
    this.badge.object.scale.setScalar(this.unit);
    this.light.position.set(-2.3, 3.6, 4.2).multiplyScalar(this.unit).add(this.light.target.position.set(0, this.home, 0));
    const c = this.light.shadow.camera, r = 3.4 * this.unit;
    Object.assign(c, { left: -r, right: r, top: r, bottom: -r, far: 16 * this.unit });
    c.updateProjectionMatrix();
    this.word.style.top = `${Math.round(h / 2 - (this.home - fit.foot * this.unit) * 100 + 64)}px`;
    this.pose(0);
  }

  update(dt: number) {
    for (const b of this.beats) {
      if (b.done || this.t + dt < b.at) continue;
      b.done = true;
      if (b.beat === 'type') sound.thock(0.55, 175);
      else sound.medal(b.beat === 'land' ? 0 : b.beat === 'gold' ? 1 : 2);
      haptic(b.beat === 'land' ? 'heavy' : b.beat === 'type' ? 'light' : 'medium');
      const word = WORD[b.beat];
      if (!word) continue;
      this.word.textContent = word;
      this.word.classList.remove('on');
      void this.word.offsetWidth; // restart its little entrance
      this.word.classList.add('on');
    }
    super.update(dt);
  }

  protected pose(gone: number) {
    const { object, parts } = this.badge, { t, calm, home } = this;
    const at = (b: Beat) => this.beats.find((x) => x.beat === b)?.at;

    // Each piece comes straight down on its place from a little way up, out of nothing.
    const put = (part: PartName, has: boolean, when: number | undefined, s: number, y: number, z: number) => {
      const mesh = parts[part];
      if (!mesh) return 0;
      const p = has ? 1 : when === undefined ? 0 : calm ? clamp01((t - when) / 0.2) : clamp01((t - when + s) / s);
      const far = calm ? 0 : 1 - p * p, show = calm ? p : clamp01(p / 0.4), m = mesh.material;
      mesh.visible = p > 0;
      before(mesh, y * far, z * far);
      // From any higher, the shadow of small letters would fall in shreds beside the badge.
      mesh.castShadow = part === 'crown' ? show > 0.7 : z * far < 0.16;
      m.uniforms.uShow.value = show;
      if (m.transparent !== show < 1) { m.transparent = show < 1; m.needsUpdate = true; }
      return p;
    };
    const { had } = this.o, gold = at('gold');
    const golden = put('goldName', had.par, gold, PRESS, 0, 0.45);
    // The cream name stays until the gold one has covered it. A badge that is new has none yet.
    put('name', had.solved && golden < 1, at('type'), PRESS, 0, 0.45);
    put('crown', had.flawless, at('crown'), SIT, 0.5, 0.55);
    if (parts.goldLine && parts.line) {
      const run = had.par ? 1 : gold === undefined ? 0 : calm ? Number(t >= gold) : ease.inOutCubic(clamp01((t - gold) / RUN));
      const whole = parts.goldLine.geometry.getAttribute('position').count / LINE_PIECE;
      parts.goldLine.visible = run > 0;
      parts.goldLine.geometry.setDrawRange(0, Math.round(whole * run) * LINE_PIECE);
      parts.goldLine.position.z = 0.003;
      parts.line.visible = run < 1;
    }

    object.visible = this.wall.visible = this.curtain(gone);
    if (calm) {
      object.position.set(0, home, 0);
      object.rotation.set(LEAN, TURN, 0);
      return;
    }
    this.wall.material.opacity = this.shade * (1 - gone);
    let y = home, z = 0, rx = LEAN, ry = TURN + 0.07 * Math.sin(t * 1.3), rz = 0;
    if (this.o.had.solved) {
      // It was here already: it only comes back up, without a sound.
      y -= (1 - ease.outCubic(clamp01(t / 0.4))) * 9;
    } else {
      const p = clamp01((t - this.beats[0].at + FALL) / FALL), far = 1 - p * p;
      object.visible = p > 0;
      y += far * 5.4;
      z = far * 7.5;
      rx -= (1 - p) * 0.9;
      rz = (1 - p) * 0.3;
    }
    // Everything that lands is felt: the badge itself most of all.
    for (const { beat, at: hit } of this.beats) {
      const d = t - hit, hard = beat === 'land' ? 1 : beat === 'crown' ? 0.45 : 0.55;
      z -= give(d, 2.6, 8) * 0.9 * hard;
      y -= give(d, 3.1, 9) * 0.16 * hard;
      rx += give(d, 2.3, 5.5) * 0.2 * hard;
      rz += give(d, 2.9, 6) * 0.04 * (beat === 'land' ? 1 : 0.2); // pressed in the middle, it doesn't tip
    }
    y -= gone * gone * 9;
    object.position.set(0, y, Math.max(z, -0.3 * this.unit));
    object.rotation.set(rx, ry, rz);
  }
}

/** Plays it, and resolves when the screen is the level's again. Nothing new: resolves at once. */
export async function showMedals(o: MedalsMoment): Promise<void> {
  if (!(['solved', 'par', 'flawless'] as const).some((s) => o.now[s] && !o.had[s])) return;
  await badgeFonts();
  await play(new BadgeMoment(o));
}

/** For the phone's Back button: hurries it along. False when nothing is playing. */
export const hurryMedals = hurryMoment;
