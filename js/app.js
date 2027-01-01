import * as astro from './astro.js';
import * as geo from './geo.js';
import * as cam from './camera.js';
import * as terrain from './terrain.js';
import * as night from './night.js';
import * as eclipse from './eclipse.js';
import * as skyui from './skyui.js';
import * as ar from './ar.js';
import * as calendar from './calendar.js';
import * as view3d from './view3d.js';
import * as milkyway from './milkyway.js';
import * as account from './account.js';

const { DateTime } = luxon;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- State ----------
const state = {
  red: { lat: 27.1751, lon: 78.0421 },          // default: Taj Mahal, Agra
  black: null,
  date: new Date(),
  zone: 'UTC',
  tap: 'red',
  base: 'sat',
  labels: true,
  layers: { sun: true, moon: true, mw: true, black: true, paths: true, shadow: false, meteors: true, lights: false },
  view3d: false,
  hRed: { ground: 0, offset: 1.6, auto: true },   // camera: ground elevation (m asl) + height above ground
  hBlack: { ground: 0, offset: 0, auto: true },   // subject: ground elevation + subject height
  horizon: null, los: null, wx: null, wxErr: false, target: null,
  shadowH: 10,
};

// ---------- Persistence ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('pp.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) {
    const s = JSON.stringify(v);
    try { if (localStorage.getItem('pp.' + k) === s) return; localStorage.setItem('pp.' + k, s); } catch { return; }
    window.dispatchEvent(new CustomEvent('pp:changed', { detail: k }));
  },
};

