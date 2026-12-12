// Small flat pictures of the badges, for the result card and the badge book. Each badge is drawn once, off
// screen with the game's own renderer, one a frame, and kept as a compressed picture: no second WebGL
// context, and nothing on a page that has to be drawn again while it scrolls. `free()` lets them all go.
//
// A badge that isn't earned yet gets a mask instead: its outline, to be filled with any colour in CSS.
import * as THREE from 'three';
import { type BadgeSpec, POSE, badgeFonts, badgeLight, createBadge } from './badge';
import { deedFor } from './badgeDeeds';
import { clayMaterial } from './badgeShade';

/** What a picture shows, in the badge's own units: how wide and high, and where its middle is. There is always
 *  room for the crown, so a badge doesn't move when it gets one. */
export interface Frame { w: number; h: number; x: number; y: number }
const FRAMES: Record<BadgeSpec['rank'] | 'rare', Frame> = {
  class: { w: 2.2, h: 2.86, x: 0, y: 0.08 }, house: { w: 2.2, h: 2.86, x: 0, y: 0.08 },
  captain: { w: 3.08, h: 4.1, x: -0.03, y: -0.53 }, crest: { w: 4.1, h: 5.4, x: -0.06, y: -0.68 },
  head: { w: 4.3, h: 4.3, x: -0.06, y: -0.06 },
  rosette: { w: 2.72, h: 3.36, x: -0.02, y: -0.32 }, rare: { w: 2.72, h: 4.12, x: -0.02, y: -0.7 },
};
export const frameOf = (s: BadgeSpec): Frame => FRAMES[s.rank === 'rosette' && deedFor(s.levelId).grade === 'rare' ? 'rare' : s.rank];

type Kind = 'picture' | 'place' | 'crown';
interface Job { key: string; spec: BadgeSpec; kind: Kind; px: number; done(url: string): void }

const NOTHING = { solved: false, par: false, flawless: false };
const ALL = { solved: true, par: true, flawless: true };
const enc = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const dec = Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export class BadgePictures {
  private readonly known = new Map<string, Promise<string>>();
  private readonly urls: string[] = [];
  private jobs: Job[] = [];
  private busy = false;
  /** Goes up when everything is let go, so that a picture still on its way isn't kept. */
  private gen = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** The badge as it stands, `px` device pixels high, as an object URL. '' if it couldn't be drawn. */
  picture(spec: BadgeSpec, px: number) { return this.ask(spec, 'picture', px, `${spec.levelId}/${+spec.earned.par}${+spec.earned.flawless}`); }

  /** The empty place of a badge like this one, as a mask. */
  place(spec: BadgeSpec, px: number) {
    const grade = spec.rank === 'rosette' ? deedFor(spec.levelId).grade : '';
    return this.ask({ ...spec, earned: NOTHING }, 'place', px, spec.rank + grade);
  }

  /** Where the crown will sit, as a mask over the badge's picture. */
  crown(spec: BadgeSpec, px: number) { return this.ask({ ...spec, earned: ALL }, 'crown', px, spec.rank); }

  /** Lets go of every picture. Asking again draws them again. */
  free() {
    this.gen++;
    for (const j of this.jobs) j.done('');
    this.jobs = [];
    for (const u of this.urls.splice(0)) URL.revokeObjectURL(u);
    this.known.clear();
  }

  private ask(spec: BadgeSpec, kind: Kind, px: number, name: string): Promise<string> {
    px = Math.round(px);
    const key = `${kind}/${name}/${px}`, old = this.known.get(key);
    if (old) return old;
    const url = new Promise<string>((done) => { this.jobs.push({ key, spec, kind, px, done }); });
    this.known.set(key, url);
    if (!this.busy) void this.work();
    return url;
  }

  private async work() {
    this.busy = true;
    let easel: Easel | null = null;
    try {
      await badgeFonts();
      for (let j = this.jobs.shift(); j; j = this.jobs.shift()) {
        await frame();
        const gen = this.gen;
        let url = '';
        try {
          easel ??= new Easel(this.renderer);
          const blob = await easel.draw(j.spec, j.kind, j.px);
          if (blob && gen === this.gen) this.urls.push(url = URL.createObjectURL(blob));
        } catch (e) {
          console.warn('badge picture', e);
        }
        j.done(url);
      }
    } finally {
      easel?.dispose();
      this.busy = false;
    }
  }
}

/** Everything that is only needed while pictures are being drawn. */
class Easel {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
  private readonly light = badgeLight(3.4);
  private readonly paper = document.createElement('canvas');
  private readonly cut = document.createElement('canvas');
  private target: THREE.WebGLRenderTarget | null = null;
  private bytes = new Uint8Array(0);
  /** A speck of each kind of clay, always in the picture: without it the shaders would be thrown away with
   *  each badge, and compiled again for the next. */
  private readonly specks = [clayMaterial(false), clayMaterial(true)];
  private readonly dot = new THREE.BufferGeometry();

