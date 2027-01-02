// LEDGER SYNC — paste into Extensions > Apps Script of a NEW Google Sheet (e.g. "Ledger Data")
const KEY = 'change-this-secret';   // old way in: must match "Secret key" in the app. Once every device uses Sign in with Google, set it to '' to switch it off
const CLIENT_ID = '224850589575-oc1nt21ggd9ok12eqpv64uf97tuqv0ba.apps.googleusercontent.com';   // turns on Sign in with Google: paste your Google Client ID (the same one as in Ledger's Settings)
// Who may sign in: the "Members" tab (email, name, role, active). It is made on first use with you as owner.
// role: owner (everything), edit (add and change records), view (read only). active FALSE locks that person out at once.

const GARAGE_ID = '';   // paste the ID of Garage's Google Sheet (in its URL, between /d/ and /edit)
const VERSION = '2026-12-30.1';   // do not edit — lets the app check this script is up to date
const KEEP_BACKUPS = 60;
const KEYS = ['tx', 'stm', 'cats', 'accs', 'shops', 'bills', 'buds', 'govr', 'fixed', 'rec', 'pay', 'rcm', 'recs', 'goals'];   // every kind of record that syncs: merge, restore and the quick check all use this one list   // how many daily backups to keep in the "Ledger backups" Drive folder

const VIEW_KEY = '';   // optional: a second, read-only key you can share so someone can monitor your ledger
const WIDGET_KEY = '';   // optional: a key for the phone widget (Scriptable). It can read only the small summary and add new records, nothing else (no reading, changing or deleting records)

// Run once: pick "setup" in the toolbar, press Run, allow access. Makes the Members tab and says what is still missing.
function setup() {
  const m = members();
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', { muteHttpExceptions: true });   // asks Google for the permission sign-in needs
  const todo = [];
  if (!CLIENT_ID) todo.push('Paste your Client ID into CLIENT_ID (line 3).');
  if (KEY === 'change-this-secret') todo.push('Set your own KEY (line 2), or set it to \'\' to use only Sign in with Google.');
  todo.push('Then Deploy > Manage deployments > Edit > Version: New version > Deploy.');
  const msg = 'Members: ' + m.map(x => x.email + ' (' + x.role + ')').join(', ') + '\n' + todo.join('\n');
  Logger.log(msg);
  return msg;
}

function doGet() { return out({ ok: true, msg: 'Ledger sync is running', v: VERSION }); }

