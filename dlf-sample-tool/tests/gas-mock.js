/**
 * Minimal in-memory stand-ins for the Apps Script services the tool uses, so the real
 * .gs files can run unchanged in Node (tests and the local UI harness).
 *
 * Sheets behaviour that matters is imitated: values are stored as given, a leading
 * apostrophe is consumed (forces text), and a string starting with "=" is flagged as a
 * formula so tests can prove user text never becomes one.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const SRC = path.join(__dirname, '..', 'src');
const DIST = path.join(__dirname, '..', 'dist');
const TZ_OFFSET_MIN = 330; // Asia/Kolkata, no DST

class MockRange {
  constructor(sheet, row, col, nr, nc) { Object.assign(this, { sheet, row, col, nr, nc }); }
  getValues() {
    const st = this.sheet.ss.stats;
    if (st) { st.reads++; st.cells += this.nr * this.nc; }
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const row = [];
      for (let c = 0; c < this.nc; c++) {
        const line = this.sheet.data[this.row - 1 + r] || [];
        const v = line[this.col - 1 + c];
        row.push(v === undefined ? '' : v);
      }
      out.push(row);
    }
    return out;
  }
  setValues(values) {
    if (values.length !== this.nr || values.some((r) => r.length !== this.nc)) throw new Error('setValues: dimensions do not match range');
    if (this.sheet.ss.stats) this.sheet.ss.stats.writes++;
    values.forEach((rowVals, r) => {
      const idx = this.row - 1 + r;
      while (this.sheet.data.length <= idx) this.sheet.data.push([]);
      rowVals.forEach((v, c) => {
        let stored = v;
        if (typeof v === 'string' && v.startsWith("'")) stored = v.slice(1);
        else if (typeof v === 'string' && v.startsWith('=')) { stored = '#FORMULA:' + v; this.sheet.ss.formulaWrites.push(v); }
        this.sheet.data[idx][this.col - 1 + c] = stored;
      });
    });
    return this;
  }
  getDisplayValues() { return this.getValues().map((r) => r.map((v) => (v === null || v === undefined ? '' : String(v)))); }
  setNumberFormats() { return this; }
  setFontWeight() { return this; }
  setBackground() { return this; }
}

/**
 * Like a real tab, a sheet has a grid (new tabs: 1,000 rows × 26 columns). Ranges outside the grid throw,
 * as in Apps Script, so the app must add rows/columns before writing past them. Tests that fill .data
 * directly simply get a grid at least that big.
 */
class MockSheet {
  constructor(ss, name) { this.ss = ss; this.name = name; this.data = []; this.hidden = false; this.rows = (ss.grid || {}).rows || 1000; this.cols = (ss.grid || {}).cols || 26; }
  getName() { return this.name; }
  getLastRow() {
    for (let r = this.data.length - 1; r >= 0; r--) {
      if ((this.data[r] || []).some((v) => v !== '' && v !== undefined && v !== null)) return r + 1;
    }
    return 0;
  }
  getLastColumn() {
    let max = 0;
    this.data.forEach((row) => {
      for (let c = row.length - 1; c >= 0; c--) {
        if (row[c] !== '' && row[c] !== undefined && row[c] !== null) { max = Math.max(max, c + 1); break; }
      }
    });
    return max;
  }
  getRange(row, col, nr, nc) {
    nr = nr || 1; nc = nc || 1;
    if (row < 1 || col < 1 || nr < 1 || nc < 1) throw new Error('Range out of bounds: ' + row + ',' + col);
    if (row + nr - 1 > this.getMaxRows() || col + nc - 1 > this.getMaxColumns()) {
      throw new Error('Exception: The coordinates of the range are outside the dimensions of the sheet. (' + this.name + ' ' + row + ',' + col + ' ' + nr + 'x' + nc +
        ' in ' + this.getMaxRows() + 'x' + this.getMaxColumns() + ')');
    }
    return new MockRange(this, row, col, nr, nc);
  }
  deleteRows(start, n) {
    if (this.ss.stats) this.ss.stats.writes++;
    // Like Sheets: a tab must keep at least one row below its frozen rows.
    const max = this.getMaxRows();
    if (max - n <= (this.frozen || 0)) throw new Error('Sorry, it is not possible to delete all non-frozen rows.');
    if (start + n - 1 > max) throw new Error('Those rows are out of bounds.');
    this.data.splice(start - 1, n);
    this.rows = max - n;
  }
  getMaxRows() { return Math.max(this.data.length, this.rows); }
  getMaxColumns() { return Math.max(this.cols, ...this.data.map((r) => (r ? r.length : 0)), 0); }
  insertRowsAfter(r, n) {
    const max = this.getMaxRows();
    if (r < this.data.length) this.data.splice(r, 0, ...Array.from({ length: n }, () => []));
    this.rows = max + n;
    return this;
  }
  insertRowAfter(r) { return this.insertRowsAfter(r, 1); }
  insertColumnsAfter(c, n) {
    const max = this.getMaxColumns();
    this.data.forEach((row) => { if (row && c < row.length) row.splice(c, 0, ...Array(n).fill('')); });
    this.cols = max + n;
    return this;
  }
  setFrozenRows(n) { this.frozen = n; }
  hideSheet() { this.hidden = true; }
}

