// One level being played: input → rules (core/step) → events → animation, sound, haptics, FX, counters.
// GAME_PLAN §4–§6. Events play in exactly the order the rules applied them (§4.6).
import * as THREE from 'three';
import { type Body, type Cell, type Dir, type Move, type State, DELTA, DIRS, cellsOf, isBrick, roll, stateKey } from '../core/grid';
import { type Level, type LevelDef, initialState, parseLevel } from '../core/level';
import { type GameEvent, type StepResult, step } from '../core/step';
import { type Counters, countEvents, emptyCounters } from '../core/counters';
import { nextMove, solve } from '../core/solver';
import { cancelTweens, ease, tween } from '../anim/motion';
import { Board } from '../render/board';
import { BrickView } from '../render/brick';
import { Fx } from '../render/fx';
import { backgroundMesh, dustMotes } from '../render/materials';
import { PALETTES } from '../render/palette';
import { BRICK_W } from '../render/shapes';
import type { Stage } from '../render/scene';
import { sound } from '../audio/sound';
import { type HapticKind, haptic } from './platform';
import { Input } from './input';

export interface GameHandlers {
  onWin(counters: Counters, moves: number): void;
  onMoves(moves: number): void;
  onHintAvailable(on: boolean): void;
  onStuck(on: boolean): void;
  onTip(text: string | null): void;
  /** Every event as it starts to animate (the coach listens). */
  onEvent?(e: GameEvent): void;
}

/** demo: a scripted, silent Game for the tile guide (no input, sound, haptics, timers, tips or intro). */
export interface GameOptions { classic: boolean; firstLevel: boolean; demo?: boolean }

const HINT_IDLE_S = 45;
/** How far (CSS px) from a cube's centre a tap still picks it. */
const TAP_REACH_PX = 48;
const HINT_FALLS = 3;
const STUCK_S = 4;
/** Input waits at most this long for the intro drop. */
const INTRO_LOCK_S = 0.45;
/** A tipping brick grinds over the edge for about this long before it drops (whoosh then). */
const TIP_S = 0.3;
/** onWin never waits longer than this for the board's celebration. */
const CELEBRATE_MAX_S = 1.4;

const WORLD_DIR: Record<Dir, THREE.Vector3> = {
  R: new THREE.Vector3(1, 0, 0), L: new THREE.Vector3(-1, 0, 0), D: new THREE.Vector3(0, 0, 1), U: new THREE.Vector3(0, 0, -1),
};
/** Rolls are invertible: roll(roll(b, d), OPPOSITE[d]) = b, so undo can roll back exactly. */
const OPPOSITE: Record<Dir, Dir> = { R: 'L', L: 'R', D: 'U', U: 'D' };

/** One undoable move: the state before it and what happened. */
interface Entry { before: State; events: GameEvent[] }

interface Faded { m: THREE.ShaderMaterial; base: number; transparent: boolean }

let uidSeq = 0;

export class Game {
  readonly L: Level;
  private readonly uid = ++uidSeq;
  private state: State;
  private history: Entry[] = [];
  private counters: Counters = emptyCounters();
  private board: Board;
  private view: BrickView;
  private fx: Fx;
  private bg: THREE.Mesh;
  private motes: THREE.Points;
  private input: Input | null = null;
  private busy = false;
  /** A forward move is animating and not yet committed to history (undo then cancels it, not the one before). */
  private moving = false;
  /** The state a hint was last shown for: asking again for the same position doesn't count twice. */
  private hintedKey = '';
  private queued: Move | null = null;
  /** Bumped by undo, restart, reset and dispose: any animation chain from before gives up. */
  private gen = 0;
  private won = false;
  private disposed = false;
  private idleFor = 0;
  private stuckFor = -1;
  private dead: Set<string>;
  private hintOn = false;
  private goalNear = false;
  private time = 0;
  private waiters: (() => void)[] = [];
  private faded: Faded[] = [];
  /** Off while a menu covers the level (the level idles behind the title and level select). */
  enabled: boolean;

