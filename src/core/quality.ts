// Level checker (GAME_PLAN §29). Pure and deterministic: the same rules gate the shipped levels in CI
// (tests/quality.test.ts), the `npm run check:levels` report, the daily generator and the editor.
//
// `must` rules decide whether a level is correct; `should` rules decide whether it is well made.
// A shipped level has to pass both. "Fun" itself can't be computed: the `should` rules measure things
// that make a puzzle dull or unfair, and a person still has to play it.
import { type Body, type Cell, type Dir, type Move, type State, DELTA, stateKey } from './grid';
import { type Level, type LevelDef, initialState, parseLevel, tileAt } from './level';
import { solve } from './solver';
import { play, step } from './step';

export interface Finding { rule: string; title: string; level: 'must' | 'should'; pass: boolean; detail: string }
export interface Metrics {
  par: number; shortest: number; states: number; deadShare: number;
  turns: number; longestRun: number; decisions: number; detours: number;
  /** Chance that someone making random moves that don't fall wins within 3 × par moves. */
  luck: number;
  elements: string[]; tilePx: number; difficulty: number;
}
export interface Report { id: string; name: string; pass: boolean; findings: Finding[]; metrics: Metrics | null }
export interface LevelContext {
  /** Elements the player has already met in earlier levels. Omit for dailies and custom levels. */
  seen?: ReadonlySet<string>;
  /** One of the first levels of the game, where simple is the point. */
  onRamp?: boolean;
}

/** The numbers the rules compare against, in one place. Explained in GAME_PLAN §29. */
export const LIMITS = {
  maxStates: 60_000,
  par: [4, 26], maxShortest: 4, maxRun: 6, minTurnShare: 0.2, minDecisionShare: 0.3,
  maxLuck: 0.25, maxLuckIntro: 0.5, maxDeadShare: 0.6, minTilePx: 34, phoneWidth: 360,
  caption: 60, name: 24, maxNewElements: 1, maxDrop: 0.3, maxJump: 15, minTrend: 0.75, maxSimilar: 0.85,
} as const;

// ---------------------------------------------------------------------------------------------------
// Physics, written a second time on purpose. step.ts uses a roll table; this works from the block's
// footprint and height, so a mistake in one doesn't hide in the other.

interface Box { x: number; y: number; w: number; d: number; h: number }
const boxOf = (b: Exclude<Body, { k: 'C' }>): Box =>
  ({ x: b.x, y: b.y, w: b.k === 'H' ? 2 : 1, d: b.k === 'V' ? 2 : 1, h: b.k === 'S' ? 2 : 1 });
const tip = (b: Box, m: Dir): Box => {
  if (m === 'R') return { ...b, x: b.x + b.w, w: b.h, h: b.w };
  if (m === 'L') return { ...b, x: b.x - b.h, w: b.h, h: b.w };
  if (m === 'D') return { ...b, y: b.y + b.d, d: b.h, h: b.d };
  return { ...b, y: b.y - b.h, d: b.h, h: b.d };
};
const footprint = (b: Box): Cell[] => {
  const out: Cell[] = [];
  for (let j = 0; j < b.d; j++) for (let i = 0; i < b.w; i++) out.push([b.x + i, b.y + j]);
  return out;
};
const cellsIn = (b: Body): Cell[] => (b.k === 'C' ? [b.a, b.b] : footprint(boxOf(b)));
const id = (c: Cell) => `${c[0]},${c[1]}`;
const sameCells = (a: Cell[], b: Cell[]) => a.map(id).sort().join(' ') === b.map(id).sort().join(' ');
const kind = (L: Level, c: Cell) => tileAt(L, c[0], c[1]).t as string;
const goneOf = (s: State) => (s as State & { gone?: string }).gone ?? '';

function supported(L: Level, s: State, c: Cell): boolean {
  const t = tileAt(L, c[0], c[1]) as { t: string; i?: number };
  if (t.t === 'void') return false;
  if (t.t === 'bridge') return s.beams[t.i!] === '1';
  if (t.t === 'sand') return goneOf(s)[t.i!] !== '1';
  return true;
}

