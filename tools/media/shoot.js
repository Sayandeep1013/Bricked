// Run with Playwright against the dev server (it is one function taking a page). Saves into media/.
async (page) => {
  const OUT = 'D:/Projects/Bricked/media/', URL = 'http://localhost:5173/tools/media/index.html';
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
  // Only finished pictures with a final name. Still to add: the Coral and Mint crests, and Mint's and Night's levels.
  const badges = [
    ['head-brick', 'head', 'brick-by-brick', 'Brick by Brick', 0, 1], ['head-brick-flawless', 'head', 'brick-by-brick', 'Brick by Brick', 0, 3],
    ['crest-mustard', 'crest', 'cutting-the-mustard', 'Mustard', 0, 1], ['crest-night', 'crest', 'night-shift', 'Night', 3, 1],
    ['keystone-solved', 'captain', 'L15', 'Keystone', 0, 1], ['keystone-par', 'captain', 'L15', 'Keystone', 0, 2], ['keystone-flawless', 'captain', 'L15', 'Keystone', 0, 3],
    ['high-tide', 'captain', 'C12', 'High Tide', 1, 1], ['the-long-way-round', 'house', 'L03', 'The Long Way Round', 0, 1],
    ['glass', 'class', 'L05', 'Glass', 0, 1], ['first-bridge', 'class', 'L07', 'First Bridge', 0, 1], ['sandcastle', 'class', 'C01', 'Sandcastle', 1, 1],
    ['rosette-rolling-stone', 'rosette', 'rolling-stone', 'Rolling Stone', 0, 1], ['rosette-hat-trick', 'rosette', 'hat-trick', 'Hat-trick', 0, 1], ['rosette-tourist', 'rosette', 'tourist', 'Tourist', 0, 1],
  ];
  for (const [file, rank, levelId, levelName, chapter, n] of badges) await take('badge', { rank, levelId, levelName, chapter, earned: won(n) }, 1024, `badges/${file}.png`);

  const houses = [['mustard', 'mustard-cottage'], ['coral', 'beach-house'], ['mint', 'greenhouse'], ['night', 'lighthouse']];
  for (let i = 0; i < houses.length; i++) await take('street', { theme: houses[i][0], house: i, w: 2000, h: 2000 }, 0, `street/${houses[i][1]}.jpg`);
  for (const laid of [0.2, 0.5, 0.8]) await take('street', { theme: 'mustard', house: 0, laid, w: 2000, h: 2000 }, 0, `street/cottage-${laid * 100}-percent.jpg`);
  for (const [theme] of houses) await take('street', { theme, house: 'all', w: 3840, h: 2160 }, 0, `street/street-${theme}.jpg`);
  await take('street', { theme: 'mustard', house: 'all', dusk: true, w: 3840, h: 2160 }, 0, 'street/street-dusk.jpg');
  return errs;
}
