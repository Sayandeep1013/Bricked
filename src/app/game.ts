// One level being played: input → rules (core/step) → events → animation, sound, haptics, FX, counters.
// GAME_PLAN §4–§6, §20, §21, §24, §26. Events play in exactly the order the rules applied them (§4.6).
import * as THREE from 'three';
import { type Body, type Cell, type Dir, type Move, type State, DELTA, DIRS, cellsOf, isBrick, roll, stateKey } from '../core/grid';
import { type Level, type LevelDef, initialState, parseLevel } from '../core/level';
import { type GameEvent, type StepResult, step } from '../core/step';
import { type Counters, countEvents, emptyCounters } from '../core/counters';
import type { AttemptFacts } from '../core/medals';
import { solve } from '../core/solver';
import { cancelTweens, ease, tween, updateTweens } from '../anim/motion';
import { Board } from '../render/board';
import { BrickView } from '../render/brick';
import { Fx } from '../render/fx';
import { backgroundMesh, dustMotes } from '../render/materials';
import { type ThemeName, PALETTES } from '../render/palette';
import { BRICK_W } from '../render/shapes';
import type { Stage } from '../render/scene';
import { sound } from '../audio/sound';
import { type HintTier, cellsUnder, nudgeCells, printsOf, shortestRoute } from './help';
import { type HapticKind, haptic } from './platform';
import { type Sensitivity, Input } from './input';
import type { SkinId, TrailStyle } from './store';

/** What an autosave keeps: enough to rebuild the attempt exactly (core/session adds the level ref). */
export interface GameSnapshot { moves: string; counters: Counters; time: number; usedHelp: boolean }

export interface GameHandlers {
  onWin(counters: Counters, moves: number): void;
  onMoves(moves: number): void;
  onHintAvailable(on: boolean): void;
  onStuck(on: boolean): void;
  onTip(text: string | null): void;
  /** Every event as it starts to animate (the coach listens). */
  onEvent?(e: GameEvent): void;
  /** Autosave: after every committed move, fall, undo, scrub, restart and use of help. Never after a win. */
  onCommit?(s: GameSnapshot): void;
  /** The HUD switch chip: the active cube, or null while the brick is whole. */
  onSplit?(active: 0 | 1 | null): void;
  /** The brick was tapped while whole. */
  onPet?(): void;
  /** Musical moves: the committed move number (an undo gives the one before); atEnd = solved at par. */
  onMelody?(step: number, atEnd: boolean): void;
  /** What the hint button last did for this position; null once the position changes. */
  onHintTier?(tier: HintTier | null): void;
}

/** demo: a scripted, silent Game for the tile guide (no input, sound, haptics, timers, tips or intro). */
export interface GameOptions {
  classic: boolean;
  firstLevel: boolean;
  demo?: boolean;
  theme?: ThemeName;
  skin?: SkinId;
  trail?: boolean;
  trailStyle?: TrailStyle;
  faces?: boolean;
  ghost?: boolean;
  sensitivity?: Sensitivity;
  input?: 'swipe' | 'pad';
  /** Rebuild a saved attempt instantly (§20). */
  resume?: GameSnapshot;
}
/** Options that can change while a level is being played. */
export type LiveOptions = Partial<Pick<GameOptions, 'trail' | 'trailStyle' | 'faces' | 'ghost' | 'sensitivity' | 'input' | 'skin' | 'classic'>>;

const HINT_IDLE_S = 45;
/** How far (CSS px) from a cube's centre a tap still picks it. */
const TAP_REACH_PX = 48;
/** Petting the brick needs a closer tap than picking a cube, but never a pixel-exact one. */
const PET_MIN_PX = 24;
const HINT_FALLS = 3;
const STUCK_S = 4;
/** Input waits at most this long for the intro drop. */
const INTRO_LOCK_S = 0.45;
/** A tipping brick grinds over the edge for about this long before it drops (whoosh then). */
const TIP_S = 0.3;
/** onWin never waits longer than this for the board's celebration. */
const CELEBRATE_MAX_S = 1.4;
/** "Watch it solved" plays this much faster than a normal move (§21). */
const WATCH_SPEED = 1.5;
/** A breath before the first watched move, and one on the solved board before it snaps back. */
const WATCH_LEAD_S = 0.45;
const WATCH_TAIL_S = 0.7;
/** Footprints fade over this many moves (§24). */
const TRAIL_MOVES = 6;

