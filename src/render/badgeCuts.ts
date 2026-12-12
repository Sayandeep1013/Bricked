// What the pictures on the badges are cut from (badgeLevels.ts, badgeDeeds.ts): a few large solid shapes with
// square edges, and the brick itself. Never anything laid in small bricks: nothing in the game looks like that.
//
// A picture is about 1.1 wide and 0.8 high, around 0. Shapes of one colour and one height that overlap become
// one piece, so a hand can be a palm and four fingers.
import type { Paint } from './badgeArt';

export type Point = readonly [number, number];
export type Shape = readonly Point[];

/** One cut block: its colour ('field' is the field's own) and its outline. */
export interface Block {
  paint: Paint | 'field';
  at: Shape;
  /** How much prouder it stands than the others. */
  up?: number;
  /** Holes right through it. */
  cut?: readonly Shape[];
  /** Cut back this far all round: for what is round in life, like a boulder. */
  bevel?: number;
}
/** The brick you play, or half of it, or a die: turned a little, so that you see three sides of it. */
export interface Solid {
  solid: 'brick' | 'half' | 'die';
  /** The middle of its foot, or the corner it is tipping over. */
  at: Point;
  /** How long one half is. */
  size: number;
  /** Standing up, lying down, or tipping over: degrees to the right. */
  lean?: number;
}
export type Piece = Block | Solid;

// ---------------------------------------------------------------- shapes

export const box = (x0: number, y0: number, x1: number, y1: number): Shape => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const ray = (deg: number, r: number): Point => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r];

/** Points along part of a circle, from one angle to another. */
export const arc = (x: number, y: number, r: number, from: number, to: number, steps = 12): Shape =>
  Array.from({ length: steps + 1 }, (_, i) => ray(from + ((to - from) * i) / steps, r)).map(([a, b]) => [a + x, b + y]);
export const oval = (x: number, y: number, rx: number, ry: number, n = 28): Shape =>
  Array.from({ length: n }, (_, i) => ray(((i + 0.5) / n) * 360, 1)).map(([a, b]) => [a * rx + x, b * ry + y]);
export const disc = (x: number, y: number, r: number, n = 28) => oval(x, y, r, r, n);
/** A piece of a ring from one angle to another. */
export const wedge = (x: number, y: number, r0: number, r1: number, from: number, to: number, steps = 1): Shape =>
  [...arc(x, y, r1, from, to, steps), ...[...arc(x, y, r0, from, to, steps)].reverse()];

/** A band of the same width all along a path, with square ends. */
export function strip(path: Shape, width: number): Shape {
  const w = width / 2, n = path.length;
  const side = (s: number) => path.map(([x, y], i): Point => {
    const [a, b] = [path[Math.max(0, i - 1)], path[Math.min(n - 1, i + 1)]];
    const [ax, ay] = [x - a[0], y - a[1]], [bx, by] = [b[0] - x, b[1] - y];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    const [ux, uy] = la ? [ax / la, ay / la] : [bx / lb, by / lb], [vx, vy] = lb ? [bx / lb, by / lb] : [ux, uy];
    // Where the two sides of a bend meet.
    const k = (s * w) / Math.max(0.4, 1 + ux * vx + uy * vy);
    return [x - (uy + vy) * k, y + (ux + vx) * k];
  });
  return [...side(-1), ...side(1).reverse()];
}

export const moved = (s: Shape, x: number, y: number, size = 1): Shape => s.map(([a, b]) => [a * size + x, b * size + y]);
export const turned = (s: Shape, deg: number, x = 0, y = 0): Shape => {
  const [c, d] = ray(deg, 1);
  return s.map(([a, b]) => [x + (a - x) * c - (b - y) * d, y + (a - x) * d + (b - y) * c]);
};
export const flipped = (s: Shape): Shape => s.map(([x, y]): Point => [-x, y]).reverse();
/** The same thing on both sides. */
export const both = (b: Block): Block[] => [b, { ...b, at: flipped(b.at), cut: b.cut?.map(flipped) }];

/** The right half of a heart, from the tip up and over to the dip; about 0.86 wide and 0.75 high in all. */
export const HALF_HEART: Shape = [[0, -0.4], ...arc(0.215, 0.135, 0.22, -38, 168, 14), [0, 0.15]];
export const heart = (x: number, y: number, size: number): Shape => moved([...HALF_HEART, ...HALF_HEART.slice(1, -1).map(([a, b]): Point => [-a, b]).reverse()], x, y, size);
