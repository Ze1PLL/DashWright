/* export.js: pictures, PDF, Excel, CSV and PowerPoint. Everything is made in the browser. */
const Export = (() => {
  const E = Engine, C = Charts, { esc, fmt } = C;

  // ---------- Handing over a file ----------
  async function hand(filename, data) {
    const d = await Store.use('downloads');
    if (d) return d.save({ filename, data });
    if (window.claude) throw { code: 'unavailable' };
    const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
  }

  // ---------- Page to picture ----------
  // Paints the elements this app uses straight onto a canvas, so the right fonts are kept and no library is needed.
  // shortcut: shadows and ::before marks are not painted; add them here if a design needs them.
  async function picture(root, bg = '#ebf2fa') {
    await document.fonts.ready; const R = root.getBoundingClientRect(), k = Math.min(2, Math.sqrt(16e6 / (R.width * R.height))), cv = document.createElement('canvas'); cv.width = Math.round(R.width * k); cv.height = Math.round(R.height * k);
    const g = cv.getContext('2d'); g.scale(k, k); g.fillStyle = bg; g.fillRect(0, 0, R.width, R.height); g.translate(-R.left, -R.top);
    const font = s => { g.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`; if ('letterSpacing' in g) g.letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing; };
    const clear = c => c === 'transparent' || /, 0\)$/.test(c);
    function text(n, s) {
      const el = n.parentElement, r = document.createRange(); font(s); g.fillStyle = s.color; g.textAlign = 'left';
      const put = (t, b) => { const m = g.measureText(t); g.fillText(t, b.left, b.top + (b.height - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent); };
      if (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth) { let t = n.data.trim(); while (t && g.measureText(t + '…').width > el.clientWidth) t = t.slice(0, -1); r.selectNodeContents(n); const b = r.getBoundingClientRect(); return put(t.trimEnd() + '…', b); }
      let run = null; const flush = () => { if (run && run.t.trim()) put(run.t.trimEnd(), run.b); run = null; };
      for (const m of n.data.matchAll(/\S+\s*/g)) { r.setStart(n, m.index); r.setEnd(n, m.index + m[0].trimEnd().length); const b = r.getClientRects()[0]; if (!b) continue; if (run && Math.abs(run.b.top - b.top) < 3) run.t += m[0].replace(/\s+/g, ' '); else { flush(); run = { t: m[0].replace(/\s+/g, ' '), b }; } } flush();
    }
    function shape(el, s) {
      const a = n => +el.getAttribute(n) || 0, m = el.getScreenCTM(); if (!m) return; g.save(); g.transform(m.a, m.b, m.c, m.d, m.e, m.f);
      if (el.localName === 'text') { font(s); g.fillStyle = s.fill; g.textAlign = { middle: 'center', end: 'right' }[s.textAnchor] || 'left'; g.fillText(el.textContent, a('x'), a('y')); g.restore(); return; }
      let p = new Path2D(); const t = el.localName;
      if (t === 'path') p = new Path2D(el.getAttribute('d')); else if (t === 'rect') p.roundRect(a('x'), a('y'), a('width'), a('height'), a('rx')); else if (t === 'circle') p.arc(a('cx'), a('cy'), a('r'), 0, 7); else if (t === 'line') { p.moveTo(a('x1'), a('y1')); p.lineTo(a('x2'), a('y2')); }
      const al = g.globalAlpha; if (s.fill !== 'none' && t !== 'line') { g.globalAlpha = al * s.fillOpacity; g.fillStyle = s.fill; g.fill(p); }
      if (s.stroke !== 'none') { g.globalAlpha = al * s.strokeOpacity; g.strokeStyle = s.stroke; g.lineWidth = parseFloat(s.strokeWidth); g.lineJoin = s.strokeLinejoin; g.setLineDash(s.strokeDasharray === 'none' ? [] : s.strokeDasharray.split(/[ ,]+/).map(parseFloat)); g.stroke(p); } g.restore();
    }
    function walk(el) {
      const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return; g.save(); g.globalAlpha *= +s.opacity;
      if (el instanceof SVGElement) { if (/^(svg|g)$/.test(el.localName)) for (const c of el.children) walk(c); else shape(el, s); g.restore(); return; }
      const b = el.getBoundingClientRect(), rr = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map(c => Math.min(parseFloat(s[`border${c}Radius`]) * (/%/.test(s[`border${c}Radius`]) ? b.width / 100 : 1) || 0, b.width / 2, b.height / 2));
      const box = () => { g.beginPath(); g.roundRect(b.left, b.top, b.width, b.height, rr); };
      if (!clear(s.backgroundColor)) { box(); g.fillStyle = s.backgroundColor; g.fill(); }
      for (const [side, y] of [['Top', b.top], ['Bottom', b.bottom]]) { const w = parseFloat(s[`border${side}Width`]); if (w && s[`border${side}Style`] !== 'none') { g.beginPath(); g.strokeStyle = s[`border${side}Color`]; g.lineWidth = w; g.setLineDash(s[`border${side}Style`] === 'dashed' ? [w * 3, w * 2] : []); const q = side === 'Top' ? y + w / 2 : y - w / 2; g.moveTo(b.left, q); g.lineTo(b.right, q); g.stroke(); g.setLineDash([]); } }
      if (s.overflowX === 'hidden') { box(); g.clip(); }
      for (const n of el.childNodes) if (n.nodeType === 3) { if (n.data.trim()) text(n, s); } else if (n.nodeType === 1) walk(n);
      g.restore();
    }
    walk(root); return cv;
  }
  const blob = (cv, type, q) => new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('The picture could not be made. Try a smaller dashboard.')), type, q));
  // Lays something out off screen at a fixed width, so a phone exports the same thing as a laptop.
  async function stage(html, width, f, cls = '') { const el = document.createElement('div'); el.className = 'paper ' + cls; el.style.width = width + 'px'; el.setAttribute('aria-hidden', 'true'); el.inert = true; el.innerHTML = html; document.body.append(el); try { return await f(el); } finally { el.remove(); } }

  const legend = d => d.legend ? `<div class="legend">${d.legend.map(([n, c, r]) => `<span><i class="${r ? 'ref' : ''}" style="background:${c}"></i>${esc(n)}</span>`).join('')}</div>` : '';
  const card = (d, span) => `<article class="card" style="grid-column:span ${span}"><h2>${esc(d.title)}</h2><p class="sub">${esc(d.sub)}</p>${legend(d)}<div class="plot"></div>${(d.notes || []).map(n => `<p class="note">${esc(n)}</p>`).join('')}</article>`;
  const head = x => `<p class="p-about">${esc(x.about)}</p><h1>${esc(x.title)}</h1>`;
  const draw = (el, ds, th) => [...el.querySelectorAll('.plot')].forEach((q, i) => C.draw(q, ds[i], th, new Map()));
  // x: { title, about, kpiHtml, kpis, charts, report, goals, p, rows, th }
  function board(x) { const n = x.charts.length - 1, w = i => i === 0 ? 8 : n % 3 === 0 ? 4 : n % 2 === 0 ? 6 : i === n ? 12 : 6; return stage(`${head(x)}<div class="p-grid">${x.kpiHtml}${x.charts.map((d, i) => card(d, w(i))).join('')}</div>`, 1280, el => { draw(el, x.charts, x.th); return picture(el); }); }
  const png = async x => blob(await board(x), 'image/png');
  const one = (d, th) => stage(card(d, 12), 860, async el => { draw(el, [d], th); return blob(await picture(el), 'image/png'); }, 'p-one');

  // ---------- PDF ----------
  const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
  function pages(x) {
    const r = x.report, st = r.statement, h = t => `<h1 class="p-h">${esc(t)}</h1>`, out = [[`${head(x)}<div class="p-grid">${x.kpiHtml}${x.charts[0] ? card(x.charts[0], 8) : ''}</div>`, x.charts.slice(0, 1)]];
    out.push([h('Summary') + r.summary.map(s => `<p class="p-text">${esc(s)}</p>`).join('') + (x.goals.length ? `<h2>Against your goals</h2>${x.goals.map(g => `<p class="p-text">${esc(`${g.goal}. ${g.text}`)}</p>`).join('')}` : '') + (r.outlook ? `<h2>Outlook</h2><p class="p-text">${esc(r.outlook)} This is a simple projection, not a forecast.</p>` : ''), []]);
    for (const c of chunk(x.charts.slice(1), 4)) out.push([`<div class="p-grid">${c.map(d => card(d, 6)).join('')}</div>`, c]);
    if (st) chunk(st.rows, 16).forEach((rows, i) => out.push([h('Profit and loss' + (i ? ', continued' : '')) + `<table class="pl"><thead><tr>${st.head.map(t => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>${rows.map(q => `<tr class="${q.strong ? 's' + q.strong : ''}"><td>${esc(q.name)}</td><td>${esc(q.v)}</td><td>${esc(q.of)}</td>${q.v0 !== null ? `<td>${esc(q.v0)}</td><td class="${q.tone}">${esc(q.ch)}</td>` : ''}</tr>`).join('')}</tbody></table>`, []]));
    if (r.watch.length) out.push([h('What needs attention') + `<ol class="watch">${r.watch.map(w => `<li><b>${esc(w.title)}</b><span>${esc(w.text)}</span><span class="next">${esc(w.next)}</span></li>`).join('')}</ol>`, []]);
    return out;
  }
  // shortcut: pages are pictures, so every script and symbol prints right but text cannot be selected.
  async function pdf(x) {
    const enc = new TextEncoder(), parts = [], at = []; let len = 0; const add = b => { if (typeof b === 'string') b = enc.encode(b); parts.push(b); len += b.length; }, obj = (n, f) => { at[n] = len; add(`${n} 0 obj\n`); f(); add('\nendobj\n'); };
    add('%PDF-1.4\n'); const P = pages(x), W = 842, H = 595;
    for (let i = 0; i < P.length; i++) {
      const cv = await stage(P[i][0] + `<p class="p-foot">${esc(x.title)}, page ${i + 1} of ${P.length}</p>`, 1280, el => { draw(el, P[i][1], x.th); return picture(el); }, 'p-page'), img = new Uint8Array(await (await blob(cv, 'image/jpeg', .93)).arrayBuffer()), n = 3 + i * 3, c = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`;
      obj(n, () => add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`)); obj(n + 1, () => add(`<</Length ${c.length}>>stream\n${c}\nendstream`));
      obj(n + 2, () => { add(`<</Type/XObject/Subtype/Image/Width ${cv.width}/Height ${cv.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${img.length}>>stream\n`); add(img); add('\nendstream'); });
    }
    obj(1, () => add('<</Type/Catalog/Pages 2 0 R>>')); obj(2, () => add(`<</Type/Pages/Count ${P.length}/Kids[${P.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
    const x0 = len; add(`xref\n0 ${at.length}\n0000000000 65535 f \n` + at.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${at.length}/Root 1 0 R>>\nstartxref\n${x0}\n%%EOF`); return new Blob(parts, { type: 'application/pdf' });
  }

  // ---------- Excel and CSV ----------
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ c >>> 8; return ~c >>> 0; };
  function zip(files) { // stored, not compressed
    const enc = new TextEncoder(), out = [], dir = []; let at = 0;
    for (const [name, text] of files) { const n = enc.encode(name), b = enc.encode(text), h = (sig, l) => { const v = new DataView(new ArrayBuffer(l)); v.setUint32(0, sig, true); return v; }, L = h(0x04034b50, 30), D = h(0x02014b50, 46), c = crc(b);
      for (const [v, o] of [[L, 4], [D, 6]]) { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x800, true); v.setUint16(o + 8, 0x21, true); v.setUint32(o + 10, c, true); v.setUint32(o + 14, b.length, true); v.setUint32(o + 18, b.length, true); v.setUint16(o + 22, n.length, true); }
      D.setUint16(4, 20, true); D.setUint32(42, at, true); out.push(L.buffer, n, b); dir.push(D.buffer, n); at += 30 + n.length + b.length; }
    const size = dir.reduce((s, x) => s + x.byteLength, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true); return new Blob([...out, ...dir, e.buffer]);
  }
  const xml = s => esc(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&#39;/g, "'");
  const letter = i => { let s = ''; for (i++; i; i = (i - 1) / 26 | 0) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  // Cells: string, number, null, or { v, s } where s is 1 date, 2 bold, 3 whole number, 4 percent, 5 date and time
  function book(sheets) {
    const used = new Set(), names = sheets.map(([n]) => { const b = n.replace(/[[\]:*?/\\]/g, ' ').trim().replace(/^'|'$/g, '').slice(0, 28) || 'Sheet'; let s = b, i = 2; while (used.has(s.toLowerCase())) s = `${b} ${i++}`; used.add(s.toLowerCase()); return s; }), H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', O = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PR = 'http://schemas.openxmlformats.org/package/2006';
    const sheet = rows => { const w = []; rows.slice(0, 200).forEach(r => r.forEach((c, i) => { const v = c && typeof c === 'object' ? c.v : c; w[i] = Math.min(60, Math.max(w[i] || 9, String(v ?? '').length + 3)); }));
      return `${H}<worksheet xmlns="${M}">${w.length ? `<cols>${[...w].map((x, i) => `<col min="${i + 1}" max="${i + 1}" width="${x || 9}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${rows.map((r, j) => `<row r="${j + 1}">${r.map((c, i) => { const o = c && typeof c === 'object' ? c : { v: c }; if (o.v === null || o.v === undefined || o.v === '') return ''; const a = ` r="${letter(i)}${j + 1}"${o.s ? ` s="${o.s}"` : ''}`; return typeof o.v === 'number' && isFinite(o.v) ? `<c${a}><v>${o.v}</v></c>` : `<c${a} t="inlineStr"><is><t xml:space="preserve">${xml(String(o.v).slice(0, 32000))}</t></is></c>`; }).join('')}</row>`).join('')}</sheetData></worksheet>`; };
    return zip([['[Content_Types].xml', `${H}<Types xmlns="${PR}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `${H}<Relationships xmlns="${PR}/relationships"><Relationship Id="rId1" Type="${O}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${H}<workbook xmlns="${M}" xmlns:r="${O}"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${H}<Relationships xmlns="${PR}/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${O}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${O}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `${H}<styleSheet xmlns="${M}"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="yyyy\\-mm\\-dd\\ hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf/><xf numFmtId="164" applyNumberFormat="1"/><xf fontId="1" applyFont="1"/><xf numFmtId="3" applyNumberFormat="1"/><xf numFmtId="10" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/></cellXfs></styleSheet>`],
      ...sheets.map(([, rows], i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(rows)])]);
  }
  const B = v => ({ v, s: 2 });
  const num = s => { if (typeof s !== 'string' || !/^[-+]?[$€£¥₹]?\d[\d,]*(\.\d+)?%?$/.test(s)) return s; const n = E.parseNum(s); return /%$/.test(s) ? { v: +(n / 100).toPrecision(12), s: 4 } : Math.abs(n) >= 1000 ? { v: n, s: 3 } : n; };
  const raw = (v, c) => v === null || v === '(blank)' ? null : c.kind === 'time' ? { v: v / 864e5 + 25569, s: c.clock ? 5 : 1 } : c.pct ? { v: c.pct === 1 ? v / 100 : v, s: 4 } : v;
  function xlsx(x) {
    const cols = x.p.cols.filter(c => !c.derived || c.made), r = x.report, st = r.statement;
    return book([['Summary', [[B(x.title)], [x.about], [], [B('Headline numbers')], ...x.kpis.map(k => [k.name, typeof k.v === 'number' ? k.pct ? { v: k.v, s: 4 } : Math.abs(k.v) >= 1000 ? { v: k.v, s: 3 } : k.v : k.v]), [], [B('Summary')], ...r.summary.map(s => [s]), ...(x.goals.length ? [[], [B('Against your goals')], ...x.goals.map(g => [`${g.goal}. ${g.text}`])] : []), ...(r.watch.length ? [[], [B('What needs attention')], ...r.watch.map(w => [w.title, w.text, w.next])] : [])]],
      ...(st ? [['Profit and loss', [st.head.map(B), ...st.rows.map(q => [q.strong ? B(q.name) : q.name, num(q.v), num(q.of), ...(q.v0 !== null ? [num(q.v0), num(q.ch)] : [])])]]] : []),
      ...x.charts.filter(d => d.table && d.type !== 'waterfall').map(d => [d.sub.split('. ')[0], [d.table.head.map(B), ...d.table.rows.map(q => q.map((c, i) => i ? num(c) : c))]]),
      ['Data', [cols.map(c => B(c.name)), ...x.rows.map(q => cols.map(c => raw(q[c.i], c)))]]]);
  }
  function csv(x) {
    const cols = x.p.cols.filter(c => !c.derived || c.made), q = v => { let s = String(v ?? ''); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; // a leading ' stops a spreadsheet running text as a formula
    return '\ufeff' + [cols.map(c => q(c.name)), ...x.rows.map(r => cols.map(c => { const v = r[c.i]; return v === null || v === '(blank)' ? '' : c.kind === 'time' ? new Date(v).toISOString().slice(0, c.clock ? 16 : 10).replace('T', ' ') : q(v); }))].map(r => r.join(',')).join('\r\n');
  }

  // ---------- PowerPoint: text and tables stay editable, charts are pictures ----------
  const LIB = ['https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js', 'sha384-Cck14aA9cifjYolcnjebXRfWGkz5ltHMBiG4px/j8GS+xQcb7OhNQWZYyWjQ+UwQ'];
  let lib; const loadLib = () => lib = lib || new Promise((ok, no) => { const s = document.createElement('script'); [s.src, s.integrity] = LIB; s.crossOrigin = 'anonymous'; s.onload = ok; s.onerror = () => { lib = null; no(new Error('The PowerPoint maker could not be loaded. Check your connection and try again.')); }; document.head.append(s); });
  async function pptx(x) {
    await loadLib(); const d = new PptxGenJS(), INK = '171738', MUTED = '475569', F = 'Calibri', st = x.report.statement; d.layout = 'LAYOUT_WIDE'; d.title = x.title;
    const slide = t => { const s = d.addSlide(); s.background = { color: 'F8FAFC' }; if (t) s.addText(t, { x: .6, y: .35, w: 12.1, h: .8, fontFace: F, fontSize: 28, bold: true, color: INK, fit: 'shrink', valign: 'middle' }); return s; };
    const s0 = slide(); s0.addText(x.title, { x: .6, y: .8, w: 12.1, h: 1.2, fontFace: F, fontSize: 44, bold: true, color: INK, fit: 'shrink' }); s0.addText(x.about, { x: .6, y: 1.95, w: 12.1, h: .4, fontFace: F, fontSize: 14, color: MUTED });
    const n = x.kpis.length, w = 12.1 / n; x.kpis.forEach((k, i) => { s0.addShape('rect', { x: .6 + i * w, y: 3, w: w - .2, h: 2.2, fill: { color: i ? 'EBF2FA' : '0F2942' } }); s0.addText([{ text: k.name, options: { fontSize: 14, breakLine: true } }, { text: k.text, options: { fontSize: n > 4 ? 24 : 32, bold: true, breakLine: true } }, { text: k.change || ' ', options: { fontSize: 13 } }], { x: .7 + i * w, y: 3.05, w: w - .4, h: 2.1, fontFace: F, color: i ? INK : 'F8FAFC', valign: 'middle' }); });
    const lines = [...x.report.summary, ...x.goals.map(g => `${g.goal}. ${g.text}`)], s1 = slide('Summary'); s1.addText(lines.map(t => ({ text: t, options: { bullet: true, breakLine: true, paraSpaceAfter: 10 } })), { x: .6, y: 1.4, w: 12.1, h: 5.4, fontFace: F, fontSize: lines.length > 7 ? 16 : 20, color: INK, valign: 'top', fit: 'shrink' });
    for (const c of x.charts) { const s = slide(c.title); s.addText(c.sub, { x: .6, y: 1.05, w: 12.1, h: .4, fontFace: F, fontSize: 14, color: MUTED }); const cv = await stage(`${legend(c)}<div class="plot"></div>`, 860, el => { draw(el, [c], x.th); return picture(el, '#f8fafc'); }, 'p-one'), r = Math.min(12.1 / cv.width, 5.5 / cv.height); s.addImage({ data: cv.toDataURL('image/png'), x: .6 + (12.1 - cv.width * r) / 2, y: 1.6, w: cv.width * r, h: cv.height * r, altText: `${c.title}. ${c.sub}` }); }
    const cell = (t, o = {}) => ({ text: String(t), options: { fontFace: F, fontSize: 13, color: INK, border: [{ type: 'none' }, { type: 'none' }, { type: 'solid', pt: .5, color: 'CBD5E1' }, { type: 'none' }], ...o } });
    if (st) for (const rows of chunk(st.rows, 15)) slide('Profit and loss').addTable([st.head.map((h, i) => cell(h, { bold: true, color: MUTED, align: i ? 'right' : 'left' })), ...rows.map(q => [q.name, q.v, q.of, ...(q.v0 !== null ? [q.v0, q.ch] : [])].map((c, i) => cell(c, { bold: !!q.strong, align: i ? 'right' : 'left' })))], { x: .6, y: 1.3, w: 12.1 });
    if (x.report.watch.length) slide('What needs attention').addTable(x.report.watch.map(q => [cell(q.title, { bold: true }), cell(q.text), cell(q.next, { color: MUTED })]), { x: .6, y: 1.3, w: 12.1, colW: [3.4, 5.2, 3.5] });
    return d.write({ outputType: 'blob' });
  }
  return { hand, png, one, pdf, xlsx, csv, pptx, book };
})();