  constructor(private stage: Stage, def: LevelDef, private h: GameHandlers, private opts: GameOptions) {
    this.L = parseLevel(def);
    this.state = initialState(this.L);
    this.dead = solve(this.L).dead;
    const p = PALETTES.mustard;
    this.board = new Board(this.L, p);
    this.view = new BrickView(p);
    this.fx = new Fx(p);
    this.bg = backgroundMesh(p);
    const box = new THREE.Box3().setFromPoints(this.board.points);
    this.motes = dustMotes(p, box.getCenter(new THREE.Vector3()), box.getSize(new THREE.Vector3()).addScalar(6));
    stage.scene.add(this.bg, this.board.group, this.view.group, this.fx.group, this.motes);
    stage.fit(this.board.points);
    this.view.set(this.state.body);
    // A demo plays its script straight away; main enables a real level once it's on screen.
    this.enabled = !!opts.demo;
    this.refreshGoal();
    if (opts.demo) return;
    this.h.onHintAvailable(opts.firstLevel);
    this.hintOn = opts.firstLevel;
    this.input = new Input(stage.renderer.domElement, {
      enabled: () => this.enabled && !this.disposed,
      move: (m) => this.move(m),
      undo: () => this.undo(),
      restart: () => this.restart(),
      hint: () => this.hint(),
      screenDir: (d) => this.screenDir(d),
      ghost: (d) => this.view.showGhost(d && !this.busy && !this.won ? this.preview(d) : null),
      tap: (x, y) => this.tap(x, y),
      canSwitch: () => this.state.body.k === 'C',
    });
    void this.intro();
  }

  // ---------------------------------------------------------------- feedback helpers

  private tag(s: string) { return `game-${this.uid}-${s}`; }

  /** Every sound goes through here, so a demo stays silent. */
  private sfx(play: (s: typeof sound) => void) { if (!this.opts.demo) play(sound); }

  private buzz(kind: HapticKind) { if (!this.opts.demo) haptic(kind); }

  private emit(e: GameEvent) { this.h.onEvent?.(e); }

  /** Run fn after s seconds of animation time, unless the move was aborted meanwhile. */
  private later(s: number, gen: number, fn: () => void) {
    tween(0, 1, s, () => {}, { ease: ease.linear, done: () => { if (gen === this.gen && !this.disposed) fn(); } });
  }

  // ---------------------------------------------------------------- level in / out

  /** Tiles rise (board.intro) while the brick drops in softly; moves made meanwhile are queued. */
  private async intro() {
    const gen = this.gen;
    this.busy = true;
    void this.board.intro();
    await Promise.race([this.view.settle(this.state.body), this.view.pause(INTRO_LOCK_S)]);
    if (gen !== this.gen) return;
    this.release();
  }

  /** Tiles sink away and the brick fades out. Main awaits this before loading the next level, then disposes. */
  async leave(): Promise<void> {
    this.abort();
    this.enabled = false;
    this.input?.dispose();
    this.input = null;
    if (this.opts.demo || this.disposed) return;
    this.captureFade();
    const g = this.view.group;
    const y0 = g.position.y;
    // Own tag, and dispose() doesn't cancel it, so leave() always resolves.
    const fade = new Promise<void>((res) => tween(0, 1, 0.35, (f) => {
      g.position.y = y0 - 0.3 * f * f;
      this.applyFade(1 - f);
    }, { ease: ease.inOutSine, tag: this.tag('leave'), done: res }));
    await Promise.all([this.board.outro(), fade]);
  }

  // ---------------------------------------------------------------- input targets

  /** Where a move would put the body (for the drag ghost and hints). Never says whether it's safe. */
  private preview(m: Move): Body | null {
    const b = this.state.body;
    if (m === 'T') return null;
    if (isBrick(b)) return roll(b, m);
    const [dx, dy] = DELTA[m];
    const me = b.act === 0 ? b.a : b.b;
    const to = [me[0] + dx, me[1] + dy] as const;
    return b.act === 0 ? { ...b, a: to } : { ...b, b: to };
  }

  /** Tap a cube to make it the active one. */
  private tap(x: number, y: number) {
    const b = this.state.body;
    if (b.k !== 'C') return;
    // Cubes are small on a phone: the nearest cube within a finger's reach wins, not a pixel-exact hit.
    const r = this.stage.renderer.domElement.getBoundingClientRect();
    let best: 0 | 1 | null = null, bestD = TAP_REACH_PX;
    for (const i of [0, 1] as const) {
      const p = this.stage.screenPoint(this.view.centre(i));
      const d = Math.hypot(p.x + r.left - x, p.y + r.top - y);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best !== null && best !== b.act) this.move('T');
  }