const WORLD_DIR: Record<Dir, THREE.Vector3> = {
  R: new THREE.Vector3(1, 0, 0), L: new THREE.Vector3(-1, 0, 0), D: new THREE.Vector3(0, 0, 1), U: new THREE.Vector3(0, 0, -1),
};
/** Rolls are invertible: roll(roll(b, d), OPPOSITE[d]) = b, so undo can roll back exactly. */
const OPPOSITE: Record<Dir, Dir> = { R: 'L', L: 'R', D: 'U', U: 'D' };

/** One undoable move: what was played, the state before it and what happened. */
interface Entry { move: Move; before: State; events: GameEvent[] }

/** "Watch it solved" in progress. `live`: it started while the player could play (not behind a result card). */
interface Watch { done: Promise<void>; finish: () => void; live: boolean }

interface Faded { m: THREE.ShaderMaterial; base: number; transparent: boolean }

let uidSeq = 0;

export class Game {
  readonly L: Level;
  /** The very first move of this attempt ended in a fall. */
  firstMoveFell = false;
  private readonly uid = ++uidSeq;
  private opts: GameOptions;
  private state: State;
  private history: Entry[] = [];
  private counters: Counters = emptyCounters();
  private rewinds = 0;
  private watched = false;
  private firstMove = true;
  private board: Board;
  private view: BrickView;
  private fx: Fx;
  private bg: THREE.Mesh;
  private motes: THREE.Points;
  private input: Input | null = null;
  private busy = false;
  /** A forward move is animating and not yet committed to history (undo then cancels it, not the one before). */
  private moving = false;
  /** How deep the hints have gone since the piece arrived here; the next press goes one further. */
  private tier: 0 | 1 | 2 | 3 = 0;
  /** The deepest tier counted per position: asking again for the same one doesn't count twice. */
  private tiersCounted = new Map<string, number>();
  private hintShown: HintTier | null = null;
  /** A hint was asked for mid-move: it runs once the piece has come to rest. */
  private hintPending = false;
  private watch: Watch | null = null;
  /** The previewed move index while the timeline is being scrubbed. */
  private scrub: number | null = null;
  private queued: Move | null = null;
  /** Bumped by undo, restart, reset and dispose: any animation chain from before gives up. */
  private gen = 0;
  private won = false;
  /** From the winning move until `onWin`: leaving now would lose the moment, or even the solve. */
  landing = false;
  private disposed = false;
  private idleFor = 0;
  /** Seconds since the last input of any kind: the brick's idle life (§24). */
  private calm = 0;
  private stuckFor = -1;
  private dead: Set<string>;
  private hintOn = false;
  private goalNear = false;
  private time = 0;
  private waiters: (() => void)[] = [];
  private faded: Faded[] = [];
  /** Off while a menu covers the level (the level idles behind the title and level select). */
  enabled: boolean;

