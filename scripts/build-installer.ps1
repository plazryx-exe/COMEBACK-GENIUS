param([switch]$SkipDesktopBuild)
$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $projectRoot

$compiler = Join-Path $projectRoot '.tools\InnoSetup\ISCC.exe'
if (-not (Test-Path $compiler)) {
    $compiler = (Get-Command ISCC.exe -ErrorAction Stop).Source
}
$bootstrapper = Join-Path $projectRoot 'installer\deps\MicrosoftEdgeWebView2Setup.exe'
if (-not (Test-Path $bootstrapper)) { throw 'Microsoft WebView2 bootstrapper is missing.' }
$signature = Get-AuthenticodeSignature -LiteralPath $bootstrapper
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notlike '*O=Microsoft Corporation*') {
    throw 'WebView2 bootstrapper must have a valid Microsoft signature.'
}

if (-not $SkipDesktopBuild) {
    & (Join-Path $projectRoot 'scripts\build-desktop.ps1') -ReleaseName Strongroom-Windows-x64-Cloud
    if ($LASTEXITCODE -ne 0) { throw 'Desktop build failed.' }
}
if (-not (Test-Path (Join-Path $projectRoot 'installer\branding\wizard.png'))) {
    node scripts/create-installer-art.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Installer artwork generation failed.' }
}
& (Join-Path $projectRoot 'scripts\package-extension.ps1')
if ($LASTEXITCODE -ne 0) { throw 'Chrome extension package failed.' }

& $compiler (Join-Path $projectRoot 'installer\Strongroom.iss')
if ($LASTEXITCODE -ne 0) { throw 'Installer build failed.' }

$installer = Join-Path $projectRoot 'release\Strongroom-Setup-x64.exe'
if (-not (Test-Path $installer)) { throw 'Installer output was not created.' }
Write-Output "Installer: $installer"
Write-Output "SHA256: $((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash)"
