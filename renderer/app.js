'use strict';
/* global api, GLYPHS, RING, PRESETS, L, tr, locale, setUiLang, dec, LANG */
// `api` is the preload bridge (window.api); L(german, english) and friends come from i18n.js.

// ---- helpers --------------------------------------------------------------------------------------------------------

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const glyph = (name, cls) => h('span', { class: cls || 'g', html: GLYPHS[name] });

function fmtDuration(sec) {
  if (sec === null || sec === undefined) return '–';
  const m = Math.floor(sec / 60), hrs = Math.floor(m / 60);
  if (hrs >= 1) return L(`${hrs} Std. ${m % 60} Min.`, `${hrs} h ${m % 60} min`);
  return L(`${m} Min.`, `${m} min`);
}
function fmtDay(d, withYear) {
  return d.toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: withYear ? 'numeric' : undefined });
}
function fmtDate(ms) {
  if (!ms) return '–';
  const d = new Date(ms);
  const today = new Date();
  const time = d.toLocaleTimeString(locale(), { hour: LANG === 'en' ? 'numeric' : '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return L(`heute, ${time}`, `today, ${time}`);
  const y = new Date(today); y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return L(`gestern, ${time}`, `yesterday, ${time}`);
  return `${fmtDay(d, d.getFullYear() !== today.getFullYear())}, ${time}`;
}
function fmtBytes(n) {
  if (!n && n !== 0) return '';
  if (n >= 1e9) return dec(n / 1e9) + ' GB';
  if (n >= 1e6) return Math.round(n / 1e6) + ' MB';
  return Math.max(n ? 1 : 0, Math.round(n / 1e3)) + ' KB';
}
function slotLabel(name) {
  const m = /slot_(\d+)/i.exec(name);
  return m ? `Slot ${Number(m[1]) + 1}` : name;
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function toast(text, kind = 'ok', ms = 4200) {
  const t = h('div', { class: 'toast ' + kind, text });
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), ms);
}

function dialog({ title, body, ok = 'OK', cancel = L('Abbrechen', 'Cancel'), danger = false }) {
  return new Promise((resolve) => {
    const close = (v) => { scrim.remove(); document.removeEventListener('keydown', key); resolve(v); };
    const key = (e) => { if (e.key === 'Escape') close(false); };
    const okBtn = h('button', { class: 'btn ' + (danger ? 'danger' : 'lit'), text: ok, onclick: () => close(true) });
    const scrim = h('div', { class: 'scrim', onclick: (e) => { if (e.target === scrim) close(false); } },
      h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' },
        h('h2', { text: title }),
        h('div', { class: 'body' }, body),
        h('div', { class: 'foot' },
          cancel ? h('button', { class: 'btn quiet', text: cancel, onclick: () => close(false) }) : null,
          okBtn)));
    document.body.append(scrim);
    document.addEventListener('keydown', key);
    okBtn.focus();
  });
}

async function attempt(fn, okText) {
  try {
    const r = await fn();
    if (okText) toast(typeof okText === 'function' ? okText(r) : okText, 'ok');
    return r;
  } catch (e) {
    toast(e.message || String(e), 'error', 7000);
    return undefined;
  }
}

// ---- state ----------------------------------------------------------------------------------------------------------

const S = {
  state: null,
  schema: null,
  view: 'home',
  port: null,
  settings: { values: {}, pending: {}, tab: 'presets', query: '', loaded: false },
  saves: { direction: 'import', sourceId: null, picked: new Set(), sources: null, backups: null },
  mods: { data: null, order: [], disabled: new Set(), noCode: new Set(), busy: false, drag: null },
  build: { info: null, run: null, log: [], update: null, download: null, form: null, catalog: null },
  wiz: { step: 'intro', scan: null, root: '', free: null, setupDir: null, download: null, busy: false, form: null }
};

const view = () => document.getElementById('view');

