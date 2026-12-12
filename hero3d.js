// Hero scene: a deep-extruded "LATE NIGHT" wordmark seen in strong perspective,
// sunk in volumetric fog, with light streaks scattering off the letters.
// At rest the word is a dim shadow; hovering it (or an idle searchlight) lights the
// letters around the cursor and makes the streaks burst from that point.
//
// Per frame:
//   1. Occlusion pass  -> occRT : the letters drawn bright on black (+ a faint backlight)
//   2. Rays pass       -> raysRT: radial blur of occRT away from a light point above the word
//                                (screen-space volumetric light scattering)
//   3. Composer: RenderPass (main scene, FogExp2) -> RaysComposite (adds raysRT)
//                -> UnrealBloom -> OutputPass (ACES + sRGB) -> Grain/vignette
import * as THREE from 'three';
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { createTeamScene, TEAM_Z } from './team3d.js';
import { createPortrait } from './portrait3d.js';
import { CREW } from './crew-data.js';
import { mountPersonView } from './person-view.js';

const FONT_URL = 'https://cdn.jsdelivr.net/fontsource/fonts/anton@latest/latin-400-normal.ttf';
const TEXT = 'LATE NIGHT';
const TEXT_WIDTH = 10;          // world units after normalising the geometry
const INTRO_MS = 4200;
const REST = { camZ: 13, camY: -0.6, fog: 0.17, bloom: 0.45, rotY: 0.2, rotX: -0.05 };
const SCROLL = { camZ: 5.2, rotY: 0.08 };   // camera end-point of the hero phase
// Scroll phases over the whole track (0..1): approach the word, fly through it, arrive at the team.
const PHASE = { heroEnd: 0.3, transitEnd: 0.58 };
const TEAM_CAM = { transitZ: TEAM_Z + 17, restZ: TEAM_Z + 12.5, fog: 0.026 };
// Person stations around the moon: portrait sits STATION.orbit from the moon centre,
// the camera STATION.dist further out on the same line; FLY.ms is the orbit flight time.
const STATION = { orbit: 9, dist: 9, distMobile: 13, side: 3.4, lift: 0.4 };
const FLY = { ms: 2600, bulge: 5, rise: 1.6 };
const REVEAL = { fog: 0.085, radius: 2.6 };   // hovered state: fog thins, light pools around the cursor
const START = { camZ: 34, fog: 0.2, bloom: 1.8, rotY: 0.75 };
const LIGHT_POINT = new THREE.Vector3(0, 0, -1);   // radial-blur centre: the middle of the word

const body = document.body;
const stage = document.querySelector('.stage');
const hero = document.querySelector('.hero');
const crew = document.querySelector('.crew-scene');
const canvas = document.querySelector('#scene');
const loaderEl = document.querySelector('.loader');
const countEl = document.querySelector('.count');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

function fallback() {
  body.classList.add('no-webgl', 'is-revealed');
  body.classList.remove('is-loading');
}

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch {
  fallback();
}

const fullscreenVertex = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

if (renderer) init();

