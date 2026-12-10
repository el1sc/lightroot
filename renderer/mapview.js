'use strict';
/* global h, GLYPHS, L, tr, locale, S, api, attempt, dialog, toast, rerender, running, hasInstall, needsInstallNote,
   slotLabel, fmtDuration, fmtDate, plural, loadHome */
// The map page: the Zelda Map Marker (Projects\botw-map-marker) for the port's saves. Its save reader and planner
// (renderer/map/totk-save.js, botw-save.js) and marker data (renderer/map/markers-totk.js) load on the first visit.
// It loads before app.js and only touches app.js' helpers inside functions.

const MAP_TILES = 'https://objmap-totk.zeldamods.org/game_files/map/';
const MAP_LAYER_DIR = { G: 'Ground', S: 'Sky', D: 'Depths' };
const MAP_GRID = { x0: -4974.629, z0: -3974.629, w: 9949.258, h: 7949.258, cols: 10, rows: 8 };
const MAP_LAYERS = [
  { key: 'G', name: { de: 'Oberfläche', en: 'Surface' } },
  { key: 'S', name: { de: 'Himmel', en: 'Sky' } },
  { key: 'D', name: { de: 'Tiefen', en: 'Depths' } }
];

// Every category gets the stamp the game will show; the map draws that stamp's shape.
const MAP_GROUPS = [
  { name: { de: 'Sammeln', en: 'Collect' }, cats: [
    { key: 'korok', icon: 'leaf', on: true, name: { de: 'Krogs', en: 'Koroks' }, sub: { de: 'versteckt', en: 'hidden' } },
    { key: 'korok_carry', icon: 'leaf', name: { de: 'Krog-Freunde', en: 'Korok friends' }, sub: { de: 'zum Freund tragen', en: 'carry to the friend' } },
    { key: 'bubbul', icon: 'heart', name: { de: 'Bubbul-Frösche', en: 'Bubbul frogs' }, sub: { de: 'in Höhlen', en: 'in caves' } },
    { key: 'old_map', icon: 'chest', name: { de: 'Alte Karten', en: 'Old maps' } },
    { key: 'schematic', icon: 'sword', name: { de: 'Bauplan-Steine', en: 'Schematic stones' } },
    { key: 'yiga_schematic', icon: 'sword', name: { de: 'Yiga-Baupläne', en: 'Yiga schematics' }, sub: { de: 'Tiefen', en: 'Depths' } },
    { key: 'sage_will', icon: 'star', name: { de: 'Wille der Weisen', en: 'Sages\' wills' }, sub: { de: 'Himmel', en: 'Sky' } }
  ] },
  { name: { de: 'Orte', en: 'Places' }, cats: [
    { key: 'shrine', icon: 'star', name: { de: 'Schreine', en: 'Shrines' } },
    { key: 'lightroot', icon: 'ore', name: { de: 'Lichtwurzeln', en: 'Lightroots' }, sub: { de: 'Tiefen', en: 'Depths' } },
    { key: 'tower', icon: 'diamond', name: { de: 'Himmelstürme', en: 'Skyview towers' } },
    { key: 'cave', icon: 'diamond', name: { de: 'Höhlen', en: 'Caves' } },
    { key: 'well', icon: 'pot', name: { de: 'Brunnen', en: 'Wells' } },
    { key: 'chasm', icon: 'diamond', name: { de: 'Abgründe', en: 'Chasms' }, sub: { de: 'Wege in die Tiefen', en: 'ways into the Depths' } },
    { key: 'location', icon: 'human', name: { de: 'Ortsnamen', en: 'Place names' }, sub: { de: 'nicht besucht', en: 'not visited' } },
    { key: 'addison', icon: 'human', name: { de: 'Addison-Schilder', en: 'Addison signs' } }
  ] },
  { name: { de: 'Gegner', en: 'Foes' }, cats: [
    { key: 'hinox', icon: 'skull', name: { de: 'Hinox', en: 'Hinox' } },
    { key: 'talus', icon: 'skull', name: { de: 'Steinleiber', en: 'Talus' } },
    { key: 'molduga', icon: 'skull', name: { de: 'Moldoras', en: 'Molduga' } },
    { key: 'flux', icon: 'skull', name: { de: 'Flux-Konstrukte', en: 'Flux constructs' } },
    { key: 'frox', icon: 'skull', name: { de: 'Frox', en: 'Frox' }, sub: { de: 'Tiefen', en: 'Depths' } },
    { key: 'gleeok', icon: 'skull', name: { de: 'Gleeoks', en: 'Gleeoks' } }
  ] }
];
const MAP_CATS = MAP_GROUPS.flatMap((g) => g.cats);
const MAP_CAT = Object.fromEntries(MAP_CATS.map((c) => [c.key, c]));

