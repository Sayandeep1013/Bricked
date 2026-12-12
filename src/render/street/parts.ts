// What every house on the street is made from (GAME_PLAN §34): windows, doors, tiled roofs, trees.
//
// A plot is 4.9 wide. x runs along the street, z = 0 is the kerb and the house stands back from it at
// negative z; the grass is at y = G. The camera sees the front (+z), the right side (+x) and the tops,
// so nothing is spent on the backs.
import type { Kit, PartOpts, ToneSet } from './kit';

export const PITCH = 4.9;
export const DEPTH = 4.2;
/** Top of the grass above the road, and of the slabs that lead to the door. */
export const G = 0.07;
export const PATH_Y = G + 0.04;

export type V3 = readonly [number, number, number];
export interface HouseSpec {
  name: string;
  tones: ToneSet;
  /** Things in building order. The last is the roof. */
  build(k: Kit): void;
  /** Highest point, for the camera. */
  height: number;
  /** In front of the door, on the ground. */
  door: V3;
  /** Windows that glow: where, how big, and how late they come on (the same number as in `build`). */
  halos: readonly { at: V3; size: number; late: number }[];
  /** Where smoke leaves the chimney. */
  smoke?: V3;
  /** The middle of the lighthouse's lamp. */
  beacon?: V3;
}

/** Looks shuffled, but is the same every time: a number 0..1 for brick number `i`. */
export const rnd = (i: number) => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

/** A window on the front ('f') or the right side ('r'): pane, frame, bars and a sill. `at` = middle of its foot, on the wall. */
export function pane(k: Kit, side: 'f' | 'r', [x, y, z]: V3, w: number, h: number, late: number, bars: readonly [number, number] = [1, 1]) {
  // Along the wall, up it, and out of it.
  const put = (bw: number, bh: number, t: number, along: number, up: number, out: number, tone: string, o: PartOpts = {}) =>
    (side === 'f' ? k.box(bw, bh, t, x + along, y + up, z + out, tone, o) : k.box(t, bh, bw, x + out, y + up, z - along, tone, o));
  put(w, h, 0.05, 0, 0, 0.015, 'pane', { glow: 1 + late, edge: true });
  for (const s of [-1, 1]) put(0.07, h + 0.14, 0.1, s * (w / 2 + 0.035), -0.07, 0.03, 'trim', { edge: false });
  put(w, 0.07, 0.1, 0, h, 0.03, 'trim', { edge: false });
  put(w + 0.24, 0.07, 0.15, 0, -0.1, 0.05, 'trim', { edge: false });
  for (let i = 1; i <= bars[0]; i++) put(0.035, h, 0.07, -w / 2 + (w * i) / (bars[0] + 1), 0, 0.025, 'trim', { edge: false });
  for (let i = 1; i <= bars[1]; i++) put(w, 0.035, 0.07, 0, (h * i) / (bars[1] + 1), 0.025, 'trim', { edge: false });
}

export function frontDoor(k: Kit, [x, y, z]: V3, w: number, h: number, late: number) {
  for (const s of [-1, 1]) k.box(0.09, h + 0.02, 0.14, x + s * (w / 2 + 0.045), y, z + 0.04, 'trim', { edge: false });
  k.box(w + 0.28, 0.1, 0.18, x, y + h, z + 0.05, 'trim', { edge: false });
  k.box(w, h, 0.06, x, y, z + 0.02, 'door', { pat: 'upright', edge: true });
  // A small light over the top of the door, and a brass knob.
  k.box(w * 0.62, 0.22, 0.03, x, y + h - 0.36, z + 0.06, 'pane', { glow: 1 + late });
  k.box(0.07, 0.07, 0.06, x + w * 0.32, y + h * 0.44, z + 0.08, 'brass');
}

/** A course of single bricks round a rectangle, each a hair out of line. */
export function ringOfBricks(k: Kit, x0: number, x1: number, z0: number, z1: number, y: number, h: number, tones: readonly string[]) {
  const t = 0.24;
  const run = (a: number, b: number, put: (at: number, len: number, i: number) => void) => {
    const n = Math.round((b - a) / 0.46), len = (b - a) / n;
    for (let i = 0; i < n; i++) put(a + (i + 0.5) * len, len - 0.022, i);
  };
  const tone = (i: number) => tones[Math.floor(rnd(i) * tones.length)];
  run(x0, x1, (x, l, i) => {
    k.box(l, h + rnd(i) * 0.012, t, x, y, z1 - t / 2 + rnd(i + 9) * 0.014, tone(i));
    k.box(l, h, t, x, y, z0 + t / 2, tone(i + 20));
  });
  run(z0 + t, z1 - t, (z, l, i) => {
    k.box(t, h + rnd(i + 5) * 0.012, l, x1 - t / 2 + rnd(i + 3) * 0.014, y, z, tone(i + 40));
    k.box(t, h, l, x0 + t / 2, y, z, tone(i + 60));
  });
  k.outline(x1 - x0, h + 0.02, z1 - z0, (x0 + x1) / 2, y + h / 2, (z0 + z1) / 2);
}

export interface Slope {
  /** 'z': the slope comes down to the road; 'x': to the right. */
  to: 'x' | 'z';
  /** How far it runs along the ridge. */
  from: number; until: number;
  /** The ridge: its height, and where it is across the house. */
  ridge: readonly [number, number];
  run: number; rise: number;
  rows: number; cols: number;
  tones: readonly string[];
  seed?: number;
  /** The slope on the other side of the ridge, seen when the street is turned. It needs no outline. */
  far?: boolean;
}

