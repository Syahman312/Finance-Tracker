// Ledger quick-add widget for the Scriptable app (iPhone / iPad). Setup: see widget/README.md
// Paste your Google script URL (Ledger › Settings › Sync) and the WIDGET_KEY you set in the script.
const URL = 'https://script.google.com/macros/s/PASTE-YOUR-ID/exec';
const KEY = 'PASTE-YOUR-WIDGET-KEY';

// Ledger colours
const BG = '#0f1115', CARD = '#1a1d24', FG = '#eceef2', MUT = '#8b93a1', BLUE = '#4f8cff', GREEN = '#34c38f', RED = '#f46a6a';
const col = (h, a) => new Color(h, a == null ? 1 : a);

const fm = FileManager.local(), dir = fm.documentsDirectory();
const F = { w: fm.joinPath(dir, 'ledger-widget.json'), q: fm.joinPath(dir, 'ledger-queue.json'), add: fm.joinPath(dir, 'ledger-added.json') };
const rd = (f, d) => { try { return fm.fileExists(f) ? JSON.parse(fm.readString(f)) : d; } catch (e) { return d; } };
const wr = (f, v) => fm.writeString(f, JSON.stringify(v));
const n2 = v => Math.abs(Number(v || 0)).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n0 = v => Math.round(Math.abs(Number(v || 0))).toLocaleString('en-MY');
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const dd = d => new Date(d + 'T00:00:00').toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });
const run = q => 'scriptable:///run/' + encodeURIComponent(Script.name()) + (q ? '?' + q : '');

async function post(body) {
  const r = new Request(URL);
  r.method = 'POST'; r.headers = { 'Content-Type': 'text/plain' }; r.timeoutInterval = 20;
  r.body = JSON.stringify(Object.assign({ key: KEY }, body));
  const j = await r.loadJSON();
  if (j.error) throw new Error(j.error);
  return j;
}

// summary from the last Ledger sync, plus what this phone added since then
async function load() {
  let w = null, off = false, err = '';
  try { w = (await post({ action: 'widget' })).w; if (w) wr(F.w, w); } catch (e) { off = true; err = e.message || String(e); }
  if (!w) w = rd(F.w, null);
  if (!w) return { w: null, off, err };
  const t = ymd(new Date()), m = t.slice(0, 7), added = rd(F.add, []).filter(x => x.u > (w.at || 0));
  wr(F.add, added);
  w = Object.assign({}, w, { r: (w.r || []).slice() });
  for (const x of added) {
    if (x.amt < 0 && x.date === t) w.td = (w.td || 0) - x.amt;
    if (x.amt < 0 && x.date.slice(0, 7) === m) w.sp = (w.sp || 0) - x.amt;
    w.r.unshift([x.i, x.cn, x.an, x.amt]);
  }
  w.r = w.r.slice(0, 4);
  return { w, off };
}

// saves made offline wait here and go out on the next run
async function flush() {
  const q = rd(F.q, []), left = [];
  for (const tx of q) { try { await post({ action: 'quick', tx }); } catch (e) { if (/Bad entry|Unknown/.test(e.message)) continue; left.push(tx); } }
  wr(F.q, left);
  return left.length;
}

// ---------- widget ----------
function ring(pct, size, big, small) {
  const c = new DrawContext(); c.size = new Size(size, size); c.opaque = false; c.respectScreenScale = true;
  const lw = size * 0.1, r = (size - lw) / 2, cx = size / 2;
  const arc = (to, h, a) => {
    if (to <= 0) return;
    const p = new Path(), n = Math.max(2, Math.ceil(to * 120)), pts = [];
    for (let i = 0; i <= n; i++) { const g = -Math.PI / 2 + 2 * Math.PI * to * i / n; pts.push(new Point(cx + r * Math.cos(g), cx + r * Math.sin(g))); }
    p.addLines(pts); c.addPath(p); c.setStrokeColor(col(h, a)); c.setLineWidth(lw); c.strokePath();
  };
  arc(1, '#ffffff', 0.1); arc(Math.min(pct, 1), BLUE); if (pct > 1) arc(Math.min(pct - 1, 1), RED);
  c.setTextAlignedCenter();
  c.setFont(Font.boldSystemFont(size * 0.17)); c.setTextColor(col(FG)); c.drawTextInRect(big, new Rect(0, size * 0.33, size, size * 0.22));
  c.setFont(Font.mediumSystemFont(size * 0.09)); c.setTextColor(col(pct > 1 ? RED : MUT)); c.drawTextInRect(small, new Rect(0, size * 0.56, size, size * 0.14));
  return c.getImage();
}

