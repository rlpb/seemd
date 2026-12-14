// Writes the licence notices of every third-party component shipped inside SeeMD:
//  - the npm packages named in build/deps/package.json with everything they depend on (the page's vendored scripts
//    contain their dependencies);
//  - the Rust crates the program is built from (the dependencies of src-tauri, build and test tools left out), for
//    every system at once, so one file is right for all of them.
//   node build/notices.js <output file>
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const deps = path.join(__dirname, 'deps');
const nm = path.join(deps, 'node_modules');
const out = process.argv[2];
if (!out) { console.error('usage: node build/notices.js <output file>'); process.exit(2); }

const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const clean = t => t.replace(/^﻿/, '').replace(/\r\n/g, '\n').trim();
const line = '-'.repeat(78);

// ---------- npm ----------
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

const licenceFiles = dir => fs.readdirSync(dir).filter(x => /^(licen[sc]e|copying|copyright|notice)(\.|$|-|_)/i.test(x) && fs.statSync(path.join(dir, x)).isFile()).sort();
const repo = pkg => {
  const r = pkg.repository && (pkg.repository.url || pkg.repository);
  return (pkg.homepage || (typeof r === 'string' ? r.replace(/^git\+/, '').replace(/\.git$/, '') : '') || '').trim();
};

const parts = [
  'SeeMD - third-party notices',
  '',
  'SeeMD includes the components listed below. Each one is distributed under its own licence, reproduced here.',
  'KaTeX also ships its fonts (KaTeX_*.woff2), licensed under the SIL Open Font License 1.1 as stated in its licence.',
  '',
  '',
  '=== The page: scripts and fonts ===',
  '',
];
const list = Array.from(seen.values()).sort((a, b) => a.pkg.name.localeCompare(b.pkg.name));
let missing = 0;
for (const { dir, pkg } of list) {
  const files = licenceFiles(dir);
  if (!files.length) missing++;
  const lic = typeof pkg.license === 'string' ? pkg.license : (pkg.license && pkg.license.type) || 'see package';
  parts.push(line, pkg.name + ' ' + pkg.version + '   (' + lic + ')', repo(pkg), line,
    files.length ? files.map(f => clean(fs.readFileSync(path.join(dir, f), 'utf8'))).join('\n\n') : 'Licence: ' + lic + ' (the package carries no licence file; see its repository).', '');
}

// ---------- Rust ----------
const meta = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--manifest-path', path.join(root, 'src-tauri', 'Cargo.toml')], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }));
const nodes = new Map(meta.resolve.nodes.map(n => [n.id, n]));
const shipped = new Set();
const stack = [meta.resolve.root];
while (stack.length) {
  const id = stack.pop();
  if (shipped.has(id)) continue;
  shipped.add(id);
  for (const d of nodes.get(id).deps) if (d.dep_kinds.some(k => k.kind === null)) stack.push(d.pkg);
}
shipped.delete(meta.resolve.root);
// The Apache License 2.0 is written out once, at the end; a crate that carries only its standard text points there.
const isApacheText = t => /Apache License\s+Version 2\.0, January 2004/.test(t) && !/Copyright\s*(?:\(c\)|©)?\s*(?:19|20)\d\d/i.test(t.split('END OF TERMS AND CONDITIONS')[0]);
let apache = null;
const crates = meta.packages.filter(p => shipped.has(p.id)).sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
parts.push('', '=== The program: Rust crates ===', '');
let crateMissing = 0;
for (const p of crates) {
  const dir = path.dirname(p.manifest_path);
  const texts = [];
  for (const f of licenceFiles(dir)) {
    const t = clean(fs.readFileSync(path.join(dir, f), 'utf8'));
    if (isApacheText(t)) { if (!apache) apache = t; texts.push('Apache License 2.0: see its full text at the end of this file.'); }
    else texts.push(t);
  }
  if (!texts.length) crateMissing++;
  parts.push(line, p.name + ' ' + p.version + '   (' + (p.license || 'see crate') + ')', p.repository || '', line,
    texts.length ? Array.from(new Set(texts)).join('\n\n') : 'Licence: ' + (p.license || 'see crate') + ' (the crate carries no licence file; see its repository).', '');
}
if (apache) parts.push('', '=== Apache License 2.0 ===', '', apache, '');

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, parts.join('\n') + '\n');
console.log('notices: ' + list.length + ' npm packages' + (missing ? ' (' + missing + ' without a licence file)' : '') +
  ', ' + crates.length + ' Rust crates' + (crateMissing ? ' (' + crateMissing + ' without a licence file)' : ''));
