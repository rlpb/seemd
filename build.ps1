# Builds SeeMD into .\dist using the C# compiler that ships with Windows (.NET Framework 4.x).
# Prerequisites (already fetched into build\deps): npm packages pinned in build\deps\package.json,
# Microsoft.Web.WebView2 NuGet package extracted in build\deps\wv2.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$deps = Join-Path $root 'build\deps'
$nm = Join-Path $deps 'node_modules'
$wv2 = Join-Path $deps 'wv2'
$web = Join-Path $root 'web'
$vendor = Join-Path $web 'vendor'
$dist = Join-Path $root 'dist'
$version = (Get-Content (Join-Path $root 'VERSION') -TotalCount 1).Trim()
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw "VERSION must be MAJOR.MINOR.PATCH, found '$version'" }

# 1. vendor libraries into web\vendor
New-Item -ItemType Directory -Force $vendor, "$vendor\katex\fonts" | Out-Null
$copy = @{
    'markdown-it\dist\markdown-it.min.js'                     = 'markdown-it.min.js'
    'markdown-it-footnote\dist\markdown-it-footnote.min.js'   = 'markdown-it-footnote.min.js'
    'markdown-it-deflist\dist\markdown-it-deflist.min.js'     = 'markdown-it-deflist.min.js'
    'markdown-it-abbr\dist\markdown-it-abbr.min.js'           = 'markdown-it-abbr.min.js'
    'markdown-it-mark\dist\markdown-it-mark.min.js'           = 'markdown-it-mark.min.js'
    'markdown-it-sub\dist\markdown-it-sub.min.js'             = 'markdown-it-sub.min.js'
    'markdown-it-sup\dist\markdown-it-sup.min.js'             = 'markdown-it-sup.min.js'
    'markdown-it-emoji\dist\markdown-it-emoji-light.min.js'   = 'markdown-it-emoji-light.min.js'
    'markdown-it-task-lists\dist\markdown-it-task-lists.min.js' = 'markdown-it-task-lists.min.js'
    'dompurify\dist\purify.min.js'                            = 'purify.min.js'
    '@highlightjs\cdn-assets\highlight.min.js'                = 'highlight.min.js'
    'mermaid\dist\mermaid.min.js'                             = 'mermaid.min.js'
    'katex\dist\katex.min.js'                                 = 'katex\katex.min.js'
    'katex\dist\katex.min.css'                                = 'katex\katex.min.css'
    'katex\dist\contrib\mhchem.min.js'                        = 'katex\mhchem.min.js'
}
foreach ($k in $copy.Keys) { Copy-Item (Join-Path $nm $k) (Join-Path $vendor $copy[$k]) -Force }
# the libraries needed for the first paint travel as one file (one read instead of ten)
$bundle = @('markdown-it.min.js','markdown-it-footnote.min.js','markdown-it-deflist.min.js','markdown-it-abbr.min.js','markdown-it-mark.min.js',
            'markdown-it-sub.min.js','markdown-it-sup.min.js','markdown-it-emoji-light.min.js','markdown-it-task-lists.min.js','purify.min.js')
$text = ($bundle | ForEach-Object { [IO.File]::ReadAllText((Join-Path $vendor $_)) }) -join ";`n"
[IO.File]::WriteAllText((Join-Path $vendor 'bundle.js'), $text, (New-Object Text.UTF8Encoding($false)))
$bundle | ForEach-Object { Remove-Item (Join-Path $vendor $_) -Force }
Copy-Item "$nm\katex\dist\fonts\*.woff2" "$vendor\katex\fonts" -Force

# 2. icon
$ico = Join-Path $root 'build\SeeMD.ico'
if (-not (Test-Path $ico)) { & (Join-Path $root 'build\make-icon.ps1') -Out $ico | Out-Null }

# 3. compile (a running SeeMD keeps the exe locked: it stays in the background by design, so stop it first)
Get-Process SeeMD -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path -like (Join-Path $dist '*') } | Stop-Process -Force
Start-Sleep -Milliseconds 300
New-Item -ItemType Directory -Force $dist | Out-Null
$fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$core = Join-Path $wv2 'lib\net462\Microsoft.Web.WebView2.Core.dll'
# the version number lives in one place (the VERSION file) and reaches the program as assembly attributes
$obj = Join-Path $root 'build\obj'
New-Item -ItemType Directory -Force $obj | Out-Null
$verCs = Join-Path $obj 'Version.cs'
[IO.File]::WriteAllText($verCs, @"
using System.Reflection;
[assembly: AssemblyTitle("SeeMD")]
[assembly: AssemblyProduct("SeeMD")]
[assembly: AssemblyDescription("Markdown reader")]
[assembly: AssemblyVersion("$version.0")]
[assembly: AssemblyFileVersion("$version.0")]
[assembly: AssemblyInformationalVersion("$version")]
"@, (New-Object Text.UTF8Encoding($false)))
& (Join-Path $fw 'csc.exe') /nologo /target:winexe /platform:x64 /optimize+ /utf8output `
    "/out:$dist\SeeMD.exe" "/win32icon:$ico" `
    /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll `
    "/r:$core" (Join-Path $root 'src\SeeMD.cs') $verCs
if ($LASTEXITCODE -ne 0) { throw "csc failed ($LASTEXITCODE)" }

# 4. runtime files
# .NET Framework 4.7.2 or later: part of Windows 10 1803 and of every Windows 11. An older system is told what to install.
[IO.File]::WriteAllText("$dist\SeeMD.exe.config", '<?xml version="1.0" encoding="utf-8"?><configuration><startup><supportedRuntime version="v4.0" sku=".NETFramework,Version=v4.7.2"/></startup></configuration>', (New-Object Text.UTF8Encoding($false)))
Copy-Item $core $dist -Force
Copy-Item (Join-Path $wv2 'runtimes\win-x64\native\WebView2Loader.dll') $dist -Force
if (Test-Path "$dist\web") { Remove-Item "$dist\web" -Recurse -Force }
# languages: refresh the list of texts to translate and say if a translation is behind (see build\i18n.js)
node (Join-Path $root 'build\i18n.js') --quiet
Copy-Item $web "$dist\web" -Recurse -Force
Remove-Item "$dist\web\i18n\source.json" -ErrorAction SilentlyContinue
# the shipped page carries its styles and start-up scripts inline (see build\inline-page.js)
node (Join-Path $root 'build\inline-page.js') $web "$dist\web"
if ($LASTEXITCODE -ne 0) { throw 'inline-page failed' }
# licences of everything that is shipped inside the program
node (Join-Path $root 'build\notices.js') "$dist\THIRD-PARTY-NOTICES.txt"
if ($LASTEXITCODE -ne 0) { throw 'notices failed' }
Copy-Item (Join-Path $root 'build\package-readme.txt') "$dist\README.txt" -Force

$size = (Get-ChildItem $dist -Recurse -File | Measure-Object Length -Sum).Sum
Write-Output ("built {0}\SeeMD.exe $version  ({1:N1} MB total, of which mermaid {2:N1} MB)" -f $dist, ($size / 1MB), ((Get-Item "$vendor\mermaid.min.js").Length / 1MB))
