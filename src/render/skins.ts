// Skins (GAME_PLAN §24). Cosmetic only: each one is a tone material with its own surface and shine
// painted in the shader, plus a small change of shape (see PieceShape). Patterns live in "brick
// space" (the whole brick, long axis on Y), so they ride along in any orientation and the two
// halves carry exactly the part of the pattern they were cut from.
import * as THREE from 'three';
import type { ProgressV2, SkinId } from '../app/store';
import { medalCount } from '../core/medals';
import { LEVELS } from '../../levels/index';
import type { PieceShape } from './brickGeometry';
import { toneMaterial } from './materials';
import type { Palette } from './palette';
import { BRICK_L, BRICK_W } from './shapes';

export type SkinSound = 'clay' | 'stone' | 'glass' | 'soft' | 'metal' | 'crisp';

export interface SkinInfo {
  id: SkinId; name: string; blurb: string;
  unlock: (p: ProgressV2) => boolean; unlockText: string;
  sound: SkinSound;
}

const medals = (n: number) => (p: ProgressV2) => medalCount(p) >= n;
/** The hidden achievement behind the sushi (§24): ten pets, counted here too in case it isn't saved yet. */
const SECRET = 'good-brick';
const PETS = 10;

export const SKINS: readonly SkinInfo[] = [
  { id: 'terracotta', name: 'Terracotta', blurb: 'The original. Baked once, rolled forever.', unlock: () => true, unlockText: 'Yours from the start', sound: 'clay' },
  { id: 'domino', name: 'Domino', blurb: 'Falls over for a living.', unlock: medals(5), unlockText: 'Earn 5 medals', sound: 'stone' },
  { id: 'toast', name: 'Toast', blurb: 'Always lands butter side somewhere.', unlock: medals(10), unlockText: 'Earn 10 medals', sound: 'crisp' },
  { id: 'glass', name: 'Glass brick', blurb: 'Please do not roll. Too late.', unlock: medals(15), unlockText: 'Earn 15 medals', sound: 'glass' },
  { id: 'tofu', name: 'Tofu', blurb: 'Extra firm. Well, firm-ish.', unlock: medals(20), unlockText: 'Earn 20 medals', sound: 'soft' },
  { id: 'ice', name: 'Ice', blurb: 'Keeps its cool on every edge.', unlock: medals(25), unlockText: 'Earn 25 medals', sound: 'glass' },
  { id: 'gold', name: 'Gold bar', blurb: 'Worth its weight in par.', unlock: medals(35), unlockText: 'Earn 35 medals', sound: 'metal' },
  { id: 'marble', name: 'Marble', blurb: 'A statue of a brick. Very lifelike.', unlock: (p) => LEVELS.every((l) => p.levels[l.id]?.medals.par === true), unlockText: 'Solve all of chapter 1 at par', sound: 'stone' },
  { id: 'sushi', name: 'Sushi', blurb: 'One piece. Serves one goal.', unlock: (p) => SECRET in p.achievements || p.petted >= PETS, unlockText: 'A secret. Be nice to your brick.', sound: 'soft' },
];

// ---------------------------------------------------------------- looks

interface Look {
  /** Base tones: top, left, right. */
  tones: readonly [string, string, string];
  /** Colour of the little faces drawn on it. */
  ink: string;
  shape?: PieceShape;
  /** Rest opacity; below 1 the brick is see-through. */
  alpha?: number;
  /** Scale of the landing squash: tofu wobbles, stone barely gives. */
  squish?: number;
  /** GLSL body of skSurface(): paints the tones. */
  surface: string;
  /** GLSL body of skFinish(n, c, a): shine on the lit colour. */
  finish: string;
}

/** A hex colour as a linear GLSL vec3. */
function v3(hex: string) {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
}

