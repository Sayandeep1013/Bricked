// The music (GAME_PLAN §37): one generative track per theme and a piece for the ending. The top half of
// this file is the score and is pure: it deals out bars of notes, so it can be checked without a browser.
// The bottom half plays them.
//
// Every note is a degree of the pentatonic in melody.ts (0 is D4, the octave the musical moves start in),
// so moves, effects and music can meet in any combination without clashing. The tunes are written by
// hand; what is generated is which comes next, how it is varied, what goes under it and when it rests.

import { hz, pitch } from './melody';

export type TrackName = 'mustard' | 'coral' | 'mint' | 'night';
/** menu: the same track, quieter and with fewer notes. */
export type Where = 'play' | 'menu';

type Tuned = 'kalimba' | 'marimba' | 'box' | 'piano' | 'tick' | 'cricket';
type Voice = Tuned | 'pad' | 'wave' | 'surf';
type Part = 'lead' | 'comp' | 'air' | 'pad';

export interface Note {
  at: number;    // s from the start of the bar
  voice: Voice;
  part: Part;
  deg: number;   // 0 = D4
  vel: number;   // 0..1
  dur: number;   // s before it is let go (it may have died away by itself)
}
export interface Bar { len: number; notes: Note[] }
export interface Score {
  bar(where: Where): Bar;
  /** Skip what is left of the phrase: the next bar starts a new one. */
  cue(): void;
}

// --- The tunes ---------------------------------------------------------------------------------
// A phrase is its chords, one per bar, and its line: bars split by |, each a row of equal steps. A
// number is a degree, a dot is a rest. Under it, patterns name notes of the chord instead: r is the
// bass, x y z the chord from low to high, t and T the two wooden ticks.

type Phrase = readonly [chords: string, line: string, voice?: Tuned];

interface Track {
  beat: number;                       // s
  beats: number;                      // per bar; in 6/8, the two dotted ones
  lead: Tuned;
  comp: Tuned;
  compUp: number;                     // degrees the accompaniment is lifted by
  swing: number;                      // how late the off steps fall, as a part of a step
  pad: 'pad' | 'wave';                // held chords, or chords that swell and draw back
  under: readonly (readonly string[])[];  // accompaniments, from thin to full
  phrases: Readonly<Record<string, readonly Phrase[]>>;
  /** Running orders. A word is a kind of phrase, the digit how full it is under it (0: pad alone). */
  forms: readonly string[];
  air?: (bar: number, fullness: number, rnd: () => number) => Omit<Note, 'part'>[];
}

// Chords that live inside the five notes. E and A have no third here, which is what keeps them open.
const CHORDS: Record<string, readonly number[]> = {
  D: [0, 2, 3], // D F# A
  F: [2, 0, 3], // the same over F#
  B: [4, 0, 2], // B minor
  E: [1, 3, 4], // E A B
  A: [3, 0, 1], // A D E
};

const TICKS = ['. . t . . . t .', '. . t . . t . .', 'T . . . t . . .', '. . . . t . t .'];

