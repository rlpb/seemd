// Collects what "tauri build" made for one system into release/, under plain names, and on Windows also packs the
// portable zip. Run after the build, on the system it was built on:
//   node build/package.js <system>     windows-x64 | windows-arm64 | macos-universal | linux-x86_64 | linux-aarch64
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const system = process.argv[2];
if (!/^(windows-(x64|arm64)|macos-universal|linux-(x86_64|aarch64))$/.test(system || '')) {
  console.error('usage: node build/package.js windows-x64|windows-arm64|macos-universal|linux-x86_64|linux-aarch64');
  process.exit(2);
}
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();
const release = path.join(root, 'release');
fs.mkdirSync(release, { recursive: true });

// tauri writes to target/release, or to target/<triple>/release when a target was named
const target = path.join(root, 'src-tauri', 'target');
const releaseDirs = [path.join(target, 'release'), ...fs.readdirSync(target).map(d => path.join(target, d, 'release'))].filter(d => fs.existsSync(path.join(d, 'bundle')));
function one(kind, ext) {
  const found = [];
  for (const d of releaseDirs) {
    const dir = path.join(d, 'bundle', kind);
    if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith(ext)) found.push(path.join(dir, f));
  }
  if (found.length !== 1) throw new Error('expected one ' + ext + ' in bundle/' + kind + ', found ' + (found.join(', ') || 'none'));
  return found[0];
}
const made = [];
function put(from, name) {
  const to = path.join(release, name);
  fs.copyFileSync(from, to);
  made.push(to);
}

if (system.startsWith('windows')) {
  const arch = system.split('-')[1];
  put(one('nsis', '.exe'), 'SeeMD-' + version + '-windows-' + arch + '-setup.exe');
  // Portable: one folder to unpack anywhere. The "data" folder next to the program is what makes SeeMD keep its
  // settings there (see src-tauri/src/prefs.rs).
  const exe = releaseDirs.map(d => path.join(d, 'SeeMD.exe')).find(f => fs.existsSync(f));
  if (!exe) throw new Error('SeeMD.exe not found');
  const stage = path.join(release, 'stage');
  const dir = path.join(stage, 'SeeMD');
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.copyFileSync(exe, path.join(dir, 'SeeMD.exe'));
  fs.writeFileSync(path.join(dir, 'data', 'README.txt'),
    'SeeMD keeps its settings in this folder, so they travel with the program.\r\nDelete the folder and SeeMD uses the per-user profile instead (%LOCALAPPDATA%\\SeeMD).\r\n');
  fs.writeFileSync(path.join(dir, 'README.txt'), fs.readFileSync(path.join(__dirname, 'package-readme.txt'), 'utf8').replace(/\r?\n/g, '\r\n'));
  fs.writeFileSync(path.join(dir, 'THIRD-PARTY-NOTICES.txt'), fs.readFileSync(path.join(root, 'dist', 'THIRD-PARTY-NOTICES.txt'), 'utf8').replace(/\r?\n/g, '\r\n'));
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(dir, 'LICENSE.txt'));
  const zip = path.join(release, 'SeeMD-' + version + '-windows-' + arch + '-portable.zip');
  fs.rmSync(zip, { force: true });
  // Windows' own tar.exe (bsdtar, part of Windows 10 and 11) writes entry names with "/", as the zip format wants
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'); // not the GNU tar of Git for Windows
  execFileSync(tar, ['-a', '-c', '-f', zip, 'SeeMD'], { cwd: stage, stdio: 'inherit' });
  fs.rmSync(stage, { recursive: true, force: true });
  made.push(zip);
} else if (system === 'macos-universal') {
  put(one('dmg', '.dmg'), 'SeeMD-' + version + '-macos-universal.dmg');
} else {
  const arch = system.split('-')[1];
  const debArch = arch === 'x86_64' ? 'amd64' : 'arm64';
  put(one('appimage', '.AppImage'), 'SeeMD-' + version + '-linux-' + arch + '.AppImage');
  put(one('deb', '.deb'), 'seemd_' + version + '_' + debArch + '.deb');
  put(one('rpm', '.rpm'), 'seemd-' + version + '-1.' + arch + '.rpm');
}
for (const f of made) console.log('packed ' + path.relative(root, f) + '  (' + (fs.statSync(f).size / 1048576).toFixed(1) + ' MB)');
