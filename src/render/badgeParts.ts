// The pieces badges are laid from (badge.ts): cutting a brick, and the things made of them that more than
// one rank uses: crowns, ribbons, pleats, the raised rim and the brick itself.
// Everything is cut square: flat faces, sharp corners, and a hairline chamfer that catches the light.
import * as THREE from 'three';
import { PAINT } from './badgeArt';

// ---------------------------------------------------------------- cutting brick

export type P2 = readonly [number, number];

/** The hairline chamfer on a small piece; big ones take a little more. */
export const CHAMFER = 0.011;

/** A small, repeatable random: the same badge has the same folds every time. */
export function dice(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822519);
    h = Math.imul(h ^ (h >>> 13), 3266489917);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** Moves every side of a closed, counter-clockwise outline inwards by d. Corners stay sharp. */
export function inset(poly: readonly P2[], d: number): P2[] {
  const n = poly.length;
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n], b = poly[(i + 1) % n];
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const n1 = [-(p[1] - a[1]) / l1, (p[0] - a[0]) / l1], n2 = [-(b[1] - p[1]) / l2, (b[0] - p[0]) / l2];
    const k = d / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

/** Faces with flat normals and a colour each. */
export class Masonry {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly c = new THREE.Color();

  private at: THREE.Matrix4 | null = null;
  private readonly v = new THREE.Vector3();

  constructor(private readonly rnd: () => number) {}

  /** Lays what `work` cuts somewhere else: moved, turned in the plane and scaled. */
  place(x: number, y: number, turn: number, size: number, work: () => void) {
    this.within(new THREE.Matrix4().makeRotationZ(turn).scale(new THREE.Vector3(size, size, size)).setPosition(x, y, 0), work);
  }

  within(here: THREE.Matrix4, work: () => void) {
    const before = this.at;
    this.at = before ? before.clone().multiply(here) : here;
    work();
    this.at = before;
  }

