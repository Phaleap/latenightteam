// Team scene: a crescent moon made of particles with a tilted orbit ring,
// sitting deep in the scene (behind the hero word). The camera reaches it by
// scrolling; hero3d.js owns the camera and calls update() every frame.
//
// Everything is one THREE.Points cloud drawn by a custom shader:
//   - moon surface points carry a brightness from a fixed light direction,
//     so the lit side forms a crescent and the dark side keeps faint "earthshine";
//   - ring points orbit around the moon's tilted axis in the vertex shader;
//   - points near the cursor are pushed away in screen space (same idea as the dust).
import * as THREE from 'three';

export const TEAM_Z = -48;      // world z of the moon's centre

export function createTeamScene(scene, rand, { mobile }) {
  const group = new THREE.Group();
  group.position.set(mobile ? 1.5 : 6, mobile ? 3 : 0.6, TEAM_Z);
  scene.add(group);

  const MOON = mobile ? 5000 : 9000;
  const RING = mobile ? 1400 : 2600;
  const count = MOON + RING;
  const position = new Float32Array(count * 3);
  const shade = new Float32Array(count);      // 0..1 brightness
  const size = new Float32Array(count);
  const orbit = new Float32Array(count);      // ring: orbit speed; moon: 0

  // Light from behind-left: seen from the camera only a thin lit edge remains, i.e. a crescent.
  const light = new THREE.Vector3(-1, 0.35, -0.35).normalize();
  const n = new THREE.Vector3();
  const R = 4.2;
  for (let i = 0; i < MOON; i++) {
    // Uniform point on a sphere, pushed slightly in/out for a soft, volumetric surface.
    // Points on the dark side are mostly rejected, so the unlit disc stays nearly empty.
    let lit;
    do {
      const u = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      n.set(s * Math.cos(a), u, s * Math.sin(a));
      lit = THREE.MathUtils.smoothstep(n.dot(light), -0.2, 0.75);
    } while (rand() > 0.06 + lit);
    const r = R * (0.97 + rand() * 0.06);
    position.set([n.x * r, n.y * r, n.z * r], i * 3);
    // Crater-like mottling: cheap value noise from the direction.
    const mottle = 0.75 + 0.25 * Math.sin(n.x * 11.0 + Math.sin(n.y * 7.0) * 2.0) * Math.cos(n.z * 9.0);
    shade[i] = Math.max(0.05, lit * mottle);
    size[i] = 0.6 + rand() * 0.9;
  }
  for (let i = MOON; i < count; i++) {
    // Ring: a flat band of radii; tilt is applied by the group's child rotation below.
    const a = rand() * Math.PI * 2;
    const r = R * (1.55 + Math.pow(rand(), 1.6) * 0.75);
    position.set([Math.cos(a) * r, (rand() - 0.5) * 0.12, Math.sin(a) * r], i * 3);
    shade[i] = 0.25 + rand() * 0.5;
    size[i] = 0.4 + rand() * 0.8;
    orbit[i] = 0.04 + rand() * 0.05;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('aShade', new THREE.BufferAttribute(shade, 1));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geometry.setAttribute('aOrbit', new THREE.BufferAttribute(orbit, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 }, uPixelRatio: { value: 1 }, uVisible: { value: 0 },
      uMouse: { value: new THREE.Vector2(9, 9) }, uAspect: { value: 1 },
      uRingTilt: { value: new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.42, 0, -0.32))) },
    },
    vertexShader: /* glsl */`
      attribute float aShade, aSize, aOrbit;
      uniform float uTime, uPixelRatio, uAspect;
      uniform vec2 uMouse;
      uniform mat3 uRingTilt;
      varying float vShade;
      void main() {
        vec3 p = position;
        if (aOrbit > 0.0) {
          float a = uTime * aOrbit;
          p = vec3(p.x * cos(a) - p.z * sin(a), p.y, p.x * sin(a) + p.z * cos(a));
          p = uRingTilt * p;
        }
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vec4 clip = projectionMatrix * mv;
        vec2 ndc = clip.xy / clip.w;
        vec2 d = (ndc - uMouse) * vec2(uAspect, 1.0);
        float f = exp(-dot(d, d) * 14.0);
        ndc += normalize(d + 1e-5) * 0.05 * f / vec2(uAspect, 1.0);
        clip.xy = ndc * clip.w;
        gl_Position = clip;
        gl_PointSize = aSize * 34.0 * uPixelRatio / -mv.z * (1.0 + f);
        vShade = aShade * (1.0 + f * 1.5);
      }`,
    fragmentShader: /* glsl */`
      varying float vShade;
      uniform float uVisible;
      void main() {
        float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
        vec3 col = mix(vec3(0.16, 0.32, 0.9), vec3(0.62, 0.8, 1.0), vShade);
        gl_FragColor = vec4(col, a * vShade * 0.7 * uVisible);
      }`,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  group.add(points);

  return {
    group,
    material,
    setPixelRatio(dpr, aspect) {
      material.uniforms.uPixelRatio.value = dpr;
      material.uniforms.uAspect.value = aspect;
    },
    update(time, visible, mouse, pointer) {
      const u = material.uniforms;
      u.uTime.value = time;
      u.uVisible.value = visible;
      u.uMouse.value.copy(mouse);
      group.visible = visible > 0.001;
      // Light is baked per particle, so only tilt gently with the mouse; the ring does the orbiting.
      group.rotation.y = pointer.sx * 0.12;
      group.rotation.x = pointer.sy * 0.08;
    },
  };
}