  constructor(private stage: Stage, def: LevelDef, private h: GameHandlers, opts: GameOptions) {
    this.opts = { ...opts };
    this.L = parseLevel(def);
    this.state = initialState(this.L);
    this.dead = solve(this.L).dead;
    if (opts.resume && !opts.demo) this.rebuild(opts.resume);
    const p = PALETTES[opts.theme ?? 'mustard'];
    this.board = new Board(this.L, p);
    this.view = new BrickView(p, { skin: opts.skin });
    if (opts.faces !== undefined) this.view.setFaces(opts.faces);
    this.fx = new Fx(p);
    this.fx.setTrail(opts.trailStyle ?? 'dust');
    this.view.fx = this.fx; // the frost a slide leaves
    this.bg = backgroundMesh(p);
    const box = new THREE.Box3().setFromPoints(this.board.points);
    this.motes = dustMotes(p, box.getCenter(new THREE.Vector3()), box.getSize(new THREE.Vector3()).addScalar(6));
    stage.scene.add(this.bg, this.board.group, this.view.group, this.fx.group, this.motes);
    stage.fit(this.board.points);
    this.place(this.state);
    // A demo plays its script straight away; main enables a real level once it's on screen.
    this.enabled = !!opts.demo;
    this.refreshGoal();
    if (opts.demo) return;
    this.hintOn = opts.firstLevel || this.counters.falls >= HINT_FALLS;
    this.h.onHintAvailable(this.hintOn);
    this.layTrail();
    this.afterState();
    this.input = new Input(stage.renderer.domElement, {
      enabled: () => (this.enabled || this.watch !== null) && !this.disposed,
      move: (m) => this.move(m),
      undo: () => this.undo(),
      restart: () => this.restart(),
      hint: () => this.hint(),
      screenDir: (d) => this.screenDir(d),
      ghost: (d) => this.dragGhost(d),
      tap: (x, y) => this.tap(x, y),
      canSwitch: () => this.state.body.k === 'C',
      touch: () => this.touch(),
    }, { sensitivity: opts.sensitivity, swipe: opts.input !== 'pad' });
    void this.intro();
  }

  /** Replay a saved attempt through the rules, with nothing rendered (§20). */
  private rebuild(r: GameSnapshot) {
    for (const ch of r.moves) {
      const move = ch as Move;
      const before = this.state;
      const res = step(this.L, before, move);
      // The save no longer fits the level (it was edited): keep the part that still plays.
      if (res.outcome !== 'ok') break;
      this.history.push({ move, before, events: res.events });
      this.state = res.state;
    }
    this.counters = { ...emptyCounters(), ...r.counters };
    this.time = r.time;
    // Hints are in the counters already; help without any hint means the solution was watched.
    this.watched = r.usedHelp && this.counters.hints === 0;
    const c = this.counters;
    const landed = c.rolls + c.steps + c.switches;
    this.firstMove = landed + c.falls === 0;
    this.firstMoveFell = landed === 0 && c.falls > 0;
  }

  /** Live changes from the settings page. The theme needs a new Game: pass it `resume: snapshot()`. */
  setOptions(o: LiveOptions) {
    if (this.disposed) return;
    this.opts = { ...this.opts, ...o };
    if (o.skin !== undefined) this.view.setSkin(o.skin);
    if (o.faces !== undefined) this.view.setFaces(o.faces);
    if (o.trailStyle !== undefined) this.fx.setTrail(o.trailStyle);
    if (o.trail === true) this.layTrail(this.scrub ?? this.history.length);
    else if (o.trail === false) this.fx.clearFootprints();
    if (o.sensitivity !== undefined || o.input !== undefined) {
      this.input?.setOptions({ sensitivity: o.sensitivity, swipe: o.input === undefined ? undefined : o.input === 'swipe' });
    }
  }

  // ---------------------------------------------------------------- feedback helpers

  private tag(s: string) { return `game-${this.uid}-${s}`; }

  /** Every sound goes through here, so a demo stays silent. */
  private sfx(play: (s: typeof sound) => void) { if (!this.opts.demo) play(sound); }

  /** Watching is hands-off, so it doesn't buzz either. */
  private buzz(kind: HapticKind) { if (!this.opts.demo && !this.watch) haptic(kind); }

  /** The coach only hears the player's own moves. */
  private emit(e: GameEvent) { if (!this.watch) this.h.onEvent?.(e); }

  /** Run fn after s seconds of animation time, unless the move was aborted meanwhile. */
  private later(s: number, gen: number, fn: () => void) {
    tween(0, 1, s, () => {}, { ease: ease.linear, done: () => { if (gen === this.gen && !this.disposed) fn(); } });
  }

  // ---------------------------------------------------------------- facts and autosave

