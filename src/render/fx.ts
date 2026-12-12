// Small, quiet effects: landing dust, plate rings, goal sparkles, split trails, frost and footprints.
// One pooled THREE.Points (custom shader, per-particle colour, alpha, size and blend) plus a few ring
// and footprint meshes. Everything is simulated on the CPU in update(dt) with no per-frame allocation.
// The trail (GAME_PLAN §33) is those footprint meshes wearing one of six looks, all from one shader,
// with a few particles from the pool when the brick lands.
import * as THREE from 'three';
import type { TrailStyle } from '../app/store';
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

const STYLE: Record<TrailStyle, number> = { dust: 0, petals: 1, bubbles: 2, stardust: 3, paint: 4, comet: 5 };
/** Particle shapes beyond the round ones (0..1 is disc..glow): see the points shader. */
const PETAL = 2, BUBBLE = 3, STAR = 4, SQUARE = 5;
/** A roll moves the brick's middle by 1.5 at most: a print further off than that is not where it came from. */
const TAIL_MAX = 1.6;

/** Two colours per trail: [on light tiles, on the Night board's dark ones]. Each must show on every tile. */
const TRAIL_INK: Record<Exclude<TrailStyle, 'dust' | 'paint'>, readonly [readonly [string, string], readonly [string, string]]> = {
  petals: [['#EE7F9E', '#FFC3CF'], ['#F2A0B5', '#FFD9DF']],
  bubbles: [['#3E9CC4', '#FFFFFF'], ['#A9E2F5', '#FFFFFF']],
  stardust: [['#DE6E12', '#7A58CF'], ['#FFD772', '#CFE6FF']],
  comet: [['#EF5F1E', '#3B78CC'], ['#FFD27A', '#79A9FF']],
};
/** Wet paint: the pot goes by the place, so no two moves running share one and an undo repaints the same. */
const POTS = ['#D9452F', '#2C8F8A', '#E88A1A', '#4A6FC0'] as const;

interface Print {
  mesh: THREE.Mesh; mat: THREE.ShaderMaterial; cells: Cell[];
  /** The print the brick came from, when this one draws a tail over it. */
  tail: Cell[] | null;
  x: number; z: number; style: number;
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
  /** x: opaqueness (1 = normal blend, 0 = additive), y: softness (0 = round disc, 1 = glow) or a cut shape (2 and up), z: depth lift. */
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
  /** Square particles turn: the angle in turns, and turns per second. */
  private readonly rot = new Float32Array(MAX);
  private readonly spin = new Float32Array(MAX);
  private readonly kind = new Float32Array(MAX);

  private cursor = 0;
  private alive = 0;
  private styleDirty = false;

  private readonly ringGeo: THREE.PlaneGeometry;
  private readonly rings: Ring[] = [];

