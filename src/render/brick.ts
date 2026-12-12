// The brick, its two halves and the ghost (GAME_PLAN §6.1, §9). A roll is a 90° pivot about the
// brick's own leading bottom edge. A fall is a small rigid-body sim: the brick tips about the rim
// of the tile that still holds it, under gravity, and is then released into free flight, keeping
// its velocity and spin. Every animation returns a promise so the game can play events in order.
// Its character (GAME_PLAN §24) sits on top: skins, decal faces and idle life only ever touch the
// materials and the inner squash group, never the pose.
import * as THREE from 'three';
import type { Body, Brick, Cell, Dir } from '../core/grid';
import { DELTA, sameCell } from '../core/grid';
import { cancelTweens, damp, ease, reducedMotion, tween } from '../anim/motion';
import type { SkinId } from '../app/store';
import { camRight, depthUniforms } from './materials';
import type { Palette } from './palette';
import { BRICK_L, BRICK_W, GOAL_DEPTH, TILE } from './shapes';
import { brickGeometry, cubeGeometry, halfGeometry, splitFaceGeometry } from './brickGeometry';
import { type FaceDecal, FaceKit, type FaceMood } from './faces';
import type { Fx } from './fx';
import { type SkinMaterials, restAlpha, skinMaterials } from './skins';

export const ROLL_S = 0.17;
export const STEP_S = 0.13;

/** Gravity, world units/s²: stronger than "real" at this scale, so a fall reads snappy. */
const G = 27;
/** Physics sub-step. */
const H = 1 / 240;
/** rad/s: the nudge that starts a tip when no roll momentum points over the edge. */
const KICK = 1.3;
/** 1/s: spin and sideways drift die down in flight, so a fall reads calm rather than flung.
 *  Both use the same rate: then no part of the body swings back into the tile it left. */
const AIR = 3;
/** Sideways speed cap when flight starts; velocity and spin scale down together. */
const DRIFT_CAP = 4.5;
const FADE_FROM_Y = -4.5;
const FALL_END_Y = -8;
const FALL_MAX_S = 2.2;
/** A roll into a fall runs a little longer and ends at full speed. */
const FALL_STRETCH = 1.2;
/** The goal shaft slows the slide a little (friction on the walls). */
const SINK_ACCEL = G * 0.45;

/** Ice: cruising speed (units/s), the speed a slide starts at, and how fast it picks up (1/s). */
const SLIDE_V = 5.6;
const SLIDE_V0 = 3.4;
const SLIDE_K = 14;
/** The last stretch of a slide, where it eases out. The promise resolves as it begins, so the next
 *  cell (or a fall) can carry the speed on instead of stopping and starting. */
const SLIDE_TAIL = 0.34;
/** Lean back while gliding, radians. */
const SLIDE_LEAN = 0.075;
/** Distance between puffs of frost. */
const FROST_EVERY = 0.16;
/** rad/s: how a piece that runs off the ice pitches forward. */
const SLIDE_PITCH = 2.4;

/** Idle life: the first lean, the first yawn, and the quiet cycle they repeat on (seconds). */
const LEAN_AT = 10;
const YAWN_AT = 25;
const IDLE_CYCLE = 30;
const LEAN_S = 6;
const YAWN_S = 4.2;

interface Pose { pos: THREE.Vector3; quat: THREE.Quaternion }
interface Carry { v: THREE.Vector3; w: THREE.Vector3 }
interface Piece {
  /** Pose: position and orientation. */
  o: THREE.Group;
  /** Squash and stretch, kept apart so it never fights the pose. */
  inner: THREE.Group;
  /** Local size. */
  dims: THREE.Vector3;
  sqTag: string;
  /** A squash (or a wiggle) is using the inner group. */
  squashing: boolean;
  mats: () => THREE.ShaderMaterial[];
  /** Opacity on top of the skin's own. */
  fade: number;
  face: FaceDecal;
  /** Orientation before the move in flight, so a rewind puts the same side of the skin back up. */
  home: THREE.Quaternion;
  glide: Glide | null;
  /** Current lean of a slide, radians (negative = back). */
  lean: number;
}
/** The eased end of a slide: still `rem` short of `target`, moving at `v` along `n`. */
interface Glide { v: number; rem: number; n: THREE.Vector3; target: THREE.Vector3 }
interface Tip {
  P: THREE.Vector3; a: THREE.Vector3; n: THREE.Vector3; r0: THREE.Vector3; q0: THREE.Quaternion;
  k2: number; th: number; thd: number; release: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Z = new THREE.Vector3(0, 0, 1);
const LIE_X = new THREE.Quaternion().setFromAxisAngle(AXIS_Z, Math.PI / 2);
const LIE_Z = new THREE.Quaternion().setFromAxisAngle(AXIS_X, Math.PI / 2);
const BRICK_DIMS = new THREE.Vector3(BRICK_W, BRICK_L, BRICK_W);
const CUBE_DIMS = new THREE.Vector3(BRICK_W, BRICK_W, BRICK_W);

export function brickPose(b: Brick): Pose {
  if (b.k === 'S') return { pos: new THREE.Vector3(b.x, BRICK_L / 2, b.y), quat: new THREE.Quaternion() };
  if (b.k === 'H') return { pos: new THREE.Vector3(b.x + 0.5, BRICK_W / 2, b.y), quat: LIE_X.clone() };
  return { pos: new THREE.Vector3(b.x, BRICK_W / 2, b.y + 0.5), quat: LIE_Z.clone() };
}
const cubePose = (c: Cell): Pose => ({ pos: new THREE.Vector3(c[0], BRICK_W / 2, c[1]), quat: new THREE.Quaternion() });

const dirVec = (d: Dir) => new THREE.Vector3(DELTA[d][0], 0, DELTA[d][1]);
/** The axis a body turns about to tip toward n: a positive angle lowers the n side. */
const tipAxis = (n: THREE.Vector3) => new THREE.Vector3().crossVectors(UP, n).normalize();
/** The grid direction nearest a horizontal offset. */
const cardinal = (dx: number, dz: number) =>
  Math.abs(dx) >= Math.abs(dz) ? new THREE.Vector3(Math.sign(dx) || 1, 0, 0) : new THREE.Vector3(0, 0, Math.sign(dz));

/** Half of a body's extent along a world direction. */
function halfExtent(q: THREE.Quaternion, dims: THREE.Vector3, n: THREE.Vector3) {
  const l = n.clone().applyQuaternion(q.clone().invert());
  return (Math.abs(l.x) * dims.x + Math.abs(l.y) * dims.y + Math.abs(l.z) * dims.z) / 2;
}

/** The local axis that points most nearly along world up, and which way. */
function upAxis(q: THREE.Quaternion) {
  const l = UP.clone().applyQuaternion(q.clone().invert());
  const a = [Math.abs(l.x), Math.abs(l.y), Math.abs(l.z)];
  const idx = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2;
  return { idx, sign: Math.sign(l.getComponent(idx)) || 1 };
}

/** Rest orientations are 90° multiples, whose quaternion parts are 0, ±½, ±√½ or ±1: snap to
 *  them so many rolls never drift. */
const SNAPS = [0, 0.5, Math.SQRT1_2, 1];
function snapQuat(q: THREE.Quaternion) {
  const s = (c: number) => {
    for (const v of SNAPS) if (Math.abs(Math.abs(c) - v) < 0.02) return Math.sign(c) * v;
    return c;
  };
  return q.set(s(q.x), s(q.y), s(q.z), s(q.w)).normalize();
}

/** Smooth start, linear finish: no deceleration, so a roll hands its full speed to the fall. */
const T0 = 0.4, EC = 1 - T0 / 2;
const easeInLinear = (t: number) => (t < T0 ? (t * t) / (2 * T0 * EC) : (t - T0 / 2) / EC);
const END_SLOPE = 1 / EC;
const easeInQuad = (t: number) => t * t;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const isRest = (q: THREE.Quaternion) =>
  [q.x, q.y, q.z, q.w].every((c) => SNAPS.some((v) => Math.abs(Math.abs(c) - v) < 0.02));

/** Squared distance from a point to the line through the origin along the unit vector `a`. */
const perpSq = (r: THREE.Vector3, a: THREE.Vector3) => r.lengthSq() - r.dot(a) ** 2;

/** A small random horizontal spin, so a straight drop doesn't look stiff. */
function wobble(mag: number) {
  const a = Math.random() * Math.PI * 2;
  return new THREE.Vector3(Math.cos(a) * mag, 0, Math.sin(a) * mag);
}

let uidSeq = 0;

export class BrickView {
  readonly group = new THREE.Group();
  readonly brick: THREE.Group;
  readonly cubes: [THREE.Group, THREE.Group];
  private readonly tag: string;
  private brickP: Piece;
  private cubeP: [Piece, Piece];
  private cubeBodies: [THREE.Mesh, THREE.Mesh];
  private brickBody: THREE.Mesh;
  private cubeFaces: [THREE.Mesh, THREE.Mesh];
  private look: SkinMaterials;
  private skin: SkinId;
  private faces = new FaceKit();
  private facesOn = true;
  /** Seconds since anything last moved; idle life waits for this as well as for the player. */
  private calm = 0;
  /** The piece idle life is posing right now. */
  private dozing: Piece | null = null;
  /** Whether the body was last whole or split (visibility can't say: a fallen piece is hidden). */
  private whole = true;
  /** Where the frost of a slide goes; the game sets it. */
  fx: Fx | null = null;
  private ghost: THREE.Mesh;
  private ghostCube: THREE.Mesh;
  private ghostMat: THREE.MeshBasicMaterial;
  /** Momentum a falling roll or step hands on to the fall that follows it. */
  private carry = new Map<THREE.Object3D, Carry>();
  private act: 0 | 1 = 0;
  private time = 0;
  private disposables: { dispose(): void }[] = [];

