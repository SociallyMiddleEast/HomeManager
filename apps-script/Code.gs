/**
 * Family Hub – Google Sheets backend
 * ------------------------------------------------------------------
 * Paste this whole file into Extensions → Apps Script of your Google
 * Sheet, then Deploy → New deployment → Web app
 *   Execute as: Me
 *   Who has access: Anyone
 * Copy the /exec URL into the app (Settings → Google Sheets).
 *
 * Optional but recommended: protect the endpoint with a passcode.
 * Run setPasscode() once from the editor after changing the value
 * below, then type the same passcode in the app settings.
 */

var TABS = {
  Transactions: ['id', 'date', 'type', 'amount', 'currency', 'base', 'category', 'member', 'note', 'createdAt', 'updatedAt'],
  Shopping:     ['id', 'name', 'qty', 'aisle', 'done', 'addedBy', 'createdAt', 'updatedAt'],
  Medications:  ['id', 'member', 'name', 'dose', 'schedule', 'times', 'startDate', 'refillDate', 'active', 'notes', 'createdAt', 'updatedAt'],
  Labs:         ['id', 'member', 'date', 'test', 'value', 'unit', 'refLow', 'refHigh', 'notes', 'createdAt', 'updatedAt'],
  Settings:     ['id', 'value', 'updatedAt']
};

function setPasscode() {
  var passcode = 'change-me'; // ← edit this, then Run
  PropertiesService.getScriptProperties().setProperty('APP_TOKEN', passcode);
  Logger.log('Passcode saved.');
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.action === 'getAll') {
    if (!authorized_(p.token)) return json_({ ok: false, error: 'Wrong passcode' });
    return json_({ ok: true, data: getAll_() });
  }
  return json_({ ok: true, service: 'Family Hub', time: new Date().toISOString() });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Invalid JSON' });
  }
  if (!authorized_(body.token)) return json_({ ok: false, error: 'Wrong passcode' });

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    ensureTabs_();
    if (body.action === 'ping') return json_({ ok: true });
    if (body.action === 'sync') {
      (body.ops || []).forEach(applyOp_);
      SpreadsheetApp.flush();
      return json_({ ok: true, data: getAll_() });
    }
    if (body.action === 'getAll') return json_({ ok: true, data: getAll_() });
    return json_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/* ---------- helpers ---------- */

function authorized_(token) {
  var expected = PropertiesService.getScriptProperties().getProperty('APP_TOKEN');
  return !expected || token === expected;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function ensureTabs_() {
  var ss = ss_();
  Object.keys(TABS).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, TABS[name].length).setValues([TABS[name]]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  });
}

function headers_(sh) {
  var lastCol = sh.getLastColumn();
  if (lastCol === 0) return [];
  return sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
}

function applyOp_(op) {
  if (!op || !TABS[op.sheet]) return;
  var sh = ss_().getSheetByName(op.sheet);
  var head = headers_(sh);
  var idCol = head.indexOf('id');
  var rowIndex = -1;
  var id = op.op === 'delete' ? op.id : (op.row && op.row.id);
  if (!id) return;

  var last = sh.getLastRow();
  if (last > 1) {
    var found = sh.getRange(2, idCol + 1, last - 1, 1)
      .createTextFinder(String(id)).matchEntireCell(true).findNext();
    if (found) rowIndex = found.getRow();
  }

  if (op.op === 'delete') {
    if (rowIndex > 0) sh.deleteRow(rowIndex);
    return;
  }

  // add any new columns the app sends
  Object.keys(op.row).forEach(function (k) {
    if (head.indexOf(k) === -1) {
      head.push(k);
      sh.getRange(1, head.length).setValue(k).setFontWeight('bold');
    }
  });

  var values = head.map(function (k) { return toCell_(op.row[k]); });
  if (rowIndex > 0) {
    sh.getRange(rowIndex, 1, 1, values.length).setValues([values]);
  } else {
    sh.appendRow(values);
  }
}

// Keep strings like "08:00" or "1/2 tablet" as text and block formula injection.
function toCell_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string' && v !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(v) && /^[\d+\-=@.\/:]/.test(v)) {
    return "'" + v;
  }
  return v;
}

function getAll_() {
  ensureTabs_();
  var tzs = [ss_().getSpreadsheetTimeZone(), Session.getScriptTimeZone(), 'UTC'];
  var out = {};
  Object.keys(TABS).forEach(function (name) {
    var sh = ss_().getSheetByName(name);
    var vals = sh.getDataRange().getValues();
    var head = vals.shift().map(String);
    out[name] = vals
      .filter(function (r) { return r[head.indexOf('id')] !== ''; })
      .map(function (r) {
        var o = {};
        head.forEach(function (k, i) {
          var v = r[i];
          // instanceof Date is unreliable for Sheets values in the V8 runtime
          if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime())) v = dateOnly_(v, tzs);
          o[k] = v;
        });
        return o;
      });
  });
  return out;
}

// A date-only cell comes back as midnight in some time zone (spreadsheet's or
// script's, depending on settings). Use whichever zone puts it exactly on
// midnight so the calendar date never shifts by a day.
function dateOnly_(d, tzs) {
  for (var i = 0; i < tzs.length; i++) {
    if (Utilities.formatDate(d, tzs[i], 'HH:mm:ss') === '00:00:00') {
      return Utilities.formatDate(d, tzs[i], 'yyyy-MM-dd');
    }
  }
  return Utilities.formatDate(d, tzs[0], 'yyyy-MM-dd');
}
