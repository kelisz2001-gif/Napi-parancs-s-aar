'use strict';

/* ---------- Segédek ---------- */
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* tárhely nem elérhető */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* */ } },
};
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 2600);
}

const SHORTCUT_NAME = 'Napi brief';
const SHORTCUT_RUN = `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}`;
const APP_URL = location.href.split('#')[0].split('?')[0];

const settings = Object.assign({ evening: '21:00' }, store.get('settings', {}));
const saveSettings = () => store.set('settings', settings);
const aars = store.get('aar', {});
const saveAars = () => { store.set('aar', aars); syncSoon(); };
const goals = Object.assign({ long: [], weeks: {} }, store.get('goals', {}));
const saveGoals = () => { goals.upd = Date.now(); store.set('goals', goals); syncSoon(); };
['gtoken', 'calConnected'].forEach(store.del); // v1 (Google) maradványok

/* ---------- Szöveges építőelemek ---------- */
const WD = new Intl.DateTimeFormat('hu-HU', { weekday: 'long' });
const dDate = (d) => `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}. ${WD.format(d).toUpperCase()}`;
const dMD = (d) => `${pad(d.getMonth() + 1)}.${pad(d.getDate())}.`;
const L = (html, cls = 'ln') => `<div class="${cls}">${html}</div>`;
// Függő behúzású sor: a jel (prefix) után tördelt szöveg a szöveg alá kerül.
const H = (prefix, html, indent = 3, plen = [...prefix.replace(/<[^>]*>/g, '')].length) =>
  `<div class="h" style="--in:${indent}ch;--h:${plen}ch">${prefix}${html}</div>`;
const RULE = '<div class="rule"></div>';
const THIN = '<div class="rule thin"></div>';
const BLANK = '<div class="blank"></div>';

/* ---------- Fülek ---------- */
function showTab(name) {
  $$('.view').forEach((v) => { v.hidden = v.id !== `view-${name}`; });
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  if (name === 'brief') renderBrief();
  if (name === 'fej') renderFej();
  if (name === 'aar') renderAar();
  if (name === 'log') renderLog();
  if (name === 'settings') renderSettings();
  window.scrollTo(0, 0);
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
document.addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) showTab(g.dataset.goto); });

function minutesOf(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; }
function nowMinutes() { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
// Hajnali 4-ig az AAR még az előző napra vonatkozik.
function aarDefaultDay() { const d = new Date(); if (d.getHours() < 4) d.setDate(d.getDate() - 1); return dayKey(d); }
function isFilled(e) { return !!e && ['plan', 'actual', 'why', 'next'].some((k) => (e[k] || '').trim()); }

/* ---------- Célok ---------- */
// A hét hétfőn kezdődik; hajnali 4-ig még az előző naphoz számít.
function currentWeekKey() {
  const x = fromKey(aarDefaultDay());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return dayKey(x);
}
let goalsEditing = false;

function goalsHtml(indent) {
  const wk = currentWeekKey();
  const week = goals.weeks[wk] || [];
  const ws = fromKey(wk); const we = new Date(ws); we.setDate(ws.getDate() + 6);
  const done = week.filter((g) => g.done).length;
  const del = (sec, id) => (goalsEditing ? ` <button class="tx" data-gdel="${sec}:${id}">[TÖRÖL]</button>` : '');
  const add = (sec) => (goalsEditing
    ? `<form class="gadd h" style="--in:${indent + 3}ch" data-gadd="${sec}"><span>ÚJ:</span><input name="t" maxlength="140" enterkeyhint="done" aria-label="Új cél"><button class="tx">[+]</button></form>` : '');
  const abc = 'abcdefghijklmnopqrstuvwxyz';
  let h = '';
  h += L('HOSSZÚ TÁVÚ CÉLOK:', 'h" style="--in:' + indent + 'ch');
  h += goals.long.length
    ? goals.long.map((g, i) => H(`${abc[i] || '-'}) `, esc(g.text) + del('long', g.id), indent + 3)).join('')
    : H('', '– nincs kitűzve –', indent + 3);
  h += add('long');
  h += L(`HETI CÉLOK (${dMD(ws)}–${dMD(we)}):${week.length ? ` TELJESÍTVE ${done}/${week.length}` : ''}`, 'h" style="--in:' + indent + 'ch');
  h += week.length
    ? week.map((g) => H(`<button class="tx" data-gtoggle="${g.id}" aria-label="Teljesítve">[${g.done ? 'X' : '&nbsp;'}]</button> `,
      `<span class="${g.done ? 'dim' : ''}">${esc(g.text)}</span>${del('week', g.id)}`, indent + 3, 4)).join('')
    : H('', '– nincs kitűzve –', indent + 3);
  h += add('week');
  h += H('', `<button class="tx" data-gedit>${goalsEditing ? '[KÉSZ]' : '[CÉLOK MÓDOSÍTÁSA]'}</button>`, indent + 3);
  return h;
}
function renderGoals() {
  if (!$('#view-brief').hidden) renderBrief();
  $('#view-aar .goals').innerHTML = goalsHtml(3);
}

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-gedit]')) { goalsEditing = !goalsEditing; renderGoals(); return; }
  const d = e.target.closest('[data-gdel]');
  if (d) {
    const [sec, id] = d.dataset.gdel.split(':');
    if (sec === 'long') goals.long = goals.long.filter((g) => g.id !== id);
    else { const wk = currentWeekKey(); goals.weeks[wk] = (goals.weeks[wk] || []).filter((g) => g.id !== id); }
    saveGoals(); renderGoals();
  }
});
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-gtoggle]');
  if (!t) return;
  const g = (goals.weeks[currentWeekKey()] || []).find((x) => x.id === t.dataset.gtoggle);
  if (g) { g.done = !g.done; saveGoals(); renderGoals(); }
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-gadd]');
  if (!f) return;
  e.preventDefault();
  const text = f.elements.t.value.trim();
  if (!text) return;
  const sec = f.dataset.gadd;
  if (sec === 'long') goals.long.push({ id: uid(), text });
  else { const wk = currentWeekKey(); (goals.weeks[wk] ||= []).push({ id: uid(), text, done: false }); }
  saveGoals(); renderGoals();
  const input = $(`.view:not([hidden]) [data-gadd="${sec}"] input`);
  if (input) input.focus();
});