  constructor(private readonly palette: Palette, opts: { skin?: SkinId } = {}) {
    this.tag = `brick-${++uidSeq}`;
    this.skin = opts.skin ?? 'terracotta';
    this.look = skinMaterials(this.skin, palette);
    const shape = this.look.shape;

    const mkPiece = (o: THREE.Group, inner: THREE.Group, dims: THREE.Vector3, name: string, mats: () => THREE.ShaderMaterial[]): Piece => {
      o.add(inner);
      return {
        o, inner, dims, mats, sqTag: `${this.tag}-sq-${name}`, squashing: false, fade: 1,
        face: this.faces.add(inner), home: new THREE.Quaternion(), glide: null, lean: 0,
      };
    };

    const brickInner = new THREE.Group();
    this.brickBody = new THREE.Mesh(brickGeometry(shape), this.look.whole);
    this.brickBody.castShadow = true;
    brickInner.add(this.brickBody);
    this.brick = new THREE.Group();
    this.brickP = mkPiece(this.brick, brickInner, BRICK_DIMS, 'b', () => [this.look.whole]);

    const halfG = halfGeometry(shape), faceG = splitFaceGeometry(shape);
    const mk = (i: 0 | 1): [Piece, THREE.Mesh, THREE.Mesh] => {
      const m = new THREE.Mesh(halfG, this.look.halves[i]);
      m.castShadow = true;
      m.name = 'cube';
      const f = new THREE.Mesh(faceG, this.look.splits[i]);
      f.castShadow = true;
      // The top half's split face is its bottom; the bottom half's is its top.
      if (i === 1) m.rotation.x = f.rotation.x = Math.PI;
      const inner = new THREE.Group();
      inner.add(m, f);
      const g = new THREE.Group();
      g.visible = false;
      g.userData.cube = i;
      return [mkPiece(g, inner, CUBE_DIMS, String(i), () => [this.look.halves[i], this.look.splits[i]]), m, f];
    };
    const [c0, m0, f0] = mk(0), [c1, m1, f1] = mk(1);
    this.cubeP = [c0, c1];
    this.cubeBodies = [m0, m1];
    this.cubeFaces = [f0, f1];
    this.cubes = [c0.o, c1.o];
    this.look.setActive(0);
    this.faces.setInk(this.look.ink);

    this.ghostMat = this.keep(new THREE.MeshBasicMaterial({ color: palette.ghost, transparent: true, opacity: 0.38, depthWrite: false }));
    this.ghost = new THREE.Mesh(this.keep(brickGeometry()), this.ghostMat);
    this.ghostCube = new THREE.Mesh(this.keep(cubeGeometry()), this.ghostMat);
    this.ghost.visible = this.ghostCube.visible = false;
    this.ghost.renderOrder = this.ghostCube.renderOrder = 10;
    this.group.add(this.brick, ...this.cubes, this.ghost, this.ghostCube);
  }

  private keep<T extends { dispose(): void }>(x: T): T {
    this.disposables.push(x);
    return x;
  }

  private static apply(o: THREE.Object3D, pose: Pose) {
    o.position.copy(pose.pos);
    o.quaternion.copy(pose.quat);
  }

  private piece(who: 'brick' | 0 | 1) { return who === 'brick' ? this.brickP : this.cubeP[who]; }

