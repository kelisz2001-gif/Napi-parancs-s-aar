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
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtLong = new Intl.DateTimeFormat('hu-HU', { year: 'numeric', month: 'long', day: 'numeric' });
const fmtWeekday = new Intl.DateTimeFormat('hu-HU', { weekday: 'long' });
const fmtShort = new Intl.DateTimeFormat('hu-HU', { month: 'short', day: 'numeric', weekday: 'short' });

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 2600);
}

const settings = Object.assign({ clientId: '', morning: '07:00', evening: '21:00' }, store.get('settings', {}));
const saveSettings = () => store.set('settings', settings);
const aars = store.get('aar', {});
const saveAars = () => store.set('aar', aars);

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

/* ---------- Google Naptár ---------- */
const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
let gisPromise = null;
function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisPromise) {
    gisPromise = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = res; s.onerror = () => { gisPromise = null; rej(new Error('A Google bejelentkezés nem töltődött be (nincs net?).')); };
      document.head.appendChild(s);
    });
  }
  return gisPromise;
}
function validToken() {
  const t = store.get('gtoken', null);
  return t && t.exp > Date.now() ? t.value : null;
}
async function requestToken(prompt) {
  if (!settings.clientId) throw new Error('Előbb add meg a Client ID-t a Beállításokban.');
  await loadGis();
  return new Promise((res, rej) => {
    const client = google.accounts.oauth2.initTokenClient({
      client_id: settings.clientId,
      scope: SCOPE,
      callback: (r) => {
        if (r.error) return rej(new Error(r.error_description || r.error));
        store.set('gtoken', { value: r.access_token, exp: Date.now() + (Number(r.expires_in || 3600) - 60) * 1000 });
        store.set('calConnected', true);
        res(r.access_token);
      },
      error_callback: (e) => rej(new Error(e?.message || 'A bejelentkezés megszakadt.')),
    });
    client.requestAccessToken({ prompt });
  });
}
async function gapi(path, token) {
  const r = await fetch(`https://www.googleapis.com/calendar/v3/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) { store.del('gtoken'); const e = new Error('A bejelentkezés lejárt.'); e.auth = true; throw e; }
  if (!r.ok) throw new Error(`Naptár hiba (${r.status})`);
  return r.json();
}
async function fetchToday(token) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(start); end.setDate(end.getDate() + 1);
  const list = await gapi('users/me/calendarList?minAccessRole=reader', token);
  const cals = (list.items || []).filter((c) => c.selected || c.primary);
  const qs = `timeMin=${encodeURIComponent(start.toISOString())}&timeMax=${encodeURIComponent(end.toISOString())}&singleEvents=true&orderBy=startTime&maxResults=100`;
  const results = await Promise.all(cals.map((c) =>
    gapi(`calendars/${encodeURIComponent(c.id)}/events?${qs}`, token)
      .then((d) => (d.items || []).map((e) => ({ e, color: c.backgroundColor })))
      .catch(() => [])));
  const events = results.flat()
    .filter(({ e }) => e.status !== 'cancelled' && !(e.attendees || []).some((a) => a.self && a.responseStatus === 'declined'))
    .map(({ e, color }) => ({
      title: e.summary || '(nincs cím)',
      allDay: !!e.start?.date,
      start: e.start?.dateTime || e.start?.date,
      end: e.end?.dateTime || e.end?.date,
      location: e.location || '',
      meet: e.hangoutLink || '',
      color: color || '',
    }))
    .sort((a, b) => new Date(a.start) - new Date(b.start));
  store.set('calCache', { day: dayKey(new Date()), at: Date.now(), events });
  return events;
}

let calBusy = false;
async function loadCalendar(interactive) {
  if (calBusy) return;
  calBusy = true;
  try {
    let token = validToken();
    if (!token) {
      if (!interactive) { renderCalendar(); return; }
      token = await requestToken(store.get('calConnected', false) ? '' : 'consent');
    }
    try { await fetchToday(token); }
    catch (e) {
      if (!e.auth || !interactive) throw e;
      token = await requestToken('');
      await fetchToday(token);
    }
    renderCalendar();
  } catch (e) {
    renderCalendar(e.message);
  } finally { calBusy = false; }
}

function renderCalendar(err) {
  const state = $('#calState');
  const cache = store.get('calCache', null);
  const today = dayKey(new Date());
  const events = cache && cache.day === today ? cache.events : null;
  state.hidden = true; state.innerHTML = '';

  if (!settings.clientId) {
    state.hidden = false;
    state.innerHTML = '<p>A naptár még nincs beállítva.</p><button class="btn" data-goto="settings">Beállítás</button>';
  } else if (!events) {
    state.hidden = false;
    state.innerHTML = `<p>${err ? esc(err) : 'Töltsd be a mai eseményeidet.'}</p><button class="btn" id="calLoadBtn">Naptár betöltése</button>`;
    $('#calLoadBtn').addEventListener('click', () => loadCalendar(true));
  } else if (err) {
    state.hidden = false;
    state.innerHTML = `<p class="small">${esc(err)} Az utoljára letöltött adatokat látod.</p>`;
  }

  $('#calUpdated').textContent = cache && cache.day === today ? `Frissítve ${hm(new Date(cache.at))}` : '';
  drawTimeline(events || []);
}

function drawTimeline(events) {
  const now = new Date();
  const allDay = events.filter((e) => e.allDay);
  const timed = events.filter((e) => !e.allDay);

  $('#allDay').innerHTML = allDay.map((e) => `<span class="chip" style="--c:${esc(e.color)}">${esc(e.title)}</span>`).join('');

  const upcoming = timed.filter((e) => new Date(e.end) > now);
  const next = timed.find((e) => new Date(e.start) > now);
  $('#statCount').textContent = events.length ? String(events.length) : (store.get('calCache', null) ? '0' : '–');
  $('#statFirst').textContent = timed.length ? hm(new Date(timed[0].start)) : '–';
  if (next) {
    const mins = Math.round((new Date(next.start) - now) / 60000);
    $('#statNext').textContent = mins < 60 ? `${mins} perc` : hm(new Date(next.start));
  } else {
    $('#statNext').textContent = upcoming.length ? 'most' : '–';
  }

  const tl = $('#timeline');
  if (!timed.length) {
    tl.innerHTML = events.length || store.get('calCache', null)?.day === dayKey(now)
      ? '<li class="empty">Nincs időponthoz kötött esemény ma.</li>' : '';
    return;
  }
  let html = ''; let nowPlaced = false;
  for (const e of timed) {
    const s = new Date(e.start); const en = new Date(e.end);
    if (!nowPlaced && s > now) { html += `<li class="nowline"><span>most ${hm(now)}</span></li>`; nowPlaced = true; }
    const cls = en <= now ? 'past' : (s <= now ? 'now' : '');
    if (cls === 'now') nowPlaced = true;
    const meta = [e.location && esc(e.location), e.meet && `<a href="${esc(e.meet)}" target="_blank" rel="noopener">Meet</a>`].filter(Boolean).join(' · ');
    html += `<li class="ev ${cls}" style="--c:${esc(e.color)}">
      <div class="t"><b>${hm(s)}</b>${hm(en)}</div><span class="dot"></span>
      <div class="body"><div class="title">${esc(e.title)}</div>${meta ? `<div class="meta">${meta}</div>` : ''}</div></li>`;
  }
  if (!nowPlaced) html += `<li class="nowline"><span>most ${hm(now)}</span></li>`;
  tl.innerHTML = html;
}

function renderBrief() {
  const late = nowMinutes() >= minutesOf(settings.evening) || new Date().getHours() < 4;
  $('#aarNudge').hidden = !(late && !isFilled(aars[aarDefaultDay()]));
  renderCalendar();
  loadCalendar(false);
}
$('#calRefresh').addEventListener('click', () => loadCalendar(true));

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
  // Utolsó 4 hét, hétfővel kezdve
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
  $('#clientId').value = settings.clientId;
  $('#tMorning').value = settings.morning;
  $('#tEvening').value = settings.evening;
  $('#calConnStatus').textContent = validToken() ? 'Csatlakoztatva.' : (store.get('calConnected', false) ? 'Korábban csatlakoztatva. A Reggel fülön frissíts.' : 'Nincs csatlakoztatva.');
}
$('#clientId').addEventListener('change', (e) => { settings.clientId = e.target.value.trim(); saveSettings(); store.del('gtoken'); renderSettings(); });
$('#tMorning').addEventListener('change', (e) => { settings.morning = e.target.value || '07:00'; saveSettings(); });
$('#tEvening').addEventListener('change', (e) => { settings.evening = e.target.value || '21:00'; saveSettings(); });
$('#calConnect').addEventListener('click', async () => {
  settings.clientId = $('#clientId').value.trim(); saveSettings();
  try { await requestToken('consent'); await fetchToday(validToken()); toast('Naptár csatlakoztatva.'); }
  catch (e) { toast(e.message); }
  renderSettings();
});
$('#calDisconnect').addEventListener('click', async () => {
  const t = validToken();
  if (t && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(t, () => {});
  ['gtoken', 'calConnected', 'calCache'].forEach(store.del);
  renderSettings(); toast('Leválasztva.');
});

/* Emlékeztetők: ismétlődő naptáresemény */
const APP_URL = location.href.split('#')[0].split('?')[0];
function nextStamp(time) {
  const [h, m] = time.split(':').map(Number);
  const d = new Date(); d.setHours(h, m, 0, 0);
  if (d <= new Date()) d.setDate(d.getDate() + 1);
  const e = new Date(d.getTime() + 10 * 60000);
  const f = (x) => `${x.getFullYear()}${pad(x.getMonth() + 1)}${pad(x.getDate())}T${pad(x.getHours())}${pad(x.getMinutes())}00`;
  return [f(d), f(e)];
}
const REM = {
  morning: { title: '☀ Reggeli brief', text: 'Nézd át a mai napot.' },
  evening: { title: '✎ Esti AAR', text: 'Mi volt a terv? Mi történt? Miért? Mit csinálok másképp?' },
};
function gcalLink(kind) {
  const [s, e] = nextStamp(settings[kind]);
  const p = new URLSearchParams({
    action: 'TEMPLATE', text: REM[kind].title, dates: `${s}/${e}`,
    details: `${REM[kind].text}\n${APP_URL}`, recur: 'RRULE:FREQ=DAILY',
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}
$('#remGcalMorning').addEventListener('click', () => window.open(gcalLink('morning'), '_blank'));
$('#remGcalEvening').addEventListener('click', () => window.open(gcalLink('evening'), '_blank'));
$('#remIcs').addEventListener('click', () => {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const ev = (kind) => {
    const [s, e] = nextStamp(settings[kind]);
    return ['BEGIN:VEVENT', `UID:napiparancs-${kind}@local`, `DTSTAMP:${stamp}`, `DTSTART:${s}`, `DTEND:${e}`,
      'RRULE:FREQ=DAILY', `SUMMARY:${REM[kind].title}`, `DESCRIPTION:${REM[kind].text}\\n${APP_URL}`, `URL:${APP_URL}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${REM[kind].title}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT'];
  };
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Napi parancs//HU', ...ev('morning'), ...ev('evening'), 'END:VCALENDAR'].join('\r\n');
  download('napi-parancs-emlekeztetok.ics', ics, 'text/calendar');
});

