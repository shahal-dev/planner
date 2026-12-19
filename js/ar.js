// Augmented-reality view: phone camera with Sun, Moon and Milky Way paths drawn on top.
import * as astro from './astro.js';
import { horizonAt } from './terrain.js';

const $ = (id) => document.getElementById(id);
const D2R = Math.PI / 180;
let ctx, stream = null, running = false, heading = null, pitch = 0, roll = 0, offset = 0, vfov = 62, raf = 0;
let paths = null, pathsKey = '';

export function init(c) {
  ctx = c;
  $('btnAR').onclick = start;
  $('arClose').onclick = stop;
  $('arTime').oninput = () => { ctx.setDate(new Date(ctx.dayStart().getTime() + +$('arTime').value * 60000)); };
  $('arCal').onclick = () => {
    $('arMsg').textContent = $('arMsg').textContent ? '' : 'Hold the phone upright. Orange = Sun path, blue = Moon path, purple = Milky Way core, green dashes = terrain skyline, numbers = hours. If the real Sun or Moon is off its drawn spot, drag sideways to line them up. The slider moves through the day.';
  };
  let dragX = null;
  const cv = $('arCanvas');
  cv.addEventListener('pointerdown', (e) => { dragX = e.clientX; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', (e) => { if (dragX == null) return; offset += (e.clientX - dragX) / cv.clientWidth * hfov(); dragX = e.clientX; });
  cv.addEventListener('pointerup', () => (dragX = null));
}

function hfov() { const cv = $('arCanvas'); return 2 * Math.atan(Math.tan(vfov / 2 * D2R) * cv.clientWidth / cv.clientHeight) / D2R; }

async function start() {
  $('arView').hidden = false;
  $('arMsg').textContent = '';
  // Motion permission (iOS 13+ needs a tap-initiated request).
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') $('arMsg').textContent = 'Motion access was refused, so the overlay can’t follow the phone. You can still drag to look around.';
    }
  } catch { /* desktop */ }
  window.addEventListener('deviceorientationabsolute', onOrient, true);
  window.addEventListener('deviceorientation', onOrient, true);
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    $('arVideo').srcObject = stream;
    await $('arVideo').play().catch(() => {});
  } catch {
    $('arMsg').textContent = 'Camera unavailable here. Showing the sky overlay on its own.';
  }
  const mins = Math.round((ctx.state.date - ctx.dayStart()) / 60000);
  $('arTime').value = Math.max(0, Math.min(1439, mins));
  running = true;
  loop();
}

function stop() {
  running = false;
  cancelAnimationFrame(raf);
  window.removeEventListener('deviceorientationabsolute', onOrient, true);
  window.removeEventListener('deviceorientation', onOrient, true);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  $('arView').hidden = true;
}

function onOrient(e) {
  if (e.type === 'deviceorientation' && e.absolute === false && e.webkitCompassHeading == null && heading != null) return;
  let h = null;
  if (e.webkitCompassHeading != null) h = e.webkitCompassHeading;
  else if (e.alpha != null && (e.absolute || e.type === 'deviceorientationabsolute')) h = 360 - e.alpha;
  if (h != null) heading = h;
  if (e.beta != null) pitch = e.beta - 90;   // phone upright = 0°
  if (e.gamma != null) roll = e.gamma;
}

function buildPaths() {
  const c = ctx.cache, ds = ctx.dayStart();
  const k = ds.getTime() + '|' + ctx.state.red.lat.toFixed(3) + ctx.state.red.lon.toFixed(3);
  if (k === pathsKey) return;
  const de = new Date(ds.getTime() + 864e5);
  const night = new Date(ds.getTime() + 12 * 3600e3);
  paths = {
    sun: astro.sample(ds, de, 10, (t) => astro.bodyPos('Sun', t, c.obs)),
    moon: astro.sample(ds, de, 10, (t) => astro.bodyPos('Moon', t, c.obs)),
    gc: astro.sample(night, new Date(night.getTime() + 864e5), 15, (t) => astro.gcPos(t, c.obs)),
  };
  pathsKey = k;
}

function loop() {
  if (!running) return;
  draw();
  raf = requestAnimationFrame(loop);
}

