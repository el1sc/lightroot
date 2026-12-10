'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

async function call(name, ...args) {
  const r = await ipcRenderer.invoke(name, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

function on(channel) {
  return (fn) => {
    const h = (_e, payload) => fn(payload);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  };
}

contextBridge.exposeInMainWorld('api', {
  state: () => call('state'),
  schema: () => call('schema'),
  setLang: (lang) => call('lang:set', lang),
  pickInstall: () => call('install:pick'),
  launch: () => call('game:launch'),
  open: (what) => call('open', what),
  link: (url) => call('link', url),
  copyText: (text) => call('clipboard', text),
  onGameStatus: on('game-status'),

  readSettings: () => call('settings:read'),
  writeSettings: (changes) => call('settings:write', changes),

  portSaves: () => call('saves:port'),
  saveSources: () => call('saves:sources'),
  addSaveFolder: () => call('saves:addFolder'),
  removeSaveFolder: (dir) => call('saves:removeFolder', dir),
  importSaves: (fromDir, names, label) => call('saves:import', fromDir, names, label),
  exportSaves: (toDir, names, label) => call('saves:export', toDir, names, label),
  backups: () => call('saves:backups'),
  restoreBackup: (id) => call('saves:restore', id),
  openSaveDir: (dir) => call('saves:openDir', dir),

  buildInfo: () => call('build:info'),
  pickSetup: () => call('build:pickSetup'),
  pickFile: (kind) => call('build:pickFile', kind),
  startBuild: (setupDir, form) => call('build:start', setupDir, form),
  cancelBuild: () => call('build:cancel'),
  buildCatalog: (setupDir) => call('build:catalog', setupDir),
  onBuildEvent: on('build-event'),
  onBuildLog: on('build-log'),
  onBuildExit: on('build-exit'),

  setupScan: (root) => call('setup:scan', root),
  setupSpace: (dir) => call('setup:space', dir),
  setupUnzip: (zip, root) => call('setup:unzip', zip, root),

  readProgress: (slot) => call('map:read', slot),
  writeProgress: (slot, bytes) => call('map:write', slot, bytes),

  listMods: () => call('mods:list'),
  openMods: () => call('mods:open'),
  addMod: (kind) => call('mods:add', kind),
  addModPath: (p) => call('mods:addPath', p),
  installPicked: (id, rels) => call('mods:installPicked', id, rels),
  cancelPending: (id) => call('mods:cancelPending', id),
  importMod: (dir) => call('mods:import', dir),
  removeMod: (name) => call('mods:remove', name),
  fixNestedMod: (name) => call('mods:fixNested', name),
  openMod: (name) => call('mods:openOne', name),
  pathForFile: (file) => webUtils.getPathForFile(file),

  checkUpdate: () => call('update:check'),
  downloadUpdate: (destDir) => call('update:download', destDir),
  onUpdateProgress: on('update-progress')
});
