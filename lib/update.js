'use strict';
// New port releases on GitHub: check, and on the player's click download and unpack the Windows setup next to the
// install. Installing it is a build run with only --dest (lib/build.js).

const fs = require('fs');
const path = require('path');
const https = require('https');
const { L } = require('./i18n');
const { execFile } = require('child_process');

const REPO = 'valentderah/totk-pc-recomp';
const UA = { 'User-Agent': 'totk-launcher', Accept: 'application/vnd.github+json' };

function get(url, headers = UA, redirects = 5) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(get(res.headers.location, { 'User-Agent': UA['User-Agent'] }, redirects - 1));
      }
      resolve(res);
    }).on('error', reject);
  });
}

async function getJson(url) {
  const res = await get(url);
  let body = '';
  for await (const c of res) body += c;
  if (res.statusCode !== 200) throw new Error(L(`GitHub antwortet ${res.statusCode}`, `GitHub answers ${res.statusCode}`));
  return JSON.parse(body);
}

function plain(v) { return String(v || '').replace(/^v/, '').split('+')[0]; }

function newer(a, b) {
  const pa = plain(a).split('.').map(Number), pb = plain(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

async function check(installedRelease) {
  const d = await getJson(`https://api.github.com/repos/${REPO}/releases/latest`);
  const asset = (d.assets || []).find((a) => /windows\.zip$/i.test(a.name));
  return {
    tag: d.tag_name,
    version: plain(d.tag_name),
    published: d.published_at,
    page: d.html_url,
    notes: (d.body || '').slice(0, 4000),
    asset: asset ? { name: asset.name, size: asset.size, url: asset.browser_download_url } : null,
    installed: plain(installedRelease),
    newer: installedRelease ? newer(d.tag_name, installedRelease) : true
  };
}

async function download(asset, destDir, onProgress) {
  fs.mkdirSync(destDir, { recursive: true });
  const zip = path.join(destDir, asset.name);
  const part = zip + '.part';
  const res = await get(asset.url, { 'User-Agent': UA['User-Agent'] });
  if (res.statusCode !== 200) throw new Error(L(`Download fehlgeschlagen (${res.statusCode})`, `Download failed (${res.statusCode})`));
  const total = Number(res.headers['content-length']) || asset.size || 0;
  let done = 0, last = 0;
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(part);
    res.on('data', (c) => {
      done += c.length;
      const now = Date.now();
      if (now - last > 200) { last = now; onProgress && onProgress(done, total); }
    });
    res.pipe(out);
    out.on('finish', resolve);
    out.on('error', reject);
    res.on('error', reject);
  });
  onProgress && onProgress(done, total);
  if (total && done !== total) throw new Error(L('Download unvollständig.', 'Download incomplete.'));
  fs.renameSync(part, zip);
  return zip;
}

// Windows' own tar (bsdtar, reads zip and 7z); a GNU tar earlier in PATH, as Git's, takes "C:" for a remote host.
const TAR = (() => {
  const own = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  return fs.existsSync(own) ? own : 'tar.exe';
})();

// Unpacks the zip into <into or the zip's folder>\<zip name without .zip>; returns the folder that holds python\ and
// installer\.
function extract(zip, into) {
  const dir = path.join(into || path.dirname(zip), path.basename(zip).replace(/\.zip$/i, ''));
  fs.mkdirSync(dir, { recursive: true });
  return new Promise((resolve, reject) => {
    execFile(TAR, ['-xf', zip, '-C', dir], { windowsHide: true }, (err) => {
      if (err) return reject(new Error(L('Entpacken fehlgeschlagen: ', 'Unpacking failed: ') + err.message));
      const inner = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory());
      const hasPython = (p) => fs.existsSync(path.join(p, 'python', 'python.exe'));
      if (hasPython(dir)) return resolve(dir);
      const one = inner.map((d) => path.join(dir, d.name)).find(hasPython);
      if (one) return resolve(one);
      reject(new Error(L('Im Archiv fehlt der Setup-Ordner.', 'The archive has no setup folder.')));
    });
  });
}

module.exports = { check, download, extract, newer, plain, REPO, TAR };
