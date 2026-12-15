/* SeeMD - renderer, editor and window UI. Runs inside the app's web view; falls back to a mock host in a plain browser. */
'use strict';
(function () {
performance.mark('app-start');

// The app's host (src-tauri/src/shim.js) gives the page a channel to it, the system it runs on and the address its files are served from.
const SEAM = window.__seemd || null;
const host = SEAM && SEAM.host;
const MOCK = !host;
const OS = SEAM ? SEAM.platform : 'windows';
const WIN = OS === 'windows', MAC = OS === 'macos';
const SEP = WIN ? '\\' : '/';
const DOC = SEAM ? SEAM.docRoot : 'https://doc.seemd/';
document.documentElement.classList.add('os-' + OS);
// View transitions have crashed WebKitGTK (Linux): there the page changes without them, as in an older browser.
const VT = OS !== 'linux' && !!document.startViewTransition;
const MAXP = 6;
const PAD_TOP = 76;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
// The menu names the system's file manager (the markup has the Windows name; texts are translated from these).
if (!WIN) $$('[data-cmd="reveal"] span').forEach(s => { s.textContent = MAC ? 'Mostra nel Finder' : 'Mostra nella cartella'; });
const root = document.documentElement;
const body = document.body;
const RESERVED = new Set($$('[id]').map(e => e.id)); // ids of the app's own elements: a document may not reuse them
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const smooth = () => (reduced.matches ? 'auto' : 'smooth');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nl = s => String(s).replace(/\r\n?/g, '\n');

function send(msg) { if (host) host.postMessage(msg); else mock(msg); }

const store = {
  get(k, d) { try { const v = localStorage.getItem('seemd.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { if (v == null) localStorage.removeItem('seemd.' + k); else localStorage.setItem('seemd.' + k, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } },
};
/* ================= languages =================
   The interface is written in Italian in the source. A dictionary maps each Italian text to the language in use; the
   host hands it over before the page starts (window.__seemdLang) and again whenever the language is changed.
   - T(text, value…): a text built in code; {0}, {1} in it are replaced by the values.
   - localize(element): markup written in Italian (text, title, aria-label, placeholder). The Italian original of every
     node is remembered, so the same call translates again when the language changes. */
const LANGS = [['de', 'Deutsch'], ['en', 'English'], ['es', 'Español'], ['fr', 'Français'], ['it', 'Italiano'], ['nl', 'Nederlands'], ['pl', 'Polski'], ['pt', 'Português'],
  ['tr', 'Türkçe'], ['ru', 'Русский'], ['ar', 'العربية'], ['hi', 'हिन्दी'], ['zh-Hans', '简体中文'], ['zh-Hant', '繁體中文'], ['ja', '日本語'], ['ko', '한국어']];
let lang = Object.assign({ code: 'it', pref: '', dict: null }, window.__seemdLang || {});
// On a Mac the shortcuts are written the Mac way: Ctrl+B becomes ⌘B, Ctrl+Shift+O becomes ⇧⌘O (in every language).
// Ctrl+wheel stays: zooming takes Control there too (or a pinch).
const macKeys = s => s.replace(/(?<![\p{L}])(?:Ctrl|Strg)\+((?:Maiusc|Maj|Mayús|Shift|Umschalt)\+)?(?!rotellina|Mausrad|mouse|molette|rueda|roda|muiswiel|kółko|fare|колесо|عجلة|माउस|鼠标|滑鼠|マウス|마우스)/gu, (m, sh) => (sh ? '⇧' : '') + '⌘');
function T(s) {
  let r = (lang.dict && lang.dict[s]) || s;
  if (arguments.length > 1) { const a = arguments; r = r.replace(/\{(\d)\}/g, (m, i) => a[+i + 1]); }
  return MAC ? macKeys(r) : r;
}
const i18nOrig = new WeakMap(), i18nRoots = new Map();
const I18N_ATTRS = ['title', 'aria-label', 'placeholder'];
const I18N_SKIP = '#panes, #toc-list, #file-list, #recent, #title-name, #title-meta, #ask-title, #cf-title, #cf-text, #cf-actions, #status, #toast, #fn-pop, #lb-stage, #size-val, #scope-label, #find-count, #ins-ovf, #open-cur, #lang-list, #lang-cur, script, style';
function localize(el, skip) {
  i18nRoots.set(el, skip || null);
  const attrs = n => {
    for (const a of I18N_ATTRS) {
      if (!n.hasAttribute(a)) continue;
      let m = i18nOrig.get(n);
      if (!m) i18nOrig.set(n, m = {});
      if (!(a in m)) m[a] = n.getAttribute(a);
      const v = T(m[a]);
      if (n.getAttribute(a) !== v) n.setAttribute(a, v);
    }
  };
  // a skipped element keeps its own attributes translated; only what is inside it (text written by the program) is left alone
  const w = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    { acceptNode: n => { if (n.nodeType === 1 && skip && n !== el && n.matches(skip)) { attrs(n); return NodeFilter.FILTER_REJECT; } return NodeFilter.FILTER_ACCEPT; } });
  for (let n = el; n; n = w.nextNode()) {
    if (n.nodeType === 3) {
      let o = i18nOrig.get(n);
      if (o === undefined) { o = /\p{L}{2}/u.test(n.nodeValue) ? n.nodeValue : null; i18nOrig.set(n, o); }
      if (o === null) continue;
      const k = o.trim(), t = T(k), v = t === k ? o : o.replace(k, () => t);
      if (n.nodeValue !== v) n.nodeValue = v;
    } else attrs(n);
  }
}
/* An attribute that code changes later (a title that depends on the state): remember the Italian text, show the translation. */
function i18nAttr(el, attr, it) {
  let m = i18nOrig.get(el);
  if (!m) i18nOrig.set(el, m = {});
  m[attr] = it;
  el.setAttribute(attr, T(it));
}

const prefs = Object.assign({ theme: 'auto', size: 17, font: 'sans', width: 'normal', toc: false, side: 'toc', autosave: true, editView: 'both' }, store.get('prefs', {}));

/* Animated DOM updates (View Transitions). Returns a promise resolved once the DOM is updated. */
/* kind: 'layout' = panes slide/resize, content is cropped (never two texts on top of each other);
         'swap'   = a document is replaced: old fades out, then new fades in.
   In a transition every document is its own layer, painted above the page: whatever floats over the documents
   (bar, panels, find, sheets, messages) is a named layer too (see the CSS), or documents would be drawn over it.
   A theme change has its own transition: switchTheme. */
let vtBusy = false;
function vt(fn, kind, done) { // done: called when the animation is over (or at once, when there is none)
  // One transition at a time: a change during an animation is applied directly instead of cancelling the first.
  if (vtBusy || !VT || reduced.matches || document.hidden) { fn(); if (done) done(); return Promise.resolve(); }
  const cls = 'vt-' + (kind || 'layout');
  // The change itself must never wait on the animation: if no frame is produced (window covered, system busy)
  // the update runs anyway after a short grace period and the transition is dropped.
  return new Promise(resolve => {
    let ran = false, ended = false;
    const run = () => { if (ran) return; ran = true; try { fn(); } catch (e) { console.error(e); } resolve(); };
    const end = () => { if (ended) return; ended = true; vtBusy = false; root.classList.remove(cls); if (done) done(); };
    try {
      vtBusy = true;
      root.classList.add(cls);
      const t = document.startViewTransition(run);
      t.ready.catch(() => {});
      t.updateCallbackDone.catch(() => {});
      t.finished.catch(() => {}).then(end);
      setTimeout(() => { if (!ran) { try { t.skipTransition(); } catch (e) { /* already gone */ } run(); } }, 280);
      setTimeout(end, 1600);
    } catch (e) { end(); run(); }
  });
}
function playOnce(el, cls) { if (!el || reduced.matches) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); el.addEventListener('animationend', () => el.classList.remove(cls), { once: true }); }

const IC = {
  fs: '<svg viewBox="0 0 16 16"><path d="M9.5 3h3.5v3.5M6.5 13H3V9.5M13 3L9.25 6.75M3 13l3.75-3.75"/></svg>',
  fsExit: '<svg viewBox="0 0 16 16"><path d="M13 6.5H9.5V3M3 9.5h3.5V13M9.5 6.5L13.25 2.75M6.5 9.5L2.75 13.25"/></svg>',
  back: '<svg viewBox="0 0 16 16"><path d="M9.75 3.75L5.5 8l4.25 4.25"/></svg>',
  detach: '<svg viewBox="0 0 16 16"><rect x="2.5" y="5.5" width="8" height="8" rx="2"/><path d="M6.5 2.5h5a2 2 0 0 1 2 2v5"/></svg>',
  close: '<svg viewBox="0 0 16 16"><path d="M4.75 4.75l6.5 6.5M11.25 4.75l-6.5 6.5"/></svg>',
};

/* ================= markdown ================= */

const MATH_ENVS = new Set(['equation', 'align', 'alignat', 'gather', 'multline', 'flalign', 'eqnarray', 'displaymath', 'split', 'CD']);
const dl = t => (t.map ? ' data-line="' + t.map[0] + '"' : '');

function mathPlugin(md) {
  const E = md.utils.escapeHtml;

  md.inline.ruler.before('escape', 'math_inline', (state, silent) => {
    const src = state.src, pos = state.pos, max = state.posMax;
    const ch = src.charCodeAt(pos);
    if (ch === 0x5C) { // \( ... \)   (\[ ... \] is only recognised as a block, since \[ is also a Markdown escape)
      if (src[pos + 1] !== '(') return false;
      const end = src.indexOf('\\)', pos + 2);
      if (end < 0 || end + 2 > max || !src.slice(pos + 2, end).trim()) return false;
      if (!silent) { const t = state.push('math_inline', 'math', 0); t.content = src.slice(pos + 2, end); t.meta = { display: false }; }
      state.pos = end + 2;
      return true;
    }
    if (ch !== 0x24) return false;
    if (src.charCodeAt(pos + 1) === 0x24) { // $$ ... $$ inside a paragraph
      const end = src.indexOf('$$', pos + 2);
      if (end < 0 || end + 2 > max || !src.slice(pos + 2, end).trim()) return false;
      if (!silent) { const t = state.push('math_inline', 'math', 0); t.content = src.slice(pos + 2, end); t.meta = { display: true }; }
      state.pos = end + 2;
      return true;
    }
    const next = src.charCodeAt(pos + 1);
    if (pos + 1 >= max || next === 0x20 || next === 0x09 || next === 0x0A) return false;
    let end = pos + 1;
    for (;;) {
      end = src.indexOf('$', end);
      if (end < 0 || end >= max) return false;
      if (src.charCodeAt(end - 1) === 0x5C) { end++; continue; }
      break;
    }
    const prev = src.charCodeAt(end - 1);
    if (prev === 0x20 || prev === 0x09 || prev === 0x0A) return false;
    const after = src.charCodeAt(end + 1);
    if (after >= 0x30 && after <= 0x39) return false; // "$5 and $10"
    if (!silent) { const t = state.push('math_inline', 'math', 0); t.content = src.slice(pos + 1, end); t.meta = { display: false }; }
    state.pos = end + 1;
    return true;
  });

  md.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => {
    if (state.sCount[startLine] - state.blkIndent >= 4) return false;
    const line = state.src.slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine]);
    let open, close, env = null;
    if (line.startsWith('$$')) { open = '$$'; close = '$$'; }
    else if (line.startsWith('\\[')) { open = '\\['; close = '\\]'; }
    else {
      const m = /^\\begin\{([A-Za-z]+)(\*?)\}/.exec(line);
      if (!m || !MATH_ENVS.has(m[1])) return false;
      env = m[1] + m[2]; open = ''; close = '\\end{' + env + '}';
    }
    const parts = [];
    let l = startLine;
    let cur = env ? line : line.slice(open.length);
    for (;;) {
      const i = cur.indexOf(close);
      if (i >= 0) { parts.push(env ? cur.slice(0, i + close.length) : cur.slice(0, i)); break; }
      parts.push(cur);
      l++;
      if (l >= endLine || state.isEmpty(l)) return false;
      cur = state.src.slice(state.bMarks[l], state.eMarks[l]);
    }
    if (silent) return true;
    let tex = parts.join('\n');
    if (env === 'displaymath') tex = tex.replace(/^\\begin\{displaymath\}|\\end\{displaymath\}$/g, '');
    const t = state.push('math_block', 'math', 0);
    t.block = true; t.content = tex; t.map = [startLine, l + 1];
    state.line = l + 1;
    return true;
  }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });

  md.renderer.rules.math_inline = (t, i) => '<span class="math' + (t[i].meta && t[i].meta.display ? ' display' : '') + '" data-tex="' + E(t[i].content) + '"></span>';
  md.renderer.rules.math_block = (t, i) => '<div class="math display"' + dl(t[i]) + ' data-tex="' + E(t[i].content) + '"></div>\n';
}

/* GitHub alerts and Obsidian callouts: > [!NOTE] …, > [!tip]- Folded title */
const CALLOUT = {
  note: ['note', 'Nota'], info: ['note', 'Informazione'], todo: ['note', 'Da fare'], abstract: ['note', 'Riassunto'], summary: ['note', 'Riassunto'], tldr: ['note', 'In breve'],
  tip: ['tip', 'Suggerimento'], hint: ['tip', 'Suggerimento'], success: ['tip', 'Fatto'], check: ['tip', 'Fatto'], done: ['tip', 'Fatto'],
  important: ['important', 'Importante'], example: ['important', 'Esempio'],
  warning: ['warning', 'Attenzione'], attention: ['warning', 'Attenzione'], question: ['warning', 'Domanda'], help: ['warning', 'Domanda'], faq: ['warning', 'Domanda'],
  caution: ['caution', 'Pericolo'], danger: ['caution', 'Pericolo'], error: ['caution', 'Errore'], failure: ['caution', 'Non riuscito'], fail: ['caution', 'Non riuscito'], missing: ['caution', 'Mancante'], bug: ['caution', 'Bug'],
  quote: ['quote', 'Citazione'], cite: ['quote', 'Citazione'],
};
function alertsPlugin(md) {
  md.core.ruler.after('inline', 'gh_alerts', state => {
    const tk = state.tokens;
    for (let i = 0; i < tk.length - 2; i++) {
      if (tk[i].type !== 'blockquote_open' || tk[i + 1].type !== 'paragraph_open' || tk[i + 2].type !== 'inline') continue;
      const inl = tk[i + 2];
      const m = /^\[!([A-Za-z]+)\]([+-]?)[ \t]*([^\n]*)/.exec(inl.content);
      if (!m) continue;
      const type = m[1].toLowerCase();
      const def = CALLOUT[type] || ['note', m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase()];
      const title = m[3].trim() || T(def[1]);
      tk[i].attrJoin('class', 'alert alert-' + def[0]);
      const ch = inl.children || [];
      const cut = ch.findIndex(c => c.type === 'softbreak' || c.type === 'hardbreak');
      inl.children = cut < 0 ? [] : ch.slice(cut + 1);
      if (!inl.children.length) { tk[i + 1].hidden = true; if (tk[i + 3]) tk[i + 3].hidden = true; }
      if (!m[2]) { tk[i].attrSet('data-title', title); continue; }
      // foldable callout: becomes <details>
      let depth = 0, j = i;
      for (; j < tk.length; j++) {
        if (tk[j].type === 'blockquote_open') depth++;
        else if (tk[j].type === 'blockquote_close' && --depth === 0) break;
      }
      if (j >= tk.length) { tk[i].attrSet('data-title', title); continue; }
      tk[i].tag = 'details'; tk[j].tag = 'details';
      if (m[2] === '+') tk[i].attrSet('open', '');
      const sum = new state.Token('html_block', '', 0);
      sum.content = '<summary>' + md.utils.escapeHtml(title) + '</summary>\n';
      tk.splice(i + 1, 0, sum);
    }
  });
}

/* Obsidian-style links: [[Note]], [[Note#Heading|label]], ![[image.png|300]] */
function wikiPlugin(md) {
  const E = md.utils.escapeHtml;
  const enc = s => s.split('/').map(encodeURIComponent).join('/');
  md.inline.ruler.before('link', 'wikilink', (state, silent) => {
    const src = state.src, pos = state.pos;
    let embed = false, start = pos;
    if (src.charCodeAt(pos) === 0x21) {
      if (src.charCodeAt(pos + 1) !== 0x5B || src.charCodeAt(pos + 2) !== 0x5B) return false;
      embed = true; start = pos + 1;
    } else if (src.charCodeAt(pos) !== 0x5B || src.charCodeAt(pos + 1) !== 0x5B) return false;
    const end = src.indexOf(']]', start + 2);
    if (end < 0 || end + 2 > state.posMax) return false;
    const inner = src.slice(start + 2, end);
    if (!inner.trim() || /[\[\]\n]/.test(inner)) return false;
    if (!silent) { const t = state.push('wikilink', '', 0); t.meta = { embed, inner }; }
    state.pos = end + 2;
    return true;
  });
  md.renderer.rules.wikilink = (tokens, i) => {
    const { embed, inner } = tokens[i].meta;
    const bar = inner.indexOf('|');
    let target = (bar < 0 ? inner : inner.slice(0, bar)).trim().replace(/\\/g, '/');
    const label = bar < 0 ? '' : inner.slice(bar + 1).trim();
    let hash = '';
    const hi = target.indexOf('#');
    if (hi >= 0) { hash = target.slice(hi + 1).trim(); target = target.slice(0, hi).trim(); }
    if (embed && /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i.test(target)) {
      const w = /^\d+$/.test(label) ? ' width="' + label + '"' : '';
      return '<img src="' + E(enc(target)) + '?wiki" alt="' + E(label && !w ? label : target.split('/').pop()) + '"' + w + '>';
    }
    const file = target ? (/\.[a-z0-9]{1,8}$/i.test(target) ? target : target + '.md') : '';
    const href = (file ? enc(file) + '?wiki' : '') + (hash ? '#' + encodeURIComponent(slugify(hash)) : '');
    const text = label || (target ? target.split('/').pop() + (hash ? ' › ' + hash : '') : hash);
    return '<a class="wikilink" href="' + E(href || '#') + '">' + E(text) + '</a>';
  };
}

function slugify(s) {
  return s.trim().toLowerCase().replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
}
function tokText(children) {
  return (children || []).map(c => (c.children ? tokText(c.children) : (c.type === 'text' || c.type === 'code_inline' || c.type === 'math_inline' ? c.content : ''))).join('');
}
function anchorsPlugin(md) {
  md.core.ruler.push('heading_ids', state => {
    const used = Object.create(null);
    state.tokens.forEach((t, i) => {
      if (t.type !== 'heading_open') return;
      const base = slugify(tokText(state.tokens[i + 1].children)) || 'sezione';
      let id = base, n = 1;
      while (used[id]) id = base + '-' + n++;
      used[id] = true;
      t.attrSet('id', id);
    });
  });
}
/* Source line numbers on block elements: used to keep editor and preview in step. */
function linesPlugin(md) {
  md.core.ruler.push('src_lines', state => {
    for (const t of state.tokens) if (t.map && (t.nesting === 1 || t.type === 'hr')) t.attrSet('data-line', String(t.map[0]));
  });
}

const plug = g => (g && (g.default || g.full || g)) || null;
const md = window.markdownit({ html: true, linkify: true, typographer: true, breaks: false });
[window.markdownitFootnote, window.markdownitDeflist, window.markdownitAbbr, window.markdownitMark,
  window.markdownitSub, window.markdownitSup, window.markdownitEmoji].forEach(g => { const p = plug(g); if (typeof p === 'function') md.use(p); });
if (window.markdownitTaskLists) md.use(plug(window.markdownitTaskLists), { enabled: true });
md.use(mathPlugin).use(wikiPlugin).use(alertsPlugin).use(anchorsPlugin).use(linesPlugin);

const baseValidate = md.validateLink.bind(md);
md.validateLink = url => /^file:/i.test(url.trim()) || baseValidate(url);

md.renderer.rules.fence = (tokens, idx) => {
  const t = tokens[idx];
  const lang = (t.info || '').trim().split(/\s+/)[0].toLowerCase();
  const E = md.utils.escapeHtml;
  if (lang === 'math') return '<div class="math display"' + dl(t) + ' data-tex="' + E(t.content) + '"></div>\n';
  if (lang === 'mermaid') return '<div class="mermaid-src"' + dl(t) + '>' + E(t.content) + '</div>\n';
  return codeBlock(t.content, lang, dl(t));
};
md.renderer.rules.code_block = (tokens, idx) => codeBlock(tokens[idx].content, '', dl(tokens[idx]));
md.renderer.rules.table_open = (tokens, idx) => '<div class="table-wrap"' + dl(tokens[idx]) + '><table>\n';
md.renderer.rules.table_close = () => '</table></div>\n';

const LANG_NAMES = { js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript', py: 'Python', python: 'Python', cs: 'C#', csharp: 'C#', cpp: 'C++', 'c++': 'C++', c: 'C', sh: 'Shell', bash: 'Bash', zsh: 'Zsh', ps: 'PowerShell', ps1: 'PowerShell', powershell: 'PowerShell', json: 'JSON', yaml: 'YAML', yml: 'YAML', html: 'HTML', xml: 'XML', css: 'CSS', scss: 'SCSS', sql: 'SQL', md: 'Markdown', markdown: 'Markdown', rust: 'Rust', rs: 'Rust', go: 'Go', java: 'Java', kotlin: 'Kotlin', swift: 'Swift', rb: 'Ruby', ruby: 'Ruby', php: 'PHP', diff: 'Diff', ini: 'INI', toml: 'TOML', dockerfile: 'Dockerfile', latex: 'LaTeX', tex: 'LaTeX', text: 'Testo', txt: 'Testo', plaintext: 'Testo', lua: 'Lua', r: 'R', vb: 'Visual Basic', vbnet: 'VB.NET', makefile: 'Makefile', graphql: 'GraphQL', jsx: 'JSX', tsx: 'TSX' };
function codeBlock(code, lang, line) {
  const E = md.utils.escapeHtml;
  const label = lang ? T(LANG_NAMES[lang] || lang) : '';
  return '<div class="code"' + (line || '') + '><div class="code-bar"><span class="code-lang">' + E(label) + '</span><button class="code-copy" type="button">' + E(T('Copia')) + '</button></div>' +
    '<pre><code' + (lang ? ' data-lang="' + E(lang) + '"' : '') + '>' + E(code) + '</code></pre></div>\n';
}

const PURIFY = {
  USE_PROFILES: { html: true, svg: true, svgFilters: true },
  ADD_TAGS: ['button'],
  ADD_ATTR: ['data-tex', 'data-lang', 'data-title', 'data-line', 'data-seemd-block', 'open', 'type'],
  FORBID_TAGS: ['style', 'script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'form', 'base', 'link', 'meta', 'noscript', 'template', 'textarea', 'select'],
  FORBID_ATTR: ['autofocus', 'srcset', 'formaction', 'ping'],
  // The sanitizer's default list of addresses plus Windows paths (C:\folder\file) and file: URLs, which resolveUrl turns into document URLs.
  ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix|file|doc):|[a-z]:[\\/]|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i,
  ALLOW_DATA_ATTR: false, // the app's buttons are found by data-* attributes: a document must not be able to carry one
  SANITIZE_DOM: false,
};
/* A document must not be able to pose as part of the app: no name that shadows a property of `document`,
   and no id or name equal to the id of an app element (it would take its styles and receive its updates). */
const safeAttr = (node, data) => {
  if (data.attrName === 'name' && node.nodeName !== 'A') data.keepAttr = false;
  else if ((data.attrName === 'id' || data.attrName === 'name') && RESERVED.has(data.attrValue)) data.attrValue = 'doc-' + data.attrValue;
};
function sanitize(html) {
  DOMPurify.addHook('uponSanitizeAttribute', safeAttr); // only for the duration of this call: other code may share the sanitizer
  try { return DOMPurify.sanitize(html, PURIFY); }
  finally { DOMPurify.removeHook('uponSanitizeAttribute', safeAttr); }
}

function splitFrontMatter(text) {
  const m = /^﻿?---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text);
  if (!m || !/^\s*[\w-]+\s*:/.test(m[1])) return { body: text, meta: null, offset: 0 };
  return { body: text.slice(m[0].length), meta: m[1], offset: (m[0].match(/\n/g) || []).length };
}
function metaBlock(meta) {
  const rows = [];
  meta.split('\n').forEach(line => {
    const m = /^([\w-][\w .-]*?)\s*:\s*(.*)$/.exec(line);
    if (m && !/^\s/.test(line)) rows.push([m[1], m[2]]);
    else if (rows.length && line.trim()) rows[rows.length - 1][1] += '\n' + line.trim();
  });
  return '<details class="frontmatter" data-line="0"><summary>' + esc(T('Proprietà')) + '</summary><div class="table-wrap"><table><tbody>' +
    rows.map(r => '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1].replace(/^["']|["']$/g, '')).replace(/\n/g, '<br>') + '</td></tr>').join('') +
    '</tbody></table></div></details>';
}

/* ================= lazy libraries + caches ================= */

const loaded = {};
function loadScript(src) {
  return loaded[src] || (loaded[src] = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res;
    s.onerror = () => { delete loaded[src]; rej(new Error(T('Impossibile caricare {0}', src))); };
    document.head.appendChild(s);
  }));
}
function loadCss(href) {
  return loaded[href] || (loaded[href] = new Promise(res => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = href; l.onload = res; l.onerror = res;
    document.head.appendChild(l);
  }));
}
const loadKatex = () => Promise.all([loadCss('vendor/katex/katex.min.css'), loadScript('vendor/katex/katex.min.js')]);
const loadHljs = () => loadScript('vendor/highlight.min.js');
const loadMermaid = () => loadScript('vendor/mermaid.min.js');

