// Shared by the React viewer and the FastAPI report (plain browser modules).
const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().trim();

export function indexMovies(movies) {
  const text = movies.map(movie => normalize([movie.title, movie.location_name, movie.year].join('\n')));
  // For long lists, narrow substring searches to the rarest adjacent pair.
  const pairs = new Map();
  if (movies.length >= 1500) {
    text.forEach((key, row) => {
      for (let i = 1; i < key.length; i++) {
        const pair = key.slice(i - 1, i + 1);
        let rows = pairs.get(pair);
        if (!rows) pairs.set(pair, rows = []);
        if (rows.at(-1) !== row) rows.push(row);
      }
    });
  }
  return value => {
    const query = normalize(value);
    if (!query) return movies;
    let pool;
    if (pairs.size) {
      for (let i = 1; i < query.length; i++) {
        const rows = pairs.get(query.slice(i - 1, i + 1));
        if (!rows) return [];
        if (!pool || rows.length < pool.length) pool = rows;
      }
    }
    if (pool) return pool.filter(i => text[i].includes(query)).map(i => movies[i]);
    return movies.filter((_, i) => text[i].includes(query));
  };
}

export function coverUrl(movie) {
  if (!movie.cover_url) return undefined;
  try {
    const url = new URL(movie.cover_url, document.baseURI);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch { /* Missing or malformed poster. */ }
  return undefined;
}

function locations(rows) {
  const cells = new Map();
  const byMovie = new Map();
  for (const row of rows) {
    if (row.lat == null || row.lng == null || row.lat === '' || row.lng === '') continue;
    const lat = Number(row.lat);
    const lng = Number(row.lng);
    if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) continue;
    // Collapse near-identical locations. The sidebar still keeps every film.
    const key = Math.round(lat * 100) + ':' + Math.round(lng * 100);
    let group = cells.get(key);
    if (!group) {
      group = { lat, lng, movies: [] };
      cells.set(key, group);
    }
    group.movies.push(row);
    byMovie.set(row, group);
  }
  return { byMovie, groups: [...cells.values()].sort((a, b) => b.movies.length - a.movies.length) };
}

