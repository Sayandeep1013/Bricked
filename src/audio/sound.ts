// Synthesised sound (from Seamline; Bricked cues per GAME_PLAN §10): pentatonic chimes, clay and wood
// contact sounds, stone slides, glass, and a generative ambient pad. Pitched to the chapter key;
// nothing is sampled. Every public method is safe before unlock() has built the AudioContext: the
// settings are remembered and the rest do nothing.
//
// Mix: effects, melody and music each have a bus into the master. Reverb sends are taken after the bus
// faders, so a bus at zero is truly silent.

import { answerAt, degreeAt, hz, phraseFor, pitch, resolveAt } from './melody';

/** ±3% jitter so repeated sounds never machine-gun. */
const vary = (amt = 0.03) => 1 + (Math.random() * 2 - 1) * amt;

const MAX_SFX = 48; // cap on live one-shot sources, so a burst (shatter + landing) can't pile up
const NOISE_SEC = 2;
const MASTER_GAIN = 0.7;
const MALLET_HZ = 440; // pitch the mallet buffer is drawn at; notes are played back faster or slower

/** Slider (0..100) to gain. Squared, because loudness is heard roughly that way; `ref` is the default
 *  setting, where the gain is 1 and the mix is the one the cues were tuned at. */
const fader = (v: number, ref: number) => (Math.min(100, Math.max(0, v || 0)) / ref) ** 2;

interface NoiseOpts {
  at?: number;               // delay from now, s
  dur: number;               // s, < NOISE_SEC
  type?: BiquadFilterType;   // default bandpass
  f: number;                 // filter frequency
  f1?: number;               // glide target over dur
  q?: number;
  gain: number;
  attack?: number;
  /** perc: fast attack, exponential decay. swell: linear rise over `attack`, linear fall to dur. */
  shape?: 'perc' | 'swell';
  brown?: boolean;           // darker, rumbling noise
  grit?: number;             // Hz of amplitude roughness, for scrapes and grinds
  verb?: number;             // reverb send
}

interface ToneOpts {
  at?: number;
  dur: number;
  f: number;
  f1?: number;               // pitch glide target
  glide?: number;            // glide time, default dur
  type?: OscillatorType;
  gain: number;
  attack?: number;
  verb?: number;
}

export type TimbreName = 'clay' | 'stone' | 'glass' | 'soft' | 'metal' | 'crisp';

/** One part of a contact sound. `tuned` rings sit on the key and skip the pitch jitter, so a glass or
 *  gold brick never rubs against the melody. */
type Layer = ({ k: 'tone'; tuned?: boolean } & ToneOpts) | ({ k: 'noise' } & NoiseOpts);

