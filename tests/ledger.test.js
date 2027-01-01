// Run: node --test tests/ledger.test.js
// Checks the statement reader and the sync merge, the two places where a quiet mistake costs money or records.
// It pulls the real functions out of index.html and apps-script/ledger-sync.gs, so there is nothing to keep in step.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
// results made inside the sandbox are compared as plain data
const eq = (a, b, m) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), m);
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const app = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).sort((a, b) => b.length - a.length)[0];

// the whole `function name(...){...}` from the app (braces inside strings or regexes stay balanced in these functions)
function fn(name) {
  const i = app.indexOf('function ' + name + '(');
  assert.ok(i >= 0, name + ' not found in index.html');
  let d = 0, j = app.indexOf('{', i);
  for (; j < app.length; j++) { if (app[j] == '{') d++; else if (app[j] == '}' && !--d) break; }
  return app.slice(i, j + 1);
}
const line = re => { const m = app.match(re); assert.ok(m, re + ' not found in index.html'); return m[0]; };

const ctx = vm.createContext({});
vm.runInContext([
  line(/Object\.defineProperty\(Date\.prototype,'ymd',\{value\(\)\{[^]*?\}\}\);/),
  line(/const MONS=\{[^}]*\};/),
  line(/const ymd=\(y,m,d\)=>\{[^\n]*?return x\.ymd\(\)\};/),
  line(/const SKEYS=\[[^\]]*\];/),
  'var S; const clean = x => x, fixOrph = () => {}, now = () => Date.now();',
  fn('stParse'), fn('stMonths'), fn('merge'), fn('cfgMerge'),
  'this.api = { stParse, stMonths, merge, set S(v) { S = v }, get S() { return S } };'
].join('\n'), ctx);
const A = ctx.api;

// one PDF text line: words placed left to right at the given x positions
const row = (...cells) => cells.map(([s, x]) => ({ s, x, w: s.length * 5 }));

test('bank statement over two months: signs, balances and the split per month', () => {
  const r = A.stParse([
    row(['Date', 10], ['Description', 80], ['Withdrawal', 300], ['Deposit', 380], ['Balance', 460]),
    row(['Opening balance', 80], ['1,000.00', 460]),
    row(['05/01/2026', 10], ['GROCER', 80], ['50.00', 300], ['950.00', 460]),
    row(['20/01/2026', 10], ['SALARY', 80], ['2,000.00', 380], ['2,950.00', 460]),
    row(['03/02/2026', 10], ['RENT', 80], ['800.00', 300], ['2,150.00', 460]),
    row(['Closing balance', 80], ['2,150.00', 460]),
  ], 'bank');
  eq(r.lines.map(x => [x.date, x.amt]), [['2026-01-05', -50], ['2026-01-20', 2000], ['2026-02-03', -800]]);
  assert.strictEqual(r.open, 1000); assert.strictEqual(r.close, 2150); assert.ok(r.ok);
  const m = A.stMonths(r);
  eq(m.map(x => [x.m, x.open, x.close, x.lines.length, x.sdt]),
    [['2026-01', 1000, 2950, 2, '2026-01-31'], ['2026-02', 2950, 2150, 1, '2026-02-03']]);
});

test('card statement: spending owed, CR payment, year from the statement date', () => {
  const r = A.stParse([
    row(['Statement date', 10], ['15/03/2026', 200]),
    row(['Previous balance', 80], ['500.00', 400]),
    row(['02/03', 10], ['SHOPEE', 80], ['120.00', 400]),
    row(['05/03', 10], ['PAYMENT', 80], ['500.00', 400], ['CR', 440]),
    row(['New balance', 80], ['120.00', 400]),
  ], 'card');
  eq(r.lines.map(x => [x.date, x.amt]), [['2026-03-02', -120], ['2026-03-05', 500]]);
  assert.strictEqual(r.sdt, '2026-03-15'); assert.strictEqual(r.open, 500); assert.strictEqual(r.close, 120); assert.ok(r.ok);
  eq(A.stMonths(r), []);   // cards are never split per month
});