// The stamp shapes, 12 x 12, for the list; the map draws the same outlines.
const MAP_ICON = {
  leaf: 'M6 .8Q11.2 6 6 11.2Q.8 6 6 .8z',
  star: 'M6 .4L7.3 4.7L11.6 6L7.3 7.3L6 11.6L4.7 7.3L.4 6L4.7 4.7z',
  ore: 'M11.2 6L8.6 10.5H3.4L.8 6L3.4 1.5H8.6z',
  diamond: 'M6 .6L10.9 6L6 11.4L1.1 6z',
  chest: 'M1.3 2.6H10.7V9.4H1.3z',
  skull: 'M1 2.6H11L6 10.9z',
  heart: 'M6 1.4A4.6 4.6 0 1 1 5.99 1.4z',
  pot: 'M6 1.2A4.8 4.8 0 1 1 5.99 1.2zM6 4A2 2 0 1 0 6.01 4z',
  sword: 'M4.8 .6H7.2V4.8H11.4V7.2H7.2V11.4H4.8V7.2H.6V4.8H4.8z',
  human: 'M6 .8L11.2 10.4H.8z'
};
const MAP_PATHS = {};

const MAP = {
  loaded: false, loading: null, error: null, slot: null, save: null, counts: {}, plan: null,
  mode: 'near', layer: 'G', areas: [], all: false, clear: false,
  view: null, box: null, canvas: null, tip: null, tiles: new Map(), tileErrors: 0, drag: null, queued: false,
  showImg: localStorage.getItem('map.img') !== '0', panelScroll: 0, isOwn: () => false
};

function loadMapScripts() {
  if (MAP.loading) return MAP.loading;
  const one = (src) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error(src));
    document.head.append(s);
  });
  MAP.loading = Promise.all(['map/totk-save.js', 'map/botw-save.js', 'map/markers-totk.js'].map(one)).then(() => {
    const T = window.TotkSave, TM = window.TOTK_MARKERS || {};
    const ids = Object.fromEntries(T.STAMPS.map((s) => [s.key, s.id]));
    for (const c of MAP_CATS) {
      const d = TM[c.key] || { markers: [] };
      c.markers = d.markers; c.kind = d.kind; c.done = d.done; c.stamp = ids[c.icon];
      c.on = !!c.on;
    }
    // stamps this page placed sit exactly on a marker; the next run replaces them
    MAP.isOwn = window.BotwSave.ownStampTest(MAP_CATS.map((c) => c.markers));
    for (const [k, d] of Object.entries(MAP_ICON)) MAP_PATHS[k] = new Path2D(d);
    MAP.loaded = true;
  });
  return MAP.loading;
}

async function loadMap() {
  if (!hasInstall()) return;
  try { await loadMapScripts(); } catch (e) { MAP.error = L('Die Kartendaten fehlen: ', 'The map data is missing: ') + e.message; }
  const port = await attempt(() => api.portSaves());
  if (port) S.port = port;
  const slots = (S.port && S.port.slots) || [];
  const keep = slots.some((s) => s.name === MAP.slot);
  const newest = slots.slice().sort((a, b) => b.modified - a.modified)[0];
  if (MAP.loaded) await openMapSlot(keep ? MAP.slot : newest ? newest.name : null, !keep);
  else if (S.view === 'map') rerender();
}

const mapPlayerLayer = (p) => (!p ? 'G' : p[1] > 750 ? 'S' : p[1] < -300 ? 'D' : 'G');

