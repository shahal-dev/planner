// Astronomy calculations. Uses the astronomy-engine library (global `Astronomy`).
// All times are JS Date (UTC instants). Angles in degrees. Azimuth: 0 = N, 90 = E.

const A = () => globalThis.Astronomy;

// Galactic Center (Sgr A*), J2000
export const GC_RA_H = 17.761123;
export const GC_DEC = -29.007811;

export function observer(lat, lon, h = 0) {
  return new (A().Observer)(lat, lon, h);
}

// Topocentric, refracted horizontal position of the Sun or Moon.
export function bodyPos(body, date, obs) {
  const a = A();
  const t = a.MakeTime(date);
  const eq = a.Equator(body, t, obs, true, true);
  const hz = a.Horizon(t, obs, eq.ra, eq.dec, 'normal');
  return { az: hz.azimuth, alt: hz.altitude };
}

// Fixed J2000 RA/Dec (hours, degrees) to horizontal.
export function fixedPos(raH, decDeg, date, obs) {
  const a = A();
  const t = a.MakeTime(date);
  const sph = new a.Spherical(decDeg, raH * 15, 1);
  const vEqj = a.VectorFromSphere(sph, t);
  const rot = a.Rotation_EQJ_HOR(t, obs);
  const vHor = a.RotateVector(rot, vEqj);
  const hor = a.HorizonFromVector(vHor, 'normal');
  return { az: hor.lon, alt: hor.lat };
}

// Galactic coordinates (l, b in degrees) to horizontal.
export function galacticPos(l, b, date, obs) {
  const a = A();
  const t = a.MakeTime(date);
  const vGal = a.VectorFromSphere(new a.Spherical(b, l, 1), t);
  const vEqj = a.RotateVector(a.Rotation_GAL_EQJ(), vGal);
  const vHor = a.RotateVector(a.Rotation_EQJ_HOR(t, obs), vEqj);
  const hor = a.HorizonFromVector(vHor, 'normal');
  return { az: hor.lon, alt: hor.lat };
}

export function gcPos(date, obs) {
  return fixedPos(GC_RA_H, GC_DEC, date, obs);
}

// Highest point of the Milky Way band (galactic plane) right now.
export function milkyWayArchTop(date, obs) {
  let best = { alt: -91, az: 0, l: 0 };
  for (let l = 0; l < 360; l += 3) {
    const p = galacticPos(l, 0, date, obs);
    if (p.alt > best.alt) best = { ...p, l };
  }
  return best;
}

function search(fn) {
  try { const r = fn(); return r ? r.date : null; } catch { return null; }
}

// Rise / set within [start, start + 1 day). dir: +1 rise, -1 set.
export function riseSet(body, obs, start) {
  const rise = search(() => A().SearchRiseSet(body, obs, +1, start, 1));
  const set = search(() => A().SearchRiseSet(body, obs, -1, start, 1));
  return {
    rise, set,
    riseAz: rise ? bodyPos(body, rise, obs).az : null,
    setAz: set ? bodyPos(body, set, obs).az : null,
  };
}

// Times the Sun crosses an altitude within the day. dir: +1 ascending, -1 descending.
export function sunAlt(obs, start, dir, alt) {
  return search(() => A().SearchAltitude('Sun', obs, dir, start, 1, alt));
}

export function sunTimes(obs, dayStart) {
  const up = (h) => sunAlt(obs, dayStart, +1, h);
  const dn = (h) => sunAlt(obs, dayStart, -1, h);
  return {
    astroDawn: up(-18), nautDawn: up(-12), civilDawn: up(-6),
    blueAmEnd: up(-4), goldenAmEnd: up(6),
    goldenPmStart: dn(6), bluePmStart: dn(-4),
    civilDusk: dn(-6), nautDusk: dn(-12), astroDusk: dn(-18),
  };
}

const PHASES = [
  [0, 'New Moon'], [10, 'Waxing crescent'], [80, 'First quarter'],
  [100, 'Waxing gibbous'], [170, 'Full Moon'], [190, 'Waning gibbous'],
  [260, 'Last quarter'], [280, 'Waning crescent'], [350, 'New Moon'],
];

export function moonInfo(date) {
  const a = A();
  const angle = a.MoonPhase(date);
  const illum = a.Illumination('Moon', date).phase_fraction;
  let name = 'New Moon';
  for (const [d, n] of PHASES) if (angle >= d) name = n;
  const distKm = a.GeoMoon(date).Length() * a.KM_PER_AU;
  const diamDeg = 2 * Math.asin(1737.4 / distKm) * 180 / Math.PI;
  return { angle, illum, name, distKm, diamDeg };
}

export function nextQuarters(date, n = 4) {
  const a = A();
  const names = ['New Moon', 'First quarter', 'Full Moon', 'Last quarter'];
  const out = [];
  let mq = a.SearchMoonQuarter(date);
  for (let i = 0; i < n; i++) {
    out.push({ name: names[mq.quarter], date: mq.time.date });
    mq = a.NextMoonQuarter(mq);
  }
  return out;
}

export const SUN_DIAM_DEG = 0.533;

// Sample a quantity across a time window.
export function sample(start, end, stepMin, fn) {
  const out = [];
  for (let t = start.getTime(); t <= end.getTime(); t += stepMin * 60000) {
    const d = new Date(t);
    out.push({ t: d, ...fn(d) });
  }
  return out;
}

