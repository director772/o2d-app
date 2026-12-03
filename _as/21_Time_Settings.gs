/**
 * ============================================================
 *  21_Time_Settings.gs  —  Director khud time / din tay kare
 * ============================================================
 *  App → Mera Account → "Kaam ka time" (sirf Director)
 *
 *  Har step ka time 3 tarah se:
 *   - Ghante : office ke kitne kaam ke ghante (jaise 2)          → row 5 = 2        ("2 ghante")
 *   - Din    : kitne kaam ke din (1 din = office ke poore ghante) → row 5 = din × ghante ("18 ghante = 2 din")
 *              Matlab pichhla kaam jis time hua, N kaam ke din baad usi time tak.
 *   - Fixed  : kitne din baad kitne baje tak                      → row 5 = "By 19:00 (+1 days)"
 *              (Maal Ready: "Maal Kab Aayega" ki tareekh se; baaki: pichhla kaam hone ke din se)
 *  Ghante / Din → BMP wala LET formula (row 5 se padhta hai). Fixed → WORKDAY formula.
 *  Tareeka badla toh Planned ka formula bhi apne aap badal jaata hai.
 *
 *  Office time (Config A1/A2), chhutti ke din (Config A3), tyohar (Holidays) bhi yahin se.
 *  Office ke ghante badle → "Din" wale steps ke ghante apne aap dobara.
 *
 *  Purane orders ka hisaab nahi badalta: jin orders mein woh step ho chuka hai
 *  unki deadline (Planned) value ban ke rukti hai. Naya time sirf baaki / naye orders pe.
 *  Sheet mein haath se badlo (row 5 / Config / Holidays) → o2dTimeHash_ se app 1 minute mein le leta hai.
 * ============================================================
 */

const O2D_TS_STEPS = ['STOCK_CHECK', 'MAAL_READY', 'INVOICE', 'BILL_CHECK', 'PACKAGING', 'DISPATCH'];
const O2D_TS_ONLY_FIXED = ['MAAL_READY'];   // Maal aane ki tareekh pe chalta hai

function o2dTsPad_(n) { return (n < 10 ? '0' : '') + n; }
function o2dTsFrac_(hhmm) { const p = String(hhmm).split(':'); return (Number(p[0]) * 60 + Number(p[1])) / 1440; }
function o2dTsNum_(n) { return Math.round(Number(n) * 100) / 100; }

/** "By 19:00 (+0 days)" → { time:'19:00', days:0 } */
function o2dTsParseFixed_(text) {
  const m = String(text || '').match(/(\d{1,2}):(\d{2}).*?\+\s*(\d+)/);
  return m ? { time: o2dTsPad_(Number(m[1])) + ':' + m[2], days: Number(m[3]) } : null;
}

/** Office ka ek din kitne ghante */
function o2dTsDayHours_(open, close) { return o2dTsNum_((o2dTsFrac_(close) - o2dTsFrac_(open)) * 24); }

/** Row 5 ka number format: ghante ya "= N din" */
function o2dTsFormat_(hours, days) {
  const n = (Math.round(hours) === hours) ? '0' : '0.0#';
  return days ? n + '" ghante = ' + days + ' din"' : n + '" ghante"';
}

/** "AK" → 37 */
function o2dTsColIndex_(letters) {
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n;
}

/**
 * Row 5 (TAT) kis cell mein hai: Planned formula jis "X$5" ko padhta hai woh; warna step ke
 * columns mein row 5 ki pehli bhari cell; warna step ka pehla column (BMP ka niyam).
 */
function o2dTsWhenCol_(fms, st) {
  const R = O2D.FMS_ROWS;
  const f = String(fms.getRange(R.FIRST_DATA, st.plannedCol).getFormula() || '');
  const m = f.match(new RegExp('\\b([A-Z]{1,3})\\$' + R.WHEN + '\\b'));
  if (m) return o2dTsColIndex_(m[1]);
  const s0 = st.startCol || st.plannedCol, e0 = st.endCol || st.plannedCol;
  const vals = fms.getRange(R.WHEN, s0, 1, e0 - s0 + 1).getDisplayValues()[0];
  for (let i = 0; i < vals.length; i++) if (String(vals[i]).trim()) return s0 + i;
  return st.key === 'STOCK_CHECK' || st.key === 'INVOICE' || st.key === 'PACKAGING' || st.key === 'DISPATCH' ? s0 : st.plannedCol;
}

