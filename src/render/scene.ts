// Renderer and Seamline's true-isometric orthographic camera, fixed in view 0 (GAME_PLAN §4.1).
import * as THREE from 'three';
import { camRight, depthUniforms, lookUniforms } from './materials';

export interface StageOptions {
  /** CSS-pixel size of the canvas. Defaults to the window (the main game is full screen). */
  size?: () => { w: number; h: number };
  /** Share of the screen height the level may use; the rest is left for the HUD. Default 0.76. */
  hudFraction?: number;
  /** Soft shadow map. Default true; small demo stages can turn it off. */
  shadows?: boolean;
}

const windowSize = () => ({ w: window.innerWidth, h: window.innerHeight });

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  readonly light = new THREE.DirectionalLight(0xffffff, 1);
  private target = new THREE.Vector3();
  private halfExtent = { x: 5, y: 5 };
  private readonly size: () => { w: number; h: number };
  private readonly hudFraction: number;
  private readonly onResize = () => this.resize();
  private lastSize = '';
  /** This stage's share of the global shader uniforms, re-applied before each render so a demo
   *  stage and the main stage never see each other's depth range or light. */
  private depthNear = 5;
  private depthFar = -5;
  private lightDir = new THREE.Vector3(-2.5, 20, -4).normalize();

  constructor(canvas: HTMLCanvasElement, opts: StageOptions = {}) {
    this.size = opts.size ?? windowSize;
    this.hudFraction = opts.hudFraction ?? 0.76;
    const shadows = opts.shadows ?? true;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: import.meta.env.DEV });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Material clipping planes (the brick sinking into the goal shaft).
    this.renderer.localClippingEnabled = true;
    this.renderer.shadowMap.enabled = shadows;
    // PCF in three r186 is a 5-tap rotated Vogel disk on hardware-filtered samples: soft and cheap.
    // A 1024 map keeps it light on phones; the bilinear taps plus radius blur away the texels.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.light.castShadow = shadows;
    this.light.shadow.mapSize.set(1024, 1024);
    this.light.shadow.bias = -0.0006;
    this.light.shadow.normalBias = 0.03;
    this.light.shadow.radius = 4;
    this.scene.add(this.light, this.light.target);
    this.place();
    this.resize();
    window.addEventListener('resize', this.onResize);
  }

  private place() {
    const dir = new THREE.Vector3(1, 1, 1).normalize();
    this.camera.position.copy(this.target).addScaledVector(dir, 100);
    depthUniforms.uViewDir.value.copy(dir);
    depthUniforms.uTarget.value.copy(this.target);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
    camRight.value.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
  }

  /** Centre and zoom on the level's points. */
  fit(points: THREE.Vector3[], margin = 1.1) {
    const box = new THREE.Box3().setFromPoints(points);
    this.target.copy(box.getCenter(new THREE.Vector3()));
    this.place();
    const inv = this.camera.matrixWorldInverse;
    const sb = new THREE.Box3().setFromPoints(points.map((p) => p.clone().applyMatrix4(inv)));
    this.target.copy(sb.getCenter(new THREE.Vector3()).applyMatrix4(this.camera.matrixWorld));
    const size = sb.getSize(new THREE.Vector3());
    this.halfExtent = { x: (size.x / 2) * margin, y: (size.y / 2) * margin };
    this.place();
    this.resize();
    const r = box.getSize(new THREE.Vector3()).length() / 2 + 2;
    this.depthNear = r * 0.55;
    this.depthFar = -r * 0.85;
    const c = box.getCenter(new THREE.Vector3());
    const offset = new THREE.Vector3(-2.5, 20, -4);
    this.light.position.copy(c).add(offset);
    this.light.target.position.copy(c);
    this.lightDir.copy(offset).normalize();
    const cam = this.light.shadow.camera;
    cam.left = cam.bottom = -r;
    cam.right = cam.top = r;
    cam.near = 1;
    cam.far = 40;
    cam.updateProjectionMatrix();
    this.applyShared();
  }

  /** Writes this stage's camera, depth and light values into the shared shader uniforms. */
  private applyShared() {
    depthUniforms.uTarget.value.copy(this.target);
    depthUniforms.uDepthNear.value = this.depthNear;
    depthUniforms.uDepthFar.value = this.depthFar;
    lookUniforms.uLightDir.value.copy(this.lightDir);
  }

  private dims() {
    const s = this.size();
    return { w: Math.max(1, s.w), h: Math.max(1, s.h) };
  }

  resize() {
    const { w, h } = this.dims();
    if (this.lastSize !== `${w}x${h}`) { this.lastSize = `${w}x${h}`; this.renderer.setSize(w, h, false); }
    const aspect = w / h;
    // Leave room for the HUD: the scene uses the middle `hudFraction` of a portrait screen.
    // The HUD only takes vertical room; the width just needs a small side margin.
    let hy = Math.max(this.halfExtent.y / this.hudFraction, this.halfExtent.x / aspect / 0.94);
    hy = Math.max(hy, 2.5);
    this.camera.top = hy;
    this.camera.bottom = -hy;
    this.camera.left = -hy * aspect;
    this.camera.right = hy * aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Screen-space (CSS px, y down) vector for a world direction. */
  screenVector(world: THREE.Vector3) {
    const { w, h } = this.dims();
    const a = new THREE.Vector3().project(this.camera);
    const b = world.clone().project(this.camera);
    return new THREE.Vector2(((b.x - a.x) * w) / 2, (-(b.y - a.y) * h) / 2);
  }

  /** Absolute CSS px (y down) of a world point within the canvas. */
  screenPoint(world: THREE.Vector3) {
    const { w, h } = this.dims();
    const v = world.clone().project(this.camera);
    return new THREE.Vector2(((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h);
  }

  render() {
    this.applyShared();
    lookUniforms.uTime.value = performance.now() / 1000;
    this.renderer.render(this.scene, this.camera);
  }

  /** Removes the resize listener and frees the WebGL context (demo stages come and go). */
  dispose() {
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    // Browsers cap live contexts; release this one now rather than waiting for GC.
    this.renderer.forceContextLoss();
  }
}