  /** One more than can be seen at once, so the oldest can finish fading. */
  private readonly prints: Print[] = [];
  private trailStyle: TrailStyle = 'dust';
  /** Laying old prints again (undo, resume), so no petals fly: until the next update. */
  private relay = false;
  private last: Print | null = null;
  private readonly inks: Record<Exclude<TrailStyle, 'dust' | 'paint'>, readonly [THREE.Color, THREE.Color]>;
  private readonly pots = POTS.map((c) => new THREE.Color(c));
  private readonly cPrint: THREE.Color;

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
        varying float vPx;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // Orthographic: moving along view z changes depth only, so a mote just above a tile
          // top isn't half-buried in it (its sprite has a single depth).
          mv.z += aShape.z;
          gl_Position = projectionMatrix * mv;
          // World-sized sprites: projectionMatrix[1][1] is 2 / (top - bottom) for an ortho camera.
          gl_PointSize = aSize * projectionMatrix[1][1] * 0.5 * uViewportH;
          vPx = 2.0 / max(gl_PointSize, 1.0);
          if (aSize <= 0.0 || aAlpha <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vCol = aColor;
          vA = aAlpha;
          vShape = aShape.xy;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        varying float vA;
        varying vec2 vShape;
        varying float vPx;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float disc = 1.0 - smoothstep(0.45, 1.0, d);
          float glow = exp(-d * d * 3.5) * (1.0 - smoothstep(0.75, 1.0, d));
          float a = vA * mix(disc, glow, clamp(vShape.y, 0.0, 1.0));
          vec3 col = vCol;
          if (vShape.y > 1.5) {
            // Cut shapes: the whole part is which one, the fraction its turn.
            float an = fract(vShape.y) * 6.2832;
            vec2 q = (gl_PointCoord - 0.5) * 2.0, u = abs(q);
            vec2 t = vec2(cos(an) * q.x - sin(an) * q.y, sin(an) * q.x + cos(an) * q.y);
            float e;
            if (vShape.y < 3.0) { // a square petal, turning edge on as it falls, with a fold
              t.x /= 0.4 + 0.6 * abs(cos(an * 2.0));
              e = max(abs(t.x), abs(t.y)) - 0.62;
              col *= t.x + t.y > 0.0 ? 1.0 : 0.84;
            } else if (vShape.y < 4.0) { // a bubble with eight sides and one square shine
              float o = max(max(u.x, u.y), (u.x + u.y) * 0.7071);
              e = abs(o - 0.78) - 0.09;
              float shine = max(abs(q.x + 0.32), abs(q.y + 0.32)) - 0.13;
              col = mix(col, vec3(1.0), 1.0 - smoothstep(-vPx, vPx, shine));
              e = min(e, shine);
              a = vA * max(1.0 - smoothstep(-vPx, vPx, e), 0.16 * (1.0 - smoothstep(0.74, 0.8, o)));
            } else if (vShape.y < 5.0) e = sqrt(u.x) + sqrt(u.y) - 0.98;
            else e = max(abs(t.x), abs(t.y)) - 0.64;
            if (vShape.y < 3.0 || vShape.y >= 4.0) a = vA * (1.0 - smoothstep(-vPx, vPx, e));
          }
          if (a < 0.003) discard;
          gl_FragColor = vec4(col, 1.0);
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
    this.cPrint = new THREE.Color(dark ? p.glow : p.shadow);
    const ink = (k: keyof typeof TRAIL_INK) => [new THREE.Color(TRAIL_INK[k][dark ? 1 : 0][0]), new THREE.Color(TRAIL_INK[k][dark ? 1 : 0][1])] as const;
    this.inks = { petals: ink('petals'), bubbles: ink('bubbles'), stardust: ink('stardust'), comet: ink('comet') };
    const printMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
      uniforms: {
        uColor: { value: this.cPrint.clone() },
        uColor2: { value: new THREE.Color() },
        uAlpha: { value: 0 },
        /** Half size of the footprint; the quad's own size; its middle seen from the footprint's. */
        uBox: { value: new THREE.Vector2(PRINT_HALF, PRINT_HALF) },
        uQuad: { value: new THREE.Vector2(1, 1) },
        uOff: { value: new THREE.Vector2() },
        /** From here to the print before (comet). */
        uTail: { value: new THREE.Vector2() },
        uStyle: { value: 0 }, uSeed: { value: 0 }, uAge: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform vec2 uQuad, uOff;
        varying vec2 vP;
        void main() {
          vP = position.xz * uQuad + uOff;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor, uColor2;
        uniform vec2 uBox, uTail;
        uniform float uAlpha, uStyle, uSeed, uAge;
        varying vec2 vP;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float box(vec2 p, vec2 b) { vec2 q = abs(p) - b; return max(q.x, q.y); }
        vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
        /** A place on the footprint's rim, t = 0..1 round it, pulled in by k: the middle stays clear. */
        vec2 rim(float t, float k) {
          t = fract(t) * 4.0;
          float u = fract(t) * 2.0 - 1.0;
          vec2 q = t < 1.0 ? vec2(u, -1.0) : t < 2.0 ? vec2(1.0, u) : t < 3.0 ? vec2(-u, 1.0) : vec2(-1.0, -u);
          return q * (uBox + 0.05 - k);
        }
        void main() {
          float px = 0.75 * length(fwidth(vP));
          vec3 col = uColor;
          float a = 0.0;
          if (uStyle < 0.5) {
            vec2 q = abs(vP) - uBox + 0.1;
            float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.1;
            // Pressed harder at the rim, like a heavy box on soft ground.
            float fill = 1.0 - smoothstep(-0.05, 0.05, d);
            float rimA = 1.0 - smoothstep(0.0, 0.09, abs(d + 0.04));
            a = 0.62 * fill + 0.38 * rimA;
          } else if (uStyle < 3.5) {
            // Small things lying about the rim: petals, bubbles or stars.
            float n = uStyle < 1.5 ? 8.0 : uStyle < 2.5 ? 6.0 : 15.0;
            for (int i = 0; i < 15; i++) {
              float k = float(i);
              if (k >= n) break;
              float h = hash(vec2(k, uSeed)), h2 = hash(vec2(k + 31.0, uSeed)), h3 = hash(vec2(k + 67.0, uSeed));
              vec2 q = vP - rim((k + 0.7 * h) / n, (uStyle > 2.5 ? 0.24 : 0.1) * h2);
              float on = smoothstep(0.0, 0.16, uAge - 0.035 * k), m;
              vec3 c = h3 > 0.5 ? uColor : uColor2;
              if (uStyle < 1.5) {
                q = turn(q, h3 * 6.2832);
                float w = 0.085 + 0.03 * h2;
                m = 0.92 * (1.0 - smoothstep(-px, px, box(q, vec2(w, w * 0.86) * on)));
                c *= q.x + q.y > 0.0 ? 1.0 : 0.86;
              } else if (uStyle < 2.5) {
                vec2 u = abs(q);
                float w = (0.075 + 0.055 * h2) * on, o = max(max(u.x, u.y), (u.x + u.y) * 0.7071);
                float shine = 1.0 - smoothstep(-px, px, box(q - vec2(-0.3, 0.3) * w, vec2(w * 0.2)));
                m = max(1.0 - smoothstep(0.014 - px, 0.014 + px, abs(o - w)), 0.2 * (1.0 - smoothstep(w - px, w + px, o)));
                c = mix(uColor, uColor2, shine);
                m = 0.8 * max(m, shine);
              } else {
                float big = step(0.74, h);
                vec2 u = abs(q) / (0.18 * on + 1e-4);
                float star = 1.0 - smoothstep(0.85, 1.0, sqrt(u.x) + sqrt(u.y));
                float bit = 1.0 - smoothstep(-px, px, box(turn(q, 0.785), vec2(0.024 + 0.014 * h2) * on));
                m = mix(bit, star, big) * (0.75 + 0.25 * sin(uAge * 2.2 + h * 40.0));
              }
              col = mix(col, c, step(0.01, m));
              a = max(a, m);
            }
          } else if (uStyle < 4.5) {
            // A tile of wet paint, laid in four strokes. Thin in the middle, so a symbol still reads.
            vec2 p = uBox.x >= uBox.y ? vP : vP.yx;
            vec2 b = (uBox.x >= uBox.y ? uBox : uBox.yx) + 0.07;
            float k = floor((p.y + b.y) / (b.y * 0.5));
            float end = 0.1 * hash(vec2(k, uSeed + (p.x > 0.0 ? 3.0 : 9.0)));
            float run = mix(-b.x, b.x, smoothstep(0.05 * k, 0.05 * k + 0.2, uAge));
            float m = (1.0 - smoothstep(-px, px, box(p, vec2(b.x - end, b.y)))) * (1.0 - smoothstep(run - px, run + px, p.x));
            float edge = box(p, b);
            float inner = smoothstep(-0.3, -0.1, edge);
            float groove = smoothstep(0.0, 0.016, abs(p.y + b.y - (b.y * 0.5) * floor((p.y + b.y) / (b.y * 0.5) + 0.5)));
            a = m * mix(0.3, 0.8, inner) * mix(0.82, 1.0, groove);
            // The shine goes as it dries.
            float wet = 1.0 - smoothstep(1.2, 4.0, uAge);
            float s = p.x + p.y * 0.8 + 0.1;
            col = mix(col, vec3(1.0), 0.5 * wet * (1.0 - smoothstep(0.03, 0.03 + px, abs(s))) );
          } else {
            // A star where it landed, and shrinking tiles of light back to where it was.
            vec2 u = abs(vP) / 0.32;
            a = 0.9 * (1.0 - smoothstep(0.85, 1.0, sqrt(u.x) + sqrt(u.y)));
            float L = length(uTail);
            if (L > 0.1) {
              vec2 dir = uTail / L;
              vec2 q = vec2(dot(vP, dir), dot(vP, vec2(-dir.y, dir.x)));
              float k = floor(q.x / 0.19 + 0.5), n = floor(L / 0.19 - 0.6);
              if (k >= 1.0 && k <= n) {
                float f = 1.0 - (k - 1.0) / n;
                float m = 1.0 - smoothstep(-px, px, box(vec2(q.x - k * 0.19, q.y), vec2(0.035 + 0.055 * f)));
                // The light runs up the tail once, from the old place to the new.
                float at = (n - k) * 0.035;
                float lit = smoothstep(at, at + 0.06, uAge), flash = lit * (1.0 - smoothstep(at + 0.06, at + 0.5, uAge));
                col = mix(mix(uColor2, uColor, f), vec3(1.0), 0.45 * flash);
                a = max(a, m * lit * (0.45 + 0.5 * f));
              }
            }
          }
          a *= uAlpha;
          if (a < 0.003) discard;
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }`,
    });
    for (let i = 0; i <= PRINT_LIFE + 1; i++) {
      const mat = i === 0 ? printMat : printMat.clone();
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.renderOrder = 1;
      mesh.visible = false;
      this.group.add(mesh);
      this.prints.push({ mesh, mat, cells: [], tail: null, x: 0, z: 0, style: 0, rank: -1, a: 0, goal: 0 });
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

  /** How the trail looks from the next footprint on. Lay the old ones again to change those too. */
  setTrail(style: TrailStyle) { this.trailStyle = style; }

  /** A mark where the brick stood (square) or lay (long), in the chosen style. It fades over the next few. */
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
      const age = q.rank / PRINT_LIFE;
      q.goal = q.style ? Math.max(0, 1 - age * age) : PRINT_A * Math.max(0, 1 - age); // an earned trail holds its colour longer
      if (q.rank >= PRINT_LIFE) q.rank = -1; // forgotten; it only finishes fading
    }
    let x = 0, z = 0;
    for (const c of cells) { x += c[0] / cells.length; z += c[1] / cells.length; }
    const long = !standing && cells.length > 1 ? 0.5 : 0;
    const alongX = long > 0 && cells[0][0] !== cells[1][0];
    const hx = PRINT_HALF + (alongX ? long : 0), hz = PRINT_HALF + (alongX ? 0 : long);
    const style = this.trailStyle, u = next.mat.uniforms;
    // A comet points back at the print before, if the brick can have rolled from it.
    const from = this.last;
    let tx = 0, tz = 0;
    if (style === 'comet' && from && from !== next && from.rank >= 0) { tx = from.x - x; tz = from.z - z; }
    if ((tx && tz) || Math.abs(tx + tz) > TAIL_MAX) tx = tz = 0;
    next.tail = tx || tz ? from!.cells : null;

    next.cells = cells;
    next.rank = 0;
    next.a = 0;
    next.style = STYLE[style];
    next.goal = style === 'dust' ? PRINT_A : 1;
    next.x = x;
    next.z = z;
    // The quad: the footprint and its border, stretched to take in the tail.
    const pad = style === 'dust' ? PRINT_PAD : 0.22;
    const x0 = Math.min(-hx, tx) - pad, x1 = Math.max(hx, tx) + pad, z0 = Math.min(-hz, tz) - pad, z1 = Math.max(hz, tz) + pad;
    next.mesh.position.set(x + (x0 + x1) / 2, 0.008, z + (z0 + z1) / 2);
    next.mesh.scale.set(x1 - x0, 1, z1 - z0);
    (u.uQuad.value as THREE.Vector2).set(x1 - x0, z1 - z0);
    (u.uOff.value as THREE.Vector2).set((x0 + x1) / 2, (z0 + z1) / 2);
    (u.uBox.value as THREE.Vector2).set(hx, hz);
    (u.uTail.value as THREE.Vector2).set(tx, tz);
    u.uStyle.value = next.style;
    // From the place, so a print laid again after an undo is the same print.
    u.uSeed.value = ((Math.round(x * 2) * 7 + Math.round(z * 2) * 13) % 97 + 97) % 97;
    // Reduced motion, and prints laid again, start out settled.
    u.uAge.value = this.relay || reducedMotion() ? 9 : 0;
    u.uAlpha.value = 0;
    if (style === 'dust') (u.uColor.value as THREE.Color).copy(this.cPrint);
    else if (style === 'paint') (u.uColor.value as THREE.Color).copy(this.pots[(((Math.round(x * 2) + Math.round(z * 2)) % 4) + 4) % 4]);
    else {
      (u.uColor.value as THREE.Color).copy(this.inks[style][0]);
      (u.uColor2.value as THREE.Color).copy(this.inks[style][1]);
    }
    next.mesh.visible = true;
    this.last = next;
    if (style !== 'dust' && !this.relay && !reducedMotion()) this.scatter(style, next, hx, hz, tx, tz);
  }

  /** The few bits that fly when a print is made. Small and low: they never cover the board. */
  private scatter(style: Exclude<TrailStyle, 'dust'>, at: Print, hx: number, hz: number, tx: number, tz: number) {
    const n = style === 'comet' ? (tx || tz ? 6 : 0) : style === 'stardust' ? 6 : 4;
    for (let k = 0; k < n; k++) {
      const i = this.alloc(), r = Math.random(), r2 = Math.random();
      // Round the rim, a quarter each, so they come from every side of the brick.
      const th = ((k + 0.15 + 0.7 * r) / n) * TAU, c = Math.cos(th), s = Math.sin(th);
      const m = Math.max(Math.abs(c), Math.abs(s));
      const ex = (c / m) * (hx + 0.14), ez = (s / m) * (hz + 0.14);
      const x = at.x + ex, z = at.z + ez;
      if (style === 'petals') {
        this.emit(i, x, 0.35 + 0.35 * r2, z, c * 0.3, 0.25, s * 0.3, 1.3 + 0.5 * r, 0);
        this.style(i, this.inks.petals[k & 1], 1, 0.95, 0.22 + 0.05 * r2, 1, 1, PETAL, 0.3, 0.1, 0.75);
        this.ay[i] = -1.1;
        this.drag[i] = 2.4;
        this.floor[i] = 0.03;
        this.sway[i] = 0.25;
        this.turnBy(i, PETAL, r, (k & 1 ? 1 : -1) * (0.35 + 0.3 * r2));
      } else if (style === 'bubbles') {
        this.emit(i, x, 0.08, z, c * 0.12, 0.3 + 0.25 * r2, s * 0.12, 1.0 + 0.7 * r, 0.08 * k);
        this.style(i, this.inks.bubbles[0], 1, 0.85, 0.16 + 0.12 * r2, 1.25, 1, BUBBLE, 0.3, 0.15, 0.9);
        this.ay[i] = 0.12;
        this.sway[i] = 0.14;
      } else if (style === 'stardust') {
        this.emit(i, x, 0.06 + 0.2 * r2, z, c * 0.2, 0.22 + 0.2 * r, s * 0.2, 0.8 + 0.5 * r2, 0.05 * k);
        this.style(i, this.inks.stardust[k & 1], 1, 0.95, k & 1 ? 0.09 : 0.26, 0.5, 1, k & 1 ? SQUARE : STAR, 0.3, 0.15, 0.5);
        this.drag[i] = 1.2;
      } else if (style === 'paint') {
        this.emit(i, x, 0.06, z, c * (0.5 + 0.4 * r), 0.9 + 0.5 * r2, s * (0.5 + 0.4 * r), 0.42 + 0.12 * r, 0);
        this.style(i, at.mat.uniforms.uColor.value as THREE.Color, 1, 0.9, 0.1 + 0.05 * r2, 0.7, 1, SQUARE, 0.3, 0.05, 0.7);
        this.ay[i] = -6;
        this.floor[i] = 0.02;
        this.turnBy(i, SQUARE, r, 0.8);
      } else {
        // Sparks along the way it came, waking one after the other.
        const f = 1 - (k + r) / n;
        this.emit(i, at.x + tx * f + (r2 - 0.5) * 0.2, 0.08 + 0.12 * r, at.z + tz * f + (r - 0.5) * 0.2, -tx * 0.3, 0.25 * r2, -tz * 0.3, 0.45 + 0.3 * r, 0.04 * k);
        this.styleMix(i, this.inks.comet[0], this.inks.comet[1], f, 0.95, 0.09 + 0.08 * r2, 0.4, 1, SQUARE, 0.3, 0.1, 0.4);
        this.turnBy(i, SQUARE, 0.125, 0.3);
      }
    }
  }

  private turnBy(i: number, kind: number, from: number, perSecond: number) {
    this.kind[i] = kind;
    this.rot[i] = from;
    this.spin[i] = perSecond;
  }

  /** Fade the marks on a cell whose tile is going away, so none is left hanging in the air. */
  liftFootprints(at: Cell) {
    for (const q of this.prints) {
      const on = (c: Cell) => c[0] === at[0] && c[1] === at[1];
      if (q.cells.some(on) || q.tail?.some(on)) { q.rank = -1; q.goal = 0; }
    }
  }

  clearFootprints() {
    this.relay = true; // whatever is laid before the next frame was there already
    this.last = null;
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
    dt = Math.min(Math.max(dt, 0), 0.1); // a long hitch shouldn't fling particles
    this.relay = false;
    if (this.alive > 0) this.simulate(dt);
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.age += dt;
      if (r.age >= r.life) { r.life = 0; r.mesh.visible = false; continue; }
      r.mat.uniforms.uT.value = r.age / r.life;
    }
    for (const q of this.prints) {
      if (!q.mesh.visible) continue;
      if (q.style && !reducedMotion()) q.mat.uniforms.uAge.value += dt;
      if (q.a === q.goal) continue;
      q.a = damp(q.a, q.goal, 7, dt);
      if (Math.abs(q.a - q.goal) < 0.002) q.a = q.goal;
      q.mat.uniforms.uAlpha.value = q.a;
      if (q.a <= 0 && q.goal <= 0) q.mesh.visible = false;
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
    this.spin[i] = 0;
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
      if (this.spin[i] !== 0) {
        const turn = (this.rot[i] += this.spin[i] * h);
        this.shape[i3 + 1] = this.kind[i] + (turn - Math.floor(turn)) * 0.99;
        this.styleDirty = true;
      }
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
