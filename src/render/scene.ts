// Renderer and Seamline's true-isometric orthographic camera, fixed in view 0 (GAME_PLAN §4.1).
// Photo mode (§27) may orbit it and capture a filtered PNG; the game itself never leaves view 0.
import * as THREE from 'three';
import { cancelTweens, ease, reducedMotion, tween } from '../anim/motion';
import { camRight, depthUniforms, lookUniforms } from './materials';

/** Pitch of the game's isometric view, in degrees: the angle of (1, 1, 1) above the ground. */
export const GAME_PITCH = (Math.atan(Math.SQRT1_2) * 180) / Math.PI;

export type PhotoFilter = 'none' | 'warm' | 'dusk' | 'mono';

type FilterStep = ['sepia' | 'saturate' | 'brightness' | 'contrast' | 'hue-rotate', number];
/** One recipe per filter feeds both the live CSS preview and the export, so they can't drift apart. */
const FILTERS: Record<PhotoFilter, FilterStep[]> = {
  none: [],
  warm: [['sepia', 0.28], ['saturate', 1.2], ['brightness', 1.03]],
  dusk: [['hue-rotate', -16], ['saturate', 0.85], ['brightness', 0.84], ['contrast', 1.06]],
  mono: [['saturate', 0], ['contrast', 1.08], ['brightness', 1.03]],
};

/** The filter as a CSS `filter` value (also what a 2D context's `filter` takes). */
export const filterCss = (f: PhotoFilter) =>
  FILTERS[f].map(([fn, v]) => `${fn}(${v}${fn === 'hue-rotate' ? 'deg' : ''})`).join(' ') || 'none';

const VIGNETTE: readonly [number, string][] = [[0.5, 'rgba(38, 24, 6, 0)'], [1, 'rgba(38, 24, 6, 0.3)']];
/** The export's vignette as a CSS background: an ellipse that reaches the corners. */
export const VIGNETTE_CSS =
  `radial-gradient(ellipse farthest-corner at center, ${VIGNETTE.map(([at, c]) => `${c} ${at * 100}%`).join(', ')})`;

export const WORDMARK = 'Bricked';
/** Where the wordmark sits in a w × h CSS px view: top centre, clear of the photo controls. */
export function wordmarkLayout(w: number, h: number) {
  return { size: Math.max(18, Math.min(40, Math.min(w, h) * 0.06)), y: Math.max(38, h * 0.07), spacing: 0.2 };
}

export interface StageOptions {
  /** CSS-pixel size of the canvas. Defaults to the window (the main game is full screen). */
  size?: () => { w: number; h: number };
  /** Share of the screen height the level may use; the rest is left for the HUD. Default 0.76. */
  hudFraction?: number;
  /** Soft shadow map. Default true; small demo stages can turn it off. */
  shadows?: boolean;
}

const windowSize = () => ({ w: window.innerWidth, h: window.innerHeight });
const RAD = Math.PI / 180;
let uid = 0;

/**
 * Something drawn over the level on the same canvas (GAME_PLAN §33–§35): a medal, a gift, the street.
 * `veil` hides the level behind it, 0 (not at all) to 1 (gone, and then the level isn't drawn).
 */
export interface Overlay {
  readonly scene: THREE.Scene;
  readonly camera: THREE.Camera;
  veil: number;
  veilColor: THREE.Color;
  update(dt: number): void;
  /** Right before it is drawn: set any shared shader uniforms (depth range, light). The level puts its own back. */
  before?(): void;
  resize(w: number, h: number): void;
}

