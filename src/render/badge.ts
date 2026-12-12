// The badges (GAME_PLAN §33, §33.1): school badges, made of brick.
//
// How important one is shows in its size, its depth and one large gesture, never in more parts:
//   class    a small pin: a shield with a swept top
//   house    the pin grown up, in a heavy bevelled frame
//   captain  that shield on a pleated rosette, with two tails
//   crest    the largest shield on a double rosette, with three tails and the house of its chapter
//   head     the only one whose pleats are brass, with the brick standing alone in the middle
// Rosettes stand to the side, for deeds. Every badge keeps to three colours and leaves its field mostly
// empty, and everything on it is solid and smooth, like the brick: nothing is laid in small bricks.
//
// How well it was done shows the same way on every rank, and adds nothing until the very end: at par the name
// and the line along the edge are gold instead of cream, and flawless puts a plain crown on the shield.
//
// A pin is about 2 wide and 2.4 high; RANK_SIZE (badgeArt.ts) says how large to show each rank beside the
// others. Badges lie in the x-y plane and face +z.
import * as THREE from 'three';
import { HUE, KIND_PAINT, PAINT, PIN_BASE, type Rank } from './badgeArt';
import type { Piece } from './badgeCuts';
import { deedFor } from './badgeDeeds';
import { CREST_ART, artFor } from './badgeLevels';
import {
  BRASS, Masonry, type P2, crown, dice, die, inset, line, plainTail, pleats, rim, solidBrick,
} from './badgeParts';
import { clayMaterial } from './badgeShade';
import { type Line, type, typeRound } from './badgeType';

export { RANK_SIZE, type Rank, rankOf } from './badgeArt';
export { LINE_PIECE } from './badgeParts';
export { badgeFonts } from './badgeType';

export interface BadgeSpec {
  /** From rankOf() for a level; 'crest', 'head' or 'rosette' for an achievement. */
  rank: Rank;
  /** The level's id, or the achievement's. */
  levelId: string;
  /** The name that goes on it. */
  levelName: string;
  /** 0 Mustard, 1 Coral, 2 Mint, 3 Night. Doesn't matter for the Head Brick and the rosettes. */
  chapter: number;
  earned: { solved: boolean; par: boolean; flawless: boolean };
}

const CHAPTER_NAMES = ['MUSTARD', 'CORAL', 'MINT', 'NIGHT'];

// ---------------------------------------------------------------- the shield

/** Right half of an outline from the top middle down to the foot, mirrored into a whole one. */
function mirrored(half: readonly P2[]): P2[] {
  const mid = (p: P2) => Math.abs(p[0]) < 1e-6;
  const left = half.map(([x, y]): P2 => [-x, y]).filter((p, i) => !(mid(p) && (i === 0 || i === half.length - 1)));
  // Down the left side, then up the right: counter-clockwise.
  return [half[0], ...left, ...[...half].reverse().slice(0, -1)];
}
/** The shield every rank but the rosettes shares: a swept top that runs out into two sharp corners. */
const SHIELD = mirrored([[0, 1.0], [0.26, 0.9], [0.5, 0.88], [0.74, 0.95], [1, 1.16], [0.95, 0.8], [0.94, 0.15], [0.88, -0.25], [0.74, -0.62], [0.5, -0.93], [0.25, -1.13], [0, -1.26]]);
/** The field inside the heavy frame of the larger ranks, point for point with SHIELD. */
const FIELD = mirrored([[0, 0.82], [0.24, 0.725], [0.46, 0.705], [0.65, 0.75], [0.8, 0.865], [0.775, 0.62], [0.765, 0.14], [0.71, -0.2], [0.59, -0.52], [0.39, -0.79], [0.195, -0.955], [0, -1.06]]);
const PLATE_Z = -0.2;

/** An outline the way round that Masonry wants it: counter-clockwise. */
const outward = (s: P2[]) => (s.reduce((sum, [x, y], i) => { const [a, b] = s[(i + 1) % s.length]; return sum + x * b - a * y; }, 0) < 0 ? s.reverse() : s);