  tri(a: readonly number[], b: readonly number[], c: readonly number[]) {
    if (this.at) [a, b, c] = [a, b, c].map((p) => this.v.set(p[0], p[1], p[2]).applyMatrix4(this.at!).toArray());
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(x / l, y / l, z / l);
      this.col.push(this.c.r, this.c.g, this.c.b);
    }
  }

  /** `vary`: how much one brick may differ from the next, as out of any kiln. */
  paint(color: string, vary = 0.05) {
    this.c.set(color).multiplyScalar(1 + (this.rnd() - 0.5) * 2 * vary);
  }

  /** A block standing on z0 with its face at z1: flat face, hairline chamfer, straight sides. Holes run the
   *  other way round, so the clay is on the left of every edge. */
  block(poly: readonly P2[], z0: number, z1: number, chamfer = CHAMFER, holes: readonly (readonly P2[])[] = []) {
    const edges = [poly, ...holes], tops = edges.map((e) => inset(e, chamfer)), flat = tops.flat(), zc = z1 - chamfer;
    const [top, ...gaps] = tops.map((t) => t.map((p) => new THREE.Vector2(p[0], p[1])));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(top, gaps)) this.tri([...flat[i], z1], [...flat[j], z1], [...flat[k], z1]);
    edges.forEach((e, h) => {
      for (let i = 0; i < e.length; i++) {
        const j = (i + 1) % e.length, a = [...e[i], zc], b = [...e[j], zc];
        this.quad(a, b, [...tops[h][j], z1], [...tops[h][i], z1]);
        this.quad([...e[i], z0], [...e[j], z0], b, a);
      }
    });
  }

  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[]) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** The back, so a badge that turns isn't hollow. */
  back(poly: readonly P2[], z: number) {
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), [])) {
      this.tri([...poly[i], z], [...poly[k], z], [...poly[j], z]);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

export const rect = (x: number, y: number, w: number, h: number): P2[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

/** What par and flawless are told by: a warm clay, not a shine. */
export const BRASS = '#D09C3B';

// ---------------------------------------------------------------- what badges are made of

/** Cloth pleats, if cloth were brick: wedges with a ridge down the middle, all the way round. `crease` (below
 *  1) deepens the side of each that faces away from the light, where the light runs along it and the two
 *  sides would otherwise look the same. */
export function pleats(m: Masonry, n: number, r0: number, r1: number, z: number, light: string, dark: string, deep = 0.085, gap = 0.008, crease = 1) {
  const at = (a: number, r: number, h: number) => [Math.cos(a) * r, Math.sin(a) * r, h];
  for (let i = 0; i < n; i++) {
    const a0 = Math.PI / 2 + ((i - 0.5) / n) * Math.PI * 2 + gap, a1 = Math.PI / 2 + ((i + 0.5) / n) * Math.PI * 2 - gap, am = (a0 + a1) / 2;
    const zr = z + deep, rv = r1 * 0.94;
    const i0 = at(a0, r0, z), o0 = at(a0, rv, z), im = at(am, r0, zr), om = at(am, r1, zr), i1 = at(a1, r0, z), o1 = at(a1, rv, z);
    const color = i % 2 ? dark : light, lit = 0.46 * Math.sin(am) + 0.72 * Math.cos(am) > 0;
    const shade = crease < 1 ? `#${new THREE.Color(color).multiplyScalar(crease).getHexString()}` : color;
    m.paint(lit ? shade : color, 0.05);
    m.tri(i0, o0, om); m.tri(i0, om, im);
    if (crease < 1) m.paint(lit ? color : shade, 0.05);
    m.tri(im, om, o1); m.tri(im, o1, i1);
    const b0 = at(a0, rv, z - 0.09), bm = at(am, r1, z - 0.09), b1 = at(a1, rv, z - 0.09);
    m.tri(b0, bm, om); m.tri(b0, om, o0);
    m.tri(bm, b1, o1); m.tri(bm, o1, om);
  }
}

/** A frame cut from one piece, like a picture's: a flat top, and a deep bevel down to the field. `inner` is
 *  its other side, point for point; `flat` is how much of the way there is flat. */
export function rim(m: Masonry, outer: readonly P2[], inner: readonly P2[], flat: number, z0: number, top: number, floor: number) {
  const edge = 0.016, rings: [readonly P2[], number][] = [
    [outer, z0], [outer, top - edge], [inset(outer, edge), top],
    [outer.map(([x, y], i): P2 => [x + (inner[i][0] - x) * flat, y + (inner[i][1] - y) * flat]), top], [inner, floor],
  ];
  for (let k = 0; k + 1 < rings.length; k++) {
    const [a, za] = rings[k], [b, zb] = rings[k + 1];
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length;
      m.tri([...a[i], za], [...a[j], za], [...b[j], zb]);
      m.tri([...a[i], za], [...b[j], zb], [...b[i], zb]);
    }
  }
}

/** A ribbon's tail in one piece: one fold down its middle, and a fork cut in its end. */
export function plainTail(m: Masonry, x: number, y: number, turn: number, width: number, length: number, color: string, z: number) {
  const w = width / 2, up = z + 0.07, fork = -length + width * 0.42, under = z - 0.06;
  m.place(x, y, turn, 1, () => {
    m.paint(color, 0);
    for (const s of [-1, 1]) {
      const quad = (a: number[], b: number[], c: number[], d: number[]) => {
        if (s < 0) { m.tri(a, b, c); m.tri(a, c, d); } else { m.tri(c, b, a); m.tri(d, c, a); }
      };
      quad([s * w, 0, z], [s * w, -length, z], [0, fork, up], [0, 0, up]);
      quad([s * w, 0, under], [s * w, -length, under], [s * w, -length, z], [s * w, 0, z]);
      quad([s * w, -length, under], [0, fork, under], [0, fork, up], [s * w, -length, z]);
    }
  });
}

/** How many corners `line` lays for each of its pieces. */
export const LINE_PIECE = 30;
/** A thin line let into the field, following its edge without a joint. It is laid from the foot up both
 *  sides at once, so showing only the first pieces of it draws it along the edge. */
export function line(m: Masonry, edge: readonly P2[], wide: number, z0: number, z1: number) {
  const c = 0.007, n = edge.length, rings = [0, c, wide - c, wide].map((d) => inset(edge, 0.025 + d)), high = [z1 - c, z1, z1, z1 - c];
  const foot = edge.reduce((low, p, i) => (p[1] < edge[low][1] ? i : low), 0);
  const on = (ring: number, i: number, t: number, z = high[ring]) => {
    const a = rings[ring][i], b = rings[ring][(i + 1) % n];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z];
  };
  // One side is the other in a mirror, so both have as many pieces.
  const way = (right: boolean) => Array.from({ length: n / 2 }, (_, s) => (right ? foot + s : foot - 1 - s + n) % n).flatMap((i) => {
    const a = edge[i], b = edge[(i + 1) % n], k = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.04);
    return Array.from({ length: k }, (_, j) => (right ? [i, j / k, (j + 1) / k] : [i, (k - 1 - j) / k, (k - j) / k]));
  });
  const left = way(false), right = way(true);
  right.forEach((piece, p) => {
    for (const [i, t, u] of [piece, left[p]]) {
      m.quad(on(0, i, t, z0), on(0, i, u, z0), on(0, i, u), on(0, i, t));
      for (let k = 0; k < 3; k++) m.quad(on(k, i, t), on(k, i, u), on(k + 1, i, u), on(k + 1, i, t));
      m.quad(on(3, i, t), on(3, i, u), on(3, i, u, z0), on(3, i, t, z0));
    }
  });
}