async function openMapSlot(name, refit) {
  MAP.slot = name;
  if (!name) { MAP.save = null; MAP.plan = null; if (S.view === 'map') rerender(); return; }
  const bytes = await attempt(() => api.readProgress(name));
  if (!bytes) return;
  try {
    MAP.save = new window.TotkSave.TotkSave(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    MAP.error = null;
  } catch (e) { MAP.save = null; MAP.error = e.message; }
  if (MAP.save) {
    MAP.counts = {};
    for (const c of MAP_CATS) {
      let open = 0, total = 0;
      for (const m of c.markers) {
        const f = MAP.save.markerDone(m, c);
        if (f === null) continue;
        total++;
        if (!f) open++;
      }
      MAP.counts[c.key] = { open, total };
    }
    if (refit) { MAP.layer = mapPlayerLayer(MAP.save.playerPos()); MAP.view = null; }
  }
  mapRecompute();
}

function mapInAreas(m) {
  return MAP.areas.some((a) => a.layer === (m.l || 'G') && m.p[0] >= a.x0 && m.p[0] <= a.x1 && m.p[2] >= a.z0 && m.p[2] <= a.z1);
}

const mapOpts = () => ({ clearStamps: MAP.clear, isOwn: MAP.isOwn });

function mapPlanFor(save) {
  const room = save.stampRoom(mapOpts());
  const area = MAP.mode === 'area';
  const cats = MAP_CATS.filter((c) => c.on).map((c) => ({ key: c.key, icon: c.stamp, kind: c.kind, done: c.done, markers: area ? c.markers.filter(mapInAreas) : c.markers }));
  const center = save.playerPos() || [0, 0, 0];
  const p = window.BotwSave.planStamps(save, cats, { onlyMissing: !MAP.all, center, room: room.room });
  p.room = room;
  p.center = center;
  return p;
}

function mapRecompute() {
  MAP.plan = MAP.save ? mapPlanFor(MAP.save) : null;
  if (S.view === 'map') rerender();
}

async function writeMapStamps() {
  const save = MAP.save;
  if (!save || !MAP.plan) return;
  const copy = new window.TotkSave.TotkSave(save.toArrayBuffer());
  const plan = mapPlanFor(copy);
  const res = copy.addStamps(plan.chosen.map((c) => ({ icon: c.icon, pos: c.m.p, layer: c.m.l })), mapOpts());
  const slot = slotLabel(MAP.slot);
  const ok = await dialog({
    title: L(`${res.added} Stempel in ${slot} setzen`, `Put ${res.added} stamps into ${slot}`),
    body: [
      h('div', { text: L('Vorher kommt eine Kopie aller Spielstände in die Backups (Seite Spielstände). Lade danach den Slot im Spiel.',
        'A copy of every save goes to the backups first (Saves page). Then load the slot in the game.') }),
      res.removed ? h('div', { class: 'muted small', style: 'margin-top:10px', text: L(`${plural(res.removed, 'Stempel', 'Stempel')} von vorher ${res.removed === 1 ? 'wird' : 'werden'} ersetzt oder entfernt.`,
        `${plural(res.removed, 'stamp', 'stamps')} from before ${res.removed === 1 ? 'is' : 'are'} replaced or removed.`) }) : null
    ],
    ok: L('Stempel setzen', 'Put stamps')
  });
  if (!ok) return;
  const r = await attempt(() => api.writeProgress(MAP.slot, new Uint8Array(copy.toArrayBuffer())),
    L(`${slot} hat jetzt ${res.stampsAfter} Stempel.`, `${slot} now has ${res.stampsAfter} stamps.`));
  if (r) { await openMapSlot(MAP.slot, false); loadHome(); }
}

// ---- drawing --------------------------------------------------------------------------------------------------------

function mapCanvas() {
  if (MAP.box) return MAP.box;
  MAP.canvas = h('canvas', { class: 'map-canvas', 'aria-label': L('Karte', 'Map') });
  MAP.tip = h('div', { class: 'map-tip', role: 'status' });
  MAP.box = h('div', { class: 'map-box' }, MAP.canvas, MAP.tip);
  const c = MAP.canvas;
  c.addEventListener('contextmenu', (e) => e.preventDefault());
  c.addEventListener('pointerdown', (e) => {
    const select = MAP.mode === 'area' && e.button === 0;
    MAP.drag = { x: e.clientX, y: e.clientY, vx: MAP.view.x, vz: MAP.view.z, moved: false, select };
    if (select) { MAP.drag.w0 = mapEventWorld(e); MAP.drag.w1 = MAP.drag.w0; }
    try { c.setPointerCapture(e.pointerId); } catch { /* synthetic event */ }
  });
  c.addEventListener('pointermove', (e) => {
    const d = MAP.drag;
    if (!d) return mapHover(e);
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    if (d.moved) {
      if (d.select) d.w1 = mapEventWorld(e);
      else { MAP.view.x = d.vx - dx / MAP.view.scale; MAP.view.z = d.vz - dy / MAP.view.scale; }
      mapSchedule();
    }
    MAP.tip.style.display = 'none';
  });
  c.addEventListener('pointerup', (e) => {
    const d = MAP.drag;
    MAP.drag = null;
    if (!d || !d.select) return;
    if (d.moved) {
      const b = mapDragBox(d);
      if ((b.x1 - b.x0) * MAP.view.scale > 6 && (b.z1 - b.z0) * MAP.view.scale > 6) MAP.areas.push(b);
    } else mapToggleSquare(mapEventWorld(e));
    mapRecompute();
  });
  c.addEventListener('pointerleave', () => { MAP.tip.style.display = 'none'; });
  c.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = c.getBoundingClientRect();
    mapZoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.25 : 0.8);
  }, { passive: false });
  window.addEventListener('resize', () => { if (S.view === 'map') mapSchedule(); });
  return MAP.box;
}

