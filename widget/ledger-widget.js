// Ledger widget for the Scriptable app (iPhone / iPad). Setup: see widget/README.md
// Paste your Google script URL (Ledger › Settings › Sync) and the WIDGET_KEY you set in the script.
const URL = 'https://script.google.com/macros/s/PASTE-YOUR-ID/exec';
const KEY = 'PASTE-YOUR-WIDGET-KEY';
const APP = '';   // optional: Ledger's web address, so tapping the widget opens Ledger

const fm = FileManager.local(), cache = fm.joinPath(fm.documentsDirectory(), 'ledger-widget.json');
const rm = v => (v < 0 ? '-' : '') + 'RM ' + Math.abs(Number(v || 0)).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dd = d => { const x = new Date(d + 'T00:00:00'); return x.toLocaleDateString('en-MY', { day: 'numeric', month: 'short' }); };

async function load() {
  try {
    const r = new Request(URL);
    r.method = 'POST'; r.headers = { 'Content-Type': 'text/plain' }; r.timeoutInterval = 20;
    r.body = JSON.stringify({ action: 'widget', key: KEY });
    const j = await r.loadJSON();
    if (j.error) throw new Error(j.error);
    if (j.w) fm.writeString(cache, JSON.stringify(j.w));
    return { w: j.w, err: '' };
  } catch (e) {   // offline or script error: show the last numbers we had
    const w = fm.fileExists(cache) ? JSON.parse(fm.readString(cache)) : null;
    return { w, err: String(e.message || e) };
  }
}

function build(w, err, fam) {
  const W = new ListWidget(), fg = Color.dynamic(new Color('#111827'), Color.white()), dim = Color.gray(), red = new Color('#ef4444');
  W.backgroundColor = Color.dynamic(Color.white(), new Color('#0b1020'));
  if (APP) W.url = APP;
  W.refreshAfterDate = new Date(Date.now() + 30 * 60 * 1000);
  const txt = (s, size, color, bold) => { const t = W.addText(s); t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size); t.textColor = color || fg; t.lineLimit = 1; t.minimumScaleFactor = 0.6; return t; };
  if (!w) { txt('Ledger', 14, fg, 1); txt(err || 'Open Ledger and sync once', 11, dim); return W; }
  const due = w.due || [], lock = fam && fam.startsWith('accessory');
  if (lock) {   // Lock Screen: cash and the next bill
    txt('💵 ' + rm(w.cash), 13, fg, 1);
    txt(due.length ? dd(due[0].d) + ' ' + due[0].n + ' ' + rm(due[0].v) : 'No bills in 30 days', 11);
    return W;
  }
  txt('Ledger', 11, dim, 1);
  txt(rm(w.cash), fam == 'small' ? 20 : 24, fg, 1); txt('Cash in bank', 10, dim);
  W.addSpacer(4);
  txt('Owed ' + rm(w.owe), 12, red); txt('Spent this month ' + rm(w.sp), 11, dim);
  if (fam != 'small') {
    if (fam == 'large') txt('Net worth ' + rm(w.nw), 11, dim);
    W.addSpacer(6);
    txt(due.length ? 'Next bills' : 'No bills in the next 30 days', 11, fg, 1);
    due.slice(0, fam == 'large' ? 6 : 2).forEach(x => txt(dd(x.d) + '  ' + x.n + '  ' + rm(x.v), 11));
  }
  W.addSpacer();
  const age = Math.round((Date.now() - (w.at || 0)) / 60000);
  txt((err ? '⚠ offline · ' : '') + 'synced ' + (age < 60 ? age + ' min' : age < 1440 ? Math.round(age / 60) + ' h' : Math.round(age / 1440) + ' d') + ' ago', 9, dim);
  return W;
}

const { w, err } = await load();
const fam = config.widgetFamily || 'medium';
const W = build(w, err, fam);
if (config.runsInWidget) Script.setWidget(W); else await W.presentMedium();
Script.complete();
