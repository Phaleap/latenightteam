// Person detail view: HTML layer for one crew member, shown over their particle portrait.
//
// Routing is hash-based so every person has a shareable URL and the back button works:
//   #crew/<id>  → focus that person (camera flies round the moon to their station)
//   anything else → no focus (back to the crew overview)
// This module owns the DOM; hero3d.js owns the camera and passes in onFocus().
import { CREW } from './crew-data.js';

const pad = (n) => String(n).padStart(2, '0');
const escapeHTML = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function mountPersonView(stage, onFocus) {
  const view = document.createElement('section');
  view.className = 'person-view';
  view.setAttribute('aria-label', 'Crew member');
  view.innerHTML = CREW.map((p, i) => {
    const [first, ...rest] = p.name.split(' ');
    const prev = CREW[(i + CREW.length - 1) % CREW.length];
    const next = CREW[(i + 1) % CREW.length];
    return `
    <article class="person" data-id="${p.id}" aria-labelledby="person-${p.id}-name" hidden>
      <div class="person-intro">
        <p class="person-eyebrow">Crew ${pad(i + 1)} / ${pad(CREW.length)}</p>
        <h2 class="person-name" id="person-${p.id}-name">${escapeHTML(first)}<br>${escapeHTML(rest.join(' '))}</h2>
        <p class="person-role">${escapeHTML(p.role)}</p>
      </div>
      <ul class="person-cards">
        <li class="glass-card info-card" style="--k: 0">
          <span class="card-index" aria-hidden="true">A</span>
          <h3>About</h3>
          <p>${escapeHTML(p.about)}</p>
        </li>
        <li class="glass-card info-card" style="--k: 1">
          <span class="card-index" aria-hidden="true">B</span>
          <h3>Focus</h3>
          <p>${escapeHTML(p.focus)}</p>
        </li>
        <li class="glass-card info-card" style="--k: 2">
          <span class="card-index" aria-hidden="true">C</span>
          <h3>Toolkit</h3>
          <ul class="tags">${p.toolkit.map((t) => `<li>${escapeHTML(t)}</li>`).join('')}</ul>
        </li>
      </ul>
      <nav class="person-nav" aria-label="Crew navigation">
        <a class="person-back" href="#team"><span aria-hidden="true">←</span> All crew</a>
        <span class="person-step">
          <a href="#crew/${prev.id}" aria-label="Previous: ${escapeHTML(prev.name)}"><span aria-hidden="true">‹</span></a>
          <a href="#crew/${next.id}" aria-label="Next: ${escapeHTML(next.name)}"><span aria-hidden="true">›</span></a>
        </span>
      </nav>
    </article>`;
  }).join('');
  stage.append(view);

  const articles = [...view.querySelectorAll('.person')];
  let current = null;

  function route() {
    const m = location.hash.match(/^#crew\/([\w-]+)$/);
    const id = m && CREW.some((p) => p.id === m[1]) ? m[1] : null;
    if (id === current) return;
    const opener = current;
    current = id;
    for (const a of articles) a.hidden = a.dataset.id !== id;
    document.body.classList.toggle('is-person', !!id);
    onFocus(id);
    if (id) articles.find((a) => a.dataset.id === id).querySelector('.person-name').focus({ preventScroll: true });
    else if (opener) document.querySelector(`.crew-cards a[href="#crew/${opener}"]`)?.focus({ preventScroll: true });
  }
  for (const a of articles) a.querySelector('.person-name').tabIndex = -1;

  addEventListener('hashchange', route);
  addEventListener('keydown', (e) => {
    if (!current) return;
    if (e.key === 'Escape') location.hash = '#team';
    const i = CREW.findIndex((p) => p.id === current);
    if (e.key === 'ArrowRight') location.hash = `#crew/${CREW[(i + 1) % CREW.length].id}`;
    if (e.key === 'ArrowLeft') location.hash = `#crew/${CREW[(i + CREW.length - 1) % CREW.length].id}`;
  });
  route();
}
