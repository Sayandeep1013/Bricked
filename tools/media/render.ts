// Draws the game's own models as large pictures for the README, the store page and anything else.
// Open /tools/media/ on the dev server; tools/media/shoot.js asks for the pictures and saves them in media/.
import '@fontsource/outfit/600.css';
import * as THREE from 'three';
import { type BadgeSpec, badgeFonts, badgeLight, createBadge } from '../../src/render/badge';
import type { ThemeName } from '../../src/render/palette';
import { Stage } from '../../src/render/scene';
import { streetFor } from '../../src/render/street';

/** Puts the finished picture on the page, pixel for pixel, for shoot.js to save. */
async function put(canvas: HTMLCanvasElement) {
  const img = new Image();
  img.src = canvas.toDataURL('image/png');
  await img.decode();
  // The window is exactly as large as the picture; in vw and vh that holds at any browser zoom.
  img.style.cssText = 'display:block;width:100vw;height:100vh';
  document.body.replaceChildren(img);
}

const gl = document.createElement('canvas');
const r = new THREE.WebGLRenderer({ canvas: gl, antialias: true, alpha: true, preserveDrawingBuffer: true });
r.shadowMap.enabled = true;
r.shadowMap.type = THREE.PCFShadowMap;
r.setClearColor(0, 0);

/** One badge on nothing, `size` px square, turned a little as it is in the game. */
async function badge(spec: BadgeSpec, size: number) {
  await badgeFonts();
  r.setPixelRatio(1);
  r.setSize(size, size);
  const scene = new THREE.Scene(), b = createBadge(spec), light = badgeLight(3.4);
  b.object.rotation.set(-0.12, 0.2, 0);
  scene.add(b.object, light, light.target);
  const box = new THREE.Box3().setFromObject(b.object, true), mid = box.getCenter(new THREE.Vector3()), dim = box.getSize(new THREE.Vector3());
  const half = Math.max(dim.x, dim.y) * 0.52;
  const cam = new THREE.OrthographicCamera(mid.x - half, mid.x + half, mid.y + half, mid.y - half, 0.1, 60);
  cam.position.z = 20;
  r.render(scene, cam);
  await put(gl);
  b.dispose();
  light.dispose();
}

let stage: Stage | null = null, dims = { w: 1, h: 1 };
const FULL = [15, 12, 15, 15];
/** The street, or one house of it, `w` by `h` px. `laid` is how much of every house stands, 0..1. */
async function street(o: { theme: ThemeName; house: number | 'all'; dusk?: boolean; laid?: number; w: number; h: number }) {
  dims = { w: o.w, h: o.h };
  stage ??= new Stage(document.createElement('canvas'), { size: () => dims });
  stage.renderer.setPixelRatio(1);
  stage.resize();
  const s = streetFor({ theme: o.theme, skin: 'terracotta', counts: FULL.map((n, i) => (o.house === 'all' || o.house === i ? Math.round(n * (o.laid ?? 1)) : 0)), total: FULL });
  const air = o.house === 'all' ? 0.05 : 0.11;
  s.insets = { top: air, bottom: air };
  if (o.house !== 'all') s.standAt(o.house);
  // A house on its own has no neighbours to cut off at the edge.
  s['houses'].forEach((h, i) => { h.group.visible = o.house === 'all' || o.house === i; });
  s.showMissing(false);
  void s.evening(!!o.dusk, false);
  void s.focus(o.house, false);
  stage.overlay = s;
  s.open();
  for (let t = 0; t < 240; t++) s.update(1 / 60); // long enough for the smoke to rise
  stage.render();
  await put(stage.renderer.domElement);
}

Object.assign(window, { badge, street, ready: true });
