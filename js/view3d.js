// 3D view from the camera pin through the chosen lens, with the real Sun, Moon, stars, Milky Way and
// day/night lighting for the chosen time.
// With a free Cesium ion token (kept in this browser): Google Photorealistic 3D Tiles via Cesium ion,
// falling back to Cesium World Terrain + Cesium OSM Buildings. Without a token: flat satellite ground.
import * as geo from './geo.js';
import * as milkyway from './milkyway.js';
import * as terrain from './terrain.js';

const CESIUM = 'https://cdn.jsdelivr.net/npm/cesium@1.147.0/Build/Cesium/';
const $ = (id) => document.getElementById(id);
const D2R = Math.PI / 180;

let ctx, viewer = null, loading = null, mode = 'camera';
let view = { az: 0, alt: 5 }, camH = null, source = 'flat', tileset = null, darkK = 1;
// surfOffset: 3D surface height minus sea-level ground height at the camera (geoid + model differences).
let surfOffset = 0, placing = null, redEnt = null, blackEnt = null, blackH = null;
const TOKEN = 'pp.cesiumToken';
function getToken() { try { return localStorage.getItem(TOKEN) || ''; } catch { return ''; } }
function setToken(t) {
  try { t ? localStorage.setItem(TOKEN, t) : localStorage.removeItem(TOKEN); } catch { /* storage unavailable */ }
  window.dispatchEvent(new CustomEvent('pp:changed', { detail: 'cesiumToken' }));
}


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
  $('r3Time').oninput = () => {
    ctx.setDate(new Date(ctx.dayStart().getTime() + +$('r3Time').value * 60000));
    setTimeout(syncClock, 40);
  };
  document.querySelectorAll('#r3 [data-aim]').forEach((b) => (b.onclick = () => aimAt(b.dataset.aim)));
  $('r3Mode').onclick = () => setMode(mode === 'camera' ? 'fly' : 'camera');
  $('r3OrbitRed').onclick = () => orbit('red');
  $('r3OrbitBlack').onclick = () => orbit('black');
  $('r3OrbitFree').onclick = () => orbit('free');
  $('r3PlaceRed').onclick = () => setPlacing('red');
  $('r3PlaceBlack').onclick = () => setPlacing('black');
  $('r3Settings').onclick = () => { $('r3Setup').hidden = !$('r3Setup').hidden; $('r3TokenState').textContent = getToken() ? 'A token is saved (in this browser, and in your account if you are signed in).' : 'No token saved yet.'; };
  $('r3TokenSave').onclick = () => {
    const t = $('r3Token').value.trim();
    if (!t) return;
    setToken(t); $('r3Token').value = ''; $('r3Setup').hidden = true;
    rebuild();
  };
  $('r3TokenForget').onclick = () => { setToken(''); $('r3Setup').hidden = true; rebuild(); };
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

async function open() {
  $('r3').hidden = false;
  const mins = Math.round((ctx.state.date - ctx.dayStart()) / 60000);
  $('r3Time').value = Math.max(0, Math.min(1439, mins));
  const a = ctx.aim();
  view = { az: a.az, alt: a.alt };
  start();
}

function rebuild() {
  if (viewer) { viewer.destroy(); viewer = null; tileset = null; }
  start();
}

function close() {
  $('r3').hidden = true;
  if (viewer) viewer.useDefaultRenderLoop = false;
}