function readHash() {
  const m = location.hash.match(/^#p=([^&]+)/);
  if (!m) return false;
  const v = m[1].split(',').map(Number);
  if (v.length >= 3 && v.slice(0, 3).every(Number.isFinite)) {
    state.red = { lat: v[0], lon: v[1] };
    state.date = new Date(v[2] * 1000);
    if (v.length >= 5 && Number.isFinite(v[3])) state.black = { lat: v[3], lon: v[4] };
    if (v.length >= 6 && Number.isFinite(v[5])) state.hBlack.offset = v[5];
    return true;
  }
  return false;
}
function shareUrl() {
  const r = state.red, b = state.black;
  const parts = [r.lat.toFixed(6), r.lon.toFixed(6), Math.round(state.date / 1000)];
  if (b) parts.push(b.lat.toFixed(6), b.lon.toFixed(6), +state.hBlack.offset.toFixed(1));
  return location.origin + location.pathname + '#p=' + parts.join(',');
}

// ---------- Formatting ----------
const fmtT = (d) => d ? DateTime.fromJSDate(d, { zone: state.zone }).toFormat('HH:mm') : '—';
const fmtDT = (d) => DateTime.fromJSDate(d, { zone: state.zone }).toFormat('ccc d LLL yyyy, HH:mm');
const fmtAz = (a) => a == null ? '' : `${a.toFixed(1)}° ${geo.compass(a)}`;
const fmtTA = (d, a) => d ? `${fmtT(d)} · ${fmtAz(a)}` : 'none today';
const fmtAlt = (a) => `${a.toFixed(1)}°`;
// The app is built around the night: the time bar runs noon → noon, with midnight in the middle.
// dayStart() is the noon that starts the night containing the chosen time.
const dayStart = () => {
  const dt = DateTime.fromJSDate(state.date, { zone: state.zone });
  return (dt.hour < 12 ? dt.minus({ days: 1 }) : dt).set({ hour: 12, minute: 0, second: 0, millisecond: 0 }).toJSDate();
};
// Midnight at the start of the calendar day whose evening begins tonight's night.
const nightDay = () => DateTime.fromJSDate(dayStart(), { zone: state.zone }).startOf('day').toJSDate();

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- Map ----------
const BASES = {
  osm: { tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], maxzoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
  sat: { tiles: ['esri://{z}/{y}/{x}'], maxzoom: 19,
    attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' },
  topo: { tiles: ['https://a.tile.opentopomap.org/{z}/{x}/{y}.png', 'https://b.tile.opentopomap.org/{z}/{x}/{y}.png'], maxzoom: 17,
    attribution: '© OpenStreetMap contributors, SRTM | © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' },
};

// ---------- Satellite tiles without "Map data not yet available" ----------
// Esri answers missing imagery with a grey placeholder picture. We spot those placeholders and draw the
// enlarged parent tile instead, so zooming past the sharpest imagery just looks softer.
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/';
const placeholders = new Set();
function fingerprint(buf) {
  const d = new Uint8Array(buf);
  let h = 2166136261;
  for (let i = 0; i < d.length; i += 3) { h ^= d[i]; h = Math.imul(h, 16777619); }
  return `${d.length}:${h >>> 0}`;
}
const placeholdersReady = Promise.all(['20/0/0', '23/1/1'].map((u) =>
  fetch(ESRI + u).then((r) => r.arrayBuffer()).then((b) => placeholders.add(fingerprint(b))).catch(() => {})));
async function esriTile(z, x, y, signal, depth = 0) {
  const r = await fetch(`${ESRI}${z}/${y}/${x}`, { signal });
  const buf = await r.arrayBuffer();
  if (!placeholders.has(fingerprint(buf)) || depth >= 5 || z <= 2) return buf;
  const parent = await esriTile(z - 1, x >> 1, y >> 1, signal, depth + 1);
  const img = await createImageBitmap(new Blob([parent]));
  const cv = new OffscreenCanvas(256, 256);
  const g = cv.getContext('2d');
  const h = img.width / 2;
  g.drawImage(img, (x & 1) * h, (y & 1) * h, h, h, 0, 0, 256, 256);
  return (await cv.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer();
}
maplibregl.addProtocol('esri', async (params, abort) => {
  await placeholdersReady;
  const [z, y, x] = params.url.slice('esri://'.length).split('/').map(Number);
  return { data: await esriTile(z, x, y, abort.signal) };
});

const LABELS = {
  tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],
  maxzoom: 19, attribution: 'Labels © Esri',
};
const ROADS = {
  tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'],
  maxzoom: 19, attribution: '',
};

const LINE_COLORS = {
  sun: '#ff9b2f', sunrise: '#ffd23f', sunset: '#ff6a1a',
  moon: '#7cc0ff', moonrise: '#b9e0ff', moonset: '#3d6fd8',
  gc: '#c39bff', black: '#ffffff',
};

function pinEl(color, ring) {
  const el = document.createElement('div');
  el.className = 'mk';
  el.innerHTML = `<svg viewBox="0 0 26 36" width="26" height="36" aria-hidden="true">
    <path d="M13 35s11-12.2 11-21A11 11 0 0 0 2 14c0 8.8 11 21 11 21z" fill="${color}" stroke="${ring}" stroke-width="2"/>
    <circle cx="13" cy="14" r="4" fill="${ring}"/></svg>`;
  return el;
}

let map, redMk, blackMk;

function initMap() {
  map = new maplibregl.Map({
    container: 'map',
    maxPitch: 80,   // Tilt can look out to the horizon, over the hills
    style: {
      version: 8,
      sources: {
        base: { type: 'raster', tileSize: 256, ...BASES[state.base] },
        roads: { type: 'raster', tileSize: 256, ...ROADS },
        labels: { type: 'raster', tileSize: 256, ...LABELS },
        lines: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        lights: { type: 'raster', tileSize: 256, maxzoom: 8,
          tiles: ['https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png'],
          attribution: 'Night lights: NASA Black Marble 2016 (GIBS)' },
        omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © OpenMapTiles' },
        dots: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
        dem: { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 14,
          tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], attribution: 'Terrain: AWS Terrain Tiles (Mapzen)' },
      },
      layers: [
        { id: 'base', type: 'raster', source: 'base' },
        { id: 'roads', type: 'raster', source: 'roads', paint: { 'raster-opacity': 0.75 }, layout: { visibility: labelsOn() ? 'visible' : 'none' } },
        { id: 'labels', type: 'raster', source: 'labels', layout: { visibility: labelsOn() ? 'visible' : 'none' } },
        { id: 'lights', type: 'raster', source: 'lights', layout: { visibility: state.layers.lights ? 'visible' : 'none' },
          paint: { 'raster-opacity': 0.75, 'raster-saturation': 0.3, 'raster-contrast': 0.2 } },
        { id: 'bld3d', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13,
          layout: { visibility: 'none' },
          paint: { 'fill-extrusion-color': '#c9c3b8', 'fill-extrusion-opacity': 0.85,
            'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
            'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0] } },
        { id: 'lines-glow', type: 'line', source: 'lines',
          paint: { 'line-color': '#000', 'line-opacity': 0.35, 'line-width': ['+', ['get', 'w'], 3], 'line-blur': 2 } },
        { id: 'lines', type: 'line', source: 'lines', layout: { 'line-cap': 'round' },
          paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'w'], 'line-dasharray': [1, 0] },
          filter: ['!=', ['get', 'dash'], true] },
        { id: 'lines-dash', type: 'line', source: 'lines',
          paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'w'], 'line-dasharray': [2, 2] },
          filter: ['==', ['get', 'dash'], true] },
        { id: 'dots', type: 'circle', source: 'dots',
          paint: { 'circle-radius': ['get', 'r'], 'circle-color': ['get', 'color'], 'circle-stroke-color': '#000', 'circle-stroke-width': 1, 'circle-opacity': 0.95 } },
      ],
    },
    center: [state.red.lon, state.red.lat],
    zoom: 15,
    attributionControl: { compact: true },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

  redMk = new maplibregl.Marker({ element: pinEl('#ff3b3b', '#fff'), draggable: true, anchor: 'bottom' })
    .setLngLat([state.red.lon, state.red.lat]).addTo(map);
  redMk.on('drag', () => { const p = redMk.getLngLat(); setRed({ lat: p.lat, lon: p.lng }, false, true); });
  redMk.on('dragend', () => { const p = redMk.getLngLat(); setRed({ lat: p.lat, lon: p.lng }, false); });

  blackMk = new maplibregl.Marker({ element: pinEl('#111', '#fff'), draggable: true, anchor: 'bottom' });
  blackMk.on('drag', () => { const p = blackMk.getLngLat(); state.black = { lat: p.lat, lon: p.lng }; drawLines(); renderPanels(); cam.update(); });
  blackMk.on('dragend', () => persist());
  // While a pin is dragged, let the pointer pass through the overlays (viewfinder, buttons) so the drag never gets lost.
  [redMk, blackMk].forEach((m) => {
    m.on('dragstart', () => document.querySelector('.mapwrap').classList.add('dragging'));
    m.on('dragend', () => document.querySelector('.mapwrap').classList.remove('dragging'));
  });
  if (state.black) blackMk.setLngLat([state.black.lon, state.black.lat]).addTo(map);

  map.on('click', (e) => {
    const p = { lat: e.lngLat.lat, lon: e.lngLat.lng };
    if (state.tap === 'black') setBlack(p); else setRed(p, false);
  });
  map.on('moveend', drawLines);
  map.on('moveend', updateMaxZoom);
  map.on('load', updateMaxZoom);
  map.on('load', () => {
    drawLines();
    document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
  });
}

function labelsOn() { return state.base === 'sat' && state.labels; }
function syncLights() {
  $('btnLight').classList.toggle('on', !!state.layers.lights);
  $('btnLight').setAttribute('aria-pressed', !!state.layers.lights);
  $('lpKey').hidden = !state.layers.lights;
  $('lyLights').checked = !!state.layers.lights;
  if (!map.getLayer('lights')) return;
  map.setLayoutProperty('lights', 'visibility', state.layers.lights ? 'visible' : 'none');
}

function set3d(on) {
  state.view3d = on;
  $('btn3d').classList.toggle('on', on);
  $('btn3d').setAttribute('aria-pressed', on);
  if (on) {
    map.setTerrain({ source: 'dem', exaggeration: 1 });
    map.setLayoutProperty('bld3d', 'visibility', 'visible');
    map.easeTo({ pitch: 70, zoom: Math.min(map.getZoom(), 14), duration: 900 });
  } else {
    map.setTerrain(null);
    map.setLayoutProperty('bld3d', 'visibility', 'none');
    map.easeTo({ pitch: 0, duration: 600 });
  }
  persist();
}

function syncLabels() {
  const v = labelsOn() ? 'visible' : 'none';
  ['roads', 'labels'].forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', v));
  const t = $('mapType');
  if (t) t.textContent = state.base === 'sat' ? 'Map' : 'Satellite';
  document.querySelectorAll('input[name=base]').forEach((r) => (r.checked = r.value === state.base));
}

// Satellite imagery resolution varies by place. Ask Esri which zoom levels really have imagery at the
// map centre and stop zooming there, so nobody sees the grey "Map data not yet available" tiles.
const availCache = new Map();
async function satAvailable(z, lat, lon) {
  const n = 2 ** z;
  const x = Math.floor((lon + 180) / 360 * n);
  const r = lat * Math.PI / 180;
  const y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
  const k = `${z}/${y}/${x}`;
  if (availCache.has(k)) return availCache.get(k);
  const p = fetch(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tilemap/${z}/${y}/${x}/1/1?f=json`)
    .then((r) => r.json()).then((j) => !!(j.data && j.data[0])).catch(() => true);
  availCache.set(k, p);
  return p;
}
let maxZoomSeq = 0;
async function updateMaxZoom() {
  const seq = ++maxZoomSeq;
  // MapLibre loads 256-px raster tiles at round(mapZoom + 1), so the map can go to (tile zoom - 1.5).
  if (state.base !== 'sat') { map.setMaxZoom(state.base === 'topo' ? 17.5 : 20); return; }
  const c = map.getCenter();
  let best = 13;
  for (let z = 19; z >= 14; z--) {
    if (await satAvailable(z, c.lat, c.lng)) { best = z; break; }
  }
  if (seq !== maxZoomSeq) return;
  map.setMaxZoom(best - 0.5); // one level of gentle enlargement; placeholders are replaced anyway
}

function setBase(b) {
  state.base = b;
  const src = map.getSource('base');
  if (src && src.setTiles) {
    src.setTiles(BASES[b].tiles);
  } else {
    map.removeLayer('base'); map.removeSource('base');
    map.addSource('base', { type: 'raster', tileSize: 256, ...BASES[b] });
    map.addLayer({ id: 'base', type: 'raster', source: 'base' }, 'roads');
  }
  syncLabels();
  updateMaxZoom();
  persist();
}

function setRed(p, fly, light) {
  state.red = { lat: p.lat, lon: ((p.lon + 540) % 360) - 180 };
  redMk.setLngLat([state.red.lon, state.red.lat]);
  const z = tzlookup(state.red.lat, state.red.lon);
  if (z !== state.zone) { state.zone = z; syncTimeInputs(); }
  if (fly) map.flyTo({ center: [state.red.lon, state.red.lat], zoom: Math.max(map.getZoom(), 14) });
  if (light) { drawLines(); return; }
  refresh();
  updateTerrain();
  clearTimeout(setRed.wt); setRed.wt = setTimeout(updateWeather, 600);
}

function setBlack(p) {
  state.black = p;
  blackMk.setLngLat([p.lon, p.lat]).addTo(map);
  state.layers.black = true; $('lyBlack').checked = true;
  refresh();
  updateTerrain(false);
}

// Length of azimuth lines: most of the visible map.
function lineLength() {
  const b = map.getBounds();
  const c = { lat: state.red.lat, lon: state.red.lon };
  const corners = [b.getNorthEast(), b.getSouthWest(), b.getNorthWest(), b.getSouthEast()]
    .map((q) => geo.distance(c, { lat: q.lat, lon: q.lng }));
  return Math.max(...corners) * 1.05;
}

let cache = {};
let hourLabels = [], labelKey = '';
const namedLabels = {};
function setLabel(key, lngLat, text, color) {
  let m = namedLabels[key];
  if (!lngLat) { if (m) { m.remove(); delete namedLabels[key]; } return; }
  if (!m) {
    const el = document.createElement('div'); el.className = 'hourlbl';
    m = namedLabels[key] = new maplibregl.Marker({ element: el, anchor: 'left', offset: [8, 0] }).setLngLat(lngLat).addTo(map);
  }
  m.getElement().textContent = text; m.getElement().style.color = color;
  m.setLngLat(lngLat);
}
let pathKey = '', pathCache = null;
function drawLines() {
  if (!map || !map.getSource('lines')) return;
  const L = lineLength();
  const r = state.red;
  const feats = [];
  const add = (kind, az, w, dash) => {
    if (az == null) return;
    feats.push({ type: 'Feature', properties: { color: LINE_COLORS[kind], w, dash: !!dash },
      geometry: { type: 'LineString', coordinates: geo.line(r, az, L) } });
  };
  const c = cache;
  if (state.layers.sun && c.sunRS) {
    add('sunrise', c.sunRS.riseAz, 5); add('sunset', c.sunRS.setAz, 5);
    if (c.sun.alt > -1) add('sun', c.sun.az, 3, c.sun.alt < terrain.horizonAt(state.horizon, c.sun.az));
  }
  if (state.layers.moon && c.moonRS) {
    add('moonrise', c.moonRS.riseAz, 5); add('moonset', c.moonRS.setAz, 5);
    if (c.moon.alt > -1) add('moon', c.moon.az, 3, c.moon.alt < terrain.horizonAt(state.horizon, c.moon.az));
  }
  if (state.layers.mw && c.gc && c.gc.alt > 0) add('gc', c.gc.az, 3, true);
  // Sky paths in a polar view around the Red Pin: distance from the pin = how low the body is.
  const dots = [];
  const lk = `${pathKey}|${Math.round(L)}|${state.layers.paths}${state.layers.sun}${state.layers.moon}|${r.lat},${r.lon}`;
  const rebuildLabels = lk !== labelKey;
  if (rebuildLabels) { hourLabels.forEach((m) => m.remove()); hourLabels = []; labelKey = lk; }
  if (state.layers.paths && c.paths) {
    const R = L * 0.8;
    const polar = (p) => geo.destination(r, p.az, R * (1 - p.alt / 90));
    const drawPath = (pts, kind, color, labels) => {
      let seg = [];
      const flush = () => { if (seg.length > 1) feats.push({ type: 'Feature', properties: { color, w: 2, dash: kind === 'gc' }, geometry: { type: 'LineString', coordinates: seg } }); seg = []; };
      pts.forEach((p) => {
        if (p.alt < 0) { flush(); return; }
        const q = polar(p); seg.push([q.lon, q.lat]);
        if (p.t.getTime() % 3600000 === 0) {
          dots.push({ type: 'Feature', properties: { color, r: 3.5 }, geometry: { type: 'Point', coordinates: [q.lon, q.lat] } });
          if (labels && rebuildLabels) {
            const el = document.createElement('div'); el.className = 'hourlbl'; el.style.color = color;
            el.textContent = DateTime.fromJSDate(p.t, { zone: state.zone }).toFormat('H');
            hourLabels.push(new maplibregl.Marker({ element: el, anchor: 'left', offset: [5, 0] }).setLngLat([q.lon, q.lat]).addTo(map));
          }
        }
      });
      flush();
    };
    if (state.layers.sun) drawPath(c.paths.sun, 'sun', '#ffb347', true);
    if (state.layers.moon) drawPath(c.paths.moon, 'moon', '#9fd3ff', true);
    // Sky-dome rings: the pin is straight overhead, the outer ring is the horizon.
    const ring = (alt) => { const pts = []; for (let az = 0; az <= 360; az += 6) { const q = geo.destination(r, az, R * (1 - alt / 90)); pts.push([q.lon, q.lat]); } return pts; };
    [[0, 'horizon'], [30, '30° up'], [60, '60° up']].forEach(([alt, name], i) => {
      feats.push({ type: 'Feature', properties: { color: '#ffffff', w: alt === 0 ? 1.5 : 1, dash: true }, geometry: { type: 'LineString', coordinates: ring(alt) } });
      const q = geo.destination(r, 0, R * (1 - alt / 90));
      setLabel('ring' + i, [q.lon, q.lat], name, '#ffffffb0');
    });
    // The Milky Way right now: the whole band across the sky (core half bright, faint half pale).
    if (state.layers.mw && c.mwArc) {
      let seg = [], segCore = null;
      const flush = () => {
        if (seg.length > 1) feats.push({ type: 'Feature', properties: { color: segCore ? '#c39bff' : '#8f86b8', w: segCore ? 7 : 4, dash: !segCore }, geometry: { type: 'LineString', coordinates: seg } });
        seg = [];
      };
      c.mwArc.forEach((p) => {
        const core = Math.abs(p.l) <= 90;
        if (p.alt < 0) { flush(); segCore = null; return; }
        if (segCore !== null && core !== segCore) { const last = seg[seg.length - 1]; flush(); if (last) seg.push(last); }
        segCore = core;
        const q = polar(p); seg.push([q.lon, q.lat]);
      });
      flush();
      const g0 = c.gc, anti = c.mwArc.find((p) => Math.abs(p.l) === 180) || c.mwArc[0];
      if (g0.alt > 0) {
        const q = polar(g0);
        dots.push({ type: 'Feature', properties: { color: '#f1e4ff', r: 8 }, geometry: { type: 'Point', coordinates: [q.lon, q.lat] } });
        setLabel('core', [q.lon, q.lat], 'Milky Way core (brightest)', '#e8dcff');
      } else setLabel('core', null);
      if (anti.alt > 0) { const q = polar(anti); setLabel('tail', [q.lon, q.lat], 'faint side', '#b8b0d8'); } else setLabel('tail', null);
    } else { setLabel('core', null); setLabel('tail', null); }
    // current positions as bigger dots
    const now = (p, color) => { if (p.alt > 0) { const q = polar(p); dots.push({ type: 'Feature', properties: { color, r: 7 }, geometry: { type: 'Point', coordinates: [q.lon, q.lat] } }); } };
    if (state.layers.sun) now(c.sun, '#ffd23f');
    if (state.layers.moon) now(c.moon, '#e9eef5');
  }
  if (state.layers.meteors && c.showers) {
    c.showers.filter((x) => x.active && x.zhr >= 2 && x.rad.alt > 0).forEach((x) =>
      feats.push({ type: 'Feature', properties: { color: '#ff7ad9', w: 2, dash: true }, geometry: { type: 'LineString', coordinates: geo.line(r, x.rad.az, L * 0.9) } }));
  }
  if (!(state.layers.paths && c.paths)) ['ring0', 'ring1', 'ring2', 'core', 'tail'].forEach((k) => setLabel(k, null));
  if (state.layers.shadow) {
    const sh = astro.shadow(state.shadowH, c.sun);
    if (sh) feats.push({ type: 'Feature', properties: { color: '#000000', w: 7, dash: false },
      geometry: { type: 'LineString', coordinates: geo.line(r, sh.az, Math.min(sh.length, L * 3), 4) } });
  }
  map.getSource('dots').setData({ type: 'FeatureCollection', features: dots });
  if (state.layers.black && state.black) {
    feats.push({ type: 'Feature', properties: { color: LINE_COLORS.black, w: 2, dash: true },
      geometry: { type: 'LineString', coordinates: [[r.lon, r.lat], [state.black.lon, state.black.lat]] } });
  }
  map.getSource('lines').setData({ type: 'FeatureCollection', features: feats });
  cam.drawFov(L);
  if (state.black) {
    // Only add/remove when it changes: re-adding a marker mid-drag cancels the drag.
    const onMap = !!blackMk._map;
    if (state.layers.black && !onMap) blackMk.setLngLat([state.black.lon, state.black.lat]).addTo(map);
    else if (!state.layers.black && onMap) blackMk.remove();
  }
}

// ---------- Computation ----------
let crossKey = '', crossCache = {}, dayKey = '', dayCache = {};
function compute() {
  const obs = astro.observer(state.red.lat, state.red.lon, state.hRed.ground + state.hRed.offset);
  const d = state.date, ds = dayStart(), nd = nightDay();
  // Things that depend only on the day and place are cached; positions are recomputed every time.
  const dk = `${ds.getTime()}|${state.red.lat.toFixed(4)},${state.red.lon.toFixed(4)}|${obs.height}`;
  if (dk !== dayKey) {
    dayCache = {
      sunRS: astro.riseSet('Sun', obs, ds), moonRS: astro.riseSet('Moon', obs, ds),
      sunT: astro.sunTimes(obs, ds), gcWins: astro.gcWindows(obs, nd), quarters: astro.nextQuarters(ds, 4),
    };
    dayKey = dk;
  }
  const c = {
    obs, ds: nd, w0: ds, ...dayCache,
    sun: astro.bodyPos('Sun', d, obs),
    moon: astro.bodyPos('Moon', d, obs),
    gc: astro.gcPos(d, obs),
    moonI: astro.moonInfo(d),
  };
  c.arch = astro.milkyWayArchTop(d, obs);
  c.mwArc = [];
  for (let l = -180; l <= 180; l += 3) c.mwArc.push({ l, ...astro.galacticPos((l + 360) % 360, 0, d, obs) });
  const pk = ds.getTime() + '|' + state.red.lat.toFixed(3) + ',' + state.red.lon.toFixed(3);
  if (pk !== pathKey) {
    const de = new Date(ds.getTime() + 864e5);
    const night = ds, nightEnd = de;
    pathCache = {
      sun: astro.sample(ds, de, 10, (t) => astro.bodyPos('Sun', t, obs)),
      moon: astro.sample(ds, de, 10, (t) => astro.bodyPos('Moon', t, obs)),
      gc: astro.sample(night, nightEnd, 10, (t) => astro.gcPos(t, obs)),
    };
    pathKey = pk;
  }
  c.paths = pathCache;
  c.showers = night.showers(d, obs);
  c.planets = night.planets(d, obs, ds);
  c.wx = night.wxAt(state.wx, d);
  if (state.horizon) {
    const key = ds.getTime() + '|' + horizonKey;
    if (key !== crossKey) {
      const H = state.horizon, de = new Date(ds.getTime() + 864e5);
      const hf = (az) => terrain.horizonAt(H, az);
      crossCache = { tSun: astro.horizonCrossings('Sun', obs, ds, de, hf), tMoon: astro.horizonCrossings('Moon', obs, ds, de, hf) };
      crossKey = key;
    }
    Object.assign(c, crossCache);
  }
  cache = c;
}

// ---------- Panels ----------
function moonSvg(angle, size = 44) {
  // Phase angle: 0 new, 180 full. Draw lit part with an ellipse terminator.
  const r = size / 2 - 2, cx = size / 2, cy = size / 2;
  const k = Math.cos(angle * Math.PI / 180); // 1 new .. -1 full
  const waxing = angle < 180;
  const rx = Math.abs(k) * r;
  const sweepOuter = waxing ? 1 : 0;
  const sweepInner = k > 0 ? (waxing ? 0 : 1) : (waxing ? 1 : 0);
  const d = `M${cx},${cy - r} A${r},${r} 0 0 ${sweepOuter} ${cx},${cy + r} A${rx},${r} 0 0 ${sweepInner} ${cx},${cy - r}Z`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#262c36"/><path d="${d}" fill="#e9eef5"/></svg>`;
}

// Cards: `opts.id` makes a card collapsible; which ones are open is remembered.
let openCards = null;
const DEFAULT_OPEN = ['mw', 'light', 'subject'];
function isOpen(id) {
  if (!openCards) openCards = new Set(store.get('openCards', DEFAULT_OPEN));
  return openCards.has(id);
}
function card(title, color, body, opts = {}) {
  const head = `<span class="sw" style="background:${color}"></span>${title}`;
  if (!opts.id) return `<section class="card"><h3>${head}</h3>${body}</section>`;
  return `<details class="card fold" data-card="${opts.id}" ${isOpen(opts.id) ? 'open' : ''}>
    <summary><h3>${head}<span class="grow"></span><span class="chev" aria-hidden="true"></span></h3>
    ${opts.summary ? `<div class="sumline">${opts.summary}</div>` : ''}</summary>${body}</details>`;
}
function bindFolds() {
  document.querySelectorAll('#panels details.fold').forEach((d) => d.addEventListener('toggle', () => {
    isOpen('');
    if (d.open) openCards.add(d.dataset.card); else openCards.delete(d.dataset.card);
    store.set('openCards', [...openCards]);
    if (d.open) { drawMwStrip(); drawLightStrip(); drawProfile(); }
  }));
}

function mwCard(c) {
  const nt = milkyway.night(c.obs, c.ds);
  const b = nt.best;
  const dayFn = (i) => DateTime.fromJSDate(c.ds, { zone: state.zone }).plus({ days: i }).toJSDate();
  const next = milkyway.nextGood(c.obs, c.ds, (i) => dayFn(i + 1), 1, 4);
  const dlabel = (d) => DateTime.fromJSDate(d, { zone: state.zone }).toFormat('ccc d LLL');
  const bestTxt = b
    ? `<b>${fmtT(b.start)}–${fmtT(b.end)}</b> · core up to ${b.maxAlt.toFixed(0)}° in the ${geo.compass(b.peak.gc.az)}`
    : nt.coreDarkH > 0 ? 'The Moon is up whenever the core is.' : 'The core stays below the horizon while it is dark.';
  const summary = `<span class="badge ${nt.rating.cls}">${nt.rating.label}</span> ${b ? `${fmtT(b.start)}–${fmtT(b.end)}` : ''}`;
  peekInfo = { cls: nt.rating.cls, label: nt.rating.label, win: b ? `${fmtT(b.start)}–${fmtT(b.end)}` : (nt.coreDarkH > 0 ? 'Moon up with the core' : 'core not up after dark') };
  return card('Milky Way tonight', 'var(--mw)', `
    <div class="mwhead"><span class="badge ${nt.rating.cls}">${nt.rating.label}</span><span class="sub">${nt.goodH.toFixed(1)} h of dark, moonless core sky</span></div>
    ${c.wx ? `<div class="sub" style="margin-top:4px">Weather at this time: ${Math.round(c.wx.cloud)}% cloud · ${Math.round(c.wx.temp)}°C${c.wx.temp - c.wx.dew < 2.5 ? ' · <span class="warn">dew likely</span>' : ''}</div>` : ''}
    <div class="domewrap"><canvas id="mwDome" class="dome" aria-label="The whole sky above you now, with the Milky Way"></canvas>
      <div class="domecap"><b>The sky above you at ${fmtT(state.date)}</b><span>Centre = straight up, edge = horizon. North at the top, like the map.</span><span>Drag the time bar to watch the Milky Way turn.</span></div></div>
    <canvas id="mwStrip" class="strip" aria-label="Tonight: darkness, Moon and Milky Way core height"></canvas>
    <div class="legendrow"><i style="background:#c39bff"></i>core height <i style="background:#d6e3f5"></i>Moon up <i style="background:#0a0e1a;border:1px solid #444"></i>dark</div>
    <p class="mwbest">${bestTxt}</p>
    <div class="sub">Moon ${Math.round(nt.illum * 100)}% lit${c.moonRS.set ? ` · sets ${fmtT(c.moonRS.set)}` : ''}${c.moonRS.rise ? ` · rises ${fmtT(c.moonRS.rise)}` : ''}</div>
    <div class="row">
      ${b ? `<button class="primary" data-go-time="${b.peak.t.getTime()}">Go to best time</button>` : ''}
      <button id="aimCore">Point camera at the core</button>
    </div>
    <div class="sub" style="margin-top:8px">Next good nights (1 h or more)</div>
    <div class="chips">${next.length ? next.map((x) => `<button class="chip" data-go-time="${(x.best ? x.best.peak.t : x.day).getTime()}">${dlabel(x.day)} · ${x.hours.toFixed(1)} h</button>`).join('')
      : '<span class="sub">None in the next 4 months from here.</span>'}</div>`, { id: 'mw', summary });
}

function drawMwDome() { drawDome($('mwDome')); }
function drawPeek() { if (mqPhone.matches) drawDome($('peekDome')); }
function drawDome(cv) {
  if (!cv || !cv.clientWidth || !cache.sun) return;
  const c = cache, S = cv.clientWidth, dpr = window.devicePixelRatio || 1;
  cv.width = S * dpr; cv.height = S * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const R = S / 2 - 14, cx = S / 2, cy = S / 2;
  const P = (az, alt) => {
    if (alt < -1) return null;
    const r = R * (1 - Math.max(alt, 0) / 90), a = az * Math.PI / 180;
    return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  };
  g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip();
  g.fillStyle = skyColor(c.sun.alt); g.fillRect(0, 0, S, S);
  milkyway.draw(g, P, R / 90, state.date, c.obs, { sunAlt: c.sun.alt, moonAlt: c.moon.alt, moonIllum: c.moonI.illum }, S, S);
  g.restore();
  g.strokeStyle = '#ffffff30'; g.lineWidth = 1;
  [30, 60].forEach((a) => { g.beginPath(); g.arc(cx, cy, R * (1 - a / 90), 0, 7); g.stroke(); });
  g.strokeStyle = '#ffffff90'; g.lineWidth = 1.5; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
  g.fillStyle = '#fff'; g.font = '600 11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
  [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, az]) => { const a = az * Math.PI / 180; g.fillText(t, cx + (R + 8) * Math.sin(a), cy - (R + 8) * Math.cos(a)); });
  const body = (p, color, rad, label) => { const q = P(p.az, p.alt); if (!q || p.alt < 0) return; g.fillStyle = color; g.beginPath(); g.arc(q[0], q[1], rad, 0, 7); g.fill(); g.font = '10px system-ui'; g.fillText(label, q[0], q[1] + rad + 7); };
  if (c.gc.alt > 0) body(c.gc, '#f3e8ff', 3.5, 'core');
  body(c.moon, '#e9eef5', 5, 'Moon');
  body(c.sun, '#ffd23f', 6, 'Sun');
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
}

