// DLF Sample Tool — generated from src/Code.gs and src/Lib.gs. Do not edit here; edit src/ and run `npm run bundle`.

/**
 * Code.gs — server side of the DLF Sample Tool (Google Apps Script web app).
 *
 * All data lives in the spreadsheet this script is bound to. Run "DLF Tool → Setup"
 * from the spreadsheet menu once; it creates every tab, seeds the generic masters and
 * prints a temporary password for the first "admin" user.
 *
 * The browser talks to the server through one entry point: api(token, action, payloadJson).
 * Every action checks the user's session and role before it touches data.
 */

var APP_NAME = 'DLF Sample Tool';
var APP_VERSION = '1.0.0';
var ROLES = ['Admin', 'Booking', 'Analyst', 'Reviewer', 'Reporting', 'Viewer', 'Customer'];
/** A user whose only role is Booking sees the New Booking screen and nothing else. */
var BOOKING_ONLY_ACTIONS = ['init', 'logout', 'changePassword', 'createBooking'];
/** Customers see only reported samples of their own locations, without result values or reports. */
var CUSTOMER_ACTIONS = ['init', 'logout', 'changePassword', 'dashboard', 'register', 'getSample', 'mis'];
/** 'Results By' / 'Reviewed By' of samples imported from the old Booking DLF sheet. */
var LEGACY_USER = 'old sheet';
var STATUS = { BOOKED: 'Booked', ENTERED: 'Results Entered', REPORTED: 'Reported', REJECTED: 'Rejected' };

// --------------------------------------------------------------------------------------
// Sheet definitions. Columns not listed under `dates` are stored as plain text.
// New columns can be appended here later; Setup adds missing headers to existing tabs.
// --------------------------------------------------------------------------------------
var SHEETS = {
  Settings: { cols: ['Key', 'Value', 'Description'] },
  Users: {
    cols: ['Username', 'Full Name', 'Email', 'Roles', 'Active', 'Must Change Password', 'Password Hash', 'Salt', 'Last Login', 'Created At', 'Locations'],
    dates: { 'Last Login': 'datetime', 'Created At': 'datetime' }, hidden: true
  },
  M_Locations: { cols: ['Code', 'Location Name', 'Company', 'Address', 'Contact Person', 'Contact Mobile', 'Sort Order', 'Active'] },
  M_SampleTypes: { cols: ['Code', 'Name', 'TAT Days', 'Default Packaging', 'Default Quantity', 'Default Unit', 'Batch Details', 'Sort Order', 'Active', 'Report Standard', 'Report Layout'] },
  M_SampleCategories: { cols: ['Sample Type', 'Category', 'Sort Order', 'Active'] },
  M_Parameters: { cols: ['Code', 'Name', 'Method', 'Sort Order', 'Active'] },
  M_Specs: { cols: ['Sample Type', 'Parameter', 'Result Type', 'Options', 'Unit', 'Limit Type', 'Min', 'Max', 'Allowed Values', 'Mandatory', 'Sort Order', 'Active',
    'Categories', 'Report Limit', 'Permissible Limit', 'Test Method'] },
  M_Packaging: { cols: ['Name', 'Sort Order', 'Active'] },
  M_Units: { cols: ['Name', 'Sort Order', 'Active'] },
  M_Staff: { cols: ['Name', 'Role', 'Mobile', 'Email', 'Sort Order', 'Active'] },
  M_RejectReasons: { cols: ['Reason', 'Sort Order', 'Active'] },
  Samples: {
    cols: ['Sample Code', 'Booking ID', 'Booking Date', 'Location Code', 'Location Name', 'Company', 'Sample Type Code', 'Sample Type',
      'Category', 'Sample Details', 'Quantity', 'Unit', 'Packaging', 'Batch No', 'Mfg Date', 'Exp Date', 'Concerned Person', 'Mobile',
      'Collected By', 'Booking Remarks', 'Due Date', 'Status', 'Auto Result', 'Final Result', 'Override Reason', 'Result Remarks',
      'Results By', 'Results At', 'Reviewed By', 'Reviewed At', 'Reporting Date', 'Review Note', 'Reject Reason',
      'Created By', 'Created At', 'Updated By', 'Updated At', 'Result Summary',
      'Certificate No', 'Printed By', 'Printed At', 'Report Remarks', 'Sent To DLF', 'Sent On', 'Sent By', 'Sample Location'],
    dates: {
      'Booking Date': 'date', 'Mfg Date': 'date', 'Exp Date': 'date', 'Due Date': 'date', 'Reporting Date': 'date',
      'Results At': 'datetime', 'Reviewed At': 'datetime', 'Created At': 'datetime', 'Updated At': 'datetime',
      'Printed At': 'datetime', 'Sent On': 'date'
    }
  },
  Results: {
    cols: ['Sample Code', 'Parameter Code', 'Parameter', 'Qualifier', 'Value', 'Exponent', 'Text Result', 'Display', 'Numeric Value',
      'Unit', 'Limit', 'Result', 'Entered By', 'Entered At'],
    dates: { 'Entered At': 'datetime' }
  },
  Audit: { cols: ['Timestamp', 'User', 'Action', 'Sample Code', 'Details'], dates: { Timestamp: 'datetime' } },
  Counters: { cols: ['Key', 'Value'], hidden: true }
};

/** Finished samples from past financial years are moved to these tabs (same columns as the live tab). */
var ARCHIVE_TABS = { Samples: 'Samples Archive', Results: 'Results Archive', Audit: 'Audit Archive' };

/** Column definition for a tab, archive tabs included. */
function defOf_(name) {
  if (SHEETS[name]) return SHEETS[name];
  for (var k in ARCHIVE_TABS) if (ARCHIVE_TABS[k] === name) return SHEETS[k];
  return {};
}

/** Sample sheet header ↔ JS property names used by the browser. */
var SAMPLE_FIELDS = [
  ['code', 'Sample Code'], ['bookingId', 'Booking ID'], ['bookingDate', 'Booking Date'], ['locationCode', 'Location Code'],
  ['locationName', 'Location Name'], ['company', 'Company'], ['typeCode', 'Sample Type Code'], ['typeName', 'Sample Type'],
  ['category', 'Category'], ['details', 'Sample Details'], ['quantity', 'Quantity'], ['unit', 'Unit'], ['packaging', 'Packaging'],
  ['batchNo', 'Batch No'], ['mfgDate', 'Mfg Date'], ['expDate', 'Exp Date'], ['concernedPerson', 'Concerned Person'],
  ['mobile', 'Mobile'], ['collectedBy', 'Collected By'], ['bookingRemarks', 'Booking Remarks'], ['dueDate', 'Due Date'],
  ['status', 'Status'], ['autoResult', 'Auto Result'], ['finalResult', 'Final Result'], ['overrideReason', 'Override Reason'],
  ['resultRemarks', 'Result Remarks'], ['resultsBy', 'Results By'], ['resultsAt', 'Results At'], ['reviewedBy', 'Reviewed By'],
  ['reviewedAt', 'Reviewed At'], ['reportingDate', 'Reporting Date'], ['reviewNote', 'Review Note'], ['rejectReason', 'Reject Reason'],
  ['createdBy', 'Created By'], ['createdAt', 'Created At'], ['updatedBy', 'Updated By'], ['updatedAt', 'Updated At'],
  ['resultSummary', 'Result Summary'],
  // Printed test report: certificate (pre-printed report sheet) number, and whether it was sent to the DLF team
  ['certificateNo', 'Certificate No'], ['printedBy', 'Printed By'], ['printedAt', 'Printed At'], ['reportRemarks', 'Report Remarks'],
  ['sentToDlf', 'Sent To DLF'], ['sentOn', 'Sent On'], ['sentBy', 'Sent By'],
  // Where within the property the sample was taken, e.g. "Kitchen – tap 2 (near dishwasher)"
  ['sampleLocation', 'Sample Location']
];

// --------------------------------------------------------------------------------------
// Masters (editable from the Masters screen). `ref` fields must match an active record
// in another master; `key` fields identify a record and cannot be changed after creation.
// --------------------------------------------------------------------------------------
var CODE_PATTERN = '^[A-Z0-9]{1,6}$';
var MASTERS = {
  locations: {
    sheet: 'M_Locations', title: 'Locations', key: ['Code'], label: 'Location Name',
    fields: [
      { name: 'Code', type: 'text', required: true, pattern: CODE_PATTERN, help: 'Short code used inside sample codes (e.g. A). Cannot be changed later.' },
      { name: 'Location Name', type: 'text', required: true, help: 'Site / outlet name shown in dropdowns.' },
      { name: 'Company', type: 'text', help: 'Legal entity printed on reports.' },
      { name: 'Address', type: 'text' },
      { name: 'Contact Person', type: 'text', help: 'Pre-fills "Concerned Person" on new bookings.' },
      { name: 'Contact Mobile', type: 'text' },
      { name: 'Sort Order', type: 'number' },
      { name: 'Active', type: 'bool' }
    ]
  },
  sampleTypes: {
    sheet: 'M_SampleTypes', title: 'Sample Types', key: ['Code'], label: 'Name',
    fields: [
      { name: 'Code', type: 'text', required: true, pattern: CODE_PATTERN, help: 'Short code used inside sample codes (e.g. WT). Cannot be changed later.' },
      { name: 'Name', type: 'text', required: true },
      { name: 'TAT Days', type: 'number', required: true, min: 0, help: 'Report due date = booking date + TAT days.' },
      { name: 'Default Packaging', type: 'ref', ref: 'packaging' },
      { name: 'Default Quantity', type: 'number', min: 0 },
      { name: 'Default Unit', type: 'ref', ref: 'units' },
      { name: 'Batch Details', type: 'bool', help: 'Show Batch No / Mfg / Exp date fields when booking.' },
      { name: 'Sort Order', type: 'number' },
      { name: 'Active', type: 'bool' },
      { name: 'Report Standard', type: 'text', help: 'Printed test report: "Specification Followed" and the limit column heading, e.g. IS 10500:2012 or IFSA. Blank = not printed.' },
      { name: 'Report Layout', type: 'select', options: ['', 'Specification', 'Desirable + Permissible'],
        help: 'Printed test report columns. Specification (blank = this): one limit column. Desirable + Permissible: two limit columns, as in the Water format.' }
    ]
  },
  categories: {
    sheet: 'M_SampleCategories', title: 'Sample Categories', key: ['Sample Type', 'Category'], label: 'Category',
    fields: [
      { name: 'Sample Type', type: 'ref', ref: 'sampleTypes', required: true },
      { name: 'Category', type: 'text', required: true, help: 'Dropdown choice when booking (e.g. Drinking Water). If a sample type has categories, choosing one is required.' },
      { name: 'Sort Order', type: 'number' },
      { name: 'Active', type: 'bool' }
    ]
  },
  parameters: {
    sheet: 'M_Parameters', title: 'Parameters', key: ['Code'], label: 'Name',
    fields: [
      { name: 'Code', type: 'text', required: true, pattern: '^[A-Z0-9_]{1,12}$', help: 'Cannot be changed later.' },
      { name: 'Name', type: 'text', required: true },
      { name: 'Method', type: 'text', help: 'Test method / reference, printed on reports.' },
      { name: 'Sort Order', type: 'number' },
      { name: 'Active', type: 'bool' }
    ]
  },
  specs: {
    sheet: 'M_Specs', title: 'Parameters & Limits', key: ['Sample Type', 'Parameter'], label: 'Parameter',
    fields: [
      { name: 'Sample Type', type: 'ref', ref: 'sampleTypes', required: true },
      { name: 'Parameter', type: 'ref', ref: 'parameters', required: true },
      { name: 'Result Type', type: 'select', options: ['Numeric', 'Qualitative'], required: true, help: 'Numeric = count entered as value × 10ⁿ. Qualitative = pick from Options.' },
      { name: 'Options', type: 'text', help: 'Qualitative only: choices separated by | (e.g. Absent|Present).' },
      { name: 'Unit', type: 'text', help: 'e.g. cfu/g, cfu/ml, cfu/swab' },
      { name: 'Limit Type', type: 'select', options: ['', 'Max', 'Min', 'Range', 'Allowed Values', 'Report Only'], help: 'Blank = limit not set yet (reviewer decides Pass/Fail). Report Only = not used for Pass/Fail.' },
      { name: 'Min', type: 'number', help: 'For Min / Range limits. Use plain numbers (10000, not 1×10^4).' },
      { name: 'Max', type: 'number', help: 'For Max / Range limits.' },
      { name: 'Allowed Values', type: 'text', help: 'For "Allowed Values": passing choices separated by | (e.g. Absent).' },
      { name: 'Mandatory', type: 'bool', help: 'Result must be entered before saving.' },
      { name: 'Sort Order', type: 'number', help: 'Order of the rows in results entry and on the printed report.' },
      { name: 'Active', type: 'bool' },
      { name: 'Categories', type: 'text', help: 'Only for these categories of the sample type, separated by | (e.g. Drinking Water|RO Water). Blank = every category.' },
      { name: 'Report Limit', type: 'text', help: 'Printed report: text in the Specification / Desirable Limit column, e.g. <10^6, Absent, 6.5 - 8.5, Not Specified. Blank = the limit above, or "-".' },
      { name: 'Permissible Limit', type: 'text', help: 'Printed report, "Desirable + Permissible" layout only: e.g. No relaxation, Max 2000.' },
      { name: 'Test Method', type: 'text', help: 'Printed report: test method for this sample type, e.g. IS 15185:2016. Blank = the method in Parameters.' }
    ]
  },
  packaging: {
    sheet: 'M_Packaging', title: 'Packaging', key: ['Name'], label: 'Name',
    fields: [{ name: 'Name', type: 'text', required: true }, { name: 'Sort Order', type: 'number' }, { name: 'Active', type: 'bool' }]
  },
  units: {
    sheet: 'M_Units', title: 'Quantity Units', key: ['Name'], label: 'Name',
    fields: [{ name: 'Name', type: 'text', required: true }, { name: 'Sort Order', type: 'number' }, { name: 'Active', type: 'bool' }]
  },
  staff: {
    sheet: 'M_Staff', title: 'Staff / Collectors', key: ['Name'], label: 'Name',
    fields: [
      { name: 'Name', type: 'text', required: true, help: 'Appears in the "Collected By" dropdown. Cannot be changed later.' },
      { name: 'Role', type: 'select', options: ['Collector', 'Analyst', 'Reviewer', 'Other'] },
      { name: 'Mobile', type: 'text' },
      { name: 'Email', type: 'text' },
      { name: 'Sort Order', type: 'number' },
      { name: 'Active', type: 'bool' }
    ]
  },
  rejectReasons: {
    sheet: 'M_RejectReasons', title: 'Reject Reasons', key: ['Reason'], label: 'Reason',
    fields: [{ name: 'Reason', type: 'text', required: true }, { name: 'Sort Order', type: 'number' }, { name: 'Active', type: 'bool' }]
  }
};

// --------------------------------------------------------------------------------------
// Settings
// --------------------------------------------------------------------------------------
var SETTINGS = [
  { key: 'Lab Name', value: 'FRAC – Sample Testing', desc: 'Printed on reports and the app header.' },
  { key: 'Report Title', value: 'Microbiological Test Report', desc: 'Heading of the printable test report.' },
  { key: 'Report Footer', value: 'Results relate only to the samples tested.', desc: 'Note printed at the bottom of test reports.' },
  { key: 'Sample Code Template', value: 'DLF/{LOC}/{YYMMDD}/{TYPE}/{SEQ}', desc: 'Tokens: {LOC} {TYPE} {YYYY} {YY} {MM} {DD} {YYMMDD} {SEQ}. Affects new samples only.' },
  { key: 'Sequence Digits', value: '5', desc: 'Zero-padding of {SEQ}, e.g. 5 → 00001.' },
  { key: 'Sequence Reset', value: 'Never', desc: 'Never, Yearly, Monthly or Daily.' },
  { key: 'Require Review', value: 'Yes', desc: 'Yes = a Reviewer approves results before they are reported.' },
  { key: 'Max Backdate Days', value: '7', desc: 'How many days in the past a booking date may be.' },
  { key: 'Session Hours', value: '6', desc: 'Sign-in lasts this many hours of inactivity (max 6).' },
  { key: 'Financial Year Start Month', value: '4', desc: 'Month the financial year starts (4 = April). Used for yearly figures and archiving.' },
  { key: 'Timezone', value: 'Asia/Kolkata', desc: 'Used for dates in codes, due dates and reports.' },
  { key: 'Legacy Spreadsheet ID', value: '', desc: 'Optional: ID of the old "Booking DLF" sheet (the long part of its URL), used to import locations and past samples.' }
];

// ======================================================================================
// Web app entry points
// ======================================================================================
function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle(APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/**
 * Single RPC entry point used by the browser.
 * Returns a JSON string: { ok: true, data } or { ok: false, error }.
 */
function api(token, action, payloadJson) {
  try {
    var payload = payloadJson ? JSON.parse(payloadJson) : {};
    resetRequestCache_();
    if (action === 'login') return reply_(true, login_(payload));
    if (action === 'publicInfo') return reply_(true, { appName: APP_NAME, version: APP_VERSION, labName: setting_('Lab Name') });
    var def = ACTIONS[action];
    if (!def) throw new Error('Unknown action: ' + action);
    var user = requireSession_(token);
    if (user.mustChange && ['init', 'changePassword', 'logout'].indexOf(action) < 0) {
      throw new Error('Please change your password first.');
    }
    if (isCustomer_(user) && CUSTOMER_ACTIONS.indexOf(action) < 0) {
      throw new Error('Your role does not allow this.');
    }
    if (bookingOnly_(user) && BOOKING_ONLY_ACTIONS.indexOf(action) < 0) {
      throw new Error('Your role does not allow this (Booking users only book samples).');
    }
    if (def.roles && !hasRole_(user, def.roles)) {
      throw new Error('Your role does not allow this (' + def.roles.join(' / ') + ' only).');
    }
    return reply_(true, def.fn(payload, user, token));
  } catch (e) {
    console.error(action + ': ' + (e && e.stack ? e.stack : e));
    return reply_(false, null, e && e.message ? e.message : String(e));
  }
}

function reply_(ok, data, error) {
  return JSON.stringify(ok ? { ok: true, data: data } : { ok: false, error: error });
}

var ACTIONS = {
  init: { roles: null, fn: actInit_ },
  logout: { roles: null, fn: actLogout_ },
  changePassword: { roles: null, fn: actChangePassword_ },
  dashboard: { roles: null, fn: actDashboard_ },
  createBooking: { roles: ['Booking'], fn: actCreateBooking_ },
  listSamples: { roles: null, fn: actListSamples_ },
  getSample: { roles: null, fn: actGetSample_ },
  updateSample: { roles: ['Booking'], fn: actUpdateSample_ },
  rejectSample: { roles: ['Booking', 'Analyst', 'Reviewer'], fn: actRejectSample_ },
  pendingResults: { roles: ['Analyst'], fn: actPendingResults_ },
  saveResults: { roles: ['Analyst'], fn: actSaveResults_ },
  pendingReview: { roles: ['Reviewer'], fn: actPendingReview_ },
  approve: { roles: ['Reviewer'], fn: actApprove_ },
  sendBack: { roles: ['Reviewer'], fn: actSendBack_ },
  reopen: { roles: ['Admin'], fn: actReopen_ },
  summary: { roles: null, fn: actSummary_ },
  register: { roles: null, fn: actRegister_ },
  testReport: { roles: null, fn: actTestReport_ },
  masterList: { roles: ['Admin'], fn: actMasterList_ },
  masterSave: { roles: ['Admin'], fn: actMasterSave_ },
  userList: { roles: ['Admin'], fn: actUserList_ },
  userSave: { roles: ['Admin'], fn: actUserSave_ },
  userResetPassword: { roles: ['Admin'], fn: actUserResetPassword_ },
  settingsGet: { roles: ['Admin'], fn: actSettingsGet_ },
  settingsSave: { roles: ['Admin'], fn: actSettingsSave_ },
  importLegacyLocations: { roles: ['Admin'], fn: actImportLegacyLocations_ },
  importLegacyHistory: { roles: ['Admin'], fn: actImportLegacyHistory_ },
  printQueue: { roles: ['Reporting', 'Reviewer'], fn: actPrintQueue_ },
  mis: { roles: null, fn: actMis_ },
  reportData: { roles: ['Reporting', 'Reviewer', 'Analyst', 'Viewer'], fn: actReportData_ },
  recordPrint: { roles: ['Reporting'], fn: actRecordPrint_ },
  markSent: { roles: ['Reporting'], fn: actMarkSent_ },
  archivePreview: { roles: ['Admin'], fn: actArchivePreview_ },
  archiveRun: { roles: ['Admin'], fn: actArchiveRun_ }
};

// ======================================================================================
// Spreadsheet menu + setup
// ======================================================================================
function onOpen() {
  SpreadsheetApp.getUi().createMenu('DLF Tool')
    .addItem('Setup / repair tabs', 'setup')
    .addItem('Reset a user password', 'menuResetPassword')
    .addItem('Import locations from old sheet', 'menuImportLegacy')
    .addItem('Import past samples from old sheet', 'menuImportHistory')
    .addItem('Refresh app after editing tabs by hand', 'menuRefresh')
    .addToUi();
}

/** Creates/repairs all tabs, seeds generic masters, creates the first admin. Safe to re-run. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Run Setup from the spreadsheet (DLF Tool → Setup), not from a standalone script.');
  var props = PropertiesService.getScriptProperties();
  props.setProperty('SPREADSHEET_ID', ss.getId());
  if (!props.getProperty('PEPPER')) props.setProperty('PEPPER', Utilities.getUuid() + Utilities.getUuid());
  resetRequestCache_();

  Object.keys(SHEETS).forEach(function (name) { ensureSheet_(ss, name); });

  // Settings: add any missing keys, keep existing values.
  var existing = {};
  readTable_('Settings').rows.forEach(function (r) { existing[r.Key] = true; });
  var add = SETTINGS.filter(function (s) { return !existing[s.key]; })
    .map(function (s) { return { Key: s.key, Value: s.value, Description: s.desc }; });
  if (add.length) appendRows_('Settings', add);
  resetRequestCache_();
  try { ss.setSpreadsheetTimeZone(tz_()); } catch (e) { /* invalid tz falls back to sheet tz */ }

  seedMasters_();
  var lines = ['Setup complete.'];
  var rd = fillReportDefaults_();
  if (rd.filled || rd.added.length) {
    lines.push('Report formats: filled ' + rd.filled + ' empty cell(s) in Sample Types / Parameters & Limits' +
      (rd.added.length ? '; added ' + rd.added.join(', ') : '') + '. Nothing already filled in was changed.');
  }

  var legacyId = setting_('Legacy Spreadsheet ID');
  if (legacyId && !readTable_('M_Locations').rows.length) {
    try {
      var res = importLegacyLocations_(legacyId);
      lines.push('Imported ' + res.added.length + ' locations from the old sheet.');
    } catch (e) {
      lines.push('Could not import locations: ' + e.message);
    }
  }

  if (!readTable_('Users').rows.length) {
    var pwd = tempPassword_();
    createUser_({ username: 'admin', fullName: 'Administrator', email: '', roles: ['Admin'], active: true }, pwd);
    lines.push('First user created → username: admin   temporary password: ' + pwd);
    lines.push('You will be asked to change it at first sign-in.');
  }
  bumpMasters_();
  var dflt = ss.getSheetByName('Sheet1');
  if (dflt && dflt.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(dflt);
  lines.push('Next: Deploy → New deployment → Web app (see README).');
  notify_(lines.join('\n'));
  return lines.join('\n');
}

function menuResetPassword() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Reset password', 'Username:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var pwd = resetPassword_(r.getResponseText(), 'menu');
  ui.alert('Temporary password for ' + r.getResponseText().trim().toLowerCase() + ':\n\n' + pwd + '\n\nThe user must change it at next sign-in.');
}

function menuRefresh() {
  bumpMasters_();
  ['DATA_VERSION', 'USERS_VERSION', 'SETTINGS_VERSION'].forEach(bump_);
  notify_('Done. The app will use the current master tabs from now on.');
}