/** A picture, cut from a few solid pieces (badgeCuts.ts), `size` times as large, its middle at height y. */
function picture(m: Masonry, art: readonly Piece[], field: string, size: number, y: number, thick = 0.1) {
  for (const p of art) {
    if ('solid' in p) {
      const [px, py] = [p.at[0] * size, p.at[1] * size + y], s = p.size * size;
      if (p.solid === 'die') die(m, px, py, s, 0.1);
      else solidBrick(m, px, py, s, thick * 0.6 + s * 0.25, p.solid === 'half' ? 1 : 2, p.lean);
      continue;
    }
    const at = (shape: readonly P2[]) => outward(shape.map(([a, b]): P2 => [a * size, b * size + y])), bevel = (p.bevel ?? 0) * size || 0.014;
    m.paint(p.paint === 'field' ? field : PAINT[p.paint], 0);
    m.block(inset(at(p.at), 0.006), -0.02, thick + (p.up ?? 0), bevel, (p.cut ?? []).map((c) => inset(at(c), -0.004).reverse()));
  }
}

// ---------------------------------------------------------------- the ranks

/** A badge is laid in pieces, so that they can arrive one by one (ceremony.ts). The gold ones take the place
 *  of the cream ones. */
export type PartName = 'name' | 'line' | 'goldName' | 'goldLine' | 'crown';
/** The bench a badge is laid on: the badge itself, what stands free in front of it (the Head Brick's
 *  shield), and whichever of its other pieces are wanted. */
interface Bench { base: Masonry; front: Masonry; on(part: PartName, work: (m: Masonry) => void): void }

/** The line along the edge and the name on the field, in cream and in gold. */
function marks({ on }: Bench, size: number, edge: readonly P2[], wide: number, lines: readonly Line[]) {
  for (const [name, edging, color] of [['name', 'line', PAINT.c], ['goldName', 'goldLine', BRASS]] as const) {
    on(edging, (m) => m.place(0, 0, 0, size, () => { m.paint(color, 0); line(m, edge, wide, -0.02, 0.05); }));
    if (lines.length) on(name, (m) => m.place(0, 0, 0, size, () => { m.paint(color, 0); for (const l of lines) type(m, l, -0.01, 0.05); }));
  }
}

/** The same clay, a little lighter or darker. */
const dim = (color: string, k: number) => `#${new THREE.Color(color).multiplyScalar(k).getHexString()}`;
const ringOf = (n: number, r: number): P2[] => Array.from({ length: n }, (_, i) => {
  const a = Math.PI / 2 + ((i + 0.5) / n) * Math.PI * 2;
  return [Math.cos(a) * r, Math.sin(a) * r];
});

/** Splits a name into one or two lines, as even as they come, the longer one on top where there's room. */
export function stacked(name: string): string[] {
  const words = name.toUpperCase().split(' ');
  if (words.length < 2) return words;
  let best: string[] = [], score = Infinity;
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const s = Math.max(two[0].length, two[1].length * 1.15);
    if (s < score) { score = s; best = two; }
  }
  return best;
}

function classPin(bench: Bench, spec: BadgeSpec) {
  const m = bench.base;
  // One piece of clay, with a thin line let into it.
  m.paint(PAINT[PIN_BASE[spec.chapter % 4]], 0);
  m.block(SHIELD, PLATE_Z + 0.04, 0.012, 0.02);
  m.back(SHIELD, PLATE_Z + 0.04);
  picture(m, artFor(spec.levelId), PAINT[PIN_BASE[spec.chapter % 4]], 0.94, 0.33);
  const names = stacked(spec.levelName), style = { spacing: 0.04, fill: 0.8 };
  marks(bench, 1, inset(SHIELD, 0.085), 0.026, names.length === 1 ? [{ text: names[0], y: -0.36, w: 1.36, h: 0.31, ...style }]
    : [{ text: names[0], y: -0.29, w: 1.4, h: 0.27, ...style }, { text: names[1], y: -0.54, w: 1.22, h: 0.27, ...style }]);
  bench.on('crown', (b) => crown(b, 0.012));
}

/** How much deeper the far side of each fold is on the larger ranks. */
const CREASE = 0.74;

