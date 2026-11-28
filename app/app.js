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
const fmtLong = new Intl.DateTimeFormat('hu-HU', { year: 'numeric', month: 'long', day: 'numeric' });
const fmtWeekday = new Intl.DateTimeFormat('hu-HU', { weekday: 'long' });
const fmtShort = new Intl.DateTimeFormat('hu-HU', { month: 'short', day: 'numeric', weekday: 'short' });
const fmtMD = new Intl.DateTimeFormat('hu-HU', { month: 'short', day: 'numeric' });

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
const saveAars = () => store.set('aar', aars);
const goals = Object.assign({ long: [], weeks: {} }, store.get('goals', {}));
const saveGoals = () => store.set('goals', goals);
['gtoken', 'calConnected'].forEach(store.del); // v1 (Google) maradványok

/* ---------- Fejléc ---------- */
function renderHeader() {
  const now = new Date();
  $('#weekday').textContent = fmtWeekday.format(now);
  $('#dateTitle').textContent = fmtLong.format(now);
  $('#clock').textContent = hm(now);
}

/* ---------- Fülek ---------- */
function showTab(name) {
  $$('.view').forEach((v) => { v.hidden = v.id !== `view-${name}`; });
  $$('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  if (name === 'brief') renderBrief();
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

function goalsHtml() {
  const wk = currentWeekKey();
  const week = goals.weeks[wk] || [];
  const ws = fromKey(wk); const we = new Date(ws); we.setDate(ws.getDate() + 6);
  const done = week.filter((g) => g.done).length;
  const pct = week.length ? Math.round((done / week.length) * 100) : 0;
  const del = (sec, id) => (goalsEditing ? `<button class="gdel" data-gdel="${sec}:${id}" aria-label="Törlés">✕</button>` : '');
  const add = (sec, ph) => (goalsEditing ? `<form class="gadd" data-gadd="${sec}"><input name="t" placeholder="${ph}" maxlength="140" enterkeyhint="done"><button class="btn">+</button></form>` : '');

  const longList = goals.long.length
    ? `<ul class="glong">${goals.long.map((g) => `<li><span>${esc(g.text)}</span>${del('long', g.id)}</li>`).join('')}</ul>`
    : (goalsEditing ? '' : '<p class="gempty">Még nincs hosszú távú cél.</p>');
  const weekList = week.length
    ? `<ul class="gweek">${week.map((g) => `<li class="${g.done ? 'done' : ''}"><label><input type="checkbox" data-gtoggle="${g.id}" ${g.done ? 'checked' : ''}><span>${esc(g.text)}</span></label>${del('week', g.id)}</li>`).join('')}</ul>`
    : (goalsEditing ? '' : '<p class="gempty">Erre a hétre még nincs cél.</p>');

  return `<div class="goals-head"><h2>Célok</h2><button class="link" data-gedit>${goalsEditing ? 'Kész' : 'Szerkesztés'}</button></div>
    <div class="gsec">
      <div class="glbl"><span>Hosszú táv</span></div>
      ${longList}${add('long', 'Új hosszú távú cél…')}
    </div>
    <div class="gsec">
      <div class="glbl"><span>E hét · ${esc(fmtMD.format(ws))} – ${esc(fmtMD.format(we))}</span>${week.length ? `<b>${done}/${week.length}</b>` : ''}</div>
      ${week.length ? `<div class="gbar"><i style="width:${pct}%"></i></div>` : ''}
      ${weekList}${add('week', 'Új heti cél…')}
    </div>`;
}
function renderGoals() { $$('.goals').forEach((el) => { el.innerHTML = goalsHtml(); }); }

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
document.addEventListener('change', (e) => {
  const t = e.target.closest('[data-gtoggle]');
  if (!t) return;
  const g = (goals.weeks[currentWeekKey()] || []).find((x) => x.id === t.dataset.gtoggle);
  if (g) { g.done = t.checked; saveGoals(); renderGoals(); }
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
    history.replaceState(null, '', APP_URL);
    return 'brief';
  }
  if (h === '#aar' || h === '#brief') { history.replaceState(null, '', APP_URL); return h.slice(1); }
  return null;
}

function todaysEvents() {
  const c = store.get('calCache', null);
  return c && c.day === dayKey(new Date()) ? c : null;
}
function renderCalendar() {
  const cache = todaysEvents();
  const state = $('#calState');
  state.hidden = !!cache;
  state.innerHTML = cache ? '' : `<p>Ma még nem jött adat a naptárból.</p>
    <a class="btn" href="${SHORTCUT_RUN}">„${SHORTCUT_NAME}” futtatása</a>
    <p class="small muted" style="margin:10px 0 0">Még nincs ilyen parancsod? <button class="link" data-goto="settings">Összerakás lépésről lépésre</button></p>`;
  $('#calUpdated').textContent = cache ? `Beolvasva ${hm(new Date(cache.at))}` : '';
  drawTimeline(cache ? cache.events : []);
}

function drawTimeline(events) {
  const now = new Date();
  const loaded = !!todaysEvents();
  const allDay = events.filter((e) => e.allDay);
  const timed = events.filter((e) => !e.allDay);

  $('#allDay').innerHTML = allDay.map((e) => `<span class="chip">${esc(e.title)}</span>`).join('');

  const upcoming = timed.filter((e) => new Date(e.end) > now);
  const next = timed.find((e) => new Date(e.start) > now);
  $('#statCount').textContent = loaded ? String(events.length) : '–';
  $('#statFirst').textContent = timed.length ? hm(new Date(timed[0].start)) : '–';
  if (next) {
    const mins = Math.round((new Date(next.start) - now) / 60000);
    $('#statNext').textContent = mins < 60 ? `${mins} perc` : hm(new Date(next.start));
  } else {
    $('#statNext').textContent = upcoming.length ? 'most' : '–';
  }

  const tl = $('#timeline');
  if (!timed.length) {
    tl.innerHTML = loaded ? '<li class="empty">Nincs időponthoz kötött esemény ma.</li>' : '';
    return;
  }
  let html = ''; let nowPlaced = false;
  for (const e of timed) {
    const s = new Date(e.start); const en = new Date(e.end);
    if (!nowPlaced && s > now) { html += `<li class="nowline"><span>most ${hm(now)}</span></li>`; nowPlaced = true; }
    const cls = en <= now ? 'past' : (s <= now ? 'now' : '');
    if (cls === 'now') nowPlaced = true;
    html += `<li class="ev ${cls}">
      <div class="t"><b>${hm(s)}</b>${hm(en)}</div><span class="dot"></span>
      <div class="body"><div class="title">${esc(e.title)}</div></div></li>`;
  }
  if (!nowPlaced) html += `<li class="nowline"><span>most ${hm(now)}</span></li>`;
  tl.innerHTML = html;
}

function renderBrief() {
  const late = nowMinutes() >= minutesOf(settings.evening) || new Date().getHours() < 4;
  $('#aarNudge').hidden = !(late && !isFilled(aars[aarDefaultDay()]));
  renderGoals();
  renderCalendar();
}
$('#calRefresh').setAttribute('href', SHORTCUT_RUN);

/* ---------- AAR ---------- */
let aarDay = aarDefaultDay();
let saveTimer = null;
function renderAar() {
  const d = fromKey(aarDay);
  const todayKey = dayKey(new Date());
  $('#aarDate').textContent = (aarDay === todayKey ? 'Ma · ' : '') + fmtShort.format(d);
  $('#aarNext').disabled = aarDay >= todayKey;
  const e = aars[aarDay] || {};
  const f = $('#aarForm');
  ['plan', 'actual', 'why', 'next'].forEach((k) => { f.elements[k].value = e[k] || ''; });
  $('#aarStatus').textContent = e.savedAt ? `Mentve ${hm(new Date(e.savedAt))}` : 'A beírt szöveg automatikusan mentődik.';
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
  $('#aarStatus').textContent = 'Mentés…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const f = $('#aarForm');
    const entry = { savedAt: Date.now() };
    ['plan', 'actual', 'why', 'next'].forEach((k) => { entry[k] = f.elements[k].value; });
    if (isFilled(entry)) aars[aarDay] = entry; else delete aars[aarDay];
    saveAars();
    $('#aarStatus').textContent = `Mentve ${hm(new Date())}`;
  }, 500);
});