/** What is physically wrong with one move, or null. `engine` is replaceable so tests can hand it broken rules. */
export function physicsFault(L: Level, before: State, m: Move, engine: typeof step = step): string | null {
  const key = stateKey(before);
  const r = engine(L, before, m);
  if (stateKey(before) !== key) return 'the move changed the position it started from';
  if (stateKey(engine(L, before, m).state) !== stateKey(r.state)) return 'the same move gave two different results';
  if (r.outcome === 'fall' && stateKey(r.state) !== key) return 'a fall did not rewind to the position before it';
  if (m === 'T' || r.outcome === 'refused') return null;

  // Where the moving piece must land: one tip (or one step), then on over ice while it is wholly on ice.
  const body = before.body;
  const other = body.k === 'C' ? (body.act === 0 ? body.b : body.a) : null;
  const left = body.k === 'C' ? [body.act === 0 ? body.a : body.b] : cellsIn(body);
  const [dx, dy] = DELTA[m];
  let box: Box = body.k === 'C' ? { x: left[0][0] + dx, y: left[0][1] + dy, w: 1, d: 1, h: 1 } : tip(boxOf(body), m);
  for (let i = 0; i < 64 && footprint(box).every((c) => kind(L, c) === 'ice'); i++) {
    const next = { ...box, x: box.x + dx, y: box.y + dy };
    if (other && footprint(next).some((c) => id(c) === id(other))) break;
    box = next;
  }
  const land = footprint(box);
  const standing = box.h === 2;
  const held = land.filter((c) => supported(L, before, c)).length;

  if (held < land.length) {
    return r.outcome === 'fall' ? null : `${m}: ${land.length - held} of ${land.length} cells have nothing under them, but the piece did not fall`;
  }
  if (standing && kind(L, land[0]) === 'glass') return r.outcome === 'fall' ? null : `${m}: stood on glass without breaking it`;

  const plates = r.events.flatMap((e) => (e.t === 'plate' ? [e] : []));
  const beamMoved = r.events.some((e) => e.t === 'beam');
  if (r.outcome === 'fall') return beamMoved ? null : `${m}: fell although every cell was held`;
  const should = land.filter((c) => kind(L, c) === 'soft' || (kind(L, c) === 'firm' && standing));
  if (should.some((c) => !plates.some((p) => id(p.at) === id(c)))) return `${m}: landed on a plate that did not fire`;
  if (plates.some((p) => p.kind === 'firm' && !standing)) return `${m}: a firm plate fired under a piece that was not standing`;
  if (!beamMoved && r.state.beams !== before.beams) return `${m}: a bridge moved with no event`;
  if (beamMoved && !plates.length) return `${m}: a bridge moved with no plate pressed`;

  const won = standing && kind(L, land[0]) === 'goal';
  if (won !== (r.outcome === 'win')) return won ? `${m}: stood in the goal without winning` : `${m}: won without standing in the goal`;
  if (won) return null;

  const after = cellsIn(r.state.body);
  if (after.some((c) => !supported(L, r.state, c))) return `${m}: came to rest with nothing under part of it`;
  if (after.length === 2 && id(after[0]) === id(after[1])) return `${m}: the two halves are in the same place`;
  if (standing && kind(L, land[0]) === 'split') {
    if (r.state.body.k !== 'C') return `${m}: stood on the split tile and stayed whole`;
  } else if (!sameCells(after, other ? [...land, other] : land)) return `${m}: landed somewhere other than one tip away`;
  if (r.state.body.k === 'C') {
    const { a, b } = r.state.body;
    if (other && Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1) return `${m}: the halves touch but did not rejoin`;
  }

  // Sandstone falls exactly where the moving piece left it, and nowhere else.
  const g0 = goneOf(before), g1 = goneOf(r.state);
  for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
    const t = tileAt(L, x, y) as { t: string; i?: number };
    if (t.t !== 'sand') continue;
    const leaves = left.some((c) => id(c) === id([x, y])) && !after.some((c) => id(c) === id([x, y]));
    const want = g0[t.i!] === '1' || leaves ? '1' : '0';
    if (g1[t.i!] !== want) return `${m}: sandstone at ${x},${y} should be ${want === '1' ? 'gone' : 'whole'}`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------
// Exploration: every reachable position, with every move from it.

interface Node { state: State; dist: number; out: { m: Move; to: string | 'WIN' }[] }
const MOVES: readonly Move[] = ['R', 'L', 'D', 'U', 'T'];
const REVERSE: Record<Move, Move> = { R: 'L', L: 'R', D: 'U', U: 'D', T: 'T' };

function explore(L: Level): { nodes: Map<string, Node>; par: number; fault: string | null; complete: boolean } {
  const s0 = initialState(L);
  const nodes = new Map<string, Node>([[stateKey(s0), { state: s0, dist: 0, out: [] }]]);
  const queue = [...nodes.values()];
  let par = -1;
  let fault: string | null = null;
  for (let i = 0; i < queue.length; i++) {
    if (nodes.size > LIMITS.maxStates) return { nodes, par, fault, complete: false };
    const n = queue[i];
    for (const m of MOVES) {
      fault ??= physicsFault(L, n.state, m);
      const r = step(L, n.state, m);
      if (r.outcome === 'win') { if (par < 0) par = n.dist + 1; n.out.push({ m, to: 'WIN' }); }
      if (r.outcome !== 'ok') continue;
      const k = stateKey(r.state);
      if (!nodes.has(k)) { const next = { state: r.state, dist: n.dist + 1, out: [] }; nodes.set(k, next); queue.push(next); }
      n.out.push({ m, to: k });
    }
  }
  return { nodes, par, fault, complete: true };
}

/** Exact chance that uniformly random non-falling moves win within `steps` moves. */
function luckOf(nodes: Map<string, Node>, start: string, steps: number): number {
  let at = new Map([[start, 1]]);
  let won = 0;
  for (let i = 0; i < steps; i++) {
    const next = new Map<string, number>();
    for (const [k, p] of at) {
      const { out } = nodes.get(k)!;
      for (const e of out) {
        if (e.to === 'WIN') won += p / out.length;
        else next.set(e.to, (next.get(e.to) ?? 0) + p / out.length);
      }
    }
    at = next;
  }
  return won;
}

/** What a level is made of, as the player would name it. */
export function elementsOf(L: Level): string[] {
  const out = new Set<string>();
  for (const row of L.tiles) for (const t of row) {
    const k = t.t as string;
    if (k === 'void' || k === 'floor' || k === 'goal') continue;
    out.add(k);
    if (t.t === 'soft' || t.t === 'firm') for (const l of t.links) if (l.mode !== 'open') out.add(l.mode === 'close' ? 'closing plate' : 'toggle plate');
  }
  return [...out].sort();
}

/** The level with some cells turned into plain floor. */
function withFloor(def: LevelDef, hit: (x: number, y: number) => boolean): LevelDef {
  const map = def.map.map((row, y) => [...row].map((ch, x) => (hit(x, y) ? '#' : ch)).join(''));
  const left = new Set(map.join(''));
  const legend = Object.fromEntries(Object.entries(def.legend ?? {}).filter(([ch]) => left.has(ch)));
  return { ...def, map, legend };
}

/** Special tiles that could be plain floor without changing the puzzle at all. */
function idleParts(def: LevelDef, L: Level, par: number, shortest: number): string[] {
  const parts = new Map<string, (x: number, y: number) => boolean>();
  for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
    const k = tileAt(L, x, y).t as string;
    if (k === 'glass' || k === 'sand' || k === 'ice') parts.set(k, (i, j) => kind(L, [i, j]) === k);
    if (k === 'soft' || k === 'firm' || k === 'split') parts.set(`${k} at ${x},${y}`, (i, j) => i === x && j === y);
  }
  const idle: string[] = [];
  for (const [name, hit] of parts) {
    const s = solve(parseLevel(withFloor(def, hit)));
    if (s.solvable && s.par === par && s.shortest === shortest) idle.push(name);
  }
  // A bridge that could simply always be there isn't doing anything.
  for (const b of L.beamIds) {
    const open = { ...def, legend: Object.fromEntries(Object.entries(def.legend ?? {}).map(([ch, e]) =>
      [ch, e.type === 'soft' || e.type === 'firm' ? { ...e, links: e.links.filter((l) => l.bridge !== b) } : e])), bridges: { ...def.bridges, [b]: true } };
    const o = solve(parseLevel(open));
    if (o.solvable && o.par === par && o.shortest === shortest) idle.push(`bridge ${b}`);
  }
  return idle;
}

