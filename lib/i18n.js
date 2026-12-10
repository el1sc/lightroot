'use strict';
// The launcher speaks German or English. Main and lib pick their words with L(german, english); the language comes
// from config.lang (the choice on first start).

let lang = 'de';

function setLang(l) { lang = l === 'en' ? 'en' : 'de'; }
function getLang() { return lang; }
function L(de, en) { return lang === 'en' ? en : de; }

module.exports = { setLang, getLang, L };
