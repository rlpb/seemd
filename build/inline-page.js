// Builds the page the app ships: styles and start-up scripts are placed inside index.html, so the first paint needs
// one response instead of four. The inline script is allowed by its SHA-256 in the Content-Security-Policy, which keeps
// "no other inline script may run" in force. Usage: node build/inline-page.js <web dir> <dist web dir>
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const [src, out] = process.argv.slice(2);

let html = fs.readFileSync(path.join(src, 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(path.join(src, 'app.css'), 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
const bundle = fs.readFileSync(path.join(src, 'vendor', 'bundle.js'), 'utf8');
const app = fs.readFileSync(path.join(src, 'app.js'), 'utf8');

// Inside an inline <script> these two sequences would end or confuse the element: neutralise them (same meaning in JS).
const safe = js => js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const script = safe(bundle) + ';\n' + safe(app) + '\n';
const hash = crypto.createHash('sha256').update(script, 'utf8').digest('base64');

function must(a, b) { if (!html.includes(a)) throw new Error('index.html: expected ' + a); html = html.replace(a, () => b); }
must('<link rel="stylesheet" href="app.css">', '<style>\n' + css.replace(/<\/style/gi, '<\\/style') + '\n</style>');
must('<script src="vendor/bundle.js"></script>\n', '');
must('<script src="app.js" defer></script>\n', '');
must("script-src 'self';", "script-src 'self' 'sha256-" + hash + "';");
must('</body>', '<script>' + script + '</script>\n</body>');

fs.writeFileSync(path.join(out, 'index.html'), html);
for (const f of ['app.css', 'app.js', path.join('vendor', 'bundle.js')]) { try { fs.unlinkSync(path.join(out, f)); } catch (e) { /* not there */ } }
console.log('inlined page: ' + Math.round(html.length / 1024) + ' KB, script hash sha256-' + hash.slice(0, 12) + '…');