  /** Fades by uniform; the material is only transparent while it is actually see-through, so a
   *  solid brick keeps drawing in the opaque pass. */
  private setOpacity(pcs: readonly Piece[], v: number) {
    for (const pc of pcs) {
      pc.fade = v;
      for (const m of pc.mats()) {
        const a = v * restAlpha(m);
        m.uniforms.uOpacity.value = a;
        m.transparent = a < 0.999;
      }
    }
  }

  // ---------------------------------------------------------------- skin and faces

  /** Change the skin on the spot: same pose, same fade, even halfway through a move. */
  setSkin(id: SkinId) {
    if (id === this.skin) return;
    const old = this.look;
    const oldGeo = [this.brickBody.geometry, this.cubeBodies[0].geometry, this.cubeFaces[0].geometry];
    this.skin = id;
    const look = (this.look = skinMaterials(id, this.palette));
    look.time.value = old.time.value;
    look.whole.clippingPlanes = old.whole.clippingPlanes;
    this.brickBody.geometry = brickGeometry(look.shape);
    this.brickBody.material = look.whole;
    const halfG = halfGeometry(look.shape), faceG = splitFaceGeometry(look.shape);
    for (const i of [0, 1] as const) {
      this.cubeBodies[i].geometry = halfG;
      this.cubeBodies[i].material = look.halves[i];
      this.cubeFaces[i].geometry = faceG;
      this.cubeFaces[i].material = look.splits[i];
    }
    look.setActive(this.act);
    this.faces.setInk(look.ink);
    for (const pc of [this.brickP, ...this.cubeP]) this.setOpacity([pc], pc.fade);
    old.dispose();
    for (const g of oldGeo) g.dispose();
  }

  /** Little faces while falling, yawning and being petted. */
  setFaces(on: boolean) {
    this.facesOn = on;
    if (!on) this.faces.clear();
  }

  /** Put a face on the side of a piece that looks toward `toward` (default: its top). */
  private showFace(pc: Piece, mood: FaceMood, seconds = Infinity, toward: THREE.Vector3 = UP) {
    if (!this.facesOn) return;
    const screenUp = new THREE.Vector3().crossVectors(depthUniforms.uViewDir.value, camRight.value);
    pc.face.show(mood, pc.o.quaternion, pc.dims, toward, screenUp, seconds);
  }

  /** The side that will face the camera a moment into a spin: a face on it can actually be read. */
  private viewSide(q: THREE.Quaternion, w: THREE.Vector3) {
    const view = depthUniforms.uViewDir.value;
    const ang = w.length() * 0.2;
    const turn = new THREE.Quaternion();
    if (ang > 1e-6) turn.setFromAxisAngle(w.clone().normalize(), ang);
    let best = UP, bestScore = -Infinity;
    for (const i of [0, 1, 2]) {
      for (const sign of [1, -1]) {
        const now = new THREE.Vector3().setComponent(i, sign).applyQuaternion(q);
        const then = now.clone().applyQuaternion(turn);
        // It has to be visible now too, and the top wins when it's close.
        const score = then.dot(view) + 0.4 * now.dot(view) + 0.25 * now.y;
        if (score > bestScore) { bestScore = score; best = now; }
      }
    }
    return best;
  }

  private anim(dur: number, set: (f: number) => void, e: (t: number) => number = ease.linear) {
    return new Promise<void>((res) => tween(0, 1, dur, (f) => { this.calm = 0; set(f); }, { ease: e, tag: this.tag, done: res }));
  }

  private wait(s: number) { return this.anim(s, () => {}); }

  /** Calls `tick(dt)` every frame until it returns true, or `maxS` passes. */
  private loop(maxS: number, tick: (dt: number) => boolean) {
    return new Promise<void>((res) => {
      let last = 0, over = false;
      const finish = () => { if (!over) { over = true; res(); } };
      tween(0, maxS, maxS, (t) => {
        if (over) return;
        this.calm = 0;
        const dt = t - last;
        last = t;
        if (tick(dt)) { finish(); cancelTweens(this.tag); }
      }, { ease: ease.linear, tag: this.tag, done: finish });
    });
  }

  private stopAll() {
    for (const t of ['', '-shake', '-pulse0', '-pulse1']) cancelTweens(this.tag + t);
    for (const pc of [this.brickP, ...this.cubeP]) this.wake(pc);
  }

  /** A move is starting: end any squash, idle pose or idle face on the piece at once. */
  private wake(pc: Piece) {
    this.calm = 0;
    if (this.dozing === pc) this.dozing = null;
    this.stopSquash(pc);
    const m = pc.face.mood;
    if (m === 'sleepy' || m === 'happy') pc.face.clear();
  }

  /** Snap to a body with no animation. */
  set(body: Body) {
    this.stopAll();
    this.faces.clear();
    this.carry.clear();
    this.look.whole.clippingPlanes = [];
    const whole = body.k !== 'C';
    const poses = body.k === 'C' ? [cubePose(body.a), cubePose(body.b)] : [brickPose(body)];
    const shown: Piece[] = whole ? [this.brickP] : [...this.cubeP];
    for (const pc of [this.brickP, ...this.cubeP]) {
      pc.o.scale.setScalar(1);
      pc.o.userData.pulse = false;
      if (!shown.includes(pc)) this.takeGlide(pc);
    }
    shown.forEach((pc, i) => {
      const pose = poses[i];
      // Keep the side of the skin that was up: a patterned skin must not flip when the game snaps
      // to a pose the piece is already in, or rewinds a fall.
      if (this.whole === whole) pose.quat.copy(this.restQuat(pc, pose.quat));
      if (pc.glide && pc.glide.target.distanceTo(pose.pos) < 1e-3) {
        // Snapping to where a slide is already easing to: let it finish.
        pc.o.quaternion.copy(pose.quat);
        pc.o.position.y = pose.pos.y;
      } else {
        this.takeGlide(pc);
        BrickView.apply(pc.o, pose);
      }
      pc.home.copy(pose.quat);
    });
    this.whole = whole;
    this.setOpacity([this.brickP, ...this.cubeP], 1);
    this.brick.visible = whole;
    this.cubes[0].visible = this.cubes[1].visible = !whole;
    if (body.k === 'C') this.setActive(body.act);
  }

  /** The piece's own resting orientation that fits `want` (same long axis), else `want` itself. */
  private restQuat(pc: Piece, want: THREE.Quaternion) {
    for (const q of [pc.o.quaternion, pc.home]) {
      if (!isRest(q)) continue;
      if (pc !== this.brickP) return snapQuat(q.clone());
      const a = UP.clone().applyQuaternion(q), b = UP.clone().applyQuaternion(want);
      if (Math.abs(a.dot(b)) > 0.99) return snapQuat(q.clone());
    }
    return want;
  }

  setActive(act: 0 | 1) {
    this.act = act;
    this.calm = 0;
    this.look.setActive(act);
  }

