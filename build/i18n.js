// Languages: collects every Italian text of the interface and checks the translations against it.
//   node build/i18n.js            writes web/i18n/source.json and reports what each language is missing
//   node build/i18n.js --strict   exits with an error if any language is incomplete (used by the release build)
// A translation file is web/i18n/<code>.json: { "Italian text": "translation", ... }. "{0}", "{1}" are values filled in
// by the program and must be kept. The Italian text is the key: change it in the source and the translations follow here.
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const found = new Map(); // text -> where it comes from
const add = (text, where) => {
  const t = text.trim();
  if (!/\p{L}{2}/u.test(t)) return;
  if (!found.has(t)) found.set(t, where);
};
const unescapeHtml = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
// Pieces of markup: text between tags and the attributes shown to the user.
function fromMarkup(html, where) {
  html = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/g, '');
  for (const m of html.matchAll(/\b(?:title|aria-label|placeholder)="([^"]+)"/g)) add(unescapeHtml(m[1]), where);
  for (const m of html.matchAll(/>([^<>]+)</g)) add(unescapeHtml(m[1]), where);
}
const unquote = s => s.replace(/\\(['"\\])/g, '$1').replace(/\\n/g, '\n');

// 1. the page
fromMarkup(read('web/index.html').replace(/^[\s\S]*<body[^>]*>/, ''), 'index.html');
// 2. the script: T('…') and i18nAttr(…, '…'), plus markup written inside string literals
const js = read('web/app.js');
for (const m of js.matchAll(/\bT\('((?:[^'\\]|\\.)*)'/g)) add(unquote(m[1]), 'app.js');
for (const m of js.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) {
  const lit = m[1];
  if (/<[a-z][^>]*>/.test(lit) || /title="/.test(lit)) fromMarkup(unquote(lit), 'app.js markup');
}
// texts that reach T() through a table instead of a literal
for (const block of [/const CALLOUT = \{[\s\S]*?\n\};/, /const FMT_LABEL = \{[^\n]*\};/, /\[\['source', '[^\n]*?\]\]/, /const OPEN_LABEL = \{[^\n]*\};/, /text: 'Testo'/, /\? 'Esci da schermo intero \(F11\)' : 'Schermo intero \(F11\)'/]) {
  const b = block.exec(js);
  if (!b) throw new Error('table not found in app.js: ' + block);
  for (const m of b[0].matchAll(/'((?:[^'\\]|\\.)*)'/g)) if (/^[\p{Lu}].*\p{Ll}/u.test(m[1])) add(unquote(m[1]), 'app.js table');
}
// 3. the host: tr("…") and trf("…", …) in src-tauri/src
const hostDir = path.join(root, 'src-tauri', 'src');
for (const f of fs.readdirSync(hostDir).filter(f => f.endsWith('.rs'))) {
  for (const m of read(path.join('src-tauri', 'src', f)).matchAll(/\btrf?\("((?:[^"\\]|\\.)*)"/g)) add(unquote(m[1]), f);
}

// Not texts: names of languages and of programming languages, file names, code.
const NOT_TEXT = /^(SeeMD|Markdown|Aa|PDF|Sans|Serif)$|^(?:Ctrl|Alt|Esc|Tab|F\d+|[\d\s+\/\\.…←↑↓−]|[A-Z](?![a-z]))+$|^L’elenco dei file è disponibile nell’app\.$/;
const keys = Array.from(found.keys()).filter(k => !NOT_TEXT.test(k)).sort((a, b) => a.localeCompare(b, 'it'));
const dir = path.join(root, 'web', 'i18n');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'source.json'), JSON.stringify(keys, null, 1) + '\n');

const CODES = ['en', 'es', 'fr', 'de', 'pt', 'nl', 'pl', 'tr', 'ru', 'ar', 'hi', 'zh-Hans', 'zh-Hant', 'ja', 'ko'];
const holes = s => (s.match(/\{\d\}/g) || []).sort().join('');
let bad = 0;
const report = [];
for (const code of CODES) {
  const f = path.join(dir, code + '.json');
  if (!fs.existsSync(f)) { report.push(code + ': file missing'); bad++; continue; }
  let d;
  try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { report.push(code + ': not valid JSON (' + e.message + ')'); bad++; continue; }
  const missing = keys.filter(k => typeof d[k] !== 'string' || !d[k].trim());
  const extra = Object.keys(d).filter(k => !found.has(k));
  const broken = keys.filter(k => typeof d[k] === 'string' && holes(d[k]) !== holes(k));
  if (missing.length || broken.length) bad++;
  // What must survive a translation: product names, numbers, function keys, the letter of a shortcut, a final "…".
  // A value that lost one is usually sitting against the wrong key.
  const odd = keys.filter(k => {
    const v = d[k];
    if (typeof v !== 'string') return false;
    const must = (k.match(/SeeMD|Markdown|PDF|WebView2|\bF\d{1,2}\b|\+[A-Z0-9\\.](?![a-z])|\d+/g) || []).filter(t => !/^\d$/.test(t) || !/\{\d\}/.test(k));
    return must.some(t => !v.includes(t)) || (k.endsWith('…') && !/(…|\.\.\.)$/.test(v));
  });
  report.push(code + ': ' + (keys.length - missing.length) + '/' + keys.length +
    (missing.length ? ' | missing: ' + missing.slice(0, 4).map(x => JSON.stringify(x)).join(', ') + (missing.length > 4 ? ' …' : '') : '') +
    (broken.length ? ' | placeholders differ: ' + broken.slice(0, 4).map(x => JSON.stringify(x)).join(', ') : '') +
    (extra.length ? ' | no longer used: ' + extra.length : '') +
    (odd.length ? ' | look at: ' + odd.slice(0, 6).map(x => JSON.stringify(x) + ' → ' + JSON.stringify(d[x])).join(', ') + (odd.length > 6 ? ' … (' + odd.length + ')' : '') : ''));
}
console.log('i18n: ' + keys.length + ' texts in web/i18n/source.json');
if (process.argv.includes('--quiet')) { if (bad) console.log('i18n: ' + bad + ' language(s) incomplete - run node build/i18n.js'); }
else console.log(report.join('\n'));
if (bad && process.argv.includes('--strict')) process.exit(1);