/* ---------- Napló ---------- */
function renderLog() {
  const today = new Date();
  const start = new Date(today); start.setDate(start.getDate() - 27);
  let sq = '<div class="lbl">Elmúlt 4 hét (zöld = kész AAR)</div>';
  for (let i = 0; i < 28; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const k = dayKey(d);
    sq += `<div class="sq ${isFilled(aars[k]) ? 'done' : ''} ${k === dayKey(today) ? 'today' : ''}" title="${k}">${d.getDate()}</div>`;
  }
  $('#streak').innerHTML = sq;

  const keys = Object.keys(aars).filter((k) => isFilled(aars[k])).sort().reverse();
  if (!keys.length) { $('#logList').innerHTML = '<div class="empty">Még nincs mentett AAR.</div>'; return; }
  const labels = { plan: 'Terv', actual: 'Valóság', why: 'Eltérés oka', next: 'Legközelebb másképp' };
  $('#logList').innerHTML = keys.map((k) => {
    const e = aars[k];
    const dl = Object.entries(labels).filter(([f]) => (e[f] || '').trim())
      .map(([f, l]) => `<dt>${l}</dt><dd>${esc(e[f])}</dd>`).join('');
    return `<details><summary><span>${esc(fmtShort.format(fromKey(k)))}</span><small>${esc((e.next || e.plan || '').slice(0, 40))}</small></summary>
      <dl>${dl}</dl><button class="btn ghost small" data-edit="${k}">Szerkesztés</button><div style="height:12px"></div></details>`;
  }).join('');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-edit]');
  if (b) { aarDay = b.dataset.edit; showTab('aar'); }
});

/* ---------- Beállítások ---------- */
function renderSettings() {
  $('#tEvening').value = settings.evening;
  $$('.appurl').forEach((el) => { el.textContent = APP_URL; });
}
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

/* ---------- Indítás ---------- */
function startTab() {
  return (new Date().getHours() < 4 || nowMinutes() >= minutesOf(settings.evening) - 60) ? 'aar' : 'brief';
}
renderHeader();
setInterval(() => {
  renderHeader();
  if (!$('#view-brief').hidden) drawTimeline(todaysEvents()?.events || []);
}, 30000);
showTab(importFromHash() || startTab());

window.addEventListener('hashchange', () => { const t = importFromHash(); if (t) showTab(t); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  renderHeader();
  if ($('#view-aar').hidden) aarDay = aarDefaultDay();
  if (!$('#view-brief').hidden) renderBrief();
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
