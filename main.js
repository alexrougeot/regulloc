const { app, BrowserWindow, Tray, Menu, protocol, dialog, ipcMain, safeStorage, nativeImage, shell, net } = require('electron');
const path = require('path'), fs = require('fs'), { pathToFileURL } = require('url');
const nodemailer = require('nodemailer');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const EXE = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
const UPDATE_BASE = 'https://raw.githubusercontent.com/alexrougeot/regulloc/main/web/';
const LOGO_ID = '429e2ad158ecdf16aeeb985b7fe2025d';
const hidden = process.argv.includes('--hidden');
let win, tray, quitting = false;
const U = (...p) => path.join(app.getPath('userData'), ...p);
const DATA = () => U('data.json'), CONF = () => U('smtp.json'), FILES = () => U('files');

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => showWin());

function atomicWrite(file, text) { const tmp = file + '.tmp'; fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); }
function backup() {
  try { if (!fs.existsSync(DATA())) return; const d = U('sauvegardes'); fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, `regulloc-${new Date().toISOString().slice(0, 10)}.json`); if (!fs.existsSync(f)) fs.copyFileSync(DATA(), f);
    fs.readdirSync(d).sort().slice(0, -30).forEach(x => fs.unlinkSync(path.join(d, x))); } catch (e) { }
}
const readConf = () => { try { return JSON.parse(fs.readFileSync(CONF(), 'utf8')); } catch (e) { return {}; } };
const getPass = c => { if (!c.pass) return ''; const b = Buffer.from(c.pass, 'base64'); try { return c.enc ? safeStorage.decryptString(b) : b.toString('utf8'); } catch (e) { return ''; } };
const pub = c => ({ host: c.host || '', port: c.port || 587, user: c.user || '', from: c.from || '', fromName: c.fromName || '', hasPassword: !!c.pass, configured: !!(c.host && c.user && c.pass) });
function transport(c) { const port = +c.port || 587; return nodemailer.createTransport({ host: c.host, port, secure: port === 465, requireTLS: port !== 465, auth: { user: c.user, pass: getPass(c) }, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 30000 }); }
async function sendMail({ to, subject, body, html, signature }) {
  const c = readConf(); if (!(c.host && c.user && c.pass)) { const e = new Error('Messagerie non configurée'); e.code = 'server_not_connected'; throw e; }
  const from = c.from || c.user;
  return transport(c).sendMail({ from: c.fromName ? `"${c.fromName.replace(/"/g, '')}" <${from}>` : from, to, subject, text: body, ...(html ? { html, attachments: signature ? [{ filename: 'signature.jpg', content: fs.readFileSync(path.join(__dirname, 'web', 'signature.jpg')), cid: 'signature' }] : [] } : {}) });
}

ipcMain.handle('load', () => { try { return JSON.parse(fs.readFileSync(DATA(), 'utf8')); } catch (e) { return {}; } });
ipcMain.handle('save', (_, obj) => { try { fs.mkdirSync(U(), { recursive: true }); atomicWrite(DATA(), JSON.stringify(obj)); return true; } catch (e) { return false; } });
ipcMain.handle('smtp:get', () => pub(readConf()));
ipcMain.handle('smtp:set', (_, v) => {
  const old = readConf(), c = { host: String(v.host || '').trim(), port: +v.port || 587, user: String(v.user || '').trim(), from: String(v.from || '').trim(), fromName: String(v.fromName || '').trim(), pass: old.pass, enc: old.enc };
  if (v.password) { if (safeStorage.isEncryptionAvailable()) { c.pass = safeStorage.encryptString(v.password).toString('base64'); c.enc = true; } else { c.pass = Buffer.from(v.password, 'utf8').toString('base64'); c.enc = false; } }
  fs.mkdirSync(U(), { recursive: true }); atomicWrite(CONF(), JSON.stringify(c)); return pub(c);
});
ipcMain.handle('smtp:send', async (_, m) => { try { await sendMail(m); return { ok: true }; } catch (e) { return { ok: false, code: e.code === 'server_not_connected' ? e.code : 'tool_error', message: String(e.response || e.message || e).slice(0, 300) }; } });
ipcMain.handle('file:put', (_, name, buf) => { fs.mkdirSync(FILES(), { recursive: true }); const ext = path.extname(String(name)).replace(/[^.\w]/g, '').slice(0, 8); const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + ext; fs.writeFileSync(path.join(FILES(), id), Buffer.from(buf)); return id; });
ipcMain.handle('file:del', (_, id) => { try { fs.unlinkSync(path.join(FILES(), path.basename(String(id)))); } catch (e) { } return true; });
ipcMain.handle('dl:save', async (_, filename, data) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), path.basename(filename)) });
  if (r.canceled || !r.filePath) return false; fs.writeFileSync(r.filePath, typeof data === 'string' ? data : Buffer.from(data)); return true;
});