function doPost(e) {
  // Every reply is JSON, even on errors, so the app can always show the real reason.
  let lock = null;
  try {
    const req = JSON.parse(e.postData.contents);
    const keyOn = !!KEY && KEY !== 'change-this-secret';
    if (!keyOn && !CLIENT_ID) return out({ error: 'Set CLIENT_ID (for Sign in with Google) or your own secret KEY at the top of the script, then deploy a New version.' });
    // slow down anyone guessing keys: after 30 wrong keys in 10 minutes, every request waits out the 10 minutes
    const C = CacheService.getScriptCache(), bad = +(C.get('bad') || 0);
    // Sign in with Google passes are long random codes nobody can guess, so only key requests are blocked: a stranger with the link cannot lock your devices out
    if (bad >= 30 && !req.sess && req.action !== 'signin') return out({ error: 'Too many wrong keys were tried. Wait 10 minutes, then try again.' });
    const wrong = () => { C.put('bad', String(bad + 1), 600); };
    if (req.action === 'read') {   // read-only access for linked ledgers
      const rm = req.sess ? who(req, keyOn) : null;
      if (!(rm && !rm.err) && !(keyOn && req.key === KEY) && !(VIEW_KEY && req.key === VIEW_KEY)) { wrong(); return out({ error: 'Wrong key' }); }
      return out({ data: load(SpreadsheetApp.getActiveSpreadsheet()), bals: JSON.parse(PropertiesService.getScriptProperties().getProperty('bals') || 'null'), v: VERSION });
    }
    if (req.action === 'widget') {   // the phone widget: only the summary the app sent on its last sync
      if (!(WIDGET_KEY && req.key === WIDGET_KEY) && !(keyOn && req.key === KEY)) { wrong(); return out({ error: 'Wrong key' }); }
      return out({ w: JSON.parse(PropertiesService.getScriptProperties().getProperty('wid') || 'null'), v: VERSION });
    }
    if (req.action === 'quick') {   // the phone widget adds one record; the app picks it up on its next sync
      if (!(WIDGET_KEY && req.key === WIDGET_KEY) && !(keyOn && req.key === KEY)) { wrong(); return out({ error: 'Wrong key' }); }
      const q = req.tx || {}, amt = Math.round(+q.amt * 100) / 100;
      if (!/^[\w-]{6,40}$/.test(q.id || '') || !/^\d{4}-\d\d-\d\d$/.test(q.date || '') || !isFinite(amt) || !amt || Math.abs(amt) > 1e7 || typeof q.cat !== 'string' || typeof q.acc !== 'string') return out({ error: 'Bad entry' });
      lock = LockService.getScriptLock();
      if (!lock.tryLock(25000)) { lock = null; return out({ error: 'Busy, try again', busy: true }); }
      const ss = SpreadsheetApp.getActiveSpreadsheet(), d = load(ss), P = PropertiesService.getScriptProperties();
      if (!d) return out({ error: 'Sync the app once first' });
      if ((d.tx || []).some(t => t.id === q.id) || (d.del || {})[q.id]) return out({ ok: true, dup: true });   // a retry of a save that already went through
      if (!(d.cats || []).some(c => c.id === q.cat) || !(d.accs || []).some(a => a.id === q.acc)) return out({ error: 'Unknown category or account. Open Ledger to sync, then try again.' });
      d.tx.push({ id: q.id, date: q.date, desc: String(q.desc || '').slice(0, 200), amt: amt, cat: q.cat, acc: q.acc, note: String(q.note || '').slice(0, 500), att: [], tr: 0, to: '', shop: '', tag: '', einv: 0, place: '', ev: '', wty: '', u: Date.now() });
      store(ss, d); P.setProperty('rev', String(+(P.getProperty('rev') || 0) + 1));
      try { view(ss, d); } catch (x) {}
      return out({ ok: true, v: VERSION });
    }
    if (req.action === 'signin') return out(signin(req, wrong));
    const me = who(req, keyOn);
    if (!me) { wrong(); return out({ error: req.sess ? 'Your sign-in on this device has ended. Sign in with Google again in Settings.' : 'Wrong secret key', signin: req.sess ? 1 : 0 }); }
    if (me.err) return out({ error: me.err, signin: 1 });
    if (req.action === 'signout') { PropertiesService.getScriptProperties().deleteProperty('s_' + hash(req.sess || '')); return out({ ok: true }); }
    if (req.action === 'restore' && me.role !== 'owner') return out({ error: 'Only the owner can restore a backup.' });
    if (me.role === 'view' && !['get', 'check', 'backups'].includes(req.action)) return out({ error: me.email + ' can only view this ledger. The owner can change the role in the Members tab.' });
    if (req.log && req.log.length) { try { writeLog(req.log); } catch (x) {} }   // errors the app ran into, for the "Log" tab
    if (req.action === 'backups') return out({ list: backups(), v: VERSION });
    if (req.action === 'backup') { backupNow('manual'); return out({ list: backups(), v: VERSION }); }
    if (req.action === 'check') return out({ bad: checkFiles(req.fids || []), v: VERSION });
    if (req.action === 'restore') return out(restore(req));
    if (req.action === 'price') {   // read a price from a web page
      const html = UrlFetchApp.fetch(req.url, { muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } }).getContentText();
      const i = req.after ? html.indexOf(req.after) : 0;
      if (i < 0) return out({ error: 'Text not found on the page' });
      const m = html.slice(i + (req.after || '').length).match(/([0-9][0-9,]*\.?[0-9]*)/);
      return out(m ? { price: parseFloat(m[1].replace(/,/g, '')) } : { error: 'No number found' });
    }
    if (req.action === 'get') {   // file preview — only files that belong to your ledger or Garage
      let gk = ''; try { gk = GARAGE_ID ? JSON.stringify(garage()) : ''; } catch (x) {}
      const known = JSON.stringify(load(SpreadsheetApp.getActiveSpreadsheet()) || {}) + gk;
      if (!/^[\w-]{20,}$/.test(req.fid || '') || known.indexOf(req.fid) < 0) return out({ error: 'That file is not linked to your ledger' });
      const f = DriveApp.getFileById(req.fid);
      return out({ mime: f.getMimeType(), data: Utilities.base64Encode(f.getBlob().getBytes()) });
    }
    if (req.action === 'drive') return out(drive(req, me));
    if (req.action && req.action !== 'sync') return out({ error: 'Unknown request: ' + req.action });
    if (!req.data || typeof req.data !== 'object' || !req.data.cfg) return out({ error: 'No ledger data was sent' });
    const P = PropertiesService.getScriptProperties(), rev = +(P.getProperty('rev') || 0);
    const empty = KEYS.every(k => !(req.data[k] || []).length)
      && !Object.keys(req.data.del || {}).length && !req.cfgChanged;
    let g = null, gerr = '';
    if (req.garage) { try { g = garage(); } catch (x) { gerr = String(x); } }
    // the app's own account balances (they include Garage and Nest costs that live only on the phone), for linked apps like Nest.
    // Saved before the quick reply below, since most syncs have nothing new
    if (req.bals && typeof req.bals === 'object') { const j = JSON.stringify(req.bals); if (j.length < 8500) P.setProperty('bals', j); }
    if (req.wid && typeof req.wid === 'object') { const j = JSON.stringify(req.wid); if (j.length < 8500) P.setProperty('wid', j); }
    // nothing new from this device and nothing new on the server: a quick reply, no data sent back
    const ep = P.getProperty('ep') || '', lbk = +(P.getProperty('bk') || 0);
    if (empty && req.since && +req.since === rev) return out({ same: true, rev: rev, garage: g, gerr: gerr, v: VERSION, ep: ep, lbk: lbk });
    lock = LockService.getScriptLock();
    if (!lock.tryLock(25000)) { lock = null; return out({ error: 'Another device is syncing right now. It will try again by itself in a moment.', busy: true }); }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let merged = load(ss), nrev = +(P.getProperty('rev') || 0);
    const upToDate = !!req.since && +req.since === nrev;   // this device already had everything: no need to send the whole ledger back
    if (!merged && !req.full) return out({ resend: true, rev: nrev, v: VERSION });   // the Sheet is empty: the app must send everything, not just recent changes
    if (!empty || !merged) {
      const before = merged ? JSON.stringify(merged) : '';
      merged = merge(merged, req.data);
      if (JSON.stringify(merged) !== before) { store(ss, merged); nrev++; P.setProperty('rev', String(nrev)); if (req.part !== 'more' && Date.now() - (+P.getProperty('vt') || 0) > 600000) { view(ss, merged); P.setProperty('vt', String(Date.now())); } }   // the readable tabs are rebuilt at most every 10 minutes: rewriting thousands of rows made every sync slow   // only a real change counts
    }
    if (req.part === 'more') return out({ ok: true, rev: nrev, v: VERSION, ep: ep });   // more pieces of this upload are coming
    // a backup once a day, even if the daily timer was never switched on
    if (Date.now() - lbk > 20 * 3600 * 1000) { try { backupNow('auto', merged); } catch (x) {} }
    if (g === null) { try { g = garage(); } catch (x) { gerr = String(x); } }
    return out({ data: upToDate ? null : merged, rev: nrev, garage: g, gerr: gerr, v: VERSION, ep: ep, lbk: +(P.getProperty('bk') || 0) });
  } catch (err) { return out({ error: String(err && err.message || err) }); }
  finally { if (lock) lock.releaseLock(); }
}

