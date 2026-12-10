'use strict';
// The port's setup without its window: `python -m installer ...` from a release folder (TotK-Setup-<version>-windows),
// its JSON events (docs/installer.md, installer/events.py) streamed to the launcher. Cancel is Ctrl+Break to the
// installer's process group, sent by a small wrapper that shares the installer's console.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

// Runs argv[1:] in its own process group, passes its output through, and sends it Ctrl+Break on "cancel" (or when
// the launcher closes stdin). Exits with the installer's code.
const WRAPPER = `
import os, signal, subprocess, sys, threading
p = subprocess.Popen(sys.argv[1:], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                     creationflags=0x200)
def brk():
    if p.poll() is None:
        try:
            os.kill(p.pid, signal.CTRL_BREAK_EVENT)
        except OSError:
            pass
def watch():
    for line in sys.stdin:
        if line.strip() == 'cancel':
            brk()
    brk()
threading.Thread(target=watch, daemon=True).start()
out = sys.stdout.buffer
for raw in iter(p.stdout.readline, b''):
    out.write(raw)
    out.flush()
sys.exit(p.wait())
`;

function isFile(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }

function versionKey(v) {
  return (v || '0').split(/[.+-]/).map((x) => (/^\d+$/.test(x) ? x.padStart(6, '0') : x)).join('.');
}

function isSetup(dir) {
  return isFile(path.join(dir, 'python', 'python.exe')) && fs.existsSync(path.join(dir, 'installer', '__main__.py'));
}

// Release folders next to the install (and one level up) and in the given folders (Downloads, Desktop), newest first.
// A folder unpacked by Explorer may hold the release one level deeper.
function findSetups(install, extra = [], searchRoots = []) {
  const roots = new Set(searchRoots.filter(Boolean));
  if (install) { roots.add(path.dirname(install)); roots.add(path.dirname(path.dirname(install))); }
  const found = new Map();
  const consider = (dir) => {
    if (!isSetup(dir)) return;
    let version = '';
    try { version = fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim(); } catch { /* old release */ }
    found.set(dir.toLowerCase(), { dir, version });
  };
  for (const r of roots) {
    let names = [];
    try { names = fs.readdirSync(r, { withFileTypes: true }); } catch { continue; }
    for (const d of names) {
      if (!d.isDirectory() || !/^TotK-Setup/i.test(d.name)) continue;
      const dir = path.join(r, d.name);
      if (isSetup(dir)) { consider(dir); continue; }
      try {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) consider(path.join(dir, e.name));
      } catch { /* unreadable */ }
    }
  }
  extra.filter(Boolean).forEach(consider);
  return [...found.values()].sort((a, b) => versionKey(b.version).localeCompare(versionKey(a.version)));
}

// Release zips not unpacked yet (TotK-Setup-<version>-windows.zip), newest first.
function findSetupZips(searchRoots = []) {
  const out = [];
  for (const r of new Set(searchRoots.filter(Boolean))) {
    let names = [];
    try { names = fs.readdirSync(r, { withFileTypes: true }); } catch { continue; }
    for (const d of names) {
      const m = /^TotK-Setup-(.+)-windows\.zip$/i.exec(d.name);
      if (d.isFile() && m) out.push({ file: path.join(r, d.name), version: m[1], size: fs.statSync(path.join(r, d.name)).size });
    }
  }
  return out.sort((a, b) => versionKey(b.version).localeCompare(versionKey(a.version)));
}

// The setup's own texts for its events: English, with the launcher's language on top.
function catalog(setupDir, lang = 'de') {
  const read = (l) => {
    try { return JSON.parse(fs.readFileSync(path.join(setupDir, 'installer', 'text', l + '.json'), 'utf8')); } catch { return {}; }
  };
  return lang === 'en' ? read('en') : { ...read('en'), ...read(lang) };
}

// The last paths the setup ran with (never the keys file's contents): %LOCALAPPDATA%\TotK Recomp\setup.json
function recentPaths() {
  try {
    const d = JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA || '', 'TotK Recomp', 'setup.json'), 'utf8'));
    const out = {};
    for (const k of ['dest', 'base', 'update', 'keys', 'firmware']) if (typeof d[k] === 'string') out[k] = d[k];
    return out;
  } catch { return {}; }
}

function command(form) {
  const args = ['-m', 'installer'];
  for (const k of ['base', 'update', 'keys', 'firmware', 'lang', 'dest']) {
    const v = (form[k] || '').trim();
    if (v) args.push('--' + k, v);
  }
  if (form.verify) args.push('--verify');
  if (form.dlss) args.push('--dlss');
  if (form.fsr) args.push('--fsr');
  return args;
}

class BuildRun extends EventEmitter {
  constructor(setupDir, form) {
    super();
    this.setupDir = setupDir;
    this.args = command(form);
    this.child = null;
    this.cancelled = false;
  }

  start() {
    const python = path.join(this.setupDir, 'python', 'python.exe');
    const env = { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONUNBUFFERED: '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    this.child = spawn(python, ['-c', WRAPPER, python, ...this.args],
      { cwd: this.setupDir, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = '';
    const onData = (chunk) => {
      buf += chunk.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, '');
        buf = buf.slice(i + 1);
        this.line(line);
      }
    };
    this.child.stdout.on('data', onData);
    this.child.stderr.on('data', (c) => this.emit('log', c.toString('utf8')));
    this.child.on('error', (err) => this.emit('log', String(err)));
    this.child.on('close', (code) => {
      if (buf.trim()) this.line(buf);
      this.emit('exit', code);
    });
    return this;
  }

  line(line) {
    const t = line.trim();
    if (!t) return;
    if (t.startsWith('{')) {
      try { this.emit('event', JSON.parse(t)); return; } catch { /* not an event */ }
    }
    this.emit('log', line);
  }

  cancel() {
    if (!this.child || this.cancelled) return;
    this.cancelled = true;
    try { this.child.stdin.write('cancel\n'); } catch { /* already gone */ }
  }
}

module.exports = { findSetups, findSetupZips, isSetup, catalog, recentPaths, command, BuildRun, versionKey, WRAPPER };
