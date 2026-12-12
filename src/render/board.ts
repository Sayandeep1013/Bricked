// The tiles of a level (GAME_PLAN §4.5, §9, §26): floor, the square goal shaft, glass, ice, crumbling
// sandstone, soft and firm plates (with glyphs that say which bridge they drive and how), bridge
// beams in their slots, the split tile and its target markers, and the hint glow pooled on tiles. Every cell lives in its own group so the board can rise, dip,
// ripple and sink; the channels add up in applyY().
import * as THREE from 'three';
import type { Cell } from '../core/grid';
import type { BeamMode, Level, Link } from '../core/level';
import { cancelTweens, ease, reducedMotion, tween } from '../anim/motion';
import { applyTheme, camRight, toneMaterial } from './materials';
import type { Palette } from './palette';
import { GLASS_OPACITY, GlassTile, type GlassMats } from './glass';
import { type SandMats, SandTile, sandDust, sandWarmup } from './sandstone';
import {
  BRICK_W, GOAL_DEPTH, GOAL_HOLE, SAND_TOP, TILE, TILE_H, box, button, dashedSquare, disc, frustum, mergeShapes,
  shaftGeometry, slab, squareFrame, squareRim,
} from './shapes';

const BEAM_DROP = 1.3;
const key = (c: Cell) => `${c[0]},${c[1]}`;
/** Ground directions that read as screen up and screen right in the true-isometric view. */
const UP = new THREE.Vector3(-Math.SQRT1_2, 0, -Math.SQRT1_2);
const RIGHT = new THREE.Vector3(Math.SQRT1_2, 0, -Math.SQRT1_2);
const GLOW_REST = 0.38, GLOW_READY = 0.75;
/** Breathing of the hint glow: one slow swell every 2.4 s. */
const NUDGE_HZ = 1 / 2.4;
const G_WEIGHT = 3, G_SPLIT = 4;
const MODE_GLYPH: Record<BeamMode, number> = { open: 0, close: 1, toggle: 2 };
const inCubic = (t: number) => t * t * t;
let uid = 0;

const shade = (hex: string, k: number) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;