function render() {
  document.body.classList.toggle('bare', S.view === 'lang');
  document.querySelectorAll('.rail-item').forEach((b) => {
    const here = b.dataset.view === S.view || (S.view === 'setup' && b.dataset.view === 'home');
    if (here) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  renderRailStatus();
  const main = view();
  const top = main.scrollTop;
  main.replaceChildren(VIEWS[S.view]());
  if (S.keepScroll) main.scrollTop = top;
  S.keepScroll = false;
}
function rerender() { S.keepScroll = true; render(); }

function go(name) {
  S.view = name;
  render();
  view().scrollTop = 0;
  if (name === 'saves') loadSaves();
  if (name === 'mods') loadMods();
  if (name === 'map') loadMap();
  if (name === 'build') loadBuild();
  if (name === 'settings' && !S.settings.loaded) loadSettings();
  if (name === 'home') loadHome();
  if (name === 'setup') loadSetup();
}

function renderRailStatus() {
  const el = document.getElementById('rail-status');
  const r = S.state && S.state.running;
  el.replaceChildren(r && r.running ? h('span', { class: 'live', text: L('Spiel läuft', 'Game running') })
    : S.build.run && !S.build.run.end ? h('span', { class: 'live', text: L('Build läuft', 'Building') }) : '');
}

function renderRail() {
  const names = { home: L('Start', 'Home'), settings: L('Einstellungen', 'Settings'), mods: 'Mods', saves: L('Spielstände', 'Saves'), map: L('Karte', 'Map'), build: 'Build' };
  document.getElementById('dropzone').textContent = L('Loslassen, um den Mod zu installieren', 'Drop to install the mod');
  document.querySelectorAll('.rail-item').forEach((b) => { b.querySelector('.rail-label').textContent = names[b.dataset.view]; });
  document.getElementById('rail').setAttribute('aria-label', L('Bereiche', 'Sections'));
  const box = document.getElementById('rail-lang');
  box.replaceChildren(...['de', 'en'].map((l) => h('button', { 'aria-pressed': String(LANG === l), lang: l,
    title: l === 'de' ? 'Deutsch' : 'English', text: l.toUpperCase(), onclick: () => { if (LANG !== l) chooseLang(l); } })));
  renderRailStatus();
}

const running = () => !!(S.state && S.state.running && S.state.running.running);
const inst = () => S.state && S.state.install;
const hasInstall = () => !!(inst() && inst().ok);

// ---- language -------------------------------------------------------------------------------------------------------

async function chooseLang(l) {
  const st = await attempt(() => api.setLang(l));
  if (!st) return;
  S.state = st;
  const oldGameLang = defaultGameLang();
  setUiLang(l);
  // a game language nobody picked follows the launcher's language
  for (const f of [S.wiz.form, S.build.form]) if (f && f.lang === oldGameLang) f.lang = defaultGameLang();
  S.schema = await api.schema();
  if (S.build.run) S.build.catalog = await api.buildCatalog(S.build.run.setup.dir).catch(() => null);
  if (S.wiz.scan && S.wiz.setupDir) S.wiz.scan.catalog = await api.buildCatalog(S.wiz.setupDir).catch(() => ({}));
  S.build.info = null;
  renderRail();
  if (S.view === 'lang') go(hasInstall() ? 'home' : 'setup');
  else if (S.view === 'build') loadBuild();
  else rerender();
}

function viewLang() {
  const ring = h('div', { class: 'home-art', html: RING });
  ring.querySelector('svg').classList.add('wake');
  setTimeout(() => { const svg = ring.querySelector('svg'); if (svg) svg.classList.replace('wake', 'live'); }, 2600);
  S.ringShown = true;
  const pick = (l, name, note) => h('button', { class: 'play lang-pick', lang: l, onclick: () => chooseLang(l) },
    name, h('span', { class: 'play-note', text: note }));
  return h('div', { class: 'home' },
    h('div', { class: 'home-text' },
      h('p', { class: 'home-kicker', text: 'TotK Launcher' }),
      h('h1', { class: 'home-title' }, h('span', { lang: 'de', text: 'Sprache' }), h('br'), h('span', { lang: 'en', text: 'Language' })),
      h('div', { class: 'lang-picks' },
        pick('de', 'Deutsch', 'Launcher und Einrichtung auf Deutsch'),
        pick('en', 'English', 'Launcher and setup in English')),
      h('p', { class: 'faint small lang-later' },
        h('span', { lang: 'de', text: 'Später unten links umstellbar.' }),
        h('span', { lang: 'en', text: 'You can switch it later at the bottom left.' }))),
    ring);
}

// ---- start ----------------------------------------------------------------------------------------------------------

async function loadHome() {
  if (!hasInstall()) return;
  try { S.port = await api.portSaves(); } catch { S.port = null; }
  if (S.view === 'home') rerender();
}

function newestSlot() {
  const slots = S.port && S.port.slots || [];
  return slots.slice().sort((a, b) => b.modified - a.modified)[0] || null;
}

function effective(key) {
  const s = S.schema.settings[key];
  const p = S.settings.pending;
  if (key in p) return p[key] === null ? s.default : p[key];
  const v = S.settings.values[key];
  return v !== undefined ? v : s ? s.default : '';
}

function optionLabel(key, value) {
  const s = S.schema.settings[key];
  const o = s && s.options && s.options.find((x) => x.value === value);
  return o ? o.label : value;
}

function viewHome() {
  const i = inst();
  if (!i || !i.ok) {
    return h('div', { class: 'page' }, h('div', { class: 'empty' },
      h('h1', { text: L('Noch kein Spiel eingerichtet', 'No game set up yet') }),
      h('p', { text: L('Die Einrichtung holt das Setup des Ports und baut das Spiel aus deinen eigenen Dateien. Ist der Port schon gebaut, wähle seinen Ordner.',
        'Setup fetches the port\'s installer and builds the game from your own files. If the port is already built, choose its folder.') }),
      h('div', { style: 'display:flex;gap:8px;margin-top:22px' },
        h('button', { class: 'btn lit', text: L('Einrichtung starten', 'Start setup'), onclick: () => { S.wiz.step = 'intro'; go('setup'); } }),
        h('button', { class: 'btn', text: L('Spielordner wählen', 'Choose game folder'), onclick: pickInstall }))));
  }
  const r = S.state.running;
  const slot = newestSlot();
  const fps = S.settings.loaded ? effective('fps_limit') : null;
  const minutes = r.running && r.since ? Math.max(0, Math.round((Date.now() - r.since) / 60000)) : 0;
  const built = i.built ? new Date(i.built) : null;

  const building = !!(S.build.run && !S.build.run.end);
  const play = h('button', { class: 'play' + (r.running ? ' running' : ''), disabled: r.running || !i.hasExe || building, onclick: launch },
    r.running ? L('Läuft', 'Running') : building ? L('Build läuft', 'Building') : i.hasExe ? L('Spielen', 'Play') : L('Noch nicht gebaut', 'Not built yet'),
    r.running ? h('span', { class: 'play-note', text: minutes < 1 ? L('gerade gestartet', 'just started') : L(`seit ${minutes} Min.`, `for ${minutes} min`) }) : null);

  const ring = h('div', { class: 'home-art', html: RING });
  const svg = ring.querySelector('svg');
  if (!S.ringShown) { svg.classList.add('wake'); S.ringShown = true; setTimeout(() => svg.classList.replace('wake', 'live'), 2600); }
  else svg.classList.add('live');
  if (slot) {
    ring.append(h('div', { class: 'thumb-card' },
      slot.thumb ? h('img', { src: slot.thumb, alt: '' }) : null,
      h('div', { class: 't', text: L(`Zuletzt gespeichert: ${slotLabel(slot.name)}`, `Last saved: ${slotLabel(slot.name)}`) }),
      h('div', { class: 's', text: L(`${fmtDate(slot.modified)}, ${fmtDuration(slot.playtime)} gespielt`, `${fmtDate(slot.modified)}, ${fmtDuration(slot.playtime)} played`) })));
  }
  const version = i.gameVersion || L('unbekannt', 'unknown');

  return h('div', { class: 'home' },
    h('div', { class: 'home-text' },
      h('p', { class: 'home-kicker', text: `TotK Recomp ${(i.release || '').split('+')[0]}` }),
      h('h1', { class: 'home-title', html: 'Tears of the<br>Kingdom' }),
      h('p', { class: 'home-sub', text: built
        ? L(`Spielversion ${version}, gebaut am ${fmtDay(built, true)}.`, `Game version ${version}, built ${fmtDay(built, true)}.`)
        : L(`Spielversion ${version}.`, `Game version ${version}.`) }),
      play,
      h('div', { class: 'home-actions' },
        h('button', { class: 'btn quiet', onclick: () => api.open('install') }, glyph('folder'), L('Spielordner', 'Game folder')),
        h('button', { class: 'btn quiet', onclick: () => api.open('log') }, 'Logs'),
        h('button', { class: 'btn quiet', onclick: () => api.open('ini') }, 'totk.ini')),
      h('div', { class: 'facts' },
        h('div', {}, h('div', { class: 'fact-value', text: fmtDuration(i.playtime) }), h('div', { class: 'fact-label', text: L('im Port gespielt', 'played in the port') })),
        h('div', {}, h('div', { class: 'fact-value', text: fps ? optionLabel('fps_limit', fps) : '–' }),
          h('div', { class: 'fact-label', text: S.schema.settings.fps_limit ? S.schema.settings.fps_limit.label : 'FPS' })),
        h('div', {}, h('div', { class: 'fact-value', text: S.port ? String(S.port.slots.length) : '–' }), h('div', { class: 'fact-label', text: L('Spielstände', 'Saves') })))),
    ring,
    credit());
}

// Who made the launcher, bottom left of the start page; a click copies the Discord name.
function credit() {
  return h('button', { class: 'credit', title: L('Discord: eliyc. Klicken kopiert den Namen.', 'Discord: eliyc. Click to copy the name.'),
    'aria-label': L('Discord-Name eliyc kopieren', 'Copy the Discord name eliyc'),
    onclick: async () => { if (await attempt(() => api.copyText('eliyc'))) toast(L('eliyc kopiert', 'eliyc copied')); } },
  glyph('discord', 'credit-logo'), h('span', { text: 'eliyc' }));
}

async function launch() {
  await attempt(() => api.launch());
  S.state.running = { running: true, since: Date.now() };
  rerender();
}

async function pickInstall() {
  const st = await attempt(() => api.pickInstall());
  if (st) { S.state = st; S.settings.loaded = false; go('home'); loadSettings(); }
}

// Pages that need a game folder say so and lead to the setup.
function needsInstallNote(page) {
  page.append(h('div', { class: 'notice lit' },
    h('div', { text: L('Noch kein Spiel eingerichtet. Die Einrichtung führt dich Schritt für Schritt durch den ersten Build.',
      'No game set up yet. Setup walks you through the first build step by step.') }),
    h('div', { style: 'display:flex;gap:8px;margin-top:10px' },
      h('button', { class: 'btn lit small', text: L('Einrichtung starten', 'Start setup'), onclick: () => { S.wiz.step = 'intro'; go('setup'); } }),
      h('button', { class: 'btn quiet small', text: L('Spielordner wählen', 'Choose game folder'), onclick: pickInstall }))));
  return page;
}

// ---- settings -------------------------------------------------------------------------------------------------------

async function loadSettings() {
  if (!hasInstall()) return;
  const r = await attempt(() => api.readSettings());
  if (!r) return;
  S.settings.values = r.values;
  S.settings.pending = {};
  S.settings.loaded = true;
  if (S.view === 'settings' || S.view === 'home') rerender();
}

// New values from the file; changes not saved yet stay unless the file now has that value.
async function reloadSettingValues() {
  if (!hasInstall()) return;
  let r;
  try { r = await api.readSettings(); } catch { return; }
  S.settings.values = r.values;
  S.settings.loaded = true;
  for (const k of Object.keys(S.settings.pending)) {
    const want = S.settings.pending[k];
    if ((want === null && r.values[k] === undefined) || want === r.values[k]) delete S.settings.pending[k];
  }
  if (S.view === 'settings' || S.view === 'home') rerender();
}

function setValue(key, value) {
  const s = S.schema.settings[key];
  const active = S.settings.values[key];
  const target = value === s.default ? null : value;   // null: the line leaves the file
  const current = active === undefined ? null : active;
  if (target === current) delete S.settings.pending[key];
  else S.settings.pending[key] = target;
  rerender();
}

function fmtSlider(fmt, v) {
  const plain = (x) => (LANG === 'en' ? String(Number(x)) : String(Number(x)).replace('.', ','));
  return fmt.replace(/%(\.(\d+))?[fg]/, (_m, _a, d) => (d !== undefined ? dec(v, Number(d)) : plain(v))).replace('%%', '%');
}

function control(s) {
  const key = s.key;
  const val = effective(key);
  if (s.kind === 'toggle') {
    const on = (val === '1') !== !!s.inverted;
    return h('button', { class: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': s.label,
      onclick: () => setValue(key, (on !== !!s.inverted) ? '0' : '1') });
  }
  if (s.kind === 'slider') {
    const num = val === '' || isNaN(Number(val)) ? s.min : Number(val);
    const out = h('output', { text: fmtSlider(s.fmt, num) });
    const input = h('input', { type: 'range', min: s.min, max: s.max, step: s.step, value: num, 'aria-label': s.label,
      oninput: (e) => { out.textContent = fmtSlider(s.fmt, e.target.value); },
      onchange: (e) => setValue(key, String(Number(e.target.value))) });
    return h('div', { class: 'slider' }, input, out);
  }
  if (s.kind === 'choice') {
    let opts = s.options.map((o) => ({ ...o, label: o.label === 'none' ? S.schema.texts.off : o.label }));
    if (!opts.some((o) => o.value === val)) opts = opts.concat([{ value: val, label: L(`${val || 'leer'} (eigener Wert)`, `${val || 'empty'} (own value)`) }]);
    const short = opts.length <= 4 && opts.reduce((n, o) => n + o.label.length, 0) <= 34;
    if (short) {
      return h('div', { class: 'seg', role: 'group', 'aria-label': s.label },
        opts.map((o) => h('button', { 'aria-pressed': String(o.value === val), text: o.label, onclick: () => setValue(key, o.value) })));
    }
    const sel = h('select', { 'aria-label': s.label, onchange: (e) => setValue(key, e.target.value) },
      opts.map((o) => h('option', { value: o.value, text: o.label, selected: o.value === val })));
    return h('div', { class: 'select' }, sel);
  }
  return h('input', { class: 'text-input', type: 'text', value: val,
    placeholder: s.placeholder || (s.default ? L(`Standard: ${s.default}`, `Default: ${s.default}`) : L('nicht gesetzt', 'not set')),
    'aria-label': s.label, spellcheck: 'false',
    onchange: (e) => setValue(key, e.target.value.trim()),
    onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
}

function safetyTag(rating) {
  const map = {
    Safe: null,
    Caution: [L('Vorsicht', 'Caution'), 'warn'],
    Risky: [L('riskant', 'risky'), 'bad'],
    'Save risk': [L('Spielstand-Risiko', 'save risk'), 'bad'],
    Unknown: [L('ungeprüft', 'untested'), 'warn']
  };
  return map[rating] || null;
}

function settingRow(key, { expert = false } = {}) {
  const s = S.schema.settings[key];
  if (!s) return null;
  const val = effective(key);
  const isDefault = val === s.default;
  const changed = key in S.settings.pending;
  const safety = s.safety && safetyTag(s.safety);
  const label = s.kind === 'text' && s.label === key ? null : s.label;
  // the English schema's own description is already the file's wording
  const showFile = s.descEn && (expert || !s.desc) && !(LANG === 'en' && s.desc === s.descEn);
  return h('div', { class: 'row' + (changed ? ' changed' : '') },
    h('div', {},
      h('div', { class: 'row-label' },
        label ? h('span', { text: label }) : h('span', { text: key }),
        label && expert ? h('span', { class: 'row-key', text: key }) : null,
        !s.live && s.kind !== 'text' ? h('span', { class: 'tag', text: S.schema.texts.after_restart }) : null,
        safety ? h('span', { class: 'tag ' + safety[1], text: safety[0] }) : null),
      s.desc ? h('div', { class: 'row-desc', text: s.desc }) : null,
      showFile ? (LANG === 'en' && !s.desc ? h('div', { class: 'row-desc', text: s.descEn })
        : h('details', { class: 'more' }, h('summary', { text: L('Beschreibung aus der totk.ini (Englisch)', 'Description from totk.ini') }), h('p', { text: s.descEn }))) : null),
    h('div', { class: 'row-ctl' },
      isDefault ? h('span', { class: 'default', text: S.schema.texts.default_mark })
        : h('button', { class: 'btn quiet small', title: L(`Zurück auf ${s.default || 'nicht gesetzt'}`, `Back to ${s.default || 'not set'}`), text: L('Zurücksetzen', 'Reset'), onclick: () => setValue(key, s.default) }),
      control(s)));
}

function matches(s, q) {
  return [s.key, s.label, s.desc, s.descEn, s.group].some((t) => t && t.toLowerCase().includes(q));
}

function presetActive(p) {
  return Object.entries(p.values).every(([k, v]) => {
    const s = S.schema.settings[k];
    return effective(k) === (v === null ? s.default : v);
  });
}

async function applyPreset(p) {
  const diff = Object.entries(p.values).map(([k, v]) => {
    const s = S.schema.settings[k];
    const target = v === null ? s.default : v;
    return { k, s, from: effective(k), to: target };
  }).filter((d) => d.from !== d.to);
  if (!diff.length) return toast(L('Dieses Preset ist schon aktiv.', 'This preset is already active.'));
  if (running()) return toast(L('Das Spiel läuft. Beende es, dann lässt sich das Preset speichern.', 'The game is running. Quit it, then the preset can be saved.'), 'error');
  const name = tr(p.name);
  const ok = await dialog({
    title: L(`${name} übernehmen`, `Apply ${name}`),
    body: [h('div', { text: L('Diese Einstellungen ändern sich, alles andere bleibt:', 'These settings change, everything else stays:') }),
      h('ul', {}, diff.map((d) => h('li', { text: L(`${d.s.label}: ${optionLabel(d.k, d.from) || 'leer'} wird ${optionLabel(d.k, d.to) || 'Standard'}`,
        `${d.s.label}: ${optionLabel(d.k, d.from) || 'empty'} becomes ${optionLabel(d.k, d.to) || 'default'}`) })))],
    ok: L('Übernehmen und speichern', 'Apply and save')
  });
  if (!ok) return;
  const changes = {};
  for (const d of diff) changes[d.k] = d.to === d.s.default ? null : d.to;
  const values = await attempt(() => api.writeSettings(changes), L(`${name} ist gespeichert.`, `${name} is saved.`));
  if (values) { S.settings.values = values; for (const k of Object.keys(changes)) delete S.settings.pending[k]; rerender(); }
}

async function saveSettings() {
  const n = Object.keys(S.settings.pending).length;
  const values = await attempt(() => api.writeSettings(S.settings.pending),
    L(`${plural(n, 'Einstellung', 'Einstellungen')} gespeichert.`, `${plural(n, 'setting', 'settings')} saved.`));
  if (values) { S.settings.values = values; S.settings.pending = {}; rerender(); }
}

function viewSettings() {
  const page = h('div', { class: 'page' });
  page.append(h('div', { class: 'page-head' }, h('div', {},
    h('h1', { text: L('Einstellungen', 'Settings') }),
    h('p', { class: 'lede', text: L('Alles aus der totk.ini, mit den Texten des Spielmenüs. Vor jedem Speichern legt der Launcher eine Kopie der Datei an.',
      'Everything in totk.ini, with the texts of the in-game menu. Before every save the launcher keeps a copy of the file.') }))));
  if (!hasInstall()) return needsInstallNote(page);
  if (!S.settings.loaded) { page.append(h('p', { class: 'muted', text: L('Lese totk.ini …', 'Reading totk.ini …') })); return page; }

  const tabs = [{ id: 'presets', label: 'Presets' }, ...S.schema.tabs.map((t) => ({ id: t.id, label: t.label, keys: t.items.filter((i) => i.type === 'setting').map((i) => i.key) })),
    { id: 'all', label: L('Alle Schlüssel', 'All keys'), sep: true }];
  const pendingIn = (keys) => keys ? keys.filter((k) => k in S.settings.pending).length : 0;
  const q = S.settings.query.trim().toLowerCase();

  const nav = h('div', { class: 'tabs', role: 'tablist' }, tabs.map((t) => h('button', {
    class: 'tab' + (t.sep ? ' sep' : ''), role: 'tab', 'aria-selected': String(!q && S.settings.tab === t.id),
    onclick: () => { S.settings.tab = t.id; S.settings.query = ''; render(); }
  }, h('span', { text: t.label }), pendingIn(t.keys) ? h('span', { class: 'count', text: L(`${pendingIn(t.keys)} geändert`, `${pendingIn(t.keys)} changed`) }) : null)));

  const body = h('div', {});
  const search = h('input', { type: 'search', placeholder: L('Einstellung suchen, z. B. Schatten oder fps', 'Search settings, e.g. shadows or fps'), value: S.settings.query, spellcheck: 'false',
    oninput: (e) => { S.settings.query = e.target.value; const pos = e.target.selectionStart; rerender(); const n = document.querySelector('.search input'); n.focus(); n.setSelectionRange(pos, pos); } });
  body.append(h('div', { class: 'search' }, glyph('search', 'g'), search));
  if (running()) {
    body.append(h('div', { class: 'notice', text: L('Das Spiel läuft. Speichern geht erst nach dem Beenden, sonst überschreibt das Spiel die Datei. Im Spiel öffnet F1 dieselben Einstellungen.',
      'The game is running. Saving works after you quit, otherwise the game overwrites the file. In the game, F1 opens the same settings.') }));
  }

  if (q) {
    const hits = Object.values(S.schema.settings).filter((s) => matches(s, q));
    body.append(h('div', { class: 'group-title', text: L(`${hits.length} Treffer`, plural(hits.length, 'match', 'matches')) }));
    hits.slice(0, 80).forEach((s) => body.append(settingRow(s.key, { expert: s.kind === 'text' })));
  } else if (S.settings.tab === 'presets') {
    body.append(h('div', { class: 'presets' }, PRESETS.map((p) => {
      const active = p.id !== 'defaults' && presetActive(p);
      return h('button', { class: 'preset' + (active ? ' active' : ''), onclick: () => applyPreset(p) },
        active ? h('span', { class: 'state tag ok', text: L('aktiv', 'active') }) : null,
        h('h3', { text: tr(p.name) }),
        h('p', { text: tr(p.text) }),
        h('div', { class: 'keys', text: Object.entries(p.values).map(([k, v]) => v === null ? k : `${k} ${v}`).join(', ') }));
    })));
    const changedKeys = Object.keys(S.settings.values);
    body.append(h('div', { class: 'group-title', style: 'margin-top:34px', text: L('Von dir gesetzt', 'Set by you') }));
    if (!changedKeys.length) body.append(h('p', { class: 'muted', text: L('Alle Einstellungen stehen auf den Werten des Ports.', 'Every setting is at the port\'s value.') }));
    changedKeys.filter((k) => S.schema.settings[k]).forEach((k) => body.append(settingRow(k)));
  } else if (S.settings.tab === 'all') {
    body.append(h('p', { class: 'muted small', text: L('Jeder Schlüssel der totk.ini in der Reihenfolge der Datei. Die Beschreibungen stammen aus totk.ini.example und sind englisch. Die Abschnitte Leistung und Diagnose dienen Tests.',
      'Every key of totk.ini in the order of the file, described as in totk.ini.example. The performance and diagnostics sections are for testing.') }));
    for (const sec of S.schema.iniSections) {
      body.append(h('div', { class: 'group-title', text: `[${sec.name}]` }));
      sec.keys.forEach((k) => body.append(settingRow(k, { expert: true })));
    }
  } else {
    const tab = S.schema.tabs.find((t) => t.id === S.settings.tab) || S.schema.tabs[0];
    if (tab.id === 'advanced') body.append(h('div', { class: 'notice', text: S.schema.texts.adv_warning }));
    for (const it of tab.items) {
      if (it.type === 'group') body.append(h('div', { class: 'group-title', text: it.label }));
      else body.append(settingRow(it.key));
    }
  }

  const n = Object.keys(S.settings.pending).length;
  if (n) {
    body.append(h('div', { class: 'savebar' },
      h('span', { text: L(`${plural(n, 'Änderung', 'Änderungen')} noch nicht gespeichert`, `${plural(n, 'change', 'changes')} not saved yet`) }),
      h('div', { style: 'display:flex;gap:8px' },
        h('button', { class: 'btn quiet', text: L('Verwerfen', 'Discard'), onclick: () => { S.settings.pending = {}; rerender(); } }),
        h('button', { class: 'btn lit', text: L('Speichern', 'Save'), disabled: running(), onclick: saveSettings }))));
  }
  page.append(h('div', { class: 'settings' }, nav, body));
  return page;
}

// ---- saves ----------------------------------------------------------------------------------------------------------

async function loadSaves() {
  if (!hasInstall()) return;
  const [port, sources, backups] = await Promise.all([
    attempt(() => api.portSaves()), attempt(() => api.saveSources()), attempt(() => api.backups())]);
  S.port = port || S.port;
  S.saves.sources = sources || [];
  S.saves.backups = backups || [];
  if (!S.saves.sourceId || !S.saves.sources.some((s) => s.id === S.saves.sourceId)) {
    const withSlots = S.saves.sources.filter((s) => s.slots.length);
    S.saves.sourceId = (withSlots[0] || S.saves.sources[0] || {}).id || null;
  }
  if (S.view === 'saves') rerender();
}

function compat(slot) {
  const v = slot.version.id, g = (inst() && inst().gameVersion) || '';
  if (v === 'unknown') return { ok: false, level: 'bad', note: L('Unbekanntes Format', 'Unknown format') };
  if (v === 'v1.0') return { ok: true, level: 'ok', note: L('passt zu jeder Version', 'fits every version') };
  if (g.startsWith('1.4')) return { ok: true, level: 'ok', note: v === 'v1.4' ? L('passt', 'fits') : L('wird beim Laden umgewandelt', 'converted on load') };
  if (g.startsWith('1.2')) return v === 'v1.4' ? { ok: true, level: 'warn', note: L('laut Port ladbar', 'loads, says the port') } : { ok: true, level: 'ok', note: L('passt', 'fits') };
  if (g.startsWith('1.1')) return v === 'v1.4' ? { ok: false, level: 'bad', note: L('zu neu für 1.1.0', 'too new for 1.1.0') } : { ok: true, level: 'warn', note: L('ungeprüft', 'untested') };
  return { ok: true, level: 'warn', note: L('Spielversion unbekannt', 'game version unknown') };
}

function slotCard(slot, { pickable, picked, onPick, showCompat }) {
  const c = showCompat ? compat(slot) : null;
  const blocked = c && !c.ok;
  return h('button', {
    class: 'slot' + (pickable && !blocked ? ' pick' : '') + (picked ? ' selected' : '') + (blocked ? ' blocked' : ''),
    'aria-pressed': pickable ? String(!!picked) : undefined, disabled: !pickable || blocked ? true : undefined,
    title: blocked ? c.note : undefined,
    onclick: pickable && !blocked ? onPick : undefined
  },
  pickable ? h('span', { class: 'slot-check', html: GLYPHS.check }) : null,
  slot.thumb ? h('img', { class: 'slot-img', src: slot.thumb, alt: '' }) : h('div', { class: 'slot-img none', text: L('kein Bild', 'no picture') }),
  h('div', { class: 'slot-body' },
    h('div', { class: 'slot-top' }, h('span', { class: 'slot-name', text: slotLabel(slot.name) }), h('span', { class: 'tag', text: `v${slot.version.label}` })),
    h('div', { class: 'slot-meta', text: L(`${fmtDuration(slot.playtime)} gespielt`, `${fmtDuration(slot.playtime)} played`) }),
    h('div', { class: 'slot-meta', text: fmtDate(slot.modified) }),
    c ? h('div', {}, h('span', { class: 'tag ' + c.level, text: c.note })) : null));
}

async function runSaveAction() {
  const st = S.saves;
  const src = st.sources.find((s) => s.id === st.sourceId);
  const names = [...st.picked].sort();
  if (!src || !names.length) return;
  if (running()) return toast(L('Das Spiel läuft. Beende es vor dem Kopieren.', 'The game is running. Quit it before copying.'), 'error');
  const importing = st.direction === 'import';
  const targetSlots = importing ? (S.port && S.port.slots || []) : src.slots;
  const lost = names.map((n) => targetSlots.find((t) => t.name === n)).filter(Boolean);
  const where = importing ? L('im Port', 'in the port') : L(`in ${src.emulator}`, `in ${src.emulator}`);
  const count = L(plural(names.length, 'Spielstand', 'Spielstände'), plural(names.length, 'save', 'saves'));
  const ok = await dialog({
    title: importing ? L(`${count} aus ${src.emulator} holen`, `Bring ${count} over from ${src.emulator}`) : L(`${count} an ${src.emulator} geben`, `Give ${count} to ${src.emulator}`),
    body: [
      h('div', { text: lost.length
        ? L(`Diese Slots ${where} werden ersetzt. Eine Kopie kommt vorher in den Backup-Ordner:`, `These slots ${where} get replaced. A copy goes to the backup folder first:`)
        : L('Die Slots sind am Ziel frei.', 'The slots are free at the target.') }),
      lost.length ? h('ul', {}, lost.map((t) => h('li', { text: `${slotLabel(t.name)}: ${fmtDate(t.modified)}, ${fmtDuration(t.playtime)}, v${t.version.label}` }))) : null,
      !importing ? h('div', { class: 'muted small', style: 'margin-top:10px', text: L(`${src.emulator} muss geschlossen sein. Das Spiel liest dort Stände der Version, mit der es läuft; ein 1.4-Stand braucht dort Update 1.4.`,
        `${src.emulator} has to be closed. There the game reads saves of the version it runs; a 1.4 save needs update 1.4 there.`) }) : null
    ],
    ok: importing ? L('In den Port holen', 'Bring into the port') : L(`An ${src.emulator} geben`, `Give to ${src.emulator}`)
  });
  if (!ok) return;
  const r = await attempt(() => importing ? api.importSaves(src.dir, names, src.emulator) : api.exportSaves(src.dir, names, src.emulator),
    (x) => L(`${plural(x.copied.length, 'Slot', 'Slots')} kopiert. Das Backup liegt im Spielordner unter launcher\\backups.`,
      `${plural(x.copied.length, 'slot', 'slots')} copied. The backup is in the game folder under launcher\\backups.`));
  if (r) { st.picked.clear(); await loadSaves(); loadHome(); }
}

function viewSaves() {
  const st = S.saves;
  const page = h('div', { class: 'page' });
  page.append(h('div', { class: 'page-head' }, h('div', {},
    h('h1', { text: L('Spielstände', 'Saves') }),
    h('p', { class: 'lede', text: L('Stände aus Emulatoren in den Port holen oder zurückgeben, über Spielversionen hinweg. Vor jeder Änderung legt der Launcher eine Kopie an.',
      'Bring saves from emulators into the port or give them back, across game versions. Before every change the launcher keeps a copy.') })),
  hasInstall() ? h('button', { class: 'btn quiet', onclick: () => api.open('saves') }, glyph('folder'), L('Ordner im Port', 'Folder in the port')) : null));
  if (!hasInstall()) return needsInstallNote(page);
  if (!st.sources) { page.append(h('p', { class: 'muted', text: L('Suche Spielstände …', 'Looking for saves …') })); return page; }
  if (running()) page.append(h('div', { class: 'notice', text: L('Das Spiel läuft. Kopieren geht erst nach dem Beenden.', 'The game is running. Copying works after you quit.') }));

  const importing = st.direction === 'import';
  page.append(h('div', { class: 'seg direction', role: 'group', 'aria-label': L('Richtung', 'Direction') },
    h('button', { 'aria-pressed': String(importing), text: L('In den Port holen', 'Bring into the port'), onclick: () => { st.direction = 'import'; st.picked.clear(); rerender(); } }),
    h('button', { 'aria-pressed': String(!importing), text: L('An Emulator geben', 'Give to an emulator'), onclick: () => { st.direction = 'export'; st.picked.clear(); rerender(); } })));

  const src = st.sources.find((s) => s.id === st.sourceId);
  const toggle = (name) => () => { if (st.picked.has(name)) st.picked.delete(name); else st.picked.add(name); rerender(); };

  const sourceBlock = h('section', {},
    h('h2', { text: importing ? L('Woher', 'From') : L('Wohin', 'To') }),
    h('div', { class: 'sources' },
      st.sources.map((s) => h('button', { class: 'source', 'aria-pressed': String(s.id === st.sourceId), onclick: () => { st.sourceId = s.id; st.picked.clear(); rerender(); } },
        h('div', { class: 'n', text: s.emulator }),
        h('div', { class: 'd', text: s.slots.length
          ? L(`${s.slots.length} Slots, zuletzt ${fmtDate(Math.max(...s.slots.map((x) => x.modified)))}`, `${plural(s.slots.length, 'slot', 'slots')}, last ${fmtDate(Math.max(...s.slots.map((x) => x.modified)))}`)
          : L('leer', 'empty') }))),
      h('button', { class: 'source', onclick: async () => {
        const n = await attempt(() => api.addSaveFolder());
        if (n) { toast(L(`${plural(n, 'Spielstand-Ordner', 'Spielstand-Ordner')} gefunden.`, `${plural(n, 'save folder', 'save folders')} found.`)); loadSaves(); }
      } },
      h('div', { class: 'n', text: L('Ordner hinzufügen', 'Add a folder') }), h('div', { class: 'd', text: L('Ryujinx portabel, Backups, Switch-Dumps', 'Portable Ryujinx, backups, Switch dumps') }))),
    src ? h('div', { class: 'path', style: 'margin:-8px 0 14px' }, src.dir, ' ',
      h('button', { class: 'btn quiet small', text: L('öffnen', 'open'), onclick: () => api.openSaveDir(src.dir) }),
      src.kind === 'folder' ? h('button', { class: 'btn quiet small', text: L('entfernen', 'remove'), onclick: async () => { await api.removeSaveFolder(src.dir); st.sourceId = null; loadSaves(); } }) : null) : null,
    src ? (src.slots.length
      ? h('div', { class: 'slots' }, src.slots.map((s) => slotCard(s, { pickable: importing, picked: importing && st.picked.has(s.name), onPick: toggle(s.name), showCompat: importing })))
      : h('p', { class: 'muted', text: importing ? L('Hier liegen keine TotK-Stände.', 'No TotK saves here.') : L('Noch leer. Ein Export legt die Slots hier an.', 'Empty so far. An export creates the slots here.') }))
      : h('p', { class: 'muted', text: L('Kein Emulator mit TotK-Ständen gefunden. Füge einen Ordner hinzu.', 'No emulator with TotK saves found. Add a folder.') }));

  const portSlots = S.port && S.port.slots || [];
  const gv = inst().gameVersion || L('unbekannt', 'unknown');
  const portBlock = h('section', {},
    h('h2', { text: L('Im Port', 'In the port') }),
    h('p', { class: 'muted small', style: 'margin:0 0 14px', text: L(`Spielversion ${gv}. ${importing ? 'Gleichnamige Slots werden ersetzt.' : 'Wähle die Slots, die du weitergeben willst.'}`,
      `Game version ${gv}. ${importing ? 'Slots with the same name get replaced.' : 'Choose the slots you want to give.'}`) }),
    portSlots.length
      ? h('div', { class: 'slots' }, portSlots.map((s) => slotCard(s, { pickable: !importing, picked: !importing && st.picked.has(s.name), onPick: toggle(s.name) })))
      : h('p', { class: 'muted', text: L('Der Port hat noch keine Spielstände. Starte das Spiel einmal oder hol Stände aus einem Emulator.',
        'The port has no saves yet. Start the game once or bring saves over from an emulator.') }));

  if (importing) page.append(sourceBlock, h('hr', { class: 'rule' }), portBlock);
  else page.append(portBlock, h('hr', { class: 'rule' }), sourceBlock);

  const n = st.picked.size;
  page.append(h('div', { class: 'actionbar' },
    h('span', { class: 'muted', text: n ? L(`${plural(n, 'Slot', 'Slots')} gewählt`, `${plural(n, 'slot', 'slots')} chosen`)
      : importing ? L('Wähle oben die Slots, die du holen willst.', 'Choose the slots you want to bring over above.') : L('Wähle die Slots im Port.', 'Choose the slots in the port.') }),
    h('button', { class: 'btn lit', disabled: !n || !src || running(), onclick: runSaveAction },
      importing ? L('In den Port holen', 'Bring into the port') : L(`An ${src ? src.emulator : 'Ziel'} geben`, `Give to ${src ? src.emulator : 'target'}`))));

  page.append(h('hr', { class: 'rule' }));
  page.append(h('div', { class: 'page-head', style: 'margin-bottom:8px' }, h('h2', { text: 'Backups' }),
    h('button', { class: 'btn quiet', onclick: () => api.open('backups') }, glyph('folder'), L('Ordner', 'Folder'))));
  const backups = st.backups || [];
  if (!backups.length) page.append(h('p', { class: 'muted', text: L('Noch keine. Jeder Import und Export legt hier eine an.', 'None yet. Every import and export adds one here.') }));
  page.append(h('div', { class: 'backups' }, backups.slice(0, 12).map((b) => h('div', { class: 'backup' },
    h('div', {},
      h('div', { class: 'n', text: b.label.charAt(0).toUpperCase() + b.label.slice(1) }),
      h('div', { class: 'd', text: `${fmtDate(b.created)}, ${L(plural(b.slots.length, 'Slot', 'Slots'), plural(b.slots.length, 'slot', 'slots'))}${b.type === 'folder' ? L(', Ziel ', ', target ') + b.target : ''}` })),
    h('button', { class: 'btn', text: L('Zurückspielen', 'Restore'), disabled: running(), onclick: async () => {
      const ok = await dialog({ title: L('Backup zurückspielen', 'Restore backup'),
        body: L(`Der Stand von ${fmtDate(b.created)} ersetzt die heutigen Spielstände ${b.type === 'port' ? 'im Port' : 'im Zielordner'}. Davor legt der Launcher noch ein Backup an.`,
          `The state from ${fmtDate(b.created)} replaces the current saves ${b.type === 'port' ? 'in the port' : 'in the target folder'}. The launcher makes another backup first.`),
        ok: L('Zurückspielen', 'Restore') });
      if (ok && await attempt(() => api.restoreBackup(b.id), L('Backup zurückgespielt.', 'Backup restored.'))) { loadSaves(); loadHome(); }
    } })))));
  return page;
}

// ---- mods -----------------------------------------------------------------------------------------------------------
// The port loads mods\<name> top first: the upper mod wins a file both change. Order and switches are totk.ini keys
// under [mods], written like any setting; they apply at the next start.

const listable = (n) => !/[|#;]/.test(n);   // names the ini lists cannot hold

async function loadMods() {
  if (!hasInstall()) return;
  const data = await attempt(() => api.listMods());
  if (!data) return;
  const m = S.mods;
  const names = data.mods.map((x) => x.name);
  const kept = m.data && modsPending() ? m.order.filter((n) => names.includes(n)) : [];
  m.data = data;
  m.order = kept.length ? [...kept, ...names.filter((n) => !kept.includes(n))] : names;
  if (!kept.length) {
    m.disabled = new Set(data.mods.filter((x) => !x.enabled).map((x) => x.name));
    m.noCode = new Set(data.mods.filter((x) => x.noCode).map((x) => x.name));
  } else {
    m.disabled = new Set([...m.disabled].filter((n) => names.includes(n)));
    m.noCode = new Set([...m.noCode].filter((n) => names.includes(n)));
  }
  if (S.view === 'mods') rerender();
}

function modsPending() {
  const m = S.mods, d = m.data;
  if (!d) return false;
  const same = (set, key) => d.mods.every((x) => set.has(x.name) === !!x[key]);
  return m.order.join('|') !== d.mods.map((x) => x.name).join('|')
    || !d.mods.every((x) => m.disabled.has(x.name) === !x.enabled) || !same(m.noCode, 'noCode');
}

async function saveMods() {
  const m = S.mods;
  const order = m.order.filter(listable);
  const pick = (set) => { const l = order.filter((n) => set.has(n)); return l.length ? l.join('|') : null; };
  const values = await attempt(() => api.writeSettings({ mods_order: order.length ? order.join('|') : null, mods_disabled: pick(m.disabled), mods_no_code: pick(m.noCode) }),
    L('Gespeichert. Gilt beim nächsten Start.', 'Saved. Applies at the next start.'));
  if (!values) return;
  if (S.settings.loaded) S.settings.values = values;
  m.data = null;
  await loadMods();
}

function moveMod(name, to) {
  const o = S.mods.order;
  const from = o.indexOf(name);
  if (from < 0 || to < 0 || to >= o.length) return;
  o.splice(from, 1);
  o.splice(to, 0, name);
  rerender();
}

// What a mod's notes mean for the player.
function modNote(n) {
  switch (n.id) {
    case 'nested': return { tag: L('eine Ebene zu tief', 'one level too deep'), level: 'warn', fix: true,
      text: L(`Die Dateien liegen im Unterordner „${n.inner}“. Dort findet der Port sie nicht.`, `The files sit in the subfolder "${n.inner}". The port does not look there.`) };
    case 'empty': return { tag: L('kein Mod', 'not a mod'), level: 'bad',
      text: L('Darin liegt kein Ordner romfs, exefs oder cheats.', 'There is no romfs, exefs or cheats folder in it.') };
    case 'badName': return { tag: L('Name ungültig', 'invalid name'), level: 'bad',
      text: L('Der Name enthält |, # oder ;. Benenne den Ordner um, sonst lässt er sich nicht einordnen.', 'The name holds |, # or ;. Rename the folder, otherwise it cannot be placed in the order.') };
    case 'ultracam': return { tag: 'UltraCam', level: 'bad',
      text: L('Den Plugin-Code von UltraCam lehnt der Port ab, der Mod bleibt aus. Bildrate und Auflösung stellst du unter Einstellungen ein.',
        'The port refuses UltraCam\'s plugin code, so the mod stays off. Set frame rate and resolution under Settings.') };
    case 'emuPerf': return { tag: L('für Emulatoren', 'made for emulators'), level: 'warn',
      text: L('Bildrate und Auflösung regelt der Port selbst. Ein Code-Patch dieser Art schaltet dessen eingebaute Patches ab.',
        'The port handles frame rate and resolution itself. A code patch of this kind turns its built-in patches off.') };
    case 'main': return { tag: L('eigene main', 'own main'), level: 'bad',
      text: L('Eine ersetzte main kann der Port nicht laden. Der Mod bleibt aus, außer du nutzt ihn ohne Code.',
        'The port cannot load a replaced main. The mod stays off unless you use it without its code.') };
    case 'plugin': return { tag: 'Plugin', level: '',
      text: L('Beim ersten Start mit diesem Mod baut der Port das Plugin ein. Das dauert ein paar Minuten.',
        'The first start with this mod builds the plugin in. That takes a few minutes.') };
    case 'patches': return { tag: L('Code-Patches', 'code patches'), level: '',
      text: L('Beim ersten Start mit diesem Mod baut der Port den Spielcode neu. Das dauert ein paar Minuten.',
        'The first start with this mod rebuilds the game code. That takes a few minutes.') };
    default: return null;
  }
}
function modNotes(m) {
  const ids = m.notes.map((n) => n.id);
  return m.notes.filter((n) => !(n.id === 'plugin' && ids.includes('ultracam'))).map((n) => ({ ...modNote(n), id: n.id })).filter((n) => n.tag);
}
const hasCode = (m) => !!(m.patches || m.plugins || m.main);

function modMeta(m) {
  const bits = [];
  if (m.files) bits.push(L(`${m.files.toLocaleString(locale())} ${m.files === 1 ? 'Datei' : 'Dateien'}, ${fmtBytes(m.bytes)}`, `${m.files.toLocaleString(locale())} ${m.files === 1 ? 'file' : 'files'}, ${fmtBytes(m.bytes)}`));
  if (m.patches) bits.push(L(plural(m.patches, 'Code-Patch', 'Code-Patches'), plural(m.patches, 'code patch', 'code patches')));
  if (m.plugins) bits.push(L(plural(m.plugins, 'Plugin', 'Plugins'), plural(m.plugins, 'plugin', 'plugins')));
  if (m.cheats) bits.push(L(plural(m.cheats, 'Cheat-Datei', 'Cheat-Dateien'), plural(m.cheats, 'cheat file', 'cheat files')));
  return bits.join(', ');
}

async function afterModAdd(r) {
  if (r && r.pending) r = await pickModCandidates(r);
  if (!r || !r.installed || !r.installed.length) return;
  S.mods.data = S.mods.data && modsPending() ? S.mods.data : null;
  await loadMods();
  const added = (S.mods.data ? S.mods.data.mods : []).filter((m) => r.installed.includes(m.name));
  const code = added.some(hasCode);
  toast(L(`${r.installed.join(', ')} installiert. Gilt beim nächsten Start${code ? ', der dann ein paar Minuten länger dauert' : ''}.`,
    `${r.installed.join(', ')} installed. Applies at the next start${code ? ', which then takes a few minutes longer' : ''}.`), 'ok', 6000);
}

async function pickModCandidates(r) {
  const chosen = new Set(r.candidates.map((c) => c.rel));
  const ok = await dialog({
    title: L('Welche Mods?', 'Which mods?'),
    body: [
      h('div', { text: L(`In ${r.source} liegen ${r.candidates.length} Mods. Sind es Varianten desselben Mods, wähle nur eine.`,
        `${r.source} holds ${r.candidates.length} mods. If they are variants of one mod, choose only one.`) }),
      h('div', { class: 'cands' }, r.candidates.map((c) => h('label', { class: 'check cand' },
        h('input', { type: 'checkbox', checked: true, onchange: (e) => { if (e.target.checked) chosen.add(c.rel); else chosen.delete(c.rel); } }),
        h('span', {}, h('span', { text: c.name }), h('span', { class: 'faint small', text: c.rel && c.rel !== c.name ? `  ${c.rel}` : '' }),
          h('span', { class: 'cand-meta', text: modMeta(c) })))))
    ],
    ok: L('Installieren', 'Install')
  });
  if (!ok || !chosen.size) { await api.cancelPending(r.pending).catch(() => {}); return null; }
  return attempt(() => api.installPicked(r.pending, [...chosen]));
}

async function withModsBusy(fn) {
  S.mods.busy = true; rerender();
  try { return await fn(); } finally { S.mods.busy = false; rerender(); }
}
async function addMod(kind) {
  const r = await withModsBusy(() => attempt(() => api.addMod(kind)));
  await afterModAdd(r);
}
async function dropModFiles(files) {
  for (const f of files) {
    const p = api.pathForFile(f);
    if (!p) continue;
    const r = await withModsBusy(() => attempt(() => api.addModPath(p)));
    await afterModAdd(r);
  }
}

async function removeMod(m) {
  const ok = await dialog({
    title: L(`${m.name} entfernen`, `Remove ${m.name}`),
    body: L(`Der Ordner kommt in den Papierkorb.${hasCode(m) ? ' Der nächste Start baut den Spielcode ohne ihn neu, das dauert ein paar Minuten.' : ''}`,
      `The folder goes to the recycle bin.${hasCode(m) ? ' The next start rebuilds the game code without it, which takes a few minutes.' : ''}`),
    ok: L('In den Papierkorb', 'Move to recycle bin'), danger: true
  });
  if (ok && await attempt(() => api.removeMod(m.name), L(`${m.name} liegt im Papierkorb.`, `${m.name} is in the recycle bin.`))) loadMods();
}

function modRow(m, i, count) {
  const M = S.mods;
  const on = !M.disabled.has(m.name);
  const notes = modNotes(m);
  const lock = running();
  const row = h('div', { class: 'mod' + (on ? '' : ' off'), draggable: listable(m.name) ? 'true' : undefined,
    ondragstart: (e) => { M.drag = m.name; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', m.name); row.classList.add('lifted'); },
    ondragend: () => { M.drag = null; document.querySelectorAll('.mod').forEach((x) => x.classList.remove('lifted', 'drop-before', 'drop-after')); },
    ondragover: (e) => {
      if (!M.drag || M.drag === m.name) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
      row.classList.toggle('drop-after', after); row.classList.toggle('drop-before', !after);
    },
    ondragleave: () => row.classList.remove('drop-before', 'drop-after'),
    ondrop: (e) => {
      if (!M.drag) return;
      e.preventDefault();
      const after = row.classList.contains('drop-after');
      const name = M.drag;
      M.drag = null;
      const o = M.order.filter((n) => n !== name);
      o.splice(o.indexOf(m.name) + (after ? 1 : 0), 0, name);
      M.order = o;
      rerender();
    } },
  h('div', { class: 'mod-rank', title: L('Ziehen zum Verschieben', 'Drag to move') }, glyph('grip'), h('span', { text: String(i + 1) })),
  h('div', { class: 'mod-body' },
    h('div', { class: 'mod-name' }, h('span', { text: m.name }), notes.map((n) => h('span', { class: 'tag ' + n.level, text: n.tag }))),
    h('div', { class: 'mod-meta', text: modMeta(m) }),
    notes.length ? h('div', { class: 'mod-notes' }, notes.map((n) => h('div', { class: n.level },
      n.text, n.fix ? h('button', { class: 'btn small', style: 'margin-left:10px', text: L('Reparieren', 'Fix'), disabled: lock,
        onclick: async () => { if (await attempt(() => api.fixNestedMod(m.name), L(`${m.name} ist repariert.`, `${m.name} is fixed.`))) loadMods(); } }) : null))) : null,
    hasCode(m) || M.noCode.has(m.name) ? h('label', { class: 'check nocode', title: L('Lässt Code weg, den der Port nicht ausführen kann. Spieldateien, Cheats und funktionierende Patches laden weiter.',
      'Leaves out code the port cannot run. Game files, cheats and working patches still load.') },
    h('input', { type: 'checkbox', checked: M.noCode.has(m.name), onchange: (e) => { if (e.target.checked) M.noCode.add(m.name); else M.noCode.delete(m.name); rerender(); } }),
    L('Ohne Code nutzen', 'Use without its code')) : null),
  h('div', { class: 'mod-ctl' },
    h('button', { class: 'icon-btn', title: L('Nach oben', 'Move up'), 'aria-label': L(`${m.name} nach oben`, `Move ${m.name} up`), disabled: i === 0, onclick: () => moveMod(m.name, i - 1), html: GLYPHS.up }),
    h('button', { class: 'icon-btn', title: L('Nach unten', 'Move down'), 'aria-label': L(`${m.name} nach unten`, `Move ${m.name} down`), disabled: i === count - 1, onclick: () => moveMod(m.name, i + 1), html: GLYPHS.down }),
    h('button', { class: 'icon-btn', title: L('Ordner öffnen', 'Open folder'), 'aria-label': L(`Ordner von ${m.name} öffnen`, `Open the folder of ${m.name}`), onclick: () => attempt(() => api.openMod(m.name)), html: GLYPHS.folder }),
    h('button', { class: 'icon-btn', title: L('Entfernen', 'Remove'), 'aria-label': L(`${m.name} entfernen`, `Remove ${m.name}`), disabled: lock, onclick: () => removeMod(m), html: GLYPHS.trash }),
    h('button', { class: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': L(`${m.name} aktiv`, `${m.name} on`), title: on ? L('An', 'On') : L('Aus', 'Off'),
      onclick: () => { if (on) M.disabled.add(m.name); else M.disabled.delete(m.name); rerender(); } })));
  return row;
}

function viewMods() {
  const M = S.mods;
  const page = h('div', { class: 'page' });
  page.append(h('div', { class: 'page-head' }, h('div', {},
    h('h1', { text: 'Mods' }),
    h('p', { class: 'lede', text: L('Ändern zwei Mods dieselbe Datei, gewinnt der obere. Reihenfolge und Schalter gelten beim nächsten Start.',
      'When two mods change the same file, the upper one wins. Order and switches apply at the next start.') })),
  hasInstall() ? h('div', { class: 'head-actions' },
    h('button', { class: 'btn quiet', onclick: () => attempt(() => api.openMods()) }, glyph('folder'), L('Mod-Ordner', 'Mods folder')),
    h('button', { class: 'btn', onclick: () => addMod('folder'), disabled: M.busy }, L('Ordner hinzufügen', 'Add a folder')),
    h('button', { class: 'btn lit', onclick: () => addMod('archive'), disabled: M.busy }, glyph('plus'), L('Mod installieren', 'Install a mod'))) : null));
  if (!hasInstall()) return needsInstallNote(page);
  if (!M.data) { page.append(h('p', { class: 'muted', text: L('Lese den Mod-Ordner …', 'Reading the mods folder …') })); return page; }

  if (running()) page.append(h('div', { class: 'notice', text: L('Das Spiel läuft. Neue Reihenfolge und Schalter speicherst du nach dem Beenden; Entfernen geht dann auch.',
    'The game is running. Save a new order and switches after you quit; removing works then too.') }));
  if (M.busy) page.append(h('div', { class: 'notice lit', text: L('Entpacke und prüfe den Mod …', 'Unpacking and checking the mod …') }));

  const mods = M.order.map((n) => M.data.mods.find((x) => x.name === n)).filter(Boolean);
  if (mods.length) {
    page.append(h('div', { class: 'mods-head' },
      h('span', { class: 'path', text: M.data.dir }),
      h('span', { class: 'faint small', text: L(`${plural(mods.length, 'Mod', 'Mods')}, ${mods.length - M.disabled.size} an`, `${plural(mods.length, 'mod', 'mods')}, ${mods.length - M.disabled.size} on`) })));
    page.append(h('div', { class: 'mods' }, mods.map((m, i) => modRow(m, i, mods.length))));
    page.append(h('p', { class: 'faint small drop-hint', text: L('ZIP, 7z oder Ordner auch einfach auf das Fenster ziehen.', 'You can also drop a ZIP, 7z or folder onto the window.') }));
  } else {
    page.append(h('div', { class: 'mods-empty' },
      h('h2', { text: L('Noch keine Mods', 'No mods yet') }),
      h('p', { class: 'muted', text: L('Zieh ein ZIP, 7z oder einen Ordner auf das Fenster oder installiere über den Knopf oben. Es passen Mods für die Switch-Fassung mit romfs, exefs oder cheats, etwa von GameBanana.',
        'Drop a ZIP, 7z or folder onto the window or use the button above. Mods for the Switch version with romfs, exefs or cheats fit, for example from GameBanana.') }),
      h('div', { class: 'path', text: M.data.dir })));
  }

  if (modsPending()) {
    page.append(h('div', { class: 'savebar' },
      h('span', { text: L('Reihenfolge oder Schalter geändert', 'Order or switches changed') }),
      h('div', { style: 'display:flex;gap:8px' },
        h('button', { class: 'btn quiet', text: L('Verwerfen', 'Discard'), onclick: () => { M.data = null; loadMods(); } }),
        h('button', { class: 'btn lit', text: L('Speichern', 'Save'), disabled: running(), onclick: saveMods }))));
  }

  const emu = M.data.emulator || [];
  if (emu.length) {
    page.append(h('hr', { class: 'rule' }));
    page.append(h('h2', { text: L('Aus Emulatoren übernehmen', 'Take over from emulators') }));
    page.append(h('p', { class: 'muted small', style: 'margin:0 0 12px', text: L('Mod-Ordner von Emulatoren auf diesem PC. Übernehmen kopiert den Mod in den Port, das Original bleibt.',
      'Mod folders of emulators on this PC. Taking one over copies it into the port; the original stays.') }));
    page.append(h('div', { class: 'mods emu' }, emu.map((m) => {
      const notes = modNotes(m);
      return h('div', { class: 'mod' },
        h('div', { class: 'mod-rank' }),
        h('div', { class: 'mod-body' },
          h('div', { class: 'mod-name' }, h('span', { text: m.name }), h('span', { class: 'tag', text: m.emulator }), notes.filter((n) => n.level).map((n) => h('span', { class: 'tag ' + n.level, text: n.tag }))),
          h('div', { class: 'mod-meta', text: modMeta(m) || L('leer', 'empty') }),
          notes.filter((n) => n.level).length ? h('div', { class: 'mod-notes' }, notes.filter((n) => n.level).map((n) => h('div', { class: n.level, text: n.text }))) : null),
        h('div', { class: 'mod-ctl' }, m.present
          ? h('span', { class: 'tag ok', text: L('schon im Port', 'already in the port') })
          : notes.some((n) => n.id === 'empty') || (notes.some((n) => n.id === 'ultracam') && !m.files && !m.cheats)
            ? h('span', { class: 'faint small', text: L('nichts für den Port', 'nothing for the port') })
            : h('button', { class: 'btn small', text: L('Übernehmen', 'Take over'), disabled: M.busy,
              onclick: async () => afterModAdd(await withModsBusy(() => attempt(() => api.importMod(m.dir)))) })));
    })));
  }

  page.append(h('hr', { class: 'rule' }));
  page.append(h('div', { class: 'mods-foot' },
    h('p', { class: 'muted small', text: L('Ob ein Mod wirklich läuft, zeigt das Spiel unter F1 im Reiter Mods. Die Datei logs\\totk.log nennt jeden Mod in Zeilen mit „mods:“.',
      'Whether a mod really runs shows in the game under F1, tab Mods. The file logs\\totk.log names every mod in lines starting with "mods:".') }),
    h('button', { class: 'btn quiet', onclick: () => api.open('log') }, glyph('folder'), L('Log-Ordner', 'Log folder'))));
  return page;
}

// ---- build ----------------------------------------------------------------------------------------------------------

function defaultGameLang() { return LANG === 'en' ? 'en-US' : 'de'; }

async function loadBuild() {
  const info = await attempt(() => api.buildInfo());
  if (info) S.build.info = info;
  if (!S.build.form) {
    const r = (info && info.recent) || {};
    const i = inst();
    S.build.form = { base: r.base || '', update: r.update || '', keys: r.keys || '', firmware: r.firmware || '',
      dest: (i && i.install) || r.dest || '', lang: defaultGameLang(), dlss: true, fsr: false, verify: false };
  }
  if (S.view === 'build') rerender();
}

function cat(id, params) {
  const c = S.build.catalog || (S.build.info && S.build.info.catalog) || {};
  const t = c[id] || id;
  const p = { game_exe: 'totk.exe', ...(params || {}) };
  return t.replace(/\{(\w+)\}/g, (m, k) => (p[k] !== undefined ? String(p[k]) : m));
}

async function startRun(setup, form, title) {
  try { S.build.catalog = await api.buildCatalog(setup.dir); } catch { S.build.catalog = null; }
  S.build.run = { title, setup, steps: [], state: {}, phase: {}, messages: [], space: null, end: null, started: Date.now(), dest: form.dest };
  S.build.log = [];
  const ok = await attempt(() => api.startBuild(setup.dir, form));
  if (!ok) S.build.run = null;
  rerender();
  return !!ok;
}

function onBuildEvent(e) {
  const run = S.build.run;
  if (!run) return;
  if (e.type === 'plan') {
    const all = [...(e.run || []), ...Object.keys(e.skip || {})];
    const order = ['check', 'kit', 'fonts', 'extract', 'lift', 'compile', 'prepare', 'pc_prompts', 'shapes', 'dlss', 'fsr', 'cleanup'];
    run.steps = all.sort((a, b) => (order.indexOf(a) + 99) % 99 - (order.indexOf(b) + 99) % 99);
    for (const s of run.steps) run.state[s] = run.state[s] || (e.skip && s in e.skip ? 'skipped' : 'pending');
  } else if (e.type === 'step') {
    if (!run.steps.includes(e.step)) run.steps.push(e.step);
    run.state[e.step] = e.state === 'started' ? 'running' : e.state;
    if (e.state !== 'started') delete run.phase[e.step];
  } else if (e.type === 'progress') {
    if (!run.steps.includes(e.step)) run.steps.push(e.step);
    run.state[e.step] = 'running';
    run.phase[e.step] = e;
  } else if (e.type === 'space') {
    run.space = e;
  } else if (e.type === 'warning' || e.type === 'error') {
    run.messages.push({ kind: e.type, id: e.id, params: e.params });
    if (e.type === 'error' && e.step) run.state[e.step] = 'failed';
  } else if (e.type === 'end') {
    run.end = e;
  }
  if (S.view === 'build' || S.view === 'setup') rerender(); else renderRailStatus();
}

function phaseText(p) {
  let t = cat(`phase.${p.step}.${p.phase}`);
  if (p.total) {
    const byte = /byte/i.test(p.unit || '') || p.unit === 'B';
    t += byte ? L(`: ${fmtBytes(p.done)} von ${fmtBytes(p.total)}`, `: ${fmtBytes(p.done)} of ${fmtBytes(p.total)}`)
      : L(`: ${p.done} von ${p.total}`, `: ${p.done} of ${p.total}`) + (p.unit ? ' ' + p.unit : '');
  }
  return t;
}

// The live view of a setup run. onClose and closeText replace the close button once the run has ended.
function viewRun({ onClose, closeText } = {}) {
  const run = S.build.run;
  const box = h('section', {});
  const done = !!run.end;
  const result = run.end && run.end.result;
  const close = onClose || (() => { S.build.run = null; refreshState(); loadBuild(); });
  box.append(h('div', { class: 'page-head', style: 'margin-bottom:6px' },
    h('div', {}, h('h2', { text: run.title }), h('p', { class: 'muted small', style: 'margin:0', text: `Setup ${run.setup.version || ''}` })),
    done ? h('button', { class: 'btn', text: closeText || L('Schließen', 'Close'), onclick: close })
      : h('button', { class: 'btn danger', text: run.cancelling ? cat('ui.cancelling') : cat('ui.cancel'), disabled: run.cancelling, onclick: async () => {
        const ok = await dialog({ title: L('Build abbrechen?', 'Cancel the build?'), body: cat('ui.cancelled_text'), ok: L('Abbrechen', 'Cancel build'), cancel: L('Weiterlaufen lassen', 'Keep going'), danger: true });
        if (ok) { run.cancelling = true; rerender(); api.cancelBuild(); }
      } })));
  if (run.space) {
    const sp = run.space, gb = (n) => dec(n / 1e9);
    box.append(h('p', { class: 'muted small', text: sp.same_disk || !sp.temp_need
      ? L(`Platz auf ${sp.dest}: ${gb(sp.need)} GB nötig, ${gb(sp.free)} GB frei.`, `Space on ${sp.dest}: ${gb(sp.need)} GB needed, ${gb(sp.free)} GB free.`)
      : L(`Platz: ${gb(sp.need)} GB von ${gb(sp.free)} GB auf dem Spielordner, ${gb(sp.temp_need)} GB von ${gb(sp.temp_free)} GB im Temp-Ordner.`,
        `Space: ${gb(sp.need)} of ${gb(sp.free)} GB at the game folder, ${gb(sp.temp_need)} of ${gb(sp.temp_free)} GB in the temp folder.`) }));
  }
  const steps = run.steps.length ? run.steps : ['check'];
  box.append(h('div', { class: 'steps' }, steps.map((s) => {
    const state = run.state[s] || (run.steps.length ? 'pending' : 'running');
    const p = run.phase[s];
    const pct = p && p.total ? Math.min(100, (p.done / p.total) * 100) : null;
    return h('div', { class: 'step ' + state },
      h('span', { class: 'mark' }),
      h('div', {}, h('div', { class: 'name', text: cat('step.' + s) }),
        p ? h('div', { class: 'phase', text: phaseText(p) }) : null,
        pct !== null ? h('div', { class: 'bar' }, h('i', { style: `width:${pct}%` })) : null),
      h('span', { class: 'state', text: cat('ui.state_' + state) }));
  })));
  run.messages.forEach((m) => box.append(h('div', { class: 'msg ' + m.kind, text: cat(m.id, m.params) })));
  if (done) {
    const mins = run.end.seconds ? Math.round(run.end.seconds / 60) : null;
    box.append(h('div', { class: 'msg ' + (result === 'ok' ? 'ok' : 'error'), text: `${cat('ui.result_' + result)}${mins !== null ? L(` (${mins} Min.)`, ` (${mins} min)`) : ''}.` }));
    if (result === 'cancelled') box.append(h('p', { class: 'muted small', text: cat('ui.cancelled_text') }));
  }
  box.append(h('details', { class: 'more', style: 'margin-top:16px' }, h('summary', { text: L(`Ausgabe (${S.build.log.length} Zeilen)`, `Output (${S.build.log.length} lines)`) }),
    h('div', { class: 'log', text: S.build.log.slice(-400).join('\n') })));
  return box;
}

// A path field with a picker; obj[key] holds the value.
function field(label, obj, key, kind, hint, { onPick } = {}) {
  return h('div', { class: 'field' },
    h('label', { text: label }),
    h('div', { class: 'pick' },
      h('input', { class: 'text-input', type: 'text', value: obj[key] || '', spellcheck: 'false', 'aria-label': label,
        onchange: (e) => { obj[key] = e.target.value.trim(); if (onPick) onPick(obj[key]); else rerender(); } }),
      h('button', { class: 'btn', text: L('Wählen', 'Choose'), onclick: async () => {
        const p = await attempt(() => api.pickFile(kind));
        if (p) { obj[key] = p; if (onPick) onPick(p); else rerender(); }
      } })),
    hint ? (hint instanceof Node ? hint : h('div', { class: 'faint small', style: 'margin-top:4px', text: hint })) : null);
}

// Update files the port does not build from.
function updateProblem(file) {
  const name = (file || '').split(/[\\/]/).pop();
  if (/\b1\.4\.2\b|\[v655360\]/.test(name)) return L('Update 1.4.2 baut der Port nicht. Nimm 1.4.3, 1.2.1 oder 1.1.0.', 'The port does not build from update 1.4.2. Use 1.4.3, 1.2.1 or 1.1.0.');
  if (/\b1\.(1\.[12]|2\.0|3\.\d|4\.[01])\b|\[v(196608|262144|327680|458752|524288|589824)\]/.test(name)) {
    return L('Diese Update-Version baut der Port nicht. Nimm 1.4.3, 1.2.1 oder 1.1.0.', 'The port does not build from this update version. Use 1.4.3, 1.2.1 or 1.1.0.');
  }
  return null;
}

function gameLangOptions() {
  const s = S.schema.settings.lang;
  return (s && s.options ? s.options : []).filter((o) => o.value);
}
const needsFirmware = (code) => ['ko', 'zh-Hans', 'zh-Hant'].includes(code);

function viewBuild() {
  const page = h('div', { class: 'page' });
  page.append(h('div', { class: 'page-head' }, h('div', {},
    h('h1', { text: L('Build und Updates', 'Build and updates') }),
    h('p', { class: 'lede', text: L('Der Port baut sich aus deinem eigenen Spiel. Hier prüfst du die Installation, wechselst die Spielversion oder holst eine neue Version des Ports.',
      'The port builds itself from your own game. Here you check the install, switch the game version or get a new version of the port.') }))));
  const b = S.build;
  if (b.run) { page.append(viewRun()); return page; }
  if (!b.info) { page.append(h('p', { class: 'muted', text: L('Lese Installation …', 'Reading the install …') })); return page; }
  const i = inst() || {};
  if (!i.ok) needsInstallNote(page);
  const setup = b.info.setups[0] || null;

  page.append(h('dl', { class: 'facts-table' },
    h('dt', { text: L('Spielordner', 'Game folder') }), h('dd', { text: i.ok ? i.install : L('noch keiner', 'none yet') }),
    h('dt', { text: 'Port' }), h('dd', { text: i.release || '–' }),
    h('dt', { text: L('Spielversion', 'Game version') }), h('dd', { text: i.gameVersion || '–' }),
    h('dt', { text: L('Zuletzt gebaut', 'Last built') }), h('dd', { text: i.built ? fmtDate(Date.parse(i.built)) : '–' }),
    h('dt', { text: 'NVIDIA DLSS' }), h('dd', { text: i.ok ? (i.dlss ? L('vorhanden', 'present') : L('nicht geladen', 'not loaded')) : '–' }),
    h('dt', { text: 'Setup' }), h('dd', {}, setup ? L(`${setup.version} in ${setup.dir}`, `${setup.version} in ${setup.dir}`) : L('nicht gefunden', 'not found'), ' ',
      h('button', { class: 'btn quiet small', text: L('anderen wählen', 'choose another'), onclick: async () => { if (await attempt(() => api.pickSetup())) loadBuild(); } }))));

  // updates
  page.append(h('hr', { class: 'rule' }));
  const up = b.update;
  const upBox = h('section', {}, h('h2', { text: L('Neue Version des Ports', 'New version of the port') }));
  if (!up) {
    upBox.append(h('p', { class: 'muted', text: L('Fragt bei GitHub nach dem neuesten Release. Heruntergeladen wird nur, wenn du es startest.', 'Asks GitHub for the newest release. Nothing downloads until you start it.') }),
      h('button', { class: 'btn', text: L('Nach Updates suchen', 'Check for updates'), onclick: async () => { b.update = { checking: true }; rerender(); b.update = (await attempt(() => api.checkUpdate())) || null; rerender(); } }));
  } else if (up.checking) {
    upBox.append(h('p', { class: 'muted', text: L('Frage GitHub …', 'Asking GitHub …') }));
  } else if (!up.newer) {
    upBox.append(h('p', {}, L(`Du hast die neueste Version (${up.version}, erschienen ${fmtDate(Date.parse(up.published))}).`, `You have the newest version (${up.version}, released ${fmtDate(Date.parse(up.published))}).`)),
      h('button', { class: 'btn quiet', text: L('Release-Seite', 'Release page'), onclick: () => api.link(up.page) }));
  } else {
    const have = b.info.setups.find((s) => (s.version || '').split('+')[0] === up.version);
    upBox.append(h('p', {}, up.installed
      ? L(`Version ${up.version} ist erschienen (${fmtDate(Date.parse(up.published))}). Installiert ist ${up.installed}.`, `Version ${up.version} is out (${fmtDate(Date.parse(up.published))}). Installed is ${up.installed}.`)
      : L(`Neueste Version: ${up.version} (${fmtDate(Date.parse(up.published))}).`, `Newest version: ${up.version} (${fmtDate(Date.parse(up.published))}).`)));
    if (b.download) {
      const pct = b.download.total ? Math.round((b.download.done / b.download.total) * 100) : 0;
      upBox.append(h('p', { class: 'muted', text: b.download.phase === 'extract' ? L('Entpacke …', 'Unpacking …') : L(`Lade ${up.asset.name}: ${fmtBytes(b.download.done)} von ${fmtBytes(b.download.total)}`, `Downloading ${up.asset.name}: ${fmtBytes(b.download.done)} of ${fmtBytes(b.download.total)}`) }),
        h('div', { class: 'bar', style: 'max-width:420px' }, h('i', { style: `width:${pct}%` })));
    } else if (have) {
      upBox.append(h('button', { class: 'btn lit', disabled: running() || !i.ok, onclick: () => startRun(have, { dest: i.install }, L(`Update auf ${up.version}`, `Update to ${up.version}`)) }, L(`Mit ${up.version} neu bauen`, `Rebuild with ${up.version}`)));
    } else if (up.asset) {
      upBox.append(h('div', { style: 'display:flex;gap:8px' },
        h('button', { class: 'btn lit', disabled: !i.ok, onclick: async () => {
          b.download = { done: 0, total: up.asset.size };
          rerender();
          const r = await attempt(() => api.downloadUpdate(), (x) => L(`Setup ${x.version} liegt bereit.`, `Setup ${x.version} is ready.`));
          b.download = null;
          await loadBuild();
          if (!r) rerender();
        } }, L(`Herunterladen (${fmtBytes(up.asset.size)})`, `Download (${fmtBytes(up.asset.size)})`)),
        h('button', { class: 'btn quiet', text: L('Was ist neu', 'What\'s new'), onclick: () => api.link(up.page) })),
      h('p', { class: 'faint small', text: L('Das Setup landet neben dem Spielordner. Spielstände, totk.ini und das entpackte Spiel bleiben beim Neubau erhalten.',
        'The setup goes next to the game folder. Saves, totk.ini and the unpacked game stay when you rebuild.') }));
    }
  }
  page.append(upBox);

  // repair and rebuild
  page.append(h('hr', { class: 'rule' }));
  const f = b.form;
  const upd = updateProblem(f.update);
  page.append(h('div', { class: 'cols' },
    h('section', {},
      h('h2', { text: L('Installation prüfen', 'Check the install') }),
      h('p', { class: 'muted', text: L('Prüft jede Datei gegen ihre Prüfsumme und baut nur nach, was fehlt oder sich geändert hat. Dauert ein paar Minuten.',
        'Checks every file against its checksum and rebuilds only what is missing or changed. Takes a few minutes.') }),
      h('button', { class: 'btn lit', disabled: !setup || !i.ok || running(), onclick: () => startRun(setup, { dest: i.install, verify: true }, L('Installation prüfen', 'Check the install')) }, L('Prüfen und reparieren', 'Check and repair')),
      !setup ? h('p', { class: 'faint small', text: L('Dafür braucht es den Setup-Ordner (TotK-Setup-…-windows).', 'This needs the setup folder (TotK-Setup-…-windows).') }) : null),
    h('section', {},
      h('h2', { text: L('Spielversion wechseln', 'Switch the game version') }),
      h('p', { class: 'muted', text: L('Baut den Port aus einem anderen Update neu, etwa 1.4.3. Spielstände und totk.ini bleiben. Die Schlüsseldatei liest nur das Setup, der Launcher gibt nur ihren Pfad weiter.',
        'Rebuilds the port from another update, such as 1.4.3. Saves and totk.ini stay. Only the setup reads the keys file; the launcher just passes its path on.') }),
      h('div', { class: 'form' },
        field(L('Hauptspiel 1.0.0 (XCI, NSP, NSZ)', 'Base game 1.0.0 (XCI, NSP, NSZ)'), f, 'base', 'base'),
        field(L('Update 1.1.0, 1.2.1 oder 1.4.3 (NSP, NSZ)', 'Update 1.1.0, 1.2.1 or 1.4.3 (NSP, NSZ)'), f, 'update', 'update',
          upd ? h('div', { class: 'small', style: 'margin-top:4px;color:var(--warn)', text: upd }) : null),
        field('prod.keys', f, 'keys', 'keys'),
        field(L('Spielordner', 'Game folder'), f, 'dest', 'dest', L('Ein leerer Ordner für eine zweite Installation oder der bestehende.', 'An empty folder for a second install, or the existing one.')),
        h('div', { class: 'checks' },
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.dlss, onchange: (e) => { f.dlss = e.target.checked; } }), L('NVIDIA DLSS laden', 'Load NVIDIA DLSS')),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.fsr, onchange: (e) => { f.fsr = e.target.checked; } }), L('AMD FSR 4 laden', 'Load AMD FSR 4'))),
        h('div', {}, h('button', { class: 'btn', disabled: !setup || running(), onclick: async () => {
          if (!f.base || !f.update || !f.keys || !f.dest) return toast(L('Hauptspiel, Update, prod.keys und Spielordner werden gebraucht.', 'Base game, update, prod.keys and game folder are needed.'), 'error');
          const ok = await dialog({ title: L('Neu bauen', 'Rebuild'),
            body: L(`Das Setup baut den Port in ${f.dest} aus ${f.update.split(/[\\/]/).pop()}. Beim ersten Mal dauert das 15 bis 40 Minuten.`,
              `The setup builds the port in ${f.dest} from ${f.update.split(/[\\/]/).pop()}. The first time this takes 15 to 40 minutes.`),
            ok: L('Bauen', 'Build') });
          if (ok) startRun(setup, { ...f, verify: false }, L('Neu bauen', 'Rebuild'));
        } }, L('Bauen', 'Build')))))));
  return page;
}

