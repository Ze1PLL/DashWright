/* store.js: saved dashboards. In the person's Claude account when the page can reach it, otherwise in this browser.
   One small record per dashboard, with its data packed into pieces beside it. */
const Store = (() => {
  const PIECE = 200000, MOST = 40; // a stored document may hold 256 KB
  const use = n => window.claude && claude.use ? claude.use(n).catch(() => null) : Promise.resolve(null);
  const zip = async t => { const b = new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
  const unzip = t => new Response(new Blob([Uint8Array.from(atob(t), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text();

  // Both places offer the same four calls on slash-separated paths.
  function cloud(db, uid) {
    const base = `data/users/${uid}`;
    return { where: 'account', list: async () => (await db.collection(base).get()).docs.map(d => ({ ...d.data(), id: d.id })), get: async k => { const s = await db.doc(`${base}/${k}`).get(); return s.exists ? s.data() : null; }, set: (k, v) => db.doc(`${base}/${k}`).set(v), del: k => db.doc(`${base}/${k}`).delete() };
  }
  function local() {
    const open = new Promise((ok, no) => { const r = indexedDB.open('dashwright', 1); r.onupgradeneeded = () => r.result.createObjectStore('d'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); open.catch(() => {});
    const run = (mode, f) => open.then(db => new Promise((ok, no) => { const t = db.transaction('d', mode), q = f(t.objectStore('d')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }));
    return { where: 'device', list: async () => { const k = await run('readonly', s => s.getAllKeys()), v = await run('readonly', s => s.getAll()); return v.map((x, i) => ({ ...x, id: k[i] })).filter(x => !x.id.includes('/')); }, get: k => run('readonly', s => s.get(k)).then(v => v || null), set: (k, v) => run('readwrite', s => s.put(v, k)), del: k => run('readwrite', s => s.delete(k)) };
  }
  const here = local();
  const account = Promise.all([use('db'), use('user')]).then(async ([db, user]) => { const id = db && user ? await user.id().catch(() => null) : null; return id ? cloud(db, id) : null; });
  const place = async w => w === 'device' ? here : w === 'account' ? await account : await account || here;

  async function list() {
    const a = await account, out = []; let trouble = '';
    for (const s of [a, here]) if (s) try { out.push(...(await s.list()).filter(x => x.name && x.pieces).map(x => ({ ...x, where: s.where }))); } catch (e) { if (s === a) trouble = 'Your account could not be reached, so some dashboards may be missing.'; }
    return { items: out.sort((x, y) => y.saved - x.saved), where: a ? 'account' : 'device', trouble };
  }
  // The new data is written first and the record last, so a save that fails part-way leaves the old one whole.
  async function save(ref, info, data) {
    const s = await place(ref && ref.where); if (!s) throw new Error('Your account cannot be reached right now. Try again in a moment.');
    const t = await zip(JSON.stringify(data)), n = Math.ceil(t.length / PIECE); if (n > MOST) throw new Error('This data is too large to save here. Export a dashboard file instead.');
    const id = ref ? ref.id : 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), old = ref && await s.get(id), rev = Date.now().toString(36);
    for (let i = 0; i < n; i++) await s.set(`${id}/data/${rev}-${i}`, { t: t.slice(i * PIECE, (i + 1) * PIECE) });
    await s.set(id, { ...info, saved: Date.now(), made: (old && old.made) || Date.now(), rev, pieces: n });
    if (old) await wipe(s, id, old);
    return { id, where: s.where };
  }
  const wipe = async (s, id, x) => { for (let i = 0; i < x.pieces; i++) await s.del(`${id}/data/${x.rev}-${i}`).catch(() => {}); };
  async function open(ref) {
    const s = await place(ref.where), x = s && await s.get(ref.id); if (!x) throw new Error('That dashboard is no longer there.');
    const t = await Promise.all(Array.from({ length: x.pieces }, (_, i) => s.get(`${ref.id}/data/${x.rev}-${i}`))); if (t.some(d => !d)) throw new Error('Part of that dashboard is missing, so it cannot be opened.');
    return JSON.parse(await unzip(t.map(d => d.t).join('')));
  }
  async function remove(ref) { const s = await place(ref.where), x = s && await s.get(ref.id); if (!x) return; await s.del(ref.id); await wipe(s, ref.id, x); }
  return { list, save, open, remove, use };
})();
