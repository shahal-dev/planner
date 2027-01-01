// Free 3D scene, no account needed: real terrain from the AWS Terrain Tiles and
// OpenStreetMap buildings fetched around the camera and along the line to the subject.
// Also answers "is the Moon / core / subject hidden behind a building or a hill?".
import * as terrain from './terrain.js';
import * as geo from './geo.js';

const D2R = Math.PI / 180;
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

// ---------- terrain ----------
export function terrainProvider(C) {
  const tiling = new C.GeographicTilingScheme();
  return new C.CustomHeightmapTerrainProvider({
    width: 33, height: 33, tilingScheme: tiling,
    callback: async (x, y, level) => {
      if (level < 3) return new Float32Array(33 * 33);   // whole-globe tiles: flat is fine
      const r = tiling.tileXYToRectangle(x, y, level);
      const z = Math.max(3, Math.min(14, level + 1));
      return terrain.grid(r.west / D2R, r.south / D2R, r.east / D2R, r.north / D2R, 33, 33, z);
    },
  });
}

// ---------- buildings ----------
let buildings = [];          // [{ring:[{lat,lon}], h, min, ground, id}]
let loadedFor = null;        // pins the current set was fetched for
let entities = [];

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
function heightOf(t) {
  const h = num(t.height) ?? (num(t['building:levels']) != null ? num(t['building:levels']) * 3.2 + 1.5 : null);
  if (h != null) return h;
  if (t.man_made === 'tower' || t.building === 'tower') return 30;
  if (['church', 'cathedral'].includes(t.building)) return 18;
  if (['house', 'detached', 'garage', 'shed', 'hut', 'bungalow'].includes(t.building)) return 6;
  return 9;
}
const minOf = (t) => num(t.min_height) ?? (num(t['building:min_level']) != null ? num(t['building:min_level']) * 3.2 : 0);

// Point in polygon (ray casting) on lat/lon.
function inside(p, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lon < (b.lon - a.lon) * (p.lat - a.lat) / (b.lat - a.lat) + a.lon) c = !c;
  }
  return c;
}
const centroid = (ring) => ({ lat: ring.reduce((s, p) => s + p.lat, 0) / ring.length, lon: ring.reduce((s, p) => s + p.lon, 0) / ring.length });

// The area to ask OpenStreetMap about: a box round the camera, plus a strip to the subject.
function areas(red, black) {
  const box = (c, r) => {
    const n = geo.destination(c, 0, r), s = geo.destination(c, 180, r), e = geo.destination(c, 90, r), w = geo.destination(c, 270, r);
    return `${s.lat.toFixed(6)},${w.lon.toFixed(6)},${n.lat.toFixed(6)},${e.lon.toFixed(6)}`;
  };
  const out = [{ bbox: box(red, 600) }];
  if (black) {
    const d = geo.distance(red, black);
    if (d > 400 && d < 8000) {
      const az = geo.bearing(red, black), half = 120;
      const pts = [
        geo.destination(geo.destination(red, az, 0), az - 90, half), geo.destination(geo.destination(red, az, d + 150), az - 90, half),
        geo.destination(geo.destination(red, az, d + 150), az + 90, half), geo.destination(geo.destination(red, az, 0), az + 90, half),
      ];
      out.push({ poly: pts.map((p) => `${p.lat.toFixed(6)} ${p.lon.toFixed(6)}`).join(' ') });
    }
    if (d >= 400) out.push({ bbox: box(black, 200) });
  }
  return out;
}

async function query(red, black) {
  const sel = (f) => ['way["building"]', 'way["building:part"]', 'relation["building"]', 'way["man_made"="tower"]']
    .map((k) => `${k}(${f.bbox ?? `poly:"${f.poly}"`});`).join('');
  const q = `[out:json][timeout:40];(${areas(red, black).map(sel).join('')});out tags geom;`;
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }) });
      if (r.ok) return (await r.json()).elements || [];
    } catch { /* try the next server */ }
  }
  throw new Error('OpenStreetMap is busy');
}