class MockSpreadsheet {
  constructor(id) { this.id = id; this.sheets = []; this.formulaWrites = []; this.tz = 'Asia/Kolkata'; }
  getId() { return this.id; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  insertSheet(n) { const s = new MockSheet(this, n); this.sheets.push(s); return s; }
  getSheets() { return this.sheets.slice(); }
  deleteSheet(s) { this.sheets = this.sheets.filter((x) => x !== s); }
  setSpreadsheetTimeZone(tz) { this.tz = tz; }
}

function pad(n, w) { return String(n).padStart(w, '0'); }

function makeServices(opts = {}) {
  const registry = {};
  const active = new MockSpreadsheet('ACTIVE');
  if (opts.grid) active.grid = opts.grid; // e.g. { cols: 200 } to imitate a sheet that grows by itself
  active.insertSheet('Sheet1');
  registry[active.id] = active;
  const props = {};
  const cache = new Map();
  const logs = [];
  const stats = { reads: 0, cells: 0, writes: 0, formatDate: 0, opens: 0 };
  active.stats = stats;
  let nowFn = opts.now || (() => new Date());

  const local = (d) => new Date(d.getTime() + TZ_OFFSET_MIN * 60000); // shift, then read UTC fields

  const Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    Charset: { UTF_8: 'utf8' },
    computeDigest(alg, value) {
      const buf = crypto.createHash(alg).update(String(value), 'utf8').digest();
      return Array.from(buf).map((b) => (b > 127 ? b - 256 : b)); // Apps Script returns signed bytes
    },
    base64Encode(bytes) { return Buffer.from(bytes.map((b) => (b + 256) % 256)).toString('base64'); },
    getUuid() { return crypto.randomUUID(); },
    formatDate(date, tz, fmt) {
      stats.formatDate++;
      const d = local(date);
      const map = { yyyy: d.getUTCFullYear(), MM: pad(d.getUTCMonth() + 1, 2), dd: pad(d.getUTCDate(), 2), HH: pad(d.getUTCHours(), 2), mm: pad(d.getUTCMinutes(), 2) };
      return fmt.replace(/yyyy|MM|dd|HH|mm/g, (k) => map[k]);
    },
    parseDate(str, tz, fmt) {
      const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?$/.exec(str);
      if (!m) throw new Error('parseDate mock: unsupported ' + str + ' / ' + fmt);
      const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
      return new Date(utc - TZ_OFFSET_MIN * 60000);
    }
  };

