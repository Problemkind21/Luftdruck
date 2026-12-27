/* Luftdruck & Migräne – Oberfläche, Datenabruf, Speicher. Rechenlogik: logic.js */
(function () {
  'use strict';
  const L = window.Logic;
  const { MS_H, MS_D } = L;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const NS = 'http://www.w3.org/2000/svg';

  /* ---------- kleine Helfer ---------- */
  function h(tag, attrs) {
    const e = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (let i = 2; i < arguments.length; i++) [].concat(arguments[i]).forEach(c => {
      if (c == null || c === false) return;
      e.append(c.nodeType ? c : document.createTextNode(String(c)));
    });
    return e;
  }
  function sv(tag, attrs) {
    const e = document.createElementNS(NS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    for (let i = 2; i < arguments.length; i++) [].concat(arguments[i]).forEach(c => { if (c != null) e.append(c.nodeType ? c : document.createTextNode(String(c))); });
    return e;
  }
  const ICON_WARN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18.2v.1"/></svg>';
  const ICON_OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>';
  const icon = (svg, cls) => { const s = h('span', { class: cls || '' }); s.innerHTML = svg; return s.firstChild; };

  const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
  const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0, useGrouping: false });
  const f1 = v => nf1.format(v);
  const f0 = v => nf0.format(v);
  const fs1 = v => (Math.abs(v) < 0.05 ? '±' : v > 0 ? '+' : '−') + nf1.format(Math.abs(v));
  const fWT = new Intl.DateTimeFormat('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const fWD = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
  const fDM = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric' });
  const fDate = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
  const fTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
  const fShortDT = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const fMonthLong = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' });
  const pad = n => String(n).padStart(2, '0');
  const toInput = ms => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };
  const K = { settings: 'mp.settings.v1', diary: 'mp.diary.v1', map: 'mp.map.v1', fc: 'mp.fc.v1', meta: 'mp.meta.v1', checks: 'mp.checks.v1', remind: 'mp.remind.v1', follow: 'mp.follow.v1', bk: 'mp.backup.v1' };

  /* ---------- Android-App (Capacitor): echte Benachrichtigungen, Teilen ---------- */
  const CAP = window.Capacitor;
  const NATIVE = !!(CAP && CAP.isNativePlatform && CAP.isNativePlatform() && CAP.registerPlugin);
  const LN = NATIVE ? CAP.registerPlugin('LocalNotifications') : null;
  const FS = NATIVE ? CAP.registerPlugin('Filesystem') : null;
  const SH = NATIVE ? CAP.registerPlugin('Share') : null;
  async function nativeShare(name, text, title) {
    const r = await FS.writeFile({ path: name, data: text, directory: 'CACHE', encoding: 'utf8' });
    await SH.share({ title: title || name, dialogTitle: title || name, files: [r.uri] });
  }

  const TAGS = ['Stress', 'Schlafmangel', 'Wetter', 'Zyklus', 'Alkohol', 'Essen', 'Bildschirm', 'Sonstiges'];
  const DEFAULTS = { lat: 48.517, lon: 11.033, place: 'Petersdorf (86574)', thr: 6, meds: [], remind: true, remindAt: '20:00', followUp: true, followUpMin: 120, autoBackup: true };

  const state = {
    settings: Object.assign({}, DEFAULTS, store.get(K.settings, {})),
    attacks: store.get(K.diary, []),
    atkShown: 4,
    follow: store.get(K.follow, []),   // Nachfrage zur Wirkung: [{id: Anfalls-ID, due: ms}]
    checks: store.get(K.checks, {}),   // Tagesabfrage: {'2026-12-21': 'none' | 'light'}
    map: store.get(K.map, {}),      // Messwerte/Analyse (Vergangenheit)
    fc: store.get(K.fc, {}),         // Prognose (Zukunft), für Offline-Anzeige gespeichert
    all: {},
    meta: Object.assign({ lastOk: 0, error: null, cur: null, deep: 0, arch: {} }, store.get(K.meta, {})),
    range: 7, statDays: 90, tab: 'home', cal: null, selIdx: null
  };
  state.attacks = state.attacks.filter(a => a && typeof a.t === 'number');
  state.meta.error = null;
  if (!Array.isArray(state.settings.meds)) state.settings.meds = [];
  if (!state.checks || typeof state.checks !== 'object') state.checks = {};
  if (!Array.isArray(state.follow)) state.follow = [];
  const now0 = new Date();
  state.cal = { y: now0.getFullYear(), m: now0.getMonth() };
  let refreshing = false;

  function rebuildAll() { state.all = Object.assign({}, state.fc, state.map); }
  function saveMap() {
    const cut = L.hourIdx(Date.now()) - 24 * 800;
    for (const k of Object.keys(state.map)) if (+k < cut) delete state.map[k];
    store.set(K.map, state.map);
  }
  const saveMeta = () => store.set(K.meta, { lastOk: state.meta.lastOk, cur: state.meta.cur, deep: state.meta.deep, arch: state.meta.arch });
  const bk = store.get(K.bk, {});   // {last: ms, dirty: ms, err: text}
  const markDirty = () => { bk.dirty = Date.now(); store.set(K.bk, bk); };
  const saveChecks = () => { store.set(K.checks, state.checks); markDirty(); scheduleNative(); };
  const saveSettings = () => { store.set(K.settings, state.settings); markDirty(); scheduleNative(); };
  const saveDiary = () => { state.attacks.sort((a, b) => b.t - a.t); store.set(K.diary, state.attacks); markDirty(); scheduleNative(); };
  const saveFollow = () => { store.set(K.follow, state.follow); scheduleNative(); };

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toast.id);
    toast.id = setTimeout(() => { t.hidden = true; }, 2600);
  }

  /* ---------- Daten holen (Open-Meteo) ---------- */
  function qs(extra) {
    const s = state.settings;
    return 'latitude=' + encodeURIComponent(s.lat) + '&longitude=' + encodeURIComponent(s.lon) +
      '&hourly=pressure_msl&timezone=Europe%2FBerlin&timeformat=unixtime' + extra;
  }
  async function getJson(url) {
    // bewusst ohne AbortController/Optionen: manche Vorschau-Fenster (z. B. in Apps) können diese nicht weiterreichen
    let timer;
    const timeout = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('Zeitüberschreitung')), 20000); });
    try {
      const r = await Promise.race([fetch(url), timeout]);
      if (!r.ok) throw new Error('Server antwortet mit ' + r.status);
      return await r.json();
    } finally { clearTimeout(timer); }
  }
  function applyForecast(j) {
    if (!j || !j.hourly || !j.hourly.time) throw new Error('Unerwartete Antwort');
    const nowH = L.hourIdx(Date.now());
    const fc = {};
    const t = j.hourly.time, v = j.hourly.pressure_msl;
    for (let i = 0; i < t.length; i++) {
      if (v[i] == null) continue;
      const hh = L.hourIdx(t[i] * 1000), val = Math.round(v[i] * 10) / 10;
      if (hh <= nowH) state.map[hh] = val; else fc[hh] = val;
    }
    state.fc = fc;
    store.set(K.fc, fc);
    if (j.current && j.current.pressure_msl != null) state.meta.cur = { t: j.current.time * 1000, p: j.current.pressure_msl };
    rebuildAll();
    saveMap();
  }
  async function fetchForecast(pastDays) {
    return getJson('https://api.open-meteo.com/v1/forecast?' + qs('&current=pressure_msl&past_days=' + pastDays + '&forecast_days=8'));
  }
  async function fetchArchive(t) {
    const j = await getJson('https://archive-api.open-meteo.com/v1/archive?' + qs('&start_date=' + L.dayKey(t - 4 * MS_D) + '&end_date=' + L.dayKey(t + 3 * MS_D)));
    if (j && j.hourly) L.merge(state.map, j.hourly.time, j.hourly.pressure_msl, L.hourIdx(Date.now()));
    rebuildAll(); saveMap();
  }
  async function refresh(force) {
    if (refreshing) return;
    if (!force && Date.now() - state.meta.lastOk < 10 * 60 * 1000) return;
    refreshing = true;
    $('#refresh').classList.add('spin');
    try {
      let past = state.meta.lastOk ? Math.ceil((Date.now() - state.meta.lastOk) / MS_D) + 1 : 92;
      if (Object.keys(state.map).length < 48) past = 92;
      past = Math.min(92, Math.max(3, past));
      applyForecast(await fetchForecast(past));
      state.meta.lastOk = Date.now(); state.meta.error = null;
      saveMeta();
    } catch (e) {
      state.meta.error = (e && e.name === 'AbortError') ? 'Zeitüberschreitung' : String((e && e.message) || e);
    } finally {
      refreshing = false;
      $('#refresh').classList.remove('spin');
      renderAll();
    }
    if (!state.meta.error) ensureCoverage();
  }
  async function ensureCoverage() {
    const nowMs = Date.now();
    const need = state.attacks.filter(a => { const hh = L.hourIdx(a.t); return L.get(state.map, hh) == null || L.get(state.map, hh - 24) == null; });
    if (!need.length) return;
    let changed = false;
    if (need.some(a => a.t > nowMs - 88 * MS_D) && nowMs - state.meta.deep > 3600000) {
      state.meta.deep = nowMs;
      try { applyForecast(await fetchForecast(92)); changed = true; } catch (e) { /* offline: später erneut */ }
    }
    const old = need.filter(a => a.t <= nowMs - 88 * MS_D && !(state.meta.arch[a.id] && nowMs - state.meta.arch[a.id] < MS_D));
    for (const a of old.slice(0, 6)) {
      state.meta.arch[a.id] = nowMs;
      try { await fetchArchive(a.t); changed = true; } catch (e) { /* ignorieren */ }
    }
    if (changed) { saveMeta(); renderAll(); }
  }

  /* ---------- Anzeige: Luftdruck ---------- */
  function currentValue() {
    const nowH = L.hourIdx(Date.now());
    const c = state.meta.cur;
    if (c && Math.abs(Date.now() - c.t) < 3 * MS_H) return c.p;
    const v = L.get(state.all, nowH);
    return v;
  }
  function renderTop() {
    const s = state.settings;
    $('#place').textContent = s.place;
    const nowH = L.hourIdx(Date.now());
    const cur = currentValue();
    $('#cur').textContent = cur == null ? '–' : f1(cur);
    const d3 = L.delta(state.all, nowH, 3), d24 = L.delta(state.all, nowH, 24);
    const tr = $('#trend'); tr.textContent = '';
    if (cur == null) {
      tr.textContent = state.meta.error ? 'Noch keine Daten. Bitte Internetverbindung prüfen.' : 'Daten werden geladen …';
    } else {
      const word = d3 == null ? 'unbekannt' : Math.abs(d3) < 0.7 ? 'stabil' : d3 < 0 ? 'fällt' : 'steigt';
      tr.append(h('b', { text: word }));
      if (d3 != null) tr.append(' · ' + fs1(d3) + ' hPa in 3 Std.');
      if (d24 != null) tr.append(' · ' + fs1(d24) + ' hPa seit gestern');
    }
    const ws = L.warnings(state.all, nowH, nowH + 24 * 7, s.thr);
    const ongoing = d24 != null && Math.abs(d24) >= s.thr;
    const soon = ws.find(w => w.startH <= nowH + 24);
    const st = $('#state'); st.textContent = '';
    if (cur == null) { /* nichts */ }
    else if (ongoing) st.append(h('span', { class: 'chip warn' }, icon(ICON_WARN), 'Starker Druckwechsel'));
    else if (soon) st.append(h('span', { class: 'chip warn' }, icon(ICON_WARN), 'Wechsel in Kürze'));
    else st.append(h('span', { class: 'chip ok' }, icon(ICON_OK), 'Ruhige Lage'));
    const stamp = $('#stamp');
    if (state.meta.lastOk) {
      const d = new Date(state.meta.lastOk);
      const same = L.dayKey(d.getTime()) === L.dayKey(Date.now());
      stamp.textContent = 'Stand: ' + (same ? 'heute ' : fDM.format(d) + ' ') + fTime.format(d) + ' Uhr';
    } else stamp.textContent = '';
    const b = $('#banner');
    if (state.meta.error) {
      b.hidden = false;
      b.textContent = state.meta.lastOk
        ? 'Keine Verbindung – es werden die zuletzt geladenen Daten angezeigt.'
        : 'Die Wetterdaten konnten nicht geladen werden (' + state.meta.error + ').';
    } else b.hidden = true;
  }

  function niceStep(span) { return span <= 8 ? 2 : span <= 20 ? 5 : span <= 40 ? 10 : 20; }

  function drawChart() {
    const host = $('#chart');
    host.textContent = '';
    if (!host.clientWidth) return;
    const w = Math.round(host.clientWidth), hgt = 240, m = { l: 40, r: 12, t: 24, b: 26 };
    const now = Date.now(), fromMs = now - 48 * MS_H, toMs = now + state.range * MS_D;
    const pts = [];
    for (let hh = L.hourIdx(fromMs); hh <= L.hourIdx(toMs); hh++) pts.push({ h: hh, t: hh * MS_H, v: L.get(state.all, hh) });
    const vals = pts.map(p => p.v).filter(v => v != null);
    if (!vals.length) {
      host.append(h('p', { class: 'empty', text: state.meta.error ? 'Keine Daten – bitte Internetverbindung prüfen.' : 'Daten werden geladen …' }));
      return;
    }
    const lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    const step = niceStep(hi - lo);
    const ymin = Math.floor((lo - 1) / step) * step, ymax = Math.ceil((hi + 1) / step) * step;
    const pw = w - m.l - m.r, ph = hgt - m.t - m.b;
    const x = t => m.l + (t - fromMs) / (toMs - fromMs) * pw;
    const y = v => m.t + (ymax - v) / (ymax - ymin) * ph;
    const svg = sv('svg', { viewBox: '0 0 ' + w + ' ' + hgt, width: w, height: hgt, 'aria-hidden': 'true' });
    const clipId = 'clip' + Math.random().toString(36).slice(2, 7);
    svg.append(sv('defs', null, sv('clipPath', { id: clipId }, sv('rect', { x: m.l, y: m.t - 2, width: pw, height: ph + 4 }))));

    // Prognose-Fläche
    const xn = x(now);
    svg.append(sv('rect', { x: xn, y: m.t, width: Math.max(0, m.l + pw - xn), height: ph, fill: 'var(--tint)' }));
    // Gitter + y-Beschriftung
    for (let v = ymin; v <= ymax; v += step) {
      svg.append(sv('line', { class: v === ymin ? 'axis' : 'grid', x1: m.l, x2: m.l + pw, y1: y(v), y2: y(v) }));
      svg.append(sv('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, f0(v)));
    }
    svg.append(sv('text', { x: m.l - 6, y: 10, 'text-anchor': 'end' }, 'hPa'));
    // Tage
    const d = new Date(fromMs); d.setHours(0, 0, 0, 0);
    const todayKey = L.dayKey(now);
    for (; d.getTime() < toMs; d.setDate(d.getDate() + 1)) {
      const t0 = d.getTime(), nx = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      if (t0 > fromMs) svg.append(sv('line', { class: 'grid', x1: x(t0), x2: x(t0), y1: m.t, y2: m.t + ph }));
      const a = Math.max(t0, fromMs), b = Math.min(nx, toMs);
      if (x(b) - x(a) < 24) continue;
      const lab = L.dayKey(t0) === todayKey ? 'Heute' : fWD.format(d).replace('.', '');
      svg.append(sv('text', { x: (x(a) + x(b)) / 2, y: hgt - 7, 'text-anchor': 'middle' }, lab));
    }
    // Druckwechsel-Bänder
    const ws = L.warnings(state.all, L.hourIdx(fromMs), L.hourIdx(toMs), state.settings.thr);
    ws.forEach(wr => {
      const x0 = Math.max(m.l, x(wr.startH * MS_H)), x1 = Math.min(m.l + pw, x((wr.endH + 1) * MS_H));
      if (x1 > x0) svg.append(sv('rect', { x: x0, y: m.t, width: x1 - x0, height: ph, fill: 'var(--warn-bg)', stroke: 'none' }));
    });
    // Linie + Fläche
    let dLine = '', dArea = '', first = null, last = null;
    pts.forEach(p => {
      if (p.v == null) { if (last) { dArea += 'L' + x(last.t) + ',' + (m.t + ph) + 'Z'; } first = null; last = null; return; }
      const cmd = first ? 'L' : 'M';
      dLine += cmd + x(p.t).toFixed(1) + ',' + y(p.v).toFixed(1);
      dArea += first ? 'L' + x(p.t).toFixed(1) + ',' + y(p.v).toFixed(1) : 'M' + x(p.t).toFixed(1) + ',' + (m.t + ph) + 'L' + x(p.t).toFixed(1) + ',' + y(p.v).toFixed(1);
      if (!first) first = p; last = p;
    });
    if (last) dArea += 'L' + x(last.t).toFixed(1) + ',' + (m.t + ph) + 'Z';
    const g = sv('g', { 'clip-path': 'url(#' + clipId + ')' });
    g.append(sv('path', { d: dArea, fill: 'var(--s1)', opacity: '0.10' }));
    g.append(sv('path', { d: dLine, fill: 'none', stroke: 'var(--s1)', 'stroke-width': '2', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    svg.append(g);
    // Migräne-Marker
    state.attacks.filter(a => a.t >= fromMs && a.t <= toMs).forEach(a => {
      const ax = x(a.t);
      const v = L.get(state.all, L.hourIdx(a.t));
      const ay = v != null ? y(v) : m.t + ph - 8;
      svg.append(sv('line', { x1: ax, x2: ax, y1: m.t, y2: m.t + ph, stroke: 'var(--s2)', 'stroke-width': '1.5', opacity: '0.55' }));
      svg.append(sv('polygon', { points: [[ax, ay - 6], [ax + 6, ay], [ax, ay + 6], [ax - 6, ay]].map(p => p.join(',')).join(' '), fill: 'var(--s2)', stroke: 'var(--surface)', 'stroke-width': '2' }));
    });
    // Jetzt
    svg.append(sv('line', { x1: xn, x2: xn, y1: m.t - 4, y2: m.t + ph, stroke: 'var(--ink2)', 'stroke-width': '1.5', 'stroke-dasharray': '6 4' }));
    svg.append(sv('text', { x: xn, y: 10, 'text-anchor': 'middle', style: 'font-weight:600' }, 'Jetzt'));
    const vNow = L.get(state.all, L.hourIdx(now));
    if (vNow != null) svg.append(sv('circle', { cx: xn, cy: y(vNow), r: 4.5, fill: 'var(--s1)', stroke: 'var(--surface)', 'stroke-width': '2' }));
    // Fadenkreuz
    const cross = sv('g', { style: 'display:none' },
      sv('line', { class: 'cl', y1: m.t, y2: m.t + ph, stroke: 'var(--ink2)', 'stroke-width': '1' }),
      sv('circle', { class: 'cd', r: 5, fill: 'var(--s1)', stroke: 'var(--surface)', 'stroke-width': '2' }));
    svg.append(cross);
    const ov = sv('rect', { x: m.l, y: m.t, width: pw, height: ph, fill: 'transparent' });
    svg.append(ov);
    host.append(svg);
    const tip = h('div', { class: 'tip', hidden: true });
    host.append(tip);

    const valid = pts.filter(p => p.v != null);
    function showAt(idx) {
      if (!valid.length) return;
      idx = Math.max(0, Math.min(valid.length - 1, idx));
      state.selIdx = idx;
      const p = valid[idx], px = x(p.t), py = y(p.v);
      cross.style.display = '';
      $('.cl', cross).setAttribute('x1', px); $('.cl', cross).setAttribute('x2', px);
      $('.cd', cross).setAttribute('cx', px); $('.cd', cross).setAttribute('cy', py);
      const d24 = L.delta(state.all, p.h, 24);
      tip.textContent = '';
      tip.append(h('div', { class: 'v', text: f1(p.v) + ' hPa' }));
      tip.append(h('div', { class: 'l', text: fWT.format(p.t) + ' Uhr' + (p.t > now ? ' · Prognose' : '') }));
      if (d24 != null) tip.append(h('div', { class: 'l', text: fs1(d24) + ' hPa zu 24 Std. vorher' }));
      const near = state.attacks.find(a => Math.abs(a.t - p.t) < 1.5 * MS_H);
      if (near) tip.append(h('div', { style: 'font-weight:650', text: 'Migräne (Stärke ' + (near.sev || '?') + ')' }));
      tip.hidden = false;
      const tw = tip.offsetWidth;
      tip.style.left = (px + 14 + tw > w ? Math.max(0, px - 14 - tw) : px + 14) + 'px';
      tip.style.top = (m.t + 4) + 'px';
    }
    function fromEvent(ev) {
      const r = svg.getBoundingClientRect();
      const px = (ev.clientX - r.left) * (w / r.width);
      const t = fromMs + (px - m.l) / pw * (toMs - fromMs);
      let best = 0, bd = Infinity;
      valid.forEach((p, i) => { const dd = Math.abs(p.t - t); if (dd < bd) { bd = dd; best = i; } });
      showAt(best);
    }
    ov.addEventListener('pointerdown', fromEvent);
    ov.addEventListener('pointermove', ev => { if (ev.pointerType === 'mouse' || ev.buttons || ev.pointerType === 'touch') fromEvent(ev); });
    ov.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse') { tip.hidden = true; cross.style.display = 'none'; } });
    host.onkeydown = ev => {
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
      ev.preventDefault();
      const nowIdx = Math.max(0, valid.findIndex(p => p.t >= now));
      const cur = state.selIdx == null ? nowIdx : state.selIdx;
      showAt(cur + (ev.key === 'ArrowRight' ? 1 : -1) * (ev.shiftKey ? 6 : 1));
    };
    host.setAttribute('aria-label', 'Luftdruck-Diagramm, ' + f0(lo) + ' bis ' + f0(hi) + ' hPa. Mit den Pfeiltasten durch die Stunden gehen.');
    state.selIdx = null;
  }

  function renderAlerts() {
    const ul = $('#alerts'); ul.textContent = '';
    const nowH = L.hourIdx(Date.now()), thr = state.settings.thr;
    const ws = L.warnings(state.all, nowH - 1, nowH + 24 * 7, thr);
    if (!Object.keys(state.all).length) return;
    if (!ws.length) {
      ul.append(h('li', { class: 'ok' }, icon(ICON_OK), h('span', { text: 'Keine starken Druckwechsel (ab ' + thr + ' hPa zum Vortag) in den nächsten 7 Tagen erwartet.' })));
      return;
    }
    ws.forEach(wr => {
      const word = wr.dir === 'fall' ? 'Druckfall' : 'Druckanstieg';
      const a = wr.startH * MS_H, b = (wr.endH + 1) * MS_H;
      const when = (wr.startH <= nowH && wr.endH >= nowH) ? 'Gerade jetzt, bis ' + fWT.format(b) + ' Uhr' : fWT.format(a) + ' bis ' + fWT.format(b) + ' Uhr';
      ul.append(h('li', null, icon(ICON_WARN), h('span', null, h('b', { text: word + ' bis ' + f0(Math.abs(wr.peak)) + ' hPa' }), ' zum Vortag · ' + when)));
    });
  }

  function renderDays() {
    const box = $('#days'); const keepScroll = box.scrollLeft; box.textContent = '';
    if (!Object.keys(state.all).length) return;
    const now = Date.now(), nowH = L.hourIdx(now);
    const days = L.dailyStats(state.all, now - MS_D, 9);
    const ws = L.warnings(state.all, nowH - 30, nowH + 24 * 8, state.settings.thr);
    let todayEl = null;
    days.forEach((d, i) => {
      if (d.mean == null) return;
      const isToday = L.dayKey(d.start) === L.dayKey(now);
      const name = isToday ? 'Heute' : L.dayKey(d.start) === L.dayKey(now - MS_D) ? 'Gestern' : fWD.format(d.start).replace('.', '');
      const hasW = ws.some(wr => wr.startH * MS_H < d.end && (wr.endH + 1) * MS_H > d.start);
      const el = h('div', { class: 'day' + (isToday ? ' today' : '') },
        h('div', { class: 'n', text: name }),
        h('div', { class: 'd', text: fDM.format(d.start) + '.' }),
        h('div', { class: 'r', text: f0(d.min) + '–' + f0(d.max) }),
        h('div', { class: 'c', text: d.change == null ? 'hPa' : fs1(d.change) + ' hPa' }),
        hasW ? h('div', { class: 'w' }, icon(ICON_WARN), 'Wechsel') : null);
      if (isToday) todayEl = el;
      box.append(el);
    });
    box.scrollLeft = keepScroll || (todayEl ? Math.max(0, todayEl.offsetLeft - box.offsetLeft - 4) : 0);
    box.style.position = 'relative';
  }

  const RISK = {
    low: { t: 'Niedrig', cls: 'ok', ic: ICON_OK },
    mid: { t: 'Erhöht', cls: 'warn', ic: ICON_WARN },
    high: { t: 'Hoch', cls: 'serious', ic: ICON_WARN }
  };
  function renderRisk() {
    const box = $('#risk-tiles'); box.textContent = '';
    const thr = state.settings.thr, d0 = new Date();
    [[0, 'Heute'], [1, 'Morgen']].forEach(([off, label]) => {
      const start = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + off).getTime();
      const r = L.dayRisk(state.all, start, thr);
      const tile = h('div', { class: 'rtile' }, h('div', { class: 'l', text: label }));
      if (!r) tile.append(h('div', { class: 'muted', text: 'keine Daten' }));
      else {
        const c = RISK[r.level];
        tile.append(h('span', { class: 'chip ' + c.cls }, icon(c.ic), c.t),
          h('div', { class: 'm', text: (r.level === 'low' ? 'ruhig · ' : '') + (r.peak < 0 ? 'Druckfall' : 'Druckanstieg') + ' bis ' + f0(Math.abs(r.peak)) + ' hPa' }));
      }
      box.append(tile);
    });
  }

  const CHECK_LABEL = { none: 'Kein Kopfschmerz', light: 'Leichter Kopfschmerz' };
  function setCheck(key, val) { state.checks[key] = val; saveChecks(); renderCheckin(); toast('Gespeichert'); }
  function renderCheckin() {
    const box = $('#checkin'); box.textContent = '';
    const d0 = new Date();
    [[0, 'Wie ist es heute?', 'Heute'], [-1, 'Gestern nachtragen?', 'Gestern']].forEach(([off, q, name]) => {
      const dayMs = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + off).getTime();
      const key = L.dayKey(dayMs);
      const hasAttack = state.attacks.some(a => L.dayKey(a.t) === key);
      const st = hasAttack ? 'migraine' : state.checks[key] || null;
      if (off === -1 && st) return;
      const row = h('div', { class: 'ci' });
      if (st) {
        row.append(h('div', { class: 'ci-done' }, icon(ICON_OK), h('span', { text: name + ': ' + (st === 'migraine' ? 'Migräne eingetragen' : CHECK_LABEL[st]) }),
          st === 'migraine' ? null : h('button', { class: 'link', type: 'button', text: 'ändern', onclick: () => { delete state.checks[key]; saveChecks(); renderCheckin(); } })));
      } else {
        row.append(h('div', { class: 'ci-q', text: q }),
          h('div', { class: 'ci-b' },
            h('button', { class: 'btn', type: 'button', text: CHECK_LABEL.none, onclick: () => setCheck(key, 'none') }),
            h('button', { class: 'btn', type: 'button', text: CHECK_LABEL.light, onclick: () => setCheck(key, 'light') }),
            h('button', { class: 'btn primary', type: 'button', text: 'Migräne eintragen', onclick: () => openDialog(null, off === 0 ? Date.now() : dayMs + 12 * MS_H) })));
      }
      box.append(row);
    });
    const hint = h('p', { class: 'note-sm', text: 'Auch Tage ohne Migräne zu erfassen macht die Auswertung deutlich genauer.' });
    if (box.querySelector('.ci-q')) box.append(hint);
  }

  function renderHome() { renderTop(); renderRisk(); renderCheckin(); drawChart(); renderAlerts(); renderDays(); }

  /* ---------- Tagebuch ---------- */
  const sevWord = s => s <= 3 ? 'leicht' : s <= 6 ? 'mittel' : s <= 8 ? 'stark' : 'sehr stark';
  function pressureInfo(a) {
    const hh = L.hourIdx(a.t);
    const p = L.get(state.all, hh), d = L.delta(state.all, hh, 24);
    if (p == null) return '';
    return 'Luftdruck ' + f0(p) + ' hPa' + (d != null ? ' (' + fs1(d) + ' in 24 Std.)' : '');
  }
  function renderDiary() {
    const box = $('#diary'); box.textContent = '';
    if (!state.attacks.length) {
      box.append(h('div', { class: 'empty' }, h('p', { text: 'Noch keine Einträge.' }), h('p', { class: 'muted', text: 'Tippe oben auf „Migräne eintragen“, sobald wieder eine Migräne beginnt. So entsteht nach und nach die Auswertung.' })));
      return;
    }
    let curKey = '';
    state.attacks.forEach(a => {
      const mk = L.monthKey(a.t);
      if (mk !== curKey) { curKey = mk; box.append(h('div', { class: 'month-h', text: fMonthLong.format(a.t) })); }
      const sev = a.sev || 0;
      const badge = h('div', { class: 'sev', style: '--o:' + (0.18 + sev * 0.082).toFixed(2) }, h('span', { text: sev || '?' }));
      const meta = [fDate.format(a.t) + ', ' + fTime.format(a.t) + ' Uhr'];
      const body = h('div', { style: 'min-width:0;flex:1' },
        h('div', { class: 't', text: 'Stärke ' + sev + ' · ' + sevWord(sev) + (a.dur ? ' · ' + String(a.dur).replace('.', ',') + ' Std.' : '') }),
        h('div', { class: 'm', text: meta[0] }),
        pressureInfo(a) ? h('div', { class: 'm', text: pressureInfo(a) }) : null,
        a.meds && a.meds.length ? h('div', { class: 'm', text: 'Medikament: ' + a.meds.join(', ') + (a.eff ? ' · Wirkung ' + (a.eff === 'keine' ? 'keine' : a.eff) : '') }) : null,
        a.tags && a.tags.length ? h('div', { class: 'tags' }, a.tags.map(t => h('span', { class: 'tag', text: t }))) : null,
        a.note ? h('div', { class: 'note', text: a.note }) : null);
      box.append(h('button', { class: 'entry', type: 'button', onclick: () => openDialog(a), 'aria-label': 'Eintrag bearbeiten: ' + fDate.format(a.t) }, badge, body));
    });
  }

  const dlg = $('#dlg');
  let editing = null, selMeds = [], selEff = null;
  const EFFS = [['gut', 'gut'], ['teilweise', 'teilweise'], ['keine', 'keine Wirkung']];
  function buildTagChips(sel) {
    const box = $('#f-tags'); box.textContent = '';
    TAGS.concat((sel || []).filter(t => !TAGS.includes(t))).forEach(t => {
      box.append(h('button', { class: 'chipbtn', type: 'button', 'aria-pressed': sel.includes(t) ? 'true' : 'false', text: t, onclick: ev => { const b = ev.currentTarget; b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true'); } }));
    });
  }
  function buildMedChips() {
    const box = $('#f-meds'); box.textContent = '';
    const names = state.settings.meds.concat(selMeds.filter(n => !state.settings.meds.includes(n)));
    if (!names.length) { box.append(h('span', { class: 'muted', text: 'Noch keins gespeichert – unten hinzufügen.' })); return; }
    names.forEach(n => box.append(h('button', { class: 'chipbtn', type: 'button', 'aria-pressed': selMeds.includes(n) ? 'true' : 'false', text: n, onclick: ev => {
      const b = ev.currentTarget, on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      selMeds = on ? selMeds.concat(n) : selMeds.filter(x => x !== n);
    } })));
  }
  function buildEffChips() {
    const box = $('#f-eff'); box.textContent = '';
    EFFS.forEach(([v, label]) => box.append(h('button', { class: 'chipbtn', type: 'button', 'aria-pressed': selEff === v ? 'true' : 'false', text: label, onclick: () => { selEff = selEff === v ? null : v; buildEffChips(); } })));
  }
  function addMed() {
    const inp = $('#f-newmed'), n = inp.value.trim();
    if (!n) return;
    if (!state.settings.meds.includes(n)) { state.settings.meds.push(n); saveSettings(); renderMedList(); }
    if (!selMeds.includes(n)) selMeds.push(n);
    inp.value = ''; buildMedChips();
  }
  $('#f-addmed').addEventListener('click', addMed);
  $('#f-newmed').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); addMed(); } });
  function updateSevText() { const v = +$('#f-sev').value; $('#f-sev-v').textContent = v; $('#f-sev-t').textContent = sevWord(v); }
  function openDialog(a, presetT) {
    editing = a || null;
    $('#dlg-title').textContent = a ? 'Eintrag bearbeiten' : 'Migräne eintragen';
    $('#f-when').value = toInput(a ? a.t : (presetT || Date.now()));
    $('#f-when').max = toInput(Date.now() + 5 * 60000);
    $('#f-sev').value = a ? a.sev || 5 : 5;
    $('#f-dur').value = a && a.dur ? a.dur : '';
    $('#f-note').value = a && a.note ? a.note : '';
    selMeds = a && a.meds ? a.meds.slice() : [];
    selEff = a && a.eff ? a.eff : null;
    buildTagChips(a && a.tags ? a.tags : []);
    buildMedChips(); buildEffChips();
    $('#f-del').hidden = !a;
    updateSevText();
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }
  function closeDialog() { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); }
  $('#f-sev').addEventListener('input', updateSevText);
  $('#f-cancel').addEventListener('click', closeDialog);
  $('#add').addEventListener('click', () => openDialog(null));
  $('#f-del').addEventListener('click', () => {
    if (!editing) return;
    if (!confirm('Diesen Eintrag wirklich löschen?')) return;
    state.attacks = state.attacks.filter(x => x.id !== editing.id);
    state.follow = state.follow.filter(f => f.id !== editing.id); saveFollow();
    saveDiary(); closeDialog(); renderAll(); toast('Eintrag gelöscht');
  });
  $('#form').addEventListener('submit', ev => {
    ev.preventDefault();
    const t = new Date($('#f-when').value).getTime();
    if (!isFinite(t)) { toast('Bitte Datum und Uhrzeit angeben'); return; }
    if (t > Date.now() + 10 * 60000) { toast('Der Zeitpunkt liegt in der Zukunft'); return; }
    const dur = parseFloat(String($('#f-dur').value).replace(',', '.'));
    const rec = {
      id: editing ? editing.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      t, sev: +$('#f-sev').value,
      dur: isFinite(dur) && dur > 0 ? dur : null,
      tags: [...document.querySelectorAll('#f-tags .chipbtn[aria-pressed="true"]')].map(b => b.textContent),
      meds: selMeds.slice(),
      eff: selMeds.length ? selEff : null,
      note: $('#f-note').value.trim()
    };
    state.attacks = state.attacks.filter(x => !editing || x.id !== editing.id);
    state.attacks.push(rec);
    const dk = L.dayKey(t);
    if (state.checks[dk]) { delete state.checks[dk]; saveChecks(); }
    const hadMeds = !!(editing && editing.meds && editing.meds.length);
    state.follow = state.follow.filter(f => f.id !== rec.id);
    if (state.settings.followUp !== false && rec.meds.length && !rec.eff && !hadMeds) {
      state.follow.push({ id: rec.id, due: Date.now() + (+state.settings.followUpMin || 120) * 60000 });
    }
    saveFollow();
    saveDiary(); closeDialog(); renderAll(); toast('Gespeichert');
    ensureCoverage();
  });

  /* ---------- Auswertung ---------- */
  function statsAttacks() {
    if (!state.statDays) return state.attacks;
    const from = Date.now() - state.statDays * MS_D;
    return state.attacks.filter(a => a.t >= from);
  }
  function card(title, sub) { return h('div', { class: 'card' }, h('h2', { text: title }), sub ? h('p', { class: 'muted', text: sub }) : null); }
  function tile(v, l) { return h('div', { class: 'tile' }, h('div', { class: 'v', text: v }), h('div', { class: 'l', text: l })); }
  const pct = v => v == null ? '–' : f0(v) + ' %';

  function barChart(host, data) {
    host.textContent = '';
    const w = Math.max(280, Math.round(host.clientWidth || 320)), hgt = 176, m = { l: 26, r: 6, t: 18, b: 24 };
    const max = Math.max(2, ...data.map(d => d.count));
    const top = max % 2 && max > 4 ? max + 1 : max;
    const pw = w - m.l - m.r, ph = hgt - m.t - m.b, band = pw / data.length, bw = Math.min(24, band * 0.62);
    const y = v => m.t + (1 - v / top) * ph;
    const svg = sv('svg', { viewBox: '0 0 ' + w + ' ' + hgt, role: 'img', 'aria-label': 'Anfälle pro Monat: ' + data.map(d => d.label + ' ' + d.count).join(', ') });
    [0, top / 2, top].forEach((v, i) => {
      svg.append(sv('line', { class: i === 0 ? 'axis' : 'grid', x1: m.l, x2: w - m.r, y1: y(v), y2: y(v) }));
      svg.append(sv('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, f0(v)));
    });
    data.forEach((d, i) => {
      const cx = m.l + band * (i + 0.5), x0 = cx - bw / 2;
      if (d.count > 0) {
        const bh = ph * d.count / top, y0 = y(d.count), r = Math.min(4, bh);
        svg.append(sv('path', { d: 'M' + x0 + ',' + (m.t + ph) + 'V' + (y0 + r) + 'Q' + x0 + ',' + y0 + ' ' + (x0 + r) + ',' + y0 + 'H' + (x0 + bw - r) + 'Q' + (x0 + bw) + ',' + y0 + ' ' + (x0 + bw) + ',' + (y0 + r) + 'V' + (m.t + ph) + 'Z', fill: 'var(--s2)' }, sv('title', null, d.label + ' ' + d.year + ': ' + d.count)));
        svg.append(sv('text', { x: cx, y: y0 - 5, 'text-anchor': 'middle', style: 'fill:var(--ink);font-weight:600' }, String(d.count)));
      }
      svg.append(sv('text', { x: cx, y: hgt - 7, 'text-anchor': 'middle' }, d.label));
    });
    host.append(svg);
  }

  function relChart(host, res) {
    host.textContent = '';
    const w = Math.max(280, Math.round(host.clientWidth || 320)), hgt = 210, m = { l: 36, r: 10, t: 20, b: 26 };
    const all = [].concat(...res.curves.map(c => c.vals.filter(v => v != null)));
    if (!all.length) { host.append(h('p', { class: 'empty', text: 'Keine Druckdaten zu den Einträgen.' })); return; }
    const amax = Math.max(4, Math.ceil(Math.max(...all.map(Math.abs)) / 4) * 4);
    const pw = w - m.l - m.r, ph = hgt - m.t - m.b;
    const x = k => m.l + (k + 48) / 60 * pw, y = v => m.t + (amax - v) / (2 * amax) * ph;
    const svg = sv('svg', { viewBox: '0 0 ' + w + ' ' + hgt, role: 'img', 'aria-label': 'Mittlerer Luftdruckverlauf von 48 Stunden vor bis 12 Stunden nach Beginn der Anfälle' });
    const step = amax > 12 ? 8 : 4;
    for (let v = -amax; v <= amax; v += step) {
      svg.append(sv('line', { class: v === 0 ? 'axis' : 'grid', x1: m.l, x2: m.l + pw, y1: y(v), y2: y(v) }));
      svg.append(sv('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, (v > 0 ? '+' : v < 0 ? '−' : '') + f0(Math.abs(v))));
    }
    [-48, -36, -24, -12, 0, 12].forEach(k => svg.append(sv('text', { x: x(k), y: hgt - 7, 'text-anchor': 'middle' }, k === 0 ? '0' : (k < 0 ? '−' : '+') + Math.abs(k) + ' h')));
    const path = vals => { let d = '', pen = false; vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(res.rel[i]).toFixed(1) + ',' + y(v).toFixed(1); pen = true; }); return d; };
    res.curves.slice(-40).forEach(c => svg.append(sv('path', { d: path(c.vals), fill: 'none', stroke: 'var(--s1)', 'stroke-width': '1', opacity: '0.22' })));
    svg.append(sv('line', { x1: x(0), x2: x(0), y1: m.t, y2: m.t + ph, stroke: 'var(--ink2)', 'stroke-width': '1.5', 'stroke-dasharray': '6 4' }));
    svg.append(sv('text', { x: x(0), y: 11, 'text-anchor': 'middle', style: 'font-weight:600' }, 'Beginn'));
    svg.append(sv('path', { d: path(res.mean), fill: 'none', stroke: 'var(--s1)', 'stroke-width': '2.5', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    host.append(svg);
    host.append(h('div', { class: 'legend' }, h('span', null, h('i', { class: 'key-line' }), 'Mittelwert aller Anfälle'), h('span', null, h('i', { class: 'key-line', style: 'opacity:.3;border-top-width:1px' }), 'einzelne Anfälle')));
  }

  /* Luftdruck rund um einen Anfall: 2 Tage davor bis 2 Tage danach (soweit schon vergangen) */
  function attackChart(host, a) {
    host.textContent = '';
    const now = Date.now(), fromMs = a.t - 48 * MS_H, toMs = Math.min(a.t + 48 * MS_H, now);
    const w = Math.max(280, Math.round(host.clientWidth || 320)), hgt = 190, m = { l: 40, r: 10, t: 22, b: 26 };
    const pts = [];
    for (let hh = L.hourIdx(fromMs); hh <= L.hourIdx(toMs); hh++) pts.push({ t: hh * MS_H, v: L.get(state.all, hh) });
    const vals = pts.map(q => q.v).filter(v => v != null);
    if (vals.length < 6) { host.append(h('p', { class: 'empty', text: state.meta.error ? 'Keine Druckdaten – bitte Internetverbindung prüfen.' : 'Für diesen Zeitpunkt liegen noch keine Druckdaten vor.' })); return; }
    const lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), step = niceStep(hi - lo);
    const ymin = Math.floor((lo - 1) / step) * step, ymax = Math.ceil((hi + 1) / step) * step;
    const pw = w - m.l - m.r, ph = hgt - m.t - m.b, span = (a.t + 48 * MS_H) - fromMs;
    const x = t => m.l + (t - fromMs) / span * pw, y = v => m.t + (ymax - v) / (ymax - ymin) * ph;
    const svg = sv('svg', { viewBox: '0 0 ' + w + ' ' + hgt, role: 'img', 'aria-label': 'Luftdruck von 2 Tagen vor bis 2 Tage nach dem Anfall am ' + fDate.format(a.t) });
    for (let v = ymin; v <= ymax; v += step) {
      svg.append(sv('line', { class: v === ymin ? 'axis' : 'grid', x1: m.l, x2: m.l + pw, y1: y(v), y2: y(v) }));
      svg.append(sv('text', { x: m.l - 6, y: y(v) + 4, 'text-anchor': 'end' }, f0(v)));
    }
    svg.append(sv('text', { x: m.l - 6, y: 10, 'text-anchor': 'end' }, 'hPa'));
    // noch nicht vergangene Zeit grau
    if (toMs < a.t + 48 * MS_H) svg.append(sv('rect', { x: x(toMs), y: m.t, width: Math.max(0, m.l + pw - x(toMs)), height: ph, fill: 'var(--tint)' }));
    // Tage
    const d = new Date(fromMs); d.setHours(0, 0, 0, 0);
    const endMs = a.t + 48 * MS_H;
    for (; d.getTime() < endMs; d.setDate(d.getDate() + 1)) {
      const t0 = d.getTime(), nx = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      if (t0 > fromMs) svg.append(sv('line', { class: 'grid', x1: x(t0), x2: x(t0), y1: m.t, y2: m.t + ph }));
      const t1 = Math.max(t0, fromMs), t2 = Math.min(nx, endMs);
      if (x(t2) - x(t1) < 34) continue;
      svg.append(sv('text', { x: (x(t1) + x(t2)) / 2, y: hgt - 7, 'text-anchor': 'middle' }, fWD.format(d).replace('.', '') + ' ' + fDM.format(d)));
    }
    // Druckwechsel-Bänder
    L.warnings(state.all, L.hourIdx(fromMs), L.hourIdx(toMs), state.settings.thr).forEach(wr => {
      const x0 = Math.max(m.l, x(wr.startH * MS_H)), x1 = Math.min(m.l + pw, x((wr.endH + 1) * MS_H));
      if (x1 > x0) svg.append(sv('rect', { x: x0, y: m.t, width: x1 - x0, height: ph, fill: 'var(--warn-bg)' }));
    });
    // Druckkurve
    let dl = '', pen = false;
    pts.forEach(q => { if (q.v == null) { pen = false; return; } dl += (pen ? 'L' : 'M') + x(q.t).toFixed(1) + ',' + y(q.v).toFixed(1); pen = true; });
    svg.append(sv('path', { d: dl, fill: 'none', stroke: 'var(--s1)', 'stroke-width': '2.2', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    // Anfall
    const ax = x(a.t), v0 = L.get(state.all, L.hourIdx(a.t)), ay = v0 != null ? y(v0) : m.t + ph - 8;
    svg.append(sv('line', { x1: ax, x2: ax, y1: m.t, y2: m.t + ph, stroke: 'var(--s2)', 'stroke-width': '1.5', opacity: '0.7' }));
    svg.append(sv('polygon', { points: [[ax, ay - 6], [ax + 6, ay], [ax, ay + 6], [ax - 6, ay]].map(q => q.join(',')).join(' '), fill: 'var(--s2)', stroke: 'var(--surface)', 'stroke-width': '2' }));
    svg.append(sv('text', { x: Math.min(Math.max(ax, m.l + 30), m.l + pw - 30), y: 12, 'text-anchor': 'middle', style: 'font-weight:600' }, 'Anfall ' + fTime.format(a.t)));
    host.append(svg);
  }
  function attackCharts(list) {
    const c = card('Luftdruck rund um jeden Anfall', 'Der Luftdruck von 2 Tagen davor bis 2 Tage danach, soweit schon vergangen. So siehst du auf einen Blick, ob vor dem Anfall der Druck gefallen oder gestiegen ist.');
    const sorted = list.slice().sort((p, q) => q.t - p.t);
    if (!sorted.length) { c.append(h('p', { class: 'empty', text: 'Im gewählten Zeitraum ist kein Anfall eingetragen.' })); return { card: c, draw: () => {} }; }
    c.append(h('div', { class: 'legend' }, h('span', null, h('i', { class: 'key-line' }), 'Luftdruck'), h('span', null, h('i', { class: 'key-band' }), 'starker Druckwechsel'), h('span', null, h('i', { class: 'key-dia' }), 'Anfall')));
    const shown = sorted.slice(0, state.atkShown), hosts = [];
    shown.forEach(a => {
      const hh = L.hourIdx(a.t), thr = state.settings.thr;
      const d24 = L.delta(state.all, hh, 24), mx = L.maxDelta(state.all, hh, 12);
      const strong = mx != null && Math.abs(mx) >= thr;
      const head = h('div', { class: 'atk-h' },
        h('b', { text: fWT.format(a.t).replace(',', '') + ' Uhr · ' + fDM.format(a.t) + (a.sev != null ? ' · Stärke ' + a.sev : '') }));
      const info = h('div', { class: 'atk-i' });
      if (mx == null) info.append(h('span', { class: 'muted', text: 'keine Druckdaten' }));
      else info.append(
        h('span', { class: 'chip ' + (strong ? 'warn' : 'ok') }, icon(strong ? ICON_WARN : ICON_OK), strong ? (mx < 0 ? 'Druckfall' : 'Druckanstieg') : 'ruhiger Druck'),
        h('span', { class: 'muted', text: 'größte Änderung in den 12 Std. davor: ' + fs1(mx) + ' hPa' + (d24 != null ? ' · zum Anfallsbeginn: ' + fs1(d24) + ' hPa' : '') }));
      const host = h('div', { class: 'chart-host', style: 'touch-action:auto' });
      hosts.push([host, a]);
      c.append(h('div', { class: 'atk' }, head, info, host));
    });
    if (sorted.length > shown.length) c.append(h('button', { class: 'btn block', type: 'button', style: 'margin-top:12px', text: 'Weitere Anfälle anzeigen (' + (sorted.length - shown.length) + ')', onclick: () => { state.atkShown += 5; renderStats(); } }));
    return { card: c, draw: () => hosts.forEach(([host, a]) => attackChart(host, a)) };
  }

  function renderStats() {
    const box = $('#stats'); box.textContent = '';
    if (!state.attacks.length && !Object.keys(state.checks).length) {
      box.append(h('div', { class: 'card empty' }, h('p', { text: 'Noch keine Einträge zum Auswerten.' }), h('p', { class: 'muted', text: 'Beantworte auf der Startseite täglich „Wie ist es heute?“ und trage jede Migräne im Tagebuch ein – die Auswertung erscheint hier automatisch.' })));
      return;
    }
    const nowMs = Date.now(), list = statsAttacks();
    const fromMs = state.statDays ? nowMs - state.statDays * MS_D : null;
    const st = L.diaryStats(state.attacks, nowMs, state.statDays);

    // Überblick
    const c1 = card('Überblick', state.statDays ? 'Letzte ' + (state.statDays === 365 ? '12 Monate' : state.statDays + ' Tage') : 'Gesamter Zeitraum');
    c1.append(h('div', { class: 'tiles' },
      tile(String(st.count), 'Migräne-Anfälle'),
      tile(st.avgSev == null ? '–' : f1(st.avgSev), 'Ø Stärke (1–10)'),
      tile(st.daysSince == null ? '–' : st.daysSince === 0 ? 'heute' : String(st.daysSince), 'Tage seit dem letzten Anfall'),
      tile(st.avgInterval == null ? '–' : f1(st.avgInterval), 'Ø Tage zwischen Anfällen')));
    box.append(c1);

    // Luftdruck-Zusammenhang
    const thr = state.settings.thr;
    const res = L.analyze(list, state.all, thr, nowMs);
    const ad = L.analyzeDays(list, state.checks, state.all, thr, nowMs, fromMs);
    const vd = L.verdictDays(ad);
    const c2 = card('Luftdruck und Migräne', 'Hängen die Anfälle mit starken Druckwechseln zusammen? „Druckwechsel“ heißt: Der Druck weicht um ' + thr + ' hPa oder mehr von 24 Stunden vorher ab.');
    if (vd.level !== 'few') {
      c2.append(h('div', { class: 'verdict' },
        h('div', { class: 'big2', text: 'An Tagen mit starkem Druckwechsel gab es in ' + pct(ad.pStrong) + ' Migräne, an ruhigen Tagen in ' + pct(ad.pCalm) }),
        h('div', { class: 'muted', style: 'margin-top:4px', text: 'Ausgewertet: ' + ad.nStrong + ' Tage mit starkem und ' + ad.nCalm + ' Tage mit ruhigem Druck (' + ad.nMig + ' Migräne-Tage, ' + ad.nFree + ' Tage ohne).' }),
        h('div', { style: 'margin-top:8px;font-weight:600', text: vd.text })));
    } else if (res.nUsed) {
      const v = L.verdict(res);
      c2.append(h('div', { class: 'verdict' },
        h('div', { class: 'big2', text: res.strongN + ' von ' + res.nUsed + ' Anfällen (' + pct(res.strongPct) + ') begannen nach einem Druckwechsel ab ' + thr + ' hPa' }),
        h('div', { text: 'Zum Vergleich: Im gesamten Zeitraum gab es einen solchen Wechsel nur in ' + pct(res.basePct) + ' der Zeit.' }),
        h('div', { class: 'muted', style: 'margin-top:4px', text: 'Davon Druckfall: ' + res.fallN + ' · Druckanstieg: ' + res.riseN }),
        h('div', { style: 'margin-top:8px;font-weight:600', text: v.text })));
      c2.append(h('p', { class: 'note-sm', text: 'Erfasst: ' + ad.nMig + ' Migräne-Tage und ' + ad.nFree + ' Tage ohne Migräne. Für den genaueren Tagesvergleich werden mindestens 5 und 10 gebraucht – dafür täglich „Wie ist es heute?“ beantworten.' }));
      if (res.nUsed < res.nTotal) c2.append(h('p', { class: 'note-sm', text: res.nTotal - res.nUsed + ' Eintrag/Einträge ohne Druckdaten wurden nicht berücksichtigt.' }));
    } else {
      c2.append(h('div', { class: 'verdict', text: list.length ? 'Zu diesen Einträgen liegen noch keine Druckdaten vor. Sie werden beim Öffnen der App automatisch nachgeladen (Internet nötig).' : 'Im gewählten Zeitraum gibt es keine Einträge.' }));
    }
    let relHost = null;
    if (res.nUsed) {
      c2.append(h('h2', { text: 'Druckverlauf rund um den Anfall', style: 'margin-top:16px' }));
      c2.append(h('p', { class: 'muted', text: 'Änderung in hPa gegenüber dem Beginn, −48 bis +12 Stunden' }));
      relHost = h('div', { class: 'chart-host', style: 'touch-action:auto' }); c2.append(relHost);
    }
    if (vd.level !== 'few') {
      c2.append(h('h2', { text: 'Ab welchem Wechsel?', style: 'margin-top:16px' }));
      c2.append(h('p', { class: 'muted', text: 'Anteil der Tage mit Migräne, je nach Stärke des Druckwechsels' }));
      c2.append(h('table', { class: 't' },
        h('thead', null, h('tr', null, h('th', { text: 'Wechsel ab' }), h('th', { text: 'starker Wechsel' }), h('th', { text: 'ruhig' }))),
        h('tbody', null, ad.table.map(r => h('tr', null, h('td', { text: r.thr + ' hPa' }), h('td', { text: pct(r.pStrong) + ' (' + r.nStrong + ' Tage)' }), h('td', { text: pct(r.pCalm) + ' (' + r.nCalm + ')' }))))));
    } else if (res.nUsed) {
      c2.append(h('h2', { text: 'Ab welchem Wechsel?', style: 'margin-top:16px' }));
      c2.append(h('p', { class: 'muted', text: 'Anteil mit Druckwechsel ab … hPa (zu 24 Std. vorher)' }));
      c2.append(h('table', { class: 't' },
        h('thead', null, h('tr', null, h('th', { text: 'Wechsel ab' }), h('th', { text: 'vor Anfällen' }), h('th', { text: 'sonst' }))),
        h('tbody', null, res.table.map(r => h('tr', null, h('td', { text: r.thr + ' hPa' }), h('td', { text: pct(r.aPct) }), h('td', { text: pct(r.bPct) }))))));
    }
    c2.append(h('p', { class: 'note-sm', text: 'Hinweis: Das ist eine Beobachtung aus den eigenen Einträgen, kein Beweis. Auch Schlaf, Stress, Zyklus u. a. spielen mit.' }));
    box.append(c2);
    if (relHost) relChart(relHost, res);
    const ac = attackCharts(list);
    box.append(ac.card);
    ac.draw();

    // Medikamente
    if (state.attacks.some(a => a.meds && a.meds.length)) {
      const ms = L.medStats(state.attacks, nowMs, state.statDays);
      const cm = card('Medikamente', 'Aus den Einträgen im Tagebuch');
      cm.append(h('div', { class: 'tiles' }, tile(String(ms.n), 'Einnahmen im Zeitraum'), tile(String(ms.medDays), 'Tage mit Medikament')));
      cm.append(h('h2', { text: 'Einnahmetage pro Monat', style: 'margin-top:14px' }));
      cm.append(h('table', { class: 't' },
        h('thead', null, h('tr', null, h('th', { text: 'Monat' }), h('th', { text: 'Tage' }))),
        h('tbody', null, ms.months.map(m => h('tr', null, h('td', { text: m.label }), h('td', { text: String(m.days) }))))));
      const over = ms.months.filter(m => m.days >= 10);
      if (over.length) {
        cm.append(h('ul', { class: 'alerts' }, h('li', null, icon(ICON_WARN), h('span', null, h('b', { text: 'Hinweis: ' }),
          over.map(o => o.label + ' (' + o.days + ' Tage)').join(', ') + '. Ab 10 Einnahmetagen im Monat (bei einfachen Schmerzmitteln ab 15) bitte mit dem Arzt oder der Ärztin sprechen: Zu häufige Einnahme kann selbst Kopfschmerzen auslösen.'))));
      }
      if (ms.list.length) {
        cm.append(h('h2', { text: 'Nach Medikament', style: 'margin-top:14px' }));
        cm.append(h('table', { class: 't' },
          h('thead', null, h('tr', null, h('th', { text: 'Medikament' }), h('th', { text: 'Anzahl' }), h('th', { text: 'gut / teils / keine' }))),
          h('tbody', null, ms.list.map(o => h('tr', null, h('td', { text: o.name }), h('td', { text: String(o.count) }), h('td', { text: o.gut + ' / ' + o.teilweise + ' / ' + o.keine }))))));
      }
      cm.append(h('p', { class: 'note-sm', text: 'Gezählt werden nur Einnahmen, die im Tagebuch stehen.' }));
      box.append(cm);
    }

    // Monate
    const c3 = card('Anfälle pro Monat', 'Letzte 12 Monate');
    const bh = h('div', { class: 'chart-host', style: 'touch-action:auto' }); c3.append(bh);
    box.append(c3);
    barChart(bh, L.monthlyCounts(state.attacks, nowMs, 12));

    // Kalender
    const c4 = card('Kalender');
    const cal = L.calendar(state.attacks, state.cal.y, state.cal.m);
    const detail = h('p', { class: 'muted', style: 'margin-top:8px', text: 'Tag antippen für Details.' });
    c4.append(h('div', { class: 'cal-nav' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Vorheriger Monat', onclick: () => { const d = new Date(state.cal.y, state.cal.m - 1, 1); state.cal = { y: d.getFullYear(), m: d.getMonth() }; renderStats(); } }, icon('<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>')),
      h('b', { text: fMonthLong.format(new Date(state.cal.y, state.cal.m, 1)) }),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Nächster Monat', onclick: () => { const d = new Date(state.cal.y, state.cal.m + 1, 1); state.cal = { y: d.getFullYear(), m: d.getMonth() }; renderStats(); } }, icon('<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>'))));
    const grid = h('div', { class: 'cal' });
    ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].forEach(d => grid.append(h('div', { class: 'h', text: d })));
    for (let i = 0; i < cal.offset; i++) grid.append(h('div'));
    const todayKey = L.dayKey(nowMs);
    cal.days.forEach(d => {
      const chk = d.count ? null : state.checks[d.key];
      const cls = (d.count ? 'hit' : '') + (d.key === todayKey ? ' tdy' : '');
      const inner = d.count ? [h('small', { text: d.day }), d.maxSev || '!'] : [String(d.day), chk ? h('span', { class: 'ck', text: chk === 'none' ? '✓' : '○' }) : null];
      const lbl = d.count ? d.count + ' Anfall, max. Stärke ' + d.maxSev : chk === 'none' ? 'kein Kopfschmerz' : chk === 'light' ? 'leichter Kopfschmerz' : 'nichts erfasst';
      grid.append(h('button', { type: 'button', class: cls, 'aria-label': d.day + '. ' + lbl, onclick: () => {
        const dd = d.day + '.' + (state.cal.m + 1) + '.: ';
        detail.textContent = d.count ? dd + d.count + (d.count > 1 ? ' Anfälle' : ' Anfall') + ', höchste Stärke ' + d.maxSev + ' (' + d.items.map(a => fTime.format(a.t)).join(', ') + ' Uhr)' : dd + lbl;
      } }, inner));
    });
    c4.append(grid, detail);
    c4.append(h('p', { class: 'note-sm', text: 'Rosa = Migräne (Zahl = höchste Stärke des Tages) · ✓ kein Kopfschmerz · ○ leichter Kopfschmerz' }));
    box.append(c4);

    // Auslöser
    if (st.topTags.length) {
      const c5 = card('Häufige Auslöser', 'Aus deinen Angaben im Tagebuch');
      c5.append(h('div', { class: 'tag-list' }, st.topTags.map(t => h('span', { class: 'tag', style: 'font-size:14px;padding:4px 10px', text: t.tag + ' · ' + t.count + '×' }))));
      box.append(c5);
    }

    // Arztbericht
    const c6 = card('Arztbericht', 'Eine Seite mit Zusammenfassung, Monatsübersicht und allen Anfällen – zum Zeigen, Drucken oder als PDF speichern.');
    c6.append(h('button', { class: 'btn primary block', type: 'button', style: 'margin-top:10px', text: 'Arztbericht anzeigen', onclick: openReport }));
    box.append(c6);
  }

  /* ---------- Arztbericht ---------- */
  let repMonths = 6;
  const fShort = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  function renderReport() {
    const body = $('#rep-body'); body.textContent = '';
    const nowMs = Date.now(), thr = state.settings.thr;
    const f = new Date(nowMs); f.setMonth(f.getMonth() - repMonths); f.setHours(0, 0, 0, 0);
    const fromMs = f.getTime();
    const list = state.attacks.filter(a => a.t >= fromMs).sort((a, b) => a.t - b.t);
    const st = L.diaryStats(list, nowMs, 0), ms = L.medStats(list, nowMs, 0);
    const durs = list.map(a => a.dur).filter(x => typeof x === 'number');
    const eff = { gut: 0, teilweise: 0, keine: 0 };
    list.forEach(a => { if (a.meds && a.meds.length && a.eff) eff[a.eff]++; });
    const kv = (k, v) => h('tr', null, h('th', { text: k }), h('td', { text: v }));

    body.append(h('h1', { text: 'Migräne-Tagebuch' }),
      h('p', { class: 'rep-sub', text: 'Zeitraum ' + fShort.format(fromMs) + ' bis ' + fShort.format(nowMs) + ' · erstellt am ' + fShort.format(nowMs) }),
      h('p', { class: 'rep-name', text: 'Name: ______________________________' }),
      h('h2', { text: 'Zusammenfassung' }),
      h('table', { class: 'rt kv' }, h('tbody', null,
        kv('Migräne-Anfälle', String(list.length)),
        kv('Tage mit Migräne', String(st.days)),
        kv('Ø Stärke (1–10)', st.avgSev == null ? '–' : f1(st.avgSev) + ' (höchste ' + st.maxSev + ')'),
        kv('Ø Dauer', durs.length ? f1(durs.reduce((x, y) => x + y, 0) / durs.length) + ' Std. (' + durs.length + ' Angaben)' : '–'),
        kv('Tage mit Akutmedikament', String(ms.medDays)),
        kv('Wirkung der Medikamente', ms.n ? 'gut ' + eff.gut + ' · teilweise ' + eff.teilweise + ' · keine ' + eff.keine : '–'),
        kv('Häufige Auslöser', st.topTags.length ? st.topTags.map(t => t.tag + ' (' + t.count + '×)').join(', ') : '–'))));

    const rows = [];
    const cur = new Date(f.getFullYear(), f.getMonth(), 1);
    while (cur.getTime() <= nowMs) {
      const key = cur.getFullYear() + '-' + String(cur.getMonth() + 1).padStart(2, '0');
      const inM = list.filter(a => L.monthKey(a.t) === key);
      const sev = inM.map(a => a.sev).filter(x => typeof x === 'number');
      const md = new Set(inM.filter(a => a.meds && a.meds.length).map(a => L.dayKey(a.t))).size;
      rows.push(h('tr', null, h('td', { text: L.MONTHS[cur.getMonth()] + ' ' + cur.getFullYear() }), h('td', { text: String(inM.length) }), h('td', { text: sev.length ? f1(sev.reduce((x, y) => x + y, 0) / sev.length) : '–' }), h('td', { text: String(md) })));
      cur.setMonth(cur.getMonth() + 1);
    }
    body.append(h('h2', { text: 'Monatsübersicht' }),
      h('table', { class: 'rt' }, h('thead', null, h('tr', null, h('th', { text: 'Monat' }), h('th', { text: 'Anfälle' }), h('th', { text: 'Ø Stärke' }), h('th', { text: 'Tage mit Medikament' }))), h('tbody', null, rows)));

    const res = L.analyze(list, state.all, thr, nowMs);
    if (res.nUsed) {
      body.append(h('h2', { text: 'Luftdruck' }),
        h('p', { text: 'Bei ' + res.strongN + ' von ' + res.nUsed + ' Anfällen (' + pct(res.strongPct) + ') wich der Luftdruck in den 12 Stunden davor um ' + thr + ' hPa oder mehr von 24 Stunden zuvor ab. Im gesamten Zeitraum traf das auf ' + pct(res.basePct) + ' der Zeit zu. Beobachtung aus eigenen Aufzeichnungen, keine Diagnose.' }));
    }

    body.append(h('h2', { text: 'Alle Anfälle' }));
    if (!list.length) body.append(h('p', { text: 'Im Zeitraum sind keine Anfälle eingetragen.' }));
    else {
      body.append(h('table', { class: 'rt' },
        h('thead', null, h('tr', null, ['Datum', 'Zeit', 'Stärke', 'Dauer', 'Medikament (Wirkung)', 'Auslöser / Notiz', 'Luftdruck'].map(t => h('th', { text: t })))),
        h('tbody', null, list.map(a => {
          const hh = L.hourIdx(a.t), p = L.get(state.all, hh), d = L.delta(state.all, hh, 24);
          const med = a.meds && a.meds.length ? a.meds.join(', ') + (a.eff ? ' (' + a.eff + ')' : '') : '–';
          const txt = [(a.tags || []).join(', '), a.note].filter(Boolean).join(' – ') || '–';
          return h('tr', null, h('td', { text: fShort.format(a.t) }), h('td', { text: fTime.format(a.t) }), h('td', { text: a.sev == null ? '–' : String(a.sev) }),
            h('td', { text: a.dur ? String(a.dur).replace('.', ',') + ' Std.' : '–' }), h('td', { text: med }), h('td', { text: txt }),
            h('td', { text: p == null ? '–' : f0(p) + ' hPa' + (d != null ? ' (' + fs1(d) + ')' : '') }));
        }))));
    }
    body.append(h('p', { class: 'rep-foot', text: 'Erstellt mit der App „Luftdruck & Migräne“. Luftdruck auf Meereshöhe, in Klammern die Änderung zu 24 Stunden vorher. Wetterdaten: Open-Meteo.com. Keine ärztliche Diagnose.' }));
  }
  function openReport() { renderReport(); $('#report').hidden = false; document.body.classList.add('rep-open'); $('#report').scrollTop = 0; }
  function closeReport() { $('#report').hidden = true; document.body.classList.remove('rep-open'); }
  document.querySelectorAll('#rep-range [data-m]').forEach(b => b.addEventListener('click', () => {
    repMonths = +b.dataset.m;
    document.querySelectorAll('#rep-range [data-m]').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    renderReport();
  }));
  $('#rep-close').addEventListener('click', closeReport);
  if (NATIVE) $('#rep-print').textContent = 'Als Datei teilen';
  $('#rep-print').addEventListener('click', () => {
    if (NATIVE) {
      const css = 'body{font:14px/1.45 system-ui,sans-serif;color:#111;max-width:800px;margin:16px auto;padding:0 12px}h1{font-size:22px;margin:0}h2{font-size:16px;margin:20px 0 6px}table{width:100%;border-collapse:collapse;font-size:13px}th,td{border:1px solid #bbb;padding:5px 7px;text-align:left;vertical-align:top}thead th{background:#eee}table.kv th{width:42%;background:#f5f5f5}.rep-sub,.rep-foot{color:#555}.rep-foot{font-size:12px;margin-top:18px}@media print{tr{page-break-inside:avoid}}';
      const doc = '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Migräne-Tagebuch</title><style>' + css + '</style></head><body>' + $('#rep-body').innerHTML + '</body></html>';
      nativeShare('Migraene-Arztbericht-' + L.dayKey(Date.now()) + '.html', doc, 'Arztbericht').catch(e => { if (!/cancel/i.test(String(e && e.message || e))) toast('Teilen fehlgeschlagen'); });
      return;
    }
    try { window.print(); } catch (e) { toast('Drucken geht hier nicht – bitte im Browser öffnen'); }
  });

  /* ---------- Einstellungen & Sicherung ---------- */
  function renderMedList() {
    const box = $('#s-meds'); box.textContent = '';
    if (!state.settings.meds.length) { box.append(h('p', { class: 'muted', text: 'Noch keine gespeichert. Medikamente legst du direkt im Eintrag an.' })); return; }
    state.settings.meds.forEach(n => box.append(h('div', { class: 'medrow' }, h('span', { text: n }),
      h('button', { class: 'btn', type: 'button', text: 'Entfernen', 'aria-label': n + ' entfernen', onclick: () => { state.settings.meds = state.settings.meds.filter(x => x !== n); saveSettings(); renderMedList(); } }))));
  }

  function bindSettings() {
    const s = state.settings;
    renderMedList();
    $('#s-place').value = s.place; $('#s-lat').value = s.lat; $('#s-lon').value = s.lon;
    $('#s-thr').value = s.thr; $('#s-thr-v').textContent = s.thr + ' hPa';
    const save = () => store.set(K.settings, state.settings);
    $('#s-place').addEventListener('change', e => { s.place = e.target.value.trim() || DEFAULTS.place; save(); renderTop(); });
    const geo = () => {
      const la = parseFloat($('#s-lat').value), lo = parseFloat($('#s-lon').value);
      if (!(la >= -90 && la <= 90 && lo >= -180 && lo <= 180)) { toast('Ungültige Koordinaten'); return; }
      if (la === s.lat && lo === s.lon) return;
      s.lat = la; s.lon = lo; save();
      state.map = {}; state.fc = {}; state.meta.lastOk = 0; rebuildAll(); store.set(K.map, {}); store.set(K.fc, {}); saveMeta();
      toast('Ort geändert, Daten werden neu geladen'); refresh(true);
    };
    $('#s-lat').addEventListener('change', geo); $('#s-lon').addEventListener('change', geo);
    $('#s-thr').addEventListener('input', e => { s.thr = +e.target.value; $('#s-thr-v').textContent = s.thr + ' hPa'; save(); renderHome(); });
    $('#s-thr').addEventListener('change', () => { if (state.tab === 'stats') renderStats(); });
    $('#s-remind').checked = s.remind !== false;
    $('#s-remind-at').value = /^\d{2}:\d{2}$/.test(s.remindAt) ? s.remindAt : '20:00';
    $('#s-remind').addEventListener('change', e => { s.remind = e.target.checked; saveSettings(); if (!s.remind && rmDlg.open) rmDlg.close(); else checkReminder(); });
    $('#s-remind-at').addEventListener('change', e => { if (/^\d{2}:\d{2}$/.test(e.target.value)) { s.remindAt = e.target.value; saveSettings(); toast('Gespeichert'); } });

    $('#s-follow').checked = s.followUp !== false;
    $('#s-follow-min').value = String(s.followUpMin || 120);
    if (!$('#s-follow-min').value) $('#s-follow-min').value = '120';
    $('#s-follow').addEventListener('change', e => { s.followUp = e.target.checked; saveSettings(); });
    $('#s-follow-min').addEventListener('change', e => { s.followUpMin = +e.target.value; saveSettings(); toast('Gespeichert'); });
    if (NATIVE) {
      $('#bk-card').hidden = false;
      $('#s-bk').checked = s.autoBackup !== false;
      $('#s-bk').addEventListener('change', e => { s.autoBackup = e.target.checked; saveSettings(); if (s.autoBackup) autoBackup(false); });
      $('#s-bk-now').addEventListener('click', () => autoBackup(true));
      renderBkNote();
    }
    $('#s-remind-note').textContent = NATIVE
      ? 'Die App meldet sich abends selbst – auch wenn sie geschlossen ist – und nur, wenn für heute noch nichts eingetragen ist.'
      : 'Im Browser erscheint das Fenster nur, wenn die App geöffnet ist. Eine automatische Meldung bei geschlossener App gibt es nur mit der Android-App.';
    if (NATIVE) { $('#s-remind-test').hidden = false; $('#s-remind-test').addEventListener('click', testNotification); }
    const download = (name, type, text) => {
      if (NATIVE) { nativeShare(name, text).catch(e => { if (!/cancel/i.test(String(e && e.message || e))) toast('Speichern fehlgeschlagen'); }); return; }
      const url = URL.createObjectURL(new Blob([text], { type }));
      const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    };
    $('#exp-json').addEventListener('click', () => {
      download('migraene-sicherung-' + L.dayKey(Date.now()) + '.json', 'application/json', backupJson());
      toast('Sicherung gespeichert');
    });
    $('#exp-csv').addEventListener('click', () => {
      const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const rows = [['Datum', 'Uhrzeit', 'Stärke', 'Dauer_Std', 'Auslöser', 'Medikamente', 'Wirkung', 'Notiz', 'Luftdruck_hPa', 'Änderung_24h_hPa']];
      state.attacks.slice().sort((a, b) => a.t - b.t).forEach(a => {
        const hh = L.hourIdx(a.t), p = L.get(state.all, hh), d = L.delta(state.all, hh, 24), dt = new Date(a.t);
        rows.push([pad(dt.getDate()) + '.' + pad(dt.getMonth() + 1) + '.' + dt.getFullYear(), fTime.format(dt), a.sev, a.dur == null ? '' : String(a.dur).replace('.', ','), (a.tags || []).join(', '), (a.meds || []).join(', '), a.eff || '', a.note, p == null ? '' : String(p).replace('.', ','), d == null ? '' : String(Math.round(d * 10) / 10).replace('.', ',')]);
      });
      download('migraene-tagebuch-' + L.dayKey(Date.now()) + '.csv', 'text/csv;charset=utf-8', '\ufeff' + rows.map(r => r.map(q).join(';')).join('\r\n'));
      toast('Tabelle gespeichert');
    });
    $('#imp').addEventListener('change', e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const j = JSON.parse(rd.result);
          const list = (j.attacks || []).filter(a => a && typeof a.t === 'number' && a.t > 0);
          if (!Array.isArray(j.attacks)) throw new Error('keine Sicherung');
          const byId = new Map(state.attacks.map(a => [a.id, a]));
          list.forEach(a => byId.set(a.id || (a.t.toString(36) + Math.random().toString(36).slice(2, 5)), Object.assign({}, a, { id: a.id || (a.t.toString(36) + Math.random().toString(36).slice(2, 5)) })));
          state.attacks = [...byId.values()];
          if (j.checks && typeof j.checks === 'object') { Object.keys(j.checks).forEach(k => { if (/^\d{4}-\d{2}-\d{2}$/.test(k) && (j.checks[k] === 'none' || j.checks[k] === 'light') && !state.checks[k]) state.checks[k] = j.checks[k]; }); saveChecks(); }
          if (j.settings && Array.isArray(j.settings.meds)) { j.settings.meds.forEach(n => { if (typeof n === 'string' && n && !state.settings.meds.includes(n)) state.settings.meds.push(n); }); saveSettings(); renderMedList(); }
          saveDiary(); renderAll(); toast(list.length + ' Einträge eingespielt'); ensureCoverage();
        } catch (err) { toast('Datei konnte nicht gelesen werden'); }
        e.target.value = '';
      };
      rd.readAsText(f);
    });
  }

  /* ---------- Steuerung ---------- */
  /* ---------- Abend-Erinnerung ---------- */
  const rmDlg = $('#remind');
  const rmState = store.get(K.remind, {});   // {snooze: ms, done: 'YYYY-MM-DD'}
  const saveRm = () => store.set(K.remind, rmState);
  function dayDone(key) { return !!state.checks[key] || state.attacks.some(a => L.dayKey(a.t) === key); }
  const effDlg = $('#effdlg');
  let effFor = null;
  function dueFollow() {
    const keep = state.follow.filter(f => state.attacks.some(a => a.id === f.id && a.meds && a.meds.length && !a.eff));
    if (keep.length !== state.follow.length) { state.follow = keep; saveFollow(); }
    const now = Date.now();
    return keep.filter(f => f.due <= now).sort((a, b) => a.due - b.due)[0] || null;
  }
  function openEffDialog(f) {
    const a = state.attacks.find(x => x.id === f.id); if (!a) return;
    effFor = f.id;
    $('#eff-txt').textContent = (a.meds || []).join(', ') + ' · eingetragen für ' + fTime.format(a.t) + ' Uhr am ' + fDM.format(a.t);
    if (effDlg.showModal) effDlg.showModal(); else effDlg.setAttribute('open', '');
  }
  function closeEff() { if (effDlg.close) effDlg.close(); else effDlg.removeAttribute('open'); }
  function setEffect(id, val) {
    const a = state.attacks.find(x => x.id === id);
    state.follow = state.follow.filter(f => f.id !== id); saveFollow();
    if (!a) return;
    a.eff = val; saveDiary(); renderAll();
    if (effDlg.open && effFor === id) closeEff();
    toast('Wirkung eingetragen');
  }
  [['#eff-gut', 'gut'], ['#eff-teil', 'teilweise'], ['#eff-keine', 'keine']].forEach(([sel, v]) => $(sel).addEventListener('click', () => { if (effFor) setEffect(effFor, v); }));
  $('#eff-later').addEventListener('click', () => {
    const f = state.follow.find(x => x.id === effFor);
    if (f) { f.due = Date.now() + 30 * 60000; saveFollow(); }
    closeEff();
  });
  effDlg.addEventListener('cancel', () => { const f = state.follow.find(x => x.id === effFor); if (f) { f.due = Date.now() + 30 * 60000; saveFollow(); } });

  function checkReminder() {
    if (rmDlg.open || effDlg.open || dlg.open || !$('#report').hidden || document.hidden) return;
    const nowMs = Date.now();
    const f = dueFollow();
    if (f) { openEffDialog(f); return; }
    if (state.settings.remind === false) return;
    const now = new Date(), key = L.dayKey(now.getTime());
    const m = /^(\d{2}):(\d{2})$/.exec(state.settings.remindAt || '20:00');
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), m ? +m[1] : 20, m ? +m[2] : 0).getTime();
    if (nowMs < at || dayDone(key) || (rmState.snooze && nowMs < rmState.snooze)) return;
    if (rmDlg.showModal) rmDlg.showModal(); else rmDlg.setAttribute('open', '');
  }
  function closeRm() { if (rmDlg.close) rmDlg.close(); else rmDlg.removeAttribute('open'); }
  function answerRm(val) { setCheck(L.dayKey(Date.now()), val); closeRm(); }
  $('#rm-none').addEventListener('click', () => answerRm('none'));
  $('#rm-light').addEventListener('click', () => answerRm('light'));
  $('#rm-mig').addEventListener('click', () => { closeRm(); openDialog(null, Date.now()); });
  $('#rm-later').addEventListener('click', () => { rmState.snooze = Date.now() + 60 * 60 * 1000; saveRm(); closeRm(); });
  rmDlg.addEventListener('cancel', () => { rmState.snooze = Date.now() + 60 * 60 * 1000; saveRm(); });

  const REMIND_ID0 = 20000101;   // Benachrichtigungs-IDs = Datum als Zahl, z. B. 20261225
  let schedBusy = false, schedAgain = false, permWarned = false;
  async function scheduleNative() {
    if (!LN) return;
    if (schedBusy) { schedAgain = true; return; }
    schedBusy = true;
    try {
      const pend = await LN.getPending();
      const old = (pend.notifications || []).filter(n => n.id >= REMIND_ID0).map(n => ({ id: n.id }));
      if (old.length) await LN.cancel({ notifications: old });
      let perm = await LN.checkPermissions();
      if (perm.display !== 'granted') perm = await LN.requestPermissions();
      if (perm.display !== 'granted') {
        if (!permWarned) { permWarned = true; toast('Benachrichtigungen sind aus – bitte in den Android-Einstellungen für die App erlauben'); }
        return;
      }
      await LN.createChannel({ id: 'abend', name: 'Abend-Erinnerung', description: 'Frage „Wie ist es heute?“', importance: 4, visibility: 1 });
      await LN.registerActionTypes({ types: [{ id: 'WIRKUNG', actions: [{ id: 'gut', title: 'Gut' }, { id: 'teilweise', title: 'Teilweise' }, { id: 'keine', title: 'Keine Wirkung' }] }] });
      const m = /^(\d{2}):(\d{2})$/.exec(state.settings.remindAt || '20:00');
      const hh = m ? +m[1] : 20, mm = m ? +m[2] : 0;
      const now = new Date(), list = [];
      state.follow.forEach(f => {
        const a = state.attacks.find(x => x.id === f.id);
        if (!a || !(a.meds && a.meds.length) || a.eff || f.due < Date.now() + 10000) return;
        let hs = 0; for (let i = 0; i < f.id.length; i++) hs = (hs * 31 + f.id.charCodeAt(i)) | 0;
        list.push({ id: 30000000 + Math.abs(hs) % 9000000, title: 'Hat es geholfen?', body: a.meds.join(', ') + ' – tippe auf die Wirkung', channelId: 'abend', smallIcon: 'ic_stat_luftdruck', actionTypeId: 'WIRKUNG', extra: { attackId: f.id }, schedule: { at: new Date(f.due), allowWhileIdle: true } });
      });
      for (let d = 0; state.settings.remind !== false && d < 30; d++) {
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, hh, mm, 0);
        if (at.getTime() < Date.now() + 10000) continue;
        const key = L.dayKey(at.getTime());
        if (d === 0 && dayDone(key)) continue;
        list.push({ id: +key.replace(/-/g, ''), title: 'Luftdruck-App', body: 'Wie ist es heute? Kurz eintragen.', channelId: 'abend', smallIcon: 'ic_stat_luftdruck', schedule: { at, allowWhileIdle: true } });
      }
      if (list.length) await LN.schedule({ notifications: list });
    } catch (e) {
      console.error('Erinnerung planen fehlgeschlagen', e);
    } finally {
      schedBusy = false;
      if (schedAgain) { schedAgain = false; scheduleNative(); }
    }
  }
  if (LN) {
    LN.addListener('localNotificationActionPerformed', ev => {
      const id = ev && ev.notification && ev.notification.extra && ev.notification.extra.attackId;
      if (id && ['gut', 'teilweise', 'keine'].includes(ev.actionId)) setEffect(id, ev.actionId);
    });
  }

  /* ---------- Automatische Sicherung (Android-App) ---------- */
  const BK_DIR = 'Luftdruck-Sicherung';
  const backupJson = () => JSON.stringify({ app: 'luftdruck-migraene', version: 1, exported: new Date().toISOString(), settings: state.settings, attacks: state.attacks, checks: state.checks }, null, 1);
  let bkBusy = false;
  async function autoBackup(force) {
    if (!FS || bkBusy) return;
    if (!force) {
      if (state.settings.autoBackup === false) return;
      const hasData = state.attacks.length || Object.keys(state.checks).length;
      const changed = (bk.dirty || 0) > (bk.last || 0) || (!bk.last && hasData);
      if (!changed || (bk.last && Date.now() - bk.last < 20 * 3600000)) return;
    }
    bkBusy = true;
    try {
      const name = 'migraene-sicherung-' + L.dayKey(Date.now()) + '.json';
      await FS.writeFile({ path: BK_DIR + '/' + name, data: backupJson(), directory: 'DOCUMENTS', encoding: 'utf8', recursive: true });
      const ls = await FS.readdir({ path: BK_DIR, directory: 'DOCUMENTS' });
      const names = (ls.files || []).map(f => f.name || f).filter(n => /^migraene-sicherung-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse();
      for (const n of names.slice(7)) { try { await FS.deleteFile({ path: BK_DIR + '/' + n, directory: 'DOCUMENTS' }); } catch (e) { /* egal */ } }
      bk.last = Date.now(); bk.err = null; store.set(K.bk, bk);
      if (force) toast('Sicherung gespeichert');
    } catch (e) {
      bk.err = String(e && e.message || e).slice(0, 80); store.set(K.bk, bk);
      if (force) toast('Sicherung nicht möglich: ' + bk.err);
    } finally { bkBusy = false; renderBkNote(); }
  }
  function renderBkNote() {
    const n = $('#s-bk-note'); if (!n) return;
    n.textContent = bk.err ? 'Letzter Versuch fehlgeschlagen: ' + bk.err
      : bk.last ? 'Letzte Sicherung: ' + fShortDT.format(bk.last) + ' · Ordner „Dokumente/' + BK_DIR + '“'
      : 'Noch keine Sicherung erstellt.';
  }

  async function testNotification() {
    try {
      let perm = await LN.checkPermissions();
      if (perm.display !== 'granted') perm = await LN.requestPermissions();
      if (perm.display !== 'granted') { toast('Benachrichtigungen sind für die App ausgeschaltet'); return; }
      await LN.createChannel({ id: 'abend', name: 'Abend-Erinnerung', description: 'Frage „Wie ist es heute?“', importance: 4, visibility: 1 });
      await LN.schedule({ notifications: [{ id: 1, title: 'Luftdruck-App', body: 'Test: So sieht die Erinnerung aus.', channelId: 'abend', smallIcon: 'ic_stat_luftdruck', schedule: { at: new Date(Date.now() + 10000), allowWhileIdle: true } }] });
      toast('Test kommt in 10 Sekunden – App ruhig schließen');
    } catch (e) { toast('Test fehlgeschlagen: ' + (e && e.message || e)); }
  }

  function renderAll() {
    if (state.tab === 'home') renderHome();
    else if (state.tab === 'diary') renderDiary();
    else if (state.tab === 'stats') renderStats();
  }
  const TITLES = { home: 'Luftdruck', diary: 'Migräne-Tagebuch', stats: 'Auswertung', more: 'Einstellungen' };
  function showTab(tab) {
    state.tab = tab;
    ['home', 'diary', 'stats', 'more'].forEach(t => {
      $('#tab-' + t).hidden = t !== tab;
      $('#t-' + t).setAttribute('aria-selected', t === tab ? 'true' : 'false');
    });
    $('#title').textContent = TITLES[tab];
    window.scrollTo(0, 0);
    renderAll();
  }
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  document.querySelectorAll('[data-range]').forEach(b => b.addEventListener('click', () => {
    state.range = +b.dataset.range;
    document.querySelectorAll('[data-range]').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    drawChart();
  }));
  document.querySelectorAll('#strange [data-days]').forEach(b => b.addEventListener('click', () => {
    state.statDays = +b.dataset.days;
    document.querySelectorAll('#strange [data-days]').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
    renderStats();
  }));
  $('#refresh').addEventListener('click', () => refresh(true));

  let rt;
  if (window.ResizeObserver) new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => { if (state.tab === 'home') drawChart(); else if (state.tab === 'stats') renderStats(); }, 120); }).observe(document.body);

  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(false); renderAll(); checkReminder(); scheduleNative(); autoBackup(false); } });
  setInterval(checkReminder, 30 * 1000);
  setInterval(() => autoBackup(false), 30 * 60 * 1000);
  setTimeout(checkReminder, 1500);
  setTimeout(scheduleNative, 2500);
  setTimeout(() => autoBackup(false), 6000);
  window.addEventListener('online', () => refresh(true));
  setInterval(() => { if (!document.hidden) { refresh(false); if (state.tab === 'home') renderHome(); } }, 15 * 60 * 1000);
  setInterval(() => { if (!document.hidden && state.tab === 'home') renderTop(); }, 60 * 1000);

  /* ---------- Start ---------- */
  rebuildAll();
  bindSettings();
  showTab('home');
  refresh(true);
  if (!NATIVE && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded && !dlg.open && $('#report').hidden) { reloaded = true; location.reload(); }
    });
    navigator.serviceWorker.register('sw.js').catch(() => { /* optional */ });
  }
  window.__mp = { state, L, refresh, renderAll, showTab }; // für Tests
})();
