/**
 * End-to-end tests of Code.gs + Lib.gs running against the in-memory Apps Script mock.
 * The clock is fixed at 13 Nov 2026 10:00 IST so codes and due dates are predictable.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./gas-mock');

const NOW = new Date('2026-11-13T10:00:00+05:30');

function fresh() {
  const env = loadApp({ now: () => NOW });
  const out = env.ctx.setup();
  const m = /username: admin\s+temporary password: (\S+)/.exec(out);
  assert.ok(m, 'setup prints the admin temp password');
  let token = env.ok(null, 'login', { username: 'admin', password: m[1] }).token;
  const blocked = env.api(token, 'dashboard', {});
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /change your password/);
  env.ok(token, 'changePassword', { current: m[1], next: 'AdminPass123' });
  env.admin = token;
  env.login = (u, temp, next) => {
    const t = env.ok(null, 'login', { username: u, password: temp }).token;
    env.ok(t, 'changePassword', { current: temp, next: next || 'Password123' });
    return t;
  };
  return env;
}

function seedBasics(env) {
  const save = (master, record) => env.ok(env.admin, 'masterSave', { master, record, isNew: true });
  save('locations', { Code: 'a', 'Location Name': 'Test Club One', Company: 'Test Company Ltd', 'Contact Person': 'Chef X', 'Contact Mobile': '9876543210', Active: 'Yes' });
  save('locations', { Code: 'B', 'Location Name': 'Test Club Two', Company: 'Test Company Ltd', Active: 'Yes' });
  save('staff', { Name: 'Collector One', Role: 'Collector', Active: 'Yes' });
  const users = {};
  for (const [u, roles] of [['booker', ['Booking']], ['analyst', ['Analyst']], ['reviewer', ['Reviewer']], ['viewer', ['Viewer']], ['desk', ['Booking', 'Viewer']], ['printer', ['Reporting']]]) {
    const r = env.ok(env.admin, 'userSave', { username: u, fullName: u.toUpperCase(), roles, active: true, isNew: true });
    users[u] = env.login(u, r.tempPassword);
  }
  return users;
}

const lineFood = { typeCode: 'FD', details: 'Dal Tadka', sampleLocation: 'Kitchen – tap 1', quantity: '150', unit: 'g', packaging: 'Sampling Nasco Bag', batchNo: 'B12', mfgDate: '2026-11-12', expDate: '2026-11-14' };
const lineWater = { typeCode: 'WT', category: 'Drinking Water', details: 'Kitchen RO', sampleLocation: 'Kitchen – tap 1', quantity: '250', unit: 'ml', packaging: 'Plastic Container' };
const lineSwab = { typeCode: 'SW', category: 'Hand Swab', details: 'Hand swab – staff 1', sampleLocation: 'Kitchen – tap 1', quantity: '1', unit: 'unit', packaging: 'Swab' };

test('setup creates tabs, seeds masters, hides private tabs, is re-runnable', () => {
  const env = fresh();
  const names = env.active.getSheets().map((s) => s.name);
  for (const n of ['Settings', 'Users', 'M_Locations', 'M_SampleTypes', 'M_Specs', 'Samples', 'Results', 'Audit', 'Counters']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes('Sheet1'));
  assert.equal(env.sheet('Users').hidden, true);
  assert.equal(env.rows('M_SampleTypes').length, 4);
  assert.equal(env.rows('M_Specs').length, 11, '9 + pH and TDS for water (switched off)');
  assert.ok(env.rows('M_Specs').every((s) => s['Limit Type'] === ''), 'limits start blank');
  // report details from the Drive formats
  const spec = (t, p) => env.rows('M_Specs').find((s) => s['Sample Type'] === t && s.Parameter === p);
  assert.deepEqual([spec('WT', 'COLI').Unit, spec('WT', 'COLI')['Report Limit'], spec('WT', 'COLI')['Permissible Limit'], spec('WT', 'COLI')['Test Method']], ['/100ml', 'Absent', 'No relaxation', 'IS 15185:2016']);
  assert.equal(spec('FD', 'TPC')['Report Limit'], '<10^6');
  assert.equal(spec('WT', 'PH').Active, 'No');
  assert.ok(!/Ice Cube/.test(spec('WT', 'PH').Categories) && /Drinking Water/.test(spec('WT', 'PH').Categories), 'pH not for ice');
  assert.equal(env.rows('M_SampleTypes').find((t) => t.Code === 'WT')['Report Layout'], 'Desirable + Permissible');
  const hash = env.rows('Users')[0]['Password Hash'];
  assert.match(hash, /^[0-9a-f]{64}$/);
  // re-run keeps data and does not duplicate
  env.ctx.setup();
  assert.equal(env.rows('M_SampleTypes').length, 4);
  assert.equal(env.rows('Users').length, 1);
  assert.equal(env.rows('Settings').length, 12);
});

test('login protection, sessions and roles', () => {
  const env = fresh();
  const users = seedBasics(env);
  assert.equal(env.api('bogus', 'dashboard').error, 'SESSION_EXPIRED');
  for (let i = 0; i < 5; i++) assert.match(env.api(null, 'login', { username: 'viewer', password: 'wrong' }).error, /Invalid/);
  assert.match(env.api(null, 'login', { username: 'viewer', password: 'Password123' }).error, /Too many failed attempts/);
  assert.match(env.api(users.viewer, 'createBooking', {}).error, /role does not allow/);
  assert.match(env.api(users.booker, 'saveResults', { items: [] }).error, /role does not allow/);
  assert.match(env.api(users.analyst, 'masterSave', {}).error, /role does not allow/);
  assert.equal(env.api(users.viewer, 'summary', { kind: 'daily' }).ok, true);
  // weak password rejected
  const r = env.ok(env.admin, 'userSave', { username: 'temp1', fullName: 'T', roles: ['Viewer'], active: true, isNew: true });
  const t = env.ok(null, 'login', { username: 'temp1', password: r.tempPassword }).token;
  assert.match(env.api(t, 'changePassword', { current: r.tempPassword, next: 'short' }).error, /at least 8/);
  // admin cannot lock themselves out
  assert.match(env.api(env.admin, 'userSave', { username: 'admin', fullName: 'A', roles: ['Viewer'], active: true }).error, /own Admin role/);
  // logout ends session
  env.ok(users.viewer, 'logout');
  assert.equal(env.api(users.viewer, 'dashboard').error, 'SESSION_EXPIRED');
});

test('booking: validation, codes, sequence, formula safety', () => {
  const env = fresh();
  const users = seedBasics(env);
  const header = { bookingDate: '2026-11-13', locationCode: 'A', concernedPerson: 'Chef X', mobile: '+91 98765 43210', collectedBy: 'Collector One', remarks: '' };

  let r = env.api(users.booker, 'createBooking', Object.assign({}, header, { bookingDate: '2026-11-14', mobile: '12345', lines: [Object.assign({}, lineWater, { category: '' })] }));
  assert.equal(r.ok, false);
  assert.match(r.error, /future/);
  assert.match(r.error, /10-digit/);
  assert.match(r.error, /choose a Water category/);
  r = env.api(users.booker, 'createBooking', Object.assign({}, header, { bookingDate: '2026-11-01', lines: [lineFood] }));
  assert.match(r.error, /at most 7 day/);
  r = env.api(users.booker, 'createBooking', Object.assign({}, header, { collectedBy: 'Somebody', lines: [lineFood] }));
  assert.match(r.error, /collected/);

  const b1 = env.ok(users.booker, 'createBooking', Object.assign({}, header, { lines: [lineFood, lineWater, Object.assign({}, lineSwab, { details: '=HYPERLINK("http://x")' })] }));
  assert.equal(b1.bookingId, 'BK-261113-001');
  assert.deepEqual(b1.codes, ['DLF/A/261113/FD/00001', 'DLF/A/261113/WT/00002', 'DLF/A/261113/SW/00003']);
  const b2 = env.ok(users.booker, 'createBooking', Object.assign({}, header, { locationCode: 'B', bookingDate: '2026-11-12', lines: [lineWater] }));
  assert.equal(b2.bookingId, 'BK-261112-001');
  assert.deepEqual(b2.codes, ['DLF/B/261112/WT/00004']);
  assert.deepEqual(env.active.formulaWrites, [], 'no user text was written as a formula');

  const rows = env.rows('Samples');
  assert.equal(rows.length, 4);
  assert.equal(rows[2]['Sample Details'], '=HYPERLINK("http://x")');
  assert.equal(rows[0].Mobile, '9876543210');
  assert.equal(rows[0]['Batch No'], 'B12');
  assert.equal(rows[1]['Batch No'], '', 'water has no batch fields');
  const s = env.ok(users.viewer, 'getSample', { code: 'DLF/A/261113/FD/00001' }).sample;
  assert.equal(s.dueDate, '2026-11-18');
  assert.equal(s.status, 'Booked');
  assert.equal(s.mfgDate, '2026-11-12');

  // template change affects only new samples; yearly reset starts a new counter
  env.ok(env.admin, 'settingsSave', { values: { 'Sample Code Template': 'DLF-{YY}-{TYPE}-{SEQ}', 'Sequence Reset': 'Yearly', 'Sequence Digits': '4' } });
  const b3 = env.ok(users.booker, 'createBooking', Object.assign({}, header, { lines: [lineWater] }));
  assert.deepEqual(b3.codes, ['DLF-26-WT-0001']);
  assert.match(env.api(env.admin, 'settingsSave', { values: { 'Sample Code Template': 'X-{TYPE}' } }).error, /\{SEQ\}/);
});

test('results → review → report, with limits from masters', () => {
  const env = fresh();
  const users = seedBasics(env);
  const header = { bookingDate: '2026-11-13', locationCode: 'A', concernedPerson: 'Chef X', mobile: '', collectedBy: 'Collector One' };
  const { codes } = env.ok(users.booker, 'createBooking', Object.assign({}, header, { lines: [lineFood, lineWater, lineWater, lineSwab] }));
  const [food, w1, w2, swab] = codes;

  // No limits yet → auto "Review"
  let pr = env.ok(users.analyst, 'pendingResults', { typeCode: 'WT' });
  assert.equal(pr.rows.length, 2);
  assert.deepEqual(pr.specs.map((x) => x.paramCode), ['COLI', 'ECOLI']);
  assert.deepEqual(pr.counts.WT, { booked: 2, entered: 0 });
  let sr = env.ok(users.analyst, 'saveResults', { items: [{ code: w1, values: { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } } }] });
  assert.equal(sr.saved[0].auto, 'Review');

  // Admin sets limits (validation first)
  const spec = (st, p, extra) => Object.assign({ 'Sample Type': st, Parameter: p, Mandatory: 'Yes', Active: 'Yes' }, extra);
  let bad = env.api(env.admin, 'masterSave', { master: 'specs', record: spec('WT', 'COLI', { 'Result Type': 'Qualitative', Options: 'Absent|Present', 'Limit Type': 'Allowed Values', 'Allowed Values': 'Nil' }) });
  assert.match(bad.error, /not one of the Options/);
  bad = env.api(env.admin, 'masterSave', { master: 'specs', record: spec('FD', 'TPC', { 'Result Type': 'Numeric', 'Limit Type': 'Max' }) });
  assert.match(bad.error, /Enter the Max limit/);
  env.ok(env.admin, 'masterSave', { master: 'specs', record: spec('WT', 'COLI', { 'Result Type': 'Qualitative', Options: 'Absent|Present', 'Limit Type': 'Allowed Values', 'Allowed Values': 'Absent', 'Sort Order': 5 }) });
  env.ok(env.admin, 'masterSave', { master: 'specs', record: spec('WT', 'ECOLI', { 'Result Type': 'Qualitative', Options: 'Absent|Present', 'Limit Type': 'Allowed Values', 'Allowed Values': 'Absent', 'Sort Order': 6 }) });
  env.ok(env.admin, 'masterSave', { master: 'specs', record: spec('FD', 'TPC', { 'Result Type': 'Numeric', Unit: 'cfu/g', 'Limit Type': 'Max', Max: '100000', 'Sort Order': 1 }) });
  env.ok(env.admin, 'masterSave', { master: 'specs', record: spec('FD', 'COLI', { 'Result Type': 'Numeric', Unit: 'cfu/g', 'Limit Type': 'Max', Max: '10', 'Sort Order': 2 }) });
  env.ok(env.admin, 'masterSave', { master: 'specs', record: spec('FD', 'ECOLI', { 'Result Type': 'Qualitative', Options: 'Absent|Present', 'Limit Type': 'Allowed Values', 'Allowed Values': 'Absent', 'Sort Order': 3 }) });
  env.ok(env.admin, 'masterSave', { master: 'specs', record: spec('FD', 'YM', { 'Result Type': 'Numeric', Unit: 'cfu/g', 'Limit Type': 'Report Only', Mandatory: 'No', 'Sort Order': 4 }) });
  assert.match(env.api(env.admin, 'masterSave', { master: 'specs', record: spec('FD', 'TPC', { 'Result Type': 'Numeric' }), isNew: true }).error, /already exists/);

  // Validation errors are per sample; good rows still save.
  sr = env.ok(users.analyst, 'saveResults', {
    items: [
      { code: food, values: { TPC: { q: '=', v: '2.9', e: '3' }, COLI: { q: '<', v: '10' }, ECOLI: { text: 'Absent' } }, remarks: 'ok' },
      { code: w2, values: { COLI: { text: 'Present' } } },
      { code: swab, values: { COLI: { q: '=', v: 'abc' }, ECOLI: { text: 'Absent' } } }
    ]
  });
  assert.deepEqual(sr.saved.map((x) => [x.code, x.auto]), [[food, 'Pass']]);
  assert.deepEqual(sr.failed.map((x) => x.code), [w2, swab]);
  assert.match(sr.failed[0].errors.join(), /E\. coli: choose a result/);
  assert.match(sr.failed[1].errors.join(), /not a number/);
  assert.match(env.api(users.analyst, 'saveResults', { items: [{ code: food, values: {} }, { code: food, values: {} }] }).error, /appears twice/);

  sr = env.ok(users.analyst, 'saveResults', { items: [{ code: w2, values: { COLI: { text: 'Present' }, ECOLI: { text: 'Absent' } } }, { code: swab, values: { COLI: { q: '<', v: '1' }, ECOLI: { text: 'Absent' } } }] });
  assert.deepEqual(sr.saved.map((x) => x.auto), ['Fail', 'Review']); // swab has no limits yet

  // Correction before review replaces result rows (no duplicates)
  env.ok(users.analyst, 'saveResults', { items: [{ code: food, values: { TPC: { q: '=', v: '3.1', e: '3' }, COLI: { q: '<', v: '10' }, ECOLI: { text: 'Absent' }, YM: { q: '<', v: '10' } } }] });
  const foodRows = env.rows('Results').filter((r) => r['Sample Code'] === food);
  assert.equal(foodRows.length, 4);
  assert.equal(foodRows.find((r) => r['Parameter Code'] === 'TPC').Display, '3.1 × 10³');
  assert.equal(foodRows.find((r) => r['Parameter Code'] === 'YM').Result, 'Info');

  // Review
  const rv = env.ok(users.reviewer, 'pendingReview', {});
  assert.equal(rv.rows.length, 4);
  let ap = env.ok(users.reviewer, 'approve', { items: [{ code: food }, { code: w2, finalResult: 'Pass' }, { code: swab }, { code: w1 }] });
  assert.deepEqual(ap.approved, [food]);
  assert.match(ap.failed.find((f) => f.code === w2).error, /reason/);
  assert.match(ap.failed.find((f) => f.code === swab).error, /Choose Pass or Fail/);
  ap = env.ok(users.reviewer, 'approve', { items: [{ code: w2 }, { code: swab, finalResult: 'Pass' }] });
  assert.deepEqual(ap.approved, [w2, swab]);
  env.ok(users.reviewer, 'sendBack', { code: w1, note: 'Please re-check E. coli' });
  let s = env.ok(users.viewer, 'getSample', { code: w1 }).sample;
  assert.equal(s.status, 'Booked');
  assert.equal(s.reviewNote, 'Please re-check E. coli');
  pr = env.ok(users.analyst, 'pendingResults', { typeCode: 'WT' });
  assert.deepEqual(pr.rows[0].values.COLI, { text: 'Absent' }, 'sent-back sample keeps its values for correction');

  // Reported samples are locked for analysts; admin can reopen
  assert.match(env.ok(users.analyst, 'saveResults', { items: [{ code: food, values: {} }] }).failed[0].errors[0], /no longer be changed/);
  env.ok(env.admin, 'reopen', { code: w2, reason: 'Typo in result' });
  s = env.ok(users.viewer, 'getSample', { code: w2 });
  assert.equal(s.sample.status, 'Results Entered');
  assert.equal(s.sample.finalResult, '');
  assert.ok(s.audit.some((a) => a.action === 'Reopened' && /Was Reported Fail/.test(a.details)));
  env.ok(users.reviewer, 'approve', { items: [{ code: w2 }] });

  // Test report
  const rep = env.ok(users.viewer, 'testReport', { bookingId: 'BK-261113-001' });
  assert.equal(rep.samples.length, 4);
  assert.equal(rep.location.company, 'Test Company Ltd');
  assert.equal(rep.samples.find((x) => x.code === food).results.length, 4);
});

test('reject, edit, register, summaries and dashboard', () => {
  let now = new Date('2026-11-06T10:00:00+05:30');
  const env = loadApp({ now: () => now });
  env.ctx.setup();
  const pwd = /temporary password: (\S+)/.exec(env.logs.join('\n'))[1];
  env.admin = env.ok(null, 'login', { username: 'admin', password: pwd }).token;
  env.ok(env.admin, 'changePassword', { current: pwd, next: 'AdminPass123' });
  env.login = (u, temp) => { const t = env.ok(null, 'login', { username: u, password: temp }).token; env.ok(t, 'changePassword', { current: temp, next: 'Password123' }); return t; };
  const users = seedBasics(env);
  const header = { locationCode: 'A', concernedPerson: 'Chef X', collectedBy: 'Collector One' };
  // Booked on 6 Nov (due 11 Nov) — stays pending → overdue on 13 Nov
  const old = env.ok(users.booker, 'createBooking', Object.assign({ bookingDate: '2026-11-06' }, header, { lines: [lineWater, lineFood] })).codes;
  now = NOW;
  const today = env.ok(users.booker, 'createBooking', Object.assign({ bookingDate: '2026-11-13' }, header, { lines: [lineWater, lineSwab, lineFood] })).codes;

  // edit + reject
  assert.match(env.api(users.booker, 'updateSample', { code: today[0] }).error, /Booking users only book/);
  env.ok(users.desk, 'updateSample', { code: today[0], category: 'Tap Water', details: 'Tap – bakery', sampleLocation: 'Bakery – tap 3', quantity: '200', unit: 'ml', packaging: 'Plastic Container', concernedPerson: 'Chef Y', mobile: '', collectedBy: 'Collector One' });
  const after = env.ok(users.viewer, 'getSample', { code: today[0] });
  assert.equal(after.sample.details, 'Tap – bakery');
  assert.ok(after.audit.some((a) => a.action === 'Edited booking' && /quantity/.test(a.details)));
  assert.match(env.api(users.analyst, 'rejectSample', { code: today[1], reason: 'Other' }).error, /Describe/);
  env.ok(users.analyst, 'rejectSample', { code: today[1], reason: 'Container damaged / leaking' });
  assert.match(env.api(users.desk, 'updateSample', { code: today[1] }).error, /awaiting results/);

  // report one sample from today as Pass (no review)
  env.ok(env.admin, 'settingsSave', { values: { 'Require Review': 'No' } });
  let sr = env.ok(users.analyst, 'saveResults', { items: [{ code: today[0], values: { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } } }] });
  assert.match(sr.failed[0].errors[0], /choose Pass or Fail/);
  sr = env.ok(users.analyst, 'saveResults', { items: [{ code: today[0], values: { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } }, finalResult: 'Pass' }] });
  assert.equal(sr.saved[0].status, 'Reported');

  const daily = env.ok(users.viewer, 'summary', { kind: 'daily', date: '2026-11-13' });
  assert.equal(daily.totals.received, 3);
  assert.equal(daily.totals.rejected, 1);
  assert.equal(daily.totals.pass, 1);
  assert.equal(daily.totals.pending, 1);
  assert.equal(daily.tat.reported, 1);
  assert.deepEqual(daily.overdue.map((x) => x.code), old);
  assert.equal(daily.locations.find((l) => l.code === 'A').total, 2);
  const weekly = env.ok(users.viewer, 'summary', { kind: 'weekly', date: '2026-11-13' });
  assert.equal(weekly.range.from, '2026-11-09');
  assert.equal(weekly.totals.received, 3);
  const monthly = env.ok(users.viewer, 'summary', { kind: 'monthly', date: '2026-11-13' });
  assert.equal(monthly.totals.received, 5);
  assert.equal(monthly.daily.length, 30);
  assert.match(env.api(users.viewer, 'summary', { kind: 'custom', from: '2026-11-13', to: '2026-11-01' }).error, /before/);

  const reg = env.ok(users.viewer, 'register', { from: '2026-11-01', to: '2026-11-30' });
  assert.equal(reg.total, 5);
  assert.deepEqual(reg.params.map((p) => p.code), ['COLI', 'ECOLI']);
  assert.equal(env.ok(users.viewer, 'register', { overdue: true }).total, 2);
  assert.equal(env.ok(users.viewer, 'register', { q: 'bakery' }).total, 1);

  const dash = env.ok(users.viewer, 'dashboard');
  assert.equal(dash.bookedToday, 3);
  assert.equal(dash.reportedToday, 1);
  assert.equal(dash.overdue, 2);
  assert.equal(dash.pendingResults, 3);
});

test('legacy location import picks the latest name per code', () => {
  const env = fresh();
  const legacy = env.addSpreadsheet('LEGACY');
  const list = legacy.insertSheet('Location List');
  list.data = [['Location', 'Code'], ['Old Co Ltd (North Club)-A', 'A'], ['New Co Ltd (Unit of Group) (North Club)-A', 'A'], ['Other Assn (South Club)-B', 'B']];
  const bd = legacy.insertSheet('Booking Data');
  bd.data = [['Go Back'], ['Timestamp', 'Email', 'Location'], ['x', 'y', 'Old Co Ltd (North Club)-A'], ['x', 'y', 'New Co Ltd (Unit of Group) (North Club)-A'], ['x', 'y', 'Other Assn (South Club)-B']];
  const r = env.ok(env.admin, 'importLegacyLocations', { spreadsheetId: 'LEGACY' });
  assert.equal(r.added.length, 2);
  const locs = env.rows('M_Locations');
  assert.deepEqual(locs.map((l) => [l.Code, l['Location Name'], l.Company]), [['A', 'North Club', 'New Co Ltd (Unit of Group)'], ['B', 'South Club', 'Other Assn']]);
  assert.equal(env.ok(env.admin, 'importLegacyLocations', { spreadsheetId: 'LEGACY' }).added.length, 0, 're-import adds nothing');
  const init = env.ok(env.admin, 'init');
  assert.equal(init.lists.locations.length, 2, 'masters cache refreshed after import');
});

test('history import from the old sheet: formats, statuses, batches, re-runs', () => {
  const env = fresh();
  const legacy = env.addSpreadsheet('OLD');
  legacy.insertSheet('Location List').data = [['Location', 'Code'], ['Co One (North Club)-A', 'A'], ['Co Two (South Club)-B', 'B']];
  const head = ['  Timestamp', ' Email address', ' Location', ' Concerned Person Name', ' Mobile No', ' Sample Type', ' Sample Details', ' Sample Quantity', ' Batch No.', ' Mfg. Date', ' Exp. Date', ' Sample Packaging', ' Sample Collected By', 'Sample Code', 'Report Submission', 'Total Plate Count', 'Coliform Count', 'E.coli', 'Yeast & Mould Count', 'Pass/Fail', 'Reporting Date', 'Booking Date', 'Tat', 'Remarks', 'Month Year'];
  const row = (ts, loc, type, code, tpc, coli, ecoli, ym, pf, rep, remarks, extra) => Object.assign(
    [ts, 'x@example.com', loc, 'Chef', '9,876,543,210', type, 'Item ' + code, '200 ml', '', '', '', 'Bag', 'Collector', code, '', tpc, coli, ecoli, ym, pf, rep, '', '', remarks || '', ''], extra || {});
  legacy.insertSheet('Booking Data').data = [['Go Back'], head,
    row('02/08/2023 13:21:18', 'Co One (North Club)-A', 'Food', 'LOC-A/2382/Food/1', '2.9X10^3', '<10', 'Absent', '< 10', 'Pass', '10/08/2023'),
    row('02/08/2023 13:22:18', 'Co One (North Club)-A', 'Food', 'LOC-A/2382/Food/2', '1.7 x 10 3', '210', 'absent', '5.5*10^2', 'Fail', '12/08/2023'),
    row('02/08/2023 13:23:18', 'Co Two (South Club)-B', 'Water', 'LOC-B/2382/Water/3', '', 'Present', 'Absent', '', 'Fail', '21/08/2023'),
    row('03/08/2023 09:00:00', 'Co Two (South Club)-B', 'Swab', 'LOC-B/2383/Swab/4', '', '<1', 'Absent', '', 'Pass', '05/08/2023', 'Rejected'),
    row('12/11/2026 23:00:00', 'Co Two (South Club)-B', 'Air Swab', 'LOC-B/261112/Air Swab/5', '', '', '', '', '', ''),
    row('12/11/2026 23:01:00', 'Co One (North Club)-A', 'Food', 'LOC-A/261112/Food/6', '3.9X40^4', '<10', 'Absent', '<10', 'pass', '13/11/2026'),
    row('12/11/2026 23:02:00', 'Unknown Place-Z', 'Food', 'LOC-Z/261112/Food/7', '', '', '', '', '', ''),
    row('12/11/2026 23:03:00', 'Co One (North Club)-A', 'Milk', 'LOC-A/261112/Milk/8', '', '', '', '', '', '')
  ];
  env.ok(env.admin, 'settingsSave', { values: { 'Legacy Spreadsheet ID': 'OLD' } });
  let r = env.ok(env.admin, 'importLegacyHistory', { maxRows: 4 });
  assert.equal(r.imported, 4);
  assert.equal(r.remaining, 2);
  assert.equal(r.problems.length, 2);
  assert.match(r.problems.join('\n'), /LOC-Z.*unknown location/);
  assert.match(r.problems.join('\n'), /unknown sample type "Milk"/);
  r = env.ok(env.admin, 'importLegacyHistory', { maxRows: 4 });
  assert.equal(r.imported, 2);
  assert.equal(r.existing, 4);
  assert.equal(r.remaining, 0);
  assert.equal(env.ok(env.admin, 'importLegacyHistory', {}).imported, 0, 're-run adds nothing');

  const get = (code) => env.ok(env.admin, 'getSample', { code });
  let s = get('LOC-A/2382/Food/1');
  assert.equal(s.sample.status, 'Reported');
  assert.equal(s.sample.finalResult, 'Pass');
  assert.equal(s.sample.bookingDate, '2023-08-02');
  assert.equal(s.sample.reportingDate, '2023-08-10');
  assert.equal(s.report.legacy, true, 'issued under the old sheet');
  const printer = env.ok(env.admin, 'userSave', { username: 'printer9', fullName: 'P', roles: ['Reporting'], active: true, isNew: true });
  const pt = env.login('printer9', printer.tempPassword);
  assert.ok(!env.ok(pt, 'printQueue', { show: 'toPrint' }).rows.some((r) => r.code === 'LOC-A/2382/Food/1'), 'imported history is not waiting to be printed');
  assert.equal(env.ok(pt, 'dashboard').reportsToPrint, 0);
  assert.equal(s.sample.dueDate, '2023-08-07');
  assert.equal(s.sample.mobile, '9876543210');
  assert.equal(s.sample.bookingId, 'OLD-230802-A');
  assert.deepEqual(s.results.map((x) => x.display), ['2.9 × 10³', '<10', 'Absent', '<10']);
  assert.equal(s.results[0].num, '2900');
  s = get('LOC-A/2382/Food/2');
  assert.deepEqual(s.results.map((x) => x.display), ['1.7 × 10³', '210', 'Absent', '5.5 × 10²']);
  assert.equal(get('LOC-B/2383/Swab/4').sample.status, 'Rejected');
  assert.equal(get('LOC-B/261112/Air Swab/5').sample.status, 'Booked');
  s = get('LOC-A/261112/Food/6');
  assert.equal(s.sample.finalResult, 'Pass', 'lower-case "pass" normalised');
  assert.equal(s.results[0].display, '3.9X40^4', 'unreadable value kept exactly as typed');

  const y = env.ok(env.admin, 'summary', { kind: 'yearly', date: '2023-05-05' });
  assert.deepEqual([y.totals.received, y.totals.rejected, y.totals.pass, y.totals.fail], [4, 1, 1, 2]);
  assert.equal(y.monthly.length, 12);
  assert.equal(y.monthly[7].fail, 2);
  assert.equal(y.failed.find((f) => f.code === 'LOC-B/2382/Water/3').resultText, 'Coliform Count: Present; E. coli: Absent');

  // an imported pending sample can be finished in the new tool
  env.ok(env.admin, 'masterSave', { master: 'staff', record: { Name: 'C1', Active: 'Yes' }, isNew: true });
  const saved = env.ok(env.admin, 'saveResults', { items: [{ code: 'LOC-B/261112/Air Swab/5', values: { TPC: { v: '12' } } }] });
  assert.equal(saved.saved.length, 1);
});

test('admin adds a new location and sample type → they appear in dropdowns and work end to end', () => {
  const env = fresh();
  const users = seedBasics(env);
  const save = (master, record, isNew = true) => env.ok(env.admin, 'masterSave', { master, record, isNew });
  // Non-admins cannot add masters.
  assert.match(env.api(users.booker, 'masterSave', { master: 'locations', record: { Code: 'Z' }, isNew: true }).error, /role does not allow/);

  // Bad input is refused with a clear message.
  assert.match(env.api(env.admin, 'masterSave', { master: 'locations', record: { Code: 'E/1', 'Location Name': 'Bad', Active: 'Yes' }, isNew: true }).error, /Code/);
  assert.match(env.api(env.admin, 'masterSave', { master: 'locations', record: { Code: 'A', 'Location Name': 'Dup', Active: 'Yes' }, isNew: true }).error, /already exists/);

  save('locations', { Code: 'E', 'Location Name': 'New Club Five', Company: 'New Co', 'Contact Person': 'Chef Five', Active: 'Yes' });
  save('sampleTypes', { Code: 'IC', Name: 'Ice', 'TAT Days': '3', 'Default Packaging': 'Plastic Container', 'Default Unit': 'ml', 'Default Quantity': '250', 'Batch Details': 'No', Active: 'Yes' });
  save('categories', { 'Sample Type': 'IC', Category: 'Ice Cubes', Active: 'Yes' });
  save('specs', { 'Sample Type': 'IC', Parameter: 'TPC', 'Result Type': 'Numeric', Unit: 'cfu/ml', 'Limit Type': 'Max', Max: '100', Mandatory: 'Yes', Active: 'Yes' });

  // Booking user sees them immediately, without any refresh step.
  const init = env.ok(users.booker, 'init');
  assert.ok(init.lists.locations.some((l) => l.code === 'E' && l.name === 'New Club Five' && l.contactPerson === 'Chef Five'));
  assert.ok(init.lists.sampleTypes.some((t) => t.code === 'IC' && t.name === 'Ice' && t.tat === 3 && t.defaultPackaging === 'Plastic Container'));
  assert.deepEqual(init.lists.categories.IC, ['Ice Cubes']);
  assert.deepEqual(init.specsByType.IC.map((s) => s.paramCode), ['TPC']);

  // Book, enter a result, judged against the new limit.
  const { codes } = env.ok(users.booker, 'createBooking', { bookingDate: '2026-11-13', locationCode: 'E', concernedPerson: 'Chef Five', mobile: '', collectedBy: 'Collector One',
    lines: [{ typeCode: 'IC', category: 'Ice Cubes', details: 'Bar ice machine', sampleLocation: 'Kitchen – tap 1', quantity: '250', unit: 'ml', packaging: 'Plastic Container' }] });
  assert.match(codes[0], /^DLF\/E\/261113\/IC\/00001$/);
  const pr = env.ok(users.analyst, 'pendingResults', { typeCode: 'IC' });
  assert.equal(pr.rows.length, 1);
  const sr = env.ok(users.analyst, 'saveResults', { items: [{ code: codes[0], values: { TPC: { q: '=', v: '5', e: '2' } } }] });
  assert.equal(sr.saved[0].auto, 'Fail');

  // Switching them off hides them from new bookings but keeps history and summaries.
  save('locations', { Code: 'E', 'Location Name': 'New Club Five', Company: 'New Co', Active: 'No' }, false);
  save('sampleTypes', { Code: 'IC', Name: 'Ice', 'TAT Days': '3', Active: 'No' }, false);
  const after = env.ok(users.booker, 'init');
  assert.ok(!after.lists.locations.some((l) => l.code === 'E'));
  assert.ok(!after.lists.sampleTypes.some((t) => t.code === 'IC'));
  assert.ok(after.lists.allLocations.some((l) => l.code === 'E'), 'still available as a filter');
  assert.match(env.api(users.booker, 'createBooking', { bookingDate: '2026-11-13', locationCode: 'E', concernedPerson: 'x', collectedBy: 'Collector One',
    lines: [{ typeCode: 'WT', category: 'Tap Water', details: 'x', sampleLocation: 'Kitchen – tap 1', quantity: '1', unit: 'ml', packaging: 'Plastic Container' }] }).error, /location/i);
  const sum = env.ok(users.viewer, 'summary', { kind: 'daily', date: '2026-11-13' });
  const row = sum.locations.find((l) => l.code === 'E');
  assert.ok(row && row.total === 1, 'inactive location still in the summary');
  assert.equal(env.ok(users.viewer, 'getSample', { code: codes[0] }).sample.locationCode, 'E');
});

test('customer role: only reported samples of own locations, no values, no reports — enforced on the server', () => {
  const env = fresh();
  const users = seedBasics(env);
  env.ok(env.admin, 'settingsSave', { values: { 'Require Review': 'No' } });
  const header = { bookingDate: '2026-11-13', concernedPerson: 'Chef X', mobile: '9876543210', collectedBy: 'Collector One', remarks: 'internal note' };
  const a = env.ok(users.booker, 'createBooking', Object.assign({ locationCode: 'A' }, header, { lines: [lineWater, lineWater, lineWater] })).codes;
  const b = env.ok(users.booker, 'createBooking', Object.assign({ locationCode: 'B' }, header, { lines: [lineWater] })).codes;
  const absent = { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } };
  env.ok(users.analyst, 'saveResults', { items: [
    { code: a[0], values: absent, finalResult: 'Pass', remarks: 'lab remark' },
    { code: a[1], values: { COLI: { text: 'Present' }, ECOLI: { text: 'Absent' } }, finalResult: 'Fail' },
    { code: b[0], values: absent, finalResult: 'Pass' }
  ] }); // a[2] stays pending

  // Admin validation
  const save = (u, extra) => env.api(env.admin, 'userSave', Object.assign({ username: u, fullName: 'Cust', roles: ['Customer'], active: true, isNew: true }, extra));
  assert.match(save('cust0', { locations: [] }).error, /Choose the locations/);
  assert.match(save('cust0', { locations: ['Z'] }).error, /Unknown location/);
  assert.match(save('cust0', { roles: ['Customer', 'Booking'], locations: ['A'] }).error, /cannot be combined/);
  const cust = env.login('cust_a', save('cust_a', { locations: ['A'] }).data.tempPassword);
  const custAll = env.login('cust_all', save('cust_all', { locations: ['*'] }).data.tempPassword);
  assert.equal(env.rows('Users').find((r) => r.Username === 'cust_a').Locations, 'A');
  assert.equal(env.rows('Users').find((r) => r.Username === 'cust_all').Locations, 'ALL');

  // What the customer gets
  const init = env.ok(cust, 'init');
  assert.equal(init.user.customer, true);
  assert.deepEqual(init.lists.locations.map((l) => l.code), ['A']);
  assert.deepEqual(init.lists.staff, []);
  const reg = env.ok(cust, 'register', { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(reg.rows.map((s) => s.code).sort(), [a[0], a[1]].sort(), 'only reported samples of A');
  assert.deepEqual(reg.params, []);
  for (const s of reg.rows) {
    for (const k of ['mobile', 'concernedPerson', 'bookingRemarks', 'resultRemarks', 'autoResult', 'overrideReason', 'resultSummary', 'createdBy']) assert.ok(!(k in s), k + ' hidden');
    assert.deepEqual(s.values, {});
  }
  // Filters cannot widen the scope
  assert.equal(env.ok(cust, 'register', { locationCode: 'B' }).rows.length, 0);
  assert.equal(env.ok(cust, 'register', { status: 'Booked' }).rows.length, 2, 'status filter is forced to Reported');
  // Detail: own reported sample only, without results or history
  const det = env.ok(cust, 'getSample', { code: a[1] });
  assert.equal(det.sample.finalResult, 'Fail');
  assert.deepEqual(det.results, []);
  assert.deepEqual(det.audit, []);
  assert.match(env.api(cust, 'getSample', { code: b[0] }).error, /not found/);
  assert.match(env.api(cust, 'getSample', { code: a[2] }).error, /not found/);
  // Everything else is refused
  for (const act of ['summary', 'testReport', 'listSamples', 'pendingResults', 'pendingReview', 'createBooking', 'saveResults', 'masterList', 'userList', 'settingsGet']) {
    assert.match(env.api(cust, act, { kind: 'daily', date: '2026-11-13', bookingId: 'x', typeCode: 'WT' }).error, /role does not allow/, act);
  }
  // Dashboard: pass and fail, this month and this financial year
  const dash = env.ok(cust, 'dashboard');
  assert.deepEqual(dash.month, { completed: 2, pass: 1, fail: 1 });
  assert.deepEqual(dash.year, { completed: 2, pass: 1, fail: 1 });
  assert.equal(dash.fy.label, 'FY 2026-27');
  assert.deepEqual(dash.byLocation.map((l) => l.code), ['A']);
  assert.deepEqual(dash.recentFailed.map((s) => s.code), [a[1]]);
  assert.ok(!('mobile' in dash.recentFailed[0]));
  const dashAll = env.ok(custAll, 'dashboard');
  assert.deepEqual(dashAll.year, { completed: 3, pass: 2, fail: 1 });
  assert.equal(env.ok(custAll, 'register', {}).rows.length, 3);
  // Staff dashboard is unchanged
  assert.ok('pendingResults' in env.ok(users.viewer, 'dashboard'));

  // Changing a customer's locations or deactivating takes effect at once (cache refreshed on write)
  env.ok(env.admin, 'userSave', { username: 'cust_a', fullName: 'Cust', roles: ['Customer'], locations: ['B'], active: true });
  assert.deepEqual(env.ok(cust, 'register', {}).rows.map((s) => s.code), [b[0]]);
  env.ok(env.admin, 'userSave', { username: 'cust_a', fullName: 'Cust', roles: ['Customer'], locations: ['B'], active: false });
  assert.equal(env.api(cust, 'dashboard').error, 'SESSION_EXPIRED');
});

test('archive: finished samples before the financial year move once, nothing is lost, old data still reachable', () => {
  const env = fresh();
  const users = seedBasics(env);
  env.ok(env.admin, 'settingsSave', { values: { 'Require Review': 'No' } });
  const book = (date, loc, lines, extra) => env.ok(users.booker, 'createBooking', Object.assign({ bookingDate: date, locationCode: loc, concernedPerson: 'Chef X', mobile: '', collectedBy: 'Collector One', lines }, extra || {}));
  const absent = { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } };

  // FY 2025-26 (March 2026): one booking fully reported, one with a sample still open, one rejected, one formula-looking text
  env.setNow(() => new Date('2026-03-20T10:00:00+05:30'));
  const oldDone = book('2026-03-20', 'A', [lineWater, lineWater]);
  const oldMixed = book('2026-03-20', 'B', [lineWater, lineWater]);
  const oldOdd = book('2026-03-20', 'A', [Object.assign({}, lineWater, { details: '=SUM(1,2)' }), lineWater]);
  env.ok(users.analyst, 'saveResults', { items: [
    { code: oldDone.codes[0], values: absent, finalResult: 'Pass' },
    { code: oldDone.codes[1], values: { COLI: { text: 'Present' }, ECOLI: { text: 'Absent' } }, finalResult: 'Fail' },
    { code: oldMixed.codes[0], values: absent, finalResult: 'Pass' },
    { code: oldOdd.codes[0], values: absent, finalResult: 'Pass' }
  ] });
  env.ok(users.analyst, 'rejectSample', { code: oldOdd.codes[1], reason: 'Container damaged / leaking' });
  // oldMixed.codes[1] stays Booked (unfinished)

  // FY 2026-27 (November 2026)
  env.setNow(() => NOW);
  const cur = book('2026-11-13', 'A', [lineWater, lineWater]);
  env.ok(users.analyst, 'saveResults', { items: [{ code: cur.codes[0], values: absent, finalResult: 'Pass' }] });

  const strip = (rows) => rows.map((r) => { const o = Object.assign({}, r); delete o._row; return o; });
  const byCode = (rows) => Object.fromEntries(strip(rows).map((r) => [r['Sample Code'] + '|' + (r['Parameter Code'] || ''), r]));
  const beforeSamples = byCode(env.rows('Samples'));
  const beforeResults = byCode(env.rows('Results'));
  const beforeAudit = env.rows('Audit').length;
  const sumBefore = (k, d) => { const x = env.ok(env.admin, 'summary', { kind: k, date: d }); x.failed.forEach((f) => delete f.archived); x.overdue.forEach((f) => delete f.archived); return x; };
  const marchBefore = sumBefore('monthly', '2026-03-20');
  const fyBefore = sumBefore('fy', '2026-03-20');
  const yearBefore = sumBefore('yearly', '2026-06-01');
  const dashBefore = env.ok(env.admin, 'dashboard');
  const reportBefore = env.ok(env.admin, 'testReport', { bookingId: oldMixed.bookingId });

  // Preview
  const pv = env.ok(env.admin, 'archivePreview');
  assert.equal(pv.cutoff, '2026-04-01');
  assert.equal(pv.fy, 'FY 2026-27');
  assert.equal(pv.samples, 5, '2 done + 1 mixed done + 1 odd done + 1 rejected');
  assert.equal(pv.keepOld, 1, 'the unfinished March sample stays live');
  assert.equal(pv.results, 8);
  assert.match(env.api(users.booker, 'archiveRun', { cutoff: pv.cutoff }).error, /role does not allow/);
  assert.match(env.api(env.admin, 'archiveRun', { cutoff: '2026-01-01' }).error, /archive date has changed/);

  // Run
  const run = env.ok(env.admin, 'archiveRun', { cutoff: pv.cutoff });
  assert.equal(run.samples, 5);
  const liveCodes = env.rows('Samples').map((r) => r['Sample Code']).sort();
  assert.deepEqual(liveCodes, [oldMixed.codes[1], cur.codes[0], cur.codes[1]].sort());
  assert.equal(env.rows('Samples Archive').length, 5);
  assert.equal(env.rows('Results Archive').length, 8);
  // Every sample and result is in exactly one place, unchanged
  const afterSamples = Object.assign({}, byCode(env.rows('Samples')));
  for (const [k, v] of Object.entries(byCode(env.rows('Samples Archive')))) { assert.ok(!(k in afterSamples), 'no duplicate ' + k); afterSamples[k] = v; }
  assert.deepEqual(afterSamples, beforeSamples);
  const afterResults = Object.assign({}, byCode(env.rows('Results')));
  for (const [k, v] of Object.entries(byCode(env.rows('Results Archive')))) { assert.ok(!(k in afterResults)); afterResults[k] = v; }
  assert.deepEqual(afterResults, beforeResults);
  assert.equal(env.rows('Audit').length + env.rows('Audit Archive').length, beforeAudit + 1, 'audit rows moved, not lost; plus one "Archived" entry');
  const logEntry = env.rows('Audit').filter((r) => r.Action === 'Archived');
  assert.equal(logEntry.length, 1);
  assert.match(logEntry[0].Details, /^5 finished sample\(s\) booked before 2026-04-01, 8 result row\(s\)/);
  assert.ok(env.rows('Audit Archive').every((r) => r['Sample Code'] ? !liveCodes.includes(r['Sample Code']) : true), 'live samples keep their history in the live tab');
  assert.deepEqual(env.active.formulaWrites, [], 'formula-looking text stayed text');
  assert.equal(env.rows('Samples Archive').find((r) => r['Sample Code'] === oldOdd.codes[0])['Sample Details'], '=SUM(1,2)');

  // Old data still reachable; figures unchanged
  const sumAfter = (k, d) => { const x = env.ok(env.admin, 'summary', { kind: k, date: d }); x.failed.forEach((f) => delete f.archived); x.overdue.forEach((f) => delete f.archived); return x; };
  assert.deepEqual(sumAfter('monthly', '2026-03-20'), marchBefore);
  assert.deepEqual(sumAfter('fy', '2026-03-20'), fyBefore);
  assert.deepEqual(sumAfter('yearly', '2026-06-01'), yearBefore);
  assert.equal(dashBefore.archivable, 5, 'the dashboard reminded the admin before…');
  assert.equal(dashBefore.reportsToPrint, 5, '(4 old reports never printed + 1 this year)');
  assert.equal(pv.unprinted, 4, 'the preview warned that 4 approved reports were never printed');
  assert.deepEqual(env.ok(env.admin, 'dashboard'), Object.assign({}, dashBefore, { archivable: 0, reportsToPrint: 1, wip: Object.assign({}, dashBefore.wip, { print: { WT: 1 } }) }), '…and only that changed after');
  const repAfter = env.ok(env.admin, 'testReport', { bookingId: oldMixed.bookingId });
  assert.deepEqual(repAfter.samples.map((x) => x.code), reportBefore.samples.map((x) => x.code), 'a booking split between archive and live still reports in full');
  assert.deepEqual(repAfter.samples[0].results, reportBefore.samples[0].results);
  const reg = env.ok(env.admin, 'register', { from: '2026-03-01', to: '2026-03-31' });
  assert.equal(reg.archiveSearched, true);
  assert.equal(reg.rows.length, 6);
  assert.equal(reg.rows.find((r) => r.code === oldDone.codes[1]).values.COLI.display, 'Present');
  assert.equal(env.ok(env.admin, 'register', {}).rows.length, 3, 'without dates only live samples…');
  assert.equal(env.ok(env.admin, 'register', { includeArchive: true }).rows.length, 8, '…unless archived years are asked for');
  const det = env.ok(env.admin, 'getSample', { code: oldDone.codes[1] });
  assert.equal(det.archived, true);
  assert.equal(det.results.length, 2);
  assert.ok(det.audit.some((a) => a.action === 'Results entered'));
  // Archived samples are read-only
  assert.match(env.api(env.admin, 'reopen', { code: oldDone.codes[1], reason: 'x' }).error, /archived/);
  assert.match(env.api(users.desk, 'rejectSample', { code: oldDone.codes[0], reason: 'Container damaged / leaking' }).error, /archived/);
  // The unfinished old sample still works normally
  env.ok(users.analyst, 'saveResults', { items: [{ code: oldMixed.codes[1], values: absent, finalResult: 'Pass' }] });
  // Re-running moves nothing more this year (the March sample just finished stays until next time)
  assert.equal(env.ok(env.admin, 'archiveRun', { cutoff: '2026-04-01' }).samples, 1);
  assert.equal(env.ok(env.admin, 'archiveRun', { cutoff: '2026-04-01' }).samples, 0);
  assert.equal(env.rows('Samples Archive').length, 6);
  // A sample present in both places (a run stopped between copying and clearing) is shown once
  const yearNow = sumAfter('yearly', '2026-06-01');
  const live = env.sheet('Samples'), arch = env.sheet('Samples Archive');
  const liveRow = live.data.find((r) => r[live.data[0].indexOf('Sample Code')] === cur.codes[1]);
  arch.data.push(arch.data[0].map((h) => liveRow[live.data[0].indexOf(h)]));
  const both = env.ok(env.admin, 'register', { includeArchive: true }).rows.filter((r) => r.code === cur.codes[1]);
  assert.equal(both.length, 1);
  assert.ok(!both[0].archived, 'the live copy wins');
  assert.deepEqual(sumAfter('yearly', '2026-06-01'), yearNow);
  arch.data.pop();
  // New bookings keep working and never reuse an archived code
  const nb = book('2026-11-13', 'A', [lineWater]);
  assert.ok(!env.rows('Samples Archive').some((r) => r['Sample Code'] === nb.codes[0]));
});

test('archive: an interrupted run is finished by running it again, without duplicates', () => {
  const env = fresh();
  const users = seedBasics(env);
  env.ok(env.admin, 'settingsSave', { values: { 'Require Review': 'No' } });
  env.setNow(() => new Date('2026-03-20T10:00:00+05:30'));
  const b = env.ok(users.booker, 'createBooking', { bookingDate: '2026-03-20', locationCode: 'A', concernedPerson: 'X', collectedBy: 'Collector One', lines: [lineWater, lineWater, lineWater] });
  env.ok(users.analyst, 'saveResults', { items: b.codes.map((code) => ({ code, values: { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } }, finalResult: 'Pass' })) });
  env.setNow(() => NOW);
  const total = env.rows('Samples').length, totalRes = env.rows('Results').length;
  // Stop after the result rows were moved, before the samples were
  const real = env.ctx.moveRows_;
  env.ctx.moveRows_ = function (name, rows, keys) { const n = real(name, rows, keys); if (name === 'Audit') throw new Error('stopped'); return n; };
  assert.match(env.api(env.admin, 'archiveRun', { cutoff: '2026-04-01' }).error, /stopped/);
  env.ctx.moveRows_ = real;
  assert.equal(env.rows('Samples').length, total, 'samples untouched by the interrupted run');
  assert.equal(env.rows('Results').length, 0, 'results already moved');
  assert.equal(env.ok(env.admin, 'getSample', { code: b.codes[0] }).results.length, 2, 'results still shown while half-way');
  assert.equal(env.ok(env.admin, 'register', { from: '2026-03-01', to: '2026-03-31' }).rows[0].values.COLI.display, 'Absent');
  env.ok(env.admin, 'archiveRun', { cutoff: '2026-04-01' });
  assert.equal(env.rows('Samples').length + env.rows('Samples Archive').length, total);
  assert.equal(env.rows('Results').length + env.rows('Results Archive').length, totalRes);
  assert.equal(new Set(env.rows('Samples Archive').map((r) => r['Sample Code'])).size, env.rows('Samples Archive').length);
  assert.equal(env.ok(env.admin, 'getSample', { code: b.codes[0] }).results.length, 2);
});

test('reports: booking-only lock-down, Reporting role, per-category parameters, format, certificate and sent to DLF', () => {
  const env = fresh();
  const users = seedBasics(env);
  const save = (master, record, isNew) => env.ok(env.admin, 'masterSave', { master, record, isNew });
  const specRow = (t, p) => Object.assign({}, env.rows('M_Specs').find((s) => s['Sample Type'] === t && s.Parameter === p));
  // limits, and pH switched on for water (not for ice, as in the formats)
  save('specs', Object.assign(specRow('WT', 'COLI'), { 'Limit Type': 'Allowed Values', 'Allowed Values': 'Absent' }), false);
  save('specs', Object.assign(specRow('WT', 'ECOLI'), { 'Limit Type': 'Allowed Values', 'Allowed Values': 'Absent' }), false);
  save('specs', Object.assign(specRow('WT', 'PH'), { Active: 'Yes', Mandatory: 'Yes', 'Limit Type': 'Range', Min: '6.5', Max: '8.5' }), false);
  assert.match(env.api(env.admin, 'masterSave', { master: 'specs', record: Object.assign(specRow('WT', 'TDS'), { Categories: 'Sea Water' }) }).error, /does not exist/);

  // Booking-only user: books, and nothing else — on the server, not just the screen
  const ice = { typeCode: 'WT', category: 'Ice Cube', details: 'Ice machine', sampleLocation: 'Kitchen – tap 1', quantity: '250', unit: 'ml', packaging: 'Plastic Container' };
  const ro = { typeCode: 'WT', category: 'RO Water', details: 'Kitchen RO', sampleLocation: 'Kitchen – tap 1', quantity: '1', unit: 'L', packaging: 'Plastic Container' };
  const b = env.ok(users.booker, 'createBooking', { bookingDate: '2026-11-13', locationCode: 'A', concernedPerson: 'Chef X', collectedBy: 'Collector One', lines: [ro, ice] });
  for (const a of ['dashboard', 'register', 'getSample', 'summary', 'testReport', 'printQueue']) {
    assert.match(env.api(users.booker, a, { code: b.codes[0] }).error, /Booking users only book/, a);
  }
  env.ok(users.booker, 'init');

  // Results entry: pH column applies to RO water, not to ice
  const pend = env.ok(users.analyst, 'pendingResults', { typeCode: 'WT' });
  assert.ok(pend.specs.some((sp) => sp.paramCode === 'PH'));
  assert.deepEqual(pend.rows.find((r) => r.code === b.codes[1]).notApplicable, ['PH']);
  assert.deepEqual(pend.rows.find((r) => r.code === b.codes[0]).notApplicable, []);
  const absent = { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } };
  const r1 = env.ok(users.analyst, 'saveResults', { items: [
    { code: b.codes[0], values: absent, remarks: 'Sample complies' },          // RO: pH is mandatory → refused
    { code: b.codes[1], values: Object.assign({ PH: { v: '7.1' } }, absent) } // ice: a pH value is ignored
  ] });
  assert.equal(r1.failed.length, 1);
  assert.equal(r1.failed[0].code, b.codes[0]);
  assert.deepEqual(env.rows('Results').filter((x) => x['Sample Code'] === b.codes[1]).map((x) => x['Parameter Code']), ['COLI', 'ECOLI']);
  assert.match(r1.failed[0].errors.join(' '), /pH/);
  env.ok(users.analyst, 'saveResults', { items: [{ code: b.codes[0], values: Object.assign({ PH: { v: '7.4' } }, absent), remarks: 'Sample complies' }] });

  // Not reviewed yet → no report, nothing to print
  assert.match(env.api(users.printer, 'reportData', { codes: [b.codes[0]] }).error, /not been reviewed/);
  assert.equal(env.ok(users.printer, 'printQueue', {}).total, 0);
  env.ok(users.reviewer, 'approve', { items: [{ code: b.codes[0] }, { code: b.codes[1] }] });

  // Reporting user: queue, dashboard count, report in the water format
  const q = env.ok(users.printer, 'printQueue', { show: 'toPrint' });
  assert.deepEqual(q.rows.map((r) => r.code).sort(), b.codes.slice().sort());
  assert.equal(env.ok(users.printer, 'dashboard').reportsToPrint, 2);
  assert.equal(env.ok(users.viewer, 'dashboard').reportsToPrint, null, 'viewers do not get print counts');
  const rep = env.ok(users.printer, 'reportData', { codes: b.codes }).reports;
  assert.equal(rep[0].layout, 'desirable-permissible');
  assert.equal(rep[0].legacy, false);
  assert.equal(rep[0].standard, 'IS 10500:2012');
  assert.equal(rep[0].sampleType, 'RO Water');
  assert.equal(rep[0].issuedTo.name, 'Test Club One');
  assert.equal(rep[0].attn, 'Chef X');
  assert.equal(rep[0].quantity, '1 L');
  assert.equal(rep[0].remarks, 'Sample complies');
  assert.deepEqual(rep[0].rows.map((r) => [r.name, r.unit, r.result, r.limit, r.permissible, r.method]), [
    ['Coliform Count', '/100ml', 'Absent', 'Absent', 'No relaxation', 'IS 15185:2016'],
    ['E. coli', '/100ml', 'Absent', 'Absent', 'No relaxation', 'IS 15185:2016'],
    ['pH Value (@ 25°C)', '-', '7.4', '6.5 - 8.5', 'No relaxation', 'IS 3025 (Part 11):2022']
  ]);
  assert.deepEqual(rep[1].rows.map((r) => r.name), ['Coliform Count', 'E. coli'], 'ice: no pH row');
  // the same report comes with the sample details on screen
  assert.deepEqual(env.ok(users.viewer, 'getSample', { code: b.codes[0] }).report.rows, rep[0].rows);
  // A later change of masters shows on the report (e.g. a corrected test method)
  save('specs', Object.assign(specRow('WT', 'COLI'), { 'Test Method': 'IS 15185:2016 (Rev)' }), false);
  assert.equal(env.ok(users.printer, 'reportData', { codes: [b.codes[0]] }).reports[0].rows[0].method, 'IS 15185:2016 (Rev)');

  // Only Reporting (and Admin) record printing
  assert.match(env.api(users.analyst, 'recordPrint', { items: [{ code: b.codes[0], certificateNo: 'C-1' }] }).error, /role does not allow/);
  assert.match(env.api(users.printer, 'recordPrint', { items: [{ code: b.codes[0], certificateNo: ' ' }] }).error, /certificate number/);
  assert.match(env.api(users.printer, 'recordPrint', { items: [{ code: b.codes[0], certificateNo: 'C-1' }, { code: b.codes[1], certificateNo: 'c-1' }] }).error, /two reports/);
  assert.match(env.api(users.printer, 'markSent', { codes: [b.codes[0]] }).error, /print the report/);
  env.ok(users.printer, 'recordPrint', { items: [{ code: b.codes[0], certificateNo: 'C-1001', remarks: 'Complies with IS 10500' }, { code: b.codes[1], certificateNo: 'C-1002' }] });
  let s0 = env.ok(users.viewer, 'getSample', { code: b.codes[0] });
  assert.equal(s0.report.certificateNo, 'C-1001');
  assert.equal(s0.report.remarks, 'Complies with IS 10500');
  assert.equal(s0.report.printedBy, 'printer');
  assert.ok(s0.audit.some((a) => a.action === 'Report printed' && /C-1001/.test(a.details)));
  assert.equal(env.ok(users.printer, 'printQueue', { show: 'toPrint' }).total, 0);
  assert.equal(env.ok(users.printer, 'printQueue', { show: 'notSent' }).total, 2);
  // the same number can't go on another report; a reprint needs saying so
  assert.match(env.api(users.printer, 'recordPrint', { items: [{ code: b.codes[1], certificateNo: 'C-1001' }], reprint: true }).error, /already recorded for sample/);
  assert.match(env.api(users.printer, 'recordPrint', { items: [{ code: b.codes[1], certificateNo: 'C-1003' }] }).error, /Use Reprint/);
  env.ok(users.printer, 'recordPrint', { items: [{ code: b.codes[1], certificateNo: 'C-1003' }], reprint: true });
  assert.ok(env.ok(env.admin, 'getSample', { code: b.codes[1] }).audit.some((a) => a.action === 'Report reprinted' && /C-1003 \(was C-1002\)/.test(a.details)));

  // Sent to DLF
  assert.match(env.api(users.printer, 'markSent', { codes: [b.codes[0]], date: '2026-11-20' }).error, /not in the future/);
  assert.match(env.api(users.printer, 'markSent', { codes: [b.codes[0]], date: '2026-11-01' }).error, /before the report was approved/);
  env.ok(users.printer, 'markSent', { codes: [b.codes[0]], date: '2026-11-13' });
  assert.deepEqual(env.ok(users.printer, 'printQueue', { show: 'sent' }).rows.map((r) => [r.code, r.sentOn]), [[b.codes[0], '2026-11-13']]);
  assert.equal(env.ok(users.printer, 'dashboard').reportsNotSent, 1);
  env.ok(users.printer, 'markSent', { codes: [b.codes[0]], sent: false });
  assert.equal(env.ok(users.printer, 'printQueue', { show: 'sent' }).total, 0);
  env.ok(users.printer, 'markSent', { codes: [b.codes[0]] });
  assert.equal(env.ok(users.printer, 'printQueue', { show: 'all', q: 'c-1001' }).rows[0].sentOn, '2026-11-13');

  // Reopening clears the printed report (kept in the history), so the corrected report is printed again
  env.ok(env.admin, 'reopen', { code: b.codes[0], reason: 'Typo in pH' });
  s0 = env.ok(env.admin, 'getSample', { code: b.codes[0] });
  assert.equal(s0.sample.certificateNo, '');
  assert.equal(s0.sample.sentToDlf, '');
  assert.ok(s0.audit.some((a) => a.action === 'Reopened' && /certificate C-1001, sent to DLF on 2026-11-13/.test(a.details)));
  assert.equal(s0.report, null);

  // Customers never get reports
  const c = env.ok(env.admin, 'userSave', { username: 'club_a', fullName: 'Club A', roles: ['Customer'], locations: ['A'], active: true, isNew: true });
  const ct = env.login('club_a', c.tempPassword);
  assert.match(env.api(ct, 'reportData', { codes: [b.codes[1]] }).error, /role does not allow/);
  assert.equal(env.ok(ct, 'getSample', { code: b.codes[1] }).report, undefined);
  assert.deepEqual(env.active.formulaWrites, []);
});

test('sample location, sign-in with email, pending filters, reviewers list approved reports', () => {
  const env = fresh();
  const users = seedBasics(env);
  // Sample location: required, stored per sample, editable, searchable, on the report
  const noLoc = Object.assign({}, lineWater); delete noLoc.sampleLocation;
  const err = env.api(users.booker, 'createBooking', { bookingDate: '2026-11-13', locationCode: 'A', concernedPerson: 'Chef X', collectedBy: 'Collector One', lines: [lineWater, noLoc] }).error;
  assert.match(err, /Sample 2: sample location is required/);
  const b = env.ok(users.booker, 'createBooking', { bookingDate: '2026-11-13', locationCode: 'A', concernedPerson: 'Chef X', collectedBy: 'Collector One',
    lines: [Object.assign({}, lineWater, { sampleLocation: 'Aralias kitchen – tap 2' }), Object.assign({}, lineWater, { sampleLocation: 'Aralias kitchen – tap 3' })] });
  assert.equal(env.rows('Samples').find((r) => r['Sample Code'] === b.codes[0])['Sample Location'], 'Aralias kitchen – tap 2');
  assert.deepEqual(env.ok(users.viewer, 'register', { q: 'tap 3' }).rows.map((r) => r.code), [b.codes[1]]);
  assert.match(env.api(users.desk, 'updateSample', Object.assign({ code: b.codes[1], concernedPerson: 'Chef X', collectedBy: 'Collector One' }, lineWater, { sampleLocation: '' })).error, /sample location is required/);
  env.ok(users.desk, 'updateSample', Object.assign({ code: b.codes[1], concernedPerson: 'Chef X', collectedBy: 'Collector One' }, lineWater, { sampleLocation: 'Aralias kitchen – tap 4' }));
  assert.ok(env.ok(users.viewer, 'getSample', { code: b.codes[1] }).audit.some((a) => /sampleLocation: "Aralias kitchen – tap 3" → "Aralias kitchen – tap 4"/.test(a.details)));

  // Pending filter on Samples: only samples not yet reported
  env.ok(env.admin, 'settingsSave', { values: { 'Require Review': 'Yes' } });
  env.ok(users.analyst, 'saveResults', { items: [{ code: b.codes[0], values: { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } } }] });
  assert.deepEqual(env.ok(users.viewer, 'register', { open: true }).rows.map((r) => r.code).sort(), b.codes.slice().sort());
  env.ok(users.reviewer, 'approve', { items: [{ code: b.codes[0], finalResult: 'Pass' }] });
  assert.deepEqual(env.ok(users.viewer, 'register', { open: true }).rows.map((r) => r.code), [b.codes[1]]);

  // Report shows the sample location
  const rep = env.ok(users.printer, 'reportData', { codes: [b.codes[0]] }).reports[0];
  assert.equal(rep.sampleLocation, 'Aralias kitchen – tap 2');
  // Reviewers can search approved reports and open them; they can't print or record certificates
  const list = env.ok(users.reviewer, 'printQueue', { show: 'all', q: 'tap 2' });
  assert.deepEqual(list.rows.map((r) => [r.code, r.sampleLocation]), [[b.codes[0], 'Aralias kitchen – tap 2']]);
  assert.equal(env.ok(users.reviewer, 'getSample', { code: b.codes[0] }).report.sampleLocation, 'Aralias kitchen – tap 2');
  assert.match(env.api(users.reviewer, 'recordPrint', { items: [{ code: b.codes[0], certificateNo: 'X1' }] }).error, /role does not allow/);
  assert.match(env.api(users.analyst, 'printQueue', {}).error, /role does not allow/);

  // Sign in with an email address (any domain); emails are unique
  const r = env.ok(env.admin, 'userSave', { username: 'collector7', fullName: 'Collector Seven', email: 'Collector7@Example.com', roles: ['Booking'], active: true, isNew: true });
  const t0 = env.ok(null, 'login', { username: 'collector7@example.com', password: r.tempPassword }).token;
  env.ok(t0, 'changePassword', { current: r.tempPassword, next: 'Collect123' });
  const t1 = env.ok(null, 'login', { username: ' COLLECTOR7@example.com ', password: 'Collect123' }).token;
  assert.equal(env.ok(t1, 'init').user.username, 'collector7');
  env.ok(null, 'login', { username: 'collector7', password: 'Collect123' });
  assert.match(env.api(t1, 'register', {}).error, /Booking users only book/);
  assert.match(env.api(env.admin, 'userSave', { username: 'other8', fullName: 'Other', email: 'collector7@example.com', roles: ['Viewer'], active: true, isNew: true }).error, /already saved for user collector7/);
  assert.match(env.api(null, 'login', { username: 'nobody@example.com', password: 'Collect123' }).error, /Invalid username\/email or password/);
  // wrong passwords by email and by username count together
  for (let i = 0; i < 3; i++) env.api(null, 'login', { username: 'collector7@example.com', password: 'wrong-pass1' });
  for (let i = 0; i < 2; i++) env.api(null, 'login', { username: 'collector7', password: 'wrong-pass1' });
  assert.match(env.api(null, 'login', { username: 'collector7', password: 'Collect123' }).error, /Too many failed attempts/);
});

test('drill-downs, dashboard periods, MIS (staff and customer), customer values once printed', () => {
  const env = fresh();
  const users = seedBasics(env);
  env.ok(env.admin, 'settingsSave', { values: { 'Require Review': 'No', 'Max Backdate Days': '30' } });
  const book = (date, loc, lines) => env.ok(users.booker, 'createBooking', { bookingDate: date, locationCode: loc, concernedPerson: 'Chef X', collectedBy: 'Collector One', lines });
  const w = (where) => Object.assign({}, lineWater, { sampleLocation: where });
  const pass = { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } }, fail = { COLI: { text: 'Present' }, ECOLI: { text: 'Absent' } };
  const spec = (t, p) => Object.assign({}, env.rows('M_Specs').find((s) => s['Sample Type'] === t && s.Parameter === p));
  env.ok(env.admin, 'masterSave', { master: 'specs', record: Object.assign(spec('WT', 'COLI'), { 'Limit Type': 'Allowed Values', 'Allowed Values': 'Absent' }) });
  env.ok(env.admin, 'masterSave', { master: 'specs', record: Object.assign(spec('WT', 'ECOLI'), { 'Limit Type': 'Allowed Values', 'Allowed Values': 'Absent' }) });
  const a = book('2026-11-02', 'A', [w('Kitchen tap 2'), w('Kitchen tap 2'), w('Bar ice')]);
  const b = book('2026-11-12', 'B', [w('Pantry')]);
  const open = book('2026-11-13', 'A', [w('Lobby')]);
  env.ok(users.analyst, 'saveResults', { items: [
    { code: a.codes[0], values: fail }, { code: a.codes[1], values: fail }, { code: a.codes[2], values: pass }, { code: b.codes[0], values: pass }
  ] });

  // register drill filters
  const reg = (f) => env.ok(env.admin, 'register', f).rows.map((r) => r.code).sort();
  assert.deepEqual(reg({ result: 'Fail', failedParam: 'COLI' }), [a.codes[0], a.codes[1]].sort());
  assert.deepEqual(reg({ failedParam: 'ECOLI' }), []);
  assert.deepEqual(reg({ sampleLocation: ' kitchen TAP 2 ' }), [a.codes[0], a.codes[1]].sort());
  assert.deepEqual(reg({ reportFrom: '2026-11-13', reportTo: '2026-11-13' }).length, 4);
  assert.deepEqual(reg({ tatMin: 11 }), [a.codes[0], a.codes[1], a.codes[2]].sort(), 'booked 2 Nov, reported 13 Nov = 11 days');
  assert.deepEqual(reg({ tatMax: 1 }), [b.codes[0]]);
  assert.deepEqual(reg({ late: true }), [a.codes[0], a.codes[1], a.codes[2]].sort(), 'due 7 Nov, reported 13 Nov');
  assert.deepEqual(reg({ dueFrom: '2026-11-18', dueTo: '2026-11-18' }), [open.codes[0]], 'due-date filter lists only open samples');
  assert.deepEqual(reg({ company: 'Test Company Ltd', locationCode: 'B' }), [b.codes[0]]);

  // dashboard periods
  const dm = env.ok(env.admin, 'dashboard', { period: 'month' });
  assert.equal(dm.period.from, '2026-11-01');
  assert.equal(dm.period.to, '2026-11-13', 'not beyond today');
  assert.deepEqual([dm.periodBooked, dm.periodTested, dm.periodPass, dm.periodFail, dm.periodRate], [5, 4, 2, 2, 50]);
  assert.equal(dm.seriesUnit, 'day');
  assert.deepEqual(dm.series.find((x) => x.key === '2026-11-02'), { key: '2026-11-02', label: '02 Nov', from: '2026-11-02', to: '2026-11-02', booked: 3, pass: 1, fail: 2 });
  assert.deepEqual(dm.wip.results, { WT: 1 });
  assert.equal(env.ok(env.admin, 'dashboard', { period: 'fy' }).seriesUnit, 'month');
  const dt = env.ok(env.admin, 'dashboard', {});
  assert.equal(dt.period.kind, 'today');
  assert.equal(dt.series.length, 14, 'today: the last 14 days');

  // MIS: staff (all or filtered) and customers (own locations only)
  const mis = env.ok(env.admin, 'mis', { kind: 'month' });
  assert.deepEqual([mis.totals.tested, mis.totals.pass, mis.totals.fail], [4, 2, 2]);
  assert.deepEqual(mis.byParam, [{ code: 'COLI', name: 'Coliform Count', count: 2 }]);
  assert.deepEqual(mis.repeats.map((r) => [r.locationCode, r.sampleLocation, r.fails]), [['A', 'Kitchen tap 2', 2]]);
  assert.deepEqual(mis.recentFailed.map((r) => [r.code, r.failed]).sort(), [[a.codes[0], ['Coliform Count']], [a.codes[1], ['Coliform Count']]].sort());
  assert.ok(mis.companies.includes('Test Company Ltd'));
  assert.equal(env.ok(env.admin, 'mis', { kind: 'month', locationCode: 'B' }).totals.tested, 1);
  assert.equal(env.ok(users.viewer, 'mis', { kind: 'fy' }).range.label, 'FY 2026-27');
  assert.match(env.api(env.admin, 'mis', { kind: 'custom', from: '2026-11-10', to: '2026-11-01' }).error, /before/);
  const c = env.ok(env.admin, 'userSave', { username: 'club_a', fullName: 'Club A', roles: ['Customer'], locations: ['A'], active: true, isNew: true });
  const ct = env.login('club_a', c.tempPassword);
  const cm = env.ok(ct, 'mis', { kind: 'month', locationCode: 'B', company: 'x' });
  assert.equal(cm.totals.tested, 3, 'own location only, whatever is asked');
  assert.equal(cm.companies, undefined);
  assert.deepEqual(cm.byLocation.map((l) => l.code), ['A']);
  assert.match(env.api(users.booker, 'mis', {}).error, /Booking users only book/);

  // customers: values only after the report is printed
  let cs = env.ok(ct, 'getSample', { code: a.codes[0] });
  assert.deepEqual([cs.results.length, cs.valuesShown, cs.sample.printed], [0, false, false]);
  assert.deepEqual(env.ok(ct, 'register', { failedParam: 'COLI' }).rows.map((r) => Object.keys(r.values).length), [0, 0]);
  env.ok(env.admin, 'recordPrint', { items: [{ code: a.codes[0], certificateNo: 'C-77' }] });
  cs = env.ok(ct, 'getSample', { code: a.codes[0] });
  assert.equal(cs.valuesShown, true);
  assert.deepEqual(cs.results.map((r) => [r.paramName, r.display, r.result]), [['Coliform Count', 'Present', 'Fail'], ['E. coli', 'Absent', 'Pass']]);
  assert.equal(cs.sample.certificateNo, undefined, 'certificate number itself is not shown');
  const cr = env.ok(ct, 'register', { failedParam: 'COLI' });
  assert.equal(cr.rows.find((r) => r.code === a.codes[0]).values.COLI.display, 'Present');
  assert.deepEqual(cr.rows.find((r) => r.code === a.codes[1]).values, {}, 'unprinted report: no values');
  assert.ok(cr.params.some((p) => p.code === 'COLI'));
  assert.deepEqual(env.ok(ct, 'register', { locationCode: 'B' }).rows, []);
});
