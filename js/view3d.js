// Photorealistic 3D view: Google Photorealistic 3D Tiles in CesiumJS, seen from the camera pin
// through the chosen lens, with the real Sun, Moon and stars for the chosen time.
// Needs the user's own Google Maps Platform API key (Map Tiles API), kept in this browser only.
import * as astro from './astro.js';
import * as geo from './geo.js';

const CESIUM = 'https://cdn.jsdelivr.net/npm/cesium@1.147.0/Build/Cesium/';
const KEY = 'pp.googleKey';
const $ = (id) => document.getElementById(id);
const D2R = Math.PI / 180;

let ctx, viewer = null, tileset = null, loading = null, mode = 'camera';
let view = { az: 0, alt: 5 }, camH = null, darkK = 1, groundMsg = '';

function getKey() { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } }
function setKey(k) { try { k ? localStorage.setItem(KEY, k) : localStorage.removeItem(KEY); } catch { /* */ } }

function loadCesium() {
  if (window.Cesium) return Promise.resolve();
  if (loading) return loading;
  window.CESIUM_BASE_URL = CESIUM;
  loading = new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = CESIUM + 'Widgets/widgets.css';
    document.head.appendChild(css);
    const s = document.createElement('script'); s.src = CESIUM + 'Cesium.js';
    s.onload = res; s.onerror = () => rej(new Error('Could not load CesiumJS'));
    document.head.appendChild(s);
  });
  return loading;
}

export function init(c) {
  ctx = c;
  $('btnReal3d').onclick = open;
  $('r3Close').onclick = close;
  $('r3KeySave').onclick = () => {
    const k = $('r3Key').value.trim();
    if (!k) return;
    setKey(k); $('r3Key').value = '';
    start();
  };
  $('r3KeyForget').onclick = () => { setKey(''); destroy(); showSetup(); };
  $('r3Time').oninput = () => {
    ctx.setDate(new Date(ctx.dayStart().getTime() + +$('r3Time').value * 60000));
    setTimeout(syncClock, 40);
  };
  document.querySelectorAll('#r3 [data-aim]').forEach((b) => (b.onclick = () => aimAt(b.dataset.aim)));
  $('r3Mode').onclick = () => setMode(mode === 'camera' ? 'fly' : 'camera');
  const box = $('r3Box');
  let drag = null;
  box.addEventListener('pointerdown', (e) => { if (mode !== 'camera') return; drag = { x: e.clientX, y: e.clientY }; box.setPointerCapture(e.pointerId); });
  box.addEventListener('pointermove', (e) => {
    if (!drag || mode !== 'camera') return;
    const k = degPerPx();
    view.az = (view.az - (e.clientX - drag.x) * k + 360) % 360;
    view.alt = Math.max(-60, Math.min(89, view.alt + (e.clientY - drag.y) * k));
    drag = { x: e.clientX, y: e.clientY };
    placeCamera();
  });
  box.addEventListener('pointerup', () => (drag = null));
  box.addEventListener('wheel', (e) => {
    if (mode !== 'camera') return;
    e.preventDefault();
    const g = ctx.state.gear, L = g.lens;
    g.focal = Math.round(Math.max(L[2], Math.min(L[3], g.focal * (e.deltaY > 0 ? 0.92 : 1.08))));
    ctx.persist(); placeCamera();
  }, { passive: false });
  new ResizeObserver(() => viewer && placeCamera()).observe(box);
}

function showSetup(keepStatus) {
  $('r3Setup').hidden = false;
  if (!keepStatus) $('r3Status').textContent = '';
}

async function open() {
  $('r3').hidden = false;
  const mins = Math.round((ctx.state.date - ctx.dayStart()) / 60000);
  $('r3Time').value = Math.max(0, Math.min(1439, mins));
  const a = ctx.aim();
  view = { az: a.az, alt: a.alt };
  if (!getKey()) { showSetup(); return; }
  start();
}

function close() {
  $('r3').hidden = true;
  if (viewer) viewer.useDefaultRenderLoop = false;
}

function destroy() {
  if (viewer) { viewer.destroy(); viewer = null; tileset = null; camH = null; }
}

