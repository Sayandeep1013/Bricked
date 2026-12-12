// Musical moves (GAME_PLAN §24): every level hums its own short phrase, chosen by its id. This file is
// pure (no Web Audio): the key that everything in sound.ts is pitched to, and the phrase itself as
// scale degrees. Sharing one pentatonic with the music (music.ts) is what keeps the two from clashing.

const PENTA = [0, 2, 4, 7, 9];
const ROOT = 50; // D3
const OCTAVE = PENTA.length; // degrees per octave

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** MIDI note of a scale degree: 0 is the root, 5 the root an octave up; negatives go below. */
export const pitch = (deg: number, oct = 0) =>
  ROOT + PENTA[((deg % OCTAVE) + OCTAVE) % OCTAVE] + 12 * (Math.floor(deg / OCTAVE) + oct);

// The phrase stays in a singable range: a step below the root up to a tenth above it.
const LOW = -1, HIGH = 7;
const RANGE = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i);

/** Deterministic random numbers from a string (FNV-1a into mulberry32). */
function seeded(seed: string): () => number {
  let a = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) a = Math.imul(a ^ seed.charCodeAt(i), 0x01000193);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** ok[r] = the degrees from which `target` can be hit in exactly r moves, the last one ≤ `last` wide. */
function reach(target: number, moves: number, last: number): Set<number>[] {
  const ok = [new Set([target])];
  for (let r = 1; r <= moves; r++) {
    const widest = r === 1 ? last : 2;
    ok.push(new Set(RANGE.filter((d) => RANGE.some((n) => n !== d && Math.abs(n - d) <= widest && ok[r - 1].has(n)))));
  }
  return ok;
}

/** The level's phrase: 8–16 scale degrees, mostly steps with a few skips, ending on a root. */
export function phraseFor(seed: string): number[] {
  const rnd = seeded(seed);
  const len = 8 + 2 * Math.floor(rnd() * 5);
  const half = len / 2;
  const hook = Math.floor(len / 4);               // the opening that returns halfway, so it's memorable
  const peak = 4 + Math.floor(rnd() * 3);
  const p = [[0, 2, 3][Math.floor(rnd() * 3)]];   // start on a note of the home chord
  let end = rnd() < 0.25 ? OCTAVE : 0;

  // The arch the line leans towards: up to the peak a little past the middle, then home.
  const lean = (i: number) => {
    const t = i / (len - 1);
    return t < 0.6 ? p[0] + (peak - p[0]) * (t / 0.6) : peak + (end - peak) * ((t - 0.6) / 0.4);
  };
  const walk = (moves: number, ok: Set<number>[] | null, last: number) => {
    for (let r = moves - 1; r >= 0; r--) {
      const cur = p[p.length - 1];
      const prev = p.length > 1 ? p[p.length - 2] : cur;
      const skipped = Math.abs(cur - prev) === 2;
      const cands = RANGE.filter((n) => n !== cur && Math.abs(n - cur) <= (r === 0 ? last : 2) && (!ok || ok[r].has(n)));
      const weights = cands.map((n) => {
        const skip = Math.abs(n - cur) === 2;
        let w = skip ? 0.35 : 1;
        // Voice-leading: after a skip, step back the other way; don't rock between two notes.
        if (skipped && (skip || Math.sign(n - cur) === Math.sign(cur - prev))) w *= 0.05;
        if (n === prev) w *= 0.3;
        return w * Math.exp(-0.6 * Math.abs(n - lean(p.length)));
      });
      let x = rnd() * weights.reduce((s, w) => s + w, 0);
      let k = 0;
      while (k < cands.length - 1 && (x -= weights[k]) > 0) k++;
      p.push(cands[k]);
    }
  };

  walk(hook - 1, null, 2);
  walk(half - hook + 1, reach(p[0], half - hook + 1, 2), 2); // lead back to the hook's first note
  for (let i = 1; i < hook; i++) p.push(p[i]);
  const left = len - p.length;
  let home = reach(end, left, 1);                            // the cadence is a step, never a leap
  if (!home[left].has(p[p.length - 1])) {
    end = OCTAVE - end;                                      // too far to walk: settle on the other root
    home = reach(end, left, 1);
  }
  walk(left, home, 1);
  return p;
}

/** The degree for the state after `step` moves (1 = the first note). The phrase loops; 0 is the root. */
export function degreeAt(phrase: readonly number[], step: number): number {
  return step >= 1 ? phrase[(Math.floor(step) - 1) % phrase.length] : 0;
}

/** Undo back to `step`: the note being taken back, then the one returned to, always below it. */
export function answerAt(phrase: readonly number[], step: number): [number, number] {
  const from = degreeAt(phrase, step + 1);
  let to = degreeAt(phrase, step);
  while (to >= from) to -= OCTAVE;
  return [from, to];
}

/** The root nearest to the note before `step`, and the same root an octave up. */
export function resolveAt(phrase: readonly number[], step: number): [number, number] {
  const root = Math.round(degreeAt(phrase, step - 1) / OCTAVE) * OCTAVE;
  return [root, root + OCTAVE];
}
