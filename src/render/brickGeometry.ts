// Square-cut boxes for the brick, its halves and the ghost. Edges get a hairline chamfer (a wider `r`
// and more segments would round them, which this game does not do). The tone shader's `aFace`
// attribute is filled here rather than by `withFace`: `withFace` works in object space, which
// stops meaning "top" and "base" once the brick has rolled. Instead the rounded edges carry the
// bevel glint (lit whenever they face up, whichever way the brick lies), and the face AO and rim
// are kept neutral; the shader's world-space contact shading grounds the brick.
import * as THREE from 'three';
import { BRICK_L, BRICK_W, mergeShapes } from './shapes';

export type Side = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';
const POS: readonly Side[] = ['px', 'py', 'pz'];
const NEG: readonly Side[] = ['nx', 'ny', 'nz'];

/** Edge size: a fired brick is cut square, so this is only the hairline chamfer that catches the light. */
export const BRICK_R = 0.014;
/** aFace.y for every vertex: puts the shader's side-face rim and AO at (almost) zero. */
const NEUTRAL_FACE_Y = 0.1;

export interface RoundOpts {
  r?: number;
  /** Bevel segments per quarter edge. */
  seg?: number;
  /** Sides whose rim stays square, e.g. the split face of a half. */
  flat?: readonly Side[];
  /** Build only these sides (default: all six). */
  only?: readonly Side[];
}

export function roundedBox(w: number, h: number, d: number, o: RoundOpts = {}): THREE.BufferGeometry {
  const half = [w / 2, h / 2, d / 2];
  const r = Math.min(o.r ?? BRICK_R, half[0] * 0.999, half[1] * 0.999, half[2] * 0.999);
  const seg = Math.max(1, o.seg ?? 1);
  const flat = new Set(o.flat ?? []);
  const only = new Set(o.only ?? [...POS, ...NEG]);
  const rLo = [0, 1, 2].map((i) => (flat.has(NEG[i]) ? 0 : r));
  const rHi = [0, 1, 2].map((i) => (flat.has(POS[i]) ? 0 : r));
  const lo = [0, 1, 2].map((i) => -half[i] + rLo[i]);
  const hi = [0, 1, 2].map((i) => half[i] - rHi[i]);

  // Grid lines along one axis: the bevel bands are spaced by equal angle (tan), so the rounding
  // is even however wide the flat part is.
  const ticks = (i: number) => {
    const t: number[] = [];
    for (let k = rLo[i] > 0 ? seg : 0; k > 0; k--) t.push(lo[i] - rLo[i] * Math.tan((Math.PI / 4) * (k / seg)));
    t.push(lo[i]);
    if (hi[i] > lo[i] + 1e-6) t.push(hi[i]);
    for (let k = 1; rHi[i] > 0 && k <= seg; k++) t.push(hi[i] + rHi[i] * Math.tan((Math.PI / 4) * (k / seg)));
    return t;
  };
  const tk = [ticks(0), ticks(1), ticks(2)];

  const pos: number[] = [], nor: number[] = [], face: number[] = [], idx: number[] = [];
  const p = [0, 0, 0], c = [0, 0, 0], q = [0, 0, 0], n = [0, 0, 0];

  for (let ax = 0; ax < 3; ax++) {
    for (const s of [1, -1]) {
      if (!only.has(s > 0 ? POS[ax] : NEG[ax])) continue;
      const u = (ax + 1) % 3, v = (ax + 2) % 3; // cyclic, so e_u × e_v = +e_ax
      const faceR = s > 0 ? rHi[ax] : rLo[ax];
      const tu = tk[u], tv = tk[v];
      const base = pos.length / 3;
      for (let j = 0; j < tv.length; j++) {
        for (let i = 0; i < tu.length; i++) {
          p[ax] = s * half[ax]; p[u] = tu[i]; p[v] = tv[j];
          for (let k = 0; k < 3; k++) c[k] = Math.min(hi[k], Math.max(lo[k], p[k]));
          if (faceR > 0) {
            // Rounded side: push the point out from the inner box by exactly r.
            const dx = p[0] - c[0], dy = p[1] - c[1], dz = p[2] - c[2];
            const len = Math.hypot(dx, dy, dz) || 1;
            n[0] = dx / len; n[1] = dy / len; n[2] = dz / len;
            for (let k = 0; k < 3; k++) q[k] = c[k] + n[k] * r;
          } else {
            // Square-rimmed side: a flat rounded rectangle whose outline meets the side walls.
            const du = p[u] - c[u], dv = p[v] - c[v];
            const len = Math.hypot(du, dv);
            const f = len > r ? r / len : 1;
            q[ax] = p[ax]; q[u] = c[u] + du * f; q[v] = c[v] + dv * f;
            n[0] = n[1] = n[2] = 0; n[ax] = s;
          }
          pos.push(q[0], q[1], q[2]);
          nor.push(n[0], n[1], n[2]);
          // Glint on the bevel only: 0 on flat faces, rising to 1 a third of the way round an edge.
          const bevel = 1 - Math.max(Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2]));
          face.push(Math.min(1, bevel * 8), NEUTRAL_FACE_Y);
        }
      }
      const row = tu.length;
      for (let j = 0; j < tv.length - 1; j++) {
        for (let i = 0; i < row - 1; i++) {
          const a = base + j * row + i, b = a + 1, cc = a + row + 1, dd = a + row;
          if (s > 0) idx.push(a, b, cc, a, cc, dd);
          else idx.push(a, cc, b, a, dd, cc);
        }
      }
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 2));
  g.setIndex(idx);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** How a skin shapes the piece. Every shape stays inside the brick's own box, so the pivots, the
 *  falls and the goal's opening fit every skin. */
