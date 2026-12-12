const panel = document.querySelector('#team');
const stage = document.querySelector('.stage');
const close = panel.querySelector('.close');
const defaultOpener = document.querySelector('.primary');
let opener = defaultOpener;

for (const link of document.querySelectorAll('[data-open-team]')) {
  link.addEventListener('click', () => { opener = link; });
}

function syncTeamPanel() {
  const isOpen = location.hash === '#team';
  const wasOpen = stage.inert;
  stage.inert = isOpen;

  if (isOpen) close.focus({ preventScroll: true });
  if (!isOpen && wasOpen) opener.focus({ preventScroll: true });
}

window.addEventListener('hashchange', syncTeamPanel);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && location.hash === '#team') close.click();
});
syncTeamPanel();

const canvas = document.querySelector('#stars');
const sky = canvas.getContext('2d');
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
const center = { x: 0, y: 0 };
const pointer = { x: 0, y: 0 };
let width = 0;
let height = 0;
let frame = 0;

function createAtmosphere() {
  const texture = document.createElement('canvas');
  texture.width = 340;
  texture.height = 200;
  const context = texture.getContext('2d');
  const pixels = context.createImageData(texture.width, texture.height);

  for (let y = 0; y < texture.height; y++) {
    for (let x = 0; x < texture.width; x++) {
      const u = x / texture.width;
      const v = y / texture.height;
      const band = v - .75 + u * .38 + Math.sin(u * 7) * .08;
      const haze = Math.exp(-band * band * 24);
      const folds = .5 + .18 * Math.sin(25 * u + 20 * v) + .16 * Math.sin(73 * u - 37 * v);
      const grain = Math.random();
      const index = (y * texture.width + x) * 4;
      pixels.data[index] = 83 + grain * 33;
      pixels.data[index + 1] = 130 + grain * 34;
      pixels.data[index + 2] = 241;
      pixels.data[index + 3] = haze * folds * 28 + grain * 12;
    }
  }

  context.putImageData(pixels, 0, 0);
  return texture;
}

const atmosphere = createAtmosphere();
const stars = Array.from({ length: 1150 }, (_, index) => ({
  x: Math.random() * 2.6 - 1.3,
  y: Math.random() * 2.6 - 1.3,
  depth: .57 + Math.random() * 1.35,
  size: .27 + Math.random() * .57,
  brightness: .14 + Math.random() * .56,
  phase: Math.random() * Math.PI * 2,
  glint: index < 24,
}));

function drawSky(timestamp) {
  frame = 0;
  const still = motionPreference.matches || stage.inert;
  center.x += ((still ? 0 : pointer.x) - center.x) * .045;
  center.y += ((still ? 0 : pointer.y) - center.y) * .045;
  sky.clearRect(0, 0, width, height);
  sky.drawImage(atmosphere, 0, 0, width, height);

  for (const star of stars) {
    const depth = still ? star.depth : .25 + ((star.depth + 2 - timestamp * .000025 % 2) % 2);
    const x = width / 2 + (star.x * width / 2 - (still ? 0 : center.x) * 48) / depth;
    const y = height / 2 + (star.y * height / 2 - (still ? 0 : center.y) * 38) / depth;
    if (x < -10 || y < -10 || x > width + 10 || y > height + 10) continue;

    const twinkle = still ? 1 : .83 + Math.sin(timestamp * .0008 + star.phase) * .17;
    const opacity = star.brightness * twinkle;
    const radius = star.size / depth;
    if (star.glint) {
      const glow = sky.createRadialGradient(x, y, 0, x, y, 5 + radius * 4);
      glow.addColorStop(0, `rgba(130, 188, 255, ${opacity})`);
      glow.addColorStop(1, 'rgba(90, 140, 255, 0)');
      sky.fillStyle = glow;
      sky.fillRect(x - 12, y - 12, 24, 24);
    }

    sky.fillStyle = `rgba(197, 222, 255, ${opacity})`;
    sky.beginPath();
    sky.arc(x, y, radius, 0, Math.PI * 2);
    sky.fill();
  }

  drawOrbit(still ? 0 : timestamp, still ? 0 : center.x, still ? 0 : center.y);
  if (!still && !document.hidden) frame = requestAnimationFrame(drawSky);
}

function updateAnimation() {
  cancelAnimationFrame(frame);
  if (!document.hidden) drawSky(performance.now());
}

function resize() {
  width = canvas.clientWidth;
  height = canvas.clientHeight;
  const pixelRatio = Math.min(devicePixelRatio, 2);
  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  sky.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  updateAnimation();
}

if (sky) {
  new ResizeObserver(resize).observe(canvas);
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    pointer.x = 2 * event.clientX / innerWidth - 1;
    pointer.y = 2 * event.clientY / innerHeight - 1;
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    pointer.x = 0;
    pointer.y = 0;
  });
  document.addEventListener('visibilitychange', updateAnimation);
  window.addEventListener('hashchange', updateAnimation);
  motionPreference.addEventListener('change', updateAnimation);
}
