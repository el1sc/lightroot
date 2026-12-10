'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const ini = require('./lib/ini');
const savefile = require('./lib/savefile');
const saves = require('./lib/saves');
const install = require('./lib/install');
const build = require('./lib/build');
const update = require('./lib/update');
const mods = require('./lib/mods');
const i18n = require('./lib/i18n');
const { L } = i18n;

const SCHEMAS = { de: require('./lib/schema.de.json'), en: require('./lib/schema.en.json') };
const schema = () => SCHEMAS[i18n.getLang()];

let win = null;
let config = {};
let running = { running: false, since: null };
let buildRun = null;
let downloading = false;
let gpu = null;

// ---- launcher config ----------------------------------------------------------------------------------------------

function configPath() { return path.join(app.getPath('userData'), 'config.json'); }

// Up to 1.2.1 the app was called "TotK Launcher" and kept its settings in that folder.
// Copy them over once, so language and game folder survive the rename; the old folder stays.
function adoptOldConfig() {
  if (app.commandLine.hasSwitch('user-data-dir') || fs.existsSync(configPath())) return;
  const old = path.join(app.getPath('appData'), 'TotK Launcher', 'config.json');
  try {
    fs.mkdirSync(path.dirname(configPath()), { recursive: true });
    fs.copyFileSync(old, configPath(), fs.constants.COPYFILE_EXCL);
  } catch { /* nothing to adopt */ }
}

function loadConfig() {
  adoptOldConfig();
  try { config = JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch { config = {}; }
  if (!config.install || !install.isInstall(config.install)) {
    const recent = build.recentPaths().dest;
    config.install = install.guessInstall() || (recent && install.isInstall(recent) ? recent : null);
  }
  config.folders = Array.isArray(config.folders) ? config.folders : [];
  config.setups = Array.isArray(config.setups) ? config.setups : [];
  config.lang = config.lang === 'de' || config.lang === 'en' ? config.lang : null;
  i18n.setLang(config.lang || (app.getLocale().toLowerCase().startsWith('de') ? 'de' : 'en'));
}
function saveConfig() {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 1));
}

function needInstall() {
  if (!config.install || !install.isInstall(config.install)) throw new Error(L('Kein Spielordner gewählt.', 'No game folder chosen.'));
  return config.install;
}
function needClosed() {
  if (running.running) throw new Error(L('Das Spiel läuft. Beende es zuerst.', 'The game is running. Quit it first.'));
}

// Where a new install goes unless the player picks another folder: <root>\Game, the setup next to it.
function defaultRoot() { return path.join(app.getPath('home'), 'Games', 'TotK Recomp'); }
function userDir(name, fallback) {
  try { return app.getPath(name); } catch { return path.join(app.getPath('home'), fallback); }
}
function searchRoots(extra) {
  return [userDir('downloads', 'Downloads'), userDir('desktop', 'Desktop'), defaultRoot(), ...(extra || [])];
}

// Free bytes on the drive of a folder that may not exist yet.
function freeBytes(dir) {
  let p = path.resolve(dir || '');
  for (;;) {
    try { const s = fs.statfsSync(p); return s.bavail * s.bsize; } catch { /* go up */ }
    const up = path.dirname(p);
    if (up === p) return null;
    p = up;
  }
}

// Key files an emulator keeps; only their paths, never their contents.
function keyCandidates() {
  const roaming = process.env.APPDATA || userDir('appData', path.join('AppData', 'Roaming'));
  const list = ['eden', 'yuzu', 'suyu', 'sudachi', 'citron', 'torzu', 'fritchii'].map((e) => path.join(roaming, e, 'keys', 'prod.keys'));
  list.push(path.join(roaming, 'Ryujinx', 'system', 'prod.keys'));
  return list.filter((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } });
}
function firmwareCandidates() {
  const roaming = process.env.APPDATA || userDir('appData', path.join('AppData', 'Roaming'));
  return ['eden', 'yuzu', 'suyu', 'sudachi', 'citron', 'torzu', 'fritchii']
    .map((e) => path.join(roaming, e, 'nand', 'system', 'Contents', 'registered'))
    .filter((p) => { try { return fs.readdirSync(p).length > 0; } catch { return false; } });
}

