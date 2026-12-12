// Procedural shapes for the tone shader (which needs an `aFace` attribute: x = across a top face,
// for the bevel glint; y = 0 at the top of a side face, 1 at its base, for the darkening).
import * as THREE from 'three';

/** Map x = column → world X, map y = row → world Z. Tile tops sit at world Y = 0. */
export const TILE = 0.96;
export const TILE_H = 0.34;
export const BRICK_W = 0.9;
export const BRICK_L = 1.84;
/** Inner side of the goal's square opening (just wider than the brick, so it slides in cleanly). */
export const GOAL_HOLE = 0.92;
/** Depth of the goal shaft: the brick is clipped just above its floor. */
export const GOAL_DEPTH = TILE_H;

export function withFace(g: THREE.BufferGeometry, topY?: number, height?: number) {
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const face = new Float32Array(pos.count * 2);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const top = topY ?? bb.max.y, h = height ?? Math.max(1e-3, bb.max.y - bb.min.y);
  const halfX = Math.max(1e-3, (bb.max.x - bb.min.x) / 2), cx = (bb.max.x + bb.min.x) / 2;
  for (let i = 0; i < pos.count; i++) {
    const ny = nor.getY(i);
    if (ny > 0.5) face[i * 2] = (pos.getX(i) - cx) / halfX;
    else if (ny > -0.5) face[i * 2 + 1] = Math.min(1, Math.max(0, (top - pos.getY(i)) / h));
  }
  g.setAttribute('aFace', new THREE.BufferAttribute(face, 2));
  return g;
}

/** A box centred on the origin, ready for the tone shader. */
export function box(w: number, h: number, d: number) {
  return withFace(new THREE.BoxGeometry(w, h, d));
}

/** A flat tile slab whose top is at y = 0. */
export function slab(w = TILE, h = TILE_H, d = TILE) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(0, -h / 2, 0);
  return withFace(g);
}

/** An upright prism with flat sides turned to the axes: what this game uses where others put a circle. */
function cut(rTop: number, rBase: number, h: number, seg: number) {
  const src = new THREE.CylinderGeometry(rTop, rBase, h, seg, 1, false, Math.PI / seg);
  const g = src.toNonIndexed();
  src.dispose();
  g.computeVertexNormals(); // non-indexed → true face normals, so each side is one flat cut
  g.translate(0, h / 2, 0);
  return withFace(g);
}

export const disc = (r: number, h: number, seg = 8) => cut(r, r, h, seg);

/** A low button with a chamfered top edge, base at y = 0. */
export const button = (rTop: number, rBase: number, h: number, seg = 8) => cut(rTop, rBase, h, seg);

export function ring(r: number, tube: number) {
  const g = new THREE.TorusGeometry(r, tube, 10, 40);
  g.rotateX(-Math.PI / 2);
  return withFace(g);
}

/** A square frustum (sides `bottom` → `top`), flat-shaded, base at y = 0. */
export function frustum(bottom: number, top: number, h: number) {
  // Four radial segments started at 45° give axis-aligned faces; the radius reaches the corner.
  const src = new THREE.CylinderGeometry(top / 2 / Math.SQRT1_2, bottom / 2 / Math.SQRT1_2, h, 4, 1, false, Math.PI / 4);
  const g = src.toNonIndexed();
  src.dispose();
  g.computeVertexNormals(); // non-indexed → true face normals, so each side takes one tone
  g.translate(0, h / 2, 0);
  return withFace(g);
}

/** A vertical prism from a polygon in the x–z plane (points as [x, z]); top at y = 0, base at -h. */
export function prism(pts: readonly (readonly [number, number])[], h: number) {
  // Shape y becomes world -z after the rotation, so feed -z in.
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -h, 0);
  return withFace(g);
}

/** Half the side of a sandstone block's top course (its lower courses step out to a full tile). */
export const SAND_TOP = 0.43;

/** A weathered block: three square courses, each a little wider than the one above and a touch off centre. */
export function steppedSlab(r: () => number) {
  const ys = [0, -0.1, -0.21, -TILE_H];
  const half = [SAND_TOP, 0.455, TILE / 2];
  return mergeShapes(half.map((s, i) => {
    const h = ys[i] - ys[i + 1];
    const g = new THREE.BoxGeometry(2 * s, h, 2 * s);
    // Only the middle course shifts: the top must sit square under the brick, the base on the grid.
    const off = i === 1 ? 0.014 : 0;
    g.translate((r() - 0.5) * off, ys[i] - h / 2, (r() - 0.5) * off);
    return withFace(g, 0, TILE_H);
  }));
}

/**
 * A crack drawn as a thin ribbon along a polyline (points as [x, z]), tapering to both ends. The
 * tone shader reads it from aFace: x runs -1..1 across it, y holds `mark` (see 'sand').
 */
