// Terrain elevation from AWS Terrain Tiles (Terrarium encoding, public dataset, CORS enabled).
// elevation (m) = R*256 + G + B/256 - 32768
import * as geo from './geo.js';

const URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const cache = new Map(); // key -> Promise<Float32Array|null>
let decoder = null;
const png = () => decoder || (decoder = import('../vendor/fastpng.js').then((m) => m.decode));

function tileXY(lat, lon, z) {
  const n = 2 ** z;
  const x = (lon + 180) / 360 * n;
  const r = lat * Math.PI / 180;
  const y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
  return [x, y];
}

function loadTile(z, x, y) {
  const n = 2 ** z;
  x = ((x % n) + n) % n;
  const key = `${z}/${x}/${y}`;
  if (cache.has(key)) return cache.get(key);
  // Decode the PNG in JavaScript, not through a canvas: browsers may alter canvas pixels
  // (Brave's fingerprint protection adds noise, colour management shifts values), and a
  // one-step change in red is a 256 m error in the height.
  const p = Promise.all([fetch(URL(z, x, y)), png()])
    .then(async ([r, dec]) => {
      if (!r.ok) return null;
      const img = dec(new Uint8Array(await r.arrayBuffer()));
      const ch = img.channels, d = img.data, pal = img.palette;
      const out = new Float32Array(256 * 256);
      for (let i = 0; i < out.length; i++) {
        let R, G, B;
        if (pal) { const c = pal[d[i]]; R = c[0]; G = c[1]; B = c[2]; }
        else { R = d[i * ch]; G = d[i * ch + 1]; B = d[i * ch + 2]; }
        out[i] = R * 256 + G + B / 256 - 32768;
      }
      return out;
    })
    .catch(() => null);
  cache.set(key, p);
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  return p;
}

// Synchronous lookup in already-loaded tiles (returns null if missing).
const ready = new Map();
function sampleLoaded(lat, lon, z) {
  const [fx, fy] = tileXY(lat, lon, z);
  const tx = Math.floor(fx), ty = Math.floor(fy);
  const t = ready.get(`${z}/${tx}/${ty}`);
  if (!t) return null;
  const px = Math.min(255, Math.max(0, (fx - tx) * 256 - 0.5));
  const py = Math.min(255, Math.max(0, (fy - ty) * 256 - 0.5));
  const x0 = Math.floor(px), y0 = Math.floor(py), x1 = Math.min(255, x0 + 1), y1 = Math.min(255, y0 + 1);
  const ax = px - x0, ay = py - y0;
  const v = (x, y) => t[y * 256 + x];
  return v(x0, y0) * (1 - ax) * (1 - ay) + v(x1, y0) * ax * (1 - ay) + v(x0, y1) * (1 - ax) * ay + v(x1, y1) * ax * ay;
}

async function ensure(points, z) {
  const need = new Set();
  for (const p of points) {
    const [fx, fy] = tileXY(p.lat, p.lon, z);
    need.add(`${z}/${Math.floor(fx)}/${Math.floor(fy)}`);
  }
  await Promise.all([...need].map(async (k) => {
    if (ready.has(k)) return;
    const [zz, x, y] = k.split('/').map(Number);
    const t = await loadTile(zz, x, y);
    if (t) ready.set(k, t);
  }));
}

export async function elevation(p, z = 13) {
  await ensure([p], z);
  const e = sampleLoaded(p.lat, p.lon, z);
  return e == null ? null : Math.max(e, -430);
}

// Elevation profile from a to b: [{d, lat, lon, e}]
export async function profile(a, b, n = 120) {
  const dist = geo.distance(a, b);
  const z = dist < 3000 ? 14 : dist < 15000 ? 13 : dist < 60000 ? 12 : 11;
  const brg = geo.bearing(a, b);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const d = dist * i / n;
    pts.push({ d, ...geo.destination(a, brg, d) });
  }
  await ensure(pts, z);
  pts.forEach((p) => (p.e = sampleLoaded(p.lat, p.lon, z) ?? 0));
  return pts;
}

