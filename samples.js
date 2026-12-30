/* samples.js: made-up datasets for trying the app. Seeded, so they are the same every time. */
const Samples = (() => {
  const rng = s => () => (s = Math.imul(s ^ s >>> 15, 1 | s) + 0x6D2B79F5 | 0, ((s ^ s >>> 14) >>> 0) / 4294967296);
  const tools = seed => { const r = rng(seed); return { r, pick: a => a[Math.floor(r() * a.length)], n: (m, s) => m + s * (r() + r() + r() + r() - 2) * 1.7,
    w: o => { let t = r() * Object.values(o).reduce((a, b) => a + b); for (const k in o) if ((t -= o[k]) <= 0) return k; return Object.keys(o)[0]; } }; };
  const iso = t => new Date(t).toISOString().slice(0, 10), DAY = 864e5;
  function retail() {
    const { r, w, n } = tools(11), out = [['Order date', 'Region', 'Product category', 'Channel', 'Units', 'Revenue']];
    const price = { Furniture: 240, Electronics: 310, Kitchen: 65, Garden: 80, Toys: 28 };
    for (let d = 0; d < 730; d++) { const t = Date.UTC(2024, 0, 1) + d * DAY, m = new Date(t).getUTCMonth(), wd = new Date(t).getUTCDay();
      const k = Math.round(n(2.4 * (1 + d / 1500) * (m > 9 ? 1.6 : 1) * (wd % 6 ? 1 : 1.4), .8));
      for (let i = 0; i < k; i++) { const c = w({ Furniture: 2, Electronics: 3, Kitchen: 4, Garden: m > 2 && m < 8 ? 4 : 1, Toys: m > 9 ? 5 : 1.5 }), u = 1 + Math.floor(r() * r() * 7);
        out.push([iso(t), w({ North: 5, South: 3, East: 2.5, West: 1.6 }), c, w({ Online: 4 + d / 200, Store: 5, Partner: 1.4 }), u, '$' + (u * price[c] * n(1, .12)).toFixed(2)]); } }
    return out;
  }
  function tickets() {
    const { r, w, n } = tools(5), out = [['Ticket ID', 'Opened', 'Status', 'Priority', 'Team', 'Contact method', 'Resolution hours']];
    const hours = [1, 1, 0, 0, 0, 1, 2, 5, 12, 18, 17, 13, 10, 12, 14, 13, 10, 7, 5, 4, 3, 2, 2, 1];
    for (let i = 0; i < 1400; i++) { let d = Math.floor(r() * 56); if (d % 7 > 4 && r() < .65) d -= d % 7 - Math.floor(r() * 3);
      const h = +w(Object.fromEntries(hours.map((x, k) => ['h' + k, x]))).slice(1), pr = w({ Low: 4, Medium: 5, High: 2.5, Critical: .8 }), st = d > 48 ? w({ Open: 3, 'In progress': 3, Waiting: 1, Resolved: 4 }) : w({ Resolved: 20, Waiting: 1, Open: .5 });
      const tm = w({ Billing: 3, Network: 4, Accounts: 2.5, Hardware: 1.5 });
      out.push(['T-' + (20410 + i), iso(Date.UTC(2025, 8, 1) + d * DAY) + ' ' + String(h).padStart(2, '0') + ':' + String(Math.floor(r() * 60)).padStart(2, '0'), st, pr, tm, w({ Email: 4, Chat: 4, Phone: 2 }),
        st === 'Resolved' ? Math.max(.3, n({ Low: 30, Medium: 20, High: 9, Critical: 4 }[pr] * (tm === 'Hardware' ? 1.7 : 1), 5)).toFixed(1) : '']); }
    return out;
  }
  function campaigns() {
    const { pick, n } = tools(8), out = [['Week', 'Campaign', 'Platform', 'Impressions', 'Clicks', 'Leads', 'Customers', 'Spend']];
    const q = { Search: [22000, .052, .13], Social: [64000, .014, .06], Video: [48000, .008, .05], Newsletter: [9000, .09, .17] };
    for (let k = 0; k < 26; k++) for (const c of ['Spring launch', 'Always on', 'Win back']) for (const pl in q) {
      const im = Math.round(n(q[pl][0] * (c === 'Spring launch' && k > 7 && k < 15 ? 2 : 1), q[pl][0] * .15)), cl = Math.round(im * q[pl][1] * n(1, .12)), l = Math.round(cl * q[pl][2] * n(1, .15));
      out.push([iso(Date.UTC(2025, 0, 6) + k * 7 * DAY), c, pl, im, cl, l, Math.round(l * n(.24, .04)), '$' + Math.round(cl * n(1.3, .2))]); }
    return out;
  }
  function survey() {
    const { r, w, n } = tools(21), out = [['Respondent', 'Department', 'Tenure', 'My workload is fair', 'I trust my manager', 'I can grow here', 'I have the tools I need', 'I would recommend us']];
    const c = x => Math.max(1, Math.min(5, Math.round(x)));
    for (let i = 0; i < 320; i++) { const d = w({ Engineering: 5, Support: 4, Sales: 3, Design: 1.4, Finance: 1.2 }), b = { Engineering: .2, Support: -.6, Sales: 0, Design: .4, Finance: .1 }[d] + n(0, .5);
      out.push([1001 + i, d, w({ '0-1 years': 3, '2-4 years': 4, '5-9 years': 2.5, '10+ years': 1 }), c(n(2.7 + b, .8)), c(n(4 + b, .7)), c(n(3.1 + b, .9)), c(n(3.7 + b, .8)), c(n(3.6 + b, .8))]); }
    return out;
  }
  function budget() {
    const { n } = tools(3), M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], out = [['Month', 'Department', 'Cost type', 'Budget', 'Actual']];
    const D = { Operations: [82, 1.07], Marketing: [54, 1.16], Technology: [71, .94], 'Human resources': [28, .97], Facilities: [36, 1.01], Legal: [17, 1.12] };
    M.forEach((m, k) => { for (const d in D) for (const [t, s] of [['Staff', .6], ['Suppliers', .28], ['Travel', .12]]) { const b = Math.round(D[d][0] * s * (1 + k * .01)) * 1000; out.push([m + ' 2025', d, t, '£' + b.toLocaleString('en-US'), '£' + Math.round(b * n(D[d][1], .06)).toLocaleString('en-US')]); } });
    return out;
  }
  function students() {
    const { r, w, n } = tools(17), out = [['Student ID', 'Course', 'Year group', 'Study hours per week', 'Attendance %', 'Sleep hours', 'Exam score']];
    for (let i = 0; i < 260; i++) { const h = Math.max(1, n(11, 4.5)), a = Math.min(100, Math.max(45, n(84, 9))), s = Math.max(4, n(7, .9)), c = w({ Biology: 3, History: 2.5, Maths: 3, Art: 1.5 });
      out.push(['S' + (3000 + i), c, 'Year ' + (10 + Math.floor(r() * 3)), h.toFixed(1), Math.round(a), s.toFixed(1), Math.round(Math.min(100, Math.max(12, 12 + h * 2.3 + a * .28 + s * 1.4 + { Biology: 0, History: 3, Maths: -5, Art: 6 }[c] + n(0, 5))))]); }
    return out;
  }
  // Laid out the way accountants send it: accounts down the side, months across, subtotals mixed in.
  function pnl() {
    const { n } = tools(29), M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], hd = ['Division', 'Account'];
    for (const y of [2024, 2025]) for (const m of M) hd.push(m + ' ' + y);
    const out = [['Profit and loss by division'], hd], D = { Retail: [410, .52, 1.004], Wholesale: [290, .66, 1.012], Services: [150, .24, 1.022] };
    for (const d in D) {
      const [b, c, g] = D[d], L = { 'Product revenue': [], 'Service revenue': [], 'Cost of goods sold': [], 'Gross profit': [], Salaries: [], Marketing: [], Rent: [], Software: [], Travel: [], 'Income tax': [], 'Net profit': [] };
      for (let k = 0; k < 24; k++) {
        const s = b * g ** k * [.9, .88, .96, .98, 1, 1.02, .97, .95, 1.03, 1.08, 1.2, 1.24][k % 12] * n(1, .03) * 1000, sv = d === 'Services' ? .85 : .08, a = Math.round(s * (1 - sv)), z = Math.round(s * sv), cg = Math.round(s * c * (1 + (k > 14 && d === 'Wholesale' ? .012 * (k - 14) : 0)) * n(1, .015));
        const pay = Math.round(b * (d === 'Services' ? 410 : 130) * 1.007 ** k), mk = Math.round(s * .06 * (k === 18 && d === 'Retail' ? 2.6 : 1) * n(1, .08)), r = Math.round(b * 52), sw = Math.round(b * 18 * 1.025 ** k), tr = Math.round(b * 9 * n(1, .2)), pre = a + z - cg - pay - mk - r - sw - tr, tx = Math.max(0, Math.round(pre * .21));
        [a, z, cg, a + z - cg, pay, mk, r, sw, tr, tx, pre - tx].forEach((v, i) => Object.values(L)[i].push('$' + v.toLocaleString('en-US')));
      }
      for (const l in L) out.push([d, l, ...L[l].map(v => v.replace('$-', '-$'))]);
    }
    return out;
  }
  return { 'Company profit and loss': pnl, 'Retail orders': retail, 'Support tickets': tickets, 'Marketing campaigns': campaigns, 'Staff survey': survey, 'Department budget': budget, 'Exam results': students };
})();
if (typeof module !== 'undefined') module.exports = Samples;