interface Framed { size: number; field: string; frame: string; art: readonly Piece[]; name?: string; crown?: string }

/** The framed shield of the larger ranks, `size` times the pin's: a picture, a name, and room around them. */
function framed(bench: Bench, o: Framed) {
  const m = bench.base;
  m.place(0, 0, 0, o.size, () => {
    m.paint(o.field, 0);
    m.block(inset(FIELD, -0.02), -0.1, 0, 0.002);
    m.back(SHIELD, -0.24);
    picture(m, o.art, o.field, 0.92, 0.2);
    m.paint(o.frame, 0);
    rim(m, SHIELD, FIELD, 0.45, -0.24, 0.17, 0);
  });
  const names = o.name ? stacked(o.name) : [], style = { spacing: 0.05, fill: 0.8 };
  marks(bench, o.size, FIELD, 0.022, names.length === 1 ? [{ text: names[0], y: -0.42, w: 1.16, h: 0.3, ...style }]
    : names.map((text, i) => ({ text, y: i ? -0.59 : -0.36, w: i ? 0.96 : 1.2, h: 0.25, ...style })));
  bench.on('crown', (b) => b.place(0, 0, 0, o.size, () => crown(b, 0.17, o.crown)));
}

function houseBadge(bench: Bench, spec: BadgeSpec) {
  const { field } = HUE[spec.chapter % 4];
  framed(bench, { size: 1, field, frame: dim(field, 1.3), art: artFor(spec.levelId), name: spec.levelName });
}

function captain(bench: Bench, spec: BadgeSpec) {
  const { field, light, dark } = HUE[spec.chapter % 4];
  const m = bench.base;
  for (const s of [-1, 1]) plainTail(m, s * 0.42, -0.7, s * 0.22, 0.56, 1.75, dark, -0.5);
  pleats(m, 22, 0.5, 1.42, -0.36, light, light, 0.12, 0, CREASE);
  framed(bench, { size: 0.86, field, frame: field, art: artFor(spec.levelId), name: spec.levelName });
}

function crest(bench: Bench, spec: BadgeSpec) {
  const at = spec.chapter % 4, { field, light, dark } = HUE[at];
  const m = bench.base;
  for (const s of [-1, 1]) plainTail(m, s * 0.62, -0.9, s * 0.3, 0.66, 1.95, dark, -0.62);
  plainTail(m, 0, -0.9, 0, 0.66, 2.3, light, -0.58);
  pleats(m, 24, 0.9, 1.92, -0.47, dark, dark, 0.1, 0, CREASE);
  pleats(m, 24, 0.5, 1.56, -0.36, light, light, 0.12, 0, CREASE);
  framed(bench, { size: 1.12, field, frame: field, art: CREST_ART[at], name: CHAPTER_NAMES[at] });
}

function headBrick(bench: Bench) {
  // The pleats sit close up behind the shield, so its shadow on them is short, but never cut into its edge.
  const deep = '#A87A2C', m = bench.base;
  pleats(m, 24, 0.9, 2.02, -0.51, deep, deep, 0.1, 0, CREASE);
  pleats(m, 24, 0.5, 1.64, -0.41, BRASS, BRASS, 0.13, 0, CREASE);
  // A pale crown, so it still shows against the pleats. No name and no picture: there is only one of these,
  // and it is him.
  framed({ ...bench, base: bench.front }, { size: 1.16, field: PAINT.k, frame: PAINT.k, art: [], crown: '#F2D592' });
  solidBrick(bench.front, 0, -0.69, 0.65, 0.09);
}

