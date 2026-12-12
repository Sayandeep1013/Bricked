// The street (GAME_PLAN §34, §35): four plots on one floating stretch of road, one house per chapter,
// one piece per solved level. It is drawn over the level on the same canvas (see Overlay in scene.ts),
// in the same isometric view, and it is where the player's progress can be walked past.
//
// A house is one geometry in building order, so "how far along" is a draw range. The piece being laid
// is a second mesh on the same buffers, and what is missing is drawn as dashes.
import * as THREE from 'three';
import { ease, reducedMotion } from '../anim/motion';
import { haptic } from '../app/platform';
import type { SkinId } from '../app/store';
import { sound } from '../audio/sound';
import { brickGeometry } from './brickGeometry';
import { applyTheme } from './materials';
import { PALETTES, type Palette, type ThemeName } from './palette';
import { GAME_PITCH, type Overlay } from './scene';
import { BRICK_L, BRICK_W } from './shapes';
import { restAlpha, skinMaterials } from './skins';
import { beach } from './street/beach';
import { Clock } from './street/clock';
import { cottage } from './street/cottage';
import { greenhouse } from './street/greenhouse';
import { CELL, LAMP, ROAD, groundTones, pegsGeometry, plotGeometry } from './street/ground';
import { type Built, Kit, type Piece, dealPieces } from './street/kit';
import { lighthouse } from './street/lighthouse';
import {
  GLASS_ALPHA, type HousePaint, beamMaterial, coverMesh, dashMaterial, dimAtDusk, dustMaterial, evening, haloMaterial,
  hiddenMaterial, housePaint, lanternMaterial, skyMesh, smokeMaterial, squares, useStreetLight,
} from './street/paint';
import { DEPTH, type HouseSpec, PATH_Y, PITCH, rnd } from './street/parts';

const SPECS: readonly HouseSpec[] = [cottage, beach, greenhouse, lighthouse];
export const HOUSE_COUNT = SPECS.length;
/** The chapter each house belongs to, and what people call it. */
export const CHAPTER_NAMES: readonly string[] = SPECS.map((s) => s.name);
export const HOUSE_NAMES: readonly string[] = ['The mustard cottage', 'The beach house', 'The greenhouse', 'The lighthouse'];

const RAD = Math.PI / 180;
/** The brick is small next to its houses: one paving stone is one cell of the board. */
const SCALE = CELL;
/** The row of paving the brick walks on, and the x of the first cell it stands on. Three cells per two
 *  rolls: it starts from here so that, seven strides later, it stops right at the last door. */
const ROW = 1.5 * CELL;
const STRIDE = 3 * CELL;
const plotX = (i: number) => (i - (SPECS.length - 1) / 2) * PITCH;
const LAST_DOOR = plotX(SPECS.length - 1) + lighthouse.door[0];
const START = LAST_DOOR - 7 * STRIDE;
/** Where it stops in front of each house. */
const STOPS = [1, 3, 5, 7].map((n) => START + n * STRIDE);

/** Toward the sun: from the left and in front, so the fronts are lit and shadows fall to the right. */
const SUN = new THREE.Vector3(-4.6, 9, 4.4).normalize();
/** Turning with a finger: degrees per pixel, how far it goes, and how fast a flick dies down (1/s). */
const TURN = 0.16;
const TURN_MAX = 34;
const TURN_DRAG = 3.4;
/** By night a house stands in this much light; at dusk everything does. */
const NIGHT_LIGHT = new THREE.Color(0.6, 0.56, 0.6);
const DUSK_LIGHT = new THREE.Color(0.4, 0.33, 0.47);
const DUSK_LIGHT_NIGHT = new THREE.Color(0.82, 0.76, 0.95);
const DAY = new THREE.Color(1, 1, 1);

const UP = new THREE.Vector3(0, 1, 0);
/** Starts slowly, tips over the edge, lands at full speed. */
const tip = (t: number) => 1 - Math.cos((t * Math.PI) / 2);
const fallIn = (t: number) => t * t;

type Focus = number | 'all';
interface Frame { at: THREE.Vector3; x: number; y: number }

interface House {
  spec: HouseSpec;
  group: THREE.Group;
  /** Squashes as one when the roof lands. */
  body: THREE.Group;
  ground: THREE.Mesh;
  pegs: THREE.Mesh;
  built: Built;
  pieces: Piece[];
  paint: HousePaint;
  groundPaint: HousePaint;
  solid: THREE.Mesh;
  glass: THREE.Mesh | null;
  /** Pieces standing, of how many. */
  count: number;
  total: number;
}

export interface FinaleOptions {
  /** The brick has stopped in front of this house and its lights are on. The walk waits for the promise. */
  onHouse?(house: number): void | Promise<unknown>;
  /** It stands at its own door. */
  onDoor?(): void | Promise<unknown>;
}

export class Street implements Overlay {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
  veil = 0;
  readonly veilColor = new THREE.Color();
  /** Room to keep clear for words and buttons, as shares of the screen's height. */
  insets = { top: 0.16, bottom: 0.2 };

  private readonly world = new THREE.Group();
  private readonly houses: House[];
  private readonly clock = new Clock();
  /** The camera has a clock of its own, so skipping a moment never leaves it half way. */
  private readonly eye = new Clock();
  private readonly light = new THREE.DirectionalLight(0xffffff, 1);
  private readonly sky = skyMesh();
  private readonly cover = coverMesh();
  private readonly junk: { dispose(): void }[] = [];

  private theme: ThemeName = 'mustard';
  private palette: Palette = PALETTES.mustard;
  private time = 0;
  private dusk = 0;
  /** Shadows are only drawn again while something moves. */
  private stir = true;

  private readonly view = new THREE.Vector3(1, 1, 1).normalize();
  private size = { w: 400, h: 860 };
  private yaw = 0;
  private spin = 0;
  private turnedAt = 0;
  private at: Focus = 'all';
  private from: Frame | null = null;
  private blend = 1;

  private readonly dash: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly hidden: THREE.Mesh;
  /** The next piece goes first, in a pass of its own, so the outlines of later ones never cover it. */
  private readonly nextDash: THREE.Mesh;
  private readonly nextHidden: THREE.Mesh;
  private dashOn = 0;
  private wantMissing = false;