// What the brick sounds like, by skin. Lying is the heavy, low landing; standing the hollow, upright
// one; cube a lighter knock. All are about as loud as clay.
const TIMBRES: Record<TimbreName, { lying: readonly Layer[]; standing: readonly Layer[]; cube: readonly Layer[] }> = {
  clay: {
    lying: [
      { k: 'tone', dur: 0.22, f: 110, f1: 62, glide: 0.12, gain: 0.3, verb: 0.06 },
      { k: 'noise', type: 'lowpass', dur: 0.12, f: 650, f1: 250, q: 0.7, gain: 0.42 },
      { k: 'noise', dur: 0.04, f: 1100, q: 0.8, gain: 0.06 },             // clay grit
    ],
    standing: [
      { k: 'tone', dur: 0.13, f: 340, f1: 300, gain: 0.15, verb: 0.12 },
      { k: 'tone', dur: 0.05, f: 938, gain: 0.035 },                      // woodblock partial
      { k: 'noise', dur: 0.1, f: 340, q: 7, gain: 0.32, verb: 0.12 },     // the hollow body
      { k: 'noise', dur: 0.02, f: 1800, q: 1, gain: 0.06 },               // contact
    ],
    cube: [
      { k: 'tone', dur: 0.07, f: 300, f1: 230, gain: 0.12 },
      { k: 'noise', dur: 0.04, f: 1000, q: 2, gain: 0.14 },
    ],
  },
  // A clean, dense knock: domino, marble.
  stone: {
    lying: [
      { k: 'tone', dur: 0.16, f: 150, f1: 105, glide: 0.1, gain: 0.25, verb: 0.08 },
      { k: 'noise', type: 'lowpass', dur: 0.09, f: 520, q: 0.7, gain: 0.3 },
      { k: 'noise', dur: 0.045, f: 900, q: 2.5, gain: 0.2 },
    ],
    standing: [
      { k: 'tone', dur: 0.1, f: 460, f1: 430, gain: 0.14, verb: 0.14 },
      { k: 'tone', dur: 0.05, f: 1100, gain: 0.028 },
      { k: 'noise', dur: 0.06, f: 620, q: 6, gain: 0.26 },
      { k: 'noise', dur: 0.015, f: 2200, q: 1, gain: 0.05 },
    ],
    cube: [
      { k: 'tone', dur: 0.06, f: 430, f1: 380, gain: 0.11 },
      { k: 'noise', dur: 0.03, f: 1500, q: 2.5, gain: 0.12 },
    ],
  },
  // A clear tap with a small ring: glass, ice.
  glass: {
    lying: [
      { k: 'tone', dur: 0.14, f: 170, f1: 130, gain: 0.2 },
      { k: 'noise', type: 'lowpass', dur: 0.07, f: 600, q: 0.7, gain: 0.22 },
      { k: 'tone', tuned: true, dur: 0.24, f: hz(pitch(0, 3)), gain: 0.028, verb: 0.25 },
      { k: 'noise', dur: 0.02, f: 2400, q: 2, gain: 0.07 },
    ],
    standing: [
      { k: 'tone', dur: 0.08, f: 520, f1: 500, gain: 0.11 },
      { k: 'tone', tuned: true, dur: 0.28, f: hz(pitch(2, 3)), gain: 0.032, verb: 0.3 },
      { k: 'noise', dur: 0.02, f: 2800, q: 3, gain: 0.08 },
    ],
    cube: [
      { k: 'tone', dur: 0.05, f: 420, f1: 380, gain: 0.09 },
      { k: 'tone', tuned: true, dur: 0.15, f: hz(pitch(3, 3)), gain: 0.02, verb: 0.2 },
      { k: 'noise', dur: 0.015, f: 2600, q: 3, gain: 0.06 },
    ],
  },
  // A damp little flump: tofu, sushi.
  soft: {
    lying: [
      { k: 'tone', dur: 0.2, f: 100, f1: 60, glide: 0.14, gain: 0.28, attack: 0.008 },
      { k: 'noise', type: 'lowpass', dur: 0.15, f: 340, f1: 150, q: 0.7, gain: 0.38, attack: 0.008 },
      { k: 'noise', dur: 0.1, f: 520, f1: 260, q: 1.5, gain: 0.06, attack: 0.03, shape: 'swell' },
    ],
    standing: [
      { k: 'tone', dur: 0.13, f: 190, f1: 140, gain: 0.19, attack: 0.006 },
      { k: 'noise', type: 'lowpass', dur: 0.1, f: 440, f1: 220, q: 0.7, gain: 0.3, attack: 0.006 },
    ],
    cube: [
      { k: 'tone', dur: 0.09, f: 210, f1: 150, gain: 0.14, attack: 0.005 },
      { k: 'noise', type: 'lowpass', dur: 0.06, f: 520, q: 0.7, gain: 0.18, attack: 0.005 },
    ],
  },
  // Heavy, with a warm clink on top: gold.
  metal: {
    lying: [
      { k: 'tone', dur: 0.2, f: 120, f1: 78, glide: 0.12, gain: 0.27, verb: 0.06 },
      { k: 'noise', type: 'lowpass', dur: 0.07, f: 700, q: 0.7, gain: 0.26 },
      { k: 'tone', tuned: true, dur: 0.4, f: hz(pitch(0, 2)), gain: 0.034, verb: 0.2 },
      { k: 'tone', tuned: true, dur: 0.22, f: hz(pitch(2, 3)), gain: 0.012, verb: 0.2 },
    ],
    standing: [
      { k: 'tone', dur: 0.09, f: 300, f1: 270, gain: 0.13 },
      { k: 'tone', tuned: true, dur: 0.42, f: hz(pitch(3, 2)), gain: 0.038, verb: 0.22 },
      { k: 'tone', dur: 0.12, f: 2430, gain: 0.008 },                     // the inharmonic "metal" partial
      { k: 'noise', dur: 0.025, f: 1700, q: 3, gain: 0.1 },
    ],
    cube: [
      { k: 'tone', dur: 0.06, f: 330, f1: 280, gain: 0.1 },
      { k: 'tone', tuned: true, dur: 0.24, f: hz(pitch(0, 3)), gain: 0.022, verb: 0.15 },
      { k: 'noise', dur: 0.02, f: 1800, q: 2.5, gain: 0.08 },
    ],
  },
  // A light crust with a couple of crumbs after it: toast.
  crisp: {
    lying: [
      { k: 'tone', dur: 0.1, f: 140, f1: 90, gain: 0.18 },
      { k: 'noise', type: 'lowpass', dur: 0.08, f: 900, f1: 400, q: 0.7, gain: 0.3 },
      { k: 'noise', dur: 0.07, f: 2600, q: 0.9, gain: 0.07, grit: 70 },
      { k: 'noise', at: 0.05, dur: 0.025, f: 3000, q: 1.2, gain: 0.04 },
    ],
    standing: [
      { k: 'tone', dur: 0.07, f: 380, f1: 330, gain: 0.11 },
      { k: 'noise', dur: 0.05, f: 1300, q: 2.5, gain: 0.24 },
      { k: 'noise', dur: 0.045, f: 2800, q: 1, gain: 0.06, grit: 80 },
      { k: 'noise', at: 0.04, dur: 0.02, f: 2600, q: 1.2, gain: 0.035 },
    ],
    cube: [
      { k: 'tone', dur: 0.05, f: 340, f1: 280, gain: 0.09 },
      { k: 'noise', dur: 0.035, f: 1500, q: 1.8, gain: 0.13 },
      { k: 'noise', at: 0.018, dur: 0.025, f: 2900, q: 1.2, gain: 0.045 },
    ],
  },
};