function toBuildings(els) {
  const list = [];
  const seen = new Set();
  for (const e of els) {
    if (seen.has(e.type + e.id)) continue; seen.add(e.type + e.id);
    const t = e.tags || {};
    const rings = e.type === 'way' ? [e.geometry]
      : (e.members || []).filter((m) => m.role === 'outer' && m.geometry && m.geometry.length > 3).map((m) => m.geometry);
    for (const g of rings) {
      if (!g || g.length < 4) continue;
      const ring = g.map((p) => ({ lat: p.lat, lon: p.lon }));
      list.push({ ring, h: heightOf(t), min: minOf(t), part: !!t['building:part'], c: centroid(ring) });
    }
  }
  // A building drawn in detail as parts: keep the parts, drop its outline.
  const parts = list.filter((b) => b.part);
  return list.filter((b) => b.part || !parts.some((p) => inside(p.c, b.ring)));
}

export function needsReload(red, black) {
  if (!loadedFor) return true;
  const moved = (a, b) => (!a !== !b) || (a && b && geo.distance(a, b) > 150);
  return moved(loadedFor.red, red) || moved(loadedFor.black, black);
}

// Fetch and draw the buildings. Returns how many were drawn.
export async function loadBuildings(viewer, red, black) {
  const C = window.Cesium;
  loadedFor = { red: { ...red }, black: black ? { ...black } : null };
  const els = await query(red, black);
  const list = toBuildings(els).slice(0, 4000);
  await Promise.all(list.map(async (b) => { b.ground = (await terrain.elevation(b.c, 14).catch(() => null)) ?? 0; }));
  clearBuildings(viewer);
  const wall = C.Color.fromCssColorString('#d8d2c6').withAlpha(0.96);
  for (const b of list) {
    const pos = b.ring.flatMap((p) => [p.lon, p.lat]);
    entities.push(viewer.entities.add({
      polygon: {
        hierarchy: C.Cartesian3.fromDegreesArray(pos),
        height: b.ground + b.min, extrudedHeight: b.ground + Math.max(b.h, b.min + 1),
        material: wall, outline: false,
      },
    }));
  }
  buildings = list;
  return list.length;
}

export function clearBuildings(viewer) {
  for (const e of entities) viewer.entities.remove(e);
  entities = [];
}
export function forget() { buildings = []; loadedFor = null; entities = []; }

// ---------- what blocks the view ----------
let sky = null;   // terrain horizon around the camera
export async function prepareHorizon(red, eyeAsl) {
  sky = null;
  sky = await terrain.horizon(red, eyeAsl, 30000).catch(() => null);
}

// Local east/north metres from the camera.
function enu(o, p) {
  return [(p.lon - o.lon) * 111320 * Math.cos(o.lat * D2R), (p.lat - o.lat) * 110574];
}

// What hides direction (az, alt) from an eye at `red`, `eyeAsl` metres above sea level?
// maxDist: stop looking past this distance (for a subject, its own distance).
export function blocker(red, eyeAsl, az, alt, maxDist = Infinity) {
  const dx = Math.sin(az * D2R), dy = Math.cos(az * D2R);
  let worst = null;
  for (const b of buildings) {
    const pts = b.ring.map((p) => enu(red, p));
    let near = Infinity;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      // ray (0,0)+t(dx,dy) against segment pj→pi
      const [x1, y1] = pts[j], [x2, y2] = pts[i];
      const ex = x2 - x1, ey = y2 - y1, den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = (x1 * ey - y1 * ex) / den, u = (x1 * dy - y1 * dx) / den;
      if (t > 1 && u >= 0 && u <= 1 && t < near) near = t;
    }
    if (!Number.isFinite(near) || near > maxDist - 5) continue;
    const top = geo.elevationAngle(eyeAsl, b.ground + b.h, near);
    if (top > alt && (!worst || top > worst.angle)) worst = { kind: 'building', angle: top, dist: near };
  }
  if (!worst && sky && maxDist === Infinity) {
    const hz = terrain.horizonAt(sky, az);
    if (hz > alt) worst = { kind: 'hill', angle: hz };
  }
  return worst;
}

export function count() { return buildings.length; }
