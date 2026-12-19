// Optional Google sign-in. Signed-in users get their Cesium token, plans, camera presets,
// custom gear and settings kept in their own Firestore record and synced across devices.
// Signed-out use is unchanged: everything stays in this browser only.
// Firebase is loaded only when someone signs in (or was signed in before).

const CONFIG = {
  apiKey: 'AIzaSyD5y4tWFJyve6n3FLfMqFeGzYNKRtixi9w',
  // On the live site, sign-in runs through our own address (Vercel forwards /__/auth to Firebase),
  // so Google's sign-in screen names starpin-app.vercel.app instead of the Firebase project.
  authDomain: location.hostname === 'starpin-app.vercel.app' ? 'starpin-app.vercel.app' : 'attendance-d3fb5.firebaseapp.com',
  projectId: 'attendance-d3fb5',
  storageBucket: 'attendance-d3fb5.appspot.com',
  messagingSenderId: '548360962834',
  appId: '1:548360962834:web:174e4b8d2dd961329729cb',
};
const COL = 'planner_users';
const KEYS = ['state', 'plans', 'presets', 'customCams', 'customLenses', 'openCards', 'cesiumToken'];
const LISTS = new Set(['plans', 'presets', 'customCams', 'customLenses']);
// Keys whose change needs the page to re-read its settings.
const RELOAD = new Set(['state', 'presets', 'customCams', 'customLenses', 'openCards']);
const MAX = 200000;   // characters per synced value

const $ = (id) => document.getElementById(id);
let fb = null, auth = null, db = null, user = null, ctx = null;
let timer = null, busy = null, status = '', applying = false;

const ls = {
  get(k) { try { return localStorage.getItem('pp.' + k); } catch { return null; } },
  set(k, v) { try { v == null || v === '' ? localStorage.removeItem('pp.' + k) : localStorage.setItem('pp.' + k, v); } catch { /* storage unavailable */ } },
  times() { try { return JSON.parse(localStorage.getItem('pp.syncTimes')) || {}; } catch { return {}; } },
  setTimes(t) { try { localStorage.setItem('pp.syncTimes', JSON.stringify(t)); } catch { /* storage unavailable */ } },
};

async function load() {
  if (fb) return fb;
  fb = await import('../vendor/firebase.js');
  const app = fb.initializeApp(CONFIG);
  auth = fb.getAuth(app);
  db = fb.getFirestore(app, 'planner');   // the project's Firestore database is named "planner"
  fb.onAuthStateChanged(auth, (u) => {
    user = u;
    if (u) { ls.set('syncUid-hint', '1'); sync(); } else ls.set('syncUid-hint', null);
    render();
  });
  return fb;
}

// Merge two lists of saved items, keeping order and dropping exact duplicates.
function union(a, b) {
  let A, B;
  try { A = JSON.parse(a); B = JSON.parse(b); } catch { return a; }
  if (!Array.isArray(A) || !Array.isArray(B)) return a;
  const seen = new Set(), out = [];
  for (const x of A.concat(B)) { const s = JSON.stringify(x); if (!seen.has(s)) { seen.add(s); out.push(x); } }
  return JSON.stringify(out);
}

function sync() {
  if (!user) return Promise.resolve();
  if (busy) return busy.then(() => sync());
  busy = doSync().catch((e) => { status = errText(e); render(); }).finally(() => { busy = null; });
  return busy;
}

async function doSync() {
  const uid = user.uid;
  const ref = fb.doc(db, COL, uid);
  const snap = await fb.getDoc(ref);
  const cloud = snap.exists() ? snap.data() : {};
  const cd = cloud.data || {}, ct = cloud.times || {};
  const lt = ls.times();
  const first = ls.get('syncUid') !== uid;   // first sync of this account on this device
  const data = {}, times = {}, changed = [];
  let upload = !snap.exists();
  const now = Date.now();
  for (const k of KEYS) {
    const L = ls.get(k) || '', C = cd[k] ?? null;
    let v, t;
    if (C == null) { v = L; t = lt[k] || now; }
    else if (first) {
      // Joining a device: the account wins, except saved lists, which are combined,
      // and an empty token, which doesn't wipe one typed on this device.
      if (LISTS.has(k) && L && C) v = union(C, L);
      else if (k === 'cesiumToken' && !C && L) v = L;
      else v = C;
      t = v === C ? (ct[k] || now) : now;
    } else {
      // Later syncs: the newer change wins.
      if ((lt[k] || 0) > (ct[k] || 0)) { v = L; t = lt[k]; } else { v = C; t = ct[k] || 0; }
    }
    if (v.length > MAX) continue;   // too big to sync: stays on this device
    if (v) data[k] = v;
    times[k] = t;
    if (v !== L) changed.push(k);
    if (v !== (C ?? '')) upload = true;
  }
  applying = true;
  for (const k of changed) ls.set(k, data[k] || null);
  applying = false;
  ls.setTimes({ ...lt, ...times });
  if (upload) await fb.setDoc(ref, { data, times, updatedAt: fb.serverTimestamp() });
  ls.set('syncUid', uid);
  status = 'Synced ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  render();
  if (changed.some((k) => RELOAD.has(k))) {
    ctx.toast('Loaded your saved settings');
    setTimeout(() => location.reload(), 700);
  } else if (changed.length) ctx.onChange?.(changed);
}