/* ---------- Naptár (iPhone Parancsokból) ----------
   A „Napi brief” parancs így nyitja meg az appot:  …#cal=<URL-kódolt szöveg>
   Soronként egy esemény:  KEZDÉS|VÉGE|EGÉSZ_NAPOS|CÍM   pl.  09:00|10:00|Nem|Csapatmegbeszélés   */
function parseTime(s) {
  const m = String(s).trim().match(/^(\d{1,2})[:.](\d{2})/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}
function importFromHash() {
  const h = location.hash;
  if (h.startsWith('#cal=') || h === '#cal') {
    let raw = '';
    try { raw = decodeURIComponent(h.slice(5).replace(/\+/g, ' ')); } catch { raw = h.slice(5); }
    const base = new Date(); base.setHours(0, 0, 0, 0);
    const at = ([hh, mm]) => { const d = new Date(base); d.setHours(hh, mm, 0, 0); return d; };
    const events = [];
    for (const line of raw.split(/\r?\n/)) {
      const p = line.split('|');
      if (p.length < 4) continue;
      const st = parseTime(p[0]); const en = parseTime(p[1]);
      const flag = p[2].trim().toLowerCase();
      const title = p.slice(3).join('|').trim() || '(nincs cím)';
      const allDay = ['igen', 'yes', 'true', '1'].includes(flag) || !st || (p[0].trim() === '00:00' && p[1].trim() === '00:00');
      const s = st ? at(st) : at([0, 0]);
      let e = en ? at(en) : at([23, 59]);
      if (e <= s) e = at([23, 59]); // éjfélen átnyúló esemény
      events.push({ title, allDay, start: s.toISOString(), end: e.toISOString() });
    }
    events.sort((a, b) => new Date(a.start) - new Date(b.start));
    store.set('calCache', { day: dayKey(new Date()), at: Date.now(), events });
    store.set('calEver', true);
    history.replaceState(null, '', APP_URL);
    return 'brief';
  }
  if (h === '#aar' || h === '#brief') { history.replaceState(null, '', APP_URL); return h.slice(1); }
  // Szinkron-beállító link: …#szinkron=<adatbázis címe>  (csak a cím; a tokent te illeszted be)
  if (h.startsWith('#szinkron=')) {
    let u = ''; try { u = decodeURIComponent(h.slice(10)); } catch { /* */ }
    if (/^https:\/\/[a-z0-9.-]+\.upstash\.io\/?$/i.test(u)) { sync.url = u.replace(/\/$/, ''); store.set('sync', sync); }
    history.replaceState(null, '', APP_URL);
    return 'settings';
  }
  return null;
}

function todaysEvents() {
  const c = store.get('calCache', null);
  return c && c.day === dayKey(new Date()) ? c : null;
}
function renderBrief() {
  const now = new Date();
  const cache = todaysEvents();
  const blocks = todayBlocks();
  const events = (cache ? cache.events : []).concat(blocks.map(blockEvent))
    .sort((a, b) => new Date(a.start) - new Date(b.start));
  const hasPlan = !!planWeek();
  const allDay = events.filter((e) => e.allDay);
  const timed = events.filter((e) => !e.allDay);
  const next = timed.find((e) => new Date(e.start) > now);
  const run = `<a class="tx" href="${SHORTCUT_RUN}">[NAPTÁR BEOLVASÁSA]</a>`;
  let h = '';

  h += L('NAPIPARANCS');
  h += L(dDate(now));
  h += RULE;

  h += L('1. HELYZET');
  if (cache || hasPlan) {
    h += H('', `Mai események: ${events.length}.`);
    h += H('', `Első kezdés: ${timed.length ? hm(new Date(timed[0].start)) : 'nincs'}.`);
    h += H('', next ? `Következő: ${hm(new Date(next.start))} ${esc(next.title)}.` : 'Következő: nincs.');
    if (cache) h += H('', `<span class="dim">Naptár beolvasva: ${hm(new Date(cache.at))}.</span> ${run}`);
    if (hasPlan) h += H('', `<span class="dim">Terv a Macről. ${esc(syncLine())}</span>`);
  } else {
    h += H('', `Naptáradat: NINCS. ${run}`);
  }
  h += BLANK;

  h += L('2. FELADAT');
  h += goalsHtml(3);
  h += BLANK;

  h += L('3. VÉGREHAJTÁS (ütemterv)');
  if (planEditing) { h += planEditorHtml(); }
  else {
  if (!cache && !hasPlan) h += H('', 'Nincs adat. Lásd 1. pont.');
  else if (!events.length) h += H('', 'Nincs időponthoz kötött feladat.');
  allDay.forEach((e) => { h += H('EGÉSZ NAP   ', esc(e.title)); });
  let nowPlaced = false;
  const nowLine = () => H('', `&gt;&gt;&gt; MOST ${hm(now)}`);
  for (const e of timed) {
    const s = new Date(e.start); const en = new Date(e.end);
    if (!nowPlaced && s > now) { h += nowLine(); nowPlaced = true; }
    let status = '';
    if (en <= now) status = ' – LEZÁRVA';
    else if (s <= now) { status = ' – FOLYAMATBAN'; nowPlaced = true; }
    const row = H(`${hm(s)}–${hm(en)} `, `${esc(e.title)}${status}`);
    h += en <= now ? row.replace('class="h"', 'class="h past"') : row;
  }
  if (timed.length && !nowPlaced) h += nowLine();
  }
  if (hasPlan) h += H('', `<button class="tx" data-pedit>${planEditing ? '[KÉSZ]' : '[TERV SZERKESZTÉSE]'}</button>`);
  h += BLANK;

  const filed = isFilled(aars[aarDefaultDay()]);
  h += L('4. JELENTÉS');
  h += H('', `Esti jelentés (AAR) határideje: ${settings.evening}.`);
  h += H('', `Állapot: ${filed ? 'LEADVA.' : 'NINCS LEADVA.'}${filed ? '' : ' <button class="tx" data-goto="aar">[JELENTÉS ÍRÁSA]</button>'}`);
  h += RULE;

  $('#view-brief').innerHTML = h;
}

/* ---------- AAR ---------- */
let aarDay = aarDefaultDay();
let saveTimer = null;
function renderAar() {
  const d = fromKey(aarDay);
  const todayKey = dayKey(new Date());
  $('#aarDate').textContent = dDate(d) + (aarDay === todayKey ? ' (MA)' : '');
  $('#aarNext').disabled = aarDay >= todayKey;
  const e = aars[aarDay] || {};
  const f = $('#aarForm');
  ['plan', 'actual', 'why', 'next'].forEach((k) => { f.elements[k].value = e[k] || ''; });
  $('#aarStatus').textContent = e.savedAt ? `MENTVE: ${hm(new Date(e.savedAt))}` : 'A beírt szöveg automatikusan mentődik.';
  renderGoals();
}
function shiftAar(delta) {
  const d = fromKey(aarDay); d.setDate(d.getDate() + delta);
  const k = dayKey(d);
  if (k > dayKey(new Date())) return;
  aarDay = k; renderAar();
}
$('#aarPrev').addEventListener('click', () => shiftAar(-1));
$('#aarNext').addEventListener('click', () => shiftAar(1));
$('#aarForm').addEventListener('input', () => {
  $('#aarStatus').textContent = 'MENTÉS…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const f = $('#aarForm');
    const entry = { savedAt: Date.now() };
    ['plan', 'actual', 'why', 'next'].forEach((k) => { entry[k] = f.elements[k].value; });
    aars[aarDay] = entry; // üresen is megmarad, hogy a törlés is átmenjen a szinkronon
    saveAars();
    $('#aarStatus').textContent = `MENTVE: ${hm(new Date())}`;
  }, 500);
});