// Galactic Center visibility during astronomical darkness for the night after `dayStart`.
// Returns windows where GC alt > minAlt and Sun < -18.
export function gcWindows(obs, dayStart, minAlt = 0) {
  const start = new Date(dayStart.getTime() + 12 * 3600e3);
  const end = new Date(start.getTime() + 24 * 3600e3);
  const pts = sample(start, end, 5, (d) => {
    const g = gcPos(d, obs);
    return { gc: g, sun: bodyPos('Sun', d, obs).alt, moon: bodyPos('Moon', d, obs).alt };
  });
  const wins = [];
  let cur = null;
  for (const p of pts) {
    const ok = p.gc.alt > minAlt && p.sun < -18;
    if (ok && !cur) cur = { start: p.t, startAz: p.gc.az, maxAlt: p.gc.alt, moonUp: p.moon > 0 };
    if (ok && cur) {
      cur.end = p.t; cur.endAz = p.gc.az;
      if (p.gc.alt > cur.maxAlt) cur.maxAlt = p.gc.alt;
      if (p.moon > 0) cur.moonUp = true;
    }
    if (!ok && cur) { wins.push(cur); cur = null; }
  }
  if (cur) wins.push(cur);
  return wins;
}

// Shadow length for an object of height h (m). Returns null when the Sun is down.
export function shadow(h, sun) {
  if (sun.alt <= 0) return null;
  return { length: h / Math.tan(sun.alt * Math.PI / 180), az: (sun.az + 180) % 360 };
}

// Reverse search: when is `body` at azimuth az±azTol (and altitude alt±altTol if alt given)?
// Scans in chunks so the UI stays responsive. onDone(results).
export function find({ body, obs, from, to, az, azTol, alt, altTol, onProgress, onDone, stepMin }) {
  const step = (stepMin || (body === 'Moon' ? 4 : 4)) * 60000;
  const results = [];
  let t = from.getTime();
  const end = to.getTime();
  let lastHit = -Infinity;
  const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  let cancelled = false;
  function chunk() {
    if (cancelled) return;
    const stop = Math.min(end, t + 20 * 86400e3);
    for (; t < stop; t += step) {
      const d = new Date(t);
      const p = bodyPos(body, d, obs);
      if (p.alt < -2) continue;
      const dAz = angDiff(p.az, az);
      if (dAz > azTol + 2) continue;
      if (alt != null && Math.abs(p.alt - alt) > altTol + 1) continue;
      // refine at 1-minute steps around this sample
      let best = null;
      for (let u = t - step; u <= t + step; u += 60000) {
        const q = bodyPos(body, new Date(u), obs);
        const s = angDiff(q.az, az) / azTol + (alt != null ? Math.abs(q.alt - alt) / altTol : 0);
        if (angDiff(q.az, az) <= azTol && (alt == null || Math.abs(q.alt - alt) <= altTol) && (!best || s < best.s)) {
          best = { s, t: new Date(u), az: q.az, alt: q.alt };
        }
      }
      if (best && best.t.getTime() - lastHit > 3 * 3600e3) {
        const sun = bodyPos('Sun', best.t, obs).alt;
        results.push({ ...best, sun, illum: body === 'Moon' ? moonInfo(best.t).illum : null });
        lastHit = best.t.getTime();
      } else if (best && results.length && best.s < results[results.length - 1].s) {
        const sun = bodyPos('Sun', best.t, obs).alt;
        results[results.length - 1] = { ...best, sun, illum: body === 'Moon' ? moonInfo(best.t).illum : null };
        lastHit = best.t.getTime();
      }
    }
    onProgress && onProgress((t - from.getTime()) / (end - from.getTime()));
    if (t < end) setTimeout(chunk, 0); else onDone(results);
  }
  setTimeout(chunk, 0);
  return () => { cancelled = true; };
}

// Light condition label from Sun altitude.
export function lightLabel(sunAlt) {
  if (sunAlt >= 6) return 'Daylight';
  if (sunAlt >= -4) return 'Golden hour';
  if (sunAlt >= -6) return 'Blue hour';
  if (sunAlt >= -12) return 'Nautical twilight';
  if (sunAlt >= -18) return 'Astro twilight';
  return 'Night';
}

// Times when `body` crosses a horizon profile hFn(az) within [start, end].
// Returns [{t, dir:+1 rise | -1 set, az}]
export function horizonCrossings(body, obs, start, end, hFn, stepMin = 2) {
  const f = (d) => { const p = bodyPos(body, d, obs); return { v: p.alt - hFn(p.az), az: p.az }; };
  const out = [];
  let t0 = start.getTime(), p0 = f(start);
  for (let t = t0 + stepMin * 60000; t <= end.getTime(); t += stepMin * 60000) {
    const p1 = f(new Date(t));
    if ((p0.v < 0) !== (p1.v < 0)) {
      let a = t - stepMin * 60000, b = t, va = p0.v;
      for (let i = 0; i < 12; i++) {
        const m = (a + b) / 2, vm = f(new Date(m)).v;
        if ((vm < 0) === (va < 0)) { a = m; va = vm; } else b = m;
      }
      const tt = new Date((a + b) / 2);
      out.push({ t: tt, dir: p1.v > 0 ? 1 : -1, az: bodyPos(body, tt, obs).az });
    }
    p0 = p1;
  }
  return out;
}