function init() {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  const rand = mulberry32(11);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x081a4c, START.fog);
  const occScene = new THREE.Scene();      // letters only, for the light-streak pass
  occScene.background = new THREE.Color(0x000000);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  camera.position.set(0, REST.camY, START.camZ);

  // ---------- Backdrop: navy gradient, glow band behind the word, teal corner ----------
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 150),
    new THREE.ShaderMaterial({
      depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: fullscreenVertex,
      fragmentShader: /* glsl */`
        varying vec2 vUv;
        uniform float uTime;
        void main() {
          // Linear-space values (OutputPass converts to sRGB, which brightens them a lot).
          vec3 top    = vec3(0.002, 0.006, 0.03);
          vec3 mid    = vec3(0.007, 0.018, 0.085);
          vec3 bottom = vec3(0.001, 0.003, 0.018);
          vec3 col = mix(bottom, mid, smoothstep(0.2, 0.5, vUv.y));
          col = mix(col, top, smoothstep(0.55, 0.85, vUv.y));
          float band = exp(-pow((vUv.y - 0.5) * 7.0, 2.0)) * exp(-pow((vUv.x - 0.5) * 2.2, 2.0));
          col += vec3(0.008, 0.02, 0.075) * band * (0.9 + 0.1 * sin(uTime * 0.4));
          float teal = smoothstep(0.42, 0.0, length((vUv - vec2(0.82, 0.3)) * vec2(1.4, 1.0)));
          col += vec3(0.0, 0.018, 0.02) * teal;
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  // Backdrop + stars live in a "sky" group that follows the camera's position and heading
  // (set each frame), so no edge shows when the camera orbits the moon to a crew station.
  const sky = new THREE.Group();
  scene.add(sky);
  backdrop.position.z = -83;
  sky.add(backdrop);

  // ---------- Starfield: sharp, tiny, twinkling, never fogged ----------
  const STARS = innerWidth < 700 ? 1600 : 3200;
  const starPos = new Float32Array(STARS * 3);
  const starSize = new Float32Array(STARS);
  const starPhase = new Float32Array(STARS);
  for (let i = 0; i < STARS; i++) {
    const x = (rand() - 0.5) * 220;
    const y = (rand() - 0.5) * 130;
    starPos.set([x, y, -73 + rand() * 6], i * 3);
    const r = rand();
    starSize[i] = r > 0.985 ? 3.2 : r > 0.9 ? 2.1 : 1.0 + rand() * 0.8;
    starPhase[i] = rand() * 6.283;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
  const starMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPixelRatio: { value: 1 }, uIntro: { value: 0 } },
    vertexShader: /* glsl */`
      attribute float aSize, aPhase;
      uniform float uTime, uPixelRatio, uIntro;
      varying float vA;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uPixelRatio;
        vA = (0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * (0.6 + fract(aPhase) * 1.4) + aPhase))) * uIntro;
      }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(0.62, 0.76, 1.0, smoothstep(0.5, 0.1, d) * vA);
      }`,
  });
  sky.add(new THREE.Points(starGeo, starMat));

  // ---------- Lights ----------
  scene.add(new THREE.AmbientLight(0x2a4aa0, 0.3));
  const rim = new THREE.DirectionalLight(0x9fc0ff, 2.4);
  rim.position.set(-3, 8, -8);
  scene.add(rim);
  const top = new THREE.DirectionalLight(0x6f98ff, 0.5);
  top.position.set(2, 10, 6);
  scene.add(top);
  const key = new THREE.PointLight(0x4f80ff, 40, 30, 1.5);
  key.position.set(0, 0, 6);
  scene.add(key);

  // ---------- Light shafts behind the word ----------
  const shafts = [];
  for (let i = 0; i < 6; i++) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.8 + rand() * 2.5, 40), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.02 + rand() * 0.035 }, uSeed: { value: rand() }, uIntro: { value: 0 } },
      vertexShader: fullscreenVertex,
      fragmentShader: /* glsl */`
        varying vec2 vUv;
        uniform float uTime, uOpacity, uSeed, uIntro;
        void main() {
          float edge = smoothstep(0.0, 0.5, vUv.x) * smoothstep(1.0, 0.5, vUv.x);
          float fall = smoothstep(0.25, 1.0, vUv.y);
          float flicker = 0.7 + 0.3 * sin(uTime * 0.45 + uSeed * 6.283 + vUv.y * 2.0);
          gl_FragColor = vec4(0.45, 0.62, 1.0, pow(edge, 1.6) * fall * flicker * uOpacity * uIntro);
        }`,
    }));
    mesh.position.set(-9 + i * 3.6 + rand() * 1.5, 12, -6 - rand() * 10);
    mesh.rotation.z = -0.3 + rand() * 0.15;
    mesh.userData = { baseRot: mesh.rotation.z, seed: rand() * 10 };
    shafts.push(mesh);
    scene.add(mesh);
  }

  // ---------- Fog banks: fbm noise planes drifting through and around the word ----------
  const fogBanks = [];
  const fogFragment = /* glsl */`
    varying vec2 vUv;
    uniform float uTime, uOpacity, uSeed, uIntro;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }
    float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
    void main() {
      vec2 p = vUv * vec2(4.0, 1.4) + vec2(uTime * 0.03 + uSeed * 10.0, uSeed * 3.0);
      float n = fbm(p + fbm(p * 0.6 - uTime * 0.02));
      float mask = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x)
                 * smoothstep(0.0, 0.4, vUv.y) * smoothstep(1.0, 0.6, vUv.y);
      float a = smoothstep(0.3, 0.85, n) * mask * uOpacity * mix(3.5, 1.0, uIntro);
      gl_FragColor = vec4(0.03, 0.07, 0.26, a);   // linear
    }`;
  [[4.5, 0.12, -1.0], [2.0, 0.16, -0.3], [0.3, 0.14, 0.4], [-3, 0.14, -0.2], [-8, 0.16, 1.0]].forEach(([z, opacity, y], i) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(46, 10), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: opacity }, uSeed: { value: i * 0.37 }, uIntro: { value: 0 } },
      vertexShader: fullscreenVertex, fragmentShader: fogFragment,
    }));
    mesh.position.set(0, y, z);
    fogBanks.push(mesh);
    scene.add(mesh);
  });

  // ---------- Dust: fine motes that react to the cursor ----------
  // Displacement happens in the vertex shader in screen space: each mote near the
  // cursor is pushed radially away (repel), dragged along the cursor's velocity, and
  // brightened. Nearer motes move more, which keeps the parallax feeling 3D.
  const DUST = innerWidth < 700 ? 1300 : 3000;
  const dustPos = new Float32Array(DUST * 3);
  const dustScale = new Float32Array(DUST);
  for (let i = 0; i < DUST; i++) {
    dustPos.set([(rand() - 0.5) * 30, (rand() - 0.5) * 16, TEAM_Z - 10 + rand() * (20 - TEAM_Z)], i * 3);  // from behind the moon to in front of the word
    dustScale[i] = 0.25 + rand() * 0.9;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('aScale', new THREE.BufferAttribute(dustScale, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 }, uPixelRatio: { value: 1 }, uIntro: { value: 0 },
      uMouse: { value: new THREE.Vector2(9, 9) }, uMouseVel: { value: new THREE.Vector2() }, uAspect: { value: 1 },
    },
    vertexShader: /* glsl */`
      attribute float aScale;
      uniform float uTime, uPixelRatio, uAspect;
      uniform vec2 uMouse, uMouseVel;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.y = mod(p.y + uTime * 0.08 * aScale + 8.0, 16.0) - 8.0;
        p.x += sin(uTime * 0.12 + position.z) * 0.3;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vec4 clip = projectionMatrix * mv;
        vec2 ndc = clip.xy / clip.w;
        vec2 d = (ndc - uMouse) * vec2(uAspect, 1.0);
        float f = exp(-dot(d, d) * 9.0);                     // cursor influence
        float nearness = smoothstep(26.0, 4.0, -mv.z);       // closer motes move more
        ndc += (normalize(d + 1e-5) * 0.07 * f * nearness) / vec2(uAspect, 1.0);
        ndc += uMouseVel * f * (0.4 + nearness);
        clip.xy = ndc * clip.w;
        gl_Position = clip;
        gl_PointSize = aScale * 20.0 * uPixelRatio / -mv.z * (1.0 + f * 0.6);
        vAlpha = smoothstep(26.0, 5.0, -mv.z) * smoothstep(0.5, 3.0, -mv.z) * (1.0 + f * 1.8);
      }`,
    fragmentShader: /* glsl */`
      varying float vAlpha;
      uniform float uIntro;
      void main() {
        float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(0.55, 0.72, 1.0, a * a * vAlpha * 0.5 * uIntro);
      }`,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);

  const team = createTeamScene(scene, rand, { mobile: innerWidth < 700 });

  // ---------- Crew stations: one particle portrait per person, placed round the moon ----------
  const mobile = innerWidth < 700;
  const moonC = team.group.position;
  const stations = new Map();     // id -> { portrait, pos, cam, look, reveal }
  function stationPose(person, out) {
    const a = person.angle;
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const right = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
    const portraitPos = moonC.clone().addScaledVector(dir, STATION.orbit)
      .addScaledVector(right, mobile ? 0 : STATION.side).add(new THREE.Vector3(0, STATION.lift, 0));
    out.pos = portraitPos;
    out.cam = portraitPos.clone().addScaledVector(dir, mobile ? STATION.distMobile : STATION.dist);
    // Phones: aim below the portrait so it sits in the top half, above the text.
    out.look = portraitPos.clone().add(new THREE.Vector3(0, mobile ? -2.2 : 0, 0));
    return out;
  }
  CREW.forEach((person, i) => {
    const st = stationPose(person, { portrait: null, reveal: 0 });
    stations.set(person.id, st);
    createPortrait(person.photo, mulberry32(101 + i), { mobile }).then((portrait) => {
      portrait.group.position.copy(st.pos);
      portrait.group.lookAt(st.cam);
      portrait.setPixelRatio(renderer.getPixelRatio(), camera.aspect);
      scene.add(portrait.group);
      st.portrait = portrait;
    }).catch((err) => console.warn('Portrait failed to load:', person.photo, err));
  });

  // Focus flight: when the focused person changes, capture the camera's current pose and
  // fly from it to the target pose (a station, or the live scroll pose when unfocusing).
  // Interpolation is in cylindrical coordinates round the moon, so the camera orbits it.
  const fly = { id: null, start: -1e9, fromPos: new THREE.Vector3(), fromLook: new THREE.Vector3() };
  const lookNow = new THREE.Vector3(0, 0, -1);    // where the camera is looking (kept every frame)
  let scrollLockY = null;
  function onFocus(id) {
    fly.fromPos.copy(camera.position);
    fly.fromLook.copy(lookNow);
    fly.start = performance.now();
    fly.id = id;
    if (id) {
      // Park the page at the end of the track (team fully arrived) and freeze scrolling.
      const end = track.offsetHeight - innerHeight;
      if (scrollLockY === null) { scrollTo({ top: end, behavior: 'instant' }); scrollTarget = 1; }
      scrollLockY = end;
      document.documentElement.style.overflow = 'hidden';
    } else {
      scrollLockY = null;
      document.documentElement.style.overflow = '';
    }
  }
  const cyl = (v) => { const dx = v.x - moonC.x, dz = v.z - moonC.z; return { a: Math.atan2(dx, dz), r: Math.hypot(dx, dz), y: v.y }; };
  const tmpLook = new THREE.Vector3();
  function applyFlight(now, scrollLook) {
    const s0 = THREE.MathUtils.clamp((now - fly.start) / (reducedMotion ? 1 : FLY.ms), 0, 1);
    if (!fly.id && s0 >= 1) { lookNow.copy(scrollLook); return 0; }     // plain scroll camera
    const st = fly.id && stations.get(fly.id);
    const toPos = st ? tmpPos.copy(st.cam).add(new THREE.Vector3(pointer.sx * 0.8, -pointer.sy * 0.4, 0)) : tmpPos.copy(camera.position);
    const toLook = st ? st.look : scrollLook;
    const s = s0 < 0.5 ? 4 * s0 * s0 * s0 : 1 - Math.pow(-2 * s0 + 2, 3) / 2;   // easeInOutCubic
    const A = cyl(fly.fromPos), B = cyl(toPos);
    let da = B.a - A.a; da = Math.atan2(Math.sin(da), Math.cos(da));     // shortest way round
    const arc = Math.sin(Math.PI * s);
    const a = A.a + da * s, r = lerp(A.r, B.r, s) + FLY.bulge * arc * Math.min(1, Math.abs(da));
    camera.position.set(moonC.x + Math.sin(a) * r, lerp(A.y, B.y, s) + FLY.rise * arc, moonC.z + Math.cos(a) * r);
    // Mid-flight, glance at the moon so the orbit reads as going *around* it.
    lookNow.lerpVectors(fly.fromLook, toLook, s).lerp(moonC, arc * 0.55);
    camera.lookAt(lookNow);
    return st ? s : 1 - s;    // focus amount 0..1
  }
  const tmpPos = new THREE.Vector3();

  // ---------- Light-streak pipeline ----------
  const occRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const raysRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  const raysQuad = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: {
      tInput: { value: occRT.texture },
      uHaze: { value: 0 }, uHazeRadius: { value: new THREE.Vector2(0.01, 0.016) },
      uLight: { value: new THREE.Vector2(0.5, 0.7) },
      uExposure: { value: 0.0 }, uDecay: { value: 0.968 }, uDensity: { value: 0.42 }, uWeight: { value: 0.04 },
      uTime: { value: 0 }, uWave: { value: 1 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform sampler2D tInput;
      uniform vec2 uLight;
      uniform float uExposure, uDecay, uDensity, uWeight, uHaze, uTime, uWave;
      uniform vec2 uHazeRadius;

      // Underwater refraction: slow layered sine waves bend where we sample the
      // letters, so the blurred word ripples as if seen through moving water.
      vec2 water(vec2 uv) {
        vec2 w = vec2(sin(uv.y * 22.0 + uTime * 1.1) + 0.6 * sin(uv.y * 47.0 - uTime * 1.7),
                      cos(uv.x * 17.0 + uTime * 0.8) + 0.6 * cos(uv.x * 39.0 + uTime * 1.3));
        return uv + w * 0.0022 * uWave;
      }

      void main() {
        // Radial (zoom) blur: march from this pixel toward the word's centre and
        // accumulate letter brightness, so every letter smears outward from the middle.
        const int N = 72;
        vec2 tc = vUv;
        vec2 delta = (tc - uLight) * (uDensity / float(N));
        float illum = 1.0;
        vec3 col = texture2D(tInput, water(tc)).rgb * uWeight * 2.0;
        for (int i = 0; i < N; i++) {
          tc -= delta;
          col += texture2D(tInput, water(tc)).rgb * illum * uWeight;
          illum *= uDecay;
        }
        // Soft isotropic haze: two rings of taps around the pixel, so the letters
        // read as a blurred glow sunk in fog rather than crisp geometry.
        vec3 haze = vec3(0.0);
        float jitter = fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453) * 6.283;  // per-pixel rotation hides ring ghosts
        for (int i = 0; i < 12; i++) {
          float a = float(i) * 0.5236 + jitter;
          vec2 dir = vec2(cos(a), sin(a)) * uHazeRadius;
          haze += texture2D(tInput, water(vUv + dir)).rgb + texture2D(tInput, water(vUv + dir * 2.3)).rgb * 0.7;
        }
        haze /= 20.4;
        gl_FragColor = vec4(col * uExposure + haze * uHaze, 1.0);
      }`,
  }));

  // Faint backlight behind the word in the occlusion scene: streaks also escape through letter gaps.
  const backlight = new THREE.Mesh(new THREE.PlaneGeometry(26, 9), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: fullscreenVertex,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        float d = length((vUv - 0.5) * vec2(1.0, 2.2));
        gl_FragColor = vec4(vec3(0.04, 0.07, 0.16) * smoothstep(0.5, 0.0, d), 1.0);
      }`,
  }));
  backlight.position.set(0, 0.6, -4);
  occScene.add(backlight);

  // ---------- Post-processing ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const raysComposite = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, tRays: { value: null }, uTint: { value: new THREE.Color(0.42, 0.62, 1.25) } },
    vertexShader: fullscreenVertex,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform sampler2D tDiffuse, tRays;
      uniform vec3 uTint;
      void main() { gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb + texture2D(tRays, vUv).rgb * uTint, 1.0); }`,
  });
  // ShaderPass clones its uniforms and drops render-target textures, so bind it afterwards.
  raysComposite.uniforms.tRays.value = raysRT.texture;
  composer.addPass(raysComposite);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), START.bloom, 1.0, 0.42);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grain = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
    vertexShader: fullscreenVertex,
    fragmentShader: /* glsl */`
      uniform sampler2D tDiffuse;
      uniform float uTime;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        float v = smoothstep(1.0, 0.25, length((vUv - 0.5) * vec2(1.15, 1.0)));
        c.rgb *= mix(0.35, 1.0, v);
        c.rgb += (hash(vUv * 1000.0 + fract(uTime)) - 0.5) * 0.045;
        gl_FragColor = c;
      }`,
  });
  composer.addPass(grain);

  // ---------- Wordmark ----------
  const title = new THREE.Group();
  const occTitle = new THREE.Group();
  scene.add(title);
  occScene.add(occTitle);
  const frontMat = new THREE.MeshStandardMaterial({ color: 0x5577d0, emissive: 0x2e52c0, emissiveIntensity: 0, metalness: 0.3, roughness: 0.45 });
  frontMat.transparent = true;
  const sideMat = new THREE.MeshStandardMaterial({ transparent: true, color: 0x18336f, emissive: 0x0f2563, emissiveIntensity: 0.5, metalness: 0.5, roughness: 0.5 });
  const occFront = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.17, 0.23, 0.46) });
  const occSide = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.08, 0.2) });

  // Hover light: every letter material gets a radial glow around the cursor's
  // hit point on the word (world space), scaled by `uReveal`. In the main scene it
  // adds emissive light; in the occlusion scene it brightens the source of the
  // light streaks, so rays burst out from wherever the cursor is.
  const hover = { uHover: { value: new THREE.Vector3(0, 0, 50) }, uReveal: { value: 0 }, uRadius: { value: REVEAL.radius } };
  function addHoverGlow(material, glow, hook, apply) {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, hover, { uGlow: { value: glow } });
      shader.vertexShader = 'varying vec3 vWorldPos;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n  vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = 'varying vec3 vWorldPos;\nuniform vec3 uHover, uGlow;\nuniform float uReveal, uRadius;\n' +
        shader.fragmentShader.replace(hook, `${hook}
  float hoverGlow = uReveal * pow(smoothstep(uRadius, 0.0, distance(vWorldPos, uHover)), 1.6);
  ${apply}`);
    };
  }
  addHoverGlow(frontMat, new THREE.Color(0.5, 0.75, 1.6), '#include <emissivemap_fragment>', 'totalEmissiveRadiance += uGlow * hoverGlow;');
  addHoverGlow(sideMat, new THREE.Color(0.15, 0.3, 0.8), '#include <emissivemap_fragment>', 'totalEmissiveRadiance += uGlow * hoverGlow;');
  addHoverGlow(occFront, new THREE.Color(0.32, 0.45, 0.8), '#include <color_fragment>', 'diffuseColor.rgb += uGlow * hoverGlow;');
  addHoverGlow(occSide, new THREE.Color(0.12, 0.2, 0.45), '#include <color_fragment>', 'diffuseColor.rgb += uGlow * hoverGlow;');
  let titleMesh = null;
  let titleBox = new THREE.Box3(new THREE.Vector3(-5, -1, -1), new THREE.Vector3(5, 1, 1));
  let fitScale = 1;
  let restRotY = REST.rotY;
  let ready = false;

  new TTFLoader().load(FONT_URL, (json) => {
    const font = new Font(json);
    const geometry = new TextGeometry(TEXT, {
      font, size: 1, depth: 0.75, curveSegments: 6,
      bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.012, bevelSegments: 2,
    });
    geometry.computeBoundingBox();
    const s = TEXT_WIDTH / (geometry.boundingBox.max.x - geometry.boundingBox.min.x);
    geometry.scale(s, s, s);
    geometry.center();
    geometry.computeBoundingBox();
    titleBox = geometry.boundingBox.clone();
    titleMesh = new THREE.Mesh(geometry, [frontMat, sideMat]);
    title.add(titleMesh);
    occTitle.add(new THREE.Mesh(geometry, [occFront, occSide]));
    ready = true;
    resize();
  }, undefined, fallback);

  // ---------- Layout ----------
  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const dpr = Math.min(devicePixelRatio, 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    occRT.setSize(Math.round(w * dpr / 2), Math.round(h * dpr / 2));
    raysRT.setSize(Math.round(w * dpr / 2), Math.round(h * dpr / 2));
    starMat.uniforms.uPixelRatio.value = dpr;
    dustMat.uniforms.uPixelRatio.value = dpr;
    dustMat.uniforms.uAspect.value = w / h;
    team.setPixelRatio(dpr, w / h);
    for (const st of stations.values()) st.portrait?.setPixelRatio(dpr, w / h);
    camera.aspect = w / h;
    // Same radius in pixels on both axes (uv x spans w px, uv y spans h px).
    raysQuad.material.uniforms.uHazeRadius.value.set(0.0065, 0.0065 * w / h);
    camera.updateProjectionMatrix();

    // Portrait screens: less yaw, and fit the word to the width.
    const portrait = camera.aspect < 1;
    restRotY = portrait ? 0.12 : REST.rotY;
    const visibleH = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * REST.camZ;
    fitScale = Math.min(1, (visibleH * camera.aspect * (portrait ? 0.7 : 0.4)) / TEXT_WIDTH);

    // Project the word's bounding box from the resting camera to place the HTML tagline under it.
    const rest = camera.clone();
    rest.position.set(0, REST.camY, REST.camZ);
    rest.lookAt(0, 0, 0);
    rest.updateMatrixWorld();
    const dummy = new THREE.Object3D();
    dummy.rotation.set(REST.rotX, restRotY, 0);
    dummy.scale.setScalar(fitScale);
    dummy.updateMatrixWorld();
    let maxY = -Infinity;
    for (const x of [titleBox.min.x, titleBox.max.x]) for (const z of [titleBox.min.z, titleBox.max.z]) {
      const v = new THREE.Vector3(x, titleBox.min.y, z).applyMatrix4(dummy.matrixWorld).project(rest);
      maxY = Math.max(maxY, (1 - v.y) / 2 * h);
    }
    hero.style.setProperty('--title-bottom', `${maxY + 14}px`);

    if (reducedMotion) render(performance.now());
  }
  new ResizeObserver(resize).observe(stage);

  // ---------- Scroll: the hero is pinned (sticky) inside a taller track; scrolling
  // that track flies the camera toward the word and fades out the HTML overlay. ----------
  const track = document.querySelector('.scroll-track');
  let scrollTarget = 0;
  let scrollP = 0;
  let scrollEase = 0;
  function onScroll() {
    if (scrollLockY !== null) return;   // a person is focused: the scroll camera is frozen
    const range = Math.max(1, track.offsetHeight - innerHeight);
    scrollTarget = THREE.MathUtils.clamp(-track.getBoundingClientRect().top / range, 0, 1);
    if (reducedMotion) { scrollP = scrollTarget; render(performance.now()); }
  }
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  mountPersonView(stage, onFocus);

  // ---------- Input ----------
  const pointer = { x: 0, y: 0, sx: 0, sy: 0, inside: false, lastMove: -1e9, touch: !matchMedia('(hover: hover)').matches };
  if (!reducedMotion) {
    addEventListener('pointermove', (e) => {
      pointer.x = (e.clientX / innerWidth) * 2 - 1;
      pointer.y = (e.clientY / innerHeight) * 2 - 1;
      pointer.inside = true;
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') { pointer.touch = false; pointer.lastMove = performance.now(); }
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { pointer.x = pointer.y = 0; pointer.inside = false; });
  }

  // Hover state: raycast the cursor against the word. A hit lights the letters
  // there; otherwise (idle mouse, or touch screens) a slow searchlight sweeps the word.
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const hoverTarget = new THREE.Vector3(0, 0, 50);
  const sweepLocal = new THREE.Vector3();
  let revealTarget = 0;
  function updateHover(now, time) {
    revealTarget = 0;
    const idle = pointer.touch || now - pointer.lastMove > 3500;
    if (!idle && pointer.inside && titleMesh) {
      ndc.set(pointer.x, -pointer.y);
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObject(titleMesh, false)[0];
      if (hit) { hoverTarget.copy(hit.point); revealTarget = 1; }
    }
    if (idle && titleMesh && !reducedMotion) {
      sweepLocal.set(Math.sin(time * 0.32) * TEXT_WIDTH * 0.5, Math.sin(time * 0.7) * 0.3, titleBox.max.z);
      hoverTarget.copy(title.localToWorld(sweepLocal));
      revealTarget = 0.45;
    }
    hover.uHover.value.lerp(hoverTarget, revealTarget > 0 ? 0.14 : 0.04);
    hover.uReveal.value += (revealTarget - hover.uReveal.value) * (revealTarget > hover.uReveal.value ? 0.08 : 0.035);
    hover.uRadius.value = REVEAL.radius * fitScale;
  }

  // ---------- Loader -> intro ----------
  let shown = 0;
  let introStart = null;
  const t0 = performance.now();
  function updateLoader(now) {
    const target = ready ? 100 : Math.min(90, (now - t0) / 25);
    shown += (target - shown) * (ready ? 0.12 : 0.05);
    const value = Math.min(100, Math.round(shown));
    countEl.textContent = String(value).padStart(3, '0');
    loaderEl.style.setProperty('--progress', value);
    if (ready && value >= 100 && introStart === null) {
      introStart = reducedMotion ? now - INTRO_MS : now + 250;
      body.classList.remove('is-loading');
    }
  }

  // ---------- Frame ----------
  const ease = (t) => 1 - Math.pow(1 - t, 4);
  const lerp = THREE.MathUtils.lerp;
  const lightScreen = new THREE.Vector3();
  const hoverLight = new THREE.Vector3();
  const HOVER_LIGHT_OFFSET = new THREE.Vector3(0, 0, -1);

  let lastNow = performance.now();
  function render(now) {
    const time = now / 1000;
    const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));   // seconds since last frame
    lastNow = now;
    if (introStart === null) updateLoader(now);
    const p = introStart === null ? 0 : ease(THREE.MathUtils.clamp((now - introStart) / INTRO_MS, 0, 1));
    if (p > 0.5 && !body.classList.contains('is-revealed')) body.classList.add('is-revealed');

    pointer.sx += (pointer.x - pointer.sx) * 0.04;
    pointer.sy += (pointer.y - pointer.sy) * 0.04;
    const drift = reducedMotion ? 0 : time;
    scrollP += (scrollTarget - scrollP) * 0.08;
    const smooth = (x) => x * x * (3 - 2 * x);
    const clamp01 = (x) => THREE.MathUtils.clamp(x, 0, 1);
    const heroP = clamp01(scrollP / PHASE.heroEnd);
    const transitP = clamp01((scrollP - PHASE.heroEnd) / (PHASE.transitEnd - PHASE.heroEnd));
    const teamP = clamp01((scrollP - PHASE.transitEnd) / (1 - PHASE.transitEnd));
    scrollEase = smooth(heroP);
    const heroFade = 1 - THREE.MathUtils.smoothstep(transitP, 0, 0.3);   // word effects fade as we fly through
    const teamVisible = THREE.MathUtils.smoothstep(transitP, 0.45, 1);
    const overlay = clamp01(1 - heroP * 3);  // tagline/CTA fade out early
    // Crew cards read these: --team drives the staggered fly-in, --mx/--my the tilt.
    stage.style.setProperty('--team', teamP.toFixed(4));
    stage.style.setProperty('--mx', pointer.sx.toFixed(3));
    stage.style.setProperty('--my', pointer.sy.toFixed(3));
    hero.style.opacity = overlay;
    hero.style.visibility = overlay < 0.02 ? 'hidden' : '';

    // Emerge from deep fog: dolly in, swing the word round, thin the fog.
    // Hover reveal (0..1) layers on top: fog thins, letters and streaks brighten.
    const reveal = hover.uReveal.value * p * heroFade;
    scene.fog.density = lerp(lerp(START.fog, REST.fog, p), REVEAL.fog, reveal * 0.65);
    bloom.strength = lerp(START.bloom, REST.bloom, p) + reveal * 0.35;
    frontMat.emissiveIntensity = lerp(0, 0.14, p) + reveal * 0.12;
    // At rest the solid letters are almost invisible (fully fogged they'd read as a
    // dark silhouette); only the light radial-blur image shows. Hover fades them in.
    frontMat.opacity = sideMat.opacity = 0.08 + reveal * 0.92;

    camera.position.set(
      pointer.sx * 1.4 + Math.sin(drift * 0.11) * 0.5,
      REST.camY - pointer.sy * 0.7 + Math.sin(drift * 0.17) * 0.15,
      lerp(lerp(lerp(lerp(START.camZ, REST.camZ, p), SCROLL.camZ, scrollEase), TEAM_CAM.transitZ, smooth(transitP)), TEAM_CAM.restZ, smooth(teamP))
    );
    camera.lookAt(0, 0, camera.position.z - REST.camZ);   // always look straight down the flight path
    const focus = applyFlight(now, tmpLook.set(0, 0, camera.position.z - REST.camZ));
    stage.style.setProperty('--focus', focus.toFixed(4));
    bloom.strength *= 1 - focus * 0.45;     // portraits are bright additive points: less bloom keeps the face readable
    sky.position.set(camera.position.x, 0, camera.position.z);
    sky.rotation.y = Math.atan2(camera.position.x - lookNow.x, camera.position.z - lookNow.z);
    crew.style.visibility = teamP > 0.01 && focus < 0.99 ? 'visible' : 'hidden';
    let personReveal = 0;
    for (const [id, st] of stations) {
      const target = id === fly.id && focus > 0.6 ? 1 : 0;
      st.reveal += (target - st.reveal) * (1 - Math.exp(-dt * (target ? 1.5 : 4)));   // time-based, fps-independent
      if (reducedMotion) st.reveal = target;
      if (id === fly.id) personReveal = st.reveal;
    }
    stage.style.setProperty('--person', personReveal.toFixed(4));
    // Closer camera = less fog between it and the word; raise density so the word stays misty up close.
    scene.fog.density *= Math.pow(lerp(1, REST.camZ / SCROLL.camZ, scrollEase), 1.1);
    // Flying through: fog swells mid-flight (hides the hand-off), then clears for the team scene.
    scene.fog.density = lerp(scene.fog.density, TEAM_CAM.fog, smooth(transitP)) + 0.12 * Math.sin(Math.PI * transitP);
    title.visible = occTitle.visible = heroFade > 0.01;

    title.scale.setScalar(fitScale);
    title.rotation.set(
      REST.rotX + pointer.sy * 0.05,
      lerp(lerp(START.rotY, restRotY, p), SCROLL.rotY, scrollEase) + pointer.sx * 0.1 + Math.sin(drift * 0.13) * 0.025,
      0
    );
    title.position.y = Math.sin(drift * 0.5) * 0.05;
    occTitle.position.copy(title.position);
    occTitle.rotation.copy(title.rotation);
    occTitle.scale.copy(title.scale);
    if (ready && heroFade > 0.05) { title.updateMatrixWorld(); updateHover(now, drift); }
    key.position.set(
      lerp(pointer.sx * 8, hover.uHover.value.x, reveal),
      lerp(1 - pointer.sy * 4, hover.uHover.value.y + 0.5, reveal),
      lerp(6, hover.uHover.value.z + 2.5, reveal)
    );
    key.intensity = 10 + reveal * 80;

    for (const s of shafts) {
      s.material.uniforms.uTime.value = time;
      s.material.uniforms.uIntro.value = p;
      s.rotation.z = s.userData.baseRot + Math.sin(drift * 0.1 + s.userData.seed) * 0.03;
    }
    for (const f of fogBanks) {
      f.material.uniforms.uTime.value = time;
      f.material.uniforms.uIntro.value = p;
    }
    starMat.uniforms.uTime.value = time;
    starMat.uniforms.uIntro.value = Math.max(0.25, p);
    dustMat.uniforms.uTime.value = time;
    // Cursor in NDC (smoothed) and a decaying velocity for the drag effect.
    const mu = dustMat.uniforms;
    const mx = pointer.inside && !pointer.touch ? pointer.x : 9;
    const my = pointer.inside && !pointer.touch ? -pointer.y : 9;
    if (mu.uMouse.value.x > 5 && mx < 5) mu.uMouse.value.set(mx, my);
    const vx = mx < 5 ? (mx - mu.uMouse.value.x) : 0;
    const vy = my < 5 ? (my - mu.uMouse.value.y) : 0;
    if (mx > 5) mu.uMouse.value.set(9, 9);   // cursor gone: park it off-screen, no sweep
    else {
      mu.uMouse.value.x += (mx - mu.uMouse.value.x) * 0.2;
      mu.uMouse.value.y += (my - mu.uMouse.value.y) * 0.2;
    }
    mu.uMouseVel.value.x = THREE.MathUtils.clamp(mu.uMouseVel.value.x * 0.92 + vx * 0.25, -0.15, 0.15);
    mu.uMouseVel.value.y = THREE.MathUtils.clamp(mu.uMouseVel.value.y * 0.92 + vy * 0.25, -0.15, 0.15);
    dustMat.uniforms.uIntro.value = p;
    team.update(drift, teamVisible * (1 - focus * 0.45), mu.uMouse.value, pointer);   // moon steps back behind a portrait
    for (const st of stations.values()) st.portrait?.update(drift, st.reveal, mu.uMouse.value, pointer);
    backdrop.material.uniforms.uTime.value = time;
    grain.uniforms.uTime.value = time;

    // 1-2. Occlusion + radial light streaks.
    // Streaks radiate from above the word at rest, and from just behind the cursor when hovering.
    lightScreen.copy(LIGHT_POINT).add(title.position).lerp(hoverLight.copy(hover.uHover.value).add(HOVER_LIGHT_OFFSET), Math.min(1, reveal * 1.2)).project(camera);
    const rays = raysQuad.material.uniforms;
    rays.uLight.value.set((lightScreen.x + 1) / 2, (lightScreen.y + 1) / 2);
    rays.uExposure.value = (lerp(0, 0.22, p) + reveal * 0.25) * (0.92 + 0.08 * Math.sin(drift * 0.6)) * heroFade;
    rays.uTime.value = drift;
    rays.uHaze.value = lerp(0, 0.12, p) * (1 - reveal * 0.3) * heroFade;
    renderer.setRenderTarget(occRT);
    renderer.render(occScene, camera);
    renderer.setRenderTarget(raysRT);
    raysQuad.render(renderer);
    renderer.setRenderTarget(null);

    // 3. Main composite.
    composer.render();
  }

  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    if (reducedMotion && introStart !== null) return;
    render(now);
  }
  requestAnimationFrame(loop);
}

// Seeded PRNG so stars/shafts are laid out the same on every load.
function mulberry32(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
