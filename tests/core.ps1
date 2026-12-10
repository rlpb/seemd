param([string]$Root, [string]$Sp)
$env:SEEMD_DATA = "$Sp\profile"
$snap = "$Sp\snap4"
Remove-Item $snap -Recurse -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $snap | Out-Null # the app also creates it, but a command may be written before it has
Remove-Item "$Sp\t3" -Recurse -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$Sp\t3" | Out-Null
Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # test instances only, never the SeeMD you are using
Start-Sleep 1
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class Fg3 {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
"@
function Js([string]$code, [int]$wait = 5000) {
  $out = "$snap\cmd-0.out"
  Remove-Item $out -ErrorAction SilentlyContinue
  [IO.File]::WriteAllText("$snap\cmd-0.js", $code, (New-Object Text.UTF8Encoding($false)))
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while (-not (Test-Path $out) -and $sw.ElapsedMilliseconds -lt $wait) { Start-Sleep -Milliseconds 100 }
  if (Test-Path $out) { Start-Sleep -Milliseconds 60; return [IO.File]::ReadAllText($out) } else { return '<no answer>' }
}
function Keys([string]$k) {
  $id = (Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | Select-Object -First 1).ProcessId
  $p = Get-Process -Id $id # the test instance, not a SeeMD the user has open
  [Fg3]::keybd_event(0x87, 0, 0, [UIntPtr]::Zero); [Fg3]::keybd_event(0x87, 0, 2, [UIntPtr]::Zero)
  [void][Fg3]::SetForegroundWindow($p.MainWindowHandle); Start-Sleep -Milliseconds 300
  [System.Windows.Forms.SendKeys]::SendWait($k)
}
# a CRLF copy of the showcase, to edit
$src = [IO.File]::ReadAllText("$Root\samples\01-vetrina-markdown.md").Replace("`r`n", "`n").Replace("`n", "`r`n")
[IO.File]::WriteAllText("$Sp\t3\prova.md", $src, (New-Object Text.UTF8Encoding($false)))
Copy-Item "$Root\samples\assets" "$Sp\t3\assets" -Recurse
Copy-Item "$Root\samples\02-formule-diagrammi-link.md" "$Sp\t3\"

$p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`" `"$Sp\t3\prova.md`"")
Start-Sleep 5
"== RENDER"
Js "(function(){ var p = seemdMock.focus(), a = p.article; return 'blocks=' + a.children.length + ' renderMs=' + Math.round(p.renderMs) + ' footnotes=' + a.querySelectorAll('.footnotes li').length + ' wikilinks=' + a.querySelectorAll('a.wikilink').length + ' callouts=' + a.querySelectorAll('.alert').length + ' details=' + a.querySelectorAll('details.alert').length + ' tasks=' + a.querySelectorAll('.task-list-item-checkbox').length; })()"

"== TASK CHECKBOX IN READ MODE (saves the file)"
Js "(function(){ var b = seemdMock.focus().article.querySelectorAll('.task-list-item-checkbox')[2]; b.click(); return 'checked=' + b.checked; })()"
Start-Sleep 1.5
$t = [IO.File]::ReadAllText("$Sp\t3\prova.md")
"file now has: " + ([regex]::Match($t, '- \[.\] Leggere tutto questo file').Value) + " | CRLF=" + ([regex]::Matches($t, "`r`n")).Count + " bareLF=" + ([regex]::Matches($t, "(?<!`r)`n")).Count

"== EDIT MODE: typing, table Tab, save"
Keys "^e"
Start-Sleep 1.5
[System.Windows.Forms.SendKeys]::SendWait("^{END}{ENTER}{ENTER}| A | B |{ENTER}|---|---|{ENTER}uno{TAB}due{TAB}tre{TAB}quattro")
Start-Sleep 2.5
$t = [IO.File]::ReadAllText("$Sp\t3\prova.md")
"tail of saved file:"; ($t.Substring($t.Length - 110)).Replace("`r", '\r')
Js "(function(){ var p = seemdMock.focus(); return 'dirty=' + p.dirty + ' view=' + p.view + ' hlLines=' + p.ed.hl.children.length + ' taLines=' + p.ed.ta.value.split('\n').length + ' status=' + p.ed.status.textContent; })()"

"== FULL SCREEN"
Keys "{F11}"; Start-Sleep 1.5
Get-Content "$snap\window-0.txt" | Select-Object -Last 2
Js "document.body.className"
Keys "{F11}"; Start-Sleep 1.5
Get-Content "$snap\window-0.txt" | Select-Object -Last 2
Js "document.body.className + ' | panesOpacity=' + getComputedStyle(document.getElementById('panes')).opacity"

"== SECOND INSTANCE -> ASK -> SPLIT, then GRID"
[Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "`"$Sp\t3\02-formule-diagrammi-link.md`"").WaitForExit()
Start-Sleep 1.5
Js "document.getElementById('ask').className"
Keys "1"; Start-Sleep 2.5
Js "(function(){ return seemdMock.panes().map(function(p){ return p.name + (p.el.classList.contains('at-top') ? '[top]' : '') }).join(' + '); })()"
"== CLOSE (Alt+F4)"
Keys "%{F4}"
[void]$p.WaitForExit(5000)
"exited=" + $p.HasExited
