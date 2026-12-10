param([string]$Root, [string]$Sp)
# Languages: coverage with a pseudo-translation, default from the system language, live switch, persistence.
$env:SEEMD_DATA = "$Sp\profile"
$snap = "$Sp\snap-lang"
Remove-Item $snap -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $snap | Out-Null # the app also creates it, but a command may be written before it has
Remove-Item "$Sp\profile-lang" -Recurse -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # test instances only, never the SeeMD you are using
Start-Sleep 1
function Js([string]$code, [int]$wait = 8000) {
  $o = "$snap\cmd-0.out"
  Remove-Item $o -ErrorAction SilentlyContinue
  [IO.File]::WriteAllText("$snap\cmd-0.js", $code, (New-Object Text.UTF8Encoding($false)))
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while (-not (Test-Path $o) -and $sw.ElapsedMilliseconds -lt $wait) { Start-Sleep -Milliseconds 80 }
  if (Test-Path $o) { Start-Sleep -Milliseconds 50; return [IO.File]::ReadAllText($o) } else { return '<no answer>' }
}
function Run([string]$code, [double]$wait = 0.6) { Js "(function(){ $code; return 1; })()" | Out-Null; Start-Sleep $wait }
function Still([string]$name) {
  Js "seemdMock.send({ t: 'dbg', burst: '$name', n: '1' }); 1" | Out-Null; Start-Sleep 0.8
  Get-ChildItem $snap -Filter "$name-00-*.png" | ForEach-Object { Move-Item $_.FullName "$snap\$name.png" -Force }
}
# Every text of the interface that is on the page and was not translated (still without the pseudo marks).
$left = @'
(function(){
  var out = [], seen = {};
  var skip = '#app-ver, #lang-list, #lang-cur, article, textarea, .ed-hl, #toc-list a, #file-list button, #recent button, #title-name, #title-meta, .ph-name, #ask-name, script, style, svg, #size-val, .zoom-hud, #find-count';
  var w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: function(n){ return n.nodeType === 1 && n.matches(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
  for (var n = w.nextNode(); n; n = w.nextNode()) {
    var vals = n.nodeType === 3 ? [n.nodeValue] : ['title', 'aria-label', 'placeholder'].map(function(a){ return n.getAttribute(a) || ''; });
    vals.forEach(function(v){ v = v.trim(); if (/[A-Za-zÀ-ú]{3}/.test(v) && v.indexOf('‹') < 0 && !/^(Ctrl|Alt|F\d|Tab|Esc|[\d\s+\/\\.…←↑↓−]|[A-Z](?![a-z]))+$/.test(v) && !/^(SeeMD|Sans|Serif|Aa|PDF|Markdown)$/.test(v) && !seen[v]) { seen[v] = 1; out.push(v); } });
  }
  return out.length + ' left: ' + out.join(' | ');
})()
'@
$i18n = "$Root\dist\web\i18n"
$src = Get-Content "$Root\web\i18n\source.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$pseudo = [ordered]@{}; foreach ($k in $src) { $pseudo[$k] = '‹' + $k + '›' }
$had = Test-Path "$i18n\en.json"; if ($had) { Copy-Item "$i18n\en.json" "$Sp\en.keep.json" -Force }
[IO.File]::WriteAllText("$i18n\en.json", ($pseudo | ConvertTo-Json -Depth 3), (New-Object Text.UTF8Encoding($false)))
try {
  $env:SEEMD_UI_CULTURE = 'en-GB'
  $p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`"")
  Start-Sleep 6
  "system language en-GB, no choice saved: " + (Js "document.documentElement.lang + ' | welcome: ' + document.querySelector('#welcome h1').textContent + ' | button: ' + document.querySelector('#welcome .primary').textContent")
  Run "document.body.classList.add('chrome'); setInterval(function(){ document.body.classList.add('chrome'); }, 150)" 0.4
  Still 'l1-welcome'
  "welcome            : " + (Js $left)
  $j = "$Root\samples\01-vetrina-markdown.md".Replace('\', '\\')
  Run "seemdMock.send({t:'open', path:'$j', mode:'replace'})" 2.5
  Run "document.querySelector('.tools [data-pop=more]').click()" 0.8
  Still 'l2-menu'
  Run "seemdMock.CMD.language()" 0.8
  Still 'l3-language-panel'
  Run "document.querySelector('.tools [data-pop=appearance]').click()" 0.8
  "menus and panels   : " + (Js $left)
  Run "document.body.click(); seemdMock.CMD.shortcuts()" 0.8
  Run "document.getElementById('keys').classList.remove('open'); seemdMock.receive({ t: 'ask', path: 'C:\\\\x\\\\Relazione.md', name: 'Relazione.md' })" 0.8
  Still 'l4-ask'
  "ask title          : " + (Js "document.getElementById('ask-title').textContent")
  Run "document.getElementById('ask').classList.remove('open'); seemdMock.toggleEdit()" 1.5
  Run "seemdMock.focus().el.querySelector('[data-pop=insert]').click()" 0.6
  Still 'l5-edit'
  "edit mode          : " + (Js $left)
  "document texts     : " + (Js "(function(){ var a = seemdMock.focus().article; return [a.querySelector('.frontmatter summary'), a.querySelector('.code-copy'), a.querySelector('.alert-title, .alert .title, .alert > :first-child')].map(function(e){ return e ? e.textContent.trim().slice(0, 24) : '-'; }).join(' | ') + ' | status: ' + seemdMock.focus().ed.status.textContent; })()")
  Run "document.body.click(); seemdMock.toggleEdit()" 1
  "-- live switch to Italian, then back to the system language"
  Run "seemdMock.send({ t: 'lang', v: 'it' })" 1.5
  "after choosing it  : " + (Js "document.documentElement.lang + ' | ' + document.querySelector('[data-cmd=find]').title + ' | ' + seemdMock.focus().article.querySelector('.frontmatter summary').textContent + ' | menu shows ' + document.getElementById('lang-cur').textContent")
  Get-Content "$env:SEEMD_DATA\window.ini" | Where-Object { $_ -match '^lang' }
  Run "seemdMock.send({ t: 'lang', v: '' })" 1.5
  "after system again : " + (Js "document.documentElement.lang + ' | ' + document.querySelector('[data-cmd=find]').title + ' | ' + seemdMock.focus().article.querySelector('.frontmatter summary').textContent")
  Run "seemdMock.send({ t: 'lang', v: 'it' })" 1.2
  $p.CloseMainWindow() | Out-Null; [void]$p.WaitForExit(5000); if (-not $p.HasExited) { $p.Kill() }
  "-- restart: the choice is kept"
  $p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`"")
  Start-Sleep 6
  "after restart      : " + (Js "document.documentElement.lang + ' | ' + document.querySelector('#welcome h1').textContent")
  Run "seemdMock.send({ t: 'lang', v: '' })" 1
  $p.CloseMainWindow() | Out-Null; [void]$p.WaitForExit(5000); if (-not $p.HasExited) { $p.Kill() }
  "-- a system language that is not offered falls back to English; Chinese variants"
  foreach ($c in 'sv-SE', 'zh-TW', 'zh-CN', 'pt-PT', 'it-CH') {
    $env:SEEMD_UI_CULTURE = $c
    $p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`"")
    Start-Sleep 5
    "$c -> " + (Js "(window.__seemdLang ? window.__seemdLang.code : 'it (no script)')")
    $p.CloseMainWindow() | Out-Null; [void]$p.WaitForExit(5000); if (-not $p.HasExited) { $p.Kill() }
  }
}
finally {
  $env:SEEMD_UI_CULTURE = $null
  if ($had) { Copy-Item "$Sp\en.keep.json" "$i18n\en.json" -Force } else { Remove-Item "$i18n\en.json" -ErrorAction SilentlyContinue }
  Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # test instances only, never the SeeMD you are using
}
