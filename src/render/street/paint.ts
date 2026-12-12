// What the street is painted with. Walls, roofs and ground use the board's own tone shader with three
// changes: the three tones come from a palette by vertex (so a whole house is one draw call), walls
// turned away from the sun aren't shadowed twice, and evening can fall: everything dims, street lamps
// and doors throw warm light, and windows light up one after the other.
import * as THREE from 'three';
import { camRight, depthUniforms, lookUniforms, toneMaterial } from '../materials';
import type { Palette, ThemeName } from '../palette';
import type { ToneSet } from './kit';

const MAX_TONES = 24;
export const LAMPS = 8;

/** Shared by everything on the street. */
export const evening = {
  /** The light everything stands in: white by day. */
  uAmb: { value: new THREE.Color(1, 1, 1) },
  /** Two lights per house: the street lamp, then the door. xyz = where, w = how bright. */
  uLamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uLampCol: { value: new THREE.Color('#FFB765') },
  uGlowCol: { value: new THREE.Color('#FFDF93') },
  /** How far the fight against the dark is worth drawing: 0 by day, so halos and pools cost nothing. */
  uDark: { value: 0 },
};

const swap = (src: string, from: string | RegExp, to: string) => {
  const out = src.replace(from, () => to);
  // The tone shader belongs to the board. If it ever changes shape, say which line went missing.
  if (out === src) console.warn('street: the tone shader has changed, missing', String(from).slice(0, 60));
  return out;
};

export interface HousePaint {
  solid: THREE.ShaderMaterial;
  glass: THREE.ShaderMaterial;
  /** For the piece in the air: the same colours, but it can fade. */
  moving: THREE.ShaderMaterial;
  movingGlass: THREE.ShaderMaterial;
  /** 0 = dark windows, 1 = all lit. */
  lit: { value: number };
  /** The street lamp in front. */
  lamp: { value: number };
  setTones(t: ToneSet): void;
  dispose(): void;
}