function drawMwStrip() {
  drawMwDome();
  const cv = $('mwStrip'); if (!cv || !cv.clientWidth) return;
  const c = cache, nt = milkyway.night(c.obs, c.ds);
  // Show from sunset −1 h to sunrise +1 h.
  const pts = nt.pts;
  let i0 = pts.findIndex((p) => p.sun < 0); i0 = Math.max(0, i0 - 6);
  let i1 = pts.length - 1; for (let i = pts.length - 1; i > 0; i--) if (pts[i].sun < 0) { i1 = Math.min(pts.length - 1, i + 6); break; }
  const P = pts.slice(i0, i1 + 1);
  const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const t0 = P[0].t.getTime(), t1 = P[P.length - 1].t.getTime();
  const X = (t) => (t - t0) / (t1 - t0) * W, Y = (a) => H - 14 - Math.max(0, a) / 60 * (H - 22);
  const dx = W / (P.length - 1) + 1;
  P.forEach((p) => { g.fillStyle = skyColor(p.sun); g.fillRect(X(p.t), 0, dx, H - 12); });
  P.forEach((p) => { if (p.moon > 0 && p.sun < -6) { g.fillStyle = '#d6e3f540'; g.fillRect(X(p.t), 0, dx, H - 12); } });
  P.forEach((p) => { if (p.good) { g.fillStyle = '#c39bff55'; g.fillRect(X(p.t), 0, dx, H - 12); } });
  g.strokeStyle = '#c39bff'; g.lineWidth = 2.5; g.beginPath();
  let pen = false;
  P.forEach((p) => { if (p.gc.alt > 0) { const x = X(p.t), y = Y(p.gc.alt); pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true; } else pen = false; });
  g.stroke();
  g.fillStyle = '#ffffffaa'; g.font = '10.5px system-ui';
  for (let t = Math.ceil(t0 / 7200e3) * 7200e3; t < t1; t += 7200e3) {
    const x = X(t); g.fillRect(x, H - 12, 1, 4); g.fillText(fmtT(new Date(t)).slice(0, 2), x + 2, H - 2);
  }
  if (state.date >= t0 && state.date <= t1) { g.fillStyle = '#fff'; g.fillRect(X(state.date) - 1, 0, 2, H - 12); }
}