function lru(max) {
  const m = new Map();
  return {
    get(k) { const v = m.get(k); if (v !== undefined) { m.delete(k); m.set(k, v); } return v; },
    set(k, v) { m.set(k, v); if (m.size > max) m.delete(m.keys().next().value); },
  };
}
const mathCache = lru(800), codeCache = lru(400), diagramCache = lru(60);
const idle = fn => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 60));

const MERMAID_VARS = {
  light: { primaryColor: '#eaf2fe', primaryBorderColor: '#8fb3ea', primaryTextColor: '#1d1d1f', lineColor: '#86868b', secondaryColor: '#f1f1f4', tertiaryColor: '#fbfbfd', background: '#fbfbfd', noteBkgColor: '#fff6d6', noteBorderColor: '#e6cf7a' },
  sepia: { primaryColor: '#efe2c9', primaryBorderColor: '#c4a678', primaryTextColor: '#3a2f24', lineColor: '#8a7660', secondaryColor: '#f1e7d6', tertiaryColor: '#f7f0e3', background: '#f7f0e3', noteBkgColor: '#f6e7b8', noteBorderColor: '#cdb26a' },
  dark: { primaryColor: '#1e2a3d', primaryBorderColor: '#41639a', primaryTextColor: '#f5f5f7', lineColor: '#8e8e93', secondaryColor: '#242427', tertiaryColor: '#161617', background: '#161617', noteBkgColor: '#3a3220', noteBorderColor: '#7a6a3a', darkMode: true },
};
let mermaidTheme = null, mermaidSeq = 0;
function initMermaid() {
  const th = effectiveTheme();
  if (mermaidTheme === th) return;
  mermaidTheme = th;
  window.mermaid.initialize({
    startOnLoad: false, securityLevel: 'strict', theme: 'base',
    fontFamily: getComputedStyle(root).getPropertyValue('--sans'),
    themeVariables: Object.assign({ fontSize: '14px', edgeLabelBackground: (MERMAID_VARS[th] || MERMAID_VARS.light).background }, MERMAID_VARS[th] || MERMAID_VARS.light),
  });
}

/* ================= layout tree (grid of panes) =================
   node = { t: 'leaf', p } | { t: 'split', dir: 'row'|'col', c: [node], s: [size] } */

const panesEl = $('#panes');
let tree = null, panes = [], focused = null, seq = 0;

const leafOf = p => ({ t: 'leaf', p });
function leaves(n, out = []) { if (n) { if (n.t === 'leaf') out.push(n.p); else n.c.forEach(x => leaves(x, out)); } return out; }
function parentOf(n, target) {
  if (!n || n.t === 'leaf') return null;
  for (const c of n.c) { if (c === target) return n; const r = parentOf(c, target); if (r) return r; }
  return null;
}
function leafNode(n, p) {
  if (!n) return null;
  if (n.t === 'leaf') return n.p === p ? n : null;
  for (const c of n.c) { const r = leafNode(c, p); if (r) return r; }
  return null;
}
function replaceNode(oldN, newN) {
  const par = parentOf(tree, oldN);
  if (!par) tree = newN; else par.c[par.c.indexOf(oldN)] = newN;
}
function insertPane(np, target, side) {
  const nn = leafOf(np);
  if (!tree) { tree = nn; return; }
  const tn = target ? leafNode(tree, target) : tree;
  const dir = side === 'left' || side === 'right' ? 'row' : 'col';
  const after = side === 'right' || side === 'bottom';
  const par = target ? parentOf(tree, tn) : null;
  if (par && par.dir === dir) {
    const i = par.c.indexOf(tn), half = par.s[i] / 2;
    par.s[i] = half;
    par.c.splice(after ? i + 1 : i, 0, nn);
    par.s.splice(after ? i + 1 : i, 0, half);
  } else if (!par && tn.t === 'split' && tn.dir === dir) {
    const avg = tn.s.reduce((a, b) => a + b, 0) / tn.s.length;
    if (after) { tn.c.push(nn); tn.s.push(avg); } else { tn.c.unshift(nn); tn.s.unshift(avg); }
  } else {
    replaceNode(tn, { t: 'split', dir, c: after ? [tn, nn] : [nn, tn], s: [1, 1] });
  }
}
function removePane(p) {
  const ln = leafNode(tree, p);
  if (!ln) return;
  const par = parentOf(tree, ln);
  if (!par) { tree = null; return; }
  const i = par.c.indexOf(ln), freed = par.s[i];
  par.c.splice(i, 1); par.s.splice(i, 1);
  par.s[Math.max(0, i - 1)] += freed;
  if (par.c.length === 1) {
    const only = par.c[0];
    replaceNode(par, only);
    const gp = parentOf(tree, only);
    if (gp && only.t === 'split' && only.dir === gp.dir) { // flatten same-direction nesting
      const k = gp.c.indexOf(only), tot = only.s.reduce((a, b) => a + b, 0), share = gp.s[k];
      gp.c.splice(k, 1, ...only.c);
      gp.s.splice(k, 1, ...only.s.map(x => share * x / tot));
    }
  }
}
function rotateTree(n) { if (n && n.t === 'split') { n.dir = n.dir === 'row' ? 'col' : 'row'; n.c.forEach(rotateTree); } }
const nodeEl = n => (n.t === 'leaf' ? n.p.el : n.el);
const MIN_W = 320, MIN_H = 220; // smallest useful document, in layout pixels
function minOf(n) {
  if (!n || n.t === 'leaf') return [MIN_W, MIN_H];
  const m = n.c.map(minOf), gaps = n.c.length - 1;
  return n.dir === 'row'
    ? [m.reduce((a, x) => a + x[0], 0) + gaps, Math.max(...m.map(x => x[1]))]
    : [Math.max(...m.map(x => x[0])), m.reduce((a, x) => a + x[1], 0) + gaps];
}
let lastMin = '';
function applyMins() {
  if (!tree) return;
  const need = minOf(tree);
  // The window is asked to be at least this big. If the screen cannot give that much, the floors shrink together.
  const kx = Math.min(1, innerWidth / need[0]), ky = Math.min(1, innerHeight / need[1]);
  (function set(n) {
    const m = minOf(n), el = nodeEl(n);
    if (el) { el.style.minWidth = Math.floor(m[0] * kx) + 'px'; el.style.minHeight = Math.floor(m[1] * ky) + 'px'; }
    if (n.t === 'split') n.c.forEach(set);
  })(tree);
  body.classList.toggle('toc-over', innerWidth - 276 < need[0]); // no room beside the sidebar: it floats over the text instead
  const key = need.join('x');
  if (key !== lastMin) { lastMin = key; send({ t: 'minSize', w: Math.max(340, need[0]), h: Math.max(250, need[1]) }); }
}

function buildDom(n) {
  if (n.t === 'leaf') return n.p.el;
  if (!n.el) n.el = document.createElement('div');
  n.el.className = 'split';
  n.el.dataset.dir = n.dir;
  const kids = [];
  n.c.forEach((c, i) => {
    if (i) kids.push(makeDivider(n, i));
    const el = buildDom(c);
    el.style.flex = n.s[i] + ' 1 0';
    kids.push(el);
  });
  n.el.replaceChildren(...kids);
  return n.el;
}

function makeDivider(n, i) {
  const d = document.createElement('div');
  d.className = 'divider';
  d.title = T('Trascina per ridimensionare, doppio clic per pareggiare');
  d.addEventListener('mousedown', e => {
    e.preventDefault();
    const a = n.c[i - 1], b = n.c[i], horiz = n.dir === 'row';
    const ea = nodeEl(a), eb = nodeEl(b);
    const ra = ea.getBoundingClientRect(), rb = eb.getBoundingClientRect();
    const total = horiz ? ra.width + rb.width : ra.height + rb.height;
    const a0 = horiz ? ra.width : ra.height, start = horiz ? e.clientX : e.clientY, sum = n.s[i - 1] + n.s[i];
    body.classList.add('resizing', horiz ? 'col-resize' : 'row-resize');
    const move = ev => {
      let f = (a0 + (horiz ? ev.clientX : ev.clientY) - start) / total;
      const lo = minOf(a)[horiz ? 0 : 1] / total, hi = 1 - minOf(b)[horiz ? 0 : 1] / total;
      f = lo < hi ? Math.min(hi, Math.max(lo, f)) : .5;
      n.s[i - 1] = sum * f; n.s[i] = sum * (1 - f);
      ea.style.flex = n.s[i - 1] + ' 1 0'; eb.style.flex = n.s[i] + ' 1 0';
    };
    const up = () => { removeEventListener('mousemove', move); removeEventListener('mouseup', up); body.classList.remove('resizing', 'col-resize', 'row-resize'); invalidateBlocks(); };
    addEventListener('mousemove', move); addEventListener('mouseup', up);
  });
  d.addEventListener('dblclick', () => vt(() => { n.s = n.s.map(() => 1); buildDom(n); invalidateBlocks(); }));
  return d;
}

function createPane() {
  const el = document.createElement('section');
  el.className = 'pane';
  el.innerHTML = '<div class="ph"><button class="ib ph-back" data-act="back" title="Indietro (Alt+←)">' + IC.back + '</button>' +
    '<span class="ph-name" title="Trascina su un bordo di un altro documento per disporlo in griglia"></span>' +
    '<button class="ib" data-act="detach" title="Sposta in una nuova finestra">' + IC.detach + '</button>' +
    '<button class="ib" data-act="closepane" title="Chiudi documento (Ctrl+W)">' + IC.close + '</button></div>' +
    '<div class="pane-body"><div class="scroll" tabindex="-1"><article class="md"></article></div></div>';
  const p = {
    id: 'p' + (++seq), el, path: null, name: '', base: '', text: '', savedText: '', hist: [],
    dirty: false, editing: false, view: 'both', ed: null,
    paneBody: el.querySelector('.pane-body'), scroller: el.querySelector('.scroll'),
    article: el.querySelector('article'), nameEl: el.querySelector('.ph-name'),
  };
  el.dataset.id = p.id;
  localize(el.firstChild);
  el.style.setProperty('--vtn', 'pane-' + p.id); // its layer name, used only while a transition runs (see the CSS)
  p.size = null; p.width = null; // own text size / column width, null = default
  applyPaneView(p);
  paneRO.observe(el);
  p.scroller.addEventListener('scroll', () => onPaneScroll(p), { passive: true });
  el.addEventListener('mousedown', () => setFocus(p), true);
  return p;
}
const byId = id => panes.find(p => p.id === id) || null;
const paneOf = node => { const el = node && node.closest && node.closest('.pane'); return el ? byId(el.dataset.id) : null; };
// Windows and macOS do not tell letter case apart in file names (by default); Linux does.
const samePath = (a, b) => !!a && !!b && (OS === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase());

function layout() {
  const tops = new Map(panes.map(p => [p, [p.scroller.scrollTop, p.ed ? p.ed.ta.scrollTop : 0]]));
  panes = leaves(tree);
  const rootEl = tree ? buildDom(tree) : null;
  if (rootEl) rootEl.style.flex = '1 1 0';
  panesEl.replaceChildren(...(rootEl ? [rootEl] : []));
  panes.forEach(p => {
    const t = tops.get(p);
    if (!t) return;
    if (p.scroller.scrollTop !== t[0]) p.scroller.scrollTop = t[0];
    if (p.ed && p.ed.ta.scrollTop !== t[1]) { p.ed.ta.scrollTop = t[1]; p.ed.hl.style.transform = 'translateY(' + -t[1] + 'px)'; }
  });
  body.classList.toggle('split', panes.length > 1);
  if (panes.length === 1) panes[0].el.classList.add('at-top'); // nothing to measure: no forced layout on the way to the first paint
  else { const topEdge = panesEl.getBoundingClientRect().top; panes.forEach(p => p.el.classList.toggle('at-top', p.el.getBoundingClientRect().top - topEdge < 8)); } // under the window bar
  const empty = !panes.some(p => p.path);
  body.classList.toggle('empty', empty);
  if (empty) renderWelcome();
  applyMins();
  invalidateBlocks();
  updateTitle();
  updateEditUi();
}

function setFocus(p) {
  if (!p || focused === p) return;
  focused = p;
  panes.forEach(x => x.el.classList.toggle('focused', x === p));
  buildToc(); updateTitle(); updateProgress(); updateEditUi(); followFiles(); syncAppearanceUi();
  if (findOpen) runFind(findInput.value);
}

async function closePane(p) {
  if (!p) return;
  if (!(await ensureSaved(p))) return;
  if (panes.length === 1) {
    if (!p.path) { closeWindow(); return; }
    savePos(p);
    await vt(() => {
      p.path = null; p.text = p.savedText = ''; p.hist = []; p.dirty = false;
      p.article.textContent = ''; p.el.classList.remove('can-back');
      setEditing(p, false);
      layout();
    }, 'swap');
    syncWatch(); buildToc(); broadcastDirty();
    return;
  }
  savePos(p);
  const order = panes.indexOf(p);
  p.el.classList.add('leaving'); // its layer goes under the others: they grow over it, no two texts on top of each other
  await vt(() => { removePane(p); focused = null; layout(); setFocus(panes[Math.max(0, order - 1)]); });
  syncWatch(); broadcastDirty();
}

let lastWatch = '';
function syncWatch() {
  const paths = panes.filter(p => p.path).map(p => p.path);
  const key = paths.join('\n');
  if (key === lastWatch) return;
  lastWatch = key;
  send({ t: 'watch', paths });
}

let lastTitle = '';
function updateTitle() {
  const docs = panes.filter(p => p.path);
  const text = docs.length ? docs.map(p => (p.dirty ? '• ' : '') + p.name).join(', ') + ' - SeeMD' : 'SeeMD';
  if (text !== lastTitle) { lastTitle = text; send({ t: 'title', text }); document.title = text; }
  $('#title-name').textContent = docs.length === 1 ? docs[0].name : docs.length > 1 ? T('{0} documenti', docs.length) : 'SeeMD';
  body.classList.toggle('can-back', panes.length === 1 && !!focused && focused.hist.length > 0);
  panes.forEach(p => { p.el.classList.toggle('can-back', p.hist.length > 0); p.el.classList.toggle('dirty', p.dirty); });
  updateProgress();
}

/* ================= documents ================= */

function bestSide(p) {
  const r = p.el.getBoundingClientRect();
  return r.width >= r.height * 1.05 ? 'right' : 'bottom';
}

async function onDoc(m) {
  if (!firstRender) performance.mark('doc');
  m.text = nl(m.text);
  const target = (m.pane && byId(m.pane)) || focused || panes[0];
  // Already open in this window: go to it instead of opening a second copy (links can still open one on purpose).
  const dup = panes.find(x => samePath(x.path, m.path));
  if (!m.tag && dup && (m.mode === 'split' || dup !== target)) {
    setFocus(dup); flashPane(dup);
    if (m.hash) scrollToHash(dup, m.hash);
    return;
  }
  if (m.mode === 'split' && target && target.path) {
    if (panes.length >= MAXP) {
      send({ t: 'open', path: m.path, mode: 'window' });
      toast(T('Al massimo {0} documenti per finestra: {1} si apre in una nuova finestra', MAXP, m.name));
      lastWatch = null; syncWatch(); // the host listed the file for this window: tell it what is really open here
      return;
    }
    const p = createPane();
    const side = m.side || bestSide(target);
    fill(p, m);
    await vt(() => { insertPane(p, target, side); layout(); focused = null; setFocus(p); renderSync(p); const L0 = !m.hash && !m.tag ? getPos(m.path) : 0; if (L0 > 6) pvScrollToLine(p, L0); });
    afterLoad(p, m, false);
    return;
  }
  const p = target;
  if (p.dirty && !samePath(p.path, m.path) && !(await ensureSaved(p))) { lastWatch = null; syncWatch(); return; }
  const same = samePath(p.path, m.path);
  if (!same && p.path) savePos(p);
  if (m.tag === 'nav' && p.path && !same) {
    while (p.hist.length && p.hist[p.hist.length - 1].jump) p.hist.pop();
    p.hist.push({ path: p.path, top: p.scroller.scrollTop });
  }
  const keep = same && !m.hash && m.tag !== 'back' && m.tag !== 'nav';
  if (same && m.tag === 'reload' && p.dirty) {
    const r = await confirmSheet(T('Ricaricare «{0}» dal disco?', p.name), T('Le modifiche non salvate andranno perse.'), [['cancel', T('Annulla')], ['ok', T('Ricarica'), true]]);
    if (r !== 'ok') return;
  }
  const swap = !same && p.path;
  fill(p, m);
  if (p.ed) setEditorText(p, p.text, same);
  if (swap) {
    p.el.classList.add('swapping'); // the only document that is animated
    await vt(() => { focused = null; setFocus(p); renderSync(p, true); p.scroller.scrollTop = 0; }, 'swap', () => p.el.classList.remove('swapping'));
  }
  else { layout(); focused = null; setFocus(p); renderSync(p, !keep); }
  afterLoad(p, m, keep);
}

function fill(p, m) {
  p.path = m.path; p.name = m.name; p.base = m.base;
  p.text = p.savedText = m.text;
  p.dirty = false;
  p.words = null;
  const v = viewMap[String(m.path).toLowerCase()];
  p.size = (v && v.s) || null; p.width = (v && v.w) || null;
  applyPaneView(p);
  p.nameEl.textContent = m.name;
  if (!panes.includes(p)) return;
  layout();
}

async function afterLoad(p, m, keep) {
  if (!firstRender) { performance.mark('dom'); send({ t: 'rendered', stage: 'dom' }); requestAnimationFrame(() => { performance.mark('frame'); send({ t: 'rendered', stage: 'text' }); }); }
  const top = p.scroller.scrollTop;
  if (!keep) p.scroller.scrollTop = 0;
  try { await enhance(p, null); } catch (e) { console.error(e); }
  if (m.hash) scrollToHash(p, m.hash, true);
  else if (m.tag === 'back' && p.backTop != null) { p.scroller.scrollTop = p.backTop; p.backTop = null; }
  else if (keep) p.scroller.scrollTop = top;
  else if (!m.tag) {
    // Plain open: resume where the reader left off last time.
    const L = getPos(m.path);
    if (L > 6) { pvScrollToLine(p, L); toast(T('Ripreso dal punto in cui eri arrivato')); }
  }
  if (p.editing) edScrollToLine(p, pvTopLine(p)); else p.scroller.focus({ preventScroll: true });
  if (p === focused) { buildToc(); followFiles(); }
  syncWatch(); addRecent(m.path, m.name); updateTitle(); updateEditStatus(p); broadcastDirty();
  if (m.tag === 'reload') toast(T('Ricaricato'));
  if (m.tag === 'new') {
    await enterEdit(p);
    const ta = p.ed.ta;
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.focus();
  }
  if (!firstRender) { firstRender = true; send({ t: 'rendered' }); }
}
let firstRender = false;

/* ----- reading position, remembered per file ----- */
const posMap = store.get('pos', {});
function getPos(path) { const v = posMap[String(path).toLowerCase()]; return v ? v[0] : 0; }
function savePos(p) {
  if (!p || !p.path) return;
  let L;
  try { L = p.editing && p.view === 'source' ? edTopLine(p) : pvTopLine(p); } catch (e) { return; }
  const key = p.path.toLowerCase();
  if (L < 1 && !posMap[key]) return;
  posMap[key] = [Math.round(L * 10) / 10, Date.now()];
  const keys = Object.keys(posMap);
  if (keys.length > 200) keys.sort((a, b) => posMap[a][1] - posMap[b][1]).slice(0, keys.length - 200).forEach(k => delete posMap[k]);
  store.set('pos', posMap);
}
function schedulePos(p) { clearTimeout(p.posT); p.posT = setTimeout(() => savePos(p), 700); }
addEventListener('pagehide', () => panes.forEach(savePos));

/* Incremental render. The document is parsed, then handled one top-level block at a time: a block whose
   HTML did not change keeps its DOM node (so images, formulas and diagrams are not redone) and is not even
   sanitized or re-inserted. Typing therefore costs the same in a short note and in a very long document. */