// ---- Sign in with Google: checked once per device, then the device keeps its own pass (only a hash of it is stored here)
const hash = t => Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(t))).slice(0, 43);
function members() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName('Members');
  if (!s) { s = ss.insertSheet('Members'); s.appendRow(['email', 'name', 'role', 'active']); const o = Session.getEffectiveUser().getEmail(); if (o) s.appendRow([o, 'Owner', 'owner', true]); }
  return s.getDataRange().getValues().slice(1)
    .filter(r => r[0] && (r[3] === true || String(r[3]).toUpperCase() === 'TRUE'))
    .map(r => { const role = String(r[2] || '').trim().toLowerCase(); return { email: String(r[0]).trim().toLowerCase(), name: String(r[1] || ''), role: ['owner', 'edit', 'view'].includes(role) ? role : 'view' }; });
}
const member = e => members().find(m => m.email === String(e || '').trim().toLowerCase()) || null;
function signin(req, wrong) {
  if (!CLIENT_ID) return { error: 'Sign in with Google is off: paste your Client ID into CLIENT_ID at the top of the script, then deploy a New version.' };
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(req.at || ''), { muteHttpExceptions: true });
  let t = {}; try { t = JSON.parse(r.getContentText() || '{}'); } catch (x) {}
  if (r.getResponseCode() !== 200 || !t.email) { wrong(); return { error: 'Google did not accept this sign-in. Try again.' }; }
  if (t.aud !== CLIENT_ID && t.azp !== CLIENT_ID) { wrong(); return { error: 'This sign-in is for a different app. Check CLIENT_ID in the script.' }; }
  if (String(t.email_verified) !== 'true') return { error: 'Verify your Google email address first.' };
  const m = member(t.email);
  if (!m) { wrong(); return { error: t.email + ' is not in the Members tab of the Ledger sheet. Ask the owner to add it.' }; }
  const sess = Utilities.getUuid() + Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty('s_' + hash(sess), JSON.stringify({ email: m.email, at: Date.now() }));
  return { sess: sess, email: m.email, name: m.name, role: m.role, v: VERSION };
}
// a member signed in on this device, or the old secret key (treated as the owner)
function who(req, keyOn) {
  if (req.sess) {
    const P = PropertiesService.getScriptProperties(), k = 's_' + hash(req.sess), s = P.getProperty(k);
    if (!s) return null;
    const m = member(JSON.parse(s).email);
    if (!m) { P.deleteProperty(k); return { err: 'This Google account is no longer active in the Members tab.' }; }
    return m;
  }
  return keyOn && req.key === KEY ? { email: '', name: 'Secret key', role: 'owner' } : null;
}

