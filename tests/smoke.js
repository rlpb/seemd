// Smoke test of the built program, with a verdict: exits 0 when every check holds and 1 otherwise. CI runs it on
// Windows, macOS and Linux (there under a virtual display: xvfb-run).
//
//   node tests/smoke.js [program]       program: the built SeeMD (default: src-tauri/target/release/seemd[.exe])
//
// It runs SeeMD with SEEMD_DATA set to a throw-away profile, so real settings are never touched, drives the page
// through the test hook (--snapshot-dir: the program runs cmd-0.js in the page and writes the answer to cmd-0.out)
// and stops only the instance it started.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const exe = path.resolve(process.argv[2] || path.join(root, 'src-tauri', 'target', 'release', process.platform === 'win32' ? 'seemd.exe' : 'seemd'));
if (!fs.existsSync(exe)) { console.error('program not found: ' + exe + ' (build it first: npm run build)'); process.exit(2); }
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'seemd-smoke-'));
const snap = path.join(work, 'snap');
const docs = path.join(work, 'docs');
fs.mkdirSync(snap); fs.mkdirSync(docs);
fs.cpSync(path.join(root, 'samples'), docs, { recursive: true });
const env = Object.assign({}, process.env, { SEEMD_DATA: path.join(work, 'profile'), SEEMD_UI_CULTURE: 'en' });

const failures = [];
function check(what, ok, seen) {
  if (ok) console.log('ok    ' + what);
  else { console.log('FAIL  ' + what + ' (got: ' + seen + ')'); failures.push(what); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = s => JSON.stringify(s);

// Runs a script in the page and returns its result (the web view hands it back as JSON).
async function js(code, wait = 15000, win = 0) {
  const out = path.join(snap, 'cmd-' + win + '.out');
  fs.rmSync(out, { force: true });
  fs.writeFileSync(path.join(snap, 'cmd-' + win + '.js'), code);
  const end = Date.now() + wait;
  while (Date.now() < end) {
    if (fs.existsSync(out)) {
      await sleep(60);
      const text = fs.readFileSync(out, 'utf8').trim();
      try { return JSON.parse(text); } catch (e) { return text; }
    }
    await sleep(100);
  }
  return '<no answer>';
}
// Waits until a page expression is true, so a slow machine does not fail a check that a fast one passes.
async function waitFor(expr, seconds = 60, wins = [0]) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    for (const w of wins) if ((await js('(function(){ try { return !!(' + expr + '); } catch (e) { return false; } })()', 5000, w)) === true) return true;
    await sleep(400);
  }
  return false;
}
async function until(test, seconds = 20) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) { if (test()) return true; await sleep(250); }
  return false;
}
const open = (file, mode = 'replace') => js('seemdMock.send({t:"open", path:' + q(file) + ', mode:' + q(mode) + '}); 1');

