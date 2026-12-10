param([string]$Root, [string]$Sp, [string[]]$Shots = @('de', 'ru', 'ar', 'ja', 'hi', 'en'))
# Every language: does each text fit where it is shown? Pictures of the main panels for the languages in -Shots.
$env:SEEMD_DATA = "$Sp\profile"
$snap = "$Sp\snap-langs"
Remove-Item $snap -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $snap | Out-Null # the app also creates it, but a command may be written before it has
Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # test instances only, never the SeeMD you are using
Start-Sleep 1
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class WL {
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
[void][WL]::SetProcessDPIAware()
function Js([string]$code, [int]$wait = 8000) {
  $o = "$snap\cmd-0.out"
  Remove-Item $o -ErrorAction SilentlyContinue
  [IO.File]::WriteAllText("$snap\cmd-0.js", $code, (New-Object Text.UTF8Encoding($false)))
  $sw = [Diagnostics.Stopwatch]::StartNew()
  while (-not (Test-Path $o) -and $sw.ElapsedMilliseconds -lt $wait) { Start-Sleep -Milliseconds 80 }
  if (Test-Path $o) { Start-Sleep -Milliseconds 50; return [IO.File]::ReadAllText($o) } else { return '<no answer>' }
}
function Run([string]$code, [double]$wait = 0.5) { Js "(function(){ $code; return 1; })()" | Out-Null; Start-Sleep $wait }
function Still([string]$name) {
  Js "seemdMock.send({ t: 'dbg', burst: '$name', n: '1' }); 1" | Out-Null; Start-Sleep 0.8
  Get-ChildItem $snap -Filter "$name-00-*.png" | ForEach-Object { Move-Item $_.FullName "$snap\$name.png" -Force }
}
# Texts cut off inside their box, or boxes that leave the window.
$fit = @'
(function(){
  var out = [];
  document.querySelectorAll('.pop.open, .overlay.open .sheet, #bar .caps, #title, #welcome, #find.open, .fmt, #toc .side-tabs, .dz-row').forEach(function(box){
    var br = box.getBoundingClientRect();
    if (!br.width || getComputedStyle(box).visibility === 'hidden') return;
    var name = box.id || box.className.split(' ')[0];
    if (br.right > innerWidth + 1 || br.left < -1 || br.bottom > innerHeight + 1 || br.top < -1) out.push(name + ' leaves the window');
    box.querySelectorAll('button, span, kbd, dt, dd, small, b, label, h1, p, .sheet-title').forEach(function(e){
      var r = e.getBoundingClientRect(), cs = getComputedStyle(e);
      if (!r.width || cs.visibility === 'hidden' || cs.display === 'none' || !e.textContent.trim() || e.id === 'title-name') return; // a long file name is shortened with an ellipsis on purpose
      var cut = e.scrollWidth > e.clientWidth + 1 && cs.overflow !== 'visible' && e.children.length === 0;
      var outside = r.right > br.right + 2 || r.left < br.left - 2;
      if (cut || outside) out.push(name + (cut ? ' cut: ' : ' outside: ') + e.textContent.trim().slice(0, 28));
    });
  });
  return out.length ? out.join(' | ') : 'ok';
})()
'@
$p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`" `"$Root\samples\01-vetrina-markdown.md`"")
Start-Sleep 7
$h = [WL]::Win([uint32]$p.Id)
Run "document.querySelector('.themes [data-theme=light]').click(); document.body.classList.add('chrome'); setInterval(function(){ document.body.classList.add('chrome'); }, 150)" 1.2
$codes = 'it', 'en', 'es', 'fr', 'de', 'pt', 'nl', 'pl', 'tr', 'ru', 'ar', 'hi', 'zh-Hans', 'zh-Hant', 'ja', 'ko'
foreach ($c in $codes) {
  [void][WL]::MoveWindow($h, 120, 30, 1150, 880, $true); Start-Sleep 0.5
  Run "document.body.click(); seemdMock.send({ t: 'lang', v: '$c' })" 1.6
  $got = Js "document.documentElement.lang + '/' + (window.__probe = document.querySelector('[data-cmd=find]').title)"
  $res = @()
  $shot = $Shots -contains $c
  Run "document.querySelector('.tools [data-pop=more]').click()" 0.5
  $r = Js $fit; if ($r -ne '"ok"') { $res += "menu: $r" }; if ($shot) { Still "$c-1-menu" }
  Run "seemdMock.CMD.language()" 0.5
  $r = Js $fit; if ($r -ne '"ok"') { $res += "language: $r" }
  Run "document.querySelector('.tools [data-pop=appearance]').click()" 0.5
  $r = Js $fit; if ($r -ne '"ok"') { $res += "appearance: $r" }; if ($shot) { Still "$c-2-appearance" }
  Run "document.body.click(); seemdMock.CMD.shortcuts()" 0.5
  $r = Js $fit; if ($r -ne '"ok"') { $res += "shortcuts: $r" }; if ($shot) { Still "$c-3-shortcuts" }
  Run "document.getElementById('keys').classList.remove('open'); seemdMock.receive({ t: 'ask', path: 'C:\\\\x\\\\Relazione finale.md', name: 'Relazione finale.md' })" 0.5
  $r = Js $fit; if ($r -ne '"ok"') { $res += "ask: $r" }; if ($shot) { Still "$c-4-ask" }
  Run "document.getElementById('ask').classList.remove('open'); seemdMock.CMD.find(); document.body.classList.add('find-ed')" 0.5
  $r = Js $fit; if ($r -ne '"ok"') { $res += "find: $r" }
  Run "document.body.classList.remove('find-ed'); seemdMock.CMD.find(); seemdMock.toggleEdit()" 1.2
  Run "seemdMock.focus().el.querySelector('[data-pop=insert]').click()" 0.4
  $r = Js $fit; if ($r -ne '"ok"') { $res += "edit: $r" }; if ($shot) { Still "$c-5-edit" }
  [void][WL]::MoveWindow($h, 120, 30, 430, 880, $true); Start-Sleep 0.9
  Run "document.body.click()" 0.3
  $r = Js $fit; if ($r -ne '"ok"') { $res += "narrow edit: $r" }
  Run "seemdMock.toggleEdit()" 0.9
  Run "document.querySelector('.tools [data-pop=more]').click()" 0.5
  $r = Js $fit; if ($r -ne '"ok"') { $res += "narrow menu: $r" }
  Run "document.body.click()" 0.2
  ("{0,-8} {1}  {2}" -f $c, $got, $(if ($res.Count) { $res -join ' || ' } else { 'all fit' }))
}
Run "seemdMock.send({ t: 'lang', v: '' })" 1
$p.CloseMainWindow() | Out-Null
[void]$p.WaitForExit(4000)
if (-not $p.HasExited) { $p.Kill() }