const tpl = document.createElement('template');
function qAll(nodes, sel) {
  const r = [];
  for (const n of nodes) { if (n.nodeType !== 1) continue; if (n.matches(sel)) r.push(n); r.push(...n.querySelectorAll(sel)); }
  return r;
}
const HTML_BLOCK_TAGS = 'details|div|section|article|aside|figure|blockquote|table|ul|ol|dl|center|fieldset';
const htmlBalance = h => (h.match(new RegExp('<(?:' + HTML_BLOCK_TAGS + ')\\b', 'gi')) || []).length - (h.match(new RegExp('</(?:' + HTML_BLOCK_TAGS + ')\\s*>', 'gi')) || []).length;
function topGroups(tokens) {
  const groups = [];
  let i = 0;
  while (i < tokens.length) {
    if (tokens[i].nesting === 1) {
      let depth = 1, j = i + 1;
      while (j < tokens.length && depth > 0) { depth += tokens[j].nesting; j++; }
      groups.push(tokens.slice(i, j));
      i = j;
    } else {
      // Raw HTML that opens an element in one block and closes it in a later one (<details> … </details> around
      // Markdown): keep everything up to the closing block together, or the element would be closed at once, empty.
      let j = i + 1;
      if (tokens[i].type === 'html_block') {
        let open = htmlBalance(tokens[i].content);
        while (open > 0 && j < tokens.length) {
          if (tokens[j].type === 'html_block') open += htmlBalance(tokens[j].content);
          j++;
        }
      }
      groups.push(tokens.slice(i, j));
      i = j;
    }
  }
  return groups;
}
function relabel(group, html, offset) {
  const vals = Array.from(html.matchAll(/ data-line="(\d+)"/g), m => +m[1] + offset);
  const els = [];
  group.forEach(n => { if (n.nodeType === 1) { if (n.hasAttribute('data-line')) els.push(n); els.push(...n.querySelectorAll('[data-line]')); } });
  if (els.length === vals.length) els.forEach((x, i) => x.setAttribute('data-line', vals[i]));
  else if (els.length && vals.length) els[0].setAttribute('data-line', vals[0]);
}
function renderSync(p, force) {
  const t0 = performance.now();
  const { body: src, meta, offset } = splitFrontMatter(p.text);
  const art = p.article;
  if (force) art.replaceChildren();
  const old = new Map();
  for (const el of art.childNodes) {
    const g = el._g;
    if (!g || g[0] !== el) continue;
    const l = old.get(el._k);
    if (l) l.push(g); else old.set(el._k, [g]);
  }
  const out = [], fresh = [], used = new Set();
  const items = []; // one per top-level block: reused DOM group, or HTML still to be sanitized
  const place = (key, html, line, off) => {
    const l = old.get(key);
    if (l && l.length) {
      const g = l.shift(), u = g[0];
      if (line != null && u.nodeType === 1 && u.getAttribute('data-line') !== String(line)) relabel(g, html, off);
      items.push({ g });
    } else items.push({ key, html, off });
  };
  if (meta) place('meta\u0000' + meta, metaBlock(meta), null, 0);
  const env = {};
  let tokens = null;
  try { tokens = md.parse(src, env); }
  catch (e) { place('error', '<pre>' + esc(e && e.message || e) + '</pre>', null, 0); }
  if (tokens) {
    for (const g of topGroups(tokens)) {
      let html;
      try { html = md.renderer.render(g, md.options, env); }
      catch (e) { html = '<pre>' + esc(e && e.message || e) + '</pre>'; }
      if (!html.trim()) continue;
      place(html.replace(/ data-line="\d+"/g, ''), html, g[0].map ? g[0].map[0] + offset : null, offset);
    }
  }
  // Sanitize what is new. Many blocks at once go through the sanitizer in a single pass, each in its own wrapper.
  const todo = items.filter(it => !it.g);
  const keep = n => !(n.nodeType === 3 && !n.nodeValue.trim());
  let batched = false;
  if (todo.length > 24) {
    tpl.innerHTML = sanitize(todo.map(it => '<div data-seemd-block="1">' + it.html + '</div>').join(''));
    const wraps = Array.from(tpl.content.childNodes).filter(keep);
    if (wraps.length === todo.length && wraps.every(w => w.nodeType === 1 && w.getAttribute('data-seemd-block') === '1')) {
      todo.forEach((it, i) => { it.nodes = Array.from(wraps[i].childNodes).filter(keep); });
      batched = true;
    }
  }
  if (!batched) for (const it of todo) { tpl.innerHTML = sanitize(it.html); it.nodes = Array.from(tpl.content.childNodes).filter(keep); }
  for (const it of items) {
    if (it.g) { for (const n of it.g) { used.add(n); out.push(n); } continue; }
    if (it.off) qAll(it.nodes, '[data-line]').forEach(x => x.setAttribute('data-line', +x.getAttribute('data-line') + it.off));
    for (const n of it.nodes) { n._k = it.key; n._g = it.nodes; fresh.push(n); out.push(n); }
  }
  // Touch the DOM as little as possible: drop what is gone, insert what is new, leave the rest where it is.
  for (const el of Array.from(art.childNodes)) if (!used.has(el)) el.remove();
  if (!art.firstChild) { const frag = document.createDocumentFragment(); for (const n of out) frag.appendChild(n); art.appendChild(frag); }
  else { let cur = art.firstChild; for (const n of out) { if (n === cur) cur = cur.nextSibling; else art.insertBefore(n, cur); } }
  postProcess(p, fresh);
  const headSig = Array.from(art.querySelectorAll('h1,h2,h3,h4'), h => h.id + '\u0001' + h.textContent).join('\u0002');
  p.headsChanged = headSig !== p.headSig;
  p.headSig = headSig;
  if (p.headsChanged) art.querySelectorAll('nav.toc-inline').forEach(nv => { const nu = inlineToc(art); nu._k = nv._k; nu._g = [nu]; nv.replaceWith(nu); });
  p.renderMs = performance.now() - t0;
  p.fresh = (p.fresh || []).concat(fresh);
  p.blocksDirty = true;
  const sig = p.text.split('\n').filter(l => /\\(?:re|provide)?newcommand|\\[gex]?def\b|\\let\b/.test(l)).join('\n');
  if (sig !== p.macroSig) { p.macroSig = sig; p.macros = {}; p.mathAll = true; }
  return fresh;
}

async function render(p, keep, force) {
  const top = p.scroller.scrollTop;
  renderSync(p, force);
  if (keep) p.scroller.scrollTop = top;
  try { await enhance(p, null); } catch (e) { console.error(e); }
  if (keep && !(p.editing && p.view === 'both')) p.scroller.scrollTop = top;
  if (p === focused) { if (p.headsChanged) buildToc(); else spy(); if (findOpen) runFind(findInput.value, true); }
  if (p.editing && p.view === 'both') syncFromEditor(p);
  markCaretBlock(p);
  updateProgress();
}

function postProcess(p, nodes) {
  qAll(nodes, 'a[href]').forEach(a => {
    const href = a.getAttribute('href');
    if (href.startsWith('#')) return;
    const u = resolveUrl(p, href);
    if (!u) { a.removeAttribute('href'); return; }
    a.dataset.url = u;
    if (/^https?:/i.test(u) && !u.startsWith(DOC) && !(MOCK && u.startsWith(location.origin))) a.classList.add('ext');
  });
  qAll(nodes, 'img[src], video[src], video[poster], audio[src], source[src]').forEach(el => {
    ['src', 'poster'].forEach(attr => {
      const v = el.getAttribute(attr);
      if (!v || /^(data|blob):/i.test(v)) return;
      const u = resolveUrl(p, v);
      if (u) el.setAttribute(attr, u); else el.removeAttribute(attr);
    });
    if (el.tagName === 'IMG') {
      el.loading = 'lazy'; el.decoding = 'async';
      el.addEventListener('error', () => el.classList.add('broken'), { once: true });
      const par = el.parentElement;
      if (par && par.tagName === 'P' && par.childNodes.length === 1) par.classList.add('figure');
    }
  });
  qAll(nodes, 'p').forEach(el => {
    if (/^\[(toc|\[_?toc_?\])\]$/i.test(el.textContent.trim())) { const nv = inlineToc(p.article); nv._k = el._k; nv._g = [nv]; if (el.dataset.line) nv.dataset.line = el.dataset.line; el.replaceWith(nv); }
  });
}

function inlineToc(art) {
  const nav = document.createElement('nav');
  nav.className = 'toc-inline';
  const hs = $$('h1,h2,h3', art);
  const min = Math.min(6, ...hs.map(h => +h.tagName[1]));
  hs.forEach(h => {
    const a = document.createElement('a');
    a.href = '#' + h.id; a.textContent = h.textContent;
    a.style.paddingLeft = ((+h.tagName[1] - min) * 1.1) + 'em';
    nav.appendChild(a);
  });
  return nav;
}

