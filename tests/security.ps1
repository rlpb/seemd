param([string]$Root, [string]$Sp)
$env:SEEMD_DATA = "$Sp\profile"
$snap = "$Sp\snap19"
$dir = "$Sp\sec"
Remove-Item $snap -Recurse -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $snap | Out-Null # the app also creates it, but a command may be written before it has
Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $dir | Out-Null
Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # test instances only, never the SeeMD you are using
Start-Sleep 1
function Js([string]$code, [int]$wait = 6000) {
  $out = "$snap\cmd-0.out"
  Remove-Item $out -ErrorAction SilentlyContinue
  [IO.File]::WriteAllText("$snap\cmd-0.js", $code, (New-Object Text.UTF8Encoding($false)))
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while (-not (Test-Path $out) -and $sw.ElapsedMilliseconds -lt $wait) { Start-Sleep -Milliseconds 100 }
  if (Test-Path $out) { Start-Sleep -Milliseconds 60; return [IO.File]::ReadAllText($out) } else { return '<no answer>' }
}
function Open([string]$path) { $j = $path.Replace('\', '\\').Replace("'", "\'"); Js "seemdMock.send({t:'open', path:'$j', mode:'replace'}); 1" | Out-Null; Start-Sleep 2 }
$utf8 = New-Object Text.UTF8Encoding($false)
$pic = (Get-ChildItem 'C:\Windows\Web' -Recurse -Include *.jpg, *.png -ErrorAction SilentlyContinue | Select-Object -First 1).FullName
$unc = '\\localhost\' + $pic.Substring(0, 1) + '$' + $pic.Substring(2)
"control picture: $pic | reachable as network path: " + (Test-Path $unc)
$doc = @"
# Prova

## Status

## Toast

## Confirm

<span data-cmd="quit" data-act="closepane" data-fmt="bold" data-pop="more" id="trap">trappola</span>

<img name="querySelector" id="imgtrap" src="x.png" alt="x">

[vai a status](#status)

Locale: <img id="okpic" src="$pic">

Rete: <img id="netpic" src="$unc">

Nota con link[^1].

[^1]: vedi [altro](altro.md) qui.
"@
[IO.File]::WriteAllText("$dir\sicurezza.md", $doc, $utf8)
[IO.File]::WriteAllText("$dir\altro.md", "# Altro documento`n", $utf8)
[IO.File]::WriteAllText("$dir\attivita.md", "---`ntitle: t`ntodo:`n  - [ ] nei metadati`n---`n`n- [ ] primo`n- [ ] secondo`n", $utf8)

$p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`" `"$Root\samples\02-formule-diagrammi-link.md`"")
Start-Sleep 8
"diagrams rendered first    : " + (Js "document.querySelectorAll('article .mermaid svg').length")
Open "$dir\sicurezza.md"
Start-Sleep 1
"data-* stripped            : " + (Js "(function(){ var t = seemdMock.focus().article.querySelector('span[id=trap]'); return t ? JSON.stringify(Object.assign({}, t.dataset)) : 'span missing'; })()")
Js "seemdMock.focus().article.querySelector('span[id=trap]').click(); 1" | Out-Null; Start-Sleep 1
"alive after clicking trap  : " + (-not $p.HasExited) + " | panes=" + (Js "seemdMock.panes().length")
"heading ids                : " + (Js "Array.from(seemdMock.focus().article.querySelectorAll('h2')).map(function(h){ return h.id; }).join(', ')")
"app elements untouched     : " + (Js "['status','toast','confirm'].map(function(i){ var e = document.getElementById(i); return i + '=' + e.tagName + (e.closest('article') ? ' IN DOC' : ''); }).join(' ')")
"name= dropped, querySelector: " + (Js "(function(){ var i = seemdMock.focus().article.querySelector('img[alt=x]'); return 'name=' + i.getAttribute('name') + ' | typeof document.querySelector=' + typeof document.querySelector; })()")
Js "(function(){ var p = seemdMock.focus(); p.scroller.scrollTop = 0; p.article.querySelector('a[href=\'#status\']').click(); return 1; })()" | Out-Null; Start-Sleep 1
"#status link still works   : toast=" + (Js "JSON.stringify(document.getElementById('toast').classList.contains('show') ? document.getElementById('toast').textContent : '')") + " flashed=" + (Js "!!seemdMock.focus().article.querySelector('.flash-target')")
"local picture / network    : " + (Js "(function(){ var a = document.getElementById('okpic'), b = document.getElementById('netpic'); a.loading = b.loading = 'eager'; return 'local natural=' + a.naturalWidth + ' | network natural=' + b.naturalWidth + ' complete=' + b.complete; })()")
"-- footnote preview link"
Js "(function(){ var a = seemdMock.focus().article.querySelector('.footnote-ref a'); a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return 1; })()" | Out-Null; Start-Sleep 0.5
"popup open with link       : " + (Js "(function(){ var f = document.getElementById('fn-pop'); return f.classList.contains('open') + ' ' + !!f.querySelector('a'); })()")
Js "document.getElementById('fn-pop').querySelector('a').click(); 1" | Out-Null; Start-Sleep 2
"after click in popup       : " + (Js "seemdMock.focus().name + ' | page=' + location.pathname")
"-- stray navigation is refused"
Js "setTimeout(function(){ location.href = 'https://app.seemd/altro.md'; }, 50); 1" | Out-Null; Start-Sleep 2
"page still the app         : " + (Js "location.pathname + ' | ' + seemdMock.focus().name")
"-- task line by source line"
Open "$dir\attivita.md"
Js "(function(){ var b = seemdMock.focus().article.querySelectorAll('.task-list-item-checkbox'); b[b.length - 1].click(); return b.length; })()" | Out-Null; Start-Sleep 2
"file after ticking 'secondo': " + ([IO.File]::ReadAllText("$dir\attivita.md").Replace("`n", ' / '))
"-- page process killed"
Open "$dir\altro.md"
$kids = Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -match '--type=renderer' -and $_.CommandLine -match 'SeeMD' }
$browser = (Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.ParentProcessId -eq $p.Id }).ProcessId
$mine = $kids | Where-Object { $browser -contains $_.ParentProcessId }
"renderers found            : " + @($mine).Count
$mine | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep 6
"after the crash            : alive=" + (-not $p.HasExited) + " | " + (Js "seemdMock.focus().name + ' blocks=' + seemdMock.focus().article.children.length")
$p.CloseMainWindow() | Out-Null
[void]$p.WaitForExit(5000)
"closed cleanly             : " + $p.HasExited
if (-not $p.HasExited) { $p.Kill() }