const COMMON = /* glsl */ `
  uniform vec3 uHalfS, uSkinLight;
  uniform float uHalfO, uCut, uPlay, uSkinT;
  vec3 skT, skL, skR;
  /** Position in brick space, and roughly one pixel in the same units. */
  vec3 skP;
  float skW;
  float skGloss = 0.0;
  const vec3 SK_H = vec3(0.45, 0.92, 0.45);

  void skPaint(vec3 col, float m) {
    skT = mix(skT, col, m);
    skL = mix(skL, col * vec3(0.8, 0.77, 0.74), m);
    skR = mix(skR, col * vec3(0.56, 0.52, 0.5), m);
  }
  void skMul(float k) { skT *= k; skL *= k; skR *= k; }

  // The face this point is on: xy = position on it, z = 0 +X, 1 -X, 2 +Y end, 3 -Y end, 4 +Z,
  // 5 -Z, 6 the cut face of a half.
  vec3 skFace() {
    vec3 p = skP;
    if (uCut > 0.5) return vec3(p.xz, 6.0);
    vec3 e = abs(p) / SK_H;
    if (e.y >= e.x && e.y >= e.z) return vec3(p.xz, p.y > 0.0 ? 2.0 : 3.0);
    if (e.x >= e.z) return vec3(p.z, p.y, p.x > 0.0 ? 0.0 : 1.0);
    return vec3(p.x, p.y, p.z > 0.0 ? 4.0 : 5.0);
  }
  bool skLong(float id) { return id < 1.5 || (id > 3.5 && id < 5.5); }
  /** The same position measured from the centre of the half's square it lies in. */
  vec2 skSquare(vec3 f) { return skLong(f.z) ? vec2(f.x, f.y - (f.y > 0.0 ? 0.47 : -0.47)) : f.xy; }

  float skBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  float skFill(float d) { return 1.0 - smoothstep(-skW, skW, d); }
  float skLine(float d, float w) { return 1.0 - smoothstep(w - skW, w + skW, abs(d)); }
  /** A thin ridge wherever smooth noise crosses its middle: veins and cracks. */
  float skVein(vec3 p, float w) { return 1.0 - smoothstep(w * 0.3, w, abs(gNoise(p) - 0.5)); }

  float skSpec(vec3 n, float power) {
    vec3 h = normalize(normalize(uLightDir) + uViewDir);
    return pow(max(dot(n, h), 0.0), power);
  }
  /** 0 facing the camera, 1 at grazing angles; on flat faces a constant, so it shows on edges. */
  float skFres(vec3 n) { return 1.0 - max(dot(n, uViewDir), 0.0); }
  /** A soft band of light drifting across the world, so it slides over the brick as it moves. */
  float skSweep(float speed, float sharp) {
    return pow(0.5 + 0.5 * sin(dot(vW, vec3(1.1, 0.8, -1.1)) * 1.5 - uSkinT * speed), sharp);
  }
`;

/** Pips like a die, in a square of half-size 0.45. */
const PIPS = /* glsl */ `
  float skPips(vec2 c, float n) {
    const float s = 0.22;
    float d = 9.0;
    if (mod(n, 2.0) > 0.5) d = length(c);
    if (n > 1.5) d = min(d, min(length(c - vec2(s, s)), length(c + vec2(s, s))));
    if (n > 3.5) d = min(d, min(length(c - vec2(s, -s)), length(c + vec2(s, -s))));
    if (n > 5.5) d = min(d, min(length(c - vec2(s, 0.0)), length(c + vec2(s, 0.0))));
    return d;
  }
`;

/** Grains of rice: 1 on a grain, 0 in the gaps. Each cell holds one grain at its own angle. */
const RICE = /* glsl */ `
  float skRice(vec2 q) {
    vec2 g = q * 11.0;
    vec2 i = floor(g);
    vec2 f = fract(g);
    float d = 9.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 o = vec2(float(x), float(y));
        float h1 = gHash(vec3(i + o, 3.1));
        float h2 = gHash(vec3(i + o, 8.3));
        vec2 r = o + 0.5 + 0.6 * (vec2(h1, h2) - 0.5) - f;
        float an = (h1 + h2) * 6.2832;
        r = vec2(cos(an) * r.x - sin(an) * r.y, sin(an) * r.x + cos(an) * r.y);
        d = min(d, length(r * vec2(0.68, 1.2)));
      }
    }
    return 1.0 - smoothstep(0.3, 0.68, d);
  }
`;