// ---- first start: setup -----------------------------------------------------------------------------------------------

const NEED_BYTES = 36e9;   // about what the setup needs at its peak (extracted game, work files, the built port)

async function loadSetup(root) {
  const w = S.wiz;
  const scan = await attempt(() => api.setupScan(root || w.root || undefined));
  if (!scan) return;
  w.scan = scan;
  w.root = scan.root;
  w.free = scan.free;
  if (!w.setupDir || !scan.setups.some((s) => s.dir === w.setupDir)) w.setupDir = scan.setups[0] ? scan.setups[0].dir : null;
  if (!w.form) {
    const r = scan.recent || {};
    w.form = { base: r.base || '', update: r.update || '', keys: scan.keys[0] || r.keys || '', firmware: scan.firmware[0] || r.firmware || '',
      lang: defaultGameLang(), dlss: scan.gpu === 'nvidia', fsr: scan.gpu === 'amd' };
  }
  if (S.view === 'setup') rerender();
}

const gameDir = () => `${S.wiz.root.replace(/[\\/]+$/, '')}\\Game`;

function wizSteps(current) {
  const list = [['place', L('Ort und Setup', 'Location and setup')], ['files', L('Spieldateien', 'Game files')], ['build', L('Bauen', 'Build')]];
  const at = list.findIndex(([id]) => id === current);
  return h('ol', { class: 'wiz-steps' }, list.map(([id, label], i) =>
    h('li', { class: i < at ? 'done' : i === at ? 'now' : '', 'aria-current': i === at ? 'step' : undefined },
      h('span', { class: 'n', text: String(i + 1) }), h('span', { text: label }))));
}

