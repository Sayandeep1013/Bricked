// Small, quiet effects: landing dust, plate rings, goal sparkles, split trails, frost and footprints.
// One pooled THREE.Points (custom shader, per-particle colour, alpha, size and blend) plus a few ring
// and footprint meshes. Everything is simulated on the CPU in update(dt) with no per-frame allocation.
import * as THREE from 'three';
import type { Cell } from '../core/grid';
import { damp, reducedMotion } from '../anim/motion';
import type { Palette } from './palette';

const MAX = 256;
const RINGS = 6;
const TAU = Math.PI * 2;
const NO_FLOOR = -1e9;
/** World size of a ring plane; the ring itself tops out a little past the tile edge. */
const RING_SIZE = 1.4;

export interface DustShape {
  /** Lying landings puff wider. Defaults to `strength >= 0.75`. */
  lying?: boolean;
  /** The lying brick's long axis, so the puff hugs its 2×1 footprint. */
  axis?: 'x' | 'z';
}

export interface TrailOptions {
  /** Arc apex above the straight line, world units (matches the brick's split hop). */
  height?: number;
  /** Seconds the travelling piece takes, so motes appear just behind it. */
  duration?: number;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a: number, b: number, x: number) => {
  if (b <= a) return x >= b ? 1 : 0;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Inverse of ease.inOutCubic: when a piece moving on that curve reaches fraction s of its path. */
const invInOutCubic = (s: number) => (s < 0.5 ? Math.cbrt(s / 4) : 1 - Math.cbrt(2 * (1 - s)) / 2);

/** A footprint is gone once this many newer ones have been left. */
const PRINT_LIFE = 6;
/** Strength of the newest footprint: something you notice, never something you read. */
const PRINT_A = 0.2;
/** Half the width of a footprint (a tile is 0.96 wide), and the border its soft edge needs. */
const PRINT_HALF = 0.33;
const PRINT_PAD = 0.08;

interface Print {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial; cells: Cell[];
  /** How many footprints are newer; -1 = free. */
  rank: number;
  /** Shown strength, and where it is heading. */
  a: number; goal: number;
}

interface Ring { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; age: number; life: number }

export class Fx {
  readonly group = new THREE.Group();

  private readonly points: THREE.Points;
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private readonly viewport = new THREE.Vector2();

  // GPU attributes.
  private readonly pos = new Float32Array(MAX * 3);
  private readonly col = new Float32Array(MAX * 3);
  private readonly alpha = new Float32Array(MAX);
  private readonly size = new Float32Array(MAX);
  /** x: opaqueness (1 = normal blend, 0 = additive), y: softness (0 = round disc, 1 = glow), z: depth lift. */
  private readonly shape = new Float32Array(MAX * 3);
  private readonly aPos: THREE.BufferAttribute;
  private readonly aCol: THREE.BufferAttribute;
  private readonly aAlpha: THREE.BufferAttribute;
  private readonly aSize: THREE.BufferAttribute;
  private readonly aShape: THREE.BufferAttribute;

  // CPU-only simulation state.
  private readonly vel = new Float32Array(MAX * 3);
  private readonly ay = new Float32Array(MAX);
  private readonly drag = new Float32Array(MAX);
  /** Negative while the particle waits out its spawn delay. */
  private readonly age = new Float32Array(MAX);
  /** 0 = free slot. */
  private readonly life = new Float32Array(MAX);
  private readonly a0 = new Float32Array(MAX);
  private readonly s0 = new Float32Array(MAX);
  private readonly grow = new Float32Array(MAX);
  private readonly fin = new Float32Array(MAX);
  private readonly fout = new Float32Array(MAX);
  private readonly floor = new Float32Array(MAX);
  private readonly sway = new Float32Array(MAX);
  private readonly phase = new Float32Array(MAX);

  private cursor = 0;
  private alive = 0;
  private styleDirty = false;

  private readonly ringGeo: THREE.PlaneGeometry;
  private readonly rings: Ring[] = [];

  /** One more than can be seen at once, so the oldest can finish fading. */
  private readonly prints: Print[] = [];

  private readonly cDust: THREE.Color;
  private readonly cFrost: THREE.Color;
  private readonly cSparkle: THREE.Color;
  private readonly cGlow: THREE.Color;
  private readonly glowHex: string;

  constructor(p: Palette) {
    this.cDust = new THREE.Color(p.dust);
    this.cSparkle = new THREE.Color(p.sparkle);
    this.cGlow = new THREE.Color(p.glow);
    this.cFrost = new THREE.Color(p.iceGlint);
    this.glowHex = p.glow;

    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aShape = new THREE.BufferAttribute(this.shape, 3).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.aPos);
    this.geo.setAttribute('aColor', this.aCol);
    this.geo.setAttribute('aAlpha', this.aAlpha);
    this.geo.setAttribute('aSize', this.aSize);
    this.geo.setAttribute('aShape', this.aShape);

    // Premultiplied output with per-particle alpha-channel weight: one draw call can mix normal
    // (dust) and additive (sparkle, glow) blending.
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uViewportH: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aAlpha;
        attribute float aSize;
        attribute vec3 aShape;
        uniform float uViewportH;
        varying vec3 vCol;
        varying float vA;
        varying vec2 vShape;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // Orthographic: moving along view z changes depth only, so a mote just above a tile
          // top isn't half-buried in it (its sprite has a single depth).
          mv.z += aShape.z;
          gl_Position = projectionMatrix * mv;
          // World-sized sprites: projectionMatrix[1][1] is 2 / (top - bottom) for an ortho camera.
          gl_PointSize = aSize * projectionMatrix[1][1] * 0.5 * uViewportH;
          if (aSize <= 0.0 || aAlpha <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vCol = aColor;
          vA = aAlpha;
          vShape = aShape.xy;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        varying float vA;
        varying vec2 vShape;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float disc = 1.0 - smoothstep(0.45, 1.0, d);
          float glow = exp(-d * d * 3.5) * (1.0 - smoothstep(0.75, 1.0, d));
          float a = vA * mix(disc, glow, vShape.y);
          if (a < 0.003) discard;
          gl_FragColor = vec4(vCol, 1.0);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * vShape.x);
        }`,
    });

    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    this.points.visible = false;
    this.points.onBeforeRender = (renderer) => {
      this.mat.uniforms.uViewportH.value = renderer.getDrawingBufferSize(this.viewport).y;
    };
    this.group.add(this.points);

    this.ringGeo = new THREE.PlaneGeometry(1, 1);
    this.ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
      uniforms: {
        uColor: { value: new THREE.Color(p.glow) },
        uT: { value: 0 },
        uAlpha: { value: 0.6 },
        uMax: { value: 0.9 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uT, uAlpha, uMax;
        varying vec2 vUv;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          float e = 1.0 - pow(1.0 - uT, 3.0);
          float R = mix(0.16, uMax, e);
          float w = mix(0.15, 0.045, e);
          float band = 1.0 - smoothstep(0.0, w, abs(r - R));
          // A faint wash inside the ring, gone by mid-life.
          float fill = (1.0 - smoothstep(R - 0.06, R, r)) * 0.22 * max(0.0, 1.0 - 2.0 * uT);
          float a = (band + fill) * uAlpha * pow(1.0 - uT, 1.6) * smoothstep(0.0, 0.06, uT + 0.01);
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
    });
    for (let i = 0; i < RINGS; i++) {
      const mat = i === 0 ? ringMat : ringMat.clone();
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.renderOrder = 10;
      mesh.visible = false;
      mesh.scale.setScalar(RING_SIZE);
      this.group.add(mesh);
      this.rings.push({ mesh, mat, age: 0, life: 0 });
    }

    // Footprints darken light tiles; on the night theme's dark ones they catch the lamp instead.
    const tile = new THREE.Color(p.top);
    const dark = 0.2126 * tile.r + 0.7152 * tile.g + 0.0722 * tile.b < 0.25;
    const printMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      uniforms: {
        uColor: { value: new THREE.Color(dark ? p.glow : p.shadow) },
        uAlpha: { value: 0 },
        uBox: { value: new THREE.Vector2(PRINT_HALF, PRINT_HALF) },
      },
      vertexShader: /* glsl */ `
        uniform vec2 uBox;
        varying vec2 vP;
        void main() {
          vP = (uv - 0.5) * 2.0 * (uBox + ${PRINT_PAD.toFixed(3)});
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform vec2 uBox;
        uniform float uAlpha;
        varying vec2 vP;
        void main() {
          vec2 q = abs(vP) - uBox + 0.1;
          float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.1;
          // Pressed harder at the rim, like a heavy box on soft ground.
          float fill = 1.0 - smoothstep(-0.05, 0.05, d);
          float rim = 1.0 - smoothstep(0.0, 0.09, abs(d + 0.04));
          float a = uAlpha * (0.62 * fill + 0.38 * rim);
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
    });
    for (let i = 0; i <= PRINT_LIFE + 1; i++) {
      const mat = i === 0 ? printMat : printMat.clone();
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.renderOrder = 1;
      mesh.visible = false;
      this.group.add(mesh);
      this.prints.push({ mesh, mat, cells: [], rank: -1, a: 0, goal: 0 });
    }
  }

  /**
   * A low puff along the tile top when a piece lands. `at` is the piece's centre (only x/z are used);
   * `dir` (the move direction) makes the puff lean that way.
   */
  dust(at: THREE.Vector3, strength = 0.6, dir?: THREE.Vector3, shape?: DustShape) {
    const s = clamp01(strength);
    const rm = reducedMotion();
    const lying = shape?.lying ?? s >= 0.75;
    const n = rm ? 5 : Math.round(lying ? 11 + 3 * s : 8 + 3 * s);
    // Half extents of the footprint the dust escapes from.
    let hx = 0.45, hz = 0.45;
    if (lying) {
      if (shape?.axis === 'x') { hx = 0.95; hz = 0.48; }
      else if (shape?.axis === 'z') { hx = 0.48; hz = 0.95; }
      else hx = hz = 0.68;
    }
    let bx = 0, bz = 0;
    if (dir) {
      const l = Math.hypot(dir.x, dir.z);
      if (l > 1e-6) { bx = dir.x / l; bz = dir.z / l; }
    }
    const speed = (lying ? 1.2 : 0.85) * (0.55 + 0.6 * s) * (rm ? 0.6 : 1);
    const phase0 = Math.random() * TAU;
    for (let k = 0; k < n; k++) {
      const th = phase0 + ((k + Math.random() * 0.7) / n) * TAU;
      const cx = Math.cos(th), cz = Math.sin(th);
      // A point on the footprint's edge: a ring when standing, a rectangle outline when lying.
      const m = hx === hz ? 1 / hx : Math.max(Math.abs(cx) / hx, Math.abs(cz) / hz);
      const ex = cx / m, ez = cz / m;
      const lean = 1 + 0.6 * (cx * bx + cz * bz);
      const sp = speed * Math.max(0.3, lean) * (0.75 + 0.5 * Math.random());
      const i = this.alloc();
      this.emit(i,
        at.x + ex, 0.05 + Math.random() * 0.04, at.z + ez,
        cx * sp + bx * 0.25 * speed, 0.12 + 0.25 * Math.random() * (0.4 + s), cz * sp + bz * 0.25 * speed,
        rm ? 0.35 + 0.15 * Math.random() : 0.6 + 0.35 * Math.random(), 0);
      this.style(i, this.cDust, 0.94 + 0.1 * Math.random(),
        (0.3 + 0.16 * Math.random()) * (0.7 + 0.3 * s), 0.11 + 0.08 * Math.random(), rm ? 1.5 : 2.1,
        1, 0.6, 0.3, 0.08, 0.2);
      this.ay[i] = -0.35;
      this.drag[i] = 4.5;
      this.floor[i] = 0.04;
    }
  }

  /** A flat ring expanding on a tile top (plate press, split markers, cube switch). */
  ring(at: Cell, color?: string, opts?: { y?: number; size?: number; alpha?: number }) {
    const rm = reducedMotion();
    // A free ring, or else the one closest to finishing.
    let r = this.rings[0];
    let best = -1;
    for (const q of this.rings) {
      const done = q.life > 0 ? q.age / q.life : 2;
      if (done > best) { best = done; r = q; }
    }
    r.age = 0;
    r.life = rm ? 0.35 : 0.55;
    const u = r.mat.uniforms;
    u.uColor.value.set(color ?? this.glowHex);
    u.uT.value = 0;
    u.uAlpha.value = opts?.alpha ?? 0.6;
    u.uMax.value = rm ? 0.7 : 0.9;
    r.mesh.position.set(at[0], opts?.y ?? 0.012, at[1]);
    r.mesh.scale.setScalar(opts?.size ?? RING_SIZE);
    r.mesh.visible = true;
  }

  /** Warm motes drifting up out of the goal shaft, with a soft glow flare at its mouth. */
  sparkle(at: Cell) {
    const rm = reducedMotion();
    const x0 = at[0], z0 = at[1];
    const n = rm ? 10 : 26;
    for (let k = 0; k < n; k++) {
      const i = this.alloc();
      const r = Math.random();
      this.emit(i,
        x0 + (Math.random() - 0.5) * 0.7, -0.25 + 0.2 * Math.random(), z0 + (Math.random() - 0.5) * 0.7,
        (Math.random() - 0.5) * 0.12, 0.3 + 0.35 * r, (Math.random() - 0.5) * 0.12,
        rm ? 0.8 + 0.3 * Math.random() : 1.0 + 0.6 * Math.random(),
        Math.random() * (rm ? 0.2 : 0.5));
      this.styleMix(i, this.cSparkle, this.cGlow, Math.random() * 0.5,
        0.65 + 0.3 * Math.random(), 0.05 + 0.06 * Math.random(), 0.6, 0.3, 0.25, 0.15, 0.12, 0.5);
      this.ay[i] = 0.18; // buoyant: they keep rising, slowly
      this.drag[i] = 0.7;
      this.sway[i] = rm ? 0 : 0.08 + 0.08 * Math.random();
      this.phase[i] = Math.random() * TAU;
    }
    // The flare is lifted well toward the camera so nearby tile tops never clip its big sprite.
    const g = this.alloc();
    this.emit(g, x0, 0.1, z0, 0, 0, 0, rm ? 0.9 : 1.6, 0);
    this.style(g, this.cGlow, 1, rm ? 0.28 : 0.4, 1.3, 1.5, 0, 1, 1.6, 0.15, 0.25);
  }

  /** A faint arc of motes along a parabola from `from` to `to` (split halves travelling). */
  trail(from: THREE.Vector3, to: THREE.Vector3, opts?: TrailOptions) {
    const rm = reducedMotion();
    const n = rm ? 6 : 14;
    const h = opts?.height ?? 1.1;
    const dur = opts?.duration ?? 0.55;
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    for (let k = 0; k < n; k++) {
      const s = (k + 0.5) / n;
      const i = this.alloc();
      this.emit(i,
        from.x + dx * s + (Math.random() - 0.5) * 0.06,
        from.y + dy * s + 4 * h * s * (1 - s),
        from.z + dz * s + (Math.random() - 0.5) * 0.06,
        (Math.random() - 0.5) * 0.05, 0.06, (Math.random() - 0.5) * 0.05,
        rm ? 0.35 : 0.55 + 0.2 * Math.random(),
        rm ? 0 : dur * invInOutCubic(s));
      this.style(i, this.cSparkle, 1, 0.4, 0.07 + 0.03 * Math.random(), 0.5, 0.45, 0.35, 0.3, 0.1, 0.3);
      this.drag[i] = 2;
    }
  }

  /**
   * A breath of frost behind a piece gliding over ice. `at` is the middle of its trailing bottom
   * edge, `dir` the way it moves and `halfWidth` half of that edge.
   */
  frost(at: THREE.Vector3, dir: THREE.Vector3, halfWidth: number) {
    const rm = reducedMotion();
    const n = rm ? 1 : halfWidth > 0.6 ? 5 : 3;
    for (let k = 0; k < n; k++) {
      const i = this.alloc();
      const side = (((k + Math.random()) / n) * 2 - 1) * halfWidth;
      const back = Math.random() * 0.14;
      this.emit(i,
        at.x - dir.z * side - dir.x * back, 0.03 + Math.random() * 0.05, at.z + dir.x * side - dir.z * back,
        dir.x * 0.5 + (Math.random() - 0.5) * 0.2, 0.1 + 0.2 * Math.random(), dir.z * 0.5 + (Math.random() - 0.5) * 0.2,
        rm ? 0.35 : 0.55 + 0.4 * Math.random(), 0);
      // Mostly soft haze, with a small bright crystal now and then.
      const crystal = Math.random() < 0.35;
      this.style(i, this.cFrost, 1, crystal ? 0.85 : 0.38, crystal ? 0.045 : 0.13 + 0.07 * Math.random(),
        crystal ? 0.6 : 1.8, crystal ? 0.5 : 0.9, crystal ? 0.3 : 0.7, 0.3, 0.08, 0.25);
      this.ay[i] = -0.2;
      this.drag[i] = 4;
      this.floor[i] = 0.03;
    }
  }

  // ---- footprints ----

  /** A faint mark where the brick stood (square) or lay (long). It fades over the next few. */
  footprint(cells: Cell[], standing: boolean) {
    if (!cells.length) return;
    // A free mark, or else the oldest.
    let next = this.prints[0];
    for (const q of this.prints) {
      if (q.rank < 0 && q.a <= 0) { next = q; break; }
      if (q.rank > next.rank) next = q;
    }
    for (const q of this.prints) {
      if (q.rank < 0) continue;
      q.rank++;
      q.goal = PRINT_A * Math.max(0, 1 - q.rank / PRINT_LIFE);
      if (q.rank >= PRINT_LIFE) q.rank = -1; // forgotten; it only finishes fading
    }
    let x = 0, z = 0;
    for (const c of cells) { x += c[0] / cells.length; z += c[1] / cells.length; }
    const long = !standing && cells.length > 1 ? 0.5 : 0;
    const alongX = long > 0 && cells[0][0] !== cells[1][0];
    const hx = PRINT_HALF + (alongX ? long : 0), hz = PRINT_HALF + (alongX ? 0 : long);
    next.cells = cells;
    next.rank = 0;
    next.a = 0;
    next.goal = PRINT_A;
    next.mesh.position.set(x, 0.008, z);
    next.mesh.scale.set(2 * (hx + PRINT_PAD), 1, 2 * (hz + PRINT_PAD));
    (next.mat.uniforms.uBox.value as THREE.Vector2).set(hx, hz);
    next.mat.uniforms.uAlpha.value = 0;
    next.mesh.visible = true;
  }

  /** Fade the marks on a cell whose tile is going away, so none is left hanging in the air. */
  liftFootprints(at: Cell) {
    for (const q of this.prints) {
      if (q.cells.some((c) => c[0] === at[0] && c[1] === at[1])) { q.rank = -1; q.goal = 0; }
    }
  }

  clearFootprints() {
    for (const q of this.prints) {
      q.rank = -1;
      q.a = q.goal = 0;
      q.mesh.visible = false;
    }
  }

  /** Drop every live effect at once (restart, undo, level teardown), except the footprints: see clearFootprints. */
  clear() {
    this.life.fill(0);
    this.size.fill(0);
    this.alpha.fill(0);
    this.aSize.needsUpdate = this.aAlpha.needsUpdate = true;
    this.alive = 0;
    this.points.visible = false;
    for (const r of this.rings) { r.life = 0; r.mesh.visible = false; }
  }

  update(dt: number) {
    dt = Math.min(dt, 0.1); // a long hitch shouldn't fling particles
    if (this.alive > 0) this.simulate(dt);
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.age += dt;
      if (r.age >= r.life) { r.life = 0; r.mesh.visible = false; continue; }
      r.mat.uniforms.uT.value = r.age / r.life;
    }
    for (const q of this.prints) {
      if (!q.mesh.visible || q.a === q.goal) continue;
      q.a = damp(q.a, q.goal, 7, dt);
      if (Math.abs(q.a - q.goal) < 0.002) q.a = q.goal;
      q.mat.uniforms.uAlpha.value = q.a;
      if (q.a <= 0) q.mesh.visible = false;
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.ringGeo.dispose();
    for (const r of this.rings) r.mat.dispose();
    for (const q of this.prints) q.mat.dispose();
  }

  // ---- pool ----

  private alloc(): number {
    for (let n = 0; n < MAX; n++) {
      const i = (this.cursor + n) % MAX;
      if (this.life[i] <= 0) { this.cursor = (i + 1) % MAX; return i; }
    }
    // Pool full: recycle the next slot (round-robin, so roughly the oldest).
    const i = this.cursor;
    this.cursor = (i + 1) % MAX;
    this.alive--;
    return i;
  }

  private emit(i: number, x: number, y: number, z: number, vx: number, vy: number, vz: number,
    life: number, delay: number) {
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.life[i] = Math.max(life, 0.05);
    this.age[i] = -delay;
    this.ay[i] = 0;
    this.drag[i] = 1;
    this.floor[i] = NO_FLOOR;
    this.sway[i] = 0;
    this.phase[i] = 0;
    this.size[i] = 0;
    this.alpha[i] = 0;
    this.alive++;
    this.points.visible = true;
  }

  /** Look of particle i. `tint` scales the colour slightly so a puff isn't one flat tone. */
  private style(i: number, c: THREE.Color, tint: number, alpha: number, size: number, grow: number,
    opaque: number, soft: number, lift: number, fin: number, fout: number) {
    const i3 = i * 3;
    this.col[i3] = c.r * tint; this.col[i3 + 1] = c.g * tint; this.col[i3 + 2] = c.b * tint;
    this.shape[i3] = opaque; this.shape[i3 + 1] = soft; this.shape[i3 + 2] = lift;
    this.a0[i] = alpha;
    this.s0[i] = size;
    this.grow[i] = grow;
    this.fin[i] = fin;
    this.fout[i] = fout;
    this.styleDirty = true;
  }

  private styleMix(i: number, a: THREE.Color, b: THREE.Color, t: number, alpha: number, size: number,
    grow: number, opaque: number, soft: number, lift: number, fin: number, fout: number) {
    this.style(i, a, 1, alpha, size, grow, opaque, soft, lift, fin, fout);
    const i3 = i * 3;
    this.col[i3] += (b.r - a.r) * t;
    this.col[i3 + 1] += (b.g - a.g) * t;
    this.col[i3 + 2] += (b.b - a.b) * t;
  }

  /**
   * Exact integration of linear drag plus constant vertical acceleration, so the motion is the
   * same at any frame rate: v' = a - k v.
   */
  private simulate(dt: number) {
    const P = this.pos, V = this.vel, A = this.alpha, S = this.size;
    let alive = 0;
    for (let i = 0; i < MAX; i++) {
      const life = this.life[i];
      if (life <= 0) continue;
      const age = this.age[i] + dt;
      this.age[i] = age;
      if (age < 0) { S[i] = 0; A[i] = 0; alive++; continue; } // still waiting for its delay
      if (age >= life) { this.life[i] = 0; S[i] = 0; A[i] = 0; continue; }
      const h = Math.min(dt, age); // a particle whose delay just ended only moves for its own age
      const k = Math.max(this.drag[i], 0.05);
      const e = Math.exp(-k * h);
      const f = (1 - e) / k;
      const term = this.ay[i] / k; // terminal vertical velocity
      const i3 = i * 3;
      let vy = V[i3 + 1];
      P[i3] += V[i3] * f;
      P[i3 + 2] += V[i3 + 2] * f;
      P[i3 + 1] += (vy - term) * f + term * h;
      V[i3] *= e;
      V[i3 + 2] *= e;
      vy = (vy - term) * e + term;
      const sw = this.sway[i];
      if (sw !== 0) {
        const ph = this.phase[i] + age * 1.7;
        P[i3] += Math.cos(ph) * sw * h;
        P[i3 + 2] += Math.sin(ph * 0.8) * sw * h;
      }
      if (P[i3 + 1] < this.floor[i]) { P[i3 + 1] = this.floor[i]; if (vy < 0) vy = 0; }
      V[i3 + 1] = vy;
      const t = age / life;
      A[i] = this.a0[i] * sstep(0, this.fin[i], t) * (1 - sstep(this.fout[i], 1, t));
      const u = 1 - (1 - t) * (1 - t);
      S[i] = this.s0[i] * (1 + (this.grow[i] - 1) * u);
      alive++;
    }
    this.alive = alive;
    this.aPos.needsUpdate = this.aAlpha.needsUpdate = this.aSize.needsUpdate = true;
    if (this.styleDirty) {
      this.aCol.needsUpdate = this.aShape.needsUpdate = true;
      this.styleDirty = false;
    }
    this.points.visible = alive > 0;
  }
}
