// Deep-sky planner dialog and panel card.
import * as ds from './deepsky.js';
import * as astro from './astro.js';
import * as geo from './geo.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let ctx, selected = null;

export function init(c) {
  ctx = c;
  $('btnSky').onclick = open;
  $('skyClose').onclick = () => $('dlgSky').close();
  ['skyQ', 'skyType', 'skyMin', 'skyMessier'].forEach((id) => ($(id).oninput = renderList));
  ds.load().then(() => ctx.refresh());
}

export async function open(idx) {
  await ds.load();
  if (Number.isInteger(idx)) selected = idx;
  $('dlgSky').showModal();
  renderList();
  renderDetail();
}

function data() {
  const c = ctx.cache;
  return ds.tonight(c.obs, c.ds, +$('skyMin').value || 30);
}

function fmt(t) { return ctx.fmtT(t); }

function matches(o, q, type, messier) {
  if (messier && !o.m) return false;
  if (type === 'nebula' && !/nebula|HII|remnant|Cluster \+ nebula/i.test(o.type)) return false;
  if (type === 'cluster' && !/cluster/i.test(o.type)) return false;
  if (type && type !== 'nebula' && type !== 'cluster' && o.type !== type) return false;
  if (!q) return true;
  const hay = `${o.label} ${o.name} ${o.common} ${o.con} ${o.type} ${o.m ? 'M' + o.m + ' messier ' + o.m : ''}`.toLowerCase().replace(/\s+/g, ' ');
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w) || hay.replace(/ /g, '').includes(w));
}

function renderList() {
  if (!ds.get(0)) return;
  const d = data();
  const q = $('skyQ').value.trim(), type = $('skyType').value, mo = $('skyMessier').checked;
  const rows = d.list.filter((r) => matches(r.o, q, type, mo)).sort((a, b) => b.score - a.score || (a.o.mag ?? 99) - (b.o.mag ?? 99)).slice(0, 60);
  $('skyWin').textContent = `${d.win.astro ? 'Astronomical darkness' : 'Darkest part of the night'}: ${fmt(d.win.start)}–${fmt(d.win.end)} · Moon ${Math.round(d.illum * 100)}% lit. Sorted by hours above ${$('skyMin').value}° in the dark, brightness and distance from the Moon.`;
  $('skyList').innerHTML = rows.length ? `<table><thead><tr><th>Target</th><th>Hours</th><th>Highest</th><th>Mag</th></tr></thead><tbody>${rows.map((r) => `
    <tr data-i="${r.o.i}"><td><b>${esc(r.o.label)}</b>${r.o.common ? ' ' + esc(r.o.common) : ''}<small>${esc(r.o.type)} · ${esc(r.o.con)}${r.o.maj ? ` · ${r.o.maj.toFixed(0)}′` : ''}${r.minSep != null && r.minSep < 40 ? ' · near the Moon' : ''}</small></td>
    <td>${r.hours.toFixed(1)}</td><td>${r.maxAlt.toFixed(0)}° ${fmt(r.tMax)}</td><td>${r.o.mag != null ? r.o.mag.toFixed(1) : '—'}</td></tr>`).join('')}</tbody></table>`
    : '<p class="hint">No targets match.</p>';
  $('skyList').querySelectorAll('tr[data-i]').forEach((tr) => (tr.onclick = () => { selected = +tr.dataset.i; renderDetail(); $('dlgSky').scrollTop = 0; }));
}

