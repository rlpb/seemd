param([string]$Root, [string]$Sp)
$env:SEEMD_DATA = "$Sp\profile"
$snap = "$Sp\snap5"
Remove-Item $snap -Recurse -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $snap | Out-Null # the app also creates it, but a command may be written before it has
Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # test instances only, never the SeeMD you are using
Start-Sleep 1
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class W4 {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int ht, bool repaint);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  public static List<IntPtr> Wins(uint pid) { var l = new List<IntPtr>(); EnumWindows((h, x) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) { var s = new StringBuilder(200); GetWindowText(h, s, 200); if (s.ToString().Contains("SeeMD")) l.Add(h); } return true; }, IntPtr.Zero); return l; }
  public static string Title(IntPtr h) { var s = new StringBuilder(200); GetWindowText(h, s, 200); return s.ToString(); }
}
"@
[void][W4]::SetProcessDPIAware()
function Js([string]$code, [int]$n = 0, [int]$wait = 5000) {
  $out = "$snap\cmd-$n.out"
  Remove-Item $out -ErrorAction SilentlyContinue
  [IO.File]::WriteAllText("$snap\cmd-$n.js", $code, (New-Object Text.UTF8Encoding($false)))
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while (-not (Test-Path $out) -and $sw.ElapsedMilliseconds -lt $wait) { Start-Sleep -Milliseconds 100 }
  if (Test-Path $out) { Start-Sleep -Milliseconds 60; return [IO.File]::ReadAllText($out) } else { return '<no answer>' }
}
$f1 = "$Root\samples\01-vetrina-markdown.md"; $f2 = "$Root\samples\02-formule-diagrammi-link.md"
$j2 = $f2.Replace('\', '\\')
$p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`" `"$f1`"")
Start-Sleep 5
Js "localStorage.removeItem('seemd.view'); localStorage.removeItem('seemd.pos'); seemdMock.send({t:'open', path:'$j2', mode:'split'}); 1" | Out-Null
Start-Sleep 3
$h = ([W4]::Wins([uint32]$p.Id))[0]
[void][W4]::MoveWindow($h, 200, 60, 1500, 900, $true)
Start-Sleep 1.5
"== ZOOM PER DOCUMENT (two panes, wide window)"
Js "(function(){ var ps = seemdMock.panes(); for (var i = 0; i < 4; i++) seemdMock.zoomBy(1, ps[1]); seemdMock.zoomBy(-2, ps[0]); document.body.classList.add('chrome'); window.__keep = setInterval(function(){ document.body.classList.add('chrome'); }, 150); document.querySelector('[data-pop=appearance]').click(); return ps.map(function(p){ return p.name + '=' + getComputedStyle(p.article).fontSize + '/' + p.el.dataset.width; }).join(' | ') + ' | default=' + getComputedStyle(document.documentElement).getPropertyValue('--fs') + ' | panel=' + document.getElementById('size-val').textContent + ' | ' + document.getElementById('scope-label').textContent; })()"
Start-Sleep 1.5
Copy-Item "$snap\window-0.png" "$Sp\z-wide.png" -Force

"== SECOND WINDOW IS INDEPENDENT, THEME IS SHARED"
Js "document.querySelector('[data-pop=appearance]').click(); seemdMock.send({t:'open', path:'$j2', mode:'window'}); 1" | Out-Null
Start-Sleep 4
"windows: " + (([W4]::Wins([uint32]$p.Id) | ForEach-Object { [W4]::Title($_) }) -join ' || ')
Js "(function(){ var p = seemdMock.focus(); var s0 = getComputedStyle(p.article).fontSize; seemdMock.zoomBy(3, p); return 'window1 opened at ' + s0 + ' (remembered from the other window), now ' + getComputedStyle(p.article).fontSize; })()" 1
Js "(function(){ return 'window0 still: ' + seemdMock.panes().map(function(p){ return getComputedStyle(p.article).fontSize; }).join(' | '); })()" 0
Js "document.querySelector('#pop-appearance [data-theme=dark]').click(); 1" 0 | Out-Null
Start-Sleep 1.5
"theme window0=" + (Js "document.documentElement.dataset.theme" 0) + " window1=" + (Js "document.documentElement.dataset.theme" 1)
Js "document.querySelector('#pop-appearance [data-theme=light]').click(); 1" 0 | Out-Null
Start-Sleep 1
Js "seemdMock.CMD.close(); 1" 1 | Out-Null
Start-Sleep 1.5

"== NARROW WINDOW (minimum size)"
[void][W4]::MoveWindow($h, 200, 60, 300, 760, $true)
Start-Sleep 1.5
$r = New-Object W4+RECT; [void][W4]::GetWindowRect($h, [ref]$r)
"asked 300 px wide, window is " + ($r.R - $r.L) + " x " + ($r.B - $r.T) + " physical px"
Js "(function(){ var bar = document.getElementById('bar'); var vis = [].slice.call(bar.querySelectorAll('.ib')).filter(function(b){ return b.offsetParent; }).map(function(b){ return b.dataset.cmd || b.dataset.pop; }); var t = bar.querySelector('.tools').getBoundingClientRect(), w = bar.querySelector('.wc').getBoundingClientRect(); return 'css width=' + innerWidth + ' | visible=' + vis.join(',') + ' | moved to menu=[' + bar.dataset.ovf + '] | title hidden=' + document.getElementById('title').classList.contains('ovf') + ' | tools ' + Math.round(t.left) + '-' + Math.round(t.right) + ' wc ' + Math.round(w.left) + '-' + Math.round(w.right) + ' | page overflow=' + (document.documentElement.scrollWidth > innerWidth) + ' | panes=' + seemdMock.panes().map(function(p){ return Math.round(p.el.getBoundingClientRect().width) + 'x' + Math.round(p.el.getBoundingClientRect().height); }).join(','); })()"
Start-Sleep 1
Copy-Item "$snap\window-0.png" "$Sp\z-narrow.png" -Force

"== NARROW + EDIT MODE"
Js "seemdMock.toggleEdit(); 1" | Out-Null
Start-Sleep 1.5
Js "(function(){ var p = seemdMock.focus(), f = p.ed.fmt; var vis = [].slice.call(f.children).filter(function(c){ return c.offsetParent && !c.classList.contains('sep'); }).map(function(c){ return c.dataset.fmt || c.dataset.pop || c.className; }); return p.name + ' view=' + p.view + ' | bar fits=' + (f.scrollWidth <= f.clientWidth + 1) + ' | visible=' + vis.join(',') + ' | in + menu=' + (p.fmtOvf || []).join(','); })()"
Start-Sleep 1
Copy-Item "$snap\window-0.png" "$Sp\z-narrow-edit.png" -Force
Js "seemdMock.toggleEdit(); 1" | Out-Null

"== MEDIUM WINDOW, FIND BAR"
[void][W4]::MoveWindow($h, 200, 60, 620, 760, $true)
Start-Sleep 1.2
Js "(function(){ seemdMock.CMD.find(); var f = document.getElementById('find').getBoundingClientRect(); return 'css width=' + innerWidth + ' find ' + Math.round(f.left) + '-' + Math.round(f.right); })()"
Start-Sleep 1
Copy-Item "$snap\window-0.png" "$Sp\z-medium.png" -Force
$p.CloseMainWindow() | Out-Null
