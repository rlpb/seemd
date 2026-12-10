# Smoke test of the built program, with a verdict: exits 0 when every check holds and 1 otherwise.
# The other scripts in this folder print what they observe for a person to read; this one is what CI runs.
#
#   .\tests\smoke.ps1                       uses dist\SeeMD.exe and a throw-away folder under %TEMP%
#   .\tests\smoke.ps1 -Shots <folder>       also keeps the window pictures there
#
# Like every test here it runs SeeMD with SEEMD_DATA set to a throw-away profile, so the real settings are never touched,
# and it closes only the instance it started.
param([string]$Root = (Split-Path $PSScriptRoot -Parent), [string]$Work = (Join-Path $env:TEMP "seemd-smoke-$PID"), [string]$Shots)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $Root 'dist\SeeMD.exe'
if (-not (Test-Path $exe)) { throw 'dist\SeeMD.exe is missing: run build.ps1 first' }
$version = (Get-Content (Join-Path $Root 'VERSION') -TotalCount 1).Trim()

$snap = Join-Path $Work 'snap'
$docs = Join-Path $Work 'docs'
if (Test-Path $Work) { Remove-Item $Work -Recurse -Force }
New-Item -ItemType Directory -Force $snap, $docs | Out-Null
$env:SEEMD_DATA = Join-Path $Work 'profile'

$failures = New-Object System.Collections.Generic.List[string]
function Check([string]$what, [bool]$ok, [string]$seen) {
    if ($ok) { "ok    $what" } else { "FAIL  $what (got: $seen)"; $failures.Add($what) }
}
# Runs a script inside the page through the snapshot hook and returns its result as text.
# WebView2 hands results back as JSON, so a string arrives in quotes; it is decoded here.
function Js([string]$code, [int]$wait = 15000) {
    $out = Join-Path $snap 'cmd-0.out'
    Remove-Item $out -ErrorAction SilentlyContinue
    [IO.File]::WriteAllText((Join-Path $snap 'cmd-0.js'), $code, (New-Object Text.UTF8Encoding($false)))
    $sw = [Diagnostics.Stopwatch]::StartNew()
    while (-not (Test-Path $out) -and $sw.ElapsedMilliseconds -lt $wait) { Start-Sleep -Milliseconds 100 }
    if (-not (Test-Path $out)) { return '<no answer>' }
    Start-Sleep -Milliseconds 60
    $text = [IO.File]::ReadAllText($out).Trim()
    if ($text.Length -ge 2 -and $text.StartsWith('"') -and $text.EndsWith('"')) {
        try { $text = [string]($text | ConvertFrom-Json) } catch { $text = $text.Substring(1, $text.Length - 2) }
    }
    return $text
}
# Waits until a page expression is true, so a slow machine does not fail a check that a fast one passes.
function WaitFor([string]$expr, [int]$seconds = 60) {
    $sw = [Diagnostics.Stopwatch]::StartNew()
    while ($sw.Elapsed.TotalSeconds -lt $seconds) {
        if ((Js "(function(){ try { return !!($expr); } catch (e) { return false; } })()" 5000) -eq 'true') { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

$sample1 = Join-Path $Root 'samples\01-vetrina-markdown.md'
$sample2 = Join-Path $Root 'samples\02-formule-diagrammi-link.md'
$p = [Diagnostics.Process]::Start($exe, "--snapshot-dir=`"$snap`" `"$sample1`"")
try {
    # 1. it starts and lays out the sample document
    Check 'the page answers' (WaitFor 'window.seemdMock && seemdMock.focus() && seemdMock.focus().article.children.length > 0') 'no answer within 60 s'
    $blocks = [int](Js 'seemdMock.focus().article.children.length')
    Check 'the sample document is laid out' ($blocks -ge 100) "$blocks blocks"
    [void](WaitFor "document.getElementById('app-ver').textContent.length > 0" 20)
    $shown = Js "document.getElementById('app-ver').textContent"
    Check 'the program reports the version in VERSION' ($shown -eq "SeeMD $version") $shown

    # 2. formulas and diagrams are drawn
    $j = $sample2.Replace('\', '\\')
    Js "seemdMock.send({t:'open', path:'$j', mode:'replace'}); 1" | Out-Null
    Check 'formulas are drawn (KaTeX)' (WaitFor "seemdMock.focus().article.querySelectorAll('.katex').length > 0") 'no .katex element'
    Check 'diagrams are drawn (Mermaid)' (WaitFor "seemdMock.focus().article.querySelectorAll('.mermaid svg').length > 0") 'no Mermaid svg'

    # 3. a document is content, never code
    $hostile = @'
# Hostile

<span id="status" data-cmd="quit" data-act="closepane">trap</span>

<script>window.__seemdSmoke = 'script ran'</script>

<img src="missing.png" onerror="window.__seemdSmoke = 'handler ran'" alt="x">

<a href="javascript:window.__seemdSmoke='link ran'">link</a>
'@
    $f = Join-Path $docs 'hostile.md'
    [IO.File]::WriteAllText($f, $hostile, (New-Object Text.UTF8Encoding($false)))
    $j = $f.Replace('\', '\\')
    Js "seemdMock.send({t:'open', path:'$j', mode:'replace'}); 1" | Out-Null
    Check 'the hostile document opens' (WaitFor "seemdMock.focus().name === 'hostile.md'") (Js 'seemdMock.focus().name')
    Start-Sleep 2
    $r = Js "(function(){ var a = seemdMock.focus().article; return [a.querySelectorAll('script').length, a.querySelectorAll('[onerror]').length, String(window.__seemdSmoke)].join('|'); })()"
    Check 'scripts and event handlers are removed and never run' ($r -eq '0|0|undefined') $r
    $r = Js "(function(){ var s = seemdMock.focus().article.querySelector('span'); return Object.keys(s.dataset).length + '|' + (document.getElementById('status').closest('article') ? 'in document' : 'app'); })()"
    Check 'data-* attributes are dropped and app ids stay with the app' ($r -eq '0|app') $r
    Js "(function(){ var a = seemdMock.focus().article.querySelector('a'); if (a) a.click(); return 1; })()" | Out-Null
    Start-Sleep 1
    $r = Js 'String(window.__seemdSmoke)'
    Check 'a javascript: link does nothing' ($r -eq 'undefined') $r
    Js "setTimeout(function(){ location.href = 'https://app.seemd/elsewhere.html'; }, 50); 1" | Out-Null
    Start-Sleep 2
    $r = Js 'location.pathname'
    Check 'navigation away from the app is refused' ($r -match 'index\.html$' -or $r -eq '/') $r
} finally {
    # 4. it closes cleanly
    if (-not $p.HasExited) { $p.CloseMainWindow() | Out-Null; [void]$p.WaitForExit(10000) }
    Check 'the window closes cleanly' $p.HasExited 'still running after 10 s'
    if (-not $p.HasExited) { $p.Kill() }
    $env:SEEMD_DATA = $null
}

if ($Shots) {
    New-Item -ItemType Directory -Force $Shots | Out-Null
    Get-ChildItem $snap -Filter '*.png' | Copy-Item -Destination $Shots
}
if ($failures.Count) { "$($failures.Count) check(s) failed"; exit 1 }
'all checks passed'
