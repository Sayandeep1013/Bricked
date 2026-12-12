import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/600.css';
import './ui/style.css';
import { LEVELS } from '../levels';
import { Game } from './app/game';
import {
  type Settings, loadProgress, loadSettings, saveProgress, saveSettings, setHaptics, setupNative,
} from './app/platform';
import { activeTweens, setReducedMotion, updateTweens } from './anim/motion';
import { sound } from './audio/sound';
import { addInto, emptyCounters } from './core/counters';
import { parseLevel } from './core/level';
import { Stage } from './render/scene';
import * as THREE from 'three';
import { Ui } from './ui/hud';
import { Guide, type Topic, topicsFor } from './ui/guide';
import { TOPICS } from './ui/guideTopics';
import { Coach, CoachDirector } from './ui/coach';

LEVELS.forEach(parseLevel); // fail fast on a broken level

/** While we check levels in the game, every level is open in dev builds (and with ?all). */
const ALL_OPEN = import.meta.env.DEV || location.search.includes('all');

/** New-tile cards are shown once per topic (and are always in the guide). */
const SEEN_KEY = 'bricked.topics';
const seenTopics = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]')); } catch { return new Set(); } };
const markSeen = (t: Topic[]) => { const s = seenTopics(); t.forEach((x) => s.add(x)); try { localStorage.setItem(SEEN_KEY, JSON.stringify([...s])); } catch { /* private mode */ } };
const newTileLabel = (id: string) => { const t = topicsFor(id); return t.length ? TOPICS[t[t.length - 1]].title : undefined; };

