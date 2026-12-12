// A little box of bricks for building houses (GAME_PLAN §34). Every part of a house goes into one
// shared geometry in building order, so a half-built house is only a shorter draw range: one draw
// call per house however many parts it has. Colours are an index per vertex into the house's own
// palette, and masonry is a pattern per vertex (see paint.ts). Everything is cut like fired brick:
// flat faces, sharp corners, and a hairline chamfer that catches the light. Each part also leaves its
// outline, for the dashes that show what is still missing.
import * as THREE from 'three';
import { roundedBox } from '../brickGeometry';

/** Top, left and right colour of a surface, like everything on the board. */
export type Tones = readonly [string, string, string];
export type ToneSet = Readonly<Record<string, Tones>>;

export interface PartOpts {
  /** Joints drawn on the sides: courses of brick, bigger stone blocks, upright boards, lying boards. */
  pat?: keyof typeof PATTERNS;
  /** Only the three sides the camera can see: for the many small tiles of a roof. */
  front?: boolean;
  rx?: number; ry?: number; rz?: number;
  /** Lights up: 1 (plus up to 0.9 to come on a little later) = with the windows, 2 = with the street lamp. */
  glow?: number;
  /** Leave an outline for the missing-piece dashes. Default: big parts do, small ones don't. */
  edge?: boolean;
  /** See-through, drawn in a second pass. */
  glass?: boolean;
}

export const PATTERNS = { none: 0, brick: 1, stone: 2, upright: 3, lying: 4 };

/** Half-open index ranges into the shared buffers: solid, glass and outline. */
export interface Part { s: [number, number]; g: [number, number]; e: [number, number]; box: THREE.Box3 }
interface Atom { weight: number; parts: Part[] }
/** One piece of a house: what a solved level lays. */
export interface Piece { s: [number, number]; g: [number, number]; e: [number, number]; box: THREE.Box3 }

export interface Built {
  solid: THREE.BufferGeometry;
  glass: THREE.BufferGeometry | null;
  edges: THREE.BufferGeometry;
  atoms: Atom[];
}

class Soup {
  pos: number[] = []; nor: number[] = []; face: number[] = []; tone: number[] = []; idx: number[] = [];

  add(g: THREE.BufferGeometry, m: THREE.Matrix4, tone: number, glow: number, pat: number) {
    const base = this.pos.length / 3;
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), f = g.getAttribute('aFace');
    const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize();
      this.nor.push(v.x, v.y, v.z);
      this.face.push(f.getX(i), f.getY(i));
      this.tone.push(tone, glow, pat);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    g.dispose();
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aFace', new THREE.Float32BufferAttribute(this.face, 2));
    g.setAttribute('aTone', new THREE.Float32BufferAttribute(this.tone, 3));
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

type V3 = [number, number, number];

export class Kit {
  private solid = new Soup();
  private glass = new Soup();
  private ePos: number[] = [];
  private eOther: number[] = [];
  /** x = which side of the line, y = how far along it (for the dashes). */
  private eSide: number[] = [];
  private eIdx: number[] = [];
  private atoms: Atom[] = [];
  private readonly names: string[];

  constructor(tones: ToneSet) { this.names = Object.keys(tones); }

  /** Everything after this belongs to the next thing that gets built. Light ones are laid together
   *  with a neighbour when a chapter has fewer levels than the house has things. */
  next(weight = 1) { this.atoms.push({ weight, parts: [] }); return this; }

  /** A block: centred on x and z, standing on y. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, tone: string, o: PartOpts = {}) {
    const small = Math.min(w, h, d), big = Math.max(w, h, d);
    const r = Math.min(Math.max(small * 0.06, 0.006), 0.018);
    const g = roundedBox(w, h, d, { r, seg: 1, only: o.front ? ['px', 'py', 'pz'] : undefined });
    shadeSides(g, h, o.rx || o.rz ? 0 : h > 0.5 ? 1 : 0.4);
    const a = w / 2, b = h / 2, c = d / 2;
    const corner = (i: number): V3 => [i & 1 ? a : -a, i & 2 ? b : -b, i & 4 ? c : -c];
    const lines: [V3, V3][] = [];
    for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) lines.push([corner(i), corner(i | bit)]);
    return this.put(g, [x, y + h / 2, z], tone, o, big > 0.62 && small > 0.07 ? lines : []);
  }

  /** Only an outline, for a shape made of many small parts: a roof of tiles. */
  outline(w: number, h: number, d: number, x: number, y: number, z: number, o: Pick<PartOpts, 'rx' | 'ry' | 'rz'> = {}) {
    const m = turned([x, y, z], o), a = w / 2, b = h / 2, c = d / 2;
    const corner = (i: number): V3 => [i & 1 ? a : -a, i & 2 ? b : -b, i & 4 ? c : -c];
    const from = this.eIdx.length, at: [number, number] = [this.solid.idx.length, this.solid.idx.length], g: [number, number] = [this.glass.idx.length, this.glass.idx.length];
    for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) this.line([corner(i), corner(i | bit)], m);
    this.atoms[this.atoms.length - 1].parts.push({ s: at, g, e: [from, this.eIdx.length], box: new THREE.Box3(new THREE.Vector3(x, y, z), new THREE.Vector3(x, y, z)) });
    return this;
  }