/** White glyphs on a transparent atlas (4 × 2 cells of 128 px), tinted per material. */
function glyphAtlas() {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 256;
  const g = cv.getContext('2d')!;
  g.strokeStyle = g.fillStyle = '#FFFFFF';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const poly = (pts: number[], w: number) => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(pts[0], pts[1]);
    for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k], pts[k + 1]);
    g.stroke();
  };
  const cell = (i: number, draw: () => void) => {
    g.save();
    g.translate((i % 4) * 128, Math.floor(i / 4) * 128);
    draw();
    g.restore();
  };
  cell(0, () => poly([28, 82, 64, 44, 100, 82], 15)); // open: up chevron
  cell(1, () => poly([28, 46, 64, 84, 100, 46], 15)); // close: down chevron
  cell(2, () => { // toggle: an up and a down arrow
    poly([42, 104, 42, 26], 11); poly([24, 46, 42, 26, 60, 46], 11);
    poly([86, 24, 86, 102], 11); poly([68, 82, 86, 102, 104, 82], 11);
  });
  cell(G_WEIGHT, () => { // firm: a weight
    g.beginPath();
    g.moveTo(30, 106); g.lineTo(98, 106); g.lineTo(86, 54); g.lineTo(42, 54);
    g.closePath();
    g.fill();
    g.lineWidth = 9;
    g.beginPath();
    g.arc(64, 38, 14, 0, Math.PI * 2);
    g.stroke();
  });
  cell(G_SPLIT, () => { // split: a seam and two arrows pointing apart
    poly([64, 10, 64, 118], 6);
    poly([40, 48, 24, 64, 40, 80], 8);
    poly([88, 48, 104, 64, 88, 80], 8);
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A flat decal quad for atlas cell i, lying on y = 0, its "up" pointing up the screen. */
function glyphGeometry(i: number, size: number, stretch: number) {
  // Stretch along screen-up a little: the iso view squashes the ground vertically.
  const g = new THREE.PlaneGeometry(size, size * stretch);
  const uv = g.getAttribute('uv');
  const col = i % 4, row = Math.floor(i / 4);
  for (let k = 0; k < uv.count; k++) uv.setXY(k, (col + uv.getX(k)) / 4, 1 - (row + 1 - uv.getY(k)) / 2);
  g.rotateX(-Math.PI / 2);
  g.rotateY(Math.PI / 4);
  return g;
}

const glowVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

interface CellView { g: THREE.Group; x: number; z: number; intro: number; dip: number; wave: number }
interface Beam { slabs: THREE.Mesh[]; dashes: THREE.Object3D[]; mat: THREE.ShaderMaterial; on: boolean; k: number }
interface Plate { part: THREE.Object3D; kind: 'soft' | 'firm' }

export class Board {
  readonly group = new THREE.Group();
  /** Points that bound the level, for the camera fit. */
  readonly points: THREE.Vector3[] = [];
  private readonly tag = `board-${++uid}`;
  private tags = new Set<string>();
  private cells = new Map<string, CellView>();
  private beams = new Map<string, Beam>();
  private plates = new Map<string, Plate>();
  private glass = new Map<string, GlassTile>();
  private sand = new Map<string, SandTile>();
  /** The same tiles by their index in State.gone. */
  private sandByIndex: SandTile[] = [];
  private warmup: ReturnType<typeof sandWarmup> | null = null;
  private warmFrames = 3;
  private iceMat: THREE.ShaderMaterial | null = null;
  private glassCells: { gt: GlassTile; g: THREE.Group }[] = [];
  private disposables: { dispose(): void }[] = [];
  private decals = new Map<string, THREE.MeshBasicMaterial>();
  private glyphs = new Map<string, THREE.BufferGeometry>();
  private atlas: THREE.CanvasTexture;
  private markerMat: THREE.MeshBasicMaterial;
  private glowMat!: THREE.ShaderMaterial;
  private shaftMat!: THREE.ShaderMaterial;
  private glowTube!: THREE.Mesh;
  private glintMat: THREE.ShaderMaterial;
  private glint: THREE.Mesh;
  private glintT = -1;
  private glintWait = 2;
  private time = 0;
  private glowLevel = GLOW_REST;
  private glowBoost = 0;
  private goalGain: number;
  private haloMat: THREE.ShaderMaterial | null = null;
  private readonly accents: readonly string[];
  private nudgeG: THREE.PlaneGeometry;
  private nudgeMat: THREE.ShaderMaterial;
  private nudges: THREE.Mesh[] = [];
  /** Cells the hint glow is on (or fading in on), as one key; '' when it is off. */
  private nudgeKey = '';
  private nudgeLevel = 0;
  private nudgeTime = 0;

  constructor(private L: Level, p: Palette) {
    applyTheme(p);
    this.accents = p.accents;
    this.goalGain = p.look.goalGain;
    this.atlas = this.keep(glyphAtlas());
    const floorMat = this.keep(toneMaterial(p.top, p.left, p.right, { grain: 'stone' }));
    const glassMats: GlassMats = {
      slab: this.keep(toneMaterial(p.glassTop, p.glassLeft, p.glassRight, { opacity: GLASS_OPACITY, grain: 'glass' })),
      restore: this.keep(toneMaterial(p.glassTop, p.glassLeft, p.glassRight, { opacity: 0, grain: 'glass' })),
      cracked: this.keep(toneMaterial(p.glassEdge, p.glassTop, p.glassLeft, { opacity: 1, grain: 'glass' })),
      shard: this.keep(toneMaterial(p.shard, p.glassLeft, p.glassRight, { opacity: 0.72, grain: 'glass' })),
      line: this.keep(new THREE.LineBasicMaterial({ color: p.glassEdge, transparent: true, opacity: 0, depthWrite: false })),
    };
    // Made only when the level has such tiles, so other levels compile nothing extra.
    let sandMats: SandMats | null = null;
    const sandMaterials = () => sandMats ??= {
      slab: this.keep(toneMaterial(p.sandTop, p.sandLeft, p.sandRight, { grain: 'sand' })),
      chunk: this.keep(toneMaterial(p.sandTop, p.sandLeft, p.sandRight, { opacity: 1, grain: 'sand', loose: true })),
      dust: this.keep(sandDust(p.crumb)),
    };
    const iceMaterial = () => this.iceMat ??= this.keep(toneMaterial(p.iceTop, p.iceLeft, p.iceRight, { grain: 'ice', glint: p.iceGlint }));
    const softMat = this.keep(toneMaterial(p.softTop, p.softSide, shade(p.softSide, 0.85), { grain: 'plate' }));
    const firmMat = this.keep(toneMaterial(p.firmTop, p.firmLeft, p.firmRight, { grain: 'plate' }));
    const edgeMat = this.keep(new THREE.LineBasicMaterial({ color: p.glassEdge, transparent: true, opacity: 0.75 }));
    const grooveMat = this.decal(p.seam, 0.42, false);
    this.markerMat = this.keep(new THREE.MeshBasicMaterial({
      color: p.marker, transparent: true, opacity: 0.55, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));

    const slabG = this.keep(slab());
    const glassEdges = this.keep(new THREE.EdgesGeometry(slabG));
    const softG = this.keep(button(0.245, 0.262, 0.034));
    const grooveG = this.keep(new THREE.RingGeometry(0.262, 0.305, 8, 1, Math.PI / 8).rotateX(-Math.PI / 2));
    const firmG = this.keep(frustum(0.74, 0.66, 0.09));
    const socketG = this.keep(squareFrame(0.84, 0.75));
    const markerG = this.keep(squareFrame(BRICK_W, BRICK_W - 0.06));

    // Glass glint: one tile-sized additive quad that sweeps across a random whole glass tile now and then.
    this.glintMat = this.keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uSweep: { value: -1 }, uI: { value: 0 } },
      vertexShader: glowVert,
      fragmentShader: /* glsl */ `
        uniform float uSweep, uI;
        varying vec2 vUv;
        void main() {
          float d = (vUv.x + vUv.y) * 0.5 - uSweep;
          gl_FragColor = vec4(vec3(1.0), uI * exp(-d * d / 0.0035));
          #include <colorspace_fragment>
        }`,
    }));
    this.glint = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(TILE, TILE).rotateX(-Math.PI / 2)), this.glintMat);
    this.glint.position.y = 0.004;
    this.glint.visible = false;

    // The hint glow: one shared material, a quad per lit tile. Drawn before every other see-through
    // thing on the tile (renderOrder -1), so plates, glyphs and markers always sit on top of it.
    this.nudgeG = this.keep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    this.nudgeMat = this.keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      uniforms: { uColor: { value: new THREE.Color(p.nudge) }, uCore: { value: new THREE.Color(p.glow) }, uI: { value: 0 } },
      vertexShader: glowVert,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor, uCore;
        uniform float uI;
        varying vec2 vUv;
        void main() {
          // A rounded pool: full in the middle, easing off to almost nothing at the tile's edge.
          vec2 q = abs(vUv - 0.5) * 2.0;
          float d = length(max(q - 0.3, 0.0)) / 0.7;
          float pool = 1.0 - smoothstep(0.1, 1.0, d);
          // A pale heart inside the warm colour: one of the two shows on any tile.
          float heart = 1.0 - smoothstep(0.0, 0.62, length(q));
          gl_FragColor = vec4(mix(uColor, uCore, 0.6 * heart), uI * pool);
          #include <colorspace_fragment>
        }`,
    }));

    const seedOf = (x: number, y: number) => (Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663)) >>> 0;
    for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
      const t = L.tiles[y][x];
      if (t.t === 'void') continue;
      // All eight corners: in the isometric view two opposite corners understate the width.
      for (const cy of [-TILE_H, 1.9]) for (const dx of [-0.5, 0.5]) for (const dz of [-0.5, 0.5]) this.points.push(new THREE.Vector3(x + dx, cy, y + dz));
      if (t.t === 'bridge') continue; // beams are built per bridge below
      const c = this.cell(x, y);
      if (t.t === 'goal') { this.buildGoal(c.g, p, floorMat); continue; }
      if (t.t === 'sand') {
        const k = key([x, y]);
        const st = new SandTile(c.g, seedOf(x, y), sandMaterials(), this.t(`load-${k}`), this.t(`sand-${k}`));
        this.sand.set(k, st);
        this.sandByIndex[t.i] = st;
        continue;
      }
      const base = new THREE.Mesh(slabG, t.t === 'glass' ? glassMats.slab : t.t === 'ice' ? iceMaterial() : floorMat);
      base.castShadow = t.t !== 'glass';
      base.receiveShadow = true;
      c.g.add(base);
      switch (t.t) {
        case 'glass': {
          const edges = new THREE.LineSegments(glassEdges, edgeMat);
          c.g.add(edges);
          const gt = new GlassTile(c.g, base, [edges], seedOf(x, y), glassMats, this.t(`glass-${key([x, y])}`));
          this.glass.set(key([x, y]), gt);
          this.glassCells.push({ gt, g: c.g });
          break;
        }
        case 'soft': {
          // A round, low button seated in a dark groove.
          const groove = new THREE.Mesh(grooveG, grooveMat);
          groove.position.y = 0.002;
          const part = new THREE.Group();
          const m = new THREE.Mesh(softG, softMat);
          m.position.y = -0.004;
          m.castShadow = m.receiveShadow = true;
          part.add(m);
          this.addLinkGlyphs(part, t.links, new THREE.Vector3(0, 0.032, 0), 0.15, t.links.length > 1 ? 0.15 : 0.19);
          c.g.add(groove, part);
          this.plates.set(key([x, y]), { part, kind: 'soft' });
          break;
        }
        case 'firm': {
          // A larger, heavier square plate in a socket, with an engraved weight.
          const socket = new THREE.Mesh(socketG, this.decal(p.seam, 0.4, false));
          socket.position.y = 0.002;
          const part = new THREE.Group();
          const m = new THREE.Mesh(firmG, firmMat);
          m.castShadow = m.receiveShadow = true;
          const w = new THREE.Mesh(this.glyph(G_WEIGHT, 0.2, 1.3), this.decal(p.engrave, 0.6));
          w.position.set(UP.x * 0.13, 0.092, UP.z * 0.13);
          part.add(m, w);
          this.addLinkGlyphs(part, t.links, new THREE.Vector3(-UP.x * 0.12, 0.092, -UP.z * 0.12), 0.17, 0.19);
          c.g.add(socket, part);
          this.plates.set(key([x, y]), { part, kind: 'firm' });
          break;
        }
        case 'split': {
          const s = new THREE.Mesh(this.glyph(G_SPLIT, 0.9, 1), this.decal(p.seam, 0.6));
          s.position.y = 0.003;
          c.g.add(s);
          // Target markers: square outlines the size of a cube, riding with their tiles.
          for (const [tx, ty] of t.to) {
            const mk = new THREE.Mesh(markerG, this.markerMat);
            mk.position.y = 0.004;
            this.cell(tx, ty).g.add(mk);
          }
          break;
        }
        default: break;
      }
    }

    if (this.sand.size) {
      this.warmup = sandWarmup(sandMaterials());
      this.group.add(this.warmup.group);
    }

    // Bridge beams: each cell's slab rises into its slot (in) or sinks, faded, out of it. The slot
    // keeps a dashed outline while the beam is not fully in, and corner pins in the bridge's accent.
    const dashG = this.keep(dashedSquare(0.88, 0.032));
    const pinG = this.keep(mergeShapes([[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) =>
      disc(0.036, 0.022, 4).translate(sx * 0.44, 0, sz * 0.44))));
    const dashMat = this.decal(p.rail, 0.7, false);
    L.beamIds.forEach((id, bi) => {
      const mat = this.keep(toneMaterial(p.beamTop, p.beamLeft, p.beamRight, { opacity: 1, grain: 'beam' }));
      const accent = this.accents[bi % this.accents.length];
      const pinMat = this.keep(toneMaterial(accent, shade(accent, 0.82), shade(accent, 0.66)));
      const beam: Beam = { slabs: [], dashes: [], mat, on: L.initBeams[bi] === '1', k: 0 };
      for (const [x, y] of L.beamCells[id]) {
        const c = this.cell(x, y);
        const m = new THREE.Mesh(slabG, mat);
        m.castShadow = m.receiveShadow = true;
        const d = new THREE.Mesh(dashG, dashMat);
        d.position.y = 0.004;
        c.g.add(m, d, new THREE.Mesh(pinG, pinMat));
        beam.slabs.push(m);
        beam.dashes.push(d);
      }
      this.beams.set(id, beam);
      this.applyBeam(beam, beam.on ? 1 : 0);
    });
  }

  // ---------------------------------------------------------------- building

  private keep<T extends { dispose(): void }>(x: T): T {
    this.disposables.push(x);
    return x;
  }

  /** A tween tag unique to this board (a demo board can run beside the main one). */
  private t(s: string) {
    const tag = `${this.tag}-${s}`;
    this.tags.add(tag);
    return tag;
  }

  private cell(x: number, y: number): CellView {
    const k = `${x},${y}`;
    let c = this.cells.get(k);
    if (!c) {
      const g = new THREE.Group();
      g.position.set(x, 0, y);
      this.group.add(g);
      c = { g, x, z: y, intro: 0, dip: 0, wave: 0 };
      this.cells.set(k, c);
    }
    return c;
  }

  private applyY(c: CellView) {
    c.g.position.y = c.intro + c.dip + c.wave;
  }

  /** A flat, unlit decal material (shared per colour and opacity). */
  private decal(color: string, opacity: number, textured = true) {
    const k = `${color}|${opacity}|${textured}`;
    let m = this.decals.get(k);
    if (!m) {
      m = this.keep(new THREE.MeshBasicMaterial({
        color, map: textured ? this.atlas : null, transparent: true, opacity, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      this.decals.set(k, m);
    }
    return m;
  }

  private glyph(i: number, size: number, stretch: number) {
    const k = `${i}|${size}|${stretch}`;
    let g = this.glyphs.get(k);
    if (!g) { g = this.keep(glyphGeometry(i, size, stretch)); this.glyphs.set(k, g); }
    return g;
  }

  private accent(bridge: string) {
    return this.accents[Math.max(0, this.L.beamIds.indexOf(bridge)) % this.accents.length];
  }

  /** One glyph per link, in its bridge's accent: up = opens, down = closes, two arrows = toggles. */
  private addLinkGlyphs(part: THREE.Object3D, links: readonly Link[], at: THREE.Vector3, spacing: number, size: number) {
    links.forEach((l, i) => {
      const m = new THREE.Mesh(this.glyph(MODE_GLYPH[l.mode], size, 1.35), this.decal(this.accent(l.bridge), 0.95));
      const off = (i - (links.length - 1) / 2) * spacing;
      m.position.set(at.x + RIGHT.x * off, at.y, at.z + RIGHT.z * off);
      part.add(m);
    });
  }

  /**
   * The goal: four solid frame pieces around a square opening (they hide the brick as it slides
   * in), dark shaft walls down to a near-black floor, a bevelled metal rim and a warm glow inside.
   */
  private buildGoal(g: THREE.Group, p: Palette, floorMat: THREE.ShaderMaterial) {
    const w = (TILE - GOAL_HOLE) / 2, o = GOAL_HOLE / 2 + w / 2;
    const piece = (sx: number, sz: number, x: number, z: number) => box(sx, TILE_H, sz).translate(x, -TILE_H / 2, z);
    const frame = new THREE.Mesh(this.keep(mergeShapes([
      piece(TILE, w, 0, -o), piece(TILE, w, 0, o), piece(w, GOAL_HOLE, -o, 0), piece(w, GOAL_HOLE, o, 0),
    ])), floorMat);
    frame.castShadow = frame.receiveShadow = true;

    const glowCol = new THREE.Color(p.glow);
    this.shaftMat = this.keep(new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uWall: { value: new THREE.Color(p.holeWall) },
        uDeep: { value: new THREE.Color(p.holeDeep) },
        uGlowCol: { value: glowCol },
        uCamRight: camRight,
        uDepth: { value: GOAL_DEPTH },
        uGlow: { value: GLOW_REST },
      },
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying float vY;
        void main() {
          vN = normalize(mat3(modelMatrix) * normal);
          vY = position.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uWall, uDeep, uGlowCol, uCamRight;
        uniform float uDepth, uGlow;
        varying vec3 vN;
        varying float vY;
        void main() {
          vec3 n = normalize(vN);
          float t = clamp(-vY / uDepth, 0.0, 1.0);
          // Darker with depth; faces turned to the camera's right take the darker tone, like the tiles.
          vec3 c = mix(uWall, uDeep, smoothstep(0.0, 0.85, t));
          c *= mix(1.0, 0.78, smoothstep(-0.25, 0.25, dot(n, uCamRight)));
          c = mix(c, uDeep, step(0.5, n.y));
          // A faint warm bounce from the glow below.
          c += uGlowCol * uGlow * 0.12 * (0.4 + 0.6 * t);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }));
    // A hair inside the frame's inner faces so the two never fight.
    const shaft = new THREE.Mesh(this.keep(shaftGeometry(GOAL_HOLE - 0.002, GOAL_DEPTH)), this.shaftMat);

    const gf = p.goalFrame;
    const rim = new THREE.Mesh(this.keep(squareRim(TILE, GOAL_HOLE, 0.006, 0.006)),
      this.keep(toneMaterial(gf, shade(gf, 0.82), shade(gf, 0.66), { grain: 'metal' })));
    rim.position.y = -0.004;
    rim.receiveShadow = true;

    // Glow: an open square tube of additive light, brightest at the floor, fading as it rises.
    const half = 0.42, h = GOAL_DEPTH + 0.3, rad = half / Math.SQRT1_2;
    this.glowMat = this.keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: glowCol }, uIntensity: { value: GLOW_REST } },
      vertexShader: glowVert,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uIntensity;
        varying vec2 vUv;
        void main() {
          float side = sin(3.14159265 * fract(vUv.x * 4.0)); // soft at the tube's corners
          float a = uIntensity * pow(1.0 - vUv.y, 1.6) * (0.35 + 0.65 * side);
          gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.glowTube = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(rad, rad, h, 4, 1, true, Math.PI / 4).translate(0, h / 2, 0)), this.glowMat);
    this.glowTube.position.y = -GOAL_DEPTH + 0.002;
    this.glowTube.renderOrder = 2;
    g.add(frame, shaft, rim, this.glowTube);

    // In the dark the goal also lights the tiles around it.
    if (p.look.goalHalo > 0) {
      this.haloMat = this.keep(new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: glowCol }, uIntensity: { value: 0 }, uHalo: { value: p.look.goalHalo } },
        vertexShader: glowVert,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uIntensity, uHalo;
          varying vec2 vUv;
          void main() {
            float d = min(1.0, length(vUv - 0.5) * 2.0);
            gl_FragColor = vec4(uColor, uHalo * uIntensity * pow(1.0 - d, 2.2));
            #include <colorspace_fragment>
          }`,
      }));
      // Just above a soft plate's button, so a neighbouring plate is lit with its tile.
      const halo = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2)), this.haloMat);
      halo.position.y = 0.04;
      g.add(halo);
    }
  }

  // ---------------------------------------------------------------- beams and plates

  private applyBeam(b: Beam, k: number) {
    // k: 0 → fully out, 1 → fully in
    b.k = k;
    const y = -BEAM_DROP * (1 - k);
    for (const m of b.slabs) { m.position.y = y; m.castShadow = k > 0.5; }
    b.mat.uniforms.uOpacity.value = 0.25 + 0.75 * k;
    b.mat.transparent = k < 0.999;
    b.mat.depthWrite = k >= 0.999;
    for (const d of b.dashes) d.visible = k < 0.98;
  }

  /** Slide a beam in or out. It rises into place and settles without overshoot. */
  setBeam(id: string, on: boolean, animate: boolean) {
    const b = this.beams.get(id);
    if (!b || b.on === on) return;
    b.on = on;
    const tag = this.t(`beam-${id}`);
    const to = on ? 1 : 0;
    if (!animate) { cancelTweens(tag); this.applyBeam(b, to); return; }
    // Starts from wherever it is, so a reversal mid-slide stays smooth.
    const dur = (reducedMotion() ? 0.16 : 0.3) * Math.max(0.3, Math.abs(to - b.k));
    tween(b.k, to, dur, (k) => this.applyBeam(b, k), { ease: on ? ease.outQuart : ease.inOutCubic, tag });
  }

  /** Make every beam match a beam string (after an undo, a restart or a rewind). */
  setBeams(beams: string, animate: boolean) {
    this.L.beamIds.forEach((id, i) => this.setBeam(id, beams[i] === '1', animate));
  }

  /** Depress a plate: a soft one quickly, a firm one slowly and heavily. */
  pressPlate(at: Cell, kind?: 'soft' | 'firm') {
    const pl = this.plates.get(key(at));
    if (!pl) return;
    const firm = (kind ?? pl.kind) === 'firm';
    const part = pl.part;
    const depth = firm ? 0.055 : 0.024;
    const down = firm ? 0.3 : 0.22; // share of the time spent going down
    const hold = firm ? 0.12 : 0;
    const dur = (firm ? 0.75 : 0.28) * (reducedMotion() ? 0.6 : 1);
    tween(0, 1, dur, (f) => {
      let d: number;
      if (f < down) d = firm ? ease.inOutCubic(f / down) : ease.outCubic(f / down);
      else if (f < down + hold) d = 1;
      else d = 1 - ease.outCubic((f - down - hold) / (1 - down - hold));
      part.position.y = -depth * d;
    }, { ease: ease.linear, tag: this.t(`plate-${key(at)}`) });
  }

  // ---------------------------------------------------------------- glass

  /** Glass cracks (hairlines and a flash), then shatters into shards that tumble and fade. */
  crack(at: Cell) {
    const gt = this.glass.get(key(at));
    if (!gt) return;
    if (this.glint.parent === this.cells.get(key(at))?.g) { this.glint.visible = false; this.glintT = -1; this.glintWait = 2; }
    gt.crack();
  }

  /** After a rewind, undo or restart: broken glass reforms with a soft fade-in. */
  restoreGlass() {
    for (const gt of this.glass.values()) gt.restore();
  }

  // ---------------------------------------------------------------- sandstone

  /**
   * Make every sandstone tile match State.gone ('1' = crumbled). Animated, a tile cracks and drops
   * apart, or gathers back after an undo; otherwise it snaps. Tiles already there don't move.
   */
  setGone(gone: string, animate: boolean) {
    this.sandByIndex.forEach((st, i) => st.setGone(gone[i] === '1', animate));
  }

  /** The cells pieces rest on now: sandstone there keeps its cracks open, the rest eases shut. */
  load(cells: Cell[], animate = true) {
    if (!this.sand.size) return;
    const on = new Set(cells.map(key));
    for (const [k, st] of this.sand) st.load(on.has(k), animate);
  }

  // ---------------------------------------------------------------- hint glow

  /** Pool a soft, pulsing warm light on these tiles (the first hint tier). null fades it out. */
  highlight(cells: Cell[] | null) {
    const at = (cells ?? []).filter((c) => this.cells.has(key(c)));
    const want = at.map(key).join(' ');
    if (want === this.nudgeKey) return;
    this.nudgeKey = want;
    const set = (v: number) => { this.nudgeLevel = v; this.applyNudge(); };
    const show = () => {
      this.placeNudges(at);
      if (!at.length) { set(0); return; }
      this.nudgeTime = 0;
      tween(0, 1, 0.45, set, { ease: ease.inOutSine, tag: this.t('nudge') });
    };
    // Light already on other tiles goes out first, then comes up on the new ones.
    if (this.nudgeLevel > 0.01) tween(this.nudgeLevel, 0, at.length ? 0.18 : 0.35, set, { ease: ease.outCubic, tag: this.t('nudge'), done: show });
    else { cancelTweens(this.t('nudge')); show(); }
  }

  private placeNudges(at: Cell[]) {
    while (this.nudges.length < at.length) {
      const m = new THREE.Mesh(this.nudgeG, this.nudgeMat);
      m.position.y = 0.0025;
      this.nudges.push(m);
    }
    this.nudges.forEach((m, i) => {
      if (i >= at.length) { m.removeFromParent(); return; }
      const k = key(at[i]);
      const s = this.sand.has(k) ? 2 * SAND_TOP : TILE;
      m.scale.set(s, 1, s);
      // Glass is see-through too and has to be drawn before the light that falls on it.
      m.renderOrder = this.glass.has(k) ? 1 : -1;
      this.cells.get(k)!.g.add(m);
    });
  }

  private applyNudge() {
    // Starts at the top of the swell, so the glow arrives bright and then breathes.
    const swell = reducedMotion() ? 0.8 : 0.72 + 0.28 * Math.cos(this.nudgeTime * NUDGE_HZ * Math.PI * 2);
    this.nudgeMat.uniforms.uI.value = 0.66 * this.nudgeLevel * swell;
  }

  // ---------------------------------------------------------------- board motion

  /** A gentle ripple outward from a cell (the goal, when the level is solved). */
  ripple(from: Cell) {
    this.wave(from, 0.08, 0.06, 0);
  }

  private wave(from: Cell, amp: number, spread: number, delay: number) {
    const rm = reducedMotion();
    const a = rm ? amp * 0.3 : amp;
    for (const [k, c] of this.cells) {
      const d = Math.hypot(c.x - from[0], c.z - from[1]);
      tween(0, 1, 0.5, (f) => { c.wave = -a * Math.sin(Math.PI * f); this.applyY(c); },
        { delay: delay + (rm ? 0 : d * spread), ease: ease.linear, tag: this.t(`wave-${k}`) });
    }
  }

  /** The tiles under a landing piece dip a touch and spring back (weight 0..1). */
  land(cells: Cell[], weight: number) {
    // Sandstone gives at the moment of impact; load() settles who is standing where afterwards.
    for (const at of cells) this.sand.get(key(at))?.load(true);
    if (reducedMotion()) return;
    const amp = 0.015 + 0.015 * Math.min(1, Math.max(0, weight));
    for (const at of cells) {
      const k = key(at);
      const c = this.cells.get(k);
      if (!c) continue;
      tween(0, 1, 0.36, (f) => {
        const s = f < 0.18 ? ease.outCubic(f / 0.18) : 1 - ease.inOutSine((f - 0.18) / 0.82);
        c.dip = -amp * s;
        this.applyY(c);
      }, { ease: ease.linear, tag: this.t(`dip-${k}`) });
    }
  }

  /** The goal's inner glow brightens while the brick is close. */
  goalReady(on: boolean) {
    tween(this.glowLevel, on ? GLOW_READY : GLOW_REST, 0.45, (v) => { this.glowLevel = v; this.applyGlow(); },
      { ease: ease.inOutSine, tag: this.t('glow') });
  }

  /** After the brick has sunk: a column of light rises from the shaft, then the board breathes once. */
  celebrate(): Promise<void> {
    const rm = reducedMotion();
    const tube = this.glowTube;
    tween(0, 1, rm ? 0.6 : 0.9, (f) => {
      const env = f < 0.3 ? ease.outCubic(f / 0.3) : 1 - ease.inOutSine((f - 0.3) / 0.7);
      if (!rm) tube.scale.y = 1 + 5 * env;
      this.glowBoost = 0.9 * env;
      this.applyGlow();
    }, {
      ease: ease.linear, tag: this.t('celebrate'),
      done: () => { tube.scale.y = 1; this.glowBoost = 0; this.applyGlow(); },
    });
    if (!rm) this.wave(this.L.goal, 0.045, 0.045, 0.28);
    return this.wait(rm ? 0.5 : 0.9);
  }

  private diag() {
    let min = Infinity, max = -Infinity;
    for (const c of this.cells.values()) { min = Math.min(min, c.x + c.z); max = Math.max(max, c.x + c.z); }
    return { min, span: Math.max(1e-6, max - min) };
  }

  /** Tiles rise into place in a quick diagonal stagger (under 0.7 s). */
  intro(): Promise<void> {
    if (reducedMotion() || !this.cells.size) return Promise.resolve();
    const { min, span } = this.diag();
    const stagger = 0.34, dur = 0.34;
    for (const [k, c] of this.cells) {
      c.intro = -0.9;
      c.g.visible = false; // shown when its own rise starts
      this.applyY(c);
      tween(-0.9, 0, dur, (v) => { c.g.visible = true; c.intro = v; this.applyY(c); },
        { delay: ((c.x + c.z - min) / span) * stagger, ease: ease.outCubic, tag: this.t(`in-${k}`) });
    }
    return this.wait(stagger + dur);
  }

  /** Tiles sink away (under 0.5 s). */
  outro(): Promise<void> {
    const rm = reducedMotion();
    const { min, span } = this.diag();
    const stagger = rm ? 0 : 0.2, dur = rm ? 0.2 : 0.28;
    for (const [k, c] of this.cells) {
      tween(c.intro, -1.2, dur, (v) => { c.intro = v; this.applyY(c); }, {
        delay: ((c.x + c.z - min) / span) * stagger, ease: inCubic, tag: this.t(`in-${k}`),
        done: () => { c.g.visible = false; },
      });
    }
    return this.wait(stagger + dur);
  }

  /** Resolves after s seconds of tweens (with a timer fallback, so a cancelled tween never hangs it). */
  private wait(s: number): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const fin = () => { if (!done) { done = true; resolve(); } };
      tween(0, 1, s, () => {}, { done: fin });
      setTimeout(fin, s * 1000 + 300);
    });
  }

  // ---------------------------------------------------------------- idle

  /** Idle shimmer: the goal glow breathes, glass glints now and then, split markers pulse softly. */
  update(dt: number) {
    this.time += dt;
    const rm = reducedMotion();
    this.applyGlow();
    this.markerMat.opacity = rm ? 0.55 : 0.5 + 0.08 * Math.sin(this.time * 1.7);
    this.updateGlint(dt, rm);
    if (this.warmup && --this.warmFrames < 0) { this.warmup.dispose(); this.warmup = null; }
    // The reflection holds still under reduced motion (the ice keeps its shine).
    if (this.iceMat && !rm) this.iceMat.uniforms.uGlintT.value += dt;
    if (this.nudgeLevel > 0) { this.nudgeTime += dt; this.applyNudge(); }
  }

  private applyGlow() {
    const breath = reducedMotion() ? 1 : 0.86 + 0.14 * Math.sin(this.time * 1.25);
    const v = (this.glowLevel * breath + this.glowBoost) * this.goalGain;
    this.glowMat.uniforms.uIntensity.value = v;
    this.shaftMat.uniforms.uGlow.value = v;
    if (this.haloMat) this.haloMat.uniforms.uIntensity.value = v;
  }

  private updateGlint(dt: number, rm: boolean) {
    if (!this.glassCells.length) return;
    if (this.glintT < 0) {
      if (rm) return;
      this.glintWait -= dt;
      if (this.glintWait > 0) return;
      const whole = this.glassCells.filter((c) => !c.gt.isBroken);
      if (!whole.length) { this.glintWait = 1; return; }
      whole[Math.floor(Math.random() * whole.length)].g.add(this.glint);
      this.glint.visible = true;
      this.glintT = 0;
    }
    this.glintT = Math.min(1, this.glintT + dt / 0.9);
    const u = this.glintMat.uniforms;
    u.uSweep.value = -0.25 + 1.5 * this.glintT;
    u.uI.value = 0.32 * Math.sin(Math.PI * this.glintT);
    if (this.glintT >= 1) {
      this.glint.visible = false;
      this.glintT = -1;
      this.glintWait = 2.5 + Math.random() * 4;
    }
  }

  dispose() {
    for (const tag of this.tags) cancelTweens(tag);
    for (const gt of this.glass.values()) gt.dispose();
    for (const st of this.sand.values()) st.dispose();
    this.warmup?.dispose();
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }
}