// ---------------------------------------------------------------------------------------------------

export function checkLevel(def: LevelDef, ctx: LevelContext = {}): Report {
  const findings: Finding[] = [];
  const add = (level: Finding['level'], rule: string, title: string, pass: boolean, detail: string) => findings.push({ rule, title, level, pass, detail });
  const done = (metrics: Metrics | null): Report => ({ id: def.id, name: def.name, pass: findings.every((f) => f.pass), findings, metrics });

  let L: Level;
  try { L = parseLevel(def); } catch (e) {
    add('must', 'M1', 'Well formed', false, e instanceof Error ? e.message : String(e));
    return done(null);
  }
  add('must', 'M1', 'Well formed', true, `${L.W}×${L.H}`);

  const ex = explore(L);
  if (!ex.complete) { add('must', 'M2', 'Solvable', false, `more than ${LIMITS.maxStates} positions: too big to check`); return done(null); }
  const s = solve(L);
  add('must', 'M2', 'Solvable', s.solvable, s.solvable ? `in ${s.par} moves` : 'no way to the goal');
  add('must', 'M3', 'Physics holds everywhere', !ex.fault, ex.fault ?? `${ex.nodes.size} positions × 5 moves`);
  if (!s.solvable) return done(null);

  const run = play(L, initialState(L), def.solution);
  const wins = run.outcome === 'win' && run.at === def.solution.length - 1;
  const honest = wins && def.solution.length === s.par && def.par === s.par && ex.par === s.par && def.shortest === s.shortest;
  add('must', 'M4', 'Par is true', honest, `stored ${def.par}/${def.shortest} ways, solver ${s.par}/${s.shortest}, second search ${ex.par}, solution ${wins ? 'wins' : 'does not win'}`);

  const badDecoys = Object.entries(def.decoys ?? {}).filter(([, mv]) => {
    const d = play(L, initialState(L), mv);
    return d.outcome !== 'fall' || d.at !== mv.length - 1;
  }).map(([what]) => what);
  add('must', 'M5', 'Wrong turns fail as written', !badDecoys.length, badDecoys.length ? badDecoys.join('; ') : `${Object.keys(def.decoys ?? {}).length} checked`);

  const used = new Set<string>();
  for (const n of ex.nodes.values()) for (const c of cellsIn(n.state.body)) used.add(id(c));
  const unreachable: string[] = [];
  for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
    const k = kind(L, [x, y]);
    // The goal is only occupied by the winning move; ice can be crossed without stopping; nobody rests on a split tile upright.
    if (k !== 'void' && k !== 'goal' && k !== 'ice' && k !== 'split' && !used.has(id([x, y]))) unreachable.push(id([x, y]));
  }
  add('must', 'M6', 'No unreachable tiles', !unreachable.length, unreachable.length ? unreachable.join(' ') : 'every tile can be touched');

  // Metrics along the stored solution.
  const sol = (wins ? def.solution : s.moves) as string;
  const steps = [...sol] as Move[];
  let turns = 0, runLen = 1, longestRun = 1, decisions = 0, detours = 0;
  let st = initialState(L);
  const gap = (b: Body) => Math.min(...cellsIn(b).map(([x, y]) => Math.abs(x - L.goal[0]) + Math.abs(y - L.goal[1])));
  steps.forEach((m, i) => {
    if (i) { if (m === steps[i - 1]) runLen++; else { turns++; runLen = 1; } longestRun = Math.max(longestRun, runLen); }
    const open = ex.nodes.get(stateKey(st))!.out.filter((e) => e.m === m || !i || e.m !== REVERSE[steps[i - 1]]);
    if (open.length > 1) decisions++;
    const next = step(L, st, m).state;
    if (m === 'T' || gap(next.body) > gap(st.body)) detours++;
    st = next;
  });
  const elements = elementsOf(L);
  const fresh = ctx.seen ? elements.filter((e) => !ctx.seen!.has(e)) : [];
  const intro = !!ctx.onRamp || fresh.length > 0;
  const luck = luckOf(ex.nodes, stateKey(initialState(L)), s.par * 3);
  const diag: number[] = [];
  L.tiles.forEach((row, y) => row.forEach((t, x) => { if (t.t !== 'void') diag.push(x - y); }));
  // True isometric: a tile is two diagonal units wide, and the board fills 94% of the screen's width.
  const tilePx = Math.round((LIMITS.phoneWidth * 0.94 * 2) / (Math.max(...diag) - Math.min(...diag) + 2));
  const deadShare = s.dead.size / s.reachable;
  const metrics: Metrics = {
    par: s.par, shortest: s.shortest, states: s.reachable, deadShare, turns, longestRun, decisions, detours, luck, elements, tilePx,
    // Moves to find, how unlikely luck is to find them (in coin flips), and how many ideas are in play.
    difficulty: Math.round((s.par + 2 * Math.min(20, -Math.log2(Math.max(luck, 1e-9))) + 2 * elements.length) * 10) / 10,
  };
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  add('should', 'Q1', 'A sensible length', s.par >= LIMITS.par[0] && s.par <= LIMITS.par[1], `par ${s.par} (${LIMITS.par.join('–')})`);
  add('should', 'Q2', 'A clear answer', s.shortest <= LIMITS.maxShortest, `${s.shortest} shortest (max ${LIMITS.maxShortest})`);
  const idle = idleParts(def, L, s.par, s.shortest);
  add('should', 'Q3', 'Every special tile matters', !idle.length, idle.length ? `could be plain floor: ${idle.join(', ')}` : elements.join(', ') || 'plain floor only');
  add('should', 'Q4', 'Not a straight march', ctx.onRamp || (longestRun <= LIMITS.maxRun && turns / s.par >= LIMITS.minTurnShare), `${turns} turns, longest run ${longestRun} (max ${LIMITS.maxRun})`);
  add('should', 'Q5', 'Real choices', ctx.onRamp || decisions / s.par >= LIMITS.minDecisionShare, `${decisions} of ${s.par} moves have another safe way to go`);
  const lim = intro ? LIMITS.maxLuckIntro : LIMITS.maxLuck;
  add('should', 'Q6', 'Needs thought, not luck', ctx.onRamp || luck <= lim, `${pct(luck)} by random moves (max ${pct(lim)})`);
  add('should', 'Q7', 'Has an idea', ctx.onRamp || detours > 0 || elements.length > 0, `${detours} moves away from the goal`);
  add('should', 'Q8', 'Fair: not full of dead ends', deadShare <= LIMITS.maxDeadShare, `${pct(deadShare)} of positions are lost (max ${pct(LIMITS.maxDeadShare)})`);
  add('should', 'Q9', 'A tempting mistake', !ctx.seen || Object.keys(def.decoys ?? {}).length > 0, `${Object.keys(def.decoys ?? {}).length} wrong turns written down`);
  add('should', 'Q10', 'Readable on a small phone', tilePx >= LIMITS.minTilePx, `tiles ${tilePx}px wide on a ${LIMITS.phoneWidth}px screen (min ${LIMITS.minTilePx})`);
  const words = def.name.length <= LIMITS.name && (def.caption ?? '').length <= LIMITS.caption;
  add('should', 'Q11', 'Short, clear words', words, `name ${def.name.length}, caption ${(def.caption ?? '').length} characters`);
  add('should', 'Q12', 'Teaches one thing at a time', !ctx.seen || (freshIdeas(fresh) <= LIMITS.maxNewElements && (!fresh.length || !!def.caption)),
    fresh.length ? `new: ${fresh.join(' + ')}${def.caption ? '' : ', with no caption'}` : 'nothing new');
  return done(metrics);
}

