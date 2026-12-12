// Run with Playwright against the dev server (it is one function taking a page). Saves into media/.
async (page) => {
  const OUT = 'D:/Projects/Bricked/media/', URL = 'http://localhost:5173/tools/media/index.html';
  const BADGES_ONLY = false; // the street and houses take longer
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 300)));
  // The dev server reloads pages on every saved file; a picture half way through must not be lost to that.
  await page.addInitScript(() => { window.WebSocket = class extends EventTarget { constructor() { super(); this.readyState = 0; } send() {} close() {} }; });
  await page.setViewportSize({ width: 600, height: 400 });
  await page.goto(URL);
  await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
  // Badges keep their transparency; everything else is a tenth of the size as a very good JPEG.
  const take = async (fn, arg, size, path) => {
    const [width, height] = fn === 'badge' ? [size, size] : [arg.w, arg.h];
    await page.setViewportSize({ width, height });
    await page.evaluate(([f, a, s]) => (f === 'badge' ? window.badge(a, s) : window.street(a)), [fn, arg, size]);
    await page.screenshot({ path: OUT + path, scale: 'css', ...(path.endsWith('.png') ? { omitBackground: true } : { type: 'jpeg', quality: 95 }) });
  };

  const won = (n) => ({ solved: true, par: n > 1, flawless: n > 2 });
  // Every badge as it is first won; and the better states where they make a good picture.
  const { levels, deeds } = await page.evaluate(async () => {
    const [{ CHAPTERS }, { ACHIEVEMENTS }, { rankOf }] = await Promise.all([import('/levels/index.ts'), import('/src/core/achievements.ts'), import('/src/render/badge.ts')]);
    return {
      levels: CHAPTERS.flatMap((c, k) => c.levels.map((l, i) => [l.id, l.name, rankOf(i, c.levels.length), k])),
      deeds: ACHIEVEMENTS.map((a) => [a.id, a.title]),
    };
  });
  const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const crests = [['cutting-the-mustard', 'Mustard'], ['beachcomber', 'Coral'], ['mint-condition', 'Mint'], ['night-shift', 'Night']];
  const named = crests.map(([id]) => id);
  const badges = [
    ['head-brick', 'head', 'brick-by-brick', 'Brick by Brick', 0, 1], ['head-brick-flawless', 'head', 'brick-by-brick', 'Brick by Brick', 0, 3],
    ...crests.flatMap(([id, name], k) => [[`crests/${slug(name)}`, 'crest', id, name, k, 1], [`crests/${slug(name)}-flawless`, 'crest', id, name, k, 3]]),
    ...levels.map(([id, name, rank, k]) => [`levels/${id}-${slug(name)}`, rank, id, name, k, 1]),
    ...levels.filter(([, , rank]) => rank === 'captain').flatMap(([id, name, rank, k]) => [[`levels/${id}-${slug(name)}-par`, rank, id, name, k, 2], [`levels/${id}-${slug(name)}-flawless`, rank, id, name, k, 3]]),
    ...deeds.filter(([id]) => !named.includes(id) && id !== 'brick-by-brick').map(([id, name]) => [`rosettes/${slug(name)}`, 'rosette', id, name, 0, 1]),
  ];
  for (const [file, rank, levelId, levelName, chapter, n] of badges) await take('badge', { rank, levelId, levelName, chapter, earned: won(n) }, 1024, `badges/${file}.png`);
  if (BADGES_ONLY) return errs;

  const houses = [['mustard', 'mustard-cottage'], ['coral', 'beach-house'], ['mint', 'greenhouse'], ['night', 'lighthouse']];
  for (let i = 0; i < houses.length; i++) await take('street', { theme: houses[i][0], house: i, w: 2000, h: 2000 }, 0, `street/${houses[i][1]}.jpg`);
  for (const laid of [0.2, 0.5, 0.8]) await take('street', { theme: 'mustard', house: 0, laid, w: 2000, h: 2000 }, 0, `street/cottage-${laid * 100}-percent.jpg`);
  for (const [theme] of houses) await take('street', { theme, house: 'all', w: 3840, h: 2160 }, 0, `street/street-${theme}.jpg`);
  await take('street', { theme: 'mustard', house: 'all', dusk: true, w: 3840, h: 2160 }, 0, 'street/street-dusk.jpg');
  return errs;
}