async function enhance(p) {
  const art = p.article;
  const nodes = (p.fresh || []).filter(n => art.contains(n));
  p.fresh = [];
  const maths = p.mathAll ? $$('.math[data-tex]', art) : qAll(nodes, '.math[data-tex]');
  p.mathAll = false;
  if (maths.length) {
    await loadKatex();
    if (maths.some(el => /\\(ce|pu)\s*\{/.test(el.dataset.tex))) await loadScript('vendor/katex/mhchem.min.js').catch(() => {}); // chemistry
    const macros = p.macros || (p.macros = {});
    const cacheable = !p.macroSig;
    maths.forEach(el => {
      const disp = el.classList.contains('display'), tex = el.dataset.tex, key = (disp ? 'D' : 'I') + tex;
      const hit = cacheable && mathCache.get(key);
      if (hit) { el.innerHTML = hit; return; }
      try {
        window.katex.render(tex, el, { displayMode: disp, throwOnError: false, strict: 'ignore', trust: false, macros, globalGroup: true, output: 'htmlAndMathml' });
        if (cacheable) mathCache.set(key, el.innerHTML);
      } catch (err) { el.textContent = tex; el.classList.add('math-error'); el.title = err.message; }
    });
  }
  const codes = qAll(nodes, '.code pre > code');
  if (codes.length) {
    await loadHljs();
    const hl = window.hljs;
    codes.forEach(c => {
      const lang = c.dataset.lang || '', txt = c.textContent, key = lang + '\u0000' + txt;
      let out = codeCache.get(key);
      c.classList.add('hljs');
      if (out === undefined) {
        if (lang && hl.getLanguage(lang)) { out = hl.highlight(txt, { language: lang, ignoreIllegals: true }).value; codeCache.set(key, out); }
        else if (!lang && txt.length < 12000) {
          // Guessing the language tries every grammar: do it when the page is idle, never on the way to first paint.
          idle(() => {
            const r = hl.highlightAuto(txt), res = r.relevance >= 6 ? r.value : null;
            codeCache.set(key, res);
            if (res && c.isConnected && c.textContent === txt) c.innerHTML = res;
          });
          return;
        } else { out = null; codeCache.set(key, out); }
      }
      if (out) c.innerHTML = out;
    });
  }
  const diagrams = qAll(nodes, '.mermaid-src');
  if (diagrams.length) {
    await loadMermaid();
    initMermaid();
    for (const el of diagrams) {
      const code = el.textContent, key = mermaidTheme + '\u0000' + code;
      let svg = diagramCache.get(key), err = null;
      if (svg === undefined) {
        const id = 'mmd' + (++mermaidSeq);
        try { svg = (await window.mermaid.render(id, code)).svg; diagramCache.set(key, svg); }
        catch (e) { err = e; svg = null; }
        ['d' + id, id].forEach(x => { const junk = document.getElementById(x); if (junk && !art.contains(junk)) junk.remove(); });
      }
      if (!el.isConnected) continue;
      if (svg) {
        const box = document.createElement('div');
        box.className = 'mermaid';
        box._k = el._k; box._g = [box]; box._src = code;
        if (el.dataset.line) box.dataset.line = el.dataset.line;
        box.innerHTML = svg;
        el.replaceWith(box);
      } else {
        el.className = 'diagram-error';
        el.innerHTML = '<div class="err-title"></div><pre></pre>';
        el.querySelector('.err-title').textContent = T('Diagramma non valido: {0}', String(err && err.message || err || '').split('\n')[0]);
        el.querySelector('pre').textContent = code;
      }
    }
  }
  p.blocksDirty = true;
}

/* ================= links ================= */

function docUrl(path) {
  path = path.replace(/\\/g, '/');
  let pre = '';
  if (path.startsWith('//')) { pre = '~unc/'; path = path.slice(2); }
  return DOC + pre + path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
}
function pathFromDoc(u) {
  const segs = u.slice(DOC.length).split(/[?#]/)[0].split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch (e) { return s; } });
  if (!WIN) return '/' + segs.join('/');
  if (segs[0] === '~unc') return '\\\\' + segs.slice(1).join('\\');
  return segs.join('\\');
}
function resolveUrl(p, u) {
  u = u.trim();
  let d = u;
  try { d = decodeURI(u); } catch (e) { /* keep raw */ }
  if (/^[a-z]:[\\/]/i.test(d) || /^\\\\[^\\]/.test(d)) return docUrl(d);
  if (/^file:/i.test(u)) {
    try {
      const x = new URL(u);
      let path = decodeURIComponent(x.pathname);
      path = x.host ? '//' + x.host + path : path.replace(/^\/(?=[a-z]:)/i, '');
      return docUrl(path) + x.hash;
    } catch (e) { return null; }
  }
  if (/^(javascript|vbscript|data):/i.test(u)) return null;
  try { return new URL(u, p.base || location.href).href; } catch (e) { return null; }
}
function displayUrl(a) {
  const u = a.dataset.url || a.getAttribute('href') || '';
  if (u.startsWith(DOC)) return pathFromDoc(u) + (u.includes('#') ? u.slice(u.indexOf('#')) : '');
  if (u.startsWith('#')) return (focused && focused.name || '') + u;
  return u;
}
function isSameDoc(p, noHash) {
  if (!p.path) return false;
  noHash = noHash.split('?')[0];
  if (MOCK) return noHash === p.path;
  try { return samePath(decodeURIComponent(noHash), decodeURIComponent(docUrl(p.path))); } catch (e) { return false; }
}

function scrollToHash(p, hash, instant) {
  let id = hash.replace(/^#/, '');
  try { id = decodeURIComponent(id); } catch (e) { /* raw */ }
  if (!id) { p.scroller.scrollTo({ top: 0, behavior: instant ? 'auto' : smooth() }); return; }
  const q = CSS.escape(id);
  const find = x => p.article.querySelector('[id="' + CSS.escape(x) + '"], [name="' + CSS.escape(x) + '"]');
  const el = find(id) || find(slugify(id)) || find('doc-' + id) || find('doc-' + slugify(id)); // "doc-": an id that was renamed because the app uses it
  if (!el) { toast(T('Sezione non trovata: {0}', id)); return; }
  if (p.editing && p.view === 'source') { const ln = lineOfEl(el); if (ln != null) edScrollToLine(p, ln, true); return; }
  if (!instant) pushJump(p);
  const top = el.getBoundingClientRect().top - p.scroller.getBoundingClientRect().top + p.scroller.scrollTop - 72;
  p.scroller.scrollTo({ top, behavior: instant ? 'auto' : smooth() });
  el.classList.remove('flash-target'); void el.offsetWidth; el.classList.add('flash-target');
}
function lineOfEl(el) { const x = el && el.closest('[data-line]'); return x ? +x.getAttribute('data-line') : null; }

/* Jumps inside a document are remembered, so "back" returns to where you were reading. */
function pushJump(p) {
  const top = p.scroller.scrollTop, last = p.hist[p.hist.length - 1];
  if (last && last.jump && samePath(last.path, p.path) && Math.abs(last.top - top) < 240) return;
  p.hist.push({ path: p.path, top, jump: true });
  if (p.hist.length > 60) p.hist.shift();
  updateTitle();
}

function linkMode(e) { return (e.ctrlKey || e.metaKey || e.button === 1) ? 'split' : e.shiftKey ? 'window' : 'replace'; }

async function onLink(e, a, forced, pane) {
  const p = pane || paneOf(a);
  if (!p) return;
  const href = a.getAttribute('href');
  if (!href) return;
  if (e) e.preventDefault();
  if (href.startsWith('#')) { scrollToHash(p, href); return; }
  const u = a.dataset.url;
  if (!u) return;
  const local = u.startsWith(DOC) || (MOCK && u.startsWith(location.origin));
  if (local) {
    const cut = u.indexOf('#');
    const noHash = cut < 0 ? u : u.slice(0, cut), hash = cut < 0 ? '' : u.slice(cut);
    const mode = forced || linkMode(e);
    if (mode === 'replace' && isSameDoc(p, noHash)) { if (hash) scrollToHash(p, hash); return; }
    if (mode !== 'split' && !(await ensureSaved(p))) return;
    send({ t: 'link', url: u, mode, pane: p.id });
    return;
  }
  if (/^(https?|mailto|tel):/i.test(u)) send({ t: 'link', url: u });
}

panesEl.addEventListener('click', e => {
  const copy = e.target.closest('.code-copy');
  if (copy) {
    const code = copy.closest('.code').querySelector('code');
    navigator.clipboard.writeText(code.textContent).then(() => {
      copy.textContent = T('Copiato'); copy.classList.add('ok');
      setTimeout(() => { copy.textContent = T('Copia'); copy.classList.remove('ok'); }, 1400);
    }, () => toast(T('Impossibile copiare negli appunti')));
    return;
  }
  const box = e.target.closest('.task-list-item-checkbox');
  if (box && box.closest('article')) { toggleTaskFromPreview(paneOf(box), box); return; }
  const zoomable = e.target.closest('article img, article .mermaid');
  if (zoomable && !zoomable.closest('a') && !String(getSelection())) { openLightbox(zoomable); return; }
  const act = e.target.closest('[data-act]');
  if (act && !act.closest('article')) {
    const p = paneOf(act);
    if (act.dataset.act === 'back') goBack(p);
    else if (act.dataset.act === 'closepane') closePane(p);
    else if (act.dataset.act === 'detach') detachPane(p);
    return;
  }
  const fb = e.target.closest('[data-fmt], [data-view]');
  if (fb && !fb.closest('article')) { onFmt(paneOf(fb), fb); return; }
  const a = e.target.closest('a[href]');
  if (a) onLink(e, a);
});
panesEl.addEventListener('auxclick', e => { const a = e.target.closest('a[href]'); if (a && e.button === 1) onLink(e, a); });
let statusLink = null; // the link whose address the status shows: a link removed under the pointer sends no mouseout
panesEl.addEventListener('mouseover', e => {
  const a = e.target.closest('article a[href]');
  if (!a) { if (statusLink) { statusLink = null; status(''); } return; }
  if (a.closest('.footnote-ref')) { showFnPop(a); return; }
  statusLink = a;
  status(displayUrl(a));
});
panesEl.addEventListener('mouseout', e => {
  const a = e.target.closest('article a[href]');
  if (!a) return;
  if (a.closest('.footnote-ref')) hideFnPop(260); else { statusLink = null; status(''); }
});

/* ----- footnote preview on hover ----- */
const fnPop = $('#fn-pop');
let fnT = 0;
function showFnPop(a) {
  const p = paneOf(a);
  let id = (a.getAttribute('href') || '').slice(1);
  try { id = decodeURIComponent(id); } catch (e) { /* raw */ }
  const note = p && id && p.article.querySelector('[id="' + CSS.escape(id) + '"]');
  if (!note) return;
  fnPop._pane = p;
  clearTimeout(fnT);
  const clone = note.cloneNode(true);
  clone.querySelectorAll('.footnote-backref').forEach(x => x.remove());
  fnPop.replaceChildren(...Array.from(clone.childNodes));
  fnPop.classList.add('open');
  const r = a.getBoundingClientRect(), w = fnPop.offsetWidth, h = fnPop.offsetHeight;
  const left = Math.max(10, Math.min(innerWidth - w - 10, r.left + r.width / 2 - w / 2));
  const below = r.bottom + 10 + h < innerHeight;
  fnPop.style.left = left + 'px';
  fnPop.style.top = (below ? r.bottom + 8 : Math.max(10, r.top - h - 8)) + 'px';
}
function hideFnPop(delay) {
  clearTimeout(fnT);
  if (!fnPop.classList.contains('open')) return;
  if (delay) fnT = setTimeout(() => fnPop.classList.remove('open'), delay);
  else fnPop.classList.remove('open');
}
fnPop.addEventListener('mouseenter', () => clearTimeout(fnT));
fnPop.addEventListener('mouseleave', () => hideFnPop(160));
// Links inside the preview behave like the ones in the document (and never navigate the app page away).
const fnLink = e => {
  const a = e.target.closest('a');
  if (!a) return;
  e.preventDefault();
  if (e.type === 'auxclick' && e.button !== 1) return;
  const p = fnPop._pane;
  hideFnPop();
  if (p && panes.includes(p) && a.hasAttribute('href')) onLink(e, a, null, p);
};
fnPop.addEventListener('click', fnLink);
fnPop.addEventListener('auxclick', fnLink);

/* ----- image and diagram viewer: wheel zooms at the pointer, drag pans ----- */
const lb = $('#lightbox'), lbStage = $('#lb-stage');
let lbS = null;
function openLightbox(src) {
  let node, w, h, vec = false;
  if (src.tagName === 'IMG') {
    if (!src.naturalWidth) return;
    node = new Image();
    node.src = src.currentSrc || src.src;
    node.alt = src.alt;
    w = src.naturalWidth; h = src.naturalHeight;
    vec = /\.svg([?#]|$)/i.test(node.src);
  } else {
    const svg = src.querySelector('svg');
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    node = svg.cloneNode(true);
    node.style.maxWidth = 'none';
    node.setAttribute('width', r.width); node.setAttribute('height', r.height);
    w = r.width; h = r.height; vec = true;
  }
  if (!w || !h) return;
  node.classList.add('lb-item');
  node.setAttribute('draggable', 'false');
  lbStage.replaceChildren(node);
  const fit = Math.min(innerWidth * .94 / w, innerHeight * .9 / h);
  const s0 = vec ? Math.min(fit, 5) : Math.min(fit, 1);
  lbS = { node, w, h, s: s0, s0, x: 0, y: 0 };
  applyLb();
  openOverlay('#lightbox');
}
function applyLb(animate) {
  const { node, w, h, s, x, y } = lbS;
  node.style.width = w + 'px'; node.style.height = h + 'px';
  node.style.transition = animate ? 'transform .28s cubic-bezier(.22,.9,.25,1)' : 'none';
  node.style.transform = 'translate(calc(-50% + ' + x + 'px), calc(-50% + ' + y + 'px)) scale(' + s + ')';
}
function zoomLb(factor, cx, cy, animate) {
  const ns = Math.max(lbS.s0 * .5, Math.min(Math.max(8, lbS.s0 * 8), lbS.s * factor)), k = ns / lbS.s;
  const dx = cx - innerWidth / 2 - lbS.x, dy = cy - innerHeight / 2 - lbS.y;
  lbS.x -= dx * (k - 1); lbS.y -= dy * (k - 1); lbS.s = ns;
  applyLb(animate);
}
lb.addEventListener('wheel', e => {
  e.preventDefault(); e.stopPropagation();
  if (lbS) zoomLb(Math.exp(-e.deltaY * .0016), e.clientX, e.clientY);
}, { passive: false });
lb.addEventListener('mousedown', e => {
  if (e.button !== 0 || !lbS) return;
  e.preventDefault();
  const sx = e.clientX, sy = e.clientY, ox = lbS.x, oy = lbS.y;
  let moved = false;
  const onItem = !!e.target.closest('.lb-item');
  const move = ev => {
    if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 4) moved = true;
    if (moved) { lbS.x = ox + ev.clientX - sx; lbS.y = oy + ev.clientY - sy; applyLb(); lb.classList.add('grabbing'); }
  };
  const up = ev => {
    removeEventListener('mousemove', move); removeEventListener('mouseup', up);
    lb.classList.remove('grabbing');
    if (moved) return;
    if (!onItem) { closeOverlay('#lightbox'); return; }
    // click on the picture: toggle between "fit" and a closer look
    if (lbS.s > lbS.s0 * 1.05) { lbS.s = lbS.s0; lbS.x = lbS.y = 0; applyLb(true); }
    else zoomLb(Math.max(2, 1 / lbS.s0), ev.clientX, ev.clientY, true);
  };
  addEventListener('mousemove', move); addEventListener('mouseup', up);
});
panesEl.addEventListener('dblclick', e => {
  const p = paneOf(e.target);
  if (!p || !p.editing || !e.target.closest('article')) return;
  const ln = lineOfEl(e.target);
  if (ln == null) return;
  const ta = p.ed.ta, pos = lineStart(ta.value, ln);
  if (p.view === 'preview') setView(p, 'both');
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(pos, pos);
  edScrollToLine(p, Math.max(0, ln - 2), true);
});

async function detachPane(p) {
  if (!p || !p.path) return;
  if (!(await ensureSaved(p))) return;
  send({ t: 'detach', path: p.path });
  if (panes.length > 1) { removeForce(p); }
}
async function removeForce(p) {
  const order = panes.indexOf(p);
  p.el.classList.add('leaving'); // its layer goes under the others: they grow over it, no two texts on top of each other
  await vt(() => { removePane(p); focused = null; layout(); setFocus(panes[Math.max(0, order - 1)]); });
  syncWatch(); broadcastDirty();
}

async function goBack(p) {
  p = p || focused;
  if (!p || !p.hist.length) return;
  const last = p.hist[p.hist.length - 1];
  if (last.jump && samePath(last.path, p.path)) {
    p.hist.pop();
    p.scroller.scrollTo({ top: last.top, behavior: smooth() });
    updateTitle();
    return;
  }
  if (!(await ensureSaved(p))) return;
  const h = p.hist.pop();
  p.backTop = h.top;
  send({ t: 'open', path: h.path, mode: 'replace', pane: p.id, tag: 'back' });
}
addEventListener('mouseup', e => { if (e.button === 3) { e.preventDefault(); goBack(paneOf(e.target) || focused); } });

/* ================= grid: drag a pane by its name onto another pane's edge ================= */

let dragPane = null;
function dropSide(rect, x, y, centre) {
  const fx = (x - rect.left) / rect.width, fy = (y - rect.top) / rect.height;
  const d = [['left', fx], ['right', 1 - fx], ['top', fy], ['bottom', 1 - fy]].sort((a, b) => a[1] - b[1])[0];
  return !centre || d[1] < 0.28 ? d[0] : 'center';
}
function clearDropMarks() {
  panes.forEach(x => x.el.removeAttribute('data-drop'));
  panesEl.removeAttribute('data-drop');
}
// Pointer events, not HTML drag and drop: the app's web view keeps drag and drop for files from the system.
let dragFrom = null, dragMoved = false;
function markDrop(x, y) {
  clearDropMarks();
  const pr = panesEl.getBoundingClientRect();
  const edge = Math.min(x - pr.left, pr.right - x, y - pr.top, pr.bottom - y);
  if (edge < 26 && panes.length > 2) { panesEl.dataset.drop = dropSide(pr, x, y, false); return; }
  const p = paneOf(document.elementFromPoint(x, y));
  if (!p || p === dragPane) return;
  p.el.dataset.drop = dropSide(p.el.getBoundingClientRect(), x, y, true);
}
function endPaneDrag() {
  dragFrom = null;
  dragPane = null;
  clearDropMarks();
  body.classList.remove('pane-dragging');
}
panesEl.addEventListener('pointerdown', e => {
  const n = e.button === 0 && e.target.closest && e.target.closest('.ph-name');
  if (!n || panes.length < 2) return;
  dragFrom = { p: paneOf(n), x: e.clientX, y: e.clientY, el: n, id: e.pointerId };
  dragMoved = false;
});
addEventListener('pointermove', e => {
  if (!dragFrom) return;
  if (!dragPane) {
    if (Math.hypot(e.clientX - dragFrom.x, e.clientY - dragFrom.y) < 6) return;
    dragPane = dragFrom.p;
    dragMoved = true;
    try { dragFrom.el.setPointerCapture(dragFrom.id); } catch (err) { /* the pointer is gone */ }
    body.classList.add('pane-dragging');
  }
  markDrop(e.clientX, e.clientY);
});
addEventListener('pointercancel', endPaneDrag);
addEventListener('keydown', e => { if (e.key === 'Escape' && dragPane) endPaneDrag(); }, true);
addEventListener('pointerup', e => {
  if (!dragPane) { dragFrom = null; return; }
  const a = dragPane;
  const rootSide = panesEl.dataset.drop;
  const b = paneOf(document.elementFromPoint(e.clientX, e.clientY));
  const side = b ? b.el.dataset.drop : null;
  endPaneDrag();
  setTimeout(() => { dragMoved = false; }, 0);
  if (rootSide) { vt(() => { removePane(a); insertPane(a, null, rootSide); layout(); }); return; }
  if (!b || b === a || !side) return;
  vt(() => {
    if (side === 'center') {
      const la = leafNode(tree, a), lb = leafNode(tree, b);
      la.p = b; lb.p = a;
    } else { removePane(a); insertPane(a, b, side); }
    layout();
  });
});
// the click that ends a drag is not a click on the name
addEventListener('click', e => { if (dragMoved) { dragMoved = false; e.stopPropagation(); e.preventDefault(); } }, true);

/* ================= toc, progress ================= */

const tocList = $('#toc-list');
let tocHeads = [];
function buildToc() {
  tocList.textContent = '';
  tocHeads = [];
  const p = focused;
  if (!p || !p.path) return;
  const hs = $$('h1,h2,h3,h4', p.article).filter(h => !h.closest('.footnotes'));
  if (!hs.length) { tocList.innerHTML = '<div class="toc-empty">' + esc(T('Questo documento non ha titoli.')) + '</div>'; return; }
  const min = Math.min(...hs.map(h => +h.tagName[1]));
  hs.forEach(h => {
    const a = document.createElement('a');
    const clone = h.cloneNode(true);
    clone.querySelectorAll('.katex-mathml').forEach(x => x.remove());
    a.textContent = clone.textContent.trim();
    a.title = a.textContent;
    a.className = 'l' + Math.min(3, +h.tagName[1] - min);
    a.href = '#' + h.id;
    a.addEventListener('click', e => { e.preventDefault(); scrollToHash(p, '#' + h.id); });
    tocList.appendChild(a);
    tocHeads.push({ h, a });
  });
  spy();
}
function spy() {
  if (!tocHeads.length || !focused) return;
  const limit = focused.scroller.getBoundingClientRect().top + 100;
  let cur = tocHeads[0];
  for (const x of tocHeads) { if (x.h.getBoundingClientRect().top <= limit) cur = x; else break; }
  tocHeads.forEach(x => x.a.classList.toggle('on', x === cur));
  if (body.classList.contains('toc-open')) {
    const r = cur.a.getBoundingClientRect(), lr = tocList.getBoundingClientRect();
    if (r.top < lr.top || r.bottom > lr.bottom) cur.a.scrollIntoView({ block: 'nearest' });
  }
}
function updateProgress() {
  const p = focused, meta = $('#title-meta');
  if (!p || !p.path || panes.length > 1) { meta.textContent = ''; return; }
  if (p.dirty) { meta.textContent = prefs.autosave ? T('Modificato') : T('Non salvato'); return; }
  const s = p.scroller, max = s.scrollHeight - s.clientHeight;
  meta.textContent = max > 40 && !(p.editing && p.view === 'source') ? Math.round(Math.min(1, s.scrollTop / max) * 100) + '%' : '';
}
function onPaneScroll(p) {
  p.scroller.classList.add('scrolling');
  clearTimeout(p.st);
  p.st = setTimeout(() => p.scroller.classList.remove('scrolling'), 900);
  if (p.editing && p.view === 'both') syncFromPreview(p);
  schedulePos(p);
  hideFnPop();
  if (p === focused && !p.raf) p.raf = requestAnimationFrame(() => { p.raf = 0; spy(); updateProgress(); });
}
function toggleToc() {
  prefs.toc = !body.classList.contains('toc-open');
  vt(() => { body.classList.toggle('toc-open', prefs.toc); $('#btn-toc').classList.toggle('on', prefs.toc); });
  store.set('prefs', prefs);
  invalidateBlocks();
  if (prefs.toc) { spy(); followFiles(true); }
}

/* ----- sidebar: files of the document's folder ----- */
const fileList = $('#file-list');
let filesDir = null;
const dirOf = path => String(path).replace(/[\\/][^\\/]*$/, '');
function setSide(v) {
  prefs.side = v; store.set('prefs', prefs);
  $('#toc').dataset.side = v;
  $$('.side-tabs button').forEach(b => b.classList.toggle('on', b.dataset.side === v));
  if (v === 'files') followFiles(true);
}
function followFiles(force) {
  if (prefs.side !== 'files' || !body.classList.contains('toc-open')) return;
  const p = focused;
  if (MOCK) { fileList.innerHTML = '<div class="toc-empty">L’elenco dei file è disponibile nell’app.</div>'; return; }
  if (!p || !p.path) { fileList.textContent = ''; filesDir = null; return; }
  const dir = dirOf(p.path);
  if (force || !samePath(dir, filesDir)) send({ t: 'listDir', dir });
  else markCurrentFile();
}
function markCurrentFile() {
  $$('button[data-path]', fileList).forEach(b => b.classList.toggle('on', !!focused && samePath(b.dataset.path, focused.path)));
}
function onDir(m) {
  fileList.textContent = '';
  if (m.error) { fileList.innerHTML = '<div class="toc-empty"></div>'; fileList.firstChild.textContent = T('Cartella non leggibile: {0}', m.error); return; }
  filesDir = m.dir;
  const row = (cls, label, title, icon) => {
    const b = document.createElement('button');
    b.className = cls; b.title = title;
    b.innerHTML = icon + '<span></span>';
    b.lastChild.textContent = label;
    fileList.appendChild(b);
    return b;
  };
  const folderIc = '<svg viewBox="0 0 16 16"><path d="M2 5.2c0-.9.7-1.7 1.7-1.7h2.6l1.4 1.6h4.6c1 0 1.7.8 1.7 1.7v4.5c0 .9-.7 1.7-1.7 1.7H3.7c-1 0-1.7-.8-1.7-1.7z"/></svg>';
  const fileIc = '<svg viewBox="0 0 16 16"><path d="M4.2 2.5h4.6l3 3v7.3c0 .4-.3.7-.7.7H4.2c-.4 0-.7-.3-.7-.7V3.2c0-.4.3-.7.7-.7z"/><path d="M8.7 2.6v3h3"/></svg>';
  const head = row('f-head', m.name || m.dir, m.dir, m.parent ? '<svg viewBox="0 0 16 16"><path d="M9.75 3.75L5.5 8l4.25 4.25"/></svg>' : folderIc);
  if (m.parent) { head.classList.add('up'); head.addEventListener('click', () => send({ t: 'listDir', dir: m.parent })); }
  (m.folders || []).forEach(f => row('f-dir', f.name, f.path, folderIc).addEventListener('click', () => send({ t: 'listDir', dir: f.path })));
  (m.files || []).forEach(f => {
    const b = row('f-file', f.name.replace(/\.[^.]+$/, ''), f.path, fileIc);
    b.dataset.path = f.path;
    b.addEventListener('click', async e => {
      const mode = linkMode(e), p = focused;
      if (p && samePath(p.path, f.path)) return;
      if (mode === 'replace' && p && p.path) {
        if (!(await ensureSaved(p))) return;
        send({ t: 'open', path: f.path, mode: 'replace', pane: p.id, tag: 'nav' });
      } else send({ t: 'open', path: f.path, mode: mode === 'replace' ? 'replace' : mode });
    });
  });
  if (!(m.files || []).length && !(m.folders || []).length) {
    const d = document.createElement('div'); d.className = 'toc-empty'; d.textContent = T('Nessun file Markdown in questa cartella.');
    fileList.appendChild(d);
  }
  markCurrentFile();
}
$('.side-tabs').addEventListener('click', e => { const b = e.target.closest('[data-side]'); if (b) setSide(b.dataset.side); });

/* ================= editor ================= */

const FMT_HTML =
  '<button data-fmt="heading" title="Titolo: Ctrl+1…6, Ctrl+0 testo normale"><span class="g-h">H</span></button>' +
  '<button data-fmt="bold" title="Grassetto (Ctrl+B)"><b class="g-b">B</b></button>' +
  '<button data-fmt="italic" title="Corsivo (Ctrl+I)"><i class="g-i">I</i></button>' +
  '<button data-fmt="strike" title="Barrato (Ctrl+Maiusc+X)"><s class="g-s">S</s></button>' +
  '<button data-fmt="code" title="Codice in linea (Ctrl+Maiusc+C)"><svg viewBox="0 0 16 16"><path d="M5.5 4.5L2.5 8l3 3.5M10.5 4.5l3 3.5-3 3.5"/></svg></button>' +
  '<button data-fmt="link" title="Link (Ctrl+K)"><svg viewBox="0 0 16 16"><path d="M7 9a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8"/><path d="M9 7a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8"/></svg></button>' +
  '<span class="sep"></span>' +
  '<button data-fmt="ul" title="Elenco puntato (Ctrl+Maiusc+8)"><svg viewBox="0 0 16 16"><path d="M6.5 4.5h7M6.5 8h7M6.5 11.5h7"/><path class="dot" d="M3 4.5h.01M3 8h.01M3 11.5h.01"/></svg></button>' +
  '<button data-fmt="ol" title="Elenco numerato (Ctrl+Maiusc+7)"><svg viewBox="0 0 16 16"><path d="M6.5 4.5h7M6.5 8h7M6.5 11.5h7"/><path d="M2.6 3.5l.9-.6v3.1M2.3 9c.3-.6 1.7-.7 1.7.2 0 .7-1.7 1.2-1.7 2h1.8" stroke-width="1.1"/></svg></button>' +
  '<button data-fmt="task" title="Elenco di attività (Ctrl+Maiusc+9)"><svg viewBox="0 0 16 16"><rect x="2.5" y="2.75" width="4.25" height="4.25" rx="1.2"/><path d="M3.5 4.9l.8.8 1.5-1.7"/><rect x="2.5" y="9" width="4.25" height="4.25" rx="1.2"/><path d="M9 4.9h4.5M9 11.1h4.5"/></svg></button>' +
  '<button data-fmt="quote" title="Citazione (Ctrl+Maiusc+.)"><svg viewBox="0 0 16 16"><path d="M3 4v8"/><path d="M6 5.5h7M6 8h7M6 10.5h5"/></svg></button>' +
  '<button data-pop="insert" title="Inserisci"><svg viewBox="0 0 16 16"><path d="M8 3.5v9M3.5 8h9"/></svg></button>' +
  '<span class="sep"></span>' +
  '<span class="vseg"><button data-view="source" title="Solo testo"><svg viewBox="0 0 16 16"><rect x="2.25" y="3" width="11.5" height="10" rx="2.25"/><path d="M5 6.5h6M5 9.5h4"/></svg></button>' +
  '<button data-view="both" title="Testo e anteprima"><svg viewBox="0 0 16 16"><rect x="2.25" y="3" width="11.5" height="10" rx="2.25"/><path d="M8 3v10"/></svg></button>' +
  '<button data-view="preview" title="Solo anteprima"><svg viewBox="0 0 16 16"><path d="M1.8 8s2.3-4.2 6.2-4.2S14.2 8 14.2 8s-2.3 4.2-6.2 4.2S1.8 8 1.8 8z"/><circle cx="8" cy="8" r="1.8"/></svg></button></span>' +
  '<button class="fmt-status" data-pop="save" title="Salvataggio"><i></i><span></span></button>' +
  '<button class="done" data-fmt="done" title="Esci dalla modifica (Ctrl+E)">Fine</button>';

function ensureEditor(p) {
  if (p.ed) return p.ed;
  const box = document.createElement('div');
  box.className = 'editor';
  box.innerHTML = '<pre class="ed-hl" aria-hidden="true"></pre><textarea class="ed-ta" spellcheck="true" autocomplete="off" autocapitalize="off" aria-label="Testo Markdown"></textarea>';
  const split = document.createElement('div');
  split.className = 'ed-split';
  p.paneBody.insertBefore(box, p.scroller);
  p.paneBody.insertBefore(split, p.scroller);
  const fmt = document.createElement('div');
  fmt.className = 'fmt glass';
  fmt.innerHTML = FMT_HTML;
  p.el.appendChild(fmt);
  localize(fmt, '.fmt-status span');
  localize(box, '.ed-hl');
  fmt.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  const ta = box.querySelector('textarea'), hl = box.querySelector('pre');
  p.ed = { box, ta, hl, fmt, status: fmt.querySelector('.fmt-status span') };
  ta.addEventListener('input', () => onEdInput(p));
  ta.addEventListener('scroll', () => {
    hl.style.transform = 'translateY(' + -ta.scrollTop + 'px)';
    if (p.view === 'both') syncFromEditor(p);
    else schedulePos(p);
  }, { passive: true });
  ['keyup', 'click', 'focus'].forEach(ev => ta.addEventListener(ev, () => scheduleCaretMark(p)));
  ta.addEventListener('keydown', e => onEdKey(p, e));
  ta.addEventListener('paste', e => onEdPaste(p, e));
  ta.addEventListener('focus', () => setFocus(p));
  return p.ed;
}

function setEditorText(p, text, keepCaret) {
  const ta = p.ed.ta;
  if (ta.value === text) return;
  const s = ta.selectionStart, e = ta.selectionEnd, top = ta.scrollTop;
  ta.value = text;
  if (keepCaret) { ta.setSelectionRange(Math.min(s, text.length), Math.min(e, text.length)); ta.scrollTop = top; }
  else { ta.setSelectionRange(0, 0); ta.scrollTop = 0; }
  hlNow(p);
}

function hlNow(p) { hlUpdate(p, true); }
function scheduleHl(p) { if (p.hlRaf) return; p.hlRaf = requestAnimationFrame(() => { p.hlRaf = 0; hlUpdate(p); if (findOpen && p === focused && findTarget() === 'ed') runFind(findInput.value, true); }); }
function schedulePreview(p) {
  clearTimeout(p.pvT);
  const cost = Math.min(1200, (p.renderMs || 0) * 2.5);
  p.pvT = setTimeout(() => { p.pvT = 0; render(p, true); }, Math.max(p.view === 'source' ? 400 : 90, cost));
}

function onEdInput(p) {
  p.text = p.ed.ta.value;
  markDirty(p);
  scheduleHl(p);
  schedulePreview(p);
  if (prefs.autosave) { clearTimeout(p.saveT); p.saveT = setTimeout(() => saveNow(p), 900); }
}

function setEditing(p, on) {
  p.editing = on;
  applyPaneClasses(p);
}
function applyPaneClasses(p) {
  markCaretBlock(p);
  p.el.classList.toggle('editing', p.editing);
  ['source', 'both', 'preview'].forEach(v => p.el.classList.toggle('v-' + v, p.editing && p.view === v));
  if (p.ed) $$('[data-view]', p.ed.fmt).forEach(b => b.classList.toggle('on', b.dataset.view === p.view));
}
function updateEditUi() {
  const p = focused;
  const btn = $('#btn-edit');
  btn.disabled = !(p && p.path);
  $('.tools [data-cmd="find"]').disabled = $('#btn-toc').disabled = !(p && p.path); // nothing to search or to list yet
  btn.classList.toggle('on', !!(p && p.editing));
  body.classList.toggle('editing', panes.some(x => x.editing));
}

function toggleEdit(p) {
  p = p || focused;
  if (!p || !p.path) return;
  if (p.editing) exitEdit(p); else enterEdit(p);
}
async function enterEdit(p) {
  const ed = ensureEditor(p);
  if (ed.ta.value !== p.text) { ed.ta.value = p.text; }
  hlNow(p);
  const L = pvTopLine(p);
  let v = prefs.editView;
  if (v === 'both' && p.el.clientWidth < 760) v = 'source';
  p.view = v;
  setEditing(p, true); updateEditUi();
  playOnce(ed.box, 'anim-in'); playOnce(p.article, 'anim-fade'); playOnce(ed.fmt, 'anim-up');
  fitFmt(p);
  invalidateBlocks();
  edScrollToLine(p, L);
  const pos = lineStart(ed.ta.value, Math.floor(L));
  ed.ta.setSelectionRange(pos, pos);
  ed.ta.focus({ preventScroll: true });
  if (v === 'both') syncFromEditor(p);
  updateEditStatus(p);
}
async function exitEdit(p) {
  if (p.dirty && !prefs.autosave) { if (!(await ensureSaved(p))) return; }
  else if (p.dirty) saveNow(p);
  const L = p.view === 'preview' ? null : edTopLine(p);
  if (p.pvT) { clearTimeout(p.pvT); p.pvT = 0; await render(p, true); }
  setEditing(p, false); updateEditUi();
  playOnce(p.article, 'anim-fade');
  invalidateBlocks();
  if (L != null) pvScrollToLine(p, L);
  p.scroller.focus({ preventScroll: true });
}
async function setView(p, v) {
  if (!p.editing || p.view === v) return;
  const L = p.view === 'preview' ? pvTopLine(p) : edTopLine(p);
  prefs.editView = v; store.set('prefs', prefs);
  p.view = v; applyPaneClasses(p);
  if (v !== 'preview') playOnce(p.ed.box, 'anim-fade');
  if (v !== 'source') playOnce(p.article, 'anim-fade');
  invalidateBlocks();
  if (v !== 'preview') { edScrollToLine(p, L); p.ed.ta.focus({ preventScroll: true }); }
  if (v !== 'source') { if (p.pvT) { clearTimeout(p.pvT); p.pvT = 0; await render(p, true); } pvScrollToLine(p, L); }
  updateProgress();
}

/* ----- markdown source highlighting (overlay under a transparent textarea) ----- */

function hlSpan(s) {
  return esc(s)
    .replace(/(\$\$?)(?=\S)([^$\n]*?\S)\1(?!\d)/g, '<span class="t-math">$&</span>')
    .replace(/!?\[[^\]\n]*\]\([^)\n]*\)/g, m => { const i = m.indexOf('](') + 1; return '<span class="t-link">' + m.slice(0, i) + '</span><span class="t-url">' + m.slice(i) + '</span>'; })
    .replace(/(\*\*|__)(?=\S)([^\n]*?\S)\1/g, '<span class="t-b">$&</span>')
    .replace(/(^|[^*\w])(\*|_)(?=[^\s*_])([^*_\n]*?[^\s*_])\2(?![*\w])/g, '$1<span class="t-i">$2$3$2</span>')
    .replace(/~~(?=\S)([^\n]*?\S)~~/g, '<span class="t-s">$&</span>')
    .replace(/==(?=\S)([^\n]*?\S)==/g, '<span class="t-mark">$&</span>')
    .replace(/&lt;\/?[a-zA-Z][^&\n]*?&gt;/g, '<span class="t-tag">$&</span>')
    .replace(/\[\^[^\]\n]+\]/g, '<span class="t-fn">$&</span>');
}
function hlInline(s) {
  const re = /(`+)(?:[^`]|[^`][\s\S]*?[^`])\1(?!`)/g;
  let out = '', last = 0, m;
  while ((m = re.exec(s))) { out += hlSpan(s.slice(last, m.index)) + '<span class="t-c">' + esc(m[0]) + '</span>'; last = re.lastIndex; }
  return out + hlSpan(s.slice(last));
}
/* One source line -> [html, state after the line]. State: '' normal, 'F' + fence marker inside a code block, 'M' inside display math. */
function hlLine(l, st) {
  if (st.charCodeAt(0) === 70) { // 'F'
    const fence = st.slice(1), f = /^\s*(`{3,}|~{3,})\s*$/.exec(l);
    if (f && f[1][0] === fence[0] && f[1].length >= fence.length) return ['<span class="t-fence">' + esc(l) + '</span>', ''];
    return [l === '' ? '' : '<span class="t-code">' + esc(l) + '</span>', st];
  }
  if (st === 'M') return [l === '' ? '' : '<span class="t-math">' + esc(l) + '</span>', /\$\$\s*$|\\\]\s*$|\\end\{/.test(l) ? '' : 'M'];
  if (l === '') return ['', ''];
  const f = /^\s*(`{3,}|~{3,})/.exec(l);
  if (f) return ['<span class="t-fence">' + esc(l) + '</span>', 'F' + f[1]];
  if (/^\s*(\$\$|\\\[|\\begin\{)/.test(l)) {
    const t = l.trim();
    const closed = (t.startsWith('$$') && t.length >= 4 && t.endsWith('$$')) || (t.startsWith('\\[') && t.endsWith('\\]')) || /\\end\{/.test(t);
    return ['<span class="t-math">' + esc(l) + '</span>', closed ? '' : 'M'];
  }
  let h;
  if (/^#{1,6}(\s|$)/.test(l)) {
    const m = /^(#{1,6})(.*)$/.exec(l);
    h = '<span class="t-h"><span class="t-hm">' + m[1] + '</span>' + hlInline(m[2]) + '</span>';
  } else if (/^ {0,3}([-*_])( *\1){2,} *$/.test(l)) h = '<span class="t-hr">' + esc(l) + '</span>';
  else if (/^\s*>/.test(l)) {
    const m = /^(\s*(?:>\s?)+)(.*)$/.exec(l);
    h = '<span class="t-mk">' + esc(m[1]) + '</span><span class="t-quote">' + hlInline(m[2]) + '</span>';
  } else if (/^\s*\|/.test(l)) h = hlInline(l).replace(/\|/g, '<span class="t-mk">|</span>');
  else if (/^\s*\[[^\]]+\]:\s/.test(l)) h = '<span class="t-url">' + esc(l) + '</span>';
  else {
    const m = /^(\s*)([-*+]|\d+[.)])(\s+)(\[[ xX]\]\s)?/.exec(l);
    h = m ? esc(m[1]) + '<span class="t-list">' + esc(m[2]) + '</span>' + m[3] + (m[4] ? '<span class="t-task">' + esc(m[4]) + '</span>' : '') + hlInline(l.slice(m[0].length))
      : hlInline(l);
  }
  return [h, ''];
}
/* Recolours only the lines that changed (plus any following lines whose block state changed). */
function hlUpdate(p, full) {
  const ed = p.ed, box = ed.hl, lines = ed.ta.value.split('\n');
  const old = ed.lines, states = ed.states;
  if (full || !old || box.children.length !== old.length) {
    let st = '', html = '';
    const ns = new Array(lines.length);
    for (let i = 0; i < lines.length; i++) { const r = hlLine(lines[i], st); st = r[1]; ns[i] = st; html += '<div>' + (r[0] || '<br>') + '</div>'; }
    box.innerHTML = html;
    ed.lines = lines; ed.states = ns;
  } else {
    const n = lines.length, m = old.length;
    let a = 0;
    while (a < n && a < m && lines[a] === old[a]) a++;
    let b = 0;
    while (b < n - a && b < m - a && lines[n - 1 - b] === old[m - 1 - b]) b++;
    if (a === n && n === m) return; // nothing changed
    const kids = box.children;
    const ref = kids[m - b] || null;
    for (let k = m - b - 1; k >= a; k--) kids[k].remove();
    let st = a > 0 ? states[a - 1] : '';
    const ns = states.slice(0, a), frag = document.createDocumentFragment();
    for (let i = a; i < n - b; i++) {
      const r = hlLine(lines[i], st); st = r[1]; ns.push(st);
      const d = document.createElement('div'); d.innerHTML = r[0] || '<br>'; frag.appendChild(d);
    }
    box.insertBefore(frag, ref);
    // Untouched lines below keep their colouring unless the block state flowing into them changed (e.g. a code fence was opened).
    let j = n - b, oj = m - b, before = oj > 0 ? states[oj - 1] : '';
    while (j < n && st !== before) {
      const r = hlLine(lines[j], st);
      before = states[oj]; st = r[1]; ns.push(st);
      kids[j].innerHTML = r[0] || '<br>';
      j++; oj++;
    }
    for (; oj < m; oj++) ns.push(states[oj]);
    ed.lines = lines; ed.states = ns;
  }
  box.style.transform = 'translateY(' + -ed.ta.scrollTop + 'px)';
}

/* ----- editor and preview stay in step ----- */

function invalidateBlocks() { panes.forEach(p => { p.blocksDirty = true; p.edPadStale = true; }); }
function pvBlocks(p) {
  if (!p.blocksDirty && p.blocks) return p.blocks;
  const sc = p.scroller, base = sc.getBoundingClientRect().top - sc.scrollTop;
  const arr = [];
  let last = -1;
  for (const el of p.article.querySelectorAll('[data-line]')) {
    const ln = +el.getAttribute('data-line');
    if (ln <= last) continue;
    const r = el.getBoundingClientRect();
    if (!r.height) continue;
    const top = r.top - base;
    if (arr.length && top < arr[arr.length - 1].top) continue;
    arr.push({ ln, top });
    last = ln;
  }
  p.padTop = parseFloat(getComputedStyle(p.article).getPropertyValue('--pad-top')) || PAD_TOP;
  p.blocks = arr; p.blocksDirty = false;
  return arr;
}
function epad(p) {
  if (p.edPad == null || p.edPadStale) { p.edPad = parseFloat(getComputedStyle(p.ed.ta).paddingTop) || 0; p.edPadStale = false; }
  return p.edPad;
}
function edLineTop(p, i) { const k = p.ed.hl.children; const el = k[Math.max(0, Math.min(k.length - 1, i))]; return el ? [el.offsetTop, el.offsetHeight] : [0, 0]; }
function edTopLine(p) {
  const k = p.ed.hl.children, y = p.ed.ta.scrollTop + epad(p);
  let lo = 0, hi = k.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (k[mid].offsetTop <= y) lo = mid; else hi = mid - 1; }
  const el = k[lo];
  return el ? lo + Math.min(1, Math.max(0, (y - el.offsetTop) / (el.offsetHeight || 1))) : 0;
}
function edScrollToLine(p, L, smoothly) {
  const i = Math.floor(L), [top, h] = edLineTop(p, i);
  const y = top + (L - i) * h - epad(p);
  if (smoothly) p.ed.ta.scrollTo({ top: y, behavior: smooth() }); else p.ed.ta.scrollTop = y;
}
function pvTopLine(p) {
  const b = pvBlocks(p);
  if (!b.length) return 0;
  const y = p.scroller.scrollTop + pad(p);
  let i = 0;
  while (i + 1 < b.length && b[i + 1].top <= y) i++;
  if (y < b[0].top) return b[0].ln * Math.max(0, y / Math.max(1, b[0].top));
  const n = b[i + 1];
  if (!n) return b[i].ln;
  return b[i].ln + (y - b[i].top) / Math.max(1, n.top - b[i].top) * (n.ln - b[i].ln);
}
function pvYForLine(p, L) {
  const b = pvBlocks(p);
  if (!b.length) return 0;
  if (L <= b[0].ln) return b[0].top * (b[0].ln ? L / b[0].ln : 0);
  let i = 0;
  while (i + 1 < b.length && b[i + 1].ln <= L) i++;
  const n = b[i + 1];
  const endTop = p.scroller.scrollHeight;
  const nl2 = n ? n.ln : (p.text.split('\n').length);
  const nt = n ? n.top : endTop;
  return b[i].top + (L - b[i].ln) / Math.max(1, nl2 - b[i].ln) * (nt - b[i].top);
}
function pvScrollToLine(p, L) { const y = pvYForLine(p, L); p.scroller.scrollTop = y - pad(p); }
const pad = p => (p.padTop != null ? p.padTop : PAD_TOP);

function syncFromEditor(p) {
  if (p.zg) return; // zooming pins both sides itself
  const now = performance.now();
  if (p.syncBy === 'pv' && now - p.syncT < 140) return;
  p.syncBy = 'ed'; p.syncT = now;
  const ta = p.ed.ta;
  if (ta.scrollTop + ta.clientHeight >= ta.scrollHeight - 4) p.scroller.scrollTop = p.scroller.scrollHeight;
  else pvScrollToLine(p, edTopLine(p));
}
function syncFromPreview(p) {
  if (p.zg) return;
  const now = performance.now();
  if (p.syncBy === 'ed' && now - p.syncT < 140) return;
  p.syncBy = 'pv'; p.syncT = now;
  const sc = p.scroller;
  if (sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 4) p.ed.ta.scrollTop = p.ed.ta.scrollHeight;
  else edScrollToLine(p, pvTopLine(p));
}

/* ----- text operations (all go through the textarea so Ctrl+Z works) ----- */

function lineStart(v, n) { let i = 0; for (let k = 0; k < n; k++) { const j = v.indexOf('\n', i); if (j < 0) return v.length; i = j + 1; } return i; }
function lineRange(v, s, e) {
  const ls = v.lastIndexOf('\n', s - 1) + 1;
  let le = v.indexOf('\n', e > s && v[e - 1] === '\n' ? e - 1 : e);
  if (le < 0) le = v.length;
  return [ls, le];
}
function edReplace(ta, s, e, text) {
  if (ta.offsetParent !== null) {
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(s, e);
    const ok = text === '' ? (s === e || document.execCommand('delete')) : document.execCommand('insertText', false, text);
    if (ok) return;
  }
  ta.setRangeText(text, s, e, 'end');
  ta.dispatchEvent(new Event('input'));
}
function wordAt(v, i) {
  const w = /[\p{L}\p{N}_]/u;
  let s = i, e = i;
  while (s > 0 && w.test(v[s - 1])) s--;
  while (e < v.length && w.test(v[e])) e++;
  return s < e ? [s, e] : null;
}
function wrapSel(ta, a, b, ph) {
  const v = ta.value;
  let s = ta.selectionStart, e = ta.selectionEnd;
  if (s === e) { const w = wordAt(v, s); if (w) { s = w[0]; e = w[1]; } }
  const sel = v.slice(s, e);
  if (sel.length >= a.length + b.length && sel.startsWith(a) && sel.endsWith(b)) {
    edReplace(ta, s, e, sel.slice(a.length, sel.length - b.length));
    ta.setSelectionRange(s, e - a.length - b.length);
    return;
  }
  if (v.slice(s - a.length, s) === a && v.slice(e, e + b.length) === b) {
    edReplace(ta, s - a.length, e + b.length, sel);
    ta.setSelectionRange(s - a.length, e - a.length);
    return;
  }
  const inner = sel || ph;
  edReplace(ta, s, e, a + inner + b);
  ta.setSelectionRange(s + a.length, s + a.length + inner.length);
}
function makeLink(ta) {
  const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd, sel = v.slice(s, e);
  if (/^(https?:\/\/|mailto:)\S+$/.test(sel)) { edReplace(ta, s, e, '[](' + sel + ')'); ta.setSelectionRange(s + 1, s + 1); return; }
  const text = sel || T('testo del link');
  edReplace(ta, s, e, '[' + text + '](https://)');
  const u = s + text.length + 3;
  ta.setSelectionRange(u, u + 8);
}
function setHeading(ta, level) {
  const v = ta.value, [ls, le] = lineRange(v, ta.selectionStart, ta.selectionStart);
  const line = v.slice(ls, le), m = /^(#{1,6})\s+/.exec(line), cur = m ? m[1].length : 0;
  let next = level;
  if (next == null) next = cur >= 3 ? 0 : cur + 1;
  else if (next === cur) next = 0;
  const rest = m ? line.slice(m[0].length) : line;
  const nlText = (next ? '#'.repeat(next) + ' ' : '') + rest;
  const caret = ta.selectionStart - ls - (line.length - rest.length);
  edReplace(ta, ls, le, nlText);
  const c = ls + nlText.length - rest.length + Math.max(0, caret);
  ta.setSelectionRange(c, c);
}
function toggleLines(ta, kind) {
  const v = ta.value, [ls, le] = lineRange(v, ta.selectionStart, ta.selectionEnd);
  const lines = v.slice(ls, le).split('\n');
  const RX = { ul: /^(\s*)[-*+]\s+(?!\[[ xX]\])/, ol: /^(\s*)\d+[.)]\s+/, task: /^(\s*)[-*+]\s+\[[ xX]\]\s+/, quote: /^(\s*)>\s?/ };
  const used = lines.filter(l => l.trim());
  const all = used.length > 0 && used.every(l => RX[kind].test(l));
  let n = 0;
  const out = lines.map(l => {
    if (!l.trim() && lines.length > 1) return l;
    if (all) return l.replace(RX[kind], '$1');
    if (kind === 'quote') return '> ' + l;
    const base = l.replace(/^(\s*)(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, '$1');
    const ind = /^\s*/.exec(base)[0];
    n++;
    return ind + (kind === 'ul' ? '- ' : kind === 'ol' ? n + '. ' : '- [ ] ') + base.slice(ind.length);
  });
  const text = out.join('\n');
  edReplace(ta, ls, le, text);
  if (lines.length === 1) ta.setSelectionRange(ls + text.length, ls + text.length);
  else ta.setSelectionRange(ls, ls + text.length);
}
function insertBlock(ta, text, selA, selB) {
  const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
  const pre = s === 0 || v.slice(Math.max(0, s - 2), s) === '\n\n' ? '' : (v[s - 1] === '\n' ? '\n' : '\n\n');
  const post = e >= v.length ? '\n' : (v.slice(e, e + 2) === '\n\n' ? '' : (v[e] === '\n' ? '\n' : '\n\n'));
  edReplace(ta, s, e, pre + text + post);
  const base = s + pre.length;
  ta.setSelectionRange(base + (selA == null ? text.length : selA), base + (selB == null ? (selA == null ? text.length : selA) : selB));
}
function indentLines(ta, out) {
  const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
  const [ls, le] = lineRange(v, s, e);
  const lines = v.slice(ls, le).split('\n');
  const listy = /^\s*([-*+]|\d+[.)])\s/;
  if (!out && s === e && !listy.test(lines[0])) { edReplace(ta, s, e, '    '); return; }
  let d0 = 0, dAll = 0;
  const res = lines.map((l, i) => {
    const unit = /^\s*\d+[.)]\s/.test(l) ? 3 : 2;
    let r;
    if (out) { const lead = /^ */.exec(l)[0].length; const cut = Math.min(lead, unit); r = l.slice(cut); if (i === 0) d0 = -cut; dAll -= cut; }
    else { r = l.length ? ' '.repeat(unit) + l : l; if (i === 0) d0 = l.length ? unit : 0; dAll += l.length ? unit : 0; }
    return r;
  });
  edReplace(ta, ls, le, res.join('\n'));
  ta.setSelectionRange(Math.max(ls, s + d0), Math.max(ls, e + dAll));
}
function moveLines(ta, dir) {
  const v = ta.value, [ls, le] = lineRange(v, ta.selectionStart, ta.selectionEnd);
  const s0 = ta.selectionStart - ls, e0 = ta.selectionEnd - ls, block = v.slice(ls, le);
  if (dir < 0) {
    if (ls === 0) return;
    const pls = v.lastIndexOf('\n', ls - 2) + 1, prev = v.slice(pls, ls - 1);
    edReplace(ta, pls, le, block + '\n' + prev);
    ta.setSelectionRange(pls + s0, pls + e0);
  } else {
    if (le >= v.length) return;
    let nle = v.indexOf('\n', le + 1);
    if (nle < 0) nle = v.length;
    const next = v.slice(le + 1, nle);
    edReplace(ta, ls, nle, next + '\n' + block);
    const ns = ls + next.length + 1;
    ta.setSelectionRange(ns + s0, ns + e0);
  }
}
function onEnter(ta) {
  const v = ta.value, s = ta.selectionStart;
  if (s !== ta.selectionEnd) return false;
  const ls = v.lastIndexOf('\n', s - 1) + 1, line = v.slice(ls, s);
  let le = v.indexOf('\n', s); if (le < 0) le = v.length;
  const rest = v.slice(s, le);
  if (tableEnter(ta)) return true;
  // Opening a code fence: add the closing one and leave the caret inside.
  const fm = /^(\s*)(`{3,}|~{3,})[^`]*$/.exec(line);
  if (fm && !rest.trim() && fenceCount(v.slice(0, ls)) % 2 === 0 && fenceCount(v) % 2 === 1) {
    edReplace(ta, s, s, '\n' + fm[1] + '\n' + fm[1] + fm[2]);
    ta.setSelectionRange(s + 1 + fm[1].length, s + 1 + fm[1].length);
    return true;
  }
  let m = /^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?(.*)$/.exec(line);
  if (m) {
    if (!m[7].trim() && !rest.trim()) {
      const ind = m[1];
      edReplace(ta, ls, le, ind.length >= 2 ? ind.slice(2) + line.slice(ind.length) : '');
      return true;
    }
    const marker = m[3] ? (parseInt(m[3], 10) + 1) + m[4] : m[2];
    edReplace(ta, s, s, '\n' + m[1] + marker + m[5] + (m[6] ? '[ ] ' : ''));
    return true;
  }
  m = /^(\s*(?:>\s?)+)(.*)$/.exec(line);
  if (m) {
    if (!m[2].trim() && !rest.trim()) { edReplace(ta, ls, le, ''); return true; }
    edReplace(ta, s, s, '\n' + m[1]);
    return true;
  }
  const ind = /^[ \t]+/.exec(line);
  if (ind && line.trim()) { edReplace(ta, s, s, '\n' + ind[0]); return true; }
  return false;
}
const PAIRS = { '*': '*', '_': '_', '`': '`', '~': '~', '"': '"', '(': ')', '[': ']', '{': '}', '$': '$', '«': '»' };
const fenceCount = text => (text.match(/^[ \t]*(`{3,}|~{3,})/gm) || []).length;

