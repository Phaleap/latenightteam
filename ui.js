// Non-3D UI: nav state from scroll position, and the local clock.
const homeLink = document.querySelector('nav a[href="#home"]:not(.brand)');
const teamLink = document.querySelector('nav a[href="#team"]');
const teamAnchor = document.querySelector('#team');

// The crew scene is "current" once we're most of the way to its anchor.
function syncNav() {
  const atTeam = scrollY >= teamAnchor.offsetTop - innerHeight * 0.9;
  const [current, other] = atTeam ? [teamLink, homeLink] : [homeLink, teamLink];
  current.setAttribute('aria-current', 'page');
  other.removeAttribute('aria-current');
}
addEventListener('scroll', syncNav, { passive: true });
syncNav();

const clock = document.querySelector('#clock');
const format = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
function tick() { clock.textContent = format.format(new Date()); }
tick();
setInterval(tick, 15000);
