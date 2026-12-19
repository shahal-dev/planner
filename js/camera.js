// Camera & lens: gear picker, presets, field-of-view wedge on the map, and the viewfinder preview.
import { CAMERAS, LENSES, camLabel, lensLabel, fov, npf, rule500, hyperfocal } from './gear.js';
import * as geo from './geo.js';
import * as astro from './astro.js';
import { horizonAt } from './terrain.js';
import * as deepsky from './deepsky.js';
import * as milkyway from './milkyway.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const D2R = Math.PI / 180;
const APERTURES = [1.2, 1.4, 1.8, 2, 2.8, 3.5, 4, 4.5, 5.6, 6.3, 8, 11, 16, 22];

let ctx;            // { state, cache, map, store, persist, refresh, fmtAz }
const g = () => ctx.state.gear;

export const defaults = {
  cam: CAMERAS.find((c) => c[1] === 'α7 IV'),
  lens: LENSES.find((l) => l[1] === 'FE 24–70 mm f/2.8 GM II'),
  focal: 50, aperture: 2.8, orient: 'landscape',
  aim: 'subject', aimAz: 0, aimAlt: 5, autoTilt: true,
  showFov: true, viewfinder: true, subjectW: 20,
};

// ---------- Derived numbers ----------
export function optics() {
  const s = g();
  const [, , sw, sh, px] = s.cam;
  const w = s.orient === 'portrait' ? sh : sw, h = s.orient === 'portrait' ? sw : sh;
  const hfov = fov(w, s.focal), vfov = fov(h, s.focal);
  const crop = Math.hypot(36, 24) / Math.hypot(sw, sh);
  const pitch = sw * 1000 / px;
  return { w, h, hfov, vfov, crop, pitch };
}

// Where the camera points: azimuth and tilt (altitude of the frame centre).
export function aim() {
  const s = g(), st = ctx.state, c = ctx.cache;
  let az = s.aimAz, alt = s.aimAlt;
  if (s.aim === 'sun') { az = c.sun.az; alt = c.sun.alt; }
  else if (s.aim === 'moon') { az = c.moon.az; alt = c.moon.alt; }
  else if (s.aim === 'core') { az = c.gc.az; alt = Math.max(c.gc.alt, 5); }
  else if (s.aim === 'target') {
    const o = target();
    if (o) { const p = astro.fixedPos(o.ra / 15, o.dec, st.date, c.obs); az = p.az; alt = p.alt; }
  }
  else if (s.aim === 'subject' && st.black) {
    const sub = subject();
    az = sub.az;
    alt = s.autoTilt ? (sub.base + sub.top) / 2 : s.aimAlt;
  }
  return { az, alt };
}

export function target() {
  const i = ctx.state.target;
  return i != null ? deepsky.get(i) : null;
}

export function subject() {
  const st = ctx.state;
  if (!st.black) return null;
  const d = geo.distance(st.red, st.black);
  const h1 = st.hRed.ground + st.hRed.offset;
  return {
    d, az: geo.bearing(st.red, st.black),
    base: geo.elevationAngle(h1, st.hBlack.ground, d),
    top: geo.elevationAngle(h1, st.hBlack.ground + st.hBlack.offset, d),
    halfW: Math.atan(g().subjectW / 2 / d) / D2R,
  };
}

// ---------- Gear card ----------
function allCams() { return CAMERAS.concat(ctx.store.get('customCams', [])); }
function allLenses() { return LENSES.concat(ctx.store.get('customLenses', [])); }
const same = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];

function grouped(list, label, sel) {
  const groups = {};
  list.forEach((x, i) => (groups[x[0]] ||= []).push(`<option value="${i}" ${same(x, sel) ? 'selected' : ''}>${esc(label(x).replace(x[0] + ' ', ''))}</option>`));
  return Object.entries(groups).map(([k, v]) => `<optgroup label="${esc(k)}">${v.join('')}</optgroup>`).join('');
}