/* ---------- Szinkron a Mac „Irányítópult” appal (Upstash Redis REST) ----------
   Hash-ek: fej (Fejürítő), het (heti terv), aar (jelentések); kulcs: celok.
   Elemenként a frissebb nyer (upd / savedAt = ezredmásodperc). */
const sync = Object.assign({ url: '', token: '' }, store.get('sync', {}));
const fej = store.get('fej', {});
const plan = store.get('plan', {});
let syncing = false; let syncAgain = false; let syncTimer = null;
let syncState = store.get('syncState', '');
const syncOn = () => !!(sync.url && sync.token);
function syncLine() { return syncOn() ? (syncState || 'Szinkron: még nem futott.') : 'Szinkron: kikapcsolva (BEÁLL. 4.).'; }
function syncSoon(ms = 1500) { if (!syncOn()) return; clearTimeout(syncTimer); syncTimer = setTimeout(syncNow, ms); }
async function redis(cmds) {
  const r = await fetch(sync.url.replace(/\/+$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + sync.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error(r.status === 401 ? 'hibás token' : 'HTTP ' + r.status);
  return (await r.json()).map((x) => { if (x.error) throw new Error(x.error); return x.result; });
}
function pairs(arr) {
  const o = {};
  for (let i = 0; i + 1 < (arr || []).length; i += 2) { try { o[arr[i]] = JSON.parse(arr[i + 1]); } catch { /* */ } }
  return o;
}
async function syncNow() {
  if (!syncOn()) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    const [rf, rh, ra, rc] = await redis([['HGETALL', 'fej'], ['HGETALL', 'het'], ['HGETALL', 'aar'], ['GET', 'celok']]);
    const cmds = [];
    let changed = false;
    const merge = (local, remote, ver, key) => {
      const out = [];
      for (const [k, v] of Object.entries(remote)) if (!local[k] || ver(v) > ver(local[k])) { local[k] = v; changed = true; }
      for (const [k, v] of Object.entries(local)) { const r = remote[k]; if (!r || ver(v) > ver(r)) out.push(k, JSON.stringify(v)); }
      if (out.length) cmds.push(['HSET', key, ...out]);
    };
    merge(fej, pairs(rf), (x) => x.upd || 0, 'fej');
    merge(plan, pairs(rh), (x) => x.upd || 0, 'het');
    merge(aars, pairs(ra), (x) => x.savedAt || 0, 'aar');
    let rg = null; try { rg = rc ? JSON.parse(rc) : null; } catch { /* */ }
    if (rg && (rg.upd || 0) > (goals.upd || 0)) { goals.long = rg.long || []; goals.weeks = rg.weeks || {}; goals.upd = rg.upd; changed = true; }
    else if (goals.upd && (!rg || goals.upd > (rg.upd || 0))) cmds.push(['SET', 'celok', JSON.stringify(goals)]);
    if (cmds.length) await redis(cmds);
    store.set('fej', fej); store.set('plan', plan); store.set('aar', aars); store.set('goals', goals);
    syncState = `Szinkron rendben: ${hm(new Date())}.`;
    if (changed) rerenderOpen();
  } catch (err) {
    syncState = `Szinkron hiba ${hm(new Date())}: ${err.message || err}.`;
  } finally {
    store.set('syncState', syncState);
    syncing = false;
    if (syncAgain) { syncAgain = false; syncSoon(500); }
    if (!$('#view-settings').hidden) $('#sStatus').textContent = syncLine();
  }
}
function rerenderOpen() {
  if (!$('#view-fej').hidden) renderFej(true);
  if (!$('#view-brief').hidden && !planEditing && !goalsEditing) renderBrief();
  if (!$('#view-log').hidden) renderLog();
}
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16))).toUpperCase();
const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