async function start() {
  $('r3Status').textContent = 'Loading 3D engine…';
  try {
    await loadCesium();
  } catch (e) {
    $('r3Status').textContent = 'Could not load the 3D engine. Check your connection.';
    return;
  }
  const C = window.Cesium;
  if (!viewer) {
    const token = getToken();
    let terrainProvider;
    if (token) {
      C.Ion.defaultAccessToken = token;
      try { terrainProvider = await C.createWorldTerrainAsync(); } catch { terrainProvider = undefined; }
    }
    viewer = new C.Viewer('r3Box', {
      baseLayer: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
      navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false, infoBox: false,
      selectionIndicator: false, requestRenderMode: false, ...(terrainProvider ? { terrainProvider } : {}),
    });
    viewer.imageryLayers.addImageryProvider(new C.UrlTemplateImageryProvider({
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      maximumLevel: 17, credit: 'Imagery © Esri, Maxar, Earthstar Geographics',
    }));
    const sc = viewer.scene;
    sc.globe.enableLighting = true;          // night side goes dark at the chosen time
    // Cesium normally switches lighting off when the camera is near the ground; keep it on.
    sc.globe.lightingFadeOutDistance = 1; sc.globe.lightingFadeInDistance = 2;
    sc.globe.nightFadeOutDistance = 1; sc.globe.nightFadeInDistance = 2;
    sc.globe.depthTestAgainstTerrain = true;
    sc.skyAtmosphere.show = true;
    sc.sun.show = true; sc.moon.show = true;
    viewer.clock.shouldAnimate = false;
    // Google's photo models are pre-lit, so darken them at dusk and night ourselves.
    sc.postProcessStages.add(new C.PostProcessStage({
      fragmentShader: `
        uniform sampler2D colorTexture;
        uniform sampler2D depthTexture;
        uniform float k;
        in vec2 v_textureCoordinates;
        void main() {
          vec4 c = texture(colorTexture, v_textureCoordinates);
          float d = czm_readDepth(depthTexture, v_textureCoordinates);
          if (d < 1.0) c.rgb *= k;
          out_FragColor = c;
        }`,
      uniforms: { k: () => (source === 'google' ? darkK : 1) },
    }));
    sc.postRender.addEventListener(overlay);
    new C.ScreenSpaceEventHandler(sc.canvas).setInputAction((e) => {
      if (mode === 'fly' && placing) placeAt(e.position);
    }, C.ScreenSpaceEventType.LEFT_CLICK);
    redEnt = null; blackEnt = null;
    source = terrainProvider ? 'terrain' : 'flat';
    if (token) {
      $('r3Status').textContent = 'Loading 3D buildings…';
      try {
        tileset = await C.createGooglePhotorealistic3DTileset({ onlyUsingWithGoogleGeocoder: true });
        sc.primitives.add(tileset);
        sc.globe.show = false;   // the Google tiles include the ground
        source = 'google';
      } catch {
        try { tileset = await C.createOsmBuildingsAsync(); sc.primitives.add(tileset); source = 'osm'; } catch { /* keep terrain only */ }
      }
    }
    if (token && source === 'flat') $('r3Status').textContent = 'Cesium did not accept that token. Check it in 3D settings.';
    else if (source === 'osm' || source === 'terrain') $('r3Status').textContent = 'Google 3D tiles not available with this token (add them in Cesium Asset Depot). Showing terrain and buildings.';
    $('r3Source').textContent = {
      google: '3D: Google photorealistic (via Cesium ion)',
      osm: '3D: terrain + OpenStreetMap buildings (Cesium ion)',
      terrain: '3D: terrain only (Cesium ion)',
      flat: 'Flat ground · add a free Cesium token for 3D',
    }[source];
  }
  viewer.useDefaultRenderLoop = true;
  setMode('camera');
  syncClock();
  await groundHeight();
  placeCamera();
}

// Camera height: the 3D surface under the camera pin plus tripod height.
async function groundHeight() {
  const C = window.Cesium, r = ctx.state.red;
  const off = Math.max(1.5, ctx.state.hRed.offset);
  camH = off;
  if (source === 'flat') { $('r3Status').textContent = ''; return; }
  $('r3Status').textContent = 'Finding the ground at the camera pin…';
  camH = (ctx.state.hRed.ground || 0) + 40; placeCamera();
  try {
    const carto = [C.Cartographic.fromDegrees(r.lon, r.lat)];
    const res = await Promise.race([
      source === 'google' ? viewer.scene.sampleHeightMostDetailed(carto) : C.sampleTerrainMostDetailed(viewer.terrainProvider, carto),
      new Promise((ok) => setTimeout(() => ok(null), 15000)),
    ]);
    if (res && Number.isFinite(res[0].height)) { camH = res[0].height + off; surfOffset = res[0].height - (ctx.state.hRed.ground || 0); $('r3Status').textContent = ''; }
    else $('r3Status').textContent = 'Ground height not found yet; the camera may sit a little high.';
  } catch { $('r3Status').textContent = 'Ground height not found yet; the camera may sit a little high.'; }
}

