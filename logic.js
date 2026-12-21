/* Reine Rechenlogik (ohne Oberfläche): Luftdruck-Änderungen, Warnungen, Auswertung.
   Druckdaten liegen als Objekt {stundenIndex: hPa}, stundenIndex = Math.floor(epochMs / 3600000). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MS_H = 3600000, MS_D = 86400000;
  const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  const pad = n => String(n).padStart(2, '0');

  const hourIdx = ms => Math.floor(ms / MS_H);
  const get = (m, h) => { const v = m[h]; return typeof v === 'number' ? v : null; };
  const delta = (m, h, w) => {
    const a = get(m, h), b = get(m, h - w);
    return a == null || b == null ? null : a - b;
  };
  const dayKey = ms => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const monthKey = ms => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };

  /** Trägt Zeitreihe (Unix-Sekunden, Werte) in die Karte ein. Gibt Anzahl neuer Werte zurück. */
  function merge(map, times, vals, maxHour) {
    let n = 0;
    for (let i = 0; i < times.length; i++) {
      if (vals[i] == null || times[i] == null) continue;
      const h = hourIdx(times[i] * 1000);
      if (maxHour != null && h > maxHour) continue;
      map[h] = Math.round(vals[i] * 10) / 10;
      n++;
    }
    return n;
  }

  /** Größte (vorzeichenbehaftete) 24-h-Differenz in den `back` Stunden bis einschließlich h0. */
  function maxDelta(m, h0, back, w) {
    w = w || 24;
    let best = null;
    for (let h = h0 - back; h <= h0; h++) {
      const d = delta(m, h, w);
      if (d != null && (best == null || Math.abs(d) > Math.abs(best))) best = d;
    }
    return best;
  }

  /** Zeiträume, in denen der Druck um >= thr hPa von 24 h zuvor abweicht. */
  function warnings(m, fromH, toH, thr, w) {
    w = w || 24;
    const out = [];
    let cur = null;
    for (let h = fromH; h <= toH; h++) {
      const d = delta(m, h, w);
      if (d == null || Math.abs(d) < thr) continue;
      const dir = d < 0 ? 'fall' : 'rise';
      if (cur && cur.dir === dir && h - cur.endH <= 3) {
        cur.endH = h;
        if (Math.abs(d) > Math.abs(cur.peak)) cur.peak = d;
      } else {
        if (cur) out.push(cur);
        cur = { startH: h, endH: h, dir, peak: d };
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  /** Tageswerte ab dem lokalen Tag von fromMs für `days` Tage. */
  function dailyStats(m, fromMs, days) {
    const d0 = new Date(fromMs);
    d0.setHours(0, 0, 0, 0);
    const out = [];
    for (let i = 0; i < days; i++) {
      const s = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i);
      const e = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i + 1);
      let min = null, max = null, sum = 0, n = 0;
      for (let h = hourIdx(s.getTime()); h < hourIdx(e.getTime()); h++) {
        const v = get(m, h);
        if (v == null) continue;
        if (min == null || v < min) min = v;
        if (max == null || v > max) max = v;
        sum += v; n++;
      }
      out.push({ start: s.getTime(), end: e.getTime(), min, max, mean: n ? sum / n : null, n });
    }
    for (let i = 0; i < out.length; i++) {
      out[i].change = i > 0 && out[i].mean != null && out[i - 1].mean != null ? out[i].mean - out[i - 1].mean : null;
    }
    return out;
  }

  /** Statistik zum Tagebuch. */
  function diaryStats(attacks, nowMs, rangeDays) {
    const sorted = attacks.slice().sort((a, b) => a.t - b.t);
    const inRange = rangeDays ? sorted.filter(a => a.t >= nowMs - rangeDays * MS_D && a.t <= nowMs + MS_H) : sorted;
    const sevs = inRange.map(a => a.sev).filter(x => typeof x === 'number');
    const last = sorted.length ? sorted[sorted.length - 1] : null;
    let avgInterval = null;
    if (sorted.length >= 2) {
      const dayList = [...new Set(sorted.map(a => dayKey(a.t)))].map(k => new Date(k + 'T12:00:00').getTime());
      if (dayList.length >= 2) avgInterval = (dayList[dayList.length - 1] - dayList[0]) / MS_D / (dayList.length - 1);
    }
    const tags = {};
    inRange.forEach(a => (a.tags || []).forEach(t => { tags[t] = (tags[t] || 0) + 1; }));
    const topTags = Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([tag, count]) => ({ tag, count }));
    const attackDays = new Set(inRange.map(a => dayKey(a.t))).size;
    return {
      count: inRange.length,
      days: attackDays,
      avgSev: sevs.length ? sevs.reduce((x, y) => x + y, 0) / sevs.length : null,
      maxSev: sevs.length ? Math.max(...sevs) : null,
      daysSince: last ? Math.max(0, Math.floor((nowMs - last.t) / MS_D)) : null,
      avgInterval,
      topTags
    };
  }

  function monthlyCounts(attacks, nowMs, nMonths) {
    const now = new Date(nowMs);
    const out = [];
    for (let i = nMonths - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      out.push({ key: d.getFullYear() + '-' + pad(d.getMonth() + 1), label: MONTHS[d.getMonth()], year: d.getFullYear(), count: 0 });
    }
    const idx = {};
    out.forEach((o, i) => { idx[o.key] = i; });
    attacks.forEach(a => { const k = monthKey(a.t); if (k in idx) out[idx[k]].count++; });
    return out;
  }

  /** Kalender eines Monats (Montag = Spaltenanfang). */
  function calendar(attacks, year, month) {
    const first = new Date(year, month, 1);
    const nDays = new Date(year, month + 1, 0).getDate();
    const offset = (first.getDay() + 6) % 7;
    const days = [];
    for (let d = 1; d <= nDays; d++) days.push({ day: d, key: year + '-' + pad(month + 1) + '-' + pad(d), count: 0, maxSev: null, items: [] });
    attacks.forEach(a => {
      const dt = new Date(a.t);
      if (dt.getFullYear() === year && dt.getMonth() === month) {
        const c = days[dt.getDate() - 1];
        c.count++;
        c.items.push(a);
        if (typeof a.sev === 'number' && (c.maxSev == null || a.sev > c.maxSev)) c.maxSev = a.sev;
      }
    });
    return { offset, days };
  }

  /** Zusammenhang Anfall <-> Luftdruckwechsel. */
  function analyze(attacks, m, thr, nowMs) {
    const rows = attacks.slice().sort((a, b) => a.t - b.t).map(a => {
      const h0 = hourIdx(a.t);
      return { id: a.id, t: a.t, h0, p0: get(m, h0), d24: delta(m, h0, 24), d6: delta(m, h0, 6), E: maxDelta(m, h0, 12, 24) };
    });
    const used = rows.filter(r => r.E != null);
    const res = { rows, nTotal: rows.length, nUsed: used.length, thr };
    if (!rows.length) return res;

    // Vergleichswert: gleiche Messgröße zu allen Stunden seit dem ersten Eintrag
    const startH = Math.max(hourIdx(rows[0].t), hourIdx(nowMs) - 24 * 400);
    const endH = hourIdx(nowMs);
    const base = [];
    for (let h = startH; h <= endH; h++) {
      const E = maxDelta(m, h, 12, 24);
      if (E != null) base.push(Math.abs(E));
    }
    res.baseN = base.length;
    const aE = used.map(r => Math.abs(r.E));
    const pct = (arr, t) => (arr.length ? (100 * arr.filter(x => x >= t).length) / arr.length : null);
    res.strongN = aE.filter(x => x >= thr).length;
    res.strongPct = pct(aE, thr);
    res.basePct = pct(base, thr);
    res.fallN = used.filter(r => r.E <= -thr).length;
    res.riseN = used.filter(r => r.E >= thr).length;
    res.table = [4, 6, 8, 10].map(t => ({ thr: t, aPct: pct(aE, t), bPct: pct(base, t) }));

    // Mittlerer Druckverlauf relativ zum Beginn (-48 h .. +12 h)
    const rel = [];
    for (let k = -48; k <= 12; k++) rel.push(k);
    res.rel = rel;
    res.curves = used.filter(r => r.p0 != null).map(r => ({ id: r.id, vals: rel.map(k => { const v = get(m, r.h0 + k); return v == null ? null : v - r.p0; }) }));
    res.mean = rel.map((k, i) => {
      const xs = res.curves.map(c => c.vals[i]).filter(v => v != null);
      return xs.length >= Math.min(2, res.curves.length) ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
    });
    return res;
  }

  function verdict(res) {
    if (!res || res.nUsed < 8) return { level: 'few', text: 'Noch zu wenige Einträge mit Druckdaten für eine verlässliche Aussage. Ab etwa 10 Einträgen wird das Bild deutlich klarer.' };
    const diff = res.strongPct - res.basePct;
    if (diff >= 15 && res.strongPct >= res.basePct * 1.5) return { level: 'yes', text: 'Auffällig: Vor den Anfällen gab es deutlich häufiger starke Druckwechsel als im Durchschnitt.' };
    if (diff <= 5) return { level: 'no', text: 'Bisher kein klarer Zusammenhang: Starke Druckwechsel kamen vor den Anfällen nicht häufiger vor als sonst.' };
    return { level: 'maybe', text: 'Leichte Tendenz, aber noch nicht eindeutig. Weiter eintragen.' };
  }


  /** Größte 24-h-Druckabweichung (vorzeichenbehaftet) innerhalb eines Kalendertags. */
  function dayExposure(m, startMs) {
    const s = new Date(startMs); s.setHours(0, 0, 0, 0);
    const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1);
    let best = null;
    for (let h = hourIdx(s.getTime()); h < hourIdx(e.getTime()); h++) {
      const d = delta(m, h, 24);
      if (d != null && (best == null || Math.abs(d) > Math.abs(best))) best = d;
    }
    return best;
  }

  /** Ampel für einen Tag: low / mid / high nach der Warnschwelle. */
  function dayRisk(m, startMs, thr) {
    const peak = dayExposure(m, startMs);
    if (peak == null) return null;
    const a = Math.abs(peak);
    return { peak, level: a >= thr ? 'high' : a >= thr * 0.6 ? 'mid' : 'low' };
  }

  /** Vergleich nach Tagen: Migräne-Tage vs. Tage ohne Migräne (aus Tagesabfrage), jeweils mit/ohne starken Druckwechsel. */
  function analyzeDays(attacks, checks, m, thr, nowMs, fromMs) {
    const status = {};
    Object.keys(checks || {}).forEach(k => { status[k] = checks[k] === 'light' ? 'light' : 'none'; });
    attacks.forEach(a => { status[dayKey(a.t)] = 'migraine'; });
    const todayKey = dayKey(nowMs);
    const rows = [];
    Object.keys(status).sort().forEach(k => {
      if (k >= todayKey) return; // nur abgeschlossene Tage
      const start = new Date(k + 'T00:00:00').getTime();
      if (fromMs && start < fromMs) return;
      const peak = dayExposure(m, start);
      if (peak == null) return;
      rows.push({ key: k, status: status[k], peak });
    });
    const cmp = t => {
      const s = rows.filter(r => Math.abs(r.peak) >= t), c = rows.filter(r => Math.abs(r.peak) < t);
      const ms = s.filter(r => r.status === 'migraine').length, mc = c.filter(r => r.status === 'migraine').length;
      return { thr: t, nStrong: s.length, migStrong: ms, pStrong: s.length ? 100 * ms / s.length : null, nCalm: c.length, migCalm: mc, pCalm: c.length ? 100 * mc / c.length : null };
    };
    const res = Object.assign({ rows, nDays: rows.length, nMig: rows.filter(r => r.status === 'migraine').length, nFree: rows.filter(r => r.status !== 'migraine').length }, cmp(thr));
    res.table = [4, 6, 8, 10].map(cmp);
    return res;
  }

  function verdictDays(r) {
    if (!r || r.nMig < 5 || r.nFree < 10 || r.nStrong < 4 || r.nCalm < 4) {
      return { level: 'few', text: 'Noch zu wenige Tage für eine verlässliche Aussage. Am meisten helfen Tage ohne Migräne: täglich kurz „Wie ist es heute?“ beantworten.' };
    }
    const diff = r.pStrong - r.pCalm;
    if (diff >= 15 && r.pStrong >= r.pCalm * 1.5) return { level: 'yes', text: 'Auffällig: An Tagen mit starkem Druckwechsel kam Migräne deutlich häufiger vor.' };
    if (diff <= 5) return { level: 'no', text: 'Bisher kein klarer Zusammenhang: An Tagen mit starkem Druckwechsel kam Migräne nicht häufiger vor.' };
    return { level: 'maybe', text: 'Leichte Tendenz, aber noch nicht eindeutig. Weiter eintragen.' };
  }

  /** Medikamente: Einnahmen, Wirkung, Einnahmetage pro Monat. */
  function medStats(attacks, nowMs, rangeDays) {
    const inR = rangeDays ? attacks.filter(a => a.t >= nowMs - rangeDays * MS_D) : attacks;
    const withMed = inR.filter(a => a.meds && a.meds.length);
    const per = {};
    withMed.forEach(a => a.meds.forEach(n => {
      const o = per[n] || (per[n] = { name: n, count: 0, gut: 0, teilweise: 0, keine: 0 });
      o.count++;
      if (a.eff && o[a.eff] != null) o[a.eff]++;
    }));
    const list = Object.values(per).sort((a, b) => b.count - a.count);
    const now = new Date(nowMs), months = [];
    for (let i = 2; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.getFullYear() + '-' + pad(d.getMonth() + 1);
      const days = new Set(attacks.filter(a => a.meds && a.meds.length && monthKey(a.t) === key).map(a => dayKey(a.t)));
      months.push({ key, label: MONTHS[d.getMonth()], days: days.size });
    }
    return { n: withMed.length, medDays: new Set(withMed.map(a => dayKey(a.t))).size, list, months };
  }

  return { MS_H, MS_D, MONTHS, dayExposure, dayRisk, analyzeDays, verdictDays, medStats, hourIdx, get, delta, dayKey, monthKey, merge, maxDelta, warnings, dailyStats, diaryStats, monthlyCounts, calendar, analyze, verdict };
});