function menuImportHistory() {
  var ui = SpreadsheetApp.getUi();
  var id = setting_('Legacy Spreadsheet ID');
  if (!id) {
    var r = ui.prompt('Import past samples', 'Spreadsheet ID of the old "Booking DLF" sheet:', ui.ButtonSet.OK_CANCEL);
    if (r.getSelectedButton() !== ui.Button.OK) return;
    id = r.getResponseText().trim();
  }
  resetRequestCache_();
  var res = withLock_(function () { return importLegacyHistory_(id, 'menu'); });
  ui.alert(historyMessage_(res));
}

function historyMessage_(res) {
  var lines = ['Imported ' + res.imported + ' sample(s) and ' + res.results + ' result value(s) in this run.',
    'Already present (skipped): ' + res.existing + '.', 'Still to import: ' + res.remaining + '.'];
  if (res.remaining) lines.push('Run the import again to continue.');
  if (res.problems.length) lines.push('', 'Rows not imported (' + res.problems.length + '):', res.problems.slice(0, 15).join('\n') + (res.problems.length > 15 ? '\n…' : ''));
  return lines.join('\n');
}

function menuImportLegacy() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Import locations', 'Spreadsheet ID of the old "Booking DLF" sheet:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  resetRequestCache_();
  var res = importLegacyLocations_(r.getResponseText().trim());
  ui.alert('Added ' + res.added.length + ' location(s). Already present: ' + res.skipped.length + '.');
}

function notify_(msg) {
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* run from the editor: see the execution log */ }
}

/** Makes sure the tab's grid reaches lastRow × lastCol (a new tab is only 1,000 rows × 26 columns). */
function room_(sh, lastRow, lastCol) {
  var mr = sh.getMaxRows();
  if (lastRow > mr) sh.insertRowsAfter(mr, lastRow - mr);
  var mc = sh.getMaxColumns();
  if (lastCol > mc) sh.insertColumnsAfter(mc, lastCol - mc);
}

/** Adds any of `cols` missing from the header row (at the end, never moving existing columns). Returns the headers. */
function addMissingHeaders_(sh, headers, cols) {
  var missing = cols.filter(function (c) { return c && headers.indexOf(c) < 0; });
  if (!missing.length) return headers;
  room_(sh, 1, headers.length + missing.length);
  sh.getRange(1, headers.length + 1, 1, missing.length).setValues([missing]);
  sh.getRange(1, 1, 1, headers.length + missing.length).setFontWeight('bold').setBackground('#e8eef7');
  return headers.concat(missing);
}

function ensureSheet_(ss, name) {
  var def = SHEETS[name];
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  var lastCol = sh.getLastColumn();
  var headers = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
  headers = addMissingHeaders_(sh, headers, def.cols);
  if (REQ_.info) delete REQ_.info[name];
  sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e8eef7');
  sh.setFrozenRows(1);
  if (def.hidden) sh.hideSheet();
  return sh;
}

function seedMasters_() {
  var seeds = {
    M_Packaging: ['Sampling Nasco Bag', 'Plastic Container', 'Swab', 'Container', 'Paper Bag', 'Not Applicable']
      .map(function (n, i) { return { Name: n, 'Sort Order': i + 1, Active: 'Yes' }; }),
    M_Units: ['g', 'kg', 'ml', 'L', 'unit']
      .map(function (n, i) { return { Name: n, 'Sort Order': i + 1, Active: 'Yes' }; }),
    M_SampleTypes: [
      { Code: 'FD', Name: 'Food', 'TAT Days': 5, 'Default Packaging': 'Sampling Nasco Bag', 'Default Quantity': 150, 'Default Unit': 'g', 'Batch Details': 'Yes', 'Sort Order': 1, Active: 'Yes' },
      { Code: 'WT', Name: 'Water', 'TAT Days': 5, 'Default Packaging': 'Plastic Container', 'Default Quantity': 250, 'Default Unit': 'ml', 'Batch Details': 'No', 'Sort Order': 2, Active: 'Yes' },
      { Code: 'SW', Name: 'Swab', 'TAT Days': 5, 'Default Packaging': 'Swab', 'Default Quantity': 1, 'Default Unit': 'unit', 'Batch Details': 'No', 'Sort Order': 3, Active: 'Yes' },
      { Code: 'AS', Name: 'Air Swab', 'TAT Days': 5, 'Default Packaging': 'Swab', 'Default Quantity': 1, 'Default Unit': 'unit', 'Batch Details': 'No', 'Sort Order': 4, Active: 'Yes' }
    ],
    M_SampleCategories: [
      ['WT', 'Drinking Water'], ['WT', 'Tap Water'], ['WT', 'RO Water'], ['WT', 'Cooking Water'], ['WT', 'Dishwashing Water'],
      ['WT', 'Hand Wash Water'], ['WT', 'Ice Cube'], ['SW', 'Hand Swab'], ['SW', 'Equipment Swab']
    ].map(function (c, i) { return { 'Sample Type': c[0], Category: c[1], 'Sort Order': i + 1, Active: 'Yes' }; }),
    M_Parameters: [
      { Code: 'TPC', Name: 'Total Plate Count', 'Sort Order': 1, Active: 'Yes' },
      { Code: 'COLI', Name: 'Coliform Count', 'Sort Order': 2, Active: 'Yes' },
      { Code: 'ECOLI', Name: 'E. coli', 'Sort Order': 3, Active: 'Yes' },
      { Code: 'YM', Name: 'Yeast & Mould Count', 'Sort Order': 4, Active: 'Yes' }
    ],
    // Limits are intentionally left blank ("Not set"): enter them in Masters → Parameters & Limits.
    M_Specs: [
      ['FD', 'TPC', 'Numeric'], ['FD', 'COLI', 'Numeric'], ['FD', 'ECOLI', 'Qualitative'], ['FD', 'YM', 'Numeric'],
      ['WT', 'COLI', 'Qualitative'], ['WT', 'ECOLI', 'Qualitative'],
      ['SW', 'COLI', 'Numeric'], ['SW', 'ECOLI', 'Qualitative'],
      ['AS', 'TPC', 'Numeric']
    ].map(function (s, i) {
      return {
        'Sample Type': s[0], Parameter: s[1], 'Result Type': s[2], Options: s[2] === 'Qualitative' ? 'Absent|Present' : '',
        Unit: '', 'Limit Type': '', Min: '', Max: '', 'Allowed Values': '', Mandatory: 'Yes', 'Sort Order': i + 1, Active: 'Yes'
      };
    }),
    M_RejectReasons: ['Insufficient quantity', 'Container damaged / leaking', 'Improper labelling', 'Received after holding time', 'Other']
      .map(function (n, i) { return { Reason: n, 'Sort Order': i + 1, Active: 'Yes' }; })
  };
  Object.keys(seeds).forEach(function (name) {
    if (!readTable_(name).rows.length) appendRows_(name, seeds[name]);
  });
}

// ======================================================================================
// Storage layer
// ======================================================================================
var REQ_ = {};
function resetRequestCache_() { REQ_ = {}; }

/** All script properties, read once per request. */
function props_() {
  if (!REQ_.props) REQ_.props = PropertiesService.getScriptProperties().getProperties() || {};
  return REQ_.props;
}

function version_(key) {
  return props_()[key] || '0';
}

/** Cache keys include a version that is bumped whenever the underlying tab is written. */
function bump_(key) {
  var p = PropertiesService.getScriptProperties();
  var v = String(Number(p.getProperty(key) || '0') + 1);
  p.setProperty(key, v);
  props_()[key] = v;
}

/** JSON value from the script cache, or computed and stored (if small enough). */
function cached_(key, seconds, compute) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);
  var value = compute();
  var json = JSON.stringify(value);
  if (json.length < 95000) cache.put(key, json, seconds);
  return value;
}

var VERSIONED_TABS = { Samples: 'DATA_VERSION', Results: 'DATA_VERSION', 'Samples Archive': 'DATA_VERSION', 'Results Archive': 'DATA_VERSION',
  Users: 'USERS_VERSION', Settings: 'SETTINGS_VERSION' };

/** Called after every write to a tab: drops this request's copies and invalidates cached summaries. */
function changed_(name) {
  dropTableCache_(name);
  if (name === 'Settings') REQ_.settings = null;
  if (VERSIONED_TABS[name]) bump_(VERSIONED_TABS[name]);
}

function dropTableCache_(name) {
  if (REQ_.info) delete REQ_.info[name];
  if (name === ARCHIVE_TABS.Samples || name === ARCHIVE_TABS.Results) { REQ_.sidx = null; REQ_.arowOf = null; REQ_.aresRows = null; }
  if (name === 'Samples') { REQ_.samples = null; REQ_.sidx = null; REQ_.rowOf = null; }
  if (name === 'Results') { REQ_.results = null; REQ_.resRows = null; }
}

/** Everything read from Samples/Results in this request is re-read (used when the write lock is taken). */
function dropDataCache_() {
  dropTableCache_('Samples');
  dropTableCache_('Results');
  dropTableCache_(ARCHIVE_TABS.Samples);
  dropTableCache_(ARCHIVE_TABS.Results);
}

function ss_() {
  if (REQ_.ss) return REQ_.ss;
  var id = props_().SPREADSHEET_ID;
  REQ_.ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  if (!REQ_.ss) throw new Error('Spreadsheet not found. Run DLF Tool → Setup from the spreadsheet.');
  return REQ_.ss;
}

function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new Error('Tab "' + name + '" is missing. Run DLF Tool → Setup in the spreadsheet.');
  return sh;
}

function headers_(sh) {
  var lastCol = sh.getLastColumn();
  if (!lastCol) return [];
  return sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h).trim(); });
}

function isDate_(v) {
  return Object.prototype.toString.call(v) === '[object Date]';
}

function cellToValue_(v, type, tz) {
  if (v === null || v === undefined || v === '') return '';
  if (isDate_(v)) {
    var t = v.getTime();
    if (isNaN(t)) return '';
    // Utilities.formatDate is slow; the same dates repeat thousands of times, so remember each one.
    var memo = REQ_.dates || (REQ_.dates = {});
    var key = (type === 'datetime' ? 't' : 'd') + t + tz;
    var out = memo[key];
    if (out === undefined) out = memo[key] = Utilities.formatDate(v, tz, type === 'datetime' ? 'yyyy-MM-dd HH:mm' : 'yyyy-MM-dd');
    return out;
  }
  var s = String(v).trim();
  if (/^'[=+\-@]/.test(s)) s = s.slice(1); // formula guard added on write
  if (type && s) {
    var m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/.exec(s); // dd/mm/yyyy typed by hand
    if (m) {
      var iso = m[3] + '-' + Lib.pad(+m[2], 2) + '-' + Lib.pad(+m[1], 2);
      return type === 'datetime' ? iso + ' ' + Lib.pad(+(m[4] || 0), 2) + ':' + (m[5] || '00') : iso;
    }
  }
  return s;
}

function valueToCell_(v, type, tz) {
  if (v === null || v === undefined) return '';
  if (type) {
    var s = String(v).trim();
    if (!s) return '';
    if (type === 'date' && Lib.isIsoDate(s.slice(0, 10))) return Utilities.parseDate(s.slice(0, 10), tz, 'yyyy-MM-dd');
    if (type === 'datetime' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) return Utilities.parseDate(s.slice(0, 16), tz, 'yyyy-MM-dd HH:mm');
    return s;
  }
  var t = typeof v === 'number' ? String(v) : String(v);
  // Never let user text become a formula.
  if (/^[=+\-@]/.test(t) && Lib.toNumber(t) === null) t = "'" + t;
  return t;
}

function formatFor_(type) {
  if (type === 'date') return 'dd/mm/yyyy';
  if (type === 'datetime') return 'dd/mm/yyyy hh:mm';
  return '@';
}

/** Reads a whole tab as objects keyed by header. Each object gets _row (sheet row number). */
function readTable_(name) {
  var def = defOf_(name);
  var sh = sheet_(name);
  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  var out = { headers: [], rows: [] };
  if (lastRow < 1 || lastCol < 1) return out;
  var values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0].map(function (h) { return String(h).trim(); });
  var tz = tz_();
  out.headers = headers;
  for (var r = 1; r < values.length; r++) {
    var obj = rowToObj_(headers, values[r], def, tz, r + 1);
    if (obj) out.rows.push(obj);
  }
  return out;
}

/** One sheet row → object keyed by header, or null for a blank row. */
function rowToObj_(headers, row, def, tz, rowNumber) {
  var blank = true;
  for (var c = 0; c < row.length; c++) if (row[c] !== '' && row[c] !== null) { blank = false; break; }
  if (blank) return null;
  var obj = { _row: rowNumber };
  for (var k = 0; k < headers.length; k++) {
    if (headers[k]) obj[headers[k]] = cellToValue_(row[k], def.dates && def.dates[headers[k]], tz);
  }
  return obj;
}

/** Sheet, headers and last row of a tab, looked up once per request. */
function info_(name) {
  REQ_.info = REQ_.info || {};
  var i = REQ_.info[name];
  if (!i) {
    var sh = sheet_(name);
    i = REQ_.info[name] = { sh: sh, headers: headers_(sh), lastRow: sh.getLastRow() };
  }
  return i;
}

/**
 * Reads only the named columns (by header) of a tab, for all data rows (or firstRow..lastRow). Neighbouring columns are
 * fetched together. Returns objects with _row; rows where every read column is empty are skipped.
 */
function readColumns_(name, wanted, firstRow, lastRow) {
  var info = info_(name), def = defOf_(name), tz = tz_();
  var first = Math.max(2, firstRow || 2), last = Math.min(info.lastRow, lastRow || info.lastRow);
  if (last < first) return [];
  var idx = [];
  wanted.forEach(function (h) { var i = info.headers.indexOf(h); if (i >= 0 && idx.indexOf(i) < 0) idx.push(i); });
  idx.sort(function (a, b) { return a - b; });
  var n = last - first + 1, objs = [], keep = [];
  for (var r = 0; r < n; r++) { objs.push({ _row: first + r }); keep.push(false); }
  var s = 0;
  while (s < idx.length) {
    var e = s;
    while (e + 1 < idx.length && idx[e + 1] - idx[e] <= 3) e++;
    var c0 = idx[s], c1 = idx[e];
    var vals = info.sh.getRange(first, c0 + 1, n, c1 - c0 + 1).getValues();
    for (var r2 = 0; r2 < n; r2++) {
      var row = vals[r2], obj = objs[r2];
      for (var k = s; k <= e; k++) {
        var h = info.headers[idx[k]], v = row[idx[k] - c0];
        if (v !== '' && v !== null) keep[r2] = true;
        obj[h] = cellToValue_(v, def.dates && def.dates[h], tz);
      }
    }
    s = e + 1;
  }
  return objs.filter(function (o, r) { return keep[r]; });
}

/** Full rows for the given sheet row numbers, read in as few blocks as practical. Returns { row: object }. */
function readRows_(name, rowNumbers) {
  var info = info_(name), def = defOf_(name), tz = tz_();
  var seen = {}, rows = [];
  rowNumbers.forEach(function (r) { if (r >= 2 && r <= info.lastRow && !seen[r]) { seen[r] = true; rows.push(r); } });
  rows.sort(function (a, b) { return a - b; });
  var out = {}, width = info.headers.length, i = 0;
  if (!width) return out;
  // Each read has a fixed cost, so rows close together are fetched in one block (gap worth ~6,000 cells).
  var gap = Math.max(25, Math.floor(6000 / width));
  while (i < rows.length) {
    var j = i;
    while (j + 1 < rows.length && rows[j + 1] - rows[j] <= gap) j++;
    var a = rows[i], vals = info.sh.getRange(a, 1, rows[j] - a + 1, width).getValues();
    for (var k = i; k <= j; k++) {
      var o = rowToObj_(info.headers, vals[rows[k] - a], def, tz, rows[k]);
      if (o) out[rows[k]] = o;
    }
    i = j + 1;
  }
  return out;
}

function rowArrays_(name, headers, objs) {
  var def = defOf_(name);
  var tz = tz_();
  var values = [], formats = [];
  objs.forEach(function (o) {
    var row = [], fmt = [];
    headers.forEach(function (h) {
      var type = def.dates && def.dates[h];
      row.push(valueToCell_(o[h], type, tz));
      fmt.push(formatFor_(type));
    });
    values.push(row);
    formats.push(fmt);
  });
  return { values: values, formats: formats };
}

/** Header row for a write: columns added in a newer version are created first, so no value is ever dropped. */
function writeHeaders_(name, sh) {
  var headers = headers_(sh);
  var def = defOf_(name);
  var out = def && def.cols ? addMissingHeaders_(sh, headers, def.cols) : headers;
  if (out.length !== headers.length && REQ_.info) delete REQ_.info[name];
  return out;
}

function appendRows_(name, objs) {
  if (!objs.length) return;
  var sh = sheet_(name);
  var headers = writeHeaders_(name, sh);
  var start = sh.getLastRow() + 1;
  room_(sh, start + objs.length - 1, headers.length);
  var a = rowArrays_(name, headers, objs);
  var range = sh.getRange(start, 1, objs.length, headers.length);
  range.setNumberFormats(a.formats);
  range.setValues(a.values);
  changed_(name);
}

/** Rewrites full rows; each object must carry _row and every column value. Adjacent rows are written together. */
function updateRows_(name, objs) {
  if (!objs.length) return;
  var sh = sheet_(name);
  var headers = writeHeaders_(name, sh);
  var sorted = objs.slice().sort(function (a, b) { return a._row - b._row; });
  var i = 0;
  while (i < sorted.length) {
    var j = i;
    while (j + 1 < sorted.length && sorted[j + 1]._row === sorted[j]._row + 1) j++;
    var block = sorted.slice(i, j + 1);
    var a = rowArrays_(name, headers, block);
    var range = sh.getRange(block[0]._row, 1, block.length, headers.length);
    range.setNumberFormats(a.formats);
    range.setValues(a.values);
    i = j + 1;
  }
  changed_(name);
}

/** Deletes the given sheet rows (row numbers), bottom-up in contiguous blocks. */
function deleteRows_(name, rowNumbers) {
  if (!rowNumbers.length) return;
  var sh = sheet_(name);
  var rows = rowNumbers.slice().sort(function (a, b) { return b - a; });
  var i = 0;
  while (i < rows.length) {
    var end = rows[i], start = end;
    while (i + 1 < rows.length && rows[i + 1] === start - 1) { i++; start = rows[i]; }
    safeDeleteRows_(sh, start, end - start + 1);
    i++;
  }
  changed_(name);
}

/** Sheets refuses to delete every row below the header, so keep one spare empty row at the bottom. */
function safeDeleteRows_(sh, start, count) {
  if (count <= 0) return;
  if (sh.getMaxRows() - count <= 1) sh.insertRowAfter(sh.getMaxRows());
  sh.deleteRows(start, count);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('The system is busy saving other work. Please try again in a moment.');
  dropDataCache_(); // read the latest rows once we hold the lock
  try {
    var out = fn();
    SpreadsheetApp.flush();
    return out;
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------- settings
function settingsMap_() {
  if (REQ_.settings) return REQ_.settings;
  var key = 'settings:' + version_('SETTINGS_VERSION') + ':' + (props_().SPREADSHEET_ID || '');
  var hit = CacheService.getScriptCache().get(key);
  if (hit) { REQ_.settings = JSON.parse(hit); return REQ_.settings; }
  var map = {}, fromSheet = false;
  SETTINGS.forEach(function (s) { map[s.key] = s.value; });
  try {
    readTableRaw_('Settings').forEach(function (r) { if (r[0]) map[String(r[0]).trim()] = String(r[1] === null ? '' : r[1]).trim(); });
    fromSheet = true;
  } catch (e) { /* before setup */ }
  if (fromSheet) CacheService.getScriptCache().put(key, JSON.stringify(map), 600);
  REQ_.settings = map;
  return map;
}

/** Settings are read without the date logic (tz depends on settings). */
function readTableRaw_(name) {
  var sh = sheet_(name);
  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (lastRow < 2) return [];
  return sh.getRange(2, 1, lastRow - 1, lastCol).getValues();
}

function setting_(key) {
  var v = settingsMap_()[key];
  return v === undefined ? '' : v;
}

function tz_() {
  return setting_('Timezone') || Session.getScriptTimeZone() || 'Asia/Kolkata';
}

function today_() {
  return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
}

function now_() {
  return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm');
}

function yes_(v) {
  var s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  return s === 'yes' || s === 'y' || s === 'true' || s === '1';
}

/** Active unless explicitly No/False. */
function active_(r) {
  var s = String(r.Active === undefined || r.Active === null ? '' : r.Active).trim().toLowerCase();
  return !(s === 'no' || s === 'n' || s === 'false' || s === '0');
}

function num_(v) {
  return Lib.toNumber(v);
}

function bySort_(labelField) {
  return function (a, b) {
    var sa = num_(a['Sort Order']), sb = num_(b['Sort Order']);
    sa = sa === null ? 1e9 : sa;
    sb = sb === null ? 1e9 : sb;
    if (sa !== sb) return sa - sb;
    return String(a[labelField] || '').localeCompare(String(b[labelField] || ''));
  };
}

// ----------------------------------------------------------------------------- masters
function getMasters_() {
  if (REQ_.masters) return REQ_.masters;
  var ver = version_('MASTERS_VERSION');
  var cache = CacheService.getScriptCache();
  var cached = cache.get('masters:' + ver);
  if (cached) {
    REQ_.masters = JSON.parse(cached);
    return REQ_.masters;
  }
  var m = {};
  Object.keys(MASTERS).forEach(function (k) {
    var def = MASTERS[k];
    m[k] = readTable_(def.sheet).rows.sort(bySort_(def.label));
  });
  var json = JSON.stringify(m);
  if (json.length < 95000) cache.put('masters:' + ver, json, 600);
  REQ_.masters = m;
  return m;
}

function bumpMasters_() {
  bump_('MASTERS_VERSION');
  REQ_.masters = null;
}

function findBy_(list, field, value) {
  for (var i = 0; i < list.length; i++) if (String(list[i][field]) === String(value)) return list[i];
  return null;
}

/** Active specs for a sample type, in the shape Lib expects. */
/**
 * Active parameters of a sample type. With `category` (a booked sample's category, possibly ''), only the
 * parameters that apply to that category: a spec with Categories filled applies to those categories only.
 */
function specsFor_(typeCode, masters, category) {
  masters = masters || getMasters_();
  return masters.specs
    .filter(function (s) { return s['Sample Type'] === typeCode && active_(s); })
    .map(function (s) {
      var p = findBy_(masters.parameters, 'Code', s.Parameter);
      if (!p || !active_(p)) return null;
      return {
        paramCode: s.Parameter, paramName: p.Name, method: s['Test Method'] || p.Method || '',
        resultType: s['Result Type'] === 'Qualitative' ? 'Qualitative' : 'Numeric',
        options: Lib.splitList(s.Options), unit: s.Unit || '',
        limitType: Lib.LIMIT_TYPES.indexOf(s['Limit Type']) >= 0 ? s['Limit Type'] : '',
        min: num_(s.Min), max: num_(s.Max), allowed: Lib.splitList(s['Allowed Values']),
        mandatory: yes_(s.Mandatory), sort: num_(s['Sort Order']),
        categories: Lib.splitList(s.Categories), reportLimit: s['Report Limit'] || '', permissible: s['Permissible Limit'] || ''
      };
    })
    .filter(function (s) { return s && (category === undefined || specApplies_(s, category)); })
    .map(function (s) { s.limitText = Lib.limitText(s); return s; });
}

function specApplies_(spec, category) {
  if (!spec.categories || !spec.categories.length) return true;
  var c = String(category || '').trim().toLowerCase();
  return spec.categories.some(function (x) { return x.toLowerCase() === c; });
}

// ======================================================================================
// Authentication
// ======================================================================================
function hash_(password, salt) {
  var pepper = PropertiesService.getScriptProperties().getProperty('PEPPER') || '';
  var s = salt + '|' + password + '|' + pepper;
  var bytes = null;
  for (var i = 0; i < 200; i++) {
    bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
    s = hex_(bytes) + salt;
  }
  return hex_(bytes);
}

function hex_(bytes) {
  return bytes.map(function (b) { var h = ((b + 256) % 256).toString(16); return h.length < 2 ? '0' + h : h; }).join('');
}

function tempPassword_() {
  var alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  var hex = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var out = '';
  for (var i = 0; i < 10; i++) out += alphabet.charAt(parseInt(hex.substr(i * 3, 3), 16) % alphabet.length);
  return out;
}

function checkPasswordStrength_(p) {
  if (!p || p.length < 8) throw new Error('Password must be at least 8 characters.');
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) throw new Error('Password must contain letters and numbers.');
}

function userRow_(username) {
  var u = String(username || '').trim().toLowerCase();
  var rows = readTable_('Users').rows;
  for (var i = 0; i < rows.length; i++) if (String(rows[i].Username).trim().toLowerCase() === u) return rows[i];
  return null;
}

function parseRoles_(s) {
  return String(s || '').split(/[,|]/).map(function (r) { return r.trim(); })
    .filter(function (r) { return ROLES.indexOf(r) >= 0; });
}

function bookingOnly_(user) {
  return user.roles.length > 0 && user.roles.every(function (r) { return r === 'Booking'; });
}

function hasRole_(user, roles) {
  if (user.roles.indexOf('Admin') >= 0) return true;
  for (var i = 0; i < roles.length; i++) if (user.roles.indexOf(roles[i]) >= 0) return true;
  return false;
}

/** Sign in with the username or the email address saved for the user (any email, not only fraclabs.org). */
function login_(p) {
  var login = String(p.username || '').trim().toLowerCase();
  var password = String(p.password || '');
  if (!login || !password) throw new Error('Enter your username (or email) and password.');
  var cache = CacheService.getScriptCache();
  var row = login.indexOf('@') >= 0 ? userByEmail_(login) : userRow_(login);
  var username = row ? String(row.Username).trim().toLowerCase() : login;
  var failKey = 'fail:' + username; // one counter per person, whether they type the username or the email
  var fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) throw new Error('Too many failed attempts. Try again in 15 minutes or ask an Admin to reset your password.');
  if (!row || !active_(row) || hash_(password, row.Salt) !== row['Password Hash']) {
    cache.put(failKey, String(fails + 1), 900);
    throw new Error('Invalid username/email or password.');
  }
  cache.remove(failKey);
  var token = Utilities.getUuid() + Utilities.getUuid().slice(0, 8);
  cache.put('sess:' + token, username, sessionSeconds_());
  row['Last Login'] = now_();
  updateRows_('Users', [row]);
  return { token: token };
}

