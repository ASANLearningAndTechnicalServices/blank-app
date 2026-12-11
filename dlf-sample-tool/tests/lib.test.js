const test = require('node:test');
const assert = require('node:assert/strict');
const Lib = require('../src/Lib.gs');

test('dates and periods', () => {
  assert.equal(Lib.addDays('2026-11-28', 5), '2026-12-03');
  assert.equal(Lib.diffDays('2026-02-26', '2026-03-02'), 4);
  assert.equal(Lib.isIsoDate('2026-02-30'), false);
  assert.equal(Lib.isIsoDate('2028-02-29'), true);
  assert.deepEqual(Lib.periodRange('daily', '2026-11-13'), { kind: 'daily', from: '2026-11-13', to: '2026-11-13', label: '13 Nov 2026' });
  // 13 Nov 2026 is a Friday → week Mon 9 – Sun 15
  const w = Lib.periodRange('weekly', '2026-11-13');
  assert.equal(w.from, '2026-11-09');
  assert.equal(w.to, '2026-11-15');
  assert.equal(Lib.periodRange('weekly', '2026-11-15').from, '2026-11-09'); // Sunday stays in same week
  assert.equal(Lib.periodRange('weekly', '2026-11-16').from, '2026-11-16'); // Monday starts a week
  const m = Lib.periodRange('monthly', '2026-12-31');
  assert.equal(m.from, '2026-12-01');
  assert.equal(m.to, '2026-12-31');
  assert.equal(m.label, 'December 2026');
  assert.equal(Lib.periodRange('monthly', '2028-02-10').to, '2028-02-29');
  assert.throws(() => Lib.customRange('2026-11-10', '2026-11-01'), /before/);
  assert.throws(() => Lib.periodRange('daily', '13/11/2026'), /Invalid date/);
});

test('sample code template', () => {
  const ctx = { loc: 'D', type: 'WT', date: '2026-01-05', seq: 7, digits: 5 };
  assert.equal(Lib.buildSampleCode('DLF/{LOC}/{YYMMDD}/{TYPE}/{SEQ}', ctx), 'DLF/D/260105/WT/00007');
  assert.equal(Lib.buildSampleCode('{YYYY}-{MM}-{DD}-{SEQ}', ctx), '2026-01-05-00007');
  assert.equal(Lib.validateCodeTemplate('DLF/{LOC}/{YYMMDD}/{TYPE}/{SEQ}', 'Never'), '');
  assert.match(Lib.validateCodeTemplate('DLF/{LOC}/{TYPE}', 'Never'), /must contain \{SEQ\}/);
  assert.match(Lib.validateCodeTemplate('DLF/{LOC}/{FOO}/{SEQ}', 'Never'), /Unknown token/);
  assert.match(Lib.validateCodeTemplate('DLF/{LOC}/{SEQ}', 'Yearly'), /year token/);
  assert.equal(Lib.validateCodeTemplate('DLF/{YY}/{SEQ}', 'Yearly'), '');
  assert.match(Lib.validateCodeTemplate('DLF/{YY}/{SEQ}', 'Monthly'), /Monthly/);
  assert.equal(Lib.counterKey('Never', '2026-11-13'), 'SEQ');
  assert.equal(Lib.counterKey('Yearly', '2026-11-13'), 'SEQ-2026');
  assert.equal(Lib.counterKey('Monthly', '2026-11-13'), 'SEQ-2026-11');
});

const num = (extra) => Object.assign({ paramCode: 'TPC', paramName: 'Total Plate Count', resultType: 'Numeric', options: [], unit: 'cfu/g', limitType: '', mandatory: true }, extra);
const qual = (extra) => Object.assign({ paramCode: 'ECOLI', paramName: 'E. coli', resultType: 'Qualitative', options: ['Absent', 'Present'], unit: '', limitType: '', mandatory: true }, extra);

