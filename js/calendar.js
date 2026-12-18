// Month calendar: Moon phase, moonless dark hours, Milky Way core nights, meteor peaks, eclipses.
import * as astro from './astro.js';
import * as eclipse from './eclipse.js';
import * as night from './night.js';

const $ = (id) => document.getElementById(id);
let ctx, month = null;
const memo = new Map();

export function init(c) {
  ctx = c;
  $('btnCal').onclick = open;
  $('calClose').onclick = () => $('dlgCal').close();
  $('calPrev').onclick = () => { month = month.minus({ months: 1 }); render(); };
  $('calNext').onclick = () => { month = month.plus({ months: 1 }); render(); };
}

function open() {
  const { DateTime } = luxon;
  month = DateTime.fromJSDate(ctx.state.date, { zone: ctx.state.zone }).startOf('month');
  $('dlgCal').showModal();
  render();
}

function dayInfo(ds, obs) {
  const k = `${ds.getTime()}|${obs.latitude.toFixed(2)},${obs.longitude.toFixed(2)}`;
  if (memo.has(k)) return memo.get(k);
  let dark = 0, gc = 0;
  for (let h = 12; h < 36; h += 1 / 3) {
    const t = new Date(ds.getTime() + h * 3600e3);
    if (astro.bodyPos('Sun', t, obs).alt > -18) continue;
    if (astro.bodyPos('Moon', t, obs).alt > 0) continue;
    dark += 1 / 3;
    if (astro.gcPos(t, obs).alt > 10) gc += 1 / 3;
  }
  const mi = astro.moonInfo(new Date(ds.getTime() + 24 * 3600e3));
  const v = { dark, gc, illum: mi.illum, angle: mi.angle };
  memo.set(k, v);
  if (memo.size > 400) memo.delete(memo.keys().next().value);
  return v;
}

function moonIcon(angle) {
  const r = 7, k = Math.cos(angle * Math.PI / 180), waxing = angle < 180, rx = Math.abs(k) * r;
  const so = waxing ? 1 : 0, si = k > 0 ? (waxing ? 0 : 1) : (waxing ? 1 : 0);
  return `<svg class="mi" viewBox="-8 -8 16 16" aria-hidden="true"><circle r="${r}" fill="#2a303b"/><path d="M0,${-r} A${r},${r} 0 0 ${so} 0,${r} A${rx},${r} 0 0 ${si} 0,${-r}Z" fill="#e9eef5"/></svg>`;
}

function render() {
  const obs = ctx.cache.obs, z = ctx.state.zone;
  $('calTitle').textContent = month.toFormat('LLLL yyyy');
  const first = month.startOf('month'), days = month.daysInMonth;
  const lead = (first.weekday + 6) % 7; // Monday first
  const peaks = new Map();
  ctx.cache.showers.forEach((s) => { if (s.peak) peaks.set(luxon.DateTime.fromJSDate(s.peak, { zone: z }).toISODate(), s.name); });
  const ecl = new Map();
  eclipse.localSolar(obs, first.toJSDate(), 2).forEach((e) => ecl.set(luxon.DateTime.fromJSDate(e.peak.t, { zone: z }).toISODate(), `${e.kind} solar eclipse`));
  eclipse.lunar(obs, first.toJSDate(), 2).filter((e) => e.anyVisible).forEach((e) => ecl.set(luxon.DateTime.fromJSDate(e.peak, { zone: z }).toISODate(), `${e.kind} lunar eclipse`));
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div class="cd empty"></div>');
  const today = luxon.DateTime.fromJSDate(ctx.state.date, { zone: z }).toISODate();
  for (let d = 1; d <= days; d++) {
    const day = first.set({ day: d });
    const info = dayInfo(day.toJSDate(), obs);
    const iso = day.toISODate();
    const tags = [];
    if (info.gc >= 1) tags.push(`<span class="tg mw" title="Milky Way core in a dark, moonless sky">MW ${info.gc.toFixed(0)}h</span>`);
    if (peaks.has(iso)) tags.push(`<span class="tg mt" title="${peaks.get(iso)} peak">${peaks.get(iso).split(' ').slice(-1)[0]}</span>`);
    if (ecl.has(iso)) tags.push(`<span class="tg ec" title="${ecl.get(iso)}">Eclipse</span>`);
    cells.push(`<button class="cd${iso === today ? ' sel' : ''}" data-d="${iso}" aria-label="${day.toFormat('d LLLL')}: ${Math.round(info.illum * 100)}% Moon, ${info.dark.toFixed(1)} dark moonless hours">
      <span class="dn">${d}</span>${moonIcon(info.angle)}
      <span class="bar"><i style="width:${Math.min(100, info.dark / 10 * 100)}%"></i></span>${tags.join('')}</button>`);
  }
  $('calGrid').innerHTML = cells.join('');
  $('calGrid').querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => {
    const t = luxon.DateTime.fromISO(b.dataset.d, { zone: z }).set({ hour: 21 });
    ctx.setDate(t.toJSDate());
    $('dlgCal').close();
  }));
}
