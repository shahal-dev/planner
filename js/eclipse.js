// Solar and lunar eclipses (astronomy-engine).
import * as astro from './astro.js';
const A = () => globalThis.Astronomy;

const memo = new Map();
function key(...a) { return a.join('|'); }

// Next solar eclipses seen (at least partially) from the observer.
export function localSolar(obs, from, n = 3) {
  const k = key('ls', obs.latitude.toFixed(2), obs.longitude.toFixed(2), Math.floor(from / 864e5), n);
  if (memo.has(k)) return memo.get(k);
  const a = A(), out = [];
  try {
    let e = a.SearchLocalSolarEclipse(from, obs);
    for (let i = 0; i < 12 && out.length < n; i++) {
      const ev = (x) => (x ? { t: x.time.date, alt: x.altitude } : null);
      const item = {
        kind: e.kind, obscuration: e.obscuration,
        p1: ev(e.partial_begin), t1: ev(e.total_begin), peak: ev(e.peak), t2: ev(e.total_end), p2: ev(e.partial_end),
      };
      const seen = [item.p1, item.peak, item.p2].some((x) => x && x.alt > 0);
      if (seen) out.push(item);
      e = a.NextLocalSolarEclipse(e.peak.time, obs);
    }
  } catch { /* ignore */ }
  memo.set(k, out);
  return out;
}

// Next lunar eclipses with phase times and Moon altitude from the observer.
export function lunar(obs, from, n = 4) {
  const k = key('lu', obs.latitude.toFixed(2), obs.longitude.toFixed(2), Math.floor(from / 864e5), n);
  if (memo.has(k)) return memo.get(k);
  const a = A(), out = [];
  try {
    let e = a.SearchLunarEclipse(from);
    for (let i = 0; i < n; i++) {
      const pk = e.peak.date.getTime(), m = 60000;
      const ph = (sd) => (sd > 0 ? [new Date(pk - sd * m), new Date(pk + sd * m)] : null);
      const pen = ph(e.sd_penum), par = ph(e.sd_partial), tot = ph(e.sd_total);
      const alt = (t) => astro.bodyPos('Moon', t, obs).alt;
      const times = [pen && pen[0], par && par[0], tot && tot[0], e.peak.date, tot && tot[1], par && par[1], pen && pen[1]].filter(Boolean);
      out.push({
        kind: e.kind, obscuration: e.obscuration, peak: e.peak.date, pen, par, tot,
        peakAlt: alt(e.peak.date), anyVisible: times.some((t) => alt(t) > 0),
      });
      e = a.NextLunarEclipse(e.peak);
    }
  } catch { /* ignore */ }
  memo.set(k, out);
  return out;
}

// Next central solar eclipses worldwide (total, annular, hybrid) with the point of greatest eclipse.
export function globalSolar(from, n = 4) {
  const k = key('gs', Math.floor(from / 864e5), n);
  if (memo.has(k)) return memo.get(k);
  const a = A(), out = [];
  try {
    let e = a.SearchGlobalSolarEclipse(from);
    for (let i = 0; i < 12 && out.length < n; i++) {
      if (e.kind !== 'partial') out.push({ kind: e.kind, peak: e.peak.date, lat: e.latitude, lon: e.longitude });
      e = a.NextGlobalSolarEclipse(e.peak);
    }
  } catch { /* ignore */ }
  memo.set(k, out);
  return out;
}
