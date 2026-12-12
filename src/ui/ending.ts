// The ending (GAME_PLAN §35) and the smaller one after each chapter. The street does the acting
// (render/street.ts); this says the few words over it, in time with the ending's own piece of music.
import { sound } from '../audio/sound';
import { reducedMotion } from '../anim/motion';
import type { Stage } from '../render/scene';
import { HOUSE_COUNT, HOUSE_NAMES, type Street, type StreetState, streetFor } from '../render/street';
import { brickName, longDate } from './home';
import { Overlay } from './hud';
import './home.css';

export interface EndingNumbers {
  /** null or '' if it has none. */
  name: string | null;
  /** The first day of play, '2026-12-12'. */
  began: string | null;
  levels: number; rolls: number; falls: number;
  /** Time played, in seconds. */
  seconds: number;
  medals: number; totalMedals: number;
}
export interface EndingOptions {
  root: HTMLElement;
  stage: Stage;
  street: StreetState;
  numbers: EndingNumbers;
  /** Lines under "Thank you for playing". Plain text. */
  credits?: readonly string[];
  /** Leave the street on screen afterwards, for Home. Otherwise it fades back to the level. */
  keepStreet?: boolean;
}
export interface ChapterOptions {
  root: HTMLElement;
  stage: Stage;
  /** As it is now, with the last level of this chapter solved. */
  street: StreetState;
  /** Which chapter was finished, from 0. */
  chapter: number;
  /** The line to say, such as CHAPTER_DONE in words.ts. */
  line: string;
}

const CREDITS = [
  'A computer solved every level first. You had more style.',
  'Built with three.js. Lettered in Outfit.',
] as const;

/** When the brick sets off from each house, in seconds from the start: just before the next instrument
 *  joins the music (see END_PARTS in audio/music.ts). The last one is when it turns to its own door. */
const LEAVE = [15.4, 28.1, 40.8, 53.6] as const;
/** The whole street, the thanks, and when a tap simply ends it. */
const PULL_BACK = 59.4;
const THANKS = 61.4;
const CREDITS_AT = 65;
const REST = 68;

const n = (v: number) => v.toLocaleString('en-GB');
const many = (v: number, one: string, more: string) => `${n(v)} ${v === 1 ? one : more}`;

/** 22000 as "6 hours and 6 minutes". */
function span(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60)), h = Math.floor(min / 60), m = min % 60;
  if (!h) return many(m, 'minute', 'minutes');
  return many(h, 'hour', 'hours') + (m ? ` and ${many(m, 'minute', 'minutes')}` : '');
}

/** The words over the street, and the taps. */
class Tale {
  readonly box: Overlay;
  private current: HTMLElement | null = null;

  constructor(root: HTMLElement, label: string, day: boolean, private readonly onTap: () => void) {
    this.box = new Overlay(root, day ? 'tale day' : 'tale', label, `
      <div class="tale-words" aria-live="polite"></div>
      <div class="tale-low"><p class="tale-credits"></p><p class="tale-go">Tap to go on</p><button class="pn-btn tale-skip" tabindex="-1">Skip</button></div>`,
    () => onTap(), (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) onTap(); } });
    this.box.el.addEventListener('click', () => this.onTap());
  }

  /** The next line; the last one fades as it comes. Trusted markup: names go through `brickName`. */
  say(title: string, text = '') {
    this.hush();
    const el = document.createElement('div');
    el.innerHTML = `<h2>${title}</h2>${text && `<p>${text}</p>`}`;
    this.box.q('.tale-words').append(el);
    void el.offsetWidth; // so that the fade has somewhere to start
    el.classList.add('on');
    this.current = el;
  }

  hush() {
    const old = this.current;
    if (!old) return;
    this.current = null;
    old.classList.remove('on');
    old.setAttribute('aria-hidden', 'true');
    setTimeout(() => old.remove(), 1000);
  }

  credits(lines: readonly string[]) {
    const el = this.box.q('.tale-credits');
    el.replaceChildren(...lines.flatMap((l, i) => (i ? [document.createElement('br'), l] : [l])));
    el.classList.add('on');
  }

  skip(on: boolean) { this.box.q('.tale-skip').classList.toggle('on', on); }
  go(on: boolean) { this.box.q('.tale-go').classList.toggle('on', on); }

  close() {
    this.box.hide();
    setTimeout(() => this.box.el.remove(), 400);
  }
}

/** Puts the street on screen, unless it is there. */
async function arrive(stage: Stage, street: Street) {
  if (stage.overlay === street) {
    street.open();
    // Straight from Home it is evening already: back to the light of the first day, then.
    await street.evening(false);
    return;
  }
  stage.overlay = street;
  await street.enter();
}

async function depart(stage: Stage, street: Street) {
  await street.leave();
  if (stage.overlay === street) stage.overlay = null;
}

/**
 * The whole ending, 68 seconds and then quiet until a tap. A tap during it shows "Skip", a second one
 * goes straight to the last picture. Resolves when the player has tapped it away.
 */
