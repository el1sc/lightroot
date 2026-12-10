'use strict';
// The port's mods folder (docs/mods.md, runtime/mods.c): one subfolder per mod, its romfs, exefs and cheats folders
// directly inside or under atmosphere/contents/<title>, contents/<title> or <title>. Order and switches are totk.ini
// keys under [mods]: mods_order (names top first, separated by |), mods_disabled, mods_no_code. A folder the order does
// not name goes below the named ones, by name. Installing, importing and removing happen here; the order is written by
// settings:write like any other key.

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { L } = require('./i18n');
const { TAR } = require('./update');

const TITLE = '0100F2C0115B6000';
const PARTS = { romfs: ['romfs', 'romfslite'], exefs: ['exefs'], cheats: ['cheats'] };
const FORMS = ['', `atmosphere/contents/${TITLE}/`, `contents/${TITLE}/`, `${TITLE}/`];
const YUZU_FAMILY = ['eden', 'yuzu', 'suyu', 'sudachi', 'citron', 'torzu', 'fritchii'];
const EMU_NAMES = { eden: 'Eden', yuzu: 'yuzu', suyu: 'suyu', sudachi: 'Sudachi', citron: 'Citron', torzu: 'Torzu', fritchii: 'Fritchii', ryujinx: 'Ryujinx' };
// mods made to raise an emulator's frame rate or resolution; the port has both in its settings
const EMU_PERF = /ultra\s*cam|optimi[sz]er|\bd?fps\b|\d+\s*fps|dynamic\s*fps|resolution|\b(720|900|1080|1440|2160)p\b|\b[48]k\s*res/i;

function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }
function dirents(p) { try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; } }

function modsDir(install, values) {
  const own = values && values.mods_dir;
  return own ? path.resolve(install, own) : path.join(install, 'mods');
}

// The folders a mod's parts sit in.
function partDirs(dir) {
  const out = { romfs: null, exefs: null, cheats: null, patches: [] };
  for (const [part, names] of Object.entries(PARTS)) {
    for (const form of FORMS) {
      const hit = names.map((n) => path.join(dir, form, n)).find(isDir);
      if (hit) { out[part] = hit; break; }
    }
  }
  const ep = path.join(dir, 'atmosphere', 'exefs_patches');
  for (const d of dirents(ep)) if (d.isDirectory()) out.patches.push(path.join(ep, d.name));
  return out;
}
const hasParts = (p) => !!(p.romfs || p.exefs || p.cheats || p.patches.length);

function walk(dir, fn) {
  for (const d of dirents(dir)) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walk(p, fn);
    else if (d.isFile()) fn(p, d.name);
  }
}

// UltraCam's plugin names itself in its binary; the port's rebuild refuses it (docs/mods.md).
function isUltraCam(file) {
  try {
    if (fs.statSync(file).size > 64 * 1024 * 1024) return false;
    return fs.readFileSync(file).includes('UltraCam', 0, 'latin1');
  } catch { return false; }
}