export function crackRibbon(pts: readonly (readonly [number, number])[], halfWidth: number, y: number, mark: number) {
  const n = pts.length;
  const side = pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    const w = halfWidth * (0.45 + 0.55 * Math.sin((Math.PI * i) / (n - 1)));
    return [(-dz / l) * w, (dx / l) * w];
  });
  const pos: number[] = [], nor: number[] = [], face: number[] = [];
  const put = (i: number, s: 1 | -1) => {
    pos.push(pts[i][0] + s * side[i][0], y, pts[i][1] + s * side[i][1]);
    nor.push(0, 1, 0);
    face.push(s, mark);
  };
  for (let i = 0; i < n - 1; i++) {
    // Counter-clockwise seen from above.
    put(i, -1); put(i, 1); put(i + 1, 1);
    put(i, -1); put(i + 1, 1); put(i + 1, -1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 2));
  return g;
}

function squareShape(outer: number, inner: number) {
  const o = outer / 2, i = inner / 2;
  const s = new THREE.Shape([
    new THREE.Vector2(-o, -o), new THREE.Vector2(o, -o), new THREE.Vector2(o, o), new THREE.Vector2(-o, o),
  ]);
  s.holes.push(new THREE.Path([
    new THREE.Vector2(-i, -i), new THREE.Vector2(-i, i), new THREE.Vector2(i, i), new THREE.Vector2(i, -i),
  ]));
  return s;
}

/** A flat square frame lying at y = 0, facing up (outlines, sockets, markers). */
export function squareFrame(outer: number, inner: number) {
  const g = new THREE.ShapeGeometry(squareShape(outer, inner));
  g.rotateX(-Math.PI / 2);
  return g;
}

/** A thin square rim with bevelled edges (inner edge sloping into the hole), base at y = 0. */
export function squareRim(outer: number, inner: number, h: number, bevel: number) {
  // The bevel grows the solid by `bevel` on every edge, so shrink the shape to land on the sizes asked.
  const g = new THREE.ExtrudeGeometry(squareShape(outer - 2 * bevel, inner + 2 * bevel), {
    depth: h, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel, 0);
  return withFace(g);
}

/** Flat rectangles [x0, z0, x1, z1] at y = 0, facing up, as one geometry. */
export function flatRects(rects: readonly (readonly [number, number, number, number])[]) {
  const pos = new Float32Array(rects.length * 18), nor = new Float32Array(rects.length * 18);
  let o = 0;
  for (const [x0, z0, x1, z1] of rects) {
    // Two triangles wound counter-clockwise seen from above.
    for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) {
      pos[o] = x; pos[o + 1] = 0; pos[o + 2] = z;
      nor[o] = 0; nor[o + 1] = 1; nor[o + 2] = 0;
      o += 3;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

/** A dashed square outline (side, stroke width), dashes centred on each edge so the corners stay clear. */
export function dashedSquare(side: number, width: number, period = 0.12, fill = 0.55) {
  const h = side / 2, w = width / 2;
  const n = Math.max(1, Math.round(side / period));
  const p = side / n, len = p * fill;
  const rects: [number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = -h + i * p + (p - len) / 2, b = a + len;
    rects.push([a, -h - w, b, -h + w], [a, h - w, b, h + w], [-h - w, a, -h + w, b], [h - w, a, h + w, b]);
  }
  return flatRects(rects);
}

/** The inside of the goal shaft: four inward-facing walls and a floor at -depth. */
export function shaftGeometry(hole: number, depth: number) {
  const s = hole / 2, d = -depth;
  const quads: [number[][], number[]][] = [
    [[[-s, 0, -s], [-s, 0, s], [-s, d, s], [-s, d, -s]], [1, 0, 0]],
    [[[s, 0, s], [s, 0, -s], [s, d, -s], [s, d, s]], [-1, 0, 0]],
    [[[s, 0, -s], [-s, 0, -s], [-s, d, -s], [s, d, -s]], [0, 0, 1]],
    [[[-s, 0, s], [s, 0, s], [s, d, s], [-s, d, s]], [0, 0, -1]],
    [[[-s, d, -s], [-s, d, s], [s, d, s], [s, d, -s]], [0, 1, 0]],
  ];
  const pos: number[] = [], nor: number[] = [];
  for (const [q, n] of quads) for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...q[i]); nor.push(...n); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/**
 * Merge geometries into one non-indexed geometry (one draw call). Keeps the attributes every part
 * shares (position, normal, aFace, uv...). The parts are disposed.
 */
export function mergeShapes(parts: THREE.BufferGeometry[]) {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const names = Object.keys(flat[0].attributes).filter((n) => flat.every((g) => g.getAttribute(n)));
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const size = flat[0].getAttribute(n).itemSize;
    let count = 0;
    for (const g of flat) count += g.getAttribute(n).count;
    const arr = new Float32Array(count * size);
    let o = 0;
    for (const g of flat) {
      const a = g.getAttribute(n);
      for (let i = 0; i < a.count; i++) {
        arr[o++] = a.getX(i);
        if (size > 1) arr[o++] = a.getY(i);
        if (size > 2) arr[o++] = a.getZ(i);
        if (size > 3) arr[o++] = a.getW(i);
      }
    }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  for (const g of new Set([...parts, ...flat])) g.dispose();
  return out;
}
