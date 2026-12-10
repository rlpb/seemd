param([string]$Root, [string]$Sp)
$env:SEEMD_DATA = "$Sp\profile"
$snap = "$Sp\snap21"
$dir = "$Sp\sec"
Remove-Item $snap -Recurse -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $snap | Out-Null # the app also creates it, but a command may be written before it has
Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # test instances only, never the SeeMD you are using
Start-Sleep 1
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class W10 {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int ht, bool repaint);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static IntPtr Win(uint pid) { IntPtr f = IntPtr.Zero; EnumWindows((h, x) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) { var s = new StringBuilder(200); GetWindowText(h, s, 200); if (s.ToString().Contains("SeeMD")) { f = h; return false; } } return true; }, IntPtr.Zero); return f; }
}
"@
[void][W10]::SetProcessDPIAware()
function Js([string]$code, [int]$wait = 6000) {
  $out = "$snap\cmd-0.out"
  Remove-Item $out -ErrorAction SilentlyContinue
  [IO.File]::WriteAllText("$snap\cmd-0.js", $code, (New-Object Text.UTF8Encoding($false)))
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while (-not (Test-Path $out) -and $sw.ElapsedMilliseconds -lt $wait) { Start-Sleep -Milliseconds 100 }
  if (Test-Path $out) { Start-Sleep -Milliseconds 60; return [IO.File]::ReadAllText($out) } else { return '<no answer>' }
}
"power: " + $(if ((Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue).BatteryStatus -eq 2) { 'mains' } else { 'battery' })
$pic = (Get-ChildItem 'C:\Windows\Web' -Recurse -Include *.jpg, *.png -ErrorAction SilentlyContinue | Select-Object -First 1).FullName
$unc = '//localhost/' + $pic.Substring(0, 1) + '$' + $pic.Substring(2).Replace('\', '/')
[IO.File]::WriteAllText("$dir\immagini.md", "# Immagini`n`n![locale]($($pic.Replace('\', '/')))`n`n![rete]($unc)`n", (New-Object Text.UTF8Encoding($false)))
$p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`" `"$dir\immagini.md`"")
Start-Sleep 7
"pictures: " + (Js "Array.from(seemdMock.focus().article.querySelectorAll('img')).map(function(i){ return i.alt + ' natural=' + i.naturalWidth + ' complete=' + i.complete; }).join(' | ')")
$h = [W10]::Win([uint32]$p.Id)
[void][W10]::MoveWindow($h, 150, 40, 760, 900, $true); Start-Sleep 1
$j = "$Root\samples\01-vetrina-markdown.md".Replace('\', '\\')
Js "seemdMock.send({t:'open', path:'$j', mode:'replace'}); 1" | Out-Null; Start-Sleep 3
Js "localStorage.removeItem('seemd.view'); seemdMock.setZoom(seemdMock.focus(), 17); 1" | Out-Null
Start-Sleep 1
# One pinch: fine-grained Ctrl+wheel events at the pointer, then nothing. Every frame is recorded until well after the gesture closed.
$gesture = @'
(function(){
  var p = seemdMock.focus(), sc = p.scroller, sr = sc.getBoundingClientRect();
  var para = document.getElementById('paragrafi-e-a-capo').nextElementSibling.nextElementSibling.nextElementSibling.nextElementSibling;
  sc.scrollTop += para.getBoundingClientRect().top - sr.top - 300;
  var y = sr.top + 330, x = sr.left + sr.width / 2;
  var under = document.elementFromPoint(x, y), blk = under; while (blk && blk.parentElement !== p.article) blk = blk.parentElement;
  var frac = function(){ var r = blk.getBoundingClientRect(); return ((y - r.top) / r.height).toFixed(3); };
  var lh = function(){ return Math.round(para.getBoundingClientRect().height / parseFloat(getComputedStyle(para).lineHeight) / parseFloat(getComputedStyle(p.el).getPropertyValue('--z'))); };
  var snap = function(){ return { z: getComputedStyle(p.el).getPropertyValue('--z'), lines: lh(), paraTop: +para.getBoundingClientRect().top.toFixed(1), under: frac(), open: !!p.zg, frozen: p.zg ? p.zg.frozen.length : 0 }; };
  var log = { block: blk.textContent.slice(0, 22), start: snap(), frames: [], gaps: [] };
  var n = 0, dir = DIR, last = 0, sending = true;
  var send = function(){ under.dispatchEvent(new WheelEvent('wheel', { deltaY: dir * 2.5, ctrlKey: true, bubbles: true, cancelable: true, clientX: x, clientY: y })); if (++n >= 24) { sending = false; log.lastEvent = snap(); } else setTimeout(send, 16); };
  var tick = function(t){ if (last && (sending || p.zg)) log.gaps.push(Math.round(t - last)); last = t; var s = snap(); if (!sending) log.frames.push(s); if (log.frames.length < 60) requestAnimationFrame(tick); else { log.end = snap(); log.saved = (JSON.parse(localStorage.getItem('seemd.view') || '{}')[p.path.toLowerCase()] || {}).s; window.__z = log; } };
  requestAnimationFrame(tick); send();
  return 'started';
})()
'@
$report = @'
(function(){
  var l = window.__z; if (!l) return 'not finished';
  var open = l.frames.filter(function(f){ return f.open; }), closed = l.frames.filter(function(f){ return !f.open; });
  var lastOpen = open[open.length - 1] || l.lastEvent, firstClosed = closed[0], g = l.gaps.slice().sort(function(a, b){ return a - b; });
  var reflow = []; l.frames.concat([l.end]).forEach(function(f){ if (reflow[reflow.length - 1] !== f.lines) reflow.push(f.lines); });
  return JSON.stringify({ block: l.block, start: l.start.z + ' lines=' + l.start.lines + ' under=' + l.start.under, frozenBlocks: l.lastEvent.frozen,
    lastFrameOfGesture: lastOpen.z + ' lines=' + lastOpen.lines + ' paraTop=' + lastOpen.paraTop + ' under=' + lastOpen.under,
    firstFrameAfter: firstClosed ? firstClosed.z + ' lines=' + firstClosed.lines + ' paraTop=' + firstClosed.paraTop + ' under=' + firstClosed.under : 'none recorded',
    end: l.end.z + ' lines=' + l.end.lines + ' paraTop=' + l.end.paraTop + ' under=' + l.end.under,
    jumpAtStopPx: firstClosed ? +(firstClosed.paraTop - lastOpen.paraTop).toFixed(1) : null, driftAfterPx: firstClosed ? +(l.end.paraTop - firstClosed.paraTop).toFixed(1) : null,
    lineCountsSeen: l.start.lines + ' > ' + reflow.join(' > '), frameGapMs: 'median ' + g[g.length >> 1] + ', worst ' + g[g.length - 1] + ', frames ' + g.length, saved: l.saved });
})()
'@
foreach ($d in @(@('PINCH OUT (zoom in)', '-1'), @('PINCH IN (zoom out)', '1'), @('PINCH IN again (towards the minimum)', '1'), @('PINCH IN at the minimum', '1'))) {
  "== " + $d[0]
  Js "window.__z = null; 1" | Out-Null
  Js ($gesture.Replace('DIR', $d[1])) | Out-Null
  Start-Sleep 4
  Js $report
}
Js "seemdMock.setZoom(seemdMock.focus(), 17); 1" | Out-Null
$p.CloseMainWindow() | Out-Null
[void]$p.WaitForExit(4000)
if (-not $p.HasExited) { $p.Kill() }
