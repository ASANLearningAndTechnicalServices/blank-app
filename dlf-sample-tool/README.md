# DLF Sample Tool

A Google Apps Script web app that replaces the "Booking DLF" spreadsheet. All data stays in a Google Sheet.
The app covers four areas:

- **Sample booking:** dropdowns throughout, several samples per visit, and a permanent sample code for each sample.
- **Results entry:** results are checked against the limits in the masters, then reviewed and approved.
- **Reports:** each approved sample prints as a test report in the lab's own format for its sample type, with its certificate number and whether it was sent to the DLF team recorded. There is also a register you can search and export.
- **Summaries:** daily, weekly, monthly, financial year, calendar year or a custom range, by location and sample type, with turnaround, failed samples and overdue samples.

Customers (e.g. a club's chef or manager) can have their own login. They see only their locations' completed samples and an MIS dashboard with charts (sections 2 and 4b).

Every screen opens with summary figures and charts. Every figure, bar, slice and table cell can be clicked to see the samples behind it (section 4b).

**Where things live:** the Google Sheet *is* the database. The app writes every booking and result to it and reads everything back from it. This repository only stores the code you paste into Apps Script; no data is ever written here.

**Masters** hold the lists the app uses: locations, sample types, categories, parameters, limits, packaging, units, staff and reject reasons. To add a location, sample type, parameter or limit, you add a row. You never edit code.

---

## 1. Install (about 10 minutes, once)

Use the Google account that should own the data. Everything stays in that account's Drive.

1. **Create the data sheet.** Make a new, empty Google Sheet, e.g. *DLF Sample Tool – Data*.
2. **Add the code: two pastes.** In that sheet, open **Extensions → Apps Script**.
   - Rename the project (top left), e.g. *DLF Sample Tool*.
   - Open [`dist/Code.gs`](dist/Code.gs) (on GitHub, the **Raw** button shows plain text). Select all and copy it, then replace *everything* in the editor's `Code.gs` with it.
   - Click **+ → HTML**, name it exactly `Index`, and replace its contents with [`dist/Index.html`](dist/Index.html).
   - Click **Save** 💾.
   - `dist/` is the same app as `src/`, merged into two files so there is less to paste. A test checks that the two stay identical. The multi-file `src/` version also works: paste `Code.gs`, `Lib.gs`, `Index`, `Styles`, `App` and `appsscript.json` instead.
3. **Run Setup.** Go back to the sheet and reload it. A **DLF Tool** menu appears after a few seconds. Choose **DLF Tool → Setup / repair tabs** and approve the permissions.
   - If Google shows "Google hasn't verified this app", choose **Advanced → Go to DLF Sample Tool (unsafe)**. This is normal for your own scripts.
   - Setup creates every tab and adds the generic masters: sample types Food/Water/Swab/Air Swab, parameters, packaging, units and water/swab categories.
   - It then shows a **temporary password for the user `admin`**. Write it down. You must change it at first sign-in.
4. **Import from the old sheet**, in this order:
   1. **DLF Tool → Import locations from old sheet.** Paste the ID of the old *Booking DLF* sheet (the long part of its URL). The import takes the latest name used for each location code (A, B, …) and splits it into *Company* and *Location Name*. Check the result in the `M_Locations` tab.
   2. **DLF Tool → Import past samples from old sheet.** Paste the same ID. Repeat until it reports nothing still to import (section 7).
5. **Deploy.** In the Apps Script editor, choose **Deploy → New deployment**. Click ⚙️ next to *Select type* and choose **Web app**.
   - *Execute as:* **Me**.
   - *Who has access:* **Anyone with Google account** if some users (e.g. sample collectors) sign in with their own email addresses outside fraclabs.org; **Anyone within fraclabs.org** if everyone has a fraclabs.org account. Either way, nobody gets in without a username (or email) and password created in **Users**.
     - A collector whose email is not a Google account can create a free Google account on that same email at accounts.google.com (choose "use my current email address instead"; no Gmail needed).
     - If your Google Workspace admin settings don't offer "Anyone with Google account", that option has to be allowed in the Admin console first. **Anyone** (no Google sign-in at all) also works; then the tool's own login is the only gate.
   - Click **Deploy** and copy the **Web app URL**. That URL is the tool. Bookmark it, or add it to phones' home screens.
6. **First sign-in.** Open the URL, sign in as `admin` with the temporary password and choose a new one. Then:
   - **Masters → Staff / Collectors:** add everyone who collects samples. They appear in "Collected by".
   - **Masters → Parameters & Limits:** enter your Pass/Fail limits (section 4).
   - **Users:** create a login for each person and give them roles. Each new user gets a one-time password to pass on.

Only share the data sheet with administrators. Everyone else uses the web app, which runs as the owner.

**Updating the code later** (users, passwords and data are not touched):

1. In the Apps Script editor, replace everything in `Code.gs` with the new [`dist/Code.gs`](dist/Code.gs), and everything in `Index` with the new [`dist/Index.html`](dist/Index.html). Click **Save** 💾.
2. **Deploy → Manage deployments → ✏️ (Edit) → Version: New version → Deploy.** The URL stays the same. Until you do this, people keep getting the old version.
3. Nothing else is needed for the app to work: new columns (such as *Locations* for customer logins, or *Certificate No* on samples) are added at the right-hand end of a tab the first time they are needed. People who are signed in stay signed in.
4. **Once, after the update that added printed test reports:** run **DLF Tool → Setup / repair tabs** in the sheet. It copies the report details from the Drive formats (units, specification texts, permissible limits, test methods, "Specification Followed") into **empty** cells of *Sample Types* and *Parameters & Limits*. It also adds pH and TDS for water, switched off. Nothing already filled in is changed (section 4).

A test (`tests/upgrade.test.js`) runs the first version you pasted, creates users and data with it, then switches to the current code on the same sheet. It checks that every row is unchanged, that everyone can still sign in with the same password, and that existing samples can still be finished.

**Speed.** Screens read only the columns and rows they need, and the dashboard, summaries, settings and lists are cached for 5–10 minutes (any change made in the app clears them at once). Searches don't start until you press **Search**. If you edit tabs directly in the sheet, the app may show the old values for up to 10 minutes. To apply them at once, use **DLF Tool → Refresh app after editing tabs by hand**.

---

## 2. Roles

| Role | Can do |
|---|---|
| **Booking** (sample entry & collection staff) | Only the **New Booking** tab: sample pickup and entry. They can sign in with their own email address, which doesn't have to be fraclabs.org (section 1, step 5). Combined with another role (e.g. Booking + Viewer), they can also edit samples still awaiting results and reject samples |
| **Analyst** | **Results Entry**: enter and correct results (until they are approved), reject samples |
| **Reviewer** | **Review**: results entered but not yet approved (**Show pending approvals**): approve (Pass/Fail), send back with a note, reject. Also searches and opens every previously approved report (**Approved reports** on the same screen) |
| **Reporting** | **Reports**: view all approved samples' test reports, see each in its format before printing, print (one or many), record the certificate number each was printed on, and mark reports as sent to the DLF team. Also sees Dashboard, Samples and Summary |
| **Viewer** | Dashboard, Samples and Summary; sees each approved sample's test report on screen |
| **Admin** | Everything, plus masters, users, settings, archiving, and reopening reported or rejected samples |
| **Customer** | Only their own locations' **completed** (Reported) samples, and the **MIS dashboard** of those locations (section 4b) |

A user can hold several staff roles. Every staff role except Booking-only can see the dashboard, samples and reports. These limits are enforced on the server, not only hidden on screen.

**Customer logins** are separate from staff: a Customer user has no other role. When creating one in **Users**, choose the locations they may see: *All*, or specific ones (at least one). A customer:

- sees samples only once they are **Reported**. Pending, in-review and rejected samples are not shown.
- sees each sample's details and its final Pass/Fail. **Result values** (e.g. Coliform: Present) appear once the report has been printed, i.e. a certificate number is recorded; samples imported from the old sheet count as printed. Customers never see the history, the test report itself, the certificate number or the staff Summary. The signed test report is still sent by the laboratory.
- can't book, edit, enter results or see other locations. The server enforces this, so it does not depend on what the screen hides.


## 3. Daily workflow

1. **New Booking:** choose the date, location, concerned person and collector, then add samples. Each sample needs a type, a category (if the type has categories), details, a **Sample Location**, quantity and packaging. Food also has batch, Mfg and Exp fields.
   - **Sample Location** is where exactly within the property the sample was taken, e.g. *Aralias kitchen – tap 2*. It is free text for now, is required for every new sample, and prints on the test report (under Sample Type).
   - **Save** creates the codes and a printable booking slip.
2. **Results Entry:** press **Show pending results** (or pick a sample type tab) to get a grid of pending samples with one column per parameter. The tabs show how many samples wait per type.
   - Counts are entered as qualifier (=, <, >), value and power of ten: `2.9 ×10^3`, `< 10`. Absent/Present results are dropdowns.
   - **Save filled rows** saves every row that has values. Rows with mistakes stay open, with the problem shown under the sample.
3. **Review:** press **Show pending approvals**. Results show the automatic Pass/Fail. Tick and **Approve selected**.
   - Changing an automatic result needs a reason.
   - "Needs decision" means at least one parameter has no limit, so the reviewer picks Pass or Fail.
   - **Send back** returns the sample to the analyst with a note.
   - If review is not wanted, set *Require Review = No* in Settings. The analyst's save then reports the result directly.
4. **Reports** (Reporting role): see section 4a.
5. **Samples** has **Show pending samples**: every sample not yet reported (awaiting results or review), whenever it was booked.

Every screen with a work list has a button for its pending items: **Show pending results** (Results Entry), **Show pending approvals** (Review), **Show reports pending printing** (Reports), **Show pending samples** (Samples). Nothing loads until you press one, so screens open quickly.

## 4a. Printed test reports (Reports tab)

Once a sample is reviewed and approved, it waits under **Reports → Show reports pending printing**, and the Reporting user's dashboard shows how many.

**To print one report:** press **Print** at the end of its row (or open the sample and press **Print report**). **To print several:** tick them (up to 50) and press **Preview & print selected**. Either way you first see each report in the format of its sample type, as in the Drive *Formats* folder:

1. The formats:
   - *Water*: Desirable Limit and Permissible Limit columns (IS 10500:2012).
   - *Food*: one "Specification(IFSA)" column.
   - *Swab* and *Air Swab*: one "Specification" column.
   - *Ice Cube* is a water category: its report has only the parameters tested for ice (no pH or TDS).
2. Check or edit the **Remarks** (filled in from the analyst's remarks), then press **Print**. Each report prints on its own A4 sheet in Times New Roman, with the top 3.5 cm left blank for the letterhead (the same margins as the Drive formats). Load the numbered report sheets first.
3. The screen then asks for the **certificate number** each report was printed on. Type the first one and press **Fill the rest in order** if the sheets were used in sequence. The same certificate number can't be recorded for two samples. Printing a report again records a reprint on the new number; the old number stays in the sample's history.
4. Later, under **Printed, not sent**, tick reports and press **Mark sent to DLF** with the date they were sent. **Mark not sent** undoes it.

**Where the rows come from.** The report lists the parameters actually tested for that sample, in the order of *Parameters & Limits*. If parameters are added, removed or switched off later, the reports follow automatically. The report texts come from the masters (section 4): *Unit*, *Report Limit*, *Permissible Limit* and *Test Method* for each parameter, and *Report Standard* and *Report Layout* for each sample type. The result values themselves always come from what was entered.

**On screen.** Opening an approved sample (from Samples, Reports or Review → Approved reports) shows the same report, with its certificate number and sent status. Only Reporting users (and Admins) see the Print buttons.

**Reopening** an approved sample (Admin) clears its certificate number and sent status, so the corrected report is printed again. The old numbers stay in the history. Samples imported from the old sheet were issued under the old process, so they are not listed as waiting to be printed. Customers never see reports.

## 4b. Dashboards, MIS and drill-down

**Click any figure.** Every headline figure, chart bar or slice, and table cell opens the **Samples** list with exactly the samples behind it. A trail at the top (e.g. *Dashboard › Failed · December 2026*) shows how you got there; click an earlier step to go back. Any filters that aren't on the Samples form (e.g. "Failed: Coliform Count" or a sample location) show as labels above it; **Clear these filters** removes them. Click a sample to see its details and test report. Opening Samples from the menu starts a fresh search.

**Dashboard** (staff): a **Today / This week / This month / This FY** switch.
- Six headline figures: booked, awaiting results, awaiting approval, reports to print (Reporting) or reports issued, overdue (with how many are due today), and pass rate.
- A chart of samples booked, passed and failed by day (by month for the FY).
- A *work in progress* table: stage × sample type.

**MIS** (staff tab; for customers it is their dashboard): a **This month / Last 3 months / This FY / Custom** switch. Staff can also pick a client (company) and location.
- **Headline figures:** samples tested (with % change vs the previous period of the same length), pass rate, failed, reports on time (with average days and late reports), locations covered, and repeat failures (the same sample location failing twice or more).
- **Charts:** monthly (or daily) trend with pass-rate line, share by sample type, pass rate by location (lowest first), failures by parameter, and turnaround days.
- **Tables:** location × sample type pass rates (green 98%+, amber 95–98%, red below), recent failures (which parameter failed), and the repeat-failure list.
- **Print / PDF** prints the dashboard.

The MIS counts completed (reported) samples by sampling date. Like the Summary, it is kept for 5 minutes after it is first opened, so repeat visits are quick.

**Look.** Text uses the Inter font, with headings and large figures in Plus Jakarta Sans. Both are free Google fonts that load automatically. Colours mean the same everywhere: green pass, red fail, amber pending / to print, sky blue awaiting results, violet awaiting approval. Printed test reports keep Times New Roman, as in the Drive formats.

## 4. Pass/Fail limits (Masters → Parameters & Limits)

Each row says that a sample type is tested for a parameter.

| Field | Meaning |
|---|---|
| Result Type | **Numeric**: a count entered as value × 10ⁿ. **Qualitative**: one of the *Options*, e.g. `Absent\|Present` |
| Limit Type | *(blank)* = not set yet, so the reviewer decides · **Max** · **Min** · **Range** (Min–Max) · **Allowed Values** (qualitative, e.g. `Absent`) · **Report Only** (shown on the report, not used for Pass/Fail) |
| Min / Max | Plain numbers: write `100000`, not `1×10^5` |
| Mandatory | The analyst must enter this result before saving |

How a sample is judged:

- **Pass:** every limit is met.
- **Fail:** any parameter fails.
- **Needs decision:** any parameter has no limit, or the reading can't be compared to the limit (e.g. `<100` against a Max of 10).

`<10` passes a Max of 10. `>300` fails a Max of 300.

Each result row keeps the limit that applied when it was saved. Changing a limit later does not change past results.

**Report columns** (used only for the printed test report, section 4a):

| Where | Field | Meaning |
|---|---|---|
| Sample Types | Report Standard | Shown as "Specification Followed" and in the limit column heading, e.g. `IS 10500:2012`, `IFSA`. Blank = not shown |
| Sample Types | Report Layout | *Specification* (one limit column) or *Desirable + Permissible* (two, as for water) |
| Parameters & Limits | Categories | Only for these categories, separated by `\|`, e.g. `Drinking Water\|RO Water`. Blank = every category. Results entry shows "n/a" for the others |
| Parameters & Limits | Report Limit | Text in the Specification / Desirable Limit column, e.g. `<10^6`, `Absent`, `6.5 - 8.5`. Blank = the Pass/Fail limit, or "-" |
| Parameters & Limits | Permissible Limit | Second limit column (Desirable + Permissible layout), e.g. `No relaxation` |
| Parameters & Limits | Test Method | Test method for this sample type. Blank = the parameter's Method |

To start testing pH and TDS in water, open them in *Parameters & Limits*, set **Active = Yes** (and Mandatory if they must always be entered) and their Pass/Fail limits.

**Adding things:**

- **New sample type:** add it in *Sample Types* with a short code, TAT days and defaults. Then add its rows in *Parameters & Limits*, and optional *Sample Categories*.
- **New parameter:** add it in *Parameters*, then link it to sample types in *Parameters & Limits*.
- **New location:** add it in *Locations*. The code becomes part of its sample codes.

Records are never deleted, so history stays intact. Set **Active = No** to remove something from the dropdowns.

## 5. Sample codes

The default is `DLF/{LOC}/{YYMMDD}/{TYPE}/{SEQ}`, e.g. `DLF/D/261113/WT/00001`:

- **Location code:** D.
- **Booking date, zero-padded:** 261113. It can't be misread the way the old codes could.
- **Sample-type code:** WT.
- **Running number:** 00001. It never repeats and isn't tied to a sheet row.

A booking also gets an ID such as `BK-261113-001`.

The template, number of digits and number reset (Never / Yearly / Monthly / Daily) are in **Settings**. Changes apply to new samples only. Location, sample type and date can't be edited after booking, because they're part of the code. Reject the sample and book it again instead.

## 6. Summaries (Summary tab)

**Choosing a period:**

- **Daily** shows one date.
- **Financial year** covers the April–March year (start month in **Settings → Financial Year Start Month**) of the date you pick, e.g. *FY 2026-27*.
- **Calendar year** covers January–December of the date you pick and shows a month-by-month table.
- **Weekly** runs Monday–Sunday and includes any date you pick in that week.
- **Monthly** covers the month of the date you pick.
- **Custom** takes any range up to one year.

**What it shows:**

- **Booking-based counts:** received, rejected, tested, pass, fail and pending for samples *booked* in the period. They are broken down by location × sample type, plus a day-by-day table (month-by-month for long periods).
- **Turnaround:** reports *issued* in the period, the share issued by the due date, and the average and longest TAT.
- **Lists:** failed samples, and samples overdue as of today.

Every figure in the Summary opens its samples (section 4b). Summaries can be printed or exported as CSV. The **Samples** screen exports the full register with one column per parameter.

## 7. Past data from the old "Booking DLF" sheet

The history import copies every row of the old **Booking Data** tab into `Samples` and its results into `Results`, so past summaries, registers and test reports work in the app.

- **Old codes are kept** (e.g. `LOC-K/2382/Food/1`). New bookings use the new format.
- **Results** are converted into the new structure. `2.9X10^3`, `2.9 x 10^3` and `2.9*10^3` all become `2.9 × 10³`. A handful of typos that can't be read as numbers are kept exactly as typed.
- **Status:**
  - *Rejected* in the old Remarks becomes Rejected.
  - A Pass/Fail value becomes Reported, with the old Pass/Fail as the final result.
  - No result becomes Booked, so pending samples can be finished in the new tool.
- **Booking ID:** imported samples get `OLD-yymmdd-<location>`, so a past day's report for a location can be printed.
- **Running it:** each run imports up to 4,000 samples (Apps Script runs are limited to 6 minutes). Run it again until it reports nothing remaining. Samples already imported are skipped, so re-running is always safe.

Tested against a copy of the real data:

- All 12,093 rows imported with no problems, plus all 28,335 result values.
- The 2026 figures match the old Summary tab: 3,130 samples, 3,054 Pass, 37 Fail, 39 pending.
- November 2026 matches the old Summary tab location by location.

**Switching over:**

1. Choose a day and stop new entries in the old Google Form (Responses → turn off "Accepting responses").
2. Run the history import one last time. It adds only rows not yet imported.
3. From then on, book and enter results only in the new tool.

Old codes are calculated from row numbers in the old sheet, so don't sort, insert or delete rows there between imports.

## 8. Archiving old years (Settings → Archive old years)

Previous years are rarely needed day to day, but every screen would otherwise keep reading them. Once a new financial year starts, an Admin moves the old year out of the way:

1. The **Dashboard** shows a reminder to Admins once there is something to archive.
2. **Settings → Archive old years → Check what would be archived** shows how many samples, result rows and history rows would move. It changes nothing.
3. **Archive now** moves them. Choose a quiet time: others saving work during the run are asked to try again a moment later.

**What moves:** samples booked before the start of the current financial year that are **finished** (Reported or Rejected), with their results and history. They go to the tabs `Samples Archive`, `Results Archive` and `Audit Archive` in the same spreadsheet. Samples still open stay live until they are finished, and move at the next archive run.

**What stays the same:**

- Nothing is deleted. Rows are copied to the archive, the copy is checked, and only then removed from the live tab.
- Summaries for archived periods give the same figures as before. A test compares them before and after archiving.
- Test reports of archived samples still open on screen (view only).
- **Samples** includes archived years when the *Booked from* date reaches back into them, or when *Include samples booked before…* is ticked.
- Archived samples open read-only. They can't be edited, rejected or reopened.
- Old codes are never reused.

**If the run is interrupted** (closed tab, time limit), nothing is lost. Press **Check** and **Archive now** again to finish; rows already copied are not copied twice.

In a test at your volume (about 12,100 samples over 2023–2026, about 10,000 of them booked before April 2026), archiving cut what most screens read by 3–6 times. For example, the dashboard goes from about 109,000 cells to about 19,000. Summaries that reach into archived years read the archive too, so they take as long as before.

## 9. Where the data lives

| Tab | Contents |
|---|---|
| `Samples` | One row per sample: booking details, status, auto/final result, who/when, sample location, and the printed report's certificate number, remarks and sent-to-DLF date |
| `Results` | One row per sample × parameter. Adding parameters never adds columns |
| `M_*` | Masters |
| `Settings` | Lab name, report text, code template, review on/off, time zone, etc. |
| `Users` (hidden) | Logins. Passwords are stored only as salted hashes |
| `Audit` | Every booking, edit, result, approval, rejection, reopening, archive run and master or settings change |
| `Samples Archive`, `Results Archive`, `Audit Archive` | Finished samples of past financial years, moved there by **Archive now** (section 8). Same columns as the live tabs |
| `Counters` (hidden) | Running numbers for codes |

Statuses are **Booked** (awaiting results), **Results Entered** (awaiting review), **Reported** and **Rejected**.

## 10. Notes and limits

- Google Sheets handles this volume comfortably. The old sheet averaged about 4,000 samples a year. Archiving each year (section 8) keeps the live tabs at about one year of data.
- Speed is measured in the tests by counting sheet reads and cells per screen at real volume (`tests/perf.test.js`, `node dev/perf.js`). These are counts, not Google timings: the first real run in Apps Script is the true check.
- If a browser blocks the CSV download inside the Apps Script page, use **Print → Save as PDF**, or open the data sheet.
- Sign-in lasts up to 6 hours of inactivity (Settings → Session Hours). Five wrong passwords lock the account for 15 minutes. An admin can reset any password from **Users**, or from **DLF Tool → Reset a user password** in the sheet.
- New codes start at 00001. Imported samples keep their old codes, and the two formats can't collide.
- A new tab in Google Sheets has room for 1,000 rows and 26 columns. The app adds rows and columns before every write that needs them (the Samples tab alone has 45 columns), and the tests run against tabs of that real size.
- Printing uses the browser's print dialog. Choose your printer, A4, and **Margins: Default** (the app sets the letterhead margins). Turning off "Headers and footers" in the dialog keeps the browser from printing the date and page address on the sheet.

## 11. Development

The `.gs` files run unchanged in Node against an in-memory imitation of the Apps Script services (`tests/gas-mock.js`).

```bash
npm test          # logic, server, upgrade-safety and speed-budget tests; checks dist/ matches src/
npm run bundle    # rebuild dist/ (the two-file paste version) after changing src/
npm run test:ui   # headless browser walk-through of the real UI (needs Playwright + Chromium)
npm run preview   # local preview with demo data at http://localhost:8787  (admin / AdminPass123)
node dev/perf.js  # sheet reads per screen with ~12,100 samples (add --archived to measure after archiving)
```

The mock imitates the parts of Sheets the app depends on: text-formatted cells, the leading-apostrophe text marker, and formula detection. It is not Google. Do a first real run in Apps Script before handing the app to users.