export function mountGlobe({ Globe, container, image, onSelect }) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const globe = new Globe(container, {
    waitForGlobeReady: false, animateIn: false,
    rendererConfig: { antialias: false, alpha: false },
  }).globeImageUrl(image)
    .backgroundColor('#060a14').showAtmosphere(true)
    .atmosphereColor('#3a86ff').atmosphereAltitude(0.15)
    .enablePointerInteraction(false)
    .pointsMerge(true).pointsTransitionDuration(0)
    .pointColor(() => '#64a8ff').pointAltitude(0.006).pointRadius(0.28).pointResolution(6)
    .ringColor(() => ['rgba(133,255,212,.9)', 'rgba(100,168,255,.1)'])
    .ringMaxRadius(4).ringResolution(24).ringPropagationSpeed(2).ringRepeatPeriod(1500)
    .htmlTransitionDuration(0).htmlAltitude(0.01)
    .htmlElement(createMarker);
  const renderer = globe.renderer();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
  const controls = globe.controls();
  controls.autoRotateSpeed = 0.45;
  controls.autoRotate = !reduced;
  controls.minDistance = 128;
  controls.maxDistance = 440;
  const canvas = renderer.domElement;
  const horizon = globe.getGlobeRadius() ** 2;
  let groups = [];
  let byMovie = new Map();
  let active = null;
  let visible = [];
  let timer;
  let onScreen = true;
  let disposed = false;
  let down;
  let width = 0;
  let height = 0;
  let spacing = 40;

  function choose(group) {
    const index = group.movies.indexOf(active);
    onSelect(group.movies[(index + 1) % group.movies.length]);
  }

  function paint(group) {
    const marker = group?.marker;
    if (!marker) return;
    const selected = byMovie.get(active) === group;
    const movie = selected ? active : group.movies[0];
    marker.classList.toggle('selected', selected);
    const count = group.movies.length;
    marker.title = [movie.title, movie.location_name, count > 1 ? count + ' films · click to cycle' : ''].filter(Boolean).join(' · ');
    marker.setAttribute('aria-label', marker.title);
    marker.replaceChildren();
    const url = coverUrl(movie);
    if (url) {
      const img = new Image();
      img.alt = '';
      img.decoding = 'async';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => img.remove();
      img.src = url;
      marker.append(img);
    }
    if (count > 1) {
      const badge = document.createElement('span');
      badge.textContent = String(count);
      marker.append(badge);
    }
  }

  function createMarker(group) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'globe-marker';
    el.style.pointerEvents = 'auto';
    el.onclick = event => { event.stopPropagation(); choose(group); };
    group.marker = el;
    paint(group);
    return el;
  }

  // Project only the camera-facing hemisphere. Throttle layout while dragging,
  // but let Three.js move retained markers smoothly every animation frame.
  function project(callback) {
    const camera = globe.camera().position;
    for (const group of groups) {
      if (camera.dot(group.vector) <= horizon) continue;
      const { x, y } = globe.getScreenCoords(group.lat, group.lng);
      if (x >= 0 && x <= width && y >= 0 && y <= height && callback(group, x, y)) return;
    }
  }

  function refresh() {
    clearTimeout(timer);
    timer = undefined;
    if (disposed || !width || !height || document.hidden || !onScreen) return;
    const budget = Math.max(8, Math.min(36, Math.floor(width * height / 15000)));
    const next = [];
    const occupied = [];
    const selected = byMovie.get(active);
    if (selected) {
      next.push(selected);
      occupied.push(globe.getScreenCoords(selected.lat, selected.lng));
    }
    project((group, x, y) => {
      if (group !== selected && !occupied.some(p => Math.abs(p.x - x) < spacing && Math.abs(p.y - y) < spacing * 1.5)) {
        next.push(group);
        occupied.push({ x, y });
      }
      return next.length >= budget;
    });
    if (next.length === visible.length && next.every((g, i) => g === visible[i])) return;
    for (const old of visible) if (!next.includes(old)) old.marker = null;
    visible = next;
    globe.htmlElementsData(next);
  }

  function schedule() {
    if (!timer && !disposed && onScreen && !document.hidden) timer = setTimeout(refresh, 180);
  }

  // Merged points use one mesh. Pick the nearest visible dot only on a click,
  // avoiding per-frame raycasts against every movie.
  function pointerDown(event) { down = event; }
  function pointerUp(event) {
    const origin = down;
    down = null;
    if (!origin || origin.pointerId !== event.pointerId || event.button !== 0 ||
        Math.hypot(origin.clientX - event.clientX, origin.clientY - event.clientY) > 5) return;
    const rect = canvas.getBoundingClientRect();
    let closest;
    let distance = 12 ** 2;
    project((group, x, y) => {
      const d = (x + rect.left - event.clientX) ** 2 + (y + rect.top - event.clientY) ** 2;
      if (d < distance) { closest = group; distance = d; }
    });
    if (closest) choose(closest);
  }

  function resize() {
    width = container.clientWidth;
    height = container.clientHeight;
    if (!width || !height) return;
    globe.width(width).height(height);
    schedule();
  }

  function visibility() {
    if (disposed) return;
    if (document.hidden || !onScreen) globe.pauseAnimation();
    else { globe.resumeAnimation(); schedule(); }
  }

  function destroy() {
    if (disposed) return;
    disposed = true;
    clearTimeout(timer);
    resizeObserver.disconnect();
    visibilityObserver.disconnect();
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', leave);
    controls.removeEventListener('change', schedule);
    canvas.removeEventListener('pointerdown', pointerDown);
    canvas.removeEventListener('pointerup', pointerUp);
    controls.dispose();
    globe.pauseAnimation();
    globe._destructor?.();
    renderer.dispose();
    renderer.forceContextLoss();
    container.replaceChildren();
  }

  function leave(event) { if (!event.persisted) destroy(); }
  const resizeObserver = new ResizeObserver(resize);
  const visibilityObserver = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    visibility();
  });
  resizeObserver.observe(container);
  visibilityObserver.observe(container);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', leave);
  canvas.addEventListener('pointerdown', pointerDown);
  canvas.addEventListener('pointerup', pointerUp);
  controls.addEventListener('change', schedule);
  resize();
  visibility();

  return {
    setMovies(rows) {
      ({ groups, byMovie } = locations(rows));
      for (const group of groups) group.vector = globe.getCoords(group.lat, group.lng);
      globe.pointsData(groups);
      if (groups.length && !active) globe.pointOfView({ lat: groups[0].lat, lng: groups[0].lng, altitude: 2.2 });
      refresh();
    },
    select(movie) {
      const old = byMovie.get(active);
      const group = byMovie.get(movie);
      active = movie;
      controls.autoRotate = !movie && !reduced;
      globe.ringsData(group && !reduced ? [{ lat: group.lat, lng: group.lng }] : []);
      if (old !== group) paint(old);
      if (group) {
        paint(group);
        globe.pointOfView({ lat: group.lat, lng: group.lng, altitude: 1.5 }, reduced ? 0 : 560);
      }
      refresh();
    },
    setPosterWidth(pixels) {
      spacing = pixels + 8;
      schedule();
    },
    zoom(delta) {
      const { altitude } = globe.pointOfView();
      globe.pointOfView({ altitude: Math.max(0.3, Math.min(3.4, altitude + delta)) }, reduced ? 0 : 250);
    },
    destroy,
  };
}