test('parse and format results', () => {
  const r = Lib.parseResult(num(), { q: '=', v: '2.9', e: '3' });
  assert.equal(r.ok, true);
  assert.equal(r.num, 2900);
  assert.equal(r.display, '2.9 × 10³');
  assert.equal(Lib.parseResult(num(), { q: '<', v: '10', e: '' }).display, '<10');
  assert.equal(Lib.parseResult(num(), { q: '=', v: '1.9', e: '5' }).num, 190000);
  assert.equal(Lib.parseResult(num(), { v: 'abc' }).ok, false);
  assert.equal(Lib.parseResult(num(), { v: '-1' }).ok, false);
  assert.equal(Lib.parseResult(num(), { v: '5', e: '2.5' }).ok, false);
  assert.equal(Lib.parseResult(num(), { v: '' }).empty, true);
  assert.equal(Lib.parseResult(qual(), { text: 'absent' }).text, 'Absent');
  assert.equal(Lib.parseResult(qual(), { text: 'Maybe' }).ok, false);
  assert.equal(Lib.formatLimitNumber(100000), '1 × 10⁵');
  assert.equal(Lib.formatLimitNumber(25000), '2.5 × 10⁴');
  assert.equal(Lib.formatLimitNumber(10), '10');
});

test('evaluate against limits', () => {
  const P = (spec, input) => Lib.evaluateParam(spec, Lib.parseResult(spec, input));
  const max = num({ limitType: 'Max', max: 10 });
  assert.equal(P(max, { q: '<', v: '10' }), 'Pass'); // "<10" against ≤10
  assert.equal(P(max, { q: '=', v: '10' }), 'Pass');
  assert.equal(P(max, { q: '=', v: '11' }), 'Fail');
  assert.equal(P(max, { q: '<', v: '100' }), 'Review'); // could be either side
  assert.equal(P(max, { q: '>', v: '300' }), 'Fail');
  assert.equal(P(max, { q: '>', v: '5' }), 'Review');
  const big = num({ limitType: 'Max', max: 100000 });
  assert.equal(P(big, { v: '1.9', e: '5' }), 'Fail');
  assert.equal(P(big, { v: '5.8', e: '4' }), 'Pass');
  const min = num({ limitType: 'Min', min: 5 });
  assert.equal(P(min, { v: '6' }), 'Pass');
  assert.equal(P(min, { q: '<', v: '5' }), 'Fail');
  assert.equal(P(min, { q: '<', v: '9' }), 'Review');
  const range = num({ limitType: 'Range', min: 6.5, max: 8.5 });
  assert.equal(P(range, { v: '7' }), 'Pass');
  assert.equal(P(range, { v: '9' }), 'Fail');
  const allowed = qual({ limitType: 'Allowed Values', allowed: ['Absent'] });
  assert.equal(P(allowed, { text: 'Absent' }), 'Pass');
  assert.equal(P(allowed, { text: 'Present' }), 'Fail');
  assert.equal(P(num(), { v: '5' }), 'Review'); // limit not set
  assert.equal(P(num({ limitType: 'Report Only' }), { v: '5' }), 'Info');
  assert.equal(Lib.limitText(big), '≤ 1 × 10⁵ cfu/g');
  assert.equal(Lib.limitText(num()), 'Not set');
});

test('overall sample result', () => {
  const specs = [num({ limitType: 'Max', max: 100000 }), qual({ limitType: 'Allowed Values', allowed: ['Absent'] }), num({ paramCode: 'YM', paramName: 'Y&M', mandatory: false, limitType: 'Max', max: 100 })];
  let ev = Lib.evaluateSample(specs, { TPC: { v: '2.9', e: '3' }, ECOLI: { text: 'Absent' } });
  assert.equal(ev.ok, true);
  assert.equal(ev.auto, 'Pass');
  assert.equal(ev.params.length, 2); // optional YM left blank is skipped
  ev = Lib.evaluateSample(specs, { TPC: { v: '2.9', e: '3' }, ECOLI: { text: 'Present' } });
  assert.equal(ev.auto, 'Fail');
  ev = Lib.evaluateSample(specs, { TPC: { v: '2.9', e: '3' } });
  assert.equal(ev.ok, false);
  assert.match(ev.errors[0], /E\. coli: choose a result/);
  ev = Lib.evaluateSample([num()], { TPC: { v: '5' } });
  assert.equal(ev.auto, 'Review');
  ev = Lib.evaluateSample([num({ limitType: 'Report Only' })], { TPC: { v: '5' } });
  assert.equal(ev.auto, 'Review'); // nothing evaluated → a person decides
  assert.equal(Lib.evaluateSample([], {}).ok, false);
  assert.equal(Lib.overallResult(['Pass', 'Info']), 'Pass');
  assert.equal(Lib.overallResult(['Pass', 'Review', 'Fail']), 'Fail');
});