function lightCard(c) {
  const t = c.sunT, now = astro.lightLabel(c.sun.alt);
  const span = (a, b) => `${fmtT(a)}–${fmtT(b)}`;
  const summary = `${now} · sunrise ${fmtT(c.sunRS.rise)} · sunset ${fmtT(c.sunRS.set)}`;
  return card('Light tonight', 'var(--sunrise)', `
    <canvas id="lightStrip" class="strip" aria-label="Today's light: night, twilight, blue hour, golden hour and day"></canvas>
    <div class="legendrow"><i style="background:#c9772d"></i>golden <i style="background:#2b55a0"></i>blue <i style="background:#1d2f5a"></i>twilight <i style="background:#0a0e1a;border:1px solid #444"></i>night <i style="background:#d6e3f5"></i>Moon up</div>
    <div class="lightnow"><span class="light">${now}</span> Sun ${fmtAlt(c.sun.alt)} ${geo.compass(c.sun.az)} · ${moonSvg(c.moonI.angle, 18)} Moon ${Math.round(c.moonI.illum * 100)}% ${c.moon.alt > 0 ? `up ${fmtAlt(c.moon.alt)} ${geo.compass(c.moon.az)}` : 'down'}</div>
    <div class="sub">This evening: golden ${span(t.goldenPmStart, t.bluePmStart)}, blue ${span(t.bluePmStart, t.civilDusk)} · dark from ${fmtT(t.astroDusk)}</div>
    <div class="sub">Tomorrow morning: dark until ${fmtT(t.astroDawn)}, blue ${span(t.civilDawn, t.blueAmEnd)}, golden ${span(t.blueAmEnd, t.goldenAmEnd)}</div>
    <details class="more"><summary>Exact times</summary>
      <dl class="kv">
        <dt>Sunrise</dt><dd>${fmtTA(c.sunRS.rise, c.sunRS.riseAz)}</dd>
        <dt>Sunset</dt><dd>${fmtTA(c.sunRS.set, c.sunRS.setAz)}</dd>
        <dt>Moonrise</dt><dd>${fmtTA(c.moonRS.rise, c.moonRS.riseAz)}</dd>
        <dt>Moonset</dt><dd>${fmtTA(c.moonRS.set, c.moonRS.setAz)}</dd>
        <dt>Astronomical dawn</dt><dd>${fmtT(t.astroDawn)}</dd>
        <dt>Blue hour (morning)</dt><dd>${span(t.civilDawn, t.blueAmEnd)}</dd>
        <dt>Golden hour (morning)</dt><dd>${span(t.blueAmEnd, t.goldenAmEnd)}</dd>
        <dt>Golden hour (evening)</dt><dd>${span(t.goldenPmStart, t.bluePmStart)}</dd>
        <dt>Blue hour (evening)</dt><dd>${span(t.bluePmStart, t.civilDusk)}</dd>
        <dt>Astronomical dusk</dt><dd>${fmtT(t.astroDusk)}</dd>
      </dl>
      <div class="sub" style="margin-top:6px">Golden: Sun +6° to −4°. Blue: −4° to −6°. ${c.moonI.name}, ${c.moonI.diamDeg.toFixed(3)}° wide.</div>
    </details>`, { id: 'light', summary });
}

function drawLightStrip() {
  const cv = $('lightStrip'); if (!cv || !cv.clientWidth || !dayCurve) return;
  const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const { ds, de, pts } = dayCurve;
  const X = (t) => (t - ds) / (de - ds) * W;
  const band = H - 26;
  for (let i = 0; i < pts.length - 1; i++) { g.fillStyle = skyColor(pts[i].s); g.fillRect(X(pts[i].t), 0, X(pts[i + 1].t) - X(pts[i].t) + 1, band); }
  // Moon-up lane
  for (let i = 0; i < pts.length - 1; i++) if (pts[i].m > 0) { g.fillStyle = '#d6e3f5'; g.fillRect(X(pts[i].t), band - 4, X(pts[i + 1].t) - X(pts[i].t) + 1, 4); }
  const c = cache;
  const mark = (t, label, color, up) => {
    if (!t) return;
    const x = X(t);
    g.fillStyle = color; g.fillRect(x - 1, 0, 2, band);
    g.font = '600 10.5px system-ui'; g.textAlign = 'center';
    g.fillText(`${up ? '↑' : '↓'}${fmtT(t)}`, Math.min(W - 22, Math.max(22, x)), band + 12);
    g.fillStyle = '#9aa4b2'; g.font = '10px system-ui'; g.fillText(label, Math.min(W - 22, Math.max(22, x)), band + 23);
    g.textAlign = 'left';
  };
  mark(c.sunRS.rise, 'sunrise', '#ffd23f', true);
  mark(c.sunRS.set, 'sunset', '#ff8a3d', false);
  g.fillStyle = '#fff'; g.fillRect(X(state.date) - 1, 0, 2, band);
}

function subjectHtml(c) {
  if (!state.black) return card('Camera → subject', '#fff', `<div class="sub">Switch “Tap places” to Subject and tap the map to place the Black Pin. You'll get distance, direction, the angle to the subject's top, and a search for when the Sun or Moon lines up with it.</div>`);
  const d = geo.distance(state.red, state.black);
  const az = geo.bearing(state.red, state.black);
  const h1 = state.hRed.ground + state.hRed.offset;
  const h2 = state.hBlack.ground + state.hBlack.offset;
  const ang = geo.elevationAngle(h1, h2, d);
  const moonW = d * Math.tan(c.moonI.diamDeg * Math.PI / 180);
  const sunW = d * Math.tan(astro.SUN_DIAM_DEG * Math.PI / 180);
  return card('Camera → subject', '#fff', `
    <dl class="kv">
      <dt>Distance</dt><dd>${geo.fmtDist(d)}</dd>
      <dt>Direction</dt><dd>${fmtAz(az)}</dd>
      <dt>Subject top at</dt><dd>${ang.toFixed(2)}° up</dd>
      <dt>Moon width there</dt><dd>${geo.fmtDist(moonW)}</dd>
    </dl>
    <details class="more"><summary>Heights and line of sight (rough)</summary>
    ${losHtml()}
    <label><span>Camera ground elevation (m)${state.hRed.auto ? '<small>from terrain data</small>' : ''}</span> <input type="number" id="hRedG" value="${state.hRed.ground}" inputmode="decimal"></label>
    <label>Camera height above ground (m) <input type="number" id="hRedO" value="${state.hRed.offset}" inputmode="decimal"></label>
    <label><span>Subject ground elevation (m)${state.hBlack.auto ? '<small>from terrain data</small>' : ''}</span> <input type="number" id="hBlackG" value="${state.hBlack.ground}" inputmode="decimal"></label>
    <label><span>Subject height above its ground (m)<small>e.g. a building or tree</small></span> <input type="number" id="hBlackO" value="${state.hBlack.offset}" inputmode="decimal"></label>
    <div class="sub">Sun width there: ${geo.fmtDist(sunW)}</div>
    </details>
    <div class="row"><button id="alignBtn" class="primary">Find Moon/Sun over subject</button><button id="clearBlack">Remove</button></div>`);
}

function moonShadowHtml(c) {
  const sh = astro.shadow(state.shadowH, c.sun);
  return card('Moon phases and shadows', 'var(--moon)', `
    <dl class="kv">${c.quarters.map((q) => `<dt>${q.name}</dt><dd>${DateTime.fromJSDate(q.date, { zone: state.zone }).toFormat('ccc d LLL, HH:mm')}</dd>`).join('')}</dl>
    <label>Shadow of an object (m high) <input type="number" id="shH" value="${state.shadowH}" inputmode="decimal"></label>
    ${sh ? `<div class="sub">Shadow ${geo.fmtDist(sh.length)} long, pointing ${fmtAz(sh.az)}</div>` : '<div class="sub">Sun is below the horizon: no shadow.</div>'}`);
}

