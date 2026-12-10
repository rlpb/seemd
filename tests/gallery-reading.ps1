param([string]$Root, [string]$Sp, [string]$Out = 'gallery')
$env:SEEMD_DATA = "$Sp\profile"
$snap = "$Sp\$Out"
Remove-Item $snap -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $snap | Out-Null # the app also creates it, but a command may be written before it has
Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # test instances only, never the SeeMD you are using
Start-Sleep 1
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class WG {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int ht, bool repaint);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static IntPtr Win(uint pid) { IntPtr f = IntPtr.Zero; EnumWindows((h, x) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) { var s = new StringBuilder(200); GetWindowText(h, s, 200); if (s.ToString().Contains("SeeMD")) { f = h; return false; } } return true; }, IntPtr.Zero); return f; }
}
"@ -ErrorAction SilentlyContinue
[void][WG]::SetProcessDPIAware()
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
  if ($p.HasExited) { throw "SeeMD is no longer running (at $name)" }
  Js "seemdMock.send({ t: 'dbg', burst: '$name', n: '1' }); 1" | Out-Null; Start-Sleep 0.7
  Get-ChildItem $snap -Filter "$name-00-*.png" | ForEach-Object { Move-Item $_.FullName "$snap\$name.png" -Force }
}
function Anim([string]$name, [string]$action, [int]$n = 10) {
  Js "(function(){ seemdMock.send({ t: 'dbg', burst: '$name', n: '$n' }); setTimeout(function(){ $action }, 60); return 1; })()" | Out-Null; Start-Sleep 3.2
}
function Open([string]$path, [string]$mode = 'replace', [double]$wait = 2.5) { $j = $path.Replace('\', '\\'); Run "seemdMock.send({t:'open', path:'$j', mode:'$mode'})" $wait }
$chromeOn = "clearInterval(window.__keep); window.__keep = setInterval(function(){ document.body.classList.add('chrome'); }, 120); document.body.classList.add('chrome')"
$chromeOff = "clearInterval(window.__keep); document.body.classList.remove('chrome')"
$s1 = "$Root\samples\01-vetrina-markdown.md"; $s2 = "$Root\samples\02-formule-diagrammi-link.md"; $rd = "$Root\README.md"
function Theme([string]$t) { Run "document.querySelector('.themes [data-theme=$t]').click()" 1.6 }
function Scroll([double]$f) { Run "var p = seemdMock.focus(); p.scroller.scrollTop = (p.scroller.scrollHeight - p.scroller.clientHeight) * $f" 0.5 }

# ---- welcome
$p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`"")
Start-Sleep 6
$h = [WG]::Win([uint32]$p.Id)
[void][WG]::MoveWindow($h, 120, 30, 1150, 880, $true); Start-Sleep 1
Run "localStorage.removeItem('seemd.view'); localStorage.removeItem('seemd.pos')" 0.2
Theme 'light'
Run $chromeOn 0.5
Still '01-welcome'

# ---- reading, light
Open $s1
Run "seemdMock.setZoom(seemdMock.focus(), 17); seemdMock.focus().scroller.scrollTop = 0" 0.6
Still '02-read-top-chrome'
Run $chromeOff 0.8
Still '03-read-top-no-chrome'
$i = 4
foreach ($f in 0.09, 0.18, 0.27, 0.36, 0.45, 0.54, 0.63, 0.72, 0.81, 0.9, 1) { Scroll $f; Still ('{0:00}-read-light-{1:000}' -f $i, [int]($f * 100)); $i++ }
# ---- dark and sepia
Theme 'dark'
foreach ($f in 0, 0.18, 0.36, 0.54, 0.72) { Scroll $f; Still ('{0:00}-read-dark-{1:000}' -f $i, [int]($f * 100)); $i++ }
Theme 'sepia'
foreach ($f in 0.09, 0.45) { Scroll $f; Still ('{0:00}-read-sepia-{1:000}' -f $i, [int]($f * 100)); $i++ }
# ---- formulas and diagrams
Theme 'light'
Open $s2
foreach ($f in 0, 0.3, 0.6, 0.95) { Scroll $f; Still ('{0:00}-formulas-light-{1:000}' -f $i, [int]($f * 100)); $i++ }
Theme 'dark'
foreach ($f in 0.3, 0.6) { Scroll $f; Still ('{0:00}-formulas-dark-{1:000}' -f $i, [int]($f * 100)); $i++ }
Theme 'light'

# ---- chrome: sidebar, panels, find, overlays
Open $s1
Run $chromeOn 0.4
Scroll 0.2
Run "document.querySelector('[data-cmd=toc]').click()" 1
Still '40-sidebar-toc'
Run "document.querySelector('#toc [data-side=files]').click()" 1
Still '41-sidebar-files'
Run "document.querySelector('#toc [data-side=toc]').click(); document.querySelector('[data-cmd=toc]').click()" 1
Run "document.querySelector('.tools [data-pop=appearance]').click()" 0.8
Still '42-panel-appearance'
Run "document.querySelector('.tools [data-pop=more]').click()" 0.8
Still '43-menu-more'
Run "document.body.click(); seemdMock.CMD.find(); var i = document.getElementById('find-input'); i.value = 'markdown'; i.dispatchEvent(new Event('input', { bubbles: true }))" 1.2
Still '44-find'
Run "seemdMock.CMD.find(); seemdMock.CMD.shortcuts()" 0.9
Still '45-shortcuts'
Run "document.getElementById('keys').classList.remove('open'); seemdMock.receive({ t: 'ask', path: 'C:\\\\Documenti\\\\Relazione finale.md', name: 'Relazione finale.md' })" 0.9
Still '46-ask-how-to-open'
Run "document.getElementById('ask').classList.remove('open'); var a = seemdMock.focus().article.querySelector('.footnote-ref a'); a.scrollIntoView({ block: 'center' }); setTimeout(function(){ a.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); }, 200)" 1
Still '47-footnote-preview'
Run "document.getElementById('fn-pop').classList.remove('open'); var im = seemdMock.focus().article.querySelector('img'); im.scrollIntoView({ block: 'center' }); setTimeout(function(){ im.click(); }, 300)" 1.4
Still '48-lightbox'
Run "document.getElementById('lightbox').classList.remove('open'); seemdMock.CMD.resetAsk(); var l = seemdMock.focus().article.querySelector('a.ext') || seemdMock.focus().article.querySelector('a[href]'); l.scrollIntoView({ block: 'center' }); setTimeout(function(){ l.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); }, 200)" 0.9
Still '49-toast-and-link-status'

# ---- several documents
Run "document.body.click()" 0.3
Open $s2 'split'
Still '50-two-documents'
Open $rd 'split'
Still '51-three-documents'
Run $chromeOff 0.8
Still '52-three-documents-no-chrome'
Run $chromeOn 0.3
Run "seemdMock.CMD.orient()" 1.2
Still '53-three-documents-rotated'
Run "var ps = seemdMock.panes().slice(1); ps.forEach(function(x){ seemdMock.removePane(x); }); seemdMock.layout()" 1

# ---- editing
Open $rd
Run "seemdMock.toggleEdit()" 1.5
Still '60-edit-both'
Run "seemdMock.focus().el.querySelector('[data-view=source]').click()" 1
Still '61-edit-source'
Run "seemdMock.focus().el.querySelector('[data-pop=insert]').click()" 0.8
Still '62-edit-insert-menu'
Run "document.body.click(); seemdMock.focus().el.querySelector('[data-pop=save]').click()" 0.8
Still '63-edit-save-menu'
Run "document.body.click(); seemdMock.focus().el.querySelector('[data-view=both]').click()" 1
Theme 'dark'
Still '64-edit-both-dark'
Theme 'light'
[void][WG]::MoveWindow($h, 120, 30, 520, 880, $true); Start-Sleep 1.2
Still '65-edit-narrow'
Run "seemdMock.toggleEdit()" 1.2
Still '66-read-narrow'
Run "document.querySelector('.tools [data-pop=more]').click()" 0.8
Still '67-narrow-menu'
Run "document.body.click()" 0.3
[void][WG]::MoveWindow($h, 0, 0, 1920, 1040, $true); Start-Sleep 1.2
Open $s1
Scroll 0.3
Still '70-wide-column'
Run "document.querySelector('.tools [data-pop=appearance]').click()" 0.6
Run "document.querySelector('[data-pref=width] [data-val=wide]').click(); document.body.click()" 0.9
Still '71-wide-ampia'
Run "document.querySelector('.tools [data-pop=appearance]').click()" 0.6
Run "document.querySelector('[data-pref=width] [data-val=full]').click(); document.body.click()" 0.9
Still '72-wide-adatta'
Run "document.querySelector('.tools [data-pop=appearance]').click()" 0.6
Run "document.querySelector('[data-pref=width] [data-val=normal]').click(); document.querySelector('[data-pref=font] [data-val=serif]').click(); document.body.click()" 0.9
[void][WG]::MoveWindow($h, 120, 30, 1150, 880, $true); Start-Sleep 1.2
Scroll 0.09
Still '73-serif'
Run "document.querySelector('.tools [data-pop=appearance]').click()" 0.6
Run "document.querySelector('[data-pref=font] [data-val=sans]').click(); document.body.click()" 0.8

# ---- animations, frame by frame (action starts about 60 ms after frame 00)
Scroll 0.2
Anim 'a1-sidebar-open' "document.querySelector('[data-cmd=toc]').click();"
Anim 'a2-sidebar-close' "document.querySelector('[data-cmd=toc]').click();"
Anim 'a3-panel-open' "document.querySelector('.tools [data-pop=appearance]').click();"
Anim 'a4-theme-dark' "document.querySelector('.themes [data-theme=dark]').click();" 12
Anim 'a5-theme-light' "document.querySelector('.themes [data-theme=light]').click();" 12
Run "document.body.click()" 0.3
Anim 'a6-edit-on' "seemdMock.toggleEdit();"
Anim 'a7-edit-off' "seemdMock.toggleEdit();"
$j2 = $s2.Replace('\', '\\'); $j3 = $rd.Replace('\', '\\')
Anim 'a8-open-beside' "seemdMock.send({t:'open', path:'$j2', mode:'split'});" 12
Anim 'a9-replace-document' "seemdMock.send({t:'open', path:'$j3', mode:'replace'});" 12
Anim 'b1-close-document' "document.querySelector('.pane.focused [data-act=closepane]').click();"
Anim 'b2-fullscreen-on' "seemdMock.CMD.fs();" 14
Anim 'b3-fullscreen-off' "seemdMock.CMD.fs();" 14
Anim 'b4-zoom-key' "seemdMock.CMD.bigger(); setTimeout(function(){ seemdMock.CMD.bigger(); }, 200);"
Run "seemdMock.setZoom(seemdMock.focus(), 17)" 0.5
Theme 'auto'
$p.CloseMainWindow() | Out-Null
[void]$p.WaitForExit(4000)
if (-not $p.HasExited) { $p.Kill() }
Remove-Item "$snap\window-*.png", "$snap\window-*.txt", "$snap\cmd-0.*", "$snap\debug.log" -ErrorAction SilentlyContinue
"stills: " + @(Get-ChildItem $snap -Filter '*.png' | Where-Object { $_.Name -notmatch 'ms\.png$' }).Count + " | animation frames: " + @(Get-ChildItem $snap -Filter '*ms.png').Count
