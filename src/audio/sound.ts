// Synthesised sound (from Seamline; Bricked cues per GAME_PLAN §10): pentatonic chimes, clay and wood
// contact sounds, stone slides, glass, and a generative ambient pad. Pitched to the chapter key;
// nothing is sampled. Every public method is a no-op until unlock() has built the AudioContext.

const PENTA = [0, 2, 4, 7, 9];
const ROOT = 50; // D3
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
const note = (deg: number, oct = 0) => ROOT + PENTA[((deg % 5) + 5) % 5] + 12 * (Math.floor(deg / 5) + oct);
/** ±3% jitter so repeated sounds never machine-gun. */
const vary = (amt = 0.03) => 1 + (Math.random() * 2 - 1) * amt;

const MAX_SFX = 48; // cap on live one-shot sources, so a burst (shatter + landing) can't pile up
const NOISE_SEC = 2;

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

class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private verb!: ConvolverNode;
  private padBus!: GainNode;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private padTimer = 0;
  private nextChordAt = 0;
  private chord = [0, 2, 4];
  private voices = 0;
  private sfx = 0;
  private lastTick = 0;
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
    this.master.gain.value = this.suspended ? 0 : 0.7;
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
    this.padBus = ctx.createGain();
    this.padBus.gain.value = this.music ? 1 : 0;
    this.padBus.connect(this.master);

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

  setMusic(on: boolean) {
    this.music = on;
    if (this.ctx) {
      this.padBus.gain.cancelScheduledValues(this.ctx.currentTime);
      this.padBus.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.6);
    }
  }

  /** Sound effects off. Music is its own setting, so this only gates the one-shots (see live()). */
  setMuted(m: boolean) {
    this.muted = m;
  }

  private suspended = false;
  /** Silence everything (the app is paused or backgrounded), music included. */
  suspend(on: boolean) {
    this.suspended = on;
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0 : 0.7, this.ctx.currentTime, 0.15);
  }

  // --- Building blocks -------------------------------------------------------------------------

  /** The context, if sound may play now (built and not muted); null otherwise. */
  private live(): AudioContext | null {
    const c = this.ctx;
    return c && !this.muted && c.state !== 'closed' ? c : null;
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
    g.connect(this.master);
    if (verb > 0) {
      const s = this.ctx!.createGain();
      s.gain.value = verb;
      g.connect(s).connect(this.verb);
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

  private bell(deg: number, vel: number, oct: number, delay: number, force: boolean) {
    const ctx = this.live();
    if (!ctx || (!force && this.voices > 6) || this.voices > 12) return;
    this.voices++;
    const t = ctx.currentTime + delay;
    const f0 = hz(note(deg, oct)) * (1 + (Math.random() - 0.5) * 0.004);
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
    g.connect(this.master);
    g.connect(this.verb);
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
      src.connect(f).connect(this.rollGain).connect(this.master);
      src.start();
    }
    this.rollGain.gain.setTargetAtTime(Math.min(1, Math.max(0, level)) * 0.05, ctx.currentTime, 0.08);
  }

  // --- Bricked cues (GAME_PLAN §10) --------------------------------------------------------------

  /** Roll landed. Lying: a heavy, low clay thud. Standing: a hollow upright tock. */
  rollLand(standing: boolean) {
    const v = vary(), a = vary();
    if (standing) {
      this.tone({ dur: 0.13, f: 340 * v, f1: 300 * v, gain: 0.15 * a, verb: 0.12 });
      this.tone({ dur: 0.05, f: 340 * 2.76 * v, gain: 0.035 * a });           // woodblock partial
      this.noise({ dur: 0.1, f: 340 * v, q: 7, gain: 0.32 * a, verb: 0.12 }); // the hollow body
      this.noise({ dur: 0.02, f: 1800, q: 1, gain: 0.06 * a });               // contact
    } else {
      this.tone({ dur: 0.22, f: 110 * v, f1: 62 * v, glide: 0.12, gain: 0.3 * a, verb: 0.06 });
      this.noise({ type: 'lowpass', dur: 0.12, f: 650 * v, f1: 250, q: 0.7, gain: 0.42 * a });
      this.noise({ dur: 0.04, f: 1100 * v, q: 0.8, gain: 0.06 * a });         // clay grit
    }
  }

  /** A cube hops one cell: a lighter knock. */
  cubeStep() {
    const v = vary(), a = vary();
    this.tone({ dur: 0.07, f: 300 * v, f1: 230 * v, gain: 0.12 * a });
    this.noise({ dur: 0.04, f: 1000 * v, q: 2, gain: 0.14 * a });
  }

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
        f: hz(note((Math.random() * 10) | 0, 3)) * vary(0.01),
        gain: 0.025 + Math.random() * 0.025, attack: 0.002, verb: 0.35,
      });
    }
    // Shards landing: a short ping and tick each, thinning and quietening.
    for (let i = 0; i < 6; i++) {
      const at = 0.18 + i * 0.11 + Math.random() * 0.06, fade = 1 - i / 7;
      this.tone({ at, dur: 0.12 + Math.random() * 0.08, f: hz(note((Math.random() * 7) | 0, 3)) * vary(0.01), gain: 0.03 * fade, attack: 0.002, verb: 0.3 });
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
    if (this.music) {
      const g = this.padBus.gain;
      g.cancelScheduledValues(now);
      g.setTargetAtTime(0.3, now, 0.2);
      g.setTargetAtTime(1, now + 2.6, 1.2);
    }
    // D F# A D F#: degrees 0, 2, 3, 5, 7 of the pentatonic.
    [0, 2, 3, 5, 7].forEach((d, i) => this.bell(d, 0.62 - i * 0.05, 1, i * 0.13, true));
    this.tone({ at: 0.1, dur: 2.6, f: hz(note(0, -1)), gain: 0.06, attack: 0.3, verb: 0.4 });
    this.swell([note(0), note(2), note(3), note(5)], now + 0.15, 3.2, 0.035);
  }

  /** A short pad chord on the main bus (plays even when music is off). */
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
    const cands = [[0, 2, 4], [1, 3, 5], [2, 4, 6], [-1, 1, 3], [0, 3, 5]]
      .filter((c) => c.some((x) => this.chord.includes(x)) && c.join() !== this.chord.join());
    this.chord = cands[(Math.random() * cands.length) | 0];
    const t = Math.max(this.nextChordAt, ctx.currentTime + 0.05);
    for (const d of this.chord) this.padVoice(note(d), t, 14);
    if (this.music && Math.random() < 0.3) this.chime(this.chord[2] + 5, 0.25, 0, 4 + Math.random() * 4);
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
    g.connect(this.padBus);
    g.connect(this.verb);
    for (const o of [...oscs, lfo]) { o.start(t); o.stop(t + dur + 0.1); }
  }
}

export const sound = new Sound();
