// The rosettes: which deed is of which kind, how hard it was, and the picture on its disc. Cut from the same
// few large solid shapes as the levels' (badgeCuts.ts), and no more than three colours either.
import type { Grade, Kind } from './badgeArt';
import { type Block, HALF_HEART, type Piece, type Point, arc, both, box, disc, flipped, heart, moved, oval, strip, turned, wedge } from './badgeCuts';

const cream = (at: Block['at'], more: Partial<Block> = {}): Block => ({ paint: 'c', at, ...more });
const yellow = (at: Block['at'], up = 0.05, more: Partial<Block> = {}): Block => ({ paint: 'y', at, up, ...more });
const red = (at: Block['at'], up = 0.05, more: Partial<Block> = {}): Block => ({ paint: 'r', at, up, ...more });
const gap = (at: Block['at'], up: number): Block => ({ paint: 'field', at, up });

/** Where a heart breaks, from the dip down to the tip. */
const BREAK: readonly Point[] = [[0.06, 0.04], [-0.06, -0.08], [0.05, -0.2]];
const MENDED = [...HALF_HEART, ...BREAK];
const SPARKLE = (x: number, y: number, r: number): Point[] => Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4, k = i % 2 ? 0.27 * r : r;
  return [x + Math.sin(-a) * k, y + Math.cos(a) * k];
});

