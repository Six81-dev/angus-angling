/**
 * Sky model shared by the dome, the reflection pass and the baked environment map.
 * Cumulus are lit by comparing cloud density here with density a step toward the sun.
 */
export const SKY_VERTEX = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = position;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  }
`;

export const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uBottomColor;
  uniform vec3 uFogColor;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uCloudTint;
  uniform float uCloudOpacity;
  uniform float uTime;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  const mat2 ROT = mat2(1.62, 1.18, -1.18, 1.62);
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = ROT * p;
      a *= 0.5;
    }
    return v;
  }
  float cumulus(vec2 uv, float cover) {
    float big = noise(uv * 0.42 + 7.3);
    return smoothstep(cover, cover + 0.30, fbm(uv) + (big - 0.5) * 0.36);
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = dir.y;
    vec3 L = normalize(uSunDir);
    float mu = max(dot(dir, L), 0.0);

    float up = clamp(h, 0.0, 1.0);
    vec3 sky = mix(uHorizonColor, uTopColor, 1.0 - pow(max(1.0 - up, 0.0001), 2.6));
    // Scattering brightens the whole sunward side, tightest near the sun
    if (mu > 0.0001) {
      sky += uSunColor * (0.10 * pow(mu, 3.0) + 0.22 * pow(mu, 14.0) + 0.55 * pow(mu, 180.0));
    }
    sky = mix(sky, uSunColor * 14.0, smoothstep(0.99965, 0.99985, mu));

    if (h > 0.01) {
      // Thin high cirrus, stretched along the wind
      vec2 cuv = dir.xz / (h + 0.16);
      float cirrus = fbm(cuv * vec2(0.55, 1.9) + vec2(uTime * 0.0025, 3.0));
      cirrus = smoothstep(0.48, 0.95, cirrus) * smoothstep(0.04, 0.35, h);
      sky = mix(sky, mix(uCloudTint, uSunColor, 0.45) * 1.08, cirrus * 0.42);

      vec2 uv = dir.xz / (h + 0.10) * 0.95 + vec2(uTime * 0.006, uTime * 0.0015);
      float cover = mix(0.66, 0.40, uCloudOpacity);
      float d = cumulus(uv, cover);
      if (d > 0.002) {
        float toward = cumulus(uv + L.xz * 0.20 / (L.y + 0.35), cover);
        float lit = exp(-toward * 1.5) * mix(1.0, 0.72, d);
        vec3 shade = mix(uTopColor, uHorizonColor, 0.55) * 0.55 + uCloudTint * 0.26;
        vec3 bright = uCloudTint * 0.62 + uSunColor * 0.52;
        vec3 cloud = mix(shade, bright, lit);
        if (mu > 0.0001) {
          cloud += uSunColor * pow(mu, 9.0) * (1.0 - d) * 1.3; // silver lining
        }
        sky = mix(sky, cloud, d * smoothstep(0.01, 0.17, h) * 0.94);
      }
    }
    // Melt into the haze the terrain and water fade to
    float sunHaze = mu > 0.0001 ? pow(mu, 4.0) : 0.0;
    sky = mix(sky, uFogColor + uSunColor * 0.12 * sunHaze, exp(-max(h, 0.0) * 13.0) * 0.8);
    if (h < 0.0) sky = mix(sky, uBottomColor, clamp(-h * 3.5, 0.0, 1.0));

    gl_FragColor = vec4(clamp(sky, 0.0, 14.0), 1.0);
  }
`;
