// Run with Playwright against the dev server. Saves the Play Store banner (1024 × 500, no transparency).
async (page) => {
  const OUT = 'D:/Projects/Bricked/media/store/', W = 1024, H = 500;
  await page.addInitScript(() => { window.WebSocket = class extends EventTarget { constructor() { super(); this.readyState = 0; } send() {} close() {} }; });
  await page.setViewportSize({ width: 1390, height: H }); await page.bringToFront();
  await page.goto('http://localhost:5173/tools/media/index.html');
  await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
  for (const [file, theme, dusk, ink] of [['feature-graphic', 'mustard', true, '#FFF1D0'], ['feature-graphic-day', 'mustard', false, '#3B3208']]) {
    // The street stands in the middle of a wider picture; cutting the right side off leaves room for the name on the left.
    await page.evaluate(([theme, dusk]) => window.street({ theme, house: 'all', dusk, w: 1390, h: 500 }), [theme, dusk]);
    await page.evaluate(async (ink) => {
      await document.fonts.load('600 40px Outfit');
      const d = document.createElement('div');
      d.style.cssText = `position:fixed;left:48px;top:0;height:500px;display:grid;align-content:center;gap:14px;color:${ink};font-family:Outfit;font-weight:600`;
      d.innerHTML = `<div style="display:flex;align-items:center;font-size:63px;letter-spacing:.1em;line-height:1">BR<svg viewBox="0 0 36 64" height="55" style="margin:0 .09em 0 0"><path d="M18 0 36 10 18 20 0 10Z" fill="#F27059"/><path d="M0 10 18 20V64L0 54Z" fill="#D8412F"/><path d="M36 10 18 20V64L36 54Z" fill="#A92C22"/></svg>CKED</div><div style="font-size:23px;letter-spacing:.01em">Tip it, roll it, stand it home.</div>`;
      document.body.append(d);
    }, ink);
    await page.screenshot({ path: `${OUT}${file}.png`, clip: { x: 0, y: 0, width: W, height: H } });
  }
}
