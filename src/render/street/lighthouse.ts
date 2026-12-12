// Chapter 4's house, at the end of the street: a lighthouse of eight flat sides, all in courses of
// brick, with the keeper's house beside it.
import { type Slope, G, GREEN, type HouseSpec, flowers, frontDoor, pane, path, ridgeCaps, rnd, tiles } from './parts';

/** The middle of the tower, and the floor it starts from. */
const TX = -0.75, TZ = -2.92, Y = G + 0.28;
/** Each course of the tower: its height, and the distance from the middle to a side at its foot. */
const HS = [1.2, 0.98, 0.94, 0.9], RS = [0.96, 0.88, 0.8, 0.73, 0.66];
const AT = HS.reduce<number[]>((a, h) => [...a, a[a.length - 1] + h], [Y]);
/** The gallery, the lamp room, and the keeper's house. */
const GY = AT[4], LY = GY + 0.23, HX = 1.02, HZ = -2.95;
const EIGHTH = Math.PI / 4;

export const lighthouse: HouseSpec = {
  name: 'Night',
  height: 6.1,
  door: [TX, G, -1.4],
  halos: [
    { at: [TX, 1.4, -1.72], size: 0.75, late: 0 }, { at: [1.78, 0.9, -2.85], size: 0.85, late: 0.2 }, { at: [HX, 0.9, -2.1], size: 0.8, late: 0.2 },
    { at: [TX, 2.05, -2.0], size: 0.6, late: 0.4 }, { at: [TX, 3.9, -2.15], size: 0.6, late: 0.6 }, { at: [TX, LY + 0.45, TZ], size: 2.3, late: 0.95 },
  ],
  smoke: [1.4, 2.55, -3.4],
  beacon: [TX, LY + 0.45, TZ],
  tones: {
    ...GREEN,
    white: ['#FBF3E2', '#E9DCC2', '#B8A98C'], blue: ['#5D77A8', '#45608F', '#2F4468'],
    rock: ['#A9AAB4', '#878995', '#62646F'], rock2: ['#BDBDC4', '#9A9BA5', '#73747F'], stone: ['#D8D2C6', '#B7AFA0', '#878071'],
    trim: ['#FFF8E8', '#EFE3CB', '#C2B293'], pane: ['#6F86A0', '#52697F', '#3B4E62'], door: ['#E0624C', '#C64837', '#923024'],
    roof: ['#D2573F', '#B5412D', '#832A1B'], roof2: ['#DE6A50', '#C14F39', '#8E3424'], roof3: ['#C44D36', '#A63A27', '#772416'],
    timber: ['#A88661', '#876747', '#60472F'], board: ['#C9A679', '#A98558', '#7C5E3A'],
    slab: ['#CFCCD0', '#AEABB0', '#7F7C82'], slab2: ['#C2BFC4', '#A19EA4', '#737077'], iron: ['#5E6478', '#474D60', '#313647'],
    brass: ['#F4CF66', '#D5A93C', '#9E7A24'], lamp: ['#E9E2C4', '#D3CAA2', '#A39A74'], brick: ['#D98A63', '#C06A45', '#8E4629'],
    rope: ['#EAD9B2', '#CCB685', '#9B8658'], lav: ['#C6B4EE', '#A591D6', '#7664A6'], glass: ['#DDEBFF', '#BCD2F0', '#93ABCE'],
  },
  build(k) {
    const drum = (i: number, tone: string) => {
      k.oct(RS[i + 1] + 0.02, RS[i], HS[i] - 0.07, TX, AT[i], TZ, tone, { pat: 'brick' });
      k.oct(RS[i + 1] + 0.05, RS[i + 1] + 0.05, 0.07, TX, AT[i + 1] - 0.07, TZ, 'stone', { edge: false });
    };
    const rocks = (list: readonly (readonly [x: number, z: number, size: number, h: number])[]) => list.forEach(([x, z, s, h], i) =>
      k.box(s, h, s * 0.86, x, G - 0.02, z, i % 2 ? 'rock' : 'rock2', { ry: (rnd(i + s) - 0.5) * 0.9, edge: s > 0.5 }));

    // Rock first. Then, sensibly, a stone floor on it.
    k.next(3);
    rocks([[-1.8, -2.15, 0.62, 0.34], [-1.65, -1.6, 0.42, 0.22], [-2.0, -3.05, 0.6, 0.5], [0.05, -1.7, 0.36, 0.2]]);
    k.oct(1.1, 1.18, 0.3, TX, G - 0.02, TZ, 'stone', { pat: 'stone' });

    k.next(1.6);
    path(k, TX, -1.48);
    k.box(0.94, 0.28, 0.4, TX, G, -1.68, 'stone', { edge: true });

    k.next(3);
    drum(0, 'white');

    k.next(2); // the porch, with the door the brick likes
    k.box(0.98, 1.42, 0.36, TX, Y, -1.96, 'white', { pat: 'brick' });
    frontDoor(k, [TX, Y, -1.78], 0.66, 1.16, 0);
    k.box(1.16, 0.1, 0.56, TX, Y + 1.42, -1.9, 'roof', { edge: true });
    k.box(0.8, 0.1, 0.46, TX, Y + 1.52, -1.92, 'roof2');

    k.next(1);
    rocks([[2.1, -0.5, 0.46, 0.3], [1.72, -0.34, 0.3, 0.18], [2.2, -0.95, 0.3, 0.2]]);
    flowers(k, -2.2, -1.35, G, -0.9, ['lav'], 6);
    flowers(k, -2.1, -1.5, G, -0.7, ['lav'], 4);

    k.next(3);
    drum(1, 'blue');
    pane(k, 'f', [TX, AT[1] + 0.34, TZ + 0.84], 0.3, 0.42, 0.4, [0, 1]);

    k.next(2.4); // the keeper's house: nobody should have to mind a light alone
    k.box(1.5, 0.16, 1.66, HX, G, HZ, 'stone', { pat: 'stone' });
    k.box(1.4, 1.12, 1.56, HX, G + 0.16, HZ, 'white', { pat: 'brick' });
    pane(k, 'f', [HX + 0.02, G + 0.6, HZ + 0.78], 0.5, 0.48, 0.2);
    pane(k, 'r', [HX + 0.7, G + 0.6, HZ + 0.08], 0.62, 0.48, 0.2);

    k.next(3);
    drum(2, 'white');

    k.next(1.4); // a rowing boat, waiting for the tide
    k.slice([[-0.62, 0.3], [-0.42, 0], [0.42, 0], [0.62, 0.3]], 0.5, 0.92, G + 0.04, -0.82, 'blue', { edge: true });
    k.box(1.28, 0.06, 0.58, 0.92, G + 0.32, -0.82, 'trim', { edge: false });
    k.box(1.02, 0.03, 0.4, 0.92, G + 0.36, -0.82, 'iron', { edge: false });
    for (const x of [0.7, 1.16]) k.box(0.12, 0.05, 0.5, x, G + 0.38, -0.82, 'board');
    k.box(1.1, 0.04, 0.05, 0.98, G + 0.44, -0.72, 'board', { ry: 0.22 });

    k.next(2.4); // its roof and chimney
    const ry = G + 1.28;
    for (const x of [HX - 0.64, HX + 0.64]) k.slice([[-0.78, 0], [0.78, 0], [0, 0.66]], 0.12, x, ry, HZ, 'white', { ry: Math.PI / 2, pat: 'brick' });
    const slope: Slope = {
      to: 'z', from: HX - 0.84, until: HX + 0.84, ridge: [ry + 0.75, HZ], run: 0.98, rise: 0.82, rows: 4, cols: 7,
      tones: ['roof', 'roof2', 'roof3'], seed: 800,
    };
    tiles(k, slope);
    tiles(k, { ...slope, far: true, seed: 1300 });
    ridgeCaps(k, 'z', HX - 0.84, HX + 0.84, ry + 0.75, HZ, 5, ['roof', 'roof2']);
    k.box(0.3, 0.95, 0.3, 1.4, ry + 0.1, HZ - 0.45, 'brick', { pat: 'brick' });
    k.box(0.38, 0.08, 0.38, 1.4, ry + 1.05, HZ - 0.45, 'stone');

    k.next(3);
    drum(3, 'blue');
    pane(k, 'f', [TX, AT[3] + 0.3, TZ + 0.69], 0.28, 0.38, 0.6, [0, 1]);

    k.next(1); // mooring posts and rope, instead of a fence
    for (const x of [-0.12, 0.62, 1.36]) {
      k.box(0.13, 0.4, 0.13, x, G, -0.16, 'timber');
      k.box(0.16, 0.05, 0.16, x, G + 0.4, -0.16, 'trim');
    }
    for (const x of [0.25, 0.99]) for (const s of [-1, 1]) k.box(0.4, 0.045, 0.045, x + s * 0.17, G + 0.24, -0.16, 'rope', { rz: s * 0.24 });

    k.next(1); // an anchor, retired
    k.box(0.1, 0.52, 0.1, 2.1, G + 0.06, -1.75, 'iron');
    k.box(0.1, 0.1, 0.5, 2.1, G + 0.06, -1.75, 'iron');
    for (const s of [-1, 1]) k.box(0.1, 0.22, 0.1, 2.1, G + 0.06, -1.75 + s * 0.22, 'iron');
    k.box(0.1, 0.08, 0.3, 2.1, G + 0.44, -1.75, 'iron');

    k.next(2.4); // the gallery and its railing
    k.oct(0.94, 0.74, 0.16, TX, GY, TZ, 'stone');
    k.oct(0.98, 0.98, 0.07, TX, GY + 0.16, TZ, 'iron', { edge: false });
    for (let i = 0; i < 8; i++) {
      const a = i * EIGHTH, b = a + EIGHTH / 2, r = 0.9 / Math.cos(EIGHTH / 2);
      k.box(0.05, 0.36, 0.05, TX + Math.cos(b) * r, GY + 0.23, TZ + Math.sin(b) * r, 'trim', { edge: false });
      for (const h of [0.4, 0.56]) k.box(0.045, 0.045, 0.76, TX + Math.cos(a) * 0.9, GY + h, TZ + Math.sin(a) * 0.9, 'trim', { ry: -a, edge: false });
    }

    // The lamp room, its roof, and the light itself.
    k.next(5);
    k.oct(0.52, 0.54, 0.18, TX, LY, TZ, 'white');
    k.oct(0.2, 0.24, 0.52, TX, LY + 0.18, TZ, 'lamp', { glow: 1.9 });
    k.oct(0.46, 0.46, 0.56, TX, LY + 0.18, TZ, 'glass', { glass: true });
    for (let i = 0; i < 8; i++) {
      const b = (i + 0.5) * EIGHTH;
      k.box(0.05, 0.58, 0.05, TX + Math.cos(b) * 0.5, LY + 0.18, TZ + Math.sin(b) * 0.5, 'trim', { edge: false });
    }
    k.oct(0.6, 0.64, 0.08, TX, LY + 0.74, TZ, 'roof3', { edge: true });
    k.oct(0.48, 0.58, 0.13, TX, LY + 0.82, TZ, 'roof');
    k.oct(0.3, 0.46, 0.14, TX, LY + 0.95, TZ, 'roof2');
    k.oct(0.12, 0.28, 0.15, TX, LY + 1.09, TZ, 'roof');
    k.box(0.14, 0.14, 0.14, TX, LY + 1.24, TZ, 'brass');
    k.box(0.035, 0.34, 0.035, TX, LY + 1.38, TZ, 'iron');
  },
};