export interface Deed {
  grade: Grade;
  kind: Kind;
  art: readonly Piece[];
  /** Pictures that are narrower at the foot have room to be larger: a disc is round. */
  size?: number;
}
const DEEDS: Readonly<Record<string, Deed>> = {
  'first-roll': { // a die, and the lowest roll there is
    grade: 'everyday', kind: 'skill',
    size: 1.16,
    art: [{ solid: 'die', at: [0, -0.36], size: 0.56 }],
  },
  'lemming': { // looking over the edge
    grade: 'hard', kind: 'stubborn',
    art: [
      cream([[-0.54, -0.4], [0.06, -0.4], [0, -0.24], [0.12, -0.12], [-0.54, -0.12]]),
      yellow([[-0.42, -0.11], [0.04, -0.11], [0.1, -0.04], [0.24, -0.05], [0.33, 0.02], [0.28, 0.12], [0.18, 0.23], [0.04, 0.27], ...arc(-0.16, -0.02, 0.28, 70, 170, 8)], 0.04),
      yellow(disc(0.03, 0.27, 0.065, 14), 0.08),
      cream(box(0.2, -0.13, 0.27, -0.04)),
      gap(disc(0.2, 0.1, 0.034, 12), 0.055),
    ],
  },
  'glassblower': { // a pipe and a bubble
    grade: 'hard', kind: 'making',
    size: 1.16,
    art: [
      cream(strip([[-0.38, 0.31], [0.04, 0]], 0.09), { up: 0.04 }),
      { paint: 's', at: disc(0.18, -0.12, 0.28), bevel: 0.05, up: 0.06 },
      cream(wedge(0.18, -0.12, 0.13, 0.19, 100, 165, 6), { up: 0.08 }),
    ],
  },
  'butterfingers': { // butter
    grade: 'everyday', kind: 'stubborn',
    art: [
      yellow(box(-0.4, -0.2, 0.12, 0.16), 0.06),
      yellow(turned(box(0.18, -0.2, 0.28, 0.16), -14, 0.28, -0.2), 0.06),
      cream([[-0.4, -0.36], [0.4, -0.36], [0.54, -0.22], [-0.54, -0.22]]),
    ],
  },
  'ambidextrous': { // left, right
    grade: 'hard', kind: 'skill',
    art: [
      cream(box(-0.48, -0.28, -0.03, 0.28), { cut: [[[-0.36, -0.18], [-0.13, -0.18], [-0.13, -0.09], [-0.26, -0.09], [-0.26, 0.18], [-0.36, 0.18]]] }),
      yellow(box(0.03, -0.28, 0.48, 0.28), 0, { cut: [[[0.15, -0.18], [0.24, -0.18], [0.24, -0.06], [0.27, -0.06], [0.31, -0.18], [0.41, -0.18], [0.36, -0.04], [0.4, 0.02], [0.4, 0.13], [0.35, 0.18], [0.15, 0.18]]] }),
      yellow(box(0.24, 0.03, 0.315, 0.1), 0),
    ],
  },
  'bridge-troll': { // he lives there
    grade: 'hard', kind: 'stubborn',
    art: [
      cream([[-0.54, -0.36], [-0.37, -0.36], [-0.37, -0.1], ...arc(0, -0.1, 0.37, 180, 0, 16), [0.37, -0.36], [0.54, -0.36], [0.54, 0.4], [-0.54, 0.4]]),
      ...both(yellow([[0.04, -0.13], [0.08, -0.2], [0.17, -0.22], [0.25, -0.16], [0.27, -0.02]], 0)),
      ...both(gap(disc(0.14, -0.14, 0.035, 12), 0.02)),
    ],
  },
  'speed-brick': { // a stopwatch
    grade: 'hard', kind: 'skill',
    size: 1.16,
    art: [
      cream(disc(0, -0.07, 0.36, 32), { cut: [disc(0, -0.07, 0.26, 32)] }),
      cream(box(-0.045, 0.27, 0.045, 0.36)),
      cream(box(-0.11, 0.34, 0.11, 0.43), { up: 0.04 }),
      cream(turned(box(-0.05, 0.27, 0.05, 0.39), -42, 0, -0.07)),
      red([[0, -0.07], ...arc(0, -0.07, 0.21, 10, 90, 8)], 0.02),
    ],
  },
  'monk': { // not asking
    grade: 'hard', kind: 'skill',
    size: 1.16,
    art: [
      cream(disc(0, 0.25, 0.15, 24), { up: 0.05 }),
      yellow([[-0.22, -0.22], [0.22, -0.22], [0.24, 0], [0.15, 0.1], [-0.15, 0.1], [-0.24, 0]], 0),
      yellow([[-0.46, -0.38], [0.46, -0.38], [0.5, -0.3], [0.28, -0.16], [-0.28, -0.16], [-0.5, -0.3]], 0.06),
      cream(oval(0, -0.15, 0.12, 0.06, 16), { up: 0.09 }),
    ],
  },
  'night-owl': {
    grade: 'everyday', kind: 'daily',
    size: 1.16,
    art: [
      cream([[-0.24, -0.4], [0.24, -0.4], [0.37, -0.24], [0.38, 0.2], [0.42, 0.44], [0.2, 0.31], [-0.2, 0.31], [-0.42, 0.44], [-0.38, 0.2], [-0.37, -0.24]]),
      ...both(yellow(disc(0.175, 0.09, 0.165, 24), 0.05)),
      ...both(gap(disc(0.165, 0.09, 0.075, 18), 0.065)),
      yellow([[0, -0.2], [0.07, -0.06], [-0.07, -0.06]], 0.06),
    ],
  },
  'regular': { // the usual
    grade: 'hard', kind: 'daily',
    size: 1.16,
    art: [
      cream([[-0.28, -0.4], [0.16, -0.4], [0.24, -0.3], [0.24, 0.08], [-0.36, 0.08], [-0.36, -0.3]], { up: 0.05 }),
      cream(wedge(0.24, -0.13, 0.09, 0.17, -90, 90, 12)),
      ...[-0.2, 0.06].map((x) => yellow(strip([[x, 0.15], [x + 0.05, 0.22], [x, 0.3], [x + 0.05, 0.38]], 0.075), 0)),
    ],
  },
  'architect': { // a set square and a pencil
    grade: 'everyday', kind: 'making',
    art: [
      cream([[-0.46, -0.4], [0.22, -0.4], [-0.46, 0.4]], { cut: [[[-0.35, -0.29], [-0.02, -0.29], [-0.35, 0.1]]] }),
      ...[yellow(box(0.2, -0.16, 0.34, 0.42)), cream([[0.2, -0.17], [0.27, -0.36], [0.34, -0.17]], { up: 0.05 })].map((b) => ({ ...b, at: turned(b.at, -16, 0.27, 0) })),
    ],
  },
  'couples-therapy': { // a heart, mended
    grade: 'hard', kind: 'making',
    size: 1.16,
    art: [
      red(turned(moved(MENDED, 0.03, 0, 1.02), -4), 0),
      red(turned(moved([...flipped(HALF_HEART), ...[...BREAK].reverse()], -0.03, 0, 1.02), 4), 0),
      cream(turned([...arc(0.2, 0, 0.085, -90, 90, 8), ...arc(-0.2, 0, 0.085, 90, 270, 8)], 24), { up: 0.06 }),
      cream(turned(box(-0.085, -0.08, 0.085, 0.08), 24), { up: 0.085 }),
    ],
  },
  'nine-lives': { // a cat
    grade: 'hard', kind: 'stubborn',
    size: 1.16,
    art: [
      cream([[-0.2, -0.38], [0.2, -0.38], [0.38, -0.2], [0.4, 0.06], [0.38, 0.42], [0.16, 0.24], [-0.16, 0.24], [-0.38, 0.42], [-0.4, 0.06], [-0.38, -0.2]]),
      ...both(gap(turned(oval(0.18, 0.02, 0.085, 0.06, 16), 24, 0.18, 0.02), 0.02)),
      red([[0, -0.2], [0.07, -0.11], [-0.07, -0.11]], 0.04),
    ],
  },
  'spotless': { // so clean it shines
    grade: 'rare', kind: 'skill',
    size: 1.16,
    art: [cream(SPARKLE(-0.08, 0, 0.44), { up: 0.04 }), yellow(SPARKLE(0.33, -0.25, 0.18), 0.04)],
  },
  'good-brick': { // a brick, and how you feel about it
    grade: 'everyday', kind: 'making',
    size: 1.16,
    art: [
      { solid: 'brick', at: [0, -0.42], size: 0.36, lean: 90 },
      cream(heart(0, 0.23, 0.52)),
    ],
  },
  'tourist': { // a camera
    grade: 'everyday', kind: 'making',
    art: [
      cream([[-0.5, -0.36], [0.5, -0.36], [0.5, 0.2], [0.22, 0.2], [0.15, 0.32], [-0.15, 0.32], [-0.22, 0.2], [-0.5, 0.2]]),
      gap(disc(0, -0.08, 0.22), 0.05),
      { paint: 's', at: disc(0, -0.08, 0.14), up: 0.09, bevel: 0.03 },
      { paint: 's', at: box(0.34, 0.06, 0.43, 0.13), up: 0.03 },
    ],
  },
  'hat-trick': { // and the rabbit
    grade: 'hard', kind: 'daily',
    size: 1.16,
    art: [
      ...([[-0.1, 8], [0.1, -14]] as const).map(([x, d]) => cream(turned(oval(x, 0.24, 0.07, 0.2, 18), d, x, 0.05))),
      cream([[-0.24, -0.42], [0.24, -0.42], [0.28, 0], [-0.28, 0]], { up: 0.02 }),
      red([[-0.265, -0.14], [0.265, -0.14], [0.277, -0.02], [-0.277, -0.02]], 0.05),
      cream(box(-0.45, -0.02, 0.45, 0.07), { up: 0.08 }),
    ],
  },
  'rolling-stone': {
    grade: 'rare', kind: 'stubborn',
    art: [
      cream([[-0.54, -0.4], [0.5, -0.4], [-0.54, 0.12]]),
      { paint: 'q', at: [[0.02, -0.14], [0.22, -0.13], [0.39, 0.0], [0.43, 0.17], [0.34, 0.34], [0.15, 0.42], [-0.05, 0.36], [-0.17, 0.2], [-0.14, 0]], up: 0.12, bevel: 0.07 },
    ],
  },
};
const FALLBACK: Deed = { grade: 'everyday', kind: 'skill', art: [{ solid: 'brick', at: [0, -0.4], size: 0.4 }] };
export const deedFor = (achievementId: string): Deed => DEEDS[achievementId] ?? FALLBACK;
