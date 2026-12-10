'use strict';
// Save sources (Switch emulators, any folder), the port's own saves, import, export, backups and restore.
// Every change to a save folder copies it to <install>\launcher\backups first.

const fs = require('fs');
const path = require('path');
const { readSet, versionOf } = require('./savefile');
const { L } = require('./i18n');

const TITLE_ID = '0100F2C0115B6000';
// yuzu and its forks keep saves under %APPDATA%\<name>\nand\user\save\0000000000000000\<user>\<title>
const YUZU_FAMILY = [
  ['eden', 'Eden'], ['yuzu', 'yuzu'], ['suyu', 'suyu'], ['sudachi', 'Sudachi'], ['citron', 'Citron'],
  ['torzu', 'Torzu'], ['fritchii', 'Fritchii']
];
const EMULATOR_PROCESSES = ['eden', 'yuzu', 'suyu', 'sudachi', 'citron', 'torzu', 'Ryujinx', 'fritchii'];

function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }
function dirs(p) {
  try { return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); }
  catch { return []; }
}

function stamp(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
}

// ---- where saves are ------------------------------------------------------------------------------------------------

function portSaveDir(install) {
  const root = path.join(install, 'profile', 'save');
  const accounts = dirs(root).filter((n) => /^[0-9a-f]{32}$/i.test(n));
  if (accounts.length === 1) return path.join(root, accounts[0]);
  if (accounts.length > 1) {
    // the account with the newest slot
    let best = null, bestTime = -1;
    for (const a of accounts) {
      for (const s of dirs(path.join(root, a)).filter((n) => /^slot_/i.test(n))) {
        try {
          const t = fs.statSync(path.join(root, a, s, 'progress.sav')).mtimeMs;
          if (t > bestTime) { bestTime = t; best = a; }
        } catch { /* empty slot */ }
      }
    }
    return path.join(root, best || accounts[0]);
  }
  return null;
}

// The port's newest save. A finished commit Windows did not let it swap in yet (profile\save-tx\ready-<n>, the highest
// n) is newer than profile\save\<uid>, and the next start swaps it in (runtime/fs_host.c, save transactions); reading
// or changing save\<uid> then would show an old state or lose the change.
function liveSaveDir(install) {
  const tx = path.join(install, 'profile', 'save-tx');
  const ready = dirs(tx).map((n) => /^ready-(\d+)$/.exec(n)).filter(Boolean).sort((a, b) => Number(b[1]) - Number(a[1]));
  return ready.length ? path.join(tx, ready[0][0]) : portSaveDir(install);
}

// Folders below root (depth-limited) that hold TotK slot_* folders.
function findSaveSets(root, maxDepth = 7) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth || found.length > 20) return;
    const names = dirs(dir);
    if (names.some((n) => /^slot_\d+$/i.test(n)) && readSet(dir, false).length) { found.push(dir); return; }
    for (const n of names) {
      if (/^(node_modules|\.git|shader|cache|load|dump|screenshots|sdmc|keys|nand\\system)$/i.test(n)) continue;
      walk(path.join(dir, n), depth + 1);
    }
  };
  walk(root, 0);
  return found;
}

function emulatorSources() {
  const appdata = process.env.APPDATA || '';
  const out = [];
  for (const [folder, label] of YUZU_FAMILY) {
    const base = path.join(appdata, folder, 'nand', 'user', 'save', '0000000000000000');
    for (const user of dirs(base)) {
      const dir = path.join(base, user, TITLE_ID);
      if (isDir(dir)) out.push({ id: `${folder}:${user}`, emulator: label, kind: 'emulator', dir, writable: true });
    }
  }
  // Ryujinx and Ryubing: bis\user\save\<n>\0, the title found by the folder's contents
  const ryu = path.join(appdata, 'Ryujinx', 'bis', 'user', 'save');
  for (const n of dirs(ryu)) {
    const dir = path.join(ryu, n, '0');
    if (isDir(dir) && readSet(dir, false).length) out.push({ id: `ryujinx:${n}`, emulator: 'Ryujinx', kind: 'emulator', dir, writable: true });
  }
  return out;
}

function describeSource(src) {
  return { ...src, slots: readSet(src.dir, true) };
}

function folderSources(root) {
  return findSaveSets(root).map((dir, i) => ({ id: `folder:${i}:${dir}`, emulator: 'Ordner', kind: 'folder', dir, writable: true }));
}

// ---- backups --------------------------------------------------------------------------------------------------------

function backupsDir(install) { return path.join(install, 'launcher', 'backups'); }

function backupPort(install, label) {
  const dir = path.join(backupsDir(install), `${stamp()} ${label}`);
  fs.mkdirSync(dir, { recursive: true });
  const prof = path.join(install, 'profile');
  for (const name of ['save', 'save-tx']) {
    const src = path.join(prof, name);
    if (isDir(src)) fs.cpSync(src, path.join(dir, name), { recursive: true });
  }
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ type: 'port', label, created: Date.now() }, null, 1));
  return dir;
}

function backupFolder(install, label, target) {
  const dir = path.join(backupsDir(install), `${stamp()} ${label}`);
  fs.mkdirSync(dir, { recursive: true });
  if (isDir(target)) fs.cpSync(target, path.join(dir, 'slots'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ type: 'folder', label, target, created: Date.now() }, null, 1));
  return dir;
}