/* Export / import */
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1000);
}
$('#exportBtn').addEventListener('click', () => {
  download(`aar-naplo-${dayKey(new Date())}.json`, JSON.stringify({ version: 1, aar: aars }, null, 2), 'application/json');
});
$('#importInput').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const incoming = data.aar || {};
    let n = 0;
    for (const [k, v] of Object.entries(incoming)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v && typeof v === 'object') {
        if (!aars[k] || (v.savedAt || 0) > (aars[k].savedAt || 0)) { aars[k] = v; n++; }
      }
    }
    saveAars(); toast(`${n} nap importálva.`);
  } catch { toast('Hibás fájl.'); }
  e.target.value = '';
});

/* ---------- Indítás ---------- */
renderHeader();
setInterval(() => {
  renderHeader();
  if (!$('#view-brief').hidden) drawTimeline((store.get('calCache', null)?.day === dayKey(new Date()) ? store.get('calCache').events : []));
}, 30000);
renderSettings();
const startTab = (new Date().getHours() < 4 || nowMinutes() >= minutesOf(settings.evening) - 60) ? 'aar' : 'brief';
showTab(startTab);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { renderHeader(); if ($('#view-aar').hidden) aarDay = aarDefaultDay(); if (!$('#view-brief').hidden) renderBrief(); }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
