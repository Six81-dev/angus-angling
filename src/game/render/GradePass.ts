import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { WeatherPreset } from '../types';

const LOOKS: Record<WeatherPreset, { shadow: string; light: string; sat: number; shafts: number }> = {
  dawn: { shadow: '#2c4a66', light: '#ffd9ae', sat: 1.06, shafts: 0.5 },
  noon: { shadow: '#27485a', light: '#fff2da', sat: 1.1, shafts: 0.22 },
  sunset: { shadow: '#33305c', light: '#ffc08a', sat: 1.06, shafts: 0.6 },
  mist: { shadow: '#3d5058', light: '#e9f0f0', sat: 0.94, shafts: 0.3 },
};

/** Final look: sun shafts, underwater shimmer, split-tone grade, vignette and fine grain. */
export class GradePass extends ShaderPass {
  private readonly ndc = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private shaftGain = 0.4;
  private shaftsEnabled = true;

  constructor() {
    super({
      name: 'GradePass',
      uniforms: {
        tDiffuse: { value: null },
        uTime: { value: 0 },
        uAspect: { value: 1.6 },
        uUnder: { value: 0 },
        uSunUv: { value: new THREE.Vector2(0.5, 0.5) },
        uShafts: { value: 0 },
        uSunColor: { value: new THREE.Color(1, 1, 1) },
        uShadowTint: { value: new THREE.Color('#2c4a66') },
        uLightTint: { value: new THREE.Color('#ffd9ae') },
        uSat: { value: 1.05 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uTime;
        uniform float uAspect;
        uniform float uUnder;
        uniform vec2 uSunUv;
        uniform float uShafts;
        uniform vec3 uSunColor;
        uniform vec3 uShadowTint;
        uniform vec3 uLightTint;
        uniform float uSat;
        varying vec2 vUv;

        float hash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }

        void main() {
          vec2 uv = vUv;
          if (uUnder > 0.01) {
            uv += uUnder * 0.0016 * vec2(
              sin(uv.y * 21.0 + uTime * 1.6) + sin(uv.y * 9.0 - uTime * 1.1),
              cos(uv.x * 17.0 * uAspect + uTime * 1.3)
            );
          }
          vec2 c = uv - 0.5;
          float r2 = dot(c, c);
          // A breath of lens dispersion toward the corners only
          vec2 ca = c * r2 * 0.006;
          vec3 col = vec3(texture2D(tDiffuse, uv + ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - ca).b);
          if (!(col.r >= 0.0)) col.r = 0.0;
          if (!(col.g >= 0.0)) col.g = 0.0;
          if (!(col.b >= 0.0)) col.b = 0.0;

          float n = hash(gl_FragCoord.xy + fract(uTime) * 61.0);
          if (uShafts > 0.003) {
            vec2 stepv = (uSunUv - uv) / 14.0 * 0.85;
            vec2 q = uv + stepv * n;
            float acc = 0.0;
            float w = 1.0;
            for (int i = 0; i < 14; i++) {
              vec3 s = texture2D(tDiffuse, clamp(q, 0.001, 0.999)).rgb;
              if (!(s.r >= 0.0) || !(s.g >= 0.0) || !(s.b >= 0.0)) s = vec3(0.0);
              acc += smoothstep(0.78, 1.0, dot(s, vec3(0.3, 0.55, 0.15))) * w;
              w *= 0.93;
              q += stepv;
            }
            float fall = exp(-length((uSunUv - uv) * vec2(uAspect, 1.0)) * 1.5);
            col += (1.0 - col) * uSunColor * (acc / 14.0) * uShafts * fall;
          }

          float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(l), col, uSat);
          vec3 tone = mix(uShadowTint, uLightTint, smoothstep(0.05, 0.85, l));
          col = mix(col, col * tone * (0.62 / max(dot(tone, vec3(0.333)), 0.05)) + col * 0.38, 0.22);
          col = mix(col, col * col * (3.0 - 2.0 * col), 0.24);
          col *= 1.0 - smoothstep(0.16, 0.62, r2) * 0.3;
          col += (n - 0.5) * 0.016;
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `,
    });
  }

  public setLook(weather: WeatherPreset): void {
    const k = LOOKS[weather];
    // Working in display space here, so read the hex values as they are
    this.uniforms.uShadowTint.value.setStyle(k.shadow, THREE.LinearSRGBColorSpace);
    this.uniforms.uLightTint.value.setStyle(k.light, THREE.LinearSRGBColorSpace);
    this.uniforms.uSat.value = k.sat;
    this.shaftGain = k.shafts;
  }

  public setShaftsEnabled(enabled: boolean): void {
    this.shaftsEnabled = enabled;
    if (!enabled) this.uniforms.uShafts.value = 0;
  }

  public sync(
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    underwater: boolean,
    time: number,
    dt: number
  ): void {
    const u = this.uniforms;
    u.uTime.value = time % 1000;
    u.uAspect.value = camera.aspect;
    u.uUnder.value = THREE.MathUtils.damp(u.uUnder.value, underwater ? 1 : 0, 8, dt);
    camera.getWorldDirection(this.fwd);
    const facing = this.fwd.dot(sunDir);
    this.ndc.copy(camera.position).addScaledVector(sunDir, 200).project(camera);
    u.uSunUv.value.set(this.ndc.x * 0.5 + 0.5, this.ndc.y * 0.5 + 0.5);
    const off = Math.max(Math.abs(this.ndc.x), Math.abs(this.ndc.y));
    const vis = facing > 0.1 ? 1 - THREE.MathUtils.smoothstep(off, 1.0, 1.7) : 0;
    u.uShafts.value = this.shaftsEnabled ? vis * this.shaftGain * (underwater ? 0.6 : 1) : 0;
    u.uSunColor.value.copy(sunColor);
  }
}