async function start() {
  $('r3Setup').hidden = true;
  $('r3Status').textContent = 'Loading 3D engine…';
  try {
    await loadCesium();
  } catch (e) {
    $('r3Status').textContent = 'Could not load the 3D engine. Check your connection.';
    return;
  }
  const C = window.Cesium;
  if (!viewer) {
    viewer = new C.Viewer('r3Box', {
      baseLayer: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
      navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false, infoBox: false,
      selectionIndicator: false, globe: false, requestRenderMode: false,
    });
    viewer.scene.skyAtmosphere.show = true;
    viewer.scene.sun.show = true;
    viewer.scene.moon.show = true;
    viewer.clock.shouldAnimate = false;
    // Darken the (pre-lit) photo meshes at dusk and night; the sky is drawn by Cesium for the real time.
    viewer.scene.postProcessStages.add(new C.PostProcessStage({
      fragmentShader: `
        uniform sampler2D colorTexture;
        uniform sampler2D depthTexture;
        uniform float k;
        uniform vec3 tint;
        in vec2 v_textureCoordinates;
        void main() {
          vec4 c = texture(colorTexture, v_textureCoordinates);
          float d = czm_readDepth(depthTexture, v_textureCoordinates);
          if (d < 1.0) c.rgb = c.rgb * k * tint;
          out_FragColor = c;
        }`,
      uniforms: { k: () => darkK, tint: () => tint() },
    }));
    viewer.scene.postRender.addEventListener(overlay);
    try {
      C.GoogleMaps.defaultApiKey = getKey();
      tileset = await C.createGooglePhotorealistic3DTileset();
      viewer.scene.primitives.add(tileset);
      tileset.tileFailed.addEventListener(() => {
        $('r3Status').textContent = 'Google refused some 3D tiles. Check that the Map Tiles API is enabled for your key.';
      });
    } catch (e) {
      $('r3Status').textContent = 'Google 3D tiles could not load with this key. Check the key and that the Map Tiles API is enabled.';
      showSetup(true);
      viewer.useDefaultRenderLoop = true;
      placeCamera();
      return;
    }
  }
  viewer.useDefaultRenderLoop = true;
  setMode('camera');
  syncClock();
  camH = null;
  placeCamera();
  await groundHeight();
  placeCamera();
}

// Height of the 3D surface at the camera pin (tiles use ellipsoid heights, not sea level).
async function groundHeight() {
  const C = window.Cesium, r = ctx.state.red;
  $('r3Status').textContent = 'Finding the ground at the camera pin…';
  camH = (ctx.state.hRed.ground || 0) + 30; // rough start while tiles load
  placeCamera();
  try {
    const carto = [C.Cartographic.fromDegrees(r.lon, r.lat)];
    const res = await Promise.race([
      viewer.scene.sampleHeightMostDetailed(carto),
      new Promise((ok) => setTimeout(() => ok(null), 15000)),
    ]);
    if (res && Number.isFinite(res[0].height)) {
      camH = res[0].height + ctx.state.hRed.offset;
      groundMsg = '';
    } else groundMsg = 'Ground height not found yet; the camera may be a little high.';
  } catch { groundMsg = 'Ground height not found yet; the camera may be a little high.'; }
  $('r3Status').textContent = groundMsg;
}

function tint() {
  const s = ctx.cache.sun.alt;
  if (s >= 6) return new window.Cesium.Cartesian3(1, 1, 1);
  if (s >= -4) return new window.Cesium.Cartesian3(1.05, 0.85, 0.7);
  return new window.Cesium.Cartesian3(0.75, 0.85, 1.1);
}

function syncClock() {
  const C = window.Cesium;
  if (!viewer) return;
  viewer.clock.currentTime = C.JulianDate.fromDate(ctx.state.date);
  const s = ctx.cache.sun.alt;
  darkK = s >= 6 ? 1 : s >= -4 ? 0.8 : s >= -6 ? 0.45 : s >= -12 ? 0.22 : 0.1;
  const dt = luxon.DateTime.fromJSDate(ctx.state.date, { zone: ctx.state.zone });
  $('r3When').textContent = dt.toFormat('ccc d LLL yyyy, HH:mm');
}

function frame() {
  const box = $('r3Box'), o = ctx.optics();
  const W = box.clientWidth, H = box.clientHeight, a = o.w / o.h;
  const fh = Math.min(H * 0.84, W * 0.9 / a), fw = fh * a;
  const k = (fw / 2) / Math.tan(o.hfov / 2 * D2R);
  return { W, H, fw, fh, k, o };
}
function degPerPx() { return 1 / frame().k / D2R; }

function placeCamera() {
  if (!viewer || mode !== 'camera') return;
  const C = window.Cesium, r = ctx.state.red, f = frame();
  const fov = f.W >= f.H ? 2 * Math.atan((f.W / 2) / f.k) : 2 * Math.atan((f.H / 2) / f.k);
  viewer.camera.frustum.fov = Math.min(fov, 3.0);
  viewer.camera.setView({
    destination: C.Cartesian3.fromDegrees(r.lon, r.lat, camH ?? (ctx.state.hRed.ground + 30)),
    orientation: { heading: view.az * D2R, pitch: view.alt * D2R, roll: 0 },
  });
  $('r3Info').textContent = `${ctx.state.gear.focal} mm · facing ${view.az.toFixed(0)}° ${geo.compass(view.az)} · tilt ${view.alt.toFixed(1)}°`;
}

