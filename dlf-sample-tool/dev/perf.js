/**
 * Sheet-access bench at real data volume (≈ the imported Booking DLF history).
 *   node dev/perf.js        → prints, per action: getValues calls, cells read, writes, date conversions
 * Apps Script time is dominated by these numbers, so they are the thing to keep small.
 * Used by tests/perf.test.js with fixed budgets.
 */
const { loadApp } = require('../tests/gas-mock');

const NOW = new Date('2026-12-02T10:00:00+05:30');
const LOCS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];

function seed(opts = {}) {
  const env = loadApp(Object.assign({ now: () => NOW }, opts));
  const out = env.ctx.setup();
  const temp = /temporary password: (\S+)/.exec(out)[1];
  const admin = env.ok(null, 'login', { username: 'admin', password: temp }).token;
  env.ok(admin, 'changePassword', { current: temp, next: 'AdminPass123' });
  const save = (master, record) => env.ok(admin, 'masterSave', { master, record, isNew: true });
  LOCS.forEach((c, i) => save('locations', { Code: c, 'Location Name': 'Site ' + c, Company: 'Co ' + c, 'Sort Order': i, Active: 'Yes' }));
  save('staff', { Name: 'Collector One', Active: 'Yes' });
  const c = env.ctx;
  const nSamples = opts.samples || 12100;
  const start = Date.UTC(2023, 0, 2), end = Date.UTC(2026, 11, 2);
  const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const types = [['FD', 'Food', 3], ['WT', 'Water', 2], ['SW', 'Swab', 2], ['AS', 'Air Swab', 1]];
  const samples = [], results = [];
  for (let i = 0; i < nSamples; i++) {
    const day = iso(start + Math.floor((end - start) * i / nSamples));
    const [tc, tn, np] = types[i % 4];
    const loc = LOCS[i % LOCS.length];
    const old = i < nSamples - 60;
    const status = old ? (i % 480 === 0 ? 'Rejected' : 'Reported') : (i % 3 === 0 ? 'Results Entered' : 'Booked');
    const code = (old ? 'LOC-' + loc + '/' + i + '/' + tn : 'DLF/' + loc + '/' + day.replace(/-/g, '').slice(2) + '/' + tc + '/' + String(i).padStart(5, '0'));
    const fin = status === 'Reported' ? (i % 97 === 0 ? 'Fail' : 'Pass') : '';
    samples.push({
      'Sample Code': code, 'Booking ID': 'OLD-' + day.replace(/-/g, '').slice(2) + '-' + loc, 'Booking Date': day, 'Location Code': loc,
      'Location Name': 'Site ' + loc, Company: 'Co ' + loc, 'Sample Type Code': tc, 'Sample Type': tn, Category: '', 'Sample Details': 'Item ' + i,
      Quantity: '1', Unit: 'g', Packaging: 'Bag', 'Concerned Person': 'Chef', 'Collected By': 'Collector One', 'Due Date': c.Lib.addDays(day, 5),
      Status: status, 'Auto Result': fin, 'Final Result': fin, 'Reporting Date': fin ? c.Lib.addDays(day, 3) : '',
      'Results At': fin ? c.Lib.addDays(day, 2) + ' 16:00' : '', 'Reviewed At': fin ? c.Lib.addDays(day, 3) + ' 11:00' : '',
      'Created By': 'import', 'Created At': '2026-12-01 18:00', 'Updated By': 'import', 'Updated At': '2026-12-01 18:00',
      'Result Summary': fin ? 'TPC: 2.9 × 10³' : ''
    });
    if (status === 'Reported' || status === 'Results Entered') {
      for (let k = 0; k < np; k++) {
        results.push({ 'Sample Code': code, 'Parameter Code': ['TPC', 'COLI', 'ECOLI'][k], Parameter: ['Total Plate Count', 'Coliforms', 'E. coli'][k],
          Qualifier: '=', Value: '2.9', Exponent: '3', Display: '2.9 × 10³', 'Numeric Value': '2900', Unit: '', Limit: '', Result: 'Info',
          'Entered By': 'old sheet', 'Entered At': '2026-12-01 18:00' });
      }
    }
  }
  c.appendRows_('Samples', samples);
  c.appendRows_('Results', results);
  const audit = [];
  for (let i = 0; i < 1500; i++) audit.push({ Timestamp: '2026-12-01 18:00', User: 'import', Action: 'Imported', 'Sample Code': '', Details: 'batch' });
  c.appendRows_('Audit', audit);
  if (c.bumpData_) c.bumpData_();
  env.admin = admin;
  env.samples = samples;
  return env;
}