function syncClock() {
  const C = window.Cesium;
  if (!viewer) return;
  viewer.clock.currentTime = C.JulianDate.fromDate(ctx.state.date);
  const sa = ctx.cache.sun.alt;
  darkK = sa >= 6 ? 1 : sa >= -4 ? 0.8 : sa >= -6 ? 0.45 : sa >= -12 ? 0.22 : 0.1;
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

// Orbit: the 3D camera circles a point (drag = go around it, scroll = closer/further, Ctrl+drag = tilt).
function targetPoint(which) {
  const st = ctx.state;
  if (which === 'black' && st.black) {
    const picked = blackH && Math.abs(blackH.lat - st.black.lat) < 1e-7 && Math.abs(blackH.lon - st.black.lon) < 1e-7;
    return { ...st.black, h: picked ? blackH.h : (st.hBlack.ground || 0) + surfOffset + (st.hBlack.offset || 0) / 2 };
  }
  return { ...st.red, h: (camH ?? 0) - Math.max(1.5, st.hRed.offset) };
}
let orbiting = 'red';
function orbit(which) {
  if (!viewer) return;
  const C = window.Cesium;
  if (which === 'black' && !ctx.state.black) { ctx.toast('Place the subject first.'); return; }
  orbiting = which;
  ['red', 'black', 'free'].forEach((k) => $('r3Orbit' + k[0].toUpperCase() + k.slice(1)).classList.toggle('on', orbiting === k));
  if (which === 'free') { viewer.camera.lookAtTransform(C.Matrix4.IDENTITY); return; }
  const t = targetPoint(which);
  const center = C.Cartesian3.fromDegrees(t.lon, t.lat, t.h);
  const range = which === 'black' ? Math.max(150, (ctx.state.hBlack.offset || 0) * 4) : 350;
  viewer.camera.frustum.fov = 60 * D2R;
  viewer.camera.lookAt(center, new C.HeadingPitchRange(view.az * D2R, -25 * D2R, range));
}

function setMode(m) {
  mode = m;
  if (!viewer) return;
  viewer.scene.screenSpaceCameraController.enableInputs = m === 'fly';
  if (m === 'camera') viewer.camera.lookAtTransform(window.Cesium.Matrix4.IDENTITY);
  $('r3Mode').textContent = m === 'camera' ? 'Fly around' : 'Back to camera';
  $('r3Frame').hidden = m !== 'camera';
  $('r3Place').hidden = m !== 'fly';
  $('r3Hint').textContent = m === 'fly' ? 'Drag to go around · scroll to zoom · Ctrl+drag to tilt · slider moves through the day' : 'Drag to look around · scroll to zoom the lens · slider moves through the day';
  if (m !== 'fly') setPlacing(null);
  updateMarkers();
  if (m === 'camera') placeCamera();
  else {
    orbit(orbiting === 'free' ? 'free' : orbiting);
    $('r3Status').textContent = 'Drag to go around · scroll to zoom · Ctrl+drag to tilt. To move a pin: pick “Camera” or “Subject”, then click the scene.';
  }
}

function setPlacing(p) {
  placing = placing === p ? null : p;
  $('r3PlaceRed').classList.toggle('on', placing === 'red');
  $('r3PlaceBlack').classList.toggle('on', placing === 'black');
  $('r3Box').style.cursor = placing ? 'crosshair' : '';
}

// Camera and subject pins in the 3D scene (shown while flying, so you can see and move them).
function updateMarkers() {
  if (!viewer) return;
  const C = window.Cesium, st = ctx.state, show = mode === 'fly';
  const pin = (color, text) => ({
    point: { pixelSize: 14, color, outlineColor: C.Color.WHITE, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
    label: { text, font: '600 13px system-ui', fillColor: C.Color.WHITE, outlineColor: C.Color.BLACK, outlineWidth: 3,
      style: C.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new C.Cartesian2(0, -22), disableDepthTestDistance: Number.POSITIVE_INFINITY },
  });
  if (!redEnt) redEnt = viewer.entities.add({ ...pin(C.Color.fromCssColorString('#ff3b3b'), 'Camera') });
  if (!blackEnt) blackEnt = viewer.entities.add({ ...pin(C.Color.fromCssColorString('#111111'), 'Subject') });
  const groundAt = (p, asl) => asl + surfOffset;
  redEnt.position = C.Cartesian3.fromDegrees(st.red.lon, st.red.lat, (camH ?? 0) - Math.max(1.5, st.hRed.offset) + 1);
  redEnt.show = show;
  if (st.black) {
    const picked = blackH && Math.abs(blackH.lat - st.black.lat) < 1e-7 && Math.abs(blackH.lon - st.black.lon) < 1e-7;
    const top = picked ? blackH.h : groundAt(st.black, (st.hBlack.ground || 0) + (st.hBlack.offset || 0));
    blackEnt.position = C.Cartesian3.fromDegrees(st.black.lon, st.black.lat, top + 1);
    blackEnt.show = show;
  } else blackEnt.show = false;
}

async function placeAt(screenPos) {
  const C = window.Cesium, sc = viewer.scene;
  let cart = null;
  if (sc.pickPositionSupported) cart = sc.pickPosition(screenPos);
  if (!cart || !Number.isFinite(cart.x)) cart = viewer.camera.pickEllipsoid(screenPos);
  if (!cart) return;
  const g = C.Cartographic.fromCartesian(cart);
  const p = { lat: g.latitude / D2R, lon: g.longitude / D2R }, h = g.height;
  if (placing === 'red') {
    ctx.placeRed(p);
    camH = h + Math.max(1.5, ctx.state.hRed.offset);
    // keep the sea-level/3D offset consistent at the new spot
    const e = await terrain.elevation(p).catch(() => null);
    if (e != null && source !== 'flat') surfOffset = h - e;
    $('r3Status').textContent = 'Camera moved here. Press “Back to camera” to look from this spot.';
    if (orbiting === 'red') setTimeout(() => orbit('red'), 50);
  } else if (placing === 'black') {
    blackH = source === 'flat' ? null : { ...p, h };
    const e = await terrain.elevation(p).catch(() => null);
    if (e != null) ctx.state.hBlack.ground = Math.round(e);
    if (source !== 'flat' && e != null) ctx.state.hBlack.offset = Math.max(0, Math.round(h - surfOffset - e));
    ctx.placeBlack(p);
    $('r3Status').textContent = source !== 'flat'
      ? `Subject placed. Its top is about ${ctx.state.hBlack.offset} m above the ground, taken from the 3D model.`
      : 'Subject placed.';
  }
  updateMarkers();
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
  const project = (az, alt) => {
    const a = az * D2R, h = alt * D2R;
    const world = C.Matrix4.multiplyByPoint(enu, new C.Cartesian3(Math.sin(a) * Math.cos(h) * 1e6, Math.cos(a) * Math.cos(h) * 1e6, Math.sin(h) * 1e6), new C.Cartesian3());
    const dir = C.Cartesian3.subtract(world, cam, new C.Cartesian3());
    if (C.Cartesian3.dot(dir, viewer.camera.directionWC) <= 0) return null;
    const s = viewer.scene.cartesianToCanvasCoordinates(world);
    return s ? [s.x, s.y] : null;
  };
  // Milky Way band drawn on top of Cesium's star background, so it is clearly visible.
  const cc = ctx.cache;
  g.save(); g.beginPath(); g.rect(0, 0, f.W, f.H); g.clip();
  g.globalCompositeOperation = 'screen'; g.globalAlpha = 0.75;
  milkyway.draw(g, project, f.k * D2R, ctx.state.date, cc.obs, { sunAlt: cc.sun.alt, moonAlt: cc.moon.alt, moonIllum: cc.moonI.illum }, f.W, f.H);
  g.restore();
  // Darken outside the frame again on top of the band.
  g.fillStyle = '#000000a0';
  g.fillRect(0, 0, f.W, y0); g.fillRect(0, y0 + f.fh, f.W, f.H - y0 - f.fh);
  g.fillRect(0, y0, x0, f.fh); g.fillRect(x0 + f.fw, y0, f.W - x0 - f.fw, f.fh);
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