function mapSize() {
  const r = MAP.canvas.getBoundingClientRect();
  return { w: r.width, h: r.height, dpr: window.devicePixelRatio || 1 };
}
function mapFit() {
  const { w, h } = mapSize();
  MAP.view = { x: 0, z: 0, scale: Math.min(w / 10200, h / 8200) };
}
function w2s(x, z) {
  const { w, h } = mapSize();
  return [(x - MAP.view.x) * MAP.view.scale + w / 2, (z - MAP.view.z) * MAP.view.scale + h / 2];
}
function s2w(sx, sy) {
  const { w, h } = mapSize();
  return [(sx - w / 2) / MAP.view.scale + MAP.view.x, (sy - h / 2) / MAP.view.scale + MAP.view.z];
}
function mapEventWorld(e) {
  const r = MAP.canvas.getBoundingClientRect();
  return s2w(e.clientX - r.left, e.clientY - r.top);
}
function mapDragBox(d) {
  return { x0: Math.min(d.w0[0], d.w1[0]), x1: Math.max(d.w0[0], d.w1[0]), z0: Math.min(d.w0[1], d.w1[1]), z1: Math.max(d.w0[1], d.w1[1]), layer: MAP.layer };
}
function mapToggleSquare(w) {
  // a click inside a chosen box removes it, otherwise the grid square goes in
  for (let i = MAP.areas.length - 1; i >= 0; i--) {
    const a = MAP.areas[i];
    if (a.layer === MAP.layer && w[0] >= a.x0 && w[0] <= a.x1 && w[1] >= a.z0 && w[1] <= a.z1) { MAP.areas.splice(i, 1); return; }
  }
  const cw = MAP_GRID.w / MAP_GRID.cols, rh = MAP_GRID.h / MAP_GRID.rows;
  const c = Math.floor((w[0] - MAP_GRID.x0) / cw), r = Math.floor((w[1] - MAP_GRID.z0) / rh);
  if (c < 0 || r < 0 || c >= MAP_GRID.cols || r >= MAP_GRID.rows) return;
  MAP.areas.push({ x0: MAP_GRID.x0 + c * cw, x1: MAP_GRID.x0 + (c + 1) * cw, z0: MAP_GRID.z0 + r * rh, z1: MAP_GRID.z0 + (r + 1) * rh, layer: MAP.layer });
}
function mapZoomAt(sx, sy, f) {
  const before = s2w(sx, sy);
  MAP.view.scale = Math.max(0.03, Math.min(4, MAP.view.scale * f));
  const after = s2w(sx, sy);
  MAP.view.x += before[0] - after[0];
  MAP.view.z += before[1] - after[1];
  mapSchedule();
}
function mapGridName(p) {
  const c = Math.min(MAP_GRID.cols, Math.max(1, Math.floor((p[0] - MAP_GRID.x0) / MAP_GRID.w * MAP_GRID.cols) + 1));
  const r = Math.min(MAP_GRID.rows, Math.max(1, Math.floor((p[2] - MAP_GRID.z0) / MAP_GRID.h * MAP_GRID.rows) + 1));
  return String.fromCharCode(64 + c) + '-' + r;
}

function mapSchedule() {
  if (MAP.queued) return;
  MAP.queued = true;
  requestAnimationFrame(() => { MAP.queued = false; drawMap(); });
}

function mapTile(z, tx, ty) {
  const url = `${MAP_TILES}${MAP_LAYER_DIR[MAP.layer]}/maptex/${z}/${tx}/${ty}.webp`;
  let t = MAP.tiles.get(url);
  if (t) return t.ok ? t.img : null;
  t = { img: new Image(), ok: false };
  t.img.onload = () => { t.ok = true; mapSchedule(); };
  t.img.onerror = () => { MAP.tileErrors++; mapSchedule(); };
  t.img.src = url;
  MAP.tiles.set(url, t);
  if (MAP.tiles.size > 700) MAP.tiles.delete(MAP.tiles.keys().next().value);
  return null;
}

function drawTiles(ctx, w, h, dpr) {
  // objmap tiles: at zoom Z one tile covers 16384 / 2^Z game units, from (-6000, -5000)
  const Z = Math.max(2, Math.min(7, Math.ceil(Math.log2(MAP.view.scale * dpr * 64))));
  const span = 16384 / 2 ** Z;
  const tl = s2w(0, 0), br = s2w(w, h);
  const tx0 = Math.max(0, Math.floor((tl[0] + 6000) / span)), tx1 = Math.min(Math.ceil(12000 / span) - 1, Math.floor((br[0] + 6000) / span));
  const ty0 = Math.max(0, Math.floor((tl[1] + 5000) / span)), ty1 = Math.min(Math.ceil(10000 / span) - 1, Math.floor((br[1] + 5000) / span));
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 140) return;
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const img = mapTile(Z, tx, ty);
      if (!img) continue;
      const a = w2s(-6000 + tx * span, -5000 + ty * span);
      const size = span * MAP.view.scale;
      ctx.drawImage(img, a[0], a[1], size + 0.5, size + 0.5);
    }
  }
}

function mapShape(ctx, icon, x, y, r) {
  ctx.save();
  ctx.translate(x - r, y - r);
  ctx.scale(r / 6, r / 6);
  ctx.fill(MAP_PATHS[icon] || MAP_PATHS.heart, 'evenodd');
  ctx.stroke(MAP_PATHS[icon] || MAP_PATHS.heart);
  ctx.restore();
}

const MAP_INK = { jade: '#7fd6b9', bone: '#e4dfd0', gold: '#b09a63', bad: '#d98a72', stone: '#0f1513' };