export async function playEnding(o: EndingOptions): Promise<void> {
  const street = streetFor(o.street), v = o.numbers;
  const name = brickName(v.name, 'your brick'), big = brickName(v.name, 'Your brick');
  let state: 'playing' | 'resting' | 'over' = 'playing', asked = 0, skipTimer = 0;
  let over: () => void = () => {};
  const tapped = new Promise<void>((r) => { over = r; });

  const thanks = () => tale.say('Thank you for playing', `${n(v.medals)} of ${many(v.totalMedals, 'medal', 'medals')} on the wall.`);
  const rest = () => {
    if (state !== 'playing') return;
    state = 'resting';
    window.clearTimeout(skipTimer);
    tale.skip(false);
    tale.go(true);
  };
  const tale = new Tale(o.root, 'The ending', false, () => {
    if (state === 'over') return;
    if (state === 'resting') { state = 'over'; over(); return; }
    if (!asked) {
      asked = 1;
      tale.skip(true);
      skipTimer = window.setTimeout(() => { asked = 0; tale.skip(false); }, 5000);
      return;
    }
    // The last picture, with its words.
    street.finaleEnd();
    thanks();
    tale.credits(o.credits ?? CREDITS);
    rest();
  });

  street.insets = { top: 0.27, bottom: 0.13 };
  street.showMissing(false);
  void street.focus('all', false);
  tale.box.show();
  sound.ending(true);
  await arrive(o.stage, street);

  const t0 = street.now;
  /** Waits for a moment of the piece. False once it has been skipped. */
  const until = async (t: number) => (await street.pause(t0 + t - street.now)) && state === 'playing';
  const lines: readonly [string, string?][] = [
    [`${many(v.levels, 'level', 'levels')}.`, 'One brick each, and look at them now.'],
    [`${many(v.rolls, 'roll', 'rolls')}.`, 'Every one of them yours.'],
    v.falls ? [`${many(v.falls, 'fall', 'falls')},`, v.falls === 1 ? 'and it got back up.' : 'and every one of them got back up.']
      : ['Not one fall.', 'Nobody is going to believe you.'],
    [`${span(v.seconds)} together.`, 'Best company a brick ever had.'],
  ];
  const opening = (async () => {
    if (!(await until(2.2))) return;
    tale.say(v.began ? `On ${longDate(v.began)}, <b>${name}</b> took its first roll.` : `One day, <b>${name}</b> took its first roll.`);
    if (await until(7.2)) tale.hush();
  })();

  if (state === 'playing') {
    await street.finale({
      onHouse: async (i) => {
        tale.say(...lines[i]);
        if (!(await until(LEAVE[i] - 1))) return;
        tale.hush();
        await until(LEAVE[i]);
      },
      onDoor: async () => {
        tale.say(`<b>${big}</b> is home.`);
        if (!(await until(PULL_BACK))) return;
        tale.hush();
      },
    });
    await opening;
  }
  if (state === 'playing' && await until(THANKS)) thanks();
  if (state === 'playing' && await until(CREDITS_AT)) tale.credits(o.credits ?? CREDITS);
  if (state === 'playing' && await until(REST)) rest();

  await tapped;
  window.clearTimeout(skipTimer);
  tale.close();
  sound.ending(false);
  if (!o.keepStreet) await depart(o.stage, street);
}

/**
 * The end of a chapter: the last piece goes on, the windows light, one line, and the next plot comes up
 * with its first footing outlined. Resolves after a tap, with the canvas given back. After the last
 * chapter it resolves by itself and leaves the street there: go straight on to `playEnding`.
 */
export async function chapterDone(o: ChapterOptions): Promise<void> {
  const { chapter } = o, last = chapter >= HOUSE_COUNT - 1;
  // Chapters open before the one before is finished, so next door may have been going up for a while.
  const begun = o.street.counts.reduce((far, c, i) => (c > 0 ? i + 1 : far), chapter + 1);
  const newPlot = !last && begun === chapter + 1;
  const street = streetFor(o.street), total = o.street.total[chapter];
  const before = o.street.counts.map((c, i) => (i === chapter ? total - 1 : c));
  street.setProgress(before, o.street.total);
  street.standAt(chapter);
  street.setPlots(begun);
  street.insets = { top: 0.27, bottom: 0.12 };
  street.showMissing(false);
  void street.focus(chapter, false);

  let ready = false, over: () => void = () => {};
  const tapped = new Promise<void>((r) => { over = r; });
  const tale = new Tale(o.root, 'Chapter finished', o.street.theme !== 'night', () => { if (ready) over(); else street.hurry(); });
  tale.box.show();

  await arrive(o.stage, street);
  await street.lay(chapter, total - 1, { finish: true });
  tale.say(`${HOUSE_NAMES[chapter]} is finished.`, o.line);
  await street.pause(last ? 3.6 : 3.2);
  if (last) {
    tale.hush();
    await street.pause(0.7);
  } else if (!newPlot) {
    ready = true;
    tale.go(true);
    await tapped;
  } else {
    const next = chapter + 1;
    tale.hush();
    street.setPlots(next);
    void street.focus(next, true);
    await street.pause(reducedMotion() ? 0 : 0.45);
    await street.raisePlot(next);
    street.showMissing(true);
    tale.say(`Next door: ${HOUSE_NAMES[next].toLowerCase()}.`, 'A plot, some string, and high hopes.');
    await street.pause(0.9);
    ready = true;
    tale.go(true);
    await tapped;
  }
  tale.close();
  street.setPlots(HOUSE_COUNT);
  street.showMissing(false);
  if (!last) await depart(o.stage, street);
}