// The side panel holds only the Milky Way card; everything else lives in the
// Targets sheet (and the subject details in the Camera sheet).
let tgTab = 'deep';
function renderTargets() {
  const c = cache; if (!c.sun || !$('dlgSky').open || tgTab === 'deep') return;
  const html = { planets: planetCard, meteors: showerCard, eclipses: eclipseCard, moon: moonShadowHtml, weather: weatherCard }[tgTab](c);
  $('tgOther').innerHTML = html;
  $('tgOther').querySelectorAll('details.fold').forEach((d) => (d.open = true));
  bindPanelInputs();
}
function renderSubject() {
  if (!cache.sun || !$('dlgCam').open) return;
  $('subjBox').innerHTML = subjectHtml(cache);
  bindPanelInputs();
  drawProfile();
}
function setTargetTab(t) {
  tgTab = t;
  document.querySelectorAll('.tgtabs button').forEach((b) => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-selected', b.dataset.tab === t); });
  $('tgDeep').hidden = t !== 'deep';
  $('tgOther').hidden = t === 'deep';
  renderTargets();
}

function renderPanels() {
  const c = cache; if (!c.sun) return;
  $('dynTop').innerHTML = mwCard(c);
  $('dyn').innerHTML = '';
  if (peekInfo) $('peekSum').innerHTML = `<span class="badge ${peekInfo.cls}">${peekInfo.label}</span><span class="t">Milky Way · ${peekInfo.win}</span><span class="more">Details</span>`;
  bindPanelInputs();
  bindFolds();
  drawMwStrip();
  renderTargets();
  renderSubject();
}

// ---------- Eclipses ----------
function eclipseCard(c) {
  const from = c.ds;
  const sol = eclipse.localSolar(c.obs, from, 3);
  const lun = eclipse.lunar(c.obs, from, 4);
  const glob = eclipse.globalSolar(from, 3);
  const dt = (t) => DateTime.fromJSDate(t, { zone: state.zone }).toFormat('d LLL yyyy');
  const go = (t, label) => `<button class="chip" data-go-time="${t.getTime()}">${label} ${fmtT(t)}</button>`;
  const solHtml = sol.map((e) => `<div class="win"><b>${dt(e.peak.t)}</b> · ${e.kind} · ${Math.round(e.obscuration * 100)}% of the Sun covered
    <div class="chips">${e.p1 ? go(e.p1.t, 'Starts') : ''}${e.t1 ? go(e.t1.t, 'Total from') : ''}${go(e.peak.t, 'Peak')}${e.t2 ? go(e.t2.t, 'Total until') : ''}${e.p2 ? go(e.p2.t, 'Ends') : ''}</div>
    <div class="sub">Sun at peak: ${fmtAlt(e.peak.alt)}${e.p1 && e.p1.alt < 0 ? ' · starts before sunrise' : ''}${e.p2 && e.p2.alt < 0 ? ' · ends after sunset' : ''}</div></div>`).join('')
    || '<div class="sub">No solar eclipse visible from here in the next few years.</div>';
  const lunHtml = lun.map((e) => `<div class="win"><b>${dt(e.peak)}</b> · ${e.kind} lunar eclipse ${e.anyVisible ? '' : '<span class="sub">· not visible here</span>'}
    ${e.anyVisible ? `<div class="chips">${e.pen ? go(e.pen[0], 'Penumbral') : ''}${e.par ? go(e.par[0], 'Partial') : ''}${e.tot ? go(e.tot[0], 'Total') : ''}${go(e.peak, 'Peak')}</div>
    <div class="sub">Moon at peak: ${fmtAlt(e.peakAlt)}</div>` : ''}</div>`).join('');
  const globHtml = glob.map((e) => `<div class="win"><b>${dt(e.peak)}</b> · ${e.kind}, greatest at ${e.lat.toFixed(1)}°, ${e.lon.toFixed(1)}°
    <div class="chips"><button class="chip" data-go-pin="${e.lat},${e.lon},${e.peak.getTime()}">Move camera there</button></div></div>`).join('');
  const firstE = [...sol.map((e) => ({ t: e.peak.t, n: `${e.kind} solar` })), ...lun.filter((e) => e.anyVisible).map((e) => ({ t: e.peak, n: `${e.kind} lunar` }))].sort((a, b) => a.t - b.t)[0];
  return card('Eclipses', '#f5f5f5', `
    <div class="sub">Solar, seen from the camera pin</div>${solHtml}
    <div class="sub" style="margin-top:8px">Lunar</div>${lunHtml}
    <div class="sub" style="margin-top:8px">Total and annular eclipses worldwide</div>${globHtml}`,
    { id: 'eclipse', summary: firstE ? `Next here: ${firstE.n}, ${dt(firstE.t)}` : 'None visible here soon' });
}

// ---------- Night sky panels ----------
function weatherCard(c) {
  const w = c.wx;
  if (!w) {
    const msg = state.wxErr ? 'Weather forecast is unavailable right now.'
      : state.wx ? 'Forecasts cover the past day and the next 16 days. Pick a date in that range.' : 'Loading forecast…';
    return card('Weather', '#9aa4b2', `<div class="sub">${msg}</div>`, { id: 'weather', summary: state.wxErr ? 'Unavailable' : state.wx ? 'Outside forecast range' : 'Loading…' });
  }
  const dewRisk = w.temp - w.dew < 2.5;
  const clear = w.cloud <= 20 ? 'Clear' : w.cloud <= 50 ? 'Partly cloudy' : w.cloud <= 85 ? 'Mostly cloudy' : 'Overcast';
  return card('Weather at this time', '#9aa4b2', `
    <div class="two"><div><div class="big">${Math.round(w.cloud)}%</div><div class="sub">cloud · ${clear}</div></div>
    <div><div class="big">${Math.round(w.temp)}°C</div><div class="sub">dew point ${Math.round(w.dew)}°C</div></div></div>
    <dl class="kv" style="margin-top:6px">
      <dt>Low / mid / high cloud</dt><dd>${Math.round(w.low)} / ${Math.round(w.mid)} / ${Math.round(w.high)}%</dd>
      <dt>Humidity</dt><dd>${Math.round(w.rh)}%${dewRisk ? ' <span class="warn">· dew likely</span>' : ''}</dd>
      <dt>Wind</dt><dd>${Math.round(w.wind)} km/h</dd>
      <dt>Visibility</dt><dd>${w.vis != null ? geo.fmtDist(w.vis) : '—'}</dd>
      <dt>Chance of rain</dt><dd>${w.rain ?? '—'}%</dd>
    </dl><div class="sub" style="margin-top:4px">Forecast: Open-Meteo</div>`,
    { id: 'weather', summary: `${Math.round(w.cloud)}% cloud · ${Math.round(w.temp)}°C${dewRisk ? ' · dew likely' : ''}` });
}

function showerCard(c) {
  const list = c.showers.slice().sort((a, b) => (b.active - a.active) || ((a.peak || 0) - (b.peak || 0)));
  const act = list.filter((x) => x.active);
  const next = list.filter((x) => !x.active && x.peak && x.peak > state.date).slice(0, 3);
  const d = (t) => t ? DateTime.fromJSDate(t, { zone: state.zone }).toFormat('d LLL') : '—';
  const rows = act.map((x) => {
    const bt = night.bestTime(x, cache.obs, cache.ds);
    return `<div class="win"><b>${x.name}</b> <span class="sub">active ${d(x.start)}–${d(x.end)}, peak ${d(x.peak)}</span>
      <div class="sub">Now: radiant ${fmtAlt(x.rad.alt)} ${geo.compass(x.rad.az)} · about ${Math.round(x.rate)} meteors/h (ZHR ${Math.round(x.zhr)})
      ${bt && bt.alt > 0 ? ` · best tonight ${fmtT(bt.t)}` : ''}</div></div>`;
  }).join('');
  return card('Meteor showers', '#ff7ad9', `${rows || '<div class="sub">No major shower active on this date.</div>'}
    <div class="sub" style="margin-top:6px">Coming up: ${next.map((x) => `${x.name} ${d(x.peak)}`).join(' · ')}</div>
    <div class="sub">Rates assume a perfectly dark sky; moonlight (${Math.round(c.moonI.illum * 100)}% lit) and light pollution cut them.</div>`,
    { id: 'meteor', summary: act.length ? `${act.map((x) => x.name).join(', ')} active` : next[0] ? `Next: ${next[0].name} ${d(next[0].peak)}` : '' });
}

function planetCard(c) {
  return card('Planets', '#e0c07a', `<dl class="kv">${c.planets.map((p) =>
    `<dt>${p.name}</dt><dd>${p.alt > 0 ? `${fmtAlt(p.alt)} ${geo.compass(p.az)}` : '<span class="sub">below horizon</span>'} · mag ${p.mag != null ? p.mag.toFixed(1) : '—'}</dd>`).join('')}</dl>
    <div class="sub" style="margin-top:4px">${c.planets.filter((p) => p.alt > 0 && p.mag < 2).map((p) => `${p.name} in ${p.con}`).join(' · ') || 'No bright planets up right now.'}</div>`,
    { id: 'planets', summary: c.planets.filter((p) => p.alt > 0 && p.mag < 2).map((p) => p.name).join(', ') + (c.planets.some((p) => p.alt > 0 && p.mag < 2) ? ' up now' : 'No bright planets up now') });
}

let wxSeq = 0;
async function updateWeather() {
  const seq = ++wxSeq;
  state.wxErr = false;
  try {
    const data = await night.weather(state.red.lat, state.red.lon);
    if (seq !== wxSeq) return;
    state.wx = data;
  } catch { if (seq === wxSeq) { state.wxErr = true; state.wx = null; } }
  dayCurveKey = '';
  refresh();
}

// ---------- Terrain ----------
function terrainRows(c) {
  if (!state.horizon) return `<div class="sub" style="margin-top:6px">${terrainBusy ? 'Reading terrain around the camera…' : ''}</div>`;
  const pick = (list, dir) => (list || []).filter((x) => x.dir === dir);
  const sr = pick(c.tSun, 1)[0], ss = pick(c.tSun, -1).slice(-1)[0];
  const mr = pick(c.tMoon, 1)[0], ms = pick(c.tMoon, -1).slice(-1)[0];
  const row = (k, e) => `<dt>${k}</dt><dd>${e ? `${fmtT(e.t)} · ${fmtAz(e.az)}` : '—'}</dd>`;
  return `<div class="sub" style="margin:8px 0 2px">Over the real terrain horizon</div><dl class="kv">
    ${row('Sun appears', sr)}${row('Sun disappears', ss)}${row('Moon appears', mr)}${row('Moon disappears', ms)}</dl>`;
}

function losHtml() {
  const L = state.los;
  if (!L) return `<div class="sub" style="margin-top:6px">${terrainBusy ? 'Checking terrain between camera and subject…' : ''}</div>`;
  const msg = L.clear
    ? '<span class="ok">Clear line of sight to the subject.</span>'
    : L.visibleM <= 0.5
      ? `<span class="bad">Subject hidden by terrain</span> (ridge ${geo.fmtDist(L.at.d)} away, ${Math.round(L.at.e)} m).`
      : `<span class="warn">Terrain hides the lowest ${Math.round(L.hiddenBelow)} m</span> of the subject (ridge ${geo.fmtDist(L.at.d)} away).`;
  return `<div class="los">${msg}</div><canvas id="profCv" class="prof" aria-label="Terrain profile from camera to subject"></canvas>`;
}

function drawProfile() {
  const cv = $('profCv'), L = state.los;
  if (!cv || !L) return;
  const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const P = L.prof, D = P[P.length - 1].d;
  const eye = state.hRed.ground + state.hRed.offset, top = state.hBlack.ground + state.hBlack.offset;
  // Earth curvature drop relative to the camera, so the sight line is straight on screen.
  const R = 6371008.8, k = 0.13;
  const adj = (e, d) => e - d * d * (1 - k) / (2 * R);
  const ys = P.map((p) => adj(p.e, p.d)).concat([eye, adj(top, D)]);
  const lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo) * 0.12 + 2;
  const X = (d) => d / D * (W - 4) + 2, Y = (e) => H - 4 - (e - lo + pad) / (hi - lo + 2 * pad) * (H - 8);
  g.fillStyle = '#3a3324'; g.beginPath(); g.moveTo(X(0), H);
  P.forEach((p) => g.lineTo(X(p.d), Y(adj(p.e, p.d)))); g.lineTo(X(D), H); g.closePath(); g.fill();
  g.strokeStyle = '#8a7a55'; g.lineWidth = 1; g.beginPath();
  P.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, X(p.d), Y(adj(p.e, p.d)))); g.stroke();
  g.strokeStyle = '#fff'; g.fillStyle = '#fff';
  g.fillRect(X(D) - 2, Y(adj(top, D)), 4, Y(adj(state.hBlack.ground, D)) - Y(adj(top, D)));
  g.setLineDash([4, 3]); g.strokeStyle = L.clear ? '#7be07b' : '#ffcf6e';
  g.beginPath(); g.moveTo(X(0), Y(eye)); g.lineTo(X(D), Y(adj(top, D))); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#ff3b3b'; g.beginPath(); g.arc(X(0), Y(eye), 3.5, 0, 7); g.fill();
}