  /** What to save right now (main also calls it on app pause), or null when there's nothing to resume. */
  snapshot(): GameSnapshot | null {
    if (this.opts.demo || this.won) return null;
    return {
      moves: this.history.map((e) => e.move).join(''),
      counters: { ...this.counters, time: Math.round(this.time) },
      time: this.time,
      usedHelp: this.watched || this.counters.hints > 0,
    };
  }

  private commit() {
    const s = this.h.onCommit && !this.disposed ? this.snapshot() : null;
    if (s) this.h.onCommit!(s);
  }

  /** Facts about this attempt, for the medals. */
  attempt(): AttemptFacts {
    const c = this.counters;
    return {
      moves: this.history.length, par: this.L.def.par, undos: c.undos, hints: c.hints, restarts: c.restarts,
      rewinds: this.rewinds, watched: this.watched,
    };
  }

  private melody(n: number, atEnd: boolean) { if (!this.opts.demo) this.h.onMelody?.(n, atEnd); }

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
    this.endWatch();
    this.abort();
    this.enabled = false;
    this.input?.dispose();
    this.input = null;
    if (this.opts.demo || this.disposed) return;
    if (this.opts.trail) this.fx.clearFootprints();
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

  /** Any input wakes the brick, and ends "watch it solved". True = the input was used up by that. */
  private touch(): boolean {
    this.calm = 0;
    return this.endWatch();
  }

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

  private dragGhost(d: Dir | null) {
    this.calm = 0;
    // With the drag ghost off, a drag leaves the hint's ghost alone.
    if (this.opts.ghost === false) return;
    this.view.showGhost(d && !this.busy && !this.won && this.scrub === null ? this.preview(d) : null);
  }

  /** Tap a cube to make it the active one; tap the whole brick to pet it. */
  private tap(x: number, y: number) {
    if (this.scrub !== null) return;
    const b = this.state.body;
    if (b.k !== 'C') { this.pet(x, y); return; }
    // Cubes are small on a phone: the nearest cube within a finger's reach wins, not a pixel-exact hit.
    let best: 0 | 1 | null = null, bestD = TAP_REACH_PX;
    for (const i of [0, 1] as const) {
      const d = this.tapDistance(this.view.centre(i), x, y);
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best !== null && best !== b.act) this.move('T');
  }

  /** CSS px between a tap (client coordinates) and a world point. */
  private tapDistance(at: THREE.Vector3, x: number, y: number) {
    const r = this.stage.renderer.domElement.getBoundingClientRect();
    const p = this.stage.screenPoint(at);
    return Math.hypot(p.x + r.left - x, p.y + r.top - y);
  }

  private pet(x: number, y: number) {
    const b = this.state.body;
    if (this.busy || this.won || !isBrick(b)) return;
    const reach = Math.min(TAP_REACH_PX, Math.max(PET_MIN_PX, this.stage.screenVector(WORLD_DIR.R).length()));
    // Aim at the middle of each half, so both ends of the brick can be petted.
    const halves = b.k === 'S'
      ? [new THREE.Vector3(b.x, BRICK_W / 2, b.y), new THREE.Vector3(b.x, BRICK_W * 1.5, b.y)]
      : cellsOf(b).map((c) => new THREE.Vector3(c[0], BRICK_W / 2, c[1]));
    if (!halves.some((c) => this.tapDistance(c, x, y) <= reach)) return;
    this.view.wiggle();
    this.sfx((s) => s.tap());
    this.buzz('tick');
    this.h.onPet?.();
  }

  // ---------------------------------------------------------------- moves

  /** The on-screen pad: exactly like a swipe. */
  press(d: Dir) { this.move(d); }