  // ---------------------------------------------------------------- moves

  move(m: Move) {
    if (this.won || !this.enabled || this.disposed) return;
    if (this.busy) { this.queued = m; return; } // E14: one move queued
    void this.run(m);
  }

  private async run(m: Move) {
    const before = this.state;
    const r = step(this.L, before, m);
    if (r.outcome === 'refused') {
      if (r.events.length) {
        countEvents(this.counters, r.events);
        const e = r.events[0];
        this.emit(e);
        if (e.t === 'refused') { this.view.shake(e.cube, e.dir); this.sfx((s) => s.refuse()); this.buzz('light'); }
      }
      this.checkIdle();
      return;
    }
    countEvents(this.counters, r.events);
    this.idleFor = 0;
    this.setStuck(false);
    this.view.hideGhost();
    this.busy = true;
    this.moving = true;
    // A solve is decided by the rules, not the animation: lock it in now so nothing can lose it.
    if (r.outcome === 'win') this.won = true;
    const gen = this.gen;
    await this.animate(before, r, gen);
    if (gen !== this.gen) return;
    this.moving = false;
    // A swipe made during a fall was aimed at a position that no longer exists.
    if (r.outcome === 'fall') this.queued = null;

    if (r.outcome === 'fall') {
      if (this.opts.classic) {
        this.history = [];
        this.state = initialState(this.L);
      }
      // E15: falls never change the board.
      this.board.restoreGlass();
      this.board.setBeams(this.state.beams, true);
      await this.view.settle(this.state.body);
      if (gen !== this.gen) return;
      this.buzz('tick');
      if (this.counters.falls >= HINT_FALLS) this.setHint(true);
    } else {
      this.history.push({ before, events: r.events });
      this.state = r.state;
    }
    this.afterState();
    if (r.outcome === 'win') {
      this.won = true;
      this.h.onWin({ ...this.counters, time: Math.round(this.time) }, this.history.length);
    }
    this.release();
  }

  /** The move in flight is done: play the queued one, if any. */
  private release() {
    this.busy = false;
    const q = this.queued;
    this.queued = null;
    if (q !== null && !this.won) this.move(q);
    this.checkIdle();
  }

