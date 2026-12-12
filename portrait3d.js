// Particle portrait: turns one packed portrait PNG (made by _tools/prep.html) into a
// 3D point cloud. PNG channels: R = luminance, G = depth, B = alpha mask.
//
// One THREE.Points per person, drawn by a custom shader:
//   - each particle starts at a random "scatter" position and flies into place as
//     uReveal goes 0 → 1 (staggered per particle), so the face assembles itself;
//   - z comes from the depth map, so the face has real relief when the camera or the
//     mouse-driven tilt moves;
//   - particles near the cursor are pushed aside and brightened (screen space);
//   - a slow horizontal scan band brightens particles as it passes.
import * as THREE from 'three';

const HEIGHT = 5.2;      // world height of the portrait
const DEPTH = 1.5;       // world depth range from the depth map

function loadPixels(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      resolve(ctx.getImageData(0, 0, c.width, c.height));
    };
    img.onerror = reject;
    img.src = url;
  });
}

export async function createPortrait(url, rand, { mobile }) {
  const { width: W, height: H, data } = await loadPixels(url);
  const budget = mobile ? 0.8 : 0.9;
  const pos = [], scatter = [], lum = [], seed = [];
  const scale = HEIGHT / H;
  const passes = mobile ? 1 : 2;     // desktop: up to two particles per pixel for finer detail
  for (let pass = 0; pass < passes; pass++) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const a = data[i + 2] / 255;
    if (a < 0.06) continue;
    const l = data[i] / 255;
    // Denser where the photo is brighter; dark clothes stay sparse, like ink.
    if (rand() > a * (0.38 + 0.62 * Math.pow(l, 0.75)) * budget) continue;
    const z = (data[i + 1] / 255) * DEPTH;
    pos.push((x + rand() - 0.5 - W / 2) * scale, (H / 2 - y + rand() - 0.5) * scale, z);
    // Scatter: a loose shell around the portrait, mostly behind and to the sides.
    const t = rand() * Math.PI * 2, r = 4 + rand() * 7;
    scatter.push(Math.cos(t) * r, (rand() - 0.5) * 9, -3 - rand() * 8 + Math.sin(t) * 2);
    lum.push(l * Math.min(1, a * 1.3));
    seed.push(rand(), rand(), rand());
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('aScatter', new THREE.Float32BufferAttribute(scatter, 3));
  geometry.setAttribute('aLum', new THREE.Float32BufferAttribute(lum, 1));
  geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 3));

  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 }, uReveal: { value: 0 }, uPixelRatio: { value: 1 },
      uMouse: { value: new THREE.Vector2(9, 9) }, uAspect: { value: 1 },
    },
    vertexShader: /* glsl */`
      attribute vec3 aScatter, aSeed;
      attribute float aLum;
      uniform float uTime, uReveal, uPixelRatio, uAspect;
      uniform vec2 uMouse;
      varying float vLum, vAlpha;
      void main() {
        // Staggered assembly: brighter particles (the face) arrive first.
        float k = clamp(uReveal * 1.7 - aSeed.x * 0.5 - (1.0 - aLum) * 0.2, 0.0, 1.0);
        k = k * k * (3.0 - 2.0 * k);
        vec3 p = mix(aScatter, position, k);
        // Swirl while in flight, then a faint idle shimmer.
        float fly = 1.0 - k;
        p.x += sin(uTime * 0.8 + aSeed.y * 6.28) * fly * 1.5;
        p += (aSeed - 0.5) * 0.025 * sin(uTime * (0.6 + aSeed.z) + aSeed.x * 6.28);

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vec4 clip = projectionMatrix * mv;
        vec2 ndc = clip.xy / clip.w;
        vec2 d = (ndc - uMouse) * vec2(uAspect, 1.0);
        float f = exp(-dot(d, d) * 40.0) * k;
        ndc += normalize(d + 1e-5) * 0.035 * f / vec2(uAspect, 1.0);
        clip.xy = ndc * clip.w;
        gl_Position = clip;

        // Scan band sweeping down the portrait every ~6 s.
        float scanY = 3.2 - mod(uTime * 1.1, 7.0);
        float scan = exp(-pow((position.y - scanY) * 3.0, 2.0));

        gl_PointSize = (0.7 + aSeed.z * 0.8) * (1.0 + aLum * 0.6) * 24.0 * uPixelRatio / -mv.z * (1.0 + f * 0.8);
        vLum = aLum * (1.0 + f * 1.4 + scan * 0.9);
        vAlpha = mix(0.35, 1.0, k);
      }`,
    fragmentShader: /* glsl */`
      varying float vLum, vAlpha;
      void main() {
        float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));
        vec3 col = mix(vec3(0.08, 0.2, 0.75), vec3(0.75, 0.88, 1.0), clamp(vLum, 0.0, 1.0));
        // Steep curve: dark areas stay faint, so overlapping (additive) points don't wash the face out.
        gl_FragColor = vec4(col * (0.06 + pow(clamp(vLum, 0.0, 1.4), 1.8) * 0.75), a * vAlpha * 0.85);
      }`,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.position.z = -DEPTH * 0.5;      // centre the relief on the group origin
  const group = new THREE.Group();
  group.add(points);
  group.visible = false;

  return {
    group,
    count: lum.length,
    setPixelRatio(dpr, aspect) {
      material.uniforms.uPixelRatio.value = dpr;
      material.uniforms.uAspect.value = aspect;
    },
    update(time, reveal, mouse, pointer) {
      const u = material.uniforms;
      u.uTime.value = time;
      u.uReveal.value = reveal;
      u.uMouse.value.copy(mouse);
      group.visible = reveal > 0.001;
      // Tilt toward the cursor so the depth reads; children only, the group itself is aimed at its camera station.
      points.rotation.y = pointer.sx * 0.35;
      points.rotation.x = -pointer.sy * 0.18;
    },
  };
}
