# Builds SeeMD and packs it for distribution, in two forms, with their SHA-256:
#   release\SeeMD-<version>-windows-x64-setup.exe      installer for the current user (no administrator rights), with removal
#   release\SeeMD-<version>-windows-x64-portable.zip   one folder to unpack anywhere; settings stay in its "data" folder
# The version number is the first line of the VERSION file. Everything stays inside the project folder.
# The installer is src\Setup.cs compiled with the C# compiler of Windows: no installer toolkit is needed.
# -PortableOnly skips the installer: it is what the release workflow publishes while the installer is still untested.
param([switch]$NoBuild, [switch]$PortableOnly)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$version = (Get-Content (Join-Path $root 'VERSION') -TotalCount 1).Trim()
if (-not $NoBuild) { & (Join-Path $root 'build.ps1') }
$dist = Join-Path $root 'dist'
if (-not (Test-Path "$dist\SeeMD.exe")) { throw 'dist\SeeMD.exe is missing: run build.ps1 first' }
$built = (Get-Item "$dist\SeeMD.exe").VersionInfo.ProductVersion
if ($built -ne $version) { throw "dist\SeeMD.exe is version $built but VERSION says ${version}: build again" }

$release = Join-Path $root 'release'
$obj = Join-Path $root 'build\obj'
New-Item -ItemType Directory -Force $release, $obj | Out-Null
$name = "SeeMD-$version-windows-x64"
$utf8 = New-Object Text.UTF8Encoding($false)
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

# Every archive holds one folder, "SeeMD", so unpacking never scatters files.
function New-Stage {
    $stage = Join-Path $obj 'stage'
    if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
    New-Item -ItemType Directory -Force "$stage\SeeMD" | Out-Null
    Copy-Item "$dist\*" "$stage\SeeMD" -Recurse -Force
    # a "data" folder in dist would be somebody's settings (a run of dist\SeeMD.exe as a portable copy): never shipped
    if (Test-Path "$stage\SeeMD\data") { Remove-Item "$stage\SeeMD\data" -Recurse -Force }
    return $stage
}
# Entries are added one by one so their names use "/", as the zip format requires: ZipFile.CreateFromDirectory
# under Windows PowerShell writes "\", which other unzip tools turn into file names with backslashes in them.
function Save-Zip([string]$stage, [string]$zip) {
    if (Test-Path $zip) { Remove-Item $zip -Force }
    $base = (Resolve-Path $stage).Path.TrimEnd('\') + '\'
    $archive = [IO.Compression.ZipFile]::Open($zip, [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($dir in Get-ChildItem $stage -Recurse -Directory | Where-Object { -not (Get-ChildItem $_.FullName -Force) }) {
            [void]$archive.CreateEntry($dir.FullName.Substring($base.Length).Replace('\', '/') + '/')
        }
        foreach ($file in Get-ChildItem $stage -Recurse -File) {
            $name = $file.FullName.Substring($base.Length).Replace('\', '/')
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $name, [IO.Compression.CompressionLevel]::Optimal)
        }
    } finally { $archive.Dispose() }
    Remove-Item $stage -Recurse -Force
}

# 1. portable: the "data" folder next to the program is what makes SeeMD keep its settings there
$stage = New-Stage
New-Item -ItemType Directory -Force "$stage\SeeMD\data" | Out-Null
[IO.File]::WriteAllText("$stage\SeeMD\data\README.txt", "SeeMD keeps its settings in this folder, so they travel with the program.`r`nDelete the folder and SeeMD uses the per-user profile instead (%LOCALAPPDATA%\SeeMD).`r`n", $utf8)
$zip = Join-Path $release "$name-portable.zip"
Save-Zip $stage $zip

# 2. installer: Setup.cs alone is the uninstaller; Setup.cs + the program files as a resource is the installer
$setup = Join-Path $release "$name-setup.exe"
if (-not $PortableOnly) {
    $fw = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
    $ico = Join-Path $root 'build\SeeMD.ico'
    $png = Join-Path $root 'build\SeeMD-256.png'
    $src = Join-Path $root 'src\Setup.cs'
    function Build-Setup([string]$out, [string]$title, [string]$payload) {
        $ver = Join-Path $obj 'SetupVersion.cs'
        [IO.File]::WriteAllText($ver, @"
using System.Reflection;
[assembly: AssemblyTitle("$title")]
[assembly: AssemblyProduct("SeeMD")]
[assembly: AssemblyDescription("$title")]
[assembly: AssemblyVersion("$version.0")]
[assembly: AssemblyFileVersion("$version.0")]
[assembly: AssemblyInformationalVersion("$version")]
"@, $utf8)
        $res = @("/resource:$png,icon")
        if ($payload) { $res += "/resource:$payload,payload" }
        & (Join-Path $fw 'csc.exe') /nologo /target:winexe /platform:x64 /optimize+ /utf8output "/out:$out" "/win32icon:$ico" `
            /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll `
            /r:System.IO.Compression.dll $res $src $ver
        if ($LASTEXITCODE -ne 0) { throw "csc failed for $out ($LASTEXITCODE)" }
    }
    $stage = New-Stage
    Build-Setup "$stage\SeeMD\Uninstall.exe" 'SeeMD Uninstall' $null
    $payload = Join-Path $obj 'payload.zip'
    Save-Zip $stage $payload
    if (Test-Path $setup) { Remove-Item $setup -Force }
    Build-Setup $setup 'SeeMD Setup' $payload
    Remove-Item $payload -Force
    Start-Sleep -Milliseconds 800
    # On some machines (a project inside a synced folder, some security software) the compiler ends with success and the
    # file is gone a few milliseconds later. Nothing is worked around here: the script says so and leaves the cause to the user.
    $setupMade = Test-Path $setup
    if (-not $setupMade) { Write-Warning "the installer was compiled but $setup is not there: something on this PC removed it (security software, a synced folder?). Run package.ps1 with the project in another place." }
}

# 3. checksums of what is in release\ for this version (older versions keep their lines)
$old = Join-Path $release "$name.zip" # the single archive of the first packaging, replaced by the two above
if (Test-Path $old) { Remove-Item $old -Force }
$sums = Get-ChildItem $release -File | Where-Object { $_.Name -match '\.(zip|exe)$' } | Sort-Object Name | ForEach-Object { (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower() + '  ' + $_.Name }
[IO.File]::WriteAllLines((Join-Path $release 'SHA256SUMS.txt'), $sums)
foreach ($f in $setup, $zip) { if (Test-Path $f) { Write-Output ("packed {0}  ({1:N1} MB)" -f $f, ((Get-Item $f).Length / 1MB)) } }
