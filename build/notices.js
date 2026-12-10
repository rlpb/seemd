// Writes the licence notices of every third-party component shipped inside SeeMD:
// the npm packages named in build/deps/package.json with everything they depend on (the vendored bundles contain
// their dependencies), and the WebView2 SDK.   node build/notices.js <output file>
'use strict';
const fs = require('fs');
const path = require('path');
const deps = path.join(__dirname, 'deps');
const nm = path.join(deps, 'node_modules');
const out = process.argv[2];
if (!out) { console.error('usage: node build/notices.js <output file>'); process.exit(2); }

const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
// a dependency is looked for next to the package that asks for it first, then upwards (npm's own rule)
function find(name, from) {
  for (let dir = from; dir.startsWith(nm); dir = path.dirname(dir)) {
    const p = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(p, 'package.json'))) return p;
  }
  const top = path.join(nm, name);
  return fs.existsSync(path.join(top, 'package.json')) ? top : null;
}
const seen = new Map();
function walk(name, from) {
  const dir = find(name, from);
  if (!dir) return;
  const pkg = readJson(path.join(dir, 'package.json'));
  const key = pkg.name + '@' + pkg.version;
  if (seen.has(key)) return;
  seen.set(key, { dir, pkg });
  for (const d of Object.keys(pkg.dependencies || {})) walk(d, dir);
}
for (const d of Object.keys(readJson(path.join(deps, 'package.json')).dependencies)) walk(d, nm);

const licenceText = dir => {
  const f = fs.readdirSync(dir).find(x => /^(licen[sc]e|copying)(\.|$|-)/i.test(x));
  return f ? fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n').trim() : null;
};
const repo = pkg => {
  const r = pkg.repository && (pkg.repository.url || pkg.repository);
  return (pkg.homepage || (typeof r === 'string' ? r.replace(/^git\+/, '').replace(/\.git$/, '') : '') || '').trim();
};
const line = '-'.repeat(78);
const parts = [
  'SeeMD - third-party notices',
  '',
  'SeeMD includes the components listed below. Each one is distributed under its own licence, reproduced here.',
  'KaTeX also ships its fonts (KaTeX_*.woff2), licensed under the SIL Open Font License 1.1 as stated in its licence.',
  '',
];
const list = Array.from(seen.values()).sort((a, b) => a.pkg.name.localeCompare(b.pkg.name));
let missing = 0;
for (const { dir, pkg } of list) {
  const text = licenceText(dir);
  if (!text) missing++;
  const lic = typeof pkg.license === 'string' ? pkg.license : (pkg.license && pkg.license.type) || 'see package';
  parts.push(line, pkg.name + ' ' + pkg.version + '   (' + lic + ')', repo(pkg), line,
    text || 'Licence: ' + lic + ' (the package carries no licence file; see its repository).', '');
}
const wv2 = path.join(deps, 'wv2');
for (const [title, file] of [['Microsoft.Web.WebView2 (SDK: Microsoft.Web.WebView2.Core.dll, WebView2Loader.dll)', 'LICENSE.txt'], ['Microsoft.Web.WebView2 - notices', 'NOTICE.txt']]) {
  const f = path.join(wv2, file);
  if (fs.existsSync(f)) parts.push(line, title, line, fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').trim(), '');
}
fs.writeFileSync(out, parts.join('\r\n').replace(/\r?\n/g, '\r\n'));
console.log('notices: ' + list.length + ' packages' + (missing ? ', ' + missing + ' without a licence file (named by licence id)' : '') + ' + WebView2 SDK');