  // ---------------------------------------------------------------- rolling

  /** Pivot a piece 90° about its own leading bottom edge, ending exactly at `end`. */
  private pivot(pc: Piece, start: THREE.Vector3, end: THREE.Vector3, d: Dir, dur: number, falling: boolean) {
    const o = pc.o;
    this.wake(pc);
    cancelTweens(`${this.tag}-shake`);
    this.carry.delete(o);
    // Still easing out of a slide: roll from where it really is (the pivot folds the rest in).
    if (this.takeGlide(pc)) start = o.position.clone().setY(start.y);
    o.position.copy(start);
    pc.home.copy(o.quaternion);
    const n = dirVec(d), a = tipAxis(n), angle = Math.PI / 2;
    const e = halfExtent(o.quaternion, pc.dims, n);
    const pivot = new THREE.Vector3(start.x + n.x * e, 0, start.z + n.z * e);
    const off0 = start.clone().sub(pivot);
    const q0 = o.quaternion.clone();
    // The real orientation is kept (not a canonical one), so the clay grain and a cube's split
    // face never jump when a roll ends.
    const qEnd = snapQuat(new THREE.Quaternion().setFromAxisAngle(a, angle).multiply(q0));
    // The brick is a little narrower than its cells, so a true pivot lands it just short of the
    // cell centre: fold that difference in over the roll instead of popping at the end.
    const fix = end.clone().sub(off0.clone().applyAxisAngle(a, angle).add(pivot));
    fix.y = 0;
    if (falling) dur *= FALL_STRETCH;
    if (reducedMotion()) dur *= 0.6;
    const q = new THREE.Quaternion(), off = new THREE.Vector3();
    return new Promise<void>((res) => tween(0, 1, dur, (f) => {
      this.calm = 0;
      q.setFromAxisAngle(a, angle * f);
      o.position.copy(pivot).add(off.copy(off0).applyQuaternion(q)).addScaledVector(fix, f);
      o.quaternion.copy(q).multiply(q0);
    }, {
      ease: falling ? easeInLinear : ease.inOutSine,
      tag: this.tag,
      done: () => {
        o.position.copy(end);
        o.quaternion.copy(qEnd);
        if (falling) {
          const w = a.clone().multiplyScalar((angle * END_SLOPE) / dur);
          this.carry.set(o, { w, v: new THREE.Vector3().crossVectors(w, end.clone().sub(pivot)) });
        }
        res();
      },
    }));
  }

  roll(from: Brick, to: Brick, d: Dir, opts: { falling?: boolean } = {}) {
    this.hideGhost();
    const o = this.brick;
    // Guard against a stale orientation: the long axis must match `from`.
    const ax = UP.clone().applyQuaternion(o.quaternion);
    const want = from.k === 'S' ? ax.y : from.k === 'H' ? ax.x : ax.z;
    if (Math.abs(want) < 0.7) o.quaternion.copy(brickPose(from).quat);
    return this.pivot(this.brickP, brickPose(from).pos, brickPose(to).pos, d, ROLL_S, opts.falling === true);
  }

  step(cube: 0 | 1, from: Cell, to: Cell, d: Dir, opts: { falling?: boolean } = {}) {
    this.hideGhost();
    return this.pivot(this.cubeP[cube], cubePose(from).pos, cubePose(to).pos, d, STEP_S, opts.falling === true);
  }

  /** A subtle squash as a roll lands: lying lands heavier, standing is a short tock. */
  land() {
    if (this.brick.visible) {
      const standing = Math.abs(UP.clone().applyQuaternion(this.brick.quaternion).y) > 0.7;
      this.squash(this.brickP, standing ? 0.035 : 0.065, standing ? 0.15 : 0.24);
    } else if (this.cubes[this.act].visible) this.squash(this.cubeP[this.act], 0.045, 0.18);
  }

  /** Squash along world up and spring back with a hint of stretch; the base stays on the floor. */
  private squash(pc: Piece, amp: number, dur: number) {
    if (reducedMotion()) return;
    this.stopSquash(pc);
    if (this.dozing === pc) this.dozing = null;
    amp *= this.look.squish;
    pc.squashing = true;
    tween(0, 1, dur, (f) => {
      this.calm = 0;
      this.bend(pc, null, 0, -amp * Math.sin(1.8 * Math.PI * f) * (1 - f) * (1 - f));
    }, { ease: ease.linear, tag: pc.sqTag, done: () => this.stopSquash(pc) });
  }

  private stopSquash(pc: Piece) {
    cancelTweens(pc.sqTag);
    pc.squashing = false;
    pc.lean = 0;
    pc.inner.scale.setScalar(1);
    pc.inner.position.set(0, 0, 0);
    pc.inner.quaternion.identity();
  }

  /**
   * Pose the inner group only: stretch by `k` along world up (negative squashes) with the base on
   * the floor, then lean by `th` toward `n` about the bottom edge on that side, so no corner ever
   * digs into the tile.
   */
  private bend(pc: Piece, n: THREE.Vector3 | null, th: number, k: number) {
    const q = pc.o.quaternion, inner = pc.inner;
    const { idx, sign } = upAxis(q);
    const hh = pc.dims.getComponent(idx) / 2;
    inner.scale.setScalar(1 - k * 0.5).setComponent(idx, 1 + k);
    inner.position.set(0, 0, 0).setComponent(idx, sign * k * hh);
    if (!n || Math.abs(th) < 1e-6) { inner.quaternion.identity(); return; }
    const back = q.clone().invert();
    const toward = n.clone().multiplyScalar(Math.sign(th));
    const edge = toward.clone().multiplyScalar(halfExtent(q, pc.dims, toward)).setY(-hh).applyQuaternion(back);
    inner.quaternion.setFromAxisAngle(tipAxis(toward).applyQuaternion(back), Math.abs(th));
    inner.position.sub(edge).applyQuaternion(inner.quaternion).add(edge);
  }

  // ---------------------------------------------------------------- sliding on ice

  /** Stop the eased end of a slide where it is and hand over its speed (0 if there was none). */
  private takeGlide(pc: Piece): number {
    const g = pc.glide;
    if (!g) return 0;
    cancelTweens(`${pc.sqTag}-glide`);
    pc.glide = null;
    return g.v;
  }

