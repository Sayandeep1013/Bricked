// Run with Playwright against the dev server. Saves the README's screenshots (docs/screenshots, 800 × 1720)
// and the Play Store's (media/store, 1080 × 1920).
async (host) => {
  const ROOT = 'D:/Projects/Bricked/', errs = [];
  /** The eight for the store (its limit); the README has them all. */
  const STORE = ['01-menu', '03-thin-ice', '04-high-tide', '09-wardrobe', '11-night', '13-street', '14-badges', '15-badge'];
  const FORMATS = [['docs/screenshots/', 400, 860, 2], ['media/store/', 360, 640, 3]];
  for (const [dir, width, height, deviceScaleFactor] of FORMATS) {
    const context = await host.context().browser().newContext({ viewport: { width, height }, deviceScaleFactor });
    const page = await context.newPage(), wait = (ms) => page.waitForTimeout(ms);
    page.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
    await page.addInitScript(() => { window.WebSocket = class extends EventTarget { constructor() { super(); this.readyState = 0; } send() {} close() {} }; });
    await page.bringToFront();
    await page.goto('http://localhost:5173/'); await page.evaluate(() => localStorage.clear()); await page.reload(); await wait(2500);
    await page.addStyleTag({ content: '*::-webkit-scrollbar { display: none }' }); await page.mouse.click(width / 2, height / 2); await wait(1200);
    // A player some way in: Mustard finished, most of Coral and Mint.
    const played = (counts, best) => page.evaluate(async ([counts, best]) => {
      const { CHAPTERS } = await import('/levels/index.ts'), p = __app.progress();
      p.levels = {}; p.brickName = 'Clayton'; p.began = '2026-11-02'; p.finished = { 1: '2026-11-09', 2: '2026-11-21', 3: '2026-12-01', 4: '2026-12-10' };
      for (const a of ['first-roll', 'lemming', 'speed-brick', 'glassblower', 'night-owl', 'cutting-the-mustard']) p.achievements[a] = '2026-11-20T10:00:00.000Z';
      CHAPTERS.forEach((c, k) => c.levels.slice(0, counts[k]).forEach((l, i) => { p.levels[l.id] = { best: l.par, medals: { solved: true, par: best || i % 4 !== 3, flawless: best || i % 3 === 0 } }; }));
    }, [counts, best]);
    const set = (s) => page.evaluate((s) => __app.set(s), s);
    const shot = async (name) => {
      if (dir.includes('store') && !STORE.includes(name)) return;
      await page.screenshot({ path: `${ROOT}${dir}${name}.jpg`, type: 'jpeg', quality: 92 });
    };
    const board = async (id, moves) => {
      await page.evaluate((id) => __load(id), id); await wait(2600);
      const sol = await page.evaluate(async (id) => (await import('/levels/index.ts')).CHAPTERS.flatMap((c) => c.levels).find((l) => l.id === id).solution, id);
      for (let k = 0; k < (moves < 0 ? sol.length + moves : moves); k++) { for (let t = 0; t < 200; t++) { const q = await page.evaluate(() => [__game.timeline(), __bricked.busy()]); if (q[0] >= k && !q[1]) break; await wait(30); } await page.evaluate((m) => __game.move(m), sol[k]); await wait(60); }
      await wait(1500);
      return sol;
    };
    const menu = async () => { await page.evaluate(() => __app.menu()); await wait(1200); };
    const open = async (m) => { await menu(); await page.evaluate((m) => document.querySelector(`.menu [data-m="${m}"]`).click(), m); await wait(2200); };

    await set({ theme: 'auto', skin: 'terracotta', trail: true, trailStyle: 'dust' });
    await played([15, 12, 9, 0], false);
    await board('C01', 0); await menu(); await shot('01-menu');
    await page.evaluate(() => __app.map()); await wait(1500); await shot('02-map');
    await board('L06', 4); await shot('03-thin-ice');
    await board('C12', 9); await shot('04-high-tide');
    await board('L13', 8); await shot('05-two-hands');
    await open('guide'); await shot('06-tile-guide'); await page.keyboard.press('Escape'); await wait(600);
    await open('settings'); await shot('08-settings'); await page.keyboard.press('Escape'); await wait(600);
    await set({ skin: 'toast' }); await open('wardrobe'); await shot('09-wardrobe'); await page.keyboard.press('Escape'); await wait(900); await set({ skin: 'terracotta' });
    await page.evaluate(() => __app.edit()); await wait(2000); await shot('10-editor'); await page.keyboard.press('Escape'); await wait(900); await menu();
    await played([15, 12, 15, 14], true); await board('N06', 10); await shot('11-night');
    await board('M15', 12); await shot('12-mint');
    await played([15, 12, 15, 15], true); await open('home'); await wait(4000); await shot('13-street'); await page.keyboard.press('Escape'); await wait(900);
    await open('achievements'); await shot('14-badges'); await page.keyboard.press('Escape'); await wait(900);
    // A win: the badge with its crown, then the card.
    await played([15, 12, 4, 0], false);
    const sol = await board('M05', -1);
    await page.evaluate((m) => __game.move(m), sol[sol.length - 1]);
    for (let t = 0; t < 120; t++) { if (await page.evaluate(() => document.querySelector('.cer-word')?.textContent === 'Flawless')) break; await wait(50); }
    await wait(650); await shot('15-badge');
    for (let t = 0; t < 120; t++) { if (await page.evaluate(() => document.querySelector('#ui').dataset.result !== undefined)) break; await wait(100); }
    await wait(1600); await shot('07-level-complete');
    await context.close();
  }
  return errs;
}
