/* extras.js: goals, what-if, questions and combining tables. Pure functions, no page access. */
const Extras = (() => {
  const E = Engine, C = Charts, DAY = 864e5, { fmt, pc, low } = C;

  // ---------- Goals: { m: measure name, op: 'least' | 'most', v: as typed, per: '' | 'month' | 'quarter' | 'year' } ----------
  const DAYS = { month: 30.4375, quarter: 91.3125, year: 365.25 };
  const measure = (p, n) => p.measures.find(m => m.name === n);
  function goal(p, rows, g) {
    const m = measure(p, g.m); if (!m || !rows.length) return null;
    let now = E.agg(rows, m); const v = m.pct === 100 ? g.v / 100 : g.v, per = m.agg === 'sum' && p.time && DAYS[g.per] ? g.per : '';
    if (per) { let a = Infinity, b = -Infinity; for (const r of rows) { const t = r[p.time.i]; if (t !== null) { if (t < a) a = t; if (t > b) b = t; } } now /= Math.max(1, ((b - a) / DAY + Math.max(1, p.time.gap)) / DAYS[per]); }
    if (now === null) return null;
    const d = now - v, ok = g.op === 'most' ? d <= 1e-9 * Math.abs(v) : d >= -1e-9 * Math.abs(v), gap = m.pct ? `${+Math.abs(d * (m.pct === 100 ? 100 : 1)).toFixed(1)} points` : fmt(Math.abs(d), m), each = per ? ` a ${per}` : '';
    return { m, ok, now, v, per, goal: `${g.op === 'most' ? 'At most' : 'At least'} ${fmt(v, m)}${each}`, short: ok ? 'met' : `${gap} ${d < 0 ? 'short' : 'over'}`, text: `${m.name} is ${fmt(now, m)}${per ? ` a ${per} on average` : ''}, ${ok ? 'which meets the goal' : `${gap} ${d < 0 ? 'below' : 'above'} the goal`}.` };
  }

  // ---------- What if ----------
  // Parts that add up (or are taken away) to give one result. Null when the data has nothing to add up.
  function parts(p, rows) {
    if (!rows.length) return null;
    if (p.fin) {
      const l = p.fin.lines(rows), rev = E.sum(l.filter(x => x.k === 'rev').map(x => x.v)), cost = l.filter(x => x.k !== 'rev' && x.v > 0).sort((a, b) => b.v - a.v);
      if (!(rev > 0)) return null;
      return { fin: true, unit: p.fin.rev, result: p.fin.profit.name, margin: p.fin.margin.name, link: cost.some(x => x.k === 'cogs'), fixed: -E.sum(l.filter(x => x.k !== 'rev' && x.v <= 0).map(x => x.v)), items: [{ name: p.fin.rev.name, v: rev, k: 'rev' }, ...cost] };
    }
    const m = p.measures.find(m => m.agg === 'sum' && !m.target && !m.ratio), d = m && p.dims.filter(d => !d.derived && d.unique >= 2 && d.unique <= 12).sort((a, b) => Math.abs(a.unique - 5) - Math.abs(b.unique - 5))[0];
    if (!d) return null;
    const items = [...E.group(rows, d.i)].map(([name, r]) => ({ name, v: E.agg(r, m) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v);
    return items.length ? { unit: m, result: 'Total ' + low(m.name), by: d.name, fixed: E.agg(rows, m) - E.sum(items.map(x => x.v)), items } : null;
  }
  // move: { part name: percent change }. With link on, direct costs grow and shrink with income.
  function whatIf(w, move, link) {
    const f = x => 1 + (move[x.name] || 0) / 100;
    if (!w.fin) return { result: E.sum(w.items.map(x => x.v * f(x))) + w.fixed };
    const rev = w.items[0].v * f(w.items[0]), cost = E.sum(w.items.slice(1).map(x => x.v * f(x) * (link && x.k === 'cogs' ? f(w.items[0]) : 1)));
    return { result: rev - cost + w.fixed, margin: rev ? (rev - cost + w.fixed) / rev : null };
  }

  // ---------- Questions: what Claude may see, and the figures it may ask for ----------
  const iso = t => new Date(t).toISOString().slice(0, 10), same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  function describe(p, rows, o) {
    const v = m => fmt(E.agg(rows, m), m, 1);
    return {
      title: o.title, rows: rows.length, filtersOn: o.filters, about: o.notes || undefined, goals: o.goals.map(g => goal(p, rows, g)).filter(Boolean).map(g => `${g.m.name}: ${g.goal.toLowerCase()}. ${g.text}`),
      dates: p.time ? { column: p.time.name, from: iso(p.time.min), to: iso(p.time.max), grain: p.time.grain } : undefined,
      measures: [{ name: 'Records', value: String(rows.length) }, ...p.measures.map(m => ({ name: m.name, value: v(m), workedOutAs: m.ratio ? 'from totals' : m.agg === 'sum' ? 'total' : 'average', better: m.good > 0 ? 'higher' : m.good < 0 ? 'lower' : undefined }))],
      groups: p.dims.map(d => ({ name: d.name, values: (d.order || d.values).slice(0, 30), more: d.unique > 30 ? d.unique - 30 : undefined })),
      findings: [...o.report.summary, ...o.report.watch.map(w => `${w.title}. ${w.text}`), ...(o.report.outlook ? [o.report.outlook] : [])]
    };
  }
  // Turns { measure, by, split, how, filters, from, to } into columns and rows, or throws a message Claude can act on.
  function resolve(p, rows, q) {
    const find = (list, n, what) => { const c = list.find(c => same(c.name, n)); if (!c) throw new Error(`There is no ${what} called "${n}". Use one of: ${list.map(c => c.name).join(', ')}`); return c; };
    const m = find([E.ROWS, ...p.measures], q.measure || 'Records', 'measure'), grain = ['day', 'week', 'month', 'quarter', 'year'].find(g => same(g, q.by || ''));
    if (grain && !p.time) throw new Error('This data has no dates.');
    const dim = q.by && !grain ? find(p.dims, q.by, 'group') : null, split = q.split ? find(p.dims, q.split, 'group') : null;
    for (const f of Array.isArray(q.filters) ? q.filters : []) { const c = find(p.dims, f.group, 'group'), val = c.values.find(v => same(v, f.value)); if (val === undefined) throw new Error(`"${c.name}" has no value "${f.value}". Values: ${c.values.slice(0, 30).join(', ')}`); rows = rows.filter(r => r[c.i] === val); }
    if ((q.from || q.to) && p.time) { const a = q.from ? E.parseDate(q.from) : -Infinity, b = q.to ? E.parseDate(q.to) + DAY - 1 : Infinity; if (a === null || !(b === b)) throw new Error('Write dates as YYYY-MM-DD.'); rows = rows.filter(r => r[p.time.i] !== null && r[p.time.i] >= a && r[p.time.i] <= b); }
    const how = !m.ratio && !m.count && ['sum', 'avg', 'median'].includes(q.how) ? q.how : m.agg;
    return { m, dim, split, grain, rows, how };
  }
  function query(p, rows, q) {
    const x = resolve(p, rows, q), val = r => fmt(E.agg(r, x.m, x.how), x.m, 1), out = { measure: x.m.name, total: val(x.rows), records: x.rows.length };
    if (!q.by) return out;
    const key = x.grain ? r => r[p.time.i] === null ? null : E.floorTo(r[p.time.i], x.grain) : r => r[x.dim.i], g = new Map();
    for (const r of x.rows) { const k = key(r); if (k === null) continue; const s = x.split ? r[x.split.i] : ''; if (!g.has(k)) g.set(k, new Map()); const t = g.get(k); if (t.has(s)) t.get(s).push(r); else t.set(s, [r]); }
    let l = [...g].map(([k, t]) => ({ k, n: E.agg([...t.values()].flat(), x.m, x.how), t }));
    l = x.grain ? l.sort((a, b) => a.k - b.k) : l.sort((a, b) => b.n - a.n); const all = l.length; l = x.grain ? l.slice(-40) : l.slice(0, 40);
    out.rows = l.map(({ k, t }) => ({ [x.grain || x.dim.name]: x.grain ? C.when(k, x.grain) : k, ...(x.split ? Object.fromEntries([...t].slice(0, 12).map(([s, r]) => [s, val(r)])) : { value: val([...t.values()].flat()), records: [...t.values()].flat().length }) }));
    if (all > l.length) out.note = `Showing ${l.length} of ${all}.`; return out;
  }
  // The chart for the same request. Dates use the dashboard's own grain.
  function chart(p, rows, q) {
    const x = resolve(p, rows, q); if (!x.grain && !x.dim) throw new Error('Give "by" to draw a chart.');
    const s = x.split && x.split !== x.dim ? x.split : null;
    return { rows: x.rows, filtered: x.rows.length !== rows.length, spec: { type: E.recommend(x.m, x.dim, s, x.grain ? p.time : null), m: x.m.i, agg: x.how, ...(x.grain ? { time: true } : { dim: x.dim.i }), ...(s ? { split: s.i } : {}), why: 'Added from a question you asked.' } };
  }

  // ---------- Combining tables ----------
  const own = p => p.cols.filter(c => !c.derived);
  const isNum = c => !!c.agg && c.kind !== 'id' && c.kind !== 'category'; // includes a number that is the same in every row
  const cell = (v, c) => v === null || v === undefined || v === '(blank)' ? '' : c.kind === 'time' ? new Date(v).toISOString().slice(0, c.clock ? 16 : 10) : isNum(c) ? c.cur ? c.cur + v : c.pct === 1 ? v + '%' : v : v;
  function native(p, c) { const v = p.rows.map(r => r[c.i]).filter(x => x !== null); return v.every(x => new Date(x).getUTCDate() === 1) ? c.gap > 300 ? 'year' : c.gap > 80 ? 'quarter' : 'month' : 'day'; }
  const joinable = p => own(p).filter(c => ['category', 'time', 'id', 'text'].includes(c.kind));
  // Columns that hold the same things: same name counts, shared values count more.
  function suggest(a, b) {
    const out = [];
    for (const x of joinable(a)) for (const y of joinable(b)) {
      if ((x.kind === 'time') !== (y.kind === 'time')) continue; let s = x.n === y.n ? .5 : 0;
      if (x.kind === 'time') s += x.max >= y.min && y.max >= x.min ? .5 : 0;
      else { const B = new Set(b.rows.map(r => String(r[y.i]).trim().toLowerCase())), A = [...new Set(a.rows.map(r => String(r[x.i]).trim().toLowerCase()))]; const hit = A.filter(v => v !== '(blank)' && B.has(v)).length / Math.min(A.length, B.size); if (!hit) continue; s += hit; }
      if (s >= .5) out.push([x, y, s]);
    }
    const res = []; for (const [x, y] of out.sort((q, w) => w[2] - q[2])) if (res.length < 3 && !res.some(r => r[0] === x || r[1] === y)) res.push([x, y]); return res;
  }
  // Every row of a is kept once, so its totals never change. A total from b is shared out over the rows it matches, so it is not counted twice.
  function match(a, b, pairs, name) {
    const G = ['day', 'month', 'quarter', 'year'], cut = pairs.map(([x, y]) => x.kind === 'time' ? G[Math.max(G.indexOf(native(a, x)), G.indexOf(native(b, y)))] : null);
    const key = (r, side) => pairs.map((q, i) => { const v = r[q[side].i]; return v === null ? '' : cut[i] ? E.floorTo(v, cut[i]) : String(v).trim().toLowerCase(); }).join('\u0001');
    const B = new Map(), n = new Map(); for (const r of b.rows) { const k = key(r, 1); if (B.has(k)) B.get(k).push(r); else B.set(k, [r]); }
    for (const r of a.rows) { const k = key(r, 0); n.set(k, (n.get(k) || 0) + 1); }
    const A = own(a), add = own(b).filter(c => !pairs.some(q => q[1] === c)), taken = new Set(A.map(c => c.name)), names = add.map(c => { let s = c.name; if (taken.has(s)) s += ` (${name})`; while (taken.has(s)) s += ' 2'; taken.add(s); return s; }), memo = new Map(); let hit = 0;
    const extra = k => {
      if (memo.has(k)) return memo.get(k); const rs = B.get(k); let v = add.map(() => '');
      if (rs) v = add.map(c => { if (isNum(c)) { if (rs.every(r => r[c.i] === null)) return ''; const t = E.agg(rs, c); return cell(c.agg === 'sum' ? t / n.get(k) : t, c); } const u = new Set(rs.map(r => r[c.i])); return u.size === 1 ? cell(rs[0][c.i], c) : ''; });
      memo.set(k, v); return v;
    };
    const rows = a.rows.map(r => { const k = key(r, 0); if (B.has(k)) hit++; return [...A.map(c => cell(r[c.i], c)), ...extra(k)]; }), lost = [...B.keys()].filter(k => !n.has(k));
    return { grid: [[...A.map(c => c.name), ...names], ...rows], hit, total: a.rows.length, lost: lost.length, lostRows: E.sum(lost.map(k => B.get(k).length)), names, use: Object.fromEntries(names.map((n, i) => [n, add[i].agg]).filter((_, i) => isNum(add[i]))), shared: names.filter((_, i) => isNum(add[i]) && add[i].agg === 'sum') };
  }
  function stack(a, b, na, nb) {
    const A = own(a), B = own(b), pair = B.map(c => A.find(x => x.n === c.n)), only = B.filter((_, i) => !pair[i]), src = [...A, ...only].some(c => c.name === 'Source') ? 'Combined from' : 'Source';
    if (na === nb) nb += ' 2';
    const grid = [[...A.map(c => c.name), ...only.map(c => c.name), src], ...a.rows.map(r => [...A.map(c => cell(r[c.i], c)), ...only.map(() => ''), na]), ...b.rows.map(r => [...A.map(c => { const i = pair.indexOf(c); return i < 0 ? '' : cell(r[B[i].i], B[i]); }), ...only.map(c => cell(r[c.i], c)), nb])];
    return { grid, shared: pair.filter(Boolean).length, only: only.map(c => c.name) };
  }
  return { goal, measure, parts, whatIf, describe, query, chart, joinable, suggest, match, stack, own, iso };
})();
