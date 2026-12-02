# DLF Sample Tool

A Google Apps Script web app that replaces the "Booking DLF" spreadsheet. All data stays in a Google Sheet.
The app covers four areas:

- **Sample booking:** dropdowns throughout, several samples per visit, and a permanent sample code for each sample.
- **Results entry:** results are checked against the limits in the masters, then reviewed and approved.
- **Reports:** a register you can search and export, and a printable test report.
- **Summaries:** daily, weekly, monthly or a custom range, by location and sample type, with turnaround, failed samples and overdue samples.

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
   - *Who has access:* **Anyone within fraclabs.org**. Only signed-in fraclabs.org accounts can open it.
   - Click **Deploy** and copy the **Web app URL**. That URL is the tool. Bookmark it, or add it to phones' home screens.
6. **First sign-in.** Open the URL, sign in as `admin` with the temporary password and choose a new one. Then:
   - **Masters → Staff / Collectors:** add everyone who collects samples. They appear in "Collected by".
   - **Masters → Parameters & Limits:** enter your Pass/Fail limits (section 4).
   - **Users:** create a login for each person and give them roles. Each new user gets a one-time password to pass on.

Only share the data sheet with administrators. Everyone else uses the web app, which runs as the owner.

**Updating the code later:** paste the new `dist/` files, then use **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The URL stays the same.

If you edit master tabs directly in the sheet, the app picks up the changes within 10 minutes. To apply them at once, use **DLF Tool → Refresh app after editing tabs by hand**.

---

## 2. Roles

| Role | Can do |
|---|---|
| **Booking** | Create bookings, edit samples still awaiting results, reject samples |
| **Analyst** | Enter and correct results (until they are approved), reject samples |
| **Reviewer** | Approve results (Pass/Fail), send results back with a note, reject samples |
| **Viewer** | Dashboard, sample register, summaries and test reports |
| **Admin** | Everything, plus masters, users, settings, and reopening reported or rejected samples |

A user can hold several roles. Every role can see the dashboard, samples and reports.

## 3. Daily workflow

1. **New Booking:** choose the date, location, concerned person and collector, then add samples. Each sample needs a type, a category (if the type has categories), details, quantity and packaging. Food also has batch, Mfg and Exp fields.
   - **Save** creates the codes and a printable booking slip.
2. **Results Entry:** pick the sample type tab to get a grid of pending samples with one column per parameter.
   - Counts are entered as qualifier (=, <, >), value and power of ten: `2.9 ×10^3`, `< 10`. Absent/Present results are dropdowns.
   - **Save filled rows** saves every row that has values. Rows with mistakes stay open, with the problem shown under the sample.
3. **Review:** results show the automatic Pass/Fail. Tick and **Approve selected**.
   - Changing an automatic result needs a reason.
   - "Needs decision" means at least one parameter has no limit, so the reviewer picks Pass or Fail.
   - **Send back** returns the sample to the analyst with a note.
   - If review is not wanted, set *Require Review = No* in Settings. The analyst's save then reports the result directly.
4. **Reports → Test report:** print the report for a booking ID, or for a location and date. Use the browser's print dialog and choose "Save as PDF" for a PDF.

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

## 6. Summaries (Reports → Summary)

**Choosing a period:**

- **Daily** shows one date.
- **Yearly** covers the year of the date you pick and shows a month-by-month table.
- **Weekly** runs Monday–Sunday and includes any date you pick in that week.
- **Monthly** covers the month of the date you pick.
- **Custom** takes any range up to one year.

**What it shows:**

- **Booking-based counts:** received, rejected, tested, pass, fail and pending for samples *booked* in the period. They are broken down by location × sample type, plus a day-by-day table (month-by-month for long periods).
- **Turnaround:** reports *issued* in the period, the share issued by the due date, and the average and longest TAT.
- **Lists:** failed samples, and samples overdue as of today.

Summaries can be printed or exported as CSV. The **Samples** screen exports the full register with one column per parameter.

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

## 8. Where the data lives

| Tab | Contents |
|---|---|
| `Samples` | One row per sample: booking details, status, auto/final result, who/when |
| `Results` | One row per sample × parameter. Adding parameters never adds columns |
| `M_*` | Masters |
| `Settings` | Lab name, report text, code template, review on/off, time zone, etc. |
| `Users` (hidden) | Logins. Passwords are stored only as salted hashes |
| `Audit` | Every booking, edit, result, approval, rejection, reopening and master or settings change |
| `Counters` (hidden) | Running numbers for codes |

Statuses are **Booked** (awaiting results), **Results Entered** (awaiting review), **Reported** and **Rejected**.

## 9. Notes and limits

- Google Sheets handles this volume comfortably. The old sheet averaged about 4,000 samples a year. With the full history (about 12,000 samples and 28,000 result values), screens that read every sample, such as summaries and the register, may take a few seconds to load.
- If a browser blocks the CSV download inside the Apps Script page, use **Print → Save as PDF**, or open the data sheet.
- Sign-in lasts up to 6 hours of inactivity (Settings → Session Hours). Five wrong passwords lock the account for 15 minutes. An admin can reset any password from **Users**, or from **DLF Tool → Reset a user password** in the sheet.
- New codes start at 00001. Imported samples keep their old codes, and the two formats can't collide.

## 10. Development

The `.gs` files run unchanged in Node against an in-memory imitation of the Apps Script services (`tests/gas-mock.js`).

```bash
npm test          # logic + server end-to-end tests, and checks dist/ matches src/
npm run bundle    # rebuild dist/ (the two-file paste version) after changing src/
npm run test:ui   # headless browser walk-through of the real UI (needs Playwright + Chromium)
npm run preview   # local preview with demo data at http://localhost:8787  (admin / AdminPass123)
```

The mock imitates the parts of Sheets the app depends on: text-formatted cells, the leading-apostrophe text marker, and formula detection. It is not Google. Do a first real run in Apps Script before handing the app to users.
