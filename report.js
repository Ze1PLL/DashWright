/* report.js: writes the report. Every sentence comes from a calculation on the rows in view. */
const Report = (() => {
  const E = Engine, C = Charts, { fmt, pc, low, how, when } = C;
  const S = s => s[0].toUpperCase() + s.slice(1);
  const moved = d => Math.abs(d) < .005 ? 'held steady' : `${d > 0 ? 'rose' : 'fell'} ${pc(Math.abs(d))}`;
  const p1 = x => (x * 100).toFixed(1) + '%';
  const points = (a, b) => `${Math.abs((b - a) * 100).toFixed(1)} points`;

  function write(p, plan, rows, th) {
    const f = plan.type === 'finance' ? p.fin : null, out = { summary: [], watch: [], drivers: [], outlook: '', method: [] };
    if (!rows.length) { out.summary.push('No rows match these filters.'); return out; }
    const real = p.dims.filter(d => !d.derived && d.unique <= 40), w = C.windows(p, rows), now = w && C.cut(p, rows, w.cur), was = w && C.cut(p, rows, w.prev);
    const main = f ? f.rev : plan.type === 'funnel' && p.funnel.length ? p.funnel[p.funnel.length - 1] : plan.type === 'monitor' || !p.measures.length ? E.ROWS : p.measures.find(m => !m.target), M = v => fmt(v, main);
    const nm = main.count ? 'the number of records' : main.quote ? `“${main.name}”` : low(main.name), A = (r, m) => E.agg(r, m), pg = p.time && (p.time.grain === 'week' ? 'day' : p.time.grain), period = p.time ? `${when(w ? w.all[0] : p.time.min, pg)} to ${when(w ? w.all[w.all.length - 1] : p.time.max, pg)}` : '';
    const total = A(rows, main), watch = (level, title, text, next) => out.watch.push({ level, title, text, next });

    // ---------- Summary ----------
    if (f) {
      const P = A(rows, f.profit), mg = A(rows, f.margin); out.summary.push(`${f.rev.name} was ${M(total)}${period ? ` from ${period}` : ''}, ${P >= 0 ? `and ${M(P)} of it was kept as ${low(f.profit.name)}, a ${pc(mg)} margin` : `but costs were higher, leaving a loss of ${M(-P)}`}.`);
      if (w) {
        const r0 = A(was, f.rev), r1 = A(now, f.rev), c0 = A(was, f.costs), c1 = A(now, f.costs), m0 = A(was, f.margin), m1 = A(now, f.margin);
        if (r0 > 0 && c0 > 0) {
          const dr = r1 / r0 - 1, dc = c1 / c0 - 1; out.summary.push(`In ${w.label}, ${low(f.rev.name)} ${moved(dr)} and costs ${moved(dc)} compared with ${w.vs}. Margin ${Math.abs(m1 - m0) < .002 ? 'barely moved' : `${m1 > m0 ? 'widened' : 'narrowed'} by ${points(m0, m1)}, from ${p1(m0)} to ${p1(m1)}`}.`);
          const l0 = new Map(f.lines(was).map(x => [x.name, x.v])), sh = f.lines(now).filter(x => x.k !== 'rev').map(x => ({ ...x, a: (l0.get(x.name) || 0) / r0, b: x.v / r1 })).sort((a, b) => (b.b - b.a) - (a.b - a.a)), t = sh[0];
          if (t && t.b - t.a > .003) { out.summary.push(`${t.name} put the most pressure on margin: it went from ${p1(t.a)} to ${p1(t.b)} of ${low(f.rev.name)}.`); }
          const fast = sh.map(x => ({ ...x, g: x.a > 0 ? x.v / (x.a * r0) - 1 : 0 })).filter(x => x.k !== 'tax' && x.b > .01 && x.g > .1 && x.g > 2 * Math.max(0, dr)).sort((a, b) => b.g - a.g)[0];
          if (fast) watch(2, `${fast.name} costs are up ${pc(fast.g)}`, `That is much faster than ${low(f.rev.name)}, which ${moved(dr)}. ${fast.name} is now ${p1(fast.b)} of ${low(f.rev.name)}.`, 'Check whether the extra spending was planned.');
          if (dc - dr > .01) watch(3, dc > 0 ? 'Costs are growing faster than income' : 'Costs have not fallen as fast as income', `Costs ${moved(dc)} while ${low(f.rev.name)} ${moved(dr)}. At the earlier margin, profit would have been ${M(r1 * m0 - r1 * m1)} higher.`, t && t.b > t.a ? `Start with ${t.name}, which grew most against ${low(f.rev.name)}.` : 'Compare each cost line with the period before.');
        }
      }
      out.statement = statement(p, f, rows, w, now, was);
    } else if (p.likert.length) {
      const l = p.likert.map(c => [c, A(rows, c)]).sort((a, b) => b[1] - a[1]), a = l[0], z = l[l.length - 1]; out.summary.push(`${rows.length.toLocaleString('en-US')} people answered. “${a[0].name}” scored best at ${fmt(a[1])} out of ${a[0].hi}, and “${z[0].name}” scored lowest at ${fmt(z[1])}.`);
      let g = null; for (const d of real) for (const c of p.likert) { const v = [...E.group(rows, d.i)].filter(x => x[1].length >= 10).map(([k, r]) => [k, A(r, c)]).sort((x, y) => y[1] - x[1]); if (v.length > 1 && (!g || v[0][1] - v[v.length - 1][1] > g.gap)) g = { gap: v[0][1] - v[v.length - 1][1], c, d, hi: v[0], lo: v[v.length - 1] }; }
      if (g) { out.summary.push(`The widest split is on “${g.c.name}”: ${g.hi[0]} gave it ${fmt(g.hi[1])} and ${g.lo[0]} gave it ${fmt(g.lo[1])}.`); watch(3, `${g.lo[0]} feels differently about “${g.c.name}”`, `${fmt(g.gap)} points below ${g.hi[0]}, the biggest gap between any two groups by ${low(g.d.name)}.`, `Ask people in ${g.lo[0]} what sits behind the score.`); }
      watch(2, `“${z[0].name}” is the weakest score`, `It averages ${fmt(z[1])} out of ${z[0].hi}.`, 'Check whether every group scores it low, or only one or two.');
    } else {
      out.summary.push(main.count ? `There were ${M(total)} records${period ? ` from ${period}` : ''}.` : main.agg === 'sum' ? `Total ${nm} was ${M(total)}${period ? ` from ${period}` : ''}, across ${rows.length.toLocaleString('en-US')} rows.` : `${S(nm)} averaged ${M(total)} across ${rows.length.toLocaleString('en-US')} rows.`);
      if (p.pair && plan.type === 'target') { const a = A(rows, p.pair.actual), b = A(rows, p.pair.target); if (b) out.summary.push(`That is ${pc(Math.abs(a / b - 1))} ${a > b ? 'over' : 'under'} ${low(p.pair.target.name)}, a gap of ${M(Math.abs(a - b))}.`); }
      if (w) { const a = A(was, main), b = A(now, main); if (a > 0 && b !== null) out.summary.push(`In ${w.label}, ${nm} ${moved(b / a - 1)} compared with ${w.vs}.`); }
      if (plan.type === 'funnel') { const v = p.funnel.map(c => A(rows, c)); if (v[0]) out.summary.push(`Out of every 1,000 ${low(p.funnel[0].name)}, about ${fmt(+(v[v.length - 1] / v[0] * 1000).toPrecision(2))} became ${low(main.name)}.`); }
      for (const m of p.measures.filter(m => m.ratio).slice(0, 2)) {
        const all = A(rows, m), a = w && A(was, m), b = w && A(now, m); if (all === null) continue;
        out.summary.push(`${m.name} was ${fmt(all, m)}${a > 0 && b !== null && Math.abs(b / a - 1) > .02 ? `, moving from ${fmt(a, m)} to ${fmt(b, m)} in ${w.label}` : ''}.`);
        let bad = null; for (const d of real) for (const [k, r] of E.group(rows, d.i)) { const v = A(r, m), off = v === null || !all ? 0 : (v / all - 1) * -m.good; if (r.length >= rows.length * .05 && off > .3 && (!bad || off > bad.off)) bad = { k, d, v, off }; }
        if (bad) watch(3, `${bad.k} has a ${m.good < 0 ? 'high' : 'low'} ${low(m.name)}`, `${fmt(bad.v, m)} against ${fmt(all, m)} overall.`, `Compare ${bad.k} with the best ${low(bad.d.name)} before spending more there.`);
      }
      const gap = real.map(d => { const g = [...E.group(rows, d.i)].filter(x => x[1].length >= 5 && x[0] !== '(blank)').map(([k, r]) => [k, A(r, main)]).filter(x => x[1] !== null).sort((a, b) => b[1] - a[1]); return g.length > 1 && g[0][1] ? { d, g, s: (g[0][1] - g[g.length - 1][1]) / Math.abs(g[0][1]) } : null; }).filter(Boolean).sort((a, b) => b.s - a.s)[0];
      if (gap && gap.s > .05) out.summary.push(main.agg === 'sum' && total > 0 ? `By ${low(gap.d.name)}, ${gap.g[0][0]} is the largest at ${pc(gap.g[0][1] / total)} of the total.` : `By ${low(gap.d.name)}, ${gap.g[0][0]} is highest at ${M(gap.g[0][1])} and ${gap.g[gap.g.length - 1][0]} is lowest at ${M(gap.g[gap.g.length - 1][1])}.`);
      if (gap && main.agg === 'avg' && main.good > 0 && gap.s > .08) { const l = gap.g[gap.g.length - 1]; watch(2, `${l[0]} is furthest behind`, `${M(l[1])} against ${M(total)} overall, the lowest by ${low(gap.d.name)}.`, `Compare ${l[0]} with ${gap.g[0][0]} on the other columns.`); }
      const sc = plan.charts.find(c => c.type === 'scatter' && !p.funnel.length); if (sc) { const y = p.cols[sc.m], x = p.cols[sc.x], r = E.corr(rows, x, y); if (Math.abs(r) > .45) out.summary.push(`Rows with higher ${low(x.name)} tend to have ${r > 0 ? 'higher' : 'lower'} ${low(y.name)} (correlation ${r.toFixed(2)}). That shows a link, not a cause.`); }
    }

    // ---------- What drove the change ----------
    if (w) {
      const ms = f ? [f.rev, f.costs, f.profit] : [main, ...p.measures.filter(m => m !== main && m.agg === 'sum' && !m.target && !m.ratio).slice(0, 1)].filter(m => m.agg === 'sum');
      for (const m of ms) {
        const a = A(was, m), b = A(now, m), d = b - a; if (!d) continue; let best = null;
        for (const dim of f && m === f.costs && f.acct ? [f.acct] : real.filter(x => !x.noFilter)) {
          const g0 = E.group(was, dim.i), g1 = E.group(now, dim.i), it = [...new Set([...g0.keys(), ...g1.keys()])].map(k => ({ k, v: A(g1.get(k) || [], m) - A(g0.get(k) || [], m), was: A(g0.get(k) || [], m) })).filter(x => x.v).sort((x, y) => Math.abs(y.v) - Math.abs(x.v));
          if (it.length < 2) continue; const c = Math.abs(it[0].v) / E.sum(it.map(x => Math.abs(x.v))) - 1 / it.length; if (!best || c > best.c) best = { dim, it, c };
        }
        if (!best) continue; const dir = Math.sign(d), pull = best.it.filter(x => Math.sign(x.v) === dir), back = best.it.filter(x => Math.sign(x.v) !== dir), t = pull[0], q = t && t.v / d;
        const name = m.count ? 'Records' : m.name, V = v => fmt(Math.abs(v), m);
        out.drivers.push({ m, title: `${name} ${d > 0 ? 'up' : 'down'} ${V(d)}`, by: `By ${low(best.dim.name)}, ${w.label} against ${w.vs}`, text: t ? `${t.k} ${q > .95 ? `${q > 1.02 ? 'more than explains' : 'explains nearly all of'} the change` : `accounts for ${pc(q)} of the change`}${back[0] && Math.abs(back[0].v) > Math.abs(d) * .1 ? `, partly offset by ${back[0].k}` : ''}.` : '', items: best.it.slice(0, 5) });
        if (m === main || f && m === f.profit) { const sk = best.it.filter(x => x.was > .1 * a && x.v / x.was < -.2 && m.good >= 0)[0]; if (sk) watch(2, `${sk.k} is shrinking`, `Its ${m.count ? 'record count' : low(m.name)} fell ${pc(Math.min(1, Math.abs(sk.v / sk.was)))} against ${w.vs}.`, `Filter the dashboard to ${sk.k} to see when it started.`); }
      }
    }

    // ---------- Checks ----------
    if (f) {
      if (w) { const s = C.series(p, rows, f.profit, 'sum'), bad = w.all.filter(x => s(x) < 0); if (bad.length) watch(3, `${bad.length} loss-making ${p.time.grain}${bad.length > 1 ? 's' : ''}`, `Costs were higher than ${low(f.rev.name)} in ${bad.slice(-3).map(x => when(x, p.time.grain)).join(', ')}.`, 'Check whether one-off costs or low income caused it.'); }
      let slip = null; for (const d of real.filter(d => !d.noFilter)) {
        const g = [...E.group(rows, d.i)].map(([k, r]) => [k, A(r, f.profit), A(r, f.margin)]).sort((a, b) => a[1] - b[1]);
        if (w) for (const [k] of g) {
          const q = (r, m) => A(r.filter(z => z[d.i] === k), m), r0 = q(was, f.rev), r1 = q(now, f.rev), p0 = q(was, f.profit), p1_ = q(now, f.profit), m0 = q(was, f.margin), m1 = q(now, f.margin);
          if (g.length > 1 && r1 > r0 * 1.03 && p1_ < p0 * .99 && p0 > 0) watch(4, `${k} sells more but earns less`, `${f.rev.name} ${moved(r1 / r0 - 1)} yet ${low(f.profit.name)} ${moved(p1_ / p0 - 1)}. Margin went from ${p1(m0)} to ${p1(m1)}.`, `Check prices and direct costs in ${k}.`);
        }
        if (g.length > 1 && g[0][1] < 0) watch(3, `${g[0][0]} loses money`, `It lost ${M(-g[0][1])} over the period.`, `Look at pricing and costs for ${g[0][0]} by ${low(d.name)}.`);
        if (w && g.length > 1) { const x = g.map(([k]) => { const q = r => A(r.filter(z => z[d.i] === k), f.margin); return [k, q(was), q(now)]; }).filter(x => x[1] !== null && x[2] !== null).sort((a, b) => (a[2] - a[1]) - (b[2] - b[1]))[0]; if (x && x[1] - x[2] > .02 && (!slip || x[1] - x[2] > slip[1] - slip[2]) && !out.watch.some(q => q.level === 4 && q.title.startsWith(x[0]))) slip = x; }
      }
      if (slip) watch(3, `Margin in ${slip[0]} is slipping`, `It went from ${p1(slip[1])} to ${p1(slip[2])} against ${w.vs}, the largest fall.`, `Compare the cost lines for ${slip[0]} with ${w.vs}.`);
    }
    if (p.pair) { let worst = null; const { actual: a, target: t } = p.pair; for (const d of real) for (const [k, r] of E.group(rows, d.i)) { const x = A(r, a), y = A(r, t), g = y ? x / y - 1 : 0, bad = a.good ? -g * a.good : 0; if (bad > .05 && (!worst || bad > worst.bad)) worst = { k, d, bad, g, x, y }; } if (worst) watch(3, `${worst.k} is ${pc(Math.abs(worst.g))} ${worst.g > 0 ? 'over' : 'under'} ${low(t.name)}`, `${fmt(worst.x, a)} against ${fmt(worst.y, t)}, the largest miss.`, `See which months or lines in ${worst.k} account for it.`); }
    if (main.agg === 'sum' && total > 0 && !main.count && main.good >= 0) {
      const c = real.filter(d => !d.noFilter && d.unique >= 4).map(d => [d, [...E.group(rows, d.i)].map(([k, r]) => [k, A(r, main)]).sort((a, b) => b[1] - a[1])[0]]).filter(x => x[1]).sort((a, b) => b[1][1] - a[1][1])[0];
      if (c && c[1][1] / total > .4) { const [d, g] = c; watch(1, `${S(nm)} leans on ${g[0]}`, `${g[0]} makes up ${pc(g[1] / total)}. A 10% drop there would cut the total by ${pc(g[1] / total * .1)}.`, `Decide whether relying on one ${low(d.name)} this much is acceptable.`); }
    }
    if (w && ['week', 'month', 'quarter'].includes(p.time.grain)) {
      const s = C.series(p, rows, main, main.agg), v = w.all.slice(-4).map(s), g = main.good < 0 ? -1 : 1; if (v.length === 4 && v.every((x, i) => !i || (x - v[i - 1]) * g < 0)) watch(2, `${S(nm)} has ${g > 0 ? 'fallen' : 'risen'} three ${p.time.grain}s running`, `From ${M(v[0])} to ${M(v[3])}.`, w.all.length < 24 ? 'Check whether this is seasonal. There is not enough history here to tell.' : 'Compare with the same months last year to rule out season.');
      if (f && f.acct) { // A one-off in a single cost line disappears in the total, so look line by line.
        let top = null; const ds = real.filter(d => !d.noFilter), parts = [[null, rows], ...ds.flatMap(d => [...E.group(rows, d.i)].map(([k, r]) => [k, r]))];
        for (const [who, part] of parts) for (const [k, r] of E.group(part, f.acct.i)) { if (A(r, f.costs) < .01 * total) continue; const b = C.build({ type: 'line', m: f.costs.i, agg: 'sum', time: true }, r, p, th); for (const o of b.odd || []) if (o[1] > .4) { const v = b.ss[0].v[o[0]], x = v - v / (1 + o[1]); if (!top || x > top.x * (who && !top.who && k === top.k ? .8 : 1.02)) top = { who, k, x, v, r: o[1], at: b.xs[o[0]] }; } }
        if (top) watch(2, `${top.k} spiked in ${when(top.at, p.time.grain)}${top.who ? ` in ${top.who}` : ''}`, `${M(top.v)}, about ${M(top.x)} more than the ${p.time.grain}s around it.`, 'Confirm it was planned, and that it is not a duplicate entry.');
      }
      const sk = f ? [f.costs, f.rev] : [main]; for (const m of sk) { const b = C.build({ type: 'line', m: m.i, agg: m.agg, time: true }, rows, p, th), o = (b.odd || [])[0]; if (o) { const at = b.xs[o[0]]; watch(1, `${m.count ? 'Records' : m.name} ${o[1] > 0 ? 'jumped' : 'dropped'} in ${when(at, p.time.grain)}`, `${fmt(b.ss[0].v[o[0]], m)}, ${pc(Math.abs(o[1]))} ${o[1] > 0 ? 'above' : 'below'} the ${p.time.grain}s around it.`, 'Confirm it is real and not a duplicate or missing entry.'); break; } }
    }
    if (plan.type === 'monitor') {
      const m = p.measures.find(x => x.good < 0 && x.agg === 'avg'); if (m) for (const d of real) { const g = [...E.group(rows, d.i)].map(([k, r]) => [k, A(r.filter(q => q[m.i] !== null), m), r.filter(q => q[m.i] !== null).length]).filter(x => x[1] !== null && x[2] >= 20).sort((a, b) => b[1] - a[1]); if (d.order || d.status || g.length < 2) continue; const av = A(rows, m); if (g[0][1] > av * 1.25) watch(3, `${g[0][0]} is slow`, `${m.name} average ${fmt(g[0][1], m)}, against ${fmt(av, m)} overall.`, `Check staffing and the kind of work ${g[0][0]} receives.`); }
      const st = p.dims.find(d => /status/.test(d.n)); if (st) { const op = rows.filter(r => !/resolved|closed|done|complete|delivered|cancel/i.test(r[st.i])), old = p.time ? op.filter(r => p.time.max - r[p.time.i] > 14 * 864e5) : []; if (op.length) watch(old.length ? 3 : 1, `${op.length.toLocaleString('en-US')} still open`, `${pc(op.length / rows.length)} of all records.${old.length ? ` ${old.length} of them are more than two weeks old.` : ''}`, old.length ? 'Clear the oldest first.' : 'Watch whether this grows.'); }
    }
    const seen = new Set(); let dup = 0; if (p.cols.length > 3) for (const r of rows) { const k = r.join('\u0001'); if (seen.has(k)) dup++; else seen.add(k); }
    if (dup && dup / rows.length < .3 && p.cols.some(c => c.kind === 'id')) watch(2, `${dup} repeated row${dup > 1 ? 's' : ''}`, 'These rows match another row in every column.', 'Remove them if they were exported twice, since they are counted here.');
    out.watch.sort((a, b) => b.level - a.level); out.watch = out.watch.slice(0, 6);

    // ---------- Outlook ----------
    if (w && main.agg === 'sum' && w.all.length >= 6 && ['week', 'month', 'quarter'].includes(p.time.grain)) {
      const g = p.time.grain, s = C.series(p, rows, main, 'sum'), all = w.all, yr = { month: 12, quarter: 4, week: 52 }[g], k = 3, a = E.sum(w.prev.map(s)), b = E.sum(w.cur.map(s));
      if (all.length >= 2 * yr && a > 0) { const base = E.sum(all.slice(-yr, -yr + k).map(s)), v = base * b / a; out.outlook = `If the same ${g}s last year are any guide, and growth stays at ${pc(b / a - 1)}, the next ${k} ${g}s would bring about ${M(v)}.`; }
      else out.outlook = `At the pace of the last ${k} ${g}s, the next ${k} would bring about ${M(E.sum(all.slice(-k).map(s)))}. There is under two years of history, so this ignores season.`;
    }
    if (p.time) { const q = C.partial(p); if (q.last !== null) out.method.push(`${when(q.last, p.time.grain)} is incomplete, so it is left out of comparisons.`); }
    if (p.fin && f) out.method.push('Margins are worked out from totals.' + (f.full ? '' : ' Only direct costs are in the data, so this is gross profit, before overheads.'));
    out.method.push(...p.notes); return out;
  }

  function statement(p, f, rows, w, now, was) {
    const cur = w ? now : rows, a = new Map((w ? f.lines(was) : []).map(x => [x.name, x.v])), l = f.lines(cur).filter(x => x.v || a.get(x.name)), by = k => l.filter(x => k.includes(x.k)).sort((x, y) => y.v - x.v), T = x => E.sum(x.map(q => q.v)), T0 = x => E.sum(x.map(q => a.get(q.name) || 0));
    const R = by(['rev']), G = by(['cogs']), O = by(['opex']), X = by(['finance', 'tax']), r = T(R), r0 = T0(R), out = [];
    const row = (name, v, v0, good, strong) => out.push({ name, v: fmt(v, f.rev, 1), of: r ? pc(v / r) : '', v0: w ? fmt(v0, f.rev, 1) : null, ch: w ? (v0 > 0 ? (Math.abs(v / v0 - 1) < .0005 ? '0%' : (v > v0 ? '+' : '') + pc(v / v0 - 1)) : 'n/a') : null, tone: !w || !(v0 > 0) || Math.abs(v / v0 - 1) < .005 ? '' : (v - v0) * good > 0 ? 'up' : 'down', strong });
    const lines = (x, good) => x.forEach(q => row(q.name, q.v, a.get(q.name) || 0, good));
    lines(R, 1); if (R.length > 1) row('Total revenue', r, r0, 1, 1);
    let v = r, v0 = r0; const less = x => { v -= T(x); v0 -= T0(x); };
    if (G.length) { lines(G, -1); less(G); if (O.length || X.length) row('Gross profit', v, v0, 1, 1); }
    if (O.length) { lines(O, -1); less(O); if (X.length) row('Operating profit', v, v0, 1, 1); }
    if (X.length) { lines(X, -1); less(X); }
    row(f.profit.name, v, v0, 1, 2);
    return { rows: out, head: w ? ['', S(w.label.replace(/^the /, '')), 'Of ' + low(f.rev.name), S(w.vs.replace(/^the /, '')), 'Change'] : ['', 'Amount', 'Of ' + low(f.rev.name)] };
  }
  return { write };
})();