export const TRACKS: Readonly<Record<TrackName, Track>> = {
  // Kalimba in the sun. The motif climbs D F# A B, hangs on an off beat and drops back.
  mustard: {
    beat: 60 / 80, beats: 4, lead: 'kalimba', comp: 'kalimba', compUp: 0, swing: 0.08, pad: 'pad',
    under: [
      ['r . . . y . . .', 'r . . . . . z .'],
      ['r . . x . . z .', 'r . . y . x . .', 'r . z . . y . .'],
      ['r . x z . y . x', 'r . y . x z . y'],
    ],
    phrases: {
      open: [
        ['D B E A', '0 . 2 3 4 . . 3 | . 2 . . 0 . . . | . . 1 3 4 . . 3 | . 1 . . . . . .'],
        ['D B E A', '0 . 2 3 5 . . 4 | . 2 . . 4 . . . | 3 . . 1 3 . . 4 | . 3 . . . . . .'],
        ['D F E A', '0 . 2 3 4 . . 3 | . 2 . . . . . . | 1 . 3 4 6 . . 4 | . 3 . . 1 . . .'],
      ],
      close: [
        ['D B A D', '0 . 2 3 4 . . 5 | . 4 . . 2 . . . | . . 3 1 . 2 . . | 0 . . . . . . .'],
        ['D B A D', '. . 2 3 4 . 3 . | 2 . . 0 -1 . . . | . 1 . 3 . 1 . . | 0 . . . . . 2 .'],
        ['B E A D', '4 . 2 4 5 . . 4 | . 3 . . 1 . . . | . . 0 1 3 . . 1 | . 2 . . 0 . . .'],
      ],
      turn: [
        ['B A E F', '4 . . 3 . . 2 . | 3 . . . 1 . . . | 1 . . 3 . . 4 . | 2 . . . . . . .'],
        ['B A E A', '4 . . 5 . . 4 . | 3 . . . . . 1 . | 3 . . 4 . . 3 . | 1 . . . . . . .'],
        ['B F E A', '2 . . 4 . . 5 . | 3 . . . 2 . 0 . | 4 . . 3 . . 1 . | 3 . . . . . . .'],
      ],
      drift: [
        ['D D B B', '. . . . 3 . . 4 | . 3 . . . . . . | . . . . 2 . . 4 | . 2 . . . . . .'],
        ['E E A A', '. . 1 3 4 . . . | . . . . . . . . | . . 0 1 3 . . . | . . . . . . . .'],
        ['D B E A', '0 . 2 3 4 . . . | . . . . . . . . | . . . . 3 . . . | 1 . . . . . . .'],
      ],
      rest: [['D B E A', ''], ['D F E A', ''], ['B E D A', '']],
    },
    forms: [
      'rest1 open1 close1 rest2 open2 close2 turn2 turn1 rest0 drift1 open3 close3 rest1 drift0',
      'drift1 open2 close1 rest1 turn2 close2 drift0 rest2 open2 turn2 open3 close2 rest0',
      'rest2 turn1 turn2 open2 close2 rest0 drift1 rest1 open1 close3 drift1 rest0',
    ],
  },

  // Slow marimba in 6/8, long-short, long-short, over a pad that comes in and goes out like the sea.
  coral: {
    beat: 60 / 44, beats: 2, lead: 'marimba', comp: 'marimba', compUp: 0, swing: 0, pad: 'wave',
    under: [
      ['r . . . . .', 'r . . y . .'],
      ['r . x y . .', 'r . y . . z', 'r . . x . y'],
      ['r . x y z .', 'r . y z . x'],
    ],
    phrases: {
      open: [
        ['D D B B E E A A', '3 . 4 3 . 2 | 0 . . . . . | 2 . 3 2 . 0 | -1 . . . . . | 1 . 3 4 . 3 | 1 . . . . . | 0 . 1 3 . 1 | -2 . . . . .'],
        ['D D B B E E A A', '3 . 4 3 . 2 | 5 . . . . . | 4 . 5 4 . 2 | 0 . . . . . | 1 . 3 4 . 5 | 4 . . . . . | 3 . 1 0 . 1 | 3 . . . . .'],
      ],
      close: [
        ['D D B B E A D D', '3 . 4 3 . 2 | 5 . . . . . | 4 . 5 4 . 2 | 2 . . . . . | 1 . 3 4 . 3 | 1 . . 0 . 1 | 0 . . . . . | . . . . . .'],
        ['B B D D E A D D', '2 . 4 2 . 0 | -1 . . . . . | 0 . 2 3 . 2 | 0 . . . . . | 1 . 3 1 . . | -2 . . 1 . . | 0 . . . . . | . . . . . .'],
      ],
      turn: [
        ['B B A A E E D D', '4 . . 2 . . | 4 . . . . . | 3 . . 1 . . | 3 . . . . . | 4 . 3 1 . . | 3 . . . . . | 2 . . 0 . . | 2 . . . . .'],
        ['E E B B D D A A', '1 . . 3 . . | 4 . . . . . | 2 . . 4 . . | 5 . . . . . | 3 . 2 0 . . | 2 . . . . . | 1 . . -2 . . | 1 . . . . .'],
      ],
      drift: [
        ['D D B B', '3 . . . . . | 5 . . . . . | . . . . . . | 2 . . . . .'],
        ['E E A A', '1 . . . . . | . . . 4 . . | 3 . . . . . | . . . . . .'],
        ['B B E E', '. . . 4 . 2 | 4 . . . . . | . . . 3 . 1 | 3 . . . . .'],
      ],
      rest: [['D D B B', ''], ['E E A A', ''], ['D D E A', '']],
    },
    forms: [
      'rest1 open1 close2 rest1 turn2 drift1 open3 close2 rest0',
      'drift1 rest2 open2 rest1 turn1 close3 rest0 drift0 turn2 close1 rest1',
      'rest2 turn2 close2 drift0 rest1 open2 close3 rest1 drift1',
    ],
    // A wave of surf under every second pair of bars or so.
    air: (bar, _fullness, rnd) => (bar % 2 === 0 && rnd() < 0.6
      ? [{ at: rnd() * 0.8, voice: 'surf', deg: 0, vel: 0.6 + rnd() * 0.4, dur: 5.6 + rnd() }] : []),
  },

  // A music box with a hop in it: up a leap, down a step, home. It fits all four chords as it stands, and
  // now and then it changes its mind and goes the other way up.
  mint: {
    beat: 60 / 92, beats: 4, lead: 'box', comp: 'box', compUp: 5, swing: 0.16, pad: 'pad',
    under: [
      ['r . . . . . . .', '. . . . y . . .'],
      ['r . . . y . . .', '. . y . . . z .', 'r . . . . . x .'],
      ['r . y . x . z .', 'r . x . . y . x'],
    ],
    phrases: {
      open: [
        ['D E B A', '5 . 8 . 7 5 . . | 6 . 9 . 8 6 . . | 4 . 7 . 6 4 . . | 3 . . . . . . .'],
        ['D E B A', '8 . 5 . 7 8 . . | 9 . 6 . 8 9 . . | 7 . 4 . 6 7 . . | 6 . . . 3 . . .'],
        ['D B E A', '5 . 8 . 7 5 . . | . . 7 . 9 . . . | 6 . 9 . 8 6 . . | . . 5 . 6 . . .'],
      ],
      close: [
        ['D E A D', '5 . 8 . 7 5 . . | 6 . 9 . 8 6 . . | 8 . 6 . 3 . 6 . | 5 . . . . . . .'],
        ['D E A D', '. . 5 8 7 . 5 . | . . 6 9 8 . 6 . | . . 3 6 5 . 3 . | 5 . . . 10 . . .'],
        ['B E A D', '7 . 4 . 6 7 . . | 8 . 6 . 4 . . . | 3 . 6 . 5 3 . . | 5 . . . . . . .'],
      ],
      turn: [
        ['B D E A', '7 . . . 9 . 7 . | 5 . . . . . . . | 6 . . . 8 . 9 . | 8 . . 6 . . . .'],
        ['B A E A', '9 . 7 . . . 4 . | 6 . . . 3 . . . | 9 . 8 . . . 6 . | 8 . . . . . . .'],
      ],
      drift: [
        ['D E D E', '. . . . 8 . 7 . | 6 . . . . . . . | . . . . 5 . 8 . | 6 . . . . . . .'],
        ['B A B A', '. . 7 . . . . . | 6 . . . . . . . | . . 4 . 7 . . . | 3 . . . . . . .'],
      ],
      rest: [['D E B A', ''], ['D B D A', ''], ['B D E A', '']],
    },
    forms: [
      'rest1 open1 close1 rest1 open2 close2 turn2 rest0 drift1 open3 close2 rest2 turn1 drift0',
      'rest2 open2 close1 drift1 rest1 turn1 turn2 close3 rest0 rest1 open1 close2 rest1',
      'drift1 rest2 turn2 open2 close3 rest0 drift0 open1 rest1 close2 rest1',
    ],
    air: (bar, fullness, rnd) => {
      if (fullness < 1 || rnd() < 0.3) return [];
      // The last bar of four sometimes ends with a little knock-knock.
      const row = bar % 4 === 3 ? (rnd() < 0.5 ? '. . . . . T t .' : '') : TICKS[(rnd() * TICKS.length) | 0];
      return row.split(' ').flatMap((c, i) => (c === 't' || c === 'T'
        ? [{ at: i * (30 / 92), voice: 'tick' as const, deg: c === 'T' ? 8 : 10, vel: 0.5 + rnd() * 0.3, dur: 0.2 }] : []));
    },
  },

  // Soft felt piano on B minor, the same five notes seen from the other side. Few notes, long air.
  night: {
    beat: 60 / 52, beats: 4, lead: 'piano', comp: 'piano', compUp: 0, swing: 0, pad: 'pad',
    under: [
      ['r . . . . . . .'],
      ['r . . . x . . .', 'r . y . . . . .'],
      ['r . x . z . . .', 'r . y . . . z .'],
    ],
    phrases: {
      open: [
        ['B D A E', '2 . . . 4 . 3 . | 0 . . . . . . . | 1 . . . 3 . 1 . | -1 . . . . . . .'],
        ['B D E A', '2 . . . 4 . 5 . | 3 . . . . . . . | . . 4 . 3 . 1 . | 3 . . . . . . .'],
      ],
      close: [
        ['B D A B', '2 . . . 4 . 3 . | 2 . . . . . 0 . | 1 . . . 0 . . . | -1 . . . . . . .'],
        ['E D A B', '. . 1 . 3 . 4 . | 2 . . . . . . . | 1 . . . -2 . 0 . | -1 . . . . . . .'],
      ],
      turn: [
        ['D B E A', '3 . . . . . 5 . | 4 . . . . . 2 . | 3 . . . 1 . . . | 0 . . . 1 . . .'],
        ['D A B E', '5 . . . 4 . 3 . | 3 . . . . . . . | 2 . . . 4 . . . | 3 . . . . . . .'],
      ],
      drift: [
        ['B B D D', '2 . . . . . . . | . . . . 4 . . . | 3 . . . . . . . | . . . . . . . .'],
        ['E E B B', '. . . . 3 . . . | 1 . . . . . . . | . . . . 2 . . . | -1 . . . . . . .'],
        ['B A B E', '. . . . 4 . 3 . | 1 . . . . . . . | . . . . . . . . | . . . . 4 . . .'],
      ],
      rest: [['B D A E', ''], ['B B D A', ''], ['E A B B', '']],
    },
    forms: [
      'rest1 open1 close1 rest0 drift1 turn2 close2 rest1 drift0',
      'drift1 rest1 turn1 open2 close1 rest0 drift0 rest1',
      'rest0 open2 rest1 close2 drift1 rest0 turn2 close1 rest1',
    ],
    // Two crickets, B and A, four octaves up: a few chirps, then nothing for a while.
    air: (_bar, _fullness, rnd) => {
      if (rnd() < 0.5) return [];
      const from = rnd() * 1.6, n = 2 + ((rnd() * 2) | 0), deg = rnd() < 0.65 ? 19 : 18, vel = 0.4 + rnd() * 0.6;
      return Array.from({ length: n }, (_, i) => ({ at: from + i * 0.62, voice: 'cricket' as const, deg, vel, dur: 0.4 }));
    },
  },
};