const LOOKS: Record<Exclude<SkinId, 'terracotta'>, Look> = {
  domino: {
    tones: ['#3D3733', '#2B2623', '#1C1917'],
    ink: '#F6EBD2',
    shape: { r: 0.06 },
    squish: 0.8,
    surface: /* glsl */ `
      vec3 f = skFace();
      vec3 ivory = ${v3('#F8EDD4')};
      skMul(1.0 + (gFbm(skP * 3.0) - 0.5) * 0.25);
      if (skLong(f.z)) {
        // Every side has its own pair of numbers, so a roll always deals a new hand.
        float hi = step(0.0, f.y);
        vec2 pair = f.z < 0.5 ? vec2(2.0, 5.0) : f.z < 1.5 ? vec2(6.0, 3.0) : f.z < 4.5 ? vec2(3.0, 4.0) : vec2(5.0, 1.0);
        float d = skPips(skSquare(f), mix(pair.x, pair.y, hi));
        float pip = skFill(d - 0.077);
        skPaint(ivory, pip);
        // Drilled, not printed: the pip darkens toward its rim.
        skMul(1.0 - 0.28 * pip * smoothstep(0.045, 0.077, d));
        skPaint(ivory * 0.8, skLine(f.y, 0.013));
      } else if (f.z < 5.5) {
        // The ends: one inlaid ivory line.
        skPaint(ivory * 0.85, skLine(skBox(f.xy, vec2(0.3), 0.06), 0.011));
      } else {
        skPaint(${v3('#57493D')}, 0.75);
        skMul(1.0 + (gNoise(skP * 24.0) - 0.5) * 0.3 * gDetail(skP, 24.0));
      }`,
    finish: /* glsl */ `
      c += vec3(1.0, 0.95, 0.86) * (0.22 * skSpec(n, 36.0) + 0.02 * skSweep(0.0, 6.0));`,
  },

  toast: {
    tones: ['#A8642E', '#8A4C20', '#633314'],
    ink: '#5A2E12',
    shape: { r: 0.1 },
    squish: 1.15,
    surface: /* glsl */ `
      vec3 f = skFace();
      // Crust all round, darker in patches where the toaster was keen.
      skPaint(mix(${v3('#8A4C20')}, ${v3('#B87236')}, gFbm(skP * 3.2 + 2.0)), 1.0);
      skMul(1.0 + (gNoise(skP * 20.0) - 0.5) * 0.16 * gDetail(skP, 20.0));
      bool cut = f.z > 5.5;
      if (f.z < 1.5 || cut) {
        // The two broad faces (and a cut) are crumb: golden, browner toward the crust.
        float d = -skBox(f.xy, cut ? vec2(0.45) : vec2(0.45, 0.92), 0.12);
        float wob = (gNoise(skP * 5.0) - 0.5) * 0.03;
        float crumb = smoothstep(0.05, 0.075, d + wob);
        vec3 golden = cut ? ${v3('#F7DFA8')} : ${v3('#F0BC68')};
        vec3 brown = cut ? ${v3('#EBC27C')} : ${v3('#C9833A')};
        float done = smoothstep(0.05, 0.3, d + (gFbm(skP * 4.0) - 0.5) * 0.3);
        skPaint(mix(brown, golden, done), crumb);
        float holes = gPores(skP * 9.0, 0.55, 0.34) * gDetail(skP, 16.0)
          + 0.7 * gPores(skP * 17.0 + 4.0, 0.5, 0.32) * gDetail(skP, 26.0);
        skMul(1.0 - 0.2 * crumb * min(holes, 1.0));
      }`,
    finish: /* glsl */ `
      c += vec3(1.0, 0.8, 0.5) * 0.05 * skSpec(n, 14.0);`,
  },

  glass: {
    tones: ['#E2F7F0', '#ABDDD3', '#7CBDB4'],
    ink: '#24564F',
    shape: { r: 0.085 },
    alpha: 0.66,
    squish: 0.6,
    surface: /* glsl */ `
      vec3 f = skFace();
      vec2 c = skSquare(f);
      float d = skBox(c, vec2(0.45), 0.09);
      // A glass block: clear frame, a pressed pane inside it, and waves in the pane.
      float pane = skFill(d + 0.1);
      float wave = sin((c.x - c.y) * 17.0 + 3.0 * gNoise(skP * 3.0)) * gDetail(skP, 5.0);
      skMul(1.0 + pane * (0.05 * wave - 0.06));
      skPaint(vec3(1.0), 0.55 * skLine(d + 0.1, 0.012));
      // Two window-shine strokes, the cartoon shorthand for glass.
      float s = (c.x + c.y) * 0.7071;
      float shine = skLine(s - 0.13, 0.045) + skLine(s - 0.235, 0.016);
      skGloss = pane * min(shine, 1.0);
      skPaint(vec3(1.0), 0.6 * skGloss);
      // Glow: strongest deep in the middle of each block.
      float g = max(0.0, 1.0 - length(c) / 0.42);
      skPaint(${v3('#FFF1C4')}, 0.5 * g * g * (0.85 + 0.15 * sin(uSkinT * 0.9)));`,
    finish: /* glsl */ `
      float fr = skFres(n);
      c += vec3(0.4 * skSpec(n, 40.0) + 0.1 * skSweep(0.35, 24.0));
      a = min(1.0, a * (1.0 + 0.3 * skGloss + 0.5 * smoothstep(0.45, 0.9, fr)));`,
  },

  tofu: {
    tones: ['#FCF5E3', '#EBE0C7', '#D2C3A4'],
    ink: '#7A6A4E',
    shape: { r: 0.135, seg: 6 },
    squish: 1.9,
    surface: /* glsl */ `
      vec3 f = skFace();
      // The weave of the pressing cloth, and the odd bubble.
      float weave = sin(f.x * 72.0) * sin(f.y * 72.0) * gDetail(skP, 12.0);
      float dimple = gPores(skP * 6.0, 0.4, 0.26) * gDetail(skP, 12.0);
      skMul(1.0 + 0.022 * weave - 0.08 * dimple + (gFbm(skP * 1.8) - 0.5) * 0.07);
      if (f.z > 5.5) skMul(1.04 + (gNoise(skP * 14.0) - 0.5) * 0.1 * gDetail(skP, 14.0));`,
    finish: /* glsl */ `
      // Light bleeds through the soft edges.
      c = mix(c, vec3(1.0, 0.93, 0.8), 0.2 * smoothstep(0.43, 0.8, skFres(n)));
      c += vec3(0.05 * skSpec(n, 12.0));`,
  },

  ice: {
    tones: ['#D3ECF9', '#9ACBE8', '#6BA5CE'],
    ink: '#2E5F86',
    shape: { r: 0.09, seg: 2 },
    squish: 0.6,
    surface: /* glsl */ `
      vec3 f = skFace();
      skMul(1.0 + (gFbm(skP * 1.9 + 4.0) - 0.5) * 0.4);
      // Cracks deep inside, a few trapped bubbles, and frost creeping in from the edges.
      float crack = skVein(skP * 2.3 + 1.2 * gNoise(skP * 2.0), 0.035);
      float bubble = gPores(skP * 8.0 + 2.0, 0.22, 0.24) * gDetail(skP, 14.0);
      skPaint(vec3(1.0), 0.42 * crack + 0.35 * bubble);
      float d = -skBox(f.xy, skLong(f.z) ? vec2(0.45, 0.92) : vec2(0.45), 0.09);
      float frost = 1.0 - smoothstep(0.0, 0.2, d + (gFbm(skP * 7.0) - 0.5) * 0.22);
      skPaint(${v3('#F4FBFF')}, max(0.65 * frost, 0.4 * uCut));`,
    finish: /* glsl */ `
      c += vec3(0.92, 0.97, 1.0) * (0.35 * skSpec(n, 44.0) + 0.3 * skSweep(0.7, 40.0));`,
  },

  gold: {
    tones: ['#F0B93A', '#CF8E22', '#95590F'],
    ink: '#6B3D08',
    // One bevel segment: a crisp chamfer, like a cast bar.
    shape: { r: 0.1, seg: 1 },
    squish: 0.5,
    surface: /* glsl */ `
      vec3 f = skFace();
      float raw = gNoise(vec3(skP.x * 58.0, skP.y * 2.4, skP.z * 58.0));
      skMul(1.0 + (raw - 0.5) * 0.2 * gDetail(skP, 34.0) + (gFbm(skP * 1.6) - 0.5) * 0.14);
      vec2 c = skSquare(f);
      if (f.z < 5.5) {
        // A cast step just inside the edges.
        float d = skBox(f.xy, skLong(f.z) ? vec2(0.45, 0.92) : vec2(0.45), 0.08) + 0.13;
        skMul(1.0 - 0.22 * skLine(d, 0.01));
        skMul(1.0 + 0.2 * skLine(d + 0.02, 0.008));
      } else skMul(1.08 + (gNoise(skP * 18.0) - 0.5) * 0.3 * gDetail(skP, 18.0));
      if (skP.y > 0.0 && f.z < 5.5) {
        // The assay stamp: a frame with a standing brick and a cube in it.
        for (int i = 0; i < 2; i++) {
          vec2 s = c + (i == 0 ? vec2(0.0) : vec2(0.008, 0.008));
          float g = skLine(skBox(s, vec2(0.14), 0.04), 0.008);
          g = max(g, skFill(skBox(s + vec2(0.045, 0.0), vec2(0.03, 0.08), 0.01)));
          g = max(g, skFill(skBox(s - vec2(0.05, -0.048), vec2(0.032), 0.01)));
          skMul(i == 0 ? 1.0 + 0.25 * g : 1.0 - 0.38 * g);
        }
      }
      skGloss = raw;`,
    finish: /* glsl */ `
      float streak = mix(0.5, skGloss, gDetail(vO, 34.0));
      c += vec3(1.0, 0.82, 0.45) * (0.5 * skSpec(n, 22.0) + 0.16 * skSweep(0.4, 10.0)) * (0.6 + 0.8 * streak);`,
  },

  marble: {
    tones: ['#F8F5EF', '#DFDBD3', '#B9B4AD'],
    ink: '#5C5862',
    shape: { r: 0.065 },
    squish: 0.5,
    surface: /* glsl */ `
      // Veins run through the whole block, so a cut shows them carrying on inside.
      vec3 w = skP * 1.5 + 1.5 * vec3(gNoise(skP * 1.7), gNoise(skP * 1.7 + 7.0), gNoise(skP * 1.7 + 13.0));
      float cloud = smoothstep(0.35, 0.75, gFbm(w * 0.9 + 3.0));
      skPaint(${v3('#CFCBCB')}, 0.45 * cloud);
      float big = skVein(w, 0.06) * (0.5 + 0.5 * gNoise(skP * 4.0));
      float fine = skVein(w * 2.3 + 5.0, 0.035) * smoothstep(0.35, 0.65, gNoise(skP * 2.2 + 9.0));
      skPaint(${v3('#77747F')}, 0.7 * big);
      skPaint(${v3('#C6A263')}, 0.6 * fine);
      if (uCut > 0.5) skMul(0.97 + (gNoise(skP * 26.0) - 0.5) * 0.12 * gDetail(skP, 26.0));`,
    finish: /* glsl */ `
      c += vec3(1.0, 0.98, 0.94) * (0.3 * skSpec(n, 40.0) + 0.07 * skSweep(0.0, 14.0)) * (1.0 - 0.7 * uCut);`,
  },

  sushi: {
    tones: ['#FCF8EC', '#E9E0CC', '#CDBFA6'],
    ink: '#3A2A20',
    shape: { r: 0.12, seg: 5, band: { height: 0.4, inset: 0.015 } },
    squish: 1.35,
    surface: /* glsl */ `
      vec3 f = skFace();
      bool cut = f.z > 5.5;
      bool end = f.z > 1.5 && f.z < 3.5;
      float rice = mix(0.75, skRice(f.xy), gDetail(skP, 11.0));
      skMul(0.84 + 0.18 * rice);
      // The salmon lies along +X and drapes over the sides and both ends.
      float hem = cut ? 0.27 : end ? -0.02 : 0.2;
      hem += 0.035 * sin((end || cut ? skP.z : skP.y) * 9.0 + 1.0);
      float fish = smoothstep(hem - skW, hem + skW, skP.x);
      skMul(1.0 - 0.2 * (1.0 - fish) * smoothstep(hem - 0.07, hem, skP.x)); // the shade it casts
      skPaint(${v3('#FF8E62')}, fish);
      float run = end ? skP.x : skP.y;
      float fat = sin((run + 0.7 * abs(skP.z)) * 24.0 + 1.6 * gNoise(skP * 2.5));
      skPaint(${v3('#FFD8C0')}, 0.75 * fish * smoothstep(0.72, 0.94, fat));
      skGloss = fish;
      // The nori wrap: a band round the middle, or the thin rind of a cut.
      float nori = cut ? smoothstep(0.425 - skW, 0.425 + skW, max(abs(skP.x), abs(skP.z)))
        : end ? 0.0 : skFill(abs(skP.y) - 0.2);
      float weave = (gNoise(skP * vec3(26.0, 9.0, 26.0)) - 0.5) * gDetail(skP, 26.0);
      skPaint(${v3('#26362B')} * (1.0 + 0.7 * weave), nori);
      skGloss = max(skGloss * (1.0 - nori), 0.35 * nori);`,
    finish: /* glsl */ `
      c += vec3(1.0, 0.94, 0.88) * skGloss * (0.3 * skSpec(n, 30.0) + 0.07 * skSweep(0.0, 8.0));`,
  },
};