function renderDetail() {
  const el = $('skyDetail');
  const o = selected != null ? ds.get(selected) : null;
  if (!o) { el.innerHTML = '<p class="hint">Pick a target to see its altitude through the night and frame it with your camera.</p>'; return; }
  const c = ctx.cache, d = data();
  const r = d.list.find((x) => x.o.i === o.i);
  const now = astro.fixedPos(o.ra / 15, o.dec, ctx.state.date, c.obs);
  const opt = ctx.optics();
  const fill = o.maj ? (o.maj / 60) / opt.hfov * 100 : null;
  el.innerHTML = `<div class="skydet">
    <div class="big">${esc(ds.title(o))}</div>
    <div class="sub">${esc(o.type)} in ${esc(o.con)} · mag ${o.mag != null ? o.mag.toFixed(1) : '—'}${o.maj ? ` · ${o.maj.toFixed(1)}′ × ${(o.min || o.maj).toFixed(1)}′` : ''}</div>
    <canvas id="skyCv" aria-label="Altitude of the target through the night"></canvas>
    <dl class="kv">
      <dt>Now</dt><dd>${now.alt.toFixed(1)}° · ${now.az.toFixed(0)}° ${geo.compass(now.az)}</dd>
      <dt>Highest in the dark</dt><dd>${r.maxAlt.toFixed(0)}° at ${fmt(r.tMax)}</dd>
      <dt>Hours above ${$('skyMin').value}°</dt><dd>${r.hours.toFixed(1)} h</dd>
      <dt>Closest to the Moon</dt><dd>${r.minSep != null ? r.minSep.toFixed(0) + '°' : 'Moon down'}</dd>
      ${fill != null ? `<dt>Fills your frame</dt><dd>${fill.toFixed(1)}% of width at ${ctx.state.gear.focal} mm</dd>` : ''}
    </dl>
    <div class="row"><button class="primary" id="skyAim">Point camera here</button><button id="skyBest">Go to best time</button></div></div>`;
  $('skyAim').onclick = () => {
    ctx.state.target = o.i; ctx.state.gear.aim = 'target';
    ctx.persist(); ctx.refresh(); ctx.toast(`Camera pointed at ${o.label}`);
    $('dlgSky').close();
  };
  $('skyBest').onclick = () => { ctx.setDate(r.tMax); renderDetail(); };
  drawCurve(o, d);
}

function drawCurve(o, d) {
  const cv = $('skyCv'); if (!cv) return;
  const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const obs = ctx.cache.obs;
  const s = new Date(d.win.start.getTime() - 2 * 3600e3), e = new Date(d.win.end.getTime() + 2 * 3600e3);
  const pts = ds.altCurve(o, obs, s, e, 10);
  const moon = astro.sample(s, e, 10, (t) => astro.bodyPos('Moon', t, obs));
  const X = (t) => (t - s) / (e - s) * W, Y = (a) => H - 4 - Math.max(0, a) / 90 * (H - 14);
  g.fillStyle = '#0a0e1a'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#1a2440'; g.fillRect(0, 0, X(d.win.start), H); g.fillRect(X(d.win.end), 0, W - X(d.win.end), H);
  const minA = +$('skyMin').value;
  g.strokeStyle = '#ffffff30'; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(0, Y(minA)); g.lineTo(W, Y(minA)); g.stroke(); g.setLineDash([]);
  const line = (arr, color, w) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); arr.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, X(p.t), Y(p.alt))); g.stroke(); };
  line(moon, '#9fd3ff88', 1.5);
  line(pts, '#c39bff', 2.5);
  g.fillStyle = '#fff'; g.fillRect(X(ctx.state.date) - 1, 0, 2, H);
  g.font = '11px system-ui'; g.fillStyle = '#ffffffaa';
  for (let t = Math.ceil(s / 3600e3) * 3600e3; t < e; t += 7200e3) g.fillText(ctx.fmtT(new Date(t)).slice(0, 2), X(t) + 2, H - 6);
  g.fillText(`${minA}°`, 4, Y(minA) - 3);
}

export function card(c, cardFn) {
  if (!ds.get(0)) return '';
  const d = ds.tonight(c.obs, c.ds, 30);
  const top = d.list.slice().sort((a, b) => b.score - a.score).slice(0, 5);
  return cardFn('Deep sky tonight', '#c39bff', `
    <div class="sub">Dark ${ctx.fmtT(d.win.start)}–${ctx.fmtT(d.win.end)} · Moon ${Math.round(d.illum * 100)}% lit</div>
    <dl class="kv" style="margin-top:4px">${top.map((r) => `<dt>${esc(r.o.label)}${r.o.common ? ' ' + esc(r.o.common) : ''}</dt><dd>${r.hours.toFixed(1)} h above 30°</dd>`).join('')}</dl>
    <div class="row"><button type="button" class="primary grow" data-open-sky>Open target planner</button></div>`,
    { id: 'deep', summary: `Best: ${top.slice(0, 3).map((r) => esc(r.o.label)).join(', ')}` });
}