// The ending: one street, four houses, one lamp at a time. Each track's motif comes in on its own
// instrument and stays on underneath the next; the last four bars are all of them, home to D.
const END_BEAT = 60 / 76;
const END_CHORDS = ['D D', 'D B E A', 'D B E A', 'D E B A', 'B D E A', 'D B A D'];
const bars = (n: number, row: string) => Array(n).fill(row).join('|');
const END_PARTS: readonly (readonly [from: number, voice: Tuned, part: Part, vel: number, line: string])[] = [
  [0, 'piano', 'comp', 0.6, bars(2, 'r . . . . . . .')],
  [2, 'kalimba', 'lead', 0.85, TRACKS.mustard.phrases.open[0][1]],
  [2, 'piano', 'comp', 0.5, bars(4, 'r . . . . . . .')],
  [6, 'marimba', 'lead', 0.9, '3 . . 4 3 . . 2 | 0 . . . . . -1 . | 1 . . 3 4 . . 3 | 1 . . . . . . .'],
  [6, 'kalimba', 'comp', 0.5, bars(4, 'r . . x . . z .')],
  [10, 'box', 'lead', 0.85, TRACKS.mint.phrases.open[0][1]],
  [10, 'tick', 'air', 0.6, '. . t . . . t . | . . t . . . t . | . . t . . . t . | . . . . . T t .'],
  [10, 'marimba', 'comp', 0.55, bars(4, 'r . . y . . x .')],
  [14, 'piano', 'lead', 0.95, '2 . . . 4 . 3 . | 0 . . . . . . . | 1 . . . 3 . 1 . | -2 . . . . . . .'],
  [14, 'piano', 'comp', 0.55, bars(4, 'r . . . . . . .')],
  [14, 'cricket', 'air', 0.8, '. . . . . . . . | . 19 . 19 . 19 . . | . . . . . . . . | . 18 . 18 . . . .'],
  [18, 'kalimba', 'lead', 1, TRACKS.mustard.phrases.close[0][1]],
  [18, 'marimba', 'comp', 0.6, `${bars(3, 'r . x . z . y .')}| . . x . y . . .`],
  [18, 'box', 'lead', 0.6, '. . . . . . 5 8 | . . . . 7 . 9 . | 8 . . . 6 . . . | . . 5 . 8 . 10 .'],
  [18, 'piano', 'comp', 0.7, bars(4, 'r . . . . . . .')],
];