  private readonly mover = new THREE.Group();
  private readonly moverSolid: THREE.Mesh;
  private readonly moverGlass: THREE.Mesh;

  private readonly smoke: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly dust: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private lanterns: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private rise = 0;
  private readonly beams = new THREE.Group();
  private readonly beamMat = beamMaterial();
  private readonly lits = { value: [0, 0, 0, 0] };
  private readonly lamps = { value: [0, 0, 0, 0] };

  /** The player's brick: `walker` carries its pose, the object inside only ever hops a little. */
  private readonly walker = new THREE.Group();
  private readonly hopper = new THREE.Group();
  private hopIn = 3;
  private hopT = -1;
  private hops = 0;
  /** Counts the ending's walks, so one that was stopped knows it. */
  private walk = 0;

  constructor(theme: ThemeName = 'mustard') {
    const p = PALETTES[theme];
    const ground = groundTones(theme, p);
    this.houses = SPECS.map((spec, i) => {
      const k = new Kit(spec.tones);
      spec.build(k);
      const built = k.build(), plot = plotGeometry(i, ground), pegs = pegsGeometry(ground);
      plot.edges.dispose();
      pegs.edges.dispose();
      const paint = housePaint(spec.tones, NIGHT_LIGHT.clone()), groundPaint = housePaint(ground, DAY.clone());
      const mesh = (g: THREE.BufferGeometry, m: THREE.Material, casts: boolean) => {
        const x = new THREE.Mesh(g, m);
        x.castShadow = casts;
        x.receiveShadow = true;
        x.frustumCulled = false;
        return x;
      };
      const h: House = {
        spec, group: new THREE.Group(), body: new THREE.Group(), built, pieces: [], paint, groundPaint, count: 0, total: 0,
        ground: mesh(plot.solid, groundPaint.solid, true), pegs: mesh(pegs.solid, groundPaint.solid, true),
        solid: mesh(built.solid, paint.solid, true), glass: built.glass ? mesh(built.glass, paint.glass, false) : null,
      };
      if (h.glass) h.glass.renderOrder = 2;
      h.group.position.x = plotX(i);
      h.body.add(h.solid);
      if (h.glass) h.body.add(h.glass);
      h.group.add(h.ground, h.pegs, h.body);
      this.world.add(h.group);
      this.junk.push(built.solid, built.edges, plot.solid, pegs.solid, paint, groundPaint);
      if (built.glass) this.junk.push(built.glass);
      return h;
    });

    const dashMat = dashMaterial(), hiddenMat = hiddenMaterial();
    this.dash = new THREE.Mesh(this.houses[0].built.edges, dashMat);
    this.hidden = new THREE.Mesh(this.houses[0].built.solid, hiddenMat);
    this.nextDash = new THREE.Mesh(this.dash.geometry, dashMat);
    this.nextHidden = new THREE.Mesh(this.hidden.geometry, hiddenMat);
    [this.nextHidden, this.nextDash, this.hidden, this.dash].forEach((m, i) => { m.renderOrder = 4 + i / 4; });
    for (const m of [this.dash, this.hidden, this.nextDash, this.nextHidden]) { m.frustumCulled = false; m.visible = false; this.world.add(m); }

    this.moverSolid = new THREE.Mesh(new THREE.BufferGeometry());
    this.moverGlass = new THREE.Mesh(new THREE.BufferGeometry());
    this.moverSolid.castShadow = this.moverSolid.receiveShadow = true;
    this.moverGlass.renderOrder = 3;
    for (const m of [this.moverSolid, this.moverGlass]) m.frustumCulled = false;
    this.mover.add(this.moverSolid, this.moverGlass);
    this.mover.visible = false;
    this.world.add(this.mover);

    this.sprites(squares(SPECS.flatMap((s, i) => [
      ...s.halos.map((w) => ({ at: [plotX(i) + w.at[0], w.at[1], w.at[2], w.size] as const, more: [i, 1, 0.34, w.late] as const })),
      { at: [plotX(i) + LAMP.x, LAMP.y, LAMP.z, 1.15] as const, more: [i, 2, 0.6, 0] as const },
    ])), haloMaterial(this.lits, this.lamps), 8);
    this.smoke = this.sprites(squares(SPECS.flatMap((s, i) => (s.smoke
      ? [0, 1, 2, 3, 4].map((n) => ({ at: [plotX(i) + s.smoke![0], s.smoke![1], s.smoke![2], 0.2] as const, more: [i, n / 5 + i * 0.13, 0, 0] as const }))
      : []))), smokeMaterial(this.lits), 7);
    this.dust = this.sprites(squares(Array.from({ length: 22 }, () => ({ at: [0, 0, 0, 0] as const, more: [0, 0, 0, 1] as const }))), dustMaterial(), 9);
    this.dust.visible = false;

    this.buildBeams();
    this.walker.add(this.hopper);
    this.walker.scale.setScalar(SCALE);
    this.world.add(this.walker);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 1024);
    this.light.shadow.bias = -0.0006;
    this.light.shadow.normalBias = 0.02;
    this.light.shadow.radius = 2.5;
    this.light.shadow.autoUpdate = false;
    this.aimSun();
    this.scene.add(this.sky.mesh, this.world, this.light, this.light.target, this.cover.mesh);
    // The sky is drawn first, so everything after it picks up this theme.
    this.sky.mesh.onBeforeRender = () => applyTheme(this.palette);
    this.setTheme(theme);
    this.setProgress([0, 0, 0, 0], SPECS.map(() => 15));
    this.standAt(0);
  }

  private sprites(g: THREE.BufferGeometry, m: THREE.ShaderMaterial, order: number) {
    const x = new THREE.Mesh(g, m);
    x.frustumCulled = false;
    x.renderOrder = order;
    this.world.add(x);
    this.junk.push(g, m);
    return x;
  }

  private buildBeams() {
    const at = lighthouse.beacon!, len = 8, w = 0.95;
    // Two wedges each way, crossed, so the beam has a body from every side. Merged: one draw.
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const dir of [1, -1]) {
      for (const flat of [true, false]) {
        const b = pos.length / 3;
        for (const [x, s] of [[0.3, -0.12], [0.3, 0.12], [len, w], [len, -w]]) {
          pos.push(x * dir, flat ? 0 : s, flat ? s : 0);
          uv.push(x < 1 ? 0 : 1, s < 0 ? 0 : 1);
        }
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const m = new THREE.Mesh(g, this.beamMat);
    m.frustumCulled = false;
    m.renderOrder = 8;
    this.beams.add(m);
    this.beams.position.set(plotX(3) + at[0], at[1], at[2]);
    this.world.add(this.beams);
    this.junk.push(g, this.beamMat);
  }

  /** The sun's shadow map covers exactly the street, from the sun's own point of view. */
  private aimSun() {
    const { light } = this, c = light.shadow.camera;
    light.target.position.set(0, 0, -1.4);
    light.position.copy(light.target.position).addScaledVector(SUN, 30);
    c.position.copy(light.position);
    c.up.copy(UP);
    c.lookAt(light.target.position);
    c.updateMatrixWorld();
    const inv = c.matrixWorld.clone().invert(), b = new THREE.Box3(), half = (SPECS.length / 2) * PITCH + 0.2;
    for (const x of [-half, half]) for (const y of [-0.3, 6.6]) for (const z of [-DEPTH, ROAD]) b.expandByPoint(new THREE.Vector3(x, y, z).applyMatrix4(inv));
    c.left = b.min.x; c.right = b.max.x; c.bottom = b.min.y; c.top = b.max.y;
    c.near = -b.max.z - 8; c.far = -b.min.z + 1;
    c.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- what it shows

  setTheme(name: ThemeName) {
    this.theme = name;
    const p = (this.palette = PALETTES[name]), night = name === 'night';
    const tones = groundTones(name, p);
    this.sky.setTheme(name, p);
    this.veilColor.set(p.bgTop);
    this.cover.u.uColor.value.set(p.bgTop);
    for (const h of this.houses) {
      h.groundPaint.setTones(tones);
      for (const m of [h.paint.solid, h.paint.glass, h.paint.moving, h.paint.movingGlass]) {
        (m.uniforms.uOwn.value as THREE.Color).copy(night ? NIGHT_LIGHT : DAY);
      }
    }
    this.dash.material.uniforms.uColor.value.set(night ? '#F3DFA6' : p.seam).multiplyScalar(night ? 1 : 0.8);
    this.smoke.material.uniforms.uColor.value.set(night ? '#A79D84' : '#FFFBEF');
    this.dust.material.uniforms.uColor.value.set(p.dust);
    this.stir = true;
    this.restLights();
  }

  /** `counts[i]` pieces of house i stand, of `total[i]` (the levels of chapter i + 1). */
  setProgress(counts: readonly number[], total: readonly number[]) {
    this.houses.forEach((h, i) => {
      const n = Math.max(1, total[i] ?? h.total ?? 1);
      if (n !== h.total) { h.total = n; h.pieces = dealPieces(h.built.atoms, n); }
      this.stand(i, Math.max(0, Math.min(n, counts[i] ?? 0)));
    });
    this.restLights();
  }

  /** True when every house is finished. */
  get complete() { return this.houses.every((h) => h.count >= h.total); }

  /** The house the last piece went on: where the brick waits. */
  get newest() {
    let n = 0;
    this.houses.forEach((h, i) => { if (h.count > 0) n = i; });
    return n;
  }

  private stand(i: number, count: number) {
    const h = this.houses[i], last = h.pieces[Math.min(count, h.pieces.length) - 1];
    h.count = count;
    h.solid.geometry.setDrawRange(0, last ? last.s[1] : 0);
    h.glass?.geometry.setDrawRange(0, last ? last.g[1] : 0);
    h.solid.visible = !!last;
    if (h.glass) h.glass.visible = !!last && last.g[1] > 0;
    h.pegs.visible = count === 0;
    this.stir = true;
    this.placeDashes();
  }

  /** Windows and lamps as they are when nothing is being told: finished houses are lived in, and the
   *  street lamps know what time it is. */
  private restLights() {
    const dark = this.theme === 'night' || this.dusk > 0.5;
    this.houses.forEach((h, i) => {
      this.setLit(i, h.count >= h.total ? 1 : 0);
      this.setLamp(i, dark && (h.count > 0 || i === 0) ? 1 : 0);
    });
  }

  private setLit(i: number, v: number) {
    this.lits.value[i] = this.houses[i].paint.lit.value = v;
    const d = this.houses[i].spec.door;
    evening.uLamps.value[i * 2 + 1].set(plotX(i) + d[0], 1.1, d[2] + 0.4, v * 0.55);
  }

  private setLamp(i: number, v: number) {
    this.lamps.value[i] = this.houses[i].groundPaint.lamp.value = this.houses[i].paint.lamp.value = v;
    evening.uLamps.value[i * 2].set(plotX(i) + LAMP.x + 0.1, LAMP.y - 0.05, LAMP.z + 0.15, v * 0.95);
  }

  /** Show what is still missing of the house in focus, as dashes; the next piece is drawn stronger. */
  showMissing(on: boolean) { this.wantMissing = on; this.placeDashes(); }

  private placeDashes() {
    const i = this.at === 'all' ? -1 : this.at, h = this.houses[i];
    const open = !!h && this.wantMissing && h.count < h.pieces.length;
    this.dash.userData.open = open;
    if (!h || !open) return;
    const next = h.pieces[h.count], end = h.pieces[h.pieces.length - 1];
    if (this.dash.geometry !== h.built.edges) { this.dash.geometry = h.built.edges; this.dashOn = 0; }
    h.built.edges.setDrawRange(next.e[1], end.e[1] - next.e[1]);
    this.nextDash.geometry = this.twin(h.built.edges, 'next');
    this.nextDash.geometry.setDrawRange(next.e[0], next.e[1] - next.e[0]);
    // Four corners and six indices per line.
    (this.dash.material.uniforms.uNext.value as THREE.Vector2).set((next.e[0] / 6) * 4, (next.e[1] / 6) * 4);
    this.hidden.geometry = this.twin(h.built.solid, 'ghost');
    this.hidden.geometry.setDrawRange(next.s[1], end.s[1] - next.s[1]);
    this.nextHidden.geometry = this.twin(h.built.solid, 'next');
    this.nextHidden.geometry.setDrawRange(next.s[0], next.s[1] - next.s[0]);
    for (const m of [this.dash, this.hidden, this.nextDash, this.nextHidden]) m.position.x = plotX(i);
  }

  // ---------------------------------------------------------------- the player's brick

  /** Any object shaped like the game's brick: centred, long axis up, 1.84 tall (see `brickOf`). */
  setBrick(o: THREE.Object3D) {
    this.hopper.clear();
    this.hopper.add(o);
    o.traverse((m) => { if ((m as THREE.Mesh).isMesh) { m.castShadow = true; m.frustumCulled = false; } });
    dimAtDusk(o, () => this.dusk);
    this.stir = true;
  }

  /** Put it on the road in front of a house, standing. */
  standAt(house: number) {
    this.walker.position.set(STOPS[house] ?? STOPS[0], (BRICK_L / 2) * SCALE, ROW);
    this.walker.quaternion.identity();
    this.stir = true;
  }

  private standAtDoor() {
    this.walker.position.set(LAST_DOOR, (BRICK_L / 2) * SCALE + PATH_Y, ROW - STRIDE);
    this.walker.quaternion.identity();
    this.stir = true;
  }

  /** One roll, 90 degrees about its own leading bottom edge, to the next resting place on the grid. */
  private async roll(dx: number, dz: number, dur: number, ground = 0): Promise<boolean> {
    const o = this.walker, p0 = o.position.clone(), q0 = o.quaternion.clone();
    const n = new THREE.Vector3(dx, 0, dz), axis = new THREE.Vector3().crossVectors(UP, n).normalize();
    const reach = (q: THREE.Quaternion, d: THREE.Vector3) => {
      const l = d.clone().applyQuaternion(q.clone().invert());
      return ((Math.abs(l.x) + Math.abs(l.z)) * BRICK_W + Math.abs(l.y) * BRICK_L) * 0.5 * SCALE;
    };
    const edge = p0.clone().addScaledVector(n, reach(q0, n)).addScaledVector(UP, -reach(q0, UP));
    const arm = p0.clone().sub(edge), turn = new THREE.Quaternion();
    const q1 = new THREE.Quaternion().setFromAxisAngle(axis, Math.PI / 2).multiply(q0);
    const p1 = p0.clone().addScaledVector(n, 1.5 * CELL).setY(reach(q1, UP) + ground);
    const landed = arm.clone().applyAxisAngle(axis, Math.PI / 2).add(edge);
    const whole = await this.clock.go(0, 1, dur, (k) => {
      turn.setFromAxisAngle(axis, (Math.PI / 2) * k);
      o.quaternion.copy(turn).multiply(q0);
      // Pieces are a hair smaller than their cells: that difference is slipped in on the way.
      o.position.copy(arm).applyQuaternion(turn).add(edge).addScaledVector(landed.clone().sub(p1), -k);
      this.stir = true;
    }, tip);
    if (!whole) return false;
    o.position.copy(p1);
    o.quaternion.copy(q1);
    const standing = reach(q1, UP) > BRICK_W * SCALE;
    sound.rollLand(standing);
    haptic('tick');
    return true;
  }

  /** A small hop or two, for joy. */
  hop(times = 1) { this.hops = Math.max(this.hops, times); this.hopIn = Math.min(this.hopIn, 0.05); }

  private idle(dt: number) {
    if (reducedMotion()) { this.hopper.position.y = 0; this.hopper.scale.setScalar(1); return; }
    if (this.hopT < 0) {
      this.hopIn -= dt;
      if (this.hopIn > 0 || (this.clock.busy && !this.hops)) return;
      this.hopT = 0;
    }
    this.hopT += dt / 0.42;
    const t = Math.min(1, this.hopT), up = Math.sin(Math.PI * t);
    this.hopper.position.y = 0.3 * up;
    const s = 1 + 0.05 * up;
    this.hopper.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
    this.stir = true;
    if (t < 1) return;
    this.hopT = -1;
    this.hopper.position.y = 0;
    this.hopper.scale.setScalar(1);
    this.hops = Math.max(0, this.hops - 1);
    this.hopIn = this.hops ? 0.08 : 6 + 5 * rnd(Math.floor(this.time * 10));
  }

  private fadeBrick(v: number) {
    this.hopper.traverse((x) => {
      const m = (x as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (!m?.uniforms?.uOpacity) return;
      const a = v * restAlpha(m);
      m.uniforms.uOpacity.value = a;
      m.transparent = a < 0.999;
    });
  }

  // ---------------------------------------------------------------- the camera

  get focused(): Focus { return this.at; }

  /** Look at one house, or at the whole street. Any turn eases back to the front. */
  focus(house: Focus, animate = true): Promise<boolean> {
    this.from = this.frame();
    const yaw = this.yaw;
    this.spin = 0;
    this.eye.clear();
    const changed = this.at !== house;
    this.at = house;
    if (changed) this.dashOn = 0;
    this.placeDashes();
    if (!animate || reducedMotion()) { this.blend = 1; this.yaw = 0; return Promise.resolve(true); }
    this.blend = 0;
    return this.eye.go(0, 1, house === 'all' ? 1.5 : 1.05, (k) => { this.blend = k; this.yaw = yaw * (1 - k); }, ease.inOutCubic);
  }

  /** A finger moved this many pixels to the side: the street turns with it. */
  orbit(dx: number) {
    if (reducedMotion() && dx === 0) return;
    // Past the limit it gives less and less.
    const past = Math.max(0, Math.abs(this.yaw) - TURN_MAX * 0.6) / (TURN_MAX * 0.4);
    const give = Math.sign(dx) === Math.sign(this.yaw) ? 1 : Math.max(0, 1 - past);
    this.yaw = THREE.MathUtils.clamp(this.yaw - dx * TURN * give, -TURN_MAX, TURN_MAX);
    const now = performance.now(), dt = Math.max(8, now - this.turnedAt) / 1000;
    this.turnedAt = now;
    const v = THREE.MathUtils.clamp((-dx * TURN) / dt, -220, 220);
    this.spin = dt > 0.12 ? v * 0.4 : this.spin * 0.6 + v * 0.4;
  }

  /** The finger is gone: keep turning a little. With `still` it stops where it is. */
  release(still = false) { this.turnedAt = 0; if (still || reducedMotion()) this.spin = 0; }

  private coast(dt: number) {
    if (this.turnedAt || !this.spin) return;
    this.yaw += this.spin * dt;
    this.spin *= Math.exp(-TURN_DRAG * dt);
    if (Math.abs(this.yaw) > TURN_MAX) { this.yaw = Math.sign(this.yaw) * TURN_MAX; this.spin = 0; }
    if (Math.abs(this.spin) < 0.4) this.spin = 0;
  }

  /** What the camera should hold, at the current turn: the middle, and half the size on screen. */
  private want(f: Focus): Frame {
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const all = f === 'all', half = (SPECS.length / 2) * PITCH;
    const x0 = all ? -half : plotX(f) - PITCH / 2, x1 = all ? half : plotX(f) + PITCH / 2;
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity;
    const take = (x: number, y: number, z: number) => {
      const u = x * right.x + y * right.y + z * right.z, v = x * up.x + y * up.y + z * up.z;
      l = Math.min(l, u); r = Math.max(r, u); b = Math.min(b, v); t = Math.max(t, v);
    };
    for (const x of [x0, x1]) for (const z of [-DEPTH, ROAD]) for (const y of [-0.3, 0.3]) take(x, y, z);
    SPECS.forEach((s, i) => { if (all || i === f) for (const x of [-1.2, 1.2]) take(plotX(i) + x, s.height, i === 3 ? -2.9 : -2.6); });
    return { at: right.multiplyScalar((l + r) / 2).addScaledVector(up, (b + t) / 2), x: (r - l) / 2, y: (t - b) / 2 };
  }

  private frame(): Frame {
    const to = this.want(this.at), k = this.blend, a = this.from;
    if (!a || k >= 1) return to;
    // Between two houses it draws back a little, so a step along the street reads as one.
    const back = 1 + 0.1 * Math.sin(Math.PI * k);
    return { at: a.at.clone().lerp(to.at, k), x: (a.x + (to.x - a.x) * k) * back, y: (a.y + (to.y - a.y) * k) * back };
  }

  private aim() {
    const cam = this.camera, a = (45 + this.yaw) * RAD, p = GAME_PITCH * RAD;
    this.view.set(Math.cos(p) * Math.sin(a), Math.sin(p), Math.cos(p) * Math.cos(a));
    cam.up.copy(UP);
    cam.position.copy(this.view);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const f = this.frame(), aspect = this.size.w / this.size.h;
    const { top, bottom } = this.insets, free = Math.max(0.2, 1 - top - bottom);
    const hy = Math.max(f.y / free, f.x / aspect / 0.98);
    cam.position.copy(f.at).addScaledVector(this.view, 70);
    // The street sits in the middle of the free part, not of the whole screen.
    const lift = hy * (top - bottom);
    cam.top = hy + lift; cam.bottom = -hy + lift;
    cam.left = -hy * aspect; cam.right = hy * aspect;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  /** The house under a point on screen (CSS px), or null. */
  houseAt(px: number, py: number): number | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((px / this.size.w) * 2 - 1, 1 - (py / this.size.h) * 2), this.camera);
    const box = new THREE.Box3(), at = new THREE.Vector3();
    let best: number | null = null, near = Infinity;
    this.houses.forEach((h, i) => {
      if (!h.group.visible) return;
      const tall = Math.max(0.6, (h.count / h.total) * h.spec.height);
      box.min.set(plotX(i) - PITCH / 2, -0.3, -DEPTH);
      box.max.set(plotX(i) + PITCH / 2, tall, 0);
      const d = ray.ray.intersectBox(box, at)?.distanceTo(ray.ray.origin) ?? Infinity;
      if (d < near) { near = d; best = i; }
    });
    return best;
  }

  /** Where something on the street is on screen, in CSS px. */
  screenPoint(house: number, height: number) {
    const v = new THREE.Vector3(plotX(house), height, -2.6).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  // ---------------------------------------------------------------- coming and going

  /** Fades over whatever is on screen. `stage.overlay` must already be this street. */
  async enter(): Promise<void> {
    this.world.visible = this.sky.mesh.visible = false;
    this.cover.u.uA.value = 0;
    if (!(await this.clock.go(this.veil, 1, 0.32, (v) => { this.veil = v; }))) return;
    this.world.visible = this.sky.mesh.visible = this.cover.mesh.visible = true;
    this.stir = true;
    if (!reducedMotion()) {
      void this.clock.go(-1.1, 0, 1.0, (y) => { this.world.position.y = y; this.stir = true; }, ease.outCubic);
    }
    await this.clock.go(1, 0, 0.55, (v) => { this.cover.u.uA.value = v; });
    this.cover.mesh.visible = false;
  }

  /** The other way round. Afterwards, set `stage.overlay = null`. */
  async leave(): Promise<void> {
    this.stop();
    this.cover.mesh.visible = true;
    await this.clock.go(0, 1, 0.3, (v) => { this.cover.u.uA.value = v; });
    this.world.visible = this.sky.mesh.visible = this.cover.mesh.visible = false;
    this.cover.u.uA.value = 0;
    this.evening(false, false);
    await this.clock.go(1, 0, 0.35, (v) => { this.veil = v; });
    this.veil = 0;
  }

  /** There at once, no fades. */
  open() {
    this.veil = 1;
    this.world.visible = this.sky.mesh.visible = true;
    this.cover.mesh.visible = false;
    this.world.position.y = 0;
    this.stir = true;
  }

  /** End whatever is going on; everyone waiting for it is told. */
  stop() {
    this.walk++;
    this.clock.clear();
    this.mover.visible = false;
    this.world.position.y = 0;
    this.cover.mesh.visible = false;
    this.houses.forEach((h, i) => { h.body.scale.set(1, 1, 1); h.group.position.y = 0; this.stand(i, h.count); });
    this.fadeBrick(1);
    this.stir = true;
  }

  /** Seconds this street has been on screen, and waiting on that clock. False when it was cut short. */
  get now() { return this.time; }
  pause(seconds: number): Promise<boolean> { return this.clock.wait(Math.max(0, seconds)); }

  /** A tap: what is going on finishes quickly instead of being cut. */
  hurry() { if (this.clock.busy) this.clock.rate = 7; }

  // ---------------------------------------------------------------- laying a piece

  /**
   * Piece `pieceIndex` (0-based) of a house comes down and lands: 1.2 s. With `finish` it is the roof:
   * it comes from higher, the windows light up, and it takes about 3 s.
   */
  async lay(house: number, pieceIndex: number, o: { finish?: boolean } = {}): Promise<void> {
    const h = this.houses[house];
    if (!h) return;
    const n = Math.max(0, Math.min(pieceIndex, h.pieces.length - 1)), calm = reducedMotion(), finish = o.finish ?? false;
    this.stand(house, n);
    if (finish) this.setLit(house, 0);
    if (this.at !== house) void this.focus(house, false);
    const piece = h.pieces[n], foot = this.lift(h, plotX(house), piece);
    const base = foot.y;
    const land = () => {
      this.mover.visible = false;
      this.stand(house, n + 1);
      // The last piece lights its windows itself, one by one.
      if (finish) this.setLit(house, 0);
      sound.brickLaid(n);
      haptic(finish ? 'heavy' : 'medium');
    };
    if (calm) {
      if (!(await this.clock.go(0, 1, 0.6, (v) => this.fadeMover(h, v)))) return;
      land();
      if (!finish) { await this.clock.wait(0.6); return; }
    } else {
      const high = finish ? 6.5 : 4.6, dur = finish ? 0.72 : 0.5;
      this.fadeMover(h, 1);
      const whole = await this.clock.go(1, 0, dur, (v) => {
        this.mover.position.y = base + high * v;
        // It arrives a touch crooked and comes straight on the way down.
        this.mover.rotation.z = 0.12 * v * (n % 2 ? 1 : -1);
        this.stir = true;
      }, fallIn);
      if (!whole) return;
      this.mover.rotation.z = 0;
      land();
      this.puff(piece, plotX(house), finish ? 1.7 : 1);
      if (finish) void this.squash(h.body, 0.045, 0.5);
      else {
        // The new piece gives by itself; the rest of the house only hears about it.
        this.stand(house, n);
        this.mover.visible = true;
        this.mover.position.y = base;
        await this.squash(this.mover, 0.11, 0.3);
        this.mover.visible = false;
        this.stand(house, n + 1);
        this.hop();
        await this.clock.wait(0.4);
        return;
      }
    }
    sound.houseDone();
    if (!calm) this.hop(2);
    await this.clock.wait(0.25);
    await this.clock.go(0, 1, 1.5, (v) => this.setLit(house, v), ease.linear);
    await this.clock.wait(0.5);
  }

  /** Puts a piece into the air mesh, turning and squashing about the middle of its own foot. */
  private lift(h: House, x: number, p: Piece) {
    const foot = new THREE.Vector3((p.box.min.x + p.box.max.x) / 2, p.box.min.y, (p.box.min.z + p.box.max.z) / 2);
    const dress = (m: THREE.Mesh, g: THREE.BufferGeometry | null, range: [number, number], mat: THREE.Material) => {
      m.visible = !!g && range[1] > range[0];
      if (!g || !m.visible) return;
      m.geometry = this.twin(g, 'air');
      m.geometry.setDrawRange(range[0], range[1] - range[0]);
      m.material = mat;
      m.position.copy(foot).negate();
    };
    dress(this.moverSolid, h.built.solid, p.s, h.paint.moving);
    dress(this.moverGlass, h.built.glass, p.g, h.paint.movingGlass);
    this.mover.position.set(x + foot.x, foot.y, foot.z);
    this.mover.rotation.set(0, 0, 0);
    this.mover.scale.set(1, 1, 1);
    this.mover.visible = true;
    return this.mover.position.clone();
  }

  /** The same buffers with a draw range of their own, made once. */
  private twin(g: THREE.BufferGeometry, use: 'air' | 'ghost' | 'next') {
    return ((g.userData[use] as THREE.BufferGeometry | undefined) ?? (g.userData[use] = share(g))) as THREE.BufferGeometry;
  }

  private fadeMover(h: House, v: number) {
    const m = h.paint.moving;
    m.uniforms.uOpacity.value = v;
    m.transparent = v < 0.999;
    h.paint.movingGlass.uniforms.uOpacity.value = GLASS_ALPHA * v;
    this.stir = true;
  }

  private squash(o: THREE.Object3D, amount: number, dur: number) {
    return this.clock.go(0, 1, dur, (t) => {
      const s = 1 - amount * Math.sin(t * Math.PI * 2.2) * Math.exp(-3.2 * t) * 1.5;
      o.scale.set(1 + (1 - s) * 0.4, t >= 1 ? 1 : s, 1 + (1 - s) * 0.4);
      if (t >= 1) o.scale.set(1, 1, 1);
      this.stir = true;
    }, ease.linear);
  }

  private puff(p: Piece, x: number, size: number) {
    const { geometry: g } = this.dust, at = g.getAttribute('aAt') as THREE.BufferAttribute, more = g.getAttribute('aMore') as THREE.BufferAttribute;
    const b = p.box, n = at.count / 4, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    const hx = (b.max.x - b.min.x) / 2 + 0.05, hz = (b.max.z - b.min.z) / 2 + 0.05;
    for (let i = 0; i < n; i++) {
      // Round the foot of the piece, mostly on the two sides that can be seen.
      const front = i % 2 === 0, k = rnd(i + this.time) * 2 - 1;
      const px = front ? k * hx : hx, pz = front ? hz : k * hz;
      const v = 0.35 + 0.5 * rnd(i * 3 + this.time), s = (0.05 + 0.07 * rnd(i + 5)) * size;
      for (let c = 0; c < 4; c++) {
        at.setXYZW(i * 4 + c, x + cx + px, b.min.y + 0.05, cz + pz, s);
        more.setXYZW(i * 4 + c, (front ? k * 0.4 : 1) * v, 0.16 + 0.3 * rnd(i + 8), (front ? 1 : k * 0.4) * v, 0.5 + 0.4 * rnd(i + 2));
      }
    }
    at.needsUpdate = more.needsUpdate = true;
    this.dust.material.uniforms.uAge.value = 0;
    this.dust.visible = true;
  }

  // ---------------------------------------------------------------- new ground

  /** Plots from this one on are not there yet (for the end of a chapter). */
  setPlots(shown: number) { this.houses.forEach((h, i) => { h.group.visible = i < shown; }); this.stir = true; }

  /** The next plot comes up to the street, with the first footing drawn on the grass. */
  async raisePlot(i: number): Promise<void> {
    const h = this.houses[i];
    if (!h) return;
    h.group.visible = true;
    if (reducedMotion()) { h.group.position.y = 0; return; }
    await this.clock.go(-5, 0, 1.15, (y) => { h.group.position.y = y; this.stir = true; }, ease.outCubic);
    haptic('medium');
  }

  // ---------------------------------------------------------------- evening

  /** Dusk with every lamp, window and lantern: how the street looks once everything is built. */
  evening(on: boolean, animate = true): Promise<boolean> {
    const from = this.dusk, riseFrom = this.rise, to = on ? 1 : 0;
    if (on) this.hangLanterns();
    const set = (k: number) => { this.setDusk(from + (to - from) * k); this.rise = riseFrom + (to - riseFrom) * k; };
    const rest = () => { set(1); this.restLights(); };
    if (!animate || from === to) { rest(); return Promise.resolve(true); }
    return this.clock.go(0, 1, 1.6, set).then((whole) => { if (whole) this.restLights(); return whole; });
  }

  private setDusk(v: number) {
    this.dusk = v;
    const night = this.theme === 'night';
    evening.uAmb.value.copy(DAY).lerp(night ? DUSK_LIGHT_NIGHT : DUSK_LIGHT, v);
  }

  private hangLanterns() {
    if (this.lanterns) return;
    const right = new THREE.Vector3(1, 0, -1).normalize(), view = new THREE.Vector3(1, 1, 1).normalize();
    const up = new THREE.Vector3().crossVectors(view, right);
    const list: { at: [number, number, number, number]; more: [number, number, number, number] }[] = [];
    for (let i = 0; i < 46; i++) {
      // Spread over the sky behind the street: more of them high up, smaller the further away.
      const u = ((i * 0.618) % 1) * 25 - 12.5, v = 4 + 17 * rnd(i + 3) ** 0.8, far = rnd(i + 70);
      const p = right.clone().multiplyScalar(u).addScaledVector(up, v).addScaledVector(view, -20);
      list.push({ at: [p.x, p.y, p.z, 0.62 - 0.34 * far], more: [plotX(i % 4) + (rnd(i + 20) - 0.5) * 4, rnd(i + 11), rnd(i + 31), 0] });
    }
    for (let i = 0; i < 26; i++) {
      const x = (rnd(i + 200) - 0.5) * PITCH * 4;
      list.push({ at: [x, 0.4 + 1.5 * rnd(i + 210), 0.5 - 3.4 * rnd(i + 220), 0.13], more: [x, rnd(i + 230), 0.4 + 0.6 * rnd(i + 240), 1] });
    }
    this.lanterns = this.sprites(squares(list), lanternMaterial(), 6);
  }

  /**
   * The ending's walk (§35): dusk falls, and the brick rolls the length of the street. Each house's lamp
   * and windows come on as it gets there, and at the end it stands up at its own door while lanterns
   * rise. Resolves when the camera is back on the whole street, or at once if it is stopped.
   */
  async finale(o: FinaleOptions = {}): Promise<void> {
    const calm = reducedMotion(), me = ++this.walk, alive = () => this.walk === me;
    this.showMissing(false);
    this.hangLanterns();
    this.rise = 0;
    void this.focus('all', false);
    // From wherever it was waiting to the far end of the road, out of sight.
    void this.clock.go(1, 0, 0.6, (v) => this.fadeBrick(v)).then((whole) => {
      if (!whole) return;
      this.walker.position.set(START, (BRICK_L / 2) * SCALE, ROW);
      this.walker.quaternion.identity();
      void this.clock.go(0, 1, 0.8, (v) => this.fadeBrick(v));
    });
    // The day's lights go out first, so that they can come back one by one.
    const lit = [...this.lits.value], lamp = [...this.lamps.value];
    const whole = await this.clock.go(0, 1, calm ? 3 : 5, (k) => {
      this.setDusk(k);
      lit.forEach((v, i) => { this.setLit(i, v * Math.max(0, 1 - k * 2)); this.setLamp(i, lamp[i] * Math.max(0, 1 - k * 2)); });
    });
    if (!whole) return;
    for (let i = 0; i < SPECS.length; i++) {
      if (!calm) {
        void this.focus(i, true);
        if (!(await this.clock.wait(i === 0 ? 0.9 : 0.2))) return;
        for (let r = 0; r < (i === 0 ? 2 : 4); r++) {
          if (!(await this.roll(1, 0, 0.5)) || !(await this.clock.wait(0.14))) return;
        }
      }
      sound.lampOn(i);
      haptic('light');
      if (!(await this.clock.go(0, 1, 0.35, (v) => this.setLamp(i, v)))) return;
      void this.clock.go(0, 1, 1.5, (v) => this.setLit(i, v), ease.linear);
      this.hop();
      if (!(await this.clock.wait(0.5))) return;
      await o.onHouse?.(i);
      if (!alive()) return;
    }
    if (calm) {
      if (!(await this.clock.go(1, 0, 0.6, (v) => this.fadeBrick(v)))) return;
      this.standAtDoor();
      if (!(await this.clock.go(0, 1, 0.6, (v) => this.fadeBrick(v)))) return;
    } else {
      // Off the road, up its own path: lying on the first slabs, then up on its feet at the door.
      if (!(await this.roll(0, -1, 0.6, PATH_Y)) || !(await this.clock.wait(0.35))) return;
      if (!(await this.roll(0, -1, 0.75, PATH_Y))) return;
      this.hop(2);
    }
    void this.clock.go(0, 1, calm ? 4 : 13, (v) => { this.rise = v; }, ease.linear);
    await o.onDoor?.();
    if (!alive()) return;
    await this.focus('all', true);
  }

  /** The last picture of the ending, at once: for when it is skipped. */
  finaleEnd() {
    this.stop();
    this.evening(true, false);
    this.houses.forEach((_, i) => { this.setLit(i, 1); this.setLamp(i, 1); });
    this.standAtDoor();
    void this.focus('all', true);
  }

  // ---------------------------------------------------------------- Overlay

  update(dt: number) {
    this.time += dt;
    this.eye.update(dt);
    this.clock.update(dt);
    this.coast(dt);
    this.idle(dt);
    if (this.clock.busy) this.stir = true;

    const dark = Math.max(this.theme === 'night' ? 1 : 0, this.dusk), calm = reducedMotion();
    evening.uDark.value = dark;
    const t = calm ? 0 : this.time, sky = this.sky.u;
    sky.uTime.value = t;
    sky.uDusk.value = this.dusk;
    this.smoke.material.uniforms.uTime.value = calm ? 3 : this.time;
    const dust = this.dust.material.uniforms.uAge;
    dust.value += dt;
    if (dust.value > 1) this.dust.visible = false;
    if (this.lanterns) {
      this.lanterns.visible = this.rise > 0;
      this.lanterns.material.uniforms.uRise.value = this.rise;
      this.lanterns.material.uniforms.uTime.value = t;
    }
    this.beams.visible = dark > 0 && this.lits.value[3] > 0;
    const sweep = calm ? 0.5 : this.time * 0.32;
    this.beams.rotation.y = sweep;
    // Pointing at the camera, or away from it, a beam is hardly seen.
    const side = Math.abs(Math.cos(sweep - (45 + this.yaw) * RAD));
    this.beamMat.uniforms.uI.value = 0.42 * dark * (0.12 + 0.88 * side * side) * Math.max(0, this.lits.value[3] * 4 - 3);

    // Dashes come up once the camera has arrived.
    const open = this.dash.userData.open === true && this.blend >= 1;
    this.dashOn = Math.max(0, Math.min(1, this.dashOn + (open ? dt / 0.5 : -dt / 0.15)));
    const drawn = this.dashOn > 0 && this.dash.userData.open === true;
    for (const m of [this.dash, this.hidden, this.nextDash, this.nextHidden]) m.visible = drawn;
    const u = this.dash.material.uniforms;
    u.uAlpha.value = this.dashOn * (calm ? 0.8 : 0.74 + 0.1 * Math.sin(this.time * 2));
    this.aim();
  }

  before() {
    useStreetLight(this.camera, this.view, new THREE.Vector3(0, 0, -1.4), 5, -10, SUN);
    if (this.stir) { this.light.shadow.needsUpdate = true; this.stir = false; }
  }

  resize(w: number, h: number) {
    this.size = { w: Math.max(1, w), h: Math.max(1, h) };
    this.sky.u.uAspect.value = w / h;
    (this.dash.material.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.aim();
  }

  dispose() {
    this.stop();
    for (const x of this.junk) x.dispose();
    for (const h of this.houses) for (const g of [h.built.solid, h.built.glass, h.built.edges]) for (const use of ['air', 'ghost', 'next']) (g?.userData[use] as THREE.BufferGeometry | undefined)?.dispose();
    this.sky.mesh.geometry.dispose();
    (this.sky.mesh.material as THREE.Material).dispose();
    this.cover.mesh.geometry.dispose();
    (this.cover.mesh.material as THREE.Material).dispose();
    this.dash.material.dispose();
    (this.hidden.material as THREE.Material).dispose();
    this.light.dispose();
    this.scene.clear();
  }
}

function share(g: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) out.setAttribute(name, a);
  out.setIndex(g.index);
  out.boundingBox = g.boundingBox;
  out.boundingSphere = g.boundingSphere;
  return out;
}

export interface StreetBrick { object: THREE.Object3D; dispose(): void }

/** The brick as the player dresses it, ready for `setBrick`. */
export function brickOf(skin: SkinId, theme: ThemeName): StreetBrick {
  const look = skinMaterials(skin, PALETTES[theme]), g = brickGeometry(look.shape);
  return { object: new THREE.Mesh(g, look.whole), dispose() { g.dispose(); look.dispose(); } };
}

/** Everything the street needs to know, as plain data. */
export interface StreetState {
  theme: ThemeName;
  /** Solved levels per chapter, and levels per chapter. */
  counts: readonly number[]; total: readonly number[];
  skin: SkinId;
}

let shared: Street | null = null;
let worn: { key: string; brick: StreetBrick } | null = null;

/**
 * The one street the whole app uses, dressed for now. Home, the brick-laying moment and the ending all
 * ask for it here. The first call builds it: a fifth of a second on a laptop, so make it early, in a
 * quiet moment.
 */
export function streetFor(s: StreetState): Street {
  shared ??= new Street(s.theme);
  shared.stop();
  shared.setTheme(s.theme);
  shared.setProgress(s.counts, s.total);
  const key = `${s.skin} ${s.theme}`;
  if (worn?.key !== key) {
    const brick = brickOf(s.skin, s.theme);
    shared.setBrick(brick.object);
    worn?.brick.dispose();
    worn = { key, brick };
  }
  shared.standAt(shared.newest);
  return shared;
}

/** Frees it all; the next `streetFor` builds it again. */
export function disposeStreet() {
  worn?.brick.dispose();
  shared?.dispose();
  shared = worn = null;
}
