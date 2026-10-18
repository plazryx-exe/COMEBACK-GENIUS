param([ValidatePattern('^[A-Za-z0-9-]+$')][string]$ReleaseName = 'Strongroom-Windows-x64')
$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $projectRoot

$localDotnet = Join-Path $projectRoot '.tools\dotnet\dotnet.exe'
$dotnet = if (Test-Path $localDotnet) { $localDotnet } else { (Get-Command dotnet -ErrorAction Stop).Source }
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
$env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE = '1'
$env:DOTNET_CLI_HOME = Join-Path $projectRoot '.tools\dotnet-home'
New-Item -ItemType Directory -Path $env:DOTNET_CLI_HOME -Force | Out-Null
if (Test-Path (Join-Path $projectRoot '.tools\nuget-packages')) {
    $env:NUGET_PACKAGES = Join-Path $projectRoot '.tools\nuget-packages'
}

node scripts/create-installer-art.mjs
if ($LASTEXITCODE -ne 0) { throw 'Installer artwork generation failed.' }
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Web build failed.' }
node scripts/create-icon.mjs
if ($LASTEXITCODE -ne 0) { throw 'Icon generation failed.' }

$releaseDir = Join-Path $projectRoot (Join-Path 'release' $ReleaseName)
$releaseRoot = [IO.Path]::GetFullPath((Join-Path $projectRoot 'release'))
$releaseFull = [IO.Path]::GetFullPath($releaseDir)
if (-not $releaseFull.StartsWith($releaseRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Release path is outside the intended release directory.'
}
if (Test-Path -LiteralPath $releaseFull) { Remove-Item -LiteralPath $releaseFull -Recurse -Force }
& $dotnet publish 'desktop\Strongroom.Desktop\Strongroom.Desktop.csproj' -c Release -o $releaseDir
if ($LASTEXITCODE -ne 0) { throw 'Windows build failed.' }
$webDir = Join-Path $releaseDir 'web'
New-Item -ItemType Directory -Path $webDir -Force | Out-Null
Get-ChildItem -LiteralPath (Join-Path $projectRoot 'dist') | Copy-Item -Destination $webDir -Recurse -Force
if (-not (Test-Path (Join-Path $webDir 'ranks\emblems.png'))) { throw 'Rank artwork was not packaged.' }

$zip = Join-Path $projectRoot (Join-Path 'release' "$ReleaseName.zip")
Compress-Archive -Path (Join-Path $releaseDir 'Strongroom.exe'), (Join-Path $releaseDir 'web') -DestinationPath $zip -Force
Write-Output "Windows EXE: $releaseDir\Strongroom.exe"
Write-Output "Portable ZIP: $zip"
