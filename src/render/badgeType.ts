// Lettering for the badges, as solid as the rest of them: every capital is cut from one piece of clay with
// the same hairline chamfer as a brick. The shapes are read off the font once, by drawing a letter large
// and following its edge, so no font file has to be taken apart for it.
import type { Masonry, P2 } from './badgeParts';

/** Outlines in ems, with the baseline at 0 and the clay to the left of every edge: holes run the other way. */
interface Glyph { outlines: P2[][]; advance: number }

const EM = 256, PAD = 12;
const FONT = `600 ${EM}px Outfit, system-ui, sans-serif`;
/** How far a straight piece may stray from the true curve, in ems: a fifth of a pixel at full screen. */
const STRAY = 0.45 / EM;

const cut = new Map<string, Glyph>();
let cx: CanvasRenderingContext2D | null = null;

/** Make sure the font is there first: `await badgeFonts()`. */
export const badgeFonts = () => document.fonts.load('600 64px Outfit', 'BRICKED').catch(() => []);

function glyph(ch: string): Glyph {
  const known = cut.get(ch);
  if (known) return known;
  cx ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  cx.font = FONT;
  const advance = cx.measureText(ch).width, w = Math.ceil(advance) + 2 * PAD, h = Math.ceil(EM * 1.3);
  cx.canvas.width = w;
  cx.canvas.height = h;
  cx.font = FONT;
  cx.fillStyle = '#fff';
  cx.fillText(ch, PAD, EM);
  const px = cx.getImageData(0, 0, w, h).data;
  const g = { outlines: trace((x, y) => px[(y * w + x) * 4 + 3] / 255, w, h).map((o) => o.map(([x, y]): P2 => [(x - PAD) / EM, (EM - y) / EM])), advance: advance / EM };
  // A stand-in for a font that hasn't come yet isn't worth keeping.
  if (document.fonts.check('600 64px Outfit')) cut.set(ch, g);
  return g;
}

/** Follows the line where `a` passes one half, through every square of four neighbouring pixels. */
function trace(a: (x: number, y: number) => number, w: number, h: number): P2[][] {
  const next = new Map<string, { p: P2; to: string }>();
  const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
  for (let y = 0; y + 1 < h; y++) {
    for (let x = 0; x + 1 < w; x++) {
      const v = CORNERS.map(([i, j]) => a(x + i, y + j)), inside = v.map((k) => k > 0.5);
      const n = inside.filter(Boolean).length;
      if (!n || n === 4) continue;
      // Where the line crosses side i, between corners i and i + 1.
      const side = (i: number) => {
        const j = (i + 1) % 4, t = (0.5 - v[i]) / (v[j] - v[i]), p = CORNERS[i], q = CORNERS[j];
        const at: P2 = [x + 0.5 + p[0] + (q[0] - p[0]) * t, y + 0.5 + p[1] + (q[1] - p[1]) * t];
        return { at, key: p[0] === q[0] ? `v${x + p[0]},${y}` : `h${x},${y + p[1]}` };
      };
      // Walking round the square, the line comes in where the clay ends and leaves where it begins again.
      for (let i = 0; i < 4; i++) {
        if (!inside[i] || inside[(i + 1) % 4]) continue;
        let j = (i + 3) % 4;
        while (inside[j]) j = (j + 3) % 4;
        const from = side(j), to = side(i);
        next.set(to.key, { p: to.at, to: from.key });
      }
    }
  }
  const loops: P2[][] = [];
  for (const start of [...next.keys()]) {
    const loop: P2[] = [];
    for (let k = start, s = next.get(k); s; s = next.get(k)) { loop.push(s.p); next.delete(k); k = s.to; }
    // Pixels count downwards and badges upwards, which turns the line round.
    if (loop.length > 8) loops.push(sharpen(straighten(loop.reverse())));
  }
  return loops;
}

