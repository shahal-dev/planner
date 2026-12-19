// Milky Way planning: tonight's timeline and the next good nights.
import * as astro from './astro.js';

const memo = new Map();
function remember(k, f) {
  if (memo.has(k)) return memo.get(k);
  const v = f();
  memo.set(k, v);
  if (memo.size > 60) memo.delete(memo.keys().next().value);
  return v;
}

// Night after dayStart, sampled every `step` minutes from noon to noon.
// Each sample: sun alt, moon alt, core alt/az, and whether it's a "good" Milky Way moment
// (astronomical darkness, Moon down, core at least 10° up).
export function night(obs, dayStart, step = 10) {
  const k = `n|${obs.latitude.toFixed(3)},${obs.longitude.toFixed(3)}|${dayStart.getTime()}|${step}`;
  return remember(k, () => {
    const start = new Date(dayStart.getTime() + 12 * 3600e3), end = new Date(start.getTime() + 24 * 3600e3);
    const pts = astro.sample(start, end, step, (t) => {
      const sun = astro.bodyPos('Sun', t, obs).alt, moon = astro.bodyPos('Moon', t, obs).alt, gc = astro.gcPos(t, obs);
      const dark = sun < -18;
      return { sun, moon, gc, dark, good: dark && moon < 0 && gc.alt >= 10, moonSpoils: dark && moon >= 0 && gc.alt >= 10 };
    });
    // Best continuous window of good samples.
    let best = null, cur = null;
    pts.forEach((p) => {
      if (p.good) {
        if (!cur) cur = { start: p.t, end: p.t, maxAlt: p.gc.alt, peak: p };
        cur.end = p.t;
        if (p.gc.alt > cur.maxAlt) { cur.maxAlt = p.gc.alt; cur.peak = p; }
      } else if (cur) { if (!best || cur.end - cur.start > best.end - best.start) best = cur; cur = null; }
    });
    if (cur && (!best || cur.end - cur.start > best.end - best.start)) best = cur;
    const goodH = pts.filter((p) => p.good).length * step / 60;
    const spoiledH = pts.filter((p) => p.moonSpoils).length * step / 60;
    const coreDarkH = pts.filter((p) => p.dark && p.gc.alt >= 10).length * step / 60;
    const illum = astro.moonInfo(new Date(start.getTime() + 12 * 3600e3)).illum;
    let rating;
    if (goodH >= 2) rating = { label: 'Great', cls: 'great' };
    else if (goodH >= 0.75) rating = { label: 'Good', cls: 'good' };
    else if (coreDarkH > 0.5 && spoiledH > 0) rating = { label: 'Moon in the way', cls: 'poor' };
    else if (coreDarkH > 0) rating = { label: 'Short window', cls: 'poor' };
    else rating = { label: 'Core not up after dark', cls: 'none' };
    return { start, end, pts, best, goodH, spoiledH, coreDarkH, illum, rating };
  });
}

// Next nights with at least `minH` hours of good Milky Way core sky.
export function nextGood(obs, fromDayStart, zoneDays, minH = 1, n = 5, maxDays = 120) {
  const k = `g|${obs.latitude.toFixed(2)},${obs.longitude.toFixed(2)}|${fromDayStart.getTime()}|${minH}|${n}`;
  return remember(k, () => {
    const out = [];
    for (let i = 0; i < maxDays && out.length < n; i++) {
      const ds = zoneDays(i);
      const nt = night(obs, ds, 30);
      if (nt.goodH >= minH) out.push({ day: ds, hours: nt.goodH, best: nt.best });
    }
    return out;
  });
}

// Draw the Milky Way band onto a 2D canvas, given a projector P(az, alt) -> [x, y] | null.
// Brightest towards the core (galactic longitude 0), fading towards the anticentre; a dark dust lane
// runs along the middle near the core. Dimmed by twilight and moonlight.
export function draw(g, P, pxPerDeg, date, obs, sky, W, H) {
  if (sky.sunAlt >= -12) return null;
  H = H || W;
  const dim = sky.sunAlt < -18 ? 1 : 0.45;
  const wash = sky.moonAlt > 0 ? Math.max(0.25, 1 - sky.moonIllum * 0.75) : 1;
  const k = dim * wash;
  // Paint on a small canvas and enlarge it: the scaling blurs the band into a soft glow.
  const S = W > 600 ? 1 / 8 : W > 300 ? 1 / 4 : 1 / 2;
  const ow = Math.max(8, Math.ceil(W * S)), oh = Math.max(8, Math.ceil(H * S));
  const oc = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(ow, oh) : Object.assign(document.createElement('canvas'), { width: ow, height: oh });
  const o = oc.getContext('2d');
  if ('filter' in o) o.filter = 'blur(1.5px)';
  const runs = (lmin, lmax, b = 0) => {
    const out = []; let cur = [];
    for (let l = lmin; l <= lmax; l += 1.5) {
      const p = astro.galacticPos((l + 360) % 360, b, date, obs);
      const q = p.alt > -3 ? P(p.az, p.alt) : null;
      const prev = cur[cur.length - 1];
      if (q && (!prev || Math.hypot(q[0] - prev[0], q[1] - prev[1]) < W)) cur.push(q);
      else { if (cur.length > 1) out.push(cur); cur = q ? [q] : []; }
    }
    if (cur.length > 1) out.push(cur);
    return out;
  };
  const stroke = (rs, color, width, op = 'source-over') => {
    o.globalCompositeOperation = op;
    o.strokeStyle = color; o.lineWidth = Math.max(1, width * S);
    rs.forEach((r) => { o.beginPath(); r.forEach((q, i) => (i ? o.lineTo(q[0] * S, q[1] * S) : o.moveTo(q[0] * S, q[1] * S))); o.stroke(); });
  };
  o.lineCap = 'round'; o.lineJoin = 'round';
  const w = 15 * pxPerDeg; // the band is roughly 15° wide
  stroke(runs(-180, 180), `rgba(215,212,255,${0.10 * k})`, w * 1.3);
  stroke(runs(-180, 180), `rgba(222,218,255,${0.10 * k})`, w * 0.7);
  stroke(runs(-80, 80), `rgba(235,226,255,${0.12 * k})`, w * 0.9);
  stroke(runs(-40, 40), `rgba(255,240,222,${0.16 * k})`, w * 0.8);
  stroke(runs(-60, 25, -1.5), `rgba(0,0,0,${0.5 * k})`, w * 0.1, 'destination-out'); // Great Rift dust lane
  const gc = astro.gcPos(date, obs), q = gc.alt > -3 ? P(gc.az, gc.alt) : null;
  if (q) {
    const R = Math.max(10, 9 * pxPerDeg) * S;
    o.globalCompositeOperation = 'source-over';
    const rg = o.createRadialGradient(q[0] * S, q[1] * S, 0, q[0] * S, q[1] * S, R);
    rg.addColorStop(0, `rgba(255,236,210,${0.45 * k})`); rg.addColorStop(1, 'rgba(255,236,210,0)');
    o.fillStyle = rg; o.beginPath(); o.arc(q[0] * S, q[1] * S, R, 0, 7); o.fill();
  }
  g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(oc, 0, 0, ow / S, oh / S);
  g.restore();
  return q;
}
