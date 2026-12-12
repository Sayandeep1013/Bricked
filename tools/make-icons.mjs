// Renders the app icon and splash art (a red 1x1x2 brick standing on a mustard slab) to assets/*.png.
// `npm run icons` then feeds these to @capacitor/assets to produce every Android size.
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';

const C = {
  bg: '#E3DC4E', bgDark: '#D9CF3A',
  top: '#F7EE5C', left: '#E2CF2A', right: '#BFA81E', // the slab (mustard ground)
  brickTop: '#E2463A', brickLeft: '#D3261E', brickRight: '#A81C16',
  shadow: '#78640A',
};

/** Isometric projection of grid point (x, y, z) into a canvas around `o` at scale `s` (y is up). */
const iso = (o, s) => (x, y, z) => [o[0] + s * 0.866 * (x - z), o[1] + s * (0.5 * (x + z) - y)];
const pts = (list) => list.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
const poly = (list, fill, extra = '') => `<polygon points="${pts(list)}" fill="${fill}"${extra}/>`;

/** The three visible faces of the box [x0,x1] x [y0,y1] x [z0,z1]: top, left (z = z1) and right (x = x1). */
function box(P, [x0, x1], [y0, y1], [z0, z1], top, left, right) {
  return [
    poly([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], top),
    poly([P(x0, y1, z1), P(x1, y1, z1), P(x1, y0, z1), P(x0, y0, z1)], left),
    poly([P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1), P(x1, y0, z0)], right),
  ].join('');
}

/** Convex hull (monotone chain) of 2D points [x, z]. */
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const h = [];
    for (const q of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}

// Art spans x in [-1.905, 1.905] and y in [-2.5, 1.45] iso units, so it's centred at y = -0.525.
const CENTRE_Y = 0.525;

function art(cx, cy, s) {
  const P = iso([cx, cy + CENTRE_Y * s], s);
  const G = 1.1, T = 0.35, B = 0.5, H = 2;
  // Light from the left: the brick casts a clean parallelogram along the slab toward the right edge.
  const shift = [0.55, 0];
  const foot = [[-B, -B], [B, -B], [B, B], [-B, B]];
  const shadow = hull([...foot, ...foot.map(([x, z]) => [x + shift[0], z + shift[1]])]);
  return [
    box(P, [-G, G], [-T, 0], [-G, G], C.top, C.left, C.right),
    poly(shadow.map(([x, z]) => P(x, 0, z)), C.shadow, ' opacity="0.22"'),
    box(P, [-B, B], [0, H], [-B, B], C.brickTop, C.brickLeft, C.brickRight),
  ].join('');
}

const bgRect = (size, rx = 0) => `
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${C.bg}"/><stop offset="1" stop-color="${C.bgDark}"/></linearGradient></defs>
  <rect width="${size}" height="${size}" rx="${rx}" fill="url(#g)"/>`;

const svg = (size, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>`;

mkdirSync('assets', { recursive: true });
const out = (name, s) => sharp(Buffer.from(s)).png().toFile(`assets/${name}`);

// Full icon (legacy launchers) and adaptive-icon layers. @capacitor/assets insets the foreground by 16.7%, so this
// image is the 72dp visible area and the 66dp safe circle is a radius of ~469 px; the art reaches 2.1 * s = 382 px.
await out('icon-only.png', svg(1024, bgRect(1024) + art(512, 512, 182)));
await out('icon-foreground.png', svg(1024, art(512, 512, 182)));
await out('icon-background.png', svg(1024, bgRect(1024)));
await out('splash.png', svg(2732, bgRect(2732) + art(1366, 1366, 210)));
await out('splash-dark.png', svg(2732, bgRect(2732) + art(1366, 1366, 210)));
console.log('assets/*.png written');