/** Step kis tarah chal raha hai — Sheet se padho */
function o2dTsReadStep_(fms, st, dayHours) {
  const R = O2D.FMS_ROWS;
  const cell = fms.getRange(R.WHEN, o2dTsWhenCol_(fms, st));
  const disp = String(cell.getDisplayValue() || '').trim();
  const val = cell.getValue();
  const f = String(fms.getRange(R.FIRST_DATA, st.plannedCol).getFormula() || '');
  const fixed = o2dTsParseFixed_(disp);
  if (fixed || (/WORKDAY\.INTL\(INT\(/i.test(f) && !/LET\(/i.test(f))) {
    return { type: 'fixed', time: fixed ? fixed.time : '19:00', fdays: fixed ? fixed.days : 0 };
  }
  const hours = typeof val === 'number' ? o2dTsNum_(val) : o2dTsNum_(parseFloat(disp));
  const dm = disp.match(/=\s*([\d.]+)\s*din/i);
  if (dm) return { type: 'days', days: Number(dm[1]), hours: hours };
  return { type: 'hours', hours: isNaN(hours) ? null : hours, days: dayHours ? o2dTsNum_(hours / dayHours) : null };
}

/* ---------------- Formule ---------------- */

/** BMP wala kaam-ke-ghante formula (row 5 se ghante) */
function o2dTsLetFormula_(baseCol, whenCol, r) {
  const B = o2dColLetter(baseCol) + r;
  const P = o2dColLetter(whenCol) + '$' + O2D.FMS_ROWS.WHEN;
  return '=IF(OR(ISBLANK(' + B + '),ISBLANK(' + P + ')),"",LET(_start,' + B + ',_tat,' + P + '/24,_open,Config!$A$1,_close,Config!$A$2,_wd,Config!$A$3,_hol,Holidays!$A$1:$A$300,' +
    '_sd,INT(_start),_st,MOD(_start,1),_iswd,WORKDAY.INTL(_sd-1,1,_wd,_hol)=_sd,' +
    '_first,IF(_iswd,IF(_st<_open,_sd+_open,IF(_st>=_close,WORKDAY.INTL(_sd,1,_wd,_hol)+_open,_start)),WORKDAY.INTL(_sd,1,_wd,_hol)+_open),' +
    '_ft,MOD(_first,1),_avail,_close - MAX(_ft,_open),IF(_tat<=_avail,_first + _tat,LET(_rem1,_tat - _avail,_daylen,_close - _open,_k,INT(_rem1/_daylen),_rem2,MOD(_rem1,_daylen),' +
    '_base,WORKDAY.INTL(INT(_first),1+_k,_wd,_hol),IF(_rem2=0,WORKDAY.INTL(INT(_first),_k,_wd,_hol) + _close,_base + _open + _rem2)))))';
}

/** Fixed: (tareekh + N kaam ke din) + time */
function o2dTsFixedFormula_(baseCol, r, days, frac) {
  const B = '$' + o2dColLetter(baseCol) + r;
  return '=IF(' + B + ',WORKDAY.INTL(INT(' + B + '),' + days + ',Config!$A$3,Holidays!$A$1:$A$300)+' + frac + ',"")';
}

/** Step ka deadline kis se gina jaata hai */
function o2dTsBaseCol_(map, key, type) {
  const idx = map.steps.findIndex(function (s) { return s.key === key; });
  if (key === 'MAAL_READY' && type === 'fixed') {
    const stock = map.steps.filter(function (x) { return x.key === 'STOCK_CHECK'; })[0];
    const c = stock && stock.fieldCols && stock.fieldCols.MAAL_KAB_AAYEGA;
    if (!c) throw new Error('"Maal Kab Aayega" ka column nahi mila.');
    return c;
  }
  if (key === 'STOCK_CHECK' || idx <= 0) return 1;          // Order ka time (column A)
  // Order Entry step map mein ho toh bhi "pichhla kaam" = pichhla step jiska Actual ho
  for (let i = idx - 1; i >= 0; i--) if (map.steps[i].actualCol) return map.steps[i].actualCol;
  return 1;
}

/**
 * Planned column dobara likho:
 *  - row 7 (namuna) + jin orders mein yeh kaam baaki hai (formula wali cell) → naya formula
 *  - jin orders mein ho chuka → purani deadline value ban ke ruk jaaye
 */
function o2dTsRewrite_(fms, st, makeFormula, newFormula) {
  const R = O2D.FMS_ROWS;
  const n = Math.max(fms.getMaxRows(), R.FIRST_DATA) - R.FIRST_DATA + 1;
  const act = fms.getRange(R.FIRST_DATA, st.actualCol, n, 1).getValues();
  const pr = fms.getRange(R.FIRST_DATA, st.plannedCol, n, 1);
  const fr = pr.getFormulas(), vals = pr.getValues();
  const out = fr.map(function (row, i) {
    const r = R.FIRST_DATA + i;
    const done = i > 0 && act[i][0] !== '' && act[i][0] !== null;
    if (done) return [vals[i][0]];                                   // ruk gayi deadline
    if (i === 0 || row[0]) return [newFormula ? makeFormula(r) : row[0]];
    return [vals[i][0]];
  });
  pr.setValues(out);
}

/* ---------------- Padhna ---------------- */

function o2dTimeSettingsGet(actor) {
  o2dMustBeDirector_(actor);
  o2dClearSettingsCache();
  const map = o2dReadStepMap(true);
  const office = o2dReadOfficeConfig(true);
  const ss = o2dGetSpreadsheet_();
  const fms = o2dGetSheet_('FMS');
  const tz = ss.getSpreadsheetTimeZone() || O2D.TIMEZONE;
  const dayHours = o2dTsDayHours_(office.openTime, office.closeTime);

  const steps = [];
  map.steps.forEach(function (s) {
    if (O2D_TS_STEPS.indexOf(s.key) < 0 || !s.plannedCol) return;
    const cur = o2dTsReadStep_(fms, s, dayHours);
    steps.push(Object.assign({ key: s.key, label: s.label, onlyFixed: O2D_TS_ONLY_FIXED.indexOf(s.key) >= 0 }, cur));
  });

  const holidays = [];
  const hs = ss.getSheetByName(O2D.TABS.HOLIDAYS);
  if (hs && hs.getLastRow() > 0) {
    hs.getRange(1, 1, Math.min(hs.getLastRow(), 300), 2).getValues().forEach(function (r) {
      if (r[0] instanceof Date && !isNaN(r[0].getTime())) holidays.push({ date: Utilities.formatDate(r[0], tz, 'yyyy-MM-dd'), name: String(r[1] || '') });
    });
  }
  holidays.sort(function (a, b) { return a.date < b.date ? -1 : 1; });

  const code = office.workingDaysCode || '1000000';
  return {
    steps: steps, dayHours: dayHours,
    open: office.openTime, close: office.closeTime,
    offDays: [0, 1, 2, 3, 4, 5, 6].map(function (i) { return code.charAt(i) === '1'; }),   // Mon..Sun
    holidays: holidays
  };
}

/* ---------------- Badalna ---------------- */

function o2dTimeSettingsSave(p, actor) {
  o2dMustBeDirector_(actor);
  const cur = o2dTimeSettingsGet(actor);
  const changes = [];
  const hhmm = /^([01]?\d|2[0-3]):([0-5]\d)$/;

  // --- Jaanch ---
  const open = String(p.open || cur.open).trim(), close = String(p.close || cur.close).trim();
  if (!hhmm.test(open) || !hhmm.test(close)) throw new Error('Office ka time HH:MM mein likho (jaise 10:00).');
  if (o2dTsFrac_(close) <= o2dTsFrac_(open)) throw new Error('Band hone ka time khulne ke time ke baad hona chahiye.');
  const off = Array.isArray(p.offDays) && p.offDays.length === 7 ? p.offDays.map(Boolean) : cur.offDays;
  if (off.every(Boolean)) throw new Error('Kam se kam ek din kaam ka hona chahiye.');
  const dayHours = o2dTsDayHours_(open, close);

  const want = {};
  (p.steps || []).forEach(function (s) { want[s.key] = s; });
  const plan = [];
  cur.steps.forEach(function (s) {
    const w = want[s.key];
    if (!w) return;
    const type = s.onlyFixed ? 'fixed' : String(w.type || s.type);
    if (['hours', 'days', 'fixed'].indexOf(type) < 0) throw new Error('"' + s.label + '" ka tareeka galat hai.');
    const n = { type: type };
    if (type === 'hours') {
      n.hours = o2dTsNum_(w.hours);
      if (!(n.hours > 0) || n.hours > 500) throw new Error('"' + s.label + '" ke ghante 0 se zyada aur 500 se kam likho.');
    } else if (type === 'days') {
      n.days = o2dTsNum_(w.days);
      if (!(n.days > 0) || n.days > 60) throw new Error('"' + s.label + '" ke din 0 se zyada aur 60 se kam likho (aadha din = 0.5).');
      n.hours = o2dTsNum_(n.days * dayHours);
    } else {
      n.time = String(w.time || '').trim();
      if (!hhmm.test(n.time)) throw new Error('"' + s.label + '" ka time HH:MM mein likho.');
      n.time = o2dTsPad_(Number(n.time.split(':')[0])) + ':' + n.time.split(':')[1];
      n.fdays = Number(w.fdays);
      if (!(n.fdays >= 0) || n.fdays > 30 || Math.floor(n.fdays) !== n.fdays) throw new Error('"' + s.label + '" ke din 0 se 30 ke beech likho.');
    }
    plan.push({ cur: s, n: n });
  });

  const hol = [];
  (p.holidays || []).forEach(function (h) {
    const d = String(h.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    if (hol.some(function (x) { return x.date === d; })) return;
    hol.push({ date: d, name: String(h.name || '').trim().slice(0, 60) });
  });
  hol.sort(function (a, b) { return a.date < b.date ? -1 : 1; });

  const say = function (x) {
    if (x.type === 'hours') return x.hours + ' ghante';
    if (x.type === 'days') return x.days + ' din';
    return (x.fdays ? x.fdays + ' din baad ' : 'usi din ') + x.time + ' tak';
  };

  o2dWithLock(function () {
    const ss = o2dGetSpreadsheet_();
    const fms = o2dGetSheet_('FMS');
    const map = o2dReadStepMap(true);
    const R = O2D.FMS_ROWS;

    plan.forEach(function (x) {
      const s = x.cur, n = x.n;
      const st = map.steps.filter(function (y) { return y.key === s.key; })[0];
      if (!st || !st.plannedCol || !st.actualCol) return;
      const whenCol = o2dTsWhenCol_(fms, st);
      const when = fms.getRange(R.WHEN, whenCol);
      const wasLet = s.type !== 'fixed';

      if (n.type === 'fixed') {
        const same = s.type === 'fixed' && s.time === n.time && s.fdays === n.fdays;
        if (same) return;
        const base = o2dTsBaseCol_(map, s.key, 'fixed');
        const frac = o2dTsFrac_(n.time);
        o2dTsRewrite_(fms, st, function (r) { return o2dTsFixedFormula_(base, r, n.fdays, frac); }, true);
        when.setNumberFormat('@').setValue('By ' + n.time + ' (+' + n.fdays + ' days)');
      } else {
        const sameType = s.type === n.type;
        const same = sameType && o2dTsNum_(s.hours) === n.hours && (n.type !== 'days' || o2dTsNum_(s.days) === n.days);
        if (same) return;
        const base = o2dTsBaseCol_(map, s.key, n.type);
        // Fixed se ghante / din pe aaye → LET formula; warna sirf ho chuke wale ruko (formula wahi)
        o2dTsRewrite_(fms, st, function (r) { return o2dTsLetFormula_(base, whenCol, r); }, !wasLet);
        when.setNumberFormat(o2dTsFormat_(n.hours, n.type === 'days' ? n.days : 0)).setValue(n.hours);
      }
      changes.push(s.label + ': ' + say(s) + ' → ' + say(n));
    });

    // --- Office time + chhutti ke din (Config) ---
    const cfg = ss.getSheetByName(O2D.TABS.CONFIG);
    if (!cfg) throw new Error('Config tab nahi mila.');
    const code = off.map(function (b) { return b ? '1' : '0'; }).join('');
    const curCode = cur.offDays.map(function (b) { return b ? '1' : '0'; }).join('');
    if (open !== cur.open) { cfg.getRange(1, 1).setValue(o2dTsFrac_(open)).setNumberFormat('hh:mm'); changes.push('Office khulta: ' + cur.open + ' → ' + open); }
    if (close !== cur.close) { cfg.getRange(2, 1).setValue(o2dTsFrac_(close)).setNumberFormat('hh:mm'); changes.push('Office band: ' + cur.close + ' → ' + close); }
    if (code !== curCode) {
      cfg.getRange(3, 1).setNumberFormat('@').setValue(code);
      const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      changes.push('Chhutti ke din: ' + (names.filter(function (x, i) { return off[i]; }).join(', ') || 'koi nahi'));
    }

    // Office ke ghante badle → "Din" wale steps (jo is baar nahi badle) ke ghante dobara
    if (dayHours !== cur.dayHours) {
      cur.steps.forEach(function (s) {
        if (s.type !== 'days' || plan.some(function (x) { return x.cur.key === s.key && x.n.type !== 'days'; })) return;
        const x = plan.filter(function (y) { return y.cur.key === s.key; })[0];
        const days = x ? x.n.days : s.days;
        const st = map.steps.filter(function (y) { return y.key === s.key; })[0];
        const h = o2dTsNum_(days * dayHours);
        fms.getRange(R.WHEN, o2dTsWhenCol_(fms, st)).setNumberFormat(o2dTsFormat_(h, days)).setValue(h);
      });
      changes.push('Ek din = ' + dayHours + ' kaam ke ghante');
    }

    // --- Tyohar / chhutti ki tareekhein (Holidays) ---
    const oldH = cur.holidays.map(function (h) { return h.date + '|' + h.name; }).join(',');
    const newH = hol.map(function (h) { return h.date + '|' + h.name; }).join(',');
    if (oldH !== newH) {
      let hs = ss.getSheetByName(O2D.TABS.HOLIDAYS);
      if (!hs) hs = ss.insertSheet(O2D.TABS.HOLIDAYS);
      hs.getRange(1, 1, 300, 2).clearContent();
      if (hol.length) {
        hs.getRange(1, 1, hol.length, 2).setValues(hol.map(function (h) {
          const q = h.date.split('-');
          return [new Date(Number(q[0]), Number(q[1]) - 1, Number(q[2])), h.name];
        }));
        hs.getRange(1, 1, hol.length, 1).setNumberFormat('dd/MM/yyyy');
      }
      changes.push('Chhutti ki tareekhein: ' + hol.length);
    }
    SpreadsheetApp.flush();
  });

  o2dClearSettingsCache();
  if (!changes.length) return { ok: true, message: 'Kuch badla nahi.' };
  o2dLog({ orderId: '', fmsRow: '', step: 'Kaam ka time', action: 'Time badla', doneBy: actor.name, enteredBy: actor.name, doneAt: o2dNow(), details: changes.join(' · ') });
  return { ok: true, message: 'Time badal gaya. Naye / baaki orders pe naya time lagega.', changes: changes };
}

/**
 * Time ka "fingerprint": FMS row 5 + Config A1:A3 + Holidays.
 * 17_Cloud_Mirror ke version mein juda hai → Sheet mein haath se badla toh app 1 minute mein le leta hai.
 */
function o2dTimeHash_() {
  try {
    const ss = o2dGetSpreadsheet_();
    const fms = o2dGetSheet_('FMS');
    const parts = [fms.getRange(O2D.FMS_ROWS.WHEN, 1, 1, fms.getLastColumn()).getDisplayValues()[0].join('|')];
    const cfg = ss.getSheetByName(O2D.TABS.CONFIG);
    if (cfg) parts.push(cfg.getRange(1, 1, 3, 1).getDisplayValues().join('|'));
    const hs = ss.getSheetByName(O2D.TABS.HOLIDAYS);
    if (hs && hs.getLastRow() > 0) parts.push(hs.getRange(1, 1, Math.min(hs.getLastRow(), 300), 1).getDisplayValues().join('|'));
    const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, parts.join('#'), Utilities.Charset.UTF_8);
    return Utilities.base64EncodeWebSafe(raw).slice(0, 8);
  } catch (e) { return 'x'; }
}
