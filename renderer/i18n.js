'use strict';
// German or English. Every text of the launcher is written in place as L(german, english); presets carry {de, en}.

let LANG = 'de';

function L(de, en) { return LANG === 'en' ? en : de; }
function tr(o) { return o && typeof o === 'object' ? (o[LANG] || o.de) : o; }
function locale() { return LANG === 'en' ? 'en-US' : 'de-DE'; }
function setUiLang(l) {
  LANG = l === 'en' ? 'en' : 'de';
  document.documentElement.lang = LANG;
}
// 1,5 or 1.5
function dec(n, digits = 1) {
  const s = Number(n).toFixed(digits);
  return LANG === 'en' ? s : s.replace('.', ',');
}