  /**
   * Glide one cell over ice, leaning back a little. Resolves just before the piece comes to rest:
   * calling `slide` again at once keeps the speed, a `fall` shoots off the edge with it, and with
   * neither the piece eases to a stop on its own.
   */
  async slide(who: 'brick' | 0 | 1, from: Brick | Cell, to: Brick | Cell, d: Dir): Promise<void> {
    this.hideGhost();
    const pc = this.piece(who), o = pc.o, n = dirVec(d);
    const at = (b: Brick | Cell) => ('k' in b ? brickPose(b) : cubePose(b)).pos;
    const start = at(from), target = at(to);
    const chained = pc.glide !== null && pc.glide.n.dot(n) > 0.9;
    let v = this.takeGlide(pc);
    cancelTweens(`${this.tag}-shake`);
    this.carry.delete(o);
    this.calm = 0;
    if (!chained) {
      // The landing squash of the roll before may still be playing: let it, unlike other moves.
      if (!pc.squashing) this.wake(pc);
      pc.home.copy(o.quaternion);
      v = SLIDE_V0;
      if (Math.hypot(o.position.x - start.x, o.position.z - start.z) > 0.6) o.position.copy(start);
    }
    o.position.y = target.y;
    const rm = reducedMotion();
    let rem = target.clone().sub(o.position).dot(n);
    const total = Math.max(rem, 1e-3);
    // Whatever it is off its line by melts away along the slide.
    const off = o.position.clone().addScaledVector(n, rem).sub(target);
    const stopAt = rm ? 0 : SLIDE_TAIL;
    // Use up the whole frame even past that point, or every cell boundary would show a hitch.
    const floor = rm ? 0 : SLIDE_TAIL / 4;
    const width = halfExtent(o.quaternion, pc.dims, new THREE.Vector3(Math.abs(n.z), 0, Math.abs(n.x)));
    const behind = halfExtent(o.quaternion, pc.dims, n);
    let acc = 0, frost = chained ? 0 : FROST_EVERY;
    await this.loop(1.2, (dt) => {
      acc += Math.min(dt, 0.1);
      while (acc >= H && rem > floor) {
        acc -= H;
        v += (SLIDE_V - v) * SLIDE_K * H;
        rem -= v * H;
        frost += v * H;
      }
      o.position.copy(target).addScaledVector(n, -rem).addScaledVector(off, Math.max(0, rem) / total);
      if (!rm) {
        pc.lean = damp(pc.lean, -SLIDE_LEAN * (v / SLIDE_V), 12, dt);
        if (!pc.squashing) this.bend(pc, n, pc.lean, 0);
      }
      if (frost >= FROST_EVERY) {
        frost = 0;
        this.fx?.frost(o.position.clone().addScaledVector(n, -behind).setY(0), n, width);
      }
      return rem <= stopAt;
    });
    if (rm) { o.position.copy(target); return; }
    this.easeOut(pc, n, target, rem, v);
  }

  /** The end of a slide: steady braking to the target, with a small rock forward as it stops. */
  private easeOut(pc: Piece, n: THREE.Vector3, target: THREE.Vector3, rem: number, v: number) {
    const g: Glide = { v, rem, n, target };
    const lean0 = pc.lean;
    pc.glide = g;
    // Braking evenly from v to 0 over `rem` takes 2·rem / v.
    tween(0, 1, (2 * rem) / v, (f) => {
      this.calm = 0;
      g.rem = rem * (1 - f) * (1 - f);
      g.v = v * (1 - f);
      // x and z only: a sink into the goal may already be moving it down.
      pc.o.position.x = target.x - n.x * g.rem;
      pc.o.position.z = target.z - n.z * g.rem;
      pc.lean = lean0 * (1 - f) * (1 - f) + 0.4 * SLIDE_LEAN * Math.sin(Math.PI * f) * f;
      if (!pc.squashing) this.bend(pc, n, pc.lean, 0);
    }, {
      ease: ease.linear,
      tag: `${pc.sqTag}-glide`,
      done: () => {
        if (pc.glide === g) pc.glide = null;
        if (!pc.squashing) this.stopSquash(pc);
      },
    });
  }

  /** A fall follows the slide: run out the last stretch at full speed instead of braking. */
  private async runOut(pc: Piece, g: Glide): Promise<THREE.Vector3> {
    const v = Math.max(this.takeGlide(pc), SLIDE_V0);
    let rem = g.rem;
    await this.loop(0.4, (dt) => {
      rem = Math.max(0, rem - v * dt);
      pc.o.position.x = g.target.x - g.n.x * rem;
      pc.o.position.z = g.target.z - g.n.z * rem;
      pc.lean = damp(pc.lean, 0, 14, dt);
      if (!pc.squashing) this.bend(pc, g.n, pc.lean, 0);
      return rem <= 0;
    });
    if (!pc.squashing) this.stopSquash(pc);
    return g.n.clone().multiplyScalar(v);
  }

  // ---------------------------------------------------------------- idle life

  /**
   * Call every frame with the seconds since the player's last input. A slight lean at 10 s, a slow
   * yawn at 25 s, then both again every half minute. It poses only the inner group, waits until
   * nothing else has moved for as long, and any move ends it at once.
   */
  idle(seconds: number) {
    const t = Math.min(seconds, this.calm);
    const pc = this.brick.visible ? this.brickP : this.cubes[this.act].visible ? this.cubeP[this.act] : null;
    const awake = !pc || t < LEAN_AT || reducedMotion();
    if (this.dozing && (awake || this.dozing !== pc)) {
      this.stopSquash(this.dozing);
      this.dozing = null;
    }
    if (!pc || awake || pc.squashing || pc.glide) return;
    const u = (t - LEAN_AT) % IDLE_CYCLE, round = Math.floor((t - LEAN_AT) / IDLE_CYCLE);
    const y = u - (YAWN_AT - LEAN_AT);
    // Lean over the long side of a lying brick, one way and then the other.
    const long = UP.clone().applyQuaternion(pc.o.quaternion);
    const n = pc === this.brickP && Math.abs(long.x) > 0.7 ? AXIS_Z : AXIS_X;
    const side = round % 2 === 0 ? 1 : -1;
    if (u < LEAN_S) {
      this.dozing = pc;
      this.bend(pc, n, side * 0.04 * smooth(0, 1.5, u) * (1 - smooth(LEAN_S - 1.5, LEAN_S, u)), 0);
    } else if (y >= 0 && y < YAWN_S) {
      this.dozing = pc;
      // Crouch a little, stretch up tall and hold, then sag back with a tiny sigh.
      const k = -0.035 * smooth(0, 0.6, y) * (1 - smooth(0.6, 1.1, y))
        + 0.075 * smooth(0.8, 2, y) * (1 - smooth(2.6, 3.3, y))
        - 0.02 * smooth(3, 3.4, y) * (1 - smooth(3.4, YAWN_S, y));
      const sway = 0.022 * smooth(0.9, 2, y) * (1 - smooth(2.5, 3.4, y));
      this.bend(pc, n, -side * sway, k);
      // Renewed every frame, so it fades by itself when the yawn ends or is cut short.
      if (y > 0.3 && y < 3.5) this.showFace(pc, 'sleepy', 0.25);
    } else if (this.dozing) {
      this.stopSquash(pc);
      this.dozing = null;
    }
  }