function userByEmail_(email) {
  email = String(email || '').trim().toLowerCase();
  if (!email) return null;
  var hits = readTable_('Users').rows.filter(function (r) { return String(r.Email || '').trim().toLowerCase() === email; });
  return hits.length === 1 ? hits[0] : null; // an email saved on two users signs in neither
}

function sessionSeconds_() {
  var h = num_(setting_('Session Hours')) || 6;
  return Math.max(900, Math.min(21600, Math.round(h * 3600)));
}

function requireSession_(token) {
  if (!token) throw new Error('SESSION_EXPIRED');
  var cache = CacheService.getScriptCache();
  var username = cache.get('sess:' + token);
  if (!username) throw new Error('SESSION_EXPIRED');
  var user = sessionUsers_()[username];
  if (!user || !user.active) {
    cache.remove('sess:' + token);
    throw new Error('SESSION_EXPIRED');
  }
  cache.put('sess:' + token, username, sessionSeconds_()); // sliding expiry
  return { username: user.username, fullName: user.fullName, roles: user.roles, mustChange: user.mustChange, locations: user.locations || [] };
}

/** A customer login (never combined with staff roles in practice; if it is, the customer limits win). */
function isCustomer_(user) {
  return user.roles.indexOf('Customer') >= 0 && user.roles.indexOf('Admin') < 0;
}

/** Location codes a customer may see; ['*'] means all. Empty means none (deny by default). */
function parseLocations_(v) {
  var s = String(v || '').trim();
  if (!s) return [];
  if (s.toUpperCase() === 'ALL') return ['*'];
  return s.split(/[,|]/).map(function (x) { return x.trim().toUpperCase(); }).filter(String);
}

function customerSees_(user, locationCode) {
  return user.locations.indexOf('*') >= 0 || user.locations.indexOf(String(locationCode).toUpperCase()) >= 0;
}

/** The fields a customer may see for a reported sample (no contact details, internal notes or result values). */
/** Printed (certificate recorded), or issued under the old sheet: customers may then see the result values. */
function printed_(s) {
  return !!s.certificateNo || s.reviewedBy === LEGACY_USER;
}

function customerSample_(s) {
  return {
    printed: printed_(s), archived: !!s.archived,
    code: s.code, bookingId: s.bookingId, bookingDate: s.bookingDate, locationCode: s.locationCode, locationName: s.locationName,
    company: s.company, typeCode: s.typeCode, typeName: s.typeName, category: s.category, details: s.details, sampleLocation: s.sampleLocation, quantity: s.quantity,
    unit: s.unit, packaging: s.packaging, batchNo: s.batchNo, mfgDate: s.mfgDate, expDate: s.expDate, collectedBy: s.collectedBy,
    status: s.status, finalResult: s.finalResult, reportingDate: s.reportingDate, dueDate: s.dueDate
  };
}

/** Who may sign in, with roles — cached (no password data), refreshed whenever the Users tab is written. */
function sessionUsers_() {
  return cached_('users:' + version_('USERS_VERSION') + ':' + (props_().SPREADSHEET_ID || ''), 600, function () {
    var map = {};
    readTable_('Users').rows.forEach(function (row) {
      var u = String(row.Username).trim().toLowerCase();
      map[u] = { username: u, fullName: row['Full Name'] || row.Username, roles: parseRoles_(row.Roles), mustChange: yes_(row['Must Change Password']),
        active: active_(row), locations: parseLocations_(row.Locations) };
    });
    return map;
  });
}

function createUser_(u, password) {
  var salt = Utilities.getUuid();
  appendRows_('Users', [{
    Username: u.username, 'Full Name': u.fullName, Email: u.email || '', Roles: u.roles.join(', '),
    Active: u.active ? 'Yes' : 'No', 'Must Change Password': 'Yes', 'Password Hash': hash_(password, salt), Salt: salt,
    'Last Login': '', 'Created At': now_(), Locations: u.locations || ''
  }]);
}

function resetPassword_(username, by) {
  resetRequestCache_();
  var row = userRow_(username);
  if (!row) throw new Error('No user "' + username + '".');
  var pwd = tempPassword_();
  row.Salt = Utilities.getUuid();
  row['Password Hash'] = hash_(pwd, row.Salt);
  row['Must Change Password'] = 'Yes';
  updateRows_('Users', [row]);
  CacheService.getScriptCache().remove('fail:' + String(row.Username).toLowerCase());
  audit_(by, 'Password reset', '', 'User ' + row.Username);
  return pwd;
}

function actLogout_(p, user, token) {
  CacheService.getScriptCache().remove('sess:' + token);
  return true;
}

function actChangePassword_(p, user) {
  var row = userRow_(user.username);
  if (hash_(String(p.current || ''), row.Salt) !== row['Password Hash']) throw new Error('Current password is wrong.');
  var next = String(p.next || '');
  checkPasswordStrength_(next);
  if (next === String(p.current)) throw new Error('New password must be different.');
  row.Salt = Utilities.getUuid();
  row['Password Hash'] = hash_(next, row.Salt);
  row['Must Change Password'] = 'No';
  updateRows_('Users', [row]);
  audit_(user.username, 'Password changed', '', '');
  return true;
}

function audit_(user, action, code, details) {
  try {
    appendRows_('Audit', [{ Timestamp: now_(), User: user || '', Action: action, 'Sample Code': code || '', Details: details || '' }]);
  } catch (e) {
    console.error('audit failed: ' + e);
  }
}

// ======================================================================================
// Init / dashboard
// ======================================================================================
function actInit_(p, user) {
  var out = init_(user);
  if (isCustomer_(user)) {
    out.user.customer = true;
    out.lists.locations = out.lists.locations.filter(function (l) { return customerSees_(user, l.code); });
    out.lists.allLocations = out.lists.allLocations.filter(function (l) { return customerSees_(user, l.code); });
    out.lists.staff = [];
    out.lists.rejectReasons = [];
    out.specsByType = {};
  }
  return out;
}

function init_(user) {
  var m = getMasters_();
  var act = function (list) { return list.filter(active_); };
  var categories = {};
  act(m.categories).forEach(function (c) {
    (categories[c['Sample Type']] = categories[c['Sample Type']] || []).push(c.Category);
  });
  var specsByType = {};
  act(m.sampleTypes).forEach(function (t) { specsByType[t.Code] = specsFor_(t.Code, m); });
  return {
    user: user,
    app: { name: APP_NAME, version: APP_VERSION },
    settings: {
      labName: setting_('Lab Name'), reportTitle: setting_('Report Title'), reportFooter: setting_('Report Footer'),
      requireReview: yes_(setting_('Require Review')), maxBackdateDays: num_(setting_('Max Backdate Days')) || 0,
      codeTemplate: setting_('Sample Code Template'), today: today_(), fyStartMonth: num_(setting_('Financial Year Start Month')) || 4,
      archivedBefore: archivedBefore_()
    },
    lists: {
      locations: act(m.locations).map(function (l) {
        return { code: l.Code, name: l['Location Name'], company: l.Company || '', contactPerson: l['Contact Person'] || '', contactMobile: l['Contact Mobile'] || '' };
      }),
      allLocations: m.locations.map(function (l) { return { code: l.Code, name: l['Location Name'] }; }),
      sampleTypes: act(m.sampleTypes).map(function (t) {
        return {
          code: t.Code, name: t.Name, tat: num_(t['TAT Days']) || 0, defaultPackaging: t['Default Packaging'] || '',
          defaultQuantity: t['Default Quantity'] || '', defaultUnit: t['Default Unit'] || '', batchDetails: yes_(t['Batch Details'])
        };
      }),
      allSampleTypes: m.sampleTypes.map(function (t) { return { code: t.Code, name: t.Name }; }),
      categories: categories,
      packaging: act(m.packaging).map(function (x) { return x.Name; }),
      units: act(m.units).map(function (x) { return x.Name; }),
      staff: act(m.staff).map(function (x) { return { name: x.Name, role: x.Role || '' }; }),
      rejectReasons: act(m.rejectReasons).map(function (x) { return x.Reason; })
    },
    specsByType: specsByType,
    roles: ROLES
  };
}

function actDashboard_(p, user) {
  var today = today_();
  if (user && isCustomer_(user)) {
    return cached_('cdash:' + version_('DATA_VERSION') + ':' + version_('MASTERS_VERSION') + ':' + today + ':' + user.locations.join(',') + ':' + (props_().SPREADSHEET_ID || ''), 300,
      function () { return customerDashboard_(user, today); });
  }
  // Print counts cost three more columns, so only those who print get them.
  var prints = !!user && hasRole_(user, ['Reporting']);
  var period = ['today', 'week', 'month', 'fy'].indexOf(p && p.period) >= 0 ? p.period : 'today';
  return cached_('dash:' + version_('DATA_VERSION') + ':' + version_('SETTINGS_VERSION') + ':' + today + ':' + period + ':' + (prints ? 'p:' : '') + (props_().SPREADSHEET_ID || ''), 300,
    function () { return dashboard_(today, prints, period); });
}

/** Range shown by the dashboard's period switch, and the range of its chart (today: the last 14 days). */
function dashPeriod_(period, today) {
  var r = period === 'week' ? Lib.periodRange('weekly', today) : period === 'month' ? Lib.periodRange('monthly', today)
    : period === 'fy' ? Lib.fyRange(today, num_(setting_('Financial Year Start Month')) || 4) : Lib.periodRange('daily', today);
  var range = { kind: period, from: r.from, to: r.to > today ? today : r.to, label: period === 'today' ? 'Today' : r.label };
  range.chartFrom = period === 'today' ? Lib.addDays(today, -13) : range.from;
  return range;
}

function dashboard_(today, prints, period) {
  // type codes only: the screen already has the type names
  var fields = ['bookingDate', 'typeCode', 'dueDate', 'status', 'finalResult', 'reportingDate'].concat(prints ? ['certificateNo', 'sentToDlf', 'reviewedBy'] : []);
  var samples = sampleIndex_(fields);
  var range = dashPeriod_(period || 'today', today);
  // figures for the period reach back into archived years only if the period does (e.g. a week across 1 April)
  var periodRows = samples;
  if (archivedBefore_() && range.chartFrom < archivedBefore_()) periodRows = samples.concat(notLive_(samples, sampleIndex_(fields, null, null, ARCHIVE_TABS.Samples)));
  var month = today.slice(0, 7);
  var out = {
    today: today, bookedToday: 0, reportedToday: 0, pendingResults: 0, awaitingReview: 0, overdue: 0, dueToday: 0,
    monthBooked: 0, monthPass: 0, monthFail: 0, pendingByType: {},
    // finished samples from before this financial year, still in the live tabs (Admin: Settings → Archive)
    archivable: 0, archiveCutoff: archiveCutoff_(),
    reportsToPrint: prints ? 0 : null, reportsNotSent: prints ? 0 : null
  };
  // period figures (booking date in the period), the chart, and work in progress by sample type
  out.period = range;
  out.periodBooked = 0; out.periodTested = 0; out.periodPass = 0; out.periodFail = 0; out.periodReported = 0;
  var bks = Lib.buckets(range.chartFrom, range.to), byKey = {};
  var daily = bks.length && bks[0].from === bks[0].to;
  out.series = bks.map(function (b) { var o = { key: b.key, label: b.label, from: b.from, to: b.to, booked: 0, pass: 0, fail: 0 }; byKey[b.key] = o; return o; });
  out.seriesUnit = daily ? 'day' : 'month';
  var wip = { results: {}, approval: {}, print: prints ? {} : null, overdue: {} }; // by sample type code
  out.wip = wip;
  periodRows.forEach(function (s) {
    if (!s.bookingDate || s.status === STATUS.REJECTED) return;
    if (s.bookingDate >= range.chartFrom && s.bookingDate <= range.to) {
      var b = byKey[daily ? s.bookingDate : s.bookingDate.slice(0, 7)];
      if (b) { b.booked++; if (s.status === STATUS.REPORTED && s.finalResult === 'Pass') b.pass++; if (s.status === STATUS.REPORTED && s.finalResult === 'Fail') b.fail++; }
    }
    if (s.bookingDate >= range.from && s.bookingDate <= range.to) {
      out.periodBooked++;
      if (s.status === STATUS.REPORTED && (s.finalResult === 'Pass' || s.finalResult === 'Fail')) {
        out.periodTested++;
        if (s.finalResult === 'Pass') out.periodPass++; else out.periodFail++;
      }
    }
    if (s.status === STATUS.REPORTED && s.reportingDate >= range.from && s.reportingDate <= range.to) out.periodReported++;
  });
  out.periodRate = out.periodTested ? Math.round(out.periodPass / out.periodTested * 1000) / 10 : null;
  var bump = function (o, k) { o[k] = (o[k] || 0) + 1; };
  samples.forEach(function (s) {
    if (s.status === STATUS.BOOKED) bump(wip.results, s.typeCode);
    if (s.status === STATUS.ENTERED) bump(wip.approval, s.typeCode);
    if (prints && awaitingPrint_(s)) bump(wip.print, s.typeCode);
    if ((s.status === STATUS.BOOKED || s.status === STATUS.ENTERED) && s.dueDate && s.dueDate < today) bump(wip.overdue, s.typeCode);
  });
  samples.forEach(function (s) {
    if (s.bookingDate && s.bookingDate < out.archiveCutoff && (s.status === STATUS.REPORTED || s.status === STATUS.REJECTED)) out.archivable++;
    if (s.bookingDate === today) out.bookedToday++;
    if (s.status === STATUS.REPORTED && s.reportingDate === today) out.reportedToday++;
    if (s.status === STATUS.BOOKED) {
      out.pendingResults++;
      out.pendingByType[s.typeCode] = (out.pendingByType[s.typeCode] || 0) + 1;
    }
    if (s.status === STATUS.ENTERED) out.awaitingReview++;
    if (prints && awaitingPrint_(s)) out.reportsToPrint++;
    if (prints && s.status === STATUS.REPORTED && s.certificateNo && s.sentToDlf !== 'Yes') out.reportsNotSent++;
    var open = s.status === STATUS.BOOKED || s.status === STATUS.ENTERED;
    if (open && s.dueDate && s.dueDate < today) out.overdue++;
    if (open && s.dueDate === today) out.dueToday++;
    if (s.bookingDate && s.bookingDate.slice(0, 7) === month && s.status !== STATUS.REJECTED) {
      out.monthBooked++;
      if (s.status === STATUS.REPORTED && s.finalResult === 'Pass') out.monthPass++;
      if (s.status === STATUS.REPORTED && s.finalResult === 'Fail') out.monthFail++;
    }
  });
  return out;
}

/** Customer dashboard: completed (reported) samples of their locations, pass and fail, this month and this financial year. */
function customerDashboard_(user, today) {
  var fy = Lib.fyRange(today, num_(setting_('Financial Year Start Month')) || 4);
  var month = today.slice(0, 7);
  var blank = function () { return { completed: 0, pass: 0, fail: 0 }; };
  var out = { today: today, fy: fy, month: blank(), year: blank(), byLocation: [], recentFailed: [] };
  var locs = {}, failed = [];
  getMasters_().locations.forEach(function (l) {
    if (customerSees_(user, l.Code)) locs[l.Code] = { code: l.Code, name: l['Location Name'], month: blank(), year: blank() };
  });
  var add = function (o, s) { o.completed++; if (s.finalResult === 'Pass') o.pass++; if (s.finalResult === 'Fail') o.fail++; };
  sampleIndex_(['bookingDate', 'locationCode', 'locationName', 'typeName', 'details', 'status', 'finalResult', 'reportingDate']).forEach(function (s) {
    if (s.status !== STATUS.REPORTED || !customerSees_(user, s.locationCode)) return;
    if (s.bookingDate < fy.from || s.bookingDate > fy.to) return;
    var l = locs[s.locationCode] = locs[s.locationCode] || { code: s.locationCode, name: s.locationName, month: blank(), year: blank() };
    add(out.year, s); add(l.year, s);
    if (s.bookingDate.slice(0, 7) === month) { add(out.month, s); add(l.month, s); }
    if (s.finalResult === 'Fail') failed.push(s);
  });
  out.byLocation = Object.keys(locs).map(function (k) { return locs[k]; }).filter(function (l) { return l.year.completed; });
  failed.sort(function (a, b) { return a.bookingDate < b.bookingDate ? 1 : a.bookingDate > b.bookingDate ? -1 : b._row - a._row; });
  out.recentFailed = samplesAt_(failed.slice(0, 10)).map(customerSample_);
  return out;
}

// ======================================================================================
// Samples
// ======================================================================================
function toSample_(row) {
  var s = { _row: row._row };
  SAMPLE_FIELDS.forEach(function (f) { s[f[0]] = row[f[1]] === undefined ? '' : row[f[1]]; });
  return s;
}

function toRow_(s) {
  var r = { _row: s._row };
  SAMPLE_FIELDS.forEach(function (f) { r[f[1]] = s[f[0]] === undefined ? '' : s[f[0]]; });
  return r;
}

/** Every sample, all columns. Only the one-off history import needs this; screens use sampleIndex_. */
function allSamples_() {
  if (!REQ_.samples) REQ_.samples = readTable_('Samples').rows.map(toSample_);
  return REQ_.samples;
}

var SAMPLE_HEADER_ = {};
SAMPLE_FIELDS.forEach(function (f) { SAMPLE_HEADER_[f[0]] = f[1]; });

/** Columns needed to filter, sort and count samples. */
var INDEX_FIELDS = ['code', 'bookingId', 'bookingDate', 'locationCode', 'locationName', 'typeCode', 'typeName', 'category', 'details',
  'collectedBy', 'dueDate', 'status', 'autoResult', 'finalResult', 'reportingDate'];

/** Light copy of every sample with only the given fields (+ _row). Reads just those columns. */
function sampleIndex_(fields, firstRow, lastRow, tab) {
  fields = fields || INDEX_FIELDS;
  tab = tab || 'Samples';
  if (fields.indexOf('code') < 0) fields = ['code'].concat(fields); // every sample has a code, so no row is skipped as blank
  var key = tab + ':' + fields.join(',') + '@' + (firstRow || '') + '-' + (lastRow || '');
  REQ_.sidx = REQ_.sidx || {};
  if (REQ_.sidx[key]) return REQ_.sidx[key];
  if (tab !== 'Samples' && !ss_().getSheetByName(tab)) return (REQ_.sidx[key] = []);
  var list = readColumns_(tab, fields.map(function (f) { return SAMPLE_HEADER_[f]; }), firstRow, lastRow).map(function (r) {
    var o = { _row: r._row };
    if (tab !== 'Samples') o._tab = tab;
    fields.forEach(function (f) { var v = r[SAMPLE_HEADER_[f]]; o[f] = v === undefined ? '' : v; });
    return o;
  });
  REQ_.sidx[key] = list;
  return list;
}

/** Samples still open (awaiting results or review): reads the Status column, then only those rows. */
function openSamples_() {
  var open = sampleIndex_(['status']).filter(function (s) { return s.status === STATUS.BOOKED || s.status === STATUS.ENTERED; });
  return samplesAt_(open);
}

/** Sheet rows whose booking date is in from..to — reads only the Booking Date column. Null when no dates given. */
function rowSpanForDates_(from, to, tab) {
  if (!from && !to) return null;
  var first = 0, last = 0;
  sampleIndex_(['bookingDate'], null, null, tab).forEach(function (s) {
    if ((from && s.bookingDate < from) || (to && s.bookingDate > to)) return;
    if (!first) first = s._row;
    last = s._row;
  });
  return { first: first, last: last };
}

/** Sample code → sheet row, from the code column alone. */
function sampleRowOf_() {
  if (REQ_.rowOf) return REQ_.rowOf;
  var map = {};
  sampleIndex_(['code']).forEach(function (s) { if (s.code) map[s.code] = s._row; });
  REQ_.rowOf = map;
  return map;
}

/** Full samples for index entries (or anything with _row and optional _tab), in the same order. */
function samplesAt_(list) {
  var byTab = {};
  list.forEach(function (x) { var t = x._tab || 'Samples'; (byTab[t] = byTab[t] || []).push(x._row); });
  var got = {};
  Object.keys(byTab).forEach(function (t) { got[t] = readRows_(t, byTab[t]); });
  return list.map(function (x) {
    var t = x._tab || 'Samples', r = got[t][x._row];
    if (!r) return null;
    var smp = toSample_(r);
    if (t !== 'Samples') { smp._tab = t; smp.archived = true; }
    return smp;
  }).filter(function (x) { return x; });
}

/** Date before which finished samples have been archived ('' if never). */
function archivedBefore_() {
  return props_().ARCHIVED_BEFORE || '';
}

/** Archived sample code → row in the archive tab. */
function archiveRowOf_() {
  if (REQ_.arowOf) return REQ_.arowOf;
  var map = {};
  if (archivedBefore_()) sampleIndex_(['code'], null, null, ARCHIVE_TABS.Samples).forEach(function (s) { if (s.code) map[s.code] = s._row; });
  REQ_.arowOf = map;
  return map;
}

/** Full samples by code; missing codes give null in their place. */
function samplesByCodes_(codes) {
  var rowOf = sampleRowOf_();
  var got = readRows_('Samples', codes.map(function (c) { return rowOf[String(c || '').trim()]; }).filter(function (r) { return r; }));
  return codes.map(function (c) {
    var r = got[rowOf[String(c || '').trim()]];
    return r ? toSample_(r) : null;
  });
}

/** A live sample (the ones that can still change). Archived samples are read-only. */
function sampleByCode_(code) {
  var s = samplesByCodes_([code])[0];
  if (!s && archiveRowOf_()[String(code || '').trim()]) throw new Error('Sample ' + code + ' is archived and can no longer be changed.');
  if (!s) throw new Error('Sample ' + code + ' not found.');
  return s;
}