/* ----- tables: Tab moves between cells and keeps the columns aligned, Enter adds a row ----- */
const TBL_ROW = /^\s*\|.*\|\s*$/;
function splitRow(l) {
  let s = l.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '\\|'; i++; }
    else if (s[i] === '|') { cells.push(cur.trim()); cur = ''; }
    else cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}
const isSepRow = l => { const c = splitRow(l); return c.length > 0 && c.every(x => /^:?-+:?$/.test(x)); };
function tableAt(ta) {
  const v = ta.value, pos = ta.selectionStart;
  if (pos !== ta.selectionEnd && v.slice(pos, ta.selectionEnd).includes('\n')) return null;
  const ls = v.lastIndexOf('\n', pos - 1) + 1;
  let le = v.indexOf('\n', pos); if (le < 0) le = v.length;
  if (!TBL_ROW.test(v.slice(ls, le)) || fenceCount(v.slice(0, ls)) % 2) return null;
  // grow the block up and down while lines look like table rows
  let start = ls, end = le, row = 0;
  const rows = [v.slice(ls, le)];
  while (start > 0) {
    const ps = v.lastIndexOf('\n', start - 2) + 1, l = v.slice(ps, start - 1);
    if (!TBL_ROW.test(l)) break;
    rows.unshift(l); start = ps; row++;
  }
  while (end < v.length) {
    let ne = v.indexOf('\n', end + 1); if (ne < 0) ne = v.length;
    const l = v.slice(end + 1, ne);
    if (!TBL_ROW.test(l)) break;
    rows.push(l); end = ne;
  }
  if (rows.length < 2 || !isSepRow(rows[1])) return null;
  const before = v.slice(ls, pos);
  let col = -1;
  for (let i = 0; i < before.length; i++) if (before[i] === '|' && before[i - 1] !== '\\') col++;
  return { start, end, row, col: Math.max(0, col), rows: rows.map(splitRow), indent: /^\s*/.exec(rows[0])[0] };
}
function buildTable(t) {
  const n = Math.max(...t.rows.map(r => r.length));
  const align = [], width = [];
  for (let c = 0; c < n; c++) {
    const sep = t.rows[1][c] || '---';
    align[c] = sep.startsWith(':') && sep.endsWith(':') && sep.length > 1 ? 'c' : sep.endsWith(':') ? 'r' : sep.startsWith(':') ? 'l' : '';
    width[c] = Math.max(3, ...t.rows.map((r, i) => (i === 1 ? 0 : (r[c] || '').length)));
  }
  const lines = [], cells = [];
  let off = 0;
  t.rows.forEach((r, i) => {
    let line = t.indent + '|';
    const rc = [];
    for (let c = 0; c < n; c++) {
      const w = width[c], a = align[c];
      let cell, lead = 0;
      if (i === 1) cell = a === 'c' ? ':' + '-'.repeat(w - 2) + ':' : a === 'r' ? '-'.repeat(w - 1) + ':' : a === 'l' ? ':' + '-'.repeat(w - 1) : '-'.repeat(w);
      else {
        const txt = r[c] || '', gap = w - txt.length;
        lead = a === 'r' ? gap : a === 'c' ? Math.floor(gap / 2) : 0;
        cell = ' '.repeat(lead) + txt + ' '.repeat(gap - lead);
      }
      rc.push([off + line.length + 1 + lead, i === 1 ? 0 : (r[c] || '').length]);
      line += ' ' + cell + ' |';
    }
    lines.push(line); cells.push(rc);
    off += line.length + 1;
  });
  return { text: lines.join('\n'), cells, n };
}
function tableTab(ta, back) {
  const t = tableAt(ta);
  if (!t) return false;
  const n = Math.max(...t.rows.map(r => r.length));
  let r = t.row === 1 ? (back ? 0 : 2) : t.row, c = t.row === 1 ? (back ? n - 1 : 0) : t.col + (back ? -1 : 1);
  if (t.row !== 1) {
    if (c >= n) { c = 0; r += r === 0 ? 2 : 1; }
    else if (c < 0) { c = n - 1; r -= r === 2 ? 2 : 1; }
  }
  if (r < 0) { r = 0; c = 0; }
  if (r >= t.rows.length) t.rows.push(new Array(n).fill(''));
  const b = buildTable(t);
  edReplace(ta, t.start, t.end, b.text);
  const cell = b.cells[r][Math.min(c, b.n - 1)];
  ta.setSelectionRange(t.start + cell[0], t.start + cell[0] + cell[1]);
  return true;
}
function tableEnter(ta) {
  const t = tableAt(ta);
  if (!t) return false;
  const n = Math.max(...t.rows.map(r => r.length));
  const cur = t.rows[t.row];
  if (t.row >= 2 && t.row === t.rows.length - 1 && cur.every(x => !x)) {
    // empty last row: leave the table
    t.rows.pop();
    const b = buildTable(t);
    edReplace(ta, t.start, t.end, b.text + '\n');
    const c = t.start + b.text.length + 1;
    ta.setSelectionRange(c, c);
    return true;
  }
  const at = Math.max(2, t.row + 1);
  t.rows.splice(at, 0, new Array(n).fill(''));
  const b = buildTable(t);
  edReplace(ta, t.start, t.end, b.text);
  const c = t.start + b.cells[at][0][0];
  ta.setSelectionRange(c, c);
  return true;
}

