// Chapter 1's house: a mustard cottage with a proper chimney.
import { type Slope, G, GREEN, type HouseSpec, bush, flowers, frontDoor, pane, path, pickets, ridgeCaps, ringOfBricks, tiles, tree } from './parts';

const X0 = -1.5, X1 = 1.25, Z0 = -3.9, Z1 = -1.5, Y = G + 0.2, H = 1.72;
const CX = (X0 + X1) / 2, CZ = (Z0 + Z1) / 2, W = X1 - X0, D = Z1 - Z0;
/** Height of the ridge, and how steep the roof is. */
const RY = Y + H + 1.2, TILT = 0.735;

export const cottage: HouseSpec = {
  name: 'Mustard',
  height: 4.0,
  door: [0.35, G, -1.4],
  halos: [
    { at: [-0.75, 1.25, Z1], size: 0.95, late: 0 }, { at: [0.35, 1.5, Z1], size: 0.7, late: 0.3 },
    { at: [1.32, 1.3, -2.65], size: 0.95, late: 0.5 }, { at: [1.32, 2.4, CZ], size: 0.6, late: 0.85 },
  ],
  smoke: [0.72, 3.95, -3.25],
  tones: {
    ...GREEN,
    wall: ['#F7DE8E', '#EBBF4B', '#BF8F2A'],
    roof: ['#C8643C', '#AA4C2C', '#7C331C'], roof2: ['#D67A4C', '#B65A35', '#883E22'], roof3: ['#B9552F', '#9B4224', '#702C16'],
    brick: ['#D98A63', '#C06A45', '#8E4629'], brick2: ['#E39C76', '#CB7A54', '#995133'], stone: ['#E9DDC2', '#CFC09E', '#A08F6C'],
    trim: ['#FFF8E6', '#F3E6C6', '#CFBC92'], pane: ['#7E9A96', '#5F7E7C', '#466361'], door: ['#3F8580', '#2E6C69', '#1F4F4E'],
    timber: ['#B5854F', '#946638', '#6B4725'], board: ['#DDB37A', '#C0925A', '#946B3C'],
    slab: ['#EFE4CB', '#D3C4A2', '#A8976F'], slab2: ['#E2D4B4', '#C5B38D', '#9A885F'],
    fence: ['#FFFAEC', '#EFE5CB', '#C9BA94'], brass: ['#F2CC5E', '#D2A437', '#9C7620'], red: ['#E8604C', '#CF4233', '#9C2C20'],
    pink: ['#F6A8A0', '#E2827B', '#B25C56'], rug: ['#5E9C97', '#437F7B', '#2E5F5C'],
  },
  build(k) {
    // A ring of bricks in the grass: already somebody's plan.
    k.next(3);
    ringOfBricks(k, X0, X1, Z0, Z1, G - 0.02, 0.22, ['brick', 'brick', 'brick2']);
    k.box(W - 0.4, 0.14, D - 0.4, CX, G, CZ, 'stone', { edge: false });

    k.next(2);
    path(k, 0.35, -1.4);
    k.box(1.0, 0.13, 0.16, 0.35, G, -1.43, 'stone', { edge: true });

    // Inside: boards, a rug, and a table laid for one. Under the roof later, but you'll know.
    k.next(1.5);
    k.box(W - 0.44, 0.05, D - 0.44, CX, Y - 0.07, CZ, 'board', { edge: true });
    k.box(1.0, 0.02, 0.8, -0.5, Y - 0.02, -2.5, 'rug');
    k.box(0.5, 0.34, 0.5, -0.5, Y, -2.5, 'timber');
    k.box(0.16, 0.1, 0.16, -0.5, Y + 0.34, -2.5, 'red');

    k.next(2).box(W, H, 0.2, CX, Y, Z0 + 0.1, 'wall', { pat: 'brick' });

    // The letterbox goes up early. Optimism.
    k.next(1);
    k.box(0.07, 0.62, 0.07, 1.02, G, -0.42, 'timber');
    k.box(0.22, 0.2, 0.36, 1.02, G + 0.6, -0.4, 'red');
    k.box(0.03, 0.2, 0.05, 1.15, G + 0.72, -0.44, 'brass');

    k.next(2).box(0.2, H, D - 0.4, X0 + 0.1, Y, CZ, 'wall', { pat: 'brick' });

    k.next(2).box(0.2, H, D - 0.4, X1 - 0.1, Y, CZ, 'wall', { pat: 'brick' });
    pane(k, 'r', [X1, Y + 0.62, -2.65], 0.82, 0.72, 0.5);

    k.next(1.5);
    tree(k, 1.95, -3.55, 2.3, 0.8);

    k.next(2).box(1.42, H, 0.2, X0 + 0.71, Y, Z1 - 0.1, 'wall', { pat: 'brick' });
    pane(k, 'f', [-0.75, Y + 0.62, Z1], 0.78, 0.72, 0);

    k.next(2).box(W - 1.42, H, 0.2, X1 - (W - 1.42) / 2, Y, Z1 - 0.1, 'wall', { pat: 'brick' });
    frontDoor(k, [0.35, Y, Z1], 0.74, 1.36, 0.3);

    k.next(1.5);
    pickets(k, -1.75, -0.12, -0.16);
    pickets(k, 0.82, 2.28, -0.16);

    // Gables, and the beams between them.
    k.next(2);
    for (const x of [X0 + 0.1, X1 - 0.1]) k.slice([[-D / 2, 0], [D / 2, 0], [0, 1.1]], 0.2, x, Y + H, CZ, 'wall', { ry: Math.PI / 2, pat: 'brick' });
    pane(k, 'r', [X1, Y + H + 0.24, CZ], 0.36, 0.38, 0.85);
    k.box(W - 0.3, 0.12, 0.12, CX, Y + H + 0.02, CZ, 'timber');
    for (const x of [-0.9, -0.1]) k.box(0.1, 0.1, D - 0.3, x, Y + H - 0.04, CZ, 'timber');

    k.next(2);
    k.box(0.46, 3.3, 0.46, 0.72, Y, -3.25, 'brick', { pat: 'brick' });
    k.box(0.58, 0.12, 0.58, 0.72, Y + 3.3, -3.25, 'stone');
    k.box(0.3, 0.16, 0.3, 0.72, Y + 3.42, -3.25, 'brick2');

    k.next(1);
    for (const s of [-1, 1]) k.box(0.2, 0.84, 0.06, -0.75 + s * 0.58, Y + 0.56, Z1 + 0.04, 'door', { pat: 'lying' });
    k.box(0.98, 0.17, 0.2, -0.75, Y + 0.34, Z1 + 0.14, 'timber');
    flowers(k, -1.2, -0.3, Y + 0.5, Z1 + 0.15, ['red', 'pink', 'brass'], 7);

    k.next(0.8);
    bush(k, -1.95, -1.15, 0.5, 'pink');

    // A bench on the sunny side, with a pot that got there first.
    k.next(1);
    k.box(0.34, 0.06, 1.0, 1.62, G + 0.28, -2.45, 'board');
    for (const z of [-2.85, -2.05]) k.box(0.28, 0.28, 0.08, 1.62, G, z, 'timber');
    k.box(0.2, 0.16, 0.2, 1.62, G + 0.34, -2.75, 'brick2');
    k.box(0.22, 0.2, 0.22, 1.62, G + 0.5, -2.75, 'leaf');

    k.next(5);
    const slope: Slope = {
      to: 'z', from: X0 - 0.2, until: X1 + 0.2, ridge: [RY, CZ], run: 1.42, rise: 1.28, rows: 6, cols: 11,
      tones: ['roof', 'roof', 'roof2', 'roof3'],
    };
    tiles(k, slope);
    tiles(k, { ...slope, far: true, seed: 1300 });
    ridgeCaps(k, 'z', X0 - 0.2, X1 + 0.2, RY, CZ, 8, ['roof', 'roof2']);
    for (const s of [-1, 1]) k.box(0.05, 0.14, 1.9, X1 + 0.17, RY - 0.74, CZ + s * 0.7, 'trim', { rx: s * TILT, edge: false });
  },
};
