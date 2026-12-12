# Pictures of Bricked

Finished pictures for the README, the Play Store page and anything else. All of them are drawn by the
game's own code, so they always match what players see.

| Folder | What | Size |
|---|---|---|
| `badges/` | All 80 badges, one per file, on a transparent background: `levels/`, `crests/`, `rosettes/` and the Head Brick. The big ones also at par and with the crown | 1024 × 1024 PNG |
| `street/` | Each finished house, the cottage at 20, 50 and 80 percent, and the whole street in every theme and at dusk | 2000 × 2000 and 3840 × 2160 JPEG |
| `skins/` | The six newer skins and the six trails, side by side in Mustard and Night | PNG sheets |
| `store/` | For Google Play: the banner (evening, and a daytime one) and eight phone screenshots | 1024 × 500 PNG and 1080 × 1920 JPEG |
| `sheets/` | The badge family, the buttons, and the street in the game | PNG sheets |

The app icon is in `assets/` and `public/icons/`, and the README's screenshots are in `docs/screenshots/`.

## Making them again

`badges/` and `street/` come from `tools/media/`. Start the dev server (`npm run dev`), then run the
function in `tools/media/shoot.js` with Playwright. It overwrites the files here and
finds every level and achievement by itself. `banner.js` makes the banners, and
`screens.js` the phone screenshots here and in `docs/screenshots/`. The sheets were put together by hand.

Do this again whenever a badge, a house or a level's name changes.

## What Google Play asks for

| | Size | Format |
|---|---|---|
| App icon | 512 × 512 | PNG, up to 1 MB |
| Feature graphic | 1024 × 500 | JPEG, or PNG without transparency |
| Phone screenshots | 1080 × 1920 is the safe size; 2 to 8 of them | JPEG, or PNG without transparency |

- Use screenshots at 1080 × 1920. Tall phones take longer ones, which Google may refuse.
- Nothing with transparency can go up as it is: put a badge on a plain background first.
- Check the [current rules](https://support.google.com/googleplay/android-developer/answer/9866151) before uploading.
