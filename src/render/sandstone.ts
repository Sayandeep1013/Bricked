// A crumbling sandstone tile (GAME_PLAN §26): a grainy stepped block whose hairline cracks open under
// weight. When it goes, the cracks gape for a beat, then the block drops apart in chunks with a puff
// of dust. An undo gathers the chunks back. Like glass, the break is seeded by the cell, so a tile
// always breaks the same way. At rest a tile costs one draw call: the cracks are in its geometry.
import * as THREE from 'three';
import { cancelTweens, ease, reducedMotion, tween } from '../anim/motion';
import { type P2, fracture } from './glass';
import { toneVariant } from './materials';
import { SAND_TOP, TILE_H, crackRibbon, mergeShapes, prism, steppedSlab } from './shapes';

const GRAVITY = 8;
const FALL_S = 1;
/** Longest wait before a chunk lets go, so the block crumbles instead of bursting. */
const STAGGER_S = 0.14;
const CRACK_S = 0.13;
const REFORM_S = 0.4;
/** uStress of a block that is about to give way. */
const GIVING_WAY = 1.6;
const DUST = 16;

export interface SandMats {
  slab: THREE.ShaderMaterial;   // shared by every block at rest
  chunk: THREE.ShaderMaterial;  // base for each block's own fading chunks (grain 'sand', loose)
  dust: THREE.ShaderMaterial;   // base for each block's own puff (see sandDust)
}

interface Chunk {
  mesh: THREE.Mesh; x: number; z: number; delay: number;
  vx: number; vy: number; vz: number; axis: THREE.Vector3; spin: number;
  /** Where a reform starts from. */
  from: THREE.Vector3; turn: THREE.Quaternion;
}

const IDENTITY = new THREE.Quaternion();
const bufferSize = new THREE.Vector2();

