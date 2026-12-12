// Skins (GAME_PLAN §24). Cosmetic only: each one is a tone material with its own surface and shine
// painted in the shader, plus a small change of shape (see PieceShape). Patterns live in "brick
// space" (the whole brick, long axis on Y), so they ride along in any orientation and the two
// halves carry exactly the part of the pattern they were cut from.
import * as THREE from 'three';
import type { ProgressV2, SkinId, TrailStyle } from '../app/store';
import { medalCount } from '../core/medals';
import { GIFTS } from '../core/rewards';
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

/** What a gift costs in medals (GAME_PLAN §33). Infinity for a skin with a rule of its own. */
export const priceOf = (kind: 'skin' | 'trail', id: string) => GIFTS.find((g) => g.kind === kind && g.id === id)?.medals ?? Infinity;
/** Open at its price in GIFTS, or at what it cost before (`was`): nobody loses a skin if a price moves. */
const gift = (kind: 'skin' | 'trail', id: string, was = Infinity) => {
  const price = priceOf(kind, id);
  return {
    unlock: (p: ProgressV2) => medalCount(p) >= Math.min(price, was),
    unlockText: `Opens at ${Math.min(price, was)} medals`,
  };
};
/** The hidden achievement behind the sushi (§24): ten pets, counted here too in case it isn't saved yet. */
const SECRET = 'good-brick';
const PETS = 10;

export const SKINS: readonly SkinInfo[] = [
  { id: 'terracotta', name: 'Terracotta', blurb: 'The original. Baked once, rolled forever.', unlock: () => true, unlockText: 'Yours from the start', sound: 'clay' },
  { id: 'domino', name: 'Domino', blurb: 'Falls over for a living.', ...gift('skin', 'domino', 5), sound: 'stone' },
  { id: 'toast', name: 'Toast', blurb: 'Always lands butter side somewhere.', ...gift('skin', 'toast', 10), sound: 'crisp' },
  { id: 'glass', name: 'Glass brick', blurb: 'Please do not roll. Too late.', ...gift('skin', 'glass', 15), sound: 'glass' },
  { id: 'tofu', name: 'Tofu', blurb: 'Extra firm. Well, firm-ish.', ...gift('skin', 'tofu', 20), sound: 'soft' },
  { id: 'ice', name: 'Ice', blurb: 'Keeps its cool on every edge.', ...gift('skin', 'ice', 25), sound: 'glass' },
  { id: 'gold', name: 'Gold bar', blurb: 'Worth its weight in par.', ...gift('skin', 'gold', 35), sound: 'metal' },
  { id: 'marble', name: 'Marble', blurb: 'A statue of a brick. Very lifelike.', unlock: (p) => LEVELS.every((l) => p.levels[l.id]?.medals.par === true), unlockText: 'Solve all of chapter 1 at par', sound: 'stone' },
  { id: 'sushi', name: 'Sushi', blurb: 'One piece. Serves one goal.', unlock: (p) => SECRET in p.achievements || p.petted >= PETS, unlockText: 'A secret. Be nice to your brick.', sound: 'soft' },
  { id: 'chocolate', name: 'Chocolate', blurb: 'Comes in squares, for sharing. In theory.', ...gift('skin', 'chocolate'), sound: 'crisp' },
  { id: 'honeycomb', name: 'Honeycomb', blurb: 'The bees also looked into bricks. They chose six sides.', ...gift('skin', 'honeycomb'), sound: 'soft' },
  { id: 'watermelon', name: 'Watermelon', blurb: 'Grown square, so it can’t roll away. About that.', ...gift('skin', 'watermelon'), sound: 'soft' },
  { id: 'galaxy', name: 'Galaxy', blurb: 'Mostly empty space. Still heavy.', ...gift('skin', 'galaxy'), sound: 'glass' },
  { id: 'disco', name: 'Disco', blurb: 'The dance floor is on the inside.', ...gift('skin', 'disco'), sound: 'metal' },
  { id: 'diamond', name: 'Diamond', blurb: 'Every medal there is, under a lot of pressure.', ...gift('skin', 'diamond'), sound: 'glass' },
];

