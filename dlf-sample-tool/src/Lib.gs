/**
 * Lib.gs — pure business logic for the DLF Sample Tool.
 *
 * Nothing in this file touches Apps Script services (SpreadsheetApp, Utilities…),
 * so the same code is unit-tested in Node (see tests/). Dates are handled as
 * 'yyyy-mm-dd' strings; the server converts sheet dates to that form using the
 * configured time zone before calling in here.
 */
var Lib = (function () {
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  var SUP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
  var DAY = 86400000;

  // ------------------------------------------------------------------ helpers
  function pad(n, w) {
    var s = String(n);
    while (s.length < w) s = '0' + s;
    return s;
  }

  function str(x) {
    return x === null || x === undefined ? '' : String(x).trim();
  }

  function toNumber(x) {
    if (x === null || x === undefined) return null;
    if (typeof x === 'number') return isFinite(x) ? x : null;
    var s = String(x).trim().replace(/,/g, '');
    if (s === '') return null;
    if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }

  function roundSig(x, sig) {
    if (x === 0 || !isFinite(x)) return x;
    return Number(x.toPrecision(sig || 10));
  }

  function splitList(s) {
    return str(s).split('|').map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; });
  }

  // -------------------------------------------------------------------- dates
  function toUtc(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(s));
    if (!m) return NaN;
    var y = +m[1], mo = +m[2], d = +m[3];
    var ms = Date.UTC(y, mo - 1, d);
    var dt = new Date(ms);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return NaN;
    return ms;
  }

  function isIsoDate(s) {
    return !isNaN(toUtc(s));
  }

  function fromUtc(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2);
  }

  function addDays(s, n) {
    return fromUtc(toUtc(s) + n * DAY);
  }

  /** Whole days from a to b (b - a). */
  function diffDays(a, b) {
    return Math.round((toUtc(b) - toUtc(a)) / DAY);
  }

  function weekday(s) {
    return new Date(toUtc(s)).getUTCDay(); // 0 = Sunday
  }

  function formatDate(s) {
    if (!isIsoDate(s)) return str(s);
    var p = s.split('-');
    return p[2] + ' ' + MONTHS[+p[1] - 1].slice(0, 3) + ' ' + p[0];
  }

  function monthLabel(s) {
    var p = s.split('-');
    return MONTHS[+p[1] - 1] + ' ' + p[0];
  }

  /**
   * Reporting period for a summary.
   * kind: 'daily' | 'weekly' (Monday–Sunday) | 'monthly'
   */
  function periodRange(kind, dateStr) {
    if (!isIsoDate(dateStr)) throw new Error('Invalid date: ' + dateStr);
    if (kind === 'daily') {
      return { kind: kind, from: dateStr, to: dateStr, label: formatDate(dateStr) };
    }
    if (kind === 'weekly') {
      var from = addDays(dateStr, -((weekday(dateStr) + 6) % 7));
      var to = addDays(from, 6);
      return { kind: kind, from: from, to: to, label: 'Week ' + formatDate(from) + ' – ' + formatDate(to) };
    }
    if (kind === 'monthly') {
      var first = dateStr.slice(0, 8) + '01';
      var y = +dateStr.slice(0, 4), m = +dateStr.slice(5, 7);
      var nextFirst = m === 12 ? (y + 1) + '-01-01' : y + '-' + pad(m + 1, 2) + '-01';
      return { kind: kind, from: first, to: addDays(nextFirst, -1), label: monthLabel(first) };
    }
    if (kind === 'yearly') {
      var yr = dateStr.slice(0, 4);
      return { kind: kind, from: yr + '-01-01', to: yr + '-12-31', label: 'Year ' + yr };
    }
    throw new Error('Unknown period type: ' + kind);
  }

  /** Financial year containing dateStr; startMonth 1–12 (4 = April, India). */
  function fyRange(dateStr, startMonth) {
    if (!isIsoDate(dateStr)) throw new Error('Invalid date: ' + dateStr);
    startMonth = Math.floor(Number(startMonth));
    if (!(startMonth >= 1 && startMonth <= 12)) startMonth = 4;
    var y = +dateStr.slice(0, 4), m = +dateStr.slice(5, 7);
    var startYear = m >= startMonth ? y : y - 1;
    var from = startYear + '-' + pad(startMonth, 2) + '-01';
    var to = addDays((startYear + 1) + '-' + pad(startMonth, 2) + '-01', -1);
    var label = startMonth === 1 ? 'FY ' + startYear : 'FY ' + startYear + '-' + String(startYear + 1).slice(2);
    return { kind: 'fy', from: from, to: to, label: label };
  }

  function customRange(from, to) {
    if (!isIsoDate(from) || !isIsoDate(to)) throw new Error('Choose a valid From and To date.');
    if (to < from) throw new Error('"To" date is before "From" date.');
    if (diffDays(from, to) > 366) throw new Error('Custom range can be at most one year.');
    return { kind: 'custom', from: from, to: to, label: formatDate(from) + ' – ' + formatDate(to) };
  }

  // -------------------------------------------------------------- sample code
  var CODE_TOKENS = ['LOC', 'TYPE', 'YYYY', 'YY', 'MM', 'DD', 'YYMMDD', 'SEQ'];

  /** Returns an error message for a bad template/reset combination, or ''. */
  function validateCodeTemplate(template, reset) {
    var t = str(template);
    if (!t) return 'Sample code template is empty.';
    var tokens = t.match(/\{[^}]*\}/g) || [];
    for (var i = 0; i < tokens.length; i++) {
      var name = tokens[i].slice(1, -1);
      if (CODE_TOKENS.indexOf(name) < 0) return 'Unknown token ' + tokens[i] + '. Allowed: {' + CODE_TOKENS.join('}, {') + '}';
    }
    if (t.indexOf('{SEQ}') < 0) return 'Template must contain {SEQ} so every code is unique.';
    var hasYear = /\{(YYYY|YY|YYMMDD)\}/.test(t);
    var hasMonth = /\{(MM|YYMMDD)\}/.test(t);
    var hasDay = /\{(DD|YYMMDD)\}/.test(t);
    var r = str(reset).toLowerCase() || 'never';
    if (r === 'yearly' && !hasYear) return 'Yearly reset needs a year token ({YY}, {YYYY} or {YYMMDD}) in the template.';
    if (r === 'monthly' && !(hasYear && hasMonth)) return 'Monthly reset needs year and month tokens in the template.';
    if (r === 'daily' && !(hasYear && hasMonth && hasDay)) return 'Daily reset needs the full date ({YYMMDD}) in the template.';
    if (['never', 'yearly', 'monthly', 'daily'].indexOf(r) < 0) return 'Sequence reset must be Never, Yearly, Monthly or Daily.';
    return '';
  }

  function counterKey(reset, dateStr) {
    var r = str(reset).toLowerCase() || 'never';
    if (r === 'yearly') return 'SEQ-' + dateStr.slice(0, 4);
    if (r === 'monthly') return 'SEQ-' + dateStr.slice(0, 7);
    if (r === 'daily') return 'SEQ-' + dateStr;
    return 'SEQ';
  }

  /** ctx: { loc, type, date: 'yyyy-mm-dd', seq: number, digits: number } */
  function buildSampleCode(template, ctx) {
    var d = ctx.date;
    var map = {
      LOC: ctx.loc,
      TYPE: ctx.type,
      YYYY: d.slice(0, 4),
      YY: d.slice(2, 4),
      MM: d.slice(5, 7),
      DD: d.slice(8, 10),
      YYMMDD: d.slice(2, 4) + d.slice(5, 7) + d.slice(8, 10),
      SEQ: pad(ctx.seq, ctx.digits || 1)
    };
    return str(template).replace(/\{([A-Z]+)\}/g, function (m, name) {
      if (!(name in map)) throw new Error('Unknown token ' + m);
      return map[name];
    });
  }

  // ------------------------------------------------------------------ results
  function superscript(n) {
    return String(n).split('').map(function (c) { return SUP[c] || c; }).join('');
  }

  function formatNumber(n) {
    // Plain, no exponent noise: 2.9 → "2.9", 1000 → "1000"
    return String(roundSig(n, 10));
  }

  /** "2.9 × 10³", "<10", ">300", "45" */
  function formatNumeric(q, v, e) {
    var prefix = q === '<' || q === '>' ? q : '';
    var body = formatNumber(v);
    return prefix + body + (e ? ' × 10' + superscript(e) : '');
  }

  /** Short scientific display for limits: 100000 → "1 × 10⁵", 10 → "10" */
  function formatLimitNumber(n) {
    if (n === null || n === undefined) return '';
    if (Math.abs(n) >= 1000) {
      var e = Math.floor(Math.log10(Math.abs(n)));
      var m = roundSig(n / Math.pow(10, e), 4);
      if (m >= 10) { m = roundSig(m / 10, 4); e += 1; }
      return formatNumber(m) + ' × 10' + superscript(e);
    }
    return formatNumber(n);
  }

  /**
   * Validates and normalises one result entry against its spec.
   * Numeric input: { q: '=', '<' or '>', v: number|string, e: exponent 0..15 (optional) }
   * Qualitative input: { text: one of spec.options }
   * Returns { ok: true, kind, q, v, e, num, text, display } or { ok: false, error }.
   */
  function parseResult(spec, input) {
    input = input || {};
    if (spec.resultType === 'Qualitative') {
      var t = str(input.text);
      if (!t) return { ok: false, empty: true, error: spec.paramName + ': choose a result.' };
      var match = null;
      (spec.options || []).forEach(function (o) { if (o.toLowerCase() === t.toLowerCase()) match = o; });
      if (!match) return { ok: false, error: spec.paramName + ': "' + t + '" is not one of ' + (spec.options || []).join(' / ') + '.' };
      return { ok: true, kind: 'text', text: match, display: match, q: '', v: null, e: null, num: null };
    }
    var q = str(input.q) || '=';
    if (['=', '<', '>'].indexOf(q) < 0) return { ok: false, error: spec.paramName + ': invalid qualifier "' + q + '".' };
    if (str(input.v) === '') return { ok: false, empty: true, error: spec.paramName + ': enter a value.' };
    var v = toNumber(input.v);
    if (v === null) return { ok: false, error: spec.paramName + ': "' + input.v + '" is not a number.' };
    if (v < 0) return { ok: false, error: spec.paramName + ': value cannot be negative.' };
    var e = str(input.e) === '' ? 0 : toNumber(input.e);
    if (e === null || e < 0 || e > 15 || Math.floor(e) !== e) return { ok: false, error: spec.paramName + ': exponent must be a whole number 0–15.' };
    var num = roundSig(v * Math.pow(10, e), 10);
    return { ok: true, kind: 'num', q: q, v: v, e: e, num: num, text: '', display: formatNumeric(q, v, e) };
  }

  var LIMIT_TYPES = ['', 'Max', 'Min', 'Range', 'Allowed Values', 'Report Only'];

  function limitText(spec) {
    var unit = spec.unit ? ' ' + spec.unit : '';
    switch (spec.limitType) {
      case 'Max': return '≤ ' + formatLimitNumber(spec.max) + unit;
      case 'Min': return '≥ ' + formatLimitNumber(spec.min) + unit;
      case 'Range': return formatLimitNumber(spec.min) + ' – ' + formatLimitNumber(spec.max) + unit;
      case 'Allowed Values': return (spec.allowed || []).join(' / ');
      case 'Report Only': return 'Report only';
      default: return 'Not set';
    }
  }

  /** Compare a reading (q, n) to an upper limit. Returns 'Pass' | 'Fail' | 'Review'. */
  function checkMax(q, n, max) {
    if (q === '>') return n >= max ? 'Fail' : 'Review';
    if (q === '<') return n <= max ? 'Pass' : 'Review';
    return n <= max ? 'Pass' : 'Fail';
  }

  function checkMin(q, n, min) {
    if (q === '<') return n <= min ? 'Fail' : 'Review';
    if (q === '>') return n >= min ? 'Pass' : 'Review';
    return n >= min ? 'Pass' : 'Fail';
  }

  /**
   * Evaluates a parsed result against the spec's limit.
   * Returns 'Pass' | 'Fail' | 'Review' (needs a person to decide) | 'Info' (report-only).
   */
  function evaluateParam(spec, parsed) {
    var lt = spec.limitType || '';
    if (lt === 'Report Only') return 'Info';
    if (lt === '') return 'Review';
    if (lt === 'Allowed Values') {
      if (parsed.kind !== 'text') return 'Review';
      var ok = (spec.allowed || []).some(function (a) { return a.toLowerCase() === parsed.text.toLowerCase(); });
      return ok ? 'Pass' : 'Fail';
    }
    if (parsed.kind !== 'num') return 'Review';
    if (lt === 'Max') return spec.max === null || spec.max === undefined ? 'Review' : checkMax(parsed.q, parsed.num, spec.max);
    if (lt === 'Min') return spec.min === null || spec.min === undefined ? 'Review' : checkMin(parsed.q, parsed.num, spec.min);
    if (lt === 'Range') {
      if (spec.min === null || spec.max === null || spec.min === undefined || spec.max === undefined) return 'Review';
      var a = checkMin(parsed.q, parsed.num, spec.min), b = checkMax(parsed.q, parsed.num, spec.max);
      if (a === 'Fail' || b === 'Fail') return 'Fail';
      if (a === 'Review' || b === 'Review') return 'Review';
      return 'Pass';
    }
    return 'Review';
  }

  /** Overall sample result from per-parameter results. */
  function overallResult(results) {
    var any = function (r) { return results.indexOf(r) >= 0; };
    if (any('Fail')) return 'Fail';
    if (any('Review')) return 'Review';
    if (!any('Pass')) return 'Review'; // nothing was evaluated against a limit
    return 'Pass';
  }

  /**
   * Evaluates a whole sample. specs: active specs for the sample type.
   * values: { paramCode: input }. Optional (non-mandatory) params may be left blank.
   * Returns { ok, errors[], params[], auto }.
   */
  function evaluateSample(specs, values) {
    values = values || {};
    var errors = [], params = [], results = [];
    if (!specs || !specs.length) return { ok: false, errors: ['No parameters are set up for this sample type (Masters → Parameters & Limits).'], params: [], auto: '' };
    specs.forEach(function (spec) {
      var parsed = parseResult(spec, values[spec.paramCode]);
      if (!parsed.ok) {
        if (parsed.empty && !spec.mandatory) return;
        errors.push(parsed.error);
        return;
      }
      var r = evaluateParam(spec, parsed);
      results.push(r);
      params.push({
        paramCode: spec.paramCode, paramName: spec.paramName, unit: spec.unit || '',
        q: parsed.q, v: parsed.v, e: parsed.e, num: parsed.num, text: parsed.text,
        display: parsed.display, limit: limitText(spec), result: r
      });
    });
    if (!errors.length && !params.length) errors.push('Enter at least one result.');
    return { ok: errors.length === 0, errors: errors, params: params, auto: errors.length ? '' : overallResult(results) };
  }

  // ------------------------------------------------------------------ summary
  /**
   * Builds the summary for a period.
   * samples: [{ code, bookingDate, dueDate, reportingDate, status, finalResult, locationCode,
   *             locationName, typeCode, typeName, ... }]
   * opts: { from, to, today, types: [{code,name}], locations: [{code,name}] }
   */
  function summarize(samples, opts) {
    var from = opts.from, to = opts.to, today = opts.today;
    var typeOrder = (opts.types || []).map(function (t) { return { code: t.code, name: t.name }; });
    var locOrder = (opts.locations || []).map(function (l) { return { code: l.code, name: l.name }; });
    var known = {};
    typeOrder.forEach(function (t) { known[t.code] = true; });
    var knownLoc = {};
    locOrder.forEach(function (l) { knownLoc[l.code] = true; });

    var inRange = function (d) { return d && d >= from && d <= to; };
    var booked = samples.filter(function (s) { return inRange(s.bookingDate); });

    booked.forEach(function (s) {
      if (!known[s.typeCode]) { known[s.typeCode] = true; typeOrder.push({ code: s.typeCode, name: s.typeName }); }
      if (!knownLoc[s.locationCode]) { knownLoc[s.locationCode] = true; locOrder.push({ code: s.locationCode, name: s.locationName }); }
    });

    var zeroTypes = function () {
      var o = {};
      typeOrder.forEach(function (t) { o[t.code] = 0; });
      return o;
    };

    var totals = { received: 0, rejected: 0, tested: 0, pass: 0, fail: 0, pending: 0, byType: zeroTypes() };
    var rowsByLoc = {};
    locOrder.forEach(function (l) {
      rowsByLoc[l.code] = { code: l.code, name: l.name, byType: zeroTypes(), total: 0, pass: 0, fail: 0, pending: 0, rejected: 0 };
    });
    var failed = [];

    booked.forEach(function (s) {
      totals.received++;
      var row = rowsByLoc[s.locationCode];
      if (s.status === 'Rejected') { totals.rejected++; row.rejected++; return; }
      totals.tested++;
      totals.byType[s.typeCode] = (totals.byType[s.typeCode] || 0) + 1;
      row.byType[s.typeCode] = (row.byType[s.typeCode] || 0) + 1;
      row.total++;
      if (s.status === 'Reported' && s.finalResult === 'Pass') { totals.pass++; row.pass++; }
      else if (s.status === 'Reported' && s.finalResult === 'Fail') { totals.fail++; row.fail++; failed.push(s); }
      else { totals.pending++; row.pending++; }
    });

    // Reports issued in the period (whatever the booking date) and turnaround.
    var reported = samples.filter(function (s) { return s.status === 'Reported' && inRange(s.reportingDate); });
    var tatSum = 0, tatMax = 0, onTime = 0;
    reported.forEach(function (s) {
      var tat = diffDays(s.bookingDate, s.reportingDate);
      tatSum += tat;
      if (tat > tatMax) tatMax = tat;
      if (!s.dueDate || s.reportingDate <= s.dueDate) onTime++;
    });
    var tat = {
      reported: reported.length,
      onTime: onTime,
      late: reported.length - onTime,
      onTimePct: reported.length ? Math.round(onTime * 1000 / reported.length) / 10 : null,
      avgDays: reported.length ? Math.round(tatSum * 10 / reported.length) / 10 : null,
      maxDays: reported.length ? tatMax : null
    };

    // Day-by-day trend (received by type, reported).
    var daily = [];
    var span = diffDays(from, to);
    if (span <= 366) {
      for (var i = 0; i <= span; i++) {
        var d = addDays(from, i);
        daily.push({ date: d, byType: zeroTypes(), received: 0, rejected: 0, reported: 0, pass: 0, fail: 0 });
      }
      var idx = {};
      daily.forEach(function (r, k) { idx[r.date] = k; });
      booked.forEach(function (s) {
        var r = daily[idx[s.bookingDate]];
        r.received++;
        if (s.status === 'Rejected') r.rejected++;
        else r.byType[s.typeCode] = (r.byType[s.typeCode] || 0) + 1;
        if (s.status === 'Reported' && s.finalResult === 'Pass') r.pass++;
        if (s.status === 'Reported' && s.finalResult === 'Fail') r.fail++;
      });
      reported.forEach(function (s) { daily[idx[s.reportingDate]].reported++; });
    }

    // Month-by-month roll-up of the daily rows (used for long periods such as a year).
    var monthly = [];
    var midx = {};
    daily.forEach(function (r) {
      var key = r.date.slice(0, 7);
      if (midx[key] === undefined) {
        midx[key] = monthly.length;
        monthly.push({ month: key, label: monthLabel(key + '-01'), byType: zeroTypes(), received: 0, rejected: 0, reported: 0, pass: 0, fail: 0 });
      }
      var m = monthly[midx[key]];
      ['received', 'rejected', 'reported', 'pass', 'fail'].forEach(function (k) { m[k] += r[k]; });
      Object.keys(r.byType).forEach(function (t) { m.byType[t] = (m.byType[t] || 0) + r.byType[t]; });
    });

    // Overdue right now (independent of the period).
    var overdue = samples.filter(function (s) {
      return s.status !== 'Reported' && s.status !== 'Rejected' && s.dueDate && s.dueDate < today;
    }).sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0; });

    var locations = locOrder.map(function (l) { return rowsByLoc[l.code]; });

    return {
      from: from, to: to, today: today,
      types: typeOrder,
      totals: totals,
      locations: locations,
      failed: failed,
      tat: tat,
      daily: daily,
      monthly: monthly,
      overdue: overdue
    };
  }

  return {
    fyRange: fyRange,
    pad: pad, str: str, toNumber: toNumber, roundSig: roundSig, splitList: splitList,
    isIsoDate: isIsoDate, addDays: addDays, diffDays: diffDays, weekday: weekday,
    formatDate: formatDate, monthLabel: monthLabel, periodRange: periodRange, customRange: customRange,
    CODE_TOKENS: CODE_TOKENS, validateCodeTemplate: validateCodeTemplate, counterKey: counterKey,
    buildSampleCode: buildSampleCode,
    superscript: superscript, formatNumeric: formatNumeric, formatLimitNumber: formatLimitNumber,
    LIMIT_TYPES: LIMIT_TYPES, parseResult: parseResult, limitText: limitText,
    evaluateParam: evaluateParam, overallResult: overallResult, evaluateSample: evaluateSample,
    summarize: summarize
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Lib;
