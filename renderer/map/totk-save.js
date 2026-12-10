/*
  Tears of the Kingdom progress.sav reader/writer for map stamps.
  Format notes from Marc Robledo's TotK savegame editor (MIT):
  https://github.com/marcrobledo/savegame-editors/tree/master/zelda-totk

  Little endian. u32 0x01020304 at 0, version header at 4. From 0x28 a table of 8-byte
  entries (u32 murmur3 hash, u32 value) up to the entry 0xa3db7114 (MetaData.SaveTypeHash),
  whose value points at the list of 64-bit GUIDs of collected objects. Simple values sit in
  the table; arrays and vectors store an offset to their data (arrays: u32 count, then items).
*/
(function (root) {
  'use strict';

  var VERSIONS = [
    { version: 'v1.0', size: 2307552, header: 0x0046c3c8 },
    { version: 'v1.1/v1.2', size: 2307656, header: 0x0047e0f4 },
    { version: 'v1.4', size: 2307856, header: 0x0049e946 }
  ];

  var HASH = {
    TABLE_END: 0xa3db7114,     // MetaData.SaveTypeHash (value: offset of the GUID list)
    STAMP_TYPE: 0x14d7f4c4,    // MapData.IconData.StampData.Type  (u32[300], icon hash)
    STAMP_POS: 0xf24fc2e7,     // MapData.IconData.StampData.Pos   (vec2f[300], x / z)
    STAMP_LAYER: 0xd2025694,   // MapData.IconData.StampData.Layer (u32[300], layer hash)
    PLAYER_POS: 0xc884818d,    // PlayerStatus.SavePos (vec3f)
    PLAYTIME: 0xe573f564
  };

  var ICON_NONE = 0x7e3d1e46;  // murmur3('Invalid')
  var LAYERS = { S: 0xb1085c38, G: 0x24950135, D: 0xf0235d8d }; // Sky, Ground, Underground
  var LAYER_BY_HASH = {};
  Object.keys(LAYERS).forEach(function (k) { LAYER_BY_HASH[LAYERS[k]] = k; });

  var STAMPS = [
    { id: 0x51b0bed0, key: 'leaf', label: 'Leaf' },
    { id: 0x55511229, key: 'star', label: 'Star' },
    { id: 0x8093120e, key: 'ore', label: 'Ore' },
    { id: 0x57bd0c79, key: 'diamond', label: 'Diamond' },
    { id: 0x0aedde59, key: 'chest', label: 'Chest' },
    { id: 0x3028107d, key: 'skull', label: 'Skull' },
    { id: 0xc6aa2e79, key: 'heart', label: 'Heart' },
    { id: 0x9f0d8121, key: 'pot', label: 'Pot' },
    { id: 0xb3005873, key: 'sword', label: 'Sword' },
    { id: 0x0a8749f6, key: 'human', label: 'Human' }
  ];

  function hex16(hi, lo) {
    return ('00000000' + hi.toString(16)).slice(-8) + ('00000000' + lo.toString(16)).slice(-8);
  }

  function TotkSave(arrayBuffer) {
    this.game = 'totk';
    this.platform = 'Switch';
    this.buffer = arrayBuffer.slice(0);
    this.view = new DataView(this.buffer);
    this.size = this.buffer.byteLength;
    if (this.size < 2307552 || this.size >= 4194304 || this.view.getUint32(0, true) !== 0x01020304) {
      throw new Error('Not a valid TotK progress.sav.');
    }
    var header = this.view.getUint32(4, true);
    this.version = null;
    for (var i = 0; i < VERSIONS.length; i++) {
      if (VERSIONS[i].header === header && VERSIONS[i].size === this.size) this.version = VERSIONS[i].version;
    }
    this.modded = !this.version;
    if (!this.version) this.version = 'unknown version';
    this._buildIndex();
  }

  TotkSave.prototype._u32 = function (o) { return this.view.getUint32(o, true); };
  TotkSave.prototype._f32 = function (o) { return this.view.getFloat32(o, true); };

  TotkSave.prototype._buildIndex = function () {
    var idx = new Map();
    var end = -1;
    for (var o = 0x28; o + 8 <= this.size; o += 8) {
      var h = this._u32(o);
      if (h === HASH.TABLE_END) { end = o; break; }
      if (!idx.has(h)) idx.set(h, o);
    }
    if (end < 0) throw new Error('TotK save: hash table end not found.');
    this.index = idx;
    // GUIDs of collected/defeated objects, terminated by 0
    var guids = new Set();
    for (var g = this._u32(end + 4); g + 8 <= this.size; g += 8) {
      var lo = this._u32(g), hi = this._u32(g + 4);
      if (lo === 0 && hi === 0) break;
      guids.add(hex16(hi, lo));
    }
    this.guids = guids;
    var stamps = ['STAMP_TYPE', 'STAMP_POS', 'STAMP_LAYER'].map(function (k) {
      var e = idx.get(HASH[k]);
      if (e === undefined) throw new Error('TotK save has no map stamp data.');
      return this._u32(e + 4);
    }, this);
    this._stamps = { type: stamps[0], pos: stamps[1], layer: stamps[2] };
    this._slots = Math.min(this._u32(stamps[0]), this._u32(stamps[1]), this._u32(stamps[2]));
  };

  TotkSave.prototype.has = function (hash) { return this.index.has(hash >>> 0); };
  TotkSave.prototype.getValue = function (hash) {
    var o = this.index.get(hash >>> 0);
    return o === undefined ? null : this._u32(o + 4);
  };

  // marker: {h} or {g}; cat: {kind: 'bool'|'enum'|'guid', done}
  TotkSave.prototype.markerDone = function (m, cat) {
    if (m.g) return this.guids.has(m.g);
    var v = this.getValue(m.h);
    if (v === null) return null;
    return cat && cat.kind === 'enum' ? v === cat.done : v === 1;
  };

  TotkSave.prototype.playerPos = function () {
    var o = this.index.get(HASH.PLAYER_POS);
    if (o === undefined) return null;
    var p = this._u32(o + 4);
    return [this._f32(p), this._f32(p + 4), this._f32(p + 8)];
  };
  TotkSave.prototype.playtime = function () { return this.getValue(HASH.PLAYTIME); };
  TotkSave.prototype.korokCounter = function () { return null; };
  TotkSave.prototype.iconSlots = function () { return this._slots; };
  TotkSave.prototype.isStamp = function (icon) { return icon !== ICON_NONE; };

  // used stamp slots: {slot, icon, pos:[x,0,z], layer:'S'|'G'|'D'}
  TotkSave.prototype.readIcons = function () {
    var s = this._stamps, out = [];
    for (var i = 0; i < this._slots; i++) {
      var icon = this._u32(s.type + 4 + i * 4);
      if (icon === ICON_NONE) continue;
      out.push({
        slot: i, icon: icon,
        pos: [this._f32(s.pos + 4 + i * 8), 0, this._f32(s.pos + 8 + i * 8)],
        layer: LAYER_BY_HASH[this._u32(s.layer + 4 + i * 4)] || 'G'
      });
    }
    return out;
  };

  TotkSave.prototype._writeSlot = function (i, icon, x, z, layer) {
    var s = this._stamps;
    this.view.setUint32(s.type + 4 + i * 4, icon >>> 0, true);
    this.view.setFloat32(s.pos + 4 + i * 8, x, true);
    this.view.setFloat32(s.pos + 8 + i * 8, z, true);
    this.view.setUint32(s.layer + 4 + i * 4, LAYERS[layer] || LAYERS.G, true);
  };

  /*
    Same contract as the BotW SaveFile: opts.isOwn(icon) marks stamps from earlier runs (replaced),
    opts.clearStamps removes every stamp. The limit is the number of slots in the save (300).
  */
  TotkSave.prototype.stampRoom = function (opts) {
    opts = opts || {};
    var current = this.readIcons();
    var own = 0, kept = [];
    current.forEach(function (x) {
      var mine = !!(opts.isOwn && opts.isOwn(x));
      if (mine) own++;
      if (!(opts.clearStamps || mine)) kept.push(x);
    });
    var limit = Math.min(opts.limit || this._slots, this._slots);
    return {
      room: Math.max(0, limit - kept.length), slots: this._slots, stamps: current.length, others: 0,
      own: own, kept: kept, keptStamps: kept.length, current: current
    };
  };

  // stamps: [{icon, pos:[x,y,z], layer}]
  TotkSave.prototype.addStamps = function (stamps, opts) {
    var r = this.stampRoom(opts);
    var keep = new Set(r.kept.map(function (x) { return x.slot; }));
    var self = this;
    r.current.forEach(function (x) { if (!keep.has(x.slot)) self._writeSlot(x.slot, ICON_NONE, 0, 0, 'G'); });
    var add = stamps.slice(0, r.room), n = 0;
    for (var i = 0; i < this._slots && n < add.length; i++) {
      if (keep.has(i)) continue;
      var s = add[n++];
      this._writeSlot(i, s.icon, s.pos[0], s.pos[2], s.layer || 'G');
    }
    return { added: n, skipped: stamps.length - n, stampsBefore: r.stamps, stampsAfter: r.keptStamps + n, removed: r.stamps - r.keptStamps };
  };

  TotkSave.prototype.toArrayBuffer = function () { return this.buffer.slice(0); };

  function isTotk(arrayBuffer) {
    return arrayBuffer.byteLength >= 2307552 && new DataView(arrayBuffer).getUint32(0, true) === 0x01020304;
  }

  var api = { TotkSave: TotkSave, isTotk: isTotk, STAMPS: STAMPS, LAYERS: LAYERS, ICON_NONE: ICON_NONE, HASH: HASH, VERSIONS: VERSIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TotkSave = api;
})(typeof self !== 'undefined' ? self : this);
