# Install the artifact from the "Dev bundle (no local build)" GitHub run.
# It contains candlecraft-server.exe and the generated bindings.ts.
#
#   powershell -ExecutionPolicy Bypass -File .\install-dev-bundle.ps1
#   powershell -ExecutionPolicy Bypass -File .\install-dev-bundle.ps1 -Zip "C:\Users\...\Downloads\candlecraft-dev.zip"
#
# Then: npm ci (once), then: python main.py --dev
param([string]$Zip)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$dest = Join-Path $root 'dev-runtime'

function Resolve-Bundle([string]$value) {
    if ($value) {
        # Accept $HOME / %USERPROFILE% / ~ even when the shell that called us did not expand them.
        $value = $value -replace '\$HOME', $env:USERPROFILE
        $value = $value -replace '%USERPROFILE%', $env:USERPROFILE
        $value = $value -replace '^~', $env:USERPROFILE
        $value = [Environment]::ExpandEnvironmentVariables($value)
        if (Test-Path -LiteralPath $value) { return (Resolve-Path -LiteralPath $value).Path }
        throw "No file at: $value"
    }
    $downloads = Join-Path $env:USERPROFILE 'Downloads'
    $found = Get-ChildItem -LiteralPath $downloads -Filter 'candlecraft-dev*.zip' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($found) { return $found.FullName }
    throw "No candlecraft-dev zip found in $downloads. Download the 'candlecraft-dev' artifact first, or pass -Zip <path>."
}

$zipPath = Resolve-Bundle $Zip
Write-Output "Using bundle: $zipPath"

# Windows locks a running exe: a dev server still up would fail the overwrite.
# Stop it (the `python main.py` window then exits); start the app again after.
Get-Process -Name candlecraft-server -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 600

Remove-Item -LiteralPath $dest -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Expand-Archive -LiteralPath $zipPath -DestinationPath $dest -Force

$server = Get-ChildItem -LiteralPath $dest -Recurse -Filter 'candlecraft-server.exe' -File | Select-Object -First 1
if (-not $server) { throw "candlecraft-server.exe was not found in $zipPath" }
if ($server.DirectoryName -ne $dest) {
    Copy-Item -LiteralPath $server.FullName -Destination (Join-Path $dest 'candlecraft-server.exe') -Force
}

$bindings = Get-ChildItem -LiteralPath $dest -Recurse -Filter 'bindings.ts' -File | Select-Object -First 1
if ($bindings) {
    Copy-Item -LiteralPath $bindings.FullName -Destination (Join-Path $root 'src\bindings.ts') -Force
    Write-Output 'Updated src/bindings.ts'
} else {
    Write-Warning 'bindings.ts was not in the bundle: the UI cannot build without it.'
}

Write-Output "Installed server: $dest\candlecraft-server.exe"
Write-Output 'Next: npm ci (once), then: python main.py --dev'