  /** Petted: a happy little wiggle. */
  wiggle() {
    const pc = this.brick.visible ? this.brickP : this.cubeP[this.act];
    // Never over a move: it would fight the roll or the slide it belongs to.
    if (!pc.o.visible || pc.fade < 1 || pc.glide || (this.calm < 0.05 && !pc.squashing)) return;
    this.wake(pc);
    this.showFace(pc, 'happy', 0.9);
    if (reducedMotion()) return;
    pc.squashing = true;
    const n = cardinal(camRight.value.x, camRight.value.z);
    const give = 0.6 + 0.4 * this.look.squish;
    tween(0, 1, 0.62, (f) => {
      this.calm = 0;
      const out = (1 - f) * (1 - f);
      this.bend(pc, n, 0.085 * give * Math.sin(Math.PI * 5 * f) * out, 0.035 * give * Math.sin(Math.PI * 3 * f) * out);
    }, { ease: ease.linear, tag: pc.sqTag, done: () => this.stopSquash(pc) });
  }

  // ---------------------------------------------------------------- falling

  /** The cells under the lying or standing brick, read from its pose. */
  private footprint(): Cell[] {
    const o = this.brick;
    const ax = UP.clone().applyQuaternion(o.quaternion);
    const x = o.position.x, z = o.position.z;
    if (Math.abs(ax.y) > 0.7) return [[Math.round(x), Math.round(z)]];
    if (Math.abs(ax.x) > Math.abs(ax.z)) return [[Math.round(x - 0.5), Math.round(z)], [Math.round(x + 0.5), Math.round(z)]];
    return [[Math.round(x), Math.round(z - 0.5)], [Math.round(x), Math.round(z + 0.5)]];
  }

  /**
   * Fall out of the level. `d` is the direction it was moving (null for an idle cube); `held` the
   * cells that still hold it. A lying brick with one end held tips over that tile's rim; a cube
   * that stepped off keeps turning over the rim it left; anything else drops, carrying the
   * momentum of the roll that took it there (none for a beam sliding away).
   */
  async fall(who: 'brick' | 0 | 1, d: Dir | null, held: readonly Cell[] = [], reason: 'edge' | 'beam' | 'crack' = 'edge') {
    this.hideGhost();
    const pc = this.piece(who);
    const carry = this.carry.get(pc.o);
    this.carry.delete(pc.o);
    if (this.dozing === pc) this.wake(pc);
    // Off the ice: the fall starts at the speed the slide had.
    const ran = pc.glide ? await this.runOut(pc, pc.glide) : null;
    if (reducedMotion()) return this.fadeAway(pc);
    if (reason === 'crack') {
      // The glass breaks first (the board throws the shards), then the brick drops through.
      await this.wait(0.08);
      return this.flight(pc, new THREE.Vector3(), wobble(0.35));
    }
    const v = reason === 'edge' && carry ? carry.v.clone() : new THREE.Vector3();
    const w = reason === 'edge' && carry ? carry.w.clone() : new THREE.Vector3();
    if (ran && reason === 'edge' && (who !== 'brick' || held.length !== 1)) {
      // Nothing left under it: it flies on and pitches forward as it drops.
      v.copy(ran);
      w.copy(tipAxis(ran)).multiplyScalar(SLIDE_PITCH);
      return this.flight(pc, v, w);
    }
    const tip = this.tipFor(who, pc, d, held, w);
    if (tip) {
      // Momentum that doesn't point over the edge is lost on landing: it lands with a thud first.
      if (who === 'brick' && carry && carry.w.length() > 2 && carry.w.dot(tip.a) < KICK) this.squash(pc, 0.06, 0.22);
      this.showFace(pc, 'tip');
      await this.tipOver(pc, tip, v, w, ran && reason === 'edge' ? Math.max(0, ran.dot(tip.n)) : 0);
    } else if (v.lengthSq() + w.lengthSq() < 1e-6) w.copy(wobble(0.35));
    return this.flight(pc, v, w);
  }

  private tipFor(who: 'brick' | 0 | 1, pc: Piece, d: Dir | null, held: readonly Cell[], w: THREE.Vector3): Tip | null {
    const o = pc.o;
    let P: THREE.Vector3, n: THREE.Vector3, release: number;
    if (who === 'brick') {
      if (held.length !== 1) return null;
      const h = held[0];
      const u = this.footprint().find((c) => !sameCell(c, h));
      if (!u) return null;
      n = new THREE.Vector3(u[0] - h[0], 0, u[1] - h[1]);
      if (Math.abs(n.x) + Math.abs(n.z) !== 1) return null;
      // Pivot on the held tile's rim, just short of the cell boundary the centre of mass is over.
      P = new THREE.Vector3(h[0] + (n.x * TILE) / 2, 0, h[1] + (n.z * TILE) / 2);
      release = 1.05;
    } else {
      if (!d) return null;
      // The step already rolled the cube over the rim of the tile it left; it keeps turning about
      // its trailing bottom edge a little longer before it drops clear.
      n = dirVec(d);
      const e = halfExtent(o.quaternion, pc.dims, n);
      P = new THREE.Vector3(o.position.x - n.x * e, 0, o.position.z - n.z * e);
      release = 0.6;
    }
    const a = tipAxis(n);
    const r0 = o.position.clone().sub(P);
    const perp = r0.clone().addScaledVector(a, -r0.dot(a));
    // k² about the pivot edge: the box about its centre (the two sides across the axis) plus d².
    const A = 2 * halfExtent(o.quaternion, pc.dims, n), B = 2 * halfExtent(o.quaternion, pc.dims, UP);
    const k2 = (A * A + B * B) / 12 + perp.lengthSq();
    return { P, a, n, r0, q0: o.quaternion.clone(), k2, th: 0, thd: Math.max(w.dot(a), KICK), release };
  }

