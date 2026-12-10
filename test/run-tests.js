'use strict';
// node test/run-tests.js  (reads the real install and saves when they exist, writes only to a temp folder)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ini = require('../lib/ini');
const savefile = require('../lib/savefile');
const saves = require('../lib/saves');
const install = require('../lib/install');
const build = require('../lib/build');
const update = require('../lib/update');
const i18n = require('../lib/i18n');
const schema = require('../lib/schema.de.json');
const schemaEn = require('../lib/schema.en.json');

let n = 0;
function test(name, fn) {
  try { fn(); n++; console.log('ok  ' + name); }
  catch (e) { console.log('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }
}

const sample = [
  '# header', '', '[frame rate]', '# Frame rate limit ...', '# fps_limit = 60', '# frame_queue = 0', '',
  '[display]', '# fullscreen = 0', 'perf_overlay = fps', ''
].join('\r\n');

test('parse reads active lines only', () => {
  assert.deepStrictEqual(ini.parse(sample), { perf_overlay: 'fps' });
  assert.deepStrictEqual(ini.parse('A_KEY = 3 # note\n; x = 1'), { a_key: '3' });
});

test('set keeps the commented default and the line ending', () => {
  const out = ini.apply(sample, { fps_limit: '120' }, schema);
  assert.ok(out.includes('# fps_limit = 60\r\nfps_limit = 120\r\n'));
  assert.strictEqual(ini.parse(out).fps_limit, '120');
  assert.strictEqual(out.split('\r\n').length, sample.split('\r\n').length + 1);
});

test('set replaces an active line in place', () => {
  const out = ini.apply(sample, { perf_overlay: 'full' }, schema);
  assert.ok(out.includes('\r\nperf_overlay = full\r\n'));
  assert.ok(!out.includes('perf_overlay = fps'));
});

test('reset removes the active line or comments it out', () => {
  const a = ini.apply(ini.apply(sample, { fps_limit: '120' }, schema), { fps_limit: null }, schema);
  assert.strictEqual(a, sample);
  const b = ini.apply(sample, { perf_overlay: null }, schema);
  assert.ok(b.includes('# perf_overlay = off'), b);
  assert.deepStrictEqual(ini.parse(b), {});
});

test('a key the file lacks goes to its section', () => {
  const out = ini.apply(sample, { vk_present: 'immediate' }, schema);
  const lines = out.split('\r\n');
  const at = lines.indexOf('vk_present = immediate');
  assert.ok(at > lines.indexOf('[display]'), out);
  const fresh = ini.apply('', { reflex: 'boost' }, schema);
  assert.ok(/\[display\]\nreflex = boost/.test(fresh), fresh);
});

test('the real totk.ini round-trips without change', () => {
  const p = path.join(install.guessInstall() || '', 'totk.ini');
  if (!fs.existsSync(p)) return;
  const text = fs.readFileSync(p, 'utf8');
  const values = ini.parse(text);
  assert.ok(Object.keys(values).length > 0);
  const same = ini.apply(text, Object.fromEntries(Object.entries(values)), schema);
  assert.strictEqual(same, text);
});

test('schema has the menu tabs and sane rows', () => {
  assert.ok(schema.tabs.length >= 6);
  const s = schema.settings;
  assert.strictEqual(s.fps_limit.kind, 'choice');
  assert.ok(s.fps_limit.options.some((o) => o.value === '120'));
  assert.strictEqual(s.fullscreen.kind, 'toggle');
  assert.strictEqual(s.volume.kind, 'slider');
  for (const t of schema.tabs) for (const it of t.items) if (it.type === 'setting') assert.ok(s[it.key], it.key);
});

test('English schema has the same keys and English texts', () => {
  assert.deepStrictEqual(Object.keys(schemaEn.settings), Object.keys(schema.settings));
  assert.deepStrictEqual(schemaEn.tabs.map((t) => t.id), schema.tabs.map((t) => t.id));
  assert.strictEqual(schemaEn.tabs[0].label, 'Screen');
  assert.strictEqual(schemaEn.settings.fps_limit.label, 'Frame rate limit');
  assert.notStrictEqual(schema.settings.fps_limit.label, schemaEn.settings.fps_limit.label);
  assert.ok(schemaEn.settings.lang.options.some((o) => /1\.4\.3 only/.test(o.label)));
  assert.ok(schemaEn.settings.gpu_index.options.some((o) => o.label === 'Vulkan device 0'));
  assert.deepStrictEqual(schemaEn.iniSections, schema.iniSections);
});

test('messages follow the language', () => {
  i18n.setLang('en');
  assert.strictEqual(savefile.compatibility('v1.4', '1.1.0').note, 'Too new for 1.1.0');
  i18n.setLang('de');
  assert.strictEqual(savefile.compatibility('v1.4', '1.1.0').note, 'Zu neu für 1.1.0');
});

test('setup search finds folders, nested folders and zips', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'totk-launcher-setup-'));
  try {
    const mk = (dir, version) => {
      fs.mkdirSync(path.join(dir, 'python'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'installer', 'text'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'python', 'python.exe'), '');
      fs.writeFileSync(path.join(dir, 'installer', '__main__.py'), '');
      fs.writeFileSync(path.join(dir, 'VERSION'), version);
      fs.writeFileSync(path.join(dir, 'installer', 'text', 'en.json'), JSON.stringify({ 'step.check': 'Check', 'ui.cancel': 'Cancel' }));
      fs.writeFileSync(path.join(dir, 'installer', 'text', 'de.json'), JSON.stringify({ 'step.check': 'Prüfen' }));
    };
    mk(path.join(tmp, 'TotK-Setup-0.5.1-windows'), '0.5.1+aaa');
    mk(path.join(tmp, 'TotK-Setup-0.5.2-windows', 'TotK-Setup-0.5.2-windows'), '0.5.2+bbb');
    fs.writeFileSync(path.join(tmp, 'TotK-Setup-0.5.3-windows.zip'), 'zip');
    const found = build.findSetups(null, [], [tmp]);
    assert.deepStrictEqual(found.map((f) => f.version), ['0.5.2+bbb', '0.5.1+aaa']);
    assert.deepStrictEqual(build.findSetupZips([tmp]).map((z) => z.version), ['0.5.3']);
    assert.strictEqual(build.catalog(found[0].dir, 'de')['step.check'], 'Prüfen');
    assert.strictEqual(build.catalog(found[0].dir, 'de')['ui.cancel'], 'Cancel');
    assert.strictEqual(build.catalog(found[0].dir, 'en')['step.check'], 'Check');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('save versions and compatibility', () => {
  const b = Buffer.alloc(2307856);
  b.writeUInt32LE(0x01020304, 0); b.writeUInt32LE(0x0049e946, 4);
  assert.strictEqual(savefile.versionOf(b).id, 'v1.4');
  assert.strictEqual(savefile.compatibility('v1.4', '1.1.0').ok, false);
  assert.strictEqual(savefile.compatibility('v1.4', '1.2.1').ok, true);
  assert.strictEqual(savefile.compatibility('v1.0', '1.1.0').ok, true);
});

test('real port saves read with version, play time and thumbnail', () => {
  const inst = install.guessInstall();
  if (!inst) return;
  const dir = saves.portSaveDir(inst);
  const set = savefile.readSet(dir);
  assert.ok(set.length > 0);
  for (const s of set) {
    assert.ok(['v1.0', 'v1.1', 'v1.4'].includes(s.version.id), s.name + ' ' + s.version.id);
    assert.ok(s.playtime === null || s.playtime > 0);
  }
  assert.ok(set.some((s) => s.thumb && s.thumb.startsWith('data:image/jpeg;base64,/9j/')));
  console.log('     ' + set.map((s) => `${s.name} ${s.version.label} ${Math.round((s.playtime || 0) / 3600)}h`).join(', '));
});

test('emulator sources find Eden', () => {
  const src = saves.emulatorSources();
  if (!src.length) return;
  console.log('     ' + src.map((s) => `${s.emulator} (${savefile.readSet(s.dir, false).length} Slots)`).join(', '));
});

test('import and restore on a copy', () => {
  const inst = install.guessInstall();
  if (!inst) return;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'totk-launcher-test-'));
  try {
    const fake = path.join(tmp, 'Game');
    fs.mkdirSync(path.join(fake, 'profile', 'save-tx', 'work'), { recursive: true });
    fs.cpSync(path.join(inst, 'profile', 'save'), path.join(fake, 'profile', 'save'), { recursive: true });
    const src = path.join(tmp, 'emu');
    const real = saves.portSaveDir(inst);
    const slot = savefile.readSet(real, false)[0].name;
    fs.cpSync(path.join(real, slot), path.join(src, 'slot_09'), { recursive: true });
    const r = saves.importSlots(fake, src, ['slot_09'], 'Test');
    assert.deepStrictEqual(r.copied, ['slot_09']);
    assert.ok(!fs.existsSync(path.join(fake, 'profile', 'save-tx', 'work')));
    assert.ok(fs.existsSync(path.join(saves.portSaveDir(fake), 'slot_09', 'progress.sav')));
    const backups = saves.listBackups(fake);
    assert.strictEqual(backups.length, 1);
    saves.restoreBackup(fake, backups[0].id);
    assert.ok(!fs.existsSync(path.join(saves.portSaveDir(fake), 'slot_09')));
    assert.ok(fs.existsSync(path.join(fake, 'profile', 'save-tx', 'work')));
    const e = saves.exportSlots(fake, path.join(tmp, 'emu2'), [slot], 'Test');
    assert.deepStrictEqual(e.copied, [slot]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('map stamps on a copy, and a commit still waiting in save-tx', () => {
  const inst = install.guessInstall();
  if (!inst) return;
  const T = require('../renderer/map/totk-save.js');
  const B = require('../renderer/map/botw-save.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'totk-launcher-map-'));
  try {
    const fake = path.join(tmp, 'Game');
    fs.cpSync(path.join(inst, 'profile', 'save'), path.join(fake, 'profile', 'save'), { recursive: true });
    const live = saves.liveSaveDir(fake);
    assert.strictEqual(live, saves.portSaveDir(fake));
    const slot = savefile.readSet(live, false)[0].name;
    const file = saves.progressFile(fake, slot);
    const before = fs.readFileSync(file);
    const save = new T.TotkSave(before.buffer.slice(before.byteOffset, before.byteOffset + before.length));
    const markers = [{ n: 'A', p: [100.5, 0, -200.25], l: 'G', h: 1 }, { n: 'B', p: [-50, 900, 10], l: 'S', h: 2 }];
    const isOwn = B.ownStampTest([markers]);
    const leaf = T.STAMPS.find((s) => s.key === 'leaf').id;
    const res = save.addStamps(markers.map((m) => ({ icon: leaf, pos: m.p, layer: m.l })), { isOwn });
    assert.strictEqual(res.added, 2);
    const mtime = fs.statSync(file).mtimeMs;
    saves.writeProgress(fake, slot, new Uint8Array(save.toArrayBuffer()), 'Test');
    const after = fs.readFileSync(file);
    const back = new T.TotkSave(after.buffer.slice(after.byteOffset, after.byteOffset + after.length));
    const own = back.readIcons().filter(isOwn);
    assert.deepStrictEqual(own.map((i) => i.layer).sort(), ['G', 'S']);
    assert.ok(Math.abs(fs.statSync(file).mtimeMs - mtime) < 1, 'the file keeps its time');
    assert.strictEqual(saves.listBackups(fake).length, 1);
    // wrong size or another file: nothing written
    assert.throws(() => saves.writeProgress(fake, slot, after.subarray(0, after.length - 8), 'Test'));
    assert.throws(() => saves.writeProgress(fake, '..\\x', after, 'Test'));

    // a finished commit Windows did not swap in is the newest save
    const ready = path.join(fake, 'profile', 'save-tx', 'ready-3');
    fs.cpSync(live, ready, { recursive: true });
    fs.mkdirSync(path.join(fake, 'profile', 'save-tx', 'ready-2'), { recursive: true });
    assert.strictEqual(saves.liveSaveDir(fake), ready);
    assert.strictEqual(saves.progressFile(fake, slot), path.join(ready, slot, 'progress.sav'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('install info and setups', () => {
  const inst = install.guessInstall();
  if (!inst) return;
  const i = install.info(inst);
  assert.ok(i.ok && i.release && i.gameVersion, JSON.stringify(i));
  const setups = build.findSetups(inst);
  console.log(`     ${i.release}, Spiel ${i.gameVersion}, Setups: ${setups.map((s) => s.version).join(', ') || '-'}`);
  assert.deepStrictEqual(build.command({ dest: 'D:\\x', verify: true }), ['-m', 'installer', '--dest', 'D:\\x', '--verify']);
});

test('release compare', () => {
  assert.strictEqual(update.newer('v0.5.3', '0.5.2+a08476d1'), true);
  assert.strictEqual(update.newer('v0.5.2', '0.5.2+a08476d1'), false);
  assert.strictEqual(update.newer('v0.10.0', '0.9.9'), true);
});

// ---- mods (temp folders only) ----
const mods = require('../lib/mods');
const later = [];
function testAsync(name, fn) {
  later.push(fn().then(() => { n++; console.log('ok  ' + name); },
    (e) => { console.log('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }));
}
function put(file, data) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); }
const modTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'totk-mods-'));

test('mods: parts, notes and the port order', () => {
  const inst = path.join(modTmp, 'inst');
  const dir = path.join(inst, 'mods');
  put(path.join(dir, 'A', 'romfs', 'Actor', 'x.bfres'), Buffer.alloc(10));
  put(path.join(dir, 'B', 'atmosphere', 'contents', mods.TITLE, 'exefs', '0123ABCD.ips'), 'PATCHEOF');
  put(path.join(dir, 'C', 'Nested', 'romfs', 'a.txt'), 'x');
  fs.mkdirSync(path.join(dir, 'D'), { recursive: true });
  put(path.join(dir, 'E#1', 'cheats', 'ABCDEF.txt'), '[x]');
  put(path.join(dir, 'F', 'exefs', 'subsdk9'), Buffer.concat([Buffer.alloc(64), Buffer.from('UltraCam'), Buffer.alloc(64)]));
  put(path.join(dir, 'G 60fps', 'exefs', 'x.pchtxt'), '@nsobid-0');
  const r = mods.list(inst, { mods_order: 'B|A', mods_disabled: 'A', mods_no_code: 'B' });
  assert.strictEqual(r.dir, dir);
  assert.deepStrictEqual(r.mods.map((m) => m.name), ['B', 'A', 'C', 'D', 'E#1', 'F', 'G 60fps']);
  const by = Object.fromEntries(r.mods.map((m) => [m.name, m]));
  const ids = (m) => m.notes.map((x) => x.id);
  assert.strictEqual(by.A.enabled, false);
  assert.strictEqual(by.B.noCode, true);
  assert.strictEqual(by.A.files, 1);
  assert.strictEqual(by.A.bytes, 10);
  assert.strictEqual(by.B.patches, 1);
  assert.deepStrictEqual(by.C.notes, [{ id: 'nested', inner: 'Nested' }]);
  assert.deepStrictEqual(ids(by.D), ['empty']);
  assert.ok(ids(by['E#1']).includes('badName') && by['E#1'].cheats === 1);
  assert.ok(ids(by.F).includes('ultracam') && ids(by.F).includes('plugin'), ids(by.F).join());
  assert.ok(ids(by['G 60fps']).includes('emuPerf') && ids(by['G 60fps']).includes('patches'));
  assert.strictEqual(mods.modsDir(inst, { mods_dir: 'D:\\M' }), 'D:\\M');

  mods.fixNested(path.join(dir, 'C'));
  assert.ok(fs.existsSync(path.join(dir, 'C', 'romfs', 'a.txt')));
  assert.deepStrictEqual(mods.scanMod(path.join(dir, 'C')).notes, []);
});

test('mods: free folder names', () => {
  const dir = path.join(modTmp, 'inst', 'mods');
  assert.strictEqual(mods.freeName(dir, 'A'), 'A (2)');
  assert.strictEqual(mods.freeName(dir, 'a|b#c;d'), 'a-b-c-d');
  assert.strictEqual(mods.freeName(dir, 'romfs'), 'Mod');
  assert.strictEqual(mods.safeName(' Neue  Mod. '), 'Neue Mod');
});

test('mods: emulator folders', () => {
  const was = process.env.APPDATA;
  process.env.APPDATA = path.join(modTmp, 'appdata');
  try {
    put(path.join(modTmp, 'appdata', 'eden', 'load', mods.TITLE, 'Map Mod', 'romfs', 'm.txt'), 'x');
    put(path.join(modTmp, 'appdata', 'Ryujinx', 'mods', 'contents', mods.TITLE.toLowerCase(), 'R Mod', 'romfs', 'r.txt'), 'x');
    const list = mods.emulatorMods();
    assert.deepStrictEqual(list.map((m) => `${m.emulator}:${m.name}`).sort(), ['Eden:Map Mod', 'Ryujinx:R Mod']);
  } finally { process.env.APPDATA = was; }
  const real = mods.emulatorMods().filter((m) => /optimizer/i.test(m.name));
  if (real.length) console.log(`     echter Emulator-Mod: ${real[0].name}, Hinweise ${real[0].notes.map((x) => x.id).join(', ')}`);
});

testAsync('mods: a folder with variants and an archive', async () => {
  const dest = path.join(modTmp, 'inst2', 'mods');
  const work = path.join(modTmp, 'inst2', 'launcher', 'tmp');
  const pack = path.join(modTmp, 'src', 'Pack');
  put(path.join(pack, 'Variant 1', 'romfs', 'a.txt'), '1');
  put(path.join(pack, 'Variant 2', 'romfs', 'b.txt'), '2');
  put(path.join(pack, 'readme.txt'), 'hi');
  const st = await mods.stage(pack, work);
  assert.strictEqual(st.work, null);
  assert.deepStrictEqual(st.candidates.map((c) => c.name).sort(), ['Variant 1', 'Variant 2']);
  const names = mods.installStaged(st, [st.candidates.find((c) => c.name === 'Variant 2').rel], dest);
  assert.deepStrictEqual(names, ['Variant 2']);
  assert.ok(fs.existsSync(path.join(dest, 'Variant 2', 'romfs', 'b.txt')));
  assert.ok(fs.existsSync(path.join(pack, 'Variant 2', 'romfs', 'b.txt')), 'a folder source stays');

  // an archive whose top is the mod takes the archive's name
  const top = path.join(modTmp, 'src', 'Top');
  put(path.join(top, 'romfs', 'c.txt'), '3');
  const zip = path.join(modTmp, 'src', 'Better Map.zip');
  require('child_process').execFileSync(update.TAR, ['-a', '-cf', zip, '-C', top, 'romfs']);
  const z = await mods.stage(zip, work);
  assert.ok(z.work && fs.existsSync(z.work));
  assert.deepStrictEqual(z.candidates.map((c) => [c.rel, c.name]), [['', 'Better Map']]);
  assert.deepStrictEqual(mods.installStaged(z, [''], dest), ['Better Map']);
  assert.ok(fs.existsSync(path.join(dest, 'Better Map', 'romfs', 'c.txt')));
  fs.rmSync(z.work, { recursive: true, force: true });

  // a broken archive leaves no work folder behind
  const bad = path.join(modTmp, 'src', 'kaputt.zip');
  put(bad, 'not a zip');
  await assert.rejects(() => mods.stage(bad, work));
  assert.deepStrictEqual(fs.readdirSync(work), []);
});

Promise.all(later).then(() => {
  fs.rmSync(modTmp, { recursive: true, force: true });
  console.log(`\n${n} Tests ok`);
});
