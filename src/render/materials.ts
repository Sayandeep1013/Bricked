// Shaders (from Seamline): three-tone face shading with procedural grain, background gradient,
// dust motes, soft shadow.
import * as THREE from 'three';
import type { Palette } from './palette';
import { NOISE_GLSL } from './noise.glsl';

/** World-space camera right vector, shared by every three-tone material. */
export const camRight = { value: new THREE.Vector3(1, 0, -1).normalize() };

/** Shared by every three-tone material: camera, depth-tint and shadow settings. */
export const depthUniforms = {
  uViewDir: { value: new THREE.Vector3(1, 1, 1).normalize() },
  uTarget: { value: new THREE.Vector3() },
  /** Effective depth at which the tint is 0 (nearest) and full (farthest). */
  uDepthNear: { value: 5 },
  uDepthFar: { value: -5 },
  uTintStrength: { value: 0.16 },
  uBg: { value: new THREE.Color('#E3DC4E') },
  /** Multiplier inside shadows (linear): warm, never grey. */
  uShadowTint: { value: new THREE.Color(0.74, 0.66, 0.48) },
};

/** Shared lighting look. Stage keeps uLightDir and uTime current; the rest are tuning knobs. */
export const lookUniforms = {
  /** World direction from the scene toward the key light (for the metal glint). */
  uLightDir: { value: new THREE.Vector3(-2.5, 20, -4).normalize() },
  /** Seconds; drives only the slow sheen on metal. */
  uTime: { value: 0 },
  /** Scale of the darkening toward the base of side faces (1 = default). */
  uAo: { value: 1 },
  /** Darkening of faces just above the tile tops, so resting pieces sit on the board. */
  uContact: { value: 0.1 },
  /** Faint light line along the top of side faces (0 turns it off). */
  uRim: { value: 0.05 },
};

export type Grain = 'none' | 'stone' | 'clay' | 'glass' | 'plate' | 'beam' | 'metal';

export interface ToneOptions {
  /** Makes the material transparent (and stops depth writes). */
  opacity?: number;
  /** Procedural surface texture, computed in the shader. Default 'none'. */
  grain?: Grain;
  /** Lets `material.clippingPlanes` work (also clips the shadow). */
  clip?: boolean;
}

const GRAIN_ID: Record<Grain, number> = { none: 0, stone: 1, clay: 2, glass: 3, plate: 4, beam: 5, metal: 6 };
/** Grains laid out relative to the mesh's own bounding box (centre, long axis, edges). */
const BOX_GRAINS: ReadonlySet<Grain> = new Set<Grain>(['glass', 'plate', 'beam', 'metal']);

