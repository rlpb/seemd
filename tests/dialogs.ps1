param([string]$Root, [string]$Sp)
$env:SEEMD_DATA = "$Sp\profile"
$snap = "$Sp\snap3"
Remove-Item $snap -Recurse -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $snap | Out-Null # the app also creates it, but a command may be written before it has
Remove-Item "$Sp\t2" -Recurse -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$Sp\t2" | Out-Null
Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # test instances only, never the SeeMD you are using
Start-Sleep 1
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Wn {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static IntPtr Dialog(uint pid) { IntPtr found = IntPtr.Zero; EnumWindows((h, x) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) { var s = new StringBuilder(64); GetClassName(h, s, 64); if (s.ToString() == "#32770") { found = h; return false; } } return true; }, IntPtr.Zero); return found; }
  public static string Title(IntPtr h) { var s = new StringBuilder(200); GetWindowText(h, s, 200); return s.ToString(); }
  public static void Front(IntPtr h) { keybd_event(0x87, 0, 0, UIntPtr.Zero); keybd_event(0x87, 0, 2, UIntPtr.Zero); SetForegroundWindow(h); }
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
function DialogType([string]$text) {
  $sw = [Diagnostics.Stopwatch]::StartNew(); $h = [IntPtr]::Zero
  while ($h -eq [IntPtr]::Zero -and $sw.ElapsedMilliseconds -lt 6000) { $h = [Wn]::Dialog([uint32]$script:procId); Start-Sleep -Milliseconds 150 }
  if ($h -eq [IntPtr]::Zero) { return 'dialog not found' }
  $title = [Wn]::Title($h)
  [Wn]::Front($h); Start-Sleep -Milliseconds 500
  [System.Windows.Forms.SendKeys]::SendWait($text)
  return "dialog '$title' answered"
}

$p = [Diagnostics.Process]::Start("$Root\dist\SeeMD.exe", "--snapshot-dir=`"$snap`" `"$Root\samples\02-formule-diagrammi-link.md`"")
$script:procId = $p.Id
Start-Sleep 5

"== PDF EXPORT"
Js "seemdMock.CMD.pdf(); 1" | Out-Null
DialogType "$Sp\t2\esportato.pdf{ENTER}"
Start-Sleep 6
Get-ChildItem "$Sp\t2" | ForEach-Object { "{0}  {1:N0} byte" -f $_.Name, $_.Length }
$pdf = "$Sp\t2\esportato.pdf"
if (Test-Path $pdf) { $b = [IO.File]::ReadAllBytes($pdf); "header: " + [Text.Encoding]::ASCII.GetString($b, 0, 8); "pages: " + ([regex]::Matches([Text.Encoding]::ASCII.GetString($b), '/Type\s*/Page[^s]')).Count }

"== NEW DOCUMENT"
Js "seemdMock.CMD.newDoc(); 1" | Out-Null
DialogType "$Sp\t2\Appunti nuovi.md{ENTER}"
Start-Sleep 3
Js "(function(){ var p = seemdMock.focus(); return p.name + ' editing=' + p.editing + ' view=' + p.view + ' panes=' + seemdMock.panes().length + ' text=' + JSON.stringify(p.text.slice(0,60)) + ' activeIsEditor=' + (document.activeElement === (p.ed && p.ed.ta)); })()"
Get-ChildItem "$Sp\t2" | ForEach-Object { "{0}  {1:N0} byte" -f $_.Name, $_.Length }

"== CONTEXT MENU"
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
function MenuNames {
  Start-Sleep -Milliseconds 1200
  $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::MenuItem)
  $items = [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
  $names = ($items | ForEach-Object { $_.Current.Name } | Where-Object { $_ }) -join ' | '
  [System.Windows.Forms.SendKeys]::SendWait("{ESC}")
  return $names
}
$p.Refresh(); [Wn]::Front($p.MainWindowHandle); Start-Sleep -Milliseconds 400
[System.Windows.Forms.SendKeys]::SendWait("+{F10}")
[void](MenuNames)
Js "seemdMock.toggleEdit(); 1" | Out-Null
Start-Sleep 1
[Wn]::Front($p.MainWindowHandle); Start-Sleep -Milliseconds 400
[System.Windows.Forms.SendKeys]::SendWait("+{F10}")
[void](MenuNames); Js "(function(){ var a = document.querySelector('article a[href]'); a.focus(); return 1; })()" | Out-Null; [Wn]::Front($p.MainWindowHandle); Start-Sleep -Milliseconds 400; [System.Windows.Forms.SendKeys]::SendWait("+{F10}"); [void](MenuNames); Get-Content "$snap\debug.log" | Where-Object { $_ -like "menu:*" }
$p.CloseMainWindow() | Out-Null
