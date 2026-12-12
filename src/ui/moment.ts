// What the badge's arrival (ceremony.ts) and a gift (gift.ts) share: a moment that has the whole screen. It is
// drawn over the level on the game's own canvas (`stage.overlay`), so the main loop drives it and its times
// are in seconds of that clock. Meanwhile the rest of the interface steps back, no key reaches the game, and
// a tap (or Enter, Escape, Back) hurries it along.
import * as THREE from 'three';
import { reducedMotion } from '../anim/motion';
import { PALETTES, type Palette, type ThemeName } from '../render/palette';
import type { Overlay, Stage } from '../render/scene';
import './ceremony.css';

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Something struck: starts still, gives, and settles. */
export const give = (t: number, hz: number, decay: number) => (t <= 0 ? 0 : Math.exp(-decay * t) * Math.sin(t * hz * Math.PI * 2));

/** How long it takes to go, and how much of the level shows through. */
export const LEAVE = 0.28;
const VEIL = 0.92;

export abstract class Moment implements Overlay {
  readonly scene = new THREE.Scene();
  abstract readonly camera: THREE.Camera;
  readonly veilColor: THREE.Color;
  veil = 0;
  protected readonly el = document.createElement('div');
  protected readonly palette: Palette;
  protected readonly calm = reducedMotion();
  /** Seconds in, and when it begins to leave. */
  protected t = 0;
  protected abstract over: number;
  private end: () => void = () => {};
  readonly finished = new Promise<void>((done) => { this.end = done; });
  /** Reduced motion fades by covering up, as what is under it is solid. */
  private readonly cover: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly onKey = (e: KeyboardEvent) => {
    // Nothing behind it may react while it plays.
    e.stopPropagation();
    if (this.key(e)) return;
    if (e.key !== 'Enter' && e.key !== 'Escape' && e.key !== ' ') return;
    e.preventDefault();
    if (!e.repeat) this.hurry();
  };

  constructor(private readonly root: HTMLElement, protected readonly stage: Stage, theme: ThemeName | undefined, html: string) {
    this.palette = PALETTES[theme ?? (document.documentElement.dataset.theme as ThemeName)] ?? PALETTES.mustard;
    this.veilColor = new THREE.Color(this.palette.bgTop);
    this.cover = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { uColor: { value: this.veilColor }, uAmount: { value: 0 } },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform vec3 uColor; uniform float uAmount; void main() { gl_FragColor = vec4(uColor, uAmount);\n#include <colorspace_fragment>\n}',
      transparent: true, depthTest: false, depthWrite: false,
    }));
    this.cover.frustumCulled = false;
    this.cover.renderOrder = 9;
    this.cover.visible = false;
    this.scene.add(this.cover);
    this.el.className = `cer${this.calm ? ' rm' : ''}`;
    this.el.innerHTML = html;
    this.el.addEventListener('pointerdown', () => this.tap());
  }

  /** The first call brings the end of it forward; the next one leaves. */
  abstract hurry(): void;
  protected tap() { this.hurry(); }
  /** For one with buttons of its own: true if the key was meant for those. */
  protected key(_e: KeyboardEvent): boolean { return false; }
  abstract resize(w: number, h: number): void;
  /** Everything as it is at `this.t`; `gone` runs from 0 to 1 as it leaves. */
  protected abstract pose(gone: number): void;
  protected abstract free(): void;

  /** When its shaders are compiled. */
  ready(): Promise<unknown> { return this.stage.renderer.compileAsync(this.scene, this.camera).catch(() => {}); }

  open() {
    this.root.append(this.el);
    this.root.dataset.ceremony = '';
    window.addEventListener('keydown', this.onKey, true);
    this.stage.overlay = this;
  }

  close() {
    window.removeEventListener('keydown', this.onKey, true);
    delete this.root.dataset.ceremony;
    this.el.remove();
    if (this.stage.overlay === this) this.stage.overlay = null;
    this.cover.geometry.dispose();
    this.cover.material.dispose();
    this.free();
  }

  update(dt: number) {
    this.t += dt;
    const gone = clamp01((this.t - this.over) / LEAVE);
    this.pose(gone);
    if (gone > 0) this.el.classList.add('out');
    if (gone >= 1) this.end();
  }

  /** The level fades behind it. With motion reduced: the level goes, the rest is uncovered where it will
   *  stay, and the same backwards. False while there is nothing to see yet. */
  protected curtain(gone: number): boolean {
    if (!this.calm) { this.veil = VEIL * clamp01(this.t / 0.22) * (1 - gone); return true; }
    const start = clamp01(this.t / 0.16), covered = Math.max(1 - clamp01((this.t - 0.16) / 0.22), clamp01(gone * 2));
    this.veil = gone < 0.5 ? start : 2 - gone * 2;
    const shown = start === 1 && gone < 0.5;
    this.cover.visible = shown && covered > 0;
    this.cover.material.uniforms.uAmount.value = covered;
    return shown;
  }
}

/** A plane with nothing on it but the shadow that falls there. */
export function shadowPlane(p: Palette) {
  // Night is dark already: its shadow has to be deeper to be seen at all.
  const m = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ color: new THREE.Color(p.shadow).multiplyScalar(0.45), opacity: p.look.goalHalo > 0 ? 0.5 : 0.26 }));
  m.receiveShadow = true;
  return m;
}

let playing: Moment | null = null;

/** Plays it, and resolves when the screen is the level's again. */
export async function play(m: Moment): Promise<void> {
  // Until it covers the screen, a tap would still reach whatever is underneath.
  const shield = document.createElement('div');
  shield.style.cssText = 'position:fixed;inset:0;z-index:9999';
  document.body.append(shield);
  try {
    // The first one of a session brings new shaders: have them ready before it starts, but never wait long.
    await Promise.race([m.ready(), new Promise((r) => setTimeout(r, 400))]);
    playing = m;
    m.open();
    shield.remove();
    await m.finished;
  } finally {
    shield.remove();
    playing = null;
    m.close();
  }
}

/** For the phone's Back button: hurries along whichever is playing. False when nothing is. */
export function hurryMoment(): boolean {
  playing?.hurry();
  return !!playing;
}