const webVersion = d => { try { return +JSON.parse(fs.readFileSync(path.join(d, 'version.json'), 'utf8')).version || 0; } catch (e) { return 0; } };
async function checkUpdate(force) {
  try {
    const cur = Math.max(webVersion(U('web')), webVersion(path.join(__dirname, 'web')));
    const r = await net.fetch(UPDATE_BASE + 'version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return;
    const v = await r.json(); if (!(+v.version > cur)) return;
    const tmp = U('web-new'); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
    for (const n of ['index.html', 'shim.js']) { const x = await net.fetch(UPDATE_BASE + n + '?t=' + Date.now(), { cache: 'no-store' }); if (!x.ok) return; const t = await x.text(); if (t.length < 2000 || (n === 'index.html' && !t.includes('</html>'))) return; fs.writeFileSync(path.join(tmp, n), t); }
    fs.writeFileSync(path.join(tmp, 'version.json'), JSON.stringify({ version: +v.version }));
    fs.rmSync(U('web'), { recursive: true, force: true }); fs.renameSync(tmp, U('web'));
    if (!force && win && (!win.isVisible() || !win.isFocused())) win.webContents.reloadIgnoringCache();
  } catch (e) { }
}
ipcMain.handle('update:now', async () => { await Promise.race([checkUpdate(true), new Promise(r => setTimeout(r, 15000))]); if (win) win.webContents.reloadIgnoringCache(); return Math.max(webVersion(U('web')), webVersion(path.join(__dirname, 'web'))); });
let reloadedOnce = false;
function showWin() { if (!win) return createWin(); const wasHidden = !win.isVisible(); win.show(); win.focus(); if (wasHidden && !reloadedOnce) { reloadedOnce = true; win.webContents.reloadIgnoringCache(); } else win.webContents.invalidate(); }
function createWin() {
  win = new BrowserWindow({ width: 1440, height: 920, minWidth: 900, minHeight: 600, show: !hidden, autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'), title: "Régul'Loc", backgroundColor: '#F3F5F6',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.setMenuBarVisibility(false);
  const log = t => { try { fs.appendFileSync(U('log.txt'), new Date().toISOString() + ' ' + t + '\n'); } catch (e) { } };
  win.webContents.on('console-message', (e, lv, msg, ln, src) => { if (lv >= 2) log('console ' + msg + ' @' + src + ':' + ln); });
  win.webContents.on('did-fail-load', (e, c, d) => log('did-fail-load ' + c + ' ' + d));
  win.webContents.on('render-process-gone', (e, d) => log('render-process-gone ' + d.reason));
  win.loadURL('app://regulloc/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://regulloc/index.html')) { e.preventDefault(); openLink(url); } });
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
}
function openLink(url) {
  const m = url.match(/^app:\/\/regulloc\/_blob\/([^?#]+)/);
  if (m) shell.openPath(path.join(FILES(), path.basename(decodeURIComponent(m[1])))); else if (/^https?:/.test(url)) shell.openExternal(url);
}
app.whenReady().then(async () => {
  protocol.handle('app', req => {
    const u = new URL(req.url); let f;
    if (u.pathname.startsWith('/_blob/')) { const id = path.basename(decodeURIComponent(u.pathname.slice(7))); f = id === LOGO_ID ? path.join(__dirname, 'web', 'logo.jpg') : path.join(FILES(), id); }
    else { const n = path.basename(u.pathname) || 'index.html'; const up = path.join(U('web'), n); f = webVersion(U('web')) > webVersion(path.join(__dirname, 'web')) && fs.existsSync(up) ? up : path.join(__dirname, 'web', n); }
    return net.fetch(pathToFileURL(f).toString());
  });
  backup();
  try { if (process.platform === 'win32' && app.isPackaged) { const lnk = path.join(app.getPath('desktop'), "Régul'Loc.lnk");
    fs.mkdirSync(U(), { recursive: true }); const ico = U('icon.ico'); fs.copyFileSync(path.join(process.resourcesPath, 'icon.ico'), ico);
    shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? 'replace' : 'create', { target: EXE, cwd: path.dirname(EXE), icon: ico, iconIndex: 0, description: "Régul'Loc – Gestimmloc" }); } } catch (e) { }
  app.setLoginItemSettings({ openAtLogin: true, path: EXE, args: ['--hidden'] });
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 16, height: 16 }));
  tray.setToolTip("Régul'Loc — les relances partent automatiquement");
  tray.setContextMenu(Menu.buildFromTemplate([{ label: "Ouvrir Régul'Loc", click: showWin }, { label: 'Mettre à jour', click: async () => { await checkUpdate(true); showWin(); win.webContents.reloadIgnoringCache(); } }, { label: 'Quitter (arrête les relances automatiques)', click: () => { quitting = true; app.quit(); } }]));
  tray.on('click', showWin);
  await Promise.race([checkUpdate(true), new Promise(r => setTimeout(r, 4000))]);
  createWin();
  win.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && (i.key === 'F5' || (i.control && i.key.toLowerCase() === 'r'))) { win.webContents.reloadIgnoringCache(); e.preventDefault(); } });
  setTimeout(checkUpdate, 5000); setInterval(checkUpdate, 3 * 3600 * 1000);
});
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', e => e && e.preventDefault && e.preventDefault());