function viewSetup() {
  const w = S.wiz;
  const page = h('div', { class: 'page wiz' });
  if (w.step === 'build' && !S.build.run) w.step = 'files';
  page.append(h('div', { class: 'page-head' }, h('div', {},
    h('h1', { text: L('Einrichtung', 'Setup') }),
    h('p', { class: 'lede', text: L('Der Port baut Tears of the Kingdom aus deinem eigenen Spiel nach. Du brauchst das Hauptspiel 1.0.0, ein Update und deine prod.keys, alles von deiner eigenen Switch.',
      'The port rebuilds Tears of the Kingdom from your own copy of the game. You need the base game 1.0.0, an update and your prod.keys, all from your own Switch.') }))));
  if (w.step === 'intro') return wizIntro(page);
  page.append(wizSteps(w.step));
  if (!w.scan) { page.append(h('p', { class: 'muted', text: L('Schaue nach, was schon da ist …', 'Looking at what is already here …') })); return page; }
  if (w.step === 'place') return wizPlace(page);
  if (w.step === 'files') return wizFiles(page);
  return wizBuild(page);
}

function wizIntro(page) {
  const card = (title, text, onclick, lit) => h('button', { class: 'preset choice' + (lit ? ' active' : ''), onclick },
    h('h3', { text: title }), h('p', { text }));
  page.append(h('div', { class: 'choices' },
    card(L('Neu einrichten', 'Set up from scratch'), L('Setup holen, Spieldateien wählen, bauen. Beim ersten Mal dauert das 15 bis 40 Minuten.',
      'Get the setup, choose your game files, build. The first time this takes 15 to 40 minutes.'), () => { S.wiz.step = 'place'; rerender(); }, true),
    card(L('Schon gebaut', 'Already built'), L('Der Port liegt schon auf diesem PC. Wähle den Ordner mit totk.exe und totk-install.json.',
      'The port is already on this PC. Choose the folder with totk.exe and totk-install.json.'), pickInstall)));
  page.append(h('div', { class: 'actionbar' },
    h('span', { class: 'faint small', text: L('Die Einrichtung findest du jederzeit wieder auf der Startseite.', 'You can come back to setup from the home page at any time.') }),
    h('button', { class: 'btn quiet', text: L('Später', 'Later'), onclick: () => go('home') })));
  return page;
}

