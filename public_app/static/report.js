import { coverUrl, indexMovies, mountGlobe } from '/assets/legacy-globe.js';

const report = window.__REPORT__;
const movieList = document.getElementById("movie-list");
const selectedCard = document.getElementById("selected-card");
const searchInput = document.getElementById("search-input");
const listCount = document.getElementById("list-count");
const copyLinkBtn = document.getElementById("copy-link-btn");
const downloadJsonBtn = document.getElementById("download-json-btn");
const toggleSidebarBtn = document.getElementById("toggle-sidebar-btn");
const zoomInBtn = document.getElementById("zoom-in-btn");
const zoomOutBtn = document.getElementById("zoom-out-btn");
const posterSizeSlider = document.getElementById("poster-size-slider");
const posterSizeValue = document.getElementById("poster-size-value");

document.getElementById("movie-count-pill").textContent = `${report.movie_count} movies`;
document.getElementById("point-count-pill").textContent = `${report.point_count} mapped pins`;
const mappedCount = new Set(report.movies.map(movie => movie.douban_id ?? movie.id)).size;
document.getElementById("matched-count").textContent = mappedCount;
document.getElementById("unmatched-count").textContent = Math.max(0, report.movie_count - mappedCount);
document.getElementById("location-count").textContent = report.location_count ?? new Set(report.movies.map(movie => movie.location_name)).size;
document.getElementById("top-locations").textContent =
  report.top_locations.slice(0, 2).map((item) => `${item.name} (${item.count})`).join(", ") || "N/A";

const globeContainer = document.getElementById("globe-view");
const globeState = document.getElementById('globe-state');
const search = indexMovies(report.movies);
const entries = new Map();
const batch = 32;
let active = null;
let filtered = report.movies;
let rendered = 0;
let globe;
let searchTimer;

function node(type, className, text) {
  const el = document.createElement(type);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

function poster(movie, selected = false) {
  const img = node('img', selected ? 'selected-cover' : '');
  img.alt = '';
  img.referrerPolicy = 'no-referrer';
  img.decoding = 'async';
  img.loading = selected ? 'eager' : 'lazy';
  const url = coverUrl(movie);
  if (url) {
    img.onerror = () => img.removeAttribute('src');
    img.src = url;
  }
  return img;
}

function showMovie(movie) {
  entries.get(active)?.classList.remove('active');
  active = movie;
  entries.get(movie)?.classList.add('active');
  selectedCard.classList.toggle('hidden', !movie);
  selectedCard.replaceChildren();
  globe?.select(movie);
  if (!movie) return;

  const details = node('div', 'selected-content');
  const location = movie.location_name || 'Unknown location';
  const ratings = node('div', 'rating-row');
  if (movie.douban_rating) ratings.append(node('span', '', 'Douban ' + movie.douban_rating));
  if (movie.imdb_rating) ratings.append(node('span', '', 'IMDb ' + movie.imdb_rating));
  const links = node('div', 'link-row');
  for (const [label, id, url] of [
    ['Douban', movie.douban_id, 'https://movie.douban.com/subject/'],
    ['IMDb', movie.imdb_id, 'https://www.imdb.com/title/'],
    ['Wikidata', movie.wikidata_id, 'https://www.wikidata.org/wiki/'],
  ]) {
    if (!id) continue;
    const a = node('a', '', label);
    a.href = url + encodeURIComponent(id) + (label === 'Wikidata' ? '' : '/');
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    links.append(a);
  }
  details.append(node('h3', '', movie.title), node('p', '', movie.year || 'N/A'),
    ratings, node('div', 'location-pill', location), links);
  const close = node('button', 'close-card', '×');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.onclick = () => showMovie(null);
  selectedCard.append(poster(movie, true), details, close);
}

function appendRows() {
  const fragment = document.createDocumentFragment();
  const end = Math.min(filtered.length, rendered + batch);
  for (; rendered < end; rendered++) {
    const movie = filtered[rendered];
    const item = node('button', 'movie-item');
    item.type = 'button';
    item.classList.toggle('active', movie === active);
    const info = node('span');
    info.append(node('strong', '', movie.title), node('small', '', movie.location_name || 'Unknown location'));
    item.append(poster(movie), info);
    item.onclick = () => {
      showMovie(movie);
      if (window.innerWidth < 960) globeContainer.scrollIntoView({ block: 'center' });
    };
    entries.set(movie, item);
    fragment.append(item);
  }
  if (rendered < filtered.length) {
    const more = node('button', 'ghost-button', 'Show more (' + (filtered.length - rendered) + ' left)');
    more.type = 'button';
    more.onclick = () => { more.remove(); appendRows(); };
    fragment.append(more);
  }
  if (!filtered.length) fragment.append(node('p', 'empty-state', 'No movies found.'));
  listCount.textContent = rendered + ' of ' + filtered.length + ' locations';
  movieList.append(fragment);
}

function renderResults() {
  entries.clear();
  rendered = 0;
  movieList.replaceChildren();
  movieList.scrollTop = 0;
  appendRows();
}

searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const next = search(searchInput.value);
    if (next === filtered) return;
    if (active) showMovie(null);
    filtered = next;
    renderResults();
    globe?.setMovies(filtered);
  }, 110);
});

copyLinkBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    copyLinkBtn.textContent = 'Copied';
  } catch {
    window.prompt('Copy this link', window.location.href);
  }
  setTimeout(() => { copyLinkBtn.textContent = 'Copy Link'; }, 1200);
});

downloadJsonBtn.addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = node('a');
  link.href = url;
  link.download = 'movie-globe-' + report.douban_id + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

function setCollapsed(collapsed) {
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  toggleSidebarBtn.textContent = collapsed ? 'Show List' : 'Focus Globe';
  toggleSidebarBtn.setAttribute('aria-expanded', String(!collapsed));
}

setCollapsed(window.innerWidth < 960);
toggleSidebarBtn.addEventListener('click', () => {
  const collapsed = !document.body.classList.contains('sidebar-collapsed');
  setCollapsed(collapsed);
  if (!collapsed && window.innerWidth < 960) searchInput.focus();
});

zoomInBtn.addEventListener('click', () => globe?.zoom(-0.25));
zoomOutBtn.addEventListener('click', () => globe?.zoom(0.25));
posterSizeSlider.addEventListener('input', () => {
  document.documentElement.style.setProperty('--poster-scale', String(Number(posterSizeSlider.value) / 100));
  posterSizeValue.textContent = posterSizeSlider.value + '%';
  globe?.setPosterWidth(24 * Number(posterSizeSlider.value) / 100);
});

renderResults();

// Keep search, downloads and details usable while the WebGL bundle loads.
function loadGlobe() {
  const script = node('script');
  script.src = '/assets/globe.gl.min.js';
  script.integrity = 'sha384-VDVnriDS91fff4Rp7stWuyYZN+SbW4AEytNtu5Sha0oGJhAfp1sb2+NzmDsN12Ty';
  script.crossOrigin = 'anonymous';
  script.onerror = () => {
    globeState.textContent = '3D view unavailable. You can still search the movie list.';
    setCollapsed(false);
    zoomInBtn.disabled = zoomOutBtn.disabled = posterSizeSlider.disabled = true;
  };
  script.onload = () => {
    try {
      globe = mountGlobe({ Globe: window.Globe, container: globeContainer, image: '/assets/earth.webp', onSelect: showMovie });
      globe.setPosterWidth(24 * Number(posterSizeSlider.value) / 100);
      globe.setMovies(filtered);
      if (active) globe.select(active);
      globeState.hidden = true;
    } catch (error) {
      console.error('Globe initialization failed', error);
      script.onerror();
    }
  };
  document.head.append(script);
}

const loader = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  loader.disconnect();
  loadGlobe();
}, { rootMargin: '250px' });
loader.observe(globeContainer);