/** Warm grit that hangs a moment after the block has dropped, moved on the GPU by uT (0..1). */
export function sandDust(color: string) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uT: { value: 0 }, uHalfH: { value: 400 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uT, uHalfH;
      varying float vA;
      void main() {
        float t = clamp((uT - 0.2 * aSeed.w) / 0.8, 0.0, 1.0);
        float e = 1.0 - (1.0 - t) * (1.0 - t);
        vec2 p = (aSeed.xy - 0.5) * 0.84;
        vec3 q = vec3(p.x * (1.0 + 0.7 * e), -0.04 + (0.1 + 0.3 * aSeed.z) * e - 0.3 * t * t, p.y * (1.0 + 0.7 * e));
        vA = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.35, 1.0, t)) * (0.3 + 0.3 * aSeed.w);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
        // Sized in world units: projectionMatrix[1][1] is 2 / (top - bottom) for an ortho camera.
        gl_PointSize = (0.1 + 0.16 * aSeed.z) * (0.7 + 0.8 * e) * projectionMatrix[1][1] * uHalfH;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        gl_FragColor = vec4(uColor, vA * smoothstep(0.5, 0.08, length(gl_PointCoord - 0.5)));
        #include <colorspace_fragment>
      }`,
  });
}

function dustPuff(base: THREE.ShaderMaterial, r: () => number) {
  const seeds = new Float32Array(DUST * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = r();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  const mat = base.clone();
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;
  points.visible = false;
  points.onBeforeRender = (renderer) => {
    mat.uniforms.uHalfH.value = renderer.getDrawingBufferSize(bufferSize).y / 2;
  };
  return { points, mat, geo: g };
}

/**
 * Two specks too small to see, drawn with the chunk and dust shaders. Shown for the first frames of
 * a level, they get those shaders compiled then, so the first crumble doesn't hitch on a phone.
 */
export function sandWarmup(mats: SandMats) {
  const g = new THREE.Group();
  const geo = prism([[0, 0], [0, 1], [1, 1]], 1);
  const speck = new THREE.Mesh(geo, mats.chunk), grit = new THREE.Points(geo, mats.dust);
  for (const o of [speck, grit]) { o.scale.setScalar(1e-5); o.frustumCulled = false; g.add(o); }
  return { group: g, dispose: () => { g.removeFromParent(); geo.dispose(); } };
}

export class SandTile {
  readonly slab: THREE.Mesh;
  private gone = false;
  private loaded = false;
  private stress = 0;
  private readonly broken: ReturnType<typeof fracture>;
  private chunks: Chunk[] = [];
  private dust: ReturnType<typeof dustPuff> | null = null;
  /** This block's own copies of the shared materials, made the first time it needs them. */
  private live: THREE.ShaderMaterial | null = null;
  private chunkMat: THREE.ShaderMaterial | null = null;
  private disposables: { dispose(): void }[] = [];

  /**
   * @param tile      the cell's group (the slab, chunks and dust live in it)
   * @param stressTag tween tag for the cracks opening and closing, unique to this tile
   * @param fallTag   tween tag for crumbling and reforming, unique to this tile
   */
  constructor(
    private tile: THREE.Object3D, seed: number, private mats: SandMats,
    private stressTag: string, private fallTag: string,
  ) {
    // Fewer, blunter pieces than glass: 7 to 9.
    this.broken = fracture(seed, SAND_TOP, 6, 3);
    this.slab = new THREE.Mesh(this.keep(this.blockGeometry()), mats.slab);
    this.slab.castShadow = this.slab.receiveShadow = true;
    tile.add(this.slab);
  }

  private keep<T extends { dispose(): void }>(x: T): T {
    this.disposables.push(x);
    return x;
  }

  /** The stepped block with its cracks laid on top. Every other crack shows at rest, near the edge. */
  private blockGeometry() {
    const { c, lines, r } = this.broken;
    const parts: THREE.BufferGeometry[] = [steppedSlab(r)];
    // Jagged, not straight: stone tears along its grains.
    const tear = (a: P2, b: P2, n: number, mark: number, width: number) => {
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const pts: P2[] = [];
      for (let i = 0; i <= n; i++) {
        const j = i === 0 || i === n ? 0 : (r() - 0.5) * 0.17;
        pts.push([a[0] + (dx * i) / n - dz * j, a[1] + (dz * i) / n + dx * j]);
      }
      parts.push(crackRibbon(pts, width, 0.002, mark));
    };
    let ray = 0;
    for (let i = 0; i < lines.length; i += 2) {
      const a = lines[i], b = lines[i + 1];
      if (a !== c) { tear(a, b, 3, 2, 0.02); continue; } // a cross cut: opens under weight
      const mid: P2 = [c[0] + (b[0] - c[0]) * 0.42, c[1] + (b[1] - c[1]) * 0.42];
      tear(b, mid, 4, ray++ % 2 ? 2 : 1, 0.026);
      tear(mid, c, 3, 2, 0.024);
    }
    return mergeShapes(parts);
  }

  // ---------------------------------------------------------------- weight

  /** The cracks open while something stands on the block, and ease shut when it leaves. */
  load(on: boolean, animate = true) {
    if (this.loaded === on) return;
    this.loaded = on;
    if (this.gone) return;
    const to = on ? 1 : 0;
    if (!animate) { cancelTweens(this.stressTag); this.setStress(to); return; }
    tween(this.stress, to, on ? 0.22 : 0.4, (v) => this.setStress(v), { ease: ease.outCubic, tag: this.stressTag });
  }

  private setStress(v: number) {
    this.stress = v;
    if (v <= 0) { this.slab.material = this.mats.slab; return; }
    this.live ??= this.keep(toneVariant(this.mats.slab));
    this.live.uniforms.uStress.value = v;
    this.slab.material = this.live;
  }

  // ---------------------------------------------------------------- crumbling

  setGone(gone: boolean, animate: boolean) {
    if (this.gone === gone) {
      // Already there, or on the way: a snap finishes it now.
      if (!animate) this.snap();
      return;
    }
    this.gone = gone;
    if (!animate) { this.snap(); return; }
    if (gone) this.crumble();
    else this.reform();
  }

  private snap() {
    cancelTweens(this.fallTag);
    cancelTweens(this.stressTag);
    this.showChunks(false);
    if (this.dust) this.dust.points.visible = false;
    this.slab.visible = !this.gone;
    this.setStress(this.gone || !this.loaded ? 0 : 1);
  }

  private showChunks(on: boolean) {
    for (const c of this.chunks) c.mesh.visible = on;
  }

  private setFade(v: number) {
    if (this.chunkMat) this.chunkMat.uniforms.uOpacity.value = v;
  }

  private build() {
    if (this.chunks.length) return;
    const { c, pieces, r } = this.broken;
    const mat = this.chunkMat = this.keep(toneVariant(this.mats.chunk));
    mat.uniforms.uOpacity = { value: 1 }; // each block fades on its own clock
    mat.depthWrite = true;                // solid stone: near chunks hide far ones even while fading
    const grow = 0.455 / SAND_TOP;        // the block is wider than its top course
    for (const pts of pieces) {
      let cx = 0, cz = 0;
      for (const [x, z] of pts) { cx += x * grow; cz += z * grow; }
      cx /= pts.length; cz /= pts.length;
      const g = this.keep(prism(pts.map(([x, z]) => [x * grow - cx, z * grow - cz] as const), TILE_H));
      const mesh = new THREE.Mesh(g, mat);
      mesh.visible = false;
      this.tile.add(mesh);
      let ox = cx - c[0], oz = cz - c[1];
      const ol = Math.hypot(ox, oz) || 1;
      ox /= ol; oz /= ol;
      const out = 0.08 + 0.22 * r();
      const axis = new THREE.Vector3(r() - 0.5, (r() - 0.5) * 0.4, r() - 0.5);
      if (axis.lengthSq() < 1e-4) axis.set(1, 0, 0);
      this.chunks.push({
        mesh, x: cx, z: cz, delay: r() * STAGGER_S,
        vx: ox * out, vy: 0.1 * r(), vz: oz * out,
        axis: axis.normalize(), spin: (r() < 0.5 ? -1 : 1) * (1.2 + 2.6 * r()),
        from: new THREE.Vector3(), turn: new THREE.Quaternion(),
      });
    }
    this.dust = dustPuff(this.mats.dust, r);
    this.keep(this.dust.mat);
    this.keep(this.dust.geo);
    this.tile.add(this.dust.points);
  }

  /** Where a chunk is t seconds after the block let go. */
  private pose(c: Chunk, at: number) {
    const t = Math.max(0, at - c.delay);
    c.mesh.position.set(c.x + c.vx * t, c.vy * t - 0.5 * GRAVITY * t * t, c.z + c.vz * t);
    c.mesh.quaternion.setFromAxisAngle(c.axis, c.spin * t);
  }

  private crumble() {
    this.build();
    cancelTweens(this.stressTag);
    // Undone and redone quickly: a half-gathered block starts again from whole.
    this.showChunks(false);
    this.slab.visible = true;
    const from = this.stress;
    tween(from, GIVING_WAY, CRACK_S, (v) => this.setStress(v),
      { ease: ease.outCubic, tag: this.fallTag, done: () => this.drop() });
  }

  private drop() {
    const still = reducedMotion();
    this.slab.visible = false;
    this.setStress(0);
    for (const c of this.chunks) this.pose(c, 0);
    this.setFade(1);
    this.showChunks(true);
    if (still) {
      // No tumbling and no dust: the broken block simply fades away.
      tween(1, 0, 0.3, (v) => this.setFade(v), { ease: ease.outCubic, tag: this.fallTag, done: () => this.showChunks(false) });
      return;
    }
    const puff = this.dust!;
    puff.points.visible = true;
    tween(0, FALL_S, FALL_S, (t) => {
      for (const c of this.chunks) this.pose(c, t);
      const f = Math.min(1, Math.max(0, (t - 0.4) / (FALL_S - 0.4)));
      this.setFade(1 - f * f * (3 - 2 * f));
      puff.mat.uniforms.uT.value = t / FALL_S;
    }, {
      ease: ease.linear, tag: this.fallTag,
      done: () => { this.showChunks(false); puff.points.visible = false; },
    });
  }

  /** The chunks drift back up, turn home and close into the whole block. */
  private reform() {
    this.build();
    const falling = this.chunks[0].mesh.visible;
    const whole = this.slab.visible;
    cancelTweens(this.fallTag);
    if (this.dust) this.dust.points.visible = false;
    // Undone while it was only cracking: nothing has left yet, so just ease the cracks shut.
    if (whole) {
      this.settle();
      return;
    }
    const still = reducedMotion();
    const fade = falling ? this.chunkMat!.uniforms.uOpacity.value as number : 0;
    for (const c of this.chunks) {
      if (still) this.pose(c, 0);
      else if (!falling) this.pose(c, c.delay + 0.3);
      c.from.copy(c.mesh.position);
      c.turn.copy(c.mesh.quaternion);
    }
    this.setFade(fade);
    this.showChunks(true);
    tween(0, 1, still ? 0.2 : REFORM_S, (f) => {
      for (const c of this.chunks) {
        c.mesh.position.set(c.from.x + (c.x - c.from.x) * f, c.from.y * (1 - f), c.from.z + (c.z - c.from.z) * f);
        c.mesh.quaternion.slerpQuaternions(c.turn, IDENTITY, f);
      }
      this.setFade(fade + (1 - fade) * f);
    }, { ease: ease.outCubic, tag: this.fallTag, done: () => { this.setStress(1); this.settle(); } });
  }

  /** Back to a whole block, its cracks easing to where the load on it says they belong. */
  private settle() {
    this.showChunks(false);
    this.slab.visible = true;
    tween(this.stress, this.loaded ? 1 : 0, 0.3, (v) => this.setStress(v), { ease: ease.outCubic, tag: this.stressTag });
  }

  dispose() {
    cancelTweens(this.fallTag);
    cancelTweens(this.stressTag);
    for (const d of this.disposables) d.dispose();
  }
}