async function gpuVendor() {
  if (gpu !== null) return gpu;
  try {
    const info = await app.getGPUInfo('basic');
    const devs = (info && info.gpuDevice) || [];
    const ids = devs.map((d) => d.vendorId);
    gpu = ids.includes(0x10de) ? 'nvidia' : ids.includes(0x1002) ? 'amd' : ids.includes(0x8086) ? 'intel' : '';
  } catch { gpu = ''; }
  return gpu;
}

// ---- window -------------------------------------------------------------------------------------------------------

function createWindow() {
  win = new BrowserWindow({
    width: 1200, height: 780, minWidth: 1000, minHeight: 660,
    backgroundColor: '#0f1513',
    title: 'Lightroot',
    icon: path.join(__dirname, 'build', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0f1513', symbolColor: '#8d968e', height: 38 },
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/github\.com\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

async function pollGame() {
  const now = await install.gameRunning();
  if (now !== running.running) {
    running = { running: now, since: now ? Date.now() : null };
    send('game-status', running);
  }
}

// ---- IPC ----------------------------------------------------------------------------------------------------------

function handle(name, fn) {
  ipcMain.handle(name, async (_e, ...args) => {
    try { return { ok: true, value: await fn(...args) }; }
    catch (err) { return { ok: false, error: err && err.message ? err.message : String(err) }; }
  });
}

function state() {
  const inst = config.install;
  return {
    install: install.info(inst),
    running,
    lang: config.lang,
    uiLang: i18n.getLang(),
    schemaSource: schema().source,
    setups: build.findSetups(inst, config.setups),
    version: app.getVersion()
  };
}

handle('state', () => state());
handle('schema', () => schema());

handle('lang:set', (lang) => {
  if (lang !== 'de' && lang !== 'en') throw new Error('lang');
  config.lang = lang;
  i18n.setLang(lang);
  saveConfig();
  return state();
});

handle('install:pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: L('Spielordner von TotK Recomp wählen', 'Choose the TotK Recomp game folder'), properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  if (!install.isInstall(r.filePaths[0])) {
    throw new Error(L('In diesem Ordner liegt keine totk-install.json. Wähle den Ordner mit totk.exe.',
      'This folder has no totk-install.json. Choose the folder with totk.exe.'));
  }
  config.install = r.filePaths[0];
  saveConfig();
  return state();
});

handle('game:launch', async () => {
  const inst = needInstall();
  if (await install.gameRunning()) throw new Error(L('Das Spiel läuft bereits.', 'The game is already running.'));
  install.launch(inst);
  running = { running: true, since: Date.now() };
  send('game-status', running);
  return true;
});

handle('open', (what) => {
  const inst = needInstall();
  const map = { install: inst, log: path.join(inst, 'logs'), saves: saves.portSaveDir(inst) || path.join(inst, 'profile'),
    backups: path.join(inst, 'launcher', 'backups'), ini: path.join(inst, 'totk.ini') };
  const target = map[what];
  if (!target) throw new Error(L('Unbekanntes Ziel.', 'Unknown target.'));
  if (what === 'ini') return shell.showItemInFolder(target);
  fs.mkdirSync(target, { recursive: true });
  return shell.openPath(target);
});

handle('link', (url) => {
  if (!/^https:\/\/github\.com\/valentderah\/totk-pc-recomp\b/.test(url)) throw new Error(L('Link nicht erlaubt.', 'Link not allowed.'));
  return shell.openExternal(url);
});

handle('clipboard', (text) => { clipboard.writeText(String(text || '').slice(0, 200)); return true; });

// settings
handle('settings:read', () => {
  const inst = needInstall();
  const p = path.join(inst, 'totk.ini');
  const text = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  return { values: ini.parse(text), exists: !!text };
});

handle('settings:write', (changes) => {
  const inst = needInstall();
  needClosed();
  const p = path.join(inst, 'totk.ini');
  let text = '';
  if (fs.existsSync(p)) text = fs.readFileSync(p, 'utf8');
  else {
    const ex = path.join(inst, 'build-kit', 'totk.ini.example');
    if (fs.existsSync(ex)) text = fs.readFileSync(ex, 'utf8');
  }
  const clean = {};
  for (const [k, v] of Object.entries(changes || {})) {
    if (!/^[a-z][a-z0-9_]*$/.test(k)) throw new Error(L('Ungültiger Schlüssel: ', 'Invalid key: ') + k);
    if (v !== null && (typeof v !== 'string' || /[\r\n#;]/.test(v))) throw new Error(L('Ungültiger Wert für ', 'Invalid value for ') + k);
    clean[k] = v === null ? null : v.trim();
  }
  const dir = path.join(inst, 'launcher', 'ini-backups');
  fs.mkdirSync(dir, { recursive: true });
  if (text) fs.writeFileSync(path.join(dir, `totk.ini.${saves.stamp()}`), text);
  // keep the last 20 copies
  const old = fs.readdirSync(dir).filter((n) => n.startsWith('totk.ini.')).sort();
  old.slice(0, Math.max(0, old.length - 20)).forEach((n) => fs.rmSync(path.join(dir, n), { force: true }));
  const out = ini.apply(text, clean, schema());
  fs.writeFileSync(p + '.tmp', out);
  fs.renameSync(p + '.tmp', p);
  return ini.parse(out);
});

// saves
handle('saves:port', () => {
  const inst = needInstall();
  const dir = saves.liveSaveDir(inst);
  return { dir, slots: dir ? savefile.readSet(dir, true) : [] };
});

handle('saves:sources', () => {
  const list = saves.emulatorSources().map(saves.describeSource);
  for (const f of config.folders) {
    if (!fs.existsSync(f.dir)) continue;
    list.push(saves.describeSource({ id: 'folder:' + f.dir, emulator: f.label || path.basename(f.dir), kind: 'folder', dir: f.dir, writable: true }));
  }
  return list.filter((s) => s.slots.length || s.kind === 'emulator');
});

handle('saves:addFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: L('Ordner mit TotK-Spielständen wählen', 'Choose a folder with TotK saves'), properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const sets = saves.findSaveSets(r.filePaths[0]);
  if (!sets.length) {
    throw new Error(L('In diesem Ordner liegen keine TotK-Spielstände (slot_00 mit progress.sav).',
      'This folder has no TotK saves (slot_00 with progress.sav).'));
  }
  for (const dir of sets) {
    if (!config.folders.some((f) => f.dir.toLowerCase() === dir.toLowerCase())) {
      config.folders.push({ dir, label: path.basename(path.dirname(dir)) + '\\' + path.basename(dir) });
    }
  }
  saveConfig();
  return sets.length;
});

handle('saves:removeFolder', (dir) => {
  config.folders = config.folders.filter((f) => f.dir !== dir);
  saveConfig();
  return true;
});

handle('saves:import', (fromDir, names, label) => {
  const inst = needInstall();
  needClosed();
  return saves.importSlots(inst, fromDir, names, label);
});

handle('saves:export', async (toDir, names, label) => {
  const inst = needInstall();
  needClosed();
  const busy = await install.runningImages(saves.EMULATOR_PROCESSES);
  if (busy.length) {
    throw new Error(L(`${busy.join(', ')} läuft noch. Schließe den Emulator vor dem Export.`,
      `${busy.join(', ')} is still running. Close the emulator before the export.`));
  }
  return saves.exportSlots(inst, toDir, names, label);
});

handle('saves:backups', () => saves.listBackups(needInstall()));
handle('saves:restore', (id) => { needClosed(); return saves.restoreBackup(needInstall(), id); });
handle('saves:openDir', (dir) => {
  const known = [saves.portSaveDir(needInstall()), saves.liveSaveDir(needInstall()), ...saves.emulatorSources().map((s) => s.dir), ...config.folders.map((f) => f.dir)];
  if (!known.includes(dir)) throw new Error(L('Ordner unbekannt.', 'Unknown folder.'));
  return shell.openPath(dir);
});

// build
handle('build:info', () => {
  const inst = config.install;
  const setups = build.findSetups(inst, config.setups, searchRoots());
  const setup = setups[0] || null;
  return { setups, catalog: setup ? build.catalog(setup.dir, i18n.getLang()) : {}, recent: build.recentPaths(), running: !!buildRun };
});

handle('build:pickSetup', async () => {
  const r = await dialog.showOpenDialog(win, { title: L('Setup-Ordner (TotK-Setup-…-windows) wählen', 'Choose the setup folder (TotK-Setup-…-windows)'), properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const found = build.findSetups(null, [r.filePaths[0]], [r.filePaths[0]]);
  if (!found.length) {
    throw new Error(L('Dieser Ordner ist kein Setup von TotK Recomp (python\\python.exe und installer\\ fehlen).',
      'This folder is not a TotK Recomp setup (python\\python.exe and installer\\ are missing).'));
  }
  if (!config.setups.includes(found[0].dir)) config.setups.push(found[0].dir);
  saveConfig();
  return found[0];
});

handle('build:pickFile', async (kind) => {
  const filters = {
    base: [{ name: L('Hauptspiel 1.0.0', 'Base game 1.0.0'), extensions: ['xci', 'nsp', 'xcz', 'nsz'] }],
    update: [{ name: 'Update', extensions: ['nsp', 'nsz'] }],
    keys: [{ name: 'prod.keys', extensions: ['keys'] }]
  };
  const titles = {
    base: L('Hauptspiel 1.0.0 wählen', 'Choose the base game 1.0.0'), update: L('Update wählen', 'Choose the update'),
    keys: L('prod.keys wählen', 'Choose prod.keys'), firmware: L('Firmware-Ordner wählen', 'Choose the firmware folder'),
    dest: L('Spielordner wählen', 'Choose the game folder'), root: L('Ort für den Port wählen', 'Choose where the port goes')
  };
  const props = ['firmware', 'dest', 'root'].includes(kind) ? ['openDirectory'] : ['openFile'];
  const r = await dialog.showOpenDialog(win, { title: titles[kind], properties: props, filters: filters[kind] });
  return r.canceled ? null : r.filePaths[0];
});

handle('build:start', (setupDir, form) => {
  if (buildRun) throw new Error(L('Es läuft schon ein Build.', 'A build is already running.'));
  needClosed();
  if (!build.isSetup(setupDir)) throw new Error(L('Setup-Ordner ungültig.', 'Invalid setup folder.'));
  if (!form || !form.dest) throw new Error(L('Spielordner fehlt.', 'Game folder missing.'));
  if (!config.setups.includes(setupDir)) { config.setups.push(setupDir); saveConfig(); }
  buildRun = new build.BuildRun(setupDir, form);
  buildRun.on('event', (e) => send('build-event', e));
  buildRun.on('log', (l) => send('build-log', l));
  buildRun.on('exit', (code) => {
    buildRun = null;
    if (form.dest && install.isInstall(form.dest)) { config.install = form.dest; saveConfig(); }
    send('build-exit', { code });
  });
  buildRun.start();
  return true;
});

handle('build:cancel', () => { if (buildRun) buildRun.cancel(); return true; });
handle('build:catalog', (setupDir) => (build.isSetup(setupDir || '') ? build.catalog(setupDir, i18n.getLang()) : {}));

// first start: what is already on this PC
handle('setup:scan', async (root) => {
  root = root || defaultRoot();
  const setups = build.findSetups(config.install, config.setups, searchRoots([root]));
  return {
    root,
    defaultRoot: defaultRoot(),
    free: freeBytes(root),
    setups,
    catalog: setups[0] ? build.catalog(setups[0].dir, i18n.getLang()) : {},
    zips: build.findSetupZips(searchRoots([root])),
    keys: keyCandidates(),
    firmware: firmwareCandidates(),
    recent: build.recentPaths(),
    gpu: await gpuVendor(),
    running: !!buildRun
  };
});

handle('setup:space', (dir) => freeBytes(dir));

handle('setup:unzip', async (zip, root) => {
  if (!/TotK-Setup-.+-windows\.zip$/i.test(zip || '') || !fs.existsSync(zip)) throw new Error(L('Archiv nicht gefunden.', 'Archive not found.'));
  const dir = await update.extract(zip, root || path.dirname(zip));
  if (!config.setups.includes(dir)) config.setups.push(dir);
  saveConfig();
  return dir;
});

// map stamps: the renderer reads a slot, plans with the map marker's code and sends the changed file back
handle('map:read', (slot) => fs.readFileSync(saves.progressFile(needInstall(), slot)));
handle('map:write', (slot, bytes) => {
  const inst = needInstall();
  needClosed();
  return saves.writeProgress(inst, slot, bytes, L('vor Kartenstempeln', 'before map stamps'));
});

// mods
function iniValues(inst) {
  const p = path.join(inst, 'totk.ini');
  return fs.existsSync(p) ? ini.parse(fs.readFileSync(p, 'utf8')) : {};
}
function modsHere() {
  const inst = needInstall();
  return { inst, dest: mods.modsDir(inst, iniValues(inst)) };
}
const staged = new Map();   // id -> unpacked archive or folder waiting for the player's pick
let stagedId = 0;
function dropStaged(id) {
  const s = staged.get(id);
  staged.delete(id);
  if (s && s.work) fs.rmSync(s.work, { recursive: true, force: true });
}
function candidate(c) {
  const i = c.info;
  return { rel: c.rel, name: c.name, files: i.files, bytes: i.bytes, patches: i.patches, plugins: i.plugins, cheats: i.cheats, notes: i.notes };
}

// Unpacks or reads a source: one mod in it is installed at once, several wait for the player's pick.
async function addSource(source) {
  const { inst, dest } = modsHere();
  const work = path.join(inst, 'launcher', 'tmp');
  if (!staged.size) fs.rmSync(work, { recursive: true, force: true });   // left over from an earlier run
  const st = await mods.stage(source, work);
  if (!st.candidates.length) {
    if (st.work) fs.rmSync(st.work, { recursive: true, force: true });
    throw new Error(L('Darin liegt kein Mod: kein Ordner romfs, exefs oder cheats gefunden.', 'No mod in there: no romfs, exefs or cheats folder found.'));
  }
  if (st.candidates.length === 1) {
    try { return { installed: mods.installStaged(st, [st.candidates[0].rel], dest) }; }
    finally { if (st.work) fs.rmSync(st.work, { recursive: true, force: true }); }
  }
  const id = String(++stagedId);
  staged.set(id, st);
  return { pending: id, source: path.basename(source), candidates: st.candidates.map(candidate) };
}

handle('mods:list', () => {
  const inst = needInstall();
  const values = iniValues(inst);
  const own = mods.list(inst, values);
  const names = new Set(own.mods.map((m) => m.name.toLowerCase()));
  const emulator = mods.emulatorMods().map((m) => ({ ...m, present: names.has(mods.safeName(m.name).toLowerCase()) }));
  return { ...own, emulator };
});

handle('mods:open', () => {
  const { dest } = modsHere();
  fs.mkdirSync(dest, { recursive: true });
  return shell.openPath(dest);
});

handle('mods:add', async (kind) => {
  const archive = kind === 'archive';
  const r = await dialog.showOpenDialog(win, {
    title: archive ? L('Mod-Archiv wählen', 'Choose a mod archive') : L('Mod-Ordner wählen', 'Choose a mod folder'),
    properties: [archive ? 'openFile' : 'openDirectory'],
    filters: archive ? [{ name: L('Archive', 'Archives'), extensions: ['zip', '7z', 'rar'] }] : undefined
  });
  if (r.canceled || !r.filePaths[0]) return null;
  return addSource(r.filePaths[0]);
});

handle('mods:addPath', (p) => {
  let st;
  try { st = fs.statSync(p); } catch { throw new Error(L('Datei nicht gefunden.', 'File not found.')); }
  if (st.isFile() && !/\.(zip|7z|rar)$/i.test(p)) throw new Error(L('Nur ZIP, 7z, RAR oder Ordner.', 'Only ZIP, 7z, RAR or folders.'));
  return addSource(p);
});

handle('mods:installPicked', (id, rels) => {
  const st = staged.get(id);
  if (!st) throw new Error(L('Die Auswahl ist abgelaufen. Füge den Mod noch einmal hinzu.', 'The choice expired. Add the mod again.'));
  const { dest } = modsHere();
  try { return { installed: mods.installStaged(st, Array.isArray(rels) ? rels : [], dest) }; }
  finally { dropStaged(id); }
});

handle('mods:cancelPending', (id) => { dropStaged(id); return true; });

handle('mods:import', (emuDir) => {
  if (!mods.emulatorMods().some((m) => m.dir === emuDir)) throw new Error(L('Diesen Emulator-Mod gibt es nicht mehr.', 'This emulator mod is gone.'));
  return addSource(emuDir);
});

// A mod folder directly inside the mods folder, never anything else.
function modPath(name) {
  const { dest } = modsHere();
  const p = path.join(dest, String(name || ''));
  if (!name || path.dirname(p) !== path.resolve(dest) || !fs.existsSync(p)) throw new Error(L('Mod nicht gefunden.', 'Mod not found.'));
  return p;
}

handle('mods:remove', async (name) => {
  needClosed();
  await shell.trashItem(modPath(name));
  return true;
});

handle('mods:fixNested', (name) => { needClosed(); mods.fixNested(modPath(name)); return true; });
handle('mods:openOne', (name) => shell.openPath(modPath(name)));

// updates
handle('update:check', () => {
  const i = install.info(config.install);
  return update.check(i.ok ? i.release : null);
});

// Downloads the newest setup next to the install, or into destDir on first start.
handle('update:download', async (destDir) => {
  if (downloading) throw new Error(L('Der Download läuft schon.', 'The download is already running.'));
  const parent = destDir || path.dirname(needInstall());
  const i = install.info(config.install);
  const info = await update.check(i.ok ? i.release : null);
  if (!info.asset) throw new Error(L('Dieses Release hat kein Windows-Setup.', 'This release has no Windows setup.'));
  downloading = true;
  try {
    const zip = await update.download(info.asset, parent, (done, total) => send('update-progress', { done, total }));
    send('update-progress', { done: 1, total: 1, phase: 'extract' });
    const dir = await update.extract(zip);
    fs.rmSync(zip, { force: true });
    if (!config.setups.includes(dir)) config.setups.push(dir);
    saveConfig();
    return { dir, version: info.version };
  } finally {
    downloading = false;
  }
});

// ---- app ----------------------------------------------------------------------------------------------------------

// TOTK_LAUNCHER_SHOTS=<folder>: screenshots of every page, then quit (development only)
async function shots(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(3500);
  const pages = (process.env.TOTK_LAUNCHER_PAGES || 'home|settings|saves|build').split('|');
  for (const [n, p] of pages.entries()) {
    const at = p.indexOf(':');
    const name = at < 0 ? p : p.slice(0, at), extra = at < 0 ? '' : p.slice(at + 1);
    if (name !== '-') await win.webContents.executeJavaScript(`go(${JSON.stringify(name)})`);
    if (extra) await win.webContents.executeJavaScript(extra);
    await wait(2200);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, `${n}-${name === '-' ? 'step' : name}.png`), img.toPNG());
  }
  app.quit();
}

app.whenReady().then(() => {
  loadConfig();
  createWindow();
  pollGame();
  setInterval(pollGame, 3000);
  if (process.env.TOTK_LAUNCHER_SHOTS) {
    win.webContents.on('console-message', (_e, level, message, line, source) => console.log('[renderer ' + level + '] ' + message + ' (' + source + ':' + line + ')'));
    win.webContents.once('did-finish-load', () => shots(process.env.TOTK_LAUNCHER_SHOTS));
  }
});

app.on('window-all-closed', () => {
  if (buildRun) buildRun.cancel();
  app.quit();
});