/** A sample for viewing: live first, then the archive. */
function anySampleByCode_(code) {
  var s = samplesByCodes_([code])[0];
  if (s) return s;
  var r = archiveRowOf_()[String(code || '').trim()];
  if (r) return samplesAt_([{ _row: r, _tab: ARCHIVE_TABS.Samples }])[0];
  throw new Error('Sample ' + code + ' not found.');
}

function saveSamples_(samples) {
  updateRows_('Samples', samples.map(toRow_));
}

function publicSample_(s) {
  var o = {};
  SAMPLE_FIELDS.forEach(function (f) { o[f[0]] = s[f[0]]; });
  if (s.archived) o.archived = true;
  return o;
}

function archiveResultRowsOf_() {
  if (REQ_.aresRows) return REQ_.aresRows;
  var map = {};
  if (ss_().getSheetByName(ARCHIVE_TABS.Results)) {
    readColumns_(ARCHIVE_TABS.Results, ['Sample Code']).forEach(function (r) { (map[r['Sample Code']] = map[r['Sample Code']] || []).push(r._row); });
  }
  REQ_.aresRows = map;
  return map;
}

/** Sample code → parameters that failed ({code, name}), from the Results tab (and its archive when asked). */
function failParams_(withArchive) {
  var key = withArchive ? 'failA' : 'fail';
  REQ_.failp = REQ_.failp || {};
  if (REQ_.failp[key]) return REQ_.failp[key];
  var map = {};
  var tabs = ['Results'].concat(withArchive && ss_().getSheetByName(ARCHIVE_TABS.Results) ? [ARCHIVE_TABS.Results] : []);
  tabs.forEach(function (tab) {
    readColumns_(tab, ['Sample Code', 'Parameter Code', 'Parameter', 'Result']).forEach(function (r) {
      if (r.Result !== 'Fail') return;
      (map[r['Sample Code']] = map[r['Sample Code']] || []).push({ code: r['Parameter Code'], name: r.Parameter });
    });
  });
  REQ_.failp[key] = map;
  return map;
}

/** Archive rows whose sample is not also live (both exist only if an archive run stopped half-way; the live row wins). */
function notLive_(live, archived) {
  var seen = {};
  live.forEach(function (s) { seen[s.code] = true; });
  return archived.filter(function (s) { return !seen[s.code]; });
}

/** Results for full samples, live or archived. */
function resultsForSamples_(samples) {
  var live = [], old = [];
  samples.forEach(function (s) { (s.archived ? old : live).push(s.code); });
  var out = resultsFor_(live);
  // A reported live sample with no live results: an archive run stopped half-way (results moved, sample not yet).
  if (archivedBefore_() || ss_().getSheetByName(ARCHIVE_TABS.Results)) {
    samples.forEach(function (s) { if (!s.archived && s.status === STATUS.REPORTED && !(out[s.code] || []).length) old.push(s.code); });
  }
  var arch = resultsFor_(old, true);
  Object.keys(arch).forEach(function (k) { out[k] = arch[k]; });
  return out;
}

/** Sample code → its Results rows (sheet row numbers), from the code column alone. */
function resultRowsOf_() {
  if (REQ_.resRows) return REQ_.resRows;
  var map = {};
  readColumns_('Results', ['Sample Code']).forEach(function (r) {
    (map[r['Sample Code']] = map[r['Sample Code']] || []).push(r._row);
  });
  REQ_.resRows = map;
  return map;
}

/** Results rows for the given sample codes only: { code: [row objects in sheet order] }. archive = read the archive tab. */
function resultsFor_(codes, archive) {
  if (!codes.length) return {};
  var tab = archive ? ARCHIVE_TABS.Results : 'Results';
  var rowsOf = archive ? archiveResultRowsOf_() : resultRowsOf_(), want = [];
  codes.forEach(function (c) { (rowsOf[c] || []).forEach(function (r) { want.push(r); }); });
  var got = readRows_(tab, want);
  var map = {};
  codes.forEach(function (c) {
    map[c] = (rowsOf[c] || []).map(function (r) { return got[r]; }).filter(function (x) { return x; });
  });
  return map;
}

function publicResults_(rows) {
  return (rows || []).map(function (r) {
    return {
      paramCode: r['Parameter Code'], paramName: r.Parameter, q: r.Qualifier, v: r.Value, e: r.Exponent, text: r['Text Result'],
      display: r.Display, num: r['Numeric Value'], unit: r.Unit, limit: r.Limit, result: r.Result
    };
  });
}

function normMobile_(m) {
  var d = String(m || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 12 && d.slice(0, 2) === '91') d = d.slice(2);
  if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1);
  if (!/^[6-9]\d{9}$/.test(d)) throw new Error('Mobile number must be a 10-digit Indian mobile number.');
  return d;
}

function cleanText_(v, max, label) {
  var s = String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim();
  if (s.length > max) throw new Error(label + ' is too long (max ' + max + ' characters).');
  return s;
}

function activeNames_(list, field) {
  return list.filter(active_).map(function (x) { return String(x[field]); });
}

/** Validates the fields common to new bookings and edits. Returns cleaned values or pushes errors. */
function validateLine_(line, type, m, errors, prefix) {
  var out = {};
  var cats = m.categories.filter(function (c) { return c['Sample Type'] === type.Code && active_(c); }).map(function (c) { return c.Category; });
  out.category = cleanText_(line.category, 80, 'Category');
  if (cats.length && cats.indexOf(out.category) < 0) errors.push(prefix + 'choose a ' + type.Name + ' category.');
  if (!cats.length) out.category = '';
  try { out.details = cleanText_(line.details, 200, 'Sample details'); } catch (e) { errors.push(prefix + e.message); }
  if (!out.details) errors.push(prefix + 'sample details are required.');
  try { out.sampleLocation = cleanText_(line.sampleLocation, 120, 'Sample location'); } catch (e) { errors.push(prefix + e.message); }
  if (!out.sampleLocation) errors.push(prefix + 'sample location is required (where exactly the sample was taken, e.g. Kitchen – tap 2).');
  var q = num_(line.quantity);
  if (q === null || q <= 0) errors.push(prefix + 'quantity must be a number above 0.');
  out.quantity = q === null ? '' : String(q);
  out.unit = String(line.unit || '');
  if (activeNames_(m.units, 'Name').indexOf(out.unit) < 0) errors.push(prefix + 'choose a quantity unit.');
  out.packaging = String(line.packaging || '');
  if (activeNames_(m.packaging, 'Name').indexOf(out.packaging) < 0) errors.push(prefix + 'choose a packaging.');
  if (yes_(type['Batch Details'])) {
    try { out.batchNo = cleanText_(line.batchNo, 60, 'Batch No'); } catch (e2) { errors.push(prefix + e2.message); }
    out.mfgDate = String(line.mfgDate || '');
    out.expDate = String(line.expDate || '');
    if (out.mfgDate && !Lib.isIsoDate(out.mfgDate)) errors.push(prefix + 'invalid Mfg date.');
    if (out.expDate && !Lib.isIsoDate(out.expDate)) errors.push(prefix + 'invalid Exp date.');
    if (out.mfgDate && out.expDate && out.expDate < out.mfgDate) errors.push(prefix + 'Exp date is before Mfg date.');
  } else {
    out.batchNo = ''; out.mfgDate = ''; out.expDate = '';
  }
  return out;
}

function actCreateBooking_(p, user) {
  var m = getMasters_();
  var errors = [];
  var today = today_();
  var bookingDate = String(p.bookingDate || '');
  if (!Lib.isIsoDate(bookingDate)) errors.push('Choose a valid booking date.');
  else {
    if (bookingDate > today) errors.push('Booking date cannot be in the future.');
    var maxBack = num_(setting_('Max Backdate Days'));
    if (maxBack !== null && Lib.diffDays(bookingDate, today) > maxBack) errors.push('Booking date can be at most ' + maxBack + ' day(s) in the past.');
  }
  var loc = findBy_(m.locations, 'Code', p.locationCode);
  if (!loc || !active_(loc)) errors.push('Choose a location.');
  var concerned = '';
  try { concerned = cleanText_(p.concernedPerson, 80, 'Concerned person'); } catch (e) { errors.push(e.message); }
  if (!concerned) errors.push('Concerned person is required.');
  var mobile = '';
  try { mobile = normMobile_(p.mobile); } catch (e) { errors.push(e.message); }
  var collectedBy = String(p.collectedBy || '');
  if (activeNames_(m.staff, 'Name').indexOf(collectedBy) < 0) {
    errors.push(m.staff.filter(active_).length ? 'Choose who collected the samples.' : 'Add collectors first in Masters → Staff / Collectors.');
  }
  var remarks = '';
  try { remarks = cleanText_(p.remarks, 300, 'Remarks'); } catch (e) { errors.push(e.message); }
  var lines = p.lines || [];
  if (!lines.length) errors.push('Add at least one sample.');
  if (lines.length > 100) errors.push('At most 100 samples per booking.');

  var clean = [];
  lines.forEach(function (line, i) {
    var prefix = 'Sample ' + (i + 1) + ': ';
    var type = findBy_(m.sampleTypes, 'Code', line.typeCode);
    if (!type || !active_(type)) { errors.push(prefix + 'choose a sample type.'); return; }
    var c = validateLine_(line, type, m, errors, prefix);
    c.type = type;
    clean.push(c);
  });
  if (errors.length) throw new Error(errors.join('\n'));

  var template = setting_('Sample Code Template');
  var reset = setting_('Sequence Reset');
  var tmplError = Lib.validateCodeTemplate(template, reset);
  if (tmplError) throw new Error('Settings problem: ' + tmplError);
  var digits = num_(setting_('Sequence Digits')) || 5;
  var nowStr = now_();

  var result = withLock_(function () {
    var existing = {};
    Object.keys(sampleRowOf_()).forEach(function (c) { existing[c] = true; });
    Object.keys(archiveRowOf_()).forEach(function (c) { existing[c] = true; });
    var counters = readTable_('Counters').rows;
    var counter = function (key) {
      var c = findBy_(counters, 'Key', key);
      if (!c) { c = { Key: key, Value: '0', _new: true }; counters.push(c); }
      return c;
    };
    var yymmdd = bookingDate.slice(2, 4) + bookingDate.slice(5, 7) + bookingDate.slice(8, 10);
    var bc = counter('BOOKING-' + yymmdd);
    bc.Value = String(Number(bc.Value || 0) + 1);
    bc._dirty = true;
    var bookingId = 'BK-' + yymmdd + '-' + Lib.pad(bc.Value, 3);

    var rows = [], codes = [];
    clean.forEach(function (c) {
      var sc = counter(Lib.counterKey(reset, bookingDate));
      var seq = Number(sc.Value || 0), code;
      do {
        seq++;
        code = Lib.buildSampleCode(template, { loc: loc.Code, type: c.type.Code, date: bookingDate, seq: seq, digits: digits });
      } while (existing[code]);
      existing[code] = true;
      sc.Value = String(seq);
      sc._dirty = true;
      codes.push(code);
      rows.push(toRow_({
        code: code, bookingId: bookingId, bookingDate: bookingDate, locationCode: loc.Code, locationName: loc['Location Name'],
        company: loc.Company || '', typeCode: c.type.Code, typeName: c.type.Name, category: c.category, details: c.details, sampleLocation: c.sampleLocation,
        quantity: c.quantity, unit: c.unit, packaging: c.packaging, batchNo: c.batchNo, mfgDate: c.mfgDate, expDate: c.expDate,
        concernedPerson: concerned, mobile: mobile, collectedBy: collectedBy, bookingRemarks: remarks,
        dueDate: Lib.addDays(bookingDate, num_(c.type['TAT Days']) || 0), status: STATUS.BOOKED,
        createdBy: user.username, createdAt: nowStr, updatedBy: user.username, updatedAt: nowStr
      }));
    });
    appendRows_('Samples', rows);
    appendRows_('Counters', counters.filter(function (c) { return c._new; }));
    updateRows_('Counters', counters.filter(function (c) { return c._dirty && !c._new; }));
    return { bookingId: bookingId, codes: codes };
  });
  audit_(user.username, 'Booked', '', result.bookingId + ': ' + result.codes.length + ' sample(s) at ' + loc.Code + ' — ' + result.codes.join(', '));
  return result;
}

