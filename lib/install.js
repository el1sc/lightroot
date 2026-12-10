'use strict';
// The port's install folder: finding it, what it holds, starting the game and watching it run.

const fs = require('fs');
const path = require('path');
const { L } = require('./i18n');
const { spawn, execFile } = require('child_process');

const DEFAULT_GUESSES = [
  path.join(process.env.USERPROFILE || '', 'Games', 'TotK Recomp', 'Game'),
  path.join(process.env.USERPROFILE || '', 'Desktop', 'Nintendo', 'Native Port', 'Totk', 'Game')
];

function isInstall(dir) {
  try { return fs.statSync(path.join(dir, 'totk-install.json')).isFile(); } catch { return false; }
}

function guessInstall() {
  return DEFAULT_GUESSES.find(isInstall) || null;
}

function readJson(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

// The game update an install was built from: from the update file's name, else its title version.
function gameVersionOf(manifest) {
  const name = manifest && manifest.inputs && manifest.inputs.update && manifest.inputs.update.name || '';
  const m = /\b1\.(1\.0|2\.1|4\.3|4\.2|2\.0|1\.1|1\.2)\b/.exec(name);
  if (m) return '1.' + m[1];
  const v = /\[v(\d+)\]/.exec(name);
  const map = { 131072: '1.1.0', 196608: '1.1.1', 262144: '1.1.2', 327680: '1.2.0', 393216: '1.2.1', 655360: '1.4.2', 720896: '1.4.3' };
  return v && map[v[1]] ? map[v[1]] : null;
}

function playtimeSeconds(install) {
  try {
    const t = fs.readFileSync(path.join(install, 'profile', 'playtime.txt'), 'utf8').replace(/^﻿/, '');
    const m = /total_seconds\s+(\d+)/.exec(t);
    return m ? Number(m[1]) : null;
  } catch { return null; }
}

function info(install) {
  if (!install || !isInstall(install)) return { ok: false, install };
  const manifest = readJson(path.join(install, 'totk-install.json')) || {};
  const exe = path.join(install, 'totk.exe');
  let exeTime = null;
  try { exeTime = fs.statSync(exe).mtimeMs; } catch { /* not built */ }
  const steps = manifest.steps || {};
  const finished = Object.values(steps).map((s) => s && s.finished).filter(Boolean).sort().pop() || null;
  return {
    ok: true,
    install,
    release: manifest.release || null,
    gameVersion: gameVersionOf(manifest),
    hasExe: exeTime !== null,
    built: finished,
    dlss: fs.existsSync(path.join(install, 'nvngx_dlss.dll')),
    playtime: playtimeSeconds(install),
    ini: path.join(install, 'totk.ini'),
    iniExample: path.join(install, 'build-kit', 'totk.ini.example'),
    log: path.join(install, 'logs', 'totk.log')
  };
}

// ---- processes -----------------------------------------------------------------------------------------------------

function runningImages(names) {
  // one tasklist call; CSV rows "image","pid",...
  return new Promise((resolve) => {
    execFile('tasklist.exe', ['/FO', 'CSV', '/NH'], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (err) return resolve([]);
      const want = new Set(names.map((n) => n.toLowerCase() + '.exe'));
      const hits = new Set();
      for (const line of out.split(/\r?\n/)) {
        const m = /^"([^"]+)"/.exec(line);
        if (m && want.has(m[1].toLowerCase())) hits.add(m[1].toLowerCase().replace(/\.exe$/, ''));
      }
      resolve([...hits]);
    });
  });
}

async function gameRunning() {
  return (await runningImages(['totk'])).length > 0;
}

function launch(install, args = []) {
  const exe = path.join(install, 'totk.exe');
  if (!fs.existsSync(exe)) throw new Error(L('totk.exe fehlt. Baue das Spiel zuerst unter „Build“.', 'totk.exe is missing. Build the game first under Build.'));
  const child = spawn(exe, args, { cwd: install, detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  return child.pid;
}

module.exports = { guessInstall, isInstall, info, gameVersionOf, playtimeSeconds, runningImages, gameRunning, launch };