/* ---------- Mai terv a Macről ---------- */
let planEditing = false;
function mondayKey(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return dayKey(x); }
function planWeek() { return plan[mondayKey()] || null; }
function todayIdx() { return (new Date().getDay() + 6) % 7; }
function todayBlocks() {
  const w = planWeek(); if (!w) return [];
  return (w.blocks || []).filter((b) => b.day === todayIdx()).sort((a, b) => a.start - b.start);
}
const mm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
function blockEvent(b) {
  const base = new Date(); base.setHours(0, 0, 0, 0);
  const at = (m) => new Date(base.getTime() + m * 60000);
  const lock = (b.kind === 'vedett' || b.kind === 'barat') ? ' (védett)' : '';
  return { title: (b.title || '(nincs cím)') + lock, allDay: false, start: at(b.start).toISOString(), end: at(b.end).toISOString() };
}
function planEditorHtml() {
  let h = H('', '<span class="dim">Ez a Mac heti tervének mai napja. Amit itt átírsz, a Macen is átíródik.</span>');
  todayBlocks().forEach((b) => {
    h += `<div class="pe h" style="--in:3ch"><input type="time" step="900" data-pb="${b.id}" data-f="start" value="${mm(b.start)}">–<input type="time" step="900" data-pb="${b.id}" data-f="end" value="${mm(b.end)}"> <input name="t" data-pb="${b.id}" data-f="title" value="${esc(b.title)}" aria-label="Megnevezés"> <button class="tx" data-pdel="${b.id}">[X]</button></div>`;
  });
  h += H('', '<button class="tx" data-padd>[+ ÚJ BLOKK]</button>');
  return h;
}
function touchPlan() { const w = planWeek(); if (!w) return; w.upd = Date.now(); store.set('plan', plan); syncSoon(); }
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-pedit]')) { planEditing = !planEditing; renderBrief(); return; }
  const w = planWeek(); if (!w) return;
  const del = e.target.closest('[data-pdel]');
  if (del) { w.blocks = w.blocks.filter((b) => b.id !== del.dataset.pdel); touchPlan(); renderBrief(); return; }
  if (e.target.closest('[data-padd]')) {
    const s = Math.min(22 * 60, Math.ceil(nowMinutes() / 15) * 15);
    w.blocks.push({ id: newId(), title: 'Új blokk', kind: 'egyeb', area: 'szemelyes', day: todayIdx(), start: s, end: s + 60 });
    touchPlan(); renderBrief();
  }
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-pb]'); if (!el) return;
  const w = planWeek(); const b = w && w.blocks.find((x) => x.id === el.dataset.pb); if (!b) return;
  if (el.dataset.f === 'title') b.title = el.value.trim() || b.title;
  else if (el.value) {
    const v = minutesOf(el.value);
    if (el.dataset.f === 'start') { const dur = b.end - b.start; b.start = v; b.end = Math.min(24 * 60, v + dur); } else if (v > b.start) b.end = v;
  }
  touchPlan();
});

