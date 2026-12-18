// Geodesy helpers on a spherical Earth (good to ~0.3% for planning distances).

const R = 6371008.8; // mean Earth radius, m
const rad = (d) => d * Math.PI / 180;
const deg = (r) => r * 180 / Math.PI;

export function distance(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function bearing(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function destination(a, brg, dist) {
  const d = dist / R, t = rad(brg), p1 = rad(a.lat), l1 = rad(a.lon);
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(t));
  const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: deg(p2), lon: ((deg(l2) + 540) % 360) - 180 };
}

// Great-circle line as [lon, lat] points.
export function line(a, brg, dist, n = 32) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const p = destination(a, brg, dist * i / n);
    pts.push([p.lon, p.lat]);
  }
  return pts;
}

// Apparent elevation angle from observer height h1 to target height h2 (m, above sea level)
// at ground distance d, including Earth curvature and standard refraction (k = 0.13).
export function elevationAngle(h1, h2, d, k = 0.13) {
  if (d <= 0) return 0;
  const drop = d * d * (1 - k) / (2 * R);
  return deg(Math.atan2(h2 - h1 - drop, d));
}

// Horizon dip for an observer h metres above the surrounding terrain (degrees).
export function horizonDip(h) {
  return h > 0 ? 1.76 * Math.sqrt(h) / 60 : 0;
}

export function fmtDist(m) {
  if (m < 1000) return `${m.toFixed(0)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`;
}

export function compass(az) {
  const pts = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return pts[Math.round(((az % 360) + 360) % 360 / 22.5) % 16];
}

// Parse "23.81, 90.41" or DMS like 23°48'36"N 90°24'36"E
export function parseCoords(s) {
  const dec = s.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (dec) {
    const lat = +dec[1], lon = +dec[2];
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon };
  }
  const re = /(\d+(?:\.\d+)?)\s*°\s*(?:(\d+(?:\.\d+)?)\s*['′]\s*)?(?:(\d+(?:\.\d+)?)\s*["″]\s*)?([NSEW])/gi;
  const parts = [...s.matchAll(re)];
  if (parts.length === 2) {
    const v = parts.map((m) => {
      let x = +m[1] + (+m[2] || 0) / 60 + (+m[3] || 0) / 3600;
      if (/[SW]/i.test(m[4])) x = -x;
      return { x, axis: /[NS]/i.test(m[4]) ? 'lat' : 'lon' };
    });
    const o = {};
    v.forEach((p) => (o[p.axis] = p.x));
    if (o.lat != null && o.lon != null) return o;
  }
  return null;
}