test('summarize', () => {
  const s = (o) => Object.assign({ status: 'Reported', finalResult: 'Pass', locationCode: 'A', locationName: 'Alpha', typeCode: 'WT', typeName: 'Water' }, o);
  const samples = [
    s({ code: '1', bookingDate: '2026-11-09', dueDate: '2026-11-14', reportingDate: '2026-11-11' }),
    s({ code: '2', bookingDate: '2026-11-09', dueDate: '2026-11-14', reportingDate: '2026-11-16', finalResult: 'Fail' }),
    s({ code: '3', bookingDate: '2026-11-10', dueDate: '2026-11-15', status: 'Booked', finalResult: '', reportingDate: '', typeCode: 'FD', typeName: 'Food' }),
    s({ code: '4', bookingDate: '2026-11-10', dueDate: '2026-11-15', status: 'Rejected', finalResult: '', reportingDate: '', locationCode: 'B', locationName: 'Beta' }),
    s({ code: '5', bookingDate: '2026-11-02', dueDate: '2026-11-07', reportingDate: '2026-11-10' }), // previous week, reported this week (late)
    s({ code: '6', bookingDate: '2026-11-03', dueDate: '2026-11-08', status: 'Results Entered', finalResult: '', reportingDate: '' }) // overdue
  ];
  const r = Lib.summarize(samples, {
    from: '2026-11-09', to: '2026-11-15', today: '2026-11-13',
    types: [{ code: 'FD', name: 'Food' }, { code: 'WT', name: 'Water' }],
    locations: [{ code: 'A', name: 'Alpha' }, { code: 'B', name: 'Beta' }, { code: 'C', name: 'Gamma' }]
  });
  assert.deepEqual(r.totals, { received: 4, rejected: 1, tested: 3, pass: 1, fail: 1, pending: 1, byType: { FD: 1, WT: 2 } });
  assert.deepEqual(r.locations.map((l) => [l.code, l.total, l.pass, l.fail, l.pending, l.rejected]), [['A', 3, 1, 1, 1, 0], ['B', 0, 0, 0, 0, 1], ['C', 0, 0, 0, 0, 0]]);
  assert.equal(r.failed.length, 1);
  assert.equal(r.tat.reported, 2); // samples 1 and 5 reported within the week; 2 was reported on the 16th
  assert.equal(r.tat.onTime, 1);
  assert.equal(r.tat.avgDays, 5); // (2 + 8) / 2
  assert.equal(r.daily.length, 7);
  assert.equal(r.daily[0].received, 2);
  assert.equal(r.daily[1].rejected, 1);
  assert.equal(r.daily[2].reported, 1); // 11th
  assert.deepEqual(r.overdue.map((x) => x.code), ['6']);
});

test('financial year range', () => {
  const { fyRange } = require('../src/Lib.gs');
  assert.deepEqual(fyRange('2026-12-02', 4), { kind: 'fy', from: '2026-04-01', to: '2027-03-31', label: 'FY 2026-27' });
  assert.deepEqual(fyRange('2026-03-31', 4), { kind: 'fy', from: '2025-04-01', to: '2026-03-31', label: 'FY 2025-26' });
  assert.deepEqual(fyRange('2026-04-01', 4), { kind: 'fy', from: '2026-04-01', to: '2027-03-31', label: 'FY 2026-27' });
  assert.deepEqual(fyRange('2026-06-15', 1), { kind: 'fy', from: '2026-01-01', to: '2026-12-31', label: 'FY 2026' });
  assert.equal(fyRange('2026-06-15', 'x').from, '2026-04-01', 'bad month falls back to April');
});