// Drive file work for the app (receipts, statements, payslips), done with this script's own Google access,
// so the app does not need a Google token that runs out after an hour
function drive(req, me) {
  const u = String(req.u || ''), m = String(req.m || 'GET').toLowerCase();
  if (!/^https:\/\/www\.googleapis\.com\/(upload\/)?drive\/v3\/files([/?]|$)/.test(u)) return { error: 'Not a Drive request' };
  if (['get', 'post', 'patch'].indexOf(m) < 0) return { error: 'Not allowed' };
  const id = (u.match(/\/files\/([\w-]{10,})/) || [])[1];
  // members other than the owner may only touch files the ledger already links to
  if (!id && me.role !== 'owner' && m !== 'post') return { error: 'Not allowed' };   // a search or list would show every file in the owner's Drive
  if (id && me.role !== 'owner' && JSON.stringify(load(SpreadsheetApp.getActiveSpreadsheet()) || {}).indexOf(id) < 0) return { error: 'That file is not linked to your ledger' };
  const o = { method: m, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
  if (req.b != null) { o.contentType = req.ct || 'application/json'; o.payload = req.bin ? Utilities.base64Decode(req.b) : req.b; }
  const r = UrlFetchApp.fetch(u, o), h = r.getHeaders();
  return { st: r.getResponseCode(), ct: h['Content-Type'] || h['content-type'] || '', b: Utilities.base64Encode(r.getContent()) };
}

const out = o => ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
function sheet(ss, n) { return ss.getSheetByName(n) || ss.insertSheet(n); }

// raw data lives in a hidden "_data" tab; the readable tabs are rebuilt on every sync
function load(ss) { const s = sheet(ss, '_data'), n = s.getLastRow(); if (!n) return null; const t = s.getRange(1, 1, n, 1).getValues().map(r => r[0]).join(''); if (!t) return null; try { return JSON.parse(t); } catch (e) { throw new Error('Stored data in the _data tab is damaged, so nothing was overwritten: ' + e); } }
function store(ss, d) { const s = sheet(ss, '_data'), j = JSON.stringify(d), rows = []; for (let i = 0; i < j.length; i += 40000) rows.push([j.slice(i, i + 40000)]); s.clear(); s.getRange(1, 1, rows.length, 1).setValues(rows); s.hideSheet(); }

function merge(a, b) {
  if (!a) return b;
  const del = Object.assign({}, a.del || {}); for (const k in (b.del || {})) del[k] = Math.max(del[k] || 0, b.del[k]);
  const ac = a.cfg || {}, bc = b.cfg || {}, r = { cfg: (bc.u || 0) > (ac.u || 0) ? Object.assign({}, ac, bc) : Object.assign({}, bc, ac), del };   // key by key, so an older device cannot wipe newer settings
  for (const k of KEYS) {
    const m = {}; [].concat(a[k] || [], b[k] || []).forEach(x => { if (!m[x.id] || x.u > m[x.id].u) m[x.id] = x; });
    r[k] = Object.values(m).filter(x => !(del[x.id] >= x.u));
  }
  return r;
}

function view(ss, d) {
  const cat = Object.fromEntries(d.cats.map(c => [c.id, c.i + ' ' + c.name])), acc = Object.fromEntries(d.accs.map(a => [a.id, a.name])), shp = Object.fromEntries((d.shops || []).map(x => [x.id, x.name]));
  write(ss, 'Transactions', ['Date', 'Description', 'Category', 'Shop', 'Account', 'Amount', 'Note', 'Receipts'],
    d.tx.slice().sort((x, y) => y.date.localeCompare(x.date)).map(t => [t.date, t.desc, cat[t.cat] || '', shp[t.shop] || '', acc[t.acc] || '', t.amt, t.note || '', (t.att || []).map(a => a.link).join('\n')]));
  // balances worked out the same way as the app: transfers both sides, credit accounts as amounts owed, fixed-asset purchases and Garage costs included
  const isL = a => ['card', 'loan', 'borrow', 'bnpl'].includes(a.t), dl = (t, id) => t.tr ? (t.acc == id ? -t.amt : 0) + (t.to == id ? t.amt : 0) : (t.acc == id ? t.amt : 0);
  let gl = []; try { gl = garageTx(d); } catch (x) {}
  const all = (d.tx || []).concat(gl, (d.fixed || []).filter(x => x.acc).map(x => ({ acc: x.acc, amt: -(x.cost || 0) })));
  write(ss, 'Accounts', ['Account', 'Type', 'Balance', 'Owed'], (d.accs || []).map(a => { const b = (isL(a) ? -(a.open || 0) : (a.open || 0)) + all.reduce((s, t) => s + dl(t, a.id), 0); return [a.name, a.t || 'bank', isL(a) ? '' : b, isL(a) ? -b : '']; }));
  write(ss, 'Payslips', ['Pay date', 'Employer', 'Basic', 'Allowances', 'Gross', 'Deductions', 'Net', 'Payslip'],
    (d.pay || []).slice().sort((x, y) => y.date.localeCompare(x.date)).map(p => {
      const al = (p.allow || []).reduce((s, x) => s + (x.v || 0), 0), de = (p.ded || []).reduce((s, x) => s + (x.v || 0), 0);
      return [p.date, p.employer || '', p.basic || 0, al, (p.basic || 0) + al, de, (p.basic || 0) + al - de, (p.att || []).map(a => a.link).join('\n')];
    }));
  write(ss, 'Goals', ['Goal', 'Type', 'Target', 'Target date', 'Set aside (manual goals)', 'Items done', 'Achieved'],
    (d.goals || []).map(x => [x.name, x.kind || '', x.target || 0, x.date || '', x.mode == 'acc' ? 'tracks an account' : (x.cons || []).reduce((s, c) => s + (c.v || 0), 0),
      (x.items || []).filter(i => i.done).length + ' / ' + (x.items || []).length, x.done || '']));
  write(ss, 'Statements', ['Month', 'Account', 'File', 'Link'], d.stm.map(s => [s.month, acc[s.acc] || '', s.name, s.link]));
}
function write(ss, n, h, rows) {
  const s = sheet(ss, n); s.clear();
  s.getRange(1, 1, 1, h.length).setValues([h]).setFontWeight('bold');
  if (rows.length) s.getRange(2, 1, rows.length, h.length).setValues(rows);
  s.setFrozenRows(1);
}

// Reads Garage's sheet (read-only) so fuel-ups and services show up in Ledger automatically
function garage() {
  if (!GARAGE_ID) return [];
  const sh = SpreadsheetApp.openById(GARAGE_ID).getSheets()[0], keep = ['id', 'kind', 'car', 'date', 'cost', 'item', 'name', 'brand', 'place', 'notes', 'rid', 'odo'], o = [];
  sh.getDataRange().getValues().forEach(r => {
    if (!r[0] || r[0] === 'id') return;
    let i; try { i = JSON.parse(r[1]); } catch (e) { return; }
    if (i.deleted) return;
    const x = {}; Object.keys(i).forEach(k => { if (JSON.stringify(i[k]).length < 600) x[k] = i[k]; }); o.push(x);
  });
  return o;
}

// Run this ONCE from the editor (choose "authorize" in the function menu, then Run). It allows Drive access for
// file previews and backups, and switches on the daily backup. Running it again is harmless.
function authorize() { DriveApp.getRootFolder(); SpreadsheetApp.getActiveSpreadsheet(); UrlFetchApp.fetch('https://www.google.com'); installBackup(); backupNow('first'); }

/* ---------- backups: a copy of the whole ledger in Drive › "Ledger backups", one per day ---------- */
function installBackup() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'dailyBackup').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('dailyBackup').timeBased().everyDays(1).atHour(3).create();
}
function dailyBackup() { backupNow('daily'); }
function bkFolder() {
  const P = PropertiesService.getScriptProperties(), id = P.getProperty('bkf');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (x) {} }
  const f = DriveApp.createFolder('Ledger backups'); P.setProperty('bkf', f.getId()); return f;
}
function backupNow(tag, data) {
  const d = data || load(SpreadsheetApp.getActiveSpreadsheet()); if (!d) return null;
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd_HHmm');
  const blob = Utilities.gzip(Utilities.newBlob(JSON.stringify(d), 'application/json', 'ledger.json'), 'ledger-' + stamp + '-' + tag + '.json.gz');
  const folder = bkFolder(), f = folder.createFile(blob);
  f.setDescription((d.tx || []).length + ' transactions');
  PropertiesService.getScriptProperties().setProperty('bk', String(Date.now()));
  const all = []; const it = folder.getFiles(); while (it.hasNext()) all.push(it.next());
  all.sort((a, b) => b.getDateCreated() - a.getDateCreated()).slice(KEEP_BACKUPS).forEach(x => x.setTrashed(true));
  return f.getId();
}
function backups() {
  const o = []; const it = bkFolder().getFiles();
  while (it.hasNext()) { const f = it.next(); o.push({ id: f.getId(), name: f.getName(), t: f.getDateCreated().getTime(), size: f.getSize(), info: f.getDescription() || '' }); }
  return o.sort((a, b) => b.t - a.t);
}
function readBackup(id) {
  const f = DriveApp.getFileById(id), folder = bkFolder(); let inside = false; const ps = f.getParents();
  while (ps.hasNext()) if (ps.next().getId() === folder.getId()) inside = true;
  if (!inside) throw new Error('That file is not one of your ledger backups');
  const b = f.getBlob(), t = /\.gz$/.test(f.getName()) ? Utilities.ungzip(b.setContentType('application/x-gzip')).getDataAsString() : b.getDataAsString();
  return JSON.parse(t);
}
// Puts a backup (or a file the app sends) back as the ledger. Every device reloads it on its next sync.
function restore(req) {
  const lock = LockService.getScriptLock(); if (!lock.tryLock(25000)) return { error: 'Another device is syncing right now. Try again in a moment.', busy: true };
  try {
    const d = req.fid ? readBackup(req.fid) : req.data;
    if (!d || typeof d !== 'object' || !d.cfg || !Array.isArray(d.tx)) return { error: 'That backup is not a ledger file' };
    try { backupNow('before-restore'); } catch (x) {}
    const t = Date.now() + 1000, del = Object.assign({}, d.del || {});
    KEYS.forEach(k => { d[k] = d[k] || []; d[k].forEach(x => { x.u = t; delete del[x.id]; }); });
    d.del = del; d.cfg.u = t;
    const ss = SpreadsheetApp.getActiveSpreadsheet(), P = PropertiesService.getScriptProperties();
    store(ss, d); view(ss, d);
    const rev = +(P.getProperty('rev') || 0) + 1, ep = 'e' + t; P.setProperty('rev', String(rev)); P.setProperty('ep', ep);
    return { ok: true, ep: ep, rev: rev, n: d.tx.length, v: VERSION };
  } finally { lock.releaseLock(); }
}

