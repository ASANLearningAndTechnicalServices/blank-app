/**
 * Speed budgets at real volume (about 12,100 samples, like the old sheet): how many sheet reads and
 * cells each screen touches on a first visit. Reads and cells are what cost time in Google Sheets,
 * so a change that makes a screen read much more fails here. Budgets have ~25% headroom.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { seed, measure } = require('../dev/perf');

// [max reads, max cells] per action
const LIVE = {
  'init': [12, 1000], 'dashboard': [8, 140000], 'samples: last 30 days': [21, 100000], 'samples: text search, all dates': [27, 255000],
  'sample detail': [22, 50000], 'results entry: Water': [20, 65000], 'review list': [10, 65000], 'summary: daily': [22, 230000],
  'summary: yearly': [22, 360000], 'test report (booking)': [21, 110000], 'save results (1 sample)': [22, 46000],
  'approve (1 sample)': [8, 16000], 'new booking (1 sample)': [20, 16000]
};
// After archiving everything before this financial year, most screens read far less.
const ARCHIVED = {
  'dashboard': [8, 25000], 'samples: last 30 days': [21, 35000], 'sample detail': [22, 11000], 'results entry: Water': [20, 14000],
  'review list': [10, 14000], 'summary: daily': [22, 41000], 'test report (booking)': [21, 19000], 'save results (1 sample)': [22, 9000],
  'approve (1 sample)': [8, 3000],
  'summary: yearly': [28, 360000] // spans archived and live months, so it reads both
};

function check(r, budgets) {
  for (const [k, [reads, cells]] of Object.entries(budgets)) {
    assert.ok(r[k], 'measured ' + k);
    assert.ok(r[k].reads <= reads, k + ': ' + r[k].reads + ' reads > ' + reads);
    assert.ok(r[k].cells <= cells, k + ': ' + r[k].cells + ' cells > ' + cells);
  }
}

test('speed budgets at real volume, before and after archiving; archiving changes no figures', () => {
  const env = seed();
  check(measure(env), LIVE);
  // Repeat visits are served from the cache
  let t = env.ok(null, 'login', { username: 'admin', password: 'AdminPass123' }).token;
  env.ok(t, 'init'); env.ok(t, 'dashboard'); env.ok(t, 'summary', { kind: 'monthly', date: '2026-11-01' });
  env.resetStats();
  env.ok(t, 'init'); env.ok(t, 'dashboard'); env.ok(t, 'summary', { kind: 'monthly', date: '2026-11-01' });
  assert.equal(env.stats.reads, 0, 'second visit reads nothing');

  const figures = () => ({
    fy2425: env.ok(t, 'summary', { kind: 'fy', date: '2024-06-01' }),
    y2026: env.ok(t, 'summary', { kind: 'yearly', date: '2026-06-01' }),
    mar26: env.ok(t, 'summary', { kind: 'monthly', date: '2026-03-15' }),
    nov26: env.ok(t, 'summary', { kind: 'monthly', date: '2026-11-15' }),
    reg: env.ok(t, 'register', { from: '2025-03-25', to: '2025-04-05' }).rows.map((r) => r.code)
  });
  const strip = (x) => JSON.parse(JSON.stringify(x, (k, v) => (k === 'archived' ? undefined : v)));
  const before = strip(figures());
  const pv = env.ok(t, 'archivePreview');
  assert.ok(pv.samples > 9000, 'most of the history is archivable');
  env.ok(t, 'archiveRun', { cutoff: pv.cutoff });
  t = env.ok(null, 'login', { username: 'admin', password: 'AdminPass123' }).token;
  assert.deepEqual(strip(figures()), before, 'summaries and searches of archived years are unchanged');
  env.admin = t;
  check(measure(env), Object.assign({}, LIVE, ARCHIVED));
});