function setMode(m) {
  mode = m;
  if (!viewer) return;
  viewer.scene.screenSpaceCameraController.enableInputs = m === 'fly';
  $('r3Mode').textContent = m === 'camera' ? 'Fly around' : 'Back to camera';
  $('r3Frame').hidden = m !== 'camera';
  if (m === 'camera') placeCamera();
}

function aimAt(what) {
  const c = ctx.cache, st = ctx.state;
  let p = null;
  if (what === 'subject' && st.black) {
    const d = geo.distance(st.red, st.black);
    const h1 = st.hRed.ground + st.hRed.offset;
    const top = geo.elevationAngle(h1, st.hBlack.ground + st.hBlack.offset, d), base = geo.elevationAngle(h1, st.hBlack.ground, d);
    p = { az: geo.bearing(st.red, st.black), alt: (top + base) / 2 };
  } else if (what === 'moon') p = c.moon;
  else if (what === 'sun') p = c.sun;
  else if (what === 'core') p = c.gc;
  else if (what === 'target') { const a = ctx.aim(); if (st.gear.aim === 'target') p = a; }
  if (!p) { ctx.toast(what === 'subject' ? 'Place the Black Pin first.' : 'Pick a deep-sky target first.'); return; }
  view = { az: p.az, alt: p.alt };
  setMode('camera');
}

// Frame, labels for Sun / Moon / core / subject drawn over the 3D view.
function overlay() {
  if (!viewer || $('r3').hidden) return;
  const cv = $('r3Frame'), C = window.Cesium;
  const f = frame(), dpr = window.devicePixelRatio || 1;
  if (cv.width !== f.W * dpr || cv.height !== f.H * dpr) { cv.width = f.W * dpr; cv.height = f.H * dpr; }
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, f.W, f.H);
  const x0 = (f.W - f.fw) / 2, y0 = (f.H - f.fh) / 2;
  g.fillStyle = '#000000a0';
  g.fillRect(0, 0, f.W, y0); g.fillRect(0, y0 + f.fh, f.W, f.H - y0 - f.fh);
  g.fillRect(0, y0, x0, f.fh); g.fillRect(x0 + f.fw, y0, f.W - x0 - f.fw, f.fh);
  g.strokeStyle = '#ffffffb0'; g.lineWidth = 1.5; g.strokeRect(x0, y0, f.fw, f.fh);
  g.strokeStyle = '#ffffff30'; g.lineWidth = 1;
  for (const t of [1 / 3, 2 / 3]) {
    g.beginPath(); g.moveTo(x0 + f.fw * t, y0); g.lineTo(x0 + f.fw * t, y0 + f.fh); g.stroke();
    g.beginPath(); g.moveTo(x0, y0 + f.fh * t); g.lineTo(x0 + f.fw, y0 + f.fh * t); g.stroke();
  }
  // Labels at sky directions
  const cam = viewer.camera.positionWC;
  const enu = C.Transforms.eastNorthUpToFixedFrame(cam);
  const label = (p, text, color) => {
    if (!p || p.alt < -5) return;
    const a = p.az * D2R, h = p.alt * D2R;
    const local = new C.Cartesian3(Math.sin(a) * Math.cos(h) * 1e6, Math.cos(a) * Math.cos(h) * 1e6, Math.sin(h) * 1e6);
    const world = C.Matrix4.multiplyByPoint(enu, local, new C.Cartesian3());
    const s = viewer.scene.cartesianToCanvasCoordinates(world);
    if (!s || s.x < 0 || s.y < 0 || s.x > f.W || s.y > f.H) return;
    const dir = C.Cartesian3.subtract(world, cam, new C.Cartesian3());
    if (C.Cartesian3.dot(dir, viewer.camera.directionWC) <= 0) return;
    g.strokeStyle = color; g.lineWidth = 1.5; g.beginPath(); g.arc(s.x, s.y, 14, 0, 7); g.stroke();
    g.font = '600 12px system-ui'; g.fillStyle = color; g.fillText(text, s.x + 18, s.y + 4);
  };
  const c = ctx.cache;
  label(c.sun, 'Sun', '#ffd23f');
  label(c.moon, `Moon ${Math.round(c.moonI.illum * 100)}%`, '#e9eef5');
  if (c.sun.alt < -12) label(c.gc, 'Milky Way core', '#d9c2ff');
  g.font = '600 12px system-ui'; g.fillStyle = '#fff';
  g.fillText(`${ctx.state.gear.focal} mm · ${f.o.hfov.toFixed(1)}° × ${f.o.vfov.toFixed(1)}°`, x0 + 8, y0 + 18);
}