/* ---------- Fejürítő ---------- */
const AREA = { erme: 'ÉRME', vallalkozas: 'VÁLL.', egyetem: 'EGYETEM', cems: 'CEMS', szemelyes: 'SZEM.' };
let fejArea = null;
function renderFej(keepInput) {
  const typed = keepInput ? ($('#fejForm input') || {}).value || '' : '';
  const all = Object.values(fej).filter((n) => !n.deleted);
  const open = all.filter((n) => !n.struck).sort((a, b) => new Date(b.created) - new Date(a.created));
  const struckN = all.length - open.length;
  let h = L('FEJÜRÍTŐ') + RULE;
  h += '<form id="fejForm" class="gadd" autocomplete="off"><span>ÚJ:</span><input name="t" maxlength="300" enterkeyhint="done" aria-label="Új sor"><button class="tx">[+]</button></form>';
  h += L('CÍMKE: ' + Object.entries(AREA).map(([k, v]) => `<button class="tx${fejArea === k ? '' : ' dim'}" data-farea="${k}">${fejArea === k ? '[' + v + ']' : v}</button>`).join(' '));
  h += L('<span class="dim">Diktálás: koppints a mezőbe, majd a billentyűzet mikrofonjára.</span>');
  h += RULE;
  if (!open.length) h += L('Üres.');
  open.forEach((n) => {
    h += H('<button class="tx" data-fstrike="' + n.id + '" aria-label="Áthúzás">[&nbsp;]</button> ',
      esc(n.text) + (n.area ? ` <span class="dim">(${AREA[n.area] || esc(n.area)})</span>` : ''), 0, 4);
  });
  if (struckN) h += L(`<span class="dim">Áthúzva: ${struckN}.</span>`);
  h += RULE + L(`<span class="dim">${esc(syncLine())}</span>`);
  $('#view-fej').innerHTML = h;
  if (typed) $('#fejForm input').value = typed;
}
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'fejForm') return;
  e.preventDefault();
  const text = e.target.elements.t.value.trim(); if (!text) return;
  const id = newId();
  fej[id] = { id, text, area: fejArea, created: isoNow(), struck: false, upd: Date.now() };
  store.set('fej', fej); fejArea = null; renderFej(); syncSoon(500);
  $('#fejForm input').focus();
});
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-farea]');
  if (a) { fejArea = fejArea === a.dataset.farea ? null : a.dataset.farea; renderFej(true); return; }
  const s = e.target.closest('[data-fstrike]');
  if (s && fej[s.dataset.fstrike]) {
    const n = fej[s.dataset.fstrike]; n.struck = true; n.upd = Date.now();
    store.set('fej', fej); renderFej(true); syncSoon(500); toast('Áthúzva.');
  }
});

