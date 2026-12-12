// GLSL helpers for the procedural surface grain in the tone shader. Value noise is cheap, smooth
// and has no directional artefacts at the low frequencies we use; everything stays subtle.

export const NOISE_GLSL = /* glsl */ `
  // Hash without sine (Dave Hoskins): stable across GPUs, no precision banding at small coords.
  float gHash(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
  }

  // Smooth 3D value noise in [0, 1].
  float gNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);
    float a = gHash(i);
    float b = gHash(i + vec3(1.0, 0.0, 0.0));
    float c = gHash(i + vec3(0.0, 1.0, 0.0));
    float d = gHash(i + vec3(1.0, 1.0, 0.0));
    float e = gHash(i + vec3(0.0, 0.0, 1.0));
    float f1 = gHash(i + vec3(1.0, 0.0, 1.0));
    float g = gHash(i + vec3(0.0, 1.0, 1.0));
    float h = gHash(i + vec3(1.0, 1.0, 1.0));
    return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y),
               mix(mix(e, f1, u.x), mix(g, h, u.x), u.y), u.z);
  }

  // Three octaves are plenty: the finest is faded out at phone size anyway. Roughly [0.2, 0.8].
  float gFbm(vec3 p) {
    float s = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      s += a * gNoise(p);
      p = p * 2.03 + 17.1;
      a *= 0.5;
    }
    return s / 0.875;
  }

  // 1 while a pattern of the given frequency spans several pixels, fading to 0 as it nears the
  // pixel size. This is what keeps fine grain from shimmering on a moving brick or a small canvas.
  float gDetail(vec3 p, float freq) {
    float w = length(fwidth(p)) * freq;
    return 1.0 - smoothstep(0.22, 0.55, w);
  }

  // Sparse round pits: at most one jittered point per cell, and only some cells get one. The
  // point stays inside its cell so we never need to look at neighbours.
  float gPores(vec3 p, float density, float radius) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 c = 0.3 + 0.4 * vec3(gHash(i + 1.3), gHash(i + 2.9), gHash(i + 5.1));
    float d = length(f - c);
    return step(gHash(i + 7.7), density) * (1.0 - smoothstep(radius * 0.45, radius, d));
  }
`;