async function wizSetRoot(dir) {
  S.wiz.root = dir;
  S.wiz.free = await api.setupSpace(dir).catch(() => null);
  await loadSetup(dir);
}

function wizPlace(page) {
  const w = S.wiz, sc = w.scan;
  const low = w.free !== null && w.free < NEED_BYTES;
  const where = h('div', { class: 'small', style: 'margin-top:6px', text: (w.free !== null
    ? L(`Das Spiel kommt nach ${gameDir()}. Frei auf dem Laufwerk: ${dec(w.free / 1e9)} GB, der Build braucht etwa 36 GB.`,
      `The game goes to ${gameDir()}. Free on the drive: ${dec(w.free / 1e9)} GB, the build needs about 36 GB.`)
    : L(`Das Spiel kommt nach ${gameDir()}.`, `The game goes to ${gameDir()}.`)) });
  where.style.color = low ? 'var(--warn)' : 'var(--faint)';
  page.append(h('section', { class: 'wiz-block' },
    h('h2', { text: L('Ort', 'Location') }),
    field(L('Ordner für den Port', 'Folder for the port'), w, 'root', 'root', where, { onPick: (p) => wizSetRoot(p) })));

  const setupBlock = h('section', { class: 'wiz-block' },
    h('h2', { text: L('Setup des Ports', 'The port\'s setup') }),
    h('p', { class: 'muted', style: 'margin:0 0 14px;max-width:64ch', text: L('Das Setup ist das Installationsprogramm des Ports von GitHub. Es baut das Spiel aus deinen Dateien und wird danach für Updates und Reparaturen gebraucht.',
      'The setup is the port\'s installer from GitHub. It builds the game from your files and is needed later for updates and repairs.') }));
  const opts = h('div', { class: 'sources' });
  for (const s of sc.setups) {
    opts.append(h('button', { class: 'source', 'aria-pressed': String(s.dir === w.setupDir), onclick: () => { w.setupDir = s.dir; rerender(); } },
      h('div', { class: 'n', text: `TotK Recomp ${(s.version || '?').split('+')[0]}` }), h('div', { class: 'd', text: s.dir })));
  }
  for (const z of sc.zips) {
    if (sc.setups.some((s) => (s.version || '').split('+')[0] === z.version.split('+')[0])) continue;
    opts.append(h('button', { class: 'source', disabled: w.busy, onclick: async () => {
      w.busy = true; rerender();
      const dir = await attempt(() => api.setupUnzip(z.file, w.root), L('Setup entpackt.', 'Setup unpacked.'));
      w.busy = false;
      if (dir) w.setupDir = dir;
      await loadSetup();
    } }, h('div', { class: 'n', text: L(`${z.file.split(/[\\/]/).pop()} entpacken`, `Unpack ${z.file.split(/[\\/]/).pop()}`) }),
    h('div', { class: 'd', text: L(`liegt in ${z.file.replace(/[\\/][^\\/]+$/, '')}`, `found in ${z.file.replace(/[\\/][^\\/]+$/, '')}`) })));
  }
  if (!w.download) {
    opts.append(h('button', { class: 'source', disabled: w.busy, onclick: async () => {
      w.download = { done: 0, total: 0 }; w.busy = true; rerender();
      const r = await attempt(() => api.downloadUpdate(w.root), (x) => L(`Setup ${x.version} liegt bereit.`, `Setup ${x.version} is ready.`));
      w.download = null; w.busy = false;
      if (r) w.setupDir = r.dir;
      await loadSetup();
    } }, h('div', { class: 'n', text: sc.setups.length ? L('Neuestes von GitHub laden', 'Get the newest from GitHub') : L('Von GitHub laden', 'Get it from GitHub') }),
    h('div', { class: 'd', text: L('etwa 170 MB, landet im Ordner oben', 'about 170 MB, goes to the folder above') })));
  }
  opts.append(h('button', { class: 'source', disabled: w.busy, onclick: async () => {
    const s = await attempt(() => api.pickSetup());
    if (s) { w.setupDir = s.dir; await loadSetup(); }
  } }, h('div', { class: 'n', text: L('Ordner wählen', 'Choose a folder') }), h('div', { class: 'd', text: L('ein entpacktes TotK-Setup-…-windows', 'an unpacked TotK-Setup-…-windows') })));
  setupBlock.append(opts);
  if (w.download) {
    const d = w.download;
    const pct = d.total ? Math.round((d.done / d.total) * 100) : 0;
    setupBlock.append(h('p', { class: 'muted small', text: d.phase === 'extract' ? L('Entpacke …', 'Unpacking …')
      : d.total ? L(`Lade: ${fmtBytes(d.done)} von ${fmtBytes(d.total)}`, `Downloading: ${fmtBytes(d.done)} of ${fmtBytes(d.total)}`) : L('Frage GitHub …', 'Asking GitHub …') }),
    h('div', { class: 'bar', style: 'max-width:420px' }, h('i', { style: `width:${pct}%` })));
  } else if (!sc.setups.length) {
    setupBlock.append(h('p', { class: 'faint small', text: L('Auf diesem PC ist noch kein Setup. Downloads und Desktop sind schon durchsucht.', 'There is no setup on this PC yet. Downloads and the desktop have been searched.') }));
  }
  page.append(setupBlock);

  page.append(h('div', { class: 'actionbar' },
    h('button', { class: 'btn quiet', text: L('Zurück', 'Back'), onclick: () => { w.step = 'intro'; rerender(); } }),
    h('button', { class: 'btn lit', disabled: !w.setupDir || w.busy, onclick: async () => {
      w.scan.catalog = await api.buildCatalog(w.setupDir).catch(() => ({}));
      w.step = 'files'; go('setup');
    } }, L('Weiter', 'Next'))));
  return page;
}