function txt(s, str, size, h, weight) {
  const t = s.addText(str); t.font = weight === 'b' ? Font.boldSystemFont(size) : weight === 'm' ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = col(h || FG); t.lineLimit = 1; t.minimumScaleFactor = 0.6; return t;
}

function header(w, s, right) {
  const h = s.addStack(); h.centerAlignContent();
  txt(h, 'TODAY ', 11, MUT, 'm'); txt(h, 'RM ' + n2(w.td), 15, FG, 'b'); h.addSpacer();
  txt(h, right, 11, MUT);
}

// Belanja Family -> Family, Food & Drinks -> Food&Drinks, Electronics, accessories -> Electronics
const short = n => { const s = n.replace(/^Belanja /i, '').split(',')[0].replace(/ & /g, '&'); return s.length > 12 ? s.split(/[ &]/)[0] : s; };

function grid(w, s) {
  const cats = (w.ce || []).slice(0, 7).map(c => ({ i: c[1], n: c[2], u: run('cat=' + encodeURIComponent(c[0])) }));
  cats.push({ i: '➕', n: 'Other', u: run(''), o: 1 });
  for (let r = 0; r < 2; r++) {
    const row = s.addStack(); row.spacing = 6;
    for (const c of cats.slice(r * 4, r * 4 + 4)) {
      const b = row.addStack(); b.layoutVertically(); b.centerAlignContent(); b.size = new Size(0, 50); b.cornerRadius = 12;
      b.backgroundColor = col(c.o ? BLUE : '#ffffff', c.o ? 0.2 : 0.06); b.url = c.u; b.setPadding(5, 2, 5, 2);
      const a = b.addStack(); a.addSpacer(); txt(a, c.i, 18); a.addSpacer();
      const l = b.addStack(); l.addSpacer(); txt(l, short(c.n), 9, c.o ? '#7aa7ff' : FG); l.addSpacer();
    }
    if (r === 0) s.addSpacer(6);
  }
}

function widget(w, off, fam) {
  const acc = fam.startsWith('accessory'), L = new ListWidget();
  L.backgroundColor = acc ? col('#000000', 0) : col(CARD);
  L.refreshAfterDate = new Date(Date.now() + 30 * 60000);
  L.url = run('');
  if (!w) { txt(L, 'Ledger', 14, FG, 'b'); txt(L, 'Open Ledger and sync once, then check URL and KEY in the script.', 11, MUT).lineLimit = 4; return L; }
  const now = new Date(), mon = now.toLocaleDateString('en-MY', { month: 'long' }).toUpperCase();
  const lmon = new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString('en-MY', { month: 'short' });
  const pct = w.lm > 0 ? w.sp / w.lm : 0;
  if (fam === 'accessoryInline') { txt(L, '➕ Today RM ' + n2(w.td), 12); return L; }
  if (fam === 'accessoryCircular') { L.addImage(ring(pct, 60, '+', n0(w.td))); return L; }
  if (fam === 'accessoryRectangular') { txt(L, '➕ Add expense', 14, '#ffffff', 'b'); txt(L, 'Today RM ' + n2(w.td), 12, '#ffffff'); txt(L, 'Month RM ' + n0(w.sp), 11, '#ffffff'); return L; }
  L.setPadding(12, 12, 12, 12);
  if (fam === 'small') {
    const h = L.addStack(); h.centerAlignContent(); txt(h, mon, 11, MUT, 'm'); h.addSpacer();
    const p = h.addStack(); p.size = new Size(24, 24); p.cornerRadius = 12; p.backgroundColor = col(BLUE); p.centerAlignContent(); txt(p, '+', 16, '#ffffff', 'b');
    const m = L.addStack(); m.addSpacer();
    m.addImage(ring(pct, 84, n0(w.sp), w.lm > 0 ? Math.round(pct * 100) + '% of ' + lmon : 'this month')).imageSize = new Size(84, 84);
    m.addSpacer(); L.addSpacer(2);
    const f = L.addStack(); f.addSpacer(); txt(f, (off ? '⚠ ' : '') + lmon + ' by today: ' + n0(w.lmd), 10, off ? RED : MUT); f.addSpacer();
    return L;
  }
  header(w, L, fam === 'medium' ? 'Month RM ' + n0(w.sp) : 'Cash RM ' + n0(w.cash));
  L.addSpacer(8); grid(w, L);
  if (fam !== 'medium') {
    L.addSpacer(10); txt(L, 'RECENT', 10, MUT, 'm');
    for (const r of (w.r || []).slice(0, 3)) {
      const s = L.addStack(); s.setPadding(3, 0, 3, 0);
      txt(s, r[0] + ' ' + r[1] + (r[2] ? ' · ' + r[2] : ''), 12); s.addSpacer();
      txt(s, (r[3] > 0 ? '+' : '-') + n2(r[3]), 12, r[3] > 0 ? GREEN : FG);
    }
    const b = (w.due || [])[0];
    if (b) { L.addSpacer(6); txt(L, 'NEXT BILL', 10, MUT, 'm'); const s = L.addStack(); txt(s, b.n + ' · ' + dd(b.d), 12); s.addSpacer(); txt(s, n2(b.v), 12); }
    L.addSpacer();
    txt(L, (off ? '⚠ offline · ' : '') + 'synced ' + new RelativeDateTimeFormatter().string(new Date(w.at), now), 9, off ? RED : MUT);
  }
  return L;
}

