// Chapter 3's house: a mint greenhouse. The only one you can see into once it is done.
import { G, GREEN, type HouseSpec, bush, path, ringOfBricks, rnd } from './parts';

const X0 = -1.6, X1 = 1.45, Z0 = -3.85, Z1 = -1.5, Y = G + 0.1;
/** Height of the brick base, and of the walls. */
const B = 0.5, H = 1.74, TOP = Y + H;
const CX = (X0 + X1) / 2, CZ = (Z0 + Z1) / 2, W = X1 - X0, D = Z1 - Z0;
/** Frame bars, the ridge, and how steep the roof is. */
const T = 0.09, RY = TOP + 0.94, TILT = 0.68;

export const greenhouse: HouseSpec = {
  name: 'Mint',
  height: 3.3,
  door: [0, G, -1.4],
  halos: [
    { at: [-0.85, 1.35, -2.4], size: 1.5, late: 0 }, { at: [0.75, 1.4, -2.4], size: 1.5, late: 0.35 }, { at: [0, 2.1, -2.6], size: 1.6, late: 0.7 },
  ],
  tones: {
    ...GREEN,
    frame: ['#FAFFF8', '#DDF0E0', '#A9CBB4'], glass: ['#E2FFF0', '#C3F0DA', '#9AD5BC'],
    brick: ['#D99A74', '#C17C56', '#8F5436'], brick2: ['#E3AB87', '#CC8C66', '#9B6041'], stone: ['#EDE6D2', '#D3C9AE', '#A69B7C'],
    timber: ['#B98D5C', '#987044', '#6D4D2C'], board: ['#D9B585', '#BB9463', '#8E6C41'], pot: ['#E08A5E', '#C66D43', '#93492A'],
    soil: ['#7C5A42', '#644632', '#473022'], red: ['#EE6450', '#D44636', '#9E2E22'], lemon: ['#FFE36B', '#F0C63F', '#BC9422'],
    pale: ['#B7DB8C', '#95BE6B', '#6A9249'], slab: ['#F4EEDC', '#D9D0B5', '#AEA384'], slab2: ['#E7DFC7', '#CABF9F', '#9E9371'],
    tin: ['#BFD0D2', '#9BB0B4', '#718589'], brass: ['#F2CC5E', '#D2A437', '#9C7620'], pink: ['#F7B3C2', '#E58CA0', '#B4637A'],
    bulb: ['#E9DDB4', '#D2C08A', '#A39160'],
  },
  build(k) {
    const post = (x: number, z: number, h = H - B, from = Y + B) => k.box(T, h, T, x, from, z, 'frame', { edge: false });
    const sheet = { glass: true, edge: true };

    k.next(3);
    ringOfBricks(k, X0, X1, Z0, Z1, G - 0.02, 0.17, ['brick', 'brick', 'brick2']);
    k.box(W - 0.4, 0.1, D - 0.4, CX, G, CZ, 'soil', { edge: false });
    k.box(0.62, 0.04, D - 0.4, 0, G + 0.1, CZ, 'slab2');

    k.next(1.6);
    path(k, 0, -1.45);

    k.next(2.4); // low brick walls with a gap for the door
    const low = (w: number, d: number, x: number, z: number) => {
      k.box(w, B, d, x, Y, z, 'brick', { pat: 'brick' });
      k.box(w + (w < d ? 0.06 : 0), 0.06, d + (w < d ? 0 : 0.06), x, Y + B - 0.02, z, 'stone', { edge: false });
    };
    low(W, 0.2, CX, Z0 + 0.1);
    low(-0.42 - X0, 0.2, (X0 - 0.42) / 2, Z1 - 0.1);
    low(X1 - 0.42, 0.2, (X1 + 0.42) / 2, Z1 - 0.1);
    for (const x of [X0 + 0.1, X1 - 0.1]) low(0.2, D - 0.4, x, CZ);

    k.next(1.2); // a raised bed of salad
    k.box(0.9, 0.26, 0.5, -1.5, G, -0.62, 'timber', { pat: 'lying', edge: true });
    k.box(0.8, 0.04, 0.4, -1.5, G + 0.24, -0.62, 'soil');
    for (let i = 0; i < 6; i++) {
      const x = -1.78 + (i % 3) * 0.28, z = -0.72 + Math.floor(i / 3) * 0.2;
      k.box(0.17, 0.11, 0.15, x, G + 0.27, z, i % 2 ? 'pale' : 'leaf');
      k.box(0.09, 0.07, 0.08, x, G + 0.38, z, 'pale');
    }

    k.next(1.6); // tomatoes on canes, down the left side
    k.box(0.5, 0.2, 1.7, -1.12, Y, CZ, 'timber');
    for (let i = 0; i < 4; i++) {
      const z = CZ - 0.66 + i * 0.44;
      k.box(0.03, 1.1, 0.03, -1.12, Y + 0.2, z, 'board', { edge: false });
      for (let j = 0; j < 4; j++) {
        k.box(0.3 - j * 0.04, 0.14, 0.28 - j * 0.03, -1.12 + (rnd(i * 4 + j) - 0.5) * 0.12, Y + 0.3 + j * 0.23, z, j % 2 ? 'leaf' : 'leaf2');
        k.box(0.09, 0.09, 0.09, -0.98 + rnd(i + j) * 0.05, Y + 0.34 + j * 0.22, z + 0.12, 'red');
      }
    }

    k.next(2); // back
    for (let i = 0; i <= 4; i++) post(X0 + 0.1 + (i / 4) * (W - 0.2), Z0 + 0.1);
    k.box(W, T, T, CX, TOP - T, Z0 + 0.1, 'frame', { edge: true });
    k.box(W - 0.2, H - B - 0.06, 0.03, CX, Y + B, Z0 + 0.1, 'glass', sheet);

    k.next(1.2); // a water butt, because it will rain
    k.box(0.56, 0.62, 0.56, 1.98, G, -2.3, 'timber', { pat: 'upright', edge: true });
    for (const y of [0.1, 0.44]) k.box(0.6, 0.06, 0.6, 1.98, G + y, -2.3, 'tin');
    k.box(0.44, 0.03, 0.44, 1.98, G + 0.6, -2.3, 'glass');

    const sideFrame = (x: number) => {
      for (const z of [Z0 + 0.68, Z0 + 1.2, Z0 + 1.72]) post(x, z);
      k.box(T, T, D, x, TOP - T, CZ, 'frame', { edge: true });
      k.box(0.03, H - B - 0.06, D - 0.2, x, Y + B, CZ, 'glass', sheet);
    };
    k.next(2);
    sideFrame(X0 + 0.1);

    k.next(1.5); // a bench of pots on the right, one of them with ambitions
    k.box(0.5, 0.07, 1.7, 1.02, Y + 0.5, CZ, 'board', { edge: true });
    for (const z of [CZ - 0.7, CZ + 0.7]) k.box(0.4, 0.5, 0.08, 1.02, Y, z, 'timber');
    for (let i = 0; i < 4; i++) {
      const z = CZ - 0.62 + i * 0.42, y = Y + 0.57;
      k.box(0.22, 0.18, 0.22, 1.02, y, z, 'pot');
      if (i === 2) {
        k.box(0.06, 0.4, 0.06, 1.02, y + 0.18, z, 'leaf2');
        k.box(0.42, 0.06, 0.16, 1.02, y + 0.51, z, 'leaf', { rz: 0.25 });
        k.box(0.16, 0.06, 0.42, 1.02, y + 0.59, z, 'leaf', { rx: 0.25 });
      } else {
        k.box(0.24, 0.16 + 0.14 * rnd(i), 0.24, 1.02, y + 0.18, z, i % 2 ? 'leaf' : 'pale');
        k.box(0.09, 0.09, 0.09, 1.06, y + 0.38 + 0.1 * rnd(i), z + 0.06, i ? 'pink' : 'lemon');
      }
    }

    k.next(2);
    sideFrame(X1 - 0.1);

    k.next(1.4); // a lemon tree in a pot
    k.box(0.42, 0.34, 0.42, 1.15, G, -0.75, 'pot', { edge: true });
    k.box(0.48, 0.07, 0.48, 1.15, G + 0.32, -0.75, 'pot');
    k.box(0.08, 0.5, 0.08, 1.15, G + 0.38, -0.75, 'bark');
    k.box(0.6, 0.34, 0.56, 1.15, G + 0.76, -0.75, 'leaf2', { edge: true });
    k.box(0.46, 0.24, 0.44, 1.12, G + 1.1, -0.73, 'leaf');
    for (const [a, b, c] of [[0.31, 0.9, 0.1], [0.1, 0.84, 0.29], [-0.16, 1.0, 0.29], [0.31, 1.0, -0.16], [0.12, 1.16, 0.22]]) {
      k.box(0.1, 0.11, 0.1, 1.15 + a, G + b, -0.75 + c, 'lemon');
    }

    k.next(2.2); // front, and the door
    const z = Z1 - 0.1;
    for (const x of [X0 + 0.1, X0 + 0.65, -0.44, 0.44, X1 - 0.58, X1 - 0.1]) post(x, z);
    k.box(W, T, T, CX, TOP - T, z, 'frame', { edge: true });
    for (const [a, b] of [[X0 + 0.1, -0.44], [0.44, X1 - 0.1]]) k.box(b - a, H - B - 0.06, 0.03, (a + b) / 2, Y + B, z, 'glass', sheet);
    for (const x of [-0.36, 0.36]) k.box(0.08, 1.46, 0.08, x, Y, z + 0.03, 'frame', { edge: false });
    for (const y of [0, 0.62, 1.38]) k.box(0.72, 0.09, 0.07, 0, Y + y, z + 0.03, 'frame', { edge: false });
    k.box(0.64, 1.3, 0.03, 0, Y + 0.08, z + 0.03, 'glass', sheet);
    k.box(0.06, 0.14, 0.06, 0.28, Y + 0.78, z + 0.09, 'brass');

    k.next(0.9); // a watering can
    k.oct(0.15, 0.17, 0.26, -0.72, G, -0.95, 'tin');
    k.box(0.05, 0.05, 0.3, -0.72, G + 0.16, -0.7, 'tin', { rx: -0.6 });
    k.box(0.12, 0.05, 0.05, -0.72, G + 0.27, -0.54, 'tin');
    k.box(0.05, 0.2, 0.22, -0.72, G + 0.22, -1.04, 'tin');

    k.next(0.9);
    bush(k, 2.02, -3.5, 0.62, 'pink');
    bush(k, 2.1, -0.5, 0.36);

    // Ridge, rafters, and a string of bulbs waiting for somebody to find the plug.
    k.next(2);
    k.box(W + 0.06, 0.11, 0.11, CX, RY - 0.06, CZ, 'frame', { edge: true });
    for (let i = 0; i <= 5; i++) {
      const x = X0 + 0.1 + (i / 5) * (W - 0.2);
      for (const s of [-1, 1]) k.box(0.07, 0.07, 1.46, x, TOP + 0.42, CZ + s * 0.57, 'frame', { rx: s * TILT, edge: i % 5 === 0 });
    }
    for (const x of [X0 + 0.1, X1 - 0.1]) post(x, CZ, 0.9, TOP - 0.04);
    for (let i = 0; i < 8; i++) {
      k.box(0.09, 0.11, 0.09, X0 + 0.35 + i * 0.335, TOP + 0.08 - 0.1 * Math.sin(((i + 0.5) / 8) * Math.PI), CZ + 0.75, 'bulb', { glow: 1 + i * 0.1 });
    }

    k.next(5); // the glass over it all
    for (const s of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const w = (W - 0.2) / 5;
        k.box(w - 0.07, 0.035, 1.5, X0 + 0.1 + (i + 0.5) * w, TOP + 0.47, CZ + s * 0.59, 'glass', { rx: s * TILT, glass: true, edge: s > 0 });
      }
    }
    k.slice([[-D / 2 + 0.1, 0], [D / 2 - 0.1, 0], [0, 0.9]], 0.03, X1 - 0.1, TOP, CZ, 'glass', { ry: Math.PI / 2, glass: true });
    for (const d of [0.34, 0.7]) k.box(W, 0.05, 0.05, CX, RY - d + 0.05, CZ + d * 1.24, 'frame', { rx: TILT, edge: false });
    for (let i = 0; i < 12; i++) k.box(W / 12 - 0.015, 0.1, 0.18, X0 + (i + 0.5) * (W / 12), RY + 0.03, CZ, 'frame');
    for (const x of [X0 + 0.02, X1 - 0.02]) {
      k.box(0.1, 0.22, 0.1, x, RY + 0.12, CZ, 'frame');
      k.box(0.17, 0.12, 0.17, x, RY + 0.34, CZ, 'brass');
    }
  },
};
