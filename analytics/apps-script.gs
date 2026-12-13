/*
 * thisisrooms analytics: receives the events js/site.js sends (section 6) and
 * adds one row per event to the Activity Feed tab of the spreadsheet it's bound
 * to. The tab is found by its ID (the gid in its URL), so it can be renamed or
 * moved.
 *
 * Setup: in the Google Sheet, Extensions → Apps Script, replace the code with
 * this file, then Deploy → New deployment → Web app, 'Execute as: Me',
 * 'Who has access: Anyone'. Put the /exec URL in ANALYTICS_URL in js/site.js.
 * After editing this file, Deploy → Manage deployments → edit → New version,
 * so the URL stays the same.
 *
 * The web app only adds rows: there's no doGet, so the URL can't read the Sheet.
 *
 * Alert: checkFreshness() runs once a day and emails the script's owner if the
 * Activity Feed has had no new row for ALERT_HOURS, once per quiet spell (in
 * Nov-Dec 2026 the script's access lapsed and runs still showed 'Completed'
 * while nothing was written). After pasting this file, run
 * installFreshnessCheck once from the editor and approve the permissions. If
 * the script's access lapses again the daily check fails too, and Google emails
 * the owner about failed triggers.
 */

const COLUMNS = ['time', 'visit', 'event', 'page', 'detail', 'value', 'source'];
const SHEET_ID = 1023315692;
const EVENTS = ['view', 'time', 'play', 'listen', 'read', 'click', 'signup', 'action'];
const ALERT_HOURS = 48;

function doPost(e) {
  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return ContentService.createTextOutput('');
  }
  if (!data || EVENTS.indexOf(data.event) === -1) return ContentService.createTextOutput('');

  const field = function (name, max) {
    return String(data[name] == null ? '' : data[name]).slice(0, max);
  };
  const row = [
    new Date(),
    field('visit', 16),
    data.event,
    field('page', 200),
    field('detail', 200),
    /^\d+$/.test(field('value', 10)) ? Number(data.value) : field('value', 500),
    field('source', 100),
  ];

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sheet = activityFeed();
    if (sheet.getLastRow() === 0) sheet.appendRow(COLUMNS);
    sheet.appendRow(row);
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('');
}

function activityFeed() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheets().filter(function (s) {
    return s.getSheetId() === SHEET_ID;
  })[0];
}

// Daily: email the owner if the newest row is older than ALERT_HOURS. The
// alerted row's time is remembered so a quiet spell sends one email.
function checkFreshness() {
  const sheet = activityFeed();
  const lastRow = sheet.getLastRow();
  const last = lastRow > 1 ? sheet.getRange(lastRow, 1).getValue() : null;
  const props = PropertiesService.getScriptProperties();
  const lastTime = last instanceof Date ? last.getTime() : 0;
  if (Date.now() - lastTime < ALERT_HOURS * 3600 * 1000) {
    props.deleteProperty('alertedFor');
    return;
  }
  if (props.getProperty('alertedFor') === String(lastTime)) return;
  const when = lastTime ? Utilities.formatDate(new Date(lastTime), 'Europe/London', 'd MMM yyyy, HH:mm') : 'never';
  MailApp.sendEmail(
    Session.getEffectiveUser().getEmail(),
    'rooms analytics: no events for ' + Math.round(ALERT_HOURS / 24) + ' days',
    'The Activity Feed has had no new events since ' + when + '.\n\n'
      + 'Sheet: ' + SpreadsheetApp.getActiveSpreadsheet().getUrl() + '\n\n'
      + 'Likely fix: open the sheet, Extensions > Apps Script, and if it asks, '
      + 'authorise the script again. Executions shows whether doPost is still running.'
  );
  props.setProperty('alertedFor', String(lastTime));
}

// Run once from the editor: (re)creates the daily trigger for checkFreshness.
function installFreshnessCheck() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'checkFreshness') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('checkFreshness').timeBased().everyDays(1).atHour(9).inTimezone('Europe/London').create();
}