function wizFiles(page) {
  const w = S.wiz, f = w.form, sc = w.scan;
  const upd = updateProblem(f.update);
  const keyHint = sc.keys.includes(f.keys)
    ? L('Gefunden im Ordner eines Emulators. Der Launcher gibt nur den Pfad an das Setup weiter und liest die Datei nicht.',
      'Found in an emulator folder. The launcher only passes the path to the setup and does not read the file.')
    : L('Der Launcher gibt nur den Pfad an das Setup weiter und liest die Datei nicht.', 'The launcher only passes the path to the setup and does not read the file.');
  const langSel = h('div', { class: 'select', style: 'max-width:none' }, h('select', { 'aria-label': L('Spielsprache', 'Game language'), onchange: (e) => { f.lang = e.target.value; rerender(); } },
    gameLangOptions().map((o) => h('option', { value: o.value, text: o.label, selected: o.value === f.lang }))));
  page.append(h('section', { class: 'wiz-block' },
    h('div', { class: 'form wiz-form' },
      field(L('Hauptspiel 1.0.0', 'Base game 1.0.0'), f, 'base', 'base', L('Als XCI, NSP oder NSZ, aus deiner eigenen Switch.', 'As XCI, NSP or NSZ, dumped from your own Switch.')),
      field('Update', f, 'update', 'update', upd ? h('div', { class: 'small', style: 'margin-top:4px;color:var(--warn)', text: upd })
        : L('1.4.3, 1.2.1 oder 1.1.0 als NSP oder NSZ. Andere Versionen baut der Port nicht.', '1.4.3, 1.2.1 or 1.1.0 as NSP or NSZ. The port does not build from other versions.')),
      field('prod.keys', f, 'keys', 'keys', keyHint),
      h('div', { class: 'field' }, h('label', { text: L('Spielsprache', 'Game language') }), langSel,
        h('div', { class: 'faint small', style: 'margin-top:4px', text: L('Texte und Sprachausgabe im Spiel. Lässt sich später unter Einstellungen ändern.', 'Text and voices in the game. You can change it later under Settings.') })),
      needsFirmware(f.lang) ? field(L('Switch-Firmware', 'Switch firmware'), f, 'firmware', 'firmware',
        L('Für die Schrift dieser Sprache. Ein Ordner Contents\\registered aus einem Emulator oder eine entpackte Firmware.', 'For this language\'s font. A Contents\\registered folder from an emulator, or an unpacked firmware.')) : null,
      h('div', { class: 'field' }, h('label', { text: L('Hochskalierung', 'Upscaling') }),
        h('div', { class: 'checks' },
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.dlss, onchange: (e) => { f.dlss = e.target.checked; } }), L('NVIDIA DLSS laden', 'Load NVIDIA DLSS')),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.fsr, onchange: (e) => { f.fsr = e.target.checked; } }), L('AMD FSR 4 laden', 'Load AMD FSR 4'))),
        h('div', { class: 'faint small', style: 'margin-top:4px', text: (sc.gpu === 'nvidia' ? L('Eine NVIDIA-Karte ist erkannt. ', 'An NVIDIA card was detected. ')
          : sc.gpu === 'amd' ? L('Eine AMD-Karte ist erkannt. ', 'An AMD card was detected. ') : '') +
          L('Beim Bauen lädt das Setup die Bibliothek von NVIDIA oder AMD herunter.', 'During the build the setup downloads the library from NVIDIA or AMD.') })))));

  const missing = !f.base || !f.update || !f.keys || (needsFirmware(f.lang) && !f.firmware);
  page.append(h('div', { class: 'actionbar' },
    h('button', { class: 'btn quiet', text: L('Zurück', 'Back'), onclick: () => { w.step = 'place'; rerender(); } }),
    h('div', { style: 'display:flex;align-items:center;gap:16px' },
      h('span', { class: 'faint small', text: missing ? L('Hauptspiel, Update und prod.keys fehlen noch.', 'Base game, update and prod.keys are still missing.')
        : L(`Baut nach ${gameDir()}. Beim ersten Mal 15 bis 40 Minuten.`, `Builds into ${gameDir()}. 15 to 40 minutes the first time.`) }),
      h('button', { class: 'btn lit', disabled: missing || !!upd || running() || !!S.build.run, onclick: wizStart }, L('Bauen', 'Build')))));
  return page;
}

