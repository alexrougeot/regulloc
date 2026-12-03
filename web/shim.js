(() => {
  const N = window.regulocNative; let data = {}, subs = [], t = 0;
  const persist = () => { clearTimeout(t); t = setTimeout(() => N.save(data), 250); };
  addEventListener('pagehide', () => N.save(data));
  const ready = Promise.all([N.load().then(d => { data = d || {}; }), N.smtpGet().then(s => { window.__smtp = s; })]);
  const snapDoc = p => ({ exists: p in data, data: () => data[p], metadata: { fromCache: false } });
  const snapColl = n => ({ docs: Object.keys(data).filter(k => k.startsWith(n + '/') && k.split('/').length === 2).map(k => ({ id: k.split('/')[1], data: () => data[k] })), metadata: { fromCache: false } });
  const notify = p => { for (const s of subs) { if (s.kind === 'doc' && s.p === p) s.cb(snapDoc(p)); if (s.kind === 'coll' && p.startsWith(s.p + '/')) s.cb(snapColl(s.p)); } };
  const db = {
    doc: p => ({
      set: async d => { data[p] = JSON.parse(JSON.stringify(d)); persist(); notify(p); },
      get: async () => snapDoc(p),
      delete: async () => { delete data[p]; persist(); notify(p); },
      onSnapshot: cb => { subs.push({ kind: 'doc', p, cb }); setTimeout(() => cb(snapDoc(p)), 0); return () => { }; },
      acquire: async () => ({ acquired: true })
    }),
    collection: n => ({ onSnapshot: cb => { subs.push({ kind: 'coll', p: n, cb }); setTimeout(() => cb(snapColl(n)), 0); return () => { }; } })
  };
  const mcp = {
    listTools: async () => ({ servers: [{ server: 'Gmail', tools: ['send_message'], authStatus: window.__smtp && window.__smtp.configured ? 'ok' : 'unknown' }] }),
    callTool: async (server, tool, a) => { const r = await N.send({ to: (a.to || [])[0], subject: a.subject, body: a.body, html: a.html, signature: a.signature }); if (!r.ok) throw { code: r.code, message: r.message }; return {}; }
  };
  const assets = { upload: async f => ({ id: await N.putFile(f.name, await f.arrayBuffer()) }), delete: id => N.delFile(id) };
  const downloads = { save: async ({ filename, data: d }) => { if (!await N.saveDialog(filename, d)) throw { code: 'declined' }; } };
  const all = { db, mcp, assets, downloads };
  window.claude = { use: async n => { await ready; return all[n] || null; } };
})();