  /** An eight-sided block, standing on y, one flat side to the road. `top` and `base` are from the
   *  middle to a side. */
  oct(top: number, base: number, h: number, x: number, y: number, z: number, tone: string, o: PartOpts = {}) {
    const k = 1 / Math.cos(Math.PI / 8), b = Math.min(0.015, h * 0.2, top * 0.3);
    const ring = (r: number, r2: number, hh: number, at: number, open: boolean) =>
      new THREE.CylinderGeometry(Math.max(0.001, r * k), r2 * k, hh, 8, 1, open, Math.PI / 8).translate(0, at, 0);
    const g = join([ring(top, base, h - b, -b / 2, true), ring(top - b, top, b, h / 2 - b / 2, false)]);
    shadeSides(g, h, h > 0.5 ? 1 : 0.4);
    const at = (i: number, r: number, yy: number): V3 => {
      const t = ((i + 0.5) / 8) * Math.PI * 2;
      return [Math.cos(t) * r * k, yy, Math.sin(t) * r * k];
    };
    const lines: [V3, V3][] = [];
    for (let i = 0; i < 8; i++) {
      lines.push([at(i, base, -h / 2), at(i + 1, base, -h / 2)], [at(i, top, h / 2), at(i + 1, top, h / 2)], [at(i, base, -h / 2), at(i, top, h / 2)]);
    }
    return this.put(g, [x, y + h / 2, z], tone, o, Math.max(top, base) > 0.3 ? lines : []);
  }

  /** An upright slice with this outline (x, y from its foot), `t` thick, facing the road; `ry` turns it. */
  slice(pts: readonly (readonly [number, number])[], t: number, x: number, y: number, z: number, tone: string, o: PartOpts = {}) {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))), { depth: t, bevelEnabled: false });
    g.translate(0, 0, -t / 2);
    shadeSides(g, 1, 0);
    const lines: [V3, V3][] = [];
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length];
      lines.push([[p[0], p[1], t / 2], [q[0], q[1], t / 2]]);
    });
    return this.put(g, [x, y, z], tone, o, lines);
  }

  /** An eight-sided ring, standing up facing the road (or turned by rx / ry). */
  ring(r: number, tube: number, x: number, y: number, z: number, tone: string, o: PartOpts = {}) {
    const g = flatten(new THREE.TorusGeometry(r, tube, 4, 8));
    g.rotateZ(Math.PI / 8);
    shadeSides(g, 1, 0);
    return this.put(g, [x, y, z], tone, o, []);
  }

  private put(g: THREE.BufferGeometry, at: V3, tone: string, o: PartOpts, lines: [V3, V3][]) {
    const m = turned(at, o);
    const t = this.names.indexOf(tone);
    if (t < 0) throw new Error(`street: no tone called ${tone}`);
    if (!g.boundingBox) g.computeBoundingBox();
    const box = g.boundingBox!.clone().applyMatrix4(m);
    const from = [this.solid.idx.length, this.glass.idx.length, this.eIdx.length];
    (o.glass ? this.glass : this.solid).add(g, m, t, o.glow ?? 0, PATTERNS[o.pat ?? 'none']);
    if (o.edge ?? lines.length > 0) for (const l of lines) this.line(l, m);
    if (!this.atoms.length) this.next();
    this.atoms[this.atoms.length - 1].parts.push({
      s: [from[0], this.solid.idx.length], g: [from[1], this.glass.idx.length], e: [from[2], this.eIdx.length], box,
    });
    return this;
  }

  private line([a, b]: [V3, V3], m: THREE.Matrix4) {
    const p = new THREE.Vector3(...a).applyMatrix4(m), q = new THREE.Vector3(...b).applyMatrix4(m);
    const len = p.distanceTo(q), base = this.ePos.length / 3;
    for (const [from, to, along] of [[p, q, 0], [q, p, len]] as const) {
      for (const side of [1, -1]) {
        this.ePos.push(from.x, from.y, from.z);
        this.eOther.push(to.x, to.y, to.z);
        // The far end looks back along the line, so its sides are the other way round.
        this.eSide.push(along === 0 ? side : -side, along);
      }
    }
    this.eIdx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }

  build(): Built {
    const edges = new THREE.BufferGeometry();
    edges.setAttribute('position', new THREE.Float32BufferAttribute(this.ePos, 3));
    edges.setAttribute('aOther', new THREE.Float32BufferAttribute(this.eOther, 3));
    edges.setAttribute('aSide', new THREE.Float32BufferAttribute(this.eSide, 2));
    edges.setIndex(this.eIdx);
    return {
      solid: this.solid.geometry(), glass: this.glass.idx.length ? this.glass.geometry() : null, edges,
      atoms: this.atoms.filter((a) => a.parts.length),
    };
  }
}