function drawMap() {
  if (!MAP.canvas || !MAP.canvas.isConnected) return;
  const { w, h, dpr } = mapSize();
  if (!w || !h) return;
  if (MAP.canvas.width !== Math.round(w * dpr) || MAP.canvas.height !== Math.round(h * dpr)) {
    MAP.canvas.width = Math.round(w * dpr);
    MAP.canvas.height = Math.round(h * dpr);
  }
  if (!MAP.view) mapFit();
  const ctx = MAP.canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = MAP_INK.stone;
  ctx.fillRect(0, 0, w, h);

  const imgOk = MAP.showImg && MAP.tileErrors < 6;
  if (imgOk) {
    ctx.filter = 'saturate(.45) brightness(.78) contrast(1.05)';
    drawTiles(ctx, w, h, dpr);
    ctx.filter = 'none';
    ctx.fillStyle = 'rgba(15, 21, 19, .32)';
    ctx.fillRect(0, 0, w, h);
  }

  // grid in the gold of the hairlines
  ctx.strokeStyle = 'rgba(176, 154, 99, .26)';
  ctx.lineWidth = 1;
  ctx.font = '400 11px Bahnschrift, "Segoe UI", sans-serif';
  ctx.fillStyle = 'rgba(228, 223, 208, .5)';
  for (let i = 0; i <= MAP_GRID.cols; i++) {
    const gx = MAP_GRID.x0 + MAP_GRID.w * i / MAP_GRID.cols;
    const p0 = w2s(gx, MAP_GRID.z0), p1 = w2s(gx, MAP_GRID.z0 + MAP_GRID.h);
    ctx.beginPath(); ctx.moveTo(Math.round(p0[0]) + 0.5, p0[1]); ctx.lineTo(Math.round(p1[0]) + 0.5, p1[1]); ctx.stroke();
    if (i < MAP_GRID.cols) { const lp = w2s(gx + MAP_GRID.w / MAP_GRID.cols / 2, MAP_GRID.z0); ctx.fillText(String.fromCharCode(65 + i), lp[0] - 3, Math.max(14, lp[1] - 6)); }
  }
  for (let j = 0; j <= MAP_GRID.rows; j++) {
    const gz = MAP_GRID.z0 + MAP_GRID.h * j / MAP_GRID.rows;
    const q0 = w2s(MAP_GRID.x0, gz), q1 = w2s(MAP_GRID.x0 + MAP_GRID.w, gz);
    ctx.beginPath(); ctx.moveTo(q0[0], Math.round(q0[1]) + 0.5); ctx.lineTo(q1[0], Math.round(q1[1]) + 0.5); ctx.stroke();
    if (j < MAP_GRID.rows) { const lq = w2s(MAP_GRID.x0, gz + MAP_GRID.h / MAP_GRID.rows / 2); ctx.fillText(String(j + 1), Math.max(6, lq[0] - 16), lq[1] + 4); }
  }

  // place names for orientation without the map picture
  if (!imgOk && MAP.loaded) {
    ctx.fillStyle = 'rgba(228, 223, 208, .55)';
    ctx.font = '400 12px Bahnschrift, "Segoe UI", sans-serif';
    for (const m of MAP_CAT.location.markers) {
      if ((m.l || 'G') !== MAP.layer || !/Village|Town|City|Forest|Castle|Lab|Landing$/i.test(m.n)) continue;
      const s = w2s(m.p[0], m.p[2]);
      ctx.fillText(m.n, s[0] + 6, s[1] + 4);
    }
  }

  if (MAP.mode === 'area') {
    const boxes = MAP.areas.filter((a) => a.layer === MAP.layer);
    if (MAP.drag && MAP.drag.select && MAP.drag.moved) boxes.push(mapDragBox(MAP.drag));
    for (const a of boxes) {
      const p0 = w2s(a.x0, a.z0), p1 = w2s(a.x1, a.z1);
      ctx.fillStyle = 'rgba(127, 214, 185, .09)';
      ctx.fillRect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]);
      ctx.strokeStyle = 'rgba(127, 214, 185, .7)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(p0[0], p0[1], p1[0] - p0[0], p1[1] - p0[1]);
    }
  }

  const save = MAP.save, p = MAP.plan;
  if (save && p) {
    const r = Math.max(3, Math.min(6.5, MAP.view.scale * 34));
    const chosen = new Set(p.chosen);
    const here = (m) => (m.l || 'G') === MAP.layer;
    // markers over the limit
    ctx.fillStyle = 'rgba(228, 223, 208, .34)';
    ctx.strokeStyle = 'rgba(15, 21, 19, .5)';
    ctx.lineWidth = 0.8;
    for (const c of p.candidates) {
      if (chosen.has(c) || !here(c.m)) continue;
      const s = w2s(c.m.p[0], c.m.p[2]);
      mapShape(ctx, MAP_CAT[c.cat].icon, s[0], s[1], r * 0.72);
    }
    // the player's own stamps: kept ones outlined, ones that go away crossed out
    for (const ic of save.readIcons()) {
      if (MAP.isOwn(ic) || (ic.layer || 'G') !== MAP.layer) continue;
      const s = w2s(ic.pos[0], ic.pos[2]);
      const gone = MAP.clear;
      ctx.strokeStyle = gone ? MAP_INK.bad : 'rgba(228, 223, 208, .85)';
      ctx.lineWidth = 1.3;
      ctx.strokeRect(s[0] - r, s[1] - r, r * 2, r * 2);
      if (gone) { ctx.beginPath(); ctx.moveTo(s[0] - r, s[1] - r); ctx.lineTo(s[0] + r, s[1] + r); ctx.stroke(); }
    }
    // the stamps that go in
    ctx.fillStyle = MAP_INK.jade;
    ctx.strokeStyle = MAP_INK.stone;
    ctx.lineWidth = 1.1;
    ctx.shadowColor = 'rgba(127, 214, 185, .55)';
    ctx.shadowBlur = 6;
    for (const c of p.chosen) {
      if (!here(c.m)) continue;
      const s = w2s(c.m.p[0], c.m.p[2]);
      mapShape(ctx, MAP_CAT[c.cat].icon, s[0], s[1], r);
    }
    ctx.shadowBlur = 0;
    // Link
    const pl = save.playerPos();
    if (pl && mapPlayerLayer(pl) === MAP.layer) {
      const s = w2s(pl[0], pl[2]);
      ctx.strokeStyle = MAP_INK.gold; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(s[0], s[1], 10, 0, Math.PI * 2); ctx.stroke();
      ctx.save(); ctx.translate(s[0], s[1]); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = MAP_INK.bone; ctx.fillRect(-4, -4, 8, 8);
      ctx.restore();
    }
  }

  if (MAP.showImg && MAP.tileErrors >= 6) {
    ctx.fillStyle = 'rgba(217, 138, 114, .9)';
    ctx.font = '400 12.5px Bahnschrift, "Segoe UI", sans-serif';
    ctx.fillText(L('Kartenbild nicht erreichbar. Raster und Ortsnamen bleiben.', 'Map picture unreachable. Grid and place names stay.'), 14, h - 16);
  }
}

