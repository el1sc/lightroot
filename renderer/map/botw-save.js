/*
  BotW game_data.sav reader/writer for map stamps.
  Format notes taken from Marc Robledo's savegame editor (MIT):
  https://github.com/marcrobledo/savegame-editors/tree/master/zelda-botw

  The file is a sorted table of 8-byte entries (u32 hash, u32 value) starting at 0x0c.
  Wii U is big endian, Switch little endian. Arrays repeat the same hash per element,
  a vec3 array uses three entries per element.
*/
(function (root) {
  'use strict';

  var VERSIONS = [
    // [name, file size, header]
    ['v1.0', 896976, 0x24e2], ['v1.1', 897160, 0x24ee], ['v1.2', 897112, 0x2588],
    ['v1.3', 907824, 0x29c0], ['v1.3.1', 907824, 0x2a46], ['Kiosk', 916576, 0x2f8e],
    ['v1.3.3', 1020648, 0x3ef8], ['v1.3.4', 1020648, 0x3ef9], ['v1.4', 1027208, 0x471a],
    ['v1.5', 1027208, 0x471b], ['v1.5*', 1027248, 0x471b], ['v1.6', 1027216, 0x471e],
    ['v1.6*', 1027216, 0x0f423d], ['v1.6**', 1027216, 0x0f423e], ['v1.6***', 1027216, 0x0f423f],
    ['v1.8/v1.9', 1027248, 0x4730]
  ];

  var HASH = {
    ICON_NO: 0x9383490e,      // MapApp_MapIconNo   (s32[200])
    ICON_POS: 0xea9def3f,     // MapApp_MapIconPos  (vec3f[200])
    PLAYER_POS: 0xa40ba103,   // PlayerSavePos      (vec3f)
    KOROK_COUNTER: 0x8a94e07a // HiddenKorok_Number
  };

  var EMPTY_ICON = 0xffffffff;
  var EMPTY_X = -100000;

  // Stamp ids as used by Robledo's editor (27..35). The game allows 100 stamps.
  var STAMPS = [
    { id: 27, key: 'sword', label: 'Sword' },
    { id: 28, key: 'bow', label: 'Bow' },
    { id: 29, key: 'shield', label: 'Shield' },
    { id: 30, key: 'pot', label: 'Pot' },
    { id: 31, key: 'star', label: 'Star' },
    { id: 32, key: 'chest', label: 'Chest' },
    { id: 33, key: 'skull', label: 'Skull' },
    { id: 34, key: 'leaf', label: 'Leaf' },
    { id: 35, key: 'tower', label: 'Tower' }
  ];
  var STAMP_MIN = 27, STAMP_MAX = 35;
  var GAME_STAMP_LIMIT = 100;

  function isStamp(icon) { return icon >= STAMP_MIN && icon <= STAMP_MAX; }

  function SaveFile(arrayBuffer) {
    this.buffer = arrayBuffer.slice(0);
    this.view = new DataView(this.buffer);
    this.size = this.buffer.byteLength;
    this.littleEndian = false;
    this.version = null;
    this.modded = false;
    this.index = null;
    this._detect();
    this._buildIndex();
  }

  SaveFile.prototype._detect = function () {
    if (this.size < 0x20 || this.size % 4 !== 0) throw new Error('Not a valid game_data.sav (wrong size).');
    var tries = [false, true];
    for (var t = 0; t < tries.length; t++) {
      var le = tries[t];
      var header = this.view.getUint32(0, le);
      var marker = this.view.getUint32(4, le);
      if (marker !== 0xffffffff) continue;
      for (var i = 0; i < VERSIONS.length; i++) {
        if (VERSIONS[i][2] !== header) continue;
        if (VERSIONS[i][1] === this.size) {
          this.littleEndian = le; this.version = VERSIONS[i][0]; this.modded = false;
          return;
        }
      }
      for (var j = 0; j < VERSIONS.length; j++) {
        if (VERSIONS[j][2] === header && this.size >= 896976 && this.size <= 1500000) {
          this.littleEndian = le; this.version = VERSIONS[j][0]; this.modded = true;
          return;
        }
      }
    }
    throw new Error('Not a valid BotW game_data.sav (unknown version).');
  };

  Object.defineProperty(SaveFile.prototype, 'platform', {
    get: function () { return this.littleEndian ? 'Switch' : 'Wii U'; }
  });

  SaveFile.prototype._u32 = function (o) { return this.view.getUint32(o, this.littleEndian); };
  SaveFile.prototype._f32 = function (o) { return this.view.getFloat32(o, this.littleEndian); };
  SaveFile.prototype._setU32 = function (o, v) { this.view.setUint32(o, v >>> 0, this.littleEndian); };
  SaveFile.prototype._setF32 = function (o, v) { this.view.setFloat32(o, v, this.littleEndian); };

  // hash -> [first entry offset, entry count]
  SaveFile.prototype._buildIndex = function () {
    var idx = new Map();
    var prev = -1, start = 0, count = 0;
    for (var o = 0x0c; o + 8 <= this.size; o += 8) {
      var h = this._u32(o);
      if (h === prev) { count++; continue; }
      if (prev !== -1) idx.set(prev, [start, count]);
      prev = h; start = o; count = 1;
    }
    if (prev !== -1) idx.set(prev, [start, count]);
    this.index = idx;
  };

  SaveFile.prototype.has = function (hash) { return this.index.has(hash >>> 0); };

  // value of a single (bool/s32) flag, or null when the save does not contain it
  SaveFile.prototype.getValue = function (hash) {
    var e = this.index.get(hash >>> 0);
    return e ? this._u32(e[0] + 4) : null;
  };

  SaveFile.prototype.getFlag = function (hash) {
    var v = this.getValue(hash);
    return v === null ? null : v !== 0;
  };

  SaveFile.prototype._vec3 = function (hash, element) {
    var e = this.index.get(hash);
    if (!e) return null;
    var base = e[0] + (element || 0) * 24;
    return [this._f32(base + 4), this._f32(base + 12), this._f32(base + 20)];
  };

  SaveFile.prototype.playerPos = function () { return this._vec3(HASH.PLAYER_POS, 0); };
  SaveFile.prototype.korokCounter = function () { return this.getValue(HASH.KOROK_COUNTER); };

  SaveFile.prototype._iconArrays = function () {
    var no = this.index.get(HASH.ICON_NO);
    var pos = this.index.get(HASH.ICON_POS);
    if (!no || !pos) throw new Error('Save has no map stamps (MapApp_MapIcon missing).');
    var slots = Math.min(no[1], Math.floor(pos[1] / 3));
    return { no: no[0], pos: pos[0], slots: slots };
  };

  SaveFile.prototype.iconSlots = function () { return this._iconArrays().slots; };

  // all used icon slots, in order
  SaveFile.prototype.readIcons = function () {
    var a = this._iconArrays();
    var out = [];
    for (var i = 0; i < a.slots; i++) {
      var icon = this._u32(a.no + i * 8 + 4);
      if (icon === EMPTY_ICON) continue;
      var p = a.pos + i * 24;
      out.push({ slot: i, icon: icon, pos: [this._f32(p + 4), this._f32(p + 12), this._f32(p + 20)] });
    }
    return out;
  };

  // replace the whole icon list (packed from slot 0, rest emptied)
  SaveFile.prototype.writeIcons = function (icons) {
    var a = this._iconArrays();
    if (icons.length > a.slots) throw new Error('Too many icons: ' + icons.length + ' > ' + a.slots);
    for (var i = 0; i < a.slots; i++) {
      var ic = icons[i];
      var p = a.pos + i * 24;
      if (ic) {
        this._setU32(a.no + i * 8 + 4, ic.icon);
        this._setF32(p + 4, ic.pos[0]);
        this._setF32(p + 12, ic.pos[1]);
        this._setF32(p + 20, ic.pos[2]);
      } else {
        this._setU32(a.no + i * 8 + 4, EMPTY_ICON);
        this._setF32(p + 4, EMPTY_X);
        this._setF32(p + 12, 0);
        this._setF32(p + 20, 0);
      }
    }
  };

  /*
    How many new stamps fit with the given options.
    opts.clearStamps removes every existing stamp, opts.isOwn(icon) marks stamps this tool placed
    earlier (they get replaced). Other map icons are always kept.
    opts.limit caps the total number of stamps (default: the game's 100).
  */
  SaveFile.prototype.stampRoom = function (opts) {
    opts = opts || {};
    var limit = opts.limit || GAME_STAMP_LIMIT;
    var slots = this._iconArrays().slots;
    var current = this.readIcons();
    var stamps = current.filter(function (x) { return isStamp(x.icon); }).length;
    var others = current.length - stamps;
    var own = 0;
    var kept = current.filter(function (x) {
      if (!isStamp(x.icon)) return true;
      var mine = !!(opts.isOwn && opts.isOwn(x));
      if (mine) own++;
      return !(opts.clearStamps || mine);
    });
    var keptStamps = kept.filter(function (x) { return isStamp(x.icon); }).length;
    var room = Math.max(0, Math.min(limit - keptStamps, slots - kept.length));
    return { room: room, slots: slots, stamps: stamps, others: others, own: own, kept: kept, keptStamps: keptStamps };
  };

  // Returns { added, skipped, stampsBefore, stampsAfter, removed }
  SaveFile.prototype.addStamps = function (stamps, opts) {
    var r = this.stampRoom(opts);
    var add = stamps.slice(0, r.room);
    this.writeIcons(r.kept.concat(add.map(function (s) { return { icon: s.icon, pos: s.pos }; })));
    return { added: add.length, skipped: stamps.length - add.length, stampsBefore: r.stamps, stampsAfter: r.keptStamps + add.length, removed: r.stamps - r.keptStamps };
  };

  // key for "is there a marker at this spot": x/z rounded to 0.1 (markers are stored with that precision)
  // both sides go through float32 first, as the save stores them, so 123.45 matches its stored 123.4499969
  function posKey(p) { return Math.round(Math.fround(p[0]) * 10) + ',' + Math.round(Math.fround(p[2]) * 10); }

  // isOwn() for stampRoom: a stamp sitting exactly on one of the given marker positions was placed by this tool
  function ownStampTest(markerLists) {
    var keys = new Set();
    markerLists.forEach(function (list) { list.forEach(function (m) { keys.add(posKey(m.p)); }); });
    return function (icon) { return keys.has(posKey(icon.pos)); };
  }

  SaveFile.prototype.playtime = function () { return this.getValue(0x73c29681); };

  SaveFile.prototype.toArrayBuffer = function () { return this.buffer.slice(0); };
  SaveFile.prototype.isStamp = isStamp;
  // done state of a marker: true / false / null (no flag in this save)
  SaveFile.prototype.markerDone = function (m) {
    return (m.h === undefined || m.h === null) ? null : this.getFlag(m.h);
  };

  function dist2d(a, b) {
    var dx = a[0] - b[0], dz = a[2] - b[2];
    return Math.sqrt(dx * dx + dz * dz);
  }

  function hasFlag(m) { return (m.h !== undefined && m.h !== null) || !!m.g; }

  /*
    Pick markers for one save (BotW SaveFile or TotK TotkSave, both have markerDone()).
    categories: [{ key, icon, kind, done, markers:[{n,p,h|g,l}] }], onlyMissing, center [x,y,z], room
    Returns { chosen:[{cat,icon,m,d}], stats:{key:{total,open,unknown,chosen}} }
  */
  function planStamps(save, categories, opts) {
    var center = opts.center || [0, 0, 0];
    var all = [];
    var stats = {};
    categories.forEach(function (c) {
      var st = { total: c.markers.length, open: 0, done: 0, unknown: 0, chosen: 0 };
      stats[c.key] = st;
      c.markers.forEach(function (m) {
        var f = save.markerDone(m, c);
        if (f === true) st.done++;
        else if (f === false) st.open++;
        else st.unknown++;
        if (opts.onlyMissing && f === true) return;
        if (opts.onlyMissing && f === null && hasFlag(m)) return; // flag not in this save
        all.push({ cat: c.key, icon: c.icon, m: m, d: dist2d(m.p, center) });
      });
    });
    all.sort(function (x, y) { return x.d - y.d; });
    var chosen = all.slice(0, Math.max(0, opts.room));
    chosen.forEach(function (x) { stats[x.cat].chosen++; });
    return { chosen: chosen, candidates: all, stats: stats };
  }

  // minimal ZIP writer (store, no compression)
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function utf8(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    return Uint8Array.from(Buffer.from(s, 'utf8'));
  }
  function makeZip(files, date) {
    // files: [{ path, data: Uint8Array }]
    date = date || new Date();
    var dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    var dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    var parts = [], central = [], offset = 0;
    files.forEach(function (f) {
      var name = utf8(f.path);
      var data = f.data;
      var crc = crc32(data);
      var lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
      lh.setUint16(8, 0, true); lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, data);
      var ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, dosTime, true);
      ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true);
      ch.setUint32(24, data.length, true); ch.setUint16(28, name.length, true); ch.setUint16(30, 0, true);
      ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true);
      ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + data.length;
    });
    var cdSize = central.reduce(function (s, p) { return s + p.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    var all = parts.concat(central, [new Uint8Array(end.buffer)]);
    var total = all.reduce(function (s, p) { return s + p.length; }, 0);
    var out = new Uint8Array(total), pos = 0;
    all.forEach(function (p) { out.set(p, pos); pos += p.length; });
    return out;
  }

  var api = {
    SaveFile: SaveFile,
    planStamps: planStamps,
    ownStampTest: ownStampTest,
    posKey: posKey,
    makeZip: makeZip,
    crc32: crc32,
    dist2d: dist2d,
    isStamp: isStamp,
    STAMPS: STAMPS,
    GAME_STAMP_LIMIT: GAME_STAMP_LIMIT,
    HASH: HASH,
    VERSIONS: VERSIONS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BotwSave = api;
})(typeof self !== 'undefined' ? self : this);
