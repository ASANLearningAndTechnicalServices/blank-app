/**
 * Browser walk-through of the real UI against the local preview server.
 *   node tests/ui.e2e.js [screenshotDir]
 * Fails on any page error or console error.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path');
const { start } = require('../dev/server');

const shots = process.argv[2];
async function shot(page, name) {
  await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.innerHTML = ''; });
  if (shots) await page.screenshot({ path: path.join(shots, name + '.png'), fullPage: true }); }

(async () => {
  const { server, app, delays, calls } = await start(0);
  const callsSince = (n) => calls.slice(n);
  const url = 'http://localhost:' + server.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  const step = (s) => console.log('✓ ' + s);
  const toastText = async () => (await page.locator('#toast .toast-item').last().textContent()) || '';

  try {
    await page.goto(url);
    await page.fill('#lg-user', 'admin');
    await page.fill('#lg-pass', 'wrong-pass1');
    await page.click('#lg-btn');
    await page.waitForSelector('.toast-item.error');
    assert.match(await toastText(), /Invalid/);
    await page.fill('#lg-pass', 'AdminPass123');
    await page.click('#lg-btn');
    await page.waitForSelector('#nav button.active');
    await page.waitForSelector('.kpi .v');
    assert.equal(await page.locator('#nav button').count(), 11);
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).fontFamily.split(',')[0].replace(/"/g, '')), 'Inter', 'professional UI font');
    assert.equal(await page.evaluate(() => document.fonts.check('600 16px Inter') && document.fonts.check('800 16px "Plus Jakarta Sans"')), true, 'web fonts loaded');
    await shot(page, '01-dashboard');
    step('login + dashboard');

    // ---- A slow dashboard must not pull you back after you moved on
    delays.dashboard = 1500;
    await page.click('#nav button[data-view=dashboard]');
    await page.click('#nav button[data-view=booking]');
    await page.waitForSelector('#bk-form');
    await page.waitForTimeout(2000); // dashboard reply arrives meanwhile
    assert.equal(await page.locator('#bk-form').count(), 1, 'still on New Booking');
    assert.equal(await page.locator('#main .kpi .v').count(), 0, 'dashboard did not replace the page');
    assert.equal(await page.getAttribute('#nav button.active', 'data-view'), 'booking');
    delays.dashboard = 0;
    step('late dashboard reply is ignored after switching screens');

    // ---- New booking: two samples, category required for water
    await page.click('#nav button[data-view=booking]');
    await page.selectOption('[data-h=locationCode]', 'A');
    assert.equal(await page.inputValue('[data-h=concernedPerson]'), 'Chef Demo', 'contact pre-filled from location');
    await page.selectOption('[data-h=collectedBy]', 'Collector Two');
    await page.selectOption('.line-card[data-i="0"] [data-f=typeCode]', 'WT');
    await page.fill('.line-card[data-i="0"] [data-f=details]', 'Bakery tap');
    await page.click('#bk-save');
    await page.waitForSelector('.toast-item.error');
    assert.match(await toastText(), /category of sample 1/);
    assert.match(await toastText(), /sample location of sample 1/);
    await page.fill('.line-card[data-i="0"] [data-f=sampleLocation]', 'Aralias kitchen – tap 2');
    await page.selectOption('.line-card[data-i="0"] [data-f=category]', 'Tap Water');
    assert.equal(await page.inputValue('.line-card[data-i="0"] [data-f=packaging]'), 'Plastic Container', 'type defaults applied');
    await page.click('#bk-add');
    await page.selectOption('.line-card[data-i="1"] [data-f=typeCode]', 'FD');
    await page.fill('.line-card[data-i="1"] [data-f=details]', 'Veg Biryani');
    await page.fill('.line-card[data-i="1"] [data-f=sampleLocation]', 'Banquet kitchen – hot counter');
    assert.equal(await page.locator('.line-card[data-i="1"] [data-f=batchNo]').count(), 1, 'food shows batch fields');
    await page.fill('.line-card[data-i="1"] [data-f=batchNo]', 'LOT-7');
    await shot(page, '02-booking-form');
    await page.click('#bk-save');
    await page.waitForSelector('text=Booking saved');
    const codes = await page.locator('#main .report td.mono').allTextContents();
    assert.equal(codes.length, 2);
    assert.match(codes[0], /^DLF\/A\/\d{6}\/WT\/\d{5}$/);
    assert.match(codes[1], /^DLF\/A\/\d{6}\/FD\/\d{5}$/);
    assert.match(await page.textContent('#main .report'), /Aralias kitchen – tap 2/, 'booking slip shows the sample location');
    await shot(page, '03-booking-saved');
    step('booking created: ' + codes.join(', '));

    // ---- Results entry for the new water sample
    let mark0 = calls.length;
    await page.click('#nav button[data-view=results]');
    await page.waitForSelector('#rs-out:has-text("Show pending results")');
    await page.waitForTimeout(300);
    assert.deepEqual(callsSince(mark0), [], 'opening Results Entry loads nothing');
    await page.click('#rs-pending');
    await page.waitForSelector('#rs-tabs button.active');
    await page.waitForSelector('#rs-out tr[data-code]');
    assert.equal(await page.getAttribute('#rs-tabs button.active', 'data-t'), 'FD', 'pending button opens the first type with samples waiting');
    assert.match(await page.textContent('#rs-tabs'), /Water · \d+/, 'tabs show how many wait per type');
    await page.click('#rs-tabs button[data-t=WT]');
    const row = page.locator(`#rs-out tr[data-code="${codes[0]}"]`);
    await row.waitFor();
    assert.match(await row.textContent(), /Aralias kitchen – tap 2/);
    await row.locator('select[data-param=COLI]').selectOption('Absent');
    await row.locator('select[data-param=ECOLI]').selectOption('Absent');
    await page.click('#rs-save');
    await row.locator('.row-msg.ok').waitFor();
    assert.match(await row.locator('.row-msg').textContent(), /Saved · auto Pass/);
    step('water results saved (auto Pass)');

    await page.click('#rs-tabs button[data-t=FD]');
    const frow = page.locator(`#rs-out tr[data-code="${codes[1]}"]`);
    await frow.waitFor();
    await frow.locator('[data-param=TPC] .v').fill('2.9');
    await frow.locator('[data-param=TPC] .e').selectOption('3');
    await frow.locator('[data-param=COLI] .q').selectOption('<');
    await frow.locator('[data-param=COLI] .v').fill('10');
    await page.click('#rs-save');
    await frow.locator('.row-msg.err').waitFor();
    assert.match(await frow.locator('.row-msg').textContent(), /E\. coli: choose a result/);
    await frow.locator('select[data-param=ECOLI]').selectOption('Absent');
    await frow.locator('[data-param=YM] .q').selectOption('<');
    await frow.locator('[data-param=YM] .v').fill('10');
    await shot(page, '04-results-entry');
    await page.click('#rs-save');
    await frow.locator('.row-msg.ok').waitFor();
    assert.match(await frow.locator('.row-msg').textContent(), /Needs decision/);
    step('food results: validation error shown, then saved (no limits → needs decision)');

    // ---- Review
    await page.click('#nav button[data-view=review]');
    await page.waitForSelector('#rv-out:has-text("Show pending approvals")');
    let mark = calls.length;
    await page.waitForTimeout(300);
    assert.ok(!callsSince(mark).includes('pendingReview'), 'review list is not loaded until asked');
    await page.click('#rv-go');
    const rv = page.locator(`#rv-out tr[data-code="${codes[1]}"]`);
    await rv.waitFor();
    await shot(page, '05-review');
    await rv.locator('.sel').check();
    await page.click('#rv-approve');
    await rv.locator('.row-msg.err').waitFor();
    assert.match(await rv.locator('.row-msg').textContent(), /Choose Pass or Fail/);
    await rv.locator('.fr').selectOption('Pass');
    const wv = page.locator(`#rv-out tr[data-code="${codes[0]}"]`);
    await wv.locator('.sel').check();
    await page.click('#rv-approve');
    await wv.waitFor({ state: 'detached' });
    await rv.waitFor({ state: 'detached' });
    step('review: approved both');

    // ---- Samples register + detail modal
    mark = calls.length;
    await page.click('#nav button[data-view=samples]');
    await page.waitForSelector('#sm-out:has-text("press Search")');
    await page.waitForTimeout(300);
    assert.deepEqual(callsSince(mark), [], 'opening Samples runs no search');
    await page.click('#sm-go');
    const srow = page.locator(`#sm-out tr[data-code="${codes[1]}"]`);
    await srow.waitFor();
    assert.match(await srow.textContent(), /2\.9 × 10³/);
    await shot(page, '06-samples');
    await srow.click();
    await page.waitForSelector('#modal-body .kv');
    assert.match(await page.textContent('#modal-body'), /Reported/);
    assert.match(await page.textContent('#modal-body'), /LOT-7/);
    await shot(page, '07-sample-detail');
    // the approved sample's test report shows on screen, in its format, with the sample location
    await page.waitForSelector('#modal-body .cert-sheet');
    const onScreen = await page.textContent('#modal-body .cert-sheet');
    assert.match(onScreen, /Specification\(IFSA\)/);
    assert.match(onScreen, /Sample Location:Banquet kitchen – hot counter/);
    assert.match(await page.textContent('#modal-body .kv'), /Banquet kitchen – hot counter/);
    await shot(page, '08-test-report');
    await page.click('#modal .modal-head [data-action=close-modal]');
    // "Show pending samples": everything not yet reported, whatever the dates
    await page.click('#sm-pending');
    await page.waitForSelector('#sm-out tr[data-code]');
    const pendingStatuses = await page.locator('#sm-out tbody tr td:nth-child(6)').allTextContents();
    assert.ok(pendingStatuses.length && pendingStatuses.every((t) => /Awaiting|Results Entered|Booked/.test(t)), 'only pending: ' + pendingStatuses.join(','));
    assert.equal(await page.locator(`#sm-out tr[data-code="${codes[1]}"]`).count(), 0, 'reported sample not listed');
    step('register, pending samples, sample detail with its test report');

    // ---- Summaries
    mark = calls.length;
    await page.click('#nav button[data-view=summary]');
    await page.waitForSelector('#su-out:has-text("Show summary")');
    assert.ok(!callsSince(mark).includes('summary'), 'summary is not run until asked');
    await page.click('#su-go');
    await page.waitForSelector('#su-out h2');
    await page.selectOption('#su-kind', 'weekly');
    await page.click('#su-go');
    await page.waitForSelector('#su-out h2:has-text("Week")');
    assert.match(await page.textContent('#su-out'), /Day by day/);
    await shot(page, '09-summary-weekly');
    await page.selectOption('#su-kind', 'monthly');
    await page.click('#su-go');
    await page.waitForSelector('#su-out h2:has-text("20")');
    assert.match(await page.textContent('#su-out'), /Failed samples/);
    await page.selectOption('#su-kind', 'yearly');
    await page.click('#su-go');
    await page.waitForSelector('#su-out h3:has-text("Month by month")');
    assert.equal(await page.locator('#su-out h3:has-text("Month by month") + .table-wrap tbody tr').count(), 12);
    await shot(page, '12-summary-yearly');
    step('daily / weekly / monthly / yearly summaries');

    // ---- Drill-down: summary figures → samples → back up the trail
    await page.selectOption('#su-kind', 'monthly');
    await page.click('#su-go');
    await page.waitForSelector('#su-out h2:has-text("20")');
    const passKpi = page.locator('#su-out .kpi:has-text("Pass")').first();
    const passN = Number(await passKpi.locator('.v').textContent());
    await passKpi.click();
    await page.waitForSelector('#main .crumb a:has-text("Summary")');
    await page.waitForSelector('#sm-out tr[data-code], #sm-out .empty');
    assert.match(await page.textContent('#main h2'), /^Passed · /);
    assert.equal(await page.locator('#sm-out tr[data-code]').count(), passN, 'the list has exactly the samples behind the figure');
    assert.equal(await page.locator('#sm-out tr[data-code] .badge.Pass').count(), passN);
    await shot(page, '28-drill-from-summary');
    await page.click('#main .crumb a:has-text("Summary")');
    await page.waitForSelector('#su-out .kpi');
    step('summary figure opens its samples; the trail leads back');

    // dashboard: period switch, figure → samples, chart bar → samples
    await page.click('#nav button[data-view=dashboard]');
    await page.waitForSelector('#db-period');
    await page.click('#db-period button[data-k=month]');
    await page.waitForSelector('#db-period button.on[data-k=month]');
    await page.waitForSelector('.kpi:has-text("Booked") .v');
    const bookedN = Number((await page.locator('.kpi:has-text("Booked") .v').textContent()).replace(/,/g, ''));
    await shot(page, '29-dashboard-month');
    await page.click('.kpi:has-text("Booked")');
    await page.waitForSelector('#main .crumb a:has-text("Dashboard")');
    await page.waitForSelector('#sm-out tr[data-code], #sm-out .empty');
    const listed = await page.locator('#sm-out tr[data-code]').count();
    const shownTotal = await page.textContent('#sm-note');
    assert.ok(listed === bookedN || new RegExp('of ' + bookedN).test(shownTotal), 'booked this month: ' + bookedN + ' vs listed ' + listed);
    await page.click('#main .crumb a:has-text("Dashboard")');
    await page.waitForSelector('#db-period button.on[data-k=month]');
    await page.locator('svg.chart rect.hit').first().click();
    await page.waitForSelector('#main .crumb a:has-text("Dashboard")');
    assert.match(await page.textContent('#main h2'), /^(Booked|Passed|Failed) · /);
    // work-in-progress cell
    await page.click('#nav button[data-view=dashboard]');
    await page.waitForSelector('.kpi .v');
    const wip = page.locator('.card:has-text("Work in progress") a.drill').first();
    await wip.click();
    await page.waitForSelector('#sm-out tr[data-code]');
    step('dashboard: period switch, figures and chart bars open their samples');

    // staff MIS: charts, click a location bar
    await page.click('#nav button[data-view=mis]');
    await page.waitForSelector('#mis-kind');
    assert.ok(await page.locator('svg.chart').count() >= 4, 'MIS charts');
    await shot(page, '30-mis-staff');
    await page.locator('.card:has-text("Pass rate by location") svg g.hit').first().click();
    await page.waitForSelector('#main .crumb a:has-text("MIS")');
    await page.waitForSelector('#sm-out tr[data-code]');
    assert.equal(await page.locator('#sm-out tr[data-code] .badge.Reported').count(), await page.locator('#sm-out tr[data-code]').count(), 'completed samples only');
    step('MIS for staff: charts, click a bar for its samples');

    // ---- Masters: set a food TPC limit
    await page.click('#nav button[data-view=masters]');
    await page.click('.tabs button[data-m=specs]');
    await page.waitForSelector('h2:has-text("Parameters & Limits")');
    await shot(page, '10-masters-specs');
    const tpc = page.locator('#main tr.clickable', { hasText: 'Total Plate Count' }).first();
    await tpc.click();
    await page.waitForSelector('#me-form');
    await page.selectOption('#me-form [name="Limit Type"]', 'Max');
    await page.click('#me-save');
    await page.waitForSelector('.toast-item.error');
    assert.match(await toastText(), /Enter the Max limit/);
    await page.fill('#me-form [name="Max"]', '100000');
    await page.fill('#me-form [name="Unit"]', 'cfu/g');
    await page.click('#me-save');
    await page.waitForSelector('#modal.hidden', { state: 'attached' });
    await page.waitForSelector('#main td:has-text("≤ 100000 cfu/g")');
    step('masters: limit validated and saved');

    // ---- Masters: add a new location and a new sample type, then book with them
    await page.click('.tabs button[data-m=locations]');
    await page.waitForSelector('h2:has-text("Locations")');
    await page.click('#ms-add');
    await page.waitForSelector('#me-form');
    await page.fill('#me-form [name="Code"]', 'e');
    await page.fill('#me-form [name="Location Name"]', 'New Club Five');
    await page.fill('#me-form [name="Contact Person"]', 'Chef Five');
    await page.click('#me-save');
    await page.waitForSelector('#main td:has-text("New Club Five")');
    await page.click('.tabs button[data-m=sampleTypes]');
    await page.waitForSelector('h2:has-text("Sample Types")');
    await page.click('#ms-add');
    await page.waitForSelector('#me-form');
    await page.fill('#me-form [name="Code"]', 'IC');
    await page.fill('#me-form [name="Name"]', 'Ice');
    await page.fill('#me-form [name="TAT Days"]', '3');
    await page.selectOption('#me-form [name="Default Packaging"]', 'Plastic Container');
    await shot(page, '13-add-sample-type');
    await page.click('#me-save');
    await page.waitForSelector('#main td:has-text("Ice")');
    await page.click('#nav button[data-view=booking]');
    await page.selectOption('[data-h=locationCode]', 'E');
    assert.equal(await page.inputValue('[data-h=concernedPerson]'), 'Chef Five');
    await page.selectOption('[data-h=collectedBy]', 'Collector Two');
    await page.selectOption('.line-card[data-i="0"] [data-f=typeCode]', 'IC');
    assert.equal(await page.inputValue('.line-card[data-i="0"] [data-f=packaging]'), 'Plastic Container');
    await page.fill('.line-card[data-i="0"] [data-f=details]', 'Bar ice machine');
    await page.fill('.line-card[data-i="0"] [data-f=sampleLocation]', 'Bar – ice machine 1');
    await page.fill('.line-card[data-i="0"] [data-f=quantity]', '250');
    await page.selectOption('.line-card[data-i="0"] [data-f=unit]', 'ml');
    await page.click('#bk-save');
    await page.waitForSelector('text=Booking saved');
    assert.match((await page.locator('#main .report td.mono').allTextContents())[0], /^DLF\/E\/\d{6}\/IC\/\d{5}$/);
    step('new location + sample type added in Masters and used in a booking');

    // ---- Users: add user → temp password
    await page.click('#nav button[data-view=users]');
    await page.click('#us-add');
    await page.fill('#ue-form [name=username]', 'analyst2');
    await page.fill('#ue-form [name=fullName]', 'Analyst Two');
    await page.check('#ue-form input[value=Analyst]');
    await page.click('#ue-save');
    await page.waitForSelector('.temp-pass');
    assert.match(await page.textContent('.temp-pass'), /^[A-Za-z0-9]{10}$/);
    await page.click('#modal-body [data-action=close-modal]');
    step('user created with one-time password');

    // ---- Customer: added by admin with one location, sees only completed samples and a pass/fail dashboard
    await page.click('#nav button[data-view=users]');
    await page.click('#us-add');
    await page.fill('#ue-form [name=username]', 'club_a');
    await page.fill('#ue-form [name=fullName]', 'Club A Manager');
    assert.equal(await page.isVisible('#ue-locs'), false, 'locations only shown for customers');
    await page.check('#ue-form input[value=Customer]');
    assert.equal(await page.isVisible('#ue-locs'), true);
    await page.check('#ue-form input[name=loc][value=A]');
    await shot(page, '14-add-customer');
    await page.click('#ue-save');
    await page.waitForSelector('.temp-pass');
    const custTemp = (await page.textContent('.temp-pass')).trim();
    await page.click('#modal-body [data-action=close-modal]');
    await page.waitForSelector('td:has-text("(A)")');
    const cust = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    cust.on('pageerror', (e) => errors.push('pageerror(customer): ' + e.message));
    cust.on('dialog', (d) => d.accept());
    await cust.goto(url);
    await cust.fill('#lg-user', 'club_a');
    await cust.fill('#lg-pass', custTemp);
    await cust.click('#lg-btn');
    await cust.waitForSelector('#pw-form');
    await cust.fill('#pw-cur', custTemp);
    await cust.fill('#pw-new', 'ClubPass123');
    await cust.fill('#pw-new2', 'ClubPass123');
    await cust.click('#pw-btn');
    await cust.waitForSelector('#nav button.active');
    assert.deepEqual(await cust.locator('#nav button').allTextContents(), ['MIS Dashboard', 'Samples'], 'customer sees only the MIS dashboard and samples');
    await cust.waitForSelector('h2:has-text("Food safety MIS")');
    const tested = Number((await cust.locator('.kpi:has-text("Samples tested") .v').textContent()).replace(/,/g, ''));
    const failedN = Number((await cust.locator('.kpi:has(.k:text-is("Failed")) .v').textContent()).replace(/,/g, ''));
    assert.ok(tested >= 2, 'tested ' + tested);
    assert.ok(await cust.locator('svg.chart').count() >= 4, 'MIS charts');
    assert.equal(await cust.locator('#mis-company').count(), 0, 'no client picker for customers');
    await shot(cust, '15-customer-dashboard');
    await cust.click('.kpi:has-text("Samples tested")');
    await cust.waitForSelector('#sm-out table');
    await cust.waitForSelector('#main .crumb a:has-text("MIS Dashboard")');
    const custRows = await cust.locator('#sm-out tbody tr').count();
    assert.equal(custRows, tested, 'list matches the dashboard figure');
    assert.equal(await cust.locator('#sm-out tbody tr .badge:has-text("Reported")').count(), custRows, 'only completed samples');
    assert.equal(await cust.locator('#sm-form [name=status]').count(), 0);
    await shot(cust, '16-customer-samples');
    await cust.locator('#sm-out tbody tr').first().click();
    await cust.waitForSelector('#modal-body .kv');
    assert.equal(await cust.locator('#modal-body [data-a]').count(), 0, 'no edit/reject/report buttons');
    assert.doesNotMatch(await cust.textContent('#modal-body'), /Concerned person|Results/);
    await cust.click('#modal .modal-head [data-action=close-modal]');
    await cust.click('#main .crumb a:has-text("MIS Dashboard")');
    await cust.waitForSelector('.kpi:has(.k:text-is("Failed"))');
    if (failedN) {
      await cust.click('.kpi:has(.k:text-is("Failed"))');
      await cust.waitForSelector('#sm-out tr[data-code]');
      assert.equal(await cust.locator('#sm-out tr[data-code]').count(), failedN);
    }
    await cust.close();
    step('customer: MIS dashboard of own locations; figures open their completed samples');

    // ---- Settings preview
    await page.click('#nav button[data-view=settings]');
    await page.waitForSelector('#st-ex');
    assert.match(await page.textContent('#st-ex'), /^DLF\/A\/\d{6}\/WT\/00001$/);
    step('settings');

    // ---- Booking-only user: New Booking and nothing else
    const newUser = async (username, roles, email) => {
      await page.click('#nav button[data-view=users]');
      await page.click('#us-add');
      await page.fill('#ue-form [name=username]', username);
      await page.fill('#ue-form [name=fullName]', username.toUpperCase());
      if (email) await page.fill('#ue-form [name=email]', email);
      for (const r of roles) await page.check('#ue-form input[value=' + r + ']');
      await page.click('#ue-save');
      await page.waitForSelector('.temp-pass');
      const temp = (await page.textContent('.temp-pass')).trim();
      await page.click('#modal-body [data-action=close-modal]');
      const p = await browser.newPage({ viewport: { width: 1360, height: 900 } });
      p.on('pageerror', (e) => errors.push('pageerror(' + username + '): ' + e.message));
      p.on('console', (m) => { if (m.type() === 'error') errors.push('console(' + username + '): ' + m.text()); });
      p.on('dialog', (d) => d.accept());
      await p.goto(url);
      await p.fill('#lg-user', email || username);
      await p.fill('#lg-pass', temp);
      await p.click('#lg-btn');
      await p.waitForSelector('#pw-form');
      await p.fill('#pw-cur', temp);
      await p.fill('#pw-new', 'Password123');
      await p.fill('#pw-new2', 'Password123');
      await p.click('#pw-btn');
      await p.waitForSelector('#nav button.active');
      return p;
    };
    {
      const bk = await newUser('desk1', ['Booking'], 'collector.one@gmail.example');
      assert.deepEqual(await bk.locator('#nav button').allTextContents(), ['New Booking'], 'booking-only: one tab');
      assert.match(await bk.textContent('.topbar'), /DESK1/, 'signed in with an outside email address');
      await bk.waitForSelector('#bk-form');
      await shot(bk, '21-booking-only');
      await bk.close();
    }
    step('booking-only user signs in with an outside email and sees only New Booking');

    // ---- Reporting user: print approved reports in the format, record certificate numbers, mark sent
    {
      const rp = await newUser('report1', ['Reporting']);
      assert.deepEqual(await rp.locator('#nav button').allTextContents(), ['Dashboard', 'Samples', 'Reports', 'MIS', 'Summary']);
      await rp.waitForSelector('.kpi:has-text("Reports to print")');
      const toPrint = Number(await rp.locator('.kpi:has-text("Reports to print") .v').textContent());
      assert.ok(toPrint >= 2, 'approved demo samples wait for printing: ' + toPrint);
      await rp.click('.kpi:has-text("Reports to print")');
      await rp.waitForSelector('#pq-out tr[data-code]');
      assert.equal(await rp.locator('#pq-out tr[data-code]').count(), toPrint);
      // pick the two water reports of the first booking
      const waterRows = rp.locator('#pq-out tr[data-code]:has-text("Water")');
      const codes = [await waterRows.nth(0).getAttribute('data-code'), await waterRows.nth(1).getAttribute('data-code')];
      for (const c of codes) await rp.check('#pq-out tr[data-code="' + c + '"] .pq-sel');
      await rp.evaluate(() => { window.print = () => { window.__printed = { html: document.getElementById('print-area').innerHTML, css: (document.getElementById('page-css') || {}).textContent }; }; });
      await rp.click('#pq-print');
      await rp.waitForSelector('#modal-body .cert-sheet');
      assert.equal(await rp.locator('#modal-body .cert-sheet').count(), 2);
      const sheet = await rp.locator('#modal-body .cert-sheet').first().textContent();
      for (const t of ['TEST REPORT', 'Issued to:', 'Reg. No.', codes[0], 'Kind Attn:', 'Sample Location', 'Kitchen – tap 2', 'Date of Issue', 'Date of Sampling', 'Date of Sample Booking',
        'Sample Description:', 'Sample Quantity', 'Sample Packaging', 'Specification Followed', 'IS 10500:2012', 'TEST RESULTS', 'Desirable Limit', 'Permissible Limit',
        'Test Method', 'Coliform Count', '/100ml', 'IS 15185:2016', 'No relaxation', 'Remarks', 'Authorised Signatory']) assert.ok(sheet.includes(t), 'report shows ' + t);
      await rp.fill('#modal-body .cert-block >> nth=0 >> .pr-rm', 'Complies with IS 10500:2012');
      assert.match(await rp.locator('#modal-body .cert-sheet').first().textContent(), /Remarks: Complies with IS 10500:2012/);
      await shot(rp, '22-report-preview');
      await rp.click('#pr-print');
      await rp.waitForFunction(() => window.__printed);
      const printed = await rp.evaluate(() => window.__printed);
      assert.ok(printed && /cert-page/.test(printed.html), 'print sent the formatted pages');
      assert.equal((printed.html.match(/class="cert-page"/g) || []).length, 2, 'one page per report');
      assert.match(printed.css, /margin: 35mm 25.4mm 25.4mm 20mm/);
      // PDF of exactly what goes to the printer, to compare with the Drive format
      if (shots) {
        await rp.evaluate((p) => {
          document.getElementById('print-area').innerHTML = p.html;
          const st = document.createElement('style'); st.id = 'pdf-css'; st.textContent = p.css; document.head.appendChild(st);
          document.body.classList.add('print-report');
        }, printed);
        await rp.pdf({ path: path.join(shots, 'printed-reports.pdf'), preferCSSPageSize: true, printBackground: true });
        await rp.evaluate(() => { document.body.classList.remove('print-report'); document.getElementById('pdf-css').remove(); });
      }
      // certificate numbers, filled in sequence
      await rp.waitForSelector('.pr-cert');
      await rp.fill('.pr-cert >> nth=0', 'FRAC/26/00451');
      await rp.click('#pr-seq');
      assert.equal(await rp.inputValue('.pr-cert >> nth=1'), 'FRAC/26/00452');
      await shot(rp, '23-certificate-numbers');
      await rp.click('#pr-save');
      await rp.waitForSelector('#pq-out tr[data-code], #pq-out .empty');
      await rp.waitForFunction((cs) => !cs.some((c) => document.querySelector('#pq-out tr[data-code="' + c + '"]')), codes);
      assert.equal(app.rows('Samples').find((r) => r['Sample Code'] === codes[0])['Certificate No'], 'FRAC/26/00451');
      assert.equal(app.rows('Samples').find((r) => r['Sample Code'] === codes[0])['Report Remarks'], 'Complies with IS 10500:2012');
      assert.equal(app.rows('Samples').find((r) => r['Sample Code'] === codes[1])['Certificate No'], 'FRAC/26/00452');
      // printed, not sent → mark sent
      await rp.click('#pq-tabs button[data-t=notSent]');
      await rp.waitForSelector('#pq-out tr[data-code="' + codes[0] + '"]');
      for (const c of codes) await rp.check('#pq-out tr[data-code="' + c + '"] .pq-sel');
      await rp.click('#pq-sent');
      await rp.waitForSelector('#ms-form');
      await rp.click('#ms-save');
      await rp.waitForFunction(() => !document.querySelector('#modal:not(.hidden)'));
      await rp.click('#pq-tabs button[data-t=sent]');
      await rp.waitForSelector('#pq-out tr[data-code="' + codes[0] + '"]');
      assert.equal(app.rows('Samples').find((r) => r['Sample Code'] === codes[1])['Sent To DLF'], 'Yes');
      await shot(rp, '24-sent-to-dlf');
      // the report also shows when the sample is opened
      await rp.click('#pq-out tr[data-code="' + codes[0] + '"] td:nth-child(2)');
      await rp.waitForSelector('#modal-body .cert-sheet');
      assert.match(await rp.textContent('#dt-print-state'), /FRAC\/26\/00451.*Sent to DLF/);
      assert.equal(await rp.locator('#modal-body [data-a=print]').textContent(), 'Reprint report');
      await shot(rp, '25-sample-with-report');
      await rp.click('#modal .modal-head [data-action=close-modal]');
      // one report on its own: the Print button on its row
      await rp.click('#pq-pending');
      await rp.waitForSelector('#pq-out tr[data-code]:has-text("Veg Biryani")');
      const one = rp.locator('#pq-out tr[data-code]:has-text("Veg Biryani")');
      const oneCode = await one.getAttribute('data-code');
      await rp.evaluate(() => { window.__printed = null; });
      await one.locator('.pq-one').click();
      await rp.waitForSelector('#modal-body .cert-sheet');
      assert.equal(await rp.locator('#modal-body .cert-sheet').count(), 1, 'only that report');
      await shot(rp, '26-single-report-preview');
      await rp.click('#pr-print');
      await rp.waitForFunction(() => window.__printed);
      assert.equal(((await rp.evaluate(() => window.__printed.html)).match(/class="cert-page"/g) || []).length, 1);
      await rp.fill('.pr-cert', 'FRAC/26/00453');
      await rp.click('#pr-save');
      await rp.waitForFunction(() => !document.querySelector('#modal:not(.hidden)'));
      assert.equal(app.rows('Samples').find((r) => r['Sample Code'] === oneCode)['Certificate No'], 'FRAC/26/00453');
      await rp.close();
    }
    step('reporting: preview in format, print (several or one), certificate numbers, sent to DLF');

    // ---- Review: approved reports can be searched and opened
    await page.click('#nav button[data-view=review]');
    await page.waitForSelector('#rv-prev #pq-form');
    await page.fill('#rv-prev #pq-form [name=q]', 'Veg Biryani');
    await page.click('#rv-prev #pq-go');
    await page.waitForSelector('#rv-prev tr[data-code]');
    assert.equal(await page.locator('#rv-prev .pq-one, #rv-prev .pq-sel').count(), 0, 'reviewers view, they do not print here');
    await page.locator('#rv-prev tr[data-code] td').first().click();
    await page.waitForSelector('#modal-body .cert-sheet');
    assert.match(await page.textContent('#modal-body #dt-print-state'), /FRAC\/26\/00453/);
    await shot(page, '27-review-approved-reports');
    await page.click('#modal .modal-head [data-action=close-modal]');
    step('review: search approved reports and open one');

    // ---- Customer: values appear once the report is printed
    {
      const c2 = await browser.newPage({ viewport: { width: 1360, height: 900 } });
      c2.on('pageerror', (e) => errors.push('pageerror(customer2): ' + e.message));
      await c2.goto(url);
      await c2.fill('#lg-user', 'club_a');
      await c2.fill('#lg-pass', 'ClubPass123');
      await c2.click('#lg-btn');
      await c2.waitForSelector('.kpi .v');
      await c2.click('#nav button[data-view=samples]');
      await c2.fill('#sm-form [name=from]', '');
      await c2.fill('#sm-form [name=q]', 'Kitchen RO');
      await c2.click('#sm-go');
      await c2.waitForSelector('#sm-out tr[data-code]');
      assert.match(await c2.textContent('#sm-out'), /Absent/, 'printed report: values in the list');
      await c2.locator('#sm-out tr[data-code]').first().click();
      await c2.waitForSelector('#modal-body table');
      assert.match(await c2.textContent('#modal-body'), /Coliform Count/);
      assert.doesNotMatch(await c2.textContent('#modal-body'), /FRAC\/26/, 'certificate number not shown to customers');
      await shot(c2, '31-customer-values-after-print');
      await c2.close();
    }
    step('customer: result values visible once the report is printed');

    // ---- Archiving the previous financial year
    {
      const tok = app.ok(null, 'login', { username: 'admin', password: 'AdminPass123' }).token;
      const fy = app.ctx.Lib.fyRange(app.ctx.today_(), 4);
      const lastYear = app.ctx.Lib.addDays(fy.from, -10); // inside the previous financial year
      app.setNow(() => new Date(lastYear + 'T10:00:00+05:30'));
      const W = (d) => ({ typeCode: 'WT', category: 'Drinking Water', details: d, sampleLocation: 'Kitchen – tap 1', quantity: '250', unit: 'ml', packaging: 'Plastic Container' });
      const old = app.ok(tok, 'createBooking', { bookingDate: lastYear, locationCode: 'B', concernedPerson: 'Chef Demo', collectedBy: 'Collector One', lines: [W('Old RO'), W('Old cooler')] }).codes;
      app.ok(tok, 'saveResults', { items: [{ code: old[0], values: { COLI: { text: 'Present' }, ECOLI: { text: 'Absent' } } }] });
      app.ok(tok, 'approve', { items: [{ code: old[0] }] });
      app.setNow(() => new Date());
      const n0 = calls.length;
      await page.click('#nav button[data-view=dashboard]');
      await page.waitForSelector('#db-archive');
      assert.match(await page.textContent('#db-archive'), /^1 finished sample\(s\) booked before/);
      await shot(page, '17-archive-reminder');
      await page.click('#db-archive button');
      await page.waitForSelector('#st-archive');
      assert.equal(await page.isDisabled('#st-arch-run'), true, 'cannot archive before checking');
      assert.deepEqual(callsSince(n0).filter((c) => c.startsWith('archive')), [], 'opening Settings archives nothing');
      await page.click('#st-arch-check');
      await page.waitForFunction(() => /Ready to archive/.test(document.getElementById('st-arch-out').textContent));
      const pv = await page.textContent('#st-arch-out');
      assert.match(pv, /Ready to archive 1 finished sample\(s\).*with 2 result row\(s\)/);
      assert.match(pv, /1 older sample\(s\) are still open/);
      await shot(page, '18-archive-check');
      await page.click('#st-arch-run');
      await page.waitForFunction(() => /^Archived 1 sample/.test(document.getElementById('st-arch-out').textContent));
      assert.equal(await page.isDisabled('#st-arch-run'), true, 'disabled again until checked');
      assert.equal(app.rows('Samples Archive').length, 1);
      assert.equal(app.rows('Samples Archive')[0]['Sample Code'], old[0]);
      await shot(page, '19-archive-done');
      // Samples: archived years only when asked for
      await page.click('#nav button[data-view=samples]');
      await page.waitForSelector('#sm-form [name=includeArchive]');
      await page.fill('#sm-form [name=from]', '');
      await page.fill('#sm-form [name=to]', '');
      await page.fill('#sm-form [name=q]', 'Old RO');
      await page.click('#sm-go');
      await page.waitForFunction(() => /No samples match/.test(document.getElementById('sm-out').textContent));
      assert.match(await page.textContent('#sm-out'), /are archived/);
      await page.check('#sm-form [name=includeArchive]');
      await page.click('#sm-go');
      await page.waitForSelector('#sm-out tr[data-code]');
      assert.equal(await page.locator('#sm-out tr[data-code]').count(), 1);
      assert.match(await page.textContent('#sm-note'), /Archived years included/);
      assert.match(await page.textContent('#sm-out tr[data-code]'), /archived/);
      await page.click('#sm-out tr[data-code]');
      await page.waitForSelector('#dt-archived');
      for (const a of ['edit', 'reject', 'reopen']) assert.equal(await page.locator('#modal-body [data-a=' + a + ']').count(), 0, a + ' hidden');
      assert.equal(await page.locator('#modal-body .cert-sheet').count(), 1, 'its test report still shows');
      assert.equal(await page.locator('#modal-body [data-a=print]').count(), 0, 'archived: view only');
      assert.match(await page.textContent('#modal-body'), /Present/);
      await shot(page, '20-archived-sample');
      await page.click('#modal .modal-head [data-action=close-modal]');
      // The still-open old sample stayed live and can be worked on
      await page.uncheck('#sm-form [name=includeArchive]');
      await page.fill('#sm-form [name=q]', 'Old cooler');
      await page.click('#sm-go');
      await page.waitForSelector('#sm-out tr[data-code]');
      await page.click('#sm-out tr[data-code]');
      await page.waitForSelector('#modal-body [data-a=reject]');
      assert.equal(await page.locator('#dt-archived').count(), 0);
      await page.click('#modal .modal-head [data-action=close-modal]');
      step('archive: reminder, check, archive, search archived years, read-only detail');
    }

    // ---- Viewer sees only read-only screens
    await page.click('#btn-out');
    await page.waitForSelector('#lg-user');
    await page.fill('#lg-user', 'admin');
    await page.fill('#lg-pass', 'AdminPass123');
    await page.click('#lg-btn');
    await page.waitForSelector('#nav button.active');

    // ---- Phone layout
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    phone.on('pageerror', (e) => errors.push('pageerror(phone): ' + e.message));
    await phone.goto(url);
    await phone.fill('#lg-user', 'admin');
    await phone.fill('#lg-pass', 'AdminPass123');
    await phone.click('#lg-btn');
    await phone.waitForSelector('#nav button.active');
    await phone.click('#nav button[data-view=booking]');
    await phone.waitForSelector('#bk-form');
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, 'no horizontal page scroll on phone (overflow ' + overflow + 'px)');
    await shot(phone, '11-phone-booking');
    for (const [view, sel, name] of [['dashboard', '.kpi .v', '32-phone-dashboard'], ['mis', '#mis-kind', '33-phone-mis']]) {
      await phone.click('#nav button[data-view=' + view + ']');
      await phone.waitForSelector(sel);
      await phone.waitForSelector('svg.chart');
      const ov = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(ov <= 0, view + ': no horizontal page scroll on phone (overflow ' + ov + 'px)');
      await shot(phone, name);
    }
    step('phone layout has no horizontal scroll (booking, dashboard, MIS)');

    assert.deepEqual(errors, [], 'no browser errors');
    console.log('\nUI walk-through passed.');
  } catch (e) {
    console.error('UI test failed:', e.message);
    console.error('Browser errors:', errors);
    await shot(page, 'zz-failure').catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