/** A flat colour over the whole canvas, between the level and an overlay. */
class Veil {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color() }, uAmount: { value: 0 } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; uniform float uAmount; void main() { gl_FragColor = vec4(uColor, uAmount);\n#include <colorspace_fragment>\n}',
    transparent: true, depthTest: false, depthWrite: false,
  });
  constructor() {
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }
  draw(r: THREE.WebGLRenderer, color: THREE.Color, amount: number) {
    (this.mat.uniforms.uColor.value as THREE.Color).copy(color);
    this.mat.uniforms.uAmount.value = amount;
    r.render(this.scene, this.camera);
  }
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  readonly light = new THREE.DirectionalLight(0xffffff, 1);
  private target = new THREE.Vector3();
  private halfExtent = { x: 5, y: 5 };
  private readonly size: () => { w: number; h: number };
  private readonly hudFraction: number;
  private readonly onResize = () => this.resize();
  private lastSize = '';
  private veil: Veil | null = null;
  private over: Overlay | null = null;
  get overlay() { return this.over; }
  set overlay(o: Overlay | null) {
    this.over = o;
    if (o) { const { w, h } = this.dims(); o.resize(w, h); }
  }
  /** This stage's share of the global shader uniforms, re-applied before each render so a demo
   *  stage and the main stage never see each other's depth range or light. */
  private depthNear = 5;
  private depthFar = -5;
  private lightDir = new THREE.Vector3(-2.5, 20, -4).normalize();
  private readonly viewDir = new THREE.Vector3(1, 1, 1).normalize();
  private readonly right = new THREE.Vector3(1, 0, -1).normalize();
  /** Photo mode's camera, or null for the game view (which then takes exactly its original path). */
  private orbit: { yaw: number; pitch: number; zoom: number } | null = null;
  private readonly orbitTag = `orbit-${++uid}`;
  /** What `fit` framed, kept so an orbited view can make sure nothing is cut off. */
  private framed: THREE.Vector3[] = [];
  private margin = 1.1;
  /** Pixels at the bottom of a portrait screen hidden by controls (the on-screen pad): the board
   *  stays above them. Call `resize` when the answer changes. */
  bottomInset: () => number = () => 0;

  constructor(canvas: HTMLCanvasElement, opts: StageOptions = {}) {
    this.size = opts.size ?? windowSize;
    this.hudFraction = opts.hudFraction ?? 0.76;
    const shadows = opts.shadows ?? true;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: import.meta.env.DEV });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Material clipping planes (the brick sinking into the goal shaft).
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = shadows;
    // PCF in three r186 is a 5-tap rotated Vogel disk on hardware-filtered samples: soft and cheap.
    // A 1024 map keeps it light on phones; the bilinear taps plus radius blur away the texels.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.light.castShadow = shadows;
    this.light.shadow.mapSize.set(1024, 1024);
    this.light.shadow.bias = -0.0006;
    this.light.shadow.normalBias = 0.03;
    this.light.shadow.radius = 4;
    this.scene.add(this.light, this.light.target);
    this.place();
    this.resize();
    window.addEventListener('resize', this.onResize);
  }

  private place() {
    const dir = this.viewDir.set(1, 1, 1);
    if (this.orbit) {
      const a = (45 + this.orbit.yaw) * RAD, p = this.orbit.pitch * RAD;
      dir.set(Math.cos(p) * Math.sin(a), Math.sin(p), Math.cos(p) * Math.cos(a));
    }
    dir.normalize();
    this.camera.position.copy(this.target).addScaledVector(dir, 100);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
    this.right.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    this.applyShared();
  }

  /** Centre and zoom on the level's points. */
  fit(points: THREE.Vector3[], margin = 1.1) {
    // A new level always starts in the game view, and is framed from it.
    cancelTweens(this.orbitTag);
    this.orbit = null;
    this.framed = points.map((p) => p.clone());
    this.margin = margin;
    const box = new THREE.Box3().setFromPoints(points);
    this.target.copy(box.getCenter(new THREE.Vector3()));
    this.place();
    const inv = this.camera.matrixWorldInverse;
    const sb = new THREE.Box3().setFromPoints(points.map((p) => p.clone().applyMatrix4(inv)));
    this.target.copy(sb.getCenter(new THREE.Vector3()).applyMatrix4(this.camera.matrixWorld));
    const size = sb.getSize(new THREE.Vector3());
    this.halfExtent = { x: (size.x / 2) * margin, y: (size.y / 2) * margin };
    this.place();
    this.resize();
    const r = box.getSize(new THREE.Vector3()).length() / 2 + 2;
    this.depthNear = r * 0.55;
    this.depthFar = -r * 0.85;
    const c = box.getCenter(new THREE.Vector3());
    const offset = new THREE.Vector3(-2.5, 20, -4);
    this.light.position.copy(c).add(offset);
    this.light.target.position.copy(c);
    this.lightDir.copy(offset).normalize();
    const cam = this.light.shadow.camera;
    cam.left = cam.bottom = -r;
    cam.right = cam.top = r;
    cam.near = 1;
    cam.far = 40;
    cam.updateProjectionMatrix();
    this.applyShared();
  }

  /** Writes this stage's camera, depth and light values into the shared shader uniforms. */
  private applyShared() {
    camRight.value.copy(this.right);
    depthUniforms.uViewDir.value.copy(this.viewDir);
    depthUniforms.uTarget.value.copy(this.target);
    // Seen from higher up, a flat board spans less depth: keep the haze on the same part of it.
    const k = this.orbit ? Math.cos(this.orbit.pitch * RAD) / Math.cos(GAME_PITCH * RAD) : 1;
    depthUniforms.uDepthNear.value = this.depthNear * k;
    depthUniforms.uDepthFar.value = this.depthFar * k;
    lookUniforms.uLightDir.value.copy(this.lightDir);
  }

  private dims() {
    const s = this.size();
    return { w: Math.max(1, s.w), h: Math.max(1, s.h) };
  }

  resize() {
    const { w, h } = this.dims();
    if (this.lastSize !== `${w}x${h}`) { this.lastSize = `${w}x${h}`; this.renderer.setSize(w, h, false); }
    const aspect = w / h;
    // Leave room for the HUD: the scene uses the middle `hudFraction` of a portrait screen.
    // The HUD only takes vertical room; the width just needs a small side margin.
    const e = this.orbit ? this.orbitExtent() : this.halfExtent;
    const edge = (1 - this.hudFraction) / 2;
    const covered = aspect < 1 ? Math.min(Math.max(edge, this.bottomInset() / h), 0.6) : edge;
    let hy = Math.max(e.y / (1 - edge - covered), e.x / aspect / 0.94);
    hy = Math.max(hy, 2.5);
    // Lift the board just clear of what covers the bottom, and no further.
    const lift = Math.max(0, e.y - hy * (1 - 2 * covered));
    if (this.orbit) hy /= this.orbit.zoom;
    this.camera.top = hy - lift;
    this.camera.bottom = -hy - lift;
    this.camera.left = -hy * aspect;
    this.camera.right = hy * aspect;
    this.camera.updateProjectionMatrix();
    this.over?.resize(w, h);
  }

  /** Half size the orbited view needs. Never less than the game view's, so turning a board keeps its
   *  scale and only a long one eases back to stay in frame. */
  private orbitExtent() {
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const q = new THREE.Vector3();
    let { x, y } = this.halfExtent;
    for (const p of this.framed) {
      q.subVectors(p, this.target);
      x = Math.max(x, Math.abs(q.dot(this.right)) * this.margin);
      y = Math.max(y, Math.abs(q.dot(up)) * this.margin);
    }
    return { x, y };
  }

  /** Photo mode's camera. Positive yaw moves it to the right; (0, GAME_PITCH, 1) is the game view. */
  setOrbit(yawDeg: number, pitchDeg: number, zoom: number) {
    cancelTweens(this.orbitTag);
    this.turn(yawDeg, pitchDeg, zoom);
  }

  /** Back to the game view. */
  resetOrbit(animate: boolean) {
    cancelTweens(this.orbitTag);
    const o = this.orbit;
    if (!o) return;
    const { yaw, pitch, zoom } = o;
    if (!animate || reducedMotion()) { this.turn(0, GAME_PITCH, 1); return; }
    tween(1, 0, 0.6, (k) => this.turn(yaw * k, GAME_PITCH + (pitch - GAME_PITCH) * k, 1 + (zoom - 1) * k), {
      ease: ease.inOutCubic, tag: this.orbitTag,
    });
  }

  private turn(yaw: number, pitch: number, zoom: number) {
    const home = Math.abs(yaw) < 1e-4 && Math.abs(pitch - GAME_PITCH) < 1e-4 && Math.abs(zoom - 1) < 1e-5;
    // The limits only guard the maths (straight down has no "up"); photo mode has its own, tighter ones.
    this.orbit = home ? null : {
      yaw: THREE.MathUtils.clamp(yaw, -90, 90),
      pitch: THREE.MathUtils.clamp(pitch, 10, 80),
      zoom: THREE.MathUtils.clamp(zoom, 0.25, 6),
    };
    this.place();
    this.resize();
  }

  /**
   * The current view as a PNG, `scale` times the on-screen resolution (less if the device couldn't
   * hold it), with the photo filter, a soft vignette and optionally the wordmark.
   */
  async capture(scale: number, opts: { filter?: PhotoFilter; watermark?: boolean } = {}): Promise<Blob> {
    // Canvas text silently falls back if the font isn't loaded yet.
    if (opts.watermark) { try { await document.fonts.load('300 40px Outfit', WORDMARK); } catch { /* system font */ } }
    const cv = this.snapshot(scale, opts.filter ?? 'none');
    const cx = cv.getContext('2d')!;
    drawVignette(cx, cv.width, cv.height);
    if (opts.watermark) drawWordmark(cx, cv.width / this.dims().w, this.dims());
    const blob = await new Promise<Blob | null>((done) => cv.toBlob(done, 'image/png'));
    cv.width = cv.height = 0; // free the pixels now, not at the next GC
    if (!blob) throw new Error('The picture could not be encoded');
    return blob;
  }

  /** Renders once at photo size and copies it to a 2D canvas. All in one task: WebGL pixels are only
   *  readable until the browser composites, and this way the resize is never seen on screen. */
  private snapshot(scale: number, filter: PhotoFilter) {
    const { w, h } = this.dims();
    const r = this.renderer;
    const before = r.getPixelRatio();
    const maxSide = Math.min(4096, r.capabilities.maxTextureSize);
    const ratio = Math.min(before * Math.max(scale, 0.1), Math.sqrt(photoPixels() / (w * h)), maxSide / Math.max(w, h));
    const cv = document.createElement('canvas');
    const dots = this.pixelSizedDots();
    try {
      r.setPixelRatio(ratio);
      for (const u of dots) u.value *= ratio / before;
      this.render();
      if (r.getContext().isContextLost()) throw new Error('Not enough graphics memory for the picture');
      const src = r.domElement;
      cv.width = src.width;
      cv.height = src.height;
      const native = 'filter' in CanvasRenderingContext2D.prototype;
      const cx = cv.getContext('2d', { alpha: false, willReadFrequently: !native && filter !== 'none' });
      if (!cx) throw new Error('No 2D canvas for the picture');
      if (native) cx.filter = filterCss(filter);
      cx.drawImage(src, 0, 0);
      if (native) cx.filter = 'none';
      else if (filter !== 'none') filterPixels(cx, cv.width, cv.height, FILTERS[filter]);
    } finally {
      for (const u of dots) u.value /= ratio / before;
      r.setPixelRatio(before);
      this.render();
    }
    return cv;
  }

  /** Dust motes are sized in device pixels, so a bigger picture has to scale them up itself. */
  private pixelSizedDots() {
    const found = new Set<{ value: number }>();
    this.scene.traverse((o) => {
      const m = (o as THREE.Points).isPoints ? (o as THREE.Points).material : null;
      const u = m instanceof THREE.ShaderMaterial ? m.uniforms.uSize : undefined;
      if (u && typeof u.value === 'number') found.add(u as { value: number });
    });
    return [...found];
  }

  /** Screen-space (CSS px, y down) vector for a world direction. */
  screenVector(world: THREE.Vector3) {
    const { w, h } = this.dims();
    const a = new THREE.Vector3().project(this.camera);
    const b = world.clone().project(this.camera);
    return new THREE.Vector2(((b.x - a.x) * w) / 2, (-(b.y - a.y) * h) / 2);
  }

  /** Absolute CSS px (y down) of a world point within the canvas. */
  screenPoint(world: THREE.Vector3) {
    const { w, h } = this.dims();
    const v = world.clone().project(this.camera);
    return new THREE.Vector2(((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h);
  }

  render() {
    this.applyShared();
    lookUniforms.uTime.value = performance.now() / 1000;
    const o = this.over;
    if (!o || o.veil < 1) this.renderer.render(this.scene, this.camera);
    if (!o) return;
    this.renderer.autoClear = false;
    if (o.veil > 0) (this.veil ??= new Veil()).draw(this.renderer, o.veilColor, Math.min(1, o.veil));
    o.before?.();
    this.renderer.clearDepth();
    this.renderer.render(o.scene, o.camera);
    this.renderer.autoClear = true;
  }

  /** Removes the resize listener and frees the WebGL context (demo stages come and go). */
  dispose() {
    cancelTweens(this.orbitTag);
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    // Browsers cap live contexts; release this one now rather than waiting for GC.
    this.renderer.forceContextLoss();
  }
}

// ------------------------------------------------------------------ photo export

/** Pixel budget for a capture: the GL buffer (4x MSAA), its 2D copy and the encoder all hold it at once. */
function photoPixels() {
  const gb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
  return (gb <= 2 ? 3 : gb <= 4 ? 5 : 8) * 1e6;
}

function drawVignette(cx: CanvasRenderingContext2D, w: number, h: number) {
  const g = cx.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const [at, c] of VIGNETTE) g.addColorStop(at, c);
  cx.save();
  cx.translate(w / 2, h / 2);
  // A unit circle stretched into the ellipse through the corners, like CSS farthest-corner.
  cx.scale(w * Math.SQRT1_2, h * Math.SQRT1_2);
  cx.fillStyle = g;
  cx.fillRect(-1, -1, 2, 2);
  cx.restore();
}

