// A glass tile that cracks in two beats: hairlines with a quick flash, then the slab breaks into
// irregular shard prisms that tumble and fade. The pattern is seeded by the cell, so a tile always
// breaks the same way, and it is built lazily on the first crack.
import * as THREE from 'three';
import { cancelTweens, ease, reducedMotion, tween } from '../anim/motion';
import { TILE, TILE_H, prism } from './shapes';

/** Resting opacity of a whole glass slab. */
export const GLASS_OPACITY = 0.62;
const SHARD_OPACITY = 0.72;
const GRAVITY = 9;
const FALL_S = 0.95;
const TAU = Math.PI * 2;

export type P2 = readonly [number, number];

export interface GlassMats {
  slab: THREE.ShaderMaterial;      // shared whole-glass material
  cracked: THREE.ShaderMaterial;   // bright, while the hairlines show
  restore: THREE.ShaderMaterial;   // fades in when glass reforms
  shard: THREE.ShaderMaterial;     // shared by every shard (they fade together)
  line: THREE.LineBasicMaterial;   // crack hairlines
}

interface Shard {
  mesh: THREE.Mesh; x: number; z: number;
  vx: number; vy: number; vz: number; axis: THREE.Vector3; spin: number;
}

/** Small deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Radial fracture: rays from an off-centre impact point to the edge make `n` wedges, and up to
 * `maxCuts` of them are cut again across, so a glass tile gives 8–12 convex pieces. The crack lines
 * trace the same cuts. Sandstone breaks with the same cuts, only fewer and blunter.
 */
export function fracture(seed: number, h = TILE / 2, n = 7, maxCuts = 5) {
  const r = rng(seed);
  const c: P2 = [(r() - 0.5) * 0.24, (r() - 0.5) * 0.24];
  const step = TAU / n, a0 = r() * TAU;
  const ang: number[] = [];
  for (let i = 0; i < n; i++) ang.push(a0 + i * step + (r() - 0.5) * step * 0.6);
  const hit = (a: number): P2 => {
    const dx = Math.cos(a), dz = Math.sin(a);
    const tx = Math.abs(dx) > 1e-6 ? ((dx > 0 ? h : -h) - c[0]) / dx : Infinity;
    const tz = Math.abs(dz) > 1e-6 ? ((dz > 0 ? h : -h) - c[1]) / dz : Infinity;
    const t = Math.min(tx, tz);
    return [c[0] + dx * t, c[1] + dz * t];
  };
  const edge = ang.map(hit);
  const corners: P2[] = [[h, h], [-h, h], [-h, -h], [h, -h]];
  const cornerAng = corners.map(([x, z]) => Math.atan2(z - c[1], x - c[0]));
  const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
  // Where each ray is cut across (the same point for both wedges that share it).
  const cut = ang.map(() => 0.35 + 0.3 * r());
  const along = (i: number): P2 => [c[0] + (edge[i][0] - c[0]) * cut[i], c[1] + (edge[i][1] - c[1]) * cut[i]];
  const split = new Set<number>();
  const k = 1 + Math.floor(r() * maxCuts);
  while (split.size < k) split.add(Math.floor(r() * n));

  const pieces: P2[][] = [];
  const lines: P2[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const span = wrap(ang[j] - ang[i]) || TAU;
    const mids = corners
      .map((p, q) => ({ p, d: wrap(cornerAng[q] - ang[i]) }))
      .filter((o) => o.d > 1e-4 && o.d < span - 1e-4)
      .sort((u, v) => u.d - v.d)
      .map((o) => o.p);
    lines.push(c, edge[i]);
    if (split.has(i)) {
      const qi = along(i), qj = along(j);
      pieces.push([c, qi, qj], [qi, edge[i], ...mids, edge[j], qj]);
      lines.push(qi, qj);
    } else {
      pieces.push([c, edge[i], ...mids, edge[j]]);
    }
  }
  return { c, pieces, lines, r };
}

export class GlassTile {
  private broken = false;
  private lines: THREE.LineSegments | null = null;
  private shards: Shard[] = [];
  private geoms: THREE.BufferGeometry[] = [];

  /**
   * @param tile  the cell's group (shards and hairlines live in it)
   * @param slab  the whole glass slab mesh
   * @param whole other parts of the whole slab (its bright edges), hidden while broken
   */
  constructor(
    private tile: THREE.Object3D, private slab: THREE.Mesh, private whole: THREE.Object3D[],
    private seed: number, private mats: GlassMats, private tag: string,
  ) {}

  get isBroken() { return this.broken; }