// And what it settles into, for as long as the street is on the screen.
const AFTERGLOW: Track = {
  beat: END_BEAT, beats: 4, lead: 'kalimba', comp: 'piano', compUp: 0, swing: 0, pad: 'pad',
  under: [['r . . . . . . .', 'r . . . y . . .']],
  phrases: {
    sun: [TRACKS.mustard.phrases.open[0], TRACKS.mustard.phrases.close[0]],
    sea: [['D B E A', '3 . . 4 3 . . 2 | 0 . . . . . . . | 1 . . 3 4 . . 3 | 1 . . . . . . .', 'marimba']],
    hop: [['D E B A', '5 . 8 . 7 5 . . | 6 . . . . . . . | 4 . 7 . 6 4 . . | 3 . . . . . . .', 'box']],
    dark: [['B D E A', '2 . . . 4 . 3 . | 0 . . . . . . . | 1 . . . 3 . 1 . | -2 . . . . . . .', 'piano']],
    rest: [['D B E A', ''], ['D B A D', ''], ['B D E A', '']],
  },
  forms: ['rest1 sun1 rest1 sea1 rest0 hop1 rest1 dark1 rest0', 'rest1 dark1 rest0 hop1 rest1 sea1 rest1 sun1 rest0'],
};

// --- The score ---------------------------------------------------------------------------------

const mod = (a: number, n: number) => ((a % n) + n) % n;
/** The note of degree `d`'s name among the five degrees up from `low`. Five in a row hold every name
 *  once, so notes two chords share stay put and the rest move a step or two. */
const within = (d: number, low: number) => low + mod(d - low, 5);
const BASS = -7, CHORD = -3; // A2 to F#3, and F#3 to E4

const voicing = (chord: string) => CHORDS[chord].map((d) => within(d, CHORD)).sort((a, b) => a - b);

function degreeOf(token: string, chord: string): number | null {
  if (token === '.' || token === '') return null;
  if (token === 'r') return within(CHORDS[chord][0], BASS);
  if (token === 't') return 10;
  if (token === 'T') return 8;
  const i = 'xyz'.indexOf(token);
  return i >= 0 ? voicing(chord)[i] : Number(token);
}

interface Hit { bar: number; step: number; steps: number; deg: number; vel: number }

function read(line: string, chords: readonly string[], lift = 0): Hit[] {
  return line.split('|').flatMap((row, bar) => {
    const tokens = row.trim().split(/\s+/);
    return tokens.flatMap((token, step) => {
      const deg = degreeOf(token, chords[bar]);
      return deg === null ? [] : [{ bar, step, steps: tokens.length, deg: deg + lift, vel: 1 }];
    });
  });
}

/** On a beat that carries weight: halves of the bar. */
const strong = (h: Hit) => h.step % (h.steps / 2) === 0;