export interface PieceShape {
  /** Edge radius and bevel segments (1 segment reads as a flat chamfer). */
  r?: number;
  seg?: number;
  /** A wrap around the middle at full width; the rest of the body is slimmer by `inset` per side. */
  band?: { height: number; inset: number };
}

/** The whole brick: one 1×1×2 piece, long axis on local Y. */
export function brickGeometry(s: PieceShape = {}) {
  const { r, seg, band } = s;
  if (!band) return roundedBox(BRICK_W, BRICK_L, BRICK_W, { r, seg });
  const w = BRICK_W - 2 * band.inset;
  return mergeShapes([
    roundedBox(w, BRICK_L, w, { r, seg }),
    roundedBox(BRICK_W, band.height, BRICK_W, { r: band.inset * 1.6, seg: 2 }),
  ]);
}

const OPEN: RoundOpts = { flat: ['ny'], only: ['px', 'nx', 'py', 'pz', 'nz'] };

/** A half (cube) without its split face. The split face is at local -Y and its rim is square. */
export function halfGeometry(s: PieceShape = {}) {
  const { r, seg, band } = s;
  if (!band) return roundedBox(BRICK_W, BRICK_W, BRICK_W, { ...OPEN, r, seg });
  const w = BRICK_W - 2 * band.inset;
  // The half's share of the wrap. Two cubes are a hair shorter than the brick, hence the gap term.
  const h = band.height / 2 - (BRICK_L / 2 - BRICK_W);
  const wrap = roundedBox(BRICK_W, h, BRICK_W, { ...OPEN, r: band.inset * 1.6, seg: 2 });
  wrap.translate(0, (h - BRICK_W) / 2, 0);
  return mergeShapes([roundedBox(w, BRICK_W, w, { ...OPEN, r, seg }), wrap]);
}

/** Just the split face of a half, to wear its own lighter, rougher material. */
export function splitFaceGeometry(s: PieceShape = {}) {
  const r = s.band ? s.band.inset * 1.6 : s.r;
  return roundedBox(BRICK_W, BRICK_W, BRICK_W, { flat: ['ny'], only: ['ny'], r, seg: s.band ? 2 : s.seg });
}

/** A plain rounded cube (the ghost of a cube). */
export const cubeGeometry = () => roundedBox(BRICK_W, BRICK_W, BRICK_W);
