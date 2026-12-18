// Night-sky extras: meteor showers, planets, weather (Open-Meteo).
import * as astro from './astro.js';

const A = () => globalThis.Astronomy;

// Major annual showers (IMO working list values, rounded).
// code, name, start [month, day], end [month, day], peak solar longitude °, radiant RA °, Dec °, ZHR, speed km/s, parent
export const SHOWERS = [
  ['QUA', 'Quadrantids', [12, 28], [1, 12], 283.15, 230, 49, 80, 41, '2003 EH1'],
  ['LYR', 'Lyrids', [4, 14], [4, 30], 32.32, 271, 34, 18, 49, 'C/1861 G1 Thatcher'],
  ['ETA', 'Eta Aquariids', [4, 19], [5, 28], 45.5, 338, -1, 50, 66, '1P/Halley'],
  ['SDA', 'Southern Delta Aquariids', [7, 12], [8, 23], 127, 340, -16, 25, 41, '96P/Machholz'],
  ['CAP', 'Alpha Capricornids', [7, 3], [8, 15], 127, 307, -10, 5, 23, '169P/NEAT'],
  ['PER', 'Perseids', [7, 17], [8, 24], 140.0, 48, 58, 100, 59, '109P/Swift–Tuttle'],
  ['DRA', 'Draconids', [10, 6], [10, 10], 195.4, 262, 54, 10, 20, '21P/Giacobini–Zinner'],
  ['STA', 'Southern Taurids', [9, 10], [11, 20], 197, 32, 9, 5, 27, '2P/Encke'],
  ['ORI', 'Orionids', [10, 2], [11, 7], 208, 95, 16, 20, 66, '1P/Halley'],
  ['NTA', 'Northern Taurids', [10, 20], [12, 10], 230, 58, 22, 5, 29, '2P/Encke'],
  ['LEO', 'Leonids', [11, 6], [11, 30], 235.27, 152, 22, 15, 71, '55P/Tempel–Tuttle'],
  ['GEM', 'Geminids', [12, 4], [12, 20], 262.2, 112, 33, 150, 35, '3200 Phaethon'],
  ['URS', 'Ursids', [12, 17], [12, 26], 270.7, 217, 76, 10, 33, '8P/Tuttle'],
];

function sunLon(date) {
  return A().SunPosition(date).elon;
}

const peakMemo = new Map();
function peakDate(lambda, year) {
  const k = lambda + '|' + year;
  if (peakMemo.has(k)) return peakMemo.get(k);
  const v = peakSearch(lambda, year);
  peakMemo.set(k, v);
  return v;
}
function peakSearch(lambda, year) {
  try {
    const r = A().SearchSunLongitude(lambda, new Date(Date.UTC(year, 0, 1)), 366);
    return r ? r.date : null;
  } catch { return null; }
}

function inWindow(date, s) {
  const y = date.getUTCFullYear();
  const [sm, sd] = s[2], [em, ed] = s[3];
  const start = new Date(Date.UTC(sm > em ? y - (date.getUTCMonth() + 1 <= em ? 1 : 0) : y, sm - 1, sd));
  const end = new Date(Date.UTC(start.getUTCFullYear() + (sm > em ? 1 : 0), em - 1, ed, 23, 59));
  return { active: date >= start && date <= end, start, end };
}

// Rough zenithal hourly rate on a date: falls off ~ 10^(-0.25 |Δλ|) from the peak.
function zhrOn(s, date) {
  let d = Math.abs(sunLon(date) - s[4]);
  if (d > 180) d = 360 - d;
  return s[7] * Math.pow(10, -0.25 * d);
}

export function showers(date, obs) {
  const y = date.getUTCFullYear();
  return SHOWERS.map((s) => {
    const w = inWindow(date, s);
    let peak = peakDate(s[4], y);
    if (peak && peak < new Date(date.getTime() - 20 * 864e5)) peak = peakDate(s[4], y + 1);
    const rad = astro.fixedPos(s[5] / 15, s[6], date, obs);
    const zhr = w.active ? zhrOn(s, date) : 0;
    const rate = Math.max(0, zhr * Math.sin(Math.max(0, rad.alt) * Math.PI / 180));
    return { code: s[0], name: s[1], ra: s[5], dec: s[6], zhrMax: s[7], speed: s[8], parent: s[9],
      active: w.active, start: w.start, end: w.end, peak, rad, zhr, rate };
  });
}

// Best hour tonight: radiant highest while the Sun is below -12°.
export function bestTime(sh, obs, dayStart) {
  let best = null;
  for (let h = 12; h <= 36; h += 0.25) {
    const t = new Date(dayStart.getTime() + h * 3600e3);
    if (astro.bodyPos('Sun', t, obs).alt > -12) continue;
    const r = astro.fixedPos(sh.ra / 15, sh.dec, t, obs);
    if (!best || r.alt > best.alt) best = { t, ...r };
  }
  return best;
}

// ---------- Planets ----------
export const PLANETS = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];

const rsMemo = new Map();
export function planets(date, obs, dayStart) {
  const a = A();
  return PLANETS.map((name) => {
    const pos = astro.bodyPos(name, date, obs);
    const t = a.MakeTime(date);
    const eq = a.Equator(name, t, obs, false, true);
    let mag = null, con = '';
    try { mag = a.Illumination(name, date).mag; } catch { /* */ }
    try { con = a.Constellation(eq.ra, eq.dec).name; } catch { /* */ }
    const rk = name + dayStart.getTime() + obs.latitude.toFixed(3) + obs.longitude.toFixed(3);
    let rs = rsMemo.get(rk);
    if (!rs) { rs = astro.riseSet(name, obs, dayStart); rsMemo.set(rk, rs); if (rsMemo.size > 200) rsMemo.clear(); }
    let elong = null;
    try { elong = a.Elongation(name, date).elongation; } catch { /* */ }
    return { name, ...pos, mag, con, rise: rs.rise, set: rs.set, elong };
  });
}

// ---------- Weather (Open-Meteo, free, no key) ----------
const wxCache = new Map();
export async function weather(lat, lon) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const hit = wxCache.get(key);
  if (hit && Date.now() - hit.at < 30 * 60e3) return hit.data;
  const vars = 'cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,temperature_2m,dew_point_2m,relative_humidity_2m,wind_speed_10m,visibility,precipitation_probability';
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&hourly=${vars}&forecast_days=16&past_days=1&timeformat=unixtime&timezone=GMT&wind_speed_unit=kmh`;
  const r = await fetch(url);
  if (!r.ok) throw new Error('weather ' + r.status);
  const js = await r.json();
  const h = js.hourly;
  const data = { t: h.time.map((x) => x * 1000), h, elev: js.elevation };
  wxCache.set(key, { at: Date.now(), data });
  return data;
}

export function wxAt(data, date) {
  if (!data) return null;
  const t = date.getTime();
  if (t < data.t[0] || t > data.t[data.t.length - 1] + 3600e3) return null;
  let i = Math.round((t - data.t[0]) / 3600e3);
  i = Math.max(0, Math.min(data.t.length - 1, i));
  const g = (k) => data.h[k][i];
  return {
    cloud: g('cloud_cover'), low: g('cloud_cover_low'), mid: g('cloud_cover_mid'), high: g('cloud_cover_high'),
    temp: g('temperature_2m'), dew: g('dew_point_2m'), rh: g('relative_humidity_2m'), wind: g('wind_speed_10m'),
    vis: g('visibility'), rain: g('precipitation_probability'),
  };
}
