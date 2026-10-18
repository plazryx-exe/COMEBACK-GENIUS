$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$dist = Join-Path $projectRoot 'dist'
$manifest = Join-Path $dist 'manifest.json'
if (-not (Test-Path -LiteralPath $manifest)) { throw 'Build the extension before packaging it.' }
$version = (Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json).version
$release = Join-Path $projectRoot 'release'
New-Item -ItemType Directory -Path $release -Force | Out-Null
$output = Join-Path $release "Strongroom-Chrome-Extension-v$version.zip"
if (Test-Path -LiteralPath $output) { Remove-Item -LiteralPath $output -Force }
Compress-Archive -Path (Join-Path $dist '*') -DestinationPath $output -CompressionLevel Optimal
Write-Output "Chrome extension ZIP: $output"
Write-Output "SHA256: $((Get-FileHash -LiteralPath $output -Algorithm SHA256).Hash)"