/** A plain crown of three points, cut to the top edge of the shield it stands on: its foot follows the sweep
 *  and grips it, a lip in front and the rest behind. `front` is how high the shield is there. */
export function crown(m: Masonry, front: number, color = BRASS) {
  const foot: P2[] = [[-0.41, 0.853], [-0.26, 0.862], [0, 0.96], [0.26, 0.862], [0.41, 0.853]];
  const ring = (y: number[], lean: number): P2[] => [[0.41 + lean, y[0]], [0.23, y[1]], [0, y[2]], [-0.23, y[1]], [-0.41 - lean, y[0]]];
  m.paint(color, 0);
  m.block([...foot, ...ring([1.3, 1.12, 1.38], 0.07)], front - 0.2, front + 0.05, 0.014);
  // The band round its foot stands a little proud.
  m.block([...foot.map(([x, y]): P2 => [x * 1.03, y - 0.004]), ...ring([0.965, 0.973, 1.07], 0.03)], front - 0.1, front + 0.085, 0.012);
}

/** How a solid is turned, so that you see three sides of it. */
const TURN = new THREE.Matrix4().makeRotationX(0.14).multiply(new THREE.Matrix4().makeRotationY(-0.62));

/** The brick you play, or half of it: plain faces, and one seam where the halves meet. The middle of its foot
 *  is at (x, y), `z` how far in front; `lean` turns it over to the right, about the corner it would tip over. */
export function solidBrick(m: Masonry, x: number, y: number, size: number, z: number, halves = 2, lean = 0) {
  const tip = lean ? new THREE.Matrix4().makeTranslation(lean > 0 ? 0.5 : -0.5, 0, 0)
    .multiply(new THREE.Matrix4().makeRotationZ((-lean * Math.PI) / 180)).multiply(new THREE.Matrix4().makeTranslation(lean > 0 ? -0.5 : 0.5, 0, 0)) : new THREE.Matrix4();
  // Right over on its side, it is its side's middle that counts.
  if (lean === 90) tip.premultiply(new THREE.Matrix4().makeTranslation(-0.5 - halves / 2, 0, 0));
  m.within(new THREE.Matrix4().makeTranslation(x, y, z).multiply(TURN).multiply(new THREE.Matrix4().makeScale(size, size, size)).multiply(tip), () => {
    m.paint(PAINT.r, 0);
    for (let i = 0; i < halves; i++) m.block(rect(-0.5, i * 1.024, 1, 1), -0.5, 0.5, 0.028);
  });
}

/** A die, showing one, two and three. */
export function die(m: Masonry, x: number, y: number, size: number, z: number) {
  const turn = new THREE.Matrix4().makeRotationX(0.5).multiply(new THREE.Matrix4().makeRotationY(-0.62));
  const pip = (a: number, b: number) => m.block(Array.from({ length: 16 }, (_, i): P2 => [a + Math.cos((i / 8) * Math.PI) * 0.12, b + Math.sin((i / 8) * Math.PI) * 0.12]), 0.5, 0.52, 0.004);
  m.within(new THREE.Matrix4().makeTranslation(x, y + size / 2, z).multiply(turn).multiply(new THREE.Matrix4().makeScale(size, size, size)), () => {
    m.paint(PAINT.c, 0);
    m.block(rect(-0.5, -0.5, 1, 1), -0.5, 0.5, 0.028);
    m.paint(PAINT.r, 0);
    pip(0, 0);
    m.within(new THREE.Matrix4().makeRotationY(Math.PI / 2), () => { pip(-0.22, 0.22); pip(0.22, -0.22); });
    m.within(new THREE.Matrix4().makeRotationX(-Math.PI / 2), () => { pip(-0.26, -0.26); pip(0, 0); pip(0.26, 0.26); });
  });
}
