/* node test/run.js : checks the decisions on awkward but common layouts. */
const fs = require('fs'), path = require('path'), assert = require('assert'), R = f => path.join(__dirname, '..', f);
const load = new Function(['reader.js', 'engine.js', 'charts.js', 'report.js', 'extras.js', 'samples.js'].map(f => fs.readFileSync(R(f), 'utf8').replace(/^if \(typeof module.*$/m, '')).join('\n') + '\nreturn { Reader, Engine, Charts, Report, Extras, Samples };');
const { Reader, Engine, Charts, Report, Extras, Samples } = load();
const go = (g, title) => { const p = Engine.profile(g), pl = Engine.plan(p, { title }), th = Engine.THEME; pl.charts.forEach(c => { const d = Charts.build(c, p.rows, p, th); assert(!d.empty, title + ' ' + c.type); assert(!/undefined|NaN|null|Infinity/.test(d.title + d.sub + JSON.stringify(d.table)), d.title); }); const r = Report.write(p, pl, p.rows, th); assert(!/undefined|NaN|null|Infinity/.test(JSON.stringify([r.summary, r.watch, (r.statement ? r.statement.rows : []).map(x => [x.v, x.of, x.ch || ''])]))); return { p, pl, r, tot: m => Engine.agg(p.rows, m) }; };
const near = (a, b) => assert(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
let n = 0; const queue = []; const test = (name, f) => queue.push([name, f]);

for (const k in Samples) test('example: ' + k, () => { const t = go(Samples[k](), k); assert(t.pl.charts.length >= 4); });
test('P&L with month columns and subtotals matches the subtotals in the file', () => {
  const g = Samples['Company profit and loss'](), t = go(g, 'x'), num = s => Engine.parseNum(s), from = a => g.filter(r => r[1] === a).reduce((s, r) => s + r.slice(2).reduce((x, v) => x + num(v), 0), 0);
  near(t.tot(t.p.fin.profit), from('Net profit')); near(t.tot(t.p.fin.gross), from('Gross profit')); near(t.tot(t.p.fin.margin), from('Net profit') / (from('Product revenue') + from('Service revenue')));
  if (process.env.V) console.log(t.r.summary, t.r.watch); assert(t.r.watch.some(x => /Wholesale sells more but earns less/.test(x.title)), 'misses Wholesale'); assert(t.r.watch.some(x => /Marketing spiked in Jul 2025 in Retail/.test(x.title)), 'misses the spike');
});
test('Excel file with a notes sheet, date formats, given profit and gross sales', async () => {
  const s = await Reader.parseXlsx(new Uint8Array(fs.readFileSync(path.join(__dirname, 'sales.xlsx'))).buffer); assert.equal(s[0].name, 'Data'); const t = go(s[0].grid, 'Financial sample');
  assert.equal(t.pl.type, 'finance'); assert.equal(t.p.fin.rev.name, 'Sales'); assert.equal(t.p.fin.profit.name, 'Profit'); assert.equal(t.p.time.grain, 'month'); assert.equal(t.p.cols.find(c => c.name === 'Sale Price').agg, 'avg'); assert.equal(t.p.fin.rev.cur, '$');
});
test('ledger with a type column and negative costs', () => {
  const t = go(Reader.parseText('Date;Type;Category;Amount\n01/02/2025;Income;Consulting;1.000,00\n15/02/2025;Expense;Rent;-300,00\n01/03/2025;Income;Consulting;1.200,50\n20/03/2025;Expense;Software;-100,25\n'), 'Ledger'); assert.equal(t.pl.type, 'finance'); near(t.tot(t.p.fin.profit), 1800.25); near(t.tot(t.p.fin.costs), 400.25);
  assert.equal(new Date(t.p.time.max).getUTCMonth(), 2);
});
test('accounts as columns, total column not counted twice', () => { const t = go(Reader.parseText('Month,Revenue,Salaries,Rent,Total expenses\nJan 2025,"$1,000",400,100,500\nFeb 2025,"$1,100",420,100,520\nMar 2025,"$900",700,300,"1,000"\nApr 2025,"$1,000",400,100,500'), 'P&L'); near(t.tot(t.p.fin.costs), 2520); near(t.tot(t.p.fin.profit), 1480); assert(t.r.watch.some(x => /1 loss-making month/.test(x.title))); });
test('total rows and columns are left out, brackets mean negative', () => { const t = go(Reader.parseText('Region,Value\nNorth,10\nSouth,(4)\nTotal,6'), 'x'); near(t.tot(t.p.measures[0]), 6); });
test('day-first dates', () => { const t = go(Reader.parseText('Date,Sales\n' + Array.from({ length: 28 }, (_, i) => `${i + 1}/01/2025,${10 + i}`).join('\n')), 'x'); assert.equal(new Date(t.p.time.max).toISOString().slice(0, 10), '2025-01-28'); });
test('ratios come from totals', () => { const t = go(Samples['Marketing campaigns'](), 'x'), c = t.p.measures.find(m => m.name === 'Cost per customer'), f = k => t.tot(t.p.cols.find(x => x.name === k)); near(t.tot(c), f('Spend') / f('Customers')); });
test('categories only, one column, JSON, quotes and line breaks', () => { go(Reader.parseText('Fruit\nApple\nPear\nApple\nPlum'), 'x'); const j = Reader.parseText('{"data":[{"a":{"b":1},"c":"x"},{"a":{"b":2},"c":"y"}]}'); assert.deepEqual(j[0], ['a b', 'c']); assert.equal(Reader.parseText('a,b\n"x, ""y""\nz",2')[1][0], 'x, "y"\nz'); });
test('nothing to read gives a clear message', () => assert.throws(() => Engine.profile([['a']]), /header row/));
const X = Extras, prof = (t, f, m) => Engine.profile(Reader.parseText(t), f, m), at = (p, n) => p.cols.find(c => c.name === n);
test('formula from totals, per row, brackets, percent and minus', () => {
  const t = 'Shop,Price,Qty,Profit,Customers\nA,$2,10,$5,1\nB,$3,20,$50,4\nC,$4,30,$5,5', M = (text, from) => { const p = prof(t, {}, [{ name: 'F', text, from }]); assert(at(p, 'F'), p.notes.join()); return Engine.agg(p.rows, at(p, 'F')); };
  near(M('[Profit] / [Customers]', 'totals'), 6); near(M('[Price] * [Qty]', 'rows'), 200); near(M('(Profit - 10) * 50% + -Customers', 'totals'), 15); near(M('Profit/Records', 'totals'), 20); near(M('8 - 3 - 2', 'totals'), 3);
  for (const [x, e] of [['[Nope]', /no column/], ['Profit +', /missing/], ['(Profit', /bracket/], ['Shop*2', /not a number/], ['Profit Qty', /sign/], ['alert(1)', /no column/], ['Profit;1', /not understood/]]) assert.throws(() => Engine.formula(x, prof(t).cols), e, x);
  assert.equal(Engine.agg([], at(prof(t, {}, [{ name: 'F', text: 'Profit/Qty', from: 'totals' }]), 'F')), null);
});
test('every example still plans and reports with formulas added', () => { for (const k in Samples) { const p0 = Engine.profile(Samples[k]()), m = p0.measures[0], p = Engine.profile(Samples[k](), {}, [{ name: 'Mine', text: `[${m.name}] / Records`, from: 'totals' }, { name: 'Twice', text: `[${m.name}] * 2`, from: 'rows' }]), pl = Engine.plan(p); pl.charts.forEach(c => assert(!Charts.build(c, p.rows, p, Engine.THEME).empty)); Report.write(p, pl, p.rows, Engine.THEME); assert(pl.kpis.some(q => q.m === at(p, 'Mine').i), k); } });
test('goals: margin in points, monthly pace, at most', () => {
  const p = Engine.profile(Samples['Company profit and loss']()), r = p.rows, g = o => X.goal(p, r, o), n = Engine.agg(r, p.fin.margin) * 100;
  let x = g({ m: 'Net margin', op: 'least', v: 15 }); assert(!x.ok); assert.equal(x.short, `${+(15 - n).toFixed(1)} points short`); assert(g({ m: 'Net margin', op: 'least', v: 10 }).ok);
  x = g({ m: 'Revenue', op: 'least', v: 1, per: 'month' }); assert(Math.abs(x.now / (Engine.agg(r, p.fin.rev) / 24) - 1) < .01); assert(!g({ m: 'Costs', op: 'most', v: 5 }).ok); assert.equal(g({ m: 'Gone', op: 'least', v: 1 }), null);
});
test('what if: no change gives today, direct costs follow income when linked', () => {
  const p = Engine.profile(Samples['Company profit and loss']()), w = X.parts(p, p.rows), P = Engine.agg(p.rows, p.fin.profit), R = w.items[0].v, cg = w.items.find(x => x.k === 'cogs').v;
  near(X.whatIf(w, {}, true).result, P); near(X.whatIf(w, { Revenue: 10 }, false).result, P + R * .1); near(X.whatIf(w, { Revenue: 10 }, true).result, P + R * .1 - cg * .1); near(X.whatIf(w, { Salaries: 5 }, true).result, P - w.items.find(x => x.name === 'Salaries').v * .05);
  const q = Engine.profile(Samples['Retail orders']()), v = X.parts(q, q.rows); near(X.whatIf(v, {}).result, Engine.agg(q.rows, v.unit)); assert.equal(X.parts(Engine.profile(Samples['Staff survey']()), Engine.profile(Samples['Staff survey']()).rows), null);
});
test('questions: figures match the engine, bad names give a usable message, no rows leak', () => {
  const p = Engine.profile(Samples['Retail orders']()), q = o => X.query(p, p.rows, o), rev = p.measures.find(m => m.name === 'Revenue'); assert.equal(q({ measure: 'revenue' }).total, Charts.fmt(Engine.agg(p.rows, rev), rev, 1));
  const c = q({ measure: 'Revenue', by: 'channel', filters: [{ group: 'Region', value: p.dims.find(d => d.name === 'Region').values[0].toUpperCase() }], from: '2025-01-01', to: '2025-12-31' }); assert.equal(c.rows.length, 3); assert.equal(q({ measure: 'Revenue', by: 'month', split: 'Channel' }).rows.length, 24);
  assert.throws(() => q({ measure: 'Revenu' }), /Use one of: Records, Revenue/); assert.throws(() => q({ by: 'Channel', filters: [{ group: 'Channel', value: 'Moon' }] }), /no value/); assert.throws(() => q({ from: 'soon' }), /YYYY/);
  for (const o of [{ measure: 'Revenue', by: 'month' }, { measure: 'Revenue', by: 'Channel' }, { measure: 'Revenue', by: 'Channel', split: 'Region' }, { by: 'week', split: 'Channel' }]) { const d = X.chart(p, p.rows, o); assert(!Charts.build(d.spec, d.rows, p, Engine.THEME).empty); }
  for (const k in Samples) { const p = Engine.profile(Samples[k]()), pl = Engine.plan(p), s = JSON.stringify(X.describe(p, p.rows, { title: k, filters: [], notes: '', goals: [], report: Report.write(p, pl, p.rows, Engine.THEME) })); assert(s.length < 12000, k + ' ' + s.length); for (const c of p.cols.filter(c => ['id', 'text'].includes(c.kind))) assert(!s.includes(JSON.stringify(p.rows[0][c.i])), c.name); }
});
test('combine: monthly targets on daily sales keep both totals right', () => {
  const a = prof('Date,Region,Sales\n2025-01-03,North,$10\n2025-01-09,North,$20\n2025-01-09,South,$5\n2025-02-02,north,$7\n2025-02-20,South,$8'), b = prof('Month,Area,Target,Manager\n2025-01-01,North,$40,Ann\n2025-02-01,North,$50,Ann\n2025-01-01,South,$9,Bo\n2025-02-01,South,$9,Bo\n2025-03-01,South,$99,Bo'), s = X.suggest(a, b);
  assert.deepEqual(s.map(x => x[0].name + '=' + x[1].name).sort(), ['Date=Month', 'Region=Area']); const j = X.match(a, b, s, 'Plan'), p = Engine.profile(j.grid); near(Engine.agg(p.rows, at(p, 'Sales')), 50); near(Engine.agg(p.rows, at(p, 'Target')), 108); assert.equal(j.hit, 5); assert.equal(j.lost, 1); assert.equal(at(p, 'Target').cur, '$'); assert.equal(j.grid[1][3 + 1], 'Ann');
});
test('combine: repeated keys on the other side do not multiply rows; clashing names; adding rows', () => {
  const a = prof('Item,Amount\nx,1\ny,2\nz,4'), b = prof('Item,Amount\nx,10\nx,20\ny,5\nq,7'), pr = [[at(a, 'Item'), at(b, 'Item')]], j = X.match(a, b, pr, 'B'); assert.equal(j.grid.length, 4); assert.deepEqual(j.grid[0], ['Item', 'Amount', 'Amount (B)']); assert.equal(j.grid[1][2], 30); assert.equal(j.grid[3][2], '');
  const k = X.stack(a, b, 'Jan', 'Feb'); assert.equal(k.grid.length, 8); assert.deepEqual(k.grid[4], ['x', 10, 'Feb']);
});
test('combine: a target that never changes is still shared out and totalled', () => {
  const a = Engine.profile(Samples['Company profit and loss']()), b = prof('Month,Division,Target\n' + ['2024', '2025'].flatMap(y => Array.from({ length: 12 }, (_, m) => ['Retail', 'Wholesale', 'Services'].map(d => `${y}-${String(m + 1).padStart(2, '0')}-01,${d},$400000`))).flat().join('\n')), j = X.match(a, b, X.suggest(a, b), 'T'); assert.deepEqual(j.shared, ['Target']); const p = Engine.profile(j.grid, j.use), t = at(p, 'Target'); assert.equal(t.kind, 'number');
  near(Engine.agg(j.grid.slice(1).map(r => [Engine.parseNum(r.at(-1))]), { i: 0, agg: 'sum' }), 28.8e6);
});
(async () => { let bad = 0; for (const [name, f] of queue) try { await f(); n++; console.log('ok   ' + name); } catch (e) { bad++; console.log('FAIL ' + name + '\n     ' + (e.stack || e).split('\n').slice(0, 3).join('\n     ')); } console.log(`${n} passed, ${bad} failed`); process.exit(bad ? 1 : 0); })();