function mapHover(e) {
  const p = MAP.plan;
  if (!p || !MAP.save) return;
  const rect = MAP.canvas.getBoundingClientRect();
  const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
  let best = null, bd = 12;
  for (const c of p.candidates) {
    if ((c.m.l || 'G') !== MAP.layer) continue;
    const s = w2s(c.m.p[0], c.m.p[2]);
    const d = Math.hypot(s[0] - sx, s[1] - sy);
    if (d < bd) { bd = d; best = c; }
  }
  const tip = MAP.tip;
  if (!best) { tip.style.display = 'none'; return; }
  const cat = MAP_CAT[best.cat];
  const f = MAP.save.markerDone(best.m, cat);
  const placed = p.chosen.includes(best);
  tip.replaceChildren(
    h('div', { class: 'n', text: best.m.n }),
    h('div', { text: `${tr(cat.name)}, ${f ? L('erledigt', 'done') : L('offen', 'open')}` }),
    h('div', { class: 'd', text: L(`Feld ${mapGridName(best.m.p)}, ${Math.round(best.d).toLocaleString(locale())} m von Link`, `Square ${mapGridName(best.m.p)}, ${Math.round(best.d).toLocaleString(locale())} m from Link`) }),
    h('div', { class: 'd', text: placed ? L('bekommt einen Stempel', 'gets a stamp') : L('passt nicht mehr unter 300', 'does not fit under 300') }));
  tip.style.display = 'block';
  let tx = sx + 14, ty = sy + 14;
  if (tx + tip.offsetWidth > rect.width - 8) tx = sx - tip.offsetWidth - 14;
  if (ty + tip.offsetHeight > rect.height - 8) ty = sy - tip.offsetHeight - 14;
  tip.style.left = tx + 'px';
  tip.style.top = ty + 'px';
}

// ---- page -----------------------------------------------------------------------------------------------------------

function mapIcon(icon) {
  return h('span', { class: 'map-icon', html: `<svg viewBox="0 0 12 12" aria-hidden="true"><path fill-rule="evenodd" d="${MAP_ICON[icon]}"/></svg>` });
}

