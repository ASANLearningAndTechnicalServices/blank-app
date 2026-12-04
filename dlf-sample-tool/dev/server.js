/**
 * Local preview of the web app without Google: serves Index.html (with its includes) and
 * routes google.script.run calls to the real Code.gs running on the in-memory mock.
 *
 *   node dev/server.js [port]      → http://localhost:8787   (demo data, admin / AdminPass123)
 *   DLF_BUNDLE=1 node dev/server.js  → same, using the two-file version in dist/
 */
const http = require('http');
const { loadApp } = require('../tests/gas-mock');
const BUNDLE = process.env.DLF_BUNDLE === '1'; // serve the two-file paste version from dist/

const SHIM = `<script>
window.google = { script: { run: (function () {
  function runner(ok, fail) {
    return new Proxy({}, { get: function (_, name) {
      if (name === 'withSuccessHandler') return function (f) { return runner(f, fail); };
      if (name === 'withFailureHandler') return function (f) { return runner(ok, f); };
      return function () {
        var args = Array.prototype.slice.call(arguments);
        fetch('/rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fn: name, args: args }) })
          .then(function (r) { return r.json(); })
          .then(function (r) { if (r.error) { if (fail) fail(new Error(r.error)); } else if (ok) ok(r.result); })
          .catch(function (e) { if (fail) fail(e); });
      };
    } });
  }
  return runner(null, null);
})() } };
</script>`;

function createDemo() {
  const app = loadApp({ bundle: BUNDLE });
  const out = app.ctx.setup();
  const temp = /temporary password: (\S+)/.exec(out)[1];
  const admin = app.ok(null, 'login', { username: 'admin', password: temp }).token;
  app.ok(admin, 'changePassword', { current: temp, next: 'AdminPass123' });
  const save = (master, record) => app.ok(admin, 'masterSave', { master, record, isNew: true });
  save('locations', { Code: 'A', 'Location Name': 'Demo Club North', Company: 'Demo Hospitality Ltd', 'Contact Person': 'Chef Demo', 'Contact Mobile': '9876543210', 'Sort Order': 1, Active: 'Yes' });
  save('locations', { Code: 'B', 'Location Name': 'Demo Club South', Company: 'Demo Hospitality Ltd', 'Sort Order': 2, Active: 'Yes' });
  save('locations', { Code: 'C', 'Location Name': 'Demo Staff Cafeteria', Company: 'Demo Hospitality Ltd', 'Sort Order': 3, Active: 'Yes' });
  save('staff', { Name: 'Collector One', Role: 'Collector', Active: 'Yes' });
  save('staff', { Name: 'Collector Two', Role: 'Collector', Active: 'Yes' });
  // keeps what Setup filled in from the report formats (unit, report limit, test method)
  const spec = (t, p, x) => app.ok(admin, 'masterSave', { master: 'specs', record: Object.assign({}, app.rows('M_Specs').find((r) => r['Sample Type'] === t && r.Parameter === p) || {}, { 'Sample Type': t, Parameter: p, Mandatory: 'Yes', Active: 'Yes' }, x) });
  spec('WT', 'COLI', { 'Result Type': 'Qualitative', Options: 'Absent|Present', 'Limit Type': 'Allowed Values', 'Allowed Values': 'Absent', 'Sort Order': 5 });
  spec('WT', 'ECOLI', { 'Result Type': 'Qualitative', Options: 'Absent|Present', 'Limit Type': 'Allowed Values', 'Allowed Values': 'Absent', 'Sort Order': 6 });
  app.ok(admin, 'userSave', { username: 'demo', fullName: 'Demo Viewer', roles: ['Viewer'], active: true, isNew: true });
  if (process.env.DEMO_DATA !== '0') {
    const today = app.ctx.today_();
    const back = (n) => app.ctx.Lib.addDays(today, -n);
    const book = (date, loc, lines) => app.ok(admin, 'createBooking', { bookingDate: date, locationCode: loc, concernedPerson: 'Chef Demo', mobile: '', collectedBy: 'Collector One', lines }).codes;
    const W = (d, c) => ({ typeCode: 'WT', category: c || 'Drinking Water', details: d, sampleLocation: 'Kitchen – tap 2', quantity: '250', unit: 'ml', packaging: 'Plastic Container' });
    const F = (d) => ({ typeCode: 'FD', details: d, sampleLocation: 'Main kitchen – hot counter', quantity: '150', unit: 'g', packaging: 'Sampling Nasco Bag' });
    const Sw = (d) => ({ typeCode: 'SW', category: 'Equipment Swab', details: d, sampleLocation: 'Prep area – chopping station', quantity: '1', unit: 'unit', packaging: 'Swab' });
    const A = (d) => ({ typeCode: 'AS', details: d, sampleLocation: 'Main kitchen – centre', quantity: '1', unit: 'unit', packaging: 'Swab' });
    const c1 = book(back(6), 'A', [W('Kitchen RO'), W('Tap – dishwash', 'Tap Water'), F('Dal Tadka')]);
    const c2 = book(back(2), 'B', [W('Cooler'), Sw('Chopping board'), A('Main kitchen')]);
    book(today, 'C', [F('Paneer Tikka'), W('Ice machine', 'Ice Cube')]);
    app.ok(admin, 'saveResults', { items: [
      { code: c1[0], values: { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } } },
      { code: c1[1], values: { COLI: { text: 'Present' }, ECOLI: { text: 'Absent' } } },
      { code: c2[0], values: { COLI: { text: 'Absent' }, ECOLI: { text: 'Absent' } } },
      { code: c2[1], values: { COLI: { q: '<', v: '1' }, ECOLI: { text: 'Absent' } } }
    ] });
    app.ok(admin, 'approve', { items: [{ code: c1[0] }, { code: c1[1] }] });
  }
  return app;
}

/** delays: { action: ms } slows chosen replies (tests use it to imitate a slow sheet); calls logs every action. */
function start(port) {
  const app = createDemo();
  const delays = {}, calls = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/rpc') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        const { fn, args } = JSON.parse(body);
        let payload;
        try {
          if (fn !== 'api') throw new Error('Only api() is callable');
          calls.push(args[1]);
          payload = { result: app.ctx.api.apply(null, args) };
        } catch (e) { payload = { error: e.message }; }
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(payload));
        }, delays[args && args[1]] || 0);
      });
      return;
    }
    if (req.url === '/' || req.url.startsWith('/?')) {
      const html = app.ctx.doGet().getContent().replace('<body>', '<body>' + SHIM);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  return new Promise((resolve) => server.listen(port, () => resolve({ server, app, delays, calls })));
}

if (require.main === module) {
  const port = Number(process.argv[2] || 8787);
  start(port).then(() => console.log('DLF Sample Tool preview on http://localhost:' + port + '  (admin / AdminPass123)'));
}

module.exports = { start };
