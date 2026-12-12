// Tiny decal faces (GAME_PLAN §24): "> <" while tipping, "O_O" in free fall, a sleepy "– –" during
// the idle yawn and "^ ^" when petted. Strokes are drawn once into a small canvas atlas, then shown
// on one side of a piece, inside its squash group, so the face stretches and tumbles with it.
import * as THREE from 'three';

export type FaceMood = 'tip' | 'free' | 'sleepy' | 'happy';
const MOODS: readonly FaceMood[] = ['tip', 'free', 'sleepy', 'happy'];

const W = 256, H = 128;
/** World width of a face; a tile is about 1. */
const SIZE = 0.58;
/** 1/s: how fast a face fades in and out. */
const FADE_IN = 18, FADE_OUT = 11;

function drawAtlas() {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H * MOODS.length;
  const g = cv.getContext('2d')!;
  // White strokes: each skin tints them with its own ink.
  g.strokeStyle = g.fillStyle = '#FFFFFF';
  g.lineWidth = 15;
  g.lineCap = g.lineJoin = 'round';
  const line = (...pts: number[]) => {
    g.beginPath();
    g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
    g.stroke();
  };
  const arc = (x: number, y: number, r: number, a0: number, a1: number) => {
    g.beginPath();
    g.arc(x, y, r, a0, a1);
    g.stroke();
  };
  MOODS.forEach((m, i) => {
    g.save();
    g.translate(W / 2, H * (i + 0.5));
    if (m === 'tip') {
      line(-88, -26, -46, 0, -88, 26);
      line(88, -26, 46, 0, 88, 26);
    } else if (m === 'free') {
      arc(-64, -4, 30, 0, Math.PI * 2);
      arc(64, -4, 30, 0, Math.PI * 2);
      line(-16, 30, 16, 30);
    } else if (m === 'sleepy') {
      line(-88, 0, -44, 0);
      line(44, 0, 88, 0);
      // A little yawning mouth.
      g.beginPath();
      g.ellipse(0, 22, 10, 13, 0, 0, Math.PI * 2);
      g.fill();
    } else {
      line(-90, 14, -66, -16, -42, 14);
      line(90, 14, 66, -16, 42, 14);
      arc(0, 14, 15, Math.PI * 0.15, Math.PI * 0.85);
    }
    g.restore();
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; // the face is always seen at a slant
  return t;
}

const inv = new THREE.Quaternion(), out = new THREE.Vector3(), up = new THREE.Vector3(), axis = new THREE.Vector3();
const basis = new THREE.Matrix4();

/** One face, living on one piece. */
export class FaceDecal {
  readonly mesh: THREE.Mesh;
  mood: FaceMood | null = null;
  private readonly geo = new THREE.PlaneGeometry(SIZE, SIZE / 2);
  private readonly mat = new THREE.MeshBasicMaterial({
    transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  private k = 0;
  private left = 0;
  private side = '';

  constructor(parent: THREE.Object3D, private readonly atlas: () => THREE.Texture) {
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.visible = false;
    this.mesh.renderOrder = 5; // after a see-through brick, before the ghost
    // Taps test the piece itself, never its face.
    this.mesh.raycast = () => {};
    parent.add(this.mesh);
  }

  setInk(c: string) { this.mat.color.set(c); }

  /**
   * Put a mood on the side of the piece whose outward direction is nearest `toward` (world).
   * `q` is the piece's orientation, `dims` its size and `screenUp` the world vector that points up
   * on screen, so the face is never upside down. Changing sides restarts the fade.
   */
  show(mood: FaceMood, q: THREE.Quaternion, dims: THREE.Vector3, toward: THREE.Vector3, screenUp: THREE.Vector3, seconds = Infinity) {
    this.left = seconds;
    inv.copy(q).invert();
    out.copy(toward).applyQuaternion(inv);
    let a = 0;
    for (const i of [1, 2]) if (Math.abs(out.getComponent(i)) > Math.abs(out.getComponent(a)) + 1e-4) a = i;
    const sign = Math.sign(out.getComponent(a)) || 1;
    const side = `${a}${sign}`;
    if (this.mesh.visible && this.mood === mood && this.side === side) return;
    if (side !== this.side) this.k = 0;
    this.side = side;

    // Upright: the in-plane axis nearest screen-up; on a tie, eyes side by side along the long side.
    up.copy(screenUp).applyQuaternion(inv);
    let best = -Infinity, ua = 0, us = 1;
    for (const i of [0, 1, 2]) {
      if (i === a) continue;
      const v = up.getComponent(i);
      const score = Math.abs(v) - 0.08 * dims.getComponent(i);
      if (score > best) { best = score; ua = i; us = Math.sign(v) || 1; }
    }
    out.set(0, 0, 0).setComponent(a, sign);
    up.set(0, 0, 0).setComponent(ua, us);
    axis.crossVectors(up, out);
    this.mesh.quaternion.setFromRotationMatrix(basis.makeBasis(axis, up, out));
    this.mesh.position.copy(out).multiplyScalar(dims.getComponent(a) / 2 + 0.004);

    if (mood !== this.mood) {
      const i = MOODS.indexOf(mood), n = MOODS.length;
      const hi = 1 - i / n, lo = 1 - (i + 1) / n;
      const uv = this.geo.getAttribute('uv') as THREE.BufferAttribute;
      uv.setY(0, hi); uv.setY(1, hi); uv.setY(2, lo); uv.setY(3, lo);
      uv.needsUpdate = true;
      this.mood = mood;
    }
    if (!this.mat.map) { this.mat.map = this.atlas(); this.mat.needsUpdate = true; }
    this.mesh.visible = true;
  }

  /** Fade out. */
  hide() { this.left = 0; }

  /** Gone this instant. */
  clear() {
    this.left = this.k = 0;
    this.mood = null;
    this.side = '';
    this.mat.opacity = 0;
    this.mesh.visible = false;
  }

  /** `opacity` is the piece's own fade. */
  update(dt: number, opacity: number) {
    if (!this.mesh.visible) return;
    const on = this.left > 0;
    this.left -= dt;
    this.k += ((on ? 1 : 0) - this.k) * (1 - Math.exp(-(on ? FADE_IN : FADE_OUT) * dt));
    if (!on && this.k < 0.02) { this.clear(); return; }
    this.mat.opacity = 0.9 * this.k * opacity;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}

/** The faces of one brick: they share an atlas that is only drawn when the first face shows. */
export class FaceKit {
  private tex: THREE.Texture | null = null;
  private readonly decals: FaceDecal[] = [];

  add(parent: THREE.Object3D) {
    const d = new FaceDecal(parent, () => (this.tex ??= drawAtlas()));
    this.decals.push(d);
    return d;
  }

  setInk(c: string) { for (const d of this.decals) d.setInk(c); }
  clear() { for (const d of this.decals) d.clear(); }

  dispose() {
    for (const d of this.decals) d.dispose();
    this.tex?.dispose();
  }
}