/** Flat clay tiles in rows, each lying on the one below it. */
export function tiles(k: Kit, s: Slope) {
  const { to, from: a, until: b, run, rise, rows, cols, seed = 0 } = s;
  const side = s.far ? -1 : 1, [ry, across] = s.ridge, ang = Math.atan2(rise, run), slope = Math.hypot(run, rise);
  const len = slope / rows, w = (b - a) / cols, T = 0.055;
  // Boards under the tiles, so no light comes through, and one outline for the whole slope.
  const mid = (a + b) / 2, half = across + (side * run) / 2, y0 = ry - rise / 2 - 0.03;
  if (to === 'z') k.box(b - a - 0.06, 0.06, slope, mid, y0, half, 'timber', { rx: side * ang, edge: false });
  else k.box(slope, 0.06, b - a - 0.06, half, y0, mid, 'timber', { rz: -side * ang, edge: false });
  if (!s.far) {
    if (to === 'z') k.outline(b - a, 0.2, slope + 0.1, mid, y0 + 0.08, half + 0.04, { rx: ang });
    else k.outline(slope + 0.1, 0.2, b - a, half + 0.04, y0 + 0.08, mid, { rz: -ang });
  }
  for (let r = 0; r < rows; r++) {
    const odd = r % 2, down = (slope - (r + 0.5) * len) / slope;
    for (let c = 0; c < cols + odd; c++) {
      // Every other row starts with half a tile.
      const x0 = Math.max(a, a + (c - odd / 2) * w), x1 = Math.min(b, a + (c + 1 - odd / 2) * w);
      const i = seed + r * 31 + c, up = 0.05 + rnd(i) * 0.012, tilt = ang - 0.07;
      const d = across + side * (down * run + Math.sin(ang) * up), y = ry - down * rise + Math.cos(ang) * up - T / 2;
      const tone = s.tones[Math.floor(rnd(i + 7) * s.tones.length)], along = (x0 + x1) / 2, width = x1 - x0 - 0.016;
      if (to === 'z') k.box(width, T, len * 1.22, along, y, d, tone, { rx: side * tilt, front: true, edge: false });
      else k.box(len * 1.22, T, width, d, y, along, tone, { rz: -side * tilt, front: true, edge: false });
    }
  }
}

/** A tree of stacked blocks. */
export function tree(k: Kit, x: number, z: number, h: number, w: number) {
  k.box(0.17, h * 0.46, 0.17, x, G, z, 'bark');
  const y = G + h * 0.36;
  k.box(w, h * 0.26, w, x, y, z, 'leaf2', { edge: true });
  k.box(w * 0.82, h * 0.24, w * 0.82, x - w * 0.04, y + h * 0.26, z + w * 0.05, 'leaf');
  k.box(w * 0.5, h * 0.16, w * 0.5, x + w * 0.05, y + h * 0.5, z - w * 0.03, 'leaf');
}

export function bush(k: Kit, x: number, z: number, s: number, dot?: string) {
  k.box(s, s * 0.62, s * 0.9, x, G, z, 'leaf2');
  k.box(s * 0.66, s * 0.36, s * 0.6, x - s * 0.06, G + s * 0.62, z + s * 0.04, 'leaf');
  if (!dot) return;
  for (let i = 0; i < 5; i++) k.box(0.07, 0.07, 0.07, x + (rnd(i) - 0.5) * s * 0.8, G + s * (0.2 + 0.36 * rnd(i + 4)), z + s * 0.46, dot);
}

export function flowers(k: Kit, x0: number, x1: number, y: number, z: number, tones: readonly string[], n: number) {
  for (let i = 0; i < n; i++) {
    const x = x0 + ((i + 0.5) / n) * (x1 - x0), h = 0.1 + 0.08 * rnd(i + 2), zz = z + (rnd(i) - 0.5) * 0.08;
    k.box(0.035, h, 0.035, x, y, zz, 'leaf2');
    k.box(0.1, 0.09, 0.1, x, y + h, zz, tones[i % tones.length]);
  }
}

/** Slabs from the road to the door. */
export function path(k: Kit, x: number, z1: number) {
  const n = Math.round(-z1 / 0.4), d = -z1 / n;
  for (let i = 0; i < n; i++) {
    k.box(0.74 - 0.1 * rnd(i + 3), 0.05, d - 0.05, x + (rnd(i) - 0.5) * 0.06, PATH_Y - 0.05, -(i + 0.5) * d, i % 2 ? 'slab' : 'slab2', { edge: false });
  }
}

export function pickets(k: Kit, x0: number, x1: number, z: number) {
  const n = Math.round((x1 - x0) / 0.21);
  for (const y of [0.13, 0.32]) k.box(x1 - x0, 0.05, 0.04, (x0 + x1) / 2, G + y, z - 0.035, 'fence', { edge: y > 0.2 });
  for (let i = 0; i <= n; i++) k.box(0.1, i % 4 ? 0.46 : 0.54, 0.045, x0 + (i / n) * (x1 - x0), G, z, 'fence');
}

/** A row of caps along a ridge. */
export function ridgeCaps(k: Kit, to: 'x' | 'z', a: number, b: number, y: number, across: number, n: number, tones: readonly [string, string]) {
  const w = (b - a) / n;
  for (let i = 0; i < n; i++) {
    const at = a + (i + 0.5) * w, yy = y + rnd(i) * 0.012, tone = tones[i % 3 ? 1 : 0];
    if (to === 'z') k.box(w - 0.015, 0.11, 0.2, at, yy, across, tone, { edge: false });
    else k.box(0.2, 0.11, w - 0.015, across, yy, at, tone, { edge: false });
  }
}

export const GREEN: ToneSet = {
  leaf: ['#8FBF6A', '#6FA04F', '#4C7A38'], leaf2: ['#75A858', '#568842', '#3B6630'], bark: ['#9A7350', '#7E5A3C', '#5C3F29'],
};
