param([string]$Root, [string]$Sp)
$env:SEEMD_DATA = "$Sp\profile"
$snap = "$Sp\snap18"
$dir = "$Sp\edge"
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
$state = "(function(){ var p = seemdMock.focus(); return (p.name || '(none)') + ' | blocks=' + p.article.children.length + ' | text=' + JSON.stringify((p.article.textContent || '').trim().slice(0, 46)) + ' | toast=' + JSON.stringify(document.getElementById('toast').classList.contains('show') ? document.getElementById('toast').textContent.slice(0, 70) : ''); })()"

# fixtures
[IO.File]::WriteAllText("$dir\vuoto.md", "")
[IO.File]::WriteAllText("$dir\solo-front.md", "---`ntitle: Solo metadati`n---`n")
[IO.File]::WriteAllBytes("$dir\ansi.md", [Text.Encoding]::GetEncoding(1252).GetBytes("# Città`r`n`r`nPerché è così: caffè, già, più.`r`n"))
[IO.File]::WriteAllText("$dir\utf16.md", "# Unicode a 16 bit`r`n`r`nTesto con accenti: àèìòù €`r`n", [Text.Encoding]::Unicode)
[IO.File]::WriteAllText("$dir\utf8bom.md", "# Con BOM`n`nRiga unica`n", (New-Object Text.UTF8Encoding($true)))
$odd = "$dir\nome strano #1 100% (bozza) [v2] & co.md"
[IO.File]::WriteAllText($odd, "# Nome strano`n`n![img](immagine%20uno.svg) e [link](altro%20file.md)`n", (New-Object Text.UTF8Encoding($false)))
[IO.File]::WriteAllText("$dir\immagine uno.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#0a84ff"/></svg>')
[IO.File]::WriteAllText("$dir\altro file.md", "# Altro file`n")
[IO.File]::WriteAllText("$dir\sola-lettura.md", "# Sola lettura`n`n- [ ] attività`n", (New-Object Text.UTF8Encoding($false)))
Set-ItemProperty "$dir\sola-lettura.md" -Name IsReadOnly -Value $true
[IO.File]::WriteAllText("$dir\riga-lunga.md", ("parola " * 60000) + "`n")
[IO.File]::WriteAllBytes("$dir\binario.md", (0..255 | ForEach-Object { [byte]$_ }) * 40)
[IO.File]::WriteAllText("$dir\da-cancellare.md", "# Da cancellare`n")

$p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`" `"$dir\non-esiste.md`"")
Start-Sleep 6
"missing file as argument : alive=" + (-not $p.HasExited) + " | " + (Js $state)
Open "$dir\vuoto.md";       "empty file              : " + (Js $state)
Open "$dir\solo-front.md";  "front matter only       : " + (Js $state)
Open "$dir\ansi.md";        "ANSI (Windows-1252)     : " + (Js $state)
Open "$dir\utf16.md";       "UTF-16                  : " + (Js $state)
Open "$dir\utf8bom.md";     "UTF-8 with BOM          : " + (Js $state)
Open $odd;                  "odd file name           : " + (Js $state)
"   relative image and link: " + (Js "(function(){ var p = seemdMock.focus(), i = p.article.querySelector('img'), a = p.article.querySelector('a'); i.loading = 'eager'; return 'img natural=' + i.naturalWidth + ' complete=' + i.complete + ' | link=' + decodeURIComponent(a.dataset.url.split('/').pop()); })()")
Js "(function(){ seemdMock.focus().article.querySelector('a').click(); return 1; })()" | Out-Null; Start-Sleep 2
"   link followed           : " + (Js $state)
Open "$dir\riga-lunga.md";  "360 KB single line      : " + (Js "(function(){ var p = seemdMock.focus(); return p.name + ' renderMs=' + Math.round(p.renderMs) + ' chars=' + p.article.textContent.length; })()")
Open "$dir\binario.md";     "binary content          : alive=" + (-not $p.HasExited) + " | " + (Js "(function(){ var p = seemdMock.focus(); return p.name + ' blocks=' + p.article.children.length; })()")

"-- UTF-16 and BOM survive an edit"
Open "$dir\utf16.md"
Js "(function(){ var p = seemdMock.focus(); seemdMock.toggleEdit(p); return 1; })()" | Out-Null; Start-Sleep 1.2
Js "(function(){ var p = seemdMock.focus(), ta = p.ed.ta; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); document.execCommand('insertText', false, 'aggiunta ç ñ'); return 1; })()" | Out-Null; Start-Sleep 2.5
$b = [IO.File]::ReadAllBytes("$dir\utf16.md"); "utf16.md: BOM FFFE=" + ($b[0] -eq 0xFF -and $b[1] -eq 0xFE) + " | text ok=" + ([Text.Encoding]::Unicode.GetString($b, 2, $b.Length - 2).Contains('aggiunta ç ñ')) + " | CRLF kept=" + ([Text.Encoding]::Unicode.GetString($b).Contains("`r`n"))
Js "seemdMock.toggleEdit(); 1" | Out-Null; Start-Sleep 1
Open "$dir\ansi.md"
Js "(function(){ var p = seemdMock.focus(); seemdMock.toggleEdit(p); return 1; })()" | Out-Null; Start-Sleep 1.2
Js "(function(){ var p = seemdMock.focus(), ta = p.ed.ta; ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); document.execCommand('insertText', false, 'fine'); return 1; })()" | Out-Null; Start-Sleep 2.5
$b = [IO.File]::ReadAllBytes("$dir\ansi.md"); "ansi.md after edit: UTF-8 BOM=" + ($b[0] -eq 0xEF) + " | accents intact=" + ([Text.Encoding]::UTF8.GetString($b).Contains('Città') -and [Text.Encoding]::UTF8.GetString($b).Contains('caffè'))
Js "seemdMock.toggleEdit(); 1" | Out-Null; Start-Sleep 1

"-- read-only file"
Open "$dir\sola-lettura.md"
Js "(function(){ var b = seemdMock.focus().article.querySelector('.task-list-item-checkbox'); b.click(); return 1; })()" | Out-Null; Start-Sleep 2
"after ticking a box      : " + (Js "(function(){ var p = seemdMock.focus(); return 'dirty=' + p.dirty + ' saving=' + !!p.saving + ' | toast=' + document.getElementById('toast').textContent.slice(0, 80); })()")
"file on disk unchanged   : " + ([IO.File]::ReadAllText("$dir\sola-lettura.md").Contains('- [ ] attività'))
"leftover temp files      : " + ((Get-ChildItem $dir -Force -Filter '*.seemd~').Count)
Js "(function(){ var p = seemdMock.focus(); p.text = p.savedText; p.dirty = false; return 1; })()" | Out-Null

"-- file deleted while open, then recreated"
Open "$dir\da-cancellare.md"
Remove-Item "$dir\da-cancellare.md"; Start-Sleep 1.5
"after delete             : alive=" + (-not $p.HasExited) + " | " + (Js $state)
[IO.File]::WriteAllText("$dir\da-cancellare.md", "# Ricreato`n"); Start-Sleep 2
"after recreate           : " + (Js $state)

$p.CloseMainWindow() | Out-Null
[void]$p.WaitForExit(5000)
"closed cleanly           : " + $p.HasExited
if (-not $p.HasExited) { $p.Kill() }
Set-ItemProperty "$dir\sola-lettura.md" -Name IsReadOnly -Value $false
