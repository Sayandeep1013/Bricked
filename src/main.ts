// The app: owns the saved data and the one live Game, and connects the screens to it. Screens never
// talk to each other or to the Game directly (GAME_PLAN §18).
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/600.css';
import './ui/style.css';
import * as THREE from 'three';
import { CHAPTERS, LEVELS } from '../levels';
import { activeTweens, setReducedMotion, updateTweens } from './anim/motion';
import { Game, type GameSnapshot } from './app/game';
import { haptic, isNative, setHaptics, setupNative, shareFile, shareTextNative } from './app/platform';
import { allowReminders, canRemind, mayRemind, onReminderTap, refreshReminders } from './app/reminder';
import { registerPwa } from './app/pwa';
import { canUpdate, checkForUpdate, putOff, updater, wasPutOff } from './app/updates';
import {
  type CustomLevel, type ProgressV2, type SettingsV2, exportCode, importCode, loadAll, mergeProgress, resetAll, saveProgress, saveSettings,
} from './app/store';
import { sound } from './audio/sound';
import { ACHIEVEMENTS, type AttemptEnd, checkAchievements } from './core/achievements';
import { decodeLevel, encodeLevel } from './core/codec';
import { type Counters, addInto, emptyCounters } from './core/counters';
import { applyDailyResult, currentStreak, dailyDate, dailyLevel, dailyRef, playableDailies, shareLine } from './core/daily';
import { type LevelDef, parseLevel } from './core/level';
import { type AttemptFacts, medalCount, medalsFor, mergeRecord } from './core/medals';
import type { Update } from './core/release';
import { clearSession, loadSession, saveSession } from './core/session';
import { solve } from './core/solver';
import { PALETTES, type ThemeName } from './render/palette';
import { Stage } from './render/scene';
import { SKINS, TRAILS } from './render/skins';
import { BadgeBook } from './ui/badgeBook';
import { Coach, CoachDirector } from './ui/coach';
import { Editor } from './ui/editor';
import { Guide, type Topic, topicsFor } from './ui/guide';
import { TOPICS } from './ui/guideTopics';
import { type Medal, Overlay, Ui } from './ui/hud';
import { type ChapterInfo, ChapterMap } from './ui/map';
import { Menu } from './ui/menu';
import { MyLevels } from './ui/myLevels';
import { Pad } from './ui/pad';
import { PauseSheet } from './ui/pause';
import { PhotoMode } from './ui/photo';
import { Scrubber } from './ui/scrubber';
import { SettingsPage } from './ui/settings';
import { StatsPage } from './ui/stats';
import { Toasts } from './ui/toast';
import { OfferSheet } from './ui/offer';
import { UpdatePanel } from './ui/update';
import { Wardrobe } from './ui/wardrobe';
import { rankOf } from './render/badge';
import { HOUSE_COUNT, streetFor } from './render/street';
import { hurryMedals, showMedals } from './ui/ceremony';
import { showGift } from './ui/gift';
import { hurryMoment } from './ui/moment';
import { GIFTS, type Gift, giftsBetween } from './core/rewards';
import { chapterDone as showChapterDone, playEnding } from './ui/ending';
import { Home, type HomeInfo, NamePrompt } from './ui/home';
import { CHAPTER_DONE, fallNote, greeting, resultNote, resultTitle, smallTalk } from './ui/words';
import { installPress } from './ui/press';
import './ui/press.css'; // last: it gives depth to the buttons the sheets above lay out

CHAPTERS.forEach((c) => c.levels.forEach(parseLevel)); // fail fast on a broken level

/** While we check levels in the game, every level is open in dev builds (and with ?all). */
const ALL_OPEN = import.meta.env.DEV || location.search.includes('all');
const HOOKS = import.meta.env.DEV || location.search.includes('test');
/** Chapter 1 levels to solve before the next chapter opens. */
/** Solving two thirds of a chapter opens the next one: 10 of 15, 8 of 12. */
const gateAfter = (c: number) => Math.ceil((CHAPTERS[c].levels.length * 2) / 3);
/** How many levels the first visit runs through before it shows the menu. */
const OPENING = 3;
/** The achievements whose badges are the chapters' crests. */
const CRESTS = ['cutting-the-mustard', 'beachcomber', 'mint-condition', 'night-shift'];
const medalTotal = () => CHAPTERS.reduce((n, c) => n + c.levels.length * 3, 0);
/** Toasts wait for the result card, so they never land on the win itself. */
const AWARD_DELAY_MS = 2600;
const NO_MEDALS: Record<Medal, boolean> = { solved: false, par: false, flawless: false };

/** New-tile cards are shown once per topic (and are always in the guide). */
const SEEN_KEY = 'bricked.topics';
const seenTopics = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]')); } catch { return new Set(); } };
const markSeen = (t: Topic[]) => { const s = seenTopics(); t.forEach((x) => s.add(x)); try { localStorage.setItem(SEEN_KEY, JSON.stringify([...s])); } catch { /* private mode */ } };
const newTileLabel = (id: string) => { const t = topicsFor(id); return t.length ? TOPICS[t[t.length - 1]].title : undefined; };

/** Never opened on this device before. Android's backup brings back progress, but not this note. */
const VISIT_KEY = 'bricked.visit';
const firstVisitHere = (() => { try { return localStorage.getItem(VISIT_KEY) === null; } catch { return false; } })();

/** Whole days since the app was last opened (0 on the very first visit); notes today as the new last one. */
function daysSinceLastVisit(): number {
  const KEY = VISIT_KEY;
  try {
    const before = Number(localStorage.getItem(KEY)) || Date.now();
    localStorage.setItem(KEY, String(Date.now()));
    return Math.max(0, Math.floor((Date.now() - before) / 86_400_000));
  } catch { return 0; } // private mode
}

/** Something to play. `ref` names it in saves: 'L07', 'daily:2026-12-12', 'custom:<id>'. */
interface Target {
  ref: string;
  def: LevelDef;
  /** 'test' = trying a level from the editor: nothing about it is saved. */
  kind: 'chapter' | 'daily' | 'custom' | 'test';
  /** 0-based, for chapter levels. */
  chapter: number;
  index: number;
  /** What the HUD calls it: a 0-based number, or a word. */
  label: number | string;
  theme: ThemeName;
}