test('phone merge and Google script merge agree: newest edit wins, deletes stick, undo brings back', () => {
  const g = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(root, 'apps-script/ledger-sync.gs'), 'utf8') + '\nthis.merge = merge; this.KEYS = KEYS;', g);
  eq(g.KEYS, vm.runInContext('SKEYS', ctx), 'the app and the script must sync the same kinds of records');
  const base = () => { const d = { cfg: { u: 1 }, del: {} }; g.KEYS.forEach(k => d[k] = []); return d; };
  const sheet = base(), phone = base();
  sheet.tx = [{ id: 't1', u: 10, desc: 'old' }, { id: 't2', u: 10 }, { id: 't4', u: 10 }];
  sheet.del = { t4: 15 };
  phone.tx = [{ id: 't1', u: 20, desc: 'new' }, { id: 't3', u: 5 }, { id: 't4', u: 30, desc: 'undo' }];
  phone.del = { t2: 15 };
  phone.cfg = { u: 9, name: 'phone' };
  const ids = d => d.tx.map(x => x.id + ':' + (x.desc || '')).sort();
  const server = g.merge(JSON.parse(JSON.stringify(sheet)), JSON.parse(JSON.stringify(phone)));
  A.S = JSON.parse(JSON.stringify(phone)); A.merge(JSON.parse(JSON.stringify(sheet)));
  eq(ids(server), ['t1:new', 't3:', 't4:undo']);
  eq(ids(A.S), ids(server));
  assert.strictEqual(server.cfg.name, 'phone'); assert.strictEqual(A.S.cfg.name, 'phone');
  eq(A.S.del, server.del);
  // a device with an older settings copy (no Garage setting) saves later: the Garage setting must survive on both sides
  const full = { u: 100, gMode: 'all', theme: 'neon' }, stale = { u: 200, theme: 'red' };
  const sv = g.merge({ ...base(), cfg: full }, { ...base(), cfg: stale }).cfg;
  assert.strictEqual(sv.gMode, 'all'); assert.strictEqual(sv.theme, 'red');
  A.S = { ...base(), cfg: { ...full } }; A.merge({ ...base(), cfg: stale });
  assert.strictEqual(A.S.cfg.gMode, 'all'); assert.strictEqual(A.S.cfg.theme, 'red');
  assert.ok(A.S.cfg.u > 200, 'the phone marks its settings newer so it sends the Garage setting back');
});

test('Accounts tab counts Garage costs by the same rules as the app', () => {
  const g = vm.createContext({});
  const src = fs.readFileSync(path.join(root, 'apps-script/ledger-sync.gs'), 'utf8').replace(/const GARAGE_ID = '[^']*';/, "const GARAGE_ID = 'x';");
  vm.runInContext(src + '\nthis.garageTx = garageTx; this.setG = l => { garage = () => l; };', g);
  g.setG([{ id: 'a', kind: 'fuel', date: '2026-01-05', cost: 50, brand: 'Shell' }, { id: 'b', kind: 'log', date: '2026-02-01', cost: 300, shop: 'Perodua' },
    { id: 'c', kind: 'log', date: '2025-12-01', cost: 900 }, { id: 'd', kind: 'exp', date: '2026-03-01', cost: 10 }, { id: 'e', kind: 'log', date: '2026-03-02', cost: 70 }]);
  const d = { accs: [{ id: 'm' }, { id: 'tng' }, { id: 'card' }], tx: [{ id: 't', gst: 'e' }], govr: [], cfg: { gAcc: 'm', gAccF: 'tng', gRules: [{ m: 'perodua', a: 'card' }], gx: ['d'] } };
  eq(g.garageTx(d), [], 'import off: nothing counted');
  d.cfg.gMode = 'from'; d.cfg.gFrom = '2026-01-01';
  eq(g.garageTx(d), [{ acc: 'tng', amt: -50 }, { acc: 'card', amt: -300 }], 'before the start date, skipped and typed-in entries are left out');
});

test('old repair records go from a device that never synced, and only there', () => {
  const run = (tx, sent) => {
    const c = vm.createContext({ LS: { getItem: () => sent }, S: { cfg: { u: 9 }, tx, del: {}, accs: [{ id: 'a1', name: 'Cash' }, { id: 'x', name: 'Restored account' }], rec: [{ id: 'mine', acc: 'a1' }, { id: 'old', acc: 'gone' }] } });
    vm.runInContext(fn('dropOld') + '\ndropOld()', c); return [c.S.tx.length, c.S.accs.length, c.S.rec.map(r => r.id).join(), c.S.cfg.u, Object.keys(c.S.del).length];
  };
  const old = [{ id: 'fx780e0' }, { id: 'r:old:2026-12-14' }];
  eq(run(old, null), [0, 1, 'mine', 0, 0]);
  eq(run(old, '123'), [2, 2, 'mine,old', 9, 0]);                       // already synced: leave it alone
  eq(run([...old, { id: 'real' }], null), [3, 2, 'mine,old', 9, 0]);   // holds records of its own: leave it alone
});