let terrainSeq = 0, terrainBusy = false, horizonKey = '';
async function updateTerrain(withHorizon = true) {
  const seq = ++terrainSeq;
  terrainBusy = true;
  await new Promise((r) => setTimeout(r, 250));
  if (seq !== terrainSeq) return;
  try {
    const [er, eb] = await Promise.all([
      state.hRed.auto ? terrain.elevation(state.red) : null,
      state.black && state.hBlack.auto ? terrain.elevation(state.black) : null,
    ]);
    if (seq !== terrainSeq) return;
    if (er != null) state.hRed.ground = Math.round(er);
    if (eb != null) state.hBlack.ground = Math.round(eb);
    if (state.black) {
      const prof = await terrain.profile(state.red, state.black);
      if (seq !== terrainSeq) return;
      state.los = { prof, ...terrain.lineOfSight(prof, state.hRed.ground + state.hRed.offset, state.hBlack.ground, state.hBlack.offset) };
    } else state.los = null;
    refresh();
    const key = `${state.red.lat.toFixed(4)},${state.red.lon.toFixed(4)},${state.hRed.ground + state.hRed.offset}`;
    // Terrain skyline turned off: free elevation data (30 m, includes trees/buildings noise) is too coarse to trust.
    if (false && withHorizon !== false && key !== horizonKey) {
      state.horizon = null;
      const h = await terrain.horizon(state.red, state.hRed.ground + state.hRed.offset);
      if (seq !== terrainSeq) return;
      state.horizon = h; horizonKey = key;
    }
  } finally {
    if (seq === terrainSeq) { terrainBusy = false; refresh(); }
  }
}

function bindPanelInputs() {
  const num = (id, fn) => { const e = $(id); if (e) e.addEventListener('change', () => { const v = parseFloat(e.value); if (Number.isFinite(v)) { fn(v); persist(); refresh(); } }); };
  num('hRedG', (v) => { state.hRed.ground = v; state.hRed.auto = false; updateTerrain(); });
  num('hRedO', (v) => { state.hRed.offset = v; updateTerrain(); });
  num('hBlackG', (v) => { state.hBlack.ground = v; state.hBlack.auto = false; updateTerrain(false); });
  num('hBlackO', (v) => { state.hBlack.offset = v; updateTerrain(false); });
  num('shH', (v) => (state.shadowH = v));
  const scope = (sel) => document.querySelectorAll(`#panels ${sel}, #tgOther ${sel}, #subjBox ${sel}`);
  scope('[data-go-time]').forEach((b) => (b.onclick = () => setDate(new Date(+b.dataset.goTime))));
  scope('[data-go-pin]').forEach((b) => (b.onclick = () => {
    $('dlgSky').close();
    const [la, lo, t] = b.dataset.goPin.split(',').map(Number);
    state.date = new Date(t); setRed({ lat: la, lon: lo }, true); syncTimeInputs();
    map.flyTo({ center: [lo, la], zoom: 6 });
  }));
  const ac = $('aimCore'); if (ac) ac.onclick = () => { state.gear.aim = 'core'; persist(); refresh(); toast('Camera pointed at the Milky Way core'); };
  scope('[data-open-sky]').forEach((b) => (b.onclick = () => skyui.open()));
  const al = $('alignBtn'); if (al) al.onclick = () => { $('dlgCam').close(); openFind(); useBlackForFind(); };
  const cb = $('clearBlack'); if (cb) cb.onclick = () => { state.black = null; blackMk.remove(); refresh(); };
}

// ---------- Time bar ----------
function syncTimeInputs() {
  const dt = DateTime.fromJSDate(state.date, { zone: state.zone });
  $('dateIn').value = dt.toFormat('yyyy-MM-dd');
  $('timeIn').value = dt.toFormat('HH:mm');
  $('zone').textContent = `${state.zone} (UTC${dt.toFormat('ZZ')})`;
}

function setDate(d) {
  state.date = d;
  syncTimeInputs();
  refresh();
}

let dayCurve = null, dayCurveKey = '';
function buildCurve() {
  const ds = dayStart();
  const key = ds.getTime() + ',' + state.red.lat.toFixed(3) + ',' + state.red.lon.toFixed(3);
  if (key === dayCurveKey) return;
  const de = DateTime.fromJSDate(ds, { zone: state.zone }).plus({ days: 1 }).toJSDate();
  const obs = cache.obs;
  dayCurve = { ds, de, pts: astro.sample(ds, de, 10, (d) => ({ s: astro.bodyPos('Sun', d, obs).alt, m: astro.bodyPos('Moon', d, obs).alt, g: astro.gcPos(d, obs).alt })) };
  dayCurveKey = key;
}

function skyColor(alt) {
  if (alt >= 6) return '#3f86c4';
  if (alt >= -4) return '#c9772d';
  if (alt >= -6) return '#2b55a0';
  if (alt >= -12) return '#1d2f5a';
  if (alt >= -18) return '#141d38';
  return '#0a0e1a';
}

function drawChart() {
  const cv = $('chart');
  const dpr = window.devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight;
  if (!W) return;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  buildCurve();
  const { ds, de, pts } = dayCurve;
  const span = de - ds;
  const X = (t) => (t - ds) / span * W;
  const Y = (alt) => H / 2 - alt / 90 * (H / 2 - 6);
  // background bands
  for (let i = 0; i < pts.length - 1; i++) {
    g.fillStyle = skyColor(pts[i].s);
    g.fillRect(X(pts[i].t), 0, X(pts[i + 1].t) - X(pts[i].t) + 1, H);
  }
  // cloud cover strip along the top
  if (state.wx) {
    for (let i = 0; i < pts.length - 1; i++) {
      const w = night.wxAt(state.wx, pts[i].t);
      if (!w) continue;
      g.fillStyle = `rgba(220,225,235,${(w.cloud / 100) * 0.85})`;
      g.fillRect(X(pts[i].t), 0, X(pts[i + 1].t) - X(pts[i].t) + 1, 8);
    }
  }
  // horizon and 45°
  g.strokeStyle = '#ffffff55'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, Y(0)); g.lineTo(W, Y(0)); g.stroke();
  g.setLineDash([3, 4]); g.strokeStyle = '#ffffff25';
  g.beginPath(); g.moveTo(0, Y(45)); g.lineTo(W, Y(45)); g.stroke(); g.setLineDash([]);
  // hours
  g.fillStyle = '#ffffffaa'; g.font = '11px system-ui';
  for (let h = 0; h <= 24; h += 3) {
    const tt = DateTime.fromJSDate(ds, { zone: state.zone }).plus({ hours: h });
    const x = X(tt.toJSDate());
    g.fillRect(x, H - 5, 1, 5);
    if (h > 0 && h < 24) g.fillText(tt.toFormat('HH'), x + 2, H - 7);
  }
  const curve = (key, color, w) => {
    g.strokeStyle = color; g.lineWidth = w; g.beginPath();
    pts.forEach((p, i) => { const x = X(p.t), y = Y(p[key]); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke();
  };
  // Milky Way core height: drawn only while it is up and the sky is dark enough to matter.
  g.strokeStyle = '#c39bff'; g.lineWidth = 2.5; g.setLineDash([]);
  g.beginPath(); let pen = false;
  pts.forEach((p) => { if (p.g > 0 && p.s < -12) { const x = X(p.t), y = Y(p.g); pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true; } else pen = false; });
  g.stroke();
  curve('m', '#9fd3ff', 2);
  curve('s', '#ffb347', 2.5);
  g.fillStyle = '#ffffff70'; g.font = '10px system-ui'; g.fillText('horizon', 4, Y(0) - 3);
  // midnight marker
  const mid = DateTime.fromJSDate(ds, { zone: state.zone }).plus({ hours: 12 }).toJSDate();
  g.fillStyle = '#ffffff40'; g.fillRect(X(mid), 0, 1, H);
  // cursor
  const cx = X(state.date);
  g.fillStyle = '#fff'; g.fillRect(cx - 1, 0, 2, H);
  const dot = (alt, color) => { g.fillStyle = color; g.beginPath(); g.arc(cx, Y(alt), 5, 0, 7); g.fill(); g.strokeStyle = '#000'; g.lineWidth = 1; g.stroke(); };
  dot(cache.moon.alt, '#9fd3ff'); dot(cache.sun.alt, '#ffb347');
  if (cache.gc.alt > 0 && cache.sun.alt < -12) dot(cache.gc.alt, '#c39bff');
  // name the dots so the curves explain themselves
  g.font = '600 10.5px system-ui';
  // Labels next to the dots, pushed apart so they never overlap.
  const tags = [[cache.sun.alt, 'Sun', '#ffb347'], [cache.moon.alt, 'Moon', '#9fd3ff']];
  if (cache.gc.alt > 0 && cache.sun.alt < -12) tags.push([cache.gc.alt, 'Milky Way', '#c39bff']);
  const placed = tags.map(([alt, txt, color]) => ({ y: Math.max(26, Math.min(H - 14, Y(alt) + 4)), txt, color })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < placed.length; i++) if (placed[i].y - placed[i - 1].y < 12) placed[i].y = placed[i - 1].y + 12;
  const over = placed.length ? placed[placed.length - 1].y - (H - 14) : 0;
  if (over > 0) placed.forEach((p) => (p.y -= over));
  placed.forEach((p) => {
    const tw = g.measureText(p.txt).width, tx = cx > W - 80 ? cx - 10 - tw : cx + 10;
    g.fillStyle = '#000000a0'; g.fillRect(tx - 2, p.y - 10, tw + 4, 13);
    g.fillStyle = p.color; g.fillText(p.txt, tx, p.y);
  });
  g.fillStyle = '#fff'; g.font = '600 12px system-ui';
  g.fillText(fmtT(state.date), cx > W - 60 ? cx - 42 : cx + 6, 14);
  const zl = 'UTC' + DateTime.fromJSDate(state.date, { zone: state.zone }).toFormat('ZZ');
  g.font = '11px system-ui'; g.fillStyle = '#ffffffb0';
  const zw = g.measureText(zl).width;
  if (Math.abs(cx - (W - zw - 6)) > zw + 50) g.fillText(zl, W - zw - 6, 13);
  const nightLbl = `Night of ${DateTime.fromJSDate(ds, { zone: state.zone }).toFormat('ccc d')} → ${DateTime.fromJSDate(de, { zone: state.zone }).toFormat('ccc d LLL')}`;
  g.fillStyle = '#ffffffd0'; g.font = '600 11px system-ui';
  if (Math.abs(cx - X(mid)) > 140) { const nw = g.measureText(nightLbl).width; g.fillText(nightLbl, X(mid) - nw / 2, 13); }
}

function initChart() {
  const cv = $('chart');
  let dragging = false;
  const setFromX = (clientX) => {
    const r = cv.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    const t = dayCurve.ds.getTime() + f * (dayCurve.de - dayCurve.ds);
    state.date = new Date(Math.round(t / 60000) * 60000);
    syncTimeInputs();
    refresh(true);
  };
  cv.addEventListener('pointerdown', (e) => { dragging = true; cv.setPointerCapture(e.pointerId); setFromX(e.clientX); });
  cv.addEventListener('pointermove', (e) => { if (dragging) setFromX(e.clientX); });
  cv.addEventListener('pointerup', () => { dragging = false; refresh(); persist(); });
  new ResizeObserver(() => drawChart()).observe(cv);
}

function renderEvents() {
  const c = cache, t = c.sunT;
  const ev = [
    ['Sunrise', c.sunRS.rise, 'var(--sunrise)'], ['Golden AM', t.blueAmEnd, 'var(--sun)'],
    ['Golden PM', t.goldenPmStart, 'var(--sun)'], ['Sunset', c.sunRS.set, 'var(--sunset)'],
    ['Blue PM', t.bluePmStart, 'var(--moonset)'], ['Astro dark', t.astroDusk, '#5a6a9a'],
    ['Moonrise', c.moonRS.rise, 'var(--moonrise)'], ['Moonset', c.moonRS.set, 'var(--moonset)'],
  ].concat(c.gcWins.length ? [['Core visible', c.gcWins[0].start, 'var(--mw)']] : [])
    .filter((e) => e[1]).sort((a, b) => a[1] - b[1]);
  $('events').innerHTML = ev.map((e, i) =>
    `<button data-i="${i}"><i class="pin" style="background:${e[2]}"></i>${e[0]} <b>${fmtT(e[1])}</b></button>`).join('');
  $('events').querySelectorAll('button').forEach((b) => (b.onclick = () => setDate(ev[+b.dataset.i][1])));
}

// ---------- Refresh ----------
let raf = 0;
function refresh(fast) {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    compute();
    drawLines();
    drawChart();
    cam.update();
    drawPeek();
    if (!fast) { renderPanels(); renderEvents(); persist(); }
    else renderPanelsThrottled();
  });
}
let panelT = 0;
function renderPanelsThrottled() {
  const now = performance.now();
  if (now - panelT > 120) { panelT = now; renderPanels(); }
}