test('MIS figures: totals, previous period, trend, by location/type/parameter, turnaround, repeats', () => {
  const S = (code, d, loc, type, fr, rep, due, where) => ({ code, bookingDate: d, locationCode: loc, locationName: 'Site ' + loc, typeCode: type, typeName: type === 'WT' ? 'Water' : 'Food',
    status: fr ? 'Reported' : 'Booked', finalResult: fr || '', reportingDate: rep || '', dueDate: due || '', sampleLocation: where || '' });
  const rows = [
    S('a', '2026-04-02', 'A', 'WT', 'Pass', '2026-04-04', '2026-04-07', 'Tap 1'),
    S('b', '2026-04-10', 'A', 'WT', 'Fail', '2026-04-17', '2026-04-15', 'tap 1 '),
    S('c', '2026-05-03', 'A', 'WT', 'Fail', '2026-05-06', '2026-05-08', 'Tap 1'),
    S('d', '2026-05-03', 'B', 'FD', 'Pass', '2026-05-05', '2026-05-08', 'Counter'),
    S('e', '2026-05-20', 'B', 'FD', ''),                                    // not reported: not counted
    S('p', '2026-03-15', 'A', 'WT', 'Pass', '2026-03-17', '2026-03-20')     // previous period
  ];
  const m = Lib.mis(rows, { from: '2026-04-01', to: '2026-05-31', locations: [{ code: 'A', name: 'Site A' }, { code: 'B', name: 'Site B' }, { code: 'C', name: 'Site C' }],
    types: [{ code: 'FD', name: 'Food' }, { code: 'WT', name: 'Water' }], failParams: { b: [{ code: 'COLI', name: 'Coliform' }], c: [{ code: 'COLI', name: 'Coliform' }, { code: 'ECOLI', name: 'E. coli' }] } });
  assert.deepEqual(m.totals, { tested: 4, pass: 2, fail: 2, rate: 50, prevTested: 1, change: 300 });
  assert.deepEqual(m.prev, { from: '2026-01-30', to: '2026-03-31' });
  assert.equal(m.trendUnit, 'day', '61 days → daily');
  const m2 = Lib.mis(rows, { from: '2026-04-01', to: '2026-12-11', types: [], locations: [] });
  assert.equal(m2.trendUnit, 'month');
  assert.deepEqual(m2.trend.slice(0, 2).map((t) => [t.key, t.pass, t.fail, t.from, t.to]), [['2026-04', 1, 1, '2026-04-01', '2026-04-30'], ['2026-05', 1, 1, '2026-05-01', '2026-05-31']]);
  assert.equal(m2.trend[m2.trend.length - 1].to, '2026-12-11', 'last month ends at the range end');
  assert.deepEqual(m.byLocation.map((l) => [l.code, l.tested, l.rate]), [['A', 3, 33.3], ['B', 1, 100]], 'lowest pass rate first; untested locations left out');
  assert.deepEqual([m.locationsCovered, m.locationsTotal], [2, 3]);
  assert.deepEqual(m.byType.map((t) => t.code), ['FD', 'WT'], 'master order');
  assert.deepEqual(m.byParam, [{ code: 'COLI', name: 'Coliform', count: 2 }, { code: 'ECOLI', name: 'E. coli', count: 1 }]);
  assert.deepEqual(m.reports, { issued: 4, onTime: 3, late: 1, onTimePct: 75, avgDays: 3.5 });
  assert.deepEqual(m.tat.map((b) => b.count), [2, 1, 0, 1]);
  assert.deepEqual(m.repeats.map((r) => [r.locationCode, r.sampleLocation, r.fails]), [['A', 'tap 1', 2]], 'same place despite case/spaces');
  assert.deepEqual(m.matrix.map((r) => [r.code, r.cells.WT && r.cells.WT.rate, r.cells.FD && r.cells.FD.rate]), [['A', 33.3, undefined], ['B', undefined, 100]]);
  assert.deepEqual(m.recentFailed, ['c', 'b']);
});