const HELPERS: Partial<Record<SkinId, string>> = { domino: PIPS, sushi: RICE };

// ---------------------------------------------------------------- materials

type Tones = readonly [string, string, string];

/** Everything BrickView wears for one skin. */
export interface SkinMaterials {
  whole: THREE.ShaderMaterial;
  halves: readonly [THREE.ShaderMaterial, THREE.ShaderMaterial];
  splits: readonly [THREE.ShaderMaterial, THREE.ShaderMaterial];
  shape: PieceShape;
  /** Colour of the decal faces. */
  ink: string;
  squish: number;
  /** Seconds, for slow glints; advance it every frame (hold it under reduced motion). */
  time: { value: number };
  /** Light the active half up a little (and settle the other). */
  setActive(act: 0 | 1): void;
  dispose(): void;
}

/** Rest opacity of a brick material (glass is see-through even at rest). */
export const restAlpha = (m: THREE.ShaderMaterial) => (m.userData.alpha as number | undefined) ?? 1;

const MAIN = /void main\(\)\s*\{/;
const OUT = /gl_FragColor\s*=\s*vec4\(\s*c\s*,\s*uOpacity\s*\)\s*;/;

/**
 * Paints a look onto a tone material. The tone shader keeps doing the light, shadow, contact and
 * depth; only its three tones become per-pixel (by renaming the uniforms to globals the skin has
 * filled in), and the shine goes on at the end.
 */
function dress(m: THREE.ShaderMaterial, id: SkinId, look: Look) {
  const src = m.fragmentShader;
  if (!MAIN.test(src) || !OUT.test(src)) {
    // The tone shader changed shape: plain tones still look right, so don't break the brick.
    console.warn(`skins: cannot dress "${id}", using flat tones`);
    return;
  }
  const head = /* glsl */ `
    ${COMMON}
    ${HELPERS[id] ?? ''}
    void skSurface() {${look.surface}
    }
    void skFinish(vec3 n, inout vec3 c, inout float a) {${look.finish}
    }
    void skDress() {
      skT = uTop; skL = uLeft; skR = uRight;
      skP = vO * uHalfS + vec3(0.0, uHalfO, 0.0);
      skW = max(0.7 * length(fwidth(vO)), 1e-4);
      skSurface();
      // The half in play warms up a little; the resting one settles back.
      float lit = 0.12 * max(uPlay, 0.0), rest = 1.0 - 0.16 * max(-uPlay, 0.0);
      skT = mix(skT, vec3(1.0, 0.95, 0.86), lit);
      skL = mix(skL, vec3(0.8, 0.74, 0.65), lit);
      skR = mix(skR, vec3(0.56, 0.5, 0.43), lit);
      skT *= uSkinLight * rest; skL *= uSkinLight * rest; skR *= uSkinLight * rest;
    }
    #define uTop skT
    #define uLeft skL
    #define uRight skR
    void main() {
      skDress();`;
  m.fragmentShader = src
    .replace(OUT, () => 'float skA = uOpacity;\n    skFinish(n, c, skA);\n    gl_FragColor = vec4(c, skA);')
    .replace(MAIN, () => head);
}

/** Skins have their own colours, so on a dark ground only the light on them changes: one warm lamp. */
function skinLight(p: Palette) {
  const bg = new THREE.Color(p.bgTop);
  const dark = 0.2126 * bg.r + 0.7152 * bg.g + 0.0722 * bg.b < 0.1;
  return dark ? new THREE.Vector3(0.95, 0.86, 0.74) : new THREE.Vector3(1, 1, 1);
}

export function skinMaterials(id: SkinId, p: Palette): SkinMaterials {
  const time = { value: 0 };
  const look = id === 'terracotta' ? null : LOOKS[id];
  const light = skinLight(p);
  const alpha = look?.alpha ?? 1;

  /** half: null = the whole brick; cut = the split face. */
  const make = (half: 0 | 1 | null, cut: boolean, tones: Tones) => {
    const m = toneMaterial(tones[0], tones[1], tones[2], { grain: look ? 'none' : 'clay', clip: true });
    if (!look) return m;
    Object.assign(m.uniforms, {
      // The bottom half's mesh is turned upside down, so its split face meets the top half's.
      uHalfS: { value: half === 1 ? new THREE.Vector3(1, -1, -1) : new THREE.Vector3(1, 1, 1) },
      uHalfO: { value: half === null ? 0 : ((half === 0 ? 1 : -1) * (BRICK_L - BRICK_W)) / 2 },
      uCut: { value: cut ? 1 : 0 },
      uPlay: { value: 0 },
      uSkinT: time,
      uSkinLight: { value: light },
    });
    if (alpha < 1) {
      m.userData.alpha = alpha;
      m.uniforms.uOpacity.value = alpha;
      m.transparent = true;
    }
    dress(m, id, look);
    return m;
  };

  const base: Tones = look ? look.tones : [p.brickTop, p.brickLeft, p.brickRight];
  const active: Tones = look ? look.tones : [p.brickActiveTop, p.brickActiveLeft, p.brickActiveRight];
  // Clay's split face was inside the brick: a little lighter, and rougher (stronger grain).
  const seam = new THREE.Color(p.brickSeam);
  const inside: Tones = look ? look.tones : [lift(base[0], seam), lift(base[1], seam), lift(base[2], seam)];

  const whole = make(null, false, base);
  const halves = [make(0, false, base), make(1, false, base)] as const;
  const splits = [make(0, true, inside), make(1, true, inside)] as const;
  if (!look) for (const m of splits) if (m.uniforms.uGrainAmt) m.uniforms.uGrainAmt.value = 1.7;

  return {
    whole, halves, splits, time,
    shape: look?.shape ?? {},
    ink: look?.ink ?? '#5E120C',
    squish: look?.squish ?? 1,
    setActive(act) {
      for (const i of [0, 1] as const) {
        const on = i === act;
        if (look) {
          halves[i].uniforms.uPlay.value = splits[i].uniforms.uPlay.value = on ? 1 : -1;
          continue;
        }
        const t = on ? active : base;
        const u = halves[i].uniforms;
        u.uTop.value.set(t[0]);
        u.uLeft.value.set(t[1]);
        u.uRight.value.set(t[2]);
      }
    },
    dispose() { for (const m of [whole, ...halves, ...splits]) m.dispose(); },
  };
}

function lift(hex: string, toward: THREE.Color) {
  return `#${new THREE.Color(hex).lerp(toward, 0.35).getHexString()}`;
}