async function main() {
  const [settings, progress] = await Promise.all([loadSettings(), loadProgress()]);
  progress.stats ??= {};
  progress.totals = { ...emptyCounters(), ...progress.totals };
  const stage = new Stage(document.getElementById('stage') as HTMLCanvasElement);
  let game: Game;

  const applySettings = (s: Settings) => {
    sound.setMuted(!s.sound);
    sound.setMusic(s.music);
    setHaptics(s.haptics);
    setReducedMotion(s.reduceMotion);
  };
  applySettings(settings);

  // Levels unlock in order, and the next two are always open (GAME_PLAN §7).
  const firstUnsolved = () => { const i = LEVELS.findIndex((l) => !(l.id in progress.solved)); return i < 0 ? LEVELS.length : i; };
  // Open: every solved level, plus the first two unsolved ones (so one stuck level never walls you in).
  const unlocked = (i: number) => {
    if (ALL_OPEN || LEVELS[i].id in progress.solved) return true;
    return LEVELS.slice(0, i).filter((l) => !(l.id in progress.solved)).length < 2;
  };
  const allSolved = () => LEVELS.every((l) => l.id in progress.solved);
  let current = Math.min(firstUnsolved(), LEVELS.length - 1);
  const tiles = () => LEVELS.map((l, i) => ({
    id: l.id, name: l.name, par: l.par, best: progress.solved[l.id] ?? null, unlocked: unlocked(i), newTile: newTileLabel(l.id),
  }));
  const refreshTotals = () => ui.setTotals(
    progress.totals, Object.keys(progress.solved).length,
    LEVELS.filter((l) => (progress.solved[l.id] ?? Infinity) <= l.par).length, LEVELS.length,
  );
  const toLevels = () => { director.stop(); game.enabled = false; ui.renderLevels(tiles(), current); refreshTotals(); ui.show('levels'); };

  // The guide pauses the game while it is open; the frame loop resumes it.
  let pausedByGuide = false;
  const openGuide = () => {
    if (guide.isOpen) return;
    pausedByGuide = game.enabled;
    game.enabled = false;
    guide.open();
  };

  /** Load a level and hand it to the player: intro title, then any new-tile cards, then play. */
  let switching = false;
  async function startLevel(i: number, leaveFirst: boolean) {
    if (switching) return;
    switching = true;
    director.stop();
    // A cancelled tween never resolves its promise: never let that wedge level switching.
    if (leaveFirst) await Promise.race([game.leave(), new Promise((r) => setTimeout(r, 900))]);
    switching = false;
    if (leaveFirst && ui.screen !== 'hud') return; // Back was pressed while the old level left
    // Picking the level you just backed out of resumes it rather than throwing the attempt away.
    const resume = !leaveFirst && i === current && game && !game.debug().won() && game.debug().moves() > 0;
    if (!resume) load(i);
    ui.show('hud');
    if (resume) { game.enabled = true; director.start(LEVELS[i].id); return; }
    const level = LEVELS[i];
    const fresh = topicsFor(level.id).filter((t) => !seenTopics().has(t));
    const g = game;
    const play = () => {
      game.enabled = true;
      ui.levelIntro(i, level.name, newTileLabel(level.id));
      // The title card first, then the caption and the coach, so they never all land in one frame.
      setTimeout(() => {
        if (game !== g || ui.screen !== 'hud') return;
        ui.tip(level.caption ?? null);
        director.start(level.id);
      }, 1300);
    };
    if (fresh.length) {
      guide.introduce(fresh, () => { markSeen(fresh); if (ui.screen === 'hud') play(); });
    } else play();
  }

  const ui = new Ui(document.getElementById('ui')!, settings, {
    onBegin: () => { sound.unlock(); sound.startPad(); toLevels(); },
    onPick: (i) => { void startLevel(i, false); },
    onBack: toLevels,
    onUndo: () => game.undo(),
    onRestart: () => { game.restart(); game.enabled = true; director.start(LEVELS[current].id); },
    onHint: () => game.hint(),
    onNext: () => {
      // The next level you can actually play: the next unsolved open one, else the next open one.
      const after = LEVELS.map((_, k) => k).filter((k) => k > current && unlocked(k));
      const next = after.find((k) => !(LEVELS[k].id in progress.solved)) ?? after[0];
      if (next !== undefined) void startLevel(next, true); else toLevels();
    },
    onReplay: () => { void startLevel(current, true); },
    onGuide: openGuide,
    onSettings: (s) => { Object.assign(settings, s); applySettings(s); void saveSettings(s); },
  });
  const guide = new Guide(document.body);
  const coach = new Coach(document.getElementById('ui')!);
  const director = new CoachDirector(coach, () => ({
    screenOfBody: () => game.screenOfBody(),
    screenDir: (d) => game.screenDir(d),
    screenOfCell: (c, h = 0.45) => { const p = stage.screenPoint(new THREE.Vector3(c[0], h, c[1])); return { x: p.x, y: p.y }; },
  }));

  function load(i: number) {
    game?.dispose();
    current = i;
    const level = LEVELS[i];
    ui.setLevel(i, level.name, level.par);
    game = new Game(stage, level, {
      onWin: (c, moves) => {
        const best = progress.solved[level.id];
        progress.solved[level.id] = best === undefined ? moves : Math.min(best, moves);
        addInto((progress.stats[level.id] ??= emptyCounters()), c);
        addInto(progress.totals, c);
        void saveProgress(progress);
        game.enabled = false; // the card is up: keys and swipes must not reach the finished level
        ui.showResult(moves, level.par, c, allSolved() && best === undefined, best ?? null);
      },
      onMoves: (m) => ui.setMoves(m),
      onHintAvailable: (on) => ui.setHint(on),
      onStuck: (on) => ui.setStuck(on),
      onTip: (t) => ui.tip(t),
      onEvent: (e) => { director.event(e); if (e.t === 'fall') director.fell(); },
    }, { classic: settings.classic, firstLevel: i === 0 });
    if (import.meta.env.DEV || location.search.includes('test')) {
      Object.assign(window, { __bricked: game.debug(), __game: game, __load: load });
    }
  }

  // The title sits over the first unsolved level, idling.
  load(current);
  ui.tip(null);

  await setupNative(
    () => {
      if (guide.isOpen) { guide.close(); return true; }
      if (ui.settingsOpen) { ui.openSettings(false); return true; }
      if (ui.screen === 'hud') { toLevels(); return true; }
      return false;
    },
    () => sound.suspend(true),
    () => sound.suspend(false),
  );

  // Audio may be interrupted (calls, other apps): any later touch or key resumes it. Safe to repeat.
  const wake = () => sound.unlock();
  window.addEventListener('pointerdown', wake, { passive: true });
  window.addEventListener('keydown', wake);

  let last = performance.now();
  let frame = 0;
  let timeScale = 1;
  document.addEventListener('visibilitychange', () => { last = performance.now(); });
  stage.renderer.setAnimationLoop((now: number) => {
    // On menus the board only idles behind a blurred panel: half rate saves a phone's battery.
    if (ui.screen !== 'hud' && !guide.isOpen && (++frame & 1)) return;
    const dt = Math.min((now - last) / 1000, 0.1) * timeScale;
    last = now;
    updateTweens(dt);
    game.update(dt);
    if (pausedByGuide && !guide.isOpen) { pausedByGuide = false; if (ui.screen === 'hud') game.enabled = true; }
    if (game.enabled && ui.screen === 'hud' && !guide.isOpen) director.idle(dt);
    stage.render();
  });

  if (import.meta.env.DEV) {
    Object.assign(window, { __anim: { active: activeTweens, get timeScale() { return timeScale; }, set timeScale(v: number) { timeScale = v; } } });
  }
}

void main();