/** A plate and its bridge are one idea: neither means anything alone. */
function freshIdeas(fresh: string[]): number {
  const plateAndBridge = fresh.includes('bridge') && (fresh.includes('soft') || fresh.includes('firm'));
  return fresh.length - (plateAndBridge ? 1 : 0);
}

// ---------------------------------------------------------------------------------------------------
// Rules about a run of levels.

export interface ChapterReport { name: string; levels: Report[]; findings: Finding[]; pass: boolean }

/** Rank correlation between play order and difficulty: 1 = always harder, 0 = no pattern. */
function trend(v: number[]): number {
  const n = v.length;
  if (n < 3) return 1;
  const rank = v.map((a) => v.filter((b) => b < a).length + (v.filter((b) => b === a).length + 1) / 2);
  const mean = (n + 1) / 2;
  let num = 0, dr = 0, di = 0;
  rank.forEach((r, i) => { num += (r - mean) * (i + 1 - mean); dr += (r - mean) ** 2; di += (i + 1 - mean) ** 2; });
  return dr ? num / Math.sqrt(dr * di) : 0;
}

/** Share of cells that match between two maps, over all eight ways of turning and mirroring one of them. */
function likeness(a: string[], b: string[]): number {
  const grid = (m: string[]) => { const w = Math.max(...m.map((r) => r.length)); return m.map((r) => [...r.padEnd(w, '.')]); };
  const spin = (g: string[][]) => g[0].map((_, x) => g.map((r) => r[x]).reverse());
  const A = grid(a);
  let B = grid(b), best = 0;
  for (let i = 0; i < 8; i++) {
    if (i === 4) B = grid(b).map((r) => r.reverse());
    let same = 0, all = 0;
    for (let y = 0; y < Math.max(A.length, B.length); y++) for (let x = 0; x < Math.max(A[0].length, B[0].length); x++) {
      const p = A[y]?.[x] ?? '.', q = B[y]?.[x] ?? '.';
      if (p === '.' && q === '.') continue;
      all++;
      if (p === q) same++;
    }
    best = Math.max(best, same / all);
    B = spin(B);
  }
  return best;
}