/* ----- pasted web/Word content becomes Markdown (Ctrl+Maiusc+V pastes plain text) ----- */
function htmlToMd(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const BLOCK = /^(p|div|h[1-6]|ul|ol|li|blockquote|pre|table|hr|section|article|header|footer|main|aside|figure|figcaption|dl|dt|dd|center|address|nav)$/;
  const SKIP = /^(script|style|head|meta|title|noscript|link|template|svg|button|input|select|textarea)$/;
  const css = el => (el.getAttribute('style') || '').toLowerCase();
  function inline(nodes) {
    let out = '';
    Array.from(nodes).forEach(n => {
      if (n.nodeType === 3) { out += n.nodeValue.replace(/\s+/g, ' '); return; }
      if (n.nodeType !== 1) return;
      const tag = n.tagName.toLowerCase(), st = css(n);
      if (SKIP.test(tag)) return;
      if (tag === 'br') { out += '\n'; return; }
      if (tag === 'img') { const src = n.getAttribute('src') || ''; if (/^https?:/i.test(src)) out += '![' + (n.getAttribute('alt') || '') + '](' + src + ')'; return; }
      if (tag === 'code' || tag === 'kbd' || tag === 'samp' || tag === 'tt') { const c = n.textContent.replace(/\s+/g, ' ').trim(); if (c) out += '`' + c + '`'; return; }
      let inner = inline(n.childNodes);
      if (!inner.trim()) { out += inner; return; }
      const wrap = mk => { const a = /^\s*/.exec(inner)[0], z = /\s*$/.exec(inner)[0]; inner = a + mk + inner.trim() + mk + z; };
      if (tag === 'a') {
        const href = n.getAttribute('href') || '';
        if (/^(https?:|mailto:)/i.test(href)) { out += '[' + inner.trim().replace(/\n+/g, ' ') + '](' + href + ')'; return; }
      }
      const bold = tag === 'b' || tag === 'strong' ? !/font-weight:\s*(normal|400)/.test(st) : /font-weight:\s*(bold|[6-9]00)/.test(st);
      const ital = tag === 'i' || tag === 'em' ? !/font-style:\s*normal/.test(st) : /font-style:\s*italic/.test(st);
      if (tag === 'del' || tag === 's' || tag === 'strike' || /line-through/.test(st)) wrap('~~');
      if (ital) wrap('*');
      if (bold) wrap('**');
      out += inner;
    });
    return out;
  }
  const clean = s => s.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').trim();
  function list(el, ordered) {
    const items = [];
    let k = 0;
    Array.from(el.children).forEach(li => {
      if (li.tagName.toLowerCase() !== 'li') return;
      const mk = ordered ? (++k) + '. ' : '- ';
      const parts = blocks(li.childNodes);
      if (!parts.length) return;
      items.push(mk + parts.join('\n').replace(/\n/g, '\n' + ' '.repeat(mk.length)));
    });
    return items.join('\n');
  }
  function table(el) {
    const rows = Array.from(el.querySelectorAll('tr')).map(tr => Array.from(tr.children).filter(c => /^(td|th)$/i.test(c.tagName))
      .map(c => clean(inline(c.childNodes)).replace(/\n+/g, ' ').replace(/\|/g, '\\|')));
    const body = rows.filter(r => r.length);
    if (!body.length) return '';
    const n = Math.max(...body.map(r => r.length));
    const line = r => '| ' + Array.from({ length: n }, (_, i) => r[i] || '').join(' | ') + ' |';
    return [line(body[0]), '| ' + Array.from({ length: n }, () => '---').join(' | ') + ' |'].concat(body.slice(1).map(line)).join('\n');
  }
  function blocks(nodes) {
    const out = [];
    let run = [];
    const flush = () => { if (run.length) { const t = clean(inline(run)).replace(/\n/g, '  \n'); if (t) out.push(t); run = []; } };
    Array.from(nodes).forEach(n => {
      const tag = n.nodeType === 1 ? n.tagName.toLowerCase() : '';
      if (!tag || !BLOCK.test(tag)) { if (!tag || !SKIP.test(tag)) run.push(n); return; }
      flush();
      if (/^h[1-6]$/.test(tag)) { const t = clean(inline(n.childNodes)).replace(/\n+/g, ' '); if (t) out.push('#'.repeat(+tag[1]) + ' ' + t.replace(/^\*\*(.*)\*\*$/, '$1')); }
      else if (tag === 'ul' || tag === 'ol') { const t = list(n, tag === 'ol'); if (t) out.push(t); }
      else if (tag === 'li') { const t = blocks(n.childNodes).join('\n'); if (t) out.push('- ' + t.replace(/\n/g, '\n  ')); }
      else if (tag === 'blockquote') { const t = blocks(n.childNodes).join('\n\n'); if (t) out.push(t.split('\n').map(l => '> ' + l).join('\n')); }
      else if (tag === 'pre') { const t = n.textContent.replace(/\n$/, ''); if (t.trim()) out.push('```\n' + t + '\n```'); }
      else if (tag === 'table') { const t = table(n); if (t) out.push(t); }
      else if (tag === 'hr') out.push('---');
      else out.push(...blocks(n.childNodes));
    });
    flush();
    return out;
  }
  return blocks(doc.body.childNodes).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ----- the block being edited is marked in the preview ----- */
function scheduleCaretMark(p) { if (p.cmRaf) return; p.cmRaf = requestAnimationFrame(() => { p.cmRaf = 0; markCaretBlock(p); }); }
function markCaretBlock(p) {
  let best = null;
  if (p.editing && p.view === 'both' && p.ed) {
    const ta = p.ed.ta;
    let ln = 0;
    for (let i = ta.value.indexOf('\n'); i >= 0 && i < ta.selectionStart; i = ta.value.indexOf('\n', i + 1)) ln++;
    for (const el of p.article.children) {
      const a = el.getAttribute('data-line');
      if (a == null) continue;
      if (+a <= ln) best = el; else break;
    }
  }
  if (best === p.curBlock) return;
  if (p.curBlock) p.curBlock.classList.remove('cur-block');
  p.curBlock = best;
  if (best) best.classList.add('cur-block');
}

function taskLines(text) {
  const out = [];
  let fence = null;
  text.split('\n').forEach((l, i) => {
    const f = /^\s*(`{3,}|~{3,})/.exec(l);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; return; }
    if (f) { fence = f[1]; return; }
    if (/^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[[ xX]\](?:\s|$)/.test(l)) out.push(i);
  });
  return out;
}
function toggleTaskLine(p, ln, checked) {
  const lines = p.text.split('\n');
  const old = lines[ln];
  if (old == null) return;
  const nline = old.replace(/\[([ xX])\]/, (m0, c) => (checked == null ? (c === ' ' ? '[x]' : '[ ]') : (checked ? '[x]' : '[ ]')));
  if (nline === old) return;
  if (p.editing && p.ed) {
    const ta = p.ed.ta, st = lineStart(ta.value, ln);
    const s = ta.selectionStart, e = ta.selectionEnd;
    edReplace(ta, st, st + old.length, nline);
    ta.setSelectionRange(s, e);
  } else {
    lines[ln] = nline;
    p.text = lines.join('\n');
    if (p.ed) p.ed.ta.value = p.text;
    markDirty(p);
    saveNow(p);
    render(p, true);
  }
}
function toggleTaskFromPreview(p, box) {
  if (!p) return;
  // The list item knows its source line; counting the boxes is only the fallback (the two can disagree, e.g. a box written in HTML).
  const tasks = taskLines(p.text), li = box.closest('li[data-line]');
  let ln = li ? +li.getAttribute('data-line') : null;
  if (ln == null || !tasks.includes(ln)) {
    const boxes = $$('.task-list-item-checkbox', p.article);
    ln = boxes.length === tasks.length ? tasks[boxes.indexOf(box)] : null;
  }
  if (ln == null) { box.checked = !box.checked; return; }
  toggleTaskLine(p, ln, box.checked);
}

/* ----- editor keys, paste ----- */

function onEdKey(p, e) {
  const ta = p.ed.ta;
  const c = (e.ctrlKey || e.metaKey) && !e.altKey;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  let h = true;
  if (e.isComposing) return;
  if (c && k === 'v') p.plainPaste = e.shiftKey;
  if (e.key === 'Enter' && !c && !e.shiftKey && !e.altKey) h = onEnter(ta);
  else if (e.key === 'Tab' && !c && !e.altKey) { if (!tableTab(ta, e.shiftKey)) indentLines(ta, e.shiftKey); }
  else if (c && !e.shiftKey && k === 'b') wrapSel(ta, '**', '**', T('testo'));
  else if (c && !e.shiftKey && k === 'i') wrapSel(ta, '*', '*', T('testo'));
  else if (c && e.shiftKey && k === 'x') wrapSel(ta, '~~', '~~', T('testo'));
  else if (c && e.shiftKey && k === 'c') wrapSel(ta, '`', '`', T('codice'));
  else if (c && !e.shiftKey && k === 'k') makeLink(ta);
  else if (c && !e.shiftKey && k === 's') saveNow(p).then(ok => { if (ok) toast(T('Salvato')); });
  else if (c && !e.shiftKey && /^Digit[0-6]$/.test(e.code)) setHeading(ta, +e.code.slice(5));
  else if (c && e.shiftKey && e.code === 'Digit8') toggleLines(ta, 'ul');
  else if (c && e.shiftKey && e.code === 'Digit7') toggleLines(ta, 'ol');
  else if (c && e.shiftKey && e.code === 'Digit9') toggleLines(ta, 'task');
  else if (c && e.shiftKey && e.code === 'Period') toggleLines(ta, 'quote');
  else if (c && e.key === 'Enter') {
    const ln = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
    if (taskLines(ta.value).includes(ln)) toggleTaskLine(p, ln, null); else h = false;
  }
  else if (e.altKey && !c && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) moveLines(ta, e.key === 'ArrowUp' ? -1 : 1);
  else if (!c && !e.altKey && PAIRS[e.key] && ta.selectionStart !== ta.selectionEnd) {
    const s = ta.selectionStart, en = ta.selectionEnd, sel = ta.value.slice(s, en);
    edReplace(ta, s, en, e.key + sel + PAIRS[e.key]);
    ta.setSelectionRange(s + 1, s + 1 + sel.length);
  }
  else h = false;
  if (h) { e.preventDefault(); e.stopPropagation(); }
}

function onEdPaste(p, e) {
  const ta = p.ed.ta, cd = e.clipboardData;
  if (!cd) return;
  const img = Array.from(cd.items || []).find(i => i.kind === 'file' && /^image\//.test(i.type));
  if (img) {
    e.preventDefault();
    const f = img.getAsFile(), ext = (img.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
    const rd = new FileReader();
    rd.onload = () => send({ t: 'saveImage', doc: p.path, pane: p.id, ext, data: String(rd.result).split(',')[1] });
    rd.readAsDataURL(f);
    return;
  }
  const text = cd.getData('text/plain');
  const plain = p.plainPaste;
  p.plainPaste = false;
  if (ta.selectionStart !== ta.selectionEnd && /^(https?:\/\/|mailto:)\S+$/.test(text.trim())) {
    e.preventDefault();
    const s = ta.selectionStart, en = ta.selectionEnd, sel = ta.value.slice(s, en);
    edReplace(ta, s, en, '[' + sel + '](' + text.trim() + ')');
    return;
  }
  // Formatted text from a web page, Word, Excel…: keep headings, lists, links, tables as Markdown.
  const html = cd.getData('text/html');
  if (!html || plain || fenceCount(ta.value.slice(0, ta.selectionStart)) % 2) return;
  if (!/<(a\s|h[1-6]|ul|ol|table|strong|b|em|i|blockquote|pre|code|img)\b/i.test(html) || /vscode|monaco|white-space:\s*pre/i.test(html)) return;
  let mdText = '';
  try { mdText = htmlToMd(html); } catch (err) { return; }
  if (!mdText || mdText.replace(/\s+/g, ' ') === text.replace(/\s+/g, ' ').trim()) return;
  e.preventDefault();
  edReplace(ta, ta.selectionStart, ta.selectionEnd, mdText);
}

function linkDest(rel) { return /[\s()<>]/.test(rel) ? '<' + rel + '>' : rel; }
function insertFiles(m) {
  const p = byId(m.pane) || focused;
  if (!p || !p.ed || !m.items || !m.items.length) return;
  const text = m.items.map(it => (it.kind === 'image' ? '!' : '') + '[' + it.name + '](' + linkDest(it.rel) + ')').join(m.items.length > 1 ? '\n' : '');
  if (p.view === 'preview') setView(p, 'both');
  const ta = p.ed.ta;
  if (m.items.length > 1 || m.items[0].kind === 'image') insertBlock(ta, text);
  else edReplace(ta, ta.selectionStart, ta.selectionEnd, text);
}

/* ----- format bar ----- */

function onFmt(p, b) {
  if (!p || !p.ed) return;
  const ta = p.ed.ta;
  if (b.dataset.view) { setView(p, b.dataset.view); return; }
  if (p.view === 'preview' && b.dataset.fmt !== 'done') setView(p, 'both');
  switch (b.dataset.fmt) {
    case 'heading': setHeading(ta, null); break;
    case 'bold': wrapSel(ta, '**', '**', T('testo')); break;
    case 'italic': wrapSel(ta, '*', '*', T('testo')); break;
    case 'strike': wrapSel(ta, '~~', '~~', T('testo')); break;
    case 'code': wrapSel(ta, '`', '`', T('codice')); break;
    case 'link': makeLink(ta); break;
    case 'ul': case 'ol': case 'task': case 'quote': toggleLines(ta, b.dataset.fmt); break;
    case 'done': exitEdit(p); break;
  }
}
const INSERT = {
  codeblock: ta => { const s = ta.selectionStart, e = ta.selectionEnd, sel = ta.value.slice(s, e); insertBlock(ta, '```\n' + (sel || '') + '\n```', 3, 3); },
  table: ta => { const c = T('Colonna'); insertBlock(ta, '| ' + c + ' 1 | ' + c + ' 2 | ' + c + ' 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |', 2, 4 + c.length); },
  math: ta => wrapSel(ta, '$', '$', 'x^2'),
  mathblock: ta => insertBlock(ta, '$$\n\n$$', 3, 3),
  file: (ta, p) => send({ t: 'pickFile', doc: p.path, pane: p.id }),
  alert: ta => insertBlock(ta, '> [!NOTE]\n> ', 12, 12),
  footnote: ta => {
    const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
    const n = Math.max(0, ...Array.from(v.matchAll(/\[\^(\d+)\]/g), m => +m[1])) + 1;
    const tail = v.slice(e).replace(/\s*$/, '');
    const add = '[^' + n + ']' + tail + '\n\n[^' + n + ']: ';
    edReplace(ta, s, v.length, add);
    ta.setSelectionRange(s + add.length, s + add.length);
  },
  hr: ta => insertBlock(ta, '---'),
  toc: ta => insertBlock(ta, '[TOC]'),
  date: ta => edReplace(ta, ta.selectionStart, ta.selectionEnd, new Date().toLocaleDateString(lang.code, { day: 'numeric', month: 'long', year: 'numeric' })),
};

/* ----- saving ----- */

let saveSeq = 0;
const pendingSaves = new Map();
function markDirty(p) {
  const was = p.dirty;
  p.dirty = p.text !== p.savedText;
  updateEditStatus(p);
  if (was !== p.dirty) { updateTitle(); broadcastDirty(); }
}
let lastDirty = false;
function broadcastDirty() {
  const d = panes.some(p => p.dirty);
  if (d !== lastDirty) { lastDirty = d; send({ t: 'dirty', v: d }); }
}
function saveNow(p) {
  clearTimeout(p.saveT);
  if (!p.path) return Promise.resolve(false);
  if (!p.dirty) return Promise.resolve(true);
  if (p.hold) return Promise.resolve(false); // the file changed on disk and the user has not chosen a version yet
  const id = 's' + (++saveSeq), text = p.text;
  p.saving = true;
  updateEditStatus(p);
  return new Promise(res => {
    pendingSaves.set(id, ok => {
      p.saving = false;
      if (ok) { p.savedText = text; }
      markDirty(p);
      res(ok);
    });
    send({ t: 'save', path: p.path, text, id });
  });
}
function onSaved(m) {
  const fn = pendingSaves.get(m.id);
  pendingSaves.delete(m.id);
  if (!m.ok) toast(T('Impossibile salvare: {0}', m.error || T('errore sconosciuto')));
  if (fn) fn(!!m.ok);
}
function updateEditStatus(p) {
  if (!p.ed) return;
  clearTimeout(p.wordT);
  p.wordT = setTimeout(() => { p.words = (p.text.replace(/```[\s\S]*?```/g, '').match(/[\p{L}\p{N}]+/gu) || []).length; paintEditStatus(p); }, p.words == null ? 0 : 450);
  paintEditStatus(p);
}
function paintEditStatus(p) {
  if (!p.ed) return;
  const words = p.words || 0;
  const mins = Math.max(1, Math.round(words / 220));
  const st = p.saving ? T('Salvataggio…') : p.dirty ? (prefs.autosave ? T('Modificato') : T('Non salvato')) : T('Salvato');
  p.ed.status.textContent = st + '  ' + T('{0} parole, {1} min', words.toLocaleString(lang.code), mins);
  p.ed.fmt.classList.toggle('is-dirty', p.dirty);
  p.ed.fmt.classList.toggle('is-saving', !!p.saving);
}
async function ensureSaved(p) {
  if (!p || !p.dirty) return true;
  if (prefs.autosave) {
    if (await saveNow(p)) return true;
    if (p.hold) return false; // the user has not chosen between their text and the version on disk yet
    // The file cannot be written (read-only, disk gone…): the document must still be closable.
    const a = await confirmSheet(T('Impossibile salvare «{0}»', p.name), T('Se chiudi, le modifiche andranno perse.'),
      [['cancel', T('Annulla')], ['discard', T('Chiudi senza salvare')], ['retry', T('Riprova'), true]]);
    if (a === 'retry') return ensureSaved(p);
    if (a === 'discard') { revert(p); return true; }
    return false;
  }
  const r = await confirmSheet(T('Salvare le modifiche a «{0}»?', p.name), T('Se non salvi, le modifiche andranno perse.'),
    [['cancel', T('Annulla')], ['discard', T('Non salvare')], ['save', T('Salva'), true]]);
  if (r === 'save') return saveNow(p);
  if (r === 'discard') { revert(p); return true; }
  return false;
}
function revert(p) {
  p.text = p.savedText;
  if (p.ed) setEditorText(p, p.text, true);
  markDirty(p);
  render(p, true);
}
async function closeWindow() {
  for (const p of panes.slice()) if (!(await ensureSaved(p))) { send({ t: 'stay' }); return; }
  send({ t: 'closeNow' });
}

/* ----- confirm sheet ----- */

let confirmResolve = null;
function confirmSheet(title, text, buttons, unasked) {
  if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r('cancel'); } // one sheet at a time: the older question is cancelled
  $('#cf-title').textContent = title;
  $('#cf-text').textContent = text || '';
  const box = $('#cf-actions');
  box.textContent = '';
  buttons.forEach(([key, label, primary]) => {
    const b = document.createElement('button');
    b.className = primary ? 'primary' : 'btn';
    b.textContent = label;
    b.dataset.cf = key;
    box.appendChild(b);
  });
  openOverlay('#confirm');
  showChrome();
  const sheet = $('#confirm .sheet');
  sheet.tabIndex = -1;
  setTimeout(() => { const pb = unasked ? sheet : $('#cf-actions .primary'); if (pb) pb.focus(); }, 30);
  return new Promise(res => { confirmResolve = res; });
}
function answerConfirm(key) {
  closeOverlay('#confirm');
  const r = confirmResolve;
  confirmResolve = null;
  if (r) r(key || 'cancel');
}
$('#cf-actions').addEventListener('click', e => { const b = e.target.closest('[data-cf]'); if (b) answerConfirm(b.dataset.cf); });

/* ----- external change while editing ----- */

async function onReload(m) {
  const t = nl(m.text);
  for (const p of panes) {
    if (!samePath(p.path, m.path)) continue;
    if (t === p.text || t === p.savedText) continue;
    if (!p.dirty) {
      p.text = p.savedText = t;
      if (p.ed) setEditorText(p, t, true);
      render(p, true);
      continue;
    }
    clearTimeout(p.saveT);
    p.hold = true; // no autosave over the other program's version until the user has chosen
    const r = await confirmSheet(T('«{0}» è stato modificato da un altro programma', p.name), T('Puoi tenere le tue modifiche oppure caricare la versione sul disco.'),
      [['keep', T('Tieni le mie')], ['load', T('Carica dal disco'), true]], true);
    p.hold = false;
    if (!panes.includes(p)) continue;
    if (r === 'load') { p.text = p.savedText = t; if (p.ed) setEditorText(p, t, true); markDirty(p); render(p, true); }
    else { p.savedText = t; markDirty(p); if (r === 'keep' && prefs.autosave) saveNow(p); }
  }
}

/* ================= find (preview or source) ================= */

const findEl = $('#find'), findInput = $('#find-input'), replaceInput = $('#replace-input');
let findOpen = false, fr = [], fpos = [], fi = -1, fTarget = 'pv';
const findTarget = () => (focused && focused.editing && focused.view !== 'preview' ? 'ed' : 'pv');
function openFind(replace) {
  if (!focused || !focused.path) return;
  findOpen = true;
  fTarget = findTarget();
  const sel = fTarget === 'ed' ? focused.ed.ta.value.slice(focused.ed.ta.selectionStart, focused.ed.ta.selectionEnd) : String(getSelection());
  if (sel && sel.length < 80 && !sel.includes('\n')) findInput.value = sel;
  findEl.classList.add('open');
  body.classList.toggle('find-ed', fTarget === 'ed');
  (replace && fTarget === 'ed' ? replaceInput : findInput).focus();
  findInput.select();
  if (findInput.value) runFind(findInput.value);
}
function closeFind() {
  findOpen = false;
  findEl.classList.remove('open');
  body.classList.remove('find-ed');
  if (window.CSS && CSS.highlights) CSS.highlights.clear();
  fr = []; fpos = [];
  if (focused) (focused.editing && focused.view !== 'preview' ? focused.ed.ta : focused.scroller).focus({ preventScroll: true });
}
function rangeInEditor(p, starts, o, len) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= o) lo = mid; else hi = mid - 1; }
  const div = p.ed.hl.children[lo];
  if (!div) return null;
  let a = o - starts[lo], b = a + len, r = new Range(), started = false;
  const w = document.createTreeWalker(div, NodeFilter.SHOW_TEXT);
  let n, acc = 0;
  while ((n = w.nextNode())) {
    const L = n.nodeValue.length;
    if (!started && a <= acc + L) { r.setStart(n, a - acc); started = true; }
    if (started && b <= acc + L) { r.setEnd(n, b - acc); return r; }
    acc += L;
  }
  return null;
}
function runFind(q, keepIdx) {
  if (!window.CSS || !CSS.highlights) return;
  CSS.highlights.delete('find'); CSS.highlights.delete('find-cur');
  fr = []; fpos = [];
  const p = focused;
  fTarget = findTarget();
  body.classList.toggle('find-ed', findOpen && fTarget === 'ed');
  if (!q || !p || !p.path) { setCount(); return; }
  const ql = q.toLocaleLowerCase();
  if (fTarget === 'ed') {
    const v = p.ed.ta.value, vl = v.toLocaleLowerCase();
    if (vl.length === v.length) {
      const starts = [0];
      for (let i = v.indexOf('\n'); i >= 0; i = v.indexOf('\n', i + 1)) starts.push(i + 1);
      for (let i = vl.indexOf(ql); i >= 0; i = vl.indexOf(ql, i + ql.length)) {
        const r = rangeInEditor(p, starts, i, ql.length);
        if (r) { fr.push(r); fpos.push(i); }
      }
    }
  } else {
    const w = document.createTreeWalker(p.article, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentElement.closest('.katex-mathml, .code-bar, svg') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    let n;
    while ((n = w.nextNode())) {
      const s = n.nodeValue.toLocaleLowerCase();
      if (s.length !== n.nodeValue.length) continue;
      for (let i = s.indexOf(ql); i >= 0; i = s.indexOf(ql, i + ql.length)) {
        const r = new Range(); r.setStart(n, i); r.setEnd(n, i + ql.length);
        fr.push(r);
      }
    }
  }
  if (fr.length) CSS.highlights.set('find', new Highlight(...fr));
  if (!keepIdx || fi >= fr.length) {
    const top = (fTarget === 'ed' ? p.ed.box : p.scroller).getBoundingClientRect().top + 60;
    fi = fr.findIndex(r => r.getBoundingClientRect().top >= top);
    if (fi < 0) fi = 0;
  }
  if (fr.length) goFind(fi, !keepIdx); else setCount();
}
function goFind(i, scroll = true) {
  if (!fr.length) return;
  fi = (i + fr.length) % fr.length;
  const h = new Highlight(fr[fi]); h.priority = 1;
  CSS.highlights.set('find-cur', h);
  setCount();
  if (!scroll) return;
  const sc = fTarget === 'ed' ? focused.ed.ta : focused.scroller;
  const r = fr[fi].getBoundingClientRect(), sr = sc.getBoundingClientRect();
  if (r.top < sr.top + 80 || r.bottom > sr.bottom - 60) sc.scrollBy({ top: r.top - sr.top - sr.height / 3, behavior: smooth() });
  if (fTarget === 'ed') focused.ed.ta.setSelectionRange(fpos[fi], fpos[fi] + findInput.value.length);
}
function setCount() {
  $('#find-count').textContent = findInput.value ? (fr.length ? T('{0} di {1}', fi + 1, fr.length) : T('Nessun risultato')) : '';
}
function replaceOne() {
  if (fTarget !== 'ed' || !fr.length) return;
  const ta = focused.ed.ta, o = fpos[fi];
  edReplace(ta, o, o + findInput.value.length, replaceInput.value);
  hlUpdate(focused);
  runFind(findInput.value, true);
  replaceInput.focus();
}
function replaceAll() {
  if (fTarget !== 'ed' || !fpos.length) return;
  const ta = focused.ed.ta, v = ta.value, len = findInput.value.length, n = fpos.length;
  let out = '', last = 0;
  fpos.forEach(o => { out += v.slice(last, o) + replaceInput.value; last = o + len; });
  out += v.slice(last);
  edReplace(ta, 0, v.length, out);
  hlUpdate(focused);
  runFind(findInput.value, true);
  toast(n === 1 ? T('1 sostituzione') : T('{0} sostituzioni', n));
  replaceInput.focus();
}
findInput.addEventListener('input', () => runFind(findInput.value));
findInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); goFind(fi + (e.shiftKey ? -1 : 1)); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
});
replaceInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); if (e.ctrlKey) replaceAll(); else replaceOne(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
});

/* ================= appearance ================= */

const mqDark = matchMedia('(prefers-color-scheme: dark)');
let themeOverride = null; // 'light' while printing, so diagrams are drawn for paper
const effectiveTheme = () => themeOverride || (prefs.theme === 'auto' ? (mqDark.matches ? 'dark' : 'light') : prefs.theme);

/* ----- print and PDF: always on a light page, with every image loaded ----- */
async function prepPrint() {
  const p = focused;
  if (!p || !p.path) return false;
  if (p.pvT) { clearTimeout(p.pvT); p.pvT = 0; await render(p, true); }
  if (effectiveTheme() !== 'light' && p.article.querySelector('.mermaid, .diagram-error')) { themeOverride = 'light'; await render(p, true, true); }
  const imgs = $$('img', p.article);
  imgs.forEach(i => { i.loading = 'eager'; });
  const pending = imgs.filter(i => !i.complete).map(i => new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); }));
  await Promise.race([Promise.all(pending), new Promise(r => setTimeout(r, 4000))]);
  await new Promise(r => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 300); });
  return true;
}
async function donePrint() {
  if (!themeOverride) return;
  themeOverride = null;
  const p = focused;
  if (p && p.path) await render(p, true, true);
}
let lastTheme = null, lastBg = null;
function applyPrefs(at) { // at: the point the change comes from (the swatch that was clicked), if any
  const th = effectiveTheme();
  const first = !lastTheme, changed = !first && th !== lastTheme;
  lastTheme = th;
  store.set('prefs', prefs);
  const apply = () => {
    root.dataset.theme = th;
    root.dataset.font = prefs.font;
    root.classList.toggle('flat', !!prefs.flat); // no shadows, no see-through surfaces
    panes.forEach(applyPaneView);
    // Read after the switch, never before: the native window behind the page takes the same colour.
    const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
    if (first || changed || bg !== lastBg) send({ t: 'theme', dark: th === 'dark', bg });
    lastBg = bg;
    syncAppearanceUi();
    invalidateBlocks();
  };
  if (changed) switchTheme(apply, at); else apply();
}
/* A theme change is one atomic switch: nothing is blended. A crossfade between a light and a dark page passes through
   a frame where text and background have the same grey, and every element with its own colour transition would fade
   at its own pace. So CSS transitions are off while the theme changes, diagrams are redrawn as part of the change,
   and the animation only uncovers the finished new look, as a circle growing from the swatch that was clicked (a
   pixel shows either the old page or the new one). Without a click (system theme, another window) it is immediate. */
let themeRun = null, themeT = null;
function switchTheme(apply, at) {
  if (themeT) { try { themeT.skipTransition(); } catch (e) { /* already over */ } themeT = null; vtBusy = false; }
  const my = themeRun = {};
  let ran = null, own = false;
  const update = () => ran || (ran = (async () => {
    try { apply(); } catch (e) { console.error(e); }
    await Promise.race([rethemeDiagrams(), new Promise(r => setTimeout(r, 240))]);
  })());
  const end = () => {
    if (themeRun !== my) return; // a later change took over
    themeRun = null; themeT = null;
    if (own) vtBusy = false;
    root.classList.remove('vt-theme', 'no-trans');
  };
  root.classList.add('no-trans');
  if (!at || vtBusy || !VT || reduced.matches || document.hidden) {
    update().then(() => setTimeout(end, 80)); // colours are final before transitions are allowed again
    return;
  }
  own = vtBusy = true;
  root.style.setProperty('--vt-x', Math.round(at.x) + 'px');
  root.style.setProperty('--vt-y', Math.round(at.y) + 'px');
  root.style.setProperty('--vt-r', Math.ceil(1.2 * Math.hypot(Math.max(at.x, innerWidth - at.x), Math.max(at.y, innerHeight - at.y))) + 'px'); // a little more than the far corner: the last wedge does not linger
  root.classList.add('vt-theme');
  try {
    const t = themeT = document.startViewTransition(update);
    t.ready.catch(() => {});
    t.updateCallbackDone.catch(() => {});
    t.finished.catch(() => {}).then(end);
    setTimeout(() => { if (!ran) { try { t.skipTransition(); } catch (e) { /* already gone */ } update(); } }, 280); // no frame produced: change anyway
    setTimeout(end, 1800);
  } catch (e) { update(); end(); }
}
/* Diagrams carry their colours inside the drawing: redraw them in place for the new theme (same box, no page rebuild). */
let rethemeSeq = 0;
async function rethemeDiagrams() {
  const my = ++rethemeSeq;
  const boxes = $$('article .mermaid', panesEl).filter(b => b._src != null);
  if (!boxes.length || !window.mermaid) return;
  initMermaid();
  for (const box of boxes) {
    const key = mermaidTheme + '\u0000' + box._src;
    let svg = diagramCache.get(key);
    if (svg === undefined) {
      const id = 'mmd' + (++mermaidSeq);
      try { svg = (await window.mermaid.render(id, box._src)).svg; } catch (e) { svg = null; }
      ['d' + id, id].forEach(x => { const junk = document.getElementById(x); if (junk && !junk.closest('article')) junk.remove(); });
      if (my !== rethemeSeq) return; // the theme changed again meanwhile
      if (svg) diagramCache.set(key, svg);
    }
    if (svg && box.isConnected) box.innerHTML = svg;
  }
}
mqDark.addEventListener('change', () => { if (prefs.theme === 'auto') applyPrefs(); });
/* ----- text size and column width belong to the document, and are remembered per file ----- */
const BASE_SIZE = 17;
const viewMap = store.get('view', {});
const paneSize = p => (p && p.size) || prefs.size;
const paneWidth = p => (p && p.width) || prefs.width;
function applyPaneView(p) {
  p.el.style.setProperty('--z', (paneSize(p) / BASE_SIZE).toFixed(4));
  p.el.dataset.width = paneWidth(p);
}
function saveView(p) {
  if (!p.path) return;
  const key = p.path.toLowerCase();
  if (p.size == null && p.width == null) delete viewMap[key];
  else viewMap[key] = { s: p.size || 0, w: p.width || '', t: Date.now() };
  const keys = Object.keys(viewMap);
  if (keys.length > 300) keys.sort((a, b) => viewMap[a].t - viewMap[b].t).slice(0, keys.length - 300).forEach(k => delete viewMap[k]);
  store.set('view', viewMap);
}
/* Runs a layout-changing update while keeping the same line at the top of the preview and of the editor. */
function keepLine(p, fn) {
  const has = p && p.path;
  const L = has && !(p.editing && p.view === 'source') ? pvTopLine(p) : null;
  const EL = has && p.editing && p.view !== 'preview' ? edTopLine(p) : null;
  fn();
  invalidateBlocks();
  if (L != null) pvScrollToLine(p, L);
  if (EL != null) edScrollToLine(p, EL);
}
const ZMIN = 10, ZMAX = 36, ZSTEP = 1.1;
const sameSize = (x, y) => Math.abs(x - y) < 0.05;
function setZoom(p, n) {
  n = Math.max(ZMIN, Math.min(ZMAX, Math.round(n * 100) / 100));
  if (!p || !p.path) { prefs.size = Math.round(n); applyPrefs(); return; }
  if (p.zg) endZoom(p, true);
  keepLine(p, () => { p.size = sameSize(n, prefs.size) ? null : n; applyPaneView(p); });
  saveView(p);
  syncAppearanceUi();
  fitFmt(p);
  zoomHud(p, n);
}
function zoomBy(d, p) { zoomGesture(p || focused, Math.pow(ZSTEP, d)); }
/* Live zoom. The real zoom is applied on every animation frame, so the text re-wraps while the gesture is going on
   and nothing moves when it stops. The block at the top of the view is pinned, so the place being read stays put.
   Wheel notches and key presses ease towards their target over a few frames; a touchpad pinch simply follows the fingers. */
function zoomGesture(p, factor, y) { // y: where the pointer is, when the gesture has one (wheel, pinch)
  if (!p) return;
  if (!p.path || reduced.matches) {
    const now = performance.now();
    p.zraw = (p.zraw && now - p.zrawT < 500 ? p.zraw : paneSize(p)) * factor;
    p.zrawT = now;
    setZoom(p, p.zraw);
    return;
  }
  const g = p.zg || (p.zg = startZoom(p, y));
  g.target = Math.max(ZMIN, Math.min(ZMAX, g.target * factor));
  if (!g.raf) g.raf = requestAnimationFrame(() => zoomFrame(p));
  clearTimeout(g.t);
  g.t = setTimeout(() => endZoom(p), 260); // also the way out when no frame is ever produced
}
function startZoom(p, y) {
  const g = { cur: paneSize(p), target: paneSize(p), raf: 0, t: 0, el: null, frac: 0, off: null, line: null, frozen: [] };
  p.padTop = parseFloat(getComputedStyle(p.article).getPropertyValue('--pad-top')) || PAD_TOP;
  if (!(p.editing && p.view === 'source')) {
    // Pin one block at the same relative height: the one under the pointer (the text you are looking at stays under
    // the fingers), or, for the keyboard and the menu, the first one that reaches below the reading line.
    const sr = p.scroller.getBoundingClientRect(), kids = p.article.children;
    if (y != null && y > sr.top + pad(p) && y < sr.bottom) g.off = y - sr.top;
    const ref = sr.top + (g.off == null ? pad(p) : g.off);
    let lo = 0, hi = kids.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (kids[mid].getBoundingClientRect().bottom > ref) hi = mid; else lo = mid + 1; }
    const el = kids[lo];
    if (el) { const r = el.getBoundingClientRect(); g.el = el; g.frac = r.height ? (ref - r.top) / r.height : 0; }
    // Re-shaping every line of a long document on every frame is what makes zoom stutter. Blocks more than a screen
    // away are frozen at their current height (it scales with the zoom) and skipped by the browser until they come
    // near the view; they are released, and laid out once, when the gesture ends.
    const vr = p.scroller.getBoundingClientRect(), z = g.cur / BASE_SIZE, far = vr.height;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i], r = k.getBoundingClientRect();
      if (r.bottom >= vr.top - far && r.top <= vr.bottom + far) continue;
      k.style.containIntrinsicBlockSize = 'auto ' + (r.height / z).toFixed(1) + 'px';
      k.style.contentVisibility = 'auto';
      g.frozen.push(k);
    }
  }
  if (p.editing && p.view !== 'preview') g.line = edTopLine(p);
  return g;
}
function pinZoom(p, g) {
  if (g.el && g.el.isConnected) {
    const sc = p.scroller, ref = sc.getBoundingClientRect().top + (g.off == null ? pad(p) : g.off), r = g.el.getBoundingClientRect();
    sc.scrollTop += r.top - (ref - g.frac * r.height);
  }
  if (g.line != null) { p.edPadStale = true; edScrollToLine(p, g.line); }
}
function zoomFrame(p) {
  const g = p.zg;
  if (!g) return;
  g.raf = 0;
  const d = g.target - g.cur;
  g.cur = Math.abs(d) < 0.03 ? g.target : g.cur + d * 0.42;
  p.el.style.setProperty('--z', (g.cur / BASE_SIZE).toFixed(4));
  pinZoom(p, g);
  zoomHud(p, g.cur);
  if (g.cur !== g.target) g.raf = requestAnimationFrame(() => zoomFrame(p));
}
function endZoom(p, silent) {
  const g = p.zg;
  if (!g) return;
  p.zg = null;
  clearTimeout(g.t);
  cancelAnimationFrame(g.raf);
  for (const k of g.frozen) { k.style.contentVisibility = ''; k.style.containIntrinsicBlockSize = ''; }
  const n = Math.round(g.target * 100) / 100;
  p.size = sameSize(n, prefs.size) ? null : n;
  applyPaneView(p); // the value of the last frame: the text does not move again
  pinZoom(p, g);
  invalidateBlocks();
  if (silent) return;
  saveView(p);
  syncAppearanceUi();
  fitFmt(p);
  zoomHud(p, n);
}
function setWidth(p, w) {
  if (!p || !p.path) { prefs.width = w; applyPrefs(); return; }
  keepLine(p, () => { p.width = w === prefs.width ? null : w; applyPaneView(p); });
  saveView(p);
  syncAppearanceUi();
}
function zoomHud(p, n) {
  let h = p.hud;
  if (!h) { h = p.hud = document.createElement('div'); h.className = 'zoom-hud glass'; p.el.appendChild(h); }
  h.textContent = Math.round(n / BASE_SIZE * 100) + '%';
  h.classList.add('show');
  clearTimeout(p.hudT);
  p.hudT = setTimeout(() => h.classList.remove('show'), 700);
}
function syncAppearanceUi() {
  const p = focused && focused.path ? focused : null;
  $$('.themes button').forEach(b => b.classList.toggle('on', b.dataset.theme === prefs.theme));
  $$('.seg[data-pref]').forEach(sg => {
    const cur = sg.dataset.pref === 'width' ? paneWidth(p) : prefs[sg.dataset.pref];
    $$('button', sg).forEach(b => b.classList.toggle('on', cur === b.dataset.val));
  });
  $('#size-val').textContent = Math.round(paneSize(p) / BASE_SIZE * 100) + '%';
  $('#scope-label').textContent = p ? T('Dimensione e larghezza valgono solo per {0}', p.name) : T('Dimensione e larghezza predefinite, per i documenti che aprirai');
  $('#btn-view-reset').disabled = !(p && (p.size != null || p.width != null));
  $('#btn-view-all').disabled = !p;
  const as = $('#autosave');
  if (as) as.classList.toggle('on', !!prefs.autosave);
}
function viewAll() {
  const p = focused;
  if (!p || !p.path) return;
  prefs.size = paneSize(p); prefs.width = paneWidth(p);
  Object.keys(viewMap).forEach(k => delete viewMap[k]);
  store.set('view', viewMap);
  panes.forEach(x => { x.size = x.width = null; });
  applyPrefs();
  store.set('viewReset', Date.now()); // other windows drop their own values too
  toast(T('Dimensione e larghezza applicate a tutti i documenti'));
}
function viewReset() {
  const p = focused;
  if (!p || !p.path) return;
  keepLine(p, () => { p.size = p.width = null; applyPaneView(p); });
  saveView(p);
  syncAppearanceUi();
  fitFmt(p);
}
/* Theme, font and defaults are shared: a change in one window reaches the others at once. */
addEventListener('storage', e => {
  // Reading positions and per-document views are written whole: follow the other windows, or the next write here would undo theirs.
  if (e.key === 'seemd.pos' || e.key === 'seemd.view') {
    const map = e.key === 'seemd.pos' ? posMap : viewMap;
    Object.keys(map).forEach(k => delete map[k]);
    Object.assign(map, store.get(e.key.slice(6), {}));
  }
  if (e.key === 'seemd.viewReset') { Object.keys(viewMap).forEach(k => delete viewMap[k]); panes.forEach(x => { x.size = x.width = null; }); }
  if (e.key === 'seemd.prefs' || e.key === 'seemd.viewReset') { Object.assign(prefs, store.get('prefs', {})); applyPrefs(); }
});
$('.themes').addEventListener('click', e => { const b = e.target.closest('[data-theme]'); if (b) { const r = b.getBoundingClientRect(); prefs.theme = b.dataset.theme; applyPrefs({ x: r.left + r.width / 2, y: r.top + Math.min(r.height, r.width) / 2 }); } });
$$('.seg[data-pref]').forEach(sg => sg.addEventListener('click', e => {
  const b = e.target.closest('[data-val]');
  if (!b) return;
  if (sg.dataset.pref === 'width') setWidth(focused, b.dataset.val);
  else { prefs[sg.dataset.pref] = b.dataset.val; applyPrefs(); }
}));

/* ================= chrome: bar, popovers, overlays ================= */

const bar = $('#bar');
let chromeT = 0;
function chromeHeld() {
  return body.classList.contains('empty') || !!$('.pop.open') || !!$('.overlay.open') ||
    bar.matches(':hover') || !!$('.ph:hover') || !!$('#bar :focus-visible, .ph :focus-visible') || body.classList.contains('resizing') || body.classList.contains('pane-dragging');
}
function showChrome() {
  body.classList.add('chrome');
  clearTimeout(chromeT);
  chromeT = setTimeout(hideChrome, 2400);
}
function hideChrome() {
  clearTimeout(chromeT);
  if (chromeHeld()) { chromeT = setTimeout(hideChrome, 900); return; }
  body.classList.remove('chrome');
}
addEventListener('mousemove', e => { if (e.movementX || e.movementY) showChrome(); }, { passive: true });
addEventListener('focusin', e => { if (e.target.closest && e.target.closest('#bar, .ph') && e.target.matches(':focus-visible')) showChrome(); });
root.addEventListener('mouseleave', () => { if (!chromeHeld()) body.classList.remove('chrome'); });
addEventListener('wheel', e => {
  if (e.ctrlKey) { // Ctrl+wheel, or a touchpad pinch (which arrives as a fine-grained Ctrl+wheel): the document under the pointer
    e.preventDefault();
    const notch = e.deltaMode !== 0 || (Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50);
    const f = notch ? Math.pow(ZSTEP, -Math.sign(e.deltaY) * Math.max(1, Math.round(Math.abs(e.deltaY) / 100))) : Math.exp(-e.deltaY / 100);
    const zp = paneOf(e.target) || focused;
    zoomGesture(zp, f, zp && zp.scroller.contains(e.target) ? e.clientY : null);
    return;
  }
  if (!chromeHeld()) body.classList.remove('chrome');
}, { passive: false });
addEventListener('resize', () => { invalidateBlocks(); closePops(); hideFnPop(); applyMins(); });

/* ----- toolbars adapt to the space they have: what does not fit moves into the menu, nothing is squeezed or cut ----- */
const BAR_DROP = ['openSplit', 'toc', 'appearance', 'find', 'edit']; // given up in this order; the "…" menu and the window buttons always stay
const barBtn = k => $('.tools [data-cmd="' + k + '"], .tools [data-pop="' + k + '"]');
function fitBar() {
  const tools = $('.tools'), wc = $('.wc'), title = $('#title');
  BAR_DROP.forEach(k => barBtn(k).classList.remove('ovf'));
  title.classList.remove('ovf');
  const room = () => bar.clientWidth - 24 - 10 - wc.offsetWidth - tools.offsetWidth;
  let i = 0;
  // the name of the file is the last thing to go: a frameless window shows it nowhere else
  while (room() < 110 && i < BAR_DROP.length) barBtn(BAR_DROP[i++]).classList.add('ovf');
  if (room() < 64) title.classList.add('ovf');
  bar.dataset.ovf = BAR_DROP.slice(0, i).join(' ');
}
const FMT_DROP = ['strike', 'quote', 'code', 'task', 'ol', 'link', 'ul', 'heading', 'italic', 'bold'];
const FMT_LABEL = { bold: 'Grassetto', italic: 'Corsivo', strike: 'Barrato', code: 'Codice in linea', link: 'Link', heading: 'Titolo', ul: 'Elenco puntato', ol: 'Elenco numerato', task: 'Elenco di attività', quote: 'Citazione' };
function fitFmt(p) {
  if (!p || !p.ed || !p.editing) return;
  const f = p.ed.fmt;
  $$('.ovf', f).forEach(x => x.classList.remove('ovf'));
  f.classList.remove('no-status');
  const over = () => f.scrollWidth > f.clientWidth + 1;
  const dropped = [];
  if (over()) f.classList.add('no-status');
  for (const k of FMT_DROP) {
    if (!over()) break;
    f.querySelector('[data-fmt="' + k + '"]').classList.add('ovf');
    dropped.push(k);
  }
  if (over()) { f.querySelector('.vseg').classList.add('ovf'); dropped.push('view'); }
  let prevSep = true; // no separator at the start, none doubled
  Array.from(f.children).forEach(c => {
    if (c.classList.contains('ovf')) return;
    const isSep = c.classList.contains('sep');
    if (isSep && prevSep) c.classList.add('ovf');
    prevSep = isSep;
  });
  p.fmtOvf = dropped;
}
function prepareInsert() {
  const box = $('#ins-ovf'), list = (focused && focused.editing && focused.fmtOvf) || [];
  box.textContent = '';
  const add = (label, attr, val) => { const b = document.createElement('button'); b.dataset[attr] = val; b.innerHTML = '<span></span>'; b.firstChild.textContent = label; box.appendChild(b); };
  list.slice().reverse().forEach(k => {
    if (k === 'view') [['source', 'Solo testo'], ['both', 'Testo e anteprima'], ['preview', 'Solo anteprima']].forEach(x => add(T(x[1]), 'viewx', x[0]));
    else add(T(FMT_LABEL[k]), 'fmtx', k);
  });
}
const paneRO = new ResizeObserver(entries => {
  for (const en of entries) { const p = byId(en.target.dataset.id); if (p) { p.blocksDirty = true; fitFmt(p); } }
});
new ResizeObserver(() => fitBar()).observe(bar);

let lastBarDown = 0;
bar.addEventListener('mousedown', e => {
  if (e.button !== 0 || e.target.closest('button, input')) return;
  e.preventDefault();
  const now = Date.now();
  if (now - lastBarDown < 400) { lastBarDown = 0; send({ t: 'max' }); return; }
  lastBarDown = now;
  send({ t: 'drag' });
});
$$('.edge').forEach(el => el.addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  e.preventDefault();
  send({ t: 'resize', edge: el.dataset.edge });
}));

function openPop(id, btn) {
  const pop = $('#pop-' + id);
  const wasOpen = pop.classList.contains('open');
  closePops();
  if (wasOpen) return;
  if (id === 'more') prepareMore();
  if (id === 'save') prepareSave();
  if (id === 'insert') prepareInsert();
  if (id === 'appearance') syncAppearanceUi();
  if (id === 'lang') syncLangUi();
  if (id === 'settings') prepareSettings();
  const r = btn.getBoundingClientRect();
  pop.style.left = pop.style.right = pop.style.top = pop.style.bottom = '';
  const below = r.top < innerHeight / 2;
  if (below) pop.style.top = (r.bottom + 8) + 'px'; else pop.style.bottom = (innerHeight - r.top + 8) + 'px';
  if (r.left + r.width / 2 < innerWidth / 2) pop.style.left = Math.max(8, r.left - 4) + 'px';
  else pop.style.right = Math.max(8, innerWidth - r.right - 4) + 'px';
  pop.style.transformOrigin = (below ? 'top ' : 'bottom ') + (pop.style.left ? 'left' : 'right');
  pop.style.maxHeight = Math.max(140, (below ? innerHeight - r.bottom : r.top) - 20) + 'px';
  pop.classList.add('open');
  btn.classList.add('on');
  const pr = pop.getBoundingClientRect();
  if (pr.right > innerWidth - 6) { pop.style.left = ''; pop.style.right = '8px'; }
  else if (pr.left < 6) { pop.style.right = ''; pop.style.left = '8px'; }
}
function closePops() {
  $$('.pop.open').forEach(p => p.classList.remove('open'));
  $$('[data-pop].on').forEach(b => b.classList.remove('on'));
}
/* A group whose items are all hidden leaves two separators in a row, or one at an end: show only those between visible items. */
function tidyMenu(menu) {
  let seen = false, pending = null;
  for (const el of menu.children) {
    if (el.tagName === 'HR') { el.hidden = true; if (seen) pending = el; continue; }
    if (el.hidden || getComputedStyle(el).display === 'none') continue;
    if (pending) { pending.hidden = false; pending = null; }
    seen = true;
  }
}
const OPEN_LABEL = { '': 'Chiedi ogni volta', split: 'Affianca', window: 'Nuova finestra', replace: 'Sostituisci' };
function prepareSettings() {
  $('#open-cur').textContent = T(OPEN_LABEL[store.get('openMode', null) || '']);
  $('#opt-shadows').classList.toggle('on', !prefs.flat);
  syncLangUi(); syncAppOptions();
}
function prepareMore() {
  const hasDoc = !!(focused && focused.path);
  $$('#pop-more [data-need="doc"]').forEach(b => { b.disabled = !hasDoc; });
  $$('#pop-more [data-need="split"]').forEach(b => { b.hidden = panes.length < 2; });
  $('#pop-more [data-cmd="merge"]').hidden = !(appState.windows > 1);
  $('#pop-more [data-cmd="edit"]').classList.toggle('on', !!(focused && focused.editing));
  const gone = ' ' + (bar.dataset.ovf || '') + ' ';
  let any = false;
  $$('#pop-more [data-ovf]').forEach(b => { b.hidden = !gone.includes(' ' + b.dataset.ovf + ' '); if (!b.hidden) any = true; });
  $('#more-ovf-sep').hidden = !any;
  tidyMenu($('#pop-more'));
}
function prepareSave() {
  const p = focused;
  $('#autosave').classList.toggle('on', !!prefs.autosave);
  $$('#pop-save [data-need="dirty"]').forEach(b => { b.disabled = !(p && p.dirty); });
}

function openOverlay(sel) { closePops(); $(sel).classList.add('open'); }
function closeOverlay(sel) { $(sel).classList.remove('open'); }
function closeTopOverlay() {
  if ($('#confirm').classList.contains('open')) { answerConfirm('cancel'); return true; }
  if ($('#ask').classList.contains('open')) { answerAsk(null); return true; }
  const o = $('.overlay.open:not(#drop)');
  if (o) { o.classList.remove('open'); return true; }
  if ($('.pop.open')) { closePops(); return true; }
  return false;
}

document.addEventListener('mousedown', e => {
  if (!e.target.closest('.pop, [data-pop]')) closePops();
  const o = e.target.classList && e.target.classList.contains('overlay') ? e.target : null;
  if (o && o.id === 'ask') answerAsk(null);
  else if (o && o.id === 'confirm') answerConfirm('cancel');
  else if (o && o.id === 'keys') closeOverlay('#keys');
});

const CMD = {
  close: () => closeWindow(),
  min: () => send({ t: 'min' }),
  fs: () => send({ t: 'fs' }),
  back: () => goBack(),
  edit: () => toggleEdit(),
  open: () => send({ t: 'dialog', mode: 'replace' }),
  openSplit: () => send({ t: 'dialog', mode: 'split' }),
  newWindow: () => send({ t: 'newWindow' }),
  reload: () => { const p = focused; if (p && p.path) send({ t: 'open', path: p.path, mode: 'replace', pane: p.id, tag: 'reload' }); },
  reveal: () => { if (focused && focused.path) send({ t: 'reveal', path: focused.path }); },
  copyPath: () => { if (focused && focused.path) navigator.clipboard.writeText(focused.path).then(() => toast(T('Percorso copiato'))); },
  print: async () => {
    if (!(await prepPrint())) return;
    if (!MAC) { window.print(); donePrint(); return; }
    // WKWebView has no window.print(): the host opens the system's print sheet, which draws the page while it is open.
    // The page goes back to its own colours at the first touch after the sheet.
    send({ t: 'print' });
    setTimeout(() => {
      const back = () => { removeEventListener('pointerdown', back, true); removeEventListener('keydown', back, true); donePrint(); };
      addEventListener('pointerdown', back, true);
      addEventListener('keydown', back, true);
    }, 400);
  },
  pdf: async () => { if (await prepPrint()) { if (MOCK) { toast('(anteprima) qui si esporta il PDF'); donePrint(); } else send({ t: 'pdf', path: focused.path }); } },
  newDoc: () => send({ t: 'newFile', near: focused && focused.path ? focused.path : '' }),
  orient: () => vt(() => { rotateTree(tree); layout(); }),
  equalize: () => vt(() => { (function eq(n) { if (n && n.t === 'split') { n.s = n.s.map(() => 1); n.c.forEach(eq); } })(tree); layout(); }),
  merge: () => send({ t: 'mergeAll' }),
  resident: () => send({ t: 'setApp', key: 'resident', v: !appState.resident }),
  autostart: () => send({ t: 'setApp', key: 'autostart', v: !appState.autostart }),
  quit: () => send({ t: 'quit' }),
  openMode: () => { $$('#pop-open [data-openmode]').forEach(b => b.classList.toggle('on', b.dataset.openmode === (store.get('openMode', null) || ''))); openPop('open', $('.tools [data-pop="more"]')); },
  shadows: () => { prefs.flat = !prefs.flat; applyPrefs(); $('#opt-shadows').classList.toggle('on', !prefs.flat); },
  shortcuts: () => openOverlay('#keys'),
  closeKeys: () => closeOverlay('#keys'),
  toc: toggleToc,
  find: () => (findOpen ? closeFind() : openFind()),
  findNext: () => goFind(fi + 1),
  findPrev: () => goFind(fi - 1),
  findClose: closeFind,
  replaceOne: () => replaceOne(),
  replaceAll: () => replaceAll(),
  smaller: () => zoomBy(-1),
  bigger: () => zoomBy(1),
  viewAll: () => viewAll(),
  viewReset: () => viewReset(),
  appearance: () => openPop('appearance', $('.tools [data-pop="more"]')),
  language: () => openPop('lang', $('.tools [data-pop="more"]')),
  settings: () => openPop('settings', $('.tools [data-pop="more"]')),
  saveNow: () => { if (focused) saveNow(focused).then(ok => { if (ok) toast(T('Salvato')); }); },
  autosave: () => { prefs.autosave = !prefs.autosave; applyPrefs(); panes.forEach(p => { updateEditStatus(p); if (prefs.autosave && p.dirty) saveNow(p); }); },
  revert: async () => {
    const p = focused;
    if (!p || !p.dirty) return;
    const r = await confirmSheet(T('Ricaricare «{0}» dal disco?', p.name), T('Le modifiche non salvate andranno perse.'), [['cancel', T('Annulla')], ['ok', T('Ricarica'), true]]);
    if (r === 'ok' && panes.includes(p)) revert(p);
  },
  closeDoc: () => closePane(focused),
};
document.addEventListener('click', e => {
  if (e.target.closest('article')) return; // document content never drives the app's controls
  const pb = e.target.closest('[data-pop]');
  if (pb) { openPop(pb.dataset.pop, pb); return; }
  const fx = e.target.closest('[data-fmtx], [data-viewx]');
  if (fx) {
    closePops();
    const p = focused;
    if (p && p.ed) { if (fx.dataset.viewx) setView(p, fx.dataset.viewx); else onFmt(p, { dataset: { fmt: fx.dataset.fmtx } }); }
    return;
  }
  const om = e.target.closest('#pop-open [data-openmode]');
  if (om) { closePops(); store.set('openMode', om.dataset.openmode || null); return; }
  const lg = e.target.closest('#pop-lang [data-lang]');
  if (lg) { closePops(); send({ t: 'lang', v: lg.dataset.lang }); return; }
  const ins = e.target.closest('[data-ins]');
  if (ins) {
    closePops();
    const p = focused;
    if (p && p.ed) { if (p.view === 'preview') setView(p, 'both'); INSERT[ins.dataset.ins](p.ed.ta, p); }
    return;
  }
  const b = e.target.closest('[data-cmd]');
  if (!b || !CMD[b.dataset.cmd]) return;
  if (b.closest('.menu')) closePops();
  CMD[b.dataset.cmd]();
});

/* ================= open-mode question ================= */

const askQueue = [];
function onAsk(m) {
  const remembered = store.get('openMode', null);
  if (remembered) { send({ t: 'open', path: m.path, mode: remembered }); return; }
  askQueue.push(m);
  if (askQueue.length === 1) showAsk();
}
function showAsk() {
  const m = askQueue[0];
  if (!m) return;
  $('#ask-title').innerHTML = esc(T('Come vuoi aprire {0}?')).replace('{0}', '<b id="ask-name"></b>'); // the name's place depends on the language
  $('#ask-name').textContent = m.name;
  $('#ask [data-mode="split"]').disabled = panes.length >= MAXP;
  openOverlay('#ask');
  showChrome();
  setTimeout(() => { const b = $('#ask [data-mode="split"]:not(:disabled)') || $('#ask [data-mode="window"]'); b.focus(); }, 30);
}
function answerAsk(mode) {
  const m = askQueue.shift();
  closeOverlay('#ask');
  if (m && mode) {
    send({ t: 'open', path: m.path, mode });
  }
  if (askQueue.length) setTimeout(showAsk, 220);
}
$('#ask .choices').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) answerAsk(b.dataset.mode); });

/* ================= file drag & drop from the system's file manager =================
   In the app the system reports the drag (the host passes it on as dragNative, with the pointer in page pixels and
   the files kept on its side); in a browser preview the page's own drag events do. */

const dragZone = el => (el && el.closest && el.closest('.dz')) || null;
function dragShow() {
  closePops();
  body.classList.toggle('can-insert', !!(focused && focused.editing));
  $('#drop').classList.add('open');
}
function dragHover(z) { $$('.dz').forEach(x => x.classList.toggle('on', x === z)); }
function dragHide() { $('#drop').classList.remove('open'); dragHover(null); }
const dropMode = z => (body.classList.contains('empty') ? 'replace' : (z ? z.dataset.mode : 'split'));
let nativeFiles = false; // the system's drag carries files (a drag of text or of a pane's name is the page's own)
function onDragNative(m) {
  if (m.phase === 'enter') nativeFiles = m.files > 0;
  if (!nativeFiles) return;
  if (m.phase === 'leave' || m.phase === 'drop') setTimeout(() => { nativeFiles = false; }, 0);
  const z = m.phase === 'over' || m.phase === 'drop' ? dragZone(document.elementFromPoint(m.x, m.y)) : null;
  if (m.phase === 'enter') { dragShow(); dragHover(dragZone(document.elementFromPoint(m.x, m.y))); }
  else if (m.phase === 'over') dragHover(z);
  else if (m.phase === 'leave') dragHide();
  else if (m.phase === 'drop') {
    dragHide();
    const mode = dropMode(z);
    if (mode === 'insert' && focused && focused.ed) send({ t: 'dropInsert', doc: focused.path, pane: focused.id });
    else send({ t: 'drop', mode });
  }
}
if (MOCK) {
  let dragDepth = 0;
  const isFiles = e => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
  addEventListener('dragenter', e => {
    if (!isFiles(e)) return;
    e.preventDefault();
    if (++dragDepth === 1) dragShow();
  });
  addEventListener('dragleave', e => { if (!isFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; dragHide(); } });
  addEventListener('dragover', e => {
    if (!isFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    dragHover(dragZone(e.target));
  });
  addEventListener('drop', e => {
    if (!isFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    const z = dragZone(e.target);
    dragHide();
    const mode = dropMode(z);
    if (mode === 'insert' && focused && focused.ed) {
      insertFiles({ pane: focused.id, items: Array.from(e.dataTransfer.files).map(f => ({ rel: f.name, name: f.name.replace(/\.[^.]+$/, ''), kind: /^image\//.test(f.type) ? 'image' : 'file' })) });
      return;
    }
    mockDrop(e.dataTransfer.files, mode);
  });
}

/* ================= misc ui ================= */

let toastT = 0;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 3200);
}
let statusT = 0;
function status(text) {
  const s = $('#status');
  clearTimeout(statusT);
  if (text) { s.textContent = text; s.classList.add('show'); }
  else statusT = setTimeout(() => s.classList.remove('show'), 120);
}

function addRecent(path, name) {
  const list = store.get('recent', []).filter(r => !samePath(r.path, path));
  list.unshift({ path, name });
  store.set('recent', list.slice(0, 8));
}
function renderWelcome() {
  const el = $('#recent');
  const list = store.get('recent', []);
  el.textContent = '';
  if (!list.length) return;
  const head = document.createElement('div');
  head.className = 'r-head'; head.textContent = T('Aperti di recente');
  el.appendChild(head);
  list.forEach(r => {
    const b = document.createElement('button');
    const dir = r.path.replace(/[\\/][^\\/]*$/, '');
    b.innerHTML = '<b></b><small></small>';
    b.firstChild.textContent = r.name;
    b.lastChild.textContent = '‎' + shortDir(dir, 52);
    b.title = r.path;
    b.addEventListener('click', () => send({ t: 'open', path: r.path, mode: 'replace' }));
    el.appendChild(b);
  });
}

function shortDir(dir, max) {
  if (dir.length <= max) return dir;
  const parts = dir.split(/[\\/]/), tail = [];
  let len = parts[0].length + 2;
  for (let i = parts.length - 1; i > 0 && len + parts[i].length + 1 <= max; i--) { tail.unshift(parts[i]); len += parts[i].length + 1; }
  return parts[0] + SEP + '…' + SEP + (tail.length ? tail.join(SEP) : parts[parts.length - 1]);
}

function flashPane(p) { p.el.classList.remove('flash'); void p.el.offsetWidth; p.el.classList.add('flash'); }

/* ================= keyboard ================= */

if (host && /[?&]debug\b/.test(location.search + (store.get('debug', false) ? '&debug' : ''))) {
  ['focus', 'blur'].forEach(ev => addEventListener(ev, () => send({ t: 'dbg', ev, active: document.activeElement && document.activeElement.className })));
  document.addEventListener('keydown', e => send({ t: 'dbg', ev: 'key', key: e.key, target: e.target.className }), true);
}

document.addEventListener('keydown', e => {
  const c = (e.ctrlKey || e.metaKey) && !e.altKey;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (e.key === 'Escape') {
    if (closeTopOverlay()) { e.preventDefault(); return; }
    if (findOpen) { closeFind(); return; }
    if (body.classList.contains('fs')) send({ t: 'fs' });
    return;
  }
  if ($('#confirm').classList.contains('open')) return;
  if ($('#ask').classList.contains('open')) {
    const map = { 1: 'split', 2: 'window', 3: 'replace' };
    if (map[e.key]) { e.preventDefault(); const b = $('#ask [data-mode="' + map[e.key] + '"]'); if (!b.disabled) answerAsk(map[e.key]); }
    return;
  }
  const inField = e.target.matches && e.target.matches('input, textarea');
  let handled = true;
  if ($('#lightbox').classList.contains('open')) {
    if (k === '+' || k === '=') zoomLb(1.3, innerWidth / 2, innerHeight / 2, true);
    else if (k === '-') zoomLb(1 / 1.3, innerWidth / 2, innerHeight / 2, true);
    else if (k === '0') { lbS.s = lbS.s0; lbS.x = lbS.y = 0; applyLb(true); }
    e.preventDefault();
    return;
  }
  if (c && k === 'o') e.shiftKey ? CMD.openSplit() : CMD.open();
  else if (c && k === 'n') e.shiftKey ? CMD.newDoc() : CMD.newWindow();
  else if (c && k === 'e') CMD.edit();
  else if (c && k === 'f') openFind(false);
  else if (c && k === 'h') openFind(true);
  else if (c && k === 'g') goFind(fi + (e.shiftKey ? -1 : 1));
  else if (c && k === 's') CMD.saveNow();
  else if (c && (k === '=' || k === '+')) zoomBy(1);
  else if (c && k === '-') zoomBy(-1);
  else if (c && k === '0' && !inField) setZoom(focused, prefs.size);
  else if (c && k === 'b' && !inField) toggleToc();
  else if (c && k === 'w') closePane(focused);
  else if ((c && k === 'r') || e.key === 'F5') CMD.reload();
  else if (c && k === 'p') CMD.print();
  else if (c && k === '\\') CMD.orient();
  else if (e.key === 'F11') CMD.fs();
  else if (e.altKey && e.key === 'ArrowLeft' && !inField) goBack();
  else if (c && /^[1-6]$/.test(e.key) && !inField && panes[+e.key - 1]) { setFocus(panes[+e.key - 1]); flashPane(focused); focused.scroller.focus({ preventScroll: true }); }
  else handled = false;
  if (handled) e.preventDefault();
  else if (focused && focused.path && e.target === body && !c) (focused.editing && focused.view !== 'preview' ? focused.ed.ta : focused.scroller).focus({ preventScroll: true });
});

/* ================= host messages ================= */

/* Right-click: the host shows the menu, the page knows what was under the pointer. */
let ctxEl = null;
document.addEventListener('contextmenu', e => { ctxEl = e.target; }, true);
function onCtx(cmd) {
  const el = ctxEl && ctxEl.closest ? ctxEl : null;
  const a = el && el.closest('a[href]');
  const p = (el && paneOf(el)) || focused;
  switch (cmd) {
    case 'linkSplit': case 'linkWindow': {
      if (!a) break;
      const u = a.dataset.url || '';
      if (a.getAttribute('href').startsWith('#') || !(u.startsWith(DOC) || (MOCK && u.startsWith(location.origin)))) onLink(null, a, 'replace');
      else onLink(null, a, cmd === 'linkSplit' ? 'split' : 'window');
      break;
    }
    case 'linkCopy': if (a) { send({ t: 'clip', text: displayUrl(a) }); toast(T('Collegamento copiato')); } break;
    case 'zoom': { const img = el && el.closest('img, .mermaid'); if (img) openLightbox(img); break; }
    case 'edit': toggleEdit(p); break;
    case 'reveal': if (p && p.path) send({ t: 'reveal', path: p.path }); break;
  }
}

let appState = { resident: true, autostart: false };
function syncAppOptions() {
  $('#opt-resident').classList.toggle('on', !!appState.resident);
  $('#opt-autostart').classList.toggle('on', !!appState.autostart);
  $('#app-ver').textContent = appState.version ? 'SeeMD ' + appState.version : '';
}

let winAnimT = 0;
function receive(m) {
  if (!m || !m.t) return;
  switch (m.t) {
    case 'doc': onDoc(m); break;
    case 'reload': onReload(m); break;
    case 'ask': onAsk(m); break;
    case 'saved': onSaved(m); break;
    case 'insertFiles': insertFiles(m); break;
    case 'confirmClose': closeWindow(); break;
    case 'dir': onDir(m); break;
    case 'app': appState = m; syncAppOptions(); break;
    case 'ctx': onCtx(m.cmd); break;
    case 'dragNative': onDragNative(m); break;
    case 'pdfDone':
      donePrint();
      if (m.ok) toast(T('PDF salvato')); else if (!m.cancelled) toast(T('Impossibile creare il PDF: {0}', m.error || T('errore sconosciuto')));
      break;
    case 'focusDoc': { const p = panes.find(x => samePath(x.path, m.path)); if (p) { setFocus(p); flashPane(p); } break; }
    case 'state':
      body.classList.toggle('max', !!m.max);
      body.classList.toggle('fs', !!m.fs);
      $('#btn-fs').innerHTML = m.fs ? IC.fsExit : IC.fs;
      i18nAttr($('#btn-fs'), 'title', m.fs ? 'Esci da schermo intero (F11)' : 'Schermo intero (F11)');
      invalidateBlocks();
      break;
    case 'active': body.classList.toggle('inactive', !m.v); break;
    case 'anim': // window is about to be resized by an animation: hide text so it is not re-flowed on every frame
      clearTimeout(winAnimT);
      if (m.v) {
        // A reading column narrower than the window keeps its line breaks at any window size: nothing to hide then.
        const k = m.w ? m.w / innerWidth : 0;
        const steady = k > 0 && panes.every(p => {
          if (p.editing || !p.path) return !p.path;
          const col = p.article.getBoundingClientRect().width, w = p.scroller.clientWidth;
          return w - col > 48 && w * k - col > 48;
        });
        if (steady) break;
        body.classList.add('win-fade'); winAnimT = setTimeout(() => body.classList.add('win-freeze'), 90);
      }
      else {
        body.classList.remove('win-freeze');
        const show = () => body.classList.remove('win-fade');
        requestAnimationFrame(() => requestAnimationFrame(show));
        winAnimT = setTimeout(show, 400); // in case no frame is produced
        invalidateBlocks();
      }
      break;
    case 'toast': toast(m.text); break;
    case 'lang': lang = { code: m.code || 'it', pref: m.pref || '', dict: m.dict || null }; applyLang(true); break;
  }
}
if (host) host.addEventListener('message', e => receive(e.data));

/* ================= mock host (plain browser preview) ================= */

async function mockOpen(url, mode, pane, tag, hash) {
  const u = new URL(url, location.href);
  hash = hash || u.hash; u.hash = '';
  try {
    const r = await fetch(u.href);
    if (!r.ok) throw new Error(r.status + ' ' + r.statusText);
    receive({ t: 'doc', path: u.href, name: decodeURIComponent(u.pathname.split('/').pop()), base: u.href.replace(/[^/]*$/, ''), text: await r.text(), mode: mode || 'replace', pane, hash, tag });
  } catch (err) { toast('Impossibile aprire ' + url + ': ' + err.message); }
}
function mock(m) {
  switch (m.t) {
    case 'ready': {
      const q = new URLSearchParams(location.search);
      const files = (q.get('open') || '').split(',').filter(Boolean);
      files.forEach((f, i) => setTimeout(() => mockOpen(f, i ? 'split' : 'replace'), i * 200));
      if (q.get('theme')) { prefs.theme = q.get('theme'); applyPrefs(); }
      if (q.get('toc')) body.classList.add('toc-open');
      break;
    }
    case 'link':
      if (m.url.startsWith(location.origin) && /\.(md|markdown)([#?]|$)/i.test(m.url)) mockOpen(m.url, m.mode, m.mode === 'replace' ? m.pane : null, 'nav');
      else window.open(m.url, '_blank', 'noopener');
      break;
    case 'open': mockOpen(m.path, m.mode, m.pane, m.tag); break;
    case 'save': setTimeout(() => receive({ t: 'saved', id: m.id, path: m.path, ok: true }), 60); break;
    case 'closeNow': toast('(anteprima) la finestra si chiuderebbe'); break;
    case 'dialog': toast('(anteprima) qui si apre la finestra di scelta file'); break;
    case 'setApp': appState = Object.assign({}, appState, { [m.key]: m.v }); syncAppOptions(); break;
    case 'lang': { // preview in a plain browser: the dictionaries are next to the page
      const code = m.v || 'it';
      (code === 'it' ? Promise.resolve(null) : fetch('i18n/' + code + '.json').then(r => r.json())).then(dict => receive({ t: 'lang', code, pref: m.v, dict }), () => toast('i18n/' + code + '.json?'));
      break;
    }
    default: break;
  }
}
function mockDrop(files, mode) {
  Array.from(files).forEach(async (f, i) => {
    receive({ t: 'doc', path: f.name, name: f.name, base: location.href, text: await f.text(), mode: i ? 'split' : mode });
  });
}
const DEBUG = MOCK || /[?&]debug\b/.test(location.search);
if (DEBUG) window.seemdMock = { receive, open: mockOpen, panes: () => panes, tree: () => tree, insertPane, removePane, layout, vt, focus: () => focused, CMD, send, setSide, toggleEdit, onCtx, files: () => fileList, fitBar, fitFmt, setZoom, zoomBy, zoomGesture, endZoom, paneSize, minOf, applyMins };

/* ================= language ================= */
function syncLangUi() {
  const list = $('#lang-list');
  if (!list.firstChild) list.innerHTML = LANGS.map(x => '<button data-lang="' + x[0] + '" class="check" lang="' + x[0] + '"><span>' + esc(x[1]) + '</span><i class="tick"></i></button>').join('');
  $$('#pop-lang [data-lang]').forEach(b => b.classList.toggle('on', b.dataset.lang === lang.pref));
  const cur = LANGS.find(x => x[0] === lang.code);
  $('#lang-cur').textContent = cur ? cur[1] : '';
}
function applyLang(live) {
  root.lang = lang.code;
  root.classList.toggle('rtl', lang.code === 'ar');
  if (lang.dict || live) {
    localize(document.body, I18N_SKIP);
    for (const [el, skip] of i18nRoots) { if (el === document.body) continue; if (el.isConnected) localize(el, skip); else i18nRoots.delete(el); }
  }
  syncLangUi();
  if (!live) return;
  // everything whose text was built in code
  $$('.divider').forEach(d => { d.title = T('Trascina per ridimensionare, doppio clic per pareggiare'); });
  lastTitle = ''; updateTitle();
  syncAppearanceUi(); syncAppOptions(); renderWelcome();
  buildToc(); followFiles(true);
  if (findOpen) runFind(findInput.value, true);
  panes.forEach(p => { if (p.path) render(p, true, true); if (p.ed) { paintEditStatus(p); fitFmt(p); } });
  fitBar();
}

/* ================= start ================= */
performance.mark('app-defined');

applyLang(false);
applyPrefs();
performance.mark('prefs-applied');
$('#btn-fs').innerHTML = IC.fs;
body.classList.toggle('toc-open', !!prefs.toc);
$('#btn-toc').classList.toggle('on', !!prefs.toc);
const first = createPane();
tree = leafOf(first);
layout();
setFocus(first);
setSide(prefs.side === 'files' ? 'files' : 'toc');
performance.mark('ready');
send({ t: 'ready' });

})();