async function wizStart() {
  const w = S.wiz, f = w.form;
  const setup = w.scan.setups.find((s) => s.dir === w.setupDir);
  if (!setup) return toast(L('Wähle zuerst ein Setup.', 'Choose a setup first.'), 'error');
  w.step = 'build';
  const form = { base: f.base, update: f.update, keys: f.keys, lang: f.lang, firmware: needsFirmware(f.lang) ? f.firmware : '',
    dest: gameDir(), dlss: f.dlss, fsr: f.fsr, verify: false };
  const ok = await startRun(setup, form, L('Erster Build', 'First build'));
  if (!ok) { w.step = 'files'; rerender(); }
}

function wizBuild(page) {
  const run = S.build.run;
  if (run.end && run.end.result === 'ok') {
    page.append(h('section', { class: 'wiz-done' },
      h('h2', { text: L('Fertig', 'Done') }),
      h('p', { text: L(`Tears of the Kingdom ist gebaut und liegt in ${run.dest}.`, `Tears of the Kingdom is built in ${run.dest}.`) }),
      h('p', { class: 'muted', text: L('Spielstände aus einem Emulator holst du unter Spielstände. Bildrate und Grafik stellst du unter Einstellungen ein.',
        'Bring saves over from an emulator under Saves. Frame rate and graphics are under Settings.') }),
      h('div', { style: 'display:flex;gap:8px;margin-top:18px' },
        h('button', { class: 'btn lit', text: L('Zur Startseite', 'Go to home'), onclick: wizFinish('home') }),
        h('button', { class: 'btn', text: L('Spielstände holen', 'Bring saves over'), onclick: wizFinish('saves') }))));
    return page;
  }
  page.append(viewRun({ closeText: L('Zurück zu den Spieldateien', 'Back to the game files'),
    onClose: () => { S.build.run = null; S.wiz.step = 'files'; refreshState().then(rerender); } }));
  return page;
}