  /** Play a move's events in the order the rules applied them. */
  private async animate(before: State, r: StepResult, gen: number) {
    let lastDir: Dir | null = null;
    for (const e of r.events) {
      if (gen !== this.gen) return;
      this.emit(e);
      switch (e.t) {
        case 'roll': {
          lastDir = e.dir;
          // Rolling off an edge keeps its momentum into the fall instead of easing to a stop.
          const falling = r.events.some((x) => x.t === 'fall' && x.reason === 'edge');
          await this.view.roll(e.from, e.to, e.dir, { falling });
          if (gen !== this.gen) return;
          if (!falling) {
            const standing = e.to.k === 'S';
            this.view.land();
            this.touchdown(cellsOf(e.to), standing ? 1 : 0.7, standing ? 0.6 : 1, e.dir, e.to.k === 'H' ? 'x' : e.to.k === 'V' ? 'z' : undefined);
            this.sfx((s) => s.rollLand(standing));
            this.buzz('tick');
          }
          break;
        }
        case 'step': {
          lastDir = e.dir;
          const falling = r.events.some((x) => x.t === 'fall' && x.who === e.cube && x.reason === 'edge');
          await this.view.step(e.cube, e.from, e.to, e.dir, { falling });
          if (gen !== this.gen) return;
          if (!falling) {
            this.touchdown([e.to], 0.4, 0.35, e.dir);
            this.sfx((s) => s.cubeStep());
            this.buzz('tick');
          }
          break;
        }
        case 'switch': {
          this.view.setActive(e.act);
          const b = before.body;
          if (b.k === 'C') this.fx.ring(e.act === 0 ? b.a : b.b);
          this.sfx((s) => s.switchCube());
          this.buzz('tick');
          break;
        }
        case 'plate':
          this.board.pressPlate(e.at, e.kind);
          this.fx.ring(e.at);
          this.sfx((s) => s.plate(e.kind === 'firm'));
          this.buzz(e.kind === 'firm' ? 'medium' : 'light');
          break;
        case 'beam':
          this.board.setBeam(e.id, e.on, true);
          this.sfx((s) => s.beam(e.on));
          break;
        case 'crack':
          this.board.crack(e.at);
          this.sfx((s) => s.shatter());
          this.buzz('medium');
          break;
        case 'fall': {
          // E2/E3: let a sliding beam be seen leaving before the fall.
          if (e.reason === 'beam') {
            await this.view.pause(0.22);
            if (gen !== this.gen) return;
          }
          const tipping = e.reason === 'edge' && e.held.length === 1;
          if (tipping) { this.sfx((s) => s.tip()); this.buzz('light'); }
          else if (e.reason !== 'crack') this.buzz('light'); // a crack already buzzed
          if (!this.opts.demo) this.later(tipping ? TIP_S : e.reason === 'crack' ? 0.1 : 0.02, gen, () => sound.whoosh());
          const moved = e.who === 'brick' || r.events.some((x) => x.t === 'step' && x.cube === e.who);
          await this.view.fall(e.who, moved ? lastDir : null, e.held, e.reason);
          break;
        }
        case 'split': {
          this.sfx((s) => s.splitApart());
          this.buzz('light');
          const from = this.view.centre('brick');
          for (const c of [e.a, e.b]) this.fx.trail(from, new THREE.Vector3(c[0], BRICK_W / 2, c[1]));
          await this.view.split(e.from, e.a, e.b);
          if (gen !== this.gen) return;
          this.fx.ring(e.a);
          this.fx.ring(e.b);
          break;
        }
        case 'rejoin': {
          this.sfx((s) => s.rejoinTogether());
          this.buzz('light');
          await this.view.rejoin(e.to);
          if (gen !== this.gen) return;
          const [p, q] = cellsOf(e.to);
          this.fx.ring([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
          break;
        }
        case 'win': {
          // The brick has landed (roll above); it slides into the shaft, then the board celebrates.
          this.won = true;
          this.sfx((s) => s.slide());
          await this.view.sinkIntoGoal();
          if (gen !== this.gen) return;
          this.fx.sparkle(this.L.goal);
          this.sfx((s) => s.complete());
          this.buzz('success');
          await Promise.race([this.board.celebrate(), this.view.pause(CELEBRATE_MAX_S)]);
          break;
        }
        case 'refused':
          break;
      }
    }
  }

  /** A piece came to rest: the tiles give a little and dust puffs out (lying puffs more). */
  private touchdown(cells: Cell[], weight: number, dust: number, d: Dir, axis?: 'x' | 'z') {
    this.board.land(cells, weight);
    const at = new THREE.Vector3();
    for (const c of cells) { at.x += c[0]; at.z += c[1]; }
    at.multiplyScalar(1 / cells.length);
    this.fx.dust(at, dust, WORLD_DIR[d], { lying: axis !== undefined, axis });
  }

  // ---------------------------------------------------------------- undo, restart, reset

  undo() {
    if (this.won || this.disposed) return;
    if (this.moving) {
      // Undo during a move cancels that move (it was never committed), not the one before it.
      this.abort();
      this.counters.undos++;
      this.sync();
      this.afterState();
      this.release();
      return;
    }
    if (!this.history.length) return;
    const animating = this.busy;
    this.abort();
    const entry = this.history.pop()!;
    this.state = entry.before;
    this.counters.undos++;
    // During a move in flight, snap (that move is dropped, as before).
    if (animating) { this.sync(); return; }
    void this.rewind(entry);
  }

  /** Play one move backwards: a roll rolls back the opposite way, a step steps back, the rest fades. */
  private async rewind(entry: Entry) {
    const gen = this.gen;
    const to = this.state;
    this.busy = true;
    this.setStuck(false);
    this.board.restoreGlass();
    this.board.setBeams(to.beams, true);
    const ev = entry.events;
    const first = ev[0];
    if (ev.some((e) => e.t === 'split' || e.t === 'rejoin')) {
      await this.fadeTo(1, 0, 0.12);
      if (gen !== this.gen) return;
      this.view.set(to.body);
      await this.fadeTo(0, 1, 0.2);
    } else if (first && first.t === 'roll') {
      await this.view.roll(first.to, first.from, OPPOSITE[first.dir]);
      if (gen !== this.gen) return;
      this.board.land(cellsOf(first.from), 0.35);
      this.sfx((s) => s.rollLand(first.from.k === 'S'));
      this.buzz('tick');
    } else if (first && first.t === 'step') {
      await this.view.step(first.cube, first.to, first.from, OPPOSITE[first.dir]);
      if (gen !== this.gen) return;
      this.board.land([first.from], 0.2);
      this.sfx((s) => s.cubeStep());
      this.buzz('tick');
    } else if (first && first.t === 'switch') {
      if (to.body.k === 'C') this.view.setActive(to.body.act);
      this.sfx((s) => s.switchCube());
    }
    if (gen !== this.gen) return;
    this.view.set(to.body); // exact pose, whatever the animation did
    this.afterState();
    this.release();
  }

  restart() {
    if (this.disposed || (!this.history.length && !this.busy && !this.won)) return;
    // The solve is being celebrated: let it finish (main shows the card; Replay starts over).
    if (this.won && this.busy) return;
    this.abort();
    // After a win, a restart is a fresh attempt: its counters must not carry the solved one again.
    if (this.won) { this.counters = emptyCounters(); this.time = 0; }
    else this.counters.restarts++;
    this.toStart();
    void this.settleIn();
  }

  /** Back to the start without counting a restart (the guide's demos loop with this). */
  reset() {
    if (this.disposed) return;
    this.abort();
    this.toStart(false);
    this.view.set(this.state.body);
  }

  private toStart(animate = true) {
    this.won = false;
    this.history = [];
    this.state = initialState(this.L);
    this.fx.clear();
    this.resetBoard(animate);
    this.afterState();
  }

  private async settleIn() {
    const gen = this.gen;
    this.busy = true;
    await this.view.settle(this.state.body);
    if (gen !== this.gen) return;
    this.release();
  }

  /** Stop any move in flight (its animation chain sees the new generation and gives up). */
  private abort() {
    this.gen++;
    this.busy = false;
    this.moving = false;
    this.queued = null;
    this.view.hideGhost();
  }

  /** Snap everything to the current state. */
  private sync() {
    this.resetBoard();
    this.view.set(this.state.body);
    this.afterState();
    this.checkIdle();
  }

  private resetBoard(animate = true) {
    this.board.restoreGlass();
    this.board.setBeams(this.state.beams, animate);
    this.stopFade();
    this.setStuck(false);
  }

  /** After the state settles: moves, the stuck timer and the goal glow. */
  private afterState() {
    this.h.onMoves(this.history.length);
    if (!this.opts.demo && this.dead.has(stateKey(this.state))) this.stuckFor = 0;
    this.refreshGoal();
  }

  /** The goal glows a little brighter while the brick lies beside it or is one roll from standing in it. */
  private refreshGoal() {
    const b = this.state.body;
    const [gx, gy] = this.L.goal;
    let near = false;
    if (!this.won && isBrick(b)) {
      near = DIRS.some((d) => { const n = roll(b, d); return n.k === 'S' && n.x === gx && n.y === gy; })
        || (b.k !== 'S' && cellsOf(b).some(([x, y]) => Math.abs(x - gx) + Math.abs(y - gy) === 1));
    }
    if (near === this.goalNear) return;
    this.goalNear = near;
    this.board.goalReady(near);
  }

  // ---------------------------------------------------------------- brick fade (undo of split/rejoin, leave)

  /** Remember the brick's fadeable materials (tone materials carry uOpacity) at their rest opacity. */
  private captureFade() {
    this.stopFade();
    const seen = new Set<THREE.Material>();
    this.view.group.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!mat) return;
      for (const m of Array.isArray(mat) ? mat : [mat]) {
        const u = (m as THREE.ShaderMaterial).uniforms?.uOpacity;
        if (!u || seen.has(m)) continue;
        seen.add(m);
        this.faded.push({ m: m as THREE.ShaderMaterial, base: u.value as number, transparent: m.transparent });
      }
    });
  }

  private applyFade(k: number) {
    for (const f of this.faded) {
      f.m.uniforms.uOpacity.value = f.base * k;
      f.m.transparent = f.transparent || k < 0.999;
    }
  }

  /** Put every faded material back to its rest opacity. */
  private stopFade() {
    cancelTweens(this.tag('fade'));
    for (const f of this.faded) {
      f.m.uniforms.uOpacity.value = f.base;
      f.m.transparent = f.transparent;
    }
    this.faded = [];
  }

  private fadeTo(k0: number, k1: number, dur: number): Promise<void> {
    this.captureFade();
    this.applyFade(k0); // at once, so a fresh set() never flashes for a frame
    return new Promise((res) => tween(k0, k1, dur, (k) => this.applyFade(k), {
      ease: ease.inOutSine, tag: this.tag('fade'), done: () => { if (k1 >= 1) this.stopFade(); res(); },
    }));
  }

  // ---------------------------------------------------------------- hints and timers

  hint() {
    if (this.won || this.busy || this.opts.demo) return;
    const k = stateKey(this.state);
    if (k !== this.hintedKey) { this.hintedKey = k; this.counters.hints++; }
    const m = nextMove(this.L, this.state);
    if (m === null) { this.setStuck(true); return; }
    if (m === 'T') {
      const b = this.state.body;
      if (b.k === 'C') this.view.pulse((1 - b.act) as 0 | 1);
      return;
    }
    this.view.showGhost(this.preview(m));
  }

  private setHint(on: boolean) {
    if (on === this.hintOn || this.opts.demo) return;
    this.hintOn = on;
    this.h.onHintAvailable(on);
  }

  private setStuck(on: boolean) {
    this.stuckFor = -1;
    if (!this.opts.demo) this.h.onStuck(on);
  }

  /** Resolves when no move is animating and none is queued. */
  idle(): Promise<void> {
    if (this.disposed || (!this.busy && this.queued === null)) return Promise.resolve();
    return new Promise((res) => this.waiters.push(res));
  }

  private checkIdle() {
    if (this.busy || this.queued !== null || !this.waiters.length) return;
    this.flushWaiters();
  }

  private flushWaiters() {
    const w = this.waiters;
    this.waiters = [];
    for (const f of w) f();
  }

  update(dt: number) {
    this.board.update(dt);
    this.fx.update(dt);
    this.view.update(dt);
    (this.motes.material as THREE.ShaderMaterial).uniforms.uTime.value += dt;
    (this.bg.material as THREE.ShaderMaterial).uniforms.uTime.value += dt;
    this.checkIdle();
    // Paused behind a menu, the guide or the new-tile cards: no time, no idle hint, no stuck nudge.
    if (this.opts.demo || this.won || document.hidden || !this.enabled) return;
    this.time += dt;
    this.idleFor += dt;
    if (this.idleFor > HINT_IDLE_S) this.setHint(true);
    if (this.stuckFor >= 0) {
      this.stuckFor += dt;
      if (this.stuckFor > STUCK_S) { this.stuckFor = -1; this.h.onStuck(true); }
    }
  }

  // ---------------------------------------------------------------- coach / positioning

  /** CSS px of the active piece's centre (the brick, or the active cube). */
  screenOfBody(): { x: number; y: number } | null {
    if (this.won || this.disposed) return null;
    const b = this.state.body;
    const p = this.stage.screenPoint(this.view.centre(b.k === 'C' ? b.act : 'brick'));
    return { x: p.x, y: p.y };
  }

  /** Unit screen vector (CSS px, y down) of a grid direction. */
  screenDir(d: Dir): { x: number; y: number } {
    const v = this.stage.screenVector(WORLD_DIR[d]);
    const l = Math.hypot(v.x, v.y) || 1;
    return { x: v.x / l, y: v.y / l };
  }

  /** Dev/test hooks. */
  debug() {
    return {
      level: this.L.def.id,
      state: () => this.state,
      key: () => stateKey(this.state),
      counters: () => ({ ...this.counters, time: Math.round(this.time) }),
      moves: () => this.history.length,
      busy: () => this.busy,
      won: () => this.won,
    };
  }

  dispose() {
    if (this.disposed) return;
    this.abort();
    this.disposed = true;
    this.input?.dispose();
    this.input = null;
    this.flushWaiters();
    this.faded = [];
    this.board.dispose();
    this.view.dispose();
    this.fx.dispose();
    this.bg.removeFromParent();
    this.motes.removeFromParent();
    (this.bg.material as THREE.Material).dispose();
    this.bg.geometry.dispose();
    (this.motes.material as THREE.Material).dispose();
    this.motes.geometry.dispose();
  }
}