/** The same tune told again: an off note left out or leaned into the next, a step filled in while a long
 *  one rings. The first and last notes and the strong beats stay, so it is still the same tune. */
function retell(line: readonly Hit[], amount: number, rnd: () => number): Hit[] {
  const out: Hit[] = [];
  line.forEach((h, i) => {
    const next = line[i + 1];
    if (!next) { out.push(h); return; }
    let deg = h.deg;
    if (i > 0 && !strong(h)) {
      const x = rnd();
      if (x < 0.2 * amount) return;
      if (x < 0.38 * amount) deg = next.deg + (h.deg >= next.deg ? 1 : -1);
    }
    out.push({ ...h, deg });
    const gap = (next.bar - h.bar) * h.steps + next.step - h.step;
    if (gap >= 3 && rnd() < 0.28 * amount) {
      const at = h.step + gap - 1;
      const bar = h.bar + Math.floor(at / h.steps), up = next.deg === deg ? (rnd() < 0.5 ? 1 : -1) : Math.sign(deg - next.deg);
      out.push({ bar, step: at % h.steps, steps: h.steps, deg: next.deg + up, vel: 0.6 });
    }
  });
  return out;
}

/** The pad for a run of chords. Held: each note lasts as long as the chords keep it. Wave: a swell per
 *  chord. The next ones always come in before the last have gone. */
function padding(chords: readonly string[], len: number, voice: 'pad' | 'wave', vel: number): (Note & { bar: number })[] {
  const out: (Note & { bar: number })[] = [];
  const add = (bar: number, n: number, deg: number) =>
    out.push({ bar, at: 0, voice, part: 'pad', deg, vel, dur: n * len + (voice === 'wave' ? 0.35 * n * len : 1.6) });
  const has = (bar: number, deg: number) => bar >= 0 && bar < chords.length && voicing(chords[bar]).includes(deg);
  if (voice === 'wave') {
    for (let b = 0, n = 1; b < chords.length; b += n, n = 1) {
      while (chords[b + n] === chords[b]) n++;
      for (const d of voicing(chords[b])) add(b, n, d);
    }
  } else {
    for (let deg = CHORD; deg < CHORD + 5; deg++) {
      for (let b = 0; b < chords.length; b++) {
        if (!has(b, deg) || has(b - 1, deg)) continue;
        let n = 1;
        while (has(b + n, deg)) n++;
        add(b, n, deg);
      }
    }
  }
  return out;
}

const RING: Record<Tuned, number> = { kalimba: 1.2, marimba: 1, box: 1.5, piano: 3.4, tick: 0.2, cricket: 0.4 };

/** Endless music from a track. */
export function createScore(track: Track, rnd: () => number = Math.random): Score {
  const len = track.beat * track.beats;
  const last = new Map<string, unknown>();      // what was picked from each list, so it isn't picked twice running
  const told = new Map<Phrase, number>();
  let form: string[] = [], bar = 0, size = 0, first = true, spoke = false;
  let notes: (Note & { bar: number })[] = [];
  let full = 0;

  const pick = <T>(key: string, from: readonly T[]): T => {
    const left = from.length > 1 ? from.filter((x) => x !== last.get(key)) : from;
    const x = left[(rnd() * left.length) | 0];
    last.set(key, x);
    return x;
  };
  const place = (h: Hit, voice: Tuned, part: Part, vel: number): Note & { bar: number } => {
    const step = len / h.steps;
    // Nobody plays like a clock: a few ms late at most, off steps later still where the track swings.
    const late = (h.step % 2 ? track.swing * step : 0) + rnd() * 0.012;
    return { bar: h.bar, at: h.step * step + late, voice, part, deg: h.deg, vel: vel * h.vel * (0.9 + rnd() * 0.2), dur: RING[voice] };
  };

  function nextPhrase(where: Where) {
    if (!form.length) {
      // The first time, the first form: it opens the way the track is meant to be met.
      form = (first ? track.forms[0] : pick('form', track.forms)).split(' ');
      if (first) last.set('form', track.forms[0]);
      first = false;
    }
    const [, kind, digit] = /^([a-z]+)(\d)$/.exec(form.shift()!)!;
    const phrase = pick(kind, track.phrases[kind]);
    const chords = phrase[0].split(' ');
    full = Math.max(0, Number(digit) - (where === 'menu' ? 1 : 0));
    size = chords.length;
    bar = 0;
    notes = padding(chords, len, track.pad, full === 0 ? 1 : 0.85);

    if (full > 0) {
      // One pattern for the phrase, thinner in its last bar to leave a breath.
      const level = Math.min(full, track.under.length) - 1;
      const row = pick(`under${level}`, track.under[level]), breath = pick('breath', track.under[0]);
      chords.forEach((c, b) => {
        for (const h of read(b === size - 1 ? breath : row, [c], track.compUp)) {
          notes.push(place({ ...h, bar: b }, track.comp, 'comp', h.step === 0 ? 0.62 : 0.45));
        }
      });
    }

    // On the menu the tune takes every other turn off.
    const sings = phrase[1] !== '' && !(where === 'menu' && spoke);
    spoke = sings;
    const voice = phrase[2] ?? track.lead;
    if (sings) {
      const times = told.get(phrase) ?? 0;
      told.set(phrase, times + 1);
      const line = read(phrase[1], chords);
      const tune = times === 0 ? line : retell(line, 0.4 + rnd() * 0.6, rnd);
      for (const h of tune) {
        const arc = 0.8 + 0.2 * Math.sin((Math.PI * (h.bar + h.step / h.steps)) / size); // leans into the middle
        notes.push(place(h, voice, 'lead', arc));
        // At its fullest, a second voice under the weighty notes: the chord tone next below.
        if (full >= 3 && strong(h)) {
          const under = [2, 3, 4].map((d) => h.deg - d).find((d) => CHORDS[chords[h.bar]].includes(mod(d, 5)));
          if (under !== undefined) notes.push(place({ ...h, deg: under }, voice, 'comp', 0.4));
        }
      }
    } else if (rnd() < 0.6) {
      // A rest isn't quite empty: one far-off note, high in the chord.
      const b = size - 1 - ((rnd() * 2) | 0), chord = CHORDS[chords[b]];
      const deg = within(chord[(rnd() * 3) | 0], track.lead === 'box' ? 8 : track.lead === 'marimba' ? 1 : 4);
      notes.push(place({ bar: b, step: 2 + 2 * ((rnd() * 2) | 0), steps: track.beats === 2 ? 6 : 8, deg, vel: 1 }, voice, 'lead', 0.45));
    }
  }

  return {
    bar(where) {
      if (bar >= size) nextPhrase(where);
      const b = bar++;
      const now: Note[] = notes.filter((n) => n.bar === b).map(({ bar: _, ...n }) => n);
      if (track.air && !(where === 'menu' && rnd() < 0.5)) for (const n of track.air(b, full, rnd)) now.push({ ...n, part: 'air' });
      return { len, notes: now.sort((a, c) => a.at - c.at) };
    },
    cue() { bar = size; },
  };
}