function draw() {
  const cv = $('arCanvas'), c = ctx.cache;
  if (!c.sun) return;
  const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
  if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  if (!stream) { g.fillStyle = '#0b1020'; g.fillRect(0, 0, W, H); }
  buildPaths();
  const az0 = ((heading ?? c.sun.az) + offset + 360) % 360, alt0 = pitch;
  const a0 = az0 * D2R, h0 = alt0 * D2R;
  const F = [Math.sin(a0) * Math.cos(h0), Math.cos(a0) * Math.cos(h0), Math.sin(h0)];
  const R0 = [Math.cos(a0), -Math.sin(a0), 0];
  const U0 = [R0[1] * F[2] - R0[2] * F[1], R0[2] * F[0] - R0[0] * F[2], R0[0] * F[1] - R0[1] * F[0]];
  const cr = Math.cos(-roll * D2R), sr = Math.sin(-roll * D2R);
  const k = (H / 2) / Math.tan(vfov / 2 * D2R);
  const P = (az, alt) => {
    const a = az * D2R, h = alt * D2R;
    const e = [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)];
    const z = e[0] * F[0] + e[1] * F[1] + e[2] * F[2];
    if (z <= 0.05) return null;
    let x = (e[0] * R0[0] + e[1] * R0[1]) / z, y = (e[0] * U0[0] + e[1] * U0[1] + e[2] * U0[2]) / z;
    const xr = x * cr - y * sr, yr = x * sr + y * cr;
    return [W / 2 + xr * k, H / 2 - yr * k];
  };
  const poly = (pts, color, w, dash) => {
    g.strokeStyle = color; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath();
    let pen = false;
    pts.forEach((p) => { const q = p && P(p.az, p.alt); if (q) { pen ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); pen = true; } else pen = false; });
    g.stroke(); g.setLineDash([]);
  };
  // altitude grid and horizon
  for (let alt = -10; alt <= 80; alt += 10) {
    const pts = []; for (let az = az0 - 90; az <= az0 + 90; az += 3) pts.push({ az, alt });
    poly(pts, alt === 0 ? '#ffffffcc' : '#ffffff30', alt === 0 ? 2 : 1);
  }
  const HZ = ctx.state.horizon;
  if (false && HZ) { const pts = []; for (let az = az0 - 90; az <= az0 + 90; az += 1) pts.push({ az, alt: horizonAt(HZ, az) }); poly(pts, '#7be07b', 1.5, [5, 4]); }
  g.font = '600 13px system-ui'; g.fillStyle = '#fff'; g.textAlign = 'center';
  ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].forEach((n, i) => { const q = P(i * 45, 0); if (q) g.fillText(n, q[0], q[1] + 18); });
  // paths with hour labels
  const hourDots = (pts, color) => {
    g.font = '11px system-ui'; g.fillStyle = color;
    pts.forEach((p) => {
      if (p.t.getTime() % 3600000 !== 0 || p.alt < -2) return;
      const q = P(p.az, p.alt); if (!q) return;
      g.beginPath(); g.arc(q[0], q[1], 3, 0, 7); g.fill();
      g.fillText(ctx.fmtT(p.t).slice(0, 2), q[0], q[1] - 7);
    });
  };
  if (c.sun.alt < -10 && paths.gc) { poly(paths.gc.filter((p) => p.alt > -2), '#c39bff', 2, [6, 4]); }
  poly(paths.sun.filter((p) => p.alt > -2), '#ffb347', 2.5); hourDots(paths.sun, '#ffd28a');
  poly(paths.moon.filter((p) => p.alt > -2), '#9fd3ff', 2); hourDots(paths.moon, '#cfe8ff');
  const body = (p, color, r, label) => { const q = P(p.az, p.alt); if (!q) return; g.fillStyle = color; g.beginPath(); g.arc(q[0], q[1], r, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '600 12px system-ui'; g.fillText(label, q[0], q[1] + r + 14); };
  if (c.sun.alt > -5) body(c.sun, '#ffd23f', 10, 'Sun');
  if (c.moon.alt > -5) body(c.moon, '#eef1f6', 8, 'Moon');
  if (c.gc.alt > -5 && c.sun.alt < -10) body(c.gc, '#d9c2ff', 6, 'Core');
  g.textAlign = 'left';
  $('arInfo').textContent = `${ctx.fmtT(ctx.state.date)} · facing ${az0.toFixed(0)}° · tilt ${alt0.toFixed(0)}°${heading == null ? ' · no compass: drag to look around' : ''}`;
}