  move(m: Move) {
    if (this.touch()) return;
    if (this.won || !this.enabled || this.disposed || this.scrub !== null) return;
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
    if (this.firstMove) { this.firstMove = false; this.firstMoveFell = r.outcome === 'fall'; }
    this.idleFor = 0;
    this.setStuck(false);
    this.clearHint();
    this.busy = true;
    this.moving = true;
    // A solve is decided by the rules, not the animation: lock it in now so nothing can lose it.
    if (r.outcome === 'win') this.won = this.landing = true;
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
        this.layTrail();
      }
      this.commit();
      // E15: falls never change the board.
      this.board.restoreGlass();
      this.board.setBeams(this.state.beams, true);
      this.board.setGone(this.state.gone, true);
      await this.view.settle(this.state.body);
      if (gen !== this.gen) return;
      this.buzz('tick');
      if (this.counters.falls >= HINT_FALLS) this.setHint(true);
    } else {
      this.history.push({ move: m, before, events: r.events });
      this.state = r.state;
      if (r.outcome === 'ok') {
        this.melody(this.history.length, false);
        this.commit();
      }
    }
    this.afterState();
    if (r.outcome === 'win') {
      this.won = true;
      this.landing = false;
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
    let crumbled = false;
    // All of a move's sandstone goes at once, with one sound.
    const crumble = () => {
      if (crumbled || !r.events.some((x) => x.t === 'crumble')) return;
      crumbled = true;
      this.board.setGone(r.state.gone, true);
      for (const x of r.events) if (x.t === 'crumble') this.liftPrints([x.at]);
      this.sfx((s) => s.crumble());
    };
    for (let i = 0; i < r.events.length; i++) {
      if (gen !== this.gen) return;
      const e = r.events[i];
      const next = r.events[i + 1];
      // Going straight over an edge keeps the momentum into the fall instead of easing to a stop.
      const falling = next?.t === 'fall' && next.reason === 'edge';
      this.emit(e);
      switch (e.t) {
        case 'roll': {
          lastDir = e.dir;
          await this.view.roll(e.from, e.to, e.dir, { falling });
          if (gen !== this.gen) return;
          if (!falling) {
            const standing = e.to.k === 'S';
            this.view.land();
            this.touchdown(cellsOf(e.to), standing ? 1 : 0.7, standing ? 0.6 : 1, e.dir, e.to.k === 'H' ? 'x' : e.to.k === 'V' ? 'z' : undefined);
            this.sfx((s) => s.rollLand(standing));
            this.buzz('tick');
            if (r.outcome !== 'fall') this.print(r.state, r.events, i);
          }
          break;
        }
        case 'step': {
          lastDir = e.dir;
          await this.view.step(e.cube, e.from, e.to, e.dir, { falling });
          if (gen !== this.gen) return;
          if (!falling) {
            this.touchdown([e.to], 0.4, 0.35, e.dir);
            this.sfx((s) => s.cubeStep());
            this.buzz('tick');
            if (r.outcome !== 'fall') this.print(r.state, r.events, i);
          }
          break;
        }
        case 'slide': {
          lastDir = e.dir;
          // One glide per run of ice, however many cells it crosses.
          if (r.events[i - 1]?.t !== 'slide') { this.sfx((s) => s.slideIce()); this.buzz('light'); }
          await this.view.slide(e.who, e.from, e.to, e.dir);
          if (gen !== this.gen) return;
          if (!falling && next?.t !== 'slide') {
            this.board.land(cellsUnder(e.to), 0.2);
            if (r.outcome !== 'fall') this.print(r.state, r.events, i);
          }
          break;
        }
        case 'crumble':
          crumble();
          break;
        case 'switch': {
          this.view.setActive(e.act);
          this.showSplit(e.act);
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
          if (!e.on && r.outcome !== 'fall') this.liftPrints(this.L.beamCells[e.id]);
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
          this.print(r.state, r.events, i);
          this.showSplit(0);
          break;
        }
        case 'rejoin': {
          this.sfx((s) => s.rejoinTogether());
          this.buzz('light');
          await this.view.rejoin(e.to);
          if (gen !== this.gen) return;
          const [p, q] = cellsOf(e.to);
          this.fx.ring([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
          this.showSplit(null);
          break;
        }
        case 'win': {
          // The sandstone it left crumbles as it lands, not after the celebration.
          crumble();
          if (this.watch) {
            // Only a preview: the chord and the light column are kept for the player's own solve.
            this.sfx((s) => s.slide());
            await this.view.sinkIntoGoal();
            if (gen !== this.gen) return;
            this.fx.sparkle(this.L.goal);
            break;
          }
          // The brick has landed (roll above); it slides into the shaft, then the board celebrates.
          this.won = true;
          const moves = this.history.length + 1;
          this.melody(moves, moves <= this.L.def.par);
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

  /** Leave the footprints of one event. Watched moves leave none: the trail is the player's own. */
  private print(now: State, events: readonly GameEvent[], i: number) {
    if (!this.opts.trail || this.watch) return;
    for (const p of printsOf(this.L, now, events, i)) this.fx.footprint(p.cells, p.standing);
  }

  /** These tiles are going away: their marks go with them (the board is put back after a watch, so not then). */
  private liftPrints(cells: readonly Cell[]) {
    if (!this.opts.trail || this.watch) return;
    for (const c of cells) this.fx.liftFootprints(c);
  }

  /** Lay the trail of the last few moves again, so it always matches the path taken (undo, scrub, resume). */
  private layTrail(n = this.history.length) {
    if (!this.opts.trail) return;
    this.fx.clearFootprints();
    const now = n < this.history.length ? this.history[n].before : this.state;
    for (const e of this.history.slice(Math.max(0, n - TRAIL_MOVES), n)) e.events.forEach((_, i) => this.print(now, e.events, i));
  }

  private showSplit(act: 0 | 1 | null) {
    if (!this.opts.demo && !this.watch) this.h.onSplit?.(act);
  }

  // ---------------------------------------------------------------- undo, restart, reset

  undo() {
    if (this.touch()) return;
    if (this.won || this.disposed || this.scrub !== null) return;
    if (this.moving) {
      // Undo during a move cancels that move (it was never committed), not the one before it.
      this.abort();
      this.counters.undos++;
      this.sync();
      this.release();
      this.commit();
      return;
    }
    if (!this.history.length) return;
    const animating = this.busy;
    this.abort();
    const entry = this.history.pop()!;
    this.state = entry.before;
    this.counters.undos++;
    this.melody(this.history.length, false);
    this.commit();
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
    this.board.setGone(to.gone, true);
    const ev = entry.events;
    const first = ev[0];
    if (ev.some((e) => e.t === 'split' || e.t === 'rejoin')) {
      await this.fadeTo(1, 0, 0.12);
      if (gen !== this.gen) return;
      this.view.set(to.body);
      await this.fadeTo(0, 1, 0.2);
    } else {
      // Back over the ice first, then back off it.
      if (ev.some((e) => e.t === 'slide')) this.sfx((s) => s.slideIce());
      for (let i = ev.length - 1; i >= 0; i--) {
        const e = ev[i];
        if (e.t !== 'slide') continue;
        await this.view.slide(e.who, e.to, e.from, OPPOSITE[e.dir]);
        if (gen !== this.gen) return;
      }
      if (first && first.t === 'roll') {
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
    }
    if (gen !== this.gen) return;
    this.view.set(to.body); // exact pose, whatever the animation did
    this.layTrail();
    this.afterState();
    this.release();
  }

  restart() {
    this.touch();
    if (this.disposed || (!this.history.length && !this.busy && !this.won)) return;
    // The solve is being celebrated: let it finish (main shows the card; Replay starts over).
    if (this.won && this.busy) return;
    this.abort();
    // After a win, a restart is a fresh attempt: its counters must not carry the solved one again.
    this.landing = false;
    if (this.won) this.freshAttempt();
    else this.counters.restarts++;
    this.toStart();
    this.commit();
    void this.settleIn();
  }

  private freshAttempt() {
    this.counters = emptyCounters();
    this.time = 0;
    this.rewinds = 0;
    this.watched = false;
    this.firstMove = true;
    this.firstMoveFell = false;
    this.tiersCounted.clear();
  }

  /** Back to the start without counting a restart (the guide's demos loop with this). */
  reset() {
    if (this.disposed) return;
    this.endWatch();
    this.abort();
    this.toStart(false);
    this.view.set(this.state.body);
  }

  private toStart(animate = true) {
    this.won = false;
    this.history = [];
    this.state = initialState(this.L);
    this.fx.clear();
    this.layTrail();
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
    this.scrub = null;
    this.clearHint();
  }

  /** Snap everything to the current state. */
  private sync() {
    this.resetBoard();
    this.view.set(this.state.body);
    this.layTrail();
    this.afterState();
    this.checkIdle();
  }

  private resetBoard(animate = true) {
    this.board.restoreGlass();
    this.board.setBeams(this.state.beams, animate);
    this.board.setGone(this.state.gone, animate);
    this.stopFade();
    this.setStuck(false);
  }

  /** Show a state at once: the board and the pose only, never the HUD, the timers or the history. */
  private place(s: State) {
    this.board.restoreGlass();
    this.board.setBeams(s.beams, false);
    this.board.setGone(s.gone, false);
    this.board.load(cellsOf(s.body), false);
    this.stopFade();
    this.view.set(s.body);
  }

  /** After the state settles: moves, the switch chip, the stuck timer and the goal glow. */
  private afterState() {
    const b = this.state.body;
    this.board.load(cellsOf(b)); // sandstone under the piece keeps its cracks open
    this.h.onMoves(this.history.length);
    this.showSplit(b.k === 'C' ? b.act : null);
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

  // ---------------------------------------------------------------- timeline scrubber (§21)

  /** How many committed moves there are to scrub through. */
  timeline(): number { return this.history.length; }

  /** Preview the board after `index` moves, snapping. Nothing is committed yet. Ignored while a move animates. */
  scrubTo(index: number) {
    if (this.touch()) return;
    if (this.won || this.busy || this.disposed || this.opts.demo) return;
    const n = this.history.length;
    const i = Math.max(0, Math.min(n, Math.round(index)));
    const from = this.scrub ?? n;
    if (this.scrub === null) { this.clearHint(); this.setStuck(false); }
    this.scrub = i;
    if (i === from) return;
    const s = i < n ? this.history[i].before : this.state;
    this.place(s);
    this.layTrail(i);
    this.h.onMoves(i);
    this.showSplit(s.body.k === 'C' ? s.body.act : null);
    this.sfx((x) => x.scrub());
    this.buzz('tick');
  }

  /** Keep the previewed position: every move after it is undone (and counted as an undo). */
  commitScrub() {
    const i = this.scrub;
    if (i === null) return;
    this.scrub = null;
    const removed = this.history.length - i;
    if (removed > 0) {
      this.state = this.history[i].before;
      this.history.length = i;
      this.counters.undos += removed;
      this.rewinds++;
      this.idleFor = 0;
    }
    this.afterState();
    if (removed > 0) this.commit();
  }

  /** Back to where the scrub started. */
  cancelScrub() {
    if (this.scrub === null) return;
    this.scrub = null;
    this.place(this.state);
    this.layTrail();
    this.afterState();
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

  // ---------------------------------------------------------------- hints (§21)

  hint() { this.hintTier(); }

  /**
   * One tier deeper for this position: 1 a glow around the next landing and the next interactive tile,
   * 2 the next move as a ghost (or a pulse on the cube to switch to), 3 watch it solved. 'undo' in a
   * dead state. Asked for mid-move, it waits for the piece to rest and then gives the first tier there.
   */
  hintTier(): HintTier {
    if (this.touch()) return 3; // a second press during the watch ends it
    if (this.won || this.disposed || this.opts.demo || this.scrub !== null) return this.tier || 1;
    if (this.busy) {
      if (!this.hintPending) {
        this.hintPending = true;
        void this.idle().then(() => { this.hintPending = false; if (!this.watch) this.hintTier(); });
      }
      return 1;
    }
    const key = stateKey(this.state);
    const route = shortestRoute(this.L, this.state);
    if (!route) {
      this.countTier(key, 1);
      this.setStuck(true);
      this.showHint('undo');
      this.commit();
      return 'undo';
    }
    const tier = Math.min(3, this.tier + 1) as 1 | 2 | 3;
    this.countTier(key, tier);
    if (tier === 1) this.board.highlight(nudgeCells(this.L, this.state, route));
    else if (tier === 2) {
      this.board.highlight(null);
      const m = route[0] as Move;
      const b = this.state.body;
      if (m !== 'T') this.view.showGhost(this.preview(m));
      else if (b.k === 'C') this.view.pulse((1 - b.act) as 0 | 1);
    } else void this.watchSolution();
    this.tier = tier;
    this.showHint(tier);
    this.commit();
    return tier;
  }

  private countTier(key: string, tier: number) {
    if (tier <= (this.tiersCounted.get(key) ?? 0)) return;
    this.tiersCounted.set(key, tier);
    this.counters.hints++;
  }

  private showHint(t: HintTier | null) {
    if (t === this.hintShown) return;
    this.hintShown = t;
    this.h.onHintTier?.(t);
  }

  /** The position changed (or is about to): the hint for it no longer applies. */
  private clearHint() {
    this.view.hideGhost();
    if (this.tier > 0) this.board.highlight(null);
    this.tier = 0;
    this.showHint(null);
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

  // ---------------------------------------------------------------- watch it solved (§21)

  /**
   * Play the shortest route from here at 1.5× speed, then put everything back exactly as it was; only
   * `watched` changes. Any tap, key or HUD action ends it early. After a win it plays from the start
   * ("Watch best route"). Resolves once the board is back; calling it again joins the one playing.
   */
  watchSolution(): Promise<void> {
    if (this.watch) return this.watch.done;
    if (this.disposed || this.opts.demo || this.scrub !== null) return Promise.resolve();
    if (this.busy) return this.idle().then(() => this.watchSolution());
    const from = this.won ? initialState(this.L) : this.state;
    const route = shortestRoute(this.L, from);
    if (!route) { this.setStuck(true); return Promise.resolve(); }
    this.abort();
    let finish = () => {};
    const done = new Promise<void>((res) => { finish = res; });
    this.watch = { done, finish, live: this.enabled };
    if (!this.won) { this.watched = true; this.commit(); }
    void this.playRoute(from, route);
    return done;
  }

  private async playRoute(from: State, route: string) {
    const gen = this.gen;
    this.busy = true;
    this.place(from);
    await this.view.pause(WATCH_LEAD_S);
    let st = from;
    for (const m of route) {
      if (gen !== this.gen) return;
      const r = step(this.L, st, m as Move);
      await this.animate(st, r, gen);
      st = r.state;
    }
    if (gen !== this.gen) return;
    await this.view.pause(WATCH_TAIL_S);
    if (gen === this.gen) this.endWatch();
  }

  /** Stop watching and put the real state back. False if nothing was playing. */
  private endWatch(): boolean {
    const w = this.watch;
    if (!w) return false;
    const tier = this.tier;
    this.abort();
    this.tier = tier; // same position: the next hint here is still "watch it solved"
    this.watch = null;
    this.place(this.state);
    // After a win the brick is down in the goal, out of sight.
    if (this.won) this.view.brick.visible = false;
    w.finish();
    this.checkIdle();
    return true;
  }

  // ---------------------------------------------------------------- timers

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
    // A menu opened over the watch: the board must be back in place behind it.
    if (this.watch?.live && !this.enabled) this.endWatch();
    if (this.watch) {
      // Main has already advanced every tween by dt: add the rest of the 1.5×.
      updateTweens(dt * (WATCH_SPEED - 1));
      dt *= WATCH_SPEED;
    }
    this.board.update(dt);
    this.fx.update(dt);
    this.view.update(dt);
    (this.motes.material as THREE.ShaderMaterial).uniforms.uTime.value += dt;
    (this.bg.material as THREE.ShaderMaterial).uniforms.uTime.value += dt;
    this.checkIdle();
    if (this.opts.demo) return;
    // Paused behind a menu, the guide or the new-tile cards: no time, no idle hint, no stuck nudge.
    const playing = !this.won && !document.hidden && this.enabled && !this.watch;
    this.calm = playing && !this.busy && this.scrub === null ? this.calm + dt : 0;
    this.view.idle(this.calm);
    if (!playing) return;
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
    this.endWatch();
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