/* ---------- checks which receipt / statement files are missing or in the Drive trash ---------- */
function checkFiles(ids) {
  const bad = {};
  ids.slice(0, 150).forEach(id => {
    if (!/^[\w-]{20,}$/.test(id)) { bad[id] = 'bad'; return; }
    try { if (DriveApp.getFileById(id).isTrashed()) bad[id] = 'trash'; } catch (x) { bad[id] = 'missing'; }
  });
  return bad;
}

/* ---------- error log from the app, newest at the bottom of the "Log" tab ---------- */
function writeLog(list) {
  const s = sheet(SpreadsheetApp.getActiveSpreadsheet(), 'Log');
  if (!s.getLastRow()) { s.appendRow(['Time', 'Device', 'App version', 'Area', 'What happened', 'Details']); s.setFrozenRows(1); }
  const rows = list.slice(0, 50).map(x => [new Date(+x.t || Date.now()), String(x.dev || '').slice(0, 60), String(x.v || ''), String(x.a || ''), String(x.m || '').slice(0, 300), String(x.d || '').slice(0, 500)]);
  if (rows.length) s.getRange(s.getLastRow() + 1, 1, rows.length, 6).setValues(rows);
  const n = s.getLastRow(); if (n > 2001) s.deleteRows(2, n - 2001);
}

