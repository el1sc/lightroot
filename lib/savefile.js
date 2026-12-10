'use strict';
// What a TotK save slot holds, read without changing it: progress.sav (version from its header, play time from the
// hash table) and caption.sav (the slot's JPEG thumbnail). Formats from botw-map-marker/lib/totk-save.js.

const fs = require('fs');
const path = require('path');
const { L } = require('./i18n');

const MAGIC = 0x01020304;
const VERSIONS = [
  { id: 'v1.0', label: '1.0', size: 2307552, header: 0x0046c3c8 },
  { id: 'v1.1', label: '1.1 / 1.2', size: 2307656, header: 0x0047e0f4 },
  { id: 'v1.4', label: '1.4', size: 2307856, header: 0x0049e946 }
];
const HASH_TABLE_END = 0xa3db7114;
const HASH_PLAYTIME = 0xe573f564;

function versionOf(buf) {
  if (buf.length < 8 || buf.readUInt32LE(0) !== MAGIC) return null;
  const header = buf.readUInt32LE(4);
  const v = VERSIONS.find((x) => x.header === header);
  return v ? { ...v, exactSize: v.size === buf.length } : { id: 'unknown', label: L('unbekannt', 'unknown'), header };
}

function playtimeOf(buf) {
  for (let o = 0x28; o + 8 <= buf.length; o += 8) {
    const h = buf.readUInt32LE(o);
    if (h === HASH_TABLE_END) break;
    if (h === HASH_PLAYTIME) return buf.readUInt32LE(o + 4);
  }
  return null;
}

function thumbnailOf(buf) {
  const start = buf.indexOf(Buffer.from([0xff, 0xd8, 0xff]));
  if (start < 0) return null;
  const end = buf.lastIndexOf(Buffer.from([0xff, 0xd9]));
  return end > start ? buf.subarray(start, end + 2) : null;
}

// One slot folder (slot_00 ...): null when it holds no TotK progress.sav.
function readSlot(dir, withThumb = true) {
  const prog = path.join(dir, 'progress.sav');
  let st;
  try { st = fs.statSync(prog); } catch { return null; }
  if (!st.isFile() || st.size < 2300000 || st.size > 4194304) return null;
  const buf = fs.readFileSync(prog);
  const version = versionOf(buf);
  if (!version) return null;
  const slot = {
    name: path.basename(dir),
    dir,
    version,
    size: st.size,
    modified: st.mtimeMs,
    playtime: playtimeOf(buf),
    thumb: null
  };
  if (withThumb) {
    try {
      const jpg = thumbnailOf(fs.readFileSync(path.join(dir, 'caption.sav')));
      if (jpg) slot.thumb = 'data:image/jpeg;base64,' + jpg.toString('base64');
    } catch { /* no caption.sav */ }
  }
  return slot;
}

// Every slot_* of a save folder, sorted by name.
function readSet(dir, withThumb = true) {
  let names;
  try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return names
    .filter((d) => d.isDirectory() && /^slot_\d+$/i.test(d.name))
    .map((d) => readSlot(path.join(dir, d.name), withThumb))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Which save versions a game build can load (docs/installer.md: 1.4.3 converts a 1.2.1 save on load, and 1.2.1 loads
// the saves 1.4.3 wrote). Returns {ok, note}.
function compatibility(saveVersion, gameVersion) {
  const g = gameVersion || '';
  if (saveVersion === 'unknown') return { ok: false, level: 'bad', note: 'Unbekanntes Format' };
  if (saveVersion === 'v1.0') return { ok: true, level: 'ok', note: L('Läuft auf jeder Version', 'Runs on every version') };
  if (g.startsWith('1.4')) return { ok: true, level: 'ok', note: saveVersion === 'v1.4' ? L('Passt', 'Fits') : L('Wird beim Laden umgewandelt', 'Converted on load') };
  if (g.startsWith('1.2')) {
    return saveVersion === 'v1.4'
      ? { ok: true, level: 'warn', note: 'Laut Port lädt 1.2.1 Stände aus 1.4' }
      : { ok: true, level: 'ok', note: 'Passt' };
  }
  if (g.startsWith('1.1')) {
    return saveVersion === 'v1.4'
      ? { ok: false, level: 'bad', note: L('Zu neu für 1.1.0', 'Too new for 1.1.0') }
      : { ok: true, level: 'warn', note: L('Stände aus 1.2 sind mit 1.1.0 ungeprüft', 'Saves from 1.2 are untested on 1.1.0') };
  }
  return { ok: true, level: 'warn', note: L('Spielversion unbekannt', 'Game version unknown') };
}

module.exports = { VERSIONS, versionOf, playtimeOf, thumbnailOf, readSlot, readSet, compatibility };