  private build() {
    if (this.lines) return;
    const { c, pieces, lines, r } = fracture(this.seed);
    const lg = new THREE.BufferGeometry().setFromPoints(lines.map(([x, z]) => new THREE.Vector3(x, 0.003, z)));
    this.geoms.push(lg);
    this.lines = new THREE.LineSegments(lg, this.mats.line);
    this.lines.visible = false;
    this.tile.add(this.lines);
    for (const pts of pieces) {
      let cx = 0, cz = 0;
      for (const [x, z] of pts) { cx += x; cz += z; }
      cx /= pts.length; cz /= pts.length;
      // Built around its own centre so it spins about it.
      const g = prism(pts.map(([x, z]) => [x - cx, z - cz] as const), TILE_H);
      this.geoms.push(g);
      const mesh = new THREE.Mesh(g, this.mats.shard);
      mesh.visible = false;
      this.tile.add(mesh);
      // Mostly down, spreading a little away from the impact, with a lazy random spin.
      let ox = cx - c[0], oz = cz - c[1];
      const ol = Math.hypot(ox, oz) || 1;
      ox /= ol; oz /= ol;
      const out = 0.25 + 0.5 * r();
      const axis = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5);
      if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
      axis.normalize();
      this.shards.push({
        mesh, x: cx, z: cz, vx: ox * out, vy: 0.2 + 0.6 * r(), vz: oz * out,
        axis, spin: (r() < 0.5 ? -1 : 1) * (2 + 5 * r()),
      });
    }
  }

  /** Beat 1: hairlines and a flash. Beat 2: shards fall. */
  crack() {
    this.build();
    this.broken = true;
    cancelTweens(this.tag);
    const m = this.mats;
    this.slab.material = m.cracked;
    this.slab.visible = true;
    for (const o of this.whole) o.visible = true;
    for (const s of this.shards) s.mesh.visible = false;
    this.lines!.visible = true;
    tween(0, 1, 0.14, (f) => {
      m.line.opacity = 0.95 * f;
      m.cracked.uniforms.uOpacity.value = 1 - 0.18 * f; // the flash settles
    }, { ease: ease.outCubic, tag: this.tag, done: () => this.shatter() });
  }

  private shatter() {
    const m = this.mats;
    if (reducedMotion()) {
      // No tumbling: the cracked slab simply fades away.
      tween(1, 0, 0.3, (v) => {
        m.cracked.uniforms.uOpacity.value = 0.82 * v;
        m.line.opacity = 0.95 * v;
      }, { ease: ease.outCubic, tag: this.tag, done: () => this.hideWhole() });
      return;
    }
    this.hideWhole();
    m.shard.uniforms.uOpacity.value = SHARD_OPACITY;
    for (const s of this.shards) {
      s.mesh.visible = true;
      s.mesh.position.set(s.x, 0, s.z);
      s.mesh.quaternion.identity();
    }
    tween(0, FALL_S, FALL_S, (t) => {
      for (const s of this.shards) {
        s.mesh.position.set(s.x + s.vx * t, s.vy * t - 0.5 * GRAVITY * t * t, s.z + s.vz * t);
        s.mesh.quaternion.setFromAxisAngle(s.axis, s.spin * t);
      }
      const f = Math.min(1, Math.max(0, (t - 0.4) / (FALL_S - 0.4)));
      m.shard.uniforms.uOpacity.value = SHARD_OPACITY * (1 - f * f * (3 - 2 * f));
    }, { ease: ease.linear, tag: this.tag, done: () => { for (const s of this.shards) s.mesh.visible = false; } });
  }

  private hideWhole() {
    this.slab.visible = false;
    for (const o of this.whole) o.visible = false;
    if (this.lines) this.lines.visible = false;
  }

  /** Reform after a rewind: shards gone, the slab fades back in. A no-op on whole glass. */
  restore() {
    if (!this.broken) return;
    this.broken = false;
    cancelTweens(this.tag);
    for (const s of this.shards) s.mesh.visible = false;
    if (this.lines) this.lines.visible = false;
    for (const o of this.whole) o.visible = true;
    this.slab.visible = true;
    const m = this.mats;
    if (reducedMotion()) { this.slab.material = m.slab; return; }
    this.slab.material = m.restore;
    m.restore.uniforms.uOpacity.value = 0;
    tween(0, GLASS_OPACITY, 0.35, (v) => { m.restore.uniforms.uOpacity.value = v; },
      { ease: ease.outCubic, tag: this.tag, done: () => { this.slab.material = m.slab; } });
  }

  dispose() {
    cancelTweens(this.tag);
    for (const g of this.geoms) g.dispose();
  }
}