function actListSamples_(p, user) {
  var f = Object.assign({}, p || {});
  var customer = user && isCustomer_(user);
  if (customer) {
    f.status = STATUS.REPORTED;
    f.overdue = false;
    if (f.locationCode && !customerSees_(user, f.locationCode)) return { total: 0, rows: [] };
  }
  var q = String(f.q || '').trim().toLowerCase();
  var today = today_();
  var span = rowSpanForDates_(f.from, f.to);
  // Read only the columns the chosen filters need (booking date is always needed for sorting).
  var fields = ['bookingDate'];
  if (f.locationCode || customer) fields.push('locationCode');
  if (f.typeCode) fields.push('typeCode');
  if (f.status || f.overdue) fields.push('status');
  if (f.result) fields.push('finalResult');
  if (f.bookingId) fields.push('bookingId');
  if (f.overdue) fields.push('dueDate');
  if (f.open) fields.push('status');
  // drill-down filters (from dashboard, Summary and MIS figures)
  if (f.reportFrom || f.reportTo || f.late || f.tatMin !== undefined || f.tatMax !== undefined) fields.push('reportingDate');
  if (f.dueFrom || f.dueTo || f.late) fields.push('dueDate');
  if (f.dueFrom || f.dueTo || f.late || f.tatMin !== undefined || f.tatMax !== undefined) fields.push('status');
  if (f.sampleLocation) fields.push('sampleLocation');
  if (f.company) fields.push('company');
  if (f.failedParam) { fields.push('status'); fields.push('finalResult'); }
  fields = fields.filter(function (x, i, a) { return a.indexOf(x) === i; });
  var num = function (v) { return v === undefined || v === null || v === '' ? null : Number(v); };
  var tatMin = num(f.tatMin), tatMax = num(f.tatMax);
  var whereLc = String(f.sampleLocation || '').trim().toLowerCase();
  if (q) ['code', 'details', 'category', 'bookingId', 'locationName', 'collectedBy', 'sampleLocation'].forEach(function (k) { if (fields.indexOf(k) < 0) fields.push(k); });
  var pool = span ? (span.first ? sampleIndex_(fields, span.first, span.last) : []) : sampleIndex_(fields);
  // Archived years are searched when the dates reach back into them, or when asked to.
  var cut = archivedBefore_(), withArchive = !!cut && ((f.from && f.from < cut) || (!f.from && !!f.includeArchive));
  if (withArchive) {
    var aspan = rowSpanForDates_(f.from, f.to, ARCHIVE_TABS.Samples);
    pool = pool.concat(notLive_(pool, aspan ? (aspan.first ? sampleIndex_(fields, aspan.first, aspan.last, ARCHIVE_TABS.Samples) : []) : sampleIndex_(fields, null, null, ARCHIVE_TABS.Samples)));
  }
  var list = pool.filter(function (s) {
    if (f.from && s.bookingDate < f.from) return false;
    if (f.to && s.bookingDate > f.to) return false;
    if (f.locationCode && s.locationCode !== f.locationCode) return false;
    if (customer && !customerSees_(user, s.locationCode)) return false;
    if (f.typeCode && s.typeCode !== f.typeCode) return false;
    if (f.status && s.status !== f.status) return false;
    if (f.result && s.finalResult !== f.result) return false;
    if (f.bookingId && s.bookingId !== f.bookingId) return false;
    if (f.overdue && !((s.status === STATUS.BOOKED || s.status === STATUS.ENTERED) && s.dueDate && s.dueDate < today)) return false;
    if (f.open && s.status !== STATUS.BOOKED && s.status !== STATUS.ENTERED) return false;
    if (f.reportFrom && !(s.reportingDate >= f.reportFrom)) return false;
    if (f.reportTo && !(s.reportingDate && s.reportingDate <= f.reportTo)) return false;
    if ((f.dueFrom || f.dueTo) && s.status !== STATUS.BOOKED && s.status !== STATUS.ENTERED) return false;
    if (f.dueFrom && !(s.dueDate >= f.dueFrom)) return false;
    if (f.dueTo && !(s.dueDate && s.dueDate <= f.dueTo)) return false;
    if (f.late && !(s.status === STATUS.REPORTED && s.dueDate && s.reportingDate > s.dueDate)) return false;
    if (tatMin !== null || tatMax !== null) {
      if (s.status !== STATUS.REPORTED || !s.reportingDate || !s.bookingDate) return false;
      var days = Math.max(0, Lib.diffDays(s.bookingDate, s.reportingDate));
      if (tatMin !== null && days < tatMin) return false;
      if (tatMax !== null && days > tatMax) return false;
    }
    if (whereLc && String(s.sampleLocation || '').trim().toLowerCase() !== whereLc) return false;
    if (f.company && s.company !== f.company) return false;
    if (f.failedParam && !(s.finalResult === 'Fail' && (failParams_(withArchive)[s.code] || []).some(function (x) { return x.code === f.failedParam; }))) return false;
    if (q) {
      var hay = (s.code + ' ' + s.details + ' ' + s.category + ' ' + s.bookingId + ' ' + s.locationName + ' ' + s.collectedBy + ' ' + s.sampleLocation).toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  });
  list.sort(function (a, b) {
    if (a.bookingDate !== b.bookingDate) return a.bookingDate < b.bookingDate ? 1 : -1;
    if (!!a._tab !== !!b._tab) return a._tab ? 1 : -1;
    return a._row < b._row ? 1 : -1;
  });
  var limit = Math.min(Number(f.limit) || 500, 3000);
  return { total: list.length, archiveSearched: withArchive, rows: samplesAt_(list.slice(0, limit)).map(customer ? customerSample_ : publicSample_) };
}

function actGetSample_(p, user) {
  var s = anySampleByCode_(p.code);
  if (user && isCustomer_(user)) {
    if (s.status !== STATUS.REPORTED || !customerSees_(user, s.locationCode)) throw new Error('Sample ' + p.code + ' not found.');
    var shown = printed_(s) ? publicResults_(resultsForSamples_([s])[s.code]) : [];
    return { sample: customerSample_(s), results: shown, specs: [], audit: [], customer: true, valuesShown: printed_(s) };
  }
  var auditTab = s.archived ? ARCHIVE_TABS.Audit : 'Audit';
  var audit = [];
  if (ss_().getSheetByName(auditTab)) {
    var auditRows = readColumns_(auditTab, ['Sample Code']).filter(function (a) { return a['Sample Code'] === s.code; })
      .map(function (a) { return a._row; });
    var got = readRows_(auditTab, auditRows);
    audit = auditRows.map(function (r) { return got[r]; }).filter(function (a) { return a; })
      .map(function (a) { return { at: a.Timestamp, user: a.User, action: a.Action, details: a.Details }; });
  }
  var res = resultsForSamples_([s]);
  return {
    sample: publicSample_(s), results: publicResults_(res[s.code]), specs: specsFor_(s.typeCode, null, s.category), audit: audit, archived: !!s.archived,
    report: s.status === STATUS.REPORTED ? reportOf_(s, res[s.code]) : null
  };
}

function actUpdateSample_(p, user) {
  var m = getMasters_();
  return withLock_(function () {
    var s = sampleByCode_(p.code);
    if (s.status !== STATUS.BOOKED) throw new Error('Only samples still awaiting results can be edited.');
    var type = findBy_(m.sampleTypes, 'Code', s.typeCode);
    var errors = [];
    var c = validateLine_(p, type, m, errors, '');
    var concerned = '', mobile = '';
    try { concerned = cleanText_(p.concernedPerson, 80, 'Concerned person'); } catch (e) { errors.push(e.message); }
    if (!concerned) errors.push('Concerned person is required.');
    try { mobile = normMobile_(p.mobile); } catch (e) { errors.push(e.message); }
    if (activeNames_(m.staff, 'Name').indexOf(String(p.collectedBy || '')) < 0) errors.push('Choose who collected the sample.');
    var remarks = '';
    try { remarks = cleanText_(p.bookingRemarks, 300, 'Remarks'); } catch (e) { errors.push(e.message); }
    if (errors.length) throw new Error(errors.join('\n'));
    var changes = [];
    var set = function (k, v) { if (String(s[k]) !== String(v)) { changes.push(k + ': "' + s[k] + '" → "' + v + '"'); s[k] = v; } };
    ['category', 'details', 'sampleLocation', 'quantity', 'unit', 'packaging', 'batchNo', 'mfgDate', 'expDate'].forEach(function (k) { set(k, c[k]); });
    set('concernedPerson', concerned);
    set('mobile', mobile);
    set('collectedBy', String(p.collectedBy));
    set('bookingRemarks', remarks);
    if (!changes.length) return { changed: false };
    s.updatedBy = user.username;
    s.updatedAt = now_();
    saveSamples_([s]);
    audit_(user.username, 'Edited booking', s.code, changes.join('; '));
    return { changed: true };
  });
}

function actRejectSample_(p, user) {
  var m = getMasters_();
  var reason = String(p.reason || '');
  if (activeNames_(m.rejectReasons, 'Reason').indexOf(reason) < 0) throw new Error('Choose a reject reason.');
  var note = cleanText_(p.note, 200, 'Note');
  if (reason === 'Other' && !note) throw new Error('Describe the reason when choosing "Other".');
  return withLock_(function () {
    var s = sampleByCode_(p.code);
    if (s.status === STATUS.REPORTED || s.status === STATUS.REJECTED) throw new Error('Sample is already ' + s.status.toLowerCase() + '.');
    s.status = STATUS.REJECTED;
    s.rejectReason = reason + (note ? ': ' + note : '');
    s.updatedBy = user.username;
    s.updatedAt = now_();
    saveSamples_([s]);
    audit_(user.username, 'Rejected', s.code, s.rejectReason);
    return true;
  });
}

// ======================================================================================
// Results
// ======================================================================================
function valuesFromResults_(rows) {
  var values = {};
  (rows || []).forEach(function (r) {
    values[r['Parameter Code']] = r['Text Result'] ? { text: r['Text Result'] } : { q: r.Qualifier || '=', v: r.Value, e: r.Exponent };
  });
  return values;
}

function actPendingResults_(p) {
  var m = getMasters_();
  var all = openSamples_();
  var counts = {};
  all.forEach(function (s) {
    var k = s.typeCode;
    counts[k] = counts[k] || { booked: 0, entered: 0 };
    if (s.status === STATUS.BOOKED) counts[k].booked++; else counts[k].entered++;
  });
  var typeCode = p.typeCode || '';
  var list = all.filter(function (s) {
    if (s.typeCode !== typeCode) return false;
    if (p.locationCode && s.locationCode !== p.locationCode) return false;
    if (p.from && s.bookingDate < p.from) return false;
    if (p.to && s.bookingDate > p.to) return false;
    if (!p.includeEntered && s.status !== STATUS.BOOKED) return false;
    return true;
  }).sort(function (a, b) { return a._row - b._row; });
  var res = resultsFor_(list.map(function (s) { return s.code; }));
  var specs = typeCode ? specsFor_(typeCode, m) : [];
  return {
    counts: counts,
    specs: specs,
    rows: list.map(function (s) {
      var o = publicSample_(s);
      o.values = valuesFromResults_(res[s.code]);
      // parameters that are not tested for this sample's category
      o.notApplicable = specs.filter(function (sp) { return !specApplies_(sp, s.category); }).map(function (sp) { return sp.paramCode; });
      return o;
    })
  };
}

function actSaveResults_(p, user) {
  var items = p.items || [];
  if (!items.length) throw new Error('Nothing to save.');
  if (items.length > 200) throw new Error('Save at most 200 samples at a time.');
  var seen = {};
  items.forEach(function (it) {
    if (seen[it.code]) throw new Error('Sample ' + it.code + ' appears twice in this save.');
    seen[it.code] = true;
  });
  var m = getMasters_();
  var review = yes_(setting_('Require Review'));
  var saved = [], failed = [];
  withLock_(function () {
    var found = samplesByCodes_(items.map(function (it) { return it.code; }));
    var resMap = resultsFor_(found.filter(function (x) { return x; }).map(function (x) { return x.code; }));
    var today = today_(), nowStr = now_();
    var toDelete = [], toAppend = [], toUpdate = [];
    var specCache = {};
    items.forEach(function (item, n) {
      var s = found[n];
      if (!s) { failed.push({ code: item.code, errors: ['Sample not found.'] }); return; }
      if (s.status !== STATUS.BOOKED && s.status !== STATUS.ENTERED) {
        failed.push({ code: s.code, errors: ['Sample is ' + s.status + '; results can no longer be changed here.'] });
        return;
      }
      var sk = s.typeCode + '|' + s.category;
      var specs = specCache[sk] = specCache[sk] || specsFor_(s.typeCode, m, s.category);
      var ev = Lib.evaluateSample(specs, item.values);
      if (!ev.ok) { failed.push({ code: s.code, errors: ev.errors }); return; }
      var remarks;
      try { remarks = cleanText_(item.remarks, 300, 'Remarks'); } catch (e) { failed.push({ code: s.code, errors: [e.message] }); return; }
      var finalResult = '', overrideReason = '';
      if (!review) {
        finalResult = item.finalResult || (ev.auto === 'Pass' || ev.auto === 'Fail' ? ev.auto : '');
        if (finalResult !== 'Pass' && finalResult !== 'Fail') {
          failed.push({ code: s.code, errors: ['No limit decides this sample — choose Pass or Fail.'] });
          return;
        }
        overrideReason = cleanText_(item.overrideReason, 200, 'Override reason');
        if ((ev.auto === 'Pass' || ev.auto === 'Fail') && finalResult !== ev.auto && !overrideReason) {
          failed.push({ code: s.code, errors: ['Give a reason for changing the result from ' + ev.auto + ' to ' + finalResult + '.'] });
          return;
        }
      }
      (resMap[s.code] || []).forEach(function (r) { toDelete.push(r._row); });
      ev.params.forEach(function (pr) {
        toAppend.push({
          'Sample Code': s.code, 'Parameter Code': pr.paramCode, Parameter: pr.paramName, Qualifier: pr.q || '',
          Value: pr.v === null ? '' : String(pr.v), Exponent: pr.e === null ? '' : String(pr.e), 'Text Result': pr.text || '',
          Display: pr.display, 'Numeric Value': pr.num === null ? '' : String(pr.num), Unit: pr.unit, Limit: pr.limit,
          Result: pr.result, 'Entered By': user.username, 'Entered At': nowStr
        });
      });
      var wasEntered = s.status === STATUS.ENTERED;
      s.autoResult = ev.auto;
      s.resultSummary = ev.params.map(function (pr) { return pr.paramName + ': ' + pr.display; }).join('; ');
      s.resultRemarks = remarks;
      s.resultsBy = user.username;
      s.resultsAt = nowStr;
      s.reviewNote = '';
      if (review) {
        s.status = STATUS.ENTERED;
        s.finalResult = '';
      } else {
        s.status = STATUS.REPORTED;
        s.finalResult = finalResult;
        s.overrideReason = overrideReason;
        s.reviewedBy = user.username;
        s.reviewedAt = nowStr;
        s.reportingDate = today;
      }
      s.updatedBy = user.username;
      s.updatedAt = nowStr;
      toUpdate.push(s);
      saved.push({ code: s.code, auto: ev.auto, status: s.status, finalResult: s.finalResult, params: ev.params, edited: wasEntered });
    });
    // Order matters: rewrite sample rows before deleting result rows (different tabs, so row numbers are safe).
    saveSamples_(toUpdate);
    deleteRows_('Results', toDelete);
    appendRows_('Results', toAppend);
  });
  saved.forEach(function (x) {
    audit_(user.username, x.edited ? 'Results corrected' : 'Results entered', x.code,
      x.params.map(function (pr) { return pr.paramName + ' ' + pr.display + ' (' + pr.result + ')'; }).join('; ') +
      ' → auto ' + x.auto + (x.finalResult ? ', final ' + x.finalResult : ''));
  });
  return {
    saved: saved.map(function (x) { return { code: x.code, auto: x.auto, status: x.status, finalResult: x.finalResult }; }),
    failed: failed
  };
}

function actPendingReview_(p) {
  var rows = openSamples_().filter(function (s) {
    if (s.status !== STATUS.ENTERED) return false;
    if (p.typeCode && s.typeCode !== p.typeCode) return false;
    if (p.locationCode && s.locationCode !== p.locationCode) return false;
    return true;
  }).sort(function (a, b) { return a._row - b._row; });
  var res = resultsFor_(rows.map(function (s) { return s.code; }));
  return {
    rows: rows.map(function (s) {
      var o = publicSample_(s);
      o.results = publicResults_(res[s.code]);
      return o;
    })
  };
}

function actApprove_(p, user) {
  var items = p.items || [];
  if (!items.length) throw new Error('Select at least one sample.');
  var approved = [], failed = [];
  withLock_(function () {
    var found = samplesByCodes_(items.map(function (it) { return it.code; }));
    var today = today_(), nowStr = now_();
    var toUpdate = [];
    items.forEach(function (it, n) {
      var s = found[n];
      if (!s || s.status !== STATUS.ENTERED) { failed.push({ code: it.code, error: 'Not awaiting review.' }); return; }
      var fr = it.finalResult || (s.autoResult === 'Pass' || s.autoResult === 'Fail' ? s.autoResult : '');
      if (fr !== 'Pass' && fr !== 'Fail') { failed.push({ code: s.code, error: 'Choose Pass or Fail.' }); return; }
      var reason = '';
      try { reason = cleanText_(it.overrideReason, 200, 'Reason'); } catch (e) { failed.push({ code: s.code, error: e.message }); return; }
      if ((s.autoResult === 'Pass' || s.autoResult === 'Fail') && fr !== s.autoResult && !reason) {
        failed.push({ code: s.code, error: 'Give a reason for changing ' + s.autoResult + ' to ' + fr + '.' });
        return;
      }
      s.finalResult = fr;
      s.overrideReason = reason;
      s.status = STATUS.REPORTED;
      s.reviewedBy = user.username;
      s.reviewedAt = nowStr;
      s.reportingDate = today;
      s.updatedBy = user.username;
      s.updatedAt = nowStr;
      toUpdate.push(s);
      approved.push({ code: s.code, finalResult: fr, auto: s.autoResult, reason: reason });
    });
    saveSamples_(toUpdate);
  });
  approved.forEach(function (a) {
    audit_(user.username, 'Approved', a.code, 'Final ' + a.finalResult + (a.reason ? ' (auto ' + a.auto + '; reason: ' + a.reason + ')' : ''));
  });
  return { approved: approved.map(function (a) { return a.code; }), failed: failed };
}

function actSendBack_(p, user) {
  var note = cleanText_(p.note, 300, 'Note');
  if (!note) throw new Error('Write a note for the analyst.');
  return withLock_(function () {
    var s = sampleByCode_(p.code);
    if (s.status !== STATUS.ENTERED) throw new Error('Sample is not awaiting review.');
    s.status = STATUS.BOOKED;
    s.reviewNote = note;
    s.updatedBy = user.username;
    s.updatedAt = now_();
    saveSamples_([s]);
    audit_(user.username, 'Sent back', s.code, note);
    return true;
  });
}

function actReopen_(p, user) {
  var reason = cleanText_(p.reason, 300, 'Reason');
  if (!reason) throw new Error('Give a reason for reopening.');
  return withLock_(function () {
    var s = sampleByCode_(p.code);
    if (s.status !== STATUS.REPORTED && s.status !== STATUS.REJECTED) throw new Error('Only reported or rejected samples can be reopened.');
    var before = s.status + (s.finalResult ? ' ' + s.finalResult : '') + (s.reportingDate ? ' on ' + s.reportingDate : '') + (s.rejectReason ? ' (' + s.rejectReason + ')' : '');
    var hasResults = (resultRowsOf_()[s.code] || []).length > 0;
    s.status = hasResults && yes_(setting_('Require Review')) ? STATUS.ENTERED : STATUS.BOOKED;
    s.finalResult = '';
    s.overrideReason = '';
    s.reviewedBy = '';
    s.reviewedAt = '';
    s.reportingDate = '';
    s.rejectReason = '';
    s.reviewNote = 'Reopened: ' + reason;
    if (s.certificateNo) before += ', printed on certificate ' + s.certificateNo + (s.sentToDlf === 'Yes' ? ', sent to DLF on ' + s.sentOn : '');
    s.certificateNo = s.printedBy = s.printedAt = s.reportRemarks = s.sentToDlf = s.sentOn = s.sentBy = '';
    s.updatedBy = user.username;
    s.updatedAt = now_();
    saveSamples_([s]);
    audit_(user.username, 'Reopened', s.code, 'Was ' + before + '. Reason: ' + reason);
    return { status: s.status };
  });
}

// ======================================================================================
// Reports
// ======================================================================================
function actSummary_(p) {
  var range = p.kind === 'custom' ? Lib.customRange(p.from, p.to)
    : p.kind === 'fy' ? Lib.fyRange(p.date || today_(), num_(setting_('Financial Year Start Month')) || 4)
    : Lib.periodRange(p.kind || 'daily', p.date || today_());
  var today = today_();
  var key = ['sum', version_('DATA_VERSION'), version_('MASTERS_VERSION'), p.kind || 'daily', range.from, range.to, today, props_().SPREADSHEET_ID || ''].join(':');
  return cached_(key, 300, function () { return summary_(range, today); });
}

function summary_(range, today) {
  var m = getMasters_();
  var types = m.sampleTypes.filter(active_).map(function (t) { return { code: t.Code, name: t.Name }; });
  var locations = m.locations.filter(active_).map(function (l) { return { code: l.Code, name: l['Location Name'] }; });
  var fields = ['code', 'bookingDate', 'locationCode', 'locationName', 'typeCode', 'typeName', 'dueDate', 'status', 'finalResult', 'reportingDate'];
  var index = sampleIndex_(fields);
  // Archived samples count for periods that reach back before the archive date (by booking or reporting date).
  if (archivedBefore_() && range.from < archivedBefore_()) index = index.concat(notLive_(index, sampleIndex_(fields, null, null, ARCHIVE_TABS.Samples)));
  var s = Lib.summarize(index, { from: range.from, to: range.to, today: today, types: types, locations: locations });
  // Booking-date order, archived rows first within a day: the same order whether or not a year has been archived.
  s.failed.sort(function (a, b) {
    if (a.bookingDate !== b.bookingDate) return a.bookingDate < b.bookingDate ? -1 : 1;
    if (!!a._tab !== !!b._tab) return a._tab ? -1 : 1;
    return a._row - b._row;
  });
  // Failed and overdue lists need the full sample rows; fetch just those.
  var full = {};
  var key = function (x) { return (x._tab || 'Samples') + '#' + x._row; };
  samplesAt_(s.failed.concat(s.overdue)).forEach(function (x) { full[key(x)] = x; });
  var res = resultsForSamples_(Object.keys(full).map(function (k) { return full[k]; }).filter(function (x) { return !x.resultSummary; }));
  var brief = function (x) {
    x = full[key(x)] || x;
    var o = publicSample_(x);
    o.resultText = x.resultSummary || (res[x.code] || []).map(function (r) { return r.Parameter + ': ' + r.Display; }).join('; ');
    return o;
  };
  s.failed = s.failed.map(brief);
  s.overdue = s.overdue.map(brief);
  s.range = range;
  return s;
}

function actRegister_(p, user) {
  var m = getMasters_();
  var listed = actListSamples_(Object.assign({}, p, { limit: 3000 }), user);
  var customer = user && isCustomer_(user);
  // customers see result values only for reports already printed
  var withValues = customer ? listed.rows.filter(function (s) { return s.printed; }) : listed.rows;
  var res = resultsForSamples_(withValues);
  var used = {};
  listed.rows.forEach(function (s) { (res[s.code] || []).forEach(function (r) { used[r['Parameter Code']] = r.Parameter; }); });
  var params = m.parameters.filter(function (x) { return used[x.Code]; }).map(function (x) { return { code: x.Code, name: x.Name }; });
  Object.keys(used).forEach(function (c) { if (!findBy_(params, 'code', c)) params.push({ code: c, name: used[c] }); });
  listed.rows.forEach(function (s) {
    s.values = {};
    (res[s.code] || []).forEach(function (r) { s.values[r['Parameter Code']] = { display: r.Display, result: r.Result, unit: r.Unit }; });
  });
  return { total: listed.total, archiveSearched: listed.archiveSearched, params: params, rows: listed.rows, customer: !!customer };
}

function actTestReport_(p) {
  var fields = ['code', 'bookingId', 'bookingDate', 'locationCode', 'status'];
  var pick = function (idx) {
    if (p.bookingId) return idx.filter(function (s) { return s.bookingId === p.bookingId; });
    if (p.codes && p.codes.length) return idx.filter(function (s) { return p.codes.indexOf(s.code) >= 0; });
    if (p.locationCode && p.date) return idx.filter(function (s) { return s.locationCode === p.locationCode && s.bookingDate === p.date; });
    throw new Error('Choose a booking, or a location and date.');
  };
  var list = pick(sampleIndex_(fields));
  var cut = archivedBefore_();
  // Part of an old booking may be archived while an unfinished sample of it is still live.
  if (cut && (!list.length || list.some(function (s) { return s.bookingDate < cut; }) || (p.date && p.date < cut))) {
    list = pick(sampleIndex_(fields, null, null, ARCHIVE_TABS.Samples)).concat(list);
  }
  list = list.filter(function (s) { return s.status !== STATUS.REJECTED; }).sort(function (a, b) {
    if (!!a._tab !== !!b._tab) return a._tab ? -1 : 1;
    return a._row - b._row;
  });
  if (!list.length) throw new Error('No samples found for this report.');
  list = samplesAt_(list);
  var m = getMasters_();
  var loc = findBy_(m.locations, 'Code', list[0].locationCode) || {};
  var res = resultsForSamples_(list);
  var methods = {};
  m.parameters.forEach(function (x) { if (x.Method) methods[x.Name] = x.Method; });
  return {
    labName: setting_('Lab Name'), title: setting_('Report Title'), footer: setting_('Report Footer'), generatedAt: now_(),
    location: { code: list[0].locationCode, name: list[0].locationName, company: list[0].company, address: loc.Address || '' },
    bookingIds: list.map(function (s) { return s.bookingId; }).filter(function (v, i, a) { return a.indexOf(v) === i; }),
    bookingDates: list.map(function (s) { return s.bookingDate; }).filter(function (v, i, a) { return a.indexOf(v) === i; }),
    methods: methods,
    samples: list.map(function (s) {
      var o = publicSample_(s);
      o.results = publicResults_(res[s.code]);
      return o;
    })
  };
}

// ======================================================================================
// Printed test reports (one per sample, in the format of its sample type)
// ======================================================================================
/**
 * Everything the printed report of one reported sample shows. Rows are the results actually entered (so a
 * parameter added or removed later shows up as tested), ordered as in Parameters & Limits; the report texts
 * (specification, permissible limit, test method) come from the masters.
 */
/** Reports approved in the new tool still waiting to be printed (history imported from the old sheet was printed back then). */
function awaitingPrint_(s) {
  return s.status === STATUS.REPORTED && !s.certificateNo && s.reviewedBy !== LEGACY_USER;
}

function reportOf_(s, resultRows, m) {
  m = m || getMasters_();
  var type = findBy_(m.sampleTypes, 'Code', s.typeCode) || {};
  var loc = findBy_(m.locations, 'Code', s.locationCode) || {};
  var specOf = {}, paramOf = {};
  m.specs.forEach(function (x) { if (x['Sample Type'] === s.typeCode) specOf[x.Parameter] = x; });
  m.parameters.forEach(function (x) { paramOf[x.Code] = x; });
  var order = function (r) { var sp = specOf[r['Parameter Code']]; var n = sp ? num_(sp['Sort Order']) : null; return n === null ? 1e9 : n; };
  var rows = (resultRows || []).map(function (r, i) { return { r: r, i: i }; })
    .sort(function (a, b) { return (order(a.r) - order(b.r)) || (a.i - b.i); })
    .map(function (x) {
      var r = x.r, sp = specOf[r['Parameter Code']] || {}, pa = paramOf[r['Parameter Code']] || {};
      var stored = r.Limit && r.Limit !== 'Not set' && r.Limit !== 'Report only' ? r.Limit : '';
      return {
        name: r.Parameter, unit: r.Unit || sp.Unit || '-', result: r.Display,
        limit: sp['Report Limit'] || stored || '-', permissible: sp['Permissible Limit'] || '-',
        method: sp['Test Method'] || pa.Method || '-', outcome: r.Result
      };
    });
  return {
    code: s.code, bookingId: s.bookingId, typeCode: s.typeCode, typeName: s.typeName,
    layout: type['Report Layout'] === 'Desirable + Permissible' ? 'desirable-permissible' : 'specification',
    standard: type['Report Standard'] || '',
    issuedTo: { name: s.locationName, company: s.company, address: loc.Address || '' },
    attn: s.concernedPerson, issueDate: s.reportingDate, samplingDate: s.bookingDate, bookingDate: s.bookingDate,
    details: s.details, sampleLocation: s.sampleLocation || '', quantity: [s.quantity, s.unit].filter(String).join(' '), packaging: s.packaging,
    sampleType: s.category || s.typeName, remarks: s.reportRemarks || s.resultRemarks || '', finalResult: s.finalResult,
    rows: rows, archived: !!s.archived, legacy: s.reviewedBy === LEGACY_USER,
    certificateNo: s.certificateNo, printedBy: s.printedBy, printedAt: s.printedAt,
    sentToDlf: s.sentToDlf === 'Yes', sentOn: s.sentOn, sentBy: s.sentBy
  };
}

/** Reported samples by print state: toPrint (no certificate yet), notSent (printed, not sent to DLF), sent, all. */
function actPrintQueue_(p) {
  var show = p.show || 'toPrint';
  var fields = ['bookingDate', 'locationCode', 'locationName', 'typeCode', 'typeName', 'category', 'details', 'status', 'finalResult',
    'reportingDate', 'certificateNo', 'printedAt', 'sentToDlf', 'sentOn', 'bookingId', 'reviewedBy', 'sampleLocation'];
  var q = String(p.q || '').trim().toLowerCase();
  var list = sampleIndex_(fields).filter(function (s) {
    if (s.status !== STATUS.REPORTED) return false;
    if (show === 'toPrint' && !awaitingPrint_(s)) return false;
    if (show === 'notSent' && (!s.certificateNo || s.sentToDlf === 'Yes')) return false;
    if (show === 'sent' && s.sentToDlf !== 'Yes') return false;
    if (p.locationCode && s.locationCode !== p.locationCode) return false;
    if (p.typeCode && s.typeCode !== p.typeCode) return false;
    if (p.from && s.reportingDate < p.from) return false;
    if (p.to && s.reportingDate > p.to) return false;
    if (q && (s.code + ' ' + s.details + ' ' + s.certificateNo + ' ' + s.bookingId + ' ' + s.locationName + ' ' + s.sampleLocation).toLowerCase().indexOf(q) < 0) return false;
    return true;
  }).sort(function (a, b) {
    if (a.reportingDate !== b.reportingDate) return a.reportingDate < b.reportingDate ? (show === 'toPrint' ? -1 : 1) : (show === 'toPrint' ? 1 : -1);
    return a._row - b._row;
  });
  var limit = 500;
  return {
    total: list.length,
    rows: list.slice(0, limit).map(function (s) {
      return {
        code: s.code, bookingId: s.bookingId, bookingDate: s.bookingDate, locationName: s.locationName, typeName: s.typeName, category: s.category,
        details: s.details, sampleLocation: s.sampleLocation, finalResult: s.finalResult, reportingDate: s.reportingDate, certificateNo: s.certificateNo, printedAt: s.printedAt,
        sentToDlf: s.sentToDlf === 'Yes', sentOn: s.sentOn
      };
    })
  };
}

function reportSamples_(codes) {
  codes = (codes || []).map(function (c) { return String(c || '').trim(); }).filter(String);
  if (!codes.length) throw new Error('Choose at least one sample.');
  if (codes.length > 50) throw new Error('Print at most 50 reports at a time.');
  var live = samplesByCodes_(codes);
  return codes.map(function (c, i) {
    var s = live[i] || anySampleByCode_(c);
    if (s.status !== STATUS.REPORTED) throw new Error('Sample ' + c + ' has not been reviewed and approved yet, so it has no report.');
    return s;
  });
}

function actReportData_(p) {
  var list = reportSamples_(p.codes);
  var res = resultsForSamples_(list);
  var m = getMasters_();
  return { reports: list.map(function (s) { return reportOf_(s, res[s.code], m); }) };
}

/**
 * After printing: the certificate (pre-printed report sheet) number of each report. All or nothing.
 * A number already used for another sample is refused; replacing a sample's own number needs reprint = true.
 */
function actRecordPrint_(p, user) {
  var items = p.items || [];
  if (!items.length) throw new Error('Nothing to record.');
  if (items.length > 50) throw new Error('Record at most 50 reports at a time.');
  var done = [];
  withLock_(function () {
    var errors = [], seen = {};
    var clean = items.map(function (it) {
      var cert = '', remarks = '';
      try { cert = cleanText_(it.certificateNo, 40, 'Certificate number'); } catch (e) { errors.push(it.code + ': ' + e.message); }
      try { remarks = cleanText_(it.remarks, 300, 'Remarks'); } catch (e) { errors.push(it.code + ': ' + e.message); }
      if (!cert) errors.push(it.code + ': enter the certificate number the report was printed on.');
      var k = cert.toLowerCase();
      if (cert && seen[k]) errors.push('Certificate ' + cert + ' is entered for two reports (' + seen[k] + ' and ' + it.code + ').');
      seen[k] = it.code;
      return { code: String(it.code || '').trim(), cert: cert, remarks: remarks };
    });
    var found = samplesByCodes_(clean.map(function (c) { return c.code; }));
    var used = {};
    sampleIndex_(['certificateNo']).forEach(function (x) { if (x.certificateNo) used[String(x.certificateNo).toLowerCase()] = x.code; });
    sampleIndex_(['certificateNo'], null, null, ARCHIVE_TABS.Samples).forEach(function (x) { if (x.certificateNo) used[String(x.certificateNo).toLowerCase()] = x.code; });
    clean.forEach(function (c, i) {
      var s = found[i];
      if (!s) { errors.push(c.code + ': ' + (archiveRowOf_()[c.code] ? 'archived samples can no longer be changed.' : 'sample not found.')); return; }
      if (s.status !== STATUS.REPORTED) { errors.push(c.code + ': not reviewed and approved yet.'); return; }
      var other = c.cert && used[c.cert.toLowerCase()];
      if (other && other !== s.code) errors.push('Certificate ' + c.cert + ' is already recorded for sample ' + other + '.');
      if (s.certificateNo && s.certificateNo !== c.cert && !p.reprint) errors.push(c.code + ': already printed on certificate ' + s.certificateNo + '. Use Reprint to record a new one.');
      c.sample = s;
    });
    if (errors.length) throw new Error(errors.join('\n'));
    var nowStr = now_();
    clean.forEach(function (c) {
      var s = c.sample;
      done.push({ code: s.code, cert: c.cert, was: s.certificateNo && s.certificateNo !== c.cert ? s.certificateNo : '' });
      s.certificateNo = c.cert;
      s.reportRemarks = c.remarks;
      s.printedBy = user.username;
      s.printedAt = nowStr;
      s.updatedBy = user.username;
      s.updatedAt = nowStr;
    });
    saveSamples_(clean.map(function (c) { return c.sample; }));
  });
  done.forEach(function (d) {
    audit_(user.username, d.was ? 'Report reprinted' : 'Report printed', d.code, 'Certificate ' + d.cert + (d.was ? ' (was ' + d.was + ')' : ''));
  });
  return { recorded: done.length };
}

/** Marks printed reports as sent (or not sent) to the DLF team. */
function actMarkSent_(p, user) {
  var codes = (p.codes || []).map(function (c) { return String(c || '').trim(); }).filter(String);
  if (!codes.length) throw new Error('Choose at least one report.');
  if (codes.length > 200) throw new Error('Mark at most 200 reports at a time.');
  var sent = p.sent !== false;
  var today = today_();
  var on = sent ? String(p.date || today) : '';
  if (sent && (!/^\d{4}-\d{2}-\d{2}$/.test(on) || on > today)) throw new Error('Choose the date it was sent (not in the future).');
  var changed = [];
  withLock_(function () {
    var found = samplesByCodes_(codes), errors = [];
    found.forEach(function (s, i) {
      if (!s) { errors.push(codes[i] + ': ' + (archiveRowOf_()[codes[i]] ? 'archived samples can no longer be changed.' : 'sample not found.')); return; }
      if (s.status !== STATUS.REPORTED || !s.certificateNo) errors.push(s.code + ': print the report and record its certificate number first.');
      else if (sent && on < s.reportingDate) errors.push(s.code + ': sent date is before the report was approved (' + s.reportingDate + ').');
    });
    if (errors.length) throw new Error(errors.join('\n'));
    var nowStr = now_();
    found.forEach(function (s) {
      if ((s.sentToDlf === 'Yes') === sent && (!sent || s.sentOn === on)) return;
      s.sentToDlf = sent ? 'Yes' : '';
      s.sentOn = on;
      s.sentBy = sent ? user.username : '';
      s.updatedBy = user.username;
      s.updatedAt = nowStr;
      changed.push(s);
    });
    saveSamples_(changed);
  });
  changed.forEach(function (s) {
    audit_(user.username, sent ? 'Report sent to DLF' : 'Report marked not sent', s.code, sent ? 'Certificate ' + s.certificateNo + ', sent on ' + on : 'Certificate ' + s.certificateNo);
  });
  return { changed: changed.length };
}

// ======================================================================================
// MIS dashboard (customers: their own locations; staff: any company / location)
// ======================================================================================
function misRange_(p, today) {
  var fyStart = num_(setting_('Financial Year Start Month')) || 4;
  var kind = p.kind || 'fy';
  var r;
  if (kind === 'month') r = Lib.periodRange('monthly', today);
  else if (kind === '3m') { var m = Lib.periodRange('monthly', today); r = { from: Lib.periodRange('monthly', Lib.addDays(Lib.addDays(m.from, -1).slice(0, 8) + '01', -1)).from, to: m.to }; r.label = 'Last 3 months'; }
  else if (kind === 'custom') r = Lib.customRange(String(p.from || ''), String(p.to || ''));
  else { kind = 'fy'; r = Lib.fyRange(today, fyStart); }
  var to = r.to > today ? today : r.to;
  return { kind: kind, from: r.from, to: to < r.from ? r.from : to, label: kind === 'month' ? 'This month (' + r.label + ')' : r.label };
}

function actMis_(p, user) {
  p = p || {};
  var today = today_();
  var range = misRange_(p, today);
  var customer = !!user && isCustomer_(user);
  var m = getMasters_();
  var locs = m.locations.filter(function (l) {
    if (customer && !customerSees_(user, l.Code)) return false;
    if (!customer && p.company && l.Company !== p.company) return false;
    if (!customer && p.locationCode && l.Code !== p.locationCode) return false;
    return true;
  });
  var scope = customer ? 'c:' + user.locations.join(',') : 's:' + (p.company || '') + ':' + (p.locationCode || '');
  var key = ['mis', version_('DATA_VERSION'), version_('MASTERS_VERSION'), today, range.kind, range.from, range.to, scope, props_().SPREADSHEET_ID || ''].join(':');
  var out = cached_(key, 300, function () {
    var codes = {};
    locs.forEach(function (l) { codes[l.Code] = true; });
    var fields = ['bookingDate', 'locationCode', 'locationName', 'company', 'typeCode', 'typeName', 'status', 'finalResult', 'reportingDate', 'dueDate', 'sampleLocation'];
    var prev = Lib.previousRange(range.from, range.to);
    var index = sampleIndex_(fields);
    var cut = archivedBefore_();
    var withArchive = !!cut && range.from < cut; // the period itself reaches into archived years
    if (withArchive) index = index.concat(notLive_(index, sampleIndex_(fields, null, null, ARCHIVE_TABS.Samples)));
    // only the "vs previous period" count needs the archive: read just the columns it uses
    else if (cut && prev.from < cut) index = index.concat(notLive_(index, sampleIndex_(['bookingDate', 'locationCode', 'status', 'finalResult'], null, null, ARCHIVE_TABS.Samples)));
    // a location that left the masters still counts under its code
    index = index.filter(function (s) { return codes[s.locationCode] || (!customer && !p.company && !p.locationCode); });
    var anyFail = index.some(function (s) { return s.finalResult === 'Fail' && s.bookingDate >= range.from && s.bookingDate <= range.to; });
    var res = Lib.mis(index, {
      from: range.from, to: range.to,
      locations: locs.filter(active_).map(function (l) { return { code: l.Code, name: l['Location Name'] }; }),
      types: m.sampleTypes.filter(active_).map(function (t) { return { code: t.Code, name: t.Name }; }),
      failParams: anyFail ? failParams_(withArchive) : {}
    });
    // recent failures: a few full rows, with which parameters failed (names only)
    var fp = anyFail ? failParams_(withArchive) : {};
    var full = res.recentFailed.length ? samplesByCodes_(res.recentFailed) : [];
    res.recentFailed = res.recentFailed.map(function (c, i) {
      var s = full[i] || anySampleByCode_(c);
      return { code: s.code, bookingDate: s.bookingDate, reportingDate: s.reportingDate, locationCode: s.locationCode, locationName: s.locationName,
        typeName: s.typeName, category: s.category, details: s.details, sampleLocation: s.sampleLocation, failed: (fp[s.code] || []).map(function (x) { return x.name; }) };
    });
    return res;
  });
  out.range = range;
  out.customer = customer;
  if (!customer) {
    out.companies = m.locations.map(function (l) { return l.Company; }).filter(function (c, i, a) { return c && a.indexOf(c) === i; }).sort();
    out.scope = { company: p.company || '', locationCode: p.locationCode || '' };
  }
  return out;
}

// ------------------------------------------------------------------ report details from the Drive formats
/**
 * Report details taken from the lab's report formats (Drive → Formats: Food, Water, Ice Cube, Swab, Air Swab).
 * Setup writes them only into empty cells and adds missing rows; nothing that is filled in is ever changed.
 */
var REPORT_DEFAULTS = {
  types: { FD: ['IFSA', 'Specification'], WT: ['IS 10500:2012', 'Desirable + Permissible'], SW: ['', 'Specification'], AS: ['', 'Specification'] },
  parameters: [
    { Code: 'PH', Name: 'pH Value (@ 25°C)', 'Sort Order': 5, Active: 'Yes' },
    { Code: 'TDS', Name: 'Total Dissolved Solid', 'Sort Order': 6, Active: 'Yes' }
  ],
  // [type, parameter, unit, report limit, permissible limit, test method]
  specs: [
    ['FD', 'TPC', 'cfu/g', '<10^6', '', 'IS 5402: Part 1: 2021'],
    ['FD', 'COLI', 'cfu/g', '<10', '', 'IS 5401 Part-1 2012'],
    ['FD', 'ECOLI', '/g', '<10', '', 'IS 5887 Part-1 1976'],
    ['FD', 'YM', 'cfu/g', 'Not Specified', '', 'IS 5403:1999'],
    ['WT', 'COLI', '/100ml', 'Absent', 'No relaxation', 'IS 15185:2016'],
    ['WT', 'ECOLI', '/100ml', 'Absent', 'No relaxation', 'IS 15185:2016'],
    ['WT', 'PH', '-', '6.5 - 8.5', 'No relaxation', 'IS 3025 (Part 11):2022'],
    ['WT', 'TDS', 'mg/l', 'Max 500', 'Max 2000', 'IS 3025 (Part 16):2023'],
    ['SW', 'COLI', 'cfu/swab', '-', '', 'IS 5401 Part-1 2012'],
    ['SW', 'ECOLI', '/swab', '-', '', 'IS 5887 Part-1 1976'],
    ['AS', 'TPC', 'cfu/plate', '-', '', 'IS 5402: Part 1: 2021']
  ],
  // Added switched off (Active = No): the Water format lists them, the Ice Cube format does not.
  newSpecs: { PH: { notCategory: 'Ice Cube', sort: 20 }, TDS: { notCategory: 'Ice Cube', sort: 21 } }
};

function fillReportDefaults_() {
  var filled = 0, added = [];
  var fill = function (row, col, v) { if (v !== '' && (row[col] === '' || row[col] === undefined || row[col] === null)) { row[col] = v; return 1; } return 0; };
  // sample types
  var types = readTable_('M_SampleTypes').rows, typeUpd = [];
  types.forEach(function (t) {
    var d = REPORT_DEFAULTS.types[t.Code];
    if (!d) return;
    var n = fill(t, 'Report Standard', d[0]) + fill(t, 'Report Layout', d[1]);
    if (n) { filled += n; typeUpd.push(t); }
  });
  updateRows_('M_SampleTypes', typeUpd);
  // parameters
  var params = readTable_('M_Parameters').rows;
  var newParams = REPORT_DEFAULTS.parameters.filter(function (p) { return !findBy_(params, 'Code', p.Code); });
  appendRows_('M_Parameters', newParams);
  newParams.forEach(function (p) { added.push('parameter ' + p.Name); });
  // specs
  var specs = readTable_('M_Specs').rows, specUpd = [], newSpecs = [];
  var cats = readTable_('M_SampleCategories').rows;
  REPORT_DEFAULTS.specs.forEach(function (d) {
    var row = specs.filter(function (x) { return x['Sample Type'] === d[0] && String(x.Parameter).toUpperCase() === d[1]; })[0];
    var hasType = types.some(function (t) { return t.Code === d[0]; });
    if (!row) {
      var extra = REPORT_DEFAULTS.newSpecs[d[1]];
      if (!extra || !hasType) return;
      var only = cats.filter(function (c) { return c['Sample Type'] === d[0] && String(c.Category).toLowerCase() !== extra.notCategory.toLowerCase(); })
        .map(function (c) { return c.Category; });
      newSpecs.push({
        'Sample Type': d[0], Parameter: d[1], 'Result Type': 'Numeric', Options: '', Unit: d[2], 'Limit Type': '', Min: '', Max: '', 'Allowed Values': '',
        Mandatory: 'No', 'Sort Order': extra.sort, Active: 'No', Categories: only.join('|'), 'Report Limit': d[3], 'Permissible Limit': d[4], 'Test Method': d[5]
      });
      added.push(d[0] + ' ' + d[1] + ' (switched off)');
      return;
    }
    var n = fill(row, 'Unit', d[2]) + fill(row, 'Report Limit', d[3]) + fill(row, 'Permissible Limit', d[4]) + fill(row, 'Test Method', d[5]);
    if (n) { filled += n; specUpd.push(row); }
  });
  updateRows_('M_Specs', specUpd);
  appendRows_('M_Specs', newSpecs);
  return { filled: filled, added: added };
}

// ======================================================================================
// Masters, users, settings (Admin)
// ======================================================================================
function actMasterList_(p) {
  var def = MASTERS[p.master];
  if (!def) throw new Error('Unknown master.');
  var rows = readTable_(def.sheet).rows.sort(bySort_(def.label));
  var refs = {};
  def.fields.forEach(function (f) {
    if (f.type === 'ref') {
      var rdef = MASTERS[f.ref];
      refs[f.ref] = readTable_(rdef.sheet).rows.sort(bySort_(rdef.label)).map(function (r) {
        return { value: String(r[rdef.key[0]]), label: rdef.key[0] === rdef.label ? String(r[rdef.label]) : r[rdef.key[0]] + ' — ' + r[rdef.label], active: active_(r) };
      });
    }
  });
  return {
    master: p.master, title: def.title, key: def.key, fields: def.fields, refs: refs,
    rows: rows.map(function (r) {
      var o = {};
      def.fields.forEach(function (f) { o[f.name] = r[f.name] === undefined ? '' : r[f.name]; });
      return o;
    }),
    masters: Object.keys(MASTERS).map(function (k) { return { key: k, title: MASTERS[k].title }; })
  };
}

function actMasterSave_(p, user) {
  var def = MASTERS[p.master];
  if (!def) throw new Error('Unknown master.');
  var rec = p.record || {};
  var errors = [];
  var clean = {};
  var m = getMasters_();
  def.fields.forEach(function (f) {
    var v = rec[f.name];
    if (f.type === 'bool') { clean[f.name] = yes_(v) ? 'Yes' : 'No'; return; }
    v = String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim();
    if (f.name === 'Code' || (f.pattern && def.key.indexOf(f.name) >= 0)) v = v.toUpperCase();
    if (f.required && !v) { errors.push(f.name + ' is required.'); return; }
    if (v && f.pattern && !new RegExp(f.pattern).test(v)) errors.push(f.name + ' must match ' + f.pattern.replace(/[\^$]/g, '') + ' (capital letters/digits).');
    if (v && f.type === 'number') {
      var n = num_(v);
      if (n === null) errors.push(f.name + ' must be a number.');
      else if (f.min !== undefined && n < f.min) errors.push(f.name + ' must be at least ' + f.min + '.');
    }
    if (v && f.type === 'select' && f.options.indexOf(v) < 0) errors.push(f.name + ' must be one of: ' + f.options.filter(String).join(', '));
    if (v && f.type === 'ref') {
      var rdef = MASTERS[f.ref];
      if (!findBy_(m[f.ref], rdef.key[0], v)) errors.push(f.name + ' "' + v + '" does not exist in ' + rdef.title + '.');
    }
    if (v.length > 300) errors.push(f.name + ' is too long.');
    clean[f.name] = v;
  });
  if (p.master === 'specs') validateSpec_(clean, errors);
  if (errors.length) throw new Error(errors.join('\n'));

  return withLock_(function () {
    var table = readTable_(def.sheet);
    var keyOf = function (r) { return def.key.map(function (k) { return String(r[k]).toUpperCase(); }).join('||'); };
    var existing = null;
    table.rows.forEach(function (r) { if (keyOf(r) === keyOf(clean)) existing = r; });
    if (p.isNew) {
      if (existing) throw new Error('A record with this ' + def.key.join(' + ') + ' already exists.');
      appendRows_(def.sheet, [clean]);
      audit_(user.username, 'Master added', '', def.title + ': ' + keyOf(clean));
    } else {
      if (!existing) throw new Error('Record not found (key fields cannot be changed).');
      var changes = [];
      def.fields.forEach(function (f) {
        if (String(existing[f.name]) !== String(clean[f.name])) changes.push(f.name + ': "' + existing[f.name] + '" → "' + clean[f.name] + '"');
        existing[f.name] = clean[f.name];
      });
      if (changes.length) {
        updateRows_(def.sheet, [existing]);
        audit_(user.username, 'Master edited', '', def.title + ' ' + keyOf(clean) + ': ' + changes.join('; '));
      }
    }
    bumpMasters_();
    return true;
  });
}

function validateSpec_(c, errors) {
  var cats = Lib.splitList(c.Categories);
  if (cats.length) {
    var known = getMasters_().categories.filter(function (x) { return x['Sample Type'] === c['Sample Type']; })
      .map(function (x) { return String(x.Category).toLowerCase(); });
    cats.forEach(function (x) { if (known.indexOf(x.toLowerCase()) < 0) errors.push('Category "' + x + '" does not exist for sample type ' + c['Sample Type'] + ' (Masters → Sample Categories).'); });
  }
  if (c['Permissible Limit'] && !c['Report Limit']) errors.push('Fill Report Limit (desirable limit) too when Permissible Limit is filled.');
  var type = c['Result Type'];
  var lt = c['Limit Type'];
  var opts = Lib.splitList(c.Options);
  var min = num_(c.Min), max = num_(c.Max);
  if (type === 'Qualitative') {
    if (opts.length < 2) errors.push('Qualitative results need at least two Options, e.g. Absent|Present.');
    if (lt && lt !== 'Allowed Values' && lt !== 'Report Only') errors.push('Qualitative results use "Allowed Values" (or Report Only) as limit type.');
    if (lt === 'Allowed Values') {
      var allowed = Lib.splitList(c['Allowed Values']);
      if (!allowed.length) errors.push('List the passing value(s) in Allowed Values, e.g. Absent.');
      allowed.forEach(function (a) {
        if (!opts.some(function (o) { return o.toLowerCase() === a.toLowerCase(); })) errors.push('Allowed value "' + a + '" is not one of the Options.');
      });
    }
  } else {
    if (lt === 'Allowed Values') errors.push('Numeric results use Max, Min or Range limits.');
    if ((lt === 'Max' || lt === 'Range') && max === null) errors.push('Enter the Max limit.');
    if ((lt === 'Min' || lt === 'Range') && min === null) errors.push('Enter the Min limit.');
    if (lt === 'Range' && min !== null && max !== null && min > max) errors.push('Min is greater than Max.');
  }
}

function actUserList_() {
  return {
    roles: ROLES,
    rows: readTable_('Users').rows.map(function (r) {
      return {
        username: r.Username, fullName: r['Full Name'], email: r.Email, roles: parseRoles_(r.Roles), active: active_(r),
        mustChange: yes_(r['Must Change Password']), lastLogin: r['Last Login'], locations: parseLocations_(r.Locations)
      };
    })
  };
}

function actUserSave_(p, user) {
  var username = String(p.username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw new Error('Username: 3–30 characters, lowercase letters, digits, dot, dash or underscore.');
  var fullName = cleanText_(p.fullName, 80, 'Full name');
  if (!fullName) throw new Error('Full name is required.');
  var email = cleanText_(p.email, 120, 'Email');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Email looks invalid.');
  var roles = (p.roles || []).filter(function (r) { return ROLES.indexOf(r) >= 0; });
  if (!roles.length) throw new Error('Choose at least one role.');
  var locations = '';
  if (roles.indexOf('Customer') >= 0) {
    if (roles.length > 1) throw new Error('Customer cannot be combined with other roles.');
    var picked = (p.locations || []).map(function (c) { return String(c).trim().toUpperCase(); }).filter(String);
    if (picked.indexOf('*') >= 0 || picked.indexOf('ALL') >= 0) locations = 'ALL';
    else {
      var known = getMasters_().locations.map(function (l) { return String(l.Code).toUpperCase(); });
      var bad = picked.filter(function (c) { return known.indexOf(c) < 0; });
      if (bad.length) throw new Error('Unknown location code(s): ' + bad.join(', '));
      if (!picked.length) throw new Error('Choose the locations this customer may see.');
      locations = picked.join(', ');
    }
  }
  var active = !!p.active;
  return withLock_(function () {
    ensureSheet_(ss_(), 'Users'); // adds the Locations column to older sheets
    dropTableCache_('Users');
    if (email) {
      var taken = readTable_('Users').rows.filter(function (r) {
        return String(r.Email || '').trim().toLowerCase() === email.toLowerCase() && String(r.Username).trim().toLowerCase() !== username;
      })[0];
      if (taken) throw new Error('This email is already saved for user ' + taken.Username + '. Each person needs their own email to sign in with it.');
    }
    var row = userRow_(username);
    if (p.isNew) {
      if (row) throw new Error('Username already exists.');
      var pwd = tempPassword_();
      createUser_({ username: username, fullName: fullName, email: email, roles: roles, active: active, locations: locations }, pwd);
      audit_(user.username, 'User added', '', username + ' (' + roles.join(', ') + (locations ? '; locations: ' + locations : '') + ')');
      return { tempPassword: pwd };
    }
    if (!row) throw new Error('User not found.');
    if (username === user.username && (!active || roles.indexOf('Admin') < 0)) throw new Error('You cannot remove your own Admin role or deactivate yourself.');
    var before = row.Roles + (row.Locations ? ' [' + row.Locations + ']' : '') + (active_(row) ? '' : ' (inactive)');
    row['Full Name'] = fullName;
    row.Email = email;
    row.Roles = roles.join(', ');
    row.Active = active ? 'Yes' : 'No';
    row.Locations = locations;
    updateRows_('Users', [row]);
    audit_(user.username, 'User edited', '', username + ': ' + before + ' → ' + row.Roles + (locations ? ' [' + locations + ']' : '') + (active ? '' : ' (inactive)'));
    return {};
  });
}

function actUserResetPassword_(p, user) {
  return { tempPassword: withLock_(function () { return resetPassword_(p.username, user.username); }) };
}

function actSettingsGet_() {
  var map = settingsMap_();
  return { rows: SETTINGS.map(function (s) { return { key: s.key, value: map[s.key], desc: s.desc }; }), tokens: Lib.CODE_TOKENS };
}

function actSettingsSave_(p, user) {
  var vals = p.values || {};
  var cur = settingsMap_();
  var next = {};
  SETTINGS.forEach(function (s) { next[s.key] = vals[s.key] === undefined ? cur[s.key] : String(vals[s.key]).trim(); });
  var errors = [];
  var tErr = Lib.validateCodeTemplate(next['Sample Code Template'], next['Sequence Reset']);
  if (tErr) errors.push(tErr);
  var digits = num_(next['Sequence Digits']);
  if (digits === null || digits < 1 || digits > 8 || Math.floor(digits) !== digits) errors.push('Sequence Digits must be a whole number 1–8.');
  ['Require Review'].forEach(function (k) { if (['Yes', 'No'].indexOf(next[k]) < 0) errors.push(k + ' must be Yes or No.'); });
  var back = num_(next['Max Backdate Days']);
  if (back === null || back < 0) errors.push('Max Backdate Days must be 0 or more.');
  var hours = num_(next['Session Hours']);
  if (hours === null || hours <= 0 || hours > 6) errors.push('Session Hours must be between 0.25 and 6.');
  if (!/^[A-Za-z_]+(\/[A-Za-z_+\-]+)+$/.test(next.Timezone || '')) errors.push('Timezone is not valid (e.g. Asia/Kolkata).');
  var fyMonth = num_(next['Financial Year Start Month']);
  if (fyMonth === null || fyMonth < 1 || fyMonth > 12 || Math.floor(fyMonth) !== fyMonth) errors.push('Financial Year Start Month must be a month number 1–12 (4 = April).');
  if (errors.length) throw new Error(errors.join('\n'));
  return withLock_(function () {
    var rows = readTable_('Settings').rows;
    var changes = [];
    SETTINGS.forEach(function (s) {
      var r = findBy_(rows, 'Key', s.key);
      if (!r) { appendRows_('Settings', [{ Key: s.key, Value: next[s.key], Description: s.desc }]); return; }
      if (String(r.Value) !== next[s.key]) {
        changes.push(s.key + ': "' + r.Value + '" → "' + next[s.key] + '"');
        r.Value = next[s.key];
        updateRows_('Settings', [r]);
      }
    });
    if (changes.length) audit_(user.username, 'Settings changed', '', changes.join('; '));
    REQ_.settings = null;
    return true;
  });
}

// ------------------------------------------------------------------- archive
/** Start of the current financial year: everything finished before it may be archived. */
function archiveCutoff_() {
  return Lib.fyRange(today_(), num_(setting_('Financial Year Start Month')) || 4).from;
}

/**
 * Works out what an archive run would move. Finished samples (Reported or Rejected) booked before
 * the cutoff go, with their Results and Audit rows. Unfinished samples always stay live.
 */
function archivePlan_(cutoff) {
  var plan = { cutoff: cutoff, samples: [], keepOld: 0, codes: {}, results: [], audit: [] };
  plan.unprinted = 0;
  sampleIndex_(['bookingDate', 'status', 'certificateNo', 'reviewedBy']).forEach(function (s) {
    if (!s.bookingDate || s.bookingDate >= cutoff) return;
    if (s.status === STATUS.REPORTED || s.status === STATUS.REJECTED) {
      plan.samples.push(s._row); plan.codes[s.code] = true;
      if (awaitingPrint_(s)) plan.unprinted++;
    }
    else plan.keepOld++;
  });
  if (plan.samples.length) {
    readColumns_('Results', ['Sample Code']).forEach(function (r) { if (plan.codes[r['Sample Code']]) plan.results.push(r._row); });
    readColumns_('Audit', ['Sample Code', 'Timestamp']).forEach(function (a) {
      if (a['Sample Code'] ? plan.codes[a['Sample Code']] : (a.Timestamp && a.Timestamp.slice(0, 10) < cutoff)) plan.audit.push(a._row);
    });
  }
  return plan;
}

function actArchivePreview_() {
  var cutoff = archiveCutoff_();
  var plan = archivePlan_(cutoff);
  return {
    cutoff: cutoff, fy: Lib.fyRange(today_(), num_(setting_('Financial Year Start Month')) || 4).label,
    samples: plan.samples.length, results: plan.results.length, audit: plan.audit.length, keepOld: plan.keepOld, unprinted: plan.unprinted,
    archivedBefore: archivedBefore_(), liveSamples: Math.max(0, info_('Samples').lastRow - 1)
  };
}

function actArchiveRun_(p, user) {
  var cutoff = archiveCutoff_();
  if (p.cutoff !== cutoff) throw new Error('The archive date has changed — check again before archiving.');
  var res = withLock_(function () { return archiveBefore_(cutoff, user.username); });
  audit_(user.username, 'Archived', '', res.samples + ' finished sample(s) booked before ' + cutoff + ', ' + res.results + ' result row(s), ' + res.audit + ' history row(s)');
  return res;
}

/** Raw cell value → safe to write back (text that looks like a formula stays text). */
function rawForWrite_(v) {
  if (typeof v === 'string' && /^[=+\-@]/.test(v) && Lib.toNumber(v) === null) return "'" + v;
  return v;
}

/**
 * Moves the planned rows of one tab to its archive tab: copy first (skipping rows already there),
 * check the copy, then rewrite the live tab with the remaining rows. Returns the number moved.
 */
function moveRows_(name, rowNumbers, keyHeaders) {
  if (!rowNumbers.length) return 0;
  var ss = ss_(), info = info_(name), def = defOf_(name);
  var width = info.headers.length, last = info.lastRow;
  var all = info.sh.getRange(2, 1, last - 1, width).getValues();
  var move = {};
  rowNumbers.forEach(function (r) { move[r] = true; });
  var moving = [], keeping = [];
  all.forEach(function (row, i) { (move[i + 2] ? moving : keeping).push(row); });

  // 1. Archive tab with every live column (new columns are added to it as needed).
  var archName = ARCHIVE_TABS[name];
  var arch = ss.getSheetByName(archName) || ss.insertSheet(archName);
  var aLastCol = arch.getLastColumn();
  var aHeaders = aLastCol ? arch.getRange(1, 1, 1, aLastCol).getValues()[0].map(function (h) { return String(h).trim(); }) : [];
  var missing = info.headers.filter(function (h) { return h && aHeaders.indexOf(h) < 0; });
  if (missing.length) {
    aHeaders = addMissingHeaders_(arch, aHeaders, missing);
    arch.setFrozenRows(1);
  }
  // Skip rows already in the archive (an interrupted earlier run), so nothing is doubled.
  // keyHeaders: the columns that identify a row; empty = the whole row.
  var keys = (keyHeaders && keyHeaders.length ? keyHeaders : info.headers).filter(function (h) { return h; });
  var liveIdx = keys.map(function (h) { return info.headers.indexOf(h); }), archIdx = keys.map(function (h) { return aHeaders.indexOf(h); });
  var keyOf = function (row, idx) {
    return idx.map(function (i) { var v = i < 0 ? '' : row[i]; return isDate_(v) ? 'D' + v.getTime() : String(v === null ? '' : v); }).join('\u0001');
  };
  var already = {};
  if (arch.getLastRow() > 1) arch.getRange(2, 1, arch.getLastRow() - 1, aHeaders.length).getValues().forEach(function (r) { already[keyOf(r, archIdx)] = true; });
  var toCopy = moving.filter(function (row) { return !already[keyOf(row, liveIdx)]; });
  if (toCopy.length) {
    var map = aHeaders.map(function (h) { return info.headers.indexOf(h); });
    var values = toCopy.map(function (row) { return map.map(function (i) { return i < 0 ? '' : rawForWrite_(row[i]); }); });
    var formats = toCopy.map(function () { return aHeaders.map(function (h) { return formatFor_(def.dates && def.dates[h]); }); });
    var start = arch.getLastRow() + 1;
    room_(arch, start + values.length - 1, aHeaders.length);
    var range = arch.getRange(start, 1, values.length, aHeaders.length);
    range.setNumberFormats(formats);
    range.setValues(values);
    SpreadsheetApp.flush();
    if (arch.getLastRow() !== start + values.length - 1) throw new Error('Archive copy of ' + name + ' could not be confirmed; nothing was removed.');
  }
  changed_(archName);

  // 2. Live tab keeps only the other rows (written over the top, then the leftover rows deleted).
  if (keeping.length) {
    var kRange = info.sh.getRange(2, 1, keeping.length, width);
    kRange.setNumberFormats(keeping.map(function () { return info.headers.map(function (h) { return formatFor_(def.dates && def.dates[h]); }); }));
    kRange.setValues(keeping.map(function (row) { return row.map(rawForWrite_); }));
  }
  safeDeleteRows_(info.sh, keeping.length + 2, last - 1 - keeping.length);
  changed_(name);
  return moving.length;
}

function archiveBefore_(cutoff, by) {
  var prev = archivedBefore_();
  var plan = archivePlan_(cutoff);
  var out = { cutoff: cutoff, samples: plan.samples.length, results: plan.results.length, audit: plan.audit.length, keepOld: plan.keepOld };
  if (!plan.samples.length && !plan.audit.length) return out;
  // Results and history first: if anything stops half-way, the samples are still live and a re-run finishes the job.
  moveRows_('Results', plan.results, ['Sample Code', 'Parameter Code']);
  moveRows_('Audit', plan.audit, []);
  moveRows_('Samples', plan.samples, ['Sample Code']);
  if (!prev || cutoff > prev) {
    PropertiesService.getScriptProperties().setProperty('ARCHIVED_BEFORE', cutoff);
    props_().ARCHIVED_BEFORE = cutoff;
  }
  bump_('DATA_VERSION');
  return out;
}

// ------------------------------------------------------------------- legacy import
/**
 * Reads locations from the old "Booking DLF" sheet ('Location List' tab: name, code) and picks,
 * for each code, the name most recently used in 'Booking Data'. Adds only codes not present yet.
 */
function importLegacyLocations_(spreadsheetId) {
  if (!spreadsheetId) throw new Error('Enter the spreadsheet ID of the old sheet.');
  var legacy = SpreadsheetApp.openById(spreadsheetId);
  var list = legacy.getSheetByName('Location List');
  if (!list) throw new Error('The old sheet has no "Location List" tab.');
  var pairs = list.getRange(2, 1, Math.max(list.getLastRow() - 1, 1), 2).getValues()
    .filter(function (r) { return r[0] && r[1]; })
    .map(function (r) { return { name: String(r[0]).trim(), code: String(r[1]).trim().toUpperCase() }; });
  var lastIndex = {};
  var booking = legacy.getSheetByName('Booking Data');
  if (booking && booking.getLastRow() > 2) {
    booking.getRange(3, 3, booking.getLastRow() - 2, 1).getValues().forEach(function (r, i) {
      var n = String(r[0]).trim();
      if (n) lastIndex[n] = i;
    });
  }
  var best = {};
  pairs.forEach(function (p) {
    var score = lastIndex[p.name] === undefined ? -1 : lastIndex[p.name];
    if (!best[p.code] || score > best[p.code].score) best[p.code] = { name: p.name, score: score };
  });
  var existing = readTable_('M_Locations').rows.map(function (r) { return String(r.Code).toUpperCase(); });
  var added = [], skipped = [];
  Object.keys(best).sort().forEach(function (code, i) {
    if (existing.indexOf(code) >= 0) { skipped.push(code); return; }
    var parsed = splitLegacyLocation_(best[code].name, code);
    added.push({ Code: code, 'Location Name': parsed.site, Company: parsed.company, Address: '', 'Contact Person': '', 'Contact Mobile': '', 'Sort Order': i + 1, Active: 'Yes' });
  });
  if (added.length) appendRows_('M_Locations', added);
  bumpMasters_();
  return { added: added.map(function (a) { return a.Code + ' ' + a['Location Name']; }), skipped: skipped };
}

/** "Company Name (Unit info) (Site Name)-A" → { company: 'Company Name (Unit info)', site: 'Site Name' } */
function splitLegacyLocation_(name, code) {
  var s = String(name).replace(new RegExp('\\s*-\\s*' + code + '\\s*$'), '').trim();
  var m = /^(.*)\(([^()]*)\)\s*$/.exec(s);
  if (!m) return { company: '', site: s };
  return { company: m[1].trim(), site: m[2].trim() };
}

function actImportLegacyLocations_(p, user) {
  var id = String(p.spreadsheetId || setting_('Legacy Spreadsheet ID') || '').trim();
  var res = withLock_(function () { return importLegacyLocations_(id); });
  audit_(user.username, 'Imported locations', '', res.added.join('; '));
  return res;
}

// ------------------------------------------------------------------ legacy history
var LEGACY_PARAMS = [
  { header: 'total plate count', code: 'TPC' },
  { header: 'coliform count', code: 'COLI' },
  { header: 'e.coli', code: 'ECOLI' },
  { header: 'yeast & mould count', code: 'YM' }
];

/** "13/11/2026" or "13/11/2026 23:59:55" → "2026-11-13"; '' if not a valid date. */
function legacyDate_(v) {
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(v || '').trim());
  if (!m) return '';
  var iso = m[3] + '-' + Lib.pad(+m[2], 2) + '-' + Lib.pad(+m[1], 2);
  return Lib.isIsoDate(iso) ? iso : '';
}

/**
 * Turns an old free-text result into a structured one.
 * "Absent" → text · "<10" → q '<' v 10 · "2.9X10^3", "2.9 x 10^3", "2.9*10^3", "2.9 x 103" → v 2.9 e 3.
 * Anything else (typos such as "3.9X40^4") is kept exactly as typed, as text.
 */
function parseLegacyValue_(raw) {
  var t = String(raw || '').trim();
  if (!t) return null;
  if (/^(absent|present)$/i.test(t)) {
    var word = t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
    return { q: '', v: '', e: '', text: word, display: word, num: '' };
  }
  var m = /^([<>])?\s*(\d+(?:\.\d+)?)$/.exec(t);
  if (m) return { q: m[1] || '=', v: m[2], e: '0', text: '', display: Lib.formatNumeric(m[1] || '=', Number(m[2]), 0), num: String(Number(m[2])) };
  m = /^([<>])?\s*(\d+(?:\.\d+)?)\s*[xX*×]\s*10\s*\^?\s*(\d{1,2})$/.exec(t);
  if (m) {
    var v = Number(m[2]), e = Number(m[3]);
    return { q: m[1] || '=', v: m[2], e: String(e), text: '', display: Lib.formatNumeric(m[1] || '=', v, e), num: String(Lib.roundSig(v * Math.pow(10, e), 10)) };
  }
  return { q: '', v: '', e: '', text: t, display: t, num: '', unparsed: true };
}

/**
 * Copies past samples and their results from the old "Booking Data" tab into Samples/Results.
 * Old sample codes are kept. Safe to run repeatedly: samples whose code already exists are
 * skipped, so a later run picks up only new rows. Each run imports at most `maxRows` samples.
 */
function importLegacyHistory_(spreadsheetId, by, maxRows) {
  if (!spreadsheetId) throw new Error('Enter the spreadsheet ID of the old sheet (or set "Legacy Spreadsheet ID" in Settings).');
  maxRows = maxRows || 4000;
  var legacy = SpreadsheetApp.openById(spreadsheetId);
  var sh = legacy.getSheetByName('Booking Data');
  if (!sh) throw new Error('The old sheet has no "Booking Data" tab.');
  importLegacyLocations_(spreadsheetId); // make sure every location code exists

  var lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  if (lastRow < 3) return { imported: 0, results: 0, existing: 0, remaining: 0, problems: [] };
  var head = sh.getRange(2, 1, 1, lastCol).getDisplayValues()[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var col = function (name) {
    var i = head.indexOf(name);
    if (i < 0) throw new Error('Old sheet: column "' + name + '" not found in row 2 of Booking Data.');
    return i;
  };
  var C = {
    ts: col('timestamp'), email: col('email address'), loc: col('location'), person: col('concerned person name'), mobile: col('mobile no'),
    type: col('sample type'), details: col('sample details'), qty: col('sample quantity'), batch: col('batch no.'), mfg: col('mfg. date'),
    exp: col('exp. date'), pack: col('sample packaging'), by: col('sample collected by'), code: col('sample code'), pf: col('pass/fail'),
    rep: col('reporting date'), tat: col('tat'), remarks: col('remarks')
  };
  LEGACY_PARAMS.forEach(function (p) { p.i = col(p.header); });
  var data = sh.getRange(3, 1, lastRow - 2, lastCol).getDisplayValues();

  var nameToCode = {};
  var list = legacy.getSheetByName('Location List');
  list.getRange(2, 1, Math.max(list.getLastRow() - 1, 1), 2).getDisplayValues().forEach(function (r) {
    if (r[0] && r[1]) nameToCode[String(r[0]).trim()] = String(r[1]).trim().toUpperCase();
  });
  bumpMasters_();
  var m = getMasters_();
  var typeByName = {};
  m.sampleTypes.forEach(function (t) { typeByName[String(t.Name).trim().toLowerCase()] = t; });
  var paramName = {};
  m.parameters.forEach(function (p) { paramName[p.Code] = p.Name; });

  REQ_.samples = null;
  var existing = {};
  allSamples_().forEach(function (x) { existing[x.code] = true; });
  Object.keys(archiveRowOf_()).forEach(function (c) { existing[c] = true; }); // already imported and archived

  var nowStr = now_();
  var samples = [], results = [], problems = [], skipped = 0, remaining = 0;
  data.forEach(function (r, i) {
    var code = String(r[C.code] || '').trim();
    if (!code || !String(r[C.ts] || '').trim()) return;
    if (existing[code]) { skipped++; return; }
    var rowNo = i + 3;
    var bookingDate = legacyDate_(r[C.ts]);
    var locCode = nameToCode[String(r[C.loc]).trim()];
    var loc = locCode && findBy_(m.locations, 'Code', locCode);
    var type = typeByName[String(r[C.type]).trim().toLowerCase()];
    if (!bookingDate || !loc || !type) {
      problems.push('Row ' + rowNo + ' (' + code + '): ' + (!bookingDate ? 'bad timestamp ' : '') + (!loc ? 'unknown location ' : '') + (!type ? 'unknown sample type "' + r[C.type] + '"' : ''));
      return;
    }
    if (samples.length >= maxRows) { remaining++; return; }
    existing[code] = true;
    var pf = String(r[C.pf] || '').trim().toLowerCase();
    var finalResult = pf === 'pass' ? 'Pass' : pf === 'fail' ? 'Fail' : '';
    var rejected = String(r[C.remarks] || '').trim().toLowerCase() === 'rejected';
    var parsed = [];
    LEGACY_PARAMS.forEach(function (p) {
      var v = parseLegacyValue_(r[p.i]);
      if (v) { v.code = p.code; parsed.push(v); }
    });
    var status = rejected ? STATUS.REJECTED : finalResult ? STATUS.REPORTED : parsed.length ? STATUS.ENTERED : STATUS.BOOKED;
    var reportingDate = finalResult && !rejected ? legacyDate_(r[C.rep]) : '';
    var mfg = legacyDate_(r[C.mfg]), exp = legacyDate_(r[C.exp]);
    var extra = [String(r[C.mfg] || '').trim() && !mfg ? 'Mfg: ' + r[C.mfg] : '', String(r[C.exp] || '').trim() && !exp ? 'Exp: ' + r[C.exp] : ''].filter(String);
    var summary = parsed.map(function (v) { return (paramName[v.code] || v.code) + ': ' + v.display; }).join('; ');
    samples.push(toRow_({
      code: code, bookingId: 'OLD-' + bookingDate.slice(2).replace(/-/g, '') + '-' + loc.Code, bookingDate: bookingDate,
      locationCode: loc.Code, locationName: loc['Location Name'], company: loc.Company || '', typeCode: type.Code, typeName: type.Name,
      category: '', details: String(r[C.details] || '').trim(), quantity: String(r[C.qty] || '').trim(), unit: '',
      packaging: String(r[C.pack] || '').trim(), batchNo: String(r[C.batch] || '').trim(), mfgDate: mfg, expDate: exp,
      concernedPerson: String(r[C.person] || '').trim(), mobile: String(r[C.mobile] || '').replace(/\D/g, ''),
      collectedBy: String(r[C.by] || '').trim(), bookingRemarks: ['Imported from old sheet (row ' + rowNo + ')'].concat(extra).join(' · '),
      dueDate: legacyDate_(r[C.tat]) || Lib.addDays(bookingDate, 5), status: status, autoResult: '',
      finalResult: rejected ? '' : finalResult, resultsBy: parsed.length ? LEGACY_USER : '', reviewedBy: finalResult && !rejected ? LEGACY_USER : '',
      reportingDate: reportingDate, rejectReason: rejected ? 'Rejected in old sheet' : '',
      createdBy: String(r[C.email] || '').trim(), createdAt: nowStr, updatedBy: by || '', updatedAt: nowStr, resultSummary: summary
    }));
    parsed.forEach(function (v) {
      results.push({
        'Sample Code': code, 'Parameter Code': v.code, Parameter: paramName[v.code] || v.code, Qualifier: v.q, Value: v.v, Exponent: v.e,
        'Text Result': v.text, Display: v.display, 'Numeric Value': v.num, Unit: '', Limit: '', Result: '',
        'Entered By': 'old sheet', 'Entered At': nowStr
      });
    });
  });
  appendRows_('Samples', samples);
  appendRows_('Results', results);
  REQ_.samples = null;
  REQ_.results = null;
  audit_(by, 'Imported history', '', samples.length + ' sample(s), ' + results.length + ' result value(s); ' + remaining + ' remaining; ' + problems.length + ' problem row(s)');
  return { imported: samples.length, results: results.length, existing: skipped, remaining: remaining, problems: problems };
}

function actImportLegacyHistory_(p, user) {
  var id = String(p.spreadsheetId || setting_('Legacy Spreadsheet ID') || '').trim();
  return withLock_(function () { return importLegacyHistory_(id, user.username, p.maxRows); });
}

/**
 * Lib.gs — pure business logic for the DLF Sample Tool.
 *
 * Nothing in this file touches Apps Script services (SpreadsheetApp, Utilities…),
 * so the same code is unit-tested in Node (see tests/). Dates are handled as
 * 'yyyy-mm-dd' strings; the server converts sheet dates to that form using the
 * configured time zone before calling in here.
 */
var Lib = (function () {
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  var SUP = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' };
  var DAY = 86400000;

  // ------------------------------------------------------------------ helpers
  function pad(n, w) {
    var s = String(n);
    while (s.length < w) s = '0' + s;
    return s;
  }

  function str(x) {
    return x === null || x === undefined ? '' : String(x).trim();
  }

  function toNumber(x) {
    if (x === null || x === undefined) return null;
    if (typeof x === 'number') return isFinite(x) ? x : null;
    var s = String(x).trim().replace(/,/g, '');
    if (s === '') return null;
    if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return null;
    var n = Number(s);
    return isFinite(n) ? n : null;
  }

  function roundSig(x, sig) {
    if (x === 0 || !isFinite(x)) return x;
    return Number(x.toPrecision(sig || 10));
  }

  function splitList(s) {
    return str(s).split('|').map(function (x) { return x.trim(); }).filter(function (x) { return x !== ''; });
  }

  // -------------------------------------------------------------------- dates
  function toUtc(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(s));
    if (!m) return NaN;
    var y = +m[1], mo = +m[2], d = +m[3];
    var ms = Date.UTC(y, mo - 1, d);
    var dt = new Date(ms);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return NaN;
    return ms;
  }

  function isIsoDate(s) {
    return !isNaN(toUtc(s));
  }

  function fromUtc(ms) {
    var d = new Date(ms);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1, 2) + '-' + pad(d.getUTCDate(), 2);
  }

  function addDays(s, n) {
    return fromUtc(toUtc(s) + n * DAY);
  }

  /** Whole days from a to b (b - a). */
  function diffDays(a, b) {
    return Math.round((toUtc(b) - toUtc(a)) / DAY);
  }

  function weekday(s) {
    return new Date(toUtc(s)).getUTCDay(); // 0 = Sunday
  }

  function formatDate(s) {
    if (!isIsoDate(s)) return str(s);
    var p = s.split('-');
    return p[2] + ' ' + MONTHS[+p[1] - 1].slice(0, 3) + ' ' + p[0];
  }

  function monthLabel(s) {
    var p = s.split('-');
    return MONTHS[+p[1] - 1] + ' ' + p[0];
  }

  /**
   * Reporting period for a summary.
   * kind: 'daily' | 'weekly' (Monday–Sunday) | 'monthly'
   */
  function periodRange(kind, dateStr) {
    if (!isIsoDate(dateStr)) throw new Error('Invalid date: ' + dateStr);
    if (kind === 'daily') {
      return { kind: kind, from: dateStr, to: dateStr, label: formatDate(dateStr) };
    }
    if (kind === 'weekly') {
      var from = addDays(dateStr, -((weekday(dateStr) + 6) % 7));
      var to = addDays(from, 6);
      return { kind: kind, from: from, to: to, label: 'Week ' + formatDate(from) + ' – ' + formatDate(to) };
    }
    if (kind === 'monthly') {
      var first = dateStr.slice(0, 8) + '01';
      var y = +dateStr.slice(0, 4), m = +dateStr.slice(5, 7);
      var nextFirst = m === 12 ? (y + 1) + '-01-01' : y + '-' + pad(m + 1, 2) + '-01';
      return { kind: kind, from: first, to: addDays(nextFirst, -1), label: monthLabel(first) };
    }
    if (kind === 'yearly') {
      var yr = dateStr.slice(0, 4);
      return { kind: kind, from: yr + '-01-01', to: yr + '-12-31', label: 'Year ' + yr };
    }
    throw new Error('Unknown period type: ' + kind);
  }

  /** Financial year containing dateStr; startMonth 1–12 (4 = April, India). */
  function fyRange(dateStr, startMonth) {
    if (!isIsoDate(dateStr)) throw new Error('Invalid date: ' + dateStr);
    startMonth = Math.floor(Number(startMonth));
    if (!(startMonth >= 1 && startMonth <= 12)) startMonth = 4;
    var y = +dateStr.slice(0, 4), m = +dateStr.slice(5, 7);
    var startYear = m >= startMonth ? y : y - 1;
    var from = startYear + '-' + pad(startMonth, 2) + '-01';
    var to = addDays((startYear + 1) + '-' + pad(startMonth, 2) + '-01', -1);
    var label = startMonth === 1 ? 'FY ' + startYear : 'FY ' + startYear + '-' + String(startYear + 1).slice(2);
    return { kind: 'fy', from: from, to: to, label: label };
  }

  function customRange(from, to) {
    if (!isIsoDate(from) || !isIsoDate(to)) throw new Error('Choose a valid From and To date.');
    if (to < from) throw new Error('"To" date is before "From" date.');
    if (diffDays(from, to) > 366) throw new Error('Custom range can be at most one year.');
    return { kind: 'custom', from: from, to: to, label: formatDate(from) + ' – ' + formatDate(to) };
  }

  // -------------------------------------------------------------- sample code
  var CODE_TOKENS = ['LOC', 'TYPE', 'YYYY', 'YY', 'MM', 'DD', 'YYMMDD', 'SEQ'];

  /** Returns an error message for a bad template/reset combination, or ''. */
  function validateCodeTemplate(template, reset) {
    var t = str(template);
    if (!t) return 'Sample code template is empty.';
    var tokens = t.match(/\{[^}]*\}/g) || [];
    for (var i = 0; i < tokens.length; i++) {
      var name = tokens[i].slice(1, -1);
      if (CODE_TOKENS.indexOf(name) < 0) return 'Unknown token ' + tokens[i] + '. Allowed: {' + CODE_TOKENS.join('}, {') + '}';
    }
    if (t.indexOf('{SEQ}') < 0) return 'Template must contain {SEQ} so every code is unique.';
    var hasYear = /\{(YYYY|YY|YYMMDD)\}/.test(t);
    var hasMonth = /\{(MM|YYMMDD)\}/.test(t);
    var hasDay = /\{(DD|YYMMDD)\}/.test(t);
    var r = str(reset).toLowerCase() || 'never';
    if (r === 'yearly' && !hasYear) return 'Yearly reset needs a year token ({YY}, {YYYY} or {YYMMDD}) in the template.';
    if (r === 'monthly' && !(hasYear && hasMonth)) return 'Monthly reset needs year and month tokens in the template.';
    if (r === 'daily' && !(hasYear && hasMonth && hasDay)) return 'Daily reset needs the full date ({YYMMDD}) in the template.';
    if (['never', 'yearly', 'monthly', 'daily'].indexOf(r) < 0) return 'Sequence reset must be Never, Yearly, Monthly or Daily.';
    return '';
  }

  function counterKey(reset, dateStr) {
    var r = str(reset).toLowerCase() || 'never';
    if (r === 'yearly') return 'SEQ-' + dateStr.slice(0, 4);
    if (r === 'monthly') return 'SEQ-' + dateStr.slice(0, 7);
    if (r === 'daily') return 'SEQ-' + dateStr;
    return 'SEQ';
  }

  /** ctx: { loc, type, date: 'yyyy-mm-dd', seq: number, digits: number } */
  function buildSampleCode(template, ctx) {
    var d = ctx.date;
    var map = {
      LOC: ctx.loc,
      TYPE: ctx.type,
      YYYY: d.slice(0, 4),
      YY: d.slice(2, 4),
      MM: d.slice(5, 7),
      DD: d.slice(8, 10),
      YYMMDD: d.slice(2, 4) + d.slice(5, 7) + d.slice(8, 10),
      SEQ: pad(ctx.seq, ctx.digits || 1)
    };
    return str(template).replace(/\{([A-Z]+)\}/g, function (m, name) {
      if (!(name in map)) throw new Error('Unknown token ' + m);
      return map[name];
    });
  }

  // ------------------------------------------------------------------ results
  function superscript(n) {
    return String(n).split('').map(function (c) { return SUP[c] || c; }).join('');
  }

  function formatNumber(n) {
    // Plain, no exponent noise: 2.9 → "2.9", 1000 → "1000"
    return String(roundSig(n, 10));
  }

  /** "2.9 × 10³", "<10", ">300", "45" */
  function formatNumeric(q, v, e) {
    var prefix = q === '<' || q === '>' ? q : '';
    var body = formatNumber(v);
    return prefix + body + (e ? ' × 10' + superscript(e) : '');
  }

  /** Short scientific display for limits: 100000 → "1 × 10⁵", 10 → "10" */
  function formatLimitNumber(n) {
    if (n === null || n === undefined) return '';
    if (Math.abs(n) >= 1000) {
      var e = Math.floor(Math.log10(Math.abs(n)));
      var m = roundSig(n / Math.pow(10, e), 4);
      if (m >= 10) { m = roundSig(m / 10, 4); e += 1; }
      return formatNumber(m) + ' × 10' + superscript(e);
    }
    return formatNumber(n);
  }

  /**
   * Validates and normalises one result entry against its spec.
   * Numeric input: { q: '=', '<' or '>', v: number|string, e: exponent 0..15 (optional) }
   * Qualitative input: { text: one of spec.options }
   * Returns { ok: true, kind, q, v, e, num, text, display } or { ok: false, error }.
   */
  function parseResult(spec, input) {
    input = input || {};
    if (spec.resultType === 'Qualitative') {
      var t = str(input.text);
      if (!t) return { ok: false, empty: true, error: spec.paramName + ': choose a result.' };
      var match = null;
      (spec.options || []).forEach(function (o) { if (o.toLowerCase() === t.toLowerCase()) match = o; });
      if (!match) return { ok: false, error: spec.paramName + ': "' + t + '" is not one of ' + (spec.options || []).join(' / ') + '.' };
      return { ok: true, kind: 'text', text: match, display: match, q: '', v: null, e: null, num: null };
    }
    var q = str(input.q) || '=';
    if (['=', '<', '>'].indexOf(q) < 0) return { ok: false, error: spec.paramName + ': invalid qualifier "' + q + '".' };
    if (str(input.v) === '') return { ok: false, empty: true, error: spec.paramName + ': enter a value.' };
    var v = toNumber(input.v);
    if (v === null) return { ok: false, error: spec.paramName + ': "' + input.v + '" is not a number.' };
    if (v < 0) return { ok: false, error: spec.paramName + ': value cannot be negative.' };
    var e = str(input.e) === '' ? 0 : toNumber(input.e);
    if (e === null || e < 0 || e > 15 || Math.floor(e) !== e) return { ok: false, error: spec.paramName + ': exponent must be a whole number 0–15.' };
    var num = roundSig(v * Math.pow(10, e), 10);
    return { ok: true, kind: 'num', q: q, v: v, e: e, num: num, text: '', display: formatNumeric(q, v, e) };
  }

  var LIMIT_TYPES = ['', 'Max', 'Min', 'Range', 'Allowed Values', 'Report Only'];

  function limitText(spec) {
    var unit = spec.unit ? ' ' + spec.unit : '';
    switch (spec.limitType) {
      case 'Max': return '≤ ' + formatLimitNumber(spec.max) + unit;
      case 'Min': return '≥ ' + formatLimitNumber(spec.min) + unit;
      case 'Range': return formatLimitNumber(spec.min) + ' – ' + formatLimitNumber(spec.max) + unit;
      case 'Allowed Values': return (spec.allowed || []).join(' / ');
      case 'Report Only': return 'Report only';
      default: return 'Not set';
    }
  }

  /** Compare a reading (q, n) to an upper limit. Returns 'Pass' | 'Fail' | 'Review'. */
  function checkMax(q, n, max) {
    if (q === '>') return n >= max ? 'Fail' : 'Review';
    if (q === '<') return n <= max ? 'Pass' : 'Review';
    return n <= max ? 'Pass' : 'Fail';
  }

  function checkMin(q, n, min) {
    if (q === '<') return n <= min ? 'Fail' : 'Review';
    if (q === '>') return n >= min ? 'Pass' : 'Review';
    return n >= min ? 'Pass' : 'Fail';
  }

  /**
   * Evaluates a parsed result against the spec's limit.
   * Returns 'Pass' | 'Fail' | 'Review' (needs a person to decide) | 'Info' (report-only).
   */
  function evaluateParam(spec, parsed) {
    var lt = spec.limitType || '';
    if (lt === 'Report Only') return 'Info';
    if (lt === '') return 'Review';
    if (lt === 'Allowed Values') {
      if (parsed.kind !== 'text') return 'Review';
      var ok = (spec.allowed || []).some(function (a) { return a.toLowerCase() === parsed.text.toLowerCase(); });
      return ok ? 'Pass' : 'Fail';
    }
    if (parsed.kind !== 'num') return 'Review';
    if (lt === 'Max') return spec.max === null || spec.max === undefined ? 'Review' : checkMax(parsed.q, parsed.num, spec.max);
    if (lt === 'Min') return spec.min === null || spec.min === undefined ? 'Review' : checkMin(parsed.q, parsed.num, spec.min);
    if (lt === 'Range') {
      if (spec.min === null || spec.max === null || spec.min === undefined || spec.max === undefined) return 'Review';
      var a = checkMin(parsed.q, parsed.num, spec.min), b = checkMax(parsed.q, parsed.num, spec.max);
      if (a === 'Fail' || b === 'Fail') return 'Fail';
      if (a === 'Review' || b === 'Review') return 'Review';
      return 'Pass';
    }
    return 'Review';
  }

  /** Overall sample result from per-parameter results. */
  function overallResult(results) {
    var any = function (r) { return results.indexOf(r) >= 0; };
    if (any('Fail')) return 'Fail';
    if (any('Review')) return 'Review';
    if (!any('Pass')) return 'Review'; // nothing was evaluated against a limit
    return 'Pass';
  }

  /**
   * Evaluates a whole sample. specs: active specs for the sample type.
   * values: { paramCode: input }. Optional (non-mandatory) params may be left blank.
   * Returns { ok, errors[], params[], auto }.
   */
  function evaluateSample(specs, values) {
    values = values || {};
    var errors = [], params = [], results = [];
    if (!specs || !specs.length) return { ok: false, errors: ['No parameters are set up for this sample type (Masters → Parameters & Limits).'], params: [], auto: '' };
    specs.forEach(function (spec) {
      var parsed = parseResult(spec, values[spec.paramCode]);
      if (!parsed.ok) {
        if (parsed.empty && !spec.mandatory) return;
        errors.push(parsed.error);
        return;
      }
      var r = evaluateParam(spec, parsed);
      results.push(r);
      params.push({
        paramCode: spec.paramCode, paramName: spec.paramName, unit: spec.unit || '',
        q: parsed.q, v: parsed.v, e: parsed.e, num: parsed.num, text: parsed.text,
        display: parsed.display, limit: limitText(spec), result: r
      });
    });
    if (!errors.length && !params.length) errors.push('Enter at least one result.');
    return { ok: errors.length === 0, errors: errors, params: params, auto: errors.length ? '' : overallResult(results) };
  }

  // ------------------------------------------------------------------ summary
  /**
   * Builds the summary for a period.
   * samples: [{ code, bookingDate, dueDate, reportingDate, status, finalResult, locationCode,
   *             locationName, typeCode, typeName, ... }]
   * opts: { from, to, today, types: [{code,name}], locations: [{code,name}] }
   */
  function summarize(samples, opts) {
    var from = opts.from, to = opts.to, today = opts.today;
    var typeOrder = (opts.types || []).map(function (t) { return { code: t.code, name: t.name }; });
    var locOrder = (opts.locations || []).map(function (l) { return { code: l.code, name: l.name }; });
    var known = {};
    typeOrder.forEach(function (t) { known[t.code] = true; });
    var knownLoc = {};
    locOrder.forEach(function (l) { knownLoc[l.code] = true; });

    var inRange = function (d) { return d && d >= from && d <= to; };
    var booked = samples.filter(function (s) { return inRange(s.bookingDate); });

    booked.forEach(function (s) {
      if (!known[s.typeCode]) { known[s.typeCode] = true; typeOrder.push({ code: s.typeCode, name: s.typeName }); }
      if (!knownLoc[s.locationCode]) { knownLoc[s.locationCode] = true; locOrder.push({ code: s.locationCode, name: s.locationName }); }
    });

    var zeroTypes = function () {
      var o = {};
      typeOrder.forEach(function (t) { o[t.code] = 0; });
      return o;
    };

    var totals = { received: 0, rejected: 0, tested: 0, pass: 0, fail: 0, pending: 0, byType: zeroTypes() };
    var rowsByLoc = {};
    locOrder.forEach(function (l) {
      rowsByLoc[l.code] = { code: l.code, name: l.name, byType: zeroTypes(), total: 0, pass: 0, fail: 0, pending: 0, rejected: 0 };
    });
    var failed = [];

    booked.forEach(function (s) {
      totals.received++;
      var row = rowsByLoc[s.locationCode];
      if (s.status === 'Rejected') { totals.rejected++; row.rejected++; return; }
      totals.tested++;
      totals.byType[s.typeCode] = (totals.byType[s.typeCode] || 0) + 1;
      row.byType[s.typeCode] = (row.byType[s.typeCode] || 0) + 1;
      row.total++;
      if (s.status === 'Reported' && s.finalResult === 'Pass') { totals.pass++; row.pass++; }
      else if (s.status === 'Reported' && s.finalResult === 'Fail') { totals.fail++; row.fail++; failed.push(s); }
      else { totals.pending++; row.pending++; }
    });

    // Reports issued in the period (whatever the booking date) and turnaround.
    var reported = samples.filter(function (s) { return s.status === 'Reported' && inRange(s.reportingDate); });
    var tatSum = 0, tatMax = 0, onTime = 0;
    reported.forEach(function (s) {
      var tat = diffDays(s.bookingDate, s.reportingDate);
      tatSum += tat;
      if (tat > tatMax) tatMax = tat;
      if (!s.dueDate || s.reportingDate <= s.dueDate) onTime++;
    });
    var tat = {
      reported: reported.length,
      onTime: onTime,
      late: reported.length - onTime,
      onTimePct: reported.length ? Math.round(onTime * 1000 / reported.length) / 10 : null,
      avgDays: reported.length ? Math.round(tatSum * 10 / reported.length) / 10 : null,
      maxDays: reported.length ? tatMax : null
    };

    // Day-by-day trend (received by type, reported).
    var daily = [];
    var span = diffDays(from, to);
    if (span <= 366) {
      for (var i = 0; i <= span; i++) {
        var d = addDays(from, i);
        daily.push({ date: d, byType: zeroTypes(), received: 0, rejected: 0, reported: 0, pass: 0, fail: 0 });
      }
      var idx = {};
      daily.forEach(function (r, k) { idx[r.date] = k; });
      booked.forEach(function (s) {
        var r = daily[idx[s.bookingDate]];
        r.received++;
        if (s.status === 'Rejected') r.rejected++;
        else r.byType[s.typeCode] = (r.byType[s.typeCode] || 0) + 1;
        if (s.status === 'Reported' && s.finalResult === 'Pass') r.pass++;
        if (s.status === 'Reported' && s.finalResult === 'Fail') r.fail++;
      });
      reported.forEach(function (s) { daily[idx[s.reportingDate]].reported++; });
    }

    // Month-by-month roll-up of the daily rows (used for long periods such as a year).
    var monthly = [];
    var midx = {};
    daily.forEach(function (r) {
      var key = r.date.slice(0, 7);
      if (midx[key] === undefined) {
        midx[key] = monthly.length;
        monthly.push({ month: key, label: monthLabel(key + '-01'), byType: zeroTypes(), received: 0, rejected: 0, reported: 0, pass: 0, fail: 0 });
      }
      var m = monthly[midx[key]];
      ['received', 'rejected', 'reported', 'pass', 'fail'].forEach(function (k) { m[k] += r[k]; });
      Object.keys(r.byType).forEach(function (t) { m.byType[t] = (m.byType[t] || 0) + r.byType[t]; });
    });

    // Overdue right now (independent of the period).
    var overdue = samples.filter(function (s) {
      return s.status !== 'Reported' && s.status !== 'Rejected' && s.dueDate && s.dueDate < today;
    }).sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0; });

    var locations = locOrder.map(function (l) { return rowsByLoc[l.code]; });

    return {
      from: from, to: to, today: today,
      types: typeOrder,
      totals: totals,
      locations: locations,
      failed: failed,
      tat: tat,
      daily: daily,
      monthly: monthly,
      overdue: overdue
    };
  }

  // ------------------------------------------------------------------ charts / MIS
  /** Time buckets for a chart over from..to: one per day up to 62 days, else one per calendar month. */
  function buckets(from, to) {
    var out = [];
    if (diffDays(from, to) <= 62) {
      for (var d = from; d <= to; d = addDays(d, 1)) out.push({ key: d, label: formatDate(d).slice(0, 6), from: d, to: d });
      return out;
    }
    var m = from.slice(0, 7) + '-01';
    while (m <= to) {
      var r = periodRange('monthly', m);
      out.push({ key: m.slice(0, 7), label: MONTHS[+m.slice(5, 7) - 1].slice(0, 3) + ' ' + m.slice(2, 4), from: r.from < from ? from : r.from, to: r.to > to ? to : r.to });
      m = addDays(r.to, 1);
    }
    return out;
  }

  /** The period of the same length just before from..to (for "vs previous period"). */
  function previousRange(from, to) {
    var n = diffDays(from, to);
    var pTo = addDays(from, -1);
    return { from: addDays(pTo, -n), to: pTo };
  }

  var TAT_BUCKETS = [{ label: '0–2 days', min: 0, max: 2 }, { label: '3 days', min: 3, max: 3 }, { label: '4–5 days', min: 4, max: 5 }, { label: '6+ days', min: 6, max: null }];

  /**
   * MIS figures for completed (reported) samples booked in opts.from..opts.to.
   * samples: [{code, bookingDate, locationCode, locationName, typeCode, typeName, status, finalResult, reportingDate, dueDate, sampleLocation}]
   * opts: { from, to, locations: [{code, name}], types: [{code, name}], failParams: {code: [{code, name}]} }
   */
  function mis(samples, opts) {
    var from = opts.from, to = opts.to, prev = previousRange(from, to);
    var done = function (s) { return s.status === 'Reported' && (s.finalResult === 'Pass' || s.finalResult === 'Fail'); };
    var inRange = samples.filter(function (s) { return done(s) && s.bookingDate >= from && s.bookingDate <= to; });
    var prevTested = samples.filter(function (s) { return done(s) && s.bookingDate >= prev.from && s.bookingDate <= prev.to; }).length;
    var add = function (o, s) { o.tested++; if (s.finalResult === 'Pass') o.pass++; else o.fail++; };
    var blank = function () { return { tested: 0, pass: 0, fail: 0 }; };
    var rate = function (o) { return o.tested ? Math.round(o.pass / o.tested * 1000) / 10 : null; };
    var totals = blank();
    var bks = buckets(from, to).map(function (b) { b.pass = 0; b.fail = 0; return b; });
    var bkIndex = {};
    bks.forEach(function (b, i) { bkIndex[b.key] = i; });
    var byType = {}, byLoc = {}, cells = {}, params = {}, repeats = {}, failed = [];
    (opts.types || []).forEach(function (t) { byType[t.code] = Object.assign(blank(), { code: t.code, name: t.name }); });
    (opts.locations || []).forEach(function (l) { byLoc[l.code] = Object.assign(blank(), { code: l.code, name: l.name }); });
    inRange.forEach(function (s) {
      add(totals, s);
      var bi = bks.length && bks[0].from === bks[0].to ? bkIndex[s.bookingDate] : bkIndex[s.bookingDate.slice(0, 7)];
      if (bi !== undefined) { if (s.finalResult === 'Pass') bks[bi].pass++; else bks[bi].fail++; }
      var t = byType[s.typeCode] = byType[s.typeCode] || Object.assign(blank(), { code: s.typeCode, name: s.typeName });
      add(t, s);
      var l = byLoc[s.locationCode] = byLoc[s.locationCode] || Object.assign(blank(), { code: s.locationCode, name: s.locationName });
      add(l, s);
      var ck = s.locationCode + '|' + s.typeCode;
      add(cells[ck] = cells[ck] || blank(), s);
      if (s.finalResult === 'Fail') {
        failed.push(s);
        ((opts.failParams || {})[s.code] || []).forEach(function (p) {
          var x = params[p.code] = params[p.code] || { code: p.code, name: p.name, count: 0 };
          x.count++;
        });
        var where = str(s.sampleLocation).trim();
        if (where) {
          var rk = s.locationCode + '|' + where.toLowerCase();
          var r = repeats[rk] = repeats[rk] || { locationCode: s.locationCode, locationName: s.locationName, sampleLocation: where, fails: 0, last: '' };
          r.fails++;
          if (s.bookingDate > r.last) r.last = s.bookingDate;
        }
      }
    });
    // turnaround of reports issued in the period
    var issued = samples.filter(function (s) { return done(s) && s.reportingDate >= from && s.reportingDate <= to && s.bookingDate; });
    var onTime = 0, tatSum = 0;
    var tat = TAT_BUCKETS.map(function (b) { return { label: b.label, min: b.min, max: b.max, count: 0 }; });
    issued.forEach(function (s) {
      var d = Math.max(0, diffDays(s.bookingDate, s.reportingDate));
      tatSum += d;
      if (!s.dueDate || s.reportingDate <= s.dueDate) onTime++;
      for (var i = 0; i < tat.length; i++) if (d >= tat[i].min && (tat[i].max === null || d <= tat[i].max)) { tat[i].count++; break; }
    });
    tat.forEach(function (b) { b.pct = issued.length ? Math.round(b.count / issued.length * 100) : 0; });
    var locList = Object.keys(byLoc).map(function (k) { var o = byLoc[k]; o.rate = rate(o); return o; });
    var typeList = Object.keys(byType).map(function (k) { var o = byType[k]; o.rate = rate(o); return o; }).filter(function (o) { return o.tested; });
    var order = (opts.types || []).map(function (t) { return t.code; });
    typeList.sort(function (a, b) { return (order.indexOf(a.code) + 1 || 99) - (order.indexOf(b.code) + 1 || 99); });
    var matrix = locList.filter(function (l) { return l.tested; }).map(function (l) {
      var row = { code: l.code, name: l.name, tested: l.tested, pass: l.pass, fail: l.fail, rate: l.rate, cells: {} };
      typeList.forEach(function (t) { var c = cells[l.code + '|' + t.code]; if (c) row.cells[t.code] = { tested: c.tested, pass: c.pass, fail: c.fail, rate: rate(c) }; });
      return row;
    }).sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
    var repeatList = Object.keys(repeats).map(function (k) { return repeats[k]; }).filter(function (r) { return r.fails >= 2; })
      .sort(function (a, b) { return b.fails - a.fails || (a.last < b.last ? 1 : -1); });
    failed.sort(function (a, b) {
      var ka = (a.reportingDate || a.bookingDate), kb = (b.reportingDate || b.bookingDate);
      return ka < kb ? 1 : ka > kb ? -1 : (a.bookingDate < b.bookingDate ? 1 : -1);
    });
    return {
      from: from, to: to, prev: prev,
      totals: { tested: totals.tested, pass: totals.pass, fail: totals.fail, rate: rate(totals), prevTested: prevTested,
        change: prevTested ? Math.round((totals.tested - prevTested) / prevTested * 100) : null },
      reports: { issued: issued.length, onTime: onTime, late: issued.length - onTime, onTimePct: issued.length ? Math.round(onTime / issued.length * 100) : null,
        avgDays: issued.length ? Math.round(tatSum / issued.length * 10) / 10 : null },
      locationsCovered: locList.filter(function (l) { return l.tested; }).length, locationsTotal: (opts.locations || []).length || locList.length,
      trend: bks.map(function (b) { var t = b.pass + b.fail; return { key: b.key, label: b.label, from: b.from, to: b.to, pass: b.pass, fail: b.fail, tested: t, rate: t ? Math.round(b.pass / t * 1000) / 10 : null }; }),
      trendUnit: bks.length && bks[0].from === bks[0].to ? 'day' : 'month',
      byType: typeList,
      byLocation: locList.filter(function (l) { return l.tested; }).sort(function (a, b) { return (a.rate - b.rate) || (b.tested - a.tested); }),
      byParam: Object.keys(params).map(function (k) { return params[k]; }).sort(function (a, b) { return b.count - a.count; }),
      tat: tat, matrix: matrix, repeats: repeatList,
      recentFailed: failed.slice(0, 10).map(function (s) { return s.code; })
    };
  }

  return {
    buckets: buckets, previousRange: previousRange, mis: mis, TAT_BUCKETS: TAT_BUCKETS,
    fyRange: fyRange,
    pad: pad, str: str, toNumber: toNumber, roundSig: roundSig, splitList: splitList,
    isIsoDate: isIsoDate, addDays: addDays, diffDays: diffDays, weekday: weekday,
    formatDate: formatDate, monthLabel: monthLabel, periodRange: periodRange, customRange: customRange,
    CODE_TOKENS: CODE_TOKENS, validateCodeTemplate: validateCodeTemplate, counterKey: counterKey,
    buildSampleCode: buildSampleCode,
    superscript: superscript, formatNumeric: formatNumeric, formatLimitNumber: formatLimitNumber,
    LIMIT_TYPES: LIMIT_TYPES, parseResult: parseResult, limitText: limitText,
    evaluateParam: evaluateParam, overallResult: overallResult, evaluateSample: evaluateSample,
    summarize: summarize
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Lib;