export function renderCard() {
  const s = g();
  const presets = ctx.store.get('presets', []);
  const el = $('gearCard');
  el.innerHTML = `
    <label>Camera <select id="gCam">${grouped(allCams(), camLabel, s.cam)}</select></label>
    <label>Lens <select id="gLens">${grouped(allLenses(), lensLabel, s.lens)}</select></label>
    <label>Focal length <span class="focal"><input id="gFocal" type="range" min="${s.lens[2]}" max="${s.lens[3]}" step="1" value="${s.focal}" ${s.lens[2] === s.lens[3] ? 'disabled' : ''}><b id="gFocalV">${s.focal} mm</b></span></label>
    <label>Aperture <select id="gAp">${APERTURES.filter((a) => a >= s.lens[4] - 0.01).map((a) => `<option ${a === s.aperture ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
    <div class="seg" role="group" aria-label="Orientation">
      <button data-or="landscape" class="${s.orient === 'landscape' ? 'on' : ''}">Landscape</button>
      <button data-or="portrait" class="${s.orient === 'portrait' ? 'on' : ''}">Portrait</button>
    </div>
    <label>Point camera at <select id="gAim">
      ${[['subject', 'Subject (Black Pin)'], ['core', 'Milky Way core'], ['moon', 'Moon'], ['sun', 'Sun'], ['target', 'Deep-sky target'], ['manual', 'Direction I set']].map(([v, t]) => `<option value="${v}" ${s.aim === v ? 'selected' : ''}>${t}</option>`).join('')}
    </select></label>
    <div id="gManual" ${s.aim === 'manual' ? '' : 'hidden'}><label>Azimuth ° <input id="gAz" type="number" step="0.5" value="${s.aimAz}" inputmode="decimal"></label></div>
    ${s.aim === 'target' ? `<p class="sub">${target() ? esc(deepsky.title(target())) : 'Pick a target in Deep sky.'}</p>` : ''}
    <div id="gTiltRow" ${['sun', 'moon', 'target', 'core'].includes(s.aim) ? 'hidden' : ''}>
      <label>Tilt ° (frame centre) <input id="gAlt" type="number" step="0.5" value="${s.aimAlt}" inputmode="decimal"></label>
      <label class="chk"><input type="checkbox" id="gAuto" ${s.autoTilt ? 'checked' : ''}> Auto-tilt to the subject</label>
    </div>
    <label>Subject width (m) <input id="gSubW" type="number" min="1" step="1" value="${s.subjectW}" inputmode="decimal"></label>
    <label class="chk"><input type="checkbox" id="gShow" ${s.showFov ? 'checked' : ''}> Show field of view on map</label>
    <label class="chk"><input type="checkbox" id="gVf" ${s.viewfinder ? 'checked' : ''}> Show viewfinder preview</label>
    <dl class="kv" id="gOut"></dl>
    <div class="row">
      <select id="gPreset" aria-label="Presets"><option value="">Presets…</option>${presets.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('')}</select>
      <button id="gPresetSave">Save preset</button>
      <button id="gPresetDel" aria-label="Delete selected preset">Delete</button>
    </div>
    <details class="custom"><summary>Add my own camera or lens</summary>
      <div class="grid2">
        <label>Camera name <input id="cName" placeholder="e.g. Canon 600D"></label>
        <label>Pixels across <input id="cPx" type="number" placeholder="5184" inputmode="numeric"></label>
        <label>Sensor width mm <input id="cW" type="number" step="0.1" placeholder="22.3" inputmode="decimal"></label>
        <label>Sensor height mm <input id="cH" type="number" step="0.1" placeholder="14.9" inputmode="decimal"></label>
      </div>
      <div class="row"><button id="cAdd">Add camera</button></div>
      <div class="grid2">
        <label>Lens name <input id="lName" placeholder="e.g. Tokina 11–16"></label>
        <label>Widest f/ <input id="lAp" type="number" step="0.1" placeholder="2.8" inputmode="decimal"></label>
        <label>Min focal mm <input id="lMin" type="number" placeholder="11" inputmode="decimal"></label>
        <label>Max focal mm <input id="lMax" type="number" placeholder="16" inputmode="decimal"></label>
      </div>
      <div class="row"><button id="lAdd">Add lens</button></div>
    </details>`;
  bindCard();
  updateOutputs();
}

function changed(rerender) {
  ctx.persist();
  if (rerender) renderCard(); else updateOutputs();
  drawFov();
  drawViewfinder();
}

function bindCard() {
  const s = g();
  $('gCam').onchange = (e) => { s.cam = allCams()[+e.target.value]; changed(false); };
  $('gLens').onchange = (e) => {
    s.lens = allLenses()[+e.target.value];
    s.focal = Math.min(s.lens[3], Math.max(s.lens[2], s.focal));
    if (s.aperture < s.lens[4]) s.aperture = APERTURES.find((a) => a >= s.lens[4] - 0.01);
    changed(true);
  };
  $('gFocal').oninput = (e) => { s.focal = +e.target.value; $('gFocalV').textContent = s.focal + ' mm'; changed(false); };
  $('gAp').onchange = (e) => { s.aperture = +e.target.value; changed(false); };
  document.querySelectorAll('#gearCard [data-or]').forEach((b) => (b.onclick = () => { s.orient = b.dataset.or; changed(true); }));
  $('gAim').onchange = (e) => {
    s.aim = e.target.value;
    if (s.aim === 'manual') { const a = aim(); s.aimAz = +a.az.toFixed(1); }
    if (s.aim === 'subject' && !ctx.state.black) ctx.toast('Place the Black Pin (subject) to aim at it.');
    changed(true);
  };
  const num = (id, fn) => ($(id).onchange = (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { fn(v); changed(false); } });
  num('gAz', (v) => (s.aimAz = ((v % 360) + 360) % 360));
  num('gAlt', (v) => { s.aimAlt = v; s.autoTilt = false; $('gAuto').checked = false; });
  num('gSubW', (v) => (s.subjectW = Math.max(0.1, v)));
  $('gAuto').onchange = (e) => { s.autoTilt = e.target.checked; changed(false); };
  $('gShow').onchange = (e) => { s.showFov = e.target.checked; changed(false); };
  $('gVf').onchange = (e) => { s.viewfinder = e.target.checked; changed(false); };

  $('gPreset').onchange = (e) => {
    const p = ctx.store.get('presets', [])[+e.target.value];
    if (!p) return;
    Object.assign(s, { cam: p.cam, lens: p.lens, focal: p.focal, aperture: p.aperture, orient: p.orient });
    changed(true);
    ctx.toast(`Loaded “${p.name}”`);
  };
  $('gPresetSave').onclick = () => {
    const name = `${s.cam[1]} + ${s.focal} mm f/${s.aperture}`;
    const presets = ctx.store.get('presets', []);
    presets.unshift({ name, cam: s.cam, lens: s.lens, focal: s.focal, aperture: s.aperture, orient: s.orient });
    ctx.store.set('presets', presets.slice(0, 30));
    renderCard(); ctx.toast('Preset saved');
  };
  $('gPresetDel').onclick = () => {
    const i = $('gPreset').value;
    if (i === '') { ctx.toast('Pick a preset to delete first.'); return; }
    const presets = ctx.store.get('presets', []); presets.splice(+i, 1); ctx.store.set('presets', presets); renderCard();
  };
  $('cAdd').onclick = () => {
    const name = $('cName').value.trim(), w = +$('cW').value, h = +$('cH').value, px = +$('cPx').value || 6000;
    if (!name || !(w > 0) || !(h > 0)) { ctx.toast('Enter a name and sensor width and height.'); return; }
    const cam = ['My gear', name, w, h, px];
    ctx.store.set('customCams', ctx.store.get('customCams', []).concat([cam]));
    s.cam = cam; changed(true); ctx.toast('Camera added');
  };
  $('lAdd').onclick = () => {
    const name = $('lName').value.trim(), mn = +$('lMin').value, mx = +$('lMax').value || mn, ap = +$('lAp').value || 2.8;
    if (!name || !(mn > 0) || mx < mn) { ctx.toast('Enter a name and focal length.'); return; }
    const lens = ['My gear', name, mn, mx, ap];
    ctx.store.set('customLenses', ctx.store.get('customLenses', []).concat([lens]));
    s.lens = lens; s.focal = mn; s.aperture = APERTURES.find((a) => a >= ap - 0.01) || ap; changed(true); ctx.toast('Lens added');
  };
}

function renderSummary() {
  const s = g(), o = optics(), c = ctx.cache, el = $('camSum');
  if (!el) return;
  const aimTxt = { subject: 'the subject', core: 'the Milky Way core', moon: 'the Moon', sun: 'the Sun', manual: 'a set direction', target: target() ? target().label : 'a deep-sky target' }[s.aim];
  const moonPct = c.moonI ? c.moonI.diamDeg / o.hfov * 100 : 0;
  el.innerHTML = `
    <h3><span class="sw" style="background:#ff3b3b"></span>Camera</h3>
    <div class="big">${esc(s.cam[1])} · ${s.focal} mm</div>
    <div class="sub">${esc(s.lens[1])} · f/${s.aperture} · ${s.orient}</div>
    <dl class="kv" style="margin-top:6px">
      <dt>Field of view</dt><dd>${o.hfov.toFixed(1)}° × ${o.vfov.toFixed(1)}°</dd>
      <dt>Pointing at</dt><dd>${aimTxt}</dd>
      <dt>Moon fills</dt><dd>${moonPct.toFixed(1)}% of width</dd>
      <dt>Stars sharp up to</dt><dd>${npf(s.aperture, s.focal, o.pitch).toFixed(1)} s</dd>
    </dl>
    <div class="row"><button type="button" class="primary grow" data-open-cam>Change camera and lens</button></div>`;
  el.querySelector('[data-open-cam]').onclick = openCam;
}

export function openCam() { renderCard(); $('dlgCam').showModal(); }

function updateOutputs() {
  renderSummary();
  if (!$('dlgCam').open && $('gOut') && $('gOut').childElementCount) return;
  const s = g(), o = optics(), sub = subject();
  const c = ctx.cache;
  const moonPct = c.moonI ? c.moonI.diamDeg / o.hfov * 100 : 0;
  const n = npf(s.aperture, s.focal, o.pitch);
  const r5 = rule500(s.focal, o.crop);
  const H = hyperfocal(s.focal, s.aperture, s.cam[2], s.cam[3]);
  const rows = [
    ['Field of view', `${o.hfov.toFixed(1)}° × ${o.vfov.toFixed(1)}°`],
    ['Equivalent focal', `${(s.focal * o.crop).toFixed(0)} mm (crop ${o.crop.toFixed(2)}×)`],
  ];
  if (sub) rows.push(['Frame width at subject', geo.fmtDist(2 * sub.d * Math.tan(o.hfov / 2 * D2R))]);
  rows.push(
    ['Moon fills', `${moonPct.toFixed(1)}% of frame width`],
    ['Stars sharp up to', `${n.toFixed(1)} s (NPF) · ${r5.toFixed(0)} s (500 rule)`],
    ['Hyperfocal distance', `${H < 10 ? H.toFixed(1) : H.toFixed(0)} m (sharp from ${(H / 2).toFixed(1)} m)`],
  );
  $('gOut').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
}

// ---------- Field of view wedge on the map ----------
export function drawFov(L) {
  const map = ctx.map;
  if (!map || !map.getSource('fov')) return;
  const s = g();
  if (!s.showFov || (s.aim === 'subject' && !ctx.state.black)) {
    map.getSource('fov').setData({ type: 'FeatureCollection', features: [] });
    return;
  }
  L = L || ctx.lineLength();
  const { az } = aim(), o = optics(), r = ctx.state.red;
  const ring = [[r.lon, r.lat]];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const p = geo.destination(r, az - o.hfov / 2 + o.hfov * i / n, L);
    ring.push([p.lon, p.lat]);
  }
  ring.push([r.lon, r.lat]);
  const centre = geo.line(r, az, L, 2);
  map.getSource('fov').setData({ type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { k: 'wedge' }, geometry: { type: 'Polygon', coordinates: [ring] } },
    { type: 'Feature', properties: { k: 'axis' }, geometry: { type: 'LineString', coordinates: centre } },
  ] });
}

// ---------- Viewfinder ----------
// Rectilinear (gnomonic) projection of a sky/ground direction into the frame.
function projector(W, H) {
  const { az, alt } = aim(), o = optics();
  const a0 = az * D2R, h0 = alt * D2R;
  const F = [Math.sin(a0) * Math.cos(h0), Math.cos(a0) * Math.cos(h0), Math.sin(h0)];
  const R = [Math.cos(a0), -Math.sin(a0), 0];
  const U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
  const kx = (W / 2) / Math.tan(o.hfov / 2 * D2R), ky = (H / 2) / Math.tan(o.vfov / 2 * D2R);
  const proj = (azd, altd) => {
    const a = azd * D2R, h = altd * D2R;
    const e = [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)];
    const z = e[0] * F[0] + e[1] * F[1] + e[2] * F[2];
    if (z <= 0.01) return null;
    const x = (e[0] * R[0] + e[1] * R[1] + e[2] * R[2]) / z;
    const y = (e[0] * U[0] + e[1] * U[1] + e[2] * U[2]) / z;
    return [W / 2 + x * kx, H / 2 - y * ky];
  };
  proj.pxPerDeg = kx * D2R;
  return proj;
}

function skyTop(sunAlt) {
  if (sunAlt >= 6) return ['#2f6fb3', '#9cc8ea'];
  if (sunAlt >= -4) return ['#3b4f7a', '#f2a65a'];
  if (sunAlt >= -6) return ['#14244a', '#3d5f9e'];
  if (sunAlt >= -12) return ['#0b142c', '#1f3462'];
  if (sunAlt >= -18) return ['#070b18', '#121c38'];
  return ['#03050b', '#0a0f1e'];
}

function moonPath(angle, r) {
  const k = Math.cos(angle * D2R), waxing = angle < 180, rx = Math.abs(k) * r;
  const so = waxing ? 1 : 0, si = k > 0 ? (waxing ? 0 : 1) : (waxing ? 1 : 0);
  return new Path2D(`M0,${-r} A${r},${r} 0 0 ${so} 0,${r} A${rx},${r} 0 0 ${si} 0,${-r}Z`);
}

export function drawViewfinder() {
  const box = $('vf'), cv = $('vfCanvas');
  const s = g();
  const hidden = !s.viewfinder || (s.aim === 'subject' && !ctx.state.black) || (s.aim === 'target' && !target());
  box.hidden = hidden;
  if (hidden || !ctx.cache.sun) return;
  const o = optics();
  let W, H;
  if (box.classList.contains('docked')) {
    // Phone dock: the frame keeps the dock's height; its width follows the sensor shape.
    H = box.clientHeight || 128; W = Math.round(H * o.w / o.h);
    const room = box.parentElement ? box.parentElement.clientWidth : W;
    if (W > room) { W = room; H = Math.round(W * o.h / o.w); }
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
  } else {
    cv.style.width = '';
    W = cv.clientWidth; H = Math.round(W * o.h / o.w);
    cv.style.height = H + 'px';
  }
  const dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  const x = cv.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const P = projector(W, H), c = ctx.cache, { az: aAz } = aim();
  const azRange = [aAz - o.hfov / 2 - 5, aAz + o.hfov / 2 + 5];

  // sky
  const [top, low] = skyTop(c.sun.alt);
  const hz = P(aAz, 0);
  const grad = x.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, top); grad.addColorStop(1, low);
  x.fillStyle = grad; x.fillRect(0, 0, W, H);

  // Milky Way band (true scale for the lens)
  const gcq = milkyway.draw(x, P, P.pxPerDeg, ctx.state.date, c.obs, { sunAlt: c.sun.alt, moonAlt: c.moon.alt, moonIllum: c.moonI.illum }, W, H);
  if (gcq && c.sun.alt < -12) {
    x.fillStyle = '#e8dcff'; x.font = '600 10.5px system-ui'; x.textBaseline = 'middle';
    x.fillText('Milky Way core', gcq[0] + 8, gcq[1]);
  }

  // Sun
  const sunP = P(c.sun.az, c.sun.alt);
  if (sunP && c.sun.alt > -1) {
    const r = Math.max(2, astro.SUN_DIAM_DEG / 2 * P.pxPerDeg);
    const rg = x.createRadialGradient(sunP[0], sunP[1], r * 0.5, sunP[0], sunP[1], r * 6 + 20);
    rg.addColorStop(0, '#fff2c0dd'); rg.addColorStop(1, '#ffb34700');
    x.fillStyle = rg; x.beginPath(); x.arc(sunP[0], sunP[1], r * 6 + 20, 0, 7); x.fill();
    x.fillStyle = '#fff6d8'; x.beginPath(); x.arc(sunP[0], sunP[1], r, 0, 7); x.fill();
  }
  // Moon
  const moonP = P(c.moon.az, c.moon.alt);
  if (moonP && c.moon.alt > -1) {
    const r = Math.max(2.5, c.moonI.diamDeg / 2 * P.pxPerDeg);
    x.save(); x.translate(moonP[0], moonP[1]);
    x.fillStyle = '#2a2f3a'; x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill();
    x.fillStyle = '#eef1f6'; x.fill(moonPath(c.moonI.angle, r));
    x.restore();
  }

  // Deep-sky target outline at true size
  const tg = s.aim === 'target' ? target() : null;
  if (tg) {
    const tp = astro.fixedPos(tg.ra / 15, tg.dec, ctx.state.date, c.obs);
    const q = P(tp.az, tp.alt);
    if (q) {
      const rx = Math.max(3, (tg.maj || 2) / 120 * P.pxPerDeg), ry = Math.max(3, (tg.min || tg.maj || 2) / 120 * P.pxPerDeg);
      x.strokeStyle = '#d9c2ff'; x.lineWidth = 1.5; x.setLineDash([4, 3]);
      x.beginPath(); x.ellipse(q[0], q[1], rx, ry, 0, 0, 7); x.stroke(); x.setLineDash([]);
      x.fillStyle = '#e6d6ff'; x.font = '600 11px system-ui'; x.textBaseline = 'middle';
      x.fillText(tg.label, q[0] + rx + 4, q[1]);
    }
  }

  // Planets
  (c.planets || []).forEach((pl) => {
    if (pl.alt < 0 || pl.mag == null || pl.mag > 6) return;
    const q = P(pl.az, pl.alt);
    if (!q || q[0] < 0 || q[0] > W || q[1] < 0 || q[1] > H) return;
    x.fillStyle = '#fff3d6'; x.beginPath(); x.arc(q[0], q[1], Math.max(1.5, 3 - pl.mag * 0.4), 0, 7); x.fill();
    x.font = '10px system-ui'; x.fillStyle = '#ffe7b0'; x.textBaseline = 'middle'; x.fillText(pl.name, q[0] + 5, q[1]);
  });

  // Ground below the horizon
  x.fillStyle = '#16170f';
  x.beginPath();
  let first = true;
  for (let a = azRange[0]; a <= azRange[1]; a += 0.5) {
    const p = P(a, 0); if (!p) continue;
    first ? x.moveTo(p[0], p[1]) : x.lineTo(p[0], p[1]); first = false;
  }
  x.lineTo(W + 10, H + 10); x.lineTo(-10, H + 10); x.closePath(); x.fill();
  if (hz) { x.strokeStyle = '#ffffff40'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, hz[1]); x.lineTo(W, hz[1]); x.stroke(); }

  // Subject silhouette
  const sub = subject();
  if (sub) {
    const a = P(sub.az - sub.halfW, sub.top), b = P(sub.az + sub.halfW, sub.base);
    if (a && b) {
      // Semi-transparent block: you can see what passes behind the subject. Its real outline isn't known.
      x.fillStyle = '#05060a99'; x.strokeStyle = '#ffffffc0'; x.lineWidth = 1; x.setLineDash([3, 2]);
      x.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
      x.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); x.setLineDash([]);
      x.fillStyle = '#ffffffd0'; x.font = '10px system-ui'; x.textBaseline = 'bottom';
      x.fillText('subject', a[0], a[1] - 2);
    }
  }

  // Thirds grid and labels
  x.strokeStyle = '#ffffff30'; x.lineWidth = 1;
  for (const f of [1 / 3, 2 / 3]) {
    x.beginPath(); x.moveTo(W * f, 0); x.lineTo(W * f, H); x.stroke();
    x.beginPath(); x.moveTo(0, H * f); x.lineTo(W, H * f); x.stroke();
  }
  x.fillStyle = '#fff'; x.font = '600 11px system-ui'; x.textBaseline = 'top';
  x.fillText(`${s.focal} mm · ${o.hfov.toFixed(0)}°×${o.vfov.toFixed(0)}°`, 6, 5);
  x.textBaseline = 'bottom'; x.font = '11px system-ui';
  const ff = (v) => ((v % 360) + 360) % 360;
  x.fillText(`${ff(aAz - o.hfov / 2).toFixed(0)}°`, 6, H - 4);
  const rt = `${ff(aAz + o.hfov / 2).toFixed(0)}°`;
  x.fillText(rt, W - 6 - x.measureText(rt).width, H - 4);
  const notes = [];
  if (c.moon.alt > -1 && !moonP) notes.push('Moon out of frame');
  else if (c.moon.alt > -1 && (moonP[0] < 0 || moonP[0] > W || moonP[1] < 0 || moonP[1] > H)) notes.push('Moon out of frame');
  if (c.moon.alt <= -1) notes.push('Moon below horizon');
  $('vfNote').textContent = notes.join(' · ');
}

export function init(c) {
  ctx = c;
  const st = ctx.state;
  st.gear = Object.assign({}, defaults, st.gear || {});
  ctx.map.on('load', () => {
    ctx.map.addSource('fov', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    ctx.map.addLayer({ id: 'fov-fill', type: 'fill', source: 'fov', filter: ['==', ['get', 'k'], 'wedge'],
      paint: { 'fill-color': '#ff3b3b', 'fill-opacity': 0.13 } }, 'lines-glow');
    ctx.map.addLayer({ id: 'fov-line', type: 'line', source: 'fov',
      paint: { 'line-color': '#ff6b6b', 'line-width': ['match', ['get', 'k'], 'axis', 1, 1.5], 'line-opacity': 0.9,
        'line-dasharray': [3, 2] } }, 'lines-glow');
    drawFov();
  });
  $('vf').onclick = () => {
    const v = $('vf');
    if (v.classList.contains('docked')) {        // phone: pop the small frame out over the map
      v.classList.replace('docked', 'popped'); v.classList.add('big');
      document.querySelector('.mapwrap').appendChild(v);
    } else if (v.classList.contains('popped')) { // and tuck it back into the dock
      v.classList.remove('popped', 'big'); v.classList.add('docked');
      $('peekVf').prepend(v);
    } else v.classList.toggle('big');
    drawViewfinder();
  };
  $('btnCam').onclick = openCam;
  $('camClose').onclick = () => $('dlgCam').close();
  new ResizeObserver(() => drawViewfinder()).observe($('vf'));
  renderCard();
}

export function update() {
  updateOutputs();
  drawFov();
  drawViewfinder();
}
