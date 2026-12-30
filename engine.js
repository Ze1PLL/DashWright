/* engine.js: the decision maker. Pure functions, no page access.
   grid -> profile() -> plan() -> { type, features, KPIs, charts }, each with a reason. */
const Engine = (() => {
  const DAY = 864e5;
  const norm = s => String(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-./]+/g, ' ').toLowerCase().trim();
  const sum = a => a.reduce((s, x) => s + x, 0), mean = a => a.length ? sum(a) / a.length : 0;
  const has = (s, words) => new RegExp('\\b(' + words + ')\\b').test(s);

  // ---------- Values ----------
  const MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  const BLANK = /^(|-|--|n\/?a|null|none|nan|undefined|#n\/a)$/i;
  function parseNum(v, eu) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    let s = String(v).trim(), neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    s = s.replace(/^(-?)\s*(?:US\$|USD|EUR|GBP|INR|Rs\.?|[$€£¥₹])\s*/i, '$1').replace(/\s*(?:USD|EUR|GBP|INR|[€£¥₹%])$/i, '').replace(/[\s\u00a0']/g, '');
    if (eu) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    const m = s.match(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)([kmb])?$/i);
    if (!m) return null;
    const n = +m[1] * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1);
    return neg ? -n : n;
  }
  function parseDate(v, dmy) {
    const s = String(v).trim(); let m;
    const mk = (y, mo, d, h = 0, mi = 0, ap) => {
      y = +y; if (y < 100) y += y < 70 ? 2000 : 1900;
      h = +h; if (ap) h = h % 12 + (/p/i.test(ap) ? 12 : 0);
      const t = Date.UTC(y, mo - 1, +d, h, +mi), dt = new Date(t);
      return mo >= 1 && mo <= 12 && dt.getUTCDate() === +d && y > 1700 && y < 2200 ? t : null;
    };
    const T = '(?:[T ,]+(\\d{1,2}):(\\d{2})(?::\\d{2}(?:\\.\\d+)?)?\\s*([ap]m)?)?\\s*(?:Z|[+-]\\d{2}:?\\d{2})?$';
    if (m = s.match(new RegExp('^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})' + T, 'i'))) return mk(m[1], +m[2], m[3], m[4], m[5], m[6]);
    if (m = s.match(new RegExp('^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{4}|\\d{2})' + T, 'i'))) return dmy ? mk(m[3], +m[2], m[1], m[4], m[5], m[6]) : mk(m[3], +m[1], m[2], m[4], m[5], m[6]);
    if (m = s.match(/^(\d{4})-(\d{1,2})$/)) return mk(m[1], +m[2], 1);
    if (m = s.match(/^(\d{4})[ -]?Q([1-4])$/i)) return mk(m[1], m[2] * 3 - 2, 1);
    if (m = s.match(/^Q([1-4])[ -]?(\d{4})$/i)) return mk(m[2], m[1] * 3 - 2, 1);
    const mon = x => MON.indexOf(x.slice(0, 3).toLowerCase()) + 1;
    if (m = s.match(/^([a-z]{3,9})\.?[ \-']+(\d{4}|\d{2})$/i)) return mon(m[1]) ? mk(m[2], mon(m[1]), 1) : null;
    if (m = s.match(new RegExp('^(?:[a-z]{3,9},\\s*)?([a-z]{3,9})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})' + T, 'i'))) return mon(m[1]) ? mk(m[3], mon(m[1]), m[2], m[4], m[5], m[6]) : null;
    if (m = s.match(new RegExp('^(\\d{1,2})[ -]([a-z]{3,9})[ -,]+(\\d{4}|\\d{2})' + T, 'i'))) return mon(m[2]) ? mk(m[3], mon(m[2]), m[1], m[4], m[5], m[6]) : null;
    return null;
  }

  // ---------- Tidy the grid: find the header, drop totals, unpivot month columns ----------
  function tidy(grid) {
    const notes = [];
    let g = grid.map(r => Array.from(r, c => c == null ? '' : typeof c === 'string' ? c.trim() : c)).filter(r => r.some(c => c !== ''));
    if (g.length < 2) throw new Error('There needs to be a header row and at least one row of data.');
    const width = r => r.filter(c => c !== '').length, max = Math.max(...g.slice(0, 15).map(width));
    let h = g.findIndex(r => width(r) >= Math.max(1, max * .7)); if (h < 0) h = 0;
    if (h) notes.push(`Skipped ${h} title row${h > 1 ? 's' : ''} above the header.`);
    let header = g[h].slice(), rows = g.slice(h + 1);
    const allNum = header.filter(c => c !== '').every(c => parseNum(c) !== null) && !header.every(c => /^(19|20)\d\d$/.test(c));
    if (allNum) { rows = g.slice(h); header = header.map((_, i) => 'Column ' + (i + 1)); notes.push('No header row was found, so columns are numbered.'); }
    const n = Math.max(header.length, ...rows.slice(0, 200).map(r => r.length)), seen = {};
    header = Array.from({ length: n }, (_, i) => {
      let name = String(header[i] ?? '').replace(/\s+/g, ' ').trim() || 'Column ' + (i + 1);
      if (seen[name]) name += ' ' + ++seen[name]; else seen[name] = 1;
      return name;
    });
    rows = rows.map(r => header.map((_, i) => r[i] ?? ''));
    const before = rows.length;
    rows = rows.filter(r => !r.some((c, i) => i < 3 && /^((grand |sub)?-?\s?totals?:?$|total (revenue|sales|income|costs?|expens|operating|opex|cogs|overhead))/i.test(String(c))));
    if (rows.length < before) notes.push(`Left out ${before - rows.length} total row${before - rows.length > 1 ? 's' : ''} so nothing is counted twice.`);
    if (!rows.length) throw new Error('A header was found, but no rows under it.');
    // Months or years spread across columns become one date column.
    const year = new Date().getFullYear();
    const asDate = c => /^(19|20)\d\d$/.test(c) ? c + '-01-01' : MON.includes(c.toLowerCase().slice(0, 3)) && /^[a-z]{3,9}\.?$/i.test(c) && MONTHS.some(m => m === c.toLowerCase().replace('.', '') || m.slice(0, 3) === c.toLowerCase().replace('.', ''))
      ? `${year}-${String(MON.indexOf(c.toLowerCase().slice(0, 3)) + 1).padStart(2, '0')}-01` : parseDate(c) !== null ? new Date(parseDate(c)).toISOString().slice(0, 10) : null;
    const wide = header.map((c, i) => [i, asDate(c)]).filter(([i, d]) => d && rows.some(r => parseNum(r[i]) !== null));
    if (wide.length >= 3) {
      const ids = header.map((_, i) => i).filter(i => !wide.some(w => w[0] === i));
      const noYear = wide.some(([i]) => /^[a-z]+\.?$/i.test(header[i]));
      const keep = ids.filter(i => !/^(total|sum|average|avg|ytd)/i.test(header[i]));
      rows = rows.flatMap(r => wide.filter(([i]) => r[i] !== '').map(([i, d]) => [...keep.map(k => r[k]), d, r[i]]));
      const long = wide.every(([i]) => /^(19|20)\d\d$/.test(header[i])) ? 'Year' : 'Month';
      header = [...keep.map(k => header[k]), long, 'Value'];
      notes.push(`Turned ${wide.length} ${long.toLowerCase()} columns into one timeline.${noYear ? ` The file gives no year, so ${year} is assumed.` : ''}`);
    }
    return { header, rows, notes };
  }
  const MONTHS = 'january february march april may june july august september october november december'.split(' ');

  // ---------- Profile each column ----------
  const ORDERS = [
    'monday tuesday wednesday thursday friday saturday sunday', 'mon tue wed thu fri sat sun', MONTHS.join(' '), MON.join(' '),
    'lowest|very low|low|minor|medium|moderate|normal|high|major|very high|urgent|critical', 'xxs xs s m l xl xxl xxxl', 'small medium large extra-large', 'q1 q2 q3 q4',
    'strongly disagree|disagree|neutral|neither agree nor disagree|agree|strongly agree', 'very dissatisfied|dissatisfied|neutral|satisfied|very satisfied',
    'very poor|poor|fair|average|good|very good|excellent', 'never|rarely|sometimes|often|always', 'intern|junior|mid|senior|lead|principal|director', 'bronze silver gold platinum'
  ].map(s => s.split(s.includes('|') ? '|' : ' '));
  function naturalOrder(vals) {
    const low = vals.map(v => v.toLowerCase());
    for (const o of ORDERS) if (low.length > 1 && low.every(v => o.includes(v))) return [...vals].sort((a, b) => o.indexOf(a.toLowerCase()) - o.indexOf(b.toLowerCase()));
    const lead = vals.map(v => /^[<>≤≥]?\s*\$?(\d+)/.exec(v));
    if (vals.length > 2 && lead.every(Boolean) && vals.some(v => /[-–+<>]| to | or | and /.test(v))) return [...vals].sort((a, b) => key(a) - key(b));
    return null;
    function key(v) { return +/\d+/.exec(v)[0] - (/^[<≤]|under|less/i.test(v) ? .5 : 0); }
  }
  const W = {
    avg: 'unit|rate|ratio|pct|percent|percentage|price|avg|average|mean|median|score|rating|age|temperature|temp|humidity|index|satisfaction|nps|csat|margin %|per|gpa|grade|bmi|pressure|speed|margin|duration|time|hours to|resolution|latency|tenure|salary|efficiency|utilization|utilisation|occupancy|height|weight|share|ctr|cpc|cpa|roi|roas|balance|level',
    down: 'cost|costs|expense|expenses|spend|churn|defects?|errors?|bugs?|duration|resolution|latency|delay|delays|returns?|refunds?|complaints?|attrition|bounce|cpa|cpc|downtime|incidents?|wait|waste|absences?|loss|debt|response time',
    up: 'revenue|sales|profit|income|margin|orders?|conversions?|customers?|signups?|leads?|clicks|score|rating|satisfaction|csat|nps|units|growth|users|gpa|grade|efficiency|uptime|roi|roas|ctr|sessions|visits|impressions',
    main: 'revenue|sales|profit|amount|total|value|income|actual|score|net|gross|spend|cost|orders|users|conversions',
    target: 'target|goal|budget|budgeted|plan|planned|quota|forecast|expected',
    id: 'id|ids|uuid|guid|key|sku|code|zip|zipcode|postcode|postal|phone|number|no|ref|reference|row|index|email|url'
  };
  function profile(raw, force = {}, made = []) {
    const { header, rows, notes } = tidy(raw);
    const data = rows.map(() => []), cols = [];
    header.forEach((name, i) => {
      const n = norm(name), vals = [];
      for (const r of rows) if (!BLANK.test(String(r[i]).trim())) vals.push(r[i]);
      const col = { i: cols.length, name, n, filled: vals.length, missing: rows.length - vals.length };
      const uniq = new Set(vals.map(String)); col.unique = uniq.size;
      if (!vals.length) { notes.push(`“${name}” is empty, so it is not used.`); return; }
      const sample = vals.length > 2000 ? vals.filter((_, k) => k % Math.ceil(vals.length / 2000) === 0) : vals;
      const str = sample.map(String), share = f => str.filter(f).length / str.length;
      const eu = share(s => /^-?[€]?\s?\d{1,3}(\.\d{3})*,\d+\s?[€%]?$/.test(s)) > .3 && share(s => /,\d{3}$/.test(s) && !/\./.test(s)) < .5;
      const numeric = share(s => parseNum(s, eu) !== null);
      const nums = numeric > .9 ? sample.map(v => parseNum(v, eu)).filter(v => v !== null) : [];
      const isYear = /\b(year|yr|fy)\b/.test(n) && nums.length && nums.every(v => Number.isInteger(v) && v > 1800 && v < 2200);
      let put;
      if (isYear) { col.kind = 'time'; put = v => { const y = parseNum(v); return y ? Date.UTC(y, 0, 1) : null; }; }
      else if (numeric <= .9 && share(s => parseDate(s) !== null || parseDate(s, true) !== null) > .85) {
        const two = str.map(s => s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/)).filter(Boolean);
        const dmy = two.some(m => +m[1] > 12);
        if (two.length && !dmy && !two.some(m => +m[2] > 12)) notes.push(`Dates in “${name}” could be day-first or month-first. They are read month-first.`);
        col.kind = 'time'; put = v => parseDate(v, dmy);
      } else if (numeric > .9) {
        const ints = nums.every(Number.isInteger), idName = has(n, W.id);
        const serial = ints && uniq.size === vals.length && vals.length > 10 && nums.every((v, k) => !k || v > nums[k - 1]) && (Math.max(...nums.slice(0, 1e4)) - nums[0]) < vals.length * 1.5;
        if (idName || serial) { col.kind = 'id'; put = v => String(v); }
        else {
          col.kind = 'number'; put = v => BLANK.test(String(v).trim()) ? null : parseNum(v, eu);
          const cur = str.map(s => (s.match(/[$€£¥₹]/) || [])[0]).find(Boolean) || (n.match(/\b(usd|eur|gbp|inr)\b/) || [])[1];
          col.cur = { usd: '$', eur: '€', gbp: '£', inr: '₹' }[cur] || cur || '';
          const lo = Math.min(...nums), hi = Math.max(...nums), pctName = /%|\b(rate|pct|percent|percentage|ctr|share|margin %)\b/.test(n);
          col.pct = share(s => /%$/.test(s)) > .5 ? 1 : pctName && hi <= 1 && lo >= -1 && !ints ? 100 : /%|\b(pct|percent|percentage)\b/.test(n) ? 1 : 0;
          col.ints = ints; col.lo = lo; col.hi = hi;
          const m = mean(nums), sd = Math.sqrt(mean(nums.map(v => (v - m) ** 2)));
          const scale = ints && lo >= 0 && hi <= 10 && uniq.size >= 3 && uniq.size <= 11;
          col.scale = scale && hi >= 3 && hi <= 7 && lo >= 1;
          col.agg = col.pct || has(n, W.avg) ? 'avg' : has(n, W.main) || col.cur || ['rev', ...COSTS, 'subtotal'].includes(account(n)) || has(n, 'units|quantity|qty|count|clicks|impressions|visits|sessions|users|orders?|leads?|customers?|conversions?|purchases|signups?|transactions|sold') ? 'sum'
            : lo < 0 || (sd / (Math.abs(m) || 1) < .35 && !scale) ? 'avg' : scale ? 'avg' : 'sum';
          col.good = has(n, W.down) ? -1 : has(n, W.up) ? 1 : 0;
          col.target = has(n, W.target);
          col.weight = (has(n, W.main) ? 40 : 0) + (col.cur ? 20 : 0) + (col.agg === 'sum' ? 12 : 0) + (has(n, 'revenue|sales|actual|score') ? 14 : 0) + (has(n, 'cost|spend|tax|discount|shipping') ? -15 : 0) - (col.target ? 45 : 0) - i;
          if (uniq.size < 2 && rows.length > 1) { col.kind = 'constant'; }
        }
      } else {
        const len = mean(str.map(s => s.length));
        put = v => BLANK.test(String(v).trim()) ? '(blank)' : String(v);
        if (uniq.size < 2 && rows.length > 1) col.kind = 'constant';
        else if (rows.length > 20 && uniq.size > vals.length * .9 && (has(n, W.id) || /\d/.test(str[0]) && len < 40)) col.kind = 'id';
        else if (len > 45 || (uniq.size > 60 && uniq.size > vals.length * .6)) col.kind = 'text';
        else {
          col.kind = 'category';
          const counts = {}; for (const r of rows) { const k = put(r[i]); counts[k] = (counts[k] || 0) + 1; }
          const values = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
          col.order = naturalOrder(values.filter(v => v !== '(blank)'));
          if (col.order && counts['(blank)']) col.order.push('(blank)');
          col.values = values; col.unique = values.length;
          col.status = has(n, 'status|state of|stage|priority|severity|outcome|result');
        }
      }
      if (col.missing > rows.length * .2) notes.push(`“${name}” is blank in ${Math.round(col.missing / rows.length * 100)}% of rows.`);
      // The person's own correction wins over the guess.
      const f = force[name]; col.guess = col.kind === 'number' ? col.agg : col.kind;
      if (f === 'skip') col.kind = 'constant';
      else if ((f === 'sum' || f === 'avg') && col.agg) { col.kind = 'number'; col.agg = f; col.scale = false; }
      else if (f === 'category' && uniq.size <= 200) {
        put = v => BLANK.test(String(v).trim()) ? '(blank)' : String(v); col.kind = 'category';
        const c = {}; rows.forEach(r => { const k = put(r[i]); c[k] = (c[k] || 0) + 1; });
        col.values = Object.keys(c).sort((a, b) => c[b] - c[a]); col.unique = col.values.length;
        col.order = numeric > .9 ? [...col.values].sort((a, b) => parseNum(a) - parseNum(b)) : naturalOrder(col.values);
      }
      rows.forEach((r, k) => data[k].push(put(r[i])));
      cols.push(col);
    });

    // Time grain, and weekday / hour columns worked out from the main date.
    const times = cols.filter(c => c.kind === 'time');
    for (const c of times) {
      const t = [...new Set(data.map(r => r[c.i]).filter(v => v !== null))].sort((a, b) => a - b);
      c.min = t[0]; c.max = t[t.length - 1]; const span = (c.max - c.min) / DAY;
      const gaps = t.slice(1).map((v, k) => (v - t[k]) / DAY).sort((a, b) => a - b); c.gap = gaps[gaps.length >> 1] || 0;
      c.clock = t.some(v => v % DAY); 
      let g = span <= 2 && c.clock ? 'hour' : span <= 62 ? 'day' : span <= 270 ? 'week' : span <= 365 * 6 ? 'month' : 'year';
      const floor = c.gap > 300 ? 'year' : c.gap > 80 ? 'quarter' : c.gap > 25 ? 'month' : c.gap > 5 ? 'week' : 'hour';
      const G = ['hour', 'day', 'week', 'month', 'quarter', 'year'];
      c.grain = G[Math.max(G.indexOf(g), G.indexOf(floor))]; c.periods = t.length ? buckets(c.min, c.max, c.grain).length : 0;
    }
    const time = times.filter(c => c.periods > 1).sort((a, b) => (b.filled - a.filled) || (b.periods - a.periods))[0] || null;
    const derive = (name, values, f) => {
      const col = { i: cols.length, name, n: norm(name), kind: 'category', derived: true, values, order: values, unique: values.length, filled: rows.length, missing: 0 };
      data.forEach(r => r.push(r[time.i] === null ? '(blank)' : f(new Date(r[time.i])))); cols.push(col);
    };
    if (time && time.gap < 2 && (time.max - time.min) / DAY >= 27) {
      const D = 'Mon Tue Wed Thu Fri Sat Sun'.split(' '); derive('Weekday', D, d => D[(d.getUTCDay() + 6) % 7]);
      if (time.clock && new Set(data.map(r => r[time.i] && new Date(r[time.i]).getUTCHours())).size > 6) {
        const H = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0') + 'h'); derive('Hour of day', H, d => H[d.getUTCHours()]);
      }
    }
    const kept = [], fin = finance(cols, data, notes, kept), rowsOut = kept.length ? data.filter((_, i) => kept[i]) : data;
    data.length = rowsOut.length; rowsOut.forEach((r, i) => data[i] = r);
    if (!fin) ratios(cols, data);
    // The person's own formulas come last, so they never move another column's number.
    for (const f of made) try {
      const g = formula(f.text, cols), cur = f.show === 'money' ? (cols.find(c => c.cur) || {}).cur || '' : '', o = { cur, pct: f.show === 'pct' ? 100 : 0, made: true, weight: 5 };
      if (cols.some(c => c.name === f.name)) throw new Error('a column already has that name');
      if (f.from === 'totals') { o.agg = 'avg'; o.ratio = true; o.calc = rows => g(c => agg(rows, c)); }
      numCol(cols, data, f.name, o, r => g(c => c.count ? 1 : r[c.i]));
    } catch (e) { notes.push(`Formula “${f.name}” was left out: ${e.message}.`); }
    const measures = cols.filter(c => c.kind === 'number' && !c.replaced).sort((a, b) => b.weight - a.weight);
    const dims = cols.filter(c => c.kind === 'category');
    // Measures that share one rating scale are a questionnaire.
    const scales = measures.filter(c => c.scale), likert = scales.length >= 3 ? scales.filter(c => c.hi === Math.max(...scales.map(s => s.hi))).sort((a, b) => a.i - b.i) : [];
    if (likert.length >= 3) likert.forEach(c => { c.quote = true; c.agg = 'avg'; c.good = c.good || 1; });
    // Actual against target.
    let pair = null; const tgt = measures.find(c => c.target);
    if (tgt) {
      const rest = measures.filter(c => c !== tgt && !c.target), base = tgt.n.replace(new RegExp('\\b(' + W.target + ')\\b', 'g'), '').trim();
      const act = rest.find(c => /\bactual\b/.test(c.n)) || (base && rest.find(c => c.n === base || c.n.includes(base))) || rest.find(c => c.cur === tgt.cur && c.agg === tgt.agg);
      if (act) { pair = { actual: act, target: tgt }; act.weight += 50; if (/budget/.test(tgt.n) && !has(act.n, 'revenue|sales|income')) act.good = act.good || (fin ? 0 : -1); measures.sort((a, b) => b.weight - a.weight); }
    }
    // Steps that narrow down: impressions, clicks, leads, sales.
    const steps = ['impressions|reach|views|pageviews', 'visits|sessions|visitors', 'clicks', 'signups?|registrations?|leads?', 'carts?|add to cart|trials?|opportunities|qualified', 'checkouts?', 'conversions?|orders?|purchases?|customers?|deals|won'];
    let funnel = steps.map(s => measures.find(c => has(c.n, s) && c.agg === 'sum' && !c.cur)).filter((c, i, a) => c && a.indexOf(c) === i);
    const tot = c => sum(data.map(r => r[c.i] || 0));
    if (funnel.length < 3 || funnel.some((c, i) => i && tot(c) > tot(funnel[i - 1]))) funnel = [];
    return { fin, cols, rows: data, time, measures, dims, likert, pair, funnel, notes };
  }

  // ---------- Finance: recognise a profit and loss, in either layout ----------
  function account(name) {
    const n = norm(name).replace(/&/g, ' and ').replace(/\s+/g, ' ');
    if (/\b(assets?|liabilit\w*|equity|receivables?|payables?|inventory|retained|cash|bank balance)\b/.test(n)) return 'balance';
    if (/(before|after) tax|\b(gross|operating|net|trading) (profit|margin|loss|earnings)|\b(net|operating) income\b|\bebit(da)?\b|^(profit|earnings|contribution)$|\bprofit (and|or) loss\b/.test(n)) return 'subtotal';
    if (/\btax(es|ation)?\b/.test(n)) return 'tax';
    if (/cost of (sales|goods|revenue|services?)|\bcogs\b|\bdirect (costs?|labou?r|materials?)|\b(raw )?materials\b|\bfreight\b/.test(n)) return 'cogs';
    if (/\b(revenues?|turnover)\b/.test(n) || /\bsales\b/.test(n) && !/marketing|commission|salar|expens|cost|team|staff/.test(n) || /\bincome\b/.test(n) && !/expens/.test(n)) return 'rev';
    if (/\binterest\b|\bfinanc(e|ing) costs?\b|\bbank (charges|fees)\b/.test(n)) return 'finance';
    if (/expens|\bcosts?\b|salar|\bwages?\b|payroll|\brent\b|utilit|marketing|advertis|insurance|depreciation|amorti[sz]|software|travel|\blegal\b|professional|\badmin|\boffice\b|maintenance|repairs|\br ?and ?d\b|research|commission|training|overhead|\bopex\b|\bsg ?and ?a\b|\bfees\b|supplies|telephone|internet|\bstaff\b|hosting|shipping|logistics/.test(n)) return 'opex';
    return null;
  }
  const COSTS = ['cogs', 'opex', 'finance', 'tax'];
  function numCol(cols, data, name, o, f) {
    const c = { i: cols.length, name, n: norm(name), kind: 'number', derived: true, cur: '', pct: 0, agg: 'sum', good: 0, weight: 0, filled: data.length, missing: 0, unique: 99, guess: 'sum', ...o };
    data.forEach(r => r.push(f(r))); cols.push(c); return c;
  }
  const ratio = (cols, data, name, a, b, o) => numCol(cols, data, name, { ratio: [a.i, b.i], agg: 'avg', ...o }, r => r[b.i] ? (r[a.i] || 0) / r[b.i] : null);
  function finance(cols, data, notes, kept) {
    const nums = cols.filter(c => c.kind === 'number' && c.agg === 'sum' && !c.target), cats = cols.filter(c => c.kind === 'category' && !c.derived);
    let fin = null;
    // Layout 1: one column names the account, one holds the amount.
    const flat = v => /^(income|revenues?|sales)$/i.test(v) ? 'rev' : /^(expens\w*|costs?|expenditure|outgoings?|spending)$/i.test(v) ? 'opex' : null;
    const typeCol = cats.find(c => c.values.length === 2 && c.values.some(v => flat(v) === 'rev') && c.values.some(v => flat(v) === 'opex'));
    const amount = [...nums].sort((a, b) => b.weight - a.weight)[0];
    let acct = cats.map(c => { const k = c.values.map(account); return [c, k.filter(Boolean).length / k.length, k.filter(x => x === 'rev').length, k.filter(x => COSTS.includes(x)).length]; })
      .filter(([, s, r, k]) => s >= .7 && r >= 1 && k >= 2).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (typeCol && !acct) acct = cats.filter(c => c !== typeCol && /account|categor|item|line|type|description/.test(c.n)).sort((a, b) => a.unique - b.unique)[0] || typeCol;
    if (acct && amount) {
      const cls = new Map(acct.values.map(v => [v, account(v)])), unknown = [];
      const of = r => { const t = typeCol && flat(r[typeCol.i]), k = cls.get(r[acct.i]); return t === 'rev' ? 'rev' : t ? (COSTS.includes(k) ? k : 'opex') : k || 'opex'; };
      if (!typeCol) for (const [v, k] of cls) if (!k) unknown.push(v);
      if (unknown.length) notes.push(`Counted ${unknown.slice(0, 3).join(', ')} as operating costs, because the name${unknown.length > 1 ? 's do' : ' does'} not say.`);
      data.forEach((r, i) => kept[i] = !['subtotal', 'balance'].includes(of(r)));
      const gone = acct.values.filter(v => ['subtotal', 'balance'].includes(cls.get(v)) && !typeCol);
      if (gone.length) { notes.push(`Left out the ${gone.join(', ')} rows. ${gone.some(v => cls.get(v) === 'balance') ? 'They are balances or subtotals, not income or costs.' : 'They are subtotals, so they are worked out again here.'}`); acct.values = acct.values.filter(v => !gone.includes(v)); acct.unique = acct.values.length; if (acct.order) acct.order = acct.order.filter(v => !gone.includes(v)); }
      const S = f => sum(data.map((r, i) => kept[i] && f(of(r)) ? r[amount.i] || 0 : 0)), sr = S(k => k === 'rev') < 0 ? -1 : 1, sc = S(k => COSTS.includes(k)) < 0 ? -1 : 1, cur = amount.cur;
      const val = (name, ok, good, weight) => numCol(cols, data, name, { cur, good, weight }, r => ok(of(r)) && r[amount.i] !== null ? r[amount.i] * (of(r) === 'rev' ? sr : sc) : null);
      const has = k => data.some((r, i) => kept[i] && of(r) === k), part = {};
      const rev = val('Revenue', k => k === 'rev', 1, 200), costs = val('Costs', k => COSTS.includes(k), -1, 150);
      if (has('cogs')) part.gross = numCol(cols, data, 'Gross profit', { cur, good: 1, weight: 120 }, r => { const k = of(r); return r[amount.i] === null ? null : k === 'rev' ? r[amount.i] * sr : k === 'cogs' ? -r[amount.i] * sc : null; });
      const profit = numCol(cols, data, 'Net profit', { cur, good: 1, weight: 190 }, r => r[amount.i] === null ? null : of(r) === 'rev' ? r[amount.i] * sr : -r[amount.i] * sc);
      amount.replaced = true; acct.noFilter = true; if (typeCol) typeCol.noFilter = true;
      const kind = new Map(); data.forEach((r, i) => { if (kept[i] && !kind.has(r[acct.i])) kind.set(r[acct.i], of(r)); });
      fin = { rev, costs, profit, ...part, acct, full: true, rich: true, lines: rows => [...kind].map(([name, k]) => ({ name, k, v: agg(rows.filter(r => r[acct.i] === name), k === 'rev' ? rev : costs) })) };
    } else {
      // Layout 2: a column for each figure.
      let cl = nums.filter(c => !has(c.n, 'units|quantity|qty|count|orders')).map(c => ({ c, total: /^total\b/.test(c.n), k: account(c.n.replace(/^total /, '')) }));
      const pick = f => { const a = cl.filter(x => f(x.k)), b = a.filter(x => !x.total); return (b.length ? b : a).map(x => x.c); };
      let revs = pick(k => k === 'rev'); if (revs.length > 1) { const net = revs.filter(c => /\bnet\b/.test(c.n)), ng = revs.filter(c => !/\bgross\b/.test(c.n)); revs = net.length ? net.slice(0, 1) : ng.length ? ng : revs; }
      const cs = pick(k => COSTS.includes(k)), given = nums.filter(c => /profit|net income|net earnings/.test(c.n)).sort((a, b) => /gross|operating/.test(a.n) - /gross|operating/.test(b.n))[0];
      if (!revs.length || !(cs.length || given)) return null;
      const cur = revs[0].cur, add = l => r => { let s = 0, n = 0; for (const c of l) if (r[c.i] !== null) { s += r[c.i]; n++; } return n ? s : null; };
      const neg = sum(data.map(r => add(cs)(r) || 0)) < 0 ? -1 : 1, kinds = new Map(cs.map(c => [c, account(c.n.replace(/^total /, ''))])), onlyCogs = !given && cs.every(c => kinds.get(c) === 'cogs');
      const rev = revs.length === 1 ? revs[0] : numCol(cols, data, 'Revenue', { cur, good: 1 }, add(revs)); rev.weight = 200; rev.good = 1;
      const isNet = given && !/gross/.test(given.n);
      const profit = given || numCol(cols, data, onlyCogs ? 'Gross profit' : 'Net profit', { cur, good: 1 }, r => r[rev.i] === null && add(cs)(r) === null ? null : (r[rev.i] || 0) - neg * (add(cs)(r) || 0)); profit.weight = 190; profit.good = 1;
      const costs = cs.length === 1 && !given && neg > 0 ? cs[0] : numCol(cols, data, 'Costs', { cur }, r => given ? (r[rev.i] === null || r[given.i] === null ? null : r[rev.i] - r[given.i]) : add(cs)(r) === null ? null : neg * add(cs)(r)); costs.weight = 150; costs.good = -1;
      fin = { rev, costs, profit, full: !onlyCogs && (!given || isNet), rich: !!given || cs.length > 1, lines: rows => {
        const l = [...revs.map(c => ({ name: c.name, k: 'rev', v: agg(rows, c) })), ...cs.map(c => ({ name: c.name, k: kinds.get(c), v: neg * agg(rows, c) }))];
        const rest = agg(rows, rev) - agg(rows, profit) - sum(l.filter(x => x.k !== 'rev').map(x => x.v));
        if (Math.abs(rest) > .005 * Math.abs(agg(rows, rev) || 1)) l.push({ name: cs.length ? 'Other costs, not itemised' : 'Costs', k: 'opex', v: rest }); return l; } };
      cs.forEach(c => c.weight -= 20);
    }
    const nm = fin.profit.name, m = ratio(cols, data, /margin/i.test(nm) ? nm : nm.replace(/ ?(profit|income|earnings)/i, ' margin').trim().replace(/^margin/, 'Profit margin'), fin.profit, fin.rev, { pct: 100, good: 1, weight: 185 });
    fin.margin = m; if (fin.gross) fin.grossMargin = ratio(cols, data, 'Gross margin', fin.gross, fin.rev, { pct: 100, good: 1, weight: 110 });
    return fin;
  }
  // Useful ratios the file does not contain. Worked out from totals, never by averaging rows.
  function ratios(cols, data) {
    const f = w => cols.find(c => c.kind === 'number' && !c.derived && c.agg === 'sum' && !c.target && has(c.n, w));
    const im = f('impressions'), ck = f('clicks'), ld = f('leads|signups?'), cu = f('customers|conversions?|purchases'), sp = f('spend|ad spend|ad cost|cost'), rv = f('revenue|sales'), od = f('orders|transactions'), un = f('units|quantity|qty');
    const l = [[sp && cu && [`Cost per ${/custom/.test(cu.n) ? 'customer' : 'conversion'}`, sp, cu, { cur: sp.cur, good: -1 }]], [rv && sp && ['Return on spend', rv, sp, { good: 1 }]], [ck && im && ['Click-through rate', ck, im, { pct: 100, good: 1 }]], [sp && ld && !cu && ['Cost per lead', sp, ld, { cur: sp.cur, good: -1 }]], [rv && od && ['Average order value', rv, od, { cur: rv.cur, good: 1 }]], [rv && un && !od && ['Revenue per unit', rv, un, { cur: rv.cur, good: 1 }]]].map(x => x[0]).filter(Boolean);
    for (const [name, a, b, o] of l.slice(0, 3)) if (a !== b && !cols.some(c => c.n === norm(name))) ratio(cols, data, name, a, b, { ...o, weight: 18 });
  }

  // ---------- Formulas ----------
  // [Column] + - * / ( ) numbers and 5%. Returns f(get), where get(column) gives its value. No eval: the text is parsed here.
  function formula(text, cols) {
    const t = [], re = /\s*(?:(\d+\.?\d*|\.\d+)(%?)|\[([^\]]+)\]|([^\W\d]\w*)|([-+*/()×÷−]))/uy, s = String(text).trim(); let at = 0;
    if (!s) throw new Error('it is empty'); if (s.length > 500) throw new Error('it is too long');
    while (at < s.length) {
      re.lastIndex = at; const m = re.exec(s); if (!m) throw new Error(`“${s.slice(at).trim().slice(0, 12)}” was not understood`); at = re.lastIndex;
      if (m[1]) t.push({ v: m[1] / (m[2] ? 100 : 1) }); else if (m[5]) t.push({ o: { '×': '*', '÷': '/', '−': '-' }[m[5]] || m[5] });
      else { const n = (m[3] || m[4]).trim().toLowerCase(), c = n === 'records' ? ROWS : cols.find(c => c.name.toLowerCase() === n); if (!c) throw new Error(`there is no column called “${m[3] || m[4]}”`); if (c.kind !== 'number') throw new Error(`“${c.name}” is not a number`); t.push({ c }); }
    }
    let i = 0; const op = (...o) => t[i] && o.includes(t[i].o) ? t[i++].o : null;
    const bin = (o, a, b) => g => { const x = a(g), y = b(g); return x === null || y === null || o === '/' && !y ? null : o === '+' ? x + y : o === '-' ? x - y : o === '*' ? x * y : x / y; };
    const add = () => { let a = mul(), o; while (o = op('+', '-')) a = bin(o, a, mul()); return a; };
    const mul = () => { let a = one(), o; while (o = op('*', '/')) a = bin(o, a, one()); return a; };
    const one = () => {
      if (op('-')) return bin('-', () => 0, one()); if (op('(')) { const a = add(); if (!op(')')) throw new Error('a closing bracket is missing'); return a; }
      const x = t[i++]; if (!x || x.o) throw new Error('something is missing next to a sign'); return x.c ? g => g(x.c) : () => x.v;
    };
    const f = add(); if (i < t.length) throw new Error('a sign is missing between two parts'); return f;
  }

  // ---------- Time buckets ----------
  function floorTo(t, g) {
    const d = new Date(t), y = d.getUTCFullYear(), m = d.getUTCMonth();
    if (g === 'hour') return t - (t % 36e5 + 36e5) % 36e5;
    const day = Date.UTC(y, m, d.getUTCDate());
    return g === 'day' ? day : g === 'week' ? day - (d.getUTCDay() + 6) % 7 * DAY : g === 'month' ? Date.UTC(y, m, 1) : g === 'quarter' ? Date.UTC(y, m - m % 3, 1) : Date.UTC(y, 0, 1);
  }
  function step(t, g, n = 1) {
    const d = new Date(t);
    if (g === 'hour') return t + n * 36e5; if (g === 'day') return t + n * DAY; if (g === 'week') return t + n * 7 * DAY;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n * { month: 1, quarter: 3, year: 12 }[g], 1);
  }
  function buckets(a, b, g) { const out = []; for (let t = floorTo(a, g); t <= b && out.length < 5000; t = step(t, g)) out.push(t); return out; }

  // ---------- Aggregation ----------
  const ROWS = { i: -1, name: 'Records', n: 'records', kind: 'number', agg: 'sum', ints: true, good: 0, count: true };
  function agg(rows, m, how = m.agg) {
    if (m.count) return rows.length;
    if (m.calc) return rows.length ? m.calc(rows) : null;
    if (m.ratio) { const [a, b] = m.ratio; let x = 0, y = 0; for (const r of rows) { x += r[a] || 0; y += r[b] || 0; } return y ? x / y : null; }
    let s = 0, n = 0; for (const r of rows) { const v = r[m.i]; if (v !== null) { s += v; n++; } }
    if (how === 'sum') return n ? s : 0;
    if (!n) return null;
    if (how === 'median') { const a = rows.map(r => r[m.i]).filter(v => v !== null).sort((x, y) => x - y); return n % 2 ? a[n >> 1] : (a[n / 2 - 1] + a[n / 2]) / 2; }
    return s / n;
  }
  function group(rows, i) { const m = new Map(); for (const r of rows) { const k = r[i]; let a = m.get(k); if (!a) m.set(k, a = []); a.push(r); } return m; }
  function corr(rows, a, b) {
    const p = rows.filter(r => r[a.i] !== null && r[b.i] !== null), n = p.length; if (n < 8) return 0;
    const ma = mean(p.map(r => r[a.i])), mb = mean(p.map(r => r[b.i])); let x = 0, y = 0, z = 0;
    for (const r of p) { const u = r[a.i] - ma, v = r[b.i] - mb; x += u * v; y += u * u; z += v * v; }
    return y && z ? x / Math.sqrt(y * z) : 0;
  }

  // ---------- The one style ----------
  // s: group colours in fixed order, checked for colour-blind readers on this surface. Page colours are in style.css.
  const THEME = { surface: '#f8fafc', muted: '#475569', mute: '#8490a3', grid: '#e1e8f0', good: '#1f9254', bad: '#d6453d', main: '#0f2942',
    s: ['#0052cc', '#0f2942', '#9a7cc4', '#475569', '#3f8fe0', '#6b3fa0'],
    ramp: ['#0052cc', '#0f2942', '#475569', '#8490a3', '#aeb8c7', '#cbd5e1'] }; // parts of a whole: the largest in the accent, the rest from navy to pale slate

  // ---------- Dashboard type ----------
  const TYPES = {
    finance:  { name: 'Financial report', job: 'what came in, what went out and what was left' },
    tracker:  { name: 'Performance tracker', job: 'how the main number moves over time and what drives it' },
    target:   { name: 'Target scorecard', job: 'who is ahead of plan and who is behind' },
    funnel:   { name: 'Funnel report', job: 'where people drop out between steps' },
    monitor:  { name: 'Operations monitor', job: 'what is open, where it piles up and when' },
    survey:   { name: 'Survey results', job: 'how people answered each question' },
    relation: { name: 'Relationship explorer', job: 'which numbers move together' },
    compare:  { name: 'Comparison board', job: 'how groups rank against each other' }
  };
  function types(p) {
    const s = {}, add = (k, n, why) => s[k] = { key: k, score: n, why };
    const real = p.dims.filter(d => !d.derived), ms = p.measures.filter(m => !m.derived);
    if (p.fin) add('finance', p.fin.rich ? 100 : 60, p.fin.acct ? `“${p.fin.acct.name}” lists income and costs, which makes a profit and loss` : `it has “${p.fin.rev.name}” and ${p.fin.rich ? 'the costs or profit that go with it' : 'its cost'}`);
    if (p.likert.length >= 3) add('survey', 95, `${p.likert.length} columns share the same 1 to ${p.likert[0].hi} rating scale`);
    if (p.pair) add('target', 90, `“${p.pair.actual.name}” can be checked against “${p.pair.target.name}”`);
    if (p.funnel.length) add('funnel', 85, `${p.funnel.map(c => c.name).join(', ')} get smaller step by step`);
    const st = real.filter(d => d.status);
    if (st.length && !ms.some(m => m.cur && m.agg === 'sum')) add('monitor', 80, `each row is a case with a ${st.map(d => d.name).slice(0, 2).join(' and a ')}`);
    if (p.time && p.time.periods >= 3) add('tracker', 70, `“${p.time.name}” covers ${p.time.periods} ${p.time.grain}s`);
    if (ms.length >= 2) {
      let best = [0]; for (let a = 0; a < Math.min(6, ms.length); a++) for (let b = a + 1; b < Math.min(6, ms.length); b++) { const r = corr(p.rows, ms[a], ms[b]); if (Math.abs(r) > Math.abs(best[0])) best = [r, ms[a], ms[b]]; }
      if (Math.abs(best[0]) > .3) add('relation', (p.time ? 30 : ms.length >= 3 ? 66 : 50) , `there are ${ms.length} numeric columns and no main timeline, and “${best[1].name}” and “${best[2].name}” are linked`);
      if (s.relation && p.time) s.relation.why = `“${best[1].name}” and “${best[2].name}” are linked`;
    }
    if (real.length) add('compare', 55, `the rows split into groups by ${real.slice(0, 2).map(d => d.name).join(' and ')}`);
    if (!Object.keys(s).length) add(ms.length > 1 ? 'relation' : 'compare', 10, 'the data has few columns to work with');
    return Object.values(s).sort((a, b) => b.score - a.score);
  }

  // ---------- Which chart for which columns ----------
  function recommend(m, dim, split, time) {
    if (m && time && !dim) return split ? (m.agg === 'sum' && split.unique > 4 ? 'stack' : 'line') : 'line';
    if (m && dim && split) return 'heat';
    if (m && dim) return dim.order && dim.unique <= 24 ? 'column' : 'bar';
    return m && !m.count ? 'hist' : 'bar';
  }
  // Every chart worth considering, scored on how much the data has to say in it.
  function candidates(p, type) {
    const out = [], push = (score, spec, why) => out.push({ score, spec, why });
    const ms = p.measures.length ? p.measures.filter(m => !m.target).slice(0, 5) : [];
    if (!ms.length || type === 'monitor') ms.unshift(ROWS);
    if (!p.measures.length && !ms.length) ms.push(ROWS);
    const dims = p.dims.filter(d => d.unique >= 2 && d.unique <= 60), low = dims.filter(d => !d.derived && !d.noFilter && d.unique <= 6);
    const spread = (m, d) => { // How different are the groups? 0 = all alike.
      const v = [...group(p.rows, d.i).values()].map(r => agg(r, m)).filter(x => x !== null), a = mean(v);
      return v.length > 1 && a ? Math.min(1, Math.sqrt(mean(v.map(x => (x - a) ** 2))) / Math.abs(a)) : 0;
    };
    ms.forEach((m, k) => {
      const w = [30, 17, 9, 4, 0, 0][k] || 0;
      if (p.time) {
        push(62 + w, { type: 'line', m: m.i, agg: m.agg, time: true }, `“${p.time.name}” is a date, and a line shows direction best. Grouped by ${p.time.grain}, which suits ${p.time.periods} points.`);
        const s = low.map(d => [spread(m, d), d]).sort((a, b) => b[0] - a[0])[0];
        if (s && s[1].unique <= 6 && p.time.periods >= 4) {
          const few = s[1].unique <= 4;
          push(44 + w + 8 * s[0], { type: m.agg === 'sum' && !few ? 'stack' : 'line', m: m.i, agg: m.agg, time: true, split: s[1].i }, few ? `${s[1].unique} groups is few enough to compare as separate lines.` : `${s[1].unique} lines would tangle, so the groups are stacked to show their share of the total.`);
        }
      }
      for (const d of dims) {
        if (d.noFilter && m !== p.fin.costs) continue;
        const sp = spread(m, d), fit = d.unique >= 3 && d.unique <= 15 ? 8 : 0, base = 34 + w + 26 * sp + fit - (d.derived ? 12 : 0) + (d.status ? 6 : 0);
        const why = sp > .35 ? `“${d.name}” separates the numbers strongly (groups differ by ${Math.round(sp * 100)}% around their average).` : `“${d.name}” groups the rows into ${d.unique}.`;
        if (d.order && d.unique <= 24) push(base + 4, { type: 'column', m: m.i, agg: m.agg, dim: d.i }, `“${d.name}” has a natural order, so columns keep that order instead of ranking.`);
        else {
          push(base, { type: 'bar', m: m.i, agg: m.agg, dim: d.i }, why + ` Ranked bars are the easiest to compare${d.unique > 10 ? ', limited to the top 10' : ''}.`);
          if (m.agg === 'sum' && d.unique <= 5 && p.rows.every(r => m.count || r[m.i] === null || r[m.i] >= 0)) push(base + 3 - 10 * (1 - sp), { type: 'split', m: m.i, agg: 'sum', dim: d.i }, `Only ${d.unique} parts that add up to a whole, so one split bar shows the shares. A pie would be harder to read.`);
        }
      }
      if (!m.count && !m.scale && !m.ratio && m.agg === 'avg' && p.rows.length >= 30) push(30 + w + (p.time ? 0 : 12), { type: 'hist', m: m.i }, `“${m.name}” is averaged elsewhere, and an average hides the spread. This shows it.`);
    });
    const hd = dims.filter(d => !d.noFilter && d.unique >= 3 && d.unique <= 24), pairs = [];
    for (let a = 0; a < hd.length; a++) for (let b = a + 1; b < hd.length; b++) pairs.push([hd[a], hd[b]]);
    for (const [a, b] of pairs) {
      const clock = a.derived && b.derived, cells = new Set(p.rows.map(r => r[a.i] + '\u0001' + r[b.i])).size, full = cells / (a.unique * b.unique);
      if (full < .5 || p.rows.length < cells * 1.5 || (a.derived !== b.derived)) continue;
      const m = clock ? ROWS : ms[0], [x, y] = a.unique >= b.unique ? [a, b] : [b, a];
      push(50 + (clock ? 22 : 0) + 10 * full - (x.unique > 14 && !clock ? 15 : 0), { type: 'heat', m: m.i, agg: m.agg, dim: x.i, split: y.i }, clock ? 'Rows carry a time of day, so a grid shows the busy hours of the week.' : `Two groupings at once (${a.unique} × ${b.unique}). A heatmap shows the combinations without ${a.unique * b.unique} separate bars.`);
    }
    const nm = p.measures.filter(m => !m.target && !m.derived).slice(0, 6);
    if (p.rows.length >= 12) for (let a = 0; a < nm.length; a++) for (let b = a + 1; b < nm.length; b++) {
      const r = Math.abs(corr(p.rows, nm[a], nm[b])); if (r < .25 || r > .995 || nm[a].scale || nm[b].scale) continue;
      const c = dims.find(d => !d.derived && d.unique <= 3);
      push(26 + 42 * r + (a === 0 ? 6 : 0), { type: 'scatter', m: nm[a].i, x: nm[b].i, ...(c ? { split: c.i } : {}) }, `“${nm[b].name}” and “${nm[a].name}” are ${r > .7 ? 'strongly' : r > .45 ? 'clearly' : 'loosely'} linked, and a scatter plot shows every row.`);
    }
    if (p.pair) for (const d of dims.filter(d => !d.derived && d.unique <= 20)) push(88 + (d.unique > 3 ? 4 : 0), { type: 'variance', m: p.pair.actual.i, target: p.pair.target.i, agg: p.pair.actual.agg, dim: d.i }, `“${p.pair.target.name}” is a target, so the bars show the gap to it, not the raw size.`);
    if (p.pair && p.time) push(93, { type: 'line', m: p.pair.actual.i, target: p.pair.target.i, agg: p.pair.actual.agg, time: true }, 'Actual and target share one scale, so they can share one chart.');
    if (p.fin) {
      const f = p.fin; push(130, { type: 'waterfall' }, `Shows each step from ${f.rev.name.toLowerCase()} to ${f.profit.name.toLowerCase()}, so you can see which costs take the most.`);
      if (p.time) { push(120, { type: 'line', ms: [f.rev.i, f.costs.i, f.profit.i], m: f.rev.i, agg: 'sum', time: true }, 'Income, costs and profit are in the same currency, so they can share one scale. The gap between the first two is the third.'); push(100, { type: 'line', m: f.margin.i, agg: 'avg', time: true }, 'Profit can grow while margin shrinks, so margin gets its own chart. It is worked out from totals, not by averaging rows.'); }
      if (f.acct) push(112, { type: 'bar', m: f.costs.i, agg: 'sum', dim: f.acct.i }, 'Ranks the cost lines, so the ones worth managing are at the top.');
    }
    if (p.funnel.length) push(80, { type: 'funnel', steps: p.funnel.map(c => c.i) }, 'These totals narrow step by step, which is what a funnel is for.');
    if (p.likert.length >= 3) push(80, { type: 'likert', steps: p.likert.map(c => c.i) }, 'These questions share a scale, so answers sit side by side, split around the middle.');
    return out;
  }
  const BOOST = {
    finance: { bar: 14, line: 8 },
    tracker: { line: 14, stack: 10 }, target: { variance: 30, line: 6 }, funnel: { funnel: 60, bar: 4 }, monitor: { heat: 22, split: 14, bar: 6, column: 8 },
    survey: { likert: 80, bar: 8, column: 8 }, relation: { scatter: 45, hist: 14 }, compare: { bar: 30, heat: 20, variance: 10, column: 14 }
  };

  function plan(p, opts = {}) {
    const ranked = types(p), type = opts.type && TYPES[opts.type] ? opts.type : ranked[0].key;
    const money = type === 'finance' && p.fin;
    const typeWhy = ranked.find(t => t.key === type)?.why;
    // Take the best chart, then mark down anything that repeats it.
    let pool = candidates(p, type).map(c => ({ ...c, score: c.score + (BOOST[type][c.spec.type] || 0) }));
    const want = p.rows.length < 8 ? 4 : 6, charts = [];
    const considered = pool.length;
    while (charts.length < want && pool.length) {
      pool.sort((a, b) => b.score - a.score);
      const c = pool.shift(); if (c.score < (charts.length % 2 ? 12 : 28) && charts.length >= 2) break;
      charts.push(c);
      const s = c.spec;
      for (const o of pool) {
        const q = o.spec;
        if (s.ms && q.time && !q.ms && q.split === undefined && !(p.fin && q.m === p.fin.margin.i)) o.score -= 70;
        if (q.type === s.type) o.score -= { line: 26, bar: 10, column: 12, split: 40, heat: 40, scatter: 26, hist: 24, stack: 60, variance: 34 }[q.type] ?? 99;
        if (q.dim !== undefined && q.dim === s.dim) o.score -= q.type === 'heat' ? 14 : q.m === s.m ? 70 : 26;
        if (q.time && s.time) o.score -= q.m === s.m ? (q.split !== undefined && s.split === undefined ? 8 : 60) : 6;
        if (q.dim !== undefined && q.dim === s.split || q.split !== undefined && q.split === s.dim) o.score -= 6;
        if (q.m === s.m && q.type !== 'scatter') o.score -= 3;
      }
    }
    // An even count fills the grid with no holes.
    if (charts.length > 2 && charts.length % 2) charts.pop();
    // The second slot is narrow, so it gets a compact chart.
    const compact = ['waterfall', 'split', 'bar', 'column', 'hist', 'funnel', 'variance'], k = charts.findIndex((c, i) => i > 0 && compact.includes(c.spec.type));
    if (k > 1) charts.splice(1, 0, ...charts.splice(k, 1));

    // Headline numbers.
    const kp = [], ms = p.measures.filter(m => !m.target);
    if (money) [p.fin.rev, p.fin.profit, p.fin.margin, p.fin.grossMargin || p.fin.costs].forEach(m => kp.push({ m: m.i, agg: m.agg }));
    if (type === 'funnel') p.funnel.slice(0, 1).concat(p.funnel.slice(-1)).forEach(m => kp.push({ m: m.i, agg: 'sum' }));
    if (p.pair) kp.push({ m: p.pair.actual.i, agg: p.pair.actual.agg }, { m: p.pair.target.i, agg: p.pair.target.agg }, { gap: true });
    if (type === 'monitor' || !ms.length) kp.push({ m: -1, agg: 'sum' });
    ms.forEach(m => { if (!kp.some(x => x.m === m.i)) kp.push({ m: m.i, agg: m.agg }); });
    const own = ms.filter(m => m.made).slice(0, 2); own.reverse().forEach(m => { const i = kp.findIndex(x => x.m === m.i); if (i > 0) kp.splice(1, 0, ...kp.splice(i, 1)); });
    if (kp.length < 3 && !kp.some(x => x.m === -1)) kp.push({ m: -1, agg: 'sum' });
    for (const d of p.dims.filter(d => !d.derived && d.unique > 6)) if (kp.length < 3) kp.push({ distinct: d.i });

    // Features the data can support.
    const fd = p.dims.filter(d => !d.derived && !d.noFilter && d.unique >= 2 && d.unique <= 40).sort((a, b) => (b.status ? 1 : 0) - (a.status ? 1 : 0) || a.unique - b.unique).slice(0, 4);
    const features = [];
    if (p.time) features.push(['Date range', `“${p.time.name}” is a date`]);
    if (fd.length) features.push([`Filter by ${fd.map(d => d.name).join(', ')}`, 'few enough values to choose from']);
    if (p.dims.length) features.push(['Click a bar to filter', 'charts share the same groups']);
    if (p.time && p.time.periods >= 4) features.push(['Change since an earlier period', `${p.time.periods} ${p.time.grain}s to compare`]);
    if (p.time && p.time.periods >= 10) features.push(['Unusual points marked', 'enough history to know what is normal']);
    if (p.fin) features.push(['Profit and margin worked out', `from ${p.fin.rev.name} and costs`]);
    const dr = p.measures.filter(m => m.ratio && !p.fin); if (dr.length) features.push([dr.map(m => m.name).join(', '), 'worked out from totals, not in your file']);
    features.push(['Written report', 'findings, causes and what to check']);
    if (p.pair) features.push(['Gap to target', `“${p.pair.target.name}” is a target`]);
    return {
      type, typeWhy: typeWhy || 'you chose it', typeAuto: !opts.type,
      kpis: kp.slice(0, 4 + own.length), charts: charts.map((c, i) => ({ id: 'c' + i, ...c.spec, why: c.why })), filters: fd.map(d => d.i), features, considered, ranked
    };
  }
  const col = (p, i) => i === -1 ? ROWS : p.cols[i];
  return { profile, plan, recommend, agg, group, corr, buckets, floorTo, step, col, formula, THEME, TYPES, ROWS, mean, sum, parseNum, parseDate, tidy };
})();
if (typeof module !== 'undefined') module.exports = Engine;
