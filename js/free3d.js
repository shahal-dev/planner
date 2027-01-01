// Free 3D scene, no account needed: real terrain from the AWS Terrain Tiles and
// OpenStreetMap buildings (via OpenFreeMap) around the camera and towards the subject.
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
// OpenStreetMap buildings from OpenFreeMap's vector tiles (heights already worked out),
// around the camera, along the line to the subject and around the subject.
let buildings = [];          // [{ring:[{lat,lon}], c, h, min, ground}]
let loadedFor = null;        // pins the current set was fetched for
let prim = null;

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const centroid = (ring) => ({ lat: ring.reduce((s, p) => s + p.lat, 0) / ring.length, lon: ring.reduce((s, p) => s + p.lon, 0) / ring.length });

function areaTest(red, black) {
  const tests = [(p) => geo.distance(red, p) < 500];
  const pts = [red];
  if (black) {
    const d = geo.distance(red, black), az = geo.bearing(red, black);
    if (d < 8000) {
      tests.push((p) => {
        const dd = geo.distance(red, p), a = (geo.bearing(red, p) - az) * D2R;
        const along = dd * Math.cos(a), across = Math.abs(dd * Math.sin(a));
        return along > 0 && along < d + 150 && across < 120;
      });
      for (let t = 300; t < d; t += 300) pts.push(geo.destination(red, az, t));
    }
    tests.push((p) => geo.distance(black, p) < 200);
    pts.push(black);
  }
  return { inside: (p) => tests.some((f) => f(p)), pts };
}

let tileUrl = null, vt = null;
const TZ = 14;
function tileOf(p) {
  const n = 2 ** TZ, r = p.lat * D2R;
  return [Math.floor((p.lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)];
}

async function fetchBuildings(red, black) {
  if (!vt) vt = await import('../vendor/vectortile.js');
  if (!tileUrl) tileUrl = (await (await fetch('https://tiles.openfreemap.org/planet')).json()).tiles[0];
  const area = areaTest(red, black);
  const keys = new Set();
  for (const p of area.pts) for (const az of [0, 45, 90, 135, 180, 225, 270, 315]) for (const d of [0, 250, 500]) keys.add(tileOf(geo.destination(p, az, d)).join('/'));
  const list = [];
  let ok = 0;
  await Promise.all([...keys].map(async (k) => {
    const [x, y] = k.split('/').map(Number);
    const r = await fetch(tileUrl.replace('{z}', TZ).replace('{x}', x).replace('{y}', y)).catch(() => null);
    if (!r || !r.ok) return;
    ok++;
    const tile = new vt.VectorTile(new vt.Pbf(new Uint8Array(await r.arrayBuffer())));
    const layer = tile.layers.building;
    if (!layer) return;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i), pr = f.properties;
      if (pr.hide_3d) continue;
      const gj = f.toGeoJSON(x, y, TZ).geometry;
      const polys = gj.type === 'Polygon' ? [gj.coordinates] : gj.type === 'MultiPolygon' ? gj.coordinates : [];
      for (const poly of polys) {
        const ring = poly[0].map(([lon, lat]) => ({ lat, lon }));
        if (ring.length < 4) continue;
        const c = centroid(ring);
        if (area.inside(c)) list.push({ ring, c, h: num(pr.render_height) ?? 9, min: num(pr.render_min_height) ?? 0 });
      }
    }
  }));
  if (!ok) throw new Error('no building tiles');
  return list;
}

export function needsReload(red, black) {
  if (!loadedFor) return true;
  const moved = (a, b) => (!a !== !b) || (a && b && geo.distance(a, b) > 150);
  return moved(loadedFor.red, red) || moved(loadedFor.black, black);
}

// Fetch and draw the buildings as one batched primitive. Returns how many were drawn.
export async function loadBuildings(viewer, red, black) {
  const C = window.Cesium;
  loadedFor = { red: { ...red }, black: black ? { ...black } : null };
  let list = await fetchBuildings(red, black);
  list.sort((a, b) => geo.distance(red, a.c) - geo.distance(red, b.c));   // nearest first in dense cities
  list = list.slice(0, 6000);
  await Promise.all(list.map(async (b) => { b.ground = (await terrain.elevation(b.c, 14).catch(() => null)) ?? 0; }));
  clearBuildings(viewer);
  const color = C.ColorGeometryInstanceAttribute.fromColor(C.Color.fromCssColorString('#d8d2c6'));
  const instances = [];
  for (const b of list) {
    try {
      instances.push(new C.GeometryInstance({
        geometry: new C.PolygonGeometry({
          polygonHierarchy: new C.PolygonHierarchy(C.Cartesian3.fromDegreesArray(b.ring.flatMap((p) => [p.lon, p.lat]))),
          height: b.ground + b.min, extrudedHeight: b.ground + Math.max(b.h, b.min + 1),
          vertexFormat: C.PerInstanceColorAppearance.VERTEX_FORMAT,
        }),
        attributes: { color },
      }));
    } catch { /* skip a broken outline */ }
  }
  if (instances.length) prim = viewer.scene.primitives.add(new C.Primitive({ geometryInstances: instances, appearance: new C.PerInstanceColorAppearance({ translucent: false }) }));
  buildings = list;
  return list.length;
}

export function clearBuildings(viewer) {
  if (prim) { viewer.scene.primitives.remove(prim); prim = null; }
}
export function forget() { buildings = []; loadedFor = null; prim = null; }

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
