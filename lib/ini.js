'use strict';
// totk.ini without losing a line: the file stays the commented copy of totk.ini.example it was made from. A changed
// setting turns its commented default line ("# fps_limit = 60") into an active one in place; a setting back at its
// default becomes the commented line again. Keys are case-insensitive, '#' and ';' start a comment (totk.ini.example).

const ACTIVE = /^\s*([A-Za-z][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;
const COMMENTED = /^\s*[#;]\s?([a-z][a-z0-9_]*)\s*=\s*(.*?)\s*$/;
const SECTION = /^\s*\[([^\]]+)\]\s*$/;

function stripComment(value) {
  // a value never holds '#' or ';' (totk.ini.example); a comment after it starts there
  const i = value.search(/\s*[#;]/);
  return (i >= 0 ? value.slice(0, i) : value).trim();
}

function splitLines(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  return { lines, eol };
}

function parse(text) {
  const { lines } = splitLines(text);
  const values = {};
  let section = null;
  lines.forEach((line) => {
    const sec = SECTION.exec(line);
    if (sec) { section = sec[1].trim().toLowerCase(); return; }
    if (/^\s*[#;]/.test(line)) return;
    const m = ACTIVE.exec(line);
    if (m) values[m[1].toLowerCase()] = stripComment(m[2]);   // the last line of a key wins
  });
  return values;
}

function setLines(lines, key, value, opts) {
  const k = key.toLowerCase();
  const known = opts.known || (() => true);
  const active = [], commented = [];
  const sections = [];
  let section = null;
  lines.forEach((line, i) => {
    const sec = SECTION.exec(line);
    if (sec) { section = sec[1].trim().toLowerCase(); sections.push({ name: section, line: i }); return; }
    const c = COMMENTED.exec(line);
    if (c) { if (c[1].toLowerCase() === k && known(k)) commented.push(i); return; }
    const a = ACTIVE.exec(line);
    if (a && a[1].toLowerCase() === k) active.push(i);
  });

  if (value === null || value === undefined) {
    // back to the default: the active lines become the commented default again
    const def = opts.defaultValue !== undefined ? opts.defaultValue : null;
    if (!active.length) return lines;
    const out = lines.slice();
    if (commented.length) {
      for (let j = active.length - 1; j >= 0; j--) out.splice(active[j], 1);
    } else {
      out[active[0]] = '# ' + k + ' = ' + (def !== null ? def : stripComment(ACTIVE.exec(lines[active[0]])[2]));
      for (let j = active.length - 1; j >= 1; j--) out.splice(active[j], 1);
    }
    return out;
  }

  const line = k + ' = ' + value;
  const out = lines.slice();
  if (active.length) {
    out[active[0]] = line;
    for (let j = active.length - 1; j >= 1; j--) out.splice(active[j], 1);
    return out;
  }
  if (commented.length) {
    // the line after the default keeps the default in view: "# fps_limit = 60" then "fps_limit = 120"
    out.splice(commented[0] + 1, 0, line);
    return out;
  }
  const want = (opts.section || '').toLowerCase();
  const at = sections.findIndex((s) => s.name === want);
  if (want && at >= 0) {
    // after the last non-empty line of that section
    let end = at + 1 < sections.length ? sections[at + 1].line : out.length;
    while (end > sections[at].line + 1 && out[end - 1].trim() === '') end--;
    out.splice(end, 0, line);
    return out;
  }
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  if (want) out.push('', '[' + want + ']');
  out.push(line, '');
  return out;
}

// changes: {key: value | null}; null puts the key back to its default. opts.schema: the settings catalog.
function apply(text, changes, schema) {
  const { lines, eol } = splitLines(text);
  let out = lines;
  const settings = (schema && schema.settings) || {};
  const known = (k) => !!settings[k] || !schema;
  for (const [key, value] of Object.entries(changes)) {
    const s = settings[key.toLowerCase()] || {};
    out = setLines(out, key, value, { section: s.section, defaultValue: s.default, known });
  }
  return out.join(eol);
}

module.exports = { parse, apply, stripComment };