  const services = {
    console,
    Logger: { log: (m) => logs.push(String(m)) },
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => active,
      openById: (id) => { if (!registry[id]) throw new Error('Spreadsheet ' + id + ' not found'); stats.opens++; return registry[id]; },
      flush() {},
      getUi() { throw new Error('Cannot call SpreadsheetApp.getUi() from this context.'); }
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        getProperties: () => Object.assign({}, props),
        setProperty: (k, v) => { props[k] = String(v); }
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => { cache.set(k, String(v)); },
        remove: (k) => { cache.delete(k); }
      })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    Utilities,
    HtmlService: {
      createTemplateFromFile: (name) => ({ evaluate: () => htmlOutput(renderHtml(name, opts.dir)) }),
      createHtmlOutputFromFile: (name) => htmlOutput(fs.readFileSync(path.join(opts.dir || SRC, name + '.html'), 'utf8'))
    }
  };

  // Date inside the sandbox follows the controllable clock.
  const RealDate = Date;
  function SandboxDate(...args) {
    if (!new.target) return new RealDate(nowFn()).toString();
    return args.length ? new RealDate(...args) : new RealDate(nowFn().getTime());
  }
  SandboxDate.UTC = RealDate.UTC;
  SandboxDate.parse = RealDate.parse;
  SandboxDate.now = () => nowFn().getTime();
  SandboxDate.prototype = RealDate.prototype;

  return {
    services, registry, active, props, cache, logs, SandboxDate, stats,
    resetStats() { Object.keys(stats).forEach((k) => { stats[k] = 0; }); },
    setNow(fn) { nowFn = fn; },
    addSpreadsheet(id) { const s = new MockSpreadsheet(id); registry[id] = s; return s; }
  };
}

function htmlOutput(content) {
  const out = { title: '', meta: {}, getContent: () => content,
    setTitle(t) { out.title = t; return out; }, addMetaTag(k, v) { out.meta[k] = v; return out; } };
  return out;
}

/** Evaluates a template the way HtmlService does for this app: only <?!= include('X'); ?> is used. */
function renderHtml(name, dir) {
  dir = dir || SRC;
  const html = fs.readFileSync(path.join(dir, name + '.html'), 'utf8');
  if (/<\?(?!!=\s*include\('[A-Za-z]+'\);?\s*\?>)/.test(html)) throw new Error(name + '.html has a template tag the mock does not support');
  return html.replace(/<\?!=\s*include\('([A-Za-z]+)'\);?\s*\?>/g, (m, inc) => fs.readFileSync(path.join(dir, inc + '.html'), 'utf8'));
}

/**
 * Loads the .gs files into a fresh sandbox. Code.gs is loaded BEFORE Lib.gs on purpose:
 * Apps Script does not guarantee file order, so Code.gs must not use Lib at load time.
 * opts.bundle = true loads the two-file paste version from dist/ instead.
 */
function loadApp(opts = {}) {
  if (opts.bundle) opts = Object.assign({}, opts, { dir: DIST });
  // opts.reuse = an earlier env: same spreadsheet, properties and cache, new code (a code upgrade).
  const env = opts.reuse ? Object.assign({}, opts.reuse) : makeServices(opts);
  const ctx = Object.assign({}, env.services, { Date: env.SandboxDate, Math, JSON, Object, Array, String, Number, RegExp, Error, isNaN, isFinite, parseInt, parseFloat });
  vm.createContext(ctx);
  // opts.files = explicit .gs paths to load (e.g. an older version kept as a fixture).
  const files = opts.files || (opts.bundle ? ['Code.gs'] : ['Code.gs', 'Lib.gs']).map((f) => path.join(opts.dir || SRC, f));
  for (const f of files) {
    vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: path.basename(f) });
  }
  env.ctx = ctx;
  env.api = (token, action, payload) => JSON.parse(ctx.api(token, action, JSON.stringify(payload || {})));
  env.ok = (token, action, payload) => {
    const r = env.api(token, action, payload);
    if (!r.ok) throw new Error(action + ' failed: ' + r.error);
    return r.data;
  };
  env.sheet = (name) => env.active.getSheetByName(name);
  env.rows = (name) => {
    const sh = env.sheet(name);
    const [h, ...rest] = sh.data;
    return rest.filter((r) => r.some((v) => v !== '' && v !== undefined)).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] === undefined ? '' : r[i]])));
  };
  return env;
}

module.exports = { loadApp, renderHtml, SRC, DIST };