/** What the brick leaves behind it. Fx draws them; this is the list the wardrobe shows. */
export interface TrailInfo { id: TrailStyle; name: string; blurb: string; unlock: (p: ProgressV2) => boolean; unlockText: string }
export const TRAILS: readonly TrailInfo[] = [
  { id: 'dust', name: 'Footprints', blurb: 'A faint mark where you’ve been. Wipe your feet.', unlock: () => true, unlockText: 'Yours from the start' },
  { id: 'petals', name: 'Petals', blurb: 'Someone is being very romantic about a brick.', ...gift('trail', 'petals') },
  { id: 'bubbles', name: 'Bubbles', blurb: 'Freshly washed. Eight sides each, if you count.', ...gift('trail', 'bubbles') },
  { id: 'stardust', name: 'Stardust', blurb: 'Swept up after every wish.', ...gift('trail', 'stardust') },
  { id: 'paint', name: 'Wet paint', blurb: 'There was a sign. Nobody read it.', ...gift('trail', 'paint') },
  { id: 'comet', name: 'Comet', blurb: 'Seen once every seventy-six moves. Or every move.', ...gift('trail', 'comet') },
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
  /** Deep colours: the half in play gets brighter instead of creamier, which would turn them grey. */
  deep?: boolean;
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
  varying vec3 skAx, skAy, skAz;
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
  /** The same colour on every side, for things that shine by themselves. */
  void skGlow(vec3 col, float m) { skT = mix(skT, col, m); skL = mix(skL, col * 0.9, m); skR = mix(skR, col * 0.78, m); }

  // Flat cuts in a flat face: a facet is the face's own direction tilted by g, seen in the world, so
  // the light stays right whichever way the brick lies.
  vec3 skOut(float id) {
    if (id < 1.5) return vec3(id < 0.5 ? 1.0 : -1.0, 0.0, 0.0);
    if (id < 3.5) return vec3(0.0, id < 2.5 ? 1.0 : -1.0, 0.0);
    if (id < 5.5) return vec3(0.0, 0.0, id < 4.5 ? 1.0 : -1.0);
    return vec3(0.0, -uHalfS.y, 0.0);
  }
  vec3 skFacet(float id, vec2 g) {
    vec3 a = id < 1.5 ? vec3(0.0, g.y, g.x) : skLong(id) ? vec3(g, 0.0) : vec3(g.x, 0.0, g.y);
    vec3 n = skOut(id) + a;
    return normalize(n.x * normalize(skAx) + n.y * normalize(skAy) + n.z * normalize(skAz));
  }
  /** The brick's three tones for any direction: top 1, left 0.8, right 0.56. */
  float skTone(vec3 w) {
    float side = mix(0.8, 0.56, smoothstep(-0.6, 0.6, dot(w, uCamRight)));
    return mix(side, w.y > 0.0 ? 1.0 : 0.42, w.y * w.y);
  }
  /** How much lighter or darker a facet is than the face it is cut into. */
  float skCut(float id, vec2 g) { return skTone(skFacet(id, g)) / skTone(skFacet(id, vec2(0.0))); }
  /** 0 before the edge, 1 after it, one pixel wide. */
  float skStep(float e, float x) { return smoothstep(e - skW, e + skW, x); }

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

/** Six-sided cells one unit wide: xy = position in the cell, zw = which cell. skHexR is 0.5 at its edge. */
const HEX = /* glsl */ `
  vec4 skHex(vec2 p) {
    const vec2 s = vec2(1.0, 1.7320508);
    vec4 c = floor(vec4(p, p - vec2(0.5, 0.8660254)) / s.xyxy) + 0.5;
    vec4 h = vec4(p - c.xy * s, p - vec2(0.5, 0.8660254) - c.zw * s);
    return dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, c.xy) : vec4(h.zw, c.zw + 7.5);
  }
  float skHexR(vec2 p) { p = abs(p); return max(p.x, dot(p, vec2(0.5, 0.8660254))); }
`;

/** Melon flesh in a square of half-size 0.45: rind, white, red, and slim square-cut seeds. */
const MELON = /* glsl */ `
  void skFlesh(vec2 p, float heart) {
    float d = 0.45 - max(abs(p.x), abs(p.y));
    skPaint(${v3('#2C6B30')}, 1.0);
    skPaint(${v3('#D9EBA6')}, skStep(0.035, d));
    skPaint(${v3('#F7A08C')}, skStep(0.085, d));
    skPaint(${v3('#E8404A')}, skStep(0.112, d));
    skPaint(${v3('#F2606A')}, heart * skStep(0.3, d + 0.02 * sin(p.x * 31.0) * sin(p.y * 27.0)));
    // Seeds in a ring, each pointing at the middle.
    vec2 q = abs(p);
    vec2 a = q - vec2(0.23, 0.08);
    vec2 b = q - vec2(0.08, 0.23);
    float s = min(skBox(a, vec2(0.046, 0.024), 0.008), skBox(b, vec2(0.024, 0.046), 0.008));
    vec2 c = (q - vec2(0.25)) * mat2(0.7071, -0.7071, 0.7071, 0.7071);
    s = min(s, skBox(c, vec2(0.024, 0.046), 0.008));
    skPaint(${v3('#FBB7A6')}, skFill(s - 0.011) * 0.6);
    skPaint(${v3('#33201A')}, skFill(s));
  }
`;

/** What a polished facet mirrors: 0..1, uneven like a bright room. */
const MIRROR = /* glsl */ `
  float skRoom(vec3 w) {
    vec3 r = reflect(-uViewDir, w);
    return 0.5 + 0.25 * sin(dot(r, vec3(3.7, 2.1, -1.9)) + 0.6) + 0.25 * sin(dot(r, vec3(-2.3, 4.3, 3.1)) + 2.1);
  }
  /** A four-pointed glint of size s. */
  float skStar(vec2 p, float s) {
    p = abs(p) / s;
    return 1.0 - smoothstep(0.75, 1.0, sqrt(p.x) + sqrt(p.y));
  }
`;

const LOOKS: Record<Exclude<SkinId, 'terracotta'>, Look> = {
  domino: {
    tones: ['#3D3733', '#2B2623', '#1C1917'],
    ink: '#F6EBD2',
    shape: { r: 0.02 },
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
        skPaint(ivory * 0.85, skLine(skBox(f.xy, vec2(0.3), 0.01), 0.011));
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
    shape: { r: 0.026 },
    squish: 1.15,
    surface: /* glsl */ `
      vec3 f = skFace();
      // Crust all round, darker in patches where the toaster was keen.
      skPaint(mix(${v3('#8A4C20')}, ${v3('#B87236')}, gFbm(skP * 3.2 + 2.0)), 1.0);
      skMul(1.0 + (gNoise(skP * 20.0) - 0.5) * 0.16 * gDetail(skP, 20.0));
      bool cut = f.z > 5.5;
      if (f.z < 1.5 || cut) {
        // The two broad faces (and a cut) are crumb: golden, browner toward the crust.
        float d = -skBox(f.xy, cut ? vec2(0.45) : vec2(0.45, 0.92), 0.03);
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
    shape: { r: 0.028 },
    alpha: 0.66,
    squish: 0.6,
    surface: /* glsl */ `
      vec3 f = skFace();
      vec2 c = skSquare(f);
      float d = skBox(c, vec2(0.45), 0.02);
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
    shape: { r: 0.03 },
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
    shape: { r: 0.028 },
    squish: 0.6,
    surface: /* glsl */ `
      vec3 f = skFace();
      skMul(1.0 + (gFbm(skP * 1.9 + 4.0) - 0.5) * 0.4);
      // Cracks deep inside, a few trapped bubbles, and frost creeping in from the edges.
      float crack = skVein(skP * 2.3 + 1.2 * gNoise(skP * 2.0), 0.035);
      float bubble = gPores(skP * 8.0 + 2.0, 0.22, 0.24) * gDetail(skP, 14.0);
      skPaint(vec3(1.0), 0.42 * crack + 0.35 * bubble);
      float d = -skBox(f.xy, skLong(f.z) ? vec2(0.45, 0.92) : vec2(0.45), 0.02);
      float frost = 1.0 - smoothstep(0.0, 0.2, d + (gFbm(skP * 7.0) - 0.5) * 0.22);
      skPaint(${v3('#F4FBFF')}, max(0.65 * frost, 0.4 * uCut));`,
    finish: /* glsl */ `
      c += vec3(0.92, 0.97, 1.0) * (0.35 * skSpec(n, 44.0) + 0.3 * skSweep(0.7, 40.0));`,
  },

  gold: {
    tones: ['#F0B93A', '#CF8E22', '#95590F'],
    ink: '#6B3D08',
    // The widest chamfer of them all, like a cast bar.
    shape: { r: 0.045 },
    squish: 0.5,
    surface: /* glsl */ `
      vec3 f = skFace();
      float raw = gNoise(vec3(skP.x * 58.0, skP.y * 2.4, skP.z * 58.0));
      skMul(1.0 + (raw - 0.5) * 0.2 * gDetail(skP, 34.0) + (gFbm(skP * 1.6) - 0.5) * 0.14);
      vec2 c = skSquare(f);
      if (f.z < 5.5) {
        // A cast step just inside the edges.
        float d = skBox(f.xy, skLong(f.z) ? vec2(0.45, 0.92) : vec2(0.45), 0.02) + 0.13;
        skMul(1.0 - 0.22 * skLine(d, 0.01));
        skMul(1.0 + 0.2 * skLine(d + 0.02, 0.008));
      } else skMul(1.08 + (gNoise(skP * 18.0) - 0.5) * 0.3 * gDetail(skP, 18.0));
      if (skP.y > 0.0 && f.z < 5.5) {
        // The assay stamp: a frame with a standing brick and a cube in it.
        for (int i = 0; i < 2; i++) {
          vec2 s = c + (i == 0 ? vec2(0.0) : vec2(0.008, 0.008));
          float g = skLine(skBox(s, vec2(0.14), 0.01), 0.008);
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
    shape: { r: 0.02 },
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
    shape: { r: 0.026, band: { height: 0.4, inset: 0.015 } },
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

  // A moulded bar: every square is a shallow block with four flat slopes.
  chocolate: {
    deep: true,
    tones: ['#8C4A2C', '#6B341D', '#461F11'],
    ink: '#FBE6C4',
    shape: { r: 0.024 },
    squish: 0.8,
    surface: /* glsl */ `
      vec3 f = skFace();
      if (f.z < 5.5) {
        vec2 n = skLong(f.z) ? vec2(2.0, 4.0) : vec2(2.0);
        vec2 cell = 2.0 * (skLong(f.z) ? vec2(0.45, 0.92) : vec2(0.45)) / n;
        vec2 q = mod(f.xy + cell * n * 0.5, cell) - cell * 0.5;
        vec2 d = cell * 0.5 - abs(q);
        vec2 g = d.x < d.y ? vec2(sign(q.x), 0.0) : vec2(0.0, sign(q.y));
        float m = min(d.x, d.y);
        float slope = skStep(0.014, m) * (1.0 - skStep(0.085, m));
        float cutTone = skCut(f.z, g * 0.95);
        skMul(mix(1.0, cutTone > 1.0 ? 1.0 + 2.2 * (cutTone - 1.0) : cutTone * cutTone, slope));
        // The edge where a slope meets the flat catches a thin line of light.
        skMul(1.0 + 0.3 * skLine(m - 0.085, 0.006));
        skMul(1.0 + 0.08 * skStep(0.085, m));
        // The groove between two squares, where the bar snaps.
        skMul(1.0 - 0.45 * (1.0 - skStep(0.014, m)));
        skMul(1.0 + (gFbm(skP * 2.6) - 0.5) * 0.12);
      } else {
        // Snapped open: a thick shell round praline and whole hazelnuts.
        float d = 0.45 - max(abs(f.x), abs(f.y));
        skMul(1.0 + (gNoise(skP * 17.0) - 0.5) * 0.2 * gDetail(skP, 17.0));
        skPaint(${v3('#D79A5B')}, skStep(0.085, d));
        skMul(1.0 + skStep(0.085, d) * (gNoise(skP * 21.0) - 0.5) * 0.18 * gDetail(skP, 21.0));
        vec2 p = f.xy;
        float s = min(length(p - vec2(-0.14, -0.13)) - 0.125, length(p - vec2(0.165, 0.05)) - 0.12);
        s = min(s, length(p - vec2(-0.12, 0.2)) - 0.105);
        s = min(s, length(p - vec2(0.17, -0.22)) - 0.08);
        s = min(s, length(p - vec2(0.14, 0.275)) - 0.06);
        skPaint(${v3('#7A431F')}, skFill(s));
        skPaint(${v3('#F6E0B4')}, skFill(s + 0.02));
        skPaint(${v3('#E4C189')}, skFill(s + 0.062));
      }`,
    finish: /* glsl */ `
      c += vec3(1.0, 0.82, 0.62) * 0.07 * skSpec(n, 16.0);`,
  },

  // Amber wax, with cells that are full, capped or still being worked on.
  honeycomb: {
    deep: true,
    tones: ['#E99A1C', '#C8750F', '#8F4B08'],
    ink: '#4A2405',
    shape: { r: 0.026 },
    squish: 1.3,
    surface: /* glsl */ `
      vec3 f = skFace();
      bool cut = f.z > 5.5;
      vec2 e = (skLong(f.z) ? vec2(0.45, 0.92) : vec2(0.45)) - abs(f.xy);
      float rim = min(e.x, e.y);
      vec4 h = skHex((f.xy + vec2(0.0, skLong(f.z) ? 0.0 : 0.012)) / 0.3);
      float wall = (0.5 - skHexR(h.xy)) * 0.3;
      float pick = gHash(vec3(h.zw, f.z + 2.0));
      float in1 = skStep(0.021, wall) * skStep(0.034, rim);
      skPaint(${v3('#FFC64A')}, 1.0);
      skPaint(${v3('#D9800F')}, 1.0 - skStep(0.034, rim));
      bool full = cut || pick < 0.72;
      vec3 honey = mix(${v3('#E07F06')}, ${v3('#F5A11A')}, fract(pick * 7.0));
      if (cut) honey = mix(${v3('#F29410')}, ${v3('#FFB52E')}, fract(pick * 7.0));
      skPaint(full ? honey : pick < 0.82 ? ${v3('#8C4306')} : ${v3('#F3BE66')}, in1);
      // The near wall throws a shade into each cell; full ones carry one square glint.
      float lip = in1 * (1.0 - skStep(0.046, wall));
      vec2 g = normalize(h.xy + 1e-4);
      skMul(mix(1.0, clamp(skCut(f.z, -g * 0.9), 0.55, 1.12), lip * (pick < 0.82 || cut ? 1.0 : 0.0)));
      float glint = skFill(skBox(h.xy * 0.3 - vec2(-0.045, 0.045), vec2(0.026, 0.018), 0.004));
      skPaint(${v3('#FFE9AE')}, full ? 0.85 * glint * in1 * gDetail(skP, 12.0) : 0.0);`,
    finish: /* glsl */ `
      c += vec3(1.0, 0.78, 0.36) * 0.08 * skSpec(n, 18.0);`,
  },

  // A square melon with its lid already cut off, to check that it is ripe.
  watermelon: {
    deep: true,
    tones: ['#86BE4E', '#669E3C', '#447428'],
    ink: '#FFF4DA',
    shape: { r: 0.026 },
    squish: 1.1,
    surface: /* glsl */ `
      vec3 f = skFace();
      if (f.z > 5.5) skFlesh(f.xy, 1.0);
      else if (f.z > 1.5 && f.z < 2.5) skFlesh(f.xy, 0.0);
      else {
        // Stripes run the long way and meet at the foot. cos() makes them agree at every corner.
        bool end = !skLong(f.z);
        vec2 a = abs(f.xy);
        float u = end ? 0.45 * (a.x > a.y ? f.y / max(a.x, 1e-3) : f.x / max(a.y, 1e-3)) : f.x;
        float v = end ? 0.92 + 0.45 - max(a.x, a.y) : -f.y;
        float k = floor((u + 0.45) / 0.45);
        float t = v * 5.2 + k * 0.37 + f.z * 0.21;
        // Jagged edges cut from straight lines, one side a little behind the other.
        float side = step(0.0, u + 0.45 - (k + 0.5) * 0.45) * 0.31;
        float jag = abs(fract(t + side) - 0.5) + 0.5 * abs(fract(t * 2.3 + side * 3.0) - 0.5);
        float x = abs(u + 0.45 - (k + 0.5) * 0.45);
        float w = 0.062 + 0.1 * jag;
        skPaint(${v3('#B4DB70')}, 0.8 * skFill(0.205 - x));
        skPaint(${v3('#4F9A3C')}, skFill(x - w - 0.02));
        skPaint(${v3('#225E2E')}, skFill(x - w));
        if (end) {
          skPaint(${v3('#C9D98A')}, skFill(max(a.x, a.y) - 0.1));
          skPaint(${v3('#7C5A2C')}, skFill(max(a.x, a.y) - 0.052));
        }
      }`,
    finish: /* glsl */ `
      c += vec3(0.95, 1.0, 0.85) * 0.05 * skSpec(n, 18.0);`,
  },

  // Night sky in flat steps of colour, with square stars. The sky is solid: a cut finds its core.
  galaxy: {
    deep: true,
    tones: ['#33246F', '#251A57', '#181040'],
    ink: '#FFFFFF',
    shape: { r: 0.022 },
    squish: 0.7,
    surface: /* glsl */ `
      vec3 f = skFace();
      float band, core = 0.0;
      if (skLong(f.z)) {
        // One river of cloud winding round all four sides.
        float m = f.y * 0.8 + 0.3 * (skP.x - skP.z) + 0.5 * (gFbm(skP * 2.1 + 3.0) - 0.5);
        band = 1.0 - abs(m) / 0.62;
        band += 0.6 * (gFbm(skP * 4.2 + 9.0) - 0.5);
      } else {
        float r = length(f.xy), an = atan(f.y, f.x);
        float arm = 0.5 + 0.5 * cos(2.0 * an - 15.0 * r + 0.6);
        band = 1.12 - r * 2.5 + 0.62 * (arm - 0.55) * smoothstep(0.06, 0.2, r);
        core = skFill(max(abs(f.x) + abs(f.y), 1.35 * max(abs(f.x), abs(f.y))) - (uCut > 0.5 ? 0.1 : 0.07));
      }
      float aa = 0.02 + skW;
      skGlow(${v3('#4B2F9E')}, smoothstep(0.18 - aa, 0.18 + aa, band));
      skGlow(${v3('#8A3DB0')}, smoothstep(0.46 - aa, 0.46 + aa, band));
      skGlow(${v3('#D24C8E')}, smoothstep(0.7 - aa, 0.7 + aa, band));
      skGlow(${v3('#FFA672')}, smoothstep(1.0 - aa, 1.0 + aa, band));
      skGlow(${v3('#FFF1CF')}, core);
      // Stars: one at most in each square of sky, tiny tiles with now and then a four-pointed one.
      vec2 g = (f.xy + 0.03) / 0.115;
      vec2 i = floor(g);
      float h = gHash(vec3(i, f.z + 1.7)), h2 = gHash(vec3(i, f.z + 9.1));
      vec2 q = (fract(g) - 0.5 - 0.5 * (vec2(h2, fract(h2 * 13.0)) - 0.5)) * 0.115;
      float big = step(0.9, h);
      float tw = 0.72 + 0.28 * sin(uSkinT * (0.5 + h2) + h2 * 40.0);
      float star = big * skStar(q, 0.075) + (1.0 - big) * step(0.52, h) * skFill(abs(q.x) + abs(q.y) - 0.0115 - 0.007 * h2);
      skGlow(mix(${v3('#FFFFFF')}, ${v3('#BFE4FF')}, step(0.5, h2)), min(star, 1.0) * tw * (1.0 - core));`,
    finish: /* glsl */ `
      // A thin violet edge, so a night brick keeps its outline on the Night board.
      c += vec3(0.3, 0.22, 0.62) * smoothstep(0.0, 0.6, abs(vFace.x)) * smoothstep(0.43, 0.7, skFres(n));`,
  },

  // Small square mirrors, each set a little crooked; a half shows the lit floor inside.
  disco: {
    tones: ['#E4E7F0', '#B9BED0', '#858BA3'],
    ink: '#100C24',
    shape: { r: 0.02 },
    squish: 0.6,
    surface: /* glsl */ `
      vec3 f = skFace();
      if (f.z < 5.5) {
        vec2 hs = skLong(f.z) ? vec2(0.45, 0.92) : vec2(0.45);
        vec2 n = skLong(f.z) ? vec2(5.0, 10.0) : vec2(5.0);
        vec2 cell = 2.0 * hs / n;
        vec2 i = floor((f.xy + hs) / cell);
        vec2 d = cell * 0.5 - abs(mod(f.xy + hs, cell) - cell * 0.5);
        float h = gHash(vec3(i, f.z + 4.0)), h2 = gHash(vec3(i, f.z + 11.0));
        vec3 w = skFacet(f.z, (vec2(h, h2) - 0.5) * 0.75);
        float room = skRoom(w);
        // Flat steps, so a mirror is one clean tone and not a gradient.
        skMul(0.5 + 0.2 * floor(room * 4.0));
        // Three lamps wander the room; a few mirrors catch each one.
        vec3 r = reflect(-uViewDir, w);
        float a = uSkinT * 0.22;
        float l1 = dot(r, normalize(vec3(cos(a), 0.5, sin(a))));
        float l2 = dot(r, normalize(vec3(cos(a + 2.1), 0.2, sin(a + 2.1))));
        float l3 = dot(r, normalize(vec3(cos(a + 4.2), 0.7, sin(a + 4.2))));
        float pick = fract(h * 17.0);
        skGlow(${v3('#F0559B')}, 0.85 * step(pick, 0.34) * smoothstep(0.1, 0.45, l1));
        skGlow(${v3('#38BFD6')}, 0.85 * step(0.33, pick) * step(pick, 0.67) * smoothstep(0.1, 0.45, l2));
        skGlow(${v3('#FFC043')}, 0.85 * step(0.66, pick) * smoothstep(0.1, 0.45, l3));
        skPaint(${v3('#40405C')}, 1.0 - skStep(0.009, min(d.x, d.y)));
      } else {
        float d = 0.45 - max(abs(f.x), abs(f.y));
        skPaint(${v3('#2B2745')}, skStep(0.045, d));
        vec2 g = (f.xy + 0.38) / 0.19;
        vec2 i = floor(g);
        vec2 q = abs(fract(g) - 0.5);
        float on = skStep(0.07, d) * (1.0 - smoothstep(0.43 - skW * 5.0, 0.43 + skW * 5.0, max(q.x, q.y)));
        float k = mod(i.x + 2.0 * i.y, 4.0);
        vec3 lamp = k < 0.5 ? ${v3('#F0559B')} : k < 1.5 ? ${v3('#FFC043')} : k < 2.5 ? ${v3('#38BFD6')} : ${v3('#8A63E0')};
        float lit = 0.82 + 0.18 * sin(uSkinT * 1.1 + k * 1.57);
        skGlow(lamp * lit, on);
        skGlow(vec3(1.0), 0.35 * on * (1.0 - smoothstep(0.0, 0.3, length(q))));
      }`,
    finish: /* glsl */ `
      c += vec3(0.16 * skSpec(n, 40.0));`,
  },

  // The last one. An emerald cut on the long sides, a square brilliant on the ends and in the cut.
  diamond: {
    tones: ['#DDF2FB', '#A5D3EA', '#6BA6CA'],
    ink: '#1D4A66',
    shape: { r: 0.03 },
    squish: 0.4,
    surface: /* glsl */ `
      vec3 f = skFace();
      vec2 hs = skLong(f.z) ? vec2(0.45, 0.92) : vec2(0.45);
      vec2 d = hs - abs(f.xy), sg = sign(f.xy);
      vec2 g = vec2(0.0);
      float line = 0.0;
      // The cut corners make each step an octagon.
      float dc = (d.x + d.y - 0.17) * 0.7071;
      float m = min(min(d.x, d.y), dc);
      vec2 dir = dc < min(d.x, d.y) ? sg * 0.7071 : d.x < d.y ? vec2(sg.x, 0.0) : vec2(0.0, sg.y);
      if (skLong(f.z)) {
        // Four steps down to a ridge, every one mitred at the corners, like the stone in a good ring.
        float k = m < 0.0 ? 1.5 : m < 0.075 ? 1.0 : m < 0.16 ? 0.62 : m < 0.235 ? 0.28 : -0.2;
        if (m > 0.16) { m = min(d.x, d.y); dir = d.x < d.y ? vec2(sg.x, 0.0) : vec2(0.0, sg.y); }
        g = dir * k;
        line = max(max(skLine(m, 0.005), skLine(m - 0.075, 0.004)), max(skLine(m - 0.16, 0.004), skLine(m - 0.235, 0.005)));
        line = max(line, 0.6 * skLine(d.x - d.y, 0.004) * step(0.16, m));
        line = max(line, 0.5 * skLine(f.x, 0.003) * step(d.x, d.y));
      } else {
        // Eight stars round an eight-sided table.
        vec2 q = abs(f.xy);
        float oct = max(max(q.x, q.y), (q.x + q.y) * 0.7071);
        float an = atan(f.y, f.x) / 0.7853982;
        float s = fract(an) - 0.5;
        float at = (floor(an) + 0.5) * 0.7853982;
        float star = oct - 0.2 - 0.17 * (1.0 - 2.0 * abs(s));
        vec2 out8 = vec2(cos(at), sin(at));
        float near = (floor(an + 0.5)) * 0.7853982;
        g = oct < 0.2 ? vec2(0.0) : star < 0.0 ? out8 * 0.42 : vec2(cos(near), sin(near)) * (0.85 + 0.2 * sign(s));
        line = max(skLine(oct - 0.2, 0.005), oct < 0.2 ? 0.0 : max(skLine(star * 0.5, 0.004), star > 0.0 ? skLine((0.5 - abs(s)) * oct * 0.785, 0.004) : 0.0));
        if (oct < 0.2) {
          g = vec2(cos(at), sin(at)) * 0.16 * (mod(floor(an), 2.0) < 0.5 ? 1.0 : -1.0);
          line = max(line, 0.4 * skLine(abs(s) < 0.5 ? (0.5 - abs(s)) * oct * 0.785 : 1.0, 0.003));
        }
      }
      vec3 w = skFacet(f.z, g);
      float room = skRoom(w);
      float tilt = skCut(f.z, g);
      skMul(mix(1.0, clamp(tilt, 0.6, 1.3), 0.55));
      skPaint(${v3('#4C93C0')}, 0.8 * (1.0 - smoothstep(0.12, 0.5, room)));
      skPaint(vec3(1.0), 0.85 * smoothstep(0.64, 0.92, room));
      // A breath of fire: a few facets split the light.
      float fire = sin(dot(reflect(-uViewDir, w), vec3(9.0, -7.0, 5.0)) * 2.0);
      skPaint(${v3('#FFC9DF')}, 0.3 * smoothstep(0.72, 0.95, fire));
      skPaint(${v3('#FFE9AE')}, 0.35 * smoothstep(0.72, 0.95, -fire));
      skGlow(vec3(1.0), 0.6 * line);
      // Two quiet glints a side, taking turns. Reduced motion holds the clock, and these with it.
      vec2 at1 = skLong(f.z) ? vec2(0.27, 0.6) : vec2(0.2, 0.2), at2 = skLong(f.z) ? vec2(-0.27, -0.42) : vec2(-0.28, -0.1);
      float p1 = pow(0.5 + 0.5 * sin(uSkinT * 0.8 + f.z * 2.1 + 1.2), 9.0), p2 = pow(0.5 + 0.5 * sin(uSkinT * 0.63 + f.z * 1.3 + 4.0), 9.0);
      skGlow(vec3(1.25), max(skStar(f.xy - at1, 0.05 + 0.12 * p1) * p1, skStar(f.xy - at2, 0.05 + 0.1 * p2) * p2));`,
    finish: /* glsl */ `
      c += vec3(0.95, 0.98, 1.0) * 0.22 * skSpec(n, 40.0);`,
  },
};

const HELPERS: Partial<Record<SkinId, string>> = {
  domino: PIPS, sushi: RICE, honeycomb: HEX, watermelon: MELON, galaxy: MIRROR, disco: MIRROR, diamond: MIRROR,
};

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
  const src = m.fragmentShader, vert = m.vertexShader;
  if (!MAIN.test(src) || !OUT.test(src) || !MAIN.test(vert)) {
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
      float lit = ${look.deep ? '0.03' : '0.12'} * max(uPlay, 0.0), rest = 1.0 - 0.16 * max(-uPlay, 0.0);
      skT = mix(skT, vec3(1.0, 0.95, 0.86), lit);
      skL = mix(skL, vec3(0.8, 0.74, 0.65), lit);
      skR = mix(skR, vec3(0.56, 0.5, 0.43), lit);
      rest *= 1.0 + ${look.deep ? '0.3' : '0.0'} * max(uPlay, 0.0);
      skT *= uSkinLight * rest; skL *= uSkinLight * rest; skR *= uSkinLight * rest;
    }
    #define uTop skT
    #define uLeft skL
    #define uRight skR
    void main() {
      skDress();`;
  // Where the brick's own axes point in the world, for facets cut into a face.
  m.vertexShader = vert.replace(MAIN, () => /* glsl */ `
    uniform vec3 uHalfS;
    varying vec3 skAx, skAy, skAz;
    void main() {
      mat3 skM = mat3(modelMatrix);
      skAx = skM[0] * uHalfS.x; skAy = skM[1] * uHalfS.y; skAz = skM[2] * uHalfS.z;`);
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