function persist() {
  store.set('state', { red: state.red, black: state.black, base: state.base, labels: state.labels, layers: state.layers,
    hRed: state.hRed, hBlack: state.hBlack, shadowH: state.shadowH, gear: state.gear, view3d: state.view3d, target: state.target });
  history.replaceState(null, '', shareUrl());
}

// ---------- Search ----------
function initSearch() {
  const q = $('q'), list = $('results');
  let ctl;
  $('searchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const s = q.value.trim(); if (!s) return;
    const p = geo.parseCoords(s);
    if (p) { list.hidden = true; setRed(p, true); return; }
    ctl?.abort(); ctl = new AbortController();
    list.hidden = false; list.innerHTML = '<li>Searching…</li>';
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(s)}`,
        { signal: ctl.signal, headers: { 'Accept-Language': navigator.language || 'en' } });
      const js = await r.json();
      if (!js.length) { list.innerHTML = '<li>No places found.</li>'; return; }
      list.innerHTML = js.map((x, i) => `<li tabindex="0" data-i="${i}">${esc(x.display_name)}</li>`).join('');
      list.querySelectorAll('li').forEach((li) => {
        const go = () => { const x = js[+li.dataset.i]; list.hidden = true; q.value = x.name || x.display_name; setRed({ lat: +x.lat, lon: +x.lon }, true); };
        li.onclick = go; li.onkeydown = (ev) => { if (ev.key === 'Enter') go(); };
      });
    } catch (err) {
      if (err.name !== 'AbortError') list.innerHTML = '<li>Search is unavailable right now. You can paste coordinates instead.</li>';
    }
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('.search')) list.hidden = true; });
}

// ---------- Find ----------
let cancelFind = null, findRes = [];
function openFind() {
  const dt = DateTime.fromJSDate(state.date, { zone: state.zone });
  if (!$('fFrom').value) $('fFrom').value = dt.toFormat('yyyy-MM-dd');
  $('dlgFind').showModal();
}
function useBlackForFind() {
  if (!state.black) { toast('Place the Black Pin (subject) first.'); return; }
  const d = geo.distance(state.red, state.black);
  $('fAz').value = geo.bearing(state.red, state.black).toFixed(1);
  const ang = geo.elevationAngle(state.hRed.ground + state.hRed.offset, state.hBlack.ground + state.hBlack.offset, d);
  $('fAlt').value = Math.max(ang, 0).toFixed(2);
}
function initFind() {
  $('btnFind').onclick = openFind;
  $('fUseBlack').onclick = useBlackForFind;
  $('fUseNow').onclick = () => {
    const p = $('fBody').value === 'Sun' ? cache.sun : cache.moon;
    $('fAz').value = p.az.toFixed(1); $('fAlt').value = p.alt.toFixed(2);
  };
  $('fGo').onclick = () => {
    const az = parseFloat($('fAz').value);
    if (!Number.isFinite(az)) { toast('Enter an azimuth.'); return; }
    const altV = $('fAlt').value.trim();
    const from = DateTime.fromISO($('fFrom').value, { zone: state.zone }).toJSDate();
    const months = Math.min(60, Math.max(1, parseInt($('fMonths').value) || 12));
    const to = DateTime.fromJSDate(from).plus({ months }).toJSDate();
    const body = $('fBody').value, lightF = $('fLight').value;
    cancelFind?.();
    $('fProg').hidden = false; $('fProg').value = 0; $('fOut').innerHTML = '';
    cancelFind = astro.find({
      body, obs: cache.obs, from, to, az,
      azTol: Math.max(0.1, parseFloat($('fAzTol').value) || 2),
      alt: altV === '' ? null : parseFloat(altV),
      altTol: Math.max(0.05, parseFloat($('fAltTol').value) || 1),
      onProgress: (f) => ($('fProg').value = f),
      onDone: (res) => {
        $('fProg').hidden = true;
        findRes = res.filter((r) => lightF === 'any' || (lightF === 'night' ? r.sun < -4 : r.sun >= -4));
        if (!findRes.length) { $('fOut').innerHTML = '<p class="hint">No matches. Widen the tolerance or search more months.</p>'; return; }
        $('fOut').innerHTML = `<table><thead><tr><th>Date and time</th><th>Az</th><th>Alt</th><th>Light</th>${body === 'Moon' ? '<th>Lit</th>' : ''}</tr></thead><tbody>${
          findRes.map((r, i) => `<tr data-i="${i}"><td>${fmtDT(r.t)}</td><td>${r.az.toFixed(1)}°</td><td>${r.alt.toFixed(1)}°</td><td>${astro.lightLabel(r.sun)}</td>${r.illum != null ? `<td>${(r.illum * 100).toFixed(0)}%</td>` : ''}</tr>`).join('')
        }</tbody></table><p class="hint">${findRes.length} matches. Tap one to load it.</p>`;
        $('fOut').querySelectorAll('tr[data-i]').forEach((tr) => (tr.onclick = () => { setDate(findRes[+tr.dataset.i].t); $('dlgFind').close(); }));
      },
    });
  };
  $('dlgFind').addEventListener('close', () => { cancelFind?.(); $('fProg').hidden = true; });
}

// ---------- Exports ----------
function download(name, mime, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function initExports() {
  const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  $('expIcs').onclick = () => {
    const c = cache, s = state.date, e = new Date(s.getTime() + 3600e3);
    const desc = [`Sun ${c.sun.alt.toFixed(1)}° az ${c.sun.az.toFixed(1)}°`, `Moon ${c.moon.alt.toFixed(1)}° az ${c.moon.az.toFixed(1)}° (${Math.round(c.moonI.illum * 100)}% lit)`,
      `Sunrise ${fmtT(c.sunRS.rise)}, sunset ${fmtT(c.sunRS.set)}`, shareUrl()].join('\\n');
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Starpin//EN', 'BEGIN:VEVENT',
      `UID:${Date.now()}@starpin`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(s)}`, `DTEND:${stamp(e)}`,
      `SUMMARY:${($('planName').value || 'Photo plan').replace(/[,;]/g, ' ')}`, `GEO:${state.red.lat.toFixed(6)};${state.red.lon.toFixed(6)}`,
      `LOCATION:${state.red.lat.toFixed(6)}\\, ${state.red.lon.toFixed(6)}`, `DESCRIPTION:${desc}`,
      'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Photo plan in 1 hour', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    download('starpin-plan.ics', 'text/calendar', ics);
  };
  $('expKml').onclick = () => {
    const c = cache, r = state.red, L = 3000;
    const ln = (name, az, color) => az == null ? '' : `<Placemark><name>${name}</name><Style><LineStyle><color>${color}</color><width>3</width></LineStyle></Style><LineString><coordinates>${geo.line(r, az, L, 8).map((p) => p.join(',')).join(' ')}</coordinates></LineString></Placemark>`;
    const pin = (name, p) => `<Placemark><name>${name}</name><Point><coordinates>${p.lon},${p.lat}</coordinates></Point></Placemark>`;
    const kml = `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Photo plan ${fmtDT(state.date)}</name>
${pin('Camera', r)}${state.black ? pin('Subject', state.black) : ''}
${ln('Sunrise', c.sunRS.riseAz, 'ff3fd2ff')}${ln('Sunset', c.sunRS.setAz, 'ff1a6aff')}${ln('Moonrise', c.moonRS.riseAz, 'ffffe0b9')}${ln('Moonset', c.moonRS.setAz, 'ffd86f3d')}
${c.sun.alt > 0 ? ln('Sun now', c.sun.az, 'ff2f9bff') : ''}${c.moon.alt > 0 ? ln('Moon now', c.moon.az, 'ffffc07c') : ''}
</Document></kml>`;
    download('starpin-plan.kml', 'application/vnd.google-earth.kml+xml', kml);
  };
}

// ---------- Plans ----------
function renderPlans() {
  const plans = store.get('plans', []);
  $('planList').innerHTML = plans.length ? plans.map((p, i) => `<li><div class="grow" data-i="${i}" tabindex="0">${esc(p.name)}
    <small>${esc(DateTime.fromMillis(p.t, { zone: p.zone || 'UTC' }).toFormat('d LLL yyyy, HH:mm'))} · ${p.red.lat.toFixed(4)}, ${p.red.lon.toFixed(4)}</small></div>
    <button data-del="${i}" aria-label="Delete plan">Delete</button></li>`).join('') : '<li class="hint">No saved plans yet.</li>';
  $('planList').querySelectorAll('[data-i]').forEach((el) => (el.onclick = () => {
    const p = store.get('plans', [])[+el.dataset.i];
    state.black = p.black || null;
    if (state.black) blackMk.setLngLat([state.black.lon, state.black.lat]).addTo(map); else blackMk.remove();
    if (p.hRed) state.hRed = p.hRed; if (p.hBlack) state.hBlack = p.hBlack;
    state.date = new Date(p.t);
    setRed(p.red, true);
    syncTimeInputs();
    $('dlgPlans').close();
  }));
  $('planList').querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => {
    const plans = store.get('plans', []); plans.splice(+b.dataset.del, 1); store.set('plans', plans); renderPlans();
  }));
}
function initPlans() {
  $('btnPlans').onclick = () => { renderPlans(); $('dlgPlans').showModal(); };
  $('planSave').onclick = () => {
    const name = $('planName').value.trim() || fmtDT(state.date);
    const plans = store.get('plans', []);
    plans.unshift({ name, t: state.date.getTime(), zone: state.zone, red: state.red, black: state.black, hRed: state.hRed, hBlack: state.hBlack });
    store.set('plans', plans); $('planName').value = ''; renderPlans(); toast('Plan saved');
  };
}

