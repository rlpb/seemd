# Fetches the pinned build dependencies into build\deps, which is what build.ps1 expects:
#   build\deps\node_modules   the npm packages pinned in build\deps\package.json (exact versions, package-lock.json)
#   build\deps\wv2            the Microsoft.Web.WebView2 NuGet package, unpacked
# Run once after cloning. Afterwards the build works offline. Needs Node.js (npm) and a network connection.
param([switch]$Force)
$ErrorActionPreference = 'Stop'
$deps = Join-Path $PSScriptRoot 'deps'

# 1. npm packages, exactly as locked. --ignore-scripts: nothing from the registry runs on this machine.
if ($Force -or -not (Test-Path (Join-Path $deps 'node_modules'))) {
    Push-Location $deps
    try {
        npm ci --ignore-scripts --no-audit --no-fund
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed ($LASTEXITCODE)" }
    } finally { Pop-Location }
}

# 2. WebView2 SDK. The version and the SHA-256 of the package are pinned here: a download that differs by one byte
#    is refused instead of being built into the program.
$version = '1.0.4258.31'
$sha256 = '56f7f4b8bf9aee4b8efefbbdd4f67d5f74ebd1b100ed0806da71bf76af481aa9'
$zip = Join-Path $deps 'wv2.zip'
$wv2 = Join-Path $deps 'wv2'
if ($Force -or -not (Test-Path (Join-Path $wv2 'lib\net462\Microsoft.Web.WebView2.Core.dll'))) {
    if (-not (Test-Path $zip) -or (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne $sha256) {
        $url = "https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/$version"
        Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
    }
    $got = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
    if ($got -ne $sha256) {
        Remove-Item $zip -Force
        throw "Microsoft.Web.WebView2 $version has SHA-256 $got, expected ${sha256}: refusing to use it"
    }
    if (Test-Path $wv2) { Remove-Item $wv2 -Recurse -Force }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $wv2)
}
Write-Output "build\deps ready: npm packages and Microsoft.Web.WebView2 $version"
