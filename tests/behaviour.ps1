param([string]$Root, [string]$Sp)
# Behaviour fixes from the critics' round, and recovery from a browser-engine crash.
$env:SEEMD_DATA = "$Sp\profile"
$snap = "$Sp\snap-fixes"
$dir = "$Sp\fixes"
Remove-Item $snap -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $snap | Out-Null # the app also creates it, but a command may be written before it has
Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $dir | Out-Null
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
function Open([string]$path, [string]$mode = 'replace') { $j = $path.Replace('\', '\\'); Run "seemdMock.send({t:'open', path:'$j', mode:'$mode'})" 2 }
$utf8 = New-Object Text.UTF8Encoding($false)
[IO.File]::WriteAllText("$dir\dettagli.md", "# Dettagli`n`n<details>`n<summary>Chiuso</summary>`n`nTesto **nascosto** dentro.`n`n- voce uno`n- voce due`n`n</details>`n`n<details open>`n<summary>Aperto</summary>`n`nTesto visibile dentro.`n`n</details>`n`nDopo.`n`n`$`$a = b \tag{1}`$`$`n`n`$`$`\begin{equation} c = d \end{equation}`$`$`n`n`$`$`\begin{equation} e = f \end{equation}`$`$`n", $utf8)
[IO.File]::WriteAllText("$dir\sola-lettura.md", "# Sola lettura`n`nTesto.`n", $utf8)
[IO.File]::WriteAllText("$dir\cerca.md", "# Cerca`n`nuno uno uno due`n", $utf8)
Set-ItemProperty "$dir\sola-lettura.md" -Name IsReadOnly -Value $true

$p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`"")
Start-Sleep 6
"empty window: find/outline disabled = " + (Js "document.querySelector('.tools [data-cmd=find]').disabled + '/' + document.getElementById('btn-toc').disabled")
Open "$dir\dettagli.md"
"with a document: find/outline disabled = " + (Js "document.querySelector('.tools [data-cmd=find]').disabled + '/' + document.getElementById('btn-toc').disabled")
"details blocks : " + (Js "(function(){ var d = seemdMock.focus().article.querySelectorAll('details:not(.frontmatter)'); return Array.from(d).map(function(x){ return x.querySelector('summary').textContent + ': inside=' + JSON.stringify(x.textContent.replace(x.querySelector('summary').textContent, '').trim().slice(0, 40)) + ' items=' + x.querySelectorAll('li').length; }).join(' | ') + ' | after=' + JSON.stringify(seemdMock.focus().article.textContent.indexOf('Dopo.') > 0) + ' | stray text outside=' + Array.from(seemdMock.focus().article.children).filter(function(c){ return /nascosto|visibile/.test(c.textContent) && c.tagName !== 'DETAILS'; }).length; })()")
Start-Sleep 1.5
"equation numbers: " + (Js "(function(){ return Array.from(seemdMock.focus().article.querySelectorAll('.katex-display .tag, .katex-display .eqn-num')).map(function(e){ return (e.textContent || '') + getComputedStyle(e, '::before').content; }).join(' '); })()")
"-- menu"
Run "document.body.classList.add('chrome'); document.querySelector('.tools [data-pop=more]').click()" 0.6
"menu: close-document present=" + (Js "!!document.querySelector('#pop-more [data-cmd=closeDoc]') + ' | merge hidden with one window=' + document.querySelector('#pop-more [data-cmd=merge]').hidden + ' | edit ticked=' + document.querySelector('#pop-more [data-cmd=edit]').classList.contains('on')")
Run "document.querySelectorAll('.pop.open').forEach(function(x){ x.classList.remove('open'); }); seemdMock.toggleEdit()" 1.2
Run "document.querySelector('.tools [data-pop=more]').click()" 0.5
"while editing: edit ticked=" + (Js "document.querySelector('#pop-more [data-cmd=edit]').classList.contains('on')")
Run "document.querySelectorAll('.pop.open').forEach(function(x){ x.classList.remove('open'); }); seemdMock.toggleEdit()" 0.8
"-- replace all, counted in the language in use"
Open "$dir\cerca.md"
Run "seemdMock.toggleEdit()" 1.2
Run "seemdMock.CMD.find(); var i = document.getElementById('find-input'); i.value = 'uno'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('replace-input').value = 'tre'" 0.8
"find counter (not cut): " + (Js "(function(){ var c = document.getElementById('find-count'); return JSON.stringify(c.textContent) + ' clipped=' + (c.scrollWidth > c.clientWidth + 1); })()")
Run "seemdMock.CMD.replaceAll()" 0.8
"toast: " + (Js "document.getElementById('toast').textContent") + " | text: " + (Js "seemdMock.focus().text.trim().split('\n').pop()")
Run "seemdMock.CMD.find(); seemdMock.toggleEdit()" 1.5
"-- a file that cannot be saved does not trap the window"
Open "$dir\sola-lettura.md"
Run "seemdMock.toggleEdit()" 1.2
Run "var ta = seemdMock.focus().ed.ta; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); document.execCommand('insertText', false, 'aggiunta')" 2.2
"after typing: dirty=" + (Js "seemdMock.focus().dirty")
Run "seemdMock.CMD.close()" 1.5
"asked on close : " + (Js "document.getElementById('confirm').classList.contains('open') + ' | ' + document.getElementById('cf-title').textContent + ' | ' + Array.from(document.querySelectorAll('#cf-actions button')).map(function(b){ return b.textContent; }).join(' / ')")
Run "document.querySelector('#cf-actions [data-cf=cancel]').click()" 0.8
"after Annulla  : alive=" + (-not $p.HasExited) + " dirty=" + (Js "seemdMock.focus().dirty")
Run "seemdMock.CMD.close()" 1.5
Run "document.querySelector('#cf-actions [data-cf=discard]').click()" 2
[void]$p.WaitForExit(4000)
"after 'Chiudi senza salvare': window closed=" + $p.HasExited + " | file untouched=" + (-not [IO.File]::ReadAllText("$dir\sola-lettura.md").Contains('aggiunta'))
if (-not $p.HasExited) { $p.Kill() }
Set-ItemProperty "$dir\sola-lettura.md" -Name IsReadOnly -Value $false

"-- the browser engine dies: windows come back with their documents"
$p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`" `"$dir\dettagli.md`"")
Start-Sleep 6
Open "$dir\cerca.md" 'split'
"before: " + (Js "seemdMock.panes().map(function(x){ return x.name; }).join(' + ')")
$browser = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.ParentProcessId -eq $p.Id }
"browser processes found: " + @($browser).Count
$browser | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep 9
"after : alive=" + (-not $p.HasExited) + " | " + (Js "seemdMock.panes().map(function(x){ return x.name + ':' + x.article.children.length; }).join(' + ')")
$p.CloseMainWindow() | Out-Null
[void]$p.WaitForExit(5000)
"closed cleanly: " + $p.HasExited
if (-not $p.HasExited) { $p.Kill() }