// Line of sight from camera eye (height eyeAsl) to subject (ground gb + height hs) over profile.
export function lineOfSight(prof, eyeAsl, subjGround, subjHeight) {
  const last = prof[prof.length - 1];
  const D = last.d;
  let maxAng = -90, at = null;
  for (let i = 1; i < prof.length - 1; i++) {
    const p = prof[i];
    if (p.d < 100 || D - p.d < 60) continue; // ignore terrain-model noise right at the camera and at the subject
    const a = geo.elevationAngle(eyeAsl, p.e, p.d);
    if (a > maxAng) { maxAng = a; at = p; }
  }
  const topAng = geo.elevationAngle(eyeAsl, subjGround + subjHeight, D);
  const baseAng = geo.elevationAngle(eyeAsl, subjGround, D);
  // Height on the subject that the blocking ridge reaches.
  const blockH = maxAng <= baseAng ? 0 : Math.min(subjHeight, (Math.tan(maxAng * Math.PI / 180) - Math.tan(baseAng * Math.PI / 180)) * D);
  return { maxAng, at, topAng, baseAng, hiddenBelow: blockH, visibleM: Math.max(0, subjHeight - blockH), clear: blockH <= 0.5 };
}

// 360° terrain horizon around a point: array[az] = altitude angle (deg) of the skyline.
export async function horizon(p, eyeAsl, maxDist = 40000, onPartial) {
  const dists = [];
  // Start 250 m out: closer than that the 30 m terrain model is dominated by trees, buildings and noise.
  for (let d = 250; d < maxDist; d *= 1.08) dists.push(d);
  const zNear = 13, zFar = 11, split = 3000;
  const near = [], far = [];
  for (let az = 0; az < 360; az += 10) for (const d of dists) (d < split ? near : far).push(geo.destination(p, az, d));
  await Promise.all([ensure(near, zNear), ensure(far, zFar)]);
  const out = new Float32Array(360);
  for (let az = 0; az < 360; az++) {
    let best = -geo.horizonDip(Math.max(0, eyeAsl));
    for (const d of dists) {
      const q = geo.destination(p, az, d);
      const z = d < split ? zNear : zFar;
      let e = sampleLoaded(q.lat, q.lon, z);
      if (e == null) { await ensure([q], z); e = sampleLoaded(q.lat, q.lon, z); }
      if (e == null) continue;
      const a = geo.elevationAngle(eyeAsl, e, d);
      if (a > best) best = a;
    }
    out[az] = best;
    if (onPartial && az % 60 === 59) onPartial(out, az);
  }
  return out;
}

export function horizonAt(h, az) {
  if (!h) return 0;
  const a = ((az % 360) + 360) % 360, i = Math.floor(a), f = a - i;
  return h[i] * (1 - f) + h[(i + 1) % 360] * f;
}

// Height grid (row-major, north row first) over a lon/lat rectangle, for the 3D view.
export async function grid(west, south, east, north, w, h, z) {
  const pts = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    pts.push({ lat: north - (north - south) * j / (h - 1), lon: west + (east - west) * i / (w - 1) });
  }
  // Load the few tiles that cover the rectangle (corners + centre are enough at these zooms).
  await ensure(pts, z);   // ensure() only fetches each covering tile once
  const raw = new Float32Array(w * h);
  for (let k = 0; k < pts.length; k++) {
    const e = sampleLoaded(pts[k].lat, Math.max(-179.999, Math.min(179.999, pts[k].lon)), z);
    raw[k] = e == null ? 0 : Math.max(0, e);
  }
  // Remove lone spikes and pits (bad samples): a point far from the median of its neighbours.
  const out = raw.slice();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const nb = [];
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      if (!a && !b) continue;
      const x = i + a, y = j + b;
      if (x >= 0 && y >= 0 && x < w && y < h) nb.push(raw[y * w + x]);
    }
    nb.sort((p, q) => p - q);
    const med = nb[nb.length >> 1], v = raw[j * w + i];
    if (Math.abs(v - med) > 40 + 0.15 * Math.abs(med)) out[j * w + i] = med;
  }
  return out;
}