function viewMap() {
  const page = h('div', { class: 'page mapp' });
  if (!hasInstall()) {
    page.classList.remove('mapp');
    page.append(h('div', { class: 'page-head' }, h('h1', { text: L('Karte', 'Map') })));
    return needsInstallNote(page);
  }
  const panel = h('div', { class: 'map-panel', onscroll: (e) => { MAP.panelScroll = e.target.scrollTop; } });
  panel.append(h('h1', { text: L('Karte', 'Map') }),
    h('p', { class: 'lede', text: L('Stempel auf alles, was dir noch fehlt, direkt in deinen Spielstand. Höchstens 300 auf einmal.',
      'Stamps on everything you still miss, straight into your save. At most 300 at a time.') }));
  const slots = ((S.port && S.port.slots) || []).slice().sort((a, b) => a.name.localeCompare(b.name));

  const right = h('div', { class: 'map-side' });
  page.append(panel, right);
  queueMicrotask(() => { panel.scrollTop = MAP.panelScroll; mapSchedule(); });

  if (MAP.error && !MAP.save) panel.append(h('div', { class: 'notice', text: MAP.error }));
  if (!MAP.loaded || !S.port) { panel.append(h('p', { class: 'muted', text: L('Lade Karte …', 'Loading map …') })); right.append(mapCanvas()); return page; }
  if (!slots.length) {
    panel.append(h('p', { class: 'muted', text: L('Der Port hat noch keine Spielstände. Spiel einmal und speichere, oder hol Stände unter Spielstände aus einem Emulator.',
      'The port has no saves yet. Play once and save, or bring saves over from an emulator on the Saves page.') }));
    right.append(mapCanvas());
    return page;
  }

  // slot
  const sel = h('select', { 'aria-label': L('Spielstand', 'Save'), onchange: (e) => { MAP.areas = []; openMapSlot(e.target.value, true); } },
    slots.map((s) => h('option', { value: s.name, selected: s.name === MAP.slot, text: `${slotLabel(s.name)}, ${fmtDate(s.modified)}` })));
  panel.append(h('div', { class: 'map-block' }, h('div', { class: 'select' }, sel)));
  const save = MAP.save;
  if (save) {
    const c = (k) => MAP.counts[k] || { open: 0, total: 0 };
    const k1 = c('korok'), k2 = c('korok_carry'), sh = c('shrine');
    const koroks = (k1.total - k1.open) + (k2.total - k2.open), korokTotal = k1.total + k2.total;
    panel.append(h('p', { class: 'muted small map-progress', text: L(
      `Krogs ${koroks} von ${korokTotal}, Schreine ${sh.total - sh.open} von ${sh.total}, ${fmtDuration(save.playtime())} gespielt`,
      `Koroks ${koroks} of ${korokTotal}, shrines ${sh.total - sh.open} of ${sh.total}, ${fmtDuration(save.playtime())} played`) }));
  }

  // how to choose
  panel.append(h('div', { class: 'seg map-mode', role: 'group', 'aria-label': L('Auswahl', 'Choice') },
    h('button', { 'aria-pressed': String(MAP.mode === 'near'), text: L('Nahe bei Link', 'Near Link'), onclick: () => { MAP.mode = 'near'; mapRecompute(); } }),
    h('button', { 'aria-pressed': String(MAP.mode === 'area'), text: L('Bereich wählen', 'Choose area'), onclick: () => { MAP.mode = 'area'; mapRecompute(); } })));
  panel.append(h('p', { class: 'faint small map-hint', text: MAP.mode === 'area'
    ? L('Kasten ziehen oder Feld anklicken, erneut klicken entfernt es. Rechts ziehen verschiebt, Mausrad zoomt.',
      'Drag a box or click a square, click again to remove it. Right-drag pans, the wheel zooms.')
    : L('Die fehlenden Marker am nächsten bei Link bekommen Stempel. Ziehen verschiebt, Mausrad zoomt.',
      'The missing markers closest to Link get stamps. Drag to pan, the wheel zooms.') },
  MAP.mode === 'area' && MAP.areas.length ? h('button', { class: 'btn quiet small', text: L('Bereich leeren', 'Clear area'), onclick: () => { MAP.areas = []; mapRecompute(); } }) : null));

  // categories
  const stats = MAP.plan ? MAP.plan.stats : {};
  for (const g of MAP_GROUPS) {
    panel.append(h('div', { class: 'map-group', text: tr(g.name) }));
    panel.append(h('div', { class: 'map-cats' }, g.cats.map((c) => {
      const n = MAP.counts[c.key] || { open: 0, total: 0 };
      const placed = stats[c.key] ? stats[c.key].chosen : 0;
      return h('label', { class: 'map-cat' + (c.on ? ' on' : '') },
        h('input', { type: 'checkbox', checked: c.on, onchange: (e) => { c.on = e.target.checked; mapRecompute(); } }),
        mapIcon(c.icon),
        h('span', { class: 'n' }, tr(c.name), c.sub ? h('span', { class: 'sub', text: ` ${tr(c.sub)}` }) : null),
        h('span', { class: 'c', title: (c.on && placed ? L(`${placed} bekommen einen Stempel. `, `${placed} get a stamp. `) : '')
          + L(`${n.total - n.open} von ${n.total} erledigt`, `${n.total - n.open} of ${n.total} done`) }, c.on && placed ? h('b', { text: `${placed} ` }) : null,
          `${n.total - n.open}/${n.total}`));
    })));
  }
  panel.append(h('div', { class: 'map-opts' },
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: MAP.all, onchange: (e) => { MAP.all = e.target.checked; mapRecompute(); } }),
      L('Auch Erledigtes stempeln', 'Stamp done ones too')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: MAP.clear, onchange: (e) => { MAP.clear = e.target.checked; mapRecompute(); } }),
      L('Meine eigenen Stempel entfernen', 'Remove my own stamps'))));

  // summary and the one action
  const p = MAP.plan;
  const foot = h('div', { class: 'map-foot' });
  if (p) {
    const n = p.chosen.length, cand = p.candidates.length, r = p.room;
    const mine = r.stamps - r.own;
    let line;
    if (!MAP_CATS.some((c) => c.on)) line = L('Wähle oben mindestens eine Art.', 'Choose at least one kind above.');
    else if (MAP.mode === 'area' && !MAP.areas.length) line = L('Zieh auf der Karte einen Kasten oder klick Felder an.', 'Drag a box on the map or click squares.');
    else if (cand <= n) line = L(`Alle ${cand} passen.`, `All ${cand} fit.`);
    else line = L(`${cand - n} weitere passen nicht mehr. Sammle diese, dann komm wieder: Gefundene verschwinden, die nächsten kommen dazu.`,
      `${cand - n} more do not fit. Collect these, then come back: found ones go away and the next ones come in.`);
    const extra = [];
    if (r.own) extra.push(L(`${r.own} Stempel von vorher werden ersetzt.`, `${r.own} stamps from before get replaced.`));
    if (mine) extra.push(MAP.clear ? L(`${mine} eigene Stempel werden entfernt.`, `${mine} of your own stamps get removed.`)
      : L(`${mine} eigene Stempel bleiben und zählen mit.`, `${mine} of your own stamps stay and count too.`));
    const nothing = n === 0 && r.keptStamps === r.stamps;
    foot.append(...[
      h('div', { class: 'map-count' }, h('span', { class: 'num', text: String(n) }), h('span', { text: L(n === 1 ? 'Stempel' : 'Stempel', n === 1 ? 'stamp' : 'stamps') })),
      h('p', { class: 'small', text: line }),
      extra.length ? h('p', { class: 'muted small', text: extra.join(' ') }) : null,
      running() ? h('p', { class: 'small warn-text', text: L('Das Spiel läuft. Schreiben geht nach dem Beenden.', 'The game is running. Writing works after you quit.') }) : null,
      h('button', { class: 'btn lit map-write', disabled: nothing || running(), onclick: writeMapStamps }, L(`In ${slotLabel(MAP.slot)} schreiben`, `Write to ${slotLabel(MAP.slot)}`))
    ].filter(Boolean));
  }
  panel.append(foot);

  // map with its layer switch
  const counts = {};
  for (const c of (p ? p.chosen : [])) counts[c.m.l || 'G'] = (counts[c.m.l || 'G'] || 0) + 1;
  const bar = h('div', { class: 'map-bar' },
    h('div', { class: 'seg', role: 'group', 'aria-label': L('Ebene', 'Layer') }, MAP_LAYERS.map((l) => h('button', {
      'aria-pressed': String(MAP.layer === l.key), onclick: () => { MAP.layer = l.key; MAP.tip.style.display = 'none'; rerender(); }
    }, tr(l.name), counts[l.key] ? h('span', { class: 'map-n', text: String(counts[l.key]) }) : null))),
    h('div', { class: 'map-tools' },
      h('label', { class: 'check small' }, h('input', { type: 'checkbox', checked: MAP.showImg, onchange: (e) => {
        MAP.showImg = e.target.checked; localStorage.setItem('map.img', MAP.showImg ? '1' : '0'); mapSchedule();
      } }), L('Kartenbild', 'Map picture')),
      h('button', { class: 'icon-btn', title: L('Vergrößern', 'Zoom in'), 'aria-label': L('Vergrößern', 'Zoom in'), html: GLYPHS.plus, onclick: () => { const { w, h: hh } = mapSize(); mapZoomAt(w / 2, hh / 2, 1.5); } }),
      h('button', { class: 'icon-btn', title: L('Verkleinern', 'Zoom out'), 'aria-label': L('Verkleinern', 'Zoom out'), html: GLYPHS.minus, onclick: () => { const { w, h: hh } = mapSize(); mapZoomAt(w / 2, hh / 2, 1 / 1.5); } }),
      h('button', { class: 'icon-btn', title: L('Ganze Karte', 'Whole map'), 'aria-label': L('Ganze Karte', 'Whole map'), html: GLYPHS.fit, onclick: () => { mapFit(); mapSchedule(); } })));
  mapCanvas().classList.toggle('picking', MAP.mode === 'area');
  right.append(bar, mapCanvas(),
    h('div', { class: 'map-credit faint', text: L('Kartenbild: objmap-totk.zeldamods.org. Marker: Marc Robledo (MIT) und zeldamods.',
      'Map picture: objmap-totk.zeldamods.org. Markers: Marc Robledo (MIT) and zeldamods.') }));
  return page;
}