function wizFinish(target) {
  return async () => {
    S.build.run = null;
    S.wiz = { step: 'intro', scan: null, root: '', free: null, setupDir: null, download: null, busy: false, form: null };
    await refreshState();
    S.settings.loaded = false;
    S.build.info = null; S.build.form = null;
    loadSettings();
    go(target);
  };
}

// ---- boot -----------------------------------------------------------------------------------------------------------

async function refreshState() {
  const st = await attempt(() => api.state());
  if (st) S.state = st;
}

const VIEWS = { home: viewHome, settings: viewSettings, mods: viewMods, saves: viewSaves, map: viewMap, build: viewBuild, lang: viewLang, setup: viewSetup };

// Files dropped on the window: mods on the mods page, nothing anywhere else (Electron would open the file).
function watchDrops() {
  const files = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const wanted = () => S.view === 'mods' && hasInstall() && !S.mods.busy;
  document.addEventListener('dragover', (e) => {
    if (S.mods.drag) return;
    e.preventDefault();
    const yes = files(e) && wanted();
    e.dataTransfer.dropEffect = yes ? 'copy' : 'none';
    document.body.classList.toggle('dropping', yes);
  });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dropping'); });
  document.addEventListener('drop', (e) => {
    if (S.mods.drag) return;
    e.preventDefault();
    document.body.classList.remove('dropping');
    if (files(e) && wanted()) dropModFiles([...e.dataTransfer.files]);
  });
}

async function boot() {
  document.querySelectorAll('.rail-glyph').forEach((el) => { el.innerHTML = GLYPHS[el.dataset.glyph]; });
  document.querySelectorAll('.rail-item').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
  watchDrops();
  await refreshState();
  setUiLang(S.state.uiLang);
  S.schema = await api.schema();
  renderRail();
  api.onGameStatus((st) => {
    const was = running();
    S.state.running = st;
    if (was && !st.running) {
      // the game may have saved and may have written totk.ini from its own menu (F1)
      refreshState().then(() => { loadHome(); if (S.view === 'saves') loadSaves(); if (S.view === 'mods' && !modsPending()) { S.mods.data = null; loadMods(); } if (S.view === 'map') loadMap(); reloadSettingValues(); });
    }
    if (S.view !== 'lang') rerender();
  });
  api.onBuildEvent(onBuildEvent);
  api.onBuildLog((l) => { S.build.log.push(...String(l).split(/\r?\n/).filter(Boolean)); if (S.build.log.length > 2000) S.build.log.splice(0, 1000); });
  api.onBuildExit(({ code }) => {
    const run = S.build.run;
    if (run && !run.end) run.end = { result: code === 0 ? 'ok' : code === 3 ? 'cancelled' : 'failed' };
    refreshState().then(() => { if (S.view === 'build' || S.view === 'setup') rerender(); renderRailStatus(); });
  });
  api.onUpdateProgress((p) => {
    if (S.wiz.download) { S.wiz.download = p; if (S.view === 'setup') rerender(); }
    if (S.build.download) { S.build.download = p; if (S.view === 'build') rerender(); }
  });
  setInterval(() => { if (S.view === 'home' && running()) rerender(); }, 30000);
  window.addEventListener('focus', () => { if (!running()) reloadSettingValues(); });
  if (!S.state.lang) go('lang');
  else if (!hasInstall()) go('setup');
  else go('home');
  loadSettings();
}

boot();
