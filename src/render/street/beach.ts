// Chapter 2's house: a coral beach house on posts, because the sea has ideas too.
import { type Slope, G, type HouseSpec, frontDoor, pane, path, ridgeCaps, rnd, tiles } from './parts';

const X0 = -1.55, X1 = 1.05, Z0 = -3.85, Z1 = -1.6, P = G + 0.46, H = 1.46;
const CX = (X0 + X1) / 2, CZ = (Z0 + Z1) / 2, W = X1 - X0, D = Z1 - Z0;
/** Height of the ridge, and how steep the roof is. */
const RY = P + H + 0.98, TILT = 0.585;
const PALM_Z = -3.35;

export const beach: HouseSpec = {
  name: 'Coral',
  height: 3.7,
  door: [0.25, G, -1.4],
  halos: [
    { at: [-0.78, 1.4, Z1], size: 0.9, late: 0 }, { at: [0.25, 1.7, Z1], size: 0.7, late: 0.3 },
    { at: [1.08, 1.4, -2.7], size: 1.0, late: 0.55 }, { at: [CX, 2.35, Z1], size: 0.6, late: 0.85 },
  ],
  tones: {
    wall: ['#F9A58C', '#EE7F66', '#BC553F'],
    roof: ['#6FBDB5', '#4C9A93', '#326F6A'], roof2: ['#82CBC3', '#5AA8A1', '#3C7C77'], roof3: ['#5FADA6', '#418B85', '#2A625E'],
    trim: ['#FFFBF2', '#F4EBDB', '#CDBFA6'], pane: ['#7F9AA6', '#607E8B', '#475F6B'], door: ['#F7D06B', '#DDAF42', '#A67E24'],
    timber: ['#C9A277', '#A98156', '#7A5937'], board: ['#E4C79B', '#C6A473', '#97774A'], board2: ['#DABB8D', '#BB9866', '#8C6C41'],
    sand: ['#F5DFAE', '#DEC083', '#AF8F55'], red: ['#EC6552', '#D24636', '#9D2F22'], white: ['#FFFDF6', '#EFE8DA', '#C9BEA8'],
    teal: ['#58AFA8', '#3C8D87', '#276662'], brass: ['#F2CC5E', '#D2A437', '#9C7620'],
    leaf: ['#93C274', '#6DA355', '#4A7B3B'], leaf2: ['#7BB062', '#598E47', '#3C6A32'], bark: ['#C29B6B', '#A27A4E', '#755433'],
    slab: ['#F3E3C2', '#D8C294', '#AC9363'], slab2: ['#E8D4AC', '#CBB180', '#9F8552'], shell: ['#FFD9CC', '#F1B5A3', '#C48672'],
  },
  build(k) {
    k.next(3);
    for (const x of [X0 - 0.05, CX, X1 + 0.1]) {
      for (const z of [Z0 + 0.05, CZ, -1.0]) {
        k.box(0.2, 0.4, 0.2, x, G, z, 'timber');
        k.box(0.34, 0.08, 0.34, x, G - 0.01, z, 'slab');
      }
    }
    for (const z of [Z0 + 0.05, -1.0]) k.box(W + 0.4, 0.1, 0.12, CX, G + 0.32, z, 'timber', { edge: true });

    k.next(2);
    for (let i = 0; i < 11; i++) {
      k.box(W + 0.5, 0.06, 0.262, CX + (rnd(i) - 0.5) * 0.03, P - 0.06, Z0 - 0.02 + (i + 0.5) * 0.277, i % 2 ? 'board' : 'board2', { edge: i === 0 || i === 10 });
    }

    k.next(1);
    for (let i = 0; i < 3; i++) k.box(0.9, 0.09, 0.22, 0.25, G + 0.04 + i * 0.13, -0.42 - i * 0.16, i % 2 ? 'board2' : 'board', { edge: true });
    path(k, 0.25, -0.34);

    k.next(2).box(W, H, 0.14, CX, P, Z0 + 0.07, 'wall', { pat: 'lying' });

    // A palm: a trunk of blocks that leans a little, and flat leaves.
    k.next(2);
    let px = 1.78, py = G;
    for (let i = 0; i < 8; i++) {
      const s = 0.24 - i * 0.011;
      k.box(s, 0.34, s, px, py, PALM_Z, i % 2 ? 'bark' : 'timber', { rz: -0.03 * i });
      px += 0.012 * i;
      py += 0.315;
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2, c = Math.cos(a), s = Math.sin(a), tone = i % 2 ? 'leaf' : 'leaf2';
      k.box(0.74, 0.06, 0.24, px + c * 0.36, py - 0.02, PALM_Z - s * 0.36, tone, { ry: a, rz: -0.18, edge: i % 2 === 0 });
      k.box(0.52, 0.05, 0.18, px + c * 0.9, py - 0.24, PALM_Z - s * 0.9, tone, { ry: a, rz: -0.72 });
    }
    for (const [a, b] of [[0.12, 0.1], [-0.12, 0.08], [0.02, -0.14]]) k.box(0.15, 0.15, 0.15, px + a, py - 0.16, PALM_Z + b, 'bark');

    k.next(2).box(0.14, H, D - 0.28, X0 + 0.07, P, CZ, 'wall', { pat: 'lying' });

    k.next(2).box(0.14, H, D - 0.28, X1 - 0.07, P, CZ, 'wall', { pat: 'lying' });
    pane(k, 'r', [X1, P + 0.56, -2.7], 0.98, 0.6, 0.55, [2, 0]);

    k.next(2.4).box(W, H, 0.14, CX, P, Z1 - 0.07, 'wall', { pat: 'lying' });
    pane(k, 'f', [-0.78, P + 0.56, Z1], 0.72, 0.6, 0);
    frontDoor(k, [0.25, P, Z1], 0.7, 1.28, 0.3);
    for (const x of [X0, X1]) k.box(0.13, H, 0.13, x, P, Z1, 'trim', { edge: false });

    // A parasol, and somewhere to sit under it.
    k.next(1.6);
    k.box(0.06, 1.35, 0.06, 1.72, G, -0.95, 'trim');
    k.oct(0.4, 0.66, 0.14, 1.72, G + 1.2, -0.95, 'red');
    k.oct(0.14, 0.4, 0.13, 1.72, G + 1.34, -0.95, 'white', { edge: false });
    k.box(0.08, 0.1, 0.08, 1.72, G + 1.47, -0.95, 'red');
    k.box(0.42, 0.06, 0.62, 1.5, G + 0.2, -0.62, 'teal');
    k.box(0.42, 0.5, 0.06, 1.5, G + 0.2, -0.95, 'teal', { rx: -0.35 });
    for (const z of [-0.4, -0.85]) k.box(0.4, 0.2, 0.05, 1.5, G, z, 'timber');

    k.next(1.4);
    for (const x of [X0 - 0.1, X1 + 0.12]) k.box(0.1, 1.5, 0.1, x, P, -0.98, 'trim', { edge: true });
    for (const y of [0.22, 0.44]) {
      k.box(1.28, 0.05, 0.05, -0.92, P + y, -0.98, 'trim', { edge: false });
      k.box(0.05, 0.05, 0.6, X1 + 0.12, P + y, -1.3, 'trim');
    }
    for (let i = 0; i < 5; i++) k.box(0.05, 0.44, 0.05, -1.4 + i * 0.25, P, -0.98, 'trim');

    k.next(1); // a surfboard against the wall
    k.slice([[-0.17, 0], [0.17, 0], [0.25, 0.4], [0.25, 1.2], [0.12, 1.55], [-0.12, 1.55], [-0.25, 1.2], [-0.25, 0.4]], 0.07, 1.4, G + 0.02, -2.1, 'white', { ry: Math.PI / 2 });
    k.box(0.02, 1.5, 0.1, 1.44, G + 0.04, -2.1, 'red', { edge: false });

    k.next(1); // a lifebelt by the door
    k.ring(0.2, 0.065, -0.24, P + 1.0, Z1 + 0.06, 'white');
    for (let i = 0; i < 4; i++) {
      const a = (i + 0.5) * (Math.PI / 2);
      k.box(0.11, 0.11, 0.15, -0.24 + Math.cos(a) * 0.2, P + 0.945 + Math.sin(a) * 0.2, Z1 + 0.06, 'red', { rz: a });
    }

    // A sandcastle: every brick starts somewhere.
    k.next(1.2);
    k.box(0.62, 0.2, 0.5, -1.55, G, -0.5, 'sand');
    for (const x of [-1.8, -1.3]) {
      for (const z of [-0.68, -0.32]) {
        k.box(0.17, 0.36, 0.17, x, G, z, 'sand');
        k.box(0.22, 0.05, 0.22, x, G + 0.36, z, 'sand');
      }
    }
    k.box(0.2, 0.42, 0.2, -1.55, G, -0.5, 'sand');
    k.box(0.025, 0.26, 0.025, -1.55, G + 0.42, -0.5, 'timber');
    k.box(0.14, 0.09, 0.02, -1.48, G + 0.59, -0.5, 'red');

    k.next(0.8);
    k.oct(0.12, 0.09, 0.2, -0.85, G, -0.35, 'teal');
    k.box(0.16, 0.06, 0.12, -0.6, G, -0.28, 'shell');
    k.box(0.1, 0.05, 0.1, -1.0, G, -0.16, 'shell');

    // The roof, gable to the sea.
    k.next(5);
    const hw = W / 2;
    k.slice([[-hw, 0], [hw, 0], [0, 0.86]], 0.14, CX, P + H, Z1 - 0.07, 'wall', { pat: 'lying' });
    k.oct(0.2, 0.2, 0.05, CX, P + H + 0.3, Z1 + 0.02, 'pane', { glow: 1.85, rx: Math.PI / 2 });
    k.ring(0.23, 0.045, CX, P + H + 0.325, Z1 + 0.03, 'trim');
    const slope: Slope = {
      to: 'x', from: Z0 - 0.15, until: Z1 + 0.68, ridge: [RY, CX], run: 1.56, rise: 1.02, rows: 6, cols: 11,
      tones: ['roof', 'roof', 'roof2', 'roof3'], seed: 400,
    };
    tiles(k, slope);
    tiles(k, { ...slope, far: true, seed: 1300 });
    ridgeCaps(k, 'x', Z0 - 0.15, Z1 + 0.68, RY, CX, 9, ['roof', 'roof2']);
    for (const s of [-1, 1]) k.box(1.86, 0.15, 0.06, CX + s * 0.78, RY - 0.58, Z1 + 0.71, 'trim', { rz: -s * TILT, edge: false });
    // A fish that knows which way the wind is.
    k.box(0.05, 0.5, 0.05, CX, RY + 0.08, Z1 + 0.6, 'trim');
    k.box(0.36, 0.16, 0.04, CX + 0.18, RY + 0.4, Z1 + 0.6, 'brass');
    k.box(0.1, 0.26, 0.04, CX + 0.02, RY + 0.35, Z1 + 0.6, 'brass');
  },
};
