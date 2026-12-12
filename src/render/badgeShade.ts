// How badges are shaded (badge.ts): fired clay in a flat light from the upper left.
import * as THREE from 'three';
import { NOISE_GLSL } from './noise.glsl';

const VERT = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>
  varying vec3 vN, vO, vC;
  void main() {
    #include <beginnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <project_vertex>
    #include <worldpos_vertex>
    #include <shadowmap_vertex>
    vN = mat3(modelMatrix) * normal;
    vO = position;
    vC = color;
  }`;

const FRAG = /* glsl */ `
  #include <common>
  #include <packing>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  varying vec3 vN, vO, vC;
  uniform float uShow;
  ${NOISE_GLSL}

  void main() {
    vec3 n = normalize(vN), c = vC;
    // As smooth as the brick you play: no grain to see, only the kiln's faintest unevenness.
    c *= 1.0 + (gFbm(vO * 2.4 + 3.0) - 0.5) * 0.05;

    // Flat light from the upper left: the face keeps its colour, the top is lighter, the right and
    // the underside darker, and the hairline chamfers flash.
    float l = dot(n, normalize(vec3(-0.46, 0.72, 0.55)));
    float tone = l > 0.0 ? 0.49 + 0.93 * l : 0.49 + 0.2 * l;
    float sh = getShadowMask();
  #ifdef SOFT
    // A lighter shadow that lets the folds under it keep their two sides.
    c *= tone * mix(0.8, 1.0, sh);
  #else
    c *= min(tone, mix(0.56, 2.0, sh)) * mix(vec3(0.97, 0.9, 0.94), vec3(1.0), sh);
  #endif
    gl_FragColor = vec4(min(c, vec3(1.0)), uShow);
    #include <colorspace_fragment>
  }`;

export function clayMaterial(soft = false) {
  return new THREE.ShaderMaterial({
    lights: true, vertexColors: true, defines: soft ? { SOFT: '' } : {},
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), uShow: { value: 1 } },
    vertexShader: VERT, fragmentShader: FRAG,
  });
}