function errText(e) {
  const c = (e && e.code) || '';
  if (c.includes('permission-denied')) return 'Sync is blocked: the database rules are not set up yet.';
  if (c.includes('unauthorized-domain')) return 'This web address is not on the sign-in allow list yet.';
  if (c.includes('popup-closed') || c.includes('cancelled-popup')) return '';
  if (c.includes('unavailable') || c.includes('network')) return 'Offline. Changes will sync when you are back online.';
  return 'Sync problem: ' + (e && e.message ? e.message : e);
}

function changedKey(k) {
  if (applying || !KEYS.includes(k)) return;
  const t = ls.times(); t[k] = Date.now(); ls.setTimes(t);
  if (!user) return;
  clearTimeout(timer);
  timer = setTimeout(sync, 8000);
}

async function signIn() {
  status = 'Signing in…'; render();
  try {
    await load();
    const p = new fb.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    try { await fb.signInWithPopup(auth, p); }
    catch (e) {
      if ((e.code || '').includes('popup-blocked')) { ls.set('syncUid-hint', '1'); await fb.signInWithRedirect(auth, p); }
      else throw e;
    }
  } catch (e) { status = errText(e); render(); }
}

async function signOutNow() {
  clearTimeout(timer);
  if (user) await sync().catch(() => {});
  await fb.signOut(auth);
  ls.set('cesiumToken', null);   // the token stays in the account, not on this device
  ls.set('syncUid', null);
  status = 'Signed out. Your data stays in your account.';
  render();
}

async function deleteCloud() {
  if (!user) return;
  try {
    await fb.deleteDoc(fb.doc(db, COL, user.uid));
    ls.set('syncUid', null);
    await fb.signOut(auth);
    status = 'Your saved data was deleted from the account. This device keeps its own copy.';
  } catch (e) { status = errText(e); }
  render();
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function render() {
  const btn = $('btnAcct');
  if (btn) {
    btn.classList.toggle('on', !!user);
    btn.title = user ? `Signed in as ${user.email || user.displayName}` : 'Sign in to save your plans and token';
    btn.innerHTML = user && user.photoURL
      ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer">`
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="3.5"/><path d="M5 20c1-4 4-6 7-6s6 2 7 6"/></svg>';
  }
  const box = $('acctBody');
  if (!box) return;
  if (user) {
    box.innerHTML = `
      <div class="acct-who">${user.photoURL ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer">` : ''}
        <div><b>${esc(user.displayName || 'Signed in')}</b><small>${esc(user.email || '')}</small></div></div>
      <p class="hint">Your 3D token, plans, camera presets, custom gear and settings are saved to your account and follow you to any device where you sign in. Only you can read them.</p>
      <p class="acct-status">${esc(status)}</p>
      <div class="row"><button type="button" id="acctSync">Sync now</button><button type="button" id="acctOut" class="primary">Sign out</button></div>
      <details class="acct-danger"><summary>Delete my saved data</summary>
        <p class="hint">Removes everything stored in your account for this app. The copy in this browser stays.</p>
        <button type="button" id="acctDel">Delete from my account</button></details>`;
    $('acctSync').onclick = () => { status = 'Syncing…'; render(); sync(); };
    $('acctOut').onclick = signOutNow;
    $('acctDel').onclick = deleteCloud;
  } else {
    box.innerHTML = `
      <p>Sign-in is optional. Everything works without it, but your data then stays in this browser only.</p>
      <p class="hint">Sign in to keep your 3D token, plans, camera presets, custom gear and settings in your account, and get them on your phone and laptop. Only you can read your data.</p>
      <p class="acct-status">${esc(status)}</p>
      <div class="row"><button type="button" id="acctIn" class="primary google">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" stroke="none" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z"/><path fill="#34A853" stroke="none" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A10 10 0 0 0 12 22z"/><path fill="#FBBC05" stroke="none" d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.4H3.1a10 10 0 0 0 0 9.2z"/><path fill="#EA4335" stroke="none" d="M12 6c1.5 0 2.8.5 3.8 1.5l2.9-2.9A10 10 0 0 0 3.1 7.4L6.4 10C7.2 7.7 9.4 6 12 6z"/></svg>
        Sign in with Google</button></div>`;
    $('acctIn').onclick = signIn;
  }
}

export function signedIn() { return !!user; }

export function init(c) {
  ctx = c;
  window.addEventListener('pp:changed', (e) => changedKey(e.detail));
  $('btnAcct').onclick = () => { render(); $('dlgAccount').showModal(); };
  document.addEventListener('visibilitychange', () => {
    if (!user) return;
    if (document.visibilityState === 'hidden' && timer) { clearTimeout(timer); timer = null; sync(); }
  });
  render();
  // Restore an earlier session without loading Firebase for people who never signed in.
  if (ls.get('syncUid') || ls.get('syncUid-hint')) load().catch(() => {});
}