async function main() {
  const sample1 = path.join(docs, '01-vetrina-markdown.md');
  const sample2 = path.join(docs, '02-formule-diagrammi-link.md');
  const p = spawn(exe, ['--snapshot-dir=' + snap, sample1], { env, stdio: 'ignore' });
  let exited = false;
  p.on('exit', () => { exited = true; });
  try {
    // 1. it starts and lays out the sample document
    check('the page answers', await waitFor('window.seemdMock && seemdMock.focus() && seemdMock.focus().article.children.length > 0'), 'no answer within 60 s');
    const blocks = await js('seemdMock.focus().article.children.length');
    check('the sample document is laid out', blocks >= 100, blocks + ' blocks');
    await waitFor("document.getElementById('app-ver').textContent.length > 0", 20);
    const shown = await js("document.getElementById('app-ver').textContent");
    check('the program reports the version in VERSION', shown === 'SeeMD ' + version, shown);
    const title = await js('document.title');
    check('the window is named after the document', /01-vetrina-markdown\.md/.test(fs.readFileSync(path.join(snap, 'window-0.txt'), 'utf8')), title);

    // 2. pictures next to the document come through the app's own address
    check('a picture next to the document is shown', await waitFor("Array.from(seemdMock.focus().article.querySelectorAll('img')).some(function(i){ i.loading = 'eager'; return i.naturalWidth > 0 && /punto\\.svg/.test(i.src); })", 20),
      await js("Array.from(seemdMock.focus().article.querySelectorAll('img')).map(function(i){ return i.src + ':' + i.naturalWidth; }).join(' ')"));

    // 3. formulas and diagrams are drawn
    await open(sample2);
    check('formulas are drawn (KaTeX)', await waitFor("seemdMock.focus().article.querySelectorAll('.katex').length > 0"), 'no .katex element');
    check('diagrams are drawn (Mermaid)', await waitFor("seemdMock.focus().article.querySelectorAll('.mermaid svg').length > 0"), 'no Mermaid svg');

    // 4. a document is content, never code
    const hostile = path.join(docs, 'hostile.md');
    fs.writeFileSync(hostile, [
      '# Hostile', '',
      '<span id="status" data-cmd="quit" data-act="closepane">trap</span>', '',
      "<script>window.__seemdSmoke = 'script ran'</script>", '',
      '<img src="missing.png" onerror="window.__seemdSmoke = \'handler ran\'" alt="x">', '',
      "<a href=\"javascript:window.__seemdSmoke='link ran'\">link</a>", '',
    ].join('\n'));
    await open(hostile);
    check('the hostile document opens', await waitFor("seemdMock.focus().name === 'hostile.md'"), await js('seemdMock.focus().name'));
    await sleep(1500);
    let r = await js("(function(){ var a = seemdMock.focus().article; return [a.querySelectorAll('script').length, a.querySelectorAll('[onerror]').length, String(window.__seemdSmoke)].join('|'); })()");
    check('scripts and event handlers are removed and never run', r === '0|0|undefined', r);
    r = await js("(function(){ var s = seemdMock.focus().article.querySelector('span'); return Object.keys(s.dataset).length + '|' + (document.getElementById('status').closest('article') ? 'in document' : 'app'); })()");
    check('data-* attributes are dropped and app ids stay with the app', r === '0|app', r);
    await js("(function(){ var a = seemdMock.focus().article.querySelector('a'); if (a) a.click(); return 1; })()");
    await sleep(1000);
    r = await js('String(window.__seemdSmoke)');
    check('a javascript: link does nothing', r === 'undefined', r);
    await js("setTimeout(function(){ location.href = 'https://example.org/elsewhere.html'; }, 50); 1");
    await sleep(2500);
    r = await js('location.pathname');
    check('navigation away from the app is refused', /index\.html$/.test(r) || r === '/', r);

    // 5. an edit is saved to the file, as it was stored, with no temporary file left behind
    const note = path.join(docs, 'note.md');
    fs.writeFileSync(note, '# Note\n\nfirst line\n');
    await open(note);
    await waitFor("seemdMock.focus().name === 'note.md'");
    await js('seemdMock.toggleEdit(); 1');
    await waitFor("!!seemdMock.focus().ed");
    await js("(function(){ var t = document.querySelector('textarea'); t.focus(); t.value = t.value.replace('first line', 'first line, edited'); t.dispatchEvent(new Event('input', { bubbles: true })); t.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, metaKey: " + (process.platform === 'darwin') + ", bubbles: true })); return 1; })()");
    check('an edit is saved to the file', await until(() => fs.readFileSync(note, 'utf8').includes('first line, edited')), JSON.stringify(fs.readFileSync(note, 'utf8')));
    check('no temporary file is left behind', fs.readdirSync(docs).filter(f => f.endsWith('.seemd~')).length === 0, fs.readdirSync(docs).join(', '));

    // 6. a change made by another program shows up by itself
    await js('seemdMock.toggleEdit(); 1');
    await sleep(800);
    fs.writeFileSync(note, '# Note\n\nchanged elsewhere\n');
    check('a change made elsewhere is shown', await waitFor("seemdMock.focus().article.textContent.indexOf('changed elsewhere') >= 0", 20), await js('seemdMock.focus().article.textContent'));

    // 7. export as PDF, with the system's own engine (the test names the file, so no dialog is shown)
    const pdf = path.join(docs, 'note.pdf');
    await js("seemdMock.send({t:'pdf', path:" + q(note) + ", to:" + q(pdf) + "}); 1");
    const isPdf = () => { try { const b = fs.readFileSync(pdf); return b.length > 1000 && b.slice(0, 5).toString() === '%PDF-'; } catch (e) { return false; } };
    check('a PDF is exported', await until(isPdf, 30), fs.existsSync(pdf) ? fs.statSync(pdf).size + ' bytes' : 'no file');
    check('the page hears that the PDF is ready', await waitFor("/PDF/.test(document.getElementById('toast').textContent)", 10), await js("document.getElementById('toast').textContent"));

    // 8. a link to a program is never run: the file is shown in its folder instead
    const tool = path.join(docs, process.platform === 'win32' ? 'tool.bat' : 'tool.sh');
    fs.writeFileSync(tool, process.platform === 'win32' ? '@echo off\r\necho ran > "' + path.join(docs, 'ran.txt') + '"\r\n' : '#!/bin/sh\necho ran > "' + path.join(docs, 'ran.txt') + '"\n', { mode: 0o755 });
    await js("(function(){ var u = window.__seemd.docRoot + " + q(tool.replace(/\\/g, '/')) + ".split('/').filter(Boolean).map(encodeURIComponent).join('/'); seemdMock.send({t:'link', url:u}); return 1; })()");
    check('a link to a program shows it instead of running it', await waitFor("/safety/i.test(document.getElementById('toast').textContent)", 10) && !fs.existsSync(path.join(docs, 'ran.txt')),
      await js("document.getElementById('toast').textContent"));

    // 9. a new window from the page (on Windows, making one from the wrong thread would freeze the program)
    await js("seemdMock.send({t:'newWindow'}); 1");
    check('the page opens a new window', await until(() => fs.existsSync(path.join(snap, 'window-1.txt')), 20), 'no second window');
    check('the program still answers', (await js('1 + 1', 5000)) === 2, 'no answer');

    // 10. a second launch hands its file to the running SeeMD and ends at once
    const second = spawnSync(exe, [sample1], { env, timeout: 20000 });
    check('a second launch hands its file over and ends', second.status === 0 && !second.error, String(second.error || second.status));
    // it goes to the window used last, which may be the new one
    check('the running SeeMD takes the file', await waitFor("seemdMock.panes().some(function(x){ return x.name === '01-vetrina-markdown.md'; }) || document.getElementById('ask').classList.contains('open')", 20, [0, 1]),
      await js("seemdMock.panes().map(function(x){ return x.name; }).join(', ')"));
  } finally {
    // 11. it quits cleanly
    if (!exited) await js("seemdMock.send({t:'quit'}); 1", 3000);
    check('it quits cleanly', await until(() => exited, 15), 'still running after 15 s');
    if (!exited) p.kill();
  }
  // the web engine's own processes can outlive SeeMD by a moment (WebView2 on Windows): wait for them, never fail on it
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); } catch (e) { console.log('note: ' + work + ' left behind (' + e.code + ')'); }
  if (failures.length) { console.log(failures.length + ' check(s) failed'); process.exit(1); }
  console.log('all checks passed');
}
main().catch(e => { console.error(e); process.exit(1); });