  /**
   * Rotate about the pivot edge with θ'' = τ / (m k²), then hand linear and angular velocity on.
   * Coming off ice (`glide` > 0) the body also keeps slipping over the edge while it turns.
   */
  private tipOver(pc: Piece, t: Tip, v: THREE.Vector3, w: THREE.Vector3, glide = 0) {
    const o = pc.o;
    const q = new THREE.Quaternion(), r = new THREE.Vector3(), r0 = t.r0.clone();
    // k² about the body's own centre; the edge's share grows as it slips out.
    const own = t.k2 - perpSq(t.r0, t.a);
    const reach = halfExtent(t.q0, pc.dims, t.n);
    let acc = 0, released = false;
    return this.loop(1.6, (dt) => {
      acc += Math.min(dt, 0.1);
      while (acc >= H && !released) {
        acc -= H;
        let k2 = t.k2;
        if (glide > 0) {
          r0.addScaledVector(t.n, glide * H);
          k2 = own + perpSq(r0, t.a);
        }
        r.copy(r0).applyAxisAngle(t.a, t.th);
        // Torque of gravity about the edge: ((r × g) · a) with g = (0, -G, 0).
        t.thd += ((G * (r.z * t.a.x - r.x * t.a.z)) / k2) * H;
        t.th += t.thd * H;
        if (t.th >= t.release && r.dot(t.n) > 0) released = true;
        // Slipped clean off before turning that far.
        if (glide > 0 && r0.dot(t.n) >= reach) released = true;
      }
      r.copy(r0).applyAxisAngle(t.a, t.th);
      o.position.copy(t.P).add(r);
      o.quaternion.copy(q.setFromAxisAngle(t.a, t.th)).multiply(t.q0);
      if (released) {
        w.copy(t.a).multiplyScalar(t.thd);
        v.crossVectors(w, r);
        if (glide > 0) v.addScaledVector(t.n.clone().applyAxisAngle(t.a, t.th), glide);
      }
      return released;
    });
  }

  /** Free flight under gravity until out of view, fading near the end. */
  private flight(pc: Piece, v: THREE.Vector3, w: THREE.Vector3) {
    const o = pc.o;
    this.showFace(pc, 'free', Infinity, this.viewSide(o.quaternion, w));
    const side = Math.hypot(v.x, v.z);
    if (side > DRIFT_CAP) {
      const s = DRIFT_CAP / side;
      v.multiplyScalar(s);
      w.multiplyScalar(s);
    }
    const dq = new THREE.Quaternion(), axis = new THREE.Vector3();
    let acc = 0;
    return this.loop(FALL_MAX_S, (dt) => {
      acc += Math.min(dt, 0.1);
      while (acc >= H) {
        acc -= H;
        v.y -= G * H;
        const k = Math.exp(-AIR * H);
        v.x *= k;
        v.z *= k;
        w.multiplyScalar(k);
        o.position.addScaledVector(v, H);
        const ang = w.length() * H;
        if (ang > 1e-9) o.quaternion.premultiply(dq.setFromAxisAngle(axis.copy(w).normalize(), ang));
      }
      o.quaternion.normalize();
      const y = o.position.y;
      this.setOpacity([pc], 1 - smooth(FADE_FROM_Y, FALL_END_Y, y));
      if (y > FALL_END_Y) return false;
      o.visible = false;
      return true;
    });
  }

  /** Reduced motion: a short sink and fade instead of a tumble. */
  private fadeAway(pc: Piece) {
    const o = pc.o, y0 = o.position.y;
    this.showFace(pc, 'free');
    return this.anim(0.35, (f) => {
      o.position.y = y0 - 0.6 * f;
      this.setOpacity([pc], 1 - f);
    }, easeInQuad).then(() => { o.visible = false; });
  }

  /** After a rewind: the body fades in and drops softly into place from just above. */
  async settle(body: Body) {
    this.set(body);
    const pcs = body.k === 'C' ? [this.cubeP[0], this.cubeP[1]] : [this.brickP];
    const ys = pcs.map((pc) => pc.o.position.y);
    const rm = reducedMotion();
    const lift = rm ? 0 : 0.9;
    this.setOpacity(pcs, 0);
    await this.anim(rm ? 0.25 : 0.36, (f) => {
      const drop = ease.inOutSine(f);
      pcs.forEach((pc, i) => { pc.o.position.y = ys[i] + lift * (1 - drop); });
      this.setOpacity(pcs, Math.min(1, f * 2.2));
    });
    this.setOpacity(pcs, 1);
    for (const pc of pcs) this.squash(pc, 0.035, 0.18);
  }

  // ---------------------------------------------------------------- split and rejoin

  /** The standing brick cleaves at its middle; the halves arc to their markers. */
  async split(from: Brick, a: Cell, b: Cell) {
    this.hideGhost();
    this.carry.clear();
    this.wake(this.brickP);
    const rm = reducedMotion();
    if (!rm) {
      // A short shiver down the brick before it parts.
      this.squash(this.brickP, 0.03, 0.12);
      await this.wait(0.07);
    }
    this.stopSquash(this.brickP);
    this.takeGlide(this.brickP);
    this.brick.visible = false;
    this.whole = false;
    const fx = from.x, fz = from.y;
    // The top half goes to a, the bottom half to b.
    const starts = [new THREE.Vector3(fx, BRICK_L - BRICK_W / 2, fz), new THREE.Vector3(fx, BRICK_W / 2, fz)];
    const ends = [cubePose(a).pos, cubePose(b).pos];
    const axes = [a, b].map((c) => tipAxis(cardinal(c[0] - fx, c[1] - fz)));
    this.setActive(0);
    this.cubeP.forEach((pc, i) => {
      this.wake(pc);
      this.takeGlide(pc);
      pc.face.clear();
      pc.o.visible = true;
      pc.o.position.copy(starts[i]);
      pc.o.quaternion.identity();
      pc.o.scale.setScalar(1);
      this.setOpacity([pc], 1);
    });
    // Crack open: the halves part at the middle and lean away from each other.
    const opened = starts.map((s, i) => s.clone().setY(s.y + (i === 0 ? 0.09 : 0)));
    if (!rm) {
      await this.anim(0.12, (f) => this.cubeP.forEach((pc, i) => {
        pc.o.position.lerpVectors(starts[i], opened[i], f);
        pc.o.quaternion.setFromAxisAngle(axes[i], 0.09 * f);
      }), ease.outCubic);
    }
    // Arc to the markers. The top half turns over on the way, so it lands split face up too.
    const q0 = this.cubes.map((c) => c.quaternion.clone());
    const qEnd = [rm ? new THREE.Quaternion() : snapQuat(new THREE.Quaternion().setFromAxisAngle(axes[0], Math.PI)), new THREE.Quaternion()];
    const arc = rm ? 0.3 : 1.0;
    await this.anim(rm ? 0.3 : 0.55, (f) => this.cubeP.forEach((pc, i) => {
      pc.o.position.lerpVectors(opened[i], ends[i], f);
      pc.o.position.y += Math.sin(Math.PI * f) * arc;
      pc.o.quaternion.slerpQuaternions(q0[i], qEnd[i], f);
    }), ease.inOutCubic);
    this.cubeP.forEach((pc, i) => {
      pc.o.position.copy(ends[i]);
      pc.o.quaternion.copy(qEnd[i]);
      pc.home.copy(qEnd[i]);
      this.squash(pc, 0.04, 0.18);
    });
  }