/** The fewest straight pieces that still follow a closed line. */
function straighten(p: P2[]): P2[] {
  const far = (a: P2, b: P2, q: P2) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    return l < 1e-6 ? Math.hypot(q[0] - a[0], q[1] - a[1]) : Math.abs((q[0] - a[0]) * dy - (q[1] - a[1]) * dx) / l;
  };
  const keep = (from: number, to: number): P2[] => {
    let at = -1, most = STRAY * EM;
    for (let i = from + 1; i < to; i++) { const d = far(p[from], p[to % p.length], p[i]); if (d > most) { most = d; at = i; } }
    return at < 0 ? [p[from]] : [...keep(from, at), ...keep(at, to)];
  };
  // Start from two corners that are certain to stay: the leftmost point and the one furthest from it.
  let a = 0, b = 0;
  p.forEach((q, i) => { if (q[0] + q[1] < p[a][0] + p[a][1]) a = i; });
  p = [...p.slice(a), ...p.slice(0, a)];
  p.forEach((q, i) => { if (Math.hypot(q[0] - p[0][0], q[1] - p[0][1]) > Math.hypot(p[b][0] - p[0][0], p[b][1] - p[0][1])) b = i; });
  return [...keep(0, b), ...keep(b, p.length)];
}

/** Pixels blunt every corner a little: where a tiny piece stands between two real ones, those two are run on
 *  until they meet. */
function sharpen(p: P2[]): P2[] {
  const out = [...p];
  for (let i = 0; i < out.length && out.length > 4;) {
    const n = out.length, a = out[(i + n - 1) % n], b = out[i], c = out[(i + 1) % n], d = out[(i + 2) % n];
    if (Math.hypot(c[0] - b[0], c[1] - b[1]) > 5) { i++; continue; }
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - d[0], vy = c[1] - d[1], k = ux * vy - uy * vx;
    const t = k ? ((d[0] - b[0]) * vy - (d[1] - b[1]) * vx) / k : 0, meet: P2 = [b[0] + ux * t, b[1] + uy * t];
    const mid: P2 = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
    out[i] = k && Math.hypot(meet[0] - mid[0], meet[1] - mid[1]) < 8 ? meet : mid;
    out.splice((i + 1) % n, 1);
    if (i === n - 1) i--;
  }
  return out;
}

const area = (o: readonly P2[]) => o.reduce((s, [x, y], i) => { const [u, v] = o[(i + 1) % o.length]; return s + x * v - u * y; }, 0) / 2;

/** One line of type in a space `w` wide and `h` high: the size and where each letter starts, from its middle. */
function set(text: string, w: number, h: number, spacing: number, fill: number) {
  const letters = [...text].map(glyph), ems = letters.reduce((n, g) => n + g.advance + spacing, -spacing);
  const room = w * 0.87;
  let size = h * fill, squeeze = 1;
  // A long name first closes up, then shrinks.
  if (ems * size > room) squeeze = Math.max(0.84, room / (ems * size));
  if (ems * size * squeeze > room) size = room / (ems * squeeze);
  let x = (-ems * size * squeeze) / 2;
  return { size, squeeze, letters: letters.map((g) => { const at = x; x += (g.advance + spacing) * size * squeeze; return { g, x: at }; }) };
}

const CHAMFER = 0.0055;
function lay(m: Masonry, g: Glyph, x: number, y: number, size: number, squeeze: number, z0: number, z1: number) {
  const outlines = g.outlines.map((o) => o.map(([u, v]): P2 => [x + u * size * squeeze, y + v * size]));
  const holes = outlines.filter((o) => area(o) < 0);
  for (const o of outlines) {
    if (area(o) < 0) continue;
    const xs = o.map((p) => p[0]), lo = Math.min(...xs), hi = Math.max(...xs);
    m.block(o, z0, z1, CHAMFER, holes.filter(([p]) => p[0] > lo && p[0] < hi));
  }
}

export interface Line { text: string; y: number; w: number; h: number; spacing: number; fill: number }

/** A straight line of type, its middle at (0, y), standing from z0 up to z1. */
export function type(m: Masonry, l: Line, z0: number, z1: number) {
  const { size, squeeze, letters } = set(l.text, l.w, l.h, l.spacing, l.fill);
  for (const { g, x } of letters) lay(m, g, x, l.y - size * 0.35, size, squeeze, z0, z1);
}

/** The same bent round the top of a disc: `r` to the middle of the letters, `half` the angle to either side. */
export function typeRound(m: Masonry, text: string, r: number, half: number, h: number, spacing: number, fill: number, z0: number, z1: number) {
  const { size, squeeze, letters } = set(text, 2 * half * r, h, spacing, fill);
  for (const { g, x } of letters) {
    const wide = g.advance * size * squeeze, a = (x + wide / 2) / r, foot = r - size * 0.35;
    m.place(Math.sin(a) * foot, Math.cos(a) * foot, -a, 1, () => lay(m, g, -wide / 2, 0, size, squeeze, z0, z1));
  }
}