export function checkChapter(name: string, defs: readonly LevelDef[], opts: { seen?: Iterable<string>; onRamp?: number } = {}): ChapterReport {
  const seen = new Set(opts.seen ?? []);
  const isNew: boolean[] = [];
  const levels = defs.map((def, i) => {
    const r = checkLevel(def, { seen: new Set(seen), onRamp: i < (opts.onRamp ?? 0) });
    const el = r.metrics?.elements ?? [];
    isNew.push(el.some((e) => !seen.has(e)));
    el.forEach((e) => seen.add(e));
    return r;
  });
  const findings: Finding[] = [];
  const add = (rule: string, title: string, pass: boolean, detail: string) => findings.push({ rule, title, level: 'should', pass, detail });
  const d = levels.map((r) => r.metrics?.difficulty ?? 0);

  const t = trend(d);
  add('C1', 'Gets harder as it goes', t >= LIMITS.minTrend, `trend ${t.toFixed(2)} (min ${LIMITS.minTrend}): ${d.join(' ')}`);
  // A level may be easier than the one before when it teaches something new; otherwise only a little.
  const drops = d.flatMap((v, i) => (i && !isNew[i] && v < d[i - 1] * (1 - LIMITS.maxDrop) ? [`${defs[i].id} ${d[i - 1]}→${v}`] : []));
  add('C2', 'No sudden easy level', !drops.length, drops.length ? drops.join(', ') : 'only new-tile levels step back');
  // The finale may leap; nothing before it should.
  const jumps = d.flatMap((v, i) => (i && i < d.length - 1 && v - d[i - 1] > LIMITS.maxJump ? [`${defs[i].id} ${d[i - 1]}→${v}`] : []));
  add('C6', 'No sudden spike', !jumps.length, jumps.length ? jumps.join(', ') : `steps of ${LIMITS.maxJump} or less before the last level`);
  add('C3', 'The last level is the peak', d[d.length - 1] === Math.max(...d), `last ${d[d.length - 1]}, hardest ${Math.max(...d)}`);
  const alike: string[] = [];
  defs.forEach((a, i) => defs.slice(i + 1).forEach((b) => {
    const v = likeness(a.map, b.map);
    if (v > LIMITS.maxSimilar || a.solution === b.solution) alike.push(`${a.id}≈${b.id}`);
  }));
  add('C4', 'No two levels alike', !alike.length, alike.length ? alike.join(', ') : 'maps and solutions all differ');
  const names = defs.map((x) => x.name.toLowerCase()), ids = defs.map((x) => x.id);
  add('C5', 'Own name and id', new Set(names).size === names.length && new Set(ids).size === ids.length, `${names.length} levels`);
  return { name, levels, findings, pass: levels.every((r) => r.pass) && findings.every((f) => f.pass) };
}
