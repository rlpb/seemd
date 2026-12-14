// Builds the page SeeMD ships into dist/web, and the licence notices into dist/THIRD-PARTY-NOTICES.txt.
//   node build/build-web.js            (also run by "npm run web" and before "tauri build" / "tauri dev")
//   node build/build-web.js --strict   fails if a translation is incomplete (the release build)
// The page's libraries are the npm packages pinned in build/deps (package.json, package-lock.json). They are installed
// once with --ignore-scripts: nothing from the registry runs on the build machine.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const deps = path.join(__dirname, 'deps');
const nm = path.join(deps, 'node_modules');
const web = path.join(root, 'web');
const vendor = path.join(web, 'vendor');
const dist = path.join(root, 'dist');
const strict = process.argv.includes('--strict');
const node = (script, ...args) => execFileSync(process.execPath, [path.join(__dirname, script), ...args], { stdio: 'inherit' });

const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("VERSION must be MAJOR.MINOR.PATCH, found '" + version + "'");
const cargoVersion = /^version = "([^"]+)"/m.exec(fs.readFileSync(path.join(root, 'src-tauri', 'Cargo.toml'), 'utf8'))[1];
if (cargoVersion !== version) throw new Error('src-tauri/Cargo.toml says ' + cargoVersion + ', VERSION says ' + version + ': make them the same');

// 1. the libraries, exactly as locked
if (!fs.existsSync(nm)) {
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: deps, stdio: 'inherit', shell: process.platform === 'win32' });
}

// 2. into web/vendor; the ones needed for the first paint travel as one file (one read instead of ten)
fs.rmSync(vendor, { recursive: true, force: true });
fs.mkdirSync(path.join(vendor, 'katex', 'fonts'), { recursive: true });
const copy = {
  'highlight.min.js': '@highlightjs/cdn-assets/highlight.min.js',
  'mermaid.min.js': 'mermaid/dist/mermaid.min.js',
  'katex/katex.min.js': 'katex/dist/katex.min.js',
  'katex/katex.min.css': 'katex/dist/katex.min.css',
  'katex/mhchem.min.js': 'katex/dist/contrib/mhchem.min.js',
};
for (const [to, from] of Object.entries(copy)) fs.copyFileSync(path.join(nm, from), path.join(vendor, to));
const bundle = ['markdown-it/dist/markdown-it.min.js', 'markdown-it-footnote/dist/markdown-it-footnote.min.js', 'markdown-it-deflist/dist/markdown-it-deflist.min.js',
  'markdown-it-abbr/dist/markdown-it-abbr.min.js', 'markdown-it-mark/dist/markdown-it-mark.min.js', 'markdown-it-sub/dist/markdown-it-sub.min.js',
  'markdown-it-sup/dist/markdown-it-sup.min.js', 'markdown-it-emoji/dist/markdown-it-emoji-light.min.js', 'markdown-it-task-lists/dist/markdown-it-task-lists.min.js',
  'dompurify/dist/purify.min.js'];
fs.writeFileSync(path.join(vendor, 'bundle.js'), bundle.map(f => fs.readFileSync(path.join(nm, f), 'utf8')).join(';\n'));
const fonts = path.join(nm, 'katex', 'dist', 'fonts');
for (const f of fs.readdirSync(fonts).filter(f => f.endsWith('.woff2'))) fs.copyFileSync(path.join(fonts, f), path.join(vendor, 'katex', 'fonts', f));

// 3. languages: refresh the list of texts to translate and say if a translation is behind (see build/i18n.js)
node('i18n.js', strict ? '--strict' : '--quiet');

// 4. dist/web: the page with its styles and start-up scripts inline (see build/inline-page.js)
const out = path.join(dist, 'web');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(web, out, { recursive: true });
fs.rmSync(path.join(out, 'i18n', 'source.json'), { force: true });
node('inline-page.js', web, out);

// 5. licences of everything that is shipped inside the program
node('notices.js', path.join(dist, 'THIRD-PARTY-NOTICES.txt'));

const size = dir => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? size(path.join(dir, e.name)) : fs.statSync(path.join(dir, e.name)).size), 0);
console.log('page built: dist/web ' + (size(out) / 1048576).toFixed(1) + ' MB (SeeMD ' + version + ')');