const TONE_VERT = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>
  #include <clipping_planes_pars_vertex>
  attribute vec2 aFace;
  varying vec3 vN;
  varying vec3 vW;
  varying vec3 vO;
  varying vec2 vFace;
  void main() {
    #include <beginnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <project_vertex>
    #include <clipping_planes_vertex>
    #include <worldpos_vertex>
    #include <shadowmap_vertex>
    mat4 toWorld = modelMatrix;
    #ifdef USE_INSTANCING
      toWorld = modelMatrix * instanceMatrix;
    #endif
    vN = normalize(mat3(toWorld) * normal);
    vW = (toWorld * vec4(position, 1.0)).xyz;
    // Object space: the grain rides along with a rolling brick instead of swimming through it.
    vO = position;
    vFace = aFace;
  }`;

const TONE_FRAG = /* glsl */ `
  #include <common>
  #include <packing>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  #include <clipping_planes_pars_fragment>
  uniform vec3 uTop, uLeft, uRight, uCamRight, uViewDir, uTarget, uBg, uShadowTint;
  uniform vec3 uLightDir, uBoxMin, uBoxMax;
  uniform float uOpacity, uDepthShift, uDepthNear, uDepthFar, uTintStrength;
  uniform float uGrainAmt, uAo, uContact, uRim, uTime;
  varying vec3 vN;
  varying vec3 vW;
  varying vec3 vO;
  varying vec2 vFace;
  ${NOISE_GLSL}

  // Per-channel brightness multiplier offset. Colours are linear here, so about ±0.08 reads as
  // ±3-4% on screen: texture you notice up close, never grit at phone size.
  vec3 toneGrain(vec3 n, float isTop, float isSide) {
    vec3 bc = 0.5 * (uBoxMin + uBoxMax);
    vec3 bh = max(0.5 * (uBoxMax - uBoxMin), vec3(1e-3));
    vec3 g = vec3(0.0);
  #if GRAIN == 1
    // Stone: world XZ so neighbouring tiles differ; object Y so a tile rising in keeps its face.
    vec3 q = vec3(vW.x, vO.y, vW.z);
    vec2 cell = floor(vW.xz - vO.xz + 0.5);
    float tileVar = (gHash(vec3(cell, 3.7)) - 0.5) * 0.05;
    float mott = (gFbm(q * 0.85) - 0.5) * 0.22 + (gNoise(q * 3.5 + 11.0) - 0.5) * 0.05;
    float s = gNoise(q * 21.0);
    float spk = (smoothstep(0.74, 0.9, s) - smoothstep(0.74, 0.9, 1.0 - s)) * gDetail(q, 21.0);
    // Worn, slightly lighter chips along the top bevel.
    float zone = max(smoothstep(0.84, 0.98, abs(vFace.x)) * isTop,
                     (1.0 - smoothstep(0.0, 0.16, vFace.y)) * isSide);
    float wear = zone * smoothstep(0.5, 0.78, gNoise(q * 7.0 + 5.0)) * gDetail(q, 7.0);
    g = vec3(tileVar + mott + spk * 0.05 + wear * 0.08);
  #elif GRAIN == 2
    // Fired clay: soft firing patches with a slight warm shift, fine grain, a few tiny pores.
    vec3 q = vO;
    float mott = gFbm(q * 2.4 + 3.1) - 0.5;
    float fine = (gNoise(q * 22.0) - 0.5) * gDetail(q, 22.0);
    float pore = gPores(q * 7.0, 0.2, 0.22) * gDetail(q, 16.0);
    g = vec3(mott * 0.2 + fine * 0.1 - pore * 0.14);
    g += vec3(0.03, -0.01, -0.03) * mott * 2.5;
  #elif GRAIN == 3
    // Frosted glass: fine frost, faint diagonal streaks, a brighter band just inside the edge.
    vec3 q = vO - bc;
    float frost = (gNoise(q * 26.0) - 0.5) * gDetail(q, 26.0);
    float diag = (q.x + q.z) * 7.0 + q.y * 3.0 + gNoise(q * 2.2) * 1.6;
    float streak = smoothstep(0.8, 1.0, sin(diag * 6.2832)) * (0.5 + 0.5 * gNoise(q * 3.0 + 9.0));
    streak *= gDetail(q, 10.0);
    vec2 e = abs(q.xz) / bh.xz;
    float edge = max(e.x, e.y);
    float rim = smoothstep(0.76, 0.88, edge) * (1.0 - smoothstep(0.9, 0.99, edge)) * isTop;
    rim += (1.0 - smoothstep(0.0, 0.14, vFace.y)) * isSide * 0.5;
    // Centred a little below 1: the glass top is near white, so lift only the rim.
    g = vec3(frost * 0.08 + streak * 0.07 + rim * 0.12 - 0.05);
  #elif GRAIN == 4
    // Brushed plate: fine concentric rings around the plate's centre, lighter in the middle.
    vec3 q = vO - bc;
    float r = length(q.xz);
    float rr = r * 14.0 + gNoise(vec3(q.xz * 3.0, 1.0)) * 0.6;
    float rings = sin(rr * 6.2832) * gDetail(vec3(r), 14.0);
    float brush = (gNoise(vec3(r * 32.0, q.y * 32.0, 2.0)) - 0.5) * gDetail(q, 32.0);
    float centre = 1.0 - smoothstep(0.0, max(bh.x, bh.z), r);
    g = vec3((rings * 0.04 + centre * 0.04) * isTop + brush * 0.06);
  #elif GRAIN == 5
    // Wood: grain lines running along the beam's long axis, wobbling slowly, with fine fibres.
    vec3 q = vO - bc;
    bool alongX = bh.x >= bh.z;
    float u = alongX ? q.x : q.z;
    float v = alongX ? q.z : q.x;
    float ph = (v * 0.8 + q.y * 0.6) * 9.0 + gFbm(vec3(u * 0.7, v * 2.0, q.y * 2.0)) * 2.4;
    float lines = 0.5 + 0.5 * sin(ph * 6.2832);
    lines *= lines;
    float fibre = (gNoise(vec3(u * 3.0, v * 40.0, q.y * 40.0)) - 0.5) * gDetail(q, 40.0);
    g = vec3((lines - 0.35) * 0.12 * gDetail(q, 12.0) + fibre * 0.06);
  #elif GRAIN == 6
    // Brushed metal: streaks along the long axis, a view-dependent glint that follows the
    // streaks, and a very slow sheen drifting across.
    vec3 q = vO - bc;
    bool alongX = bh.x >= bh.z;
    float u = alongX ? q.x : q.z;
    float v = alongX ? q.z : q.x;
    float raw = gNoise(vec3(u * 2.5, v * 70.0, q.y * 70.0));
    float brush = (raw - 0.5) * gDetail(q, 35.0);
    vec3 h = normalize(normalize(uLightDir) + uViewDir);
    float spec = pow(max(dot(n, h), 0.0), 8.0) * (0.6 + 0.8 * mix(0.5, raw, gDetail(q, 35.0)));
    float sheen = 0.5 + 0.5 * sin(dot(vW, vec3(1.7, 0.9, -1.7)) * 2.0 - uTime * 0.5);
    g = vec3(brush * 0.09 + spec * 0.12 + sheen * 0.04 - 0.05);
  #endif
    return g;
  }

  void main() {
    #include <clipping_planes_fragment>
    vec3 n = normalize(vN);
    vec3 side = mix(uLeft, uRight, smoothstep(-0.25, 0.25, dot(n, uCamRight)));
    vec3 c = mix(side, uTop, smoothstep(0.35, 0.65, n.y));
    c = mix(c, uRight * 0.85, smoothstep(-0.35, -0.65, n.y));
    float isTop = step(0.5, n.y);
    float isSide = 1.0 - step(0.5, abs(n.y));
  #if GRAIN > 0
    c *= 1.0 + toneGrain(n, isTop, isSide) * uGrainAmt;
  #endif
    // Solidity: a bevel glint along top edges, a faint rim along the top of side faces.
    c = mix(c, min(c * 1.06 + 0.035, vec3(1.0)), smoothstep(0.78, 0.96, abs(vFace.x)) * isTop);
    c *= 1.0 + uRim * (1.0 - smoothstep(0.0, 0.08, vFace.y)) * isSide;
    // Ambient occlusion: side faces darken toward their base, mostly in the lower half; and any
    // face just above the tile tops darkens, so a resting brick or plate sits on the board.
    float ao = 0.07 * vFace.y + 0.11 * smoothstep(0.45, 1.0, vFace.y);
    float contact = (1.0 - smoothstep(0.0, 0.22, vW.y)) * smoothstep(0.0, 0.015, vW.y) * (1.0 - isTop);
    c *= max(0.0, 1.0 - uAo * ao - uContact * contact);
    // Soft warm shadow from the level light.
    float sh = getShadowMask();
    c = mix(c * uShadowTint, c, sh);
    // Gentle fade toward the background with (join-adjusted) depth.
    float d = dot(vW - uTarget, uViewDir) + uDepthShift;
    c = mix(c, uBg, smoothstep(uDepthNear, uDepthFar, d) * uTintStrength);
    gl_FragColor = vec4(c, uOpacity);
    #include <colorspace_fragment>
  }`;

/**
 * Keeps uBoxMin/uBoxMax on the mesh being drawn, so box-relative grains (glass rim, plate rings,
 * beam and metal direction) need no setup from the board. A material shared by meshes with
 * different geometry re-uploads its uniforms only when the box actually changes.
 */
function trackBox(m: THREE.ShaderMaterial) {
  m.userData.trackBox = true;
  m.onBeforeRender = (_r, _s, _c, geometry) => {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bb = geometry.boundingBox;
    if (!bb) return;
    const lo = m.uniforms.uBoxMin.value as THREE.Vector3;
    const hi = m.uniforms.uBoxMax.value as THREE.Vector3;
    if (lo.equals(bb.min) && hi.equals(bb.max)) return;
    lo.copy(bb.min);
    hi.copy(bb.max);
    m.uniformsNeedUpdate = true;
  };
}

/**
 * Three-tone flat shading by face normal, plus the depth cues:
 * - soft shadows from the level light (warm-tinted, never grey);
 * - darker toward the bottom of side faces and just above the board, a faint bevel highlight
 *   on top edges and a rim along the top of side faces;
 * - an optional procedural grain (see `Grain`), always within a few percent of the flat tone;
 * - a slight fade toward the background with depth. `uDepthShift` lets a joined piece borrow its
 *   partner's depth so a perceptual seam never shows a colour step.
 * Per-material uniforms: uTop, uLeft, uRight, uOpacity, uDepthShift, uGrainAmt (grain strength,
 * default 1; e.g. 1.6 for a rougher split face), uBoxMin/uBoxMax (kept automatically).
 */
export function toneMaterial(top: string, left: string, right: string, opts: ToneOptions = {}): THREE.ShaderMaterial {
  const grain = opts.grain ?? 'none';
  const m = new THREE.ShaderMaterial({
    lights: true,
    clipping: opts.clip === true,
    transparent: opts.opacity !== undefined,
    depthWrite: opts.opacity === undefined,
    defines: { GRAIN: GRAIN_ID[grain] },
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      uTop: { value: new THREE.Color(top) },
      uLeft: { value: new THREE.Color(left) },
      uRight: { value: new THREE.Color(right) },
      uCamRight: camRight,
      uOpacity: { value: opts.opacity ?? 1 },
      uDepthShift: { value: 0 },
      uGrainAmt: { value: 1 },
      uBoxMin: { value: new THREE.Vector3(-0.5, -0.5, -0.5) },
      uBoxMax: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
      ...depthUniforms,
      ...lookUniforms,
    },
    vertexShader: TONE_VERT,
    fragmentShader: TONE_FRAG,
  });
  // The shadow depth pass honours the same planes, so a sinking brick's shadow is clipped too.
  if (opts.clip) m.clipShadows = true;
  if (BOX_GRAINS.has(grain)) trackBox(m);
  return m;
}

/** Uniforms each variant keeps for itself; everything else stays shared with the base. */
const OWN_UNIFORMS = ['uDepthShift', 'uBoxMin', 'uBoxMax'];

/** A copy of a tone material with its own depth shift (other uniforms stay shared by reference). */
export function toneVariant(base: THREE.ShaderMaterial) {
  const m = base.clone();
  for (const k of Object.keys(base.uniforms)) if (!OWN_UNIFORMS.includes(k)) m.uniforms[k] = base.uniforms[k];
  m.uniforms.uDepthShift = { value: 0 };
  // The box tracker must write this copy's own box uniforms, not the base's.
  if (base.userData.trackBox) trackBox(m);
  return m;
}

/** Full-screen backdrop: vertical gradient, a soft light pool behind the board, gentle vignette. */
export function backgroundMesh(p: Palette) {
  const mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uTop: { value: new THREE.Color(p.bgTop) },
      uBot: { value: new THREE.Color(p.bgBottom) },
      uWarm: { value: new THREE.Color(p.glow) },
      uTime: { value: 0 },
      uVig: { value: 0.14 },
      uGlow: { value: 0.09 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uTop, uBot, uWarm;
      uniform float uTime, uVig, uGlow;
      varying vec2 vUv;
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      void main() {
        float t = vUv.y + 0.025 * sin(uTime * 0.05 + vUv.x * 2.0);
        vec3 c = mix(uBot, uTop, smoothstep(0.0, 1.0, t));
        // A soft pool of light a little above centre, breathing very slowly.
        vec2 g = (vUv - vec2(0.5, 0.56)) * vec2(1.0, 1.3);
        float pool = 1.0 - smoothstep(0.0, 0.6, length(g));
        c = mix(c, uWarm, uGlow * pool * (0.85 + 0.15 * sin(uTime * 0.21)));
        // Gentle vignette: flat in the middle, easing off toward the corners.
        vec2 d = (vUv - 0.5) * vec2(1.0, 0.9);
        c *= 1.0 - uVig * smoothstep(0.15, 0.75, length(d));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (ign(gl_FragCoord.xy) - 0.5) / 255.0; // dither against banding
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

/** Slow drifting dust motes, animated entirely on the GPU. */
export function dustMotes(p: Palette, center: THREE.Vector3, box: THREE.Vector3, count = 120) {
  const seeds = new Float32Array(count * 4).map(() => Math.random());
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  // gl_PointSize is in device pixels: scale with the (clamped) pixel ratio so motes keep their size.
  const dpr = Math.min(typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1, 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uBox: { value: box },
      uCenter: { value: center },
      uSize: { value: 2.6 * dpr },
      uColor: { value: new THREE.Color(p.mote) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime, uSize;
      uniform vec3 uBox, uCenter;
      varying float vA;
      void main() {
        vec3 q = (aSeed.xyz - 0.5) * uBox;
        float h = mod(aSeed.y * uBox.y + uTime * (0.03 + 0.05 * aSeed.w), uBox.y);
        q.y = h - 0.5 * uBox.y;
        // Lazy sideways drift on two slow, unrelated periods per mote.
        q.x += 0.35 * sin(uTime * (0.11 + 0.08 * aSeed.z) + aSeed.w * 6.28);
        q.z += 0.35 * cos(uTime * (0.09 + 0.07 * aSeed.x) + aSeed.x * 6.28);
        float f = h / uBox.y;
        float twinkle = 0.75 + 0.25 * sin(uTime * (0.4 + 0.5 * aSeed.z) + aSeed.x * 40.0);
        vA = smoothstep(0.0, 0.15, f) * smoothstep(1.0, 0.8, f) * (0.25 + 0.3 * aSeed.w) * twinkle;
        gl_PointSize = uSize * (0.6 + 0.8 * aSeed.z);
        gl_Position = projectionMatrix * viewMatrix * vec4(uCenter + q, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(uColor, vA * smoothstep(0.5, 0.1, d));
        #include <colorspace_fragment>
      }`,
  });
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;
  return points;
}

/** Soft warm contact shadow (never grey/black). */
export function blobShadowMaterial(color: string) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const cx = cv.getContext('2d')!;
  const c = new THREE.Color(color);
  const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
  const gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},0.42)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  cx.fillStyle = gr;
  cx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  });
}