/** The ending: 22 bars, 69 seconds, then the afterglow for good. */
export function createEnding(rnd: () => number = Math.random): Score {
  const len = 4 * END_BEAT;
  const after = createScore(AFTERGLOW, rnd);
  const chords = END_CHORDS.flatMap((c) => c.split(' '));
  const notes: (Note & { bar: number })[] = [];
  let from = 0;
  for (const c of END_CHORDS) {
    const row = c.split(' ');
    for (const n of padding(row, len, 'pad', 1)) notes.push({ ...n, bar: n.bar + from });
    from += row.length;
  }
  for (const [start, voice, part, vel, line] of END_PARTS) {
    for (const h of read(line, chords.slice(start))) {
      notes.push({ bar: start + h.bar, at: (h.step * len) / h.steps + rnd() * 0.012, voice, part, deg: h.deg, vel: vel * (0.92 + rnd() * 0.16), dur: RING[voice] });
    }
  }
  let bar = 0;
  return {
    bar(where) {
      const b = bar++;
      if (b >= chords.length) return after.bar(where);
      return { len, notes: notes.filter((n) => n.bar === b).map(({ bar: _, ...n }) => n).sort((a, c) => a.at - c.at) };
    },
    cue() { if (bar >= chords.length) after.cue(); },
  };
}

// --- The instruments ---------------------------------------------------------------------------
// Each struck instrument is one note, drawn once into a buffer the first time it is needed; playing it is
// then a buffer, a filter and a gain. The softer the note, the duller, as with the real thing.

interface Body {
  base: number;                                   // Hz it is drawn at
  sec: number;
  attack: number;                                 // s
  /** Partials: ratio to the note, level, and how fast each dies (per second). */
  partials: readonly (readonly [ratio: number, gain: number, decay: number])[];
  felt?: number;                                  // a soft thump of the hammer
  pulses?: readonly number[];                     // s, when it is struck again
  gain: number;
  bright: number;                                 // Hz, the filter at full velocity
  release: number;                                // s, once let go
}

const BODIES: Record<Tuned, Body> = {
  kalimba: {
    base: 330, sec: 2, attack: 0.004, gain: 0.085, bright: 2600, release: 0.12,
    partials: [[1, 1, 3], [2, 0.07, 6], [5.4, 0.06, 30]],
  },
  marimba: {
    base: 220, sec: 1.8, attack: 0.005, gain: 0.1, bright: 1900, release: 0.12,
    partials: [[1, 1, 3.6], [4, 0.2, 13], [9.2, 0.03, 45]],
  },
  box: {
    base: 740, sec: 2, attack: 0.002, gain: 0.04, bright: 4200, release: 0.2,
    partials: [[1, 1, 2.6], [2, 0.12, 5], [3, 0.07, 7], [5.4, 0.05, 22]],
  },
  piano: {
    base: 220, sec: 4.2, attack: 0.012, gain: 0.08, bright: 1500, release: 0.3, felt: 0.05,
    partials: [[1, 0.6, 1], [1.0016, 0.35, 1.3], [1, 0.4, 5], [2.001, 0.3, 2], [3.004, 0.12, 3], [4.01, 0.05, 4.5]],
  },
  tick: { base: 880, sec: 0.18, attack: 0.001, gain: 0.026, bright: 3000, release: 0.03, partials: [[1, 1, 55], [2.7, 0.35, 90]] },
  // Three wing beats to a chirp.
  cricket: { base: 3951, sec: 0.2, attack: 0.006, gain: 0.004, bright: 9000, release: 0.05, partials: [[1, 1, 70]], pulses: [0.035, 0.07] },
};