// Garage costs as the app shows them (including your edits and hidden entries), for the Accounts tab
function garageTx(d) {
  if (!GARAGE_ID) return [];
  const ov = {}; (d.govr || []).forEach(o => ov[o.id] = o);
  // same rules as the app's gtBuild/gAccFor: import off/from a date, skipped entries, entries already typed in by hand, shop rules, fuel/service accounts
  const cfg = d.cfg || {}, md = cfg.gMode || 'off', fr = cfg.gFrom || '', gx = cfg.gx || [], accs = d.accs || [];
  if (md == 'off') return [];
  const man = new Set((d.tx || []).filter(x => x.gst).map(x => x.gst)), ok = id => id && accs.some(a => a.id == id);
  const accFor = (f, txt) => { txt = String(txt || '').toLowerCase(); const r = (cfg.gRules || []).find(x => x.m && txt.includes(x.m) && ok(x.a)); if (r) return r.a; const t = f ? cfg.gAccF : cfg.gAccS; return ok(t) ? t : ok(cfg.gAcc) ? cfg.gAcc : (accs[0] || {}).id; };
  return garage().filter(i => i.date && +i.cost > 0 && i.kind != 'car' && (md != 'from' || String(i.date).slice(0, 10) >= fr) && !man.has(i.id) && !gx.includes(i.id)).map(i => {
    const o = ov['g:' + i.id]; if (o && o.h) return null; const f = (o && o.f) || {}, fu = /fuel|petrol|refuel/i.test(i.kind);
    const what = fu ? [i.brand, i.place].filter(Boolean).join(' ') : [].concat(i.item || i.name || '').map(x => typeof x == 'object' ? (x.name || x.item || '') : x).filter(Boolean).join(', ');
    return { acc: f.acc || accFor(fu, [i.shop, i.brand, i.place, what].filter(Boolean).join(' ')), amt: f.amt != null ? f.amt : -Math.abs(+i.cost) };
  }).filter(Boolean);
}