// ---------- Floating chrome: layout, phone dock, viewfinder placement ----------
const mqPhone = matchMedia('(max-width: 820px)');
let peekInfo = null;

function setSheet(open) {
  $('panels').classList.toggle('open', open);
  $('sheetToggle').setAttribute('aria-expanded', open);
  $('peekSum').setAttribute('aria-expanded', open);
  if (open) setTimeout(() => { drawMwStrip(); drawLightStrip(); drawProfile(); }, 30);
}

// Pixel sizes of the chrome, shared with CSS and used as map padding so the pins
// stay centred in the part of the map you can see.
function layoutChrome() {
  const root = document.documentElement.style;
  const tb = document.querySelector('.timebar'), top = document.querySelector('.top');
  root.setProperty('--tb-h', tb.offsetHeight + 'px');
  if (mqPhone.matches) root.setProperty('--peek-h', $('peek').offsetHeight + 'px');
  const H = window.innerHeight, gap = mqPhone.matches ? 10 : 12;
  const uiTop = top.getBoundingClientRect().bottom + gap;
  let bottom, left = 0;
  if (mqPhone.matches) {
    const tbTop = tb.getBoundingClientRect().top;
    bottom = H - tbTop + $('peek').offsetHeight + gap;
  } else {
    bottom = H - tb.getBoundingClientRect().top + gap;
    left = $('panels').getBoundingClientRect().right;
  }
  // setPadding stops any running map animation or gesture (tilting, rotating), so only
  // touch it when the chrome really changed size.
  const pad = { top: Math.round(uiTop), bottom: Math.round(bottom), left: Math.round(left), right: 0 };
  const cur = map && map.getPadding();
  if (map && (!cur || ['top', 'bottom', 'left'].some((k) => Math.abs((cur[k] || 0) - pad[k]) > 2))) map.setPadding(pad);
}

function placeViewfinder() {
  const vf = $('vf');
  if (mqPhone.matches) {
    if (!vf.classList.contains('popped') && vf.parentElement !== $('peekVf')) { $('peekVf').prepend(vf); vf.classList.add('docked'); vf.classList.remove('big'); }
  } else if (vf.parentElement !== document.querySelector('.mapwrap')) {
    document.querySelector('.mapwrap').appendChild(vf); vf.classList.remove('docked', 'popped');
  }
  cam.drawViewfinder();
}

function initDock() {
  let y0 = null, swiped = false;
  const down = (e) => { y0 = e.clientY; swiped = false; };
  const up = (e) => {
    if (y0 == null) return;
    const dy = e.clientY - y0; y0 = null;
    if (Math.abs(dy) > 24) { swiped = true; setSheet(dy < 0); }
  };
  const tap = () => { if (swiped) { swiped = false; return; } setSheet(!$('panels').classList.contains('open')); };
  ['sheetToggle', 'peekSum'].forEach((id) => {
    $(id).addEventListener('pointerdown', down);
    $(id).addEventListener('pointerup', up);
    $(id).onclick = tap;
  });
  $('peekDomeBtn').onclick = () => {
    setSheet(true);
    const mw = $('panels').querySelector('details[data-card="mw"]');
    if (mw && !mw.open) mw.open = true;
    $('panels').querySelector('.cards').scrollTop = 0;
  };
  $('vfOff').onclick = () => ($('vf').classList.contains('popped') ? $('vf').click() : cam.openCam());
  const ro = new ResizeObserver(() => layoutChrome());
  ro.observe(document.querySelector('.timebar')); ro.observe($('peek')); ro.observe(document.querySelector('.top'));
  window.addEventListener('resize', layoutChrome);
  mqPhone.addEventListener('change', () => { setSheet(false); placeViewfinder(); layoutChrome(); drawPeek(); });
  placeViewfinder();
  layoutChrome();
  drawPeek();
}

// ---------- Init ----------
function init() {
  const saved = store.get('state', null);
  if (saved) { const L = { ...state.layers, ...(saved.layers || {}) }; Object.assign(state, saved); state.layers = L; }
  readHash();
  state.zone = tzlookup(state.red.lat, state.red.lon);

  initMap();
  syncTimeInputs();
  compute();
  cam.init({ state, get cache() { return cache; }, map, store, persist, toast, lineLength });
  const shared = { state, get cache() { return cache; }, persist, refresh, toast, setDate, fmtT, dayStart };
  ar.init(shared);
  calendar.init(shared);
  view3d.init({ ...shared, get cache() { return cache; }, optics: cam.optics, aim: cam.aim,
    placeRed: (p) => { setRed(p, false); map.panTo([p.lon, p.lat]); },
    placeBlack: (p) => { state.hBlack.auto = false; setBlack(p); } });
  initExports();
  skyui.init({ state, get cache() { return cache; }, persist, refresh, toast, setDate, fmtT, optics: cam.optics });
  initChart();
  initSearch();
  initFind();
  initPlans();
  account.init({ toast, onChange: (keys) => { if (keys.includes('plans') && $('dlgPlans').open) renderPlans(); } });

  initDock();
  document.querySelectorAll('.tgtabs button').forEach((b) => (b.onclick = () => setTargetTab(b.dataset.tab)));
  new MutationObserver(() => { if ($('dlgSky').open) renderTargets(); }).observe($('dlgSky'), { attributes: true, attributeFilter: ['open'] });
  new MutationObserver(() => renderSubject()).observe($('dlgCam'), { attributes: true, attributeFilter: ['open'] });
  // Start screen: at least ~1.3 s from page start, gone once the map has drawn (or after 4 s).
  const hideSplash = () => {
    const el = $('splash'); if (!el || el.classList.contains('out')) return;
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 550); }, Math.max(0, 1300 - performance.now()));
  };
  map.once('load', hideSplash);
  setTimeout(hideSplash, 4000);
  const setKey = (open) => { $('legend').hidden = !open; $('btnKey').setAttribute('aria-expanded', open); $('btnKey').classList.toggle('on', open); };
  $('btnKey').onclick = (e) => { e.stopPropagation(); setKey($('legend').hidden); };
  $('legendClose').onclick = () => setKey(false);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setKey(false); });
  map.on('mousedown', () => setKey(false));
  map.on('touchstart', () => setKey(false));
  $('tapRed').onclick = () => setTap('red');
  $('tapBlack').onclick = () => setTap('black');
  function setTap(t) {
    state.tap = t;
    $('tapRed').classList.toggle('on', t === 'red'); $('tapRed').setAttribute('aria-pressed', t === 'red');
    $('tapBlack').classList.toggle('on', t === 'black'); $('tapBlack').setAttribute('aria-pressed', t === 'black');
  }

  $('dateIn').onchange = $('timeIn').onchange = () => {
    const dt = DateTime.fromISO(`${$('dateIn').value}T${$('timeIn').value || '12:00'}`, { zone: state.zone });
    if (dt.isValid) setDate(dt.toJSDate());
  };
  $('dayPrev').onclick = () => setDate(DateTime.fromJSDate(state.date, { zone: state.zone }).minus({ days: 1 }).toJSDate());
  $('dayNext').onclick = () => setDate(DateTime.fromJSDate(state.date, { zone: state.zone }).plus({ days: 1 }).toJSDate());
  $('btnNow').onclick = () => setDate(new Date());

  $('btnGps').onclick = () => {
    if (!navigator.geolocation) { toast('Location is not available in this browser.'); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => { setRed({ lat: p.coords.latitude, lon: p.coords.longitude }, true); if (p.coords.altitude != null) { state.hRed.ground = Math.round(p.coords.altitude); } },
      () => toast('Could not get your location.'), { enableHighAccuracy: true, timeout: 10000 });
  };
  // How it works
  $('btnHelp').onclick = () => { $('dlgGuide').showModal(); $('guideVideo').play().catch(() => {}); };
  $('guideClose').onclick = () => $('dlgGuide').close();
  $('dlgGuide').addEventListener('close', () => $('guideVideo').pause());

  // Coffee and credits
  const YOUTUBE_URL = '';   // Project Quasar channel link goes here
  if (YOUTUBE_URL) $('aboutYt').href = YOUTUBE_URL; else $('aboutYt').removeAttribute('href');
  $('btnCoffee').onclick = () => $('dlgCoffee').showModal();
  $('coffeeClose').onclick = () => $('dlgCoffee').close();
  $('bkCopy').onclick = async () => {
    try { await navigator.clipboard.writeText('01877585773'); toast('bKash number copied'); }
    catch { prompt('bKash number', '01877585773'); }
  };

  $('btnShare').onclick = async () => {
    const url = shareUrl();
    try { await navigator.clipboard.writeText(url); toast('Link copied'); }
    catch { prompt('Copy this link', url); }
  };

  // Layers dialog
  $('btnLayers').onclick = () => $('dlgLayers').showModal();
  document.querySelectorAll('input[name=base]').forEach((r) => { r.checked = r.value === state.base; r.onchange = () => setBase(r.value); });
  $('lyLabels').checked = state.labels;
  $('lyLabels').onchange = () => { state.labels = $('lyLabels').checked; syncLabels(); persist(); };
  $('mapType').onclick = () => setBase(state.base === 'sat' ? 'osm' : 'sat');
  syncLabels();
  $('btn3d').onclick = () => set3d(!state.view3d);
  $('btnLight').onclick = () => { state.layers.lights = !state.layers.lights; syncLights(); persist(); };
  map.on('load', syncLights);
  $('btnLayers').addEventListener('click', () => { $('lpLink').innerHTML = `Modelled sky brightness (SQM/Bortle) for this spot: <a href="https://lightpollutionmap.app/?lat=${state.red.lat.toFixed(4)}&lng=${state.red.lon.toFixed(4)}&zoom=9" target="_blank" rel="noopener">open lightpollutionmap.app</a>`; });
  map.on('load', () => { if (state.view3d) set3d(true); });
  [['lySun', 'sun'], ['lyMoon', 'moon'], ['lyMw', 'mw'], ['lyBlack', 'black'], ['lyPaths', 'paths'], ['lyShadow', 'shadow'], ['lyMeteors', 'meteors'], ['lyLights', 'lights']].forEach(([id, k]) => {
    $(id).checked = state.layers[k];
    $(id).onchange = () => { state.layers[k] = $(id).checked; if (k === 'lights') syncLights(); drawLines(); persist(); };
  });

  if (state.hRed.auto === undefined) state.hRed.auto = true;
  if (state.hBlack.auto === undefined) state.hBlack.auto = true;
  updateTerrain();
  updateWeather();
  window.addEventListener('hashchange', () => {
    if (!readHash()) return;
    if (state.black) blackMk.setLngLat([state.black.lon, state.black.lat]);
    setRed(state.red, true); syncTimeInputs(); updateTerrain();
  });
  refresh();
}

init();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