function draw(ctx: AudioContext, b: Body): AudioBuffer {
  const sr = ctx.sampleRate, n = (sr * b.sec) | 0;
  const buf = ctx.createBuffer(1, n, sr), out = buf.getChannelData(0);
  for (const [ratio, gain, decay] of b.partials) {
    // A dying sine as a two-term recurrence: no sin() per sample, so drawing one takes a few ms.
    const w = (2 * Math.PI * b.base * ratio) / sr, r = Math.exp(-decay / sr);
    const c = 2 * r * Math.cos(w), rr = r * r;
    let y0 = 0, y1 = gain * r * Math.sin(w);
    for (let i = 1; i < n; i++) { out[i] += y1; const y = c * y1 - rr * y0; y0 = y1; y1 = y; }
  }
  if (b.felt) {
    let lp = 0;
    for (let i = 0; i < Math.min(n, sr * 0.12); i++) {
      lp += 0.06 * (Math.random() * 2 - 1 - lp);
      out[i] += lp * 4 * b.felt * Math.exp((-45 * i) / sr);
    }
  }
  for (let i = 0; i < n; i++) out[i] *= Math.min(1, i / sr / b.attack) * Math.min(1, (n - i) / (0.1 * n));
  if (b.pulses) {
    const one = out.slice();
    for (const p of b.pulses) for (let i = (p * sr) | 0, j = 0; i < n; i++, j++) out[i] += one[j];
  }
  return buf;
}

// --- The player --------------------------------------------------------------------------------

type Piece = TrackName | 'ending';

const AHEAD = 1.2;             // s of music kept scheduled
const FADE = 0.5;              // time constant: over in about 2 s
const MOST = 14;               // voices sounding at once; the last two places are kept for the tune
const MENU = 0.6;
const PAN: Record<Part, number> = { lead: 0.1, comp: -0.2, air: 0.45, pad: 0 };
/** What each piece needs to sit as loud as the others, and as the pad it replaced. */
const TRIM: Record<Piece, number> = { mustard: 1.15, coral: 1.15, mint: 1.25, night: 1.15, ending: 1.1 };

interface Deck {
  piece: Piece;
  score: Score;
  out: GainNode;
  seats: Record<Part, AudioNode>;
  where: Where;
  barAt: number;               // when the newest bar starts
  len: number;
  next: number;                // when the one after it starts
  queue: Note[];               // `at` in context time
  ends: number;                // silent from here
}

export interface Music {
  setTrack(name: TrackName, where: Where): void;
  ending(on: boolean): void;
  /** Call a few times a second while music may sound. Whatever was asked for takes effect here, so with
   *  the music off nothing is built. */
  tick(): void;
}