/* ---------- Napló ---------- */
function renderLog() {
  const today = new Date();
  const start = new Date(today); start.setDate(start.getDate() - 27);
  let marks = '';
  for (let i = 0; i < 28; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    marks += (isFilled(aars[dayKey(d)]) ? 'X' : '.') + (i % 7 === 6 ? ' ' : '');
  }
  let h = L('NAPLÓ') + RULE;
  h += L(`ELMÚLT 28 NAP (${dMD(start)}–${dMD(today)})`);
  h += H('', marks.trim());
  h += H('', '<span class="dim">X = leadva, . = hiányzik</span>');
  h += RULE;

  const keys = Object.keys(aars).filter((k) => isFilled(aars[k])).sort().reverse();
  if (!keys.length) h += L('Nincs leadott jelentés.');
  const labels = { plan: '1. TERV: ', actual: '2. VALÓSÁG: ', why: '3. ELTÉRÉS OKA: ', next: '4. LEGKÖZELEBB: ' };
  keys.forEach((k, i) => {
    const e = aars[k];
    h += L(dDate(fromKey(k)));
    for (const [f, l] of Object.entries(labels)) {
      h += H(l, (e[f] || '').trim() ? esc(e[f].trim()) : '–');
    }
    h += H('', `<button class="tx" data-edit="${k}">[MÓDOSÍTÁS]</button>`);
    if (i < keys.length - 1) h += THIN;
  });
  $('#view-log').innerHTML = h;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-edit]');
  if (b) { aarDay = b.dataset.edit; showTab('aar'); }
});

/* ---------- Beállítások ---------- */
function renderSettings() {
  $('#tEvening').value = settings.evening;
  $('#sUrl').value = sync.url; $('#sTok').value = sync.token;
  $('#sStatus').textContent = syncLine();
  $$('.appurl').forEach((el) => { el.textContent = APP_URL; });
}
$('#sSave').addEventListener('click', () => {
  sync.url = $('#sUrl').value.trim(); sync.token = $('#sTok').value.trim();
  store.set('sync', sync);
  $('#sStatus').textContent = syncOn() ? 'Szinkron indul…' : 'Szinkron: kikapcsolva.';
  syncNow();
});
$('#tEvening').addEventListener('change', (e) => { settings.evening = e.target.value || '21:00'; saveSettings(); });
$$('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
  const text = b.dataset.copy === 'aar' ? `${APP_URL}#aar` : `${APP_URL}#cal=`;
  try { await navigator.clipboard.writeText(text); toast('Kimásolva.'); } catch { window.prompt('Másold ki:', text); }
}));

/* Export / import */
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
$('#exportBtn').addEventListener('click', () => {
  download(`napi-parancs-${dayKey(new Date())}.json`, JSON.stringify({ version: 2, aar: aars, goals }, null, 2), 'application/json');
});
$('#importInput').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    let n = 0;
    for (const [k, v] of Object.entries(data.aar || {})) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v && typeof v === 'object') {
        if (!aars[k] || (v.savedAt || 0) > (aars[k].savedAt || 0)) { aars[k] = v; n++; }
      }
    }
    saveAars();
    if (data.goals && typeof data.goals === 'object') {
      const ids = new Set(goals.long.map((g) => g.id));
      (data.goals.long || []).forEach((g) => { if (g && g.id && !ids.has(g.id)) goals.long.push(g); });
      for (const [wk, list] of Object.entries(data.goals.weeks || {})) {
        if (!Array.isArray(list) || !/^\d{4}-\d{2}-\d{2}$/.test(wk)) continue;
        const cur = goals.weeks[wk] ||= [];
        const have = new Set(cur.map((g) => g.id));
        list.forEach((g) => { if (g && g.id && !have.has(g.id)) cur.push(g); });
      }
      saveGoals();
    }
    toast(`${n} nap AAR + célok importálva.`);
  } catch { toast('Hibás fájl.'); }
  e.target.value = '';
});