function listBackups(install) {
  const root = backupsDir(install);
  return dirs(root).map((n) => {
    const dir = path.join(root, n);
    let meta = {};
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch { /* old or foreign */ }
    let slots = [];
    if (meta.type === 'port') {
      const acc = dirs(path.join(dir, 'save')).find((a) => /^[0-9a-f]{32}$/i.test(a));
      if (acc) slots = readSet(path.join(dir, 'save', acc), false);
    } else if (meta.type === 'folder') {
      slots = readSet(path.join(dir, 'slots'), false);
    }
    return { id: n, dir, type: meta.type || 'unknown', label: meta.label || n, target: meta.target || null,
      created: meta.created || 0, slots: slots.map((s) => ({ name: s.name, version: s.version, playtime: s.playtime, modified: s.modified })) };
  }).sort((a, b) => b.created - a.created);
}

// ---- changes --------------------------------------------------------------------------------------------------------

function copySlots(fromDir, toDir, names) {
  fs.mkdirSync(toDir, { recursive: true });
  const done = [];
  for (const n of names) {
    const src = path.join(fromDir, n);
    if (!isDir(src)) continue;
    const dst = path.join(toDir, n);
    fs.rmSync(dst, { recursive: true, force: true });
    fs.cpSync(src, dst, { recursive: true });
    done.push(n);
  }
  return done;
}

// Copies slots of another save folder into the port. The port's saves and its working copy go to a backup first;
// the working copy (profile\save-tx\work) is then dropped so the game reads the imported slots.
function importSlots(install, fromDir, names, label) {
  const dest = liveSaveDir(install);
  if (!dest) throw new Error(L('Kein Konto-Ordner unter profile\\save. Starte das Spiel einmal, dann geht der Import.',
    'No account folder under profile\\save yet. Start the game once, then import.'));
  const backup = backupPort(install, label ? L(`vor Import aus ${label}`, `before import from ${label}`) : L('vor Import', 'before import'));
  const copied = copySlots(fromDir, dest, names);
  fs.rmSync(path.join(install, 'profile', 'save-tx', 'work'), { recursive: true, force: true });
  return { copied, backup, dest };
}

// Copies the port's slots into an emulator's save folder, after a backup of that folder.
function exportSlots(install, toDir, names, label) {
  const from = liveSaveDir(install);
  if (!from) throw new Error(L('Der Port hat noch keine Spielstände.', 'The port has no saves yet.'));
  const backup = backupFolder(install, L(`vor Export nach ${label || 'Ordner'}`, `before export to ${label || 'folder'}`), toDir);
  const copied = copySlots(from, toDir, names);
  return { copied, backup };
}

// progress.sav of one slot in the port's newest save.
function progressFile(install, slot) {
  if (!/^slot_\d{2}$/.test(String(slot))) throw new Error(L('Ungültiger Slot.', 'Invalid slot.'));
  const dir = liveSaveDir(install);
  const file = dir && path.join(dir, slot, 'progress.sav');
  if (!file || !fs.existsSync(file)) throw new Error(L('Diesen Spielstand gibt es nicht mehr.', 'This save is gone.'));
  return file;
}

// Replaces one slot's progress.sav with a changed copy of itself (map stamps): same size and version only, after a
// backup of the port's saves; the file keeps its time, so the slot stays where it was in the list.
function writeProgress(install, slot, bytes, label) {
  const file = progressFile(install, slot);
  const old = fs.readFileSync(file);
  const buf = Buffer.from(bytes.buffer ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : bytes);
  const vo = versionOf(old), vn = buf.length >= 8 ? versionOf(buf) : null;
  if (buf.length !== old.length || !vo || !vn || vo.id === 'unknown' || vn.id !== vo.id) {
    throw new Error(L('Die geänderte Datei passt nicht zum Spielstand. Nichts wurde geschrieben.', 'The changed file does not match the save. Nothing was written.'));
  }
  const backup = backupPort(install, label);
  const st = fs.statSync(file);
  fs.writeFileSync(file + '.tmp', buf);
  fs.renameSync(file + '.tmp', file);
  fs.utimesSync(file, st.atimeMs / 1000, st.mtimeMs / 1000);
  fs.rmSync(path.join(install, 'profile', 'save-tx', 'work'), { recursive: true, force: true });
  return { backup };
}

function restoreBackup(install, id) {
  const b = listBackups(install).find((x) => x.id === id);
  if (!b) throw new Error(L('Backup nicht gefunden.', 'Backup not found.'));
  if (b.type === 'port') {
    const safety = backupPort(install, L('vor Wiederherstellung', 'before restore'));
    const prof = path.join(install, 'profile');
    for (const name of ['save', 'save-tx']) {
      const dst = path.join(prof, name);
      const src = path.join(b.dir, name);
      if (name === 'save-tx' && !isDir(src)) { fs.rmSync(path.join(dst, 'work'), { recursive: true, force: true }); continue; }
      fs.rmSync(dst, { recursive: true, force: true });
      fs.cpSync(src, dst, { recursive: true });
    }
    return { restored: b.id, safety };
  }
  if (b.type === 'folder' && b.target) {
    const safety = backupFolder(install, L('vor Wiederherstellung', 'before restore'), b.target);
    fs.rmSync(b.target, { recursive: true, force: true });
    fs.cpSync(path.join(b.dir, 'slots'), b.target, { recursive: true });
    return { restored: b.id, safety };
  }
  throw new Error(L('Dieses Backup kann nicht automatisch zurückgespielt werden.', 'This backup cannot be restored automatically.'));
}

module.exports = {
  TITLE_ID, EMULATOR_PROCESSES, portSaveDir, liveSaveDir, progressFile, writeProgress, emulatorSources, folderSources, describeSource, findSaveSets,
  listBackups, importSlots, exportSlots, restoreBackup, backupPort, stamp
};