  constructor(private readonly r: THREE.WebGLRenderer) {
    this.camera.position.z = 20;
    this.light.shadow.mapSize.set(1024, 1024);
    for (const name of ['position', 'normal', 'color']) this.dot.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(9), 3));
    for (const m of this.specks) {
      const speck = new THREE.Mesh(this.dot, m);
      speck.frustumCulled = false;
      speck.receiveShadow = true;
      this.scene.add(speck);
    }
    this.scene.add(this.light, this.light.target);
  }

  async draw(spec: BadgeSpec, kind: Kind, px: number): Promise<Blob | null> {
    const f = frameOf(spec), h = px, w = Math.round((px * f.w) / f.h), badge = createBadge(spec);
    if (kind === 'crown') {
      badge.object.traverse((o) => { if (o instanceof THREE.Mesh) o.visible = false; });
      if (badge.parts.crown) badge.parts.crown.visible = true;
    }
    badge.object.rotation.set(POSE.lean, POSE.turn, 0);
    this.scene.add(badge.object);
    Object.assign(this.camera, { left: f.x - f.w / 2, right: f.x + f.w / 2, top: f.y + f.h / 2, bottom: f.y - f.h / 2 });
    this.camera.updateProjectionMatrix();
    const t = this.sized(w, h), { r } = this, color = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha(), auto = r.autoClear;
    if (this.bytes.length < w * h * 4) this.bytes = new Uint8Array(w * h * 4);
    try {
      r.setRenderTarget(t);
      r.setClearColor(0, 0);
      r.autoClear = true;
      r.render(this.scene, this.camera);
    } finally {
      r.setRenderTarget(null);
      r.setClearColor(color, alpha);
      r.autoClear = auto;
      badge.dispose();
    }
    // The game goes on drawing while the pixels are on their way.
    await r.readRenderTargetPixelsAsync(t, 0, 0, w, h, this.bytes);
    return this.develop(w, h, kind);
  }

  private sized(w: number, h: number) {
    const t = this.target;
    if (!t || t.width < w || t.height < h) {
      const [tw, th] = [Math.max(w, t?.width ?? 0), Math.max(h, t?.height ?? 0)];
      t?.dispose();
      this.target = new THREE.WebGLRenderTarget(tw, th, { samples: 4, colorSpace: THREE.SRGBColorSpace, generateMipmaps: false });
    }
    this.target!.viewport.set(0, 0, w, h);
    this.target!.scissor.set(0, 0, w, h);
    return this.target!;
  }

  /** The pixels, right way up and no longer mixed with the nothing behind them, as a file. */
  private develop(w: number, h: number, kind: Kind): Promise<Blob | null> {
    const { paper, bytes } = this, cx = paper.getContext('2d', { willReadFrequently: true })!;
    paper.width = w;
    paper.height = h;
    const img = cx.createImageData(w, h), out = img.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0, from = (h - 1 - y) * w * 4, to = y * w * 4; x < w; x++, from += 4, to += 4) {
        const a = bytes[from + 3];
        if (!a) continue;
        out[to + 3] = a;
        for (let c = 0; c < 3; c++) out[to + c] = a === 255 ? bytes[from + c] : enc(Math.min(1, (dec[bytes[from + c]] * 255) / a));
      }
    }
    cx.putImageData(img, 0, 0);
    if (kind !== 'picture') this.outline(w, h);
    return new Promise((done) => (kind === 'picture' ? paper : this.cut).toBlob(done, 'image/png'));
  }

  /** Its shape only: a fine line all round, and a breath of colour inside. */
  private outline(w: number, h: number) {
    const { paper, cut } = this, cx = cut.getContext('2d')!, r = Math.max(1.5, Math.min(w, h) / 70);
    cut.width = w;
    cut.height = h;
    for (let i = 0; i < 16; i++) cx.drawImage(paper, Math.cos((i / 8) * Math.PI) * r, Math.sin((i / 8) * Math.PI) * r);
    cx.globalCompositeOperation = 'destination-out';
    cx.drawImage(paper, 0, 0);
    cx.globalCompositeOperation = 'source-over';
    cx.globalAlpha = 0.3;
    cx.drawImage(paper, 0, 0);
  }

  dispose() {
    this.target?.dispose();
    this.light.dispose();
    this.dot.dispose();
    for (const m of this.specks) m.dispose();
    this.paper.width = this.cut.width = 0;
  }
}
