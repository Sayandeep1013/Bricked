// The ground the houses stand on: four plots side by side, each with its stretch of road in the
// theme's own tiles, its grass and a street lamp. Ground follows the theme; houses keep their colours.
import type { Palette, ThemeName } from '../palette';
import { Kit, type Built, type ToneSet } from './kit';
import { DEPTH, G, PITCH, rnd } from './parts';

/** One paving stone. Two rows of seven make a plot's road; the brick walks the one nearest the camera. */
export const CELL = 0.7;
export const ROAD = 2 * CELL;
export const LAMP = { x: -2.2, y: 1.86, z: -0.2 } as const;

const GRASS: Record<ThemeName, Record<'grass' | 'grass2' | 'tuft', readonly [string, string, string]>> = {
  mustard: { grass: ['#CBD662', '#B09E33', '#86762A'], grass2: ['#BCCB58', '#A19436', '#7C6F2A'], tuft: ['#B7CC5A', '#A0B748', '#879C38'] },
  coral: { grass: ['#EFCF97', '#CB9C66', '#9E7144'], grass2: ['#E6C287', '#BF905B', '#93683D'], tuft: ['#C9BE72', '#B0A55C', '#8E8448'] },
  mint: { grass: ['#9BD0A4', '#86A37E', '#5F7C5B'], grass2: ['#8CC597', '#7B9974', '#587455'], tuft: ['#84C08E', '#6CA878', '#568D62'] },
  night: { grass: ['#5C6340', '#443E24', '#2D2917'], grass2: ['#525A39', '#3D3920', '#292514'], tuft: ['#677049', '#525B38', '#3F472A'] },
};

export function groundTones(name: ThemeName, p: Palette): ToneSet {
  const night = name === 'night';
  return {
    road: [p.top, p.left, p.right], road2: [p.firmTop, p.left, p.right], ...GRASS[name],
    iron: night ? ['#6C6A5C', '#4E4D43', '#34332C'] : ['#6B6A63', '#504F4A', '#383733'],
    lamp: night ? ['#E8D9A8', '#CDBB85', '#9A8A5C'] : ['#FFF6DC', '#EBDDB9', '#C2B08A'],
    peg: night ? ['#B09468', '#8A7048', '#5F4C2F'] : ['#D8B283', '#B58D5E', '#86643E'],
    string: night ? ['#E8DCC0', '#CFC09E', '#9D8F70'] : ['#FFFDF4', '#F3EAD4', '#CFC3A5'],
  };
}

/** One plot: road, grass, lamp. Centred on x = 0, kerb at z = 0. */
export function plotGeometry(seed: number, t: ToneSet): Built {
  const k = new Kit(t);
  const cols = Math.round(PITCH / CELL);
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < 2; r++) {
      k.box(CELL - 0.028, 0.3, CELL - 0.028, (c - (cols - 1) / 2) * CELL, -0.3, (r + 0.5) * CELL, rnd(seed * 50 + c * 2 + r) > 0.7 ? 'road2' : 'road', { edge: false });
    }
  }
  k.box(PITCH - 0.03, 0.3 + G, DEPTH - 0.03, 0, -0.3, -DEPTH / 2, 'grass', { edge: false });
  // Turf laid in squares, some a little darker.
  for (let i = 0; i < 16; i++) {
    const x = -2.1 + (i % 7) * CELL, z = -0.35 - Math.floor(rnd(seed * 9 + i) * 6) * CELL;
    if (rnd(seed * 3 + i + 40) > 0.45) k.box(CELL - 0.03, 0.012, CELL - 0.03, x, G - 0.004, z, 'grass2', { edge: false });
  }
  for (let i = 0; i < 9; i++) {
    const x = -2.3 + rnd(seed * 17 + i) * 4.6, z = -0.3 - rnd(seed * 23 + i) * 3.6;
    k.box(0.045, 0.08 + 0.05 * rnd(i), 0.045, x, G, z, 'tuft');
    k.box(0.045, 0.05, 0.045, x + 0.06, G, z + 0.03, 'tuft');
  }
  const { x, z } = LAMP;
  k.box(0.24, 0.1, 0.24, x, G, z, 'iron').box(0.15, 0.1, 0.15, x, G + 0.1, z, 'iron').box(0.075, 1.5, 0.075, x, G + 0.2, z, 'iron', { edge: false });
  k.box(0.2, 0.05, 0.2, x, G + 1.66, z, 'iron').box(0.15, 0.2, 0.15, x, G + 1.71, z, 'lamp', { glow: 2 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(0.028, 0.2, 0.028, x + sx * 0.085, G + 1.71, z + sz * 0.085, 'iron');
  k.box(0.25, 0.045, 0.25, x, G + 1.91, z, 'iron').box(0.14, 0.05, 0.14, x, G + 1.955, z, 'iron').box(0.05, 0.07, 0.05, x, G + 2.0, z, 'iron');
  return k.build();
}

/** Before the first piece: four pegs and a string, where a house might go. */
export function pegsGeometry(t: ToneSet): Built {
  const k = new Kit(t);
  const x0 = -1.5, x1 = 1.3, z0 = -3.85, z1 = -1.5;
  for (const x of [x0, x1]) for (const z of [z0, z1]) k.box(0.08, 0.42, 0.08, x, G, z, 'peg').box(0.1, 0.06, 0.1, x, G + 0.42, z, 'string');
  for (const z of [z0, z1]) k.box(x1 - x0, 0.022, 0.022, (x0 + x1) / 2, G + 0.33, z, 'string', { edge: false });
  for (const x of [x0, x1]) k.box(0.022, 0.022, z1 - z0, x, G + 0.33, (z0 + z1) / 2, 'string', { edge: false });
  // And a small sign. It says "soon", if you get close enough.
  k.box(0.07, 0.6, 0.07, -0.1, G, -0.75, 'peg').box(0.62, 0.34, 0.06, -0.1, G + 0.5, -0.72, 'string').box(0.4, 0.035, 0.02, -0.1, G + 0.71, -0.685, 'peg').box(0.26, 0.035, 0.02, -0.17, G + 0.62, -0.685, 'peg');
  return k.build();
}