// What one mod folder holds, and what of it needs a word.
function scanMod(dir) {
  const name = path.basename(dir);
  const parts = partDirs(dir);
  const info = { name, dir, files: 0, bytes: 0, patches: 0, plugins: 0, ultracam: false, main: false, cheats: 0, notes: [] };
  if (parts.romfs) walk(parts.romfs, (p) => { info.files++; try { info.bytes += fs.statSync(p).size; } catch { /* gone */ } });
  for (const d of [parts.exefs, ...parts.patches].filter(Boolean)) {
    for (const e of dirents(d)) {
      if (!e.isFile()) continue;
      if (/\.(ips|pchtxt)$/i.test(e.name)) info.patches++;
      else if (/^subsdk\d+$/i.test(e.name)) { info.plugins++; if (!info.ultracam) info.ultracam = isUltraCam(path.join(d, e.name)); }
      else if (/^main$/i.test(e.name)) info.main = true;
    }
  }
  if (parts.cheats) walk(parts.cheats, (_p, n) => { if (/\.txt$/i.test(n)) info.cheats++; });
  if (!hasParts(parts)) {
    const subs = dirents(dir).filter((d) => d.isDirectory());
    const inner = subs.length === 1 && hasParts(partDirs(path.join(dir, subs[0].name))) ? subs[0].name : null;
    info.notes.push(inner ? { id: 'nested', inner } : { id: 'empty' });
  }
  if (/[|#;]/.test(name)) info.notes.push({ id: 'badName' });
  if (info.ultracam || /ultra\s*cam/i.test(name)) info.notes.push({ id: 'ultracam' });
  else if (EMU_PERF.test(name)) info.notes.push({ id: 'emuPerf' });
  if (info.main) info.notes.push({ id: 'main' });
  else if (info.plugins) info.notes.push({ id: 'plugin' });
  if (info.patches) info.notes.push({ id: 'patches' });
  return info;
}

function listPos(list, name) { const i = list.indexOf(name); return i < 0 ? Infinity : i; }
function splitList(v) { return (v || '').split('|').map((s) => s.trim()).filter(Boolean); }

// The mods in the port's order, with their switches.
function list(install, values) {
  const dir = modsDir(install, values);
  const order = splitList(values.mods_order);
  const disabled = new Set(splitList(values.mods_disabled));
  const noCode = new Set(splitList(values.mods_no_code));
  const mods = dirents(dir).filter((d) => d.isDirectory()).map((d) => scanMod(path.join(dir, d.name)));
  mods.sort((a, b) => {
    const pa = listPos(order, a.name), pb = listPos(order, b.name);
    if (pa !== pb) return pa - pb;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  for (const m of mods) { m.enabled = !disabled.has(m.name); m.noCode = noCode.has(m.name); }
  return { dir, exists: isDir(dir), mods };
}

// Mod folders of the emulators on this PC.
function emulatorMods() {
  const roaming = process.env.APPDATA || '';
  const out = [];
  const add = (emu, base) => {
    for (const d of dirents(base)) {
      if (!d.isDirectory()) continue;
      const m = scanMod(path.join(base, d.name));
      out.push({ ...m, emulator: EMU_NAMES[emu] || emu });
    }
  };
  for (const emu of YUZU_FAMILY) add(emu, path.join(roaming, emu, 'load', TITLE));
  add('ryujinx', path.join(roaming, 'Ryujinx', 'mods', 'contents', TITLE.toLowerCase()));
  return out;
}

// A folder name the port's lists and totk.ini can hold.
function safeName(wanted) {
  const base = String(wanted || 'Mod').replace(/[|#;<>:"/\\?*]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '') || 'Mod';
  return /^(romfs|romfslite|exefs|cheats|atmosphere|contents)$/i.test(base) ? 'Mod' : base;
}
// ... and not taken yet in dest.
function freeName(dest, wanted) {
  const base = safeName(wanted);
  let name = base;
  for (let i = 2; fs.existsSync(path.join(dest, name)); i++) name = `${base} (${i})`;
  return name;
}

// Folders below root that are mods: they hold parts themselves; their own subfolders are not searched further.
function findModRoots(root, depth = 4) {
  if (hasParts(partDirs(root))) return [root];
  if (depth <= 0) return [];
  const out = [];
  for (const d of dirents(root)) {
    if (d.isDirectory() && !/^(__MACOSX|\.)/.test(d.name)) out.push(...findModRoots(path.join(root, d.name), depth - 1));
  }
  return out;
}

function moveDir(from, to) {
  try { fs.renameSync(from, to); } catch {
    fs.cpSync(from, to, { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

function extractArchive(file, into) {
  fs.mkdirSync(into, { recursive: true });
  return new Promise((resolve, reject) => {
    execFile(TAR, ['-xf', file, '-C', into], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err) => {
      if (err) reject(new Error(L(`Das Archiv ließ sich nicht entpacken (${path.basename(file)}). ZIP und 7z gehen, RAR nicht immer: dann von Hand entpacken und den Ordner hinzufügen.`,
        `The archive could not be unpacked (${path.basename(file)}). ZIP and 7z work, RAR not always: unpack it by hand and add the folder.`)));
      else resolve(into);
    });
  });
}

// An archive or folder, unpacked into a work folder, with the mods found in it.
// Returns { work, candidates: [{ rel, name, info }] }; the caller installs some of them and removes the work folder.
async function stage(source, workRoot) {
  const work = path.join(workRoot, `stage-${Date.now()}`);
  const isArchive = fs.statSync(source).isFile();
  if (isArchive) {
    try { await extractArchive(source, work); } catch (e) { fs.rmSync(work, { recursive: true, force: true }); throw e; }
  }
  const root = isArchive ? work : source;
  const roots = findModRoots(root);
  const fallback = path.basename(source).replace(/\.(zip|7z|rar|tar|gz)$/i, '');
  const candidates = roots.map((r) => {
    const rel = path.relative(root, r);
    // a mod at the archive's top takes the archive's name, one in a folder that folder's name
    const name = rel ? path.basename(r) : fallback;
    return { rel, name, info: scanMod(r) };
  });
  return { work: isArchive ? work : null, root, candidates };
}

// Copies or moves the chosen candidates into the mods folder. Returns the new folder names.
function installStaged(staged, rels, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const names = [];
  for (const rel of rels) {
    const c = staged.candidates.find((x) => x.rel === rel);
    if (!c) continue;
    const name = freeName(dest, c.name);
    const from = rel ? path.join(staged.root, rel) : staged.root;
    if (staged.work) moveDir(from, path.join(dest, name));
    else fs.cpSync(from, path.join(dest, name), { recursive: true });
    names.push(name);
  }
  return names;
}

// mods\Mod\Mod\romfs becomes mods\Mod\romfs.
function fixNested(dir) {
  const subs = dirents(dir).filter((d) => d.isDirectory());
  if (subs.length !== 1) throw new Error(L('Der Ordner hat nicht genau einen Unterordner.', 'The folder does not have exactly one subfolder.'));
  const inner = path.join(dir, subs[0].name);
  const tmp = path.join(dir, `.launcher-move-${Date.now()}`);
  fs.renameSync(inner, tmp);
  for (const d of dirents(tmp)) {
    const target = path.join(dir, d.name);
    if (fs.existsSync(target)) throw new Error(L(`${d.name} gibt es schon im Mod-Ordner.`, `${d.name} already exists in the mod folder.`));
    fs.renameSync(path.join(tmp, d.name), target);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}

module.exports = {
  TITLE, modsDir, partDirs, scanMod, list, emulatorMods, safeName, freeName, findModRoots, stage, installStaged, fixNested,
  splitList, extractArchive
};