class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private verb!: ConvolverNode;
  private sfxBus!: GainNode;
  private sfxSend!: GainNode;     // the effects' reverb send; follows the same fader as sfxBus
  private melodyBus!: GainNode;
  private padBus!: GainNode;
  private padDuck!: GainNode;     // in front of padBus, so ducking and the volume slider don't fight
  private mallet!: AudioBuffer;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private padTimer = 0;
  private nextChordAt = 0;
  private chord = [0, 2, 4];
  private voices = 0;
  private sfx = 0;
  private lastTick = 0;
  private lastSlide = -1;
  private lastCrumble = -1;
  private lastScrub = -1;
  private level = { master: 1, music: 1, effects: 1 };
  private timbre: TimbreName = 'clay';
  private phrase = phraseFor('');
  private ringing: { src: AudioBufferSourceNode; g: GainNode } | null = null;
  private rollGain: GainNode | null = null;
  muted = false;
  music = true;

  /** Must be called from a user gesture. Safe to call repeatedly. */
  unlock() {
    if (!this.ctx) this.build();
    if (this.ctx) void this.ctx.resume().catch(() => {});
  }

  private build() {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    let ctx: AudioContext;
    try { ctx = new AC(); } catch { return; }
    this.ctx = ctx;
    this.master = ctx.createGain();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 40;
    // Tame the top end: everything should feel warm, never glassy-harsh (even the glass).
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 7000;
    shelf.gain.value = -6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    // Brick-wall-ish limiter last, so stacked events (a crack + fall + landing) never clip.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -3;
    limit.knee.value = 0;
    limit.ratio.value = 20;
    limit.attack.value = 0.002;
    limit.release.value = 0.12;
    this.master.connect(hp).connect(shelf).connect(comp).connect(limit).connect(ctx.destination);

    this.verb = ctx.createConvolver();
    this.verb.buffer = this.impulse(3.5, 3);
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.verb.connect(wet).connect(this.master);
    this.sfxBus = ctx.createGain();
    this.sfxBus.connect(this.master);
    this.sfxSend = ctx.createGain();
    this.sfxSend.connect(this.verb);
    this.melodyBus = ctx.createGain();
    this.melodyBus.connect(this.master);
    const air = ctx.createGain();
    air.gain.value = 0.7;
    this.melodyBus.connect(air).connect(this.verb);
    this.padBus = ctx.createGain();
    this.padBus.connect(this.master);
    this.padBus.connect(this.verb);
    this.padDuck = ctx.createGain();
    this.padDuck.connect(this.padBus);
    for (const [p, v] of this.faders()) p.value = v;
    this.mallet = this.drawMallet();

    // Shared noise, built once; one-shots play random slices of it.
    const n = (ctx.sampleRate * NOISE_SEC) | 0;
    this.white = ctx.createBuffer(1, n, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, n, ctx.sampleRate);
    const w = this.white.getChannelData(0), b = this.brown.getChannelData(0);
    let lp = 0, peak = 0;
    for (let i = 0; i < n; i++) {
      w[i] = Math.random() * 2 - 1;
      lp += 0.04 * (w[i] - lp);
      b[i] = lp;
      peak = Math.max(peak, Math.abs(lp));
    }
    const k = peak > 0 ? 0.9 / peak : 1;
    for (let i = 0; i < n; i++) b[i] *= k;

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void ctx.suspend().catch(() => {});
      else void ctx.resume().catch(() => {});
    });
  }

  private impulse(sec: number, decay: number) {
    const ctx = this.ctx!;
    const n = (ctx.sampleRate * sec) | 0;
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        lp += 0.2 * (Math.random() * 2 - 1 - lp);
        d[i] = lp * Math.pow(1 - i / n, decay);
      }
    }
    return b;
  }

  /** One soft mallet note (a kalimba-like tine), drawn once: a melody note is then a single buffer source. */
  private drawMallet() {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate, n = (sr * 1.6) | 0;
    const b = ctx.createBuffer(1, n, sr);
    const d = b.getChannelData(0);
    const w = 2 * Math.PI * MALLET_HZ;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const body = Math.sin(w * t) * Math.exp(-3.6 * t) + 0.08 * Math.sin(2 * w * t) * Math.exp(-7 * t);
      // Two octaves up and dying fast: the tap of the mallet, still in tune.
      const tap = 0.16 * Math.sin(4 * w * t) * Math.exp(-24 * t);
      d[i] = (body + tap) * Math.min(1, t / 0.005) * Math.min(1, (n - i) / (0.05 * sr));
    }
    return b;
  }

  /** Every volume fader with the level it should be at now. */
  private faders(): [AudioParam, number][] {
    const { master, music, effects } = this.level;
    return [
      [this.master.gain, this.suspended ? 0 : MASTER_GAIN * master],
      [this.padBus.gain, this.music ? music : 0],
      [this.sfxBus.gain, effects],
      [this.sfxSend.gain, effects],
      [this.melodyBus.gain, effects],
    ];
  }

  private moveFaders(smooth: number) {
    if (!this.ctx) return;
    for (const [p, v] of this.faders()) p.setTargetAtTime(v, this.ctx.currentTime, smooth);
  }

  /** Slider values, 0..100. Melody notes follow the effects. */
  setVolumes(master: number, music: number, effects: number) {
    this.level = { master: fader(master, 80), music: fader(music, 60), effects: fader(effects, 80) };
    this.moveFaders(0.06);
  }

  setMusic(on: boolean) {
    this.music = on;
    if (this.ctx) this.padBus.gain.setTargetAtTime(on ? this.level.music : 0, this.ctx.currentTime, 0.6);
  }

  /** Sound effects off. Music is its own setting, so this only gates the one-shots (see live()). */
  setMuted(m: boolean) {
    this.muted = m;
  }

  private suspended = false;
  /** Silence everything (the app is paused or backgrounded), music included. */
  suspend(on: boolean) {
    this.suspended = on;
    this.moveFaders(0.15);
  }

  // --- Building blocks -------------------------------------------------------------------------

  /** The context, if an effect would be heard now (built, not muted, not turned down to 0); else null. */
  private live(): AudioContext | null {
    const c = this.ctx;
    return c && !this.muted && this.level.master * this.level.effects > 0 && c.state !== 'closed' ? c : null;
  }

  private take(): boolean {
    if (this.sfx >= MAX_SFX) return false;
    this.sfx++;
    return true;
  }

  private envelope(p: AudioParam, t: number, peak: number, attack: number, dur: number, shape: 'perc' | 'swell') {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + attack);
    if (shape === 'perc') p.exponentialRampToValueAtTime(0.0001, t + dur);
    else p.linearRampToValueAtTime(0, t + dur);
  }

  private out(g: GainNode, verb: number) {
    g.connect(this.sfxBus);
    if (verb > 0) {
      const s = this.ctx!.createGain();
      s.gain.value = verb;
      g.connect(s).connect(this.sfxSend);
    }
  }

  /** Filtered slice of the shared noise with an envelope. */
  private noise(o: NoiseOpts) {
    const ctx = this.live();
    if (!ctx || !this.take()) return;
    const t = ctx.currentTime + (o.at ?? 0);
    const buf = o.brown ? this.brown : this.white;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = vary(0.04);
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    const g = ctx.createGain();
    this.envelope(g.gain, t, o.gain, o.attack ?? 0.002, o.dur, o.shape ?? 'perc');
    let tail: AudioNode = g;
    let lfo: OscillatorNode | null = null;
    if (o.grit) {
      // Amplitude roughness: base 0.6, a square LFO swings it ±0.4 (smoothed by the filter).
      const am = ctx.createGain();
      am.gain.value = 0.6;
      lfo = ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = o.grit * vary(0.15);
      const depth = ctx.createGain();
      depth.gain.value = 0.4;
      lfo.connect(depth).connect(am.gain);
      g.connect(am);
      tail = am;
    }
    src.connect(f).connect(g);
    const end = ctx.createGain();
    tail.connect(end);
    this.out(end, o.verb ?? 0);
    const off = Math.max(0, Math.random() * (buf.duration - o.dur - 0.1));
    src.start(t, off, o.dur + 0.05);
    if (lfo) { lfo.start(t); lfo.stop(t + o.dur + 0.05); }
    src.onended = () => { end.disconnect(); this.sfx--; };
  }

  /** A single oscillator voice with an optional pitch glide. */
  private tone(o: ToneOpts) {
    const ctx = this.live();
    if (!ctx || !this.take()) return;
    const t = ctx.currentTime + (o.at ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + (o.glide ?? o.dur));
    const g = ctx.createGain();
    this.envelope(g.gain, t, o.gain, o.attack ?? 0.003, o.dur, 'perc');
    osc.connect(g);
    this.out(g, o.verb ?? 0);
    osc.start(t);
    osc.stop(t + o.dur + 0.02);
    osc.onended = () => { g.disconnect(); this.sfx--; };
  }

  /** Soft FM bell. Voice-limited so clusters never get harsh. */
  chime(deg: number, vel = 1, oct = 1, delay = 0) { this.bell(deg, vel, oct, delay, false); }

  private bell(deg: number, vel: number, oct: number, delay: number, force: boolean, pad = false) {
    const ctx = pad ? this.ctx : this.live();
    if (!ctx || (!force && this.voices > 6) || this.voices > 12) return;
    this.voices++;
    const t = ctx.currentTime + delay;
    const f0 = hz(pitch(deg, oct)) * (1 + (Math.random() - 0.5) * 0.004);
    const o = ctx.createOscillator(), mod = ctx.createOscillator();
    const mg = ctx.createGain(), g = ctx.createGain();
    o.frequency.value = f0;
    mod.frequency.value = f0 * 2;
    mg.gain.setValueAtTime(f0 * 0.6 * vel, t);
    mg.gain.setTargetAtTime(0, t, 0.12);
    mod.connect(mg).connect(o.frequency);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.16 * vel, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    o.connect(g);
    if (pad) g.connect(this.padDuck); // part of the music, so it follows the music slider
    else { g.connect(this.sfxBus); g.connect(this.sfxSend); }
    o.start(t); mod.start(t);
    o.stop(t + 1.9); mod.stop(t + 1.9);
    o.onended = () => { g.disconnect(); this.voices--; };
  }

  /** Low filtered-noise "thock" for contact. */
  thock(vel = 1, freq = 220) {
    this.noise({ dur: 0.08, f: freq * vary(0.05), q: 1.2, gain: 0.5 * vel * vary() });
  }

  /** Detent tick while sliding: the stop index walks up the scale. Rate-limited. */
  tick(stopIndex: number) {
    if (!this.ctx || this.ctx.currentTime - this.lastTick < 0.05) return;
    this.lastTick = this.ctx.currentTime;
    this.chime(stopIndex, 0.35, 1);
  }

  // --- Seamline cues (kept for compatibility) ----------------------------------------------------
  snap() { this.thock(0.6, 200); }
  join() { this.chime(0, 0.7, 1); this.chime(3, 0.6, 1, 0.16); } // rising fifth
  turn() { this.chime(1, 0.3, 0); this.chime(4, 0.25, 0, 0.3); }
  rotate(step: number) { this.chime(step + 1, 0.4, 1); this.thock(0.35, 260); }
  rest() { this.chime(2, 0.45, 1); }
  land() { this.thock(0.7, 170); this.chime(0, 0.25, 0); }
  bump() { this.thock(0.5, 160); }
  release() { this.chime(2, 0.4, 1); this.thock(0.3, 300); }

  /** A soft falling whoosh: filtered noise sweeping down (short; see whoosh() for long falls). */
  fall() {
    this.noise({ dur: 0.6, f: 900, f1: 220, q: 2, gain: 0.18, attack: 0.3, shape: 'swell' });
  }

  /** Quiet rolling hum whose level follows the speed (0..1). */
  roll(level: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (!this.rollGain) {
      const src = ctx.createBufferSource();
      src.buffer = this.brown;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 320;
      this.rollGain = ctx.createGain();
      this.rollGain.gain.value = 0;
      src.connect(f).connect(this.rollGain).connect(this.sfxBus);
      src.start();
    }
    this.rollGain.gain.setTargetAtTime(Math.min(1, Math.max(0, level)) * 0.05, ctx.currentTime, 0.08);
  }

  // --- Bricked cues (GAME_PLAN §10) --------------------------------------------------------------

  /** The landing sound of the current skin (SkinInfo.sound). */
  setTimbre(t: TimbreName) { this.timbre = t; }

  private contact(layers: readonly Layer[]) {
    const v = vary(), a = vary();
    for (const l of layers) {
      const p = l.k === 'tone' && l.tuned ? 1 : v;
      const o = { ...l, f: l.f * p, f1: l.f1 && l.f1 * p, gain: l.gain * a };
      if (o.k === 'tone') this.tone(o);
      else this.noise(o);
    }
  }

  /** Roll landed. Lying: a heavy, low thud. Standing: a hollow upright tock. */
  rollLand(standing: boolean) { this.contact(TIMBRES[this.timbre][standing ? 'standing' : 'lying']); }

  /** A cube hops one cell: a lighter knock. */
  cubeStep() { this.contact(TIMBRES[this.timbre].cube); }

  /** Soft plate: a quick click and spring-back. Firm plate: a heavy mechanical clunk and latch. */
  plate(firm: boolean) {
    const v = vary(), a = vary();
    if (!firm) {
      this.noise({ dur: 0.025, f: 2600 * v, q: 3, gain: 0.16 * a });
      this.tone({ dur: 0.03, f: 1400 * v, gain: 0.03 * a });
      this.noise({ at: 0.035, dur: 0.02, f: 2000 * v, q: 3, gain: 0.07 * a });
      this.chime(2, 0.22, 1, 0.04);
    } else {
      this.tone({ dur: 0.3, f: 95 * v, f1: 55 * v, glide: 0.15, gain: 0.3 * a, verb: 0.08 });
      this.noise({ type: 'lowpass', dur: 0.14, f: 500 * v, f1: 180, q: 0.8, gain: 0.3 * a });
      this.noise({ at: 0.07, dur: 0.06, f: 1300 * v, q: 6, gain: 0.12 * a });   // the latch
      this.tone({ at: 0.07, dur: 0.08, f: 210 * v, type: 'triangle', gain: 0.05 * a });
      this.chime(0, 0.26, 1, 0.1);
    }
  }

  /** A bridge beam slides like stone: rising as it comes in, sinking as it goes, then settles. */
  beam(on: boolean) {
    const v = vary();
    this.noise({ dur: 0.5, f: (on ? 280 : 640) * v, f1: (on ? 640 : 240) * v, q: 1.6, gain: 0.13, attack: 0.15, shape: 'swell', grit: 30, verb: 0.15 });
    this.noise({ type: 'lowpass', dur: 0.5, f: 300, q: 0.7, gain: 0.12, attack: 0.15, shape: 'swell', brown: true });
    this.tone({ at: 0.46, dur: 0.15, f: 120 * v, f1: 80 * v, gain: 0.12 });
    this.noise({ at: 0.46, type: 'lowpass', dur: 0.06, f: 400, gain: 0.12 });
    this.chime(on ? 4 : 1, 0.2, 0, 0.42);
  }

  /** A sharp crack (a tight transient and a faint ring). shatter() includes this. */
  crack() {
    this.noise({ type: 'highpass', dur: 0.035, f: 2200, q: 0.7, gain: 0.28, attack: 0.001 });
    this.noise({ dur: 0.05, f: 3800 * vary(), q: 5, gain: 0.12, attack: 0.001 });
    this.tone({ dur: 0.18, f: 2600 * vary(), gain: 0.03, verb: 0.2 });
  }

  /** Glass breaking: crack, bright burst and tinkling partials, then little falling tinkles. */
  shatter() {
    if (!this.live()) return;
    this.crack();
    this.noise({ at: 0.01, type: 'highpass', dur: 0.16, f: 1800, q: 0.7, gain: 0.16, verb: 0.2 });
    // Partials on the key's pentatonic, three to four octaves up: glassy but still in tune.
    for (let i = 0; i < 7; i++) {
      this.tone({
        at: Math.random() * 0.07, dur: 0.3 + Math.random() * 0.4,
        f: hz(pitch((Math.random() * 10) | 0, 3)) * vary(0.01),
        gain: 0.025 + Math.random() * 0.025, attack: 0.002, verb: 0.35,
      });
    }
    // Shards landing: a short ping and tick each, thinning and quietening.
    for (let i = 0; i < 6; i++) {
      const at = 0.18 + i * 0.11 + Math.random() * 0.06, fade = 1 - i / 7;
      this.tone({ at, dur: 0.12 + Math.random() * 0.08, f: hz(pitch((Math.random() * 7) | 0, 3)) * vary(0.01), gain: 0.03 * fade, attack: 0.002, verb: 0.3 });
      this.noise({ at, dur: 0.012, f: 4000, q: 4, gain: 0.04 * fade, attack: 0.001 });
    }
  }

  /** The brick grinding over an edge as it tips: a short wooden/clay scrape. */
  tip() {
    const v = vary();
    this.noise({ dur: 0.3, f: 700 * v, f1: 480 * v, q: 2.5, gain: 0.12 * vary(), attack: 0.06, shape: 'swell', grit: 38 });
    this.noise({ dur: 0.12, f: 1600 * v, q: 1.5, gain: 0.04 });
    this.tone({ dur: 0.25, f: 150 * v, f1: 120 * v, type: 'triangle', gain: 0.04, attack: 0.04 });
  }

  /** The brick sliding down into the shaft: a descending scrape, then a soft, distant thud (~0.7 s). */
  slide() {
    this.noise({ dur: 0.62, f: 1100, f1: 240, q: 1.1, gain: 0.14, attack: 0.08, shape: 'swell', grit: 24, verb: 0.15 });
    this.noise({ type: 'lowpass', dur: 0.6, f: 600, f1: 200, q: 0.7, gain: 0.18, attack: 0.1, shape: 'swell', brown: true });
    // Deep and far: low, mostly reverb.
    this.tone({ at: 0.62, dur: 0.45, f: 72, f1: 44, glide: 0.3, gain: 0.2, attack: 0.004, verb: 0.5 });
    this.noise({ at: 0.62, type: 'lowpass', dur: 0.2, f: 220, q: 0.7, gain: 0.14, brown: true, verb: 0.5 });
  }

  /** Soft filtered air for a long fall. */
  whoosh() {
    this.noise({ dur: 1.2, f: 600, f1: 180, q: 0.7, gain: 0.1, attack: 0.35, shape: 'swell', verb: 0.2 });
    this.noise({ type: 'lowpass', dur: 1.1, f: 400, q: 0.5, gain: 0.08, attack: 0.4, shape: 'swell', brown: true });
  }

  /** A satisfying cleave ("shhk") and two notes apart. */
  splitApart() {
    this.noise({ dur: 0.14, f: 2200, f1: 900, q: 1.8, gain: 0.13, attack: 0.015, shape: 'swell' });
    this.tone({ dur: 0.1, f: 200 * vary(), f1: 150, gain: 0.12 });
    this.chime(1, 0.45, 1, 0.05);
    this.chime(3, 0.4, 1, 0.17);
  }

  /** Two clicks as the halves meet, a woody tock, and the same two notes resolving. */
  rejoinTogether() {
    this.noise({ dur: 0.014, f: 2400, q: 5, gain: 0.14, attack: 0.001 });
    this.noise({ at: 0.04, dur: 0.016, f: 1900, q: 5, gain: 0.16, attack: 0.001 });
    this.tone({ at: 0.04, dur: 0.08, f: 320 * vary(), f1: 260, gain: 0.14 });
    this.chime(3, 0.42, 1, 0.06);
    this.chime(1, 0.38, 1, 0.16);
  }

  switchCube() { this.chime(2, 0.25, 1); }

  /** A move that can't happen: a soft, dull bump. */
  refuse() {
    const v = vary();
    this.tone({ dur: 0.12, f: 120 * v, f1: 85 * v, gain: 0.16 * vary() });
    this.noise({ type: 'lowpass', dur: 0.07, f: 350 * v, q: 0.7, gain: 0.18 });
  }

  /** UI button: a very quiet wood tick. */
  tap() {
    const v = vary();
    this.tone({ dur: 0.035, f: 1100 * v, f1: 900 * v, gain: 0.045 });
    this.noise({ dur: 0.015, f: 3000 * v, q: 4, gain: 0.035, attack: 0.001 });
  }

  /** A sheet or overlay opening: a soft low tick and a breath of air. */
  open() {
    this.tone({ dur: 0.06, f: 640 * vary(), gain: 0.045 });
    this.noise({ dur: 0.2, f: 700, f1: 1500, q: 1, gain: 0.03, attack: 0.06, shape: 'swell' });
  }

  win() { [0, 2, 4, 5].forEach((d, i) => this.chime(d, 0.8 - i * 0.08, 1, i * 0.22)); }

  /** Level complete: a resolved major arpeggio over a soft pad swell and a low root. Calm, warm. */
  complete() {
    const ctx = this.live();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Let the ambient pad step back for the phrase, then return.
    const duck = this.padDuck.gain;
    duck.cancelScheduledValues(now);
    duck.setTargetAtTime(0.3, now, 0.2);
    duck.setTargetAtTime(1, now + 2.6, 1.2);
    // D F# A D F#: degrees 0, 2, 3, 5, 7 of the pentatonic.
    [0, 2, 3, 5, 7].forEach((d, i) => this.bell(d, 0.62 - i * 0.05, 1, i * 0.13, true));
    this.tone({ at: 0.1, dur: 2.6, f: hz(pitch(0, -1)), gain: 0.06, attack: 0.3, verb: 0.4 });
    this.swell([pitch(0), pitch(2), pitch(3), pitch(5)], now + 0.15, 3.2, 0.035);
  }

  /** A short pad chord on the effects bus (plays even when music is off). */
  private swell(midis: number[], t: number, dur: number, peak: number) {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 0.5;
    f.frequency.setValueAtTime(400, t);
    f.frequency.linearRampToValueAtTime(1600, t + dur * 0.35);
    f.frequency.linearRampToValueAtTime(500, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak * midis.length, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0, t + dur);
    f.connect(g);
    this.out(g, 0.5);
    const oscs = midis.flatMap((m) => ([['triangle', -6], ['sine', 6]] as const).map(([type, det]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz(m);
      o.detune.value = det;
      o.connect(f);
      return o;
    }));
    for (const o of oscs) { o.start(t); o.stop(t + dur + 0.05); }
    oscs[0].onended = () => { g.disconnect(); };
  }

  // --- v2 cues -----------------------------------------------------------------------------------

  /** Gliding over ice: a smooth breath whose pitch settles on the root. Call it for every cell slid;
   *  calls that fall inside the last glide are folded into it. */
  slideIce() {
    const ctx = this.live();
    if (!ctx || (this.lastSlide >= 0 && ctx.currentTime - this.lastSlide < 0.3)) return;
    this.lastSlide = ctx.currentTime;
    this.noise({ dur: 0.5, f: 2300 * vary(), f1: 1100, q: 2.5, gain: 0.07, attack: 0.08, shape: 'swell', verb: 0.2 });
    this.noise({ type: 'lowpass', dur: 0.45, f: 480, q: 0.6, gain: 0.07, attack: 0.08, shape: 'swell', brown: true });
    this.tone({ dur: 0.55, f: hz(pitch(2, 2)), f1: hz(pitch(0, 2)), glide: 0.3, gain: 0.03, attack: 0.06, verb: 0.3 });
  }

  /** Sandstone giving way: a dry crunch, a trickle of sand and a few chunks knocking down the sides. */
  crumble() {
    const ctx = this.live();
    if (!ctx) return;
    // A lying brick leaves two cells at once: the second only adds chunks.
    const again = this.lastCrumble >= 0 && ctx.currentTime - this.lastCrumble < 0.08;
    this.lastCrumble = ctx.currentTime;
    if (!again) {
      this.noise({ dur: 0.07, f: 850 * vary(), q: 1.2, gain: 0.17 });
      this.noise({ at: 0.03, dur: 0.5, f: 2000, f1: 900, q: 0.8, gain: 0.045, attack: 0.08, shape: 'swell', grit: 42 });
    }
    const n = again ? 2 : 5;
    for (let i = 0; i < n; i++) {
      const at = 0.07 + i * 0.07 + Math.random() * 0.04, fade = 1 - i / (n + 1), f = 450 + Math.random() * 600;
      this.noise({ at, dur: 0.05, f, q: 2.5, gain: 0.13 * fade });
      this.tone({ at, dur: 0.06, f: f * 0.35, f1: f * 0.24, gain: 0.06 * fade });
    }
  }

  /** Medal i stamped on the result card: the same soft stamp, each with a higher note (F#, A, D). */
  medal(i: 0 | 1 | 2) {
    const v = vary();
    this.tone({ dur: 0.14, f: 150 * v, f1: 85 * v, glide: 0.08, gain: 0.2 });
    this.noise({ type: 'lowpass', dur: 0.06, f: 800 * v, q: 0.7, gain: 0.2 });
    this.bell([2, 3, 5][i], 0.5 + i * 0.06, 1, 0.02, true);
  }

  /** Achievement toast: a quick, skipping four-note fanfare with a pop on the last one. Under 1 s. */
  achievement() {
    [0, 2, 3].forEach((d, i) => this.pluck(d, 0.1, i * 0.085, 0.14));
    this.pluck(3, 0.07, 0.34, 0.36);
    this.pluck(5, 0.13, 0.34, 0.36);
    this.tone({ at: 0.33, dur: 0.06, f: 420, f1: 840, gain: 0.04 });
  }

  /** Photo taken: the soft two-part click of a small camera. */
  shutter() {
    this.noise({ dur: 0.018, f: 1900 * vary(), q: 1.8, gain: 0.12, attack: 0.001 });
    this.noise({ at: 0.06, dur: 0.025, f: 1300 * vary(), q: 1.5, gain: 0.1, attack: 0.001 });
    this.tone({ at: 0.06, dur: 0.045, f: 240, f1: 180, gain: 0.05 });
  }

  /** One dot passed on the rewind scrubber: a tiny tick. Rate-limited for fast drags. */
  scrub() {
    const ctx = this.live();
    if (!ctx || (this.lastScrub >= 0 && ctx.currentTime - this.lastScrub < 0.03)) return;
    this.lastScrub = ctx.currentTime;
    this.tone({ dur: 0.025, f: 820 * vary(), gain: 0.03 });
    this.noise({ dur: 0.012, f: 2300, q: 3, gain: 0.04, attack: 0.001 });
  }

  // --- Musical moves (GAME_PLAN §24; the phrases are in melody.ts) ---------------------------------

  /** Choose the level's phrase. The same id always gives the same one. */
  startMelody(seed: string) { this.phrase = phraseFor(seed); }

  /** The note for the position after `step` moves (the first move is 1; undoing it gives 0).
   *  down: an undo, answered softly from above. resolve: solved at par, home to the root. */
  note(step: number, opts: { down?: boolean; resolve?: boolean } = {}) {
    const ctx = this.live();
    if (!ctx) return;
    // A new note damps the last, like a finger on the tine, so quick moves stay clear.
    if (this.ringing) {
      const { src, g } = this.ringing, t = ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0, t, 0.09);
      src.stop(t + 0.5);
      this.ringing = null;
    }
    if (opts.resolve) {
      const [root, octave] = resolveAt(this.phrase, step);
      this.pluck(root, 0.17, 0, 1.2);
      this.pluck(octave, 0.07, 0.12, 1.2);
    } else if (opts.down) {
      const [from, to] = answerAt(this.phrase, step);
      this.pluck(from, 0.04, 0, 0.1);
      this.ringing = this.pluck(to, 0.075, 0.09, 0.6);
    } else {
      this.ringing = this.pluck(degreeAt(this.phrase, step), 0.14 * vary(0.06), 0, 1);
    }
  }

  /** A mallet note: full for `dur`, then damped. */
  private pluck(deg: number, gain: number, at: number, dur: number) {
    const ctx = this.live();
    if (!ctx || !this.take()) return null;
    const t = ctx.currentTime + at;
    const src = ctx.createBufferSource();
    src.buffer = this.mallet;
    src.playbackRate.value = hz(pitch(deg, 1)) / MALLET_HZ;
    const g = ctx.createGain();
    g.gain.value = gain; // set directly: note() may cancel the schedule before the note has started
    g.gain.setTargetAtTime(0, t + dur, 0.05);
    src.connect(g).connect(this.melodyBus);
    src.start(t);
    src.stop(t + dur + 0.25);
    src.onended = () => {
      g.disconnect();
      this.sfx--;
      if (this.ringing?.src === src) this.ringing = null;
    };
    return { src, g };
  }

  // --- Ambient pad: overlapping chords that always share a tone with the last one.
  startPad() {
    if (!this.ctx || this.padTimer) return;
    this.nextChordAt = this.ctx.currentTime + 0.2;
    this.padTimer = window.setInterval(() => this.schedulePad(), 500);
    this.schedulePad();
  }

  private schedulePad() {
    const ctx = this.ctx!;
    if (ctx.state !== 'running' || ctx.currentTime < this.nextChordAt - 1) return;
    // Turned off: build nothing. nextChordAt goes stale, so music turned back on starts at once.
    if (!this.music || this.level.music * this.level.master === 0) return;
    const cands = [[0, 2, 4], [1, 3, 5], [2, 4, 6], [-1, 1, 3], [0, 3, 5]]
      .filter((c) => c.some((x) => this.chord.includes(x)) && c.join() !== this.chord.join());
    this.chord = cands[(Math.random() * cands.length) | 0];
    const t = Math.max(this.nextChordAt, ctx.currentTime + 0.05);
    for (const d of this.chord) this.padVoice(pitch(d), t, 14);
    if (Math.random() < 0.3) this.bell(this.chord[2] + 5, 0.25, 0, 4 + Math.random() * 4, false, true);
    this.nextChordAt = t + 10;
  }

  private padVoice(m: number, t: number, dur: number) {
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    f.Q.value = 0.4;
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 0.06;
    lg.gain.value = 350;
    lfo.connect(lg).connect(f.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.04, t + dur * 0.4);
    g.gain.linearRampToValueAtTime(0, t + dur);
    const oscs = ([['triangle', 0], ['sine', 7], ['sine', -5]] as const).map(([type, det]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz(m);
      o.detune.value = det;
      o.connect(f);
      return o;
    });
    f.connect(g);
    g.connect(this.padDuck);
    for (const o of [...oscs, lfo]) { o.start(t); o.stop(t + dur + 0.1); }
  }
}

export const sound = new Sound();
