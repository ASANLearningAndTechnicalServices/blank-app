/**
 * Upgrade safety: the version people already pasted (tests/fixtures/v1-Code.gs, from commit 4dd9e77)
 * creates users and data; the current code then runs on the very same spreadsheet, script properties
 * and cache — exactly what happens when the two files are re-pasted and a new version deployed.
 * Nothing already stored may change, and everyone must still be able to log in.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadApp } = require('./gas-mock');

const NOW = new Date('2026-11-13T10:00:00+05:30');
const V1 = path.join(__dirname, 'fixtures', 'v1-Code.gs');

function snapshot(env) {
  const out = {};
  for (const sh of env.active.getSheets()) out[sh.name] = JSON.parse(JSON.stringify(sh.data, (k, v) => (v instanceof Date ? 'D' + v.getTime() : v)));
  return out;
}

test('upgrade from the first pasted version keeps every user and every row', () => {
  // The first version wrote 38 columns without widening the tab; if your sheet was set up with it, Sheets grew the grid.
  const old = loadApp({ now: () => NOW, files: [V1], grid: { cols: 60 } });
  const m = /username: admin\s+temporary password: (\S+)/.exec(old.ctx.setup());
  let t = old.ok(null, 'login', { username: 'admin', password: m[1] }).token;
  old.ok(t, 'changePassword', { current: m[1], next: 'AdminPass123' });
  const admin = old.ok(null, 'login', { username: 'admin', password: 'AdminPass123' }).token;
  const save = (master, record) => old.ok(admin, 'masterSave', { master, record, isNew: true });
  save('locations', { Code: 'A', 'Location Name': 'Test Club One', Company: 'Test Company Ltd', Active: 'Yes' });
  save('locations', { Code: 'B', 'Location Name': 'Test Club Two', Company: 'Test Company Ltd', Active: 'Yes' });
  save('staff', { Name: 'Collector One', Role: 'Collector', Active: 'Yes' });
  const pw = {};
  const tok = {};
  for (const [u, roles] of [['booker', ['Booking']], ['analyst', ['Analyst']], ['reviewer', ['Reviewer']], ['viewer', ['Viewer']], ['labhead', ['Analyst', 'Reviewer']]]) {
    const r = old.ok(admin, 'userSave', { username: u, fullName: u.toUpperCase(), roles, active: true, isNew: true });
    const lt = old.ok(null, 'login', { username: u, password: r.tempPassword }).token;
    old.ok(lt, 'changePassword', { current: r.tempPassword, next: 'Secret9' + u });
    pw[u] = 'Secret9' + u;
    tok[u] = old.ok(null, 'login', { username: u, password: pw[u] }).token;
  }
  const water = { typeCode: 'WT', category: 'Drinking Water', details: 'Kitchen RO', quantity: '250', unit: 'ml', packaging: 'Plastic Container' };
  const food = { typeCode: 'FD', details: '=Dal (tadka)', quantity: '150', unit: 'g', packaging: 'Sampling Nasco Bag', batchNo: 'B12', mfgDate: '2026-11-12', expDate: '2026-11-14' };
  const b1 = old.ok(tok.booker, 'createBooking', { bookingDate: '2026-11-12', locationCode: 'A', concernedPerson: 'Chef X', collectedBy: 'Collector One', lines: [water, water, food] });
  const b2 = old.ok(tok.booker, 'createBooking', { bookingDate: '2026-11-13', locationCode: 'B', concernedPerson: 'Chef Y', collectedBy: 'Collector One', lines: [water] });
  old.ok(tok.analyst, 'saveResults', { items: [
    { code: b1.codes[0], values: { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } }, finalResult: 'Pass' },
    { code: b1.codes[1], values: { COLI: { text: 'Present' }, ECOLI: { text: 'Absent' } }, finalResult: 'Fail', remarks: 'Re-sample' }
  ] });
  const ap = old.ok(tok.reviewer, 'approve', { items: [{ code: b1.codes[0], finalResult: 'Pass' }] }); assert.equal(ap.approved.length, 1);
  old.ok(tok.booker, 'rejectSample', { code: b2.codes[0], reason: 'Container damaged / leaking' });

  const oldDetail = old.ok(admin, 'getSample', { code: b1.codes[1] });
  const oldSummary = old.ok(admin, 'summary', { kind: 'monthly', date: '2026-11-13' });
  const oldReport = old.ok(admin, 'testReport', { bookingId: b1.bookingId });
  const before = snapshot(old);

  // ---- the upgrade: same spreadsheet, properties and cache; new code
  const env = loadApp({ reuse: old, files: undefined });
  env.active.grid = null; // from here on, new tabs are the normal 1,000 × 26 and nothing grows by itself
  env.active.getSheets().forEach((sh) => { sh.cols = sh.getMaxColumns(); sh.rows = sh.getMaxRows(); });
  // Reading changes nothing in the sheet
  for (const u of Object.keys(pw)) env.ok(null, 'login', { username: u, password: pw[u] });
  const admin2 = env.ok(null, 'login', { username: 'admin', password: 'AdminPass123' }).token;
  env.ok(admin2, 'dashboard');
  env.ok(admin2, 'register', { from: '2026-11-01', to: '2026-11-30' });
  const newDetail = env.ok(admin2, 'getSample', { code: b1.codes[1] });
  const newSummary = env.ok(admin2, 'summary', { kind: 'monthly', date: '2026-11-13' });
  const newReport = env.ok(admin2, 'testReport', { bookingId: b1.bookingId });
  // Existing cells are untouched; the only change allowed is new (empty) columns added at the right-hand end.
  const sameExceptNewColumns = (now, was) => {
    for (const tab of Object.keys(was)) {
      if (tab === 'Audit') continue;
      const w = was[tab], n = now[tab];
      assert.ok(n, tab + ' still there');
      const width = w[0] ? w[0].length : 0;
      assert.equal(n.length, w.length, tab + ': same number of rows');
      n.forEach((row, i) => {
        assert.deepEqual(row.slice(0, width).map((v) => (v === undefined ? '' : v)), (w[i] || []).slice(0, width).map((v) => (v === undefined ? '' : v)), tab + ' row ' + (i + 1));
        if (i > 0) row.slice(width).forEach((v) => assert.ok(v === '' || v === undefined, tab + ' row ' + (i + 1) + ': new columns start empty'));
      });
      newColumns[tab] = (n[0] || []).slice(width);
    }
  };
  const newColumns = {};
  sameExceptNewColumns(snapshot(env), before);
  assert.deepEqual(newColumns.Users, ['Locations'], 'Users gains only the Locations column (on the first sign-in write)');
  assert.deepEqual(snapshot(env).Audit.slice(0, before.Audit.length), before.Audit, 'history only appended to');

  // Same answers as before (new fields may be added, nothing removed or changed)
  const sub = (a, b) => { for (const k of Object.keys(a)) assert.deepEqual(b[k], a[k], k); };
  sub(oldDetail.sample, newDetail.sample);
  assert.deepEqual(newDetail.results, oldDetail.results);
  for (const k of ['total', 'byStatus', 'byResult', 'byLocation', 'byType', 'period']) if (k in oldSummary) assert.deepEqual(newSummary[k], oldSummary[k], k);
  assert.deepEqual(newReport.samples.map((s) => s.code), oldReport.samples.map((s) => s.code));
  assert.deepEqual(newReport.samples.map((s) => s.results), oldReport.samples.map((s) => s.results));

  // Old sessions: either still valid or a clean "log in again" — never someone else's identity
  for (const u of Object.keys(tok)) {
    const r = env.api(tok[u], 'init', {});
    if (process.env.SHOW) console.log('old session', u, r.ok ? 'still valid' : r.error);
    if (r.ok) assert.equal(r.data.user.username, u);
    else assert.match(r.error, /log in|session/i);
  }

  // Work carries on: existing samples can be finished, users edited, a customer added
  env.ok(env.ok(null, 'login', { username: 'analyst', password: pw.analyst }).token, 'saveResults', { items: [{ code: b1.codes[2], values: {}, finalResult: 'Pass' }] });
  const usersBefore = env.rows('Users').map((r) => ({ u: r.Username, h: r['Password Hash'], s: r.Salt, roles: r.Roles }));
  const c = env.ok(admin2, 'userSave', { username: 'club_a', fullName: 'Club A', roles: ['Customer'], locations: ['A'], active: true, isNew: true });
  const usersAfter = env.rows('Users');
  assert.ok('Locations' in usersAfter[0], 'Locations column added');
  assert.deepEqual(usersAfter.filter((r) => r.Username !== 'club_a').map((r) => ({ u: r.Username, h: r['Password Hash'], s: r.Salt, roles: r.Roles })), usersBefore, 'existing users untouched');
  assert.ok(usersAfter.filter((r) => r.Username !== 'club_a').every((r) => r.Locations === ''));
  for (const u of Object.keys(pw)) env.ok(null, 'login', { username: u, password: pw[u] });
  const ct = env.ok(null, 'login', { username: 'club_a', password: c.tempPassword }).token;
  env.ok(ct, 'changePassword', { current: c.tempPassword, next: 'ClubPass123' });
  const reg = env.ok(env.ok(null, 'login', { username: 'club_a', password: 'ClubPass123' }).token, 'register', {});
  assert.deepEqual(reg.rows.map((r) => r.code), [b1.codes[0]], 'customer sees only the reported sample of its location');
  // New settings and features work without running Setup again
  const st = env.ok(admin2, 'settingsGet').rows.find((r) => r.key === 'Financial Year Start Month');
  assert.equal(st && st.value, '4', 'new setting shows its default');
  assert.equal(env.ok(admin2, 'summary', { kind: 'fy', date: '2026-11-13' }).range.label, 'FY 2026-27');
  assert.equal(env.ok(admin2, 'archivePreview').samples, 0);
  const all = Object.fromEntries(env.ok(admin2, 'settingsGet').rows.map((r) => [r.key, r.value]));
  env.ok(admin2, 'settingsSave', { values: Object.assign({}, all, { 'Financial Year Start Month': '1' }) });
  assert.equal(env.ok(admin2, 'summary', { kind: 'fy', date: '2026-11-13' }).range.from, '2026-01-01');
  assert.equal(env.ok(admin2, 'init').settings.fyStartMonth, 1);
  // Re-running setup after the upgrade is also harmless
  const rowsBefore = snapshot(env);
  env.ctx.setup();
  const rowsAfter = snapshot(env);
  // Data tabs: identical, apart from new (empty) columns at the end
  for (const k of ['Samples', 'Results', 'Users', 'M_Locations', 'M_Staff', 'Counters']) {
    const w = rowsBefore[k], n = rowsAfter[k], width = w[0].length;
    assert.equal(n.length, w.length, k + ' rows');
    n.forEach((row, i) => {
      assert.deepEqual(row.slice(0, width).map((v) => (v === undefined ? '' : v)), w[i].slice(0, width).map((v) => (v === undefined ? '' : v)), k + ' row ' + (i + 1));
      if (i > 0) row.slice(width).forEach((v) => assert.ok(v === '' || v === undefined, k + ': new columns start empty'));
    });
  }
  // Report details from the formats: only empty cells filled and rows added; nothing filled in is changed
  for (const k of ['M_SampleTypes', 'M_Specs', 'M_Parameters']) {
    const w = rowsBefore[k], n = rowsAfter[k];
    assert.ok(n.length >= w.length, k);
    w.forEach((row, i) => row.forEach((v, c) => { if (v !== '' && v !== undefined) assert.equal(n[i][c], v, k + ' row ' + (i + 1) + ' col ' + (c + 1) + ' unchanged'); }));
  }
  assert.equal(env.rows('Samples').find((r) => r['Sample Code'] === b1.codes[0])['Certificate No'], '', 'certificate starts blank');
});