const turned = (at: V3, o: Pick<PartOpts, 'rx' | 'ry' | 'rz'>) => new THREE.Matrix4().compose(
  new THREE.Vector3(...at),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ')),
  new THREE.Vector3(1, 1, 1),
);

/** aFace for the tone shader: y runs 0 at the top of a side to `amount` at its foot, for the darkening. */
function shadeSides(g: THREE.BufferGeometry, h: number, amount: number) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const old = g.getAttribute('aFace');
  const face = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    face[i * 2] = old ? old.getX(i) : 0;
    face[i * 2 + 1] = Math.abs(n.getY(i)) > 0.6 || !amount ? 0.1 : Math.max(0.1, Math.min(1, 0.5 - p.getY(i) / h) * amount);
  }
  g.setAttribute('aFace', new THREE.BufferAttribute(face, 2));
}

/** One flat normal per face, so every facet takes one tone. */
function flatten(g: THREE.BufferGeometry) {
  const out = g.toNonIndexed();
  g.dispose();
  out.computeVertexNormals();
  return out;
}

function join(parts: THREE.BufferGeometry[]) {
  const pos: number[] = [];
  for (const g of parts) {
    const flat = g.toNonIndexed();
    pos.push(...flat.getAttribute('position').array);
    flat.dispose();
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}

/**
 * Deals the things a house is made of into exactly `n` pieces, in building order. The last thing
 * (the roof) is always the last piece. Too many things: the lightest neighbours are laid together.
 * Too few: the ones with most parts come in two goes.
 */
export function dealPieces(atoms: readonly Atom[], n: number): Piece[] {
  const want = Math.max(1, Math.floor(n));
  const groups = atoms.map((a) => ({ weight: a.weight, parts: [...a.parts] }));
  while (groups.length > want && groups.length > 2) {
    let at = 0, least = Infinity;
    for (let i = 0; i + 2 < groups.length; i++) {
      const w = groups[i].weight + groups[i + 1].weight;
      if (w < least) { least = w; at = i; }
    }
    const [a, b] = groups.splice(at, 2);
    groups.splice(at, 0, { weight: a.weight + b.weight, parts: [...a.parts, ...b.parts] });
  }
  while (groups.length > want) groups[0].parts.push(...groups.splice(1, 1)[0].parts);
  while (groups.length < want) {
    const big = groups.slice(0, -1).reduce((best, g, i) => (g.parts.length > groups[best].parts.length ? i : best), 0);
    const g = groups[big];
    if (g.parts.length < 2) break;
    const half = Math.ceil(g.parts.length / 2);
    groups.splice(big, 1, { weight: g.weight / 2, parts: g.parts.slice(0, half) }, { weight: g.weight / 2, parts: g.parts.slice(half) });
  }
  return groups.map(({ parts }) => {
    const first = parts[0], last = parts[parts.length - 1];
    const box = new THREE.Box3();
    for (const p of parts) box.union(p.box);
    return { s: [first.s[0], last.s[1]], g: [first.g[0], last.g[1]], e: [first.e[0], last.e[1]], box };
  });
}