  /** The halves press together and become one seamless brick again, with a soft squash. */
  async rejoin(to: Brick) {
    this.hideGhost();
    const pose = brickPose(to);
    for (const pc of this.cubeP) {
      // A cube that slid into place may still be easing to a stop.
      if (pc.glide) pc.o.position.copy(pc.glide.target);
      this.takeGlide(pc);
      this.wake(pc);
    }
    if (!reducedMotion()) {
      // Close the small gap between the cubes, accelerating into contact.
      const ps = this.cubes.map((c) => c.position.clone());
      await this.anim(0.1, (f) => this.cubes.forEach((c, i) => {
        c.position.lerpVectors(ps[i], pose.pos, 0.08 * f).setY(ps[i].y);
      }), easeInQuad);
    }
    for (const pc of this.cubeP) {
      this.stopSquash(pc);
      pc.o.visible = false;
      pc.o.scale.setScalar(1);
      pc.o.userData.pulse = false;
    }
    cancelTweens(`${this.tag}-pulse0`);
    cancelTweens(`${this.tag}-pulse1`);
    this.brick.visible = true;
    this.whole = true;
    this.setOpacity([this.brickP], 1);
    BrickView.apply(this.brick, pose);
    this.brickP.home.copy(pose.quat);
    this.squash(this.brickP, 0.06, 0.26);
    await this.wait(0.1);
  }

  pause(s: number) {
    return new Promise<void>((res) => tween(0, 1, s, () => {}, { done: res, ease: ease.linear }));
  }

  // ---------------------------------------------------------------- goal

  /** The standing brick settles on the goal, then slides down into the square shaft. A clipping
   *  plane just above the shaft floor hides it there, so it never pokes out under the board. */
  async sinkIntoGoal() {
    this.hideGhost();
    const pc = this.brickP, o = this.brick;
    this.wake(pc);
    this.look.whole.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), GOAL_DEPTH - 0.01)];
    const rm = reducedMotion();
    if (!rm) {
      this.squash(pc, 0.03, 0.16);
      await this.wait(0.12);
    }
    const y0 = o.position.y, q0 = o.quaternion.clone();
    // Far enough for the top to pass below the clip plane.
    const travel = y0 + halfExtent(o.quaternion, pc.dims, UP) + GOAL_DEPTH + 0.02;
    const accel = rm ? SINK_ACCEL * 1.6 : SINK_ACCEL;
    const axis = cardinal(Math.random() - 0.5, Math.random() - 0.5).cross(UP).normalize();
    const q = new THREE.Quaternion();
    let t = 0;
    await this.loop(1.5, (dt) => {
      t += dt;
      const s = 0.5 * accel * t * t;
      o.position.y = y0 - Math.min(s, travel);
      // A tiny wobble as it first gives way, gone within a few frames.
      if (!rm) o.quaternion.copy(q.setFromAxisAngle(axis, 0.012 * Math.sin(t * 40) * Math.exp(-12 * t))).multiply(q0);
      return s >= travel;
    });
    o.quaternion.copy(q0);
    o.visible = false;
  }

  /** @deprecated Use sinkIntoGoal(). */
  sink() { return this.sinkIntoGoal(); }

  // ---------------------------------------------------------------- feedback

  /** A refused move: a small shake of the active cube. */
  shake(cube: 0 | 1, d: Dir) {
    const c = this.cubes[cube];
    this.wake(this.cubeP[cube]);
    this.takeGlide(this.cubeP[cube]);
    // Cubes rest on cell centres, so rounding finds the rest spot even mid-shake.
    const x0 = Math.round(c.position.x), z0 = Math.round(c.position.z);
    const [dx, dz] = DELTA[d];
    tween(0, 1, 0.22, (f) => {
      const s = Math.sin(Math.PI * 2 * f) * 0.06 * (1 - f);
      c.position.x = x0 + dx * s;
      c.position.z = z0 + dz * s;
    }, { ease: ease.linear, tag: `${this.tag}-shake` });
  }

  /** Pulse a cube (hint: switch to this one). */
  pulse(cube: 0 | 1) {
    const c = this.cubes[cube];
    this.calm = 0;
    c.userData.pulse = true;
    tween(0, 1, 0.9, (f) => c.scale.setScalar(1 + 0.08 * Math.sin(Math.PI * 3 * f) * (1 - f)), {
      ease: ease.linear, tag: `${this.tag}-pulse${cube}`, done: () => { c.userData.pulse = false; },
    });
  }

  showGhost(target: Body | null) {
    this.ghost.visible = this.ghostCube.visible = false;
    if (!target) return;
    if (target.k === 'C') {
      const c = target.act === 0 ? target.a : target.b;
      BrickView.apply(this.ghostCube, cubePose(c));
      this.ghostCube.visible = true;
    } else {
      BrickView.apply(this.ghost, brickPose(target));
      this.ghost.visible = true;
    }
  }

  hideGhost() { this.showGhost(null); }

  /** Which cube (if any) is under a screen ray. */
  pickCube(ray: THREE.Raycaster): 0 | 1 | null {
    if (!this.cubes[0].visible) return null;
    const hit = ray.intersectObjects(this.cubes, true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && o.userData.cube === undefined) o = o.parent;
    return o ? (o.userData.cube as 0 | 1) : null;
  }

  /** World-space centre of the whole brick or a cube (default: whatever is in play). */
  centre(who?: 'brick' | 0 | 1): THREE.Vector3 {
    const w = who ?? (this.brick.visible ? 'brick' : this.act);
    return this.piece(w).o.getWorldPosition(new THREE.Vector3());
  }

  update(dt: number) {
    this.time += dt;
    this.calm += dt;
    if (!reducedMotion()) this.look.time.value += dt;
    for (const pc of [this.brickP, ...this.cubeP]) pc.face.update(dt, pc.fade);
    // The active cube breathes, very slightly.
    if (this.cubes[0].visible && !reducedMotion()) {
      const s = 1 + 0.018 * Math.sin(this.time * 2.4);
      this.cubes.forEach((c, i) => { if (!c.userData.pulse) c.scale.setScalar(i === this.act ? s : 1); });
    }
    if (this.ghost.visible || this.ghostCube.visible) this.ghostMat.opacity = 0.28 + 0.12 * Math.sin(this.time * 4);
  }

  dispose() {
    this.stopAll();
    for (const pc of [this.brickP, ...this.cubeP]) this.takeGlide(pc);
    this.group.removeFromParent();
    this.look.dispose();
    this.faces.dispose();
    for (const m of [this.brickBody, this.cubeBodies[0], this.cubeFaces[0]]) m.geometry.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
