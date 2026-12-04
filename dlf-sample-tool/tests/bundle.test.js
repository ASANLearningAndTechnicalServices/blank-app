/**
 * The two-file paste version (dist/) must be current and must behave like src/.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { build, DIST } = require('../dev/bundle');
const { loadApp, renderHtml } = require('./gas-mock');

test('dist/ is up to date with src/ (run `npm run bundle` if this fails)', () => {
  const fresh = build();
  for (const f of Object.keys(fresh)) {
    assert.equal(fs.readFileSync(path.join(DIST, f), 'utf8'), fresh[f], 'dist/' + f + ' is stale');
  }
});

test('bundle: web page is identical to the multi-file version', () => {
  const env = loadApp({ bundle: true });
  const page = env.ctx.doGet();
  assert.equal(page.getContent(), renderHtml('Index'));
  assert.equal(page.title, 'DLF Sample Tool');
  assert.doesNotMatch(page.getContent(), /<\?/);
  const src = loadApp();
  assert.equal(src.ctx.doGet().getContent(), page.getContent());
});

test('bundle: setup → sign-in → booking → results → summary works', () => {
  const NOW = new Date('2026-11-13T10:00:00+05:30');
  const env = loadApp({ bundle: true, now: () => NOW });
  const out = env.ctx.setup();
  const temp = /temporary password: (\S+)/.exec(out)[1];
  let t = env.ok(null, 'login', { username: 'admin', password: temp }).token;
  env.ok(t, 'changePassword', { current: temp, next: 'AdminPass123' });
  env.ok(t, 'masterSave', { master: 'locations', record: { Code: 'A', 'Location Name': 'Club', Active: 'Yes' }, isNew: true });
  env.ok(t, 'masterSave', { master: 'staff', record: { Name: 'Collector One', Active: 'Yes' }, isNew: true });
  const init = env.ok(t, 'init');
  assert.deepEqual(init.lists.sampleTypes.map((x) => x.code), ['FD', 'WT', 'SW', 'AS']);
  const { codes } = env.ok(t, 'createBooking', { bookingDate: '2026-11-13', locationCode: 'A', concernedPerson: 'X', collectedBy: 'Collector One',
    lines: [{ typeCode: 'WT', category: 'Drinking Water', details: 'RO', sampleLocation: 'Kitchen – tap 1', quantity: '250', unit: 'ml', packaging: 'Plastic Container' }] });
  assert.equal(codes[0], 'DLF/A/261113/WT/00001');
  env.ok(t, 'saveResults', { items: [{ code: codes[0], values: { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } } }] });
  env.ok(t, 'approve', { items: [{ code: codes[0], finalResult: 'Pass', overrideReason: '' }] });
  const sum = env.ok(t, 'summary', { kind: 'yearly', date: '2026-11-13' });
  assert.equal(sum.totals.pass, 1);
  assert.equal(sum.monthly.length, 12);
});
