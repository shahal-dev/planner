// Deep-sky target planner. Catalogue: OpenNGC (CC BY-SA 4.0), Messier + bright NGC/IC objects.
// Row: [name, messier, type, ra°, dec°, mag, majAx', minAx', constellation, common name]
import * as astro from './astro.js';
const A = () => globalThis.Astronomy;
const D2R = Math.PI / 180;

let catalog = null;
export async function load() {
  if (catalog) return catalog;
  const r = await fetch('data/dso.json');
  const rows = await r.json();
  catalog = rows.map((x, i) => ({
    i, name: x[0], m: x[1], type: x[2], ra: x[3], dec: x[4], mag: x[5], maj: x[6], min: x[7], con: x[8], common: x[9],
    label: x[1] ? `M${x[1]}` : x[0],
    v: [Math.cos(x[4] * D2R) * Math.cos(x[3] * D2R), Math.cos(x[4] * D2R) * Math.sin(x[3] * D2R), Math.sin(x[4] * D2R)],
  }));
  return catalog;
}
export function get(i) { return catalog ? catalog[i] : null; }
export function title(o) {
  const alt = o.m && !/^M\d/.test(o.name) ? o.name : '';
  return `${o.label}${o.common ? ' · ' + o.common : ''}${alt ? ` (${alt})` : ''}`;
}

// Night window: astronomical dusk of dayStart to astronomical dawn next morning.
export function nightWindow(obs, dayStart) {
  const a = A();
  const dusk = astro.sunAlt(obs, dayStart, -1, -18);
  const next = new Date(dayStart.getTime() + 864e5);
  const dawn = astro.sunAlt(obs, next, +1, -18);
  if (dusk && dawn && dawn > dusk) return { start: dusk, end: dawn, astro: true };
  // No astronomical darkness (high latitude summer): fall back to nautical, then to sunset–sunrise.
  const d2 = astro.sunAlt(obs, dayStart, -1, -12), n2 = astro.sunAlt(obs, next, +1, -12);
  if (d2 && n2 && n2 > d2) return { start: d2, end: n2, astro: false };
  return { start: new Date(dayStart.getTime() + 18 * 3600e3), end: new Date(dayStart.getTime() + 30 * 3600e3), astro: false };
}

// Score every object for the night. Fast: one rotation matrix per time step.
const memo = new Map();
export function tonight(obs, dayStart, minAlt = 30) {
  const k = `${obs.latitude.toFixed(2)},${obs.longitude.toFixed(2)},${dayStart.getTime()},${minAlt}`;
  if (memo.has(k)) return memo.get(k);
  const a = A();
  const win = nightWindow(obs, dayStart);
  const step = 15 * 60000;
  const times = [];
  for (let t = win.start.getTime(); t <= win.end.getTime(); t += step) times.push(new Date(t));
  const rots = times.map((t) => a.Rotation_EQJ_HOR(a.MakeTime(t), obs).rot);
  const moon = times.map((t) => {
    const p = astro.bodyPos('Moon', t, obs);
    return { up: p.alt > 0, v: altazVec(p.az, p.alt) };
  });
  const illum = astro.moonInfo(times[Math.floor(times.length / 2)] || dayStart).illum;
  const res = catalog.map((o) => {
    let hours = 0, maxAlt = -90, tMax = null, minSep = 180;
    times.forEach((t, j) => {
      const R = rots[j];
      // rot is [[...],[...],[...]] applied as v' = R^T-style per astronomy-engine RotateVector
      const z = R[0][2] * o.v[0] + R[1][2] * o.v[1] + R[2][2] * o.v[2];
      const alt = Math.asin(Math.max(-1, Math.min(1, z))) / D2R;
      if (alt > maxAlt) { maxAlt = alt; tMax = t; }
      if (alt >= minAlt) {
        hours += step / 3600e3;
        if (moon[j].up) {
          const x = R[0][0] * o.v[0] + R[1][0] * o.v[1] + R[2][0] * o.v[2];
          const y = R[0][1] * o.v[0] + R[1][1] * o.v[1] + R[2][1] * o.v[2];
          const mv = moon[j].v;
          const sep = Math.acos(Math.max(-1, Math.min(1, x * mv[0] + y * mv[1] + z * mv[2]))) / D2R;
          if (sep < minSep) minSep = sep;
        }
      }
    });
    const moonPenalty = minSep < 180 ? illum * Math.max(0, 1 - minSep / 120) : 0;
    const bright = o.mag == null ? 0.5 : Math.max(0.1, Math.min(1, (12 - o.mag) / 8));
    const score = hours * (1 - 0.8 * moonPenalty) * (0.5 + 0.5 * bright) * (o.m ? 1.15 : 1);
    return { o, hours, maxAlt, tMax, minSep: minSep < 180 ? minSep : null, score };
  });
  const out = { win, illum, list: res };
  memo.set(k, out);
  if (memo.size > 20) memo.delete(memo.keys().next().value);
  return out;
}

// Horizontal-frame vector (x north, y west, z up) as used by astronomy-engine's HOR rotation.
function altazVec(az, alt) {
  const a = az * D2R, h = alt * D2R;
  return [Math.cos(h) * Math.cos(a), -Math.cos(h) * Math.sin(a), Math.sin(h)];
}

export function altCurve(o, obs, start, end, stepMin = 10) {
  return astro.sample(start, end, stepMin, (t) => astro.fixedPos(o.ra / 15, o.dec, t, obs));
}