export function housePaint(t: ToneSet, ownLight: THREE.Color): HousePaint {
  const pal = { value: Array.from({ length: MAX_TONES * 3 }, () => new THREE.Color()) };
  const lit = { value: 0 }, lamp = { value: 0 };
  const setTones = (tones: ToneSet) => Object.values(tones).slice(0, MAX_TONES)
    .forEach((three, i) => three.forEach((hex, k) => pal.value[i * 3 + k].set(hex)));
  setTones(t);

  const make = (glass: boolean) => {
    const m = toneMaterial('#fff', '#fff', '#fff', { grain: 'clay', opacity: glass ? 0.3 : undefined });
    m.uniforms.uGrainAmt.value = 0.45;
    Object.assign(m.uniforms, { uPal: pal, uLit: lit, uLamp: lamp, uOwn: { value: ownLight }, uGlass: { value: glass ? 1 : 0 }, ...evening });
    let v = m.vertexShader;
    v = swap(v, 'attribute vec2 aFace;', `attribute vec2 aFace;
      attribute vec3 aTone;
      uniform vec3 uPal[${MAX_TONES * 3}];
      varying vec3 vTop, vLeft, vRight;
      varying float vGlow, vPat;`);
    v = swap(v, 'vFace = aFace;', `vFace = aFace;
      int tone = int(aTone.x + 0.5) * 3;
      vTop = uPal[tone]; vLeft = uPal[tone + 1]; vRight = uPal[tone + 2];
      vGlow = aTone.y; vPat = aTone.z;`);
    m.vertexShader = v;

    let f = m.fragmentShader;
    f = swap(f, 'uniform vec3 uTop, uLeft, uRight, uCamRight', `varying vec3 vTop, vLeft, vRight;
      varying float vGlow, vPat;
      uniform vec3 uAmb, uOwn, uLampCol, uGlowCol;
      uniform vec4 uLamps[${LAMPS}];
      uniform float uDark, uLit, uLamp, uGlass;
      #define uTop vTop
      #define uLeft vLeft
      #define uRight vRight
      uniform vec3 uCamRight`);
    f = swap(f, /void main\(\)\s*\{/, `// Joints between bricks, blocks or boards, as lines a little darker than the wall, and a small
      // difference between one brick and the next. Both fade out before they could shimmer.
      vec3 masonry(vec3 c, vec3 n) {
        if (vPat < 0.5 || abs(n.y) > 0.5) return c;
        float u = dot(vO.xz, normalize(vec2(n.z, -n.x)));
        float v = vO.y - 0.07;
        vec2 size = vPat < 1.5 ? vec2(0.36, 0.15) : vPat < 2.5 ? vec2(0.52, 0.23) : vPat < 3.5 ? vec2(0.135, 50.0) : vec2(50.0, 0.17);
        vec2 q = vec2(u, v) / size;
        float row = floor(q.y);
        if (vPat < 2.5) q.x += 0.5 * mod(row, 2.0);
        vec2 f = abs(fract(q) - 0.5) * size;
        vec2 px = max(fwidth(vec2(u, v)), vec2(1e-4));
        vec2 edge = 0.5 * size - f;
        float w = vPat < 2.5 ? 0.011 : 0.007;
        vec2 l = 1.0 - smoothstep(vec2(w) - px * 0.5, vec2(w) + px * 0.9, edge);
        float seen = clamp(1.6 - 14.0 * max(px.x, px.y), 0.0, 1.0);
        float own = gHash(vec3(floor(q), 4.2)) - 0.5;
        c *= 1.0 + own * 0.16 * step(vPat, 2.5);
        // A thin light on the top edge of each brick, under the joint's shade.
        c *= 1.0 + 0.1 * seen * (1.0 - smoothstep(0.0, 0.03, (1.0 - fract(q.y)) * size.y - w)) * step(vPat, 2.5);
        return c * (1.0 - max(l.x, l.y) * 0.3 * seen);
      }
      void main() {`);
    // A wall facing away from the sun already wears its dark tone: cast shadows only fall on lit sides.
    f = swap(f, 'float sh = getShadowMask();', `c = masonry(c, n);
      vec3 paint = c;
      float sh = mix(1.0, getShadowMask(), smoothstep(0.02, 0.2, dot(n, uLightDir)));`);
    f = swap(f, 'float d = dot(vW - uTarget, uViewDir)', `c *= uAmb * uOwn;
      if (uDark > 0.0) {
        vec3 warm = vec3(0.0);
        for (int i = 0; i < ${LAMPS}; i++) {
          vec3 to = uLamps[i].xyz - vW;
          float q = dot(to, to);
          // Falls off like a lamp, and reaches exactly nothing at 4 units.
          float reach = max(0.0, 1.0 - q / 16.0);
          warm += uLampCol * uLamps[i].w * reach * reach / (1.0 + 0.9 * q) * (0.25 + 0.75 * max(0.0, dot(n, to) / sqrt(q + 1e-4)));
        }
        c += paint * warm * 1.9;
      }
      // Windows come on one after the other: the part after the point is how late.
      float on = vGlow < 0.5 ? 0.0 : vGlow < 1.95 ? smoothstep(fract(vGlow) * 0.75, fract(vGlow) * 0.75 + 0.25, uLit) : uLamp;
      c = mix(c, uGlowCol * (0.93 + 0.07 * n.y), on);
      c = mix(c, uGlowCol, uGlass * uLit * 0.45);
      float d = dot(vW - uTarget, uViewDir)`);
    m.fragmentShader = f;
    return m;
  };
  const solid = make(false), glass = make(true), moving = make(false), movingGlass = make(true);
  return {
    solid, glass, moving, movingGlass, lit, lamp, setTones,
    dispose() { for (const m of [solid, glass, moving, movingGlass]) m.dispose(); },
  };
}

/** How opaque a piece of glass is at rest. */
export const GLASS_ALPHA = 0.3;

// ---------------------------------------------------------------- what is still missing

/** Dashed lines a fixed number of pixels wide. Vertices in [uNext.x, uNext.y) are the next piece: drawn stronger. */
export function dashMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color() }, uAlpha: { value: 0 }, uWidth: { value: 1.6 },
      uRes: { value: new THREE.Vector2(400, 860) }, uNext: { value: new THREE.Vector2(-1, -1) },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aOther;
      attribute vec2 aSide;
      uniform vec2 uRes, uNext;
      uniform float uWidth;
      varying float vAlong, vNext;
      void main() {
        vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec4 b = projectionMatrix * modelViewMatrix * vec4(aOther, 1.0);
        vec2 dir = (b.xy - a.xy) * uRes;
        dir = length(dir) > 1e-3 ? normalize(dir) : vec2(1.0, 0.0);
        float id = float(gl_VertexID);
        vNext = step(uNext.x, id) * step(id + 0.5, uNext.y);
        a.xy += vec2(-dir.y, dir.x) * aSide.x * uWidth * (1.0 + 0.35 * vNext) / uRes;
        // A little toward the camera, so a line is never lost in the edge it follows.
        a.z -= 0.0013;
        vAlong = aSide.y;
        gl_Position = a;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uAlpha;
      varying float vAlong, vNext;
      void main() {
        float dash = smoothstep(0.62, 0.56, abs(fract(vAlong * 5.5) - 0.5) * 2.0);
        gl_FragColor = vec4(uColor, uAlpha * dash * mix(0.42, 1.0, vNext));
        #include <colorspace_fragment>
      }`,
  });
}

/** Fills depth only, so the dashes of a missing house hide behind each other like a real one's edges. */
export const hiddenMaterial = () => new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true /* only so that renderOrder puts it between the outlines */, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 });

// ---------------------------------------------------------------- light, smoke, dust, lanterns

const CUBE = /* glsl */ `
  /** A small cube seen as the game sees it: x = its tone, y = inside or not. */
  vec2 cube(vec2 p) {
    float a = abs(p.x), e = max(a / 0.866, abs(p.y) + a * 0.577);
    float tone = p.y > a * 0.577 ? 1.0 : p.x < 0.0 ? 0.86 : 0.7;
    return vec2(tone, smoothstep(1.0, 0.94, e));
  }`;

const FACING = /* glsl */ `
  // A square that always faces the camera. uPush brings it forward, out of the wall it belongs to.
  vec4 facing(vec3 at, vec2 corner, float size, float push) {
    vec4 mv = modelViewMatrix * vec4(at, 1.0);
    mv.xy += corner * size;
    mv.z += push;
    return projectionMatrix * mv;
  }`;

/** `n` camera-facing squares: aAt (xyz, size), aMore (four numbers for the shader), and the corners. */
export function squares(list: readonly { at: readonly [number, number, number, number]; more: readonly [number, number, number, number] }[]) {
  const at: number[] = [], more: number[] = [], corner: number[] = [], idx: number[] = [];
  list.forEach((q, i) => {
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { at.push(...q.at); more.push(...q.more); corner.push(x, y); }
    idx.push(...[0, 1, 2, 0, 2, 3].map((k) => i * 4 + k));
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Array((list.length * 12)).fill(0), 3));
  g.setAttribute('aAt', new THREE.Float32BufferAttribute(at, 4));
  g.setAttribute('aMore', new THREE.Float32BufferAttribute(more, 4));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
  g.setIndex(idx);
  return g;
}

/** Soft halos round lamps and windows. aMore: house, 1 = windows / 2 = lamp, strength, how late. */
export function haloMaterial(lit: { value: number[] }, lamp: { value: number[] }) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uLits: lit, uLampsOn: lamp, uColor: { value: new THREE.Color('#FFB45E') }, uDark: evening.uDark },
    vertexShader: /* glsl */ `
      attribute vec4 aAt, aMore;
      attribute vec2 aCorner;
      uniform float uLits[4], uLampsOn[4], uDark;
      varying vec2 vC;
      varying float vI;
      ${FACING}
      void main() {
        vC = aCorner;
        int h = int(aMore.x + 0.5);
        float on = aMore.y < 1.5 ? smoothstep(aMore.w * 0.75, aMore.w * 0.75 + 0.25, uLits[h]) : uLampsOn[h];
        vI = on * aMore.z * (0.1 + 0.9 * uDark);
        gl_Position = facing(aAt.xyz, aCorner, aAt.w, aAt.w * 0.9);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying vec2 vC;
      varying float vI;
      void main() {
        float d = max(0.0, 1.0 - length(vC));
        gl_FragColor = vec4(uColor, vI * d * d * (0.35 + 0.65 * d));
        #include <colorspace_fragment>
      }`,
  });
}

/** Chimney smoke: small blocks of it, growing and thinning out. aMore: house, seed. */
export function smokeMaterial(on: { value: number[] }) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uOn: on, uTime: { value: 0 }, uColor: { value: new THREE.Color() }, uAmb: evening.uAmb },
    vertexShader: /* glsl */ `
      attribute vec4 aAt, aMore;
      attribute vec2 aCorner;
      uniform float uOn[4], uTime;
      varying vec2 vC;
      varying float vA;
      ${FACING}
      void main() {
        vC = aCorner;
        float t = fract(uTime * 0.11 + aMore.y);
        vec3 at = aAt.xyz + vec3(0.55 * t * t + 0.07 * sin(uTime * 0.7 + aMore.y * 20.0), 1.7 * t, -0.55 * t * t);
        vA = uOn[int(aMore.x + 0.5)] * smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.45, t);
        gl_Position = facing(at, aCorner, aAt.w * (0.45 + 1.1 * t), 0.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uAmb;
      varying vec2 vC;
      varying float vA;
      ${CUBE}
      void main() {
        vec2 k = cube(vC);
        gl_FragColor = vec4(uColor * k.x * uAmb, vA * 0.6 * k.y);
        #include <colorspace_fragment>
      }`,
  });
}

/** Crumbs of dust where a piece lands. aAt = start and size, aMore = velocity and life; one burst at a time. */
export function dustMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uAge: { value: 9 }, uColor: { value: new THREE.Color() }, uAmb: evening.uAmb },
    vertexShader: /* glsl */ `
      attribute vec4 aAt, aMore;
      attribute vec2 aCorner;
      uniform float uAge;
      varying vec2 vC;
      varying float vA;
      ${FACING}
      void main() {
        vC = aCorner;
        float t = uAge / aMore.w;
        float out_ = 1.0 - exp(-3.2 * uAge);
        vA = t >= 1.0 ? 0.0 : (1.0 - t) * (1.0 - t);
        gl_Position = facing(aAt.xyz + aMore.xyz * out_, aCorner, vA > 0.0 ? aAt.w * (0.5 + 0.9 * t) : 0.0, 0.1);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uAmb;
      varying vec2 vC;
      varying float vA;
      ${CUBE}
      void main() {
        vec2 k = cube(vC);
        gl_FragColor = vec4(uColor * k.x * uAmb, vA * 0.95 * k.y);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Paper lanterns that rise over the roofs and stay, and fireflies over the grass.
 * aAt = where it ends up and its size; aMore = where on the street it starts, seed, how late, 0 lantern / 1 firefly.
 */
export function lanternMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    uniforms: { uRise: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec4 aAt, aMore;
      attribute vec2 aCorner;
      uniform float uRise, uTime;
      varying vec2 vC;
      varying float vA, vFly, vSeed;
      ${FACING}
      void main() {
        vC = aCorner;
        vFly = aMore.w;
        vSeed = aMore.y;
        float k = clamp((uRise - aMore.z * 0.55) / 0.45, 0.0, 1.0);
        k = k * k * (3.0 - 2.0 * k);
        float s = aMore.y * 40.0;
        vec3 drift = vec3(0.35 * sin(uTime * 0.17 + s), 0.3 * sin(uTime * 0.23 + s * 1.7), -0.35 * sin(uTime * 0.17 + s));
        vec3 from = vec3(aMore.x, 0.6, 0.7);
        vec3 at = mix(from, aAt.xyz, vFly > 0.5 ? 1.0 : k) + drift * (vFly > 0.5 ? 1.6 : k);
        float twinkle = vFly > 0.5 ? pow(0.5 + 0.5 * sin(uTime * (1.0 + aMore.y) + s), 3.0) : 0.9 + 0.1 * sin(uTime * 1.3 + s);
        vA = smoothstep(0.0, 0.14, k) * twinkle;
        gl_Position = facing(at, aCorner, aAt.w, 0.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vC;
      varying float vA, vFly, vSeed;
      void main() {
        float d = length(vC);
        float halo = max(0.0, 1.0 - d);
        halo *= halo;
        vec3 warm = mix(vec3(1.0, 0.42, 0.14), vec3(1.0, 0.62, 0.24), vSeed);
        if (vFly > 0.5) {
          float core = smoothstep(0.34, 0.16, d);
          gl_FragColor = vec4(mix(vec3(1.0, 0.8, 0.35), vec3(1.0, 0.95, 0.7), core), vA * max(core, halo * 0.5));
        } else {
          // A square paper lantern, brightest near the flame at its foot.
          float a = abs(vC.x);
          float bag = smoothstep(0.215, 0.195, a) * smoothstep(0.37, 0.35, abs(vC.y) + a * 0.577);
          vec3 paper = mix(vec3(1.0, 0.84, 0.46), warm, smoothstep(-0.28, 0.3, vC.y)) * (vC.x < 0.0 ? 1.0 : 0.82);
          if (vC.y > 0.11 + a * 0.577) paper = warm * 1.1;
          gl_FragColor = vec4(mix(warm, paper, bag), vA * max(bag, halo * 0.55));
        }
        #include <colorspace_fragment>
      }`,
  });
}

/** The lighthouse's two beams: thin wedges of light, strongest at the lamp. */
export function beamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uI: { value: 0 }, uColor: { value: new THREE.Color('#FFE3A0') } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uI;
      uniform vec3 uColor;
      varying vec2 vUv;
      void main() {
        float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
        float along = 1.0 - vUv.x;
        gl_FragColor = vec4(uColor, uI * along * along * smoothstep(0.0, 0.7, across));
        #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- sky

/** Evening over each ground: overhead, middle, and low where the sun went. */
const DUSK: Record<ThemeName, readonly [string, string, string]> = {
  mustard: ['#2B2A4C', '#8A4B5C', '#EBA04C'],
  coral: ['#2E2850', '#93465F', '#F08C62'],
  mint: ['#213650', '#5C5C7C', '#E7A67E'],
  night: ['#101426', '#2C2A45', '#8A5544'],
};

export function skyMesh() {
  const u = {
    uTop: { value: new THREE.Color() }, uBot: { value: new THREE.Color() }, uWarm: { value: new THREE.Color() },
    uVig: { value: 0.14 }, uPool: { value: 0.1 }, uTime: { value: 0 }, uDusk: { value: 0 }, uAspect: { value: 0.5 },
    uD0: { value: new THREE.Color() }, uD1: { value: new THREE.Color() }, uD2: { value: new THREE.Color() },
  };
  const mat = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: u,
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uTop, uBot, uWarm, uD0, uD1, uD2;
      uniform float uVig, uPool, uTime, uDusk, uAspect;
      varying vec2 vUv;
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 c = mix(uBot, uTop, smoothstep(0.0, 1.0, vUv.y));
        vec2 g = (vUv - vec2(0.5, 0.56)) * vec2(1.0, 1.3);
        c = mix(c, uWarm, uPool * (1.0 - smoothstep(0.0, 0.6, length(g))));
        vec2 d = (vUv - 0.5) * vec2(1.0, 0.9);
        c *= 1.0 - uVig * smoothstep(0.15, 0.75, length(d));
        if (uDusk > 0.0) {
          vec3 e = mix(uD2, uD1, smoothstep(0.02, 0.45, vUv.y));
          e = mix(e, uD0, smoothstep(0.35, 0.95, vUv.y));
          // A few early stars, each in its own cell so they never clump.
          vec2 q = vUv * vec2(uAspect, 1.0) * 17.0;
          vec2 cell = floor(q);
          vec2 at = 0.2 + 0.6 * vec2(hash(cell), hash(cell + 7.3));
          float bright = hash(cell + 3.1);
          float star = smoothstep(0.05, 0.015, length(fract(q) - at)) * step(0.45, bright);
          star *= (0.55 + 0.45 * sin(uTime * (0.5 + bright) + bright * 30.0)) * bright;
          e += vec3(1.0, 0.93, 0.8) * star * 0.75 * smoothstep(0.42, 0.8, vUv.y);
          // Night comes from overhead, not everywhere at once.
          c = mix(c, e, smoothstep(0.0, 1.0, clamp(uDusk * 1.6 - 0.6 * (1.0 - vUv.y), 0.0, 1.0)));
        }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  const setTheme = (name: ThemeName, p: Palette) => {
    u.uTop.value.set(p.bgTop); u.uBot.value.set(p.bgBottom); u.uWarm.value.set(p.glow);
    u.uVig.value = p.look.vignette; u.uPool.value = p.look.pool;
    [u.uD0, u.uD1, u.uD2].forEach((x, i) => x.value.set(DUSK[name][i]));
  };
  return { mesh, u, setTheme };
}

/** A flat sheet over everything, for fading the whole street in and out. */
export function coverMesh() {
  const u = { uColor: { value: new THREE.Color() }, uA: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, uniforms: u,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; uniform float uA; void main() { gl_FragColor = vec4(uColor, uA);\n#include <colorspace_fragment>\n}',
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  mesh.visible = false;
  return { mesh, u };
}

// ---------------------------------------------------------------- the player's brick at dusk

/**
 * The brick wears its own skin, whose shader knows nothing of evenings. While it is drawn, the board's
 * shared haze is pointed at it instead: a little of the dusk's colour over the whole brick.
 */
export function dimAtDusk(o: THREE.Object3D, dusk: () => number) {
  const bg = new THREE.Color(), kept = { near: 0, far: 0, amount: 0 };
  o.traverse((x) => {
    if (!(x as THREE.Mesh).isMesh) return;
    const d = depthUniforms;
    x.onBeforeRender = () => {
      bg.copy(d.uBg.value);
      Object.assign(kept, { near: d.uDepthNear.value, far: d.uDepthFar.value, amount: d.uTintStrength.value });
      const k = dusk();
      if (k <= 0) return;
      d.uBg.value.set('#2A1B30');
      d.uDepthNear.value = 1e5; d.uDepthFar.value = 1e5 - 1;
      d.uTintStrength.value = 0.36 * k;
    };
    x.onAfterRender = () => {
      d.uBg.value.copy(bg);
      d.uDepthNear.value = kept.near; d.uDepthFar.value = kept.far; d.uTintStrength.value = kept.amount;
    };
  });
}

/** Points the shared shader settings at the street's own camera and sun. */
export function useStreetLight(cam: THREE.Camera, view: THREE.Vector3, target: THREE.Vector3, near: number, far: number, sun: THREE.Vector3) {
  camRight.value.setFromMatrixColumn(cam.matrixWorld, 0).normalize();
  depthUniforms.uViewDir.value.copy(view);
  depthUniforms.uTarget.value.copy(target);
  depthUniforms.uDepthNear.value = near;
  depthUniforms.uDepthFar.value = far;
  lookUniforms.uLightDir.value.copy(sun);
}
