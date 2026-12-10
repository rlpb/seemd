# End-to-end tests of the built program (dist\SeeMD.exe). Each script starts the real app with a throw-away
# settings profile (SEEMD_DATA), drives the page through the snapshot hook and prints what it finds; read the
# output: a line says what was expected. Nothing outside the work folder and dist\web\i18n\en.json (restored) is touched.
#
#   .\tests\run.ps1                 the tests that need no keyboard
#   .\tests\run.ps1 -Keys           also the two that type keys (do not touch the PC meanwhile)
#   .\tests\run.ps1 -Only zoom      one test by name
#   .\tests\run.ps1 -Gallery        pictures of every state and animation into <work>\gallery (about 15 minutes)
param([switch]$Keys, [switch]$Gallery, [string]$Only, [string]$Work = (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Temp\seemd-tests'))
$ErrorActionPreference = 'Continue'
$root = Split-Path $PSScriptRoot -Parent
if (-not (Test-Path "$root\dist\SeeMD.exe")) { throw 'dist\SeeMD.exe is missing: run build.ps1 first' }
New-Item -ItemType Directory -Force $Work | Out-Null
# The tests that type keys send this path to a dialog, and SendKeys reads '~' as Enter: a short 8.3 path (one with a NAME~1 folder in it,
# which is what %TEMP% often is) would break them. Hence the default above, built from the long profile path.
if ($Work -match '~') { Write-Warning "the work folder contains '~': the tests that type keys (-Keys) will fail; pass -Work with a long path" }
$tests = @('layout', 'edge-cases', 'security', 'zoom', 'behaviour', 'languages-default', 'languages-fit')
if ($Keys) { $tests = @('core', 'dialogs') + $tests }
if ($Gallery) { $tests = @('gallery-reading', 'gallery-editing-motion') }
if ($Only) { $tests = @($Only) }
foreach ($t in $tests) {
  "===== $t"
  & (Join-Path $PSScriptRoot "$t.ps1") -Root $root -Sp $Work 2>&1 | Out-String -Width 1200
}
$env:SEEMD_DATA = $null; $env:SEEMD_UI_CULTURE = $null; $env:SEEMD_TRACE = $null
Get-CimInstance Win32_Process -Filter "Name='SeeMD.exe'" | Where-Object { $_.CommandLine -match '--snapshot-dir' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } # test instances only, never the SeeMD you are using
"work folder: $Work"