function rosette({ base: m }: Bench, spec: BadgeSpec) {
  const deed = deedFor(spec.levelId), k = KIND_PAINT[deed.kind], rare = deed.grade === 'rare';
  for (const s of [-1, 1]) plainTail(m, s * 0.32, -0.5, s * 0.28, 0.46, rare ? 1.85 : 1.3, k.dark, -0.4);
  if (rare) plainTail(m, 0, -0.6, 0, 0.46, 2, k.light, -0.36);
  if (deed.grade !== 'everyday') pleats(m, 22, 0.6, 1.26, -0.26, k.dark, k.dark, 0.1, 0, CREASE);
  pleats(m, 22, 0.5, 1.03, -0.16, k.light, k.light, 0.1, 0, CREASE);
  const edge = ringOf(26, 0.76), disc = ringOf(26, 0.69);
  m.paint(PAINT.c, 0);
  m.block(edge, -0.1, 0.04, 0.012);
  m.paint(k.field, 0);
  m.block(disc, -0.05, 0.06, 0.008);
  picture(m, deed.art, k.field, 0.82 * (deed.size ?? 1), -0.14, 0.14);
  m.paint(PAINT.c, 0);
  typeRound(m, spec.levelName.toUpperCase(), 0.555, 1.25, 0.17, 0.08, 0.86, 0.05, 0.085);
}

// ---------------------------------------------------------------- the badge

export interface BadgeObject {
  readonly object: THREE.Group;
  /** Its other pieces, each a child of `object`. Only those that show, unless all were asked for. */
  readonly parts: Partial<Record<PartName, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>>;
  /** Say how far it is turned. The Head Brick's shield stands well in front of his pleats, so without this
   *  it would slide off their middle; until told otherwise it is right for the way badges are shown. */
  turned(ry: number): void;
  dispose(): void;
}
/** The way badges are shown: leaning back a little and turned, so that their thickness shows. */
export const POSE = { lean: -0.12, turn: 0.2 } as const;

/** The light a badge is meant to be seen in; it casts the small shadows between the pieces. `reach` is
 *  how far from the middle there is anything to light: 2 for a house badge, 3.4 for a crest. */
export function badgeLight(reach = 2) {
  const light = new THREE.DirectionalLight(0xffffff, 1);
  light.position.set(-2.3, 3.6, 4.2);
  light.castShadow = true;
  light.shadow.mapSize.set(reach > 2 ? 2048 : 1024, reach > 2 ? 2048 : 1024);
  Object.assign(light.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: 14 });
  light.shadow.bias = -0.0008;
  light.shadow.normalBias = 0.006;
  light.shadow.radius = 2;
  return light;
}

const CUT: Record<Rank, (bench: Bench, spec: BadgeSpec) => void> = { class: classPin, house: houseBadge, captain, crest, head: headBrick, rosette };

/** Which pieces show once this much is earned. */
export const partShows = (part: PartName, e: { par: boolean; flawless: boolean }) =>
  part === 'crown' ? e.flawless : part === 'goldName' || part === 'goldLine' ? e.par : !e.par;

/** `every`: lay all its pieces, whatever is earned, and hide the ones that don't show yet. Each then has a
 *  material of its own, so it can fade (`uShow`). */
export function createBadge(spec: BadgeSpec, every = false): BadgeObject {
  const object = new THREE.Group(), near = new THREE.Group(), trash: { dispose(): void }[] = [], parts: BadgeObject['parts'] = {};
  // The shadow on wide pleats is a soft one, so every fold keeps its light and its dark side.
  const fired = () => {
    const clay = clayMaterial(spec.rank !== 'class' && spec.rank !== 'house');
    trash.push(clay);
    return clay;
  };
  const clay = fired();
  object.add(near);
  const solid = (m: Masonry, to = object, mat = clay) => {
    const mesh = new THREE.Mesh(m.build(), mat);
    mesh.castShadow = mesh.receiveShadow = true;
    to.add(mesh);
    trash.push(mesh.geometry);
    return mesh;
  };
  const base = new Masonry(dice(spec.levelId)), front = new Masonry(dice(spec.levelId));
  CUT[spec.rank]({
    base,
    front,
    on(part, work) {
      const shows = partShows(part, spec.earned);
      if (!shows && !every) return;
      const m = new Masonry(dice(spec.levelId + part));
      work(m);
      (parts[part] = solid(m, near, every ? fired() : clay)).visible = shows;
    },
  }, spec);
  solid(base);
  if (spec.rank === 'head') solid(front, near);
  const turned = (ry: number) => { if (spec.rank === 'head') near.position.x = -0.5 * Math.sin(ry); };
  turned(POSE.turn);
  return { object, parts, turned, dispose() { for (const t of trash) t.dispose(); object.removeFromParent(); } };
}