/** Runs each action once (fresh cache, as on a first visit) and returns its sheet-access stats. */
function measure(env) {
  const out = {};
  let t = env.admin;
  const last = env.samples[env.samples.length - 1];
  const booked = env.samples.filter((s) => s.Status === 'Booked');
  const entered = env.samples.filter((s) => s.Status === 'Results Entered');
  const runs = [
    ['init', () => env.ok(t, 'init')],
    ['dashboard', () => env.ok(t, 'dashboard')],
    ['samples: last 30 days', () => env.ok(t, 'register', { from: '2026-11-02', to: '2026-12-02' })],
    ['samples: text search, all dates', () => env.ok(t, 'register', { q: 'item 11' })],
    ['sample detail', () => env.ok(t, 'getSample', { code: last['Sample Code'] })],
    ['results entry: Water', () => env.ok(t, 'pendingResults', { typeCode: 'WT' })],
    ['review list', () => env.ok(t, 'pendingReview', {})],
    ['summary: daily', () => env.ok(t, 'summary', { kind: 'daily', date: '2026-12-01' })],
    ['summary: yearly', () => env.ok(t, 'summary', { kind: 'yearly', date: '2026-06-01' })],
    ['MIS: financial year', () => env.ok(t, 'mis', { kind: 'fy' })],
    ['MIS: this month', () => env.ok(t, 'mis', { kind: 'month' })],
    ['test report (booking)', () => env.ok(t, 'testReport', { bookingId: last['Booking ID'] })],
    ['save results (1 sample)', () => env.ok(t, 'saveResults', { items: [{ code: booked.find((s) => s['Sample Type Code'] === 'WT')['Sample Code'], values: { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } } }] })],
    ['approve (1 sample)', () => env.ok(t, 'approve', { items: [{ code: entered[0]['Sample Code'], finalResult: 'Pass' }] })],
    ['new booking (1 sample)', () => env.ok(t, 'createBooking', { bookingDate: '2026-12-02', locationCode: 'A', concernedPerson: 'X', collectedBy: 'Collector One',
      lines: [{ typeCode: 'WT', category: 'Drinking Water', details: 'RO', sampleLocation: 'Kitchen – tap 1', quantity: '250', unit: 'ml', packaging: 'Plastic Container' }] })]
  ];
  for (const [name, fn] of runs) {
    env.cache.clear(); // first visit after a change: nothing cached except sessions
    t = env.ok(null, 'login', { username: 'admin', password: 'AdminPass123' }).token;
    env.resetStats();
    fn();
    out[name] = Object.assign({}, env.stats);
  }
  return out;
}

if (require.main === module) {
  const env = seed();
  if (process.argv.includes('--archived')) {
    const t0 = Date.now();
    const pv = env.ok(env.admin, 'archivePreview');
    const r = env.ok(env.admin, 'archiveRun', { cutoff: pv.cutoff });
    console.log('archived ' + r.samples + ' samples, ' + r.results + ' results, ' + r.audit + ' history rows in ' + (Date.now() - t0) + ' ms (mock); live samples left: ' + env.rows('Samples').length + '\n');
  }
  const r = measure(env);
  const pad = (s, n) => String(s).padStart(n);
  console.log('action'.padEnd(34) + pad('reads', 7) + pad('cells', 10) + pad('writes', 8) + pad('dates', 8));
  for (const [k, v] of Object.entries(r)) console.log(k.padEnd(34) + pad(v.reads, 7) + pad(v.cells, 10) + pad(v.writes, 8) + pad(v.formatDate, 8));
}

module.exports = { seed, measure };
