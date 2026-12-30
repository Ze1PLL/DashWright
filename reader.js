/* reader.js: turns a file or pasted text into a grid (array of rows of cells).
   No dependencies. Works in the browser and in Node 18+. */
const Reader = (() => {
  function parseDelimited(text) {
    text = text.replace(/^\uFEFF/, '');
    // Pick the delimiter that gives the most consistent column count.
    const head = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 20);
    let delim = ',', best = 0;
    for (const d of [',', '\t', ';', '|']) {
      const counts = head.map(l => splitCount(l, d));
      const mode = counts.sort((a, b) => a - b)[counts.length >> 1] || 0;
      const same = counts.filter(c => c === mode).length / (counts.length || 1);
      if (mode > 1 && mode * same > best) { best = mode * same; delim = d; }
    }
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"' && cell.trim() === '') { q = true; cell = ''; }
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function splitCount(line, d) {
    let n = 1, q = false;
    for (const c of line) { if (c === '"') q = !q; else if (c === d && !q) n++; }
    return n;
  }

  function parseJSON(text) {
    let v = JSON.parse(text);
    if (!Array.isArray(v)) {
      const arr = Object.values(v || {}).filter(Array.isArray).sort((a, b) => b.length - a.length)[0];
      v = arr || [v];
    }
    if (Array.isArray(v[0])) return v;
    const flat = o => {
      const out = {};
      for (const [k, x] of Object.entries(o || {})) {
        if (x && typeof x === 'object' && !Array.isArray(x)) for (const [k2, y] of Object.entries(x)) out[k + ' ' + k2] = typeof y === 'object' ? JSON.stringify(y) : y;
        else out[k] = Array.isArray(x) ? x.join(', ') : x;
      }
      return out;
    };
    const objs = v.map(flat), keys = [...new Set(objs.flatMap(o => Object.keys(o)))];
    return [keys, ...objs.map(o => keys.map(k => o[k] ?? ''))];
  }

  // ---- Excel .xlsx (a zip of XML files) ----
  async function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf), files = {};
    let e = buf.byteLength - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This is not a readable .xlsx file. If it is an old .xls or is password protected, save it as .xlsx or CSV first.');
    let p = dv.getUint32(e + 16, true);
    for (let n = dv.getUint16(e + 10, true); n > 0; n--) {
      const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true), name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      files[name] = async () => {
        const raw = u8.subarray(start, start + size);
        if (method === 0) return new TextDecoder().decode(raw);
        return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      };
      p += 46 + nl + xl + cl;
    }
    return files;
  }
  const unxml = s => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const attr = (s, k) => { const m = s.match(new RegExp('(?:^|\\s)' + k + '="([^"]*)"')); return m ? unxml(m[1]) : undefined; };
  const texts = s => [...s.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map(m => unxml(m[1])).join('');

  async function parseXlsx(buf) {
    const z = await unzip(buf), get = async n => z[n] ? z[n]() : '';
    if (!z['xl/workbook.xml']) throw new Error('This file is not an Excel workbook.');
    const wb = await get('xl/workbook.xml'), rels = await get('xl/_rels/workbook.xml.rels');
    const shared = [...(await get('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => texts(m[1]));
    const styles = await get('xl/styles.xml'), custom = {};
    for (const m of styles.matchAll(/<numFmt\s([^>]*)>/g)) custom[attr(m[1], 'numFmtId')] = attr(m[1], 'formatCode') || '';
    const xfs = [...((styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/) || [''])[0]).matchAll(/<xf\s([^>]*)>/g)].map(m => {
      const id = +attr(m[1], 'numFmtId'), code = (custom[id] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
      if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[ymdhs]/i.test(code.replace(/general/i, ''))) return 'date';
      if (id === 9 || id === 10 || code.includes('%')) return 'pct';
      const cur = (custom[id] || '').match(/[$€£¥₹]/);
      return cur ? cur[0] : (id >= 5 && id <= 8 ? '$' : '');
    });
    const base1904 = /date1904="(1|true)"/.test(wb), sheets = [];
    for (const m of wb.matchAll(/<(?:\w+:)?sheet\s([^>]*)>/g)) {
      const rid = attr(m[1], 'r:id'), rel = [...rels.matchAll(/<Relationship\s([^>]*)>/g)].map(r => r[1]).find(r => attr(r, 'Id') === rid);
      if (!rel) continue;
      const target = attr(rel, 'Target').replace(/^\/?(xl\/)?/, 'xl/'), xml = await get(target), rows = [];
      for (const r of xml.matchAll(/<(?:\w+:)?row(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
        const row = [];
        for (const c of r[1].matchAll(/<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
          const a = c[1] || '', ref = (attr(a, 'r') || '').replace(/\d/g, ''), t = attr(a, 't');
          let i = row.length; if (ref) { i = 0; for (const ch of ref) i = i * 26 + ch.charCodeAt(0) - 64; i--; }
          const v = ((c[2] || '').match(/<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/) || [])[1];
          let x = '';
          if (t === 's') x = shared[+v] ?? ''; else if (t === 'inlineStr') x = texts(c[2] || '');
          else if (t === 'b') x = v === '1' ? 'Yes' : 'No'; else if (t === 'e') x = '';
          else if (v !== undefined) {
            x = t === 'str' || t === 'd' ? unxml(v) : +v;
            const f = xfs[+(attr(a, 's') || 0)];
            if (typeof x === 'number') {
              if (f === 'date') x = new Date(Math.round((x + (base1904 ? 1462 : 0) - 25569) * 86400) * 1000).toISOString().slice(0, 19).replace('T00:00:00', '');
              else if (f === 'pct') x = +(x * 100).toPrecision(12) + '%'; else if (f) x = f + x;
            }
          }
          while (row.length < i) row.push('');
          row[i] = x;
        }
        rows.push(row);
      }
      if (rows.some(r => r.length)) sheets.push({ name: attr(m[1], 'name'), grid: rows });
    }
    if (!sheets.length) throw new Error('No sheet in this workbook has data.');
    return sheets.sort((a, b) => b.grid.length * (b.grid[0]?.length || 1) - a.grid.length * (a.grid[0]?.length || 1));
  }

  function parseText(text) {
    const t = text.trim();
    if (/^[\[{]/.test(t)) { try { return parseJSON(t); } catch (e) { /* not JSON after all */ } }
    return parseDelimited(text);
  }
  async function readFile(file) {
    if (/\.xls[xm]$/i.test(file.name)) return parseXlsx(await file.arrayBuffer());
    if (/\.(xls|xlsb|numbers|ods|pdf)$/i.test(file.name)) throw new Error('That format cannot be read. Save it as .xlsx or CSV and drop it here again.');
    return [{ name: 'Data', grid: parseText(await file.text()) }];
  }
  return { parseText, parseXlsx, readFile };
})();
if (typeof module !== 'undefined') module.exports = Reader;
