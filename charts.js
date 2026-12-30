/* charts.js: works out what a chart says (build) and draws it (draw).
   Text from the data is always escaped before it reaches the page. */
const Charts = (() => {
  const E = Engine, esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], OTHER = 'Other';
  // ---------- Formatting ----------
  function fmt(v, m = {}, full) {
    if (v === null || v === undefined || !isFinite(v)) return 'no data';
    if (m.pct) { const x = v * (m.pct === 100 ? 100 : 1); return +x.toFixed(Math.abs(x) < 10 ? 1 : full ? 1 : 0) + '%'; }
    const a = Math.abs(v), sg = v < 0 ? '-' : '', c = m.cur || '';
    if (!full && a >= 1e4) for (const [n, s] of [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']]) if (a >= n * .9995) return sg + c + +(a / n).toFixed(a / n < 10 ? 2 : a / n < 100 ? 1 : 0) + s;
    const d = a >= 1000 || Number.isInteger(+a.toFixed(6)) ? 0 : a >= 100 ? 0 : a >= 1 ? (c ? 2 : 1) : 2;
    return sg + c + a.toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: c && d ? d : 0 });
  }
  function when(t, g, short) {
    const d = new Date(t), y = d.getUTCFullYear(), m = M[d.getUTCMonth()], day = d.getUTCDate();
    if (g === 'hour') return `${day} ${m}, ${String(d.getUTCHours()).padStart(2, '0')}:00`;
    if (g === 'year') return '' + y; if (g === 'quarter') return `Q${d.getUTCMonth() / 3 + 1} ${y}`;
    if (g === 'month') return `${m} ${y}`;
    return short ? `${day} ${m}` : g === 'week' ? `week of ${day} ${m} ${y}` : `${day} ${m} ${y}`;
  }
  const how = (m, a) => m.ratio ? m.name : m.quote ? `Average for “${m.name}”` : m.count ? 'Number of records' : { sum: 'Total ', avg: 'Average ', median: 'Median ' }[a] + low(m.name);
  const low = s => /^[A-Z][a-z]+( [a-z0-9(]|$)/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
  const pc = x => (Math.abs(x) >= .1 || x === 0 ? Math.round(x * 100) : +(x * 100).toFixed(1)) + '%';
  const nice = (lo, hi, n = 3) => {
    if (lo === hi) { hi = lo + (Math.abs(lo) || 1); }
    const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), st = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw - 1e-12), out = [];
    for (let v = Math.floor(lo / st + 1e-9) * st; out.push(+v.toPrecision(12)), v < hi - st * 1e-6; v += st);
    return out;
  };
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => '#' + rgb(a).map((x, i) => Math.round(x * t + rgb(b)[i] * (1 - t)).toString(16).padStart(2, '0')).join('');
  const inkOn = h => { const [r, g, b] = rgb(h).map(x => (x /= 255) <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b > .18 ? '#0b0b0b' : '#ffffff'; };

  // A value keeps its colour everywhere: colour comes from its place in the whole dataset, never from the current filter.
  function palette(col, th, max = 6) {
    const all = col.values, seat = all.length > max ? all.slice(0, max - 1) : all, map = new Map(seat.map((v, i) => [v, th.s[i]]));
    return { names: all.length > max ? [...seat, OTHER] : seat, of: v => map.get(v) || th.mute, key: v => map.has(v) ? v : OTHER };
  }
  function partial(p) { // Is the last (or first) period only partly covered by the data?
    const t = p.time, g = t.grain, tol = b => Math.max(2.1 * t.gap * 864e5, .15 * (E.step(b, g) - b));
    if (g === 'day' || g === 'hour') { const z = E.floorTo(t.max, g); return { first: null, last: t.clock && t.max - z < .5 * (E.step(z, g) - z) ? z : null }; }
    const a = E.floorTo(t.min, g), z = E.floorTo(t.max, g);
    return { first: t.min - a > tol(a) ? a : null, last: E.step(z, g) - t.max > tol(z) + (t.gap >= 27 ? 864e5 * 40 : 0) && t.gap < 27 ? z : null };
  }
  function series(p, rows, m, agg) {
    const t = p.time, g = E.group(rows.filter(r => r[t.i] !== null).map(r => r), t.i), by = new Map();
    for (const [k, r] of g) { const b = E.floorTo(k, t.grain); if (by.has(b)) by.get(b).push(...r); else by.set(b, r); }
    return b => by.has(b) ? E.agg(by.get(b), m, agg) : agg === 'sum' ? 0 : null;
  }
  function span(p, rows) { let a = Infinity, b = -Infinity; for (const r of rows) { const v = r[p.time.i]; if (v !== null) { if (v < a) a = v; if (v > b) b = v; } } return a > b ? [] : E.buckets(a, b, p.time.grain); }

  // ---------- Build: numbers, a finding for the title, and a table ----------
  function build(spec, rows, p, th) {
    const m = spec.m !== undefined ? E.col(p, spec.m) : null, dim = spec.dim !== undefined ? p.cols[spec.dim] : null, split = spec.split !== undefined ? p.cols[spec.split] : null;
    const agg = spec.agg || (m && m.agg), out = { type: spec.type, m, dim, split, agg, notes: [] }, F = v => fmt(v, m || {}), X = v => fmt(v, m || {}, 1);
    if (!rows.length) return { empty: true, title: 'No rows match these filters', sub: '' };
    const T = spec.type, nm = m && (m.count ? 'Records' : m.name);

    if (T === 'waterfall') {
      const f = p.fin; if (!f) return { empty: true, title: 'This chart needs income and costs', sub: '' };
      const l = f.lines(rows), R = E.sum(l.filter(x => x.k === 'rev').map(x => x.v)), cost = l.filter(x => x.k !== 'rev' && Math.abs(x.v) > 0).sort((a, b) => b.v - a.v), big = cost.slice(0, cost.length > 5 ? 4 : 5), rest = E.sum(cost.slice(big.length).map(x => x.v)), P = R - E.sum(cost.map(x => x.v));
      let at = R; const items = [{ k: f.rev.name, a: 0, b: R, v: R, end: 1 }]; for (const c of [...big, ...(cost.length > big.length ? [{ name: 'Other costs', v: rest }] : [])]) { items.push({ k: c.name, a: at, b: at - c.v, v: -c.v }); at -= c.v; } items.push({ k: f.profit.name, a: 0, b: P, v: P, end: 1 });
      return Object.assign(out, { m: f.rev, items, title: cost.length ? `${cost[0].name} takes ${pc(cost[0].v / R)} of ${low(f.rev.name)}, ${P >= 0 ? pc(P / R) + ' is left' : 'and there is a loss'}` : `${pc(P / R)} of ${low(f.rev.name)} is left`, sub: `From ${low(f.rev.name)} to ${low(f.profit.name)}`, table: { head: ['Line', 'Amount', 'Of revenue'], rows: [...l.filter(x => x.k === 'rev'), ...cost].map(x => [x.name, fmt(x.v, f.rev, 1), pc(x.v / R)]).concat([[f.profit.name, fmt(P, f.rev, 1), pc(P / R)]]) } });
    }
    if (T === 'line' || T === 'stack') {
      if (!p.time) return { empty: true, title: 'This chart needs a date column', sub: '' };
      const g = p.time.grain, xs = span(p, rows), part = partial(p); let ss;
      if (spec.ms) {
        ss = spec.ms.map((i, k) => { const c = E.col(p, i); return { name: c.name, color: [th.main, th.mute, th.s[0]][k], v: xs.map(series(p, rows, c, c.agg)) }; }); out.legend = ss.map(s => [s.name, s.color]);
      } else if (split) {
        const pal = palette(split, th), by = new Map(pal.names.map(n => [n, []]));
        for (const r of rows) by.get(pal.key(r[split.i])).push(r);
        ss = pal.names.filter(n => by.get(n).length).map(n => { const f = series(p, by.get(n), m, agg); return { name: n, color: pal.of(n), v: xs.map(f) }; });
        if (T === 'stack' && ss.every(s => s.v.every(v => v === null || v >= 0))) { // tints, largest first, as in the split bar
          const t = s => s.name === OTHER ? -1 : E.sum(s.v.map(v => v || 0)); ss.sort((a, b) => t(b) - t(a)).forEach((s, i) => s.color = th.ramp[i]);
        }
        out.legend = ss.map(s => [s.name, s.color]);
      } else {
        const f = series(p, rows, m, agg); ss = [{ name: nm, color: th.s[0], v: xs.map(f) }];
        if (spec.target !== undefined) { const t = E.col(p, spec.target), h = series(p, rows, t, agg); ss.push({ name: t.name, color: th.muted, v: xs.map(h), ref: true }); out.legend = ss.map(s => [s.name, s.color, s.ref]); }
      }
      if (T === 'stack' && ss.some(s => s.v.some(v => v < 0))) { out.type = 'line'; out.notes.push('Shown as lines because some values are negative.'); }
      Object.assign(out, { xs, ss, grain: g, sub: `${spec.ms ? ss.map((s, i) => i ? low(s.name) : s.name).join(', ').replace(/, ([^,]*)$/, ' and $1') : how(m, agg)} by ${g}${split ? ' and ' + low(split.name) : ''}` });
      const ok = xs.map((x, i) => i).filter(i => xs[i] !== part.last && xs[i] !== part.first);
      if (part.last !== null && xs.includes(part.last)) out.notes.push(`${when(part.last, g)} is not complete yet.`);
      if (spec.ms) {
        const L = ss[ss.length - 1], bad = ok.filter(i => L.v[i] < 0).length, top = ok.reduce((a, i) => a === null || L.v[i] > L.v[a] ? i : a, null);
        out.title = bad ? `${L.name} was negative in ${bad} of ${ok.length} ${g}s` : top === null ? 'Over time' : `${L.name} was positive every ${g}, best in ${when(xs[top], g)}`;
      } else if (!split && ss.length === 1) {
        const v = ss[0].v, k = ok.filter(i => v[i] !== null), top = k.reduce((a, i) => a === null || v[i] > v[a] ? i : a, null), h = k.length >> 1;
        const a = E.mean(k.slice(0, h).map(i => v[i])), b = E.mean(k.slice(-h).map(i => v[i])), ch = a > 0 && !m.pct ? b / a - 1 : null;
        out.title = k.length >= 8 && ch !== null && Math.abs(ch) >= .05 ? `${nm} ran ${pc(Math.abs(ch))} ${ch > 0 ? 'higher' : 'lower'} in the later half` : top !== null ? `${nm} peaked at ${F(v[top])} ${g === 'day' ? 'on' : 'in'} ${when(xs[top], g)}` : `${nm} over time`;
        // Unusual points: far from their neighbours compared with the usual wobble.
        if (k.length >= 10) {
          const res = k.map((i, j) => { const nb = k.slice(Math.max(0, j - 3), j + 4).filter(q => q !== i).map(q => v[q]).sort((x, y) => x - y); const md = nb[nb.length >> 1]; return [i, v[i] - md, md]; });
          const mad = res.map(x => Math.abs(x[1])).sort((x, y) => x - y)[res.length >> 1] * 1.48;
          out.odd = mad > 0 ? res.filter(x => Math.abs(x[1]) > 3.5 * mad && Math.abs(x[1]) > .15 * Math.abs(x[2])).sort((x, y) => Math.abs(y[1]) - Math.abs(x[1])).filter((x, i, a) => !i || Math.abs(x[0] - a[0][0]) > k.length * .2).slice(0, 2).map(x => [x[0], x[1] / Math.abs(x[2] || 1)]) : [];
        }
      } else if (spec.target !== undefined && !split) {
        const c = ok.filter(i => ss[0].v[i] > ss[1].v[i]).length; out.title = `${nm} was above ${low(ss[1].name)} in ${c} of ${ok.length} ${g}s`;
      } else {
        const tot = ss.map(s => [s.name, agg === 'sum' ? E.sum(s.v.map(x => x || 0)) : E.mean(s.v.filter(x => x !== null))]).filter(x => x[0] !== OTHER).sort((a, b) => b[1] - a[1]), all = E.sum(ss.flatMap(s => s.v.map(x => x || 0)));
        const lead = ss.length > 1 && ok.length ? ok.filter(i => ss.every(s => (s.v[i] ?? -Infinity) <= (ss.find(q => q.name === tot[0][0]).v[i] ?? -Infinity))).length : 0;
        out.title = !tot.length ? sentence(out.sub) : lead ? `${tot[0][0]} led in ${lead} of ${ok.length} ${g}s` : `${tot[0][0]} is highest overall${agg === 'sum' && all ? ', ' + pc(tot[0][1] / all) + ' of the total' : ''}`;
      }
      out.table = { head: [g[0].toUpperCase() + g.slice(1), ...ss.map(s => s.name)], rows: xs.map((x, i) => [when(x, g), ...ss.map(s => X(s.v[i]))]) };
      return out;
    }

    if (T === 'bar' || T === 'column' || T === 'split') {
      const g = E.group(m.count || m.ratio ? rows : rows.filter(r => r[m.i] !== null), dim.i); let items = [...g].map(([k, r]) => ({ k, v: E.agg(r, m, agg), n: r.length })).filter(d => d.v !== null);
      if (!items.length) return { empty: true, title: `No ${low(nm)} values here`, sub: '' };
      const total = E.sum(items.map(d => d.v)), best = [...items].sort((a, b) => b.v - a.v), add = agg === 'sum' && items.every(d => d.v >= 0) && total > 0;
      const ord = dim.order; items = ord && T !== 'bar' || ord && ord.length <= 10 ? items.sort((a, b) => ord.indexOf(a.k) - ord.indexOf(b.k)) : best;
      out.table = { head: [dim.name, how(m, agg), 'Records', ...(add ? ['Share'] : [])], rows: items.map(d => [d.k, X(d.v), d.n.toLocaleString('en-US'), ...(add ? [pc(d.v / total)] : [])]) };
      if (T === 'split' && !add) out.type = 'bar';
      if (out.type === 'split') { const pal = palette(dim, th), f = new Map(); for (const d of items) { const k = pal.key(d.k), e = f.get(k) || { k, v: 0, n: 0 }; e.v += d.v; e.n += d.n; f.set(k, e); } items = pal.names.map(n => f.get(n)).filter(d => d && d.v > 0).map(d => ({ ...d })); if (!dim.order) items.sort((a, b) => (a.k === OTHER) - (b.k === OTHER) || b.v - a.v); items.forEach((d, i) => d.color = th.ramp[i]); }
      if (out.type === 'bar' && items.length > 10) { out.notes.push(`Top 10 of ${items.length}. The table has the rest.`); items = items.slice(0, 10); }
      const [a, b] = best;
      out.title = !b ? `${a.k}: ${F(a.v)}` : add && !dim.derived ? `${a.k} is ${pc(a.v / total)} of ${m.count ? 'records' : low(m.name)}` : m.quote ? `${a.k} scores this highest, ${F(a.v)}` : m.good < 0 || agg !== 'sum' ? `${a.k} has the highest ${low(nm)}, ${F(a.v)}` : `${a.k} is highest at ${F(a.v)}`;
      if (add && m.count) out.title = `${a.k} makes up ${pc(a.v / total)} of records`;
      const few = best.filter(d => d.n < 5).length; if (agg === 'avg' && few) out.notes.push(`${few} group${few > 1 ? 's have' : ' has'} fewer than 5 rows, so treat ${few > 1 ? 'them' : 'it'} with care.`);
      return Object.assign(out, { items, total, add, sub: `${how(m, agg)} by ${low(dim.name)}` });
    }

    if (T === 'heat') {
      const ord = c => c.order || c.values, xs0 = ord(dim).slice(0, 24), ys0 = ord(split).slice(0, 24), g = new Map();
      for (const r of rows) { const k = r[dim.i] + '\u0001' + r[split.i]; if (g.has(k)) g.get(k).push(r); else g.set(k, [r]); }
      const at = (x, y) => { const r = g.get(x + '\u0001' + y); return r ? E.agg(r, m, agg) : null; };
      const xs = xs0.filter(x => ys0.some(y => g.has(x + '\u0001' + y)) || dim.derived), ys = ys0.filter(y => xs0.some(x => g.has(x + '\u0001' + y)));
      const cells = ys.flatMap((y, j) => xs.map((x, i) => ({ i, j, x, y, v: at(x, y) }))), known = cells.filter(c => c.v !== null), top = known.reduce((a, c) => !a || c.v > a.v ? c : a, null);
      if (!top) return { empty: true, title: 'Nothing to show here', sub: '' };
      return Object.assign(out, { xs, ys, cells, lo: Math.min(...known.map(c => c.v)), hi: top.v, title: `${m.quote ? '“' + nm + '”' : nm} ${m.count ? 'peak' : 'peaks'} at ${top.y}, ${top.x}`, sub: `${how(m, agg)} by ${low(dim.name)} and ${low(split.name)}`,
        table: { head: [split.name, ...xs], rows: ys.map(y => [y, ...xs.map(x => { const v = at(x, y); return v === null ? '' : X(v); })]) } });
    }

    if (T === 'scatter') {
      const x = E.col(p, spec.x), full = rows.filter(r => r[x.i] !== null && r[m.i] !== null), r = E.corr(full, x, m), st = Math.ceil(full.length / 1200), a = Math.abs(r);
      if (full.length < 2) return { empty: true, title: 'Not enough points to compare', sub: '' };
      const pal = split ? palette(split, th, 3) : null, pts = full.filter((_, i) => i % st === 0).map(q => ({ x: q[x.i], y: q[m.i], s: split ? pal.key(q[split.i]) : null, c: split ? pal.of(q[split.i]) : th.s[0] }));
      if (split) out.legend = pal.names.map(n => [n, pal.of(n)]);
      if (st > 1) out.notes.push(`Showing ${pts.length.toLocaleString('en-US')} of ${full.length.toLocaleString('en-US')} rows. The link is measured on all of them.`);
      const mx = E.mean(full.map(q => q[x.i])), my = E.mean(full.map(q => q[m.i])); let sxy = 0, sxx = 0; for (const q of full) { sxy += (q[x.i] - mx) * (q[m.i] - my); sxx += (q[x.i] - mx) ** 2; }
      out.fit = a >= .3 && sxx ? [sxy / sxx, my - sxy / sxx * mx] : null;
      return Object.assign(out, { x, pts, title: a < .2 ? `${m.name} does not follow ${low(x.name)}` : `${r > 0 ? 'Higher' : 'Lower'} ${low(m.name)} goes with higher ${low(x.name)}`, sub: `Each dot is one row. Correlation ${r.toFixed(2)}, ${a > .7 ? 'strong' : a > .45 ? 'clear' : a >= .2 ? 'weak' : 'none to speak of'}`,
        table: { head: [x.name, m.name, ...(split ? [split.name] : [])], rows: full.slice(0, 200).map(q => [fmt(q[x.i], x, 1), X(q[m.i]), ...(split ? [q[split.i]] : [])]), more: full.length > 200 ? `First 200 of ${full.length}` : '' } });
    }

    if (T === 'hist') {
      const v = rows.map(r => r[m.i]).filter(x => x !== null).sort((a, b) => a - b); if (!v.length) return { empty: true, title: 'No values here', sub: '' };
      const q = f => v[Math.min(v.length - 1, Math.floor(f * v.length))], lo = v[0], hi = v[v.length - 1], capHi = hi > q(.98) + 3 * (q(.75) - q(.25)) && q(.75) > q(.25) ? q(.98) : hi;
      const tk = nice(lo, capHi, Math.min(16, Math.max(5, Math.ceil(Math.sqrt(v.length) / 1.5)))), w = tk[1] - tk[0];
      const items = tk.slice(0, -1).map((a, i) => ({ k: `${fmt(a, m)} to ${fmt(tk[i + 1], m)}`, short: fmt(a, m), v: 0, a }));
      for (const x of v) items[Math.min(items.length - 1, Math.max(0, Math.floor((x - tk[0]) / w + 1e-9)))].v++;
      if (capHi < hi) { const l = items[items.length - 1]; l.k = `${fmt(l.a, m)} or more`; out.notes.push(`The last bar includes everything up to ${fmt(hi, m)}.`); }
      return Object.assign(out, { items, title: `Half of rows fall between ${F(q(.25))} and ${F(q(.75))}`, sub: `How ${low(m.name)} is spread, number of rows`, table: { head: [m.name, 'Rows', 'Share'], rows: items.map(d => [d.k, d.v, pc(d.v / v.length)]) } });
    }

    if (T === 'variance') {
      const t = E.col(p, spec.target), items = [...E.group(rows, dim.i)].map(([k, r]) => { const a = E.agg(r, m, agg), b = E.agg(r, t, agg); return { k, a, b, v: b ? a / b - 1 : null }; }).filter(d => d.v !== null).sort((a, b) => b.v - a.v).slice(0, 14);
      if (!items.length) return { empty: true, title: 'Nothing to compare here', sub: '' };
      const over = items.filter(d => d.v > 0).length;
      return Object.assign(out, { t, items, good: m.good, title: `${over} of ${items.length} are over ${low(t.name)}, ${items[0].v > 0 ? items[0].k + ' the most' : 'all others are under'}`.replace(/, all others are under$/, over ? '' : ''), sub: `${m.name} compared with ${low(t.name)}, by ${low(dim.name)}`,
        table: { head: [dim.name, m.name, t.name, 'Gap'], rows: items.map(d => [d.k, X(d.a), fmt(d.b, t, 1), (d.v > 0 ? '+' : '') + pc(d.v)]) } });
    }

    if (T === 'funnel') {
      const items = spec.steps.map(i => { const c = p.cols[i]; return { k: c.name, v: E.agg(rows, c, 'sum') }; }), f = items[0], l = items[items.length - 1];
      let w = 1; items.forEach((d, i) => { d.rate = i && items[i - 1].v ? d.v / items[i - 1].v : null; if (i && d.rate !== null && (items[w].rate === null || d.rate < items[w].rate)) w = i; });
      return Object.assign(out, { items, title: `The biggest drop is from ${low(items[w - 1].k)} to ${low(items[w].k)}`, sub: `Totals at each step. ${f.v ? pc(l.v / f.v) : '0%'} make it from first to last`, table: { head: ['Step', 'Total', 'From the step before'], rows: items.map(d => [d.k, fmt(d.v, {}, 1), d.rate === null ? '' : pc(d.rate)]) } });
    }

    if (T === 'likert') {
      const cs = spec.steps.map(i => p.cols[i]), hi = cs[0].hi, mid = (hi + 1) / 2, items = cs.map(c => { const n = Array(hi).fill(0); let t = 0; for (const r of rows) { const v = r[c.i]; if (v !== null && v >= 1) { n[v - 1]++; t++; } } return { k: c.name, s: n.map(x => t ? x / t : 0), fav: t ? E.sum(n.slice(Math.floor(mid))) / t : 0 }; }).sort((a, b) => b.fav - a.fav);
      const l = items[items.length - 1], cl = Array.from({ length: hi }, (_, i) => { const d = (i + 1 - mid) / (mid - 1); return Math.abs(d) < .01 ? ('#cbd5e1') : mix(d < 0 ? th.bad : th.s[0], th.surface, Math.abs(d) > .6 ? 1 : .5); });
      out.legend = cl.map((c, i) => [i === 0 ? '1, lowest' : i === hi - 1 ? hi + ', highest' : '' + (i + 1), c]);
      return Object.assign(out, { items, cl, mid, title: `“${l.k}” gets the least agreement, ${pc(l.fav)}`, sub: `Share of answers on a 1 to ${hi} scale. The figure is the share above the middle`, table: { head: ['Question', ...cl.map((_, i) => '' + (i + 1)), 'Above middle'], rows: items.map(d => [d.k, ...d.s.map(pc), pc(d.fav)]) } });
    }
    return { empty: true, title: 'Unknown chart', sub: '' };
  }
  const sentence = s => s[0].toUpperCase() + s.slice(1);

  // Which stretch of time to compare with which. Like with like: a full year against the year before when there is enough data.
  function windows(p, rows) {
    if (!p.time) return null; const g = p.time.grain, part = partial(p), xs = span(p, rows).filter(x => x !== part.last && x !== part.first), n = xs.length, year = { month: 12, quarter: 4, week: 52 }[g]; if (n < 2) return null;
    const mk = (cur, prev, label, vs) => ({ cur, prev, label, vs, all: xs }), s = k => `${k} ${g}${k > 1 ? 's' : ''}`;
    if (g === 'year') return mk(xs.slice(-1), xs.slice(-2, -1), when(xs[n - 1], g), when(xs[n - 2], g));
    if (year && n >= 2 * year) return mk(xs.slice(-year), xs.slice(-2 * year, -year), `the last ${s(year)}`, 'the year before');
    if (year && n >= year + Math.ceil(year / 4)) { const k = n - year; return mk(xs.slice(-k), xs.slice(0, k), `the last ${s(k)}`, 'the same time a year earlier'); }
    let h = n >> 1; if (g === 'day' && h >= 7) h -= h % 7; return mk(xs.slice(-h), xs.slice(-2 * h, -h), `the last ${s(h)}`, `the ${h > 1 ? s(h) : g} before`);
  }
  function cut(p, rows, bs) { const set = new Set(bs), t = p.time; return rows.filter(r => r[t.i] !== null && set.has(E.floorTo(r[t.i], t.grain))); }

  // ---------- Draw ----------
  const tip = html => ` data-tip="${esc(html)}"`, line = (b, s) => `<b>${esc(b)}</b><br>${s}`;
  function draw(el, d, th, sel) {
    const W = Math.max(220, el.clientWidth), H = 290, S = th.surface;
    if (d.empty) { el.innerHTML = '<p class="none">Clear a filter or edit this chart to see something here.</p>'; return; }
    const act = (c, v) => c && !c.noFilter && v !== OTHER ? ` data-col="${c.i}" data-val="${esc(v)}"` : '', dimmed = (c, v) => c && sel.has(c.i) && sel.get(c.i) !== v ? ' dim' : '';
    const F = v => fmt(v, d.m || {}), X = v => fmt(v, d.m || {}, 1);
    if (d.type === 'bar') {
      const lo = Math.min(0, ...d.items.map(x => x.v)), hi = Math.max(0, ...d.items.map(x => x.v)), R = hi - lo || 1, top = Math.max(...d.items.map(x => x.v)); // accent on the leader only
      el.innerHTML = `<div class="bars">${d.items.map(x => `<button class="bar${dimmed(d.dim, x.k)}"${act(d.dim, x.k)}${tip(line(x.k, `${esc(X(x.v))}${d.add ? `, ${pc(x.v / d.total)} of total` : ''}<br>${x.n.toLocaleString('en-US')} records`))}><span class="nm">${esc(x.k)}</span><span class="tr"><i class="${x.v < 0 ? 'neg' : ''}" style="left:${(Math.min(0, x.v) - lo) / R * 100}%;width:${Math.abs(x.v) / R * 100}%;background:${x.v === top ? th.s[0] : th.main}"></i></span><span class="vl">${esc(F(x.v))}</span></button>`).join('')}</div>`; return;
    }
    if (d.type === 'split') {
      el.innerHTML = `<div class="whole"><div class="seg">${d.items.map(x => { const s = x.v / d.total; return `<button class="${dimmed(d.dim, x.k)}"${act(d.dim, x.k)} aria-label="${esc(x.k)} ${pc(s)}" style="flex:${Math.max(s, .004)} 1 0;background:${x.color};color:${inkOn(x.color)}"${tip(line(x.k, `${esc(X(x.v))}, ${pc(s)}`))}>${s * W > 46 ? pc(s) : ''}</button>`; }).join('')}</div><ul>${d.items.map(x => `<li class="${dimmed(d.dim, x.k)}"><i style="background:${x.color}"></i><span>${esc(x.k)}</span><b>${esc(F(x.v))}</b></li>`).join('')}</ul></div>`; return;
    }
    if (d.type === 'funnel') {
      const mx = d.items[0].v || 1;
      el.innerHTML = `<div class="fun">${d.items.map(x => `<div${tip(line(x.k, esc(fmt(x.v, {}, 1))))}><span class="nm">${esc(x.k)}</span><b>${esc(fmt(x.v))}</b><small>${x.rate === null ? '' : pc(x.rate) + ' of the step before'}</small><span class="tr"><i style="width:max(3px,${x.v / mx * 100}%);background:${x === d.items[d.items.length - 1] ? th.s[0] : th.main}"></i></span></div>`).join('')}</div>`; return;
    }
    if (d.type === 'variance') {
      const a = Math.max(...d.items.map(x => Math.abs(x.v))) || 1, st = x => !d.good ? '' : x.v * d.good >= 0 ? 'better' : 'worse', c = x => !d.good ? (x.v >= 0 ? th.s[0] : th.mute) : st(x) === 'better' ? th.good : th.bad;
      el.innerHTML = `<div class="bars var">${d.items.map(x => `<button class="bar${dimmed(d.dim, x.k)}"${act(d.dim, x.k)}${tip(line(x.k, `${esc(d.m.name)} ${esc(X(x.a))}<br>${esc(d.t.name)} ${esc(fmt(x.b, d.t, 1))}`))}><span class="nm">${esc(x.k)}</span><span class="tr mid"><i class="${x.v < 0 ? 'neg' : ''}" style="left:${x.v < 0 ? 50 - Math.abs(x.v) / a * 50 : 50}%;width:${Math.abs(x.v) / a * 50}%;background:${c(x)}"></i></span><span class="vl">${x.v > 0 ? '+' : ''}${pc(x.v)}${st(x) ? `<small>${x.v ? st(x) : 'on target'}</small>` : ''}</span></button>`).join('')}</div>`; return;
    }
    if (d.type === 'likert') {
      const lf = d.items.map(x => E.sum(x.s.map((v, i) => i + 1 < d.mid ? v : i + 1 === d.mid ? v / 2 : 0))), L = Math.max(...lf), R = Math.max(...d.items.map((x, i) => 1 - lf[i])), t = L + R;
      el.innerHTML = `<div class="lik">${d.items.map((x, i) => `<div><span class="nm">${esc(x.k)}</span><span class="row" style="padding-left:${(L - lf[i]) / t * 100}%;padding-right:${(R - 1 + lf[i]) / t * 100}%">${x.s.map((v, j) => v ? `<i style="flex:${v} 1 0;background:${d.cl[j]}"${tip(line(x.k, `Answer ${j + 1}: ${pc(v)}`))}></i>` : '').join('')}</span><b>${pc(x.fav)}</b></div>`).join('')}</div>`; return;
    }
    let o = '';
    const text = (x, y, s, a = 'middle', c = '') => `<text x="${x}" y="${y}" text-anchor="${a}" class="${c}">${esc(s)}</text>`;
    const axis = (tk, l, r, t, b, m) => { const y = v => b - (v - tk[0]) / (tk[tk.length - 1] - tk[0]) * (b - t); for (const v of tk) o += `<line x1="${l}" x2="${r}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 || v === tk[0] ? 'base' : 'grid'}"/>` + text(l - 8, y(v) + 4, tickF(v, tk, m), 'end'); return y; };
    const left = (tk, m) => Math.max(...tk.map(v => tickF(v, tk, m).length)) * 7.2 + 14, t = 18, b = H - 28;
    const svg = (extra = '') => { el.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="${esc(d.title + '. ' + d.sub)}"${extra}>${o}</svg>`; return el.firstChild; };

    if (d.type === 'column' || d.type === 'hist') {
      const v = d.items.map(x => x.v), m = d.type === 'hist' ? {} : d.m, tk = nice(Math.min(0, ...v), Math.max(0, ...v)), l = left(tk, m), y = axis(tk, l, W - 4, t, b, m), w = (W - 4 - l) / v.length, bw = d.type === 'hist' ? w - 2 : Math.min(48, w * .7), best = v.indexOf(Math.max(...v));
      const long = Math.max(...d.items.map(x => (x.short || x.k).length)) * 7 + 6, ev = Math.ceil(long / w), cut = ev > 1 && d.type !== 'hist' && !d.dim.derived && w > 26;
      d.items.forEach((x, i) => {
        const cx = l + w * (i + .5), y0 = y(0), y1 = y(x.v), h = Math.abs(y0 - y1), r = Math.min(4, h, bw / 2), up = y1 <= y0 ? 1 : -1;
        o += `<g class="hit${dimmed(d.dim, x.k)}"${d.type === 'column' ? act(d.dim, x.k) + ' tabindex="0" role="button" aria-label="' + esc(x.k + ' ' + X(x.v)) + '"' : ''}${tip(line(x.k, d.type === 'hist' ? x.v + ' rows' : esc(X(x.v)) + `<br>${x.n.toLocaleString('en-US')} records`))}><rect x="${cx - w / 2}" y="${t}" width="${w}" height="${b - t}" fill="transparent"/><path d="M${cx - bw / 2},${y0}V${y1 + r * up}q0,${-r * up} ${r},${-r * up}h${bw - 2 * r}q${r},0 ${r},${r * up}V${y0}z" fill="${i === best ? th.s[0] : th.main}"/></g>`;
        if (i === best && d.type === 'column') o += text(cx, y1 - 6, F(x.v), 'middle', 'val');
        const lab = x.short || x.k; if (cut) o += text(cx, H - 8, lab.length > w / 7 ? lab.slice(0, Math.max(1, Math.floor(w / 7) - 1)) + '…' : lab); else if (i % ev === 0) o += text(d.type === 'hist' ? cx - w / 2 : cx, H - 8, lab);
      });
      svg(); return;
    }
    if (d.type === 'waterfall') {
      const nw = W < 560, tk = nice(Math.min(0, ...d.items.map(x => Math.min(x.a, x.b))), Math.max(...d.items.map(x => Math.max(x.a, x.b))));
      if (nw) { // Narrow: lay it on its side so names stay readable.
        const lo = tk[0], R = tk[tk.length - 1] - lo; el.innerHTML = `<div class="bars">${d.items.map((x, i) => `<div class="bar"${tip(line(x.k, esc(X(x.v))))}><span class="nm">${esc(x.k)}</span><span class="tr"><i style="border-radius:4px;left:${(Math.min(x.a, x.b) - lo) / R * 100}%;width:${Math.max(.6, Math.abs(x.a - x.b) / R * 100)}%;background:${x.end ? (x.v < 0 ? th.bad : i ? th.s[0] : th.main) : th.mute}"></i></span><span class="vl">${esc(F(x.v))}</span></div>`).join('')}</div>`; return;
      }
      const l = left(tk, d.m), y = axis(tk, l, W - 4, t, b - 10, d.m), w = (W - 4 - l) / d.items.length, bw = Math.min(70, w * .66), fit = Math.floor((w - 4) / 6.8), cap = s => s.length > fit ? s.slice(0, Math.max(2, fit - 1)) + '…' : s, two = s => { let a = '', q = s.split(' '); while (q.length && (a + ' ' + q[0]).trim().length <= fit) a = (a + ' ' + q.shift()).trim(); return a ? [a, cap(q.join(' '))] : [cap(s), '']; };
      d.items.forEach((x, i) => { const cx = l + w * (i + .5), y1 = y(Math.max(x.a, x.b)), h = Math.max(2, Math.abs(y(x.a) - y(x.b))); o += `<g${tip(line(x.k, esc(X(x.v))))}><rect x="${cx - bw / 2}" y="${y1}" width="${bw}" height="${h}" rx="3" fill="${x.end ? (x.v < 0 ? th.bad : i ? th.s[0] : th.main) : th.mute}"/></g>` + text(cx, y1 - 6, F(x.v), 'middle', 'val') + two(x.k).map((s, j) => s ? text(cx, H - 19 + j * 15, s) : '').join(''); if (i < d.items.length - 1) o += `<line x1="${cx + bw / 2}" x2="${cx + w - bw / 2}" y1="${y(x.b)}" y2="${y(x.b)}" class="base"/>`; });
      svg(); return;
    }
    if (d.type === 'heat') {
      const n = Math.min(13, Math.max(...d.ys.map(y => y.length))), l = Math.min(W * .3, n * 7.2 + 18), w = (W - l) / d.xs.length, ch = (H - 32) / d.ys.length, R = d.hi - d.lo || 1, lab = Math.max(...d.xs.map(x => x.length)) * 7 + 6, ev = Math.ceil(lab / w);
      const cap = (s, k) => s.length > k ? s.slice(0, Math.max(1, k - 1)) + '…' : s;
      const words = d.cells.every(c => c.v === null || F(c.v).length * 7.4 + 8 < w) && ch > 18;
      d.ys.forEach((y, j) => { if (ch > 11) o += text(l - 8, j * ch + ch / 2 + 4, cap(y, Math.floor((l - 8) / 7)), 'end'); });
      for (const c of d.cells) { const q = c.v === null ? null : mix(th.s[0], S, .1 + .9 * (c.v - d.lo) / R); o += `<g${tip(line(c.y + ', ' + c.x, esc(X(c.v))))}><rect x="${l + c.i * w + 1}" y="${c.j * ch + 1}" width="${w - 2}" height="${ch - 2}" rx="3" fill="${q || 'none'}"${q ? '' : ` stroke="${th.grid}"`}/>${q && words ? `<text x="${l + (c.i + .5) * w}" y="${(c.j + .5) * ch + 4}" text-anchor="middle" style="fill:${inkOn(q)}">${esc(F(c.v))}</text>` : ''}</g>`; }
      d.xs.forEach((x, i) => { if (ev > 1 && !d.dim.derived && w > 26) o += text(l + (i + .5) * w, H - 10, cap(x, Math.floor(w / 7))); else if (i % ev === 0) o += text(l + (i + .5) * w, H - 10, x); });
      svg(); return;
    }
    if (d.type === 'scatter') {
      const rx = d.pts.map(q => q.x), ry = d.pts.map(q => q.y), tx = nice(Math.min(...rx), Math.max(...rx), W < 420 ? 3 : 5), ty = nice(Math.min(...ry), Math.max(...ry)), l = left(ty, d.m), bb = b - 18, y = axis(ty, l, W - 14, 30, bb, d.m), x = v => l + (v - tx[0]) / (tx[tx.length - 1] - tx[0]) * (W - 14 - l);
      tx.forEach((v, i) => o += text(x(v), bb + 18, tickF(v, tx, d.x), i === tx.length - 1 ? 'end' : 'middle'));
      o += text((l + W) / 2, H - 6, d.x.name) + text(0, 11, d.m.name, 'start');
      for (const q of d.pts) o += `<circle cx="${x(q.x)}" cy="${y(q.y)}" r="${d.pts.length > 500 ? 3 : 4}" fill="${q.c}" fill-opacity=".72" stroke="${S}"/>`;
      if (d.fit) { const f = v => d.fit[0] * v + d.fit[1], cl = v => Math.max(ty[0], Math.min(ty[ty.length - 1], v)), inv = v => (v - d.fit[1]) / d.fit[0], a = Math.min(...rx), z = Math.max(...rx), e = v => { const u = cl(f(v)); return u === f(v) ? [v, u] : [inv(u), u]; }, [p1, q1] = e(a), [p2, q2] = e(z); o += `<line x1="${x(p1)}" y1="${y(q1)}" x2="${x(p2)}" y2="${y(q2)}" class="ref"/>`; }
      o += '<circle class="ring" r="7"/>'; const s = svg(), ring = s.querySelector('.ring');
      s.onclick = s.onpointermove = e => { const B = s.getBoundingClientRect(), px = e.clientX - B.left, py = e.clientY - B.top; let k = null, D = 900; for (const q of d.pts) { const u = (x(q.x) - px) ** 2 + (y(q.y) - py) ** 2; if (u < D) { D = u; k = q; } } ring.style.opacity = k ? 1 : 0; if (k) { ring.setAttribute('cx', x(k.x)); ring.setAttribute('cy', y(k.y)); showTip(`${k.s ? `<b>${esc(k.s)}</b><br>` : ''}${esc(d.m.name)} ${esc(X(k.y))}<br>${esc(d.x.name)} ${esc(fmt(k.x, d.x, 1))}`, e.clientX, e.clientY); } else hideTip(); };
      s.onpointerleave = e => { if (e.pointerType === 'touch') return; ring.style.opacity = 0; hideTip(); }; return;
    }
    // line and stack
    const st = d.type === 'stack', all = st ? d.xs.map((_, i) => E.sum(d.ss.map(s => s.v[i] || 0))) : d.ss.flatMap(s => s.v).filter(v => v !== null);
    if (!all.length) { el.innerHTML = '<p class="none">No values in this period.</p>'; return; }
    let mn = Math.min(...all), mx = Math.max(...all); if (st || d.agg === 'sum' || mn >= 0 && mn < mx * .4) mn = Math.min(0, mn);
    const tk = nice(mn, mx), l = left(tk, d.m), n = d.xs.length, named = !st && d.ss.length > 1 && d.ss.length <= 4 && W > 520, end = named ? Math.min(110, Math.max(...d.ss.map(s => s.name.length)) * 7 + 14) : 12;
    const y = axis(tk, l, W - end, t, b, d.m), w = (W - end - l) / n, x = i => l + w * (i + .5), ev = Math.ceil((d.grain === 'year' ? 40 : d.grain === 'hour' ? 90 : d.grain === 'month' || d.grain === 'quarter' ? 66 : 50) / w);
    d.xs.forEach((v, i) => { if (i % ev === 0 && x(i) < W - 24) o += text(Math.max(l + 14, x(i)), H - 8, when(v, d.grain, 1)); });
    o += `<line class="cross" y1="${t}" y2="${b}"/>`;
    if (st) d.xs.forEach((_, i) => { let c = 0; const bw = Math.min(40, w * .74); for (const s of d.ss) { const v = s.v[i] || 0; if (!v) continue; const y1 = y(c + v), h = y(c) - y1; if (h > .5) o += `<rect x="${x(i) - bw / 2}" y="${y1 + (h > 3 ? 1 : 0)}" width="${bw}" height="${h > 3 ? h - 2 : h}" fill="${s.color}" rx="1.5"/>`; c += v; } });
    else for (const s of [...d.ss].reverse()) {
      let path = '', pen = 0, lone = ''; s.v.forEach((v, i) => { if (v === null) pen = 0; else { path += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1); if (!pen && (s.v[i + 1] ?? null) === null) lone += `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${s.color}"/>`; pen = 1; } });
      if (d.ss.length === 1 && tk[0] === 0 && s.v.every(v => v !== null) && n > 1) o += `<path d="${path}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}z" fill="${s.color}" opacity=".1"/>`;
      o += `<path d="${path}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${s.ref ? ' stroke-dasharray="6 4"' : ''}/>${lone}`;
    }
    (d.odd || []).forEach(([i, r]) => { const v = d.ss[0].v[i], up = r > 0; o += `<circle cx="${x(i)}" cy="${y(v)}" r="5" fill="${d.ss[0].color}" stroke="${S}" stroke-width="2"/>` + text(Math.min(W - 40, Math.max(l + 40, x(i))), up ? Math.max(11, y(v) - 10) : Math.min(b - 4, y(v) + 20), `${up ? '+' : '-'}${pc(Math.abs(r))}, unusual`, 'middle', 'val'); });
    if (named) { const e = d.ss.map(s => { let i = n - 1; while (i > 0 && s.v[i] === null) i--; return [s, y(s.v[i] ?? 0)]; }).sort((a, b) => a[1] - b[1]); if (e.every((q, i) => !i || q[1] - e[i - 1][1] >= 15)) e.forEach(([s, v]) => o += text(W - end + 4, v + 4, s.name.length > 14 ? s.name.slice(0, 13) + '…' : s.name, 'start')); }
    const s = svg(' tabindex="0"'), cross = s.querySelector('.cross'); let cur = n - 1;
    const show = (i, cx, cy) => { cur = i; cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.style.opacity = 1; const q = d.ss.map(k => [k, k.v[i]]); if (d.ss.length > 2) q.sort((a, b) => (b[1] ?? -1e99) - (a[1] ?? -1e99)); showTip(`<b>${esc(sentence(when(d.xs[i], d.grain)))}</b>` + q.map(([k, v]) => `<br><i style="background:${k.color}"></i>${esc(k.name)} ${esc(X(v))}`).join('') + (st ? `<br>Total ${esc(X(all[i]))}` : ''), cx, cy); };
    s.onclick = s.onpointermove = e => { const B = s.getBoundingClientRect(); show(Math.max(0, Math.min(n - 1, Math.floor((e.clientX - B.left - l) / w))), e.clientX, e.clientY); };
    const off = () => { cross.style.opacity = 0; hideTip(); }; s.onblur = off; s.onpointerleave = e => { if (e.pointerType !== 'touch') off(); }; // a lifted finger also 'leaves', but the value should stay readable
    s.onkeydown = e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!k) return; e.preventDefault(); const i = Math.max(0, Math.min(n - 1, cur + k)), B = s.getBoundingClientRect(); show(i, B.left + x(i), B.top + 60); };
  }
  function tickF(v, tk, m) {
    const top = Math.max(...tk.map(Math.abs)), c = (m && m.cur) || '', sg = v < 0 ? '-' : '';
    if (m && m.pct) return +(v * (m.pct === 100 ? 100 : 1)).toFixed(2) + '%';
    if (top >= 1e4) { const [n, s] = top >= 1e9 ? [1e9, 'B'] : top >= 1e6 ? [1e6, 'M'] : [1e3, 'K']; return v === 0 ? c + '0' : sg + c + +(Math.abs(v) / n).toFixed(2) + s; }
    return sg + c + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  let box; const T = () => box || (box = document.getElementById('tip'));
  function showTip(html, x, y) { const t = T(); t.innerHTML = html; t.hidden = false; const w = t.offsetWidth, h = t.offsetHeight; t.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14)) + 'px'; t.style.top = (y + h + 24 > innerHeight ? y - h - 12 : y + 14) + 'px'; }
  function hideTip() { T().hidden = true; }
  return { build, windows, cut, draw, fmt, when, pc, esc, series, span, partial, how, low, mix, inkOn, showTip, hideTip };
})();