// ---------- entry screen ----------
function page(w, cat, ty) {
  const D = JSON.stringify({ w, cat, ty, t: ymd(new Date()), y: ymd(new Date(Date.now() - 864e5)) }).replace(/</g, '\\u003c');
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><style>
*{box-sizing:border-box;margin:0;-webkit-tap-highlight-color:transparent;font-family:system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums}
body{background:radial-gradient(70% 45% at 15% -5%,#7c3aed55,transparent 60%),radial-gradient(70% 45% at 95% 0%,#0891b255,transparent 60%),${BG};color:${FG};padding:18px 16px 24px;min-height:100vh;-webkit-user-select:none;user-select:none}
.seg{display:flex;background:#ffffff12;border-radius:12px;padding:3px;margin:0 40px}
.seg div{flex:1;text-align:center;padding:7px;font-size:14px;border-radius:9px}.seg .on{background:${RED}}.seg .on.i{background:${GREEN}}
.amt{text-align:center;font-size:52px;font-weight:700;margin:14px 0 2px}.amt small{font-size:22px;color:${MUT};margin-right:6px}
.row{display:flex;gap:6px;overflow-x:auto;margin:8px -16px;padding:0 16px;scrollbar-width:none}.row::-webkit-scrollbar{display:none}
.ch{flex:none;background:#ffffff12;border-radius:20px;padding:8px 12px;font-size:14px;white-space:nowrap}
.ch.on{background:${BLUE}33;color:#7aa7ff;font-weight:600;box-shadow:inset 0 0 0 1px ${BLUE}}
.hint{font-size:12px;color:${GREEN};margin:0 0 6px 4px;min-height:15px}
input{width:100%;background:#ffffff0d;border:0;border-radius:12px;padding:11px 12px;font-size:16px;color:${FG};outline:none;-webkit-user-select:text;user-select:text}
.kp{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}
.k{background:#ffffff10;border-radius:14px;text-align:center;padding:13px;font-size:22px}.k:active{background:#ffffff26}
.save{background:${BLUE};border-radius:16px;text-align:center;padding:15px;font-weight:700;font-size:17px;margin-top:10px;color:#fff}
.save.off{opacity:.4}
.toast{position:fixed;left:50%;top:38%;transform:translate(-50%,-50%) scale(.9);opacity:0;transition:.2s;background:${GREEN}ee;border-radius:22px;padding:20px 24px;text-align:center;width:260px;color:#06281b;pointer-events:none}
.toast.show{opacity:1;transform:translate(-50%,-50%) scale(1)}.toast.bad{background:${RED}ee;color:#2a0707}
.toast b{display:block;font-size:20px;margin:4px 0}
</style></head><body>
<div class="seg"><div id="te" onclick="setTy('e')">Expense</div><div id="ti" onclick="setTy('i')">Income</div></div>
<div class="amt"><small>RM</small><span id="amt">0</span></div>
<div class="row" id="dt"></div>
<div class="row" id="cs"></div>
<div class="row" id="as"></div>
<div class="hint" id="hint"></div>
<input id="note" placeholder="✏️ Note (optional)" maxlength="200">
<div class="kp" id="kp"></div>
<div class="save off" id="save" onclick="save()">Save</div>
<div class="toast" id="toast"></div>
<script>
const D=${D},W=D.w,$=id=>document.getElementById(id);let ty=D.ty||'e',amt='',cat='',acc='',date=D.t,pick=0,wait=null;
const A=W.a||[],ic={bank:'🏦',card:'💳',bnpl:'🛒',cash:'💵',ewallet:'📱'},CL=()=>(ty=='e'?W.ce:W.ci)||[];
function chips(el,list,on,fn){el.innerHTML=list.map((x,i)=>'<div class="ch'+(x[0]==on?' on':'')+'" data-i="'+i+'"></div>').join('');el.querySelectorAll('.ch').forEach(c=>{c.textContent=list[+c.dataset.i][1];c.onclick=()=>fn(list[+c.dataset.i][0])});const o=el.querySelector('.on');if(o)o.scrollIntoView({inline:'center',block:'nearest'})}
function draw(){
 $('te').className=ty=='e'?'on':'';$('ti').className=ty=='i'?'on i':'';
 $('amt').textContent=amt||'0';
 chips($('dt'),[[D.t,'📅 Today'],[D.y,'Yesterday']],date,v=>{date=v;draw()});
 const cs=CL();chips($('cs'),cs.map(c=>[c[0],c[1]+' '+c[2]]),cat,v=>{cat=v;if(!pick)acc='';draw()});
 if(!acc)acc=(W.ua||{})[cat]||W.la||(A[0]||[])[0]||'';
 chips($('as'),A.map(a=>[a[0],(ic[a[2]]||'🏦')+' '+a[1]]),acc,v=>{acc=v;pick=1;draw()});
 const u=(W.ua||{})[cat],an=(A.find(a=>a[0]==acc)||[])[1],cn=(cs.find(c=>c[0]==cat)||[])[2];
 $('hint').textContent=!pick&&u&&u==acc?'✨ '+an+' · your usual for '+cn:'';
 const ok=+amt>0&&cat&&acc;$('save').className='save'+(ok?'':' off');$('save').textContent=ok?'Save RM '+(+amt).toFixed(2):'Save';
}
function setTy(t){if(t==ty)return;ty=t;cat=(CL()[0]||[])[0]||'';if(!pick)acc='';draw()}
function key(k){if(k=='⌫')amt=amt.slice(0,-1);else if(k=='.'){if(!amt.includes('.'))amt=(amt||'0')+'.'}else{if(/\\.\\d\\d$/.test(amt)||amt.length>8)return;amt=amt=='0'?k:amt+k}draw()}
$('kp').innerHTML=['1','2','3','4','5','6','7','8','9','.','0','⌫'].map(k=>'<div class="k">'+k+'</div>').join('');
$('kp').querySelectorAll('.k').forEach(b=>b.onclick=()=>key(b.textContent));
function save(){if(!(+amt>0&&cat&&acc)||!wait)return;const c=CL().find(x=>x[0]==cat)||[],a=A.find(x=>x[0]==acc)||[];
 $('save').className='save off';const r=wait;wait=null;r(JSON.stringify({ty,amt:+amt,cat,acc,date,note:$('note').value.trim(),i:c[1]||'',cn:c[2]||'',an:a[1]||''}))}
function waitSave(cb){wait=cb}
function done(ok,msg,sub){const t=$('toast');t.className='toast show'+(ok?'':' bad');t.innerHTML='<div style="font-size:36px">'+(ok?'✅':'⚠️')+'</div><b></b><div style="font-size:13px;white-space:pre-line"></div>';t.querySelector('b').textContent=msg;t.querySelector('div:last-child').textContent=sub;
 if(ok){amt='';$('note').value='';pick=0;acc=''}setTimeout(()=>{t.className='toast'+(ok?'':' bad')},ok?1800:3500);draw()}
cat=D.cat&&CL().some(c=>c[0]==D.cat)?D.cat:((CL()[0]||[])[0]||'');draw();
</script></body></html>`;
}

// plain message screen, so the entry never shows blank while waiting or when something is wrong
const msgPage = (t, sub) => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px;box-sizing:border-box;background:${BG};color:${FG};font-family:system-ui,-apple-system,sans-serif}b{font-size:20px;margin:10px 0}p{color:${MUT};font-size:14px;line-height:1.5;white-space:pre-line;word-break:break-word}</style></head><body><div style="font-size:40px">${t[0]}</div><b>${t[1]}</b><p>${String(sub).replace(/[<&]/g, c => c === '<' ? '&lt;' : '&amp;')}</p></body></html>`;

async function entry(cat, ty) {
  const wv = new WebView(); await wv.loadHTML(msgPage(['⏳', 'Loading…'], 'Getting your categories from your Google Sheet.\nThe first time can take 10 to 20 seconds.'));
  const closed = wv.present(false).then(() => null), stop = async h => { await wv.loadHTML(h); await closed; };
  if (/PASTE/.test(URL + KEY)) return stop(msgPage(['✏️', 'Fill in URL and KEY'], 'Open this script in Scriptable and replace the two PASTE lines at the top:\nURL = your Google script URL (Ledger › Settings)\nKEY = the WIDGET_KEY you typed in the Google script.'));
  await flush().catch(() => 0);
  const { w, err } = await load();
  if (!w || !(w.ce || []).length) return stop(err
    ? msgPage(['⚠️', 'Could not reach your Google script'], err + '\n\nCheck the URL and KEY at the top of this script. Also check the Google script was deployed again (Deploy › Manage deployments › New version) with WIDGET_KEY filled in.')
    : msgPage(['🔄', 'No categories yet'], 'Open Ledger and sync once (Settings › Sync), then press ▶ again.'));
  if (cat && !(w.ce || []).some(c => c[0] === cat) && (w.ci || []).some(c => c[0] === cat)) ty = 'i';
  await wv.loadHTML(page(w, cat, ty));
  for (;;) {
    const raw = await Promise.race([wv.evaluateJavaScript('waitSave(completion)', true), closed]);
    if (!raw) break;
    const e = JSON.parse(raw), amt = Math.round(e.amt * 100) * (e.ty === 'i' ? 1 : -1) / 100;
    const tx = { id: 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), date: e.date, amt, cat: e.cat, acc: e.acc, note: e.note, desc: '' };
    const sub = e.i + ' ' + e.cn + ' · ' + e.an;
    let ok = true, msg = 'Saved', info = sub + '\nSwipe down to close';
    try { await post({ action: 'quick', tx }); }
    catch (x) {
      if (/Bad entry|Unknown|Wrong key|Sync the app/.test(x.message)) { ok = false; msg = 'Not saved'; info = x.message; }
      else { const q = rd(F.q, []); q.push(tx); wr(F.q, q); msg = 'Saved on phone'; info = sub + '\nNo signal: it sends next time'; }
    }
    if (ok) { const ad = rd(F.add, []); ad.push(Object.assign({ u: Date.now(), i: e.i, cn: e.cn, an: e.an }, tx)); wr(F.add, ad.slice(-30)); }
    await wv.evaluateJavaScript('done(' + ok + ',' + JSON.stringify(msg) + ',' + JSON.stringify(info) + ')', false);
  }
}

// ---------- start ----------
const qp = args.queryParameters || {};
if (config.runsInWidget || qp.preview) {
  await flush().catch(() => 0);
  const { w, off } = await load();
  if (config.runsInWidget) Script.setWidget(widget(w, off, config.widgetFamily || 'medium'));
  else { const L = widget(w, off, qp.preview); await (qp.preview === 'small' ? L.presentSmall() : qp.preview === 'large' ? L.presentLarge() : L.presentMedium()); }
} else await entry(qp.cat || '', qp.ty === 'i' ? 'i' : 'e');
Script.complete();