/* ---------- Eligazítás (bevezető) ---------- */
let introStep = 0;
let introReturn = null;
const introSteps = [
  () => L('1/7  A RENDSZER') + THIN +
    H('', 'Két app, egy közös tároló:') + BLANK +
    H('MAC       ', 'IRÁNYÍTÓPULT – heti tervezés nagy képernyőn: hét, határidők, Fejürítő.') +
    H('TELEFON   ', 'NAPI PARANCS (ez) – a nap: parancs, Fejürítő, esti jelentés.') +
    H('TÁROLÓ    ', 'Upstash – ezen át látja mindkettő ugyanazt. Percenként és megnyitáskor szinkronizál.') + BLANK +
    H('', 'Tervezni a Macen tervezel. Napközben a telefonnal élsz.'),
  () => L('2/7  A NAPI CIKLUS') + THIN +
    H('HÉTFŐ     ', 'Macen: heti terv. Fix pontok, határidők munkablokkjai, keretek (edzés, barátok, C1, feltöltődés).') +
    H('REGGEL    ', 'PARANCS fül – mi a helyzet, mik a célok, mi a mai ütemterv.') +
    H('NAPKÖZBEN ', 'FEJ fül – ami eszedbe jut vagy teendőként érkezik, diktáld be.') +
    H('ESTE      ', 'JELENTÉS fül – 4 kérdés (AAR). 21:00 körül magától ez nyílik.') +
    H('SZOMBAT   ', 'Kitekintés Claude-dal: mi hatott, min grindoltál feleslegesen.'),
  () => L('3/7  A FÜLEK (lent)') + THIN +
    H('PARANCS  ', 'Napiparancs. A [ ] jelre koppintva pipálod a heti célt.') +
    H('FEJ      ', 'Fejürítő: beírás, diktálás, címke, áthúzás.') +
    H('JELENTÉS ', 'Esti AAR. Magától mentődik. [<] [>] = korábbi nap.') +
    H('NAPLÓ    ', 'Az elmúlt 28 nap (X = leadva) és a korábbi jelentések.') +
    H('BEÁLL.   ', 'Szinkron, naptár-parancs, emlékeztetők, mentés.') + BLANK +
    H('', 'A szögletes zárójeles szöveg mindig gomb, pl. [TERV SZERKESZTÉSE].'),
  () => L('4/7  A MAI TERV') + THIN +
    H('', 'A PARANCS fül 3. VÉGREHAJTÁS pontja a Mac heti tervének mai napját mutatja.') + BLANK +
    H('1. ', 'Koppints: [TERV SZERKESZTÉSE].') +
    H('2. ', 'Írd át az időt vagy a nevet, [X] = törlés, [+ ÚJ BLOKK] = új.') +
    H('3. ', '[KÉSZ]. A változás a Macen is megjelenik.') + BLANK +
    H('', '<span class="dim">A „(védett)” blokk a te védett időd: a rendszer ide semmit nem tesz magától.</span>'),
  () => L('5/7  FEJÜRÍTŐ') + THIN +
    H('BEÍRÁS   ', 'FEJ fül → ÚJ: mező. Diktáláshoz a billentyűzet mikrofonja. A Siri magyarul nem tud, a diktálás igen.') +
    H('CÍMKE    ', 'Beírás előtt koppints egyre: ÉRME / VÁLL. / EGYETEM / CEMS / SZEM. Lehet címke nélkül is.') +
    H('ÁTHÚZÁS  ', 'A [ ] jel. Az áthúzás mindig a tiéd.') + BLANK +
    H('A MACEN  ', 'Irányítópult → jobb oldalsáv → Fejürítő. A „Claude-nak” gomb kimásolja a címke nélküli sorokat. Illeszd be az Irányítópult chatbe, és Claude besorolja őket.'),
  () => L('6/7  ADATOK ÉS SZINKRON') + THIN +
    H('- ', 'Az adat ezen a telefonon és a saját Upstash-tárolódban van. Előfizetés nincs.') +
    H('- ', 'A tároló kulcsa (token) csak a te két eszközödön van. Ne oszd meg.') +
    H('- ', 'Ha a lap alján „Szinkron hiba” áll: nézd meg a netet, majd BEÁLL. → [MENTÉS ÉS SZINKRON].') +
    H('- ', 'Mentés: BEÁLL. → [EXPORTÁLÁS], a Macen a meghajtó ikon.') + BLANK +
    H('', '<span class="dim">Mindig ugyanabban a böngészőben használd. Ha 7 napig nem nyitod meg, a böngésző törölheti a helyi adatot, de a szinkron visszahozza.</span>'),
  () => {
    const auto = store.get('autoDone', false);
    const home = store.get('homeDone', false);
    const ok = syncOn() && /rendben/.test(syncState);
    const mac = !!planWeek();
    const box = (v) => `[${v ? 'X' : '&nbsp;'}] `;
    return L('7/7  ELLENŐRZŐLISTA') + THIN +
      H(box(ok), `Telefon szinkron beállítva.${ok ? '' : ' <button class="tx" data-goto="settings">[BEÁLL.]</button>'}`, 3, 4) +
      H(box(mac), `Mac szinkron beállítva (Irányítópult → Szinkron gomb).${mac ? '' : ' <span class="dim">A mai terv még nem jött át.</span>'}`, 3, 4) +
      H(`<button class="tx" id="homeToggle">${box(home)}</button>`, 'Az app a főképernyőn (Megosztás → Főképernyőhöz adás). Ezt te pipálod.', 3, 4) +
      H(`<button class="tx" id="autoToggle">${box(auto)}</button>`, 'Esti emlékeztető beállítva (BEÁLL. 2.). Ezt is te pipálod.', 3, 4) + BLANK +
      H('', '<span class="dim">Nem kell most mindennek készen lennie. Később is itt van: BEÁLL. → [ELIGAZÍTÁS ÚJRA].</span>');
  },
];
function renderIntro() {
  const last = introStep === introSteps.length - 1;
  $('#view-intro').innerHTML = L('ELIGAZÍTÁS') + RULE + introSteps[introStep]() + RULE +
    L(`${introStep > 0 ? '<button class="tx" id="introPrev">[&lt; VISSZA]</button>   ' : ''}<button class="tx" id="introNext">${last ? '[KEZDÉS]' : '[TOVÁBB &gt;]'}</button>`) +
    (last ? '' : L('<button class="tx dim" id="introSkip">[KIHAGYÁS]</button>'));
}
function openIntro(step = 0) {
  introStep = step;
  $$('.view').forEach((v) => { v.hidden = v.id !== 'view-intro'; });
  $('.tabs').hidden = true;
  renderIntro(); window.scrollTo(0, 0);
}
function closeIntro() {
  store.set('introSeen5', true);
  $('.tabs').hidden = false;
  showTab(introReturn || startTab());
}
// A „[HOGYAN?]” gomb a beállításokra visz: előtte lezárjuk az eligazítást.
document.addEventListener('click', (e) => {
  if (e.target.closest('#view-intro [data-goto]')) { store.set('introSeen5', true); $('.tabs').hidden = false; }
}, true);
document.addEventListener('click', (e) => {
  const id = e.target.closest('button')?.id;
  if (!id || $('#view-intro').hidden) return;
  if (id === 'introNext') {
    if (introStep < introSteps.length - 1) { introStep++; renderIntro(); window.scrollTo(0, 0); } else closeIntro();
  }
  if (id === 'introPrev') { introStep--; renderIntro(); window.scrollTo(0, 0); }
  if (id === 'introSkip') closeIntro();
  if (id === 'autoToggle') { store.set('autoDone', !store.get('autoDone', false)); renderIntro(); }
  if (id === 'homeToggle') { store.set('homeDone', !store.get('homeDone', false)); renderIntro(); }
});
$('#openIntro').addEventListener('click', () => { introReturn = 'settings'; openIntro(0); });

/* ---------- Indítás ---------- */
function startTab() {
  return (new Date().getHours() < 4 || nowMinutes() >= minutesOf(settings.evening) - 60) ? 'aar' : 'brief';
}
setInterval(() => {
  if (!$('#view-brief').hidden && !goalsEditing && !planEditing) renderBrief();
}, 30000);
const firstTab = importFromHash();
if (!store.get('introSeen5', false)) { introReturn = firstTab; openIntro(0); } else showTab(firstTab || startTab());

window.addEventListener('hashchange', () => { const t = importFromHash(); if (t) showTab(t); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if ($('#view-aar').hidden) aarDay = aarDefaultDay();
  if (!$('#view-brief').hidden && !planEditing) renderBrief();
  syncSoon(100);
});
syncSoon(300);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