const chapterTarget = (chapter: number, index: number): Target => {
  const c = CHAPTERS[chapter], def = c.levels[index];
  return { ref: def.id, def, kind: 'chapter', chapter, index, label: index, theme: c.theme };
};
const niceDay = (ref: string) =>
  new Date(`${dailyDate(ref)}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', timeZone: 'UTC' });
const dailyTarget = (ref: string): Target =>
  ({ ref, def: { ...dailyLevel(ref), name: niceDay(ref) }, kind: 'daily', chapter: -1, index: 0, label: 'Daily', theme: 'mint' });
/** A shared or home-made level with its real par filled in, or null if it can't be played. */
function customTarget(l: Pick<CustomLevel, 'id' | 'name' | 'code'>): Target | null {
  const raw = decodeLevel(l.code);
  if (!raw) return null;
  const s = solve(parseLevel(raw));
  if (!s.solvable) return null;
  const def = { ...raw, name: l.name || raw.name, par: s.par, solution: s.moves, shortest: s.shortest };
  return { ref: `custom:${l.id}`, def, kind: 'custom', chapter: -1, index: 0, label: 'My level', theme: 'mustard' };
}
const dailyMedals = (r: { moves: number; par: number; flawless: boolean }) => ({ solved: true, par: r.moves <= r.par, flawless: r.flawless });

async function main() {
  const saved = await loadAll();
  let settings: SettingsV2 = saved.settings;
  let progress: ProgressV2 = saved.progress;
  const stage = new Stage(document.getElementById('stage') as HTMLCanvasElement);
  const root = document.getElementById('ui')!;
  let game: Game;
  let now: Target;
  /** A daily counts for the day it was opened, even if midnight passes. */
  let openedOn = dailyRef();

  // ---------------------------------------------------------------- progress

  const isSolved = (id: string) => progress.levels[id]?.medals.solved ?? false;
  const solvedIn = (c: number) => CHAPTERS[c].levels.filter((l) => isSolved(l.id)).length;
  const chapterOpen = (c: number) => c === 0 || ALL_OPEN || solvedIn(c - 1) >= gateAfter(c - 1) || solvedIn(c) > 0;
  // Open: every solved level, plus the first two unsolved ones (so one stuck level never walls you in).
  const unlocked = (c: number, i: number) => {
    const ls = CHAPTERS[c].levels;
    return chapterOpen(c) && (ALL_OPEN || isSolved(ls[i].id) || ls.slice(0, i).filter((l) => !isSolved(l.id)).length < 2);
  };
  /** The first unsolved level of the first open, unfinished chapter; the very last level once all are done. */
  const frontier = (): Target => {
    for (let c = 0; c < CHAPTERS.length; c++) {
      const i = CHAPTERS[c].levels.findIndex((l) => !isSolved(l.id));
      if (i >= 0 && chapterOpen(c)) return chapterTarget(c, i);
    }
    const c = CHAPTERS.length - 1;
    return chapterTarget(c, CHAPTERS[c].levels.length - 1);
  };
  const findTarget = (ref: string): Target | null => {
    if (ref.startsWith('daily:')) return playableDailies().includes(ref) ? dailyTarget(ref) : null;
    if (ref.startsWith('custom:')) {
      const l = progress.custom.find((x) => `custom:${x.id}` === ref);
      return l ? customTarget(l) : null;
    }
    for (let c = 0; c < CHAPTERS.length; c++) {
      const i = CHAPTERS[c].levels.findIndex((l) => l.id === ref);
      if (i >= 0) return chapterTarget(c, i);
    }
    return null;
  };

  const today = () => new Date().toISOString().slice(0, 10);
  /** Dates the street remembers (§34). Saves from before they were kept borrow them from the achievements. */
  function keepDates() {
    const from = (id: string) => progress.achievements[id]?.slice(0, 10);
    progress.began ??= from('first-roll') ?? today();
    CHAPTERS.forEach((c, k) => {
      if (solvedIn(k) === c.levels.length) progress.finished[c.id] ??= from(['cutting-the-mustard', 'beachcomber'][k]) ?? today();
    });
  }

  const save = () => { keepDates(); void saveProgress(progress); };
  /** Skins and trails the player may wear. Their ids never collide. */
  const openSkins = () => new Set<string>([...SKINS, ...TRAILS].filter((s) => s.unlock(progress)).map((s) => s.id));
  /** Achievements the player has already looked at (the menu badges the rest). */
  let seenAchievements = Object.keys(progress.achievements).length;

  /** Unlock whatever was just earned, and say so. `skinsBefore` = openSkins() before the progress changed. */
  function award(end: AttemptEnd | null, skinsBefore: Set<string>, delay = 0, after: Promise<void> = Promise.resolve(), gifts: readonly Gift[] = []) {
    const earned = checkAchievements(progress, end);
    for (const id of earned) progress.achievements[id] = new Date().toISOString();
    const opened = (id: string) => gifts.some((g) => g.id === id); // shown as a gift: no toast as well
    const skins = SKINS.filter((s) => !skinsBefore.has(s.id) && s.unlock(progress) && !opened(s.id));
    const trails = TRAILS.filter((s) => !skinsBefore.has(s.id) && s.unlock(progress) && !opened(s.id));
    if (!earned.length && !skins.length && !trails.length) return;
    void after.then(() => setTimeout(() => {
      sound.achievement();
      for (const id of earned) {
        const a = ACHIEVEMENTS.find((x) => x.id === id);
        if (a) toasts.push({ title: a.title, text: a.blurb });
      }
      for (const s of skins) toasts.push({ title: `New skin: ${s.name}`, text: `${s.blurb} It’s in the Wardrobe.` });
      for (const s of trails) toasts.push({ title: `New trail: ${s.name}`, text: `${s.blurb} It’s in the Wardrobe.` });
    }, delay));
  }

  /** The saved attempt is being given up for good: its falls, undos and minutes still count. */
  function abandonSession() {
    const s = loadSession();
    clearSession();
    if (!s) return;
    const t = findTarget(s.ref);
    const c = s.counters;
    const skins = openSkins();
    addInto(progress.totals, c);
    if (t?.kind === 'chapter') addInto((progress.stats[s.ref] ??= emptyCounters()), c);
    award({
      kind: 'leave', ref: s.ref, counters: c, time: s.time, hour: new Date().getHours(),
      facts: { moves: s.moves.length, par: t?.def.par ?? 0, undos: c.undos, hints: c.hints, restarts: c.restarts, rewinds: 0, watched: s.usedHelp && !c.hints },
      firstMoveFell: c.falls > 0 && c.rolls + c.steps + c.switches === 0,
    }, skins);
    save();
  }

  // ---------------------------------------------------------------- settings

  const themeFor = (auto: ThemeName): ThemeName => (settings.theme === 'auto' ? auto : settings.theme);
  function applyTheme(t: ThemeName) {
    document.documentElement.dataset.theme = t;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', PALETTES[t].bgTop);
  }

  /** What the level last said about offering a hint; the Hints setting decides what to do with it. */
  let hintReady = false;
  const syncHint = () => {
    if (ui.resultUp) return;
    ui.setHint(settings.hints === 'always' || (settings.hints === 'stuck' && hintReady));
  };

  function applySettings() {
    const s = settings;
    sound.setVolumes(s.master, s.music, s.effects);
    sound.setTimbre(SKINS.find((k) => k.id === s.skin)?.sound ?? 'clay');
    setHaptics(s.haptics);
    setReducedMotion(s.reduceMotion === 'system' ? null : s.reduceMotion === 'on');
    const d = document.documentElement.dataset;
    d.text = s.largerText ? 'large' : '';
    d.contrast = s.highContrast ? 'high' : '';
    ui.syncMotion();
    ui.setPrefs({ showMoves: s.showMoves, showPar: s.showPar, leftHanded: s.leftHanded });
    pad.show(s.input === 'pad', s.leftHanded);
    stage.resize(); // the board makes room for the pad
  }
  const liveOptions = () => ({
    trail: settings.trail, trailStyle: settings.trailStyle, faces: !settings.highContrast, ghost: settings.ghost, sensitivity: settings.sensitivity,
    input: settings.input, skin: settings.skin, classic: settings.classic,
  });

  let settingsTimer = 0;
  function changeSettings(next: SettingsV2) {
    const before = settings;
    settings = next;
    applySettings();
    syncHint();
    if (next.haptics !== before.haptics) haptic('light');
    const t = themeFor(now.theme);
    if (t !== document.documentElement.dataset.theme) {
      // The board's colours are baked in, so a new theme rebuilds it around the same position.
      load(now, game.snapshot() ?? undefined);
    } else game.setOptions(liveOptions());
    // Sliders fire on every step: write once they settle.
    clearTimeout(settingsTimer);
    settingsTimer = window.setTimeout(() => { void saveSettings(settings); }, 300);
    if (next.reminder !== before.reminder || next.reminderAt !== before.reminderAt) void refreshReminders(settings, progress);
  }

  // ---------------------------------------------------------------- the live level

  const keepSession = (s: GameSnapshot) => saveSession({ ref: now.ref, ...s, savedAt: new Date().toISOString() });

  /** Each theme has its own track; it plays softer behind the menus. */
  const tune = () => sound.setTrack(themeFor(now.theme), ui.screen === 'hud' ? 'play' : 'menu');

  function load(t: Target, resume?: GameSnapshot) {
    const wasPlaying = game?.enabled ?? false;
    game?.dispose();
    now = t;
    applyTheme(themeFor(t.theme));
    ui.setLevel(t.label, t.def.name, t.def.par);
    sound.startMelody(t.ref);
    tune();
    let lastNote = resume?.moves.length ?? 0;
    hintReady = false;
    let falls = resume?.counters.falls ?? 0;
    game = new Game(stage, t.def, {
      onWin: (c, moves) => finish(t, c, moves),
      onMoves: (m) => ui.setMoves(m),
      onHintAvailable: (on) => { hintReady = on; syncHint(); },
      onStuck: (on) => ui.setStuck(on),
      onTip: (text) => ui.tip(text),
      onEvent: (e) => { director.event(e); if (e.t === 'fall') { director.fell(); cheerUp(++falls); } },
      onCommit: (s) => { if (t.kind !== 'test') keepSession(s); },
      onSplit: (a) => ui.setSplit(a),
      onHintTier: (tier) => ui.setHintTier(tier),
      onPet: () => { const skins = openSkins(); progress.petted++; award(null, skins); save(); },
      onMelody: (n, atEnd) => {
        if (settings.musicalMoves) sound.note(n, { down: n < lastNote, resolve: atEnd });
        lastNote = n;
      },
    }, { ...liveOptions(), firstLevel: t.ref === LEVELS[0].id, theme: themeFor(t.theme), resume });
    game.enabled = wasPlaying && !!resume;
    if (HOOKS) Object.assign(window, { __bricked: game.debug(), __game: game });
  }

  /** A kind word after some falls, once the rewind has played out and if nothing else is being said. */
  function cheerUp(falls: number) {
    const g = game;
    setTimeout(() => {
      const text = fallNote(falls, hintReady);
      if (text && game === g && game.enabled && ui.screen === 'hud' && !ui.resultUp) ui.tip(text, 5);
    }, 1300);
  }

  /** The level is solved: medals, records, streak and achievements, then the result card. */
  function finish(t: Target, c: Counters, moves: number) {
    game.enabled = false; // the card is up: keys and swipes must not reach the finished level
    const par = t.def.par;
    const facts: AttemptFacts = { ...game.attempt(), moves };
    const got = medalsFor(facts);
    const words = (best: number | null) => {
      const o = { moves, par, falls: c.falls, undos: c.undos, hints: c.hints, flawless: got.flawless, watched: facts.watched, prevBest: best };
      return { title: resultTitle(o), note: resultNote(o) };
    };
    if (t.kind === 'test') {
      ui.showResult(moves, par, c, false, null, { medals: got, newMedals: [], nextLabel: 'Back to the editor', ...words(null) });
      return;
    }
    const skins = openSkins(), medalsBefore = medalCount(progress);
    const crests = CHAPTERS.map((_, k) => wholeChapter(k));
    let had = NO_MEDALS, medals = got, prevBest: number | null = null, chapterDone = false;
    let extra: { share?: string; streak?: number; nextLabel?: string; lastInChapter?: boolean } = {};
    if (t.kind === 'chapter') {
      const all = CHAPTERS[t.chapter].levels.length;
      const doneBefore = solvedIn(t.chapter) === all;
      const before = progress.levels[t.ref];
      had = before?.medals ?? NO_MEDALS;
      prevBest = before?.best ?? null;
      const rec = mergeRecord(before, facts, c.time);
      progress.levels[t.ref] = rec;
      medals = rec.medals;
      addInto((progress.stats[t.ref] ??= emptyCounters()), c);
      chapterDone = !doneBefore && solvedIn(t.chapter) === all;
      extra = { lastInChapter: t.index === all - 1 && t.chapter + 1 < CHAPTERS.length && chapterOpen(t.chapter + 1) };
    } else if (t.kind === 'daily') {
      const day = dailyDate(t.ref), old = progress.daily.results[day];
      const result = { moves, par, flawless: got.flawless, time: c.time };
      if (old) { had = dailyMedals(old); prevBest = old.moves; }
      progress.daily = applyDailyResult(progress.daily, t.ref, result, openedOn);
      const streak = currentStreak(progress.daily);
      medals = dailyMedals(progress.daily.results[day] ?? result);
      extra = { share: shareLine(t.ref, result, streak), streak, nextLabel: 'Menu' };
    } else {
      const l = progress.custom.find((x) => `custom:${x.id}` === t.ref);
      if (l) { prevBest = l.best ?? null; l.best = Math.min(l.best ?? Infinity, moves); }
      extra = { nextLabel: 'My levels' };
    }
    addInto(progress.totals, c);
    const medalsNow = medalCount(progress), gifts = giftsBetween(medalsBefore, medalsNow);
    let cardUp = () => {};
    const shown = new Promise<void>((done) => { cardUp = done; });
    award({
      kind: 'win', ref: t.ref, facts, counters: c, time: c.time, firstMoveFell: game.firstMoveFell, hour: new Date().getHours(),
    }, skins, isOpening(t) && !had.solved ? 150 : AWARD_DELAY_MS, shown, gifts);
    save();
    clearSession();
    if (t.kind === 'daily') void refreshReminders(settings, progress);
    const newMedals = (['solved', 'par', 'flawless'] as Medal[]).filter((m) => medals[m] && !had[m]);
    const card = (quick = false) => { if (!gifts.length) cardUp(); ui.showResult(moves, par, c, chapterDone, prevBest, {
      medals, newMedals: quick ? [] : newMedals, quick, ...extra, ...words(prevBest),
      ...(chapterDone && t.kind === 'chapter' ? { note: CHAPTER_DONE[CHAPTERS[t.chapter].name] } : {}),
      ...(t.kind === 'chapter' ? {
        badge: { rank: rankOf(t.index, CHAPTERS[t.chapter].levels.length), levelId: t.ref, levelName: t.def.name, chapter: t.chapter },
        gift: { before: medalsBefore, now: medalsNow, open: gifts.length ? () => openGifts(gifts).then(cardUp) : undefined },
      } : {}),
    }); };
    if (t.kind === 'chapter' && newMedals.length) {
      // After the ending there is nothing to press Next for: the menu, with the street finished.
      const next = chapterDone && streetBuilt() ? toMenu : !had.solved && isOpening(t) ? opening(t) : null;
      void celebrate(t, had, medals, crests, chapterDone).catch((e) => console.error(e)).then(() => {
        if (next) { held.push({ gifts, tell: cardUp }); next(); } else card(true);
      });
    } else card();
  }

  // ---------------------------------------------------------------- the first two minutes (GAME_PLAN §39)

  /** The first three levels, met for the first time, run into each other: no cards, no menu in between. */
  // News of achievements and skins waits for the menu: in the opening levels it would cover the one line that matters.
  const held: { gifts: readonly Gift[]; tell: () => void }[] = [];
  /** What the medals won, one after another, and worn at once if the player likes. */
  async function openGifts(gifts: readonly Gift[]) {
    for (const gift of gifts) {
      hurryStreet = () => { hurryMoment(); };
      try {
        if (!(await showGift({ root, stage, gift, skin: settings.skin }))) continue;
        changeSettings(gift.kind === 'skin' ? { ...settings, skin: gift.id as SettingsV2['skin'] } : { ...settings, trailStyle: gift.id as SettingsV2['trailStyle'], trail: true });
      } finally { hurryStreet = null; }
    }
  }
  const isOpening = (t: Target) => t.kind === 'chapter' && t.chapter === 0 && t.index < OPENING;
  /** What comes after one of them instead of the result card: the next level, or the menu for the first time. */
  const opening = (t: Target) => () => {
    if (t.index + 1 < OPENING) void start(chapterTarget(0, t.index + 1)!, { leaveFirst: true });
    else toMenu();
  };

  /** A crest's medals: the whole chapter solved, all at par, all flawless. */
  function wholeChapter(k: number): Record<Medal, boolean> {
    const all = (m: Medal) => CHAPTERS[k].levels.every((l) => progress.levels[l.id]?.medals[m]);
    return { solved: all('solved'), par: all('par'), flawless: all('flawless') };
  }
  const everyOne = (list: Record<Medal, boolean>[]) => {
    const all = (m: Medal) => CHAPTERS.length === HOUSE_COUNT && list.every((c) => c[m]);
    return { solved: all('solved'), par: all('par'), flawless: all('flawless') };
  };

  /**
   * What a level gives, one thing after another: its badge, the piece of the house, the chapter's crest,
   * and after the very last level the ending and the Head Brick. Everything is already saved when this
   * starts, so nothing is lost if the app is closed half way.
   */
  async function celebrate(t: Target, had: Record<Medal, boolean>, won: Record<Medal, boolean>, before: Record<Medal, boolean>[], roof: boolean) {
    const k = t.chapter, after = CHAPTERS.map((_, i) => wholeChapter(i)), all = roof && streetBuilt();
    root.dataset.street = '';
    hurryStreet = () => { hurryMedals(); };
    const crest = () => showMedals({
      root, stage, badge: { rank: 'crest', levelId: CRESTS[k], levelName: CHAPTERS[k].name, chapter: k }, had: before[k], now: after[k],
    });
    try {
      await showMedals({
        root, stage, badge: { rank: rankOf(t.index, CHAPTERS[k].levels.length), levelId: t.ref, levelName: t.def.name, chapter: k }, had, now: won,
      });
      if (all) await crest(); // before the last roof: nothing comes between that and the ending
      if (!had.solved) await layPiece(k, roof);
      hurryStreet = () => { hurryMedals(); };
      if (!all) await crest();
      await showMedals({ root, stage, badge: { rank: 'head', levelId: 'brick-by-brick', levelName: 'Brick by Brick', chapter: k }, had: everyOne(before), now: everyOne(after) });
    } finally {
      hurryStreet = null;
      stage.overlay = null;
      delete root.dataset.street;
    }
  }

  // ---------------------------------------------------------------- the street (GAME_PLAN §34, §35)

  const houses = () => Array.from({ length: HOUSE_COUNT }, (_, k) => {
    const c = CHAPTERS[k];
    return { solved: c ? solvedIn(k) : 0, total: c?.levels.length ?? 15, finished: (c && progress.finished[c.id]) ?? null };
  });
  const streetState = () => {
    const h = houses();
    return { theme: themeFor(now.theme), skin: settings.skin, counts: h.map((x) => x.solved), total: h.map((x) => x.total) };
  };
  const streetBuilt = () => houses().every((h) => h.solved >= h.total);
  const homeInfo = (): HomeInfo => ({
    theme: themeFor(now.theme), skin: settings.skin, name: progress.brickName, began: progress.began, houses: houses(),
  });
  const ending = (keepStreet: boolean) => playEnding({
    root, stage, street: streetState(), keepStreet,
    numbers: {
      name: progress.brickName, began: progress.began, levels: CHAPTERS.reduce((n, c) => n + c.levels.length, 0),
      rolls: progress.totals.rolls + progress.totals.steps, falls: progress.totals.falls, seconds: progress.totals.time,
      medals: medalCount(progress), totalMedals: medalTotal(),
    },
  });

  /** While set, the street has the screen: a tap or Back only hurries it along. */
  let hurryStreet: (() => void) | null = null;
  /**
   * A level solved for the first time lays a piece of its house; the last one of a chapter puts the roof
   * on, and the last one of all plays the ending. Everything is already saved when this starts.
   */
  async function layPiece(chapter: number, roof: boolean) {
    const tap = document.createElement('div');
    tap.className = 'street-tap';
    root.append(tap);
    try {
      if (roof) {
        hurryStreet = () => {}; // it has words of its own, and takes its own taps
        const s = streetState(), all = streetBuilt(), lastHouse = chapter >= HOUSE_COUNT - 1;
        await showChapterDone({ root, stage, street: s, chapter, line: CHAPTER_DONE[CHAPTERS[chapter].name] });
        if (all) await ending(false);
        else if (lastHouse) await streetFor(s).leave(); // it stays up for an ending that isn't due yet
      } else {
        const s = streetFor(streetState()), n = solvedIn(chapter);
        hurryStreet = () => s.hurry();
        tap.addEventListener('pointerdown', () => s.hurry());
        s.showMissing(false);
        stage.overlay = s;
        void s.focus(chapter, false);
        await s.enter();
        await s.lay(chapter, n - 1);
        await s.leave();
      }
      // Asked once, when there is something to show for it.
      if (progress.brickName === null && CHAPTERS.reduce((n, _, k) => n + solvedIn(k), 0) >= 3) {
        tap.remove();
        progress.brickName = await names.ask('', themeFor(now.theme));
        save();
      }
    } finally {
      stage.overlay = null;
      tap.remove();
    }
  }

  /** Load a level and hand it to the player: any new-tile cards, the intro title, then play. */
  let switching = false;
  async function start(t: Target, opts: { leaveFirst?: boolean; resume?: GameSnapshot } = {}) {
    if (switching) return;
    switching = true;
    director.stop();
    // A cancelled tween never resolves its promise: never let that wedge level switching.
    if (opts.leaveFirst) await Promise.race([game.leave(), new Promise((r) => setTimeout(r, 900))]);
    switching = false;
    if (opts.leaveFirst && ui.screen !== 'hud') return; // Back was pressed while the old level left
    if (!opts.resume && t.kind !== 'test') abandonSession();
    if (t.kind === 'daily') openedOn = dailyRef();
    hideScreens();
    load(t, opts.resume);
    ui.hideResult();
    ui.show('hud');
    tune();
    if (opts.resume) { game.enabled = true; director.start(t.ref); return; }
    const g = game;
    const play = () => {
      game.enabled = true;
      ui.levelIntro(t.label, t.def.name, t.kind === 'chapter' ? newTileLabel(t.ref) : undefined);
      // The title card first, then the caption and the coach, so they never all land in one frame.
      setTimeout(() => {
        if (game !== g || ui.screen !== 'hud') return;
        ui.tip(t.def.caption ?? null);
        director.start(t.ref);
      }, 1300);
    };
    let fresh = t.kind === 'chapter' ? topicsFor(t.ref).filter((x) => !seenTopics().has(x)) : [];
    // The opening levels teach by doing; their cards wait in the guide.
    if (isOpening(t)) { markSeen(fresh); fresh = []; }
    if (fresh.length) guide.introduce(fresh, () => { markSeen(fresh); if (ui.screen === 'hud' && game === g) play(); });
    else play();
  }

  /** Play this, picking up the saved attempt if there is one for it. */
  function open(t: Target) {
    const s = loadSession();
    void start(t, s?.ref === t.ref && s.moves ? { resume: s } : {});
  }

  // ---------------------------------------------------------------- screens

  function hideScreens() {
    director.stop();
    game.enabled = false;
    menu.hide();
    map.hide();
    myLevels.hide();
    if (editor.visible) editor.hide();
  }
  /** Leave the level view for a menu screen. */
  function leaveHud() {
    hideScreens();
    ui.hideResult();
    ui.tip(null);
    ui.show('none');
    tune();
  }
  /** Back to playing, if the level is what's on screen and nothing covers it. */
  function resumePlay() {
    if (ui.screen === 'hud' && !ui.resultUp && !guide.isOpen && !photo.active) game.enabled = true;
  }

  /** Greets once per visit, then makes small talk. */
  let greeted = false;
  const daysAway = daysSinceLastVisit();
  function menuLine(): string {
    if (greeted) return smallTalk();
    greeted = true;
    return greeting({
      solved: Object.keys(progress.levels).length, medals: medalCount(progress), totalMedals: medalTotal(),
      streak: currentStreak(progress.daily), hour: new Date().getHours(), daysAway,
    });
  }
  function refreshMenu() {
    const s = loadSession();
    const t = s?.moves ? findTarget(s.ref) : null;
    const name = t && (t.kind === 'chapter' ? `${CHAPTERS[t.chapter].levels[0].id[0]}${t.index + 1} ${t.def.name}` : t.kind === 'daily' ? `Daily, ${t.def.name}` : t.def.name);
    menu.show({
      continue: name ? { label: name } : null,
      dailySolved: dailyDate(dailyRef()) in progress.daily.results,
      streak: currentStreak(progress.daily),
      medals: medalCount(progress),
      totalMedals: medalTotal(),
      newAchievements: Math.max(0, Object.keys(progress.achievements).length - seenAchievements),
      built: houses().reduce((n, h) => n + h.solved, 0) / houses().reduce((n, h) => n + h.total, 0),
      update: waiting !== null,
      line: menuLine,
    });
  }
  function toMenu() { leaveHud(); refreshMenu(); void openHeld().then(() => { offerUpdate(); void offerReminder(); }); }
  /** Every gift first, and only then the news, which would cover them. */
  async function openHeld() {
    const all = held.splice(0);
    await openGifts(all.flatMap((h) => h.gifts)).catch((e) => console.error(e));
    for (const h of all) h.tell();
  }

  // ---------------------------------------------------------------- reminder and backup (GAME_PLAN §38)

  const offer = new OfferSheet(root);
  const ASKED_KEY = 'bricked.reminder.asked';
  /** Once, after the second daily ever solved: by then the player knows whether they like them. */
  async function offerReminder() {
    if (!canRemind || settings.reminder || Object.keys(progress.daily.results).length < 2) return;
    if (!menu.visible || Overlay.anyOpen || guide.isOpen || localStorage.getItem(ASKED_KEY)) return;
    localStorage.setItem(ASKED_KEY, '1');
    const yes = await offer.ask({
      small: 'Daily puzzle', title: 'Shall I knock tomorrow?',
      text: 'One quiet notification a day, around seven in the evening. Never once you’ve solved it. You can change the time in Settings.',
      no: 'No, thanks', yes: 'Yes, please',
    });
    if (!yes) return;
    if (await allowReminders()) {
      changeSettings({ ...settings, reminder: true });
      toasts.push({ title: 'See you tomorrow', text: 'The time is in Settings, if seven doesn’t suit you.' });
    } else toasts.push({ title: 'Notifications are off', text: 'You can allow them for Bricked in your phone’s settings.' });
  }

  /** A new phone, and Android brought everything along: say so, and don't explain tiles they already know. */
  function greetRestored() {
    const known = Object.keys(progress.levels);
    if (!isNative || !firstVisitHere || !known.length) return;
    markSeen(known.flatMap((id) => topicsFor(id)));
    toasts.push({ title: 'Welcome back', text: 'Everything came with you: your medals, levels and settings.' });
  }

  /** Medals from before there were gifts for them: say once that the wardrobe has filled up. */
  function greetWardrobe() {
    const KEY = 'bricked.gifts.told', late = GIFTS.filter((g) => g.medals <= medalCount(progress) && g.medals >= 30 && g.id !== 'gold').length;
    try { if (localStorage.getItem(KEY)) return; localStorage.setItem(KEY, '1'); } catch { return; }
    if (late && !firstVisitHere) toasts.push({ title: late > 1 ? `${late} gifts were waiting` : 'A gift was waiting', text: 'You earned the medals long ago. It’s all in the Wardrobe.' });
  }

  // ---------------------------------------------------------------- updates (GAME_PLAN §30)

  /** The newer version that was found, if any. */
  let waiting: Update | null = null;
  async function lookForUpdate(force = false) {
    const r = await checkForUpdate(force);
    if (r.state !== 'offline') waiting = r.state === 'new' ? r.update : null;
    if (menu.visible) refreshMenu();
    return r.state;
  }
  /** Opens by itself only on the main menu, never over a level, and once per version. */
  function offerUpdate() {
    if (!waiting || hurryStreet || !menu.visible || Overlay.anyOpen || guide.isOpen || updatePanel.visible) return;
    if (!wasPutOff(waiting.version)) updatePanel.show(waiting);
  }
  const autoUpdate = () => { if (settings.updates) void lookForUpdate().then(offerUpdate); };

  function toHome() { leaveHud(); home.show(homeInfo()); }

  function toMap() {
    leaveHud();
    const at = now.kind === 'chapter' ? now : frontier();
    const chapters: ChapterInfo[] = CHAPTERS.map((c, k) => ({
      name: c.name,
      theme: themeFor(c.theme),
      locked: chapterOpen(k) ? undefined : `Solve ${gateAfter(k - 1) - solvedIn(k - 1)} more in ${CHAPTERS[k - 1].name} to open ${c.name}`,
      stones: c.levels.map((l, i) => ({
        id: l.id, index: i, name: l.name, medals: progress.levels[l.id]?.medals ?? null,
        unlocked: unlocked(k, i), current: k === at.chapter && i === at.index, newTile: newTileLabel(l.id),
      })),
    }));
    map.show(chapters, { chapter: at.chapter, index: at.index });
  }
  function toMyLevels() { leaveHud(); myLevels.show(progress.custom); }
  function toEditor(def?: LevelDef, id?: string) { leaveHud(); editor.open(def, id); }

  /** Back to wherever this level was opened from. */
  function leaveLevel() {
    if (now.kind === 'chapter') toMap();
    else if (now.kind === 'custom') toMyLevels();
    else if (now.kind === 'test') { leaveHud(); editor.resume(); } // its undo history and view are still there
    else toMenu();
  }

  function nextLevel() {
    if (now.kind !== 'chapter') { leaveLevel(); return; }
    const { chapter, index } = now;
    const after = CHAPTERS[chapter].levels.map((_, k) => k).filter((k) => k > index && unlocked(chapter, k));
    // The next level you can actually play: the next unsolved open one, else the next open one.
    const next = after.find((k) => !isSolved(CHAPTERS[chapter].levels[k].id)) ?? after[0];
    if (next !== undefined) void start(chapterTarget(chapter, next), { leaveFirst: true });
    else if (chapter + 1 < CHAPTERS.length && chapterOpen(chapter + 1)) void start(chapterTarget(chapter + 1, 0), { leaveFirst: true });
    else toMap();
  }

  function pauseLevel(ask = false) {
    if (hurryStreet) { hurryStreet(); return; }
    if (game.landing) return;
    if (ui.resultUp) { leaveLevel(); return; }
    game.enabled = false;
    pause.show(now.def.name, { confirmLeave: ask || settings.confirmLeave, ask });
  }
  const openSettings = () => { game.enabled = false; settingsPage.show(settings, { version: __APP_VERSION__ }); };
  const openGuide = () => { if (guide.isOpen) return; game.enabled = false; guide.open(); };

  // ---------------------------------------------------------------- home-made levels

  function saveCustom(name: string, code: string, par: number, id?: string): CustomLevel {
    const skins = openSkins();
    let l = progress.custom.find((x) => x.id === id);
    if (l) {
      if (l.code !== code) {
        delete l.best; // a changed level is a new puzzle
        if (loadSession()?.ref === `custom:${l.id}`) clearSession();
      }
      Object.assign(l, { name, code, par });
    } else {
      l = { id: id ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, code, par, createdAt: new Date().toISOString() };
      progress.custom.unshift(l);
    }
    award(null, skins);
    save();
    return l;
  }

  /** Keep a shared level in My levels (once) and play it. False if the code is no good. */
  function playCode(code: string): boolean {
    const def = decodeLevel(code);
    if (!def) return false;
    const clean = encodeLevel(def);
    const old = progress.custom.find((x) => x.code === clean);
    const t = customTarget(old ?? { id: '', name: def.name, code: clean });
    if (!t) return false;
    const l = old ?? saveCustom(t.def.name, clean, t.def.par);
    open({ ...t, ref: `custom:${l.id}` });
    return true;
  }

  /** A shared link (…/#play=BRK1-…) opens straight into its level. */
  function playLink(): boolean {
    const code = /^#play=(.+)$/.exec(location.hash)?.[1];
    if (!code) return false;
    history.replaceState(null, '', location.pathname + location.search);
    if (playCode(decodeURIComponent(code))) return true;
    toasts.push({ title: 'That level link doesn’t work', text: 'Part of it may be missing' });
    return false;
  }

  let reminded = false;
  /** The player came in by tapping the daily reminder: today's puzzle, over whatever was open. */
  function openReminded() {
    if (ui.screen === 'title') { reminded = true; return; } // the first tap starts the sound, and opens it (onBegin)
    // Not over a badge, a gift or the ending, nor over work that isn't saved. The menu marks the daily anyway.
    if (hurryStreet || game.landing || editor.visible || updatePanel.visible || !playableDailies().length) return;
    const go = () => {
      if (guide.isOpen) guide.close();
      for (let i = 0; i < 9 && Overlay.anyOpen; i++) Overlay.closeTop();
      open(dailyTarget(dailyRef()));
    };
    if (photo.active) photo.back();
    if (home.visible) void home.hide().then(go);
    else go();
  }

  async function share(text: string) {
    if (isNative && await shareTextNative(text) !== 'failed') return;
    try {
      if (navigator.share) { await navigator.share({ text }); return; }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return; // closed on purpose
    }
    try {
      await navigator.clipboard.writeText(text);
      toasts.push({ title: 'Copied', text: 'Paste it anywhere' });
    } catch { toasts.push({ title: 'Couldn’t copy', text }); }
  }

  // ---------------------------------------------------------------- build the screens

  const ui = new Ui(root, {
    onBegin: () => { sound.unlock(); sound.startPad(); if (reminded && playableDailies().length) open(dailyTarget(dailyRef())); else if (!playLink()) { if (Object.keys(progress.levels).length || loadSession()) toMenu(); else void start(chapterTarget(0, 0)!); } greetRestored(); greetWardrobe(); },
    onBack: () => { if (game.landing) return; if (settings.confirmLeave && !ui.resultUp && game.timeline() > 0) pauseLevel(true); else leaveLevel(); },
    onPause: () => pauseLevel(),
    onUndo: () => game.undo(),
    onScrubStart: () => {
      const n = game.timeline();
      if (!n || game.debug().busy()) return;
      game.scrubTo(n); // locks input
      scrubber.open(n, n);
    },
    onSwitch: () => game.move('T'),
    onRestart: () => { game.restart(); game.enabled = true; director.start(now.ref); },
    onHint: () => { game.hintTier(); },
    onNext: nextLevel,
    onReplay: () => { void start(now, { leaveFirst: true }); },
    onWatch: () => {
      const g = game;
      void g.watchSolution().then(() => { if (game === g && ui.screen === 'hud') ui.reshowResult(); });
    },
    onShare: (text) => { void share(text); },
    onGuide: openGuide,
  }, stage.renderer);
  const menu = new Menu(root, {
    onContinue: () => { const s = loadSession(); open((s && findTarget(s.ref)) ?? frontier()); },
    onPlay: () => open(frontier()),
    onChapters: toMap,
    onDaily: () => {
      // Today's puzzle; once that is done, the newest one from the past week still unsolved.
      const days = playableDailies();
      open(dailyTarget(days.find((r) => !(dailyDate(r) in progress.daily.results)) ?? days[0]));
    },
    onHome: toHome,
    onCreate: toMyLevels,
    onSettings: openSettings,
    onStats: () => stats.show(progress, CHAPTERS.map((c) => ({ name: c.name, levels: c.levels }))),
    onAchievements: () => { seenAchievements = Object.keys(progress.achievements).length; badges.show(progress); },
    onWardrobe: () => wardrobe.show(progress, settings.skin, settings.trail ? settings.trailStyle : null),
    onGuide: openGuide,
  });
  const names = new NamePrompt(root);
  const home: Home = new Home(root, stage, {
    onBack: () => { void home.hide().then(toMenu); },
    onRename: (name) => { progress.brickName = name; save(); },
    onWatchEnding: () => { void home.hide(true).then(() => ending(true)).then(() => home.show(homeInfo())); },
  });
  const map = new ChapterMap(root, { onPick: (c, i) => open(chapterTarget(c, i)), onBack: toMenu });
  const myLevels = new MyLevels(root, {
    onNew: () => toEditor(),
    onEdit: (l) => { const def = decodeLevel(l.code); if (def) toEditor({ ...def, name: l.name }, l.id); },
    onPlay: (l) => { const t = customTarget(l); if (t) open(t); else toasts.push({ title: 'This level can’t be played', text: 'Open it in the editor to fix it' }); },
    onDelete: (id) => {
      progress.custom = progress.custom.filter((l) => l.id !== id);
      if (loadSession()?.ref === `custom:${id}`) clearSession();
      save();
      myLevels.show(progress.custom);
    },
    onCode: playCode,
    onClose: toMenu,
  });
  const editor = new Editor(root, {
    onSave: ({ id, name, def, par }) => { saveCustom(name, encodeLevel({ ...def, name }), par, id); },
    onPlayTest: (def) => { // the editor has hidden itself; an unsolvable level may be tried too
      const s = solve(parseLevel(def));
      void start({
        ref: 'test', kind: 'test', chapter: -1, index: 0, label: 'Test', theme: 'mustard',
        def: { ...def, par: Math.max(0, s.par), solution: s.moves, shortest: s.shortest },
      });
    },
    onClose: toMyLevels,
  });

  const pad = new Pad(root, { onPress: (d) => { haptic('tick'); game.press(d); } });
  stage.bottomInset = () => pad.covers();
  const scrubber = new Scrubber(root, {
    onScrub: (i) => game.scrubTo(i), onCommit: () => game.commitScrub(), onCancel: () => game.cancelScrub(),
  });
  const pause = new PauseSheet(root, {
    onResume: resumePlay,
    onRestart: () => { game.restart(); resumePlay(); director.start(now.ref); },
    onHint: () => { resumePlay(); game.hintTier(); },
    onGuide: openGuide,
    onPhoto: () => { game.enabled = false; director.stop(); photo.open(); },
    onSettings: openSettings,
    onLeave: leaveLevel,
  });
  const settingsPage = new SettingsPage(root, {
    onChange: changeSettings,
    onExport: () => exportCode(progress, settings),
    onImport: (code) => {
      const r = importCode(code);
      if (!r) return false;
      const fresh = !Object.keys(progress.levels).length; // a new phone takes the settings too
      replaceAll({ settings: fresh ? r.settings : settings, progress: mergeProgress(progress, r.progress) });
      return true;
    },
    onSaveCopy: () => shareFile(exportCode(progress, settings), `bricked-${new Date().toISOString().slice(0, 10)}.txt`),
    onRemind: allowReminders,
    onReset: () => { clearSession(); void resetAll().then(replaceAll); },
    onClose: () => { settingsPage.hide(); resumePlay(); },
    onCheckUpdate: async () => {
      const state = await lookForUpdate(true);
      if (state === 'new' && settingsPage.visible) updatePanel.show(waiting!);
      return state;
    },
  });
  const updatePanel = new UpdatePanel(root, {
    onSwitch: () => keepAll(),
    onGetApp: (version) => { window.open(`https://github.com/Sayandeep1013/Bricked/releases/tag/v${version}`, '_blank'); },
    onClose: () => { if (menu.visible) refreshMenu(); },
  });
  const stats = new StatsPage(root, { onClose: () => stats.hide() });
  const badges = new BadgeBook(root, stage, { onBack: () => { badges.hide(); if (menu.visible) refreshMenu(); } });
  const wardrobe = new Wardrobe(root, {
    onPick: (skin) => changeSettings({ ...settings, skin }),
    onPickTrail: (trailStyle) => changeSettings({ ...settings, trailStyle, trail: true }),
    onClose: () => wardrobe.hide(),
  });
  const photo = new PhotoMode(root, () => stage, {
    level: () => now.ref.replace(':', '-'),
    onShutter: () => sound.shutter(),
    onSaved: () => { const skins = openSkins(); progress.photos++; award(null, skins); save(); },
    onClose: resumePlay,
  });
  const toasts = new Toasts(root);
  const guide = new Guide(document.body);
  const coach = new Coach(root);
  const director = new CoachDirector(coach, () => ({
    screenOfBody: () => game.screenOfBody(),
    screenDir: (d) => game.screenDir(d),
    screenOfCell: (c, h = 0.45) => { const p = stage.screenPoint(new THREE.Vector3(c[0], h, c[1])); return { x: p.x, y: p.y }; },
  }));

  /** The saved data was replaced as a whole (an import or a reset): start over from it. */
  function replaceAll(d: { settings: SettingsV2; progress: ProgressV2 }) {
    ({ settings, progress } = d);
    seenAchievements = Object.keys(progress.achievements).length;
    clearSession(); // it belonged to the old progress
    if (Object.keys(progress.levels).length) keepDates();
    void saveProgress(progress);
    void saveSettings(settings);
    applySettings();
    load(frontier());
    toMenu();
    settingsPage.show(settings, { version: __APP_VERSION__ }); // already open: shows the new values
  }

  // ---------------------------------------------------------------- start up

  installPress();
  applySettings();
  if (Object.keys(progress.levels).length) keepDates(); // a save from before the street has none yet
  // Behind the title: the level in progress, or the first unsolved one, idling.
  const last = loadSession();
  const lastTarget = last?.moves ? findTarget(last.ref) : null;
  load(lastTarget ?? frontier(), lastTarget ? last! : undefined);
  ui.tip(null);

  /** The app may be killed at any moment once it is hidden: keep everything. */
  const keepAll = () => {
    const at = now.kind === 'test' ? null : game.snapshot();
    if (at?.moves && ui.screen === 'hud') keepSession(at);
    void saveSettings(settings);
    void refreshReminders(settings, progress);
  };
  await setupNative(
    () => {
      if (photo.active) { photo.back(); return true; }
      if (guide.isOpen) { guide.close(); return true; }
      if (Overlay.closeTop()) return true;
      if (hurryStreet) { hurryStreet(); return true; }
      if (editor.visible) { editor.back(); return true; }
      if (myLevels.back()) return true;
      if (map.visible) { toMenu(); return true; }
      if (ui.screen === 'hud') { pauseLevel(); return true; }
      return false; // title and main menu: leave the app
    },
    () => { keepAll(); sound.suspend(true); },
    () => { sound.suspend(false); autoUpdate(); },
  );
  autoUpdate();
  onReminderTap(openReminded);
  // Permission taken away, or a new phone that never gave it: the switch should say what is true.
  if (settings.reminder && canRemind && !(await mayRemind())) changeSettings({ ...settings, reminder: false });
  else void refreshReminders(settings, progress);

  // Audio may be interrupted (calls, other apps): any later touch or key resumes it. Safe to repeat.
  const wake = () => sound.unlock();
  window.addEventListener('pointerdown', wake, { passive: true });
  window.addEventListener('keydown', wake);

  let lastFrame = performance.now();
  let frame = 0;
  let timeScale = 1;
  let guideWasOpen = false;
  let started = false;
  /** The first frame is drawn, so this version works: keep it, and say so if it is new (GAME_PLAN §30). */
  async function settleUpdate() {
    if (!canUpdate) return;
    const { updated, undone } = await updater.ready().catch(() => ({ updated: undefined, undone: undefined }));
    if (updated) toasts.push({ title: `Bricked ${updated}`, text: 'Fresh from the kiln. You’re up to date.' });
    if (undone) {
      putOff(undone); // no nagging: Check now still offers it
      toasts.push({ title: `Bricked ${undone} didn’t start`, text: 'Your old version is back, nothing lost.' });
    }
  }
  // A level link pasted into a tab that already has the game open.
  window.addEventListener('hashchange', () => { if (ui.screen !== 'title') playLink(); });
  document.addEventListener('visibilitychange', () => { lastFrame = performance.now(); if (document.hidden) keepAll(); });
  stage.renderer.setAnimationLoop((at: number) => {
    // On menus the board only idles behind a panel: half rate saves a phone's battery.
    const lively = ui.screen === 'hud' || guide.isOpen || photo.active || editor.visible || wardrobe.visible || !!stage.overlay;
    if (!lively && (++frame & 1)) return;
    const dt = Math.min((at - lastFrame) / 1000, 0.1) * timeScale;
    lastFrame = at;
    updateTweens(dt);
    game.update(dt);
    if (guideWasOpen && !guide.isOpen) resumePlay();
    guideWasOpen = guide.isOpen;
    if (game.enabled && ui.screen === 'hud' && !guide.isOpen) director.idle(dt);
    // The editor covers the screen with a stage of its own.
    stage.overlay?.update(dt);
    if (!editor.visible) stage.render();
    if (!started) { started = true; void settleUpdate(); }
  });
  registerPwa();
  // The street takes a moment to build: do it while the title waits for a tap.
  setTimeout(() => { if (!stage.overlay) streetFor(streetState()); }, 1500);

  if (HOOKS) {
    const go = (ref: string | number) => {
      const t = typeof ref === 'number' ? chapterTarget(0, ref) : ref.startsWith('daily') ? dailyTarget(ref) : findTarget(ref);
      if (!t) return;
      hideScreens();
      load(t);
      ui.hideResult();
      ui.show('hud');
      tune();
      game.enabled = true;
    };
    Object.assign(window, {
      __load: go,
      __app: {
        remind: openReminded,
        progress: () => progress, settings: () => settings, set: (s: Partial<SettingsV2>) => changeSettings({ ...settings, ...s }),
        menu: toMenu, map: toMap, levels: toMyLevels, edit: toEditor, code: playCode,
      },
      __anim: { active: activeTweens, get timeScale() { return timeScale; }, set timeScale(v: number) { timeScale = v; } },
    });
  }
}

void main();