function drawWordmark(cx: CanvasRenderingContext2D, k: number, view: { w: number; h: number }) {
  const { size, y, spacing } = wordmarkLayout(view.w, view.h);
  cx.save();
  cx.scale(k, k);
  cx.font = `300 ${size}px Outfit, system-ui, sans-serif`;
  cx.textBaseline = 'middle';
  cx.globalAlpha = 0.85;
  cx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#6b5c0c';
  // Spaced by hand: canvas letterSpacing is missing in some browsers.
  const widths = [...WORDMARK].map((c) => cx.measureText(c).width);
  const gap = size * spacing;
  let x = (view.w - widths.reduce((a, b) => a + b, 0) - gap * (widths.length - 1)) / 2;
  [...WORDMARK].forEach((c, i) => { cx.fillText(c, x, y); x += widths[i] + gap; });
  cx.restore();
}

/** A filter step as a 3 × 4 colour matrix (last column: offset in 0..255), from the CSS filter spec. */
function stepMatrix([fn, v]: FilterStep): number[][] {
  const mix = (a: number, to: number[][]) =>
    to.map((row, i) => [...row.map((x, j) => x * (1 - a) + (i === j ? a : 0)), 0]);
  if (fn === 'saturate') return mix(v, [0, 1, 2].map(() => [0.213, 0.715, 0.072]));
  if (fn === 'sepia') return mix(1 - v, [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]]);
  if (fn === 'hue-rotate') {
    const c = Math.cos(v * RAD), s = Math.sin(v * RAD);
    return [
      [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0],
      [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0],
      [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0],
    ];
  }
  const offset = fn === 'contrast' ? (0.5 - 0.5 * v) * 255 : 0;
  return [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? v : 0)).concat(offset));
}

/** For browsers without a canvas `filter` (Safari): the same recipe, applied to the pixels. */
function filterPixels(cx: CanvasRenderingContext2D, w: number, h: number, steps: FilterStep[]) {
  const m = steps.map(stepMatrix).reduce((a, b) =>
    b.map((row) => [0, 1, 2, 3].map((j) => row[0] * a[0][j] + row[1] * a[1][j] + row[2] * a[2][j] + (j === 3 ? row[3] : 0))));
  const [[a, b, c, d], [e, f, g, i], [j, k, l, n]] = m;
  const STRIP = 256; // rows at a time, so the copy stays small
  for (let y = 0; y < h; y += STRIP) {
    const img = cx.getImageData(0, y, w, Math.min(STRIP, h - y));
    const p = img.data;
    for (let q = 0; q < p.length; q += 4) {
      const R = p[q], G = p[q + 1], B = p[q + 2];
      p[q] = a * R + b * G + c * B + d;
      p[q + 1] = e * R + f * G + g * B + i;
      p[q + 2] = j * R + k * G + l * B + n;
    }
    cx.putImageData(img, 0, y);
  }
}