/** Plays into `out`. `noise` is any buffer of white noise, for the surf. */
export function createMusic(ctx: AudioContext, out: AudioNode, noise: AudioBuffer): Music {
  const bodies: Partial<Record<Tuned, AudioBuffer>> = {};
  // Kept between visits, so coming back to a track carries on with it instead of starting over.
  const scores: Partial<Record<TrackName, Score>> = {};
  let busy: [from: number, to: number][] = [];
  let decks: Deck[] = [];
  let lead: Deck | null = null;
  let want: TrackName = 'mustard', where: Where = 'play', ending = false;

  const levelOf = (d: Deck) => TRIM[d.piece] * (d.where === 'menu' ? MENU : 1);
  const move = (d: Deck, to: number, at: number, smooth: number) => {
    d.out.gain.cancelScheduledValues(at);
    d.out.gain.setTargetAtTime(to, at, smooth);
  };

  function open(piece: Piece, at: number, now: number): Deck {
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(out);
    const seat = (pan: number): AudioNode => {
      if (!pan || !ctx.createStereoPanner) return g;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(g);
      return p;
    };
    const score = piece === 'ending' ? createEnding() : (scores[piece] ??= createScore(TRACKS[piece]));
    score.cue();
    const d: Deck = {
      piece, score, out: g, where: piece === 'ending' ? 'play' : where, barAt: at, len: 1, next: at, queue: [], ends: Infinity,
      seats: { lead: seat(PAN.lead), comp: seat(PAN.comp), air: seat(PAN.air), pad: g },
    };
    move(d, levelOf(d), Math.max(at, now), FADE * 0.8);
    return d;
  }

  function change(piece: Piece, now: number) {
    // Cross over on the old track's next half bar. The ending has pictures to keep up with: its next beat.
    let at = now + 0.15;
    if (lead && lead.next > now) {
      const step = lead.len / (piece === 'ending' ? 4 : 2);
      at = lead.barAt + Math.ceil((at - lead.barAt) / step) * step;
    }
    for (const d of decks) {
      const gone = d.ends < Infinity;          // already on its way out: hurry it along
      if (gone && d.piece === piece && piece !== 'ending') continue; // unless it is the one wanted back
      move(d, 0, gone ? now : at, gone ? 0.15 : FADE);
      d.ends = gone ? Math.min(d.ends, now + 1) : at + 6 * FADE;
    }
    const back = piece === 'ending' ? undefined : decks.find((d) => d.piece === piece);
    if (back) {
      back.ends = Infinity;
      back.where = where;
      move(back, levelOf(back), now, FADE);
      lead = back;
    } else {
      lead = open(piece, at, now);
      decks.push(lead);
    }
  }

  function feed(d: Deck, now: number) {
    if (d.next < now) {
      // The music was off, or the page was busy: pick up with a fresh phrase.
      d.score.cue();
      d.queue = [];
      d.next = now + 0.15;
    }
    while (d.next < now + AHEAD) {
      const bar = d.score.bar(d.where);
      for (const n of bar.notes) d.queue.push({ ...n, at: n.at + d.next });
      d.barAt = d.next;
      d.len = bar.len;
      d.next += bar.len;
    }
    d.queue.sort((a, b) => a.at - b.at);
    while (d.queue.length && d.queue[0].at < now + AHEAD) {
      const n = d.queue.shift()!;
      if (n.at > now + 0.01 && n.at < d.ends) sound(d, n); // a late note would start with a click: let it go
    }
  }

  function sound(d: Deck, n: Note) {
    let on = 0;
    for (const [a, b] of busy) if (a <= n.at && n.at < b) on++;
    if (on >= (n.part === 'lead' ? MOST : MOST - 2)) return;
    const to = n.voice === 'pad' || n.voice === 'wave' ? padNote(d, n) : n.voice === 'surf' ? surf(d, n) : strike(d, n, n.voice);
    busy.push([n.at, to]);
  }

  function strike(d: Deck, n: Note, voice: Tuned): number {
    const b = BODIES[voice];
    const src = ctx.createBufferSource();
    src.buffer = bodies[voice] ??= draw(ctx, b);
    const rate = hz(pitch(n.deg, 1)) / b.base;
    src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 0.5;
    f.frequency.value = b.bright * (0.45 + 0.55 * n.vel);
    const g = ctx.createGain();
    const end = n.at + Math.min(n.dur, b.sec / rate);
    g.gain.value = b.gain * n.vel;             // the attack is in the buffer, which starts from nothing
    g.gain.setTargetAtTime(0, end, b.release);
    src.connect(f).connect(g).connect(d.seats[n.part]);
    src.start(n.at);
    src.stop(end + 6 * b.release);
    src.onended = () => g.disconnect();
    return end + 2 * b.release;
  }

  function padNote(d: Deck, n: Note): number {
    const t = n.at, end = t + n.dur;
    const wave = n.voice === 'wave';
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 0.4;
    f.frequency.setValueAtTime(500, t);
    f.frequency.linearRampToValueAtTime(wave ? 1300 : 900, t + n.dur * 0.45);
    f.frequency.linearRampToValueAtTime(500, end);
    const g = ctx.createGain(), peak = (wave ? 0.029 : 0.019) * n.vel;
    g.gain.setValueAtTime(0, t);
    if (wave) g.gain.linearRampToValueAtTime(peak, t + n.dur * 0.45);
    else {
      g.gain.linearRampToValueAtTime(peak, t + 1.6);
      g.gain.setValueAtTime(peak, end - 1.6);
    }
    g.gain.linearRampToValueAtTime(0, end);
    f.connect(g).connect(d.seats.pad);
    const oscs = ([['triangle', 5], ['sine', -5]] as const).map(([type, cents]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz(pitch(n.deg, 1));
      o.detune.value = cents;
      o.connect(f);
      o.start(t);
      o.stop(end + 0.05);
      return o;
    });
    oscs[0].onended = () => g.disconnect();
    return end;
  }

  /** A wave running up the sand and back, a long way off. */
  function surf(d: Deck, n: Note): number {
    const t = n.at, end = t + n.dur, top = t + n.dur * 0.4;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 0.3;
    f.frequency.setValueAtTime(250, t);
    f.frequency.linearRampToValueAtTime(900, top);
    f.frequency.linearRampToValueAtTime(300, end);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.016 * n.vel, top);
    g.gain.linearRampToValueAtTime(0, end);
    src.connect(f).connect(g).connect(d.seats.air);
    src.start(t, Math.random());
    src.stop(end + 0.05);
    src.onended = () => g.disconnect();
    return end;
  }

  return {
    setTrack(name, at) { want = name; where = at; },
    ending(on) { ending = on; },
    tick() {
      const now = ctx.currentTime;
      const piece: Piece = ending ? 'ending' : want;
      if (lead?.piece !== piece) change(piece, now);
      if (lead && !ending && lead.where !== where) {
        // The same music moving closer or further away: the notes thin out from the next phrase.
        lead.where = where;
        move(lead, levelOf(lead), now, FADE);
      }
      busy = busy.filter(([, to]) => to > now);
      decks = decks.filter((d) => {
        if (now < d.ends) { feed(d, now); return true; }
        d.out.disconnect();
        return false;
      });
    },
  };
}
