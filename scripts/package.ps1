# Packages ApplyPilot into a clean Chrome Web Store-ready .zip archive
# Excludes .git, docs, tests, demo, scripts, README, LICENSE, and dev files.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$manifest = Get-Content (Join-Path $root 'manifest.json') -Raw | ConvertFrom-Json
$version = $manifest.version

$distDir = Join-Path $root 'dist'
$stageDir = Join-Path $env:TEMP ("applypilot-stage-" + [guid]::NewGuid().ToString('N'))
$zipPath = Join-Path $distDir ("applypilot-v" + $version + ".zip")

New-Item -ItemType Directory -Force -Path $distDir | Out-Null
New-Item -ItemType Directory -Force -Path $stageDir | Out-Null

try {
  $includeItems = @('manifest.json', 'icons', 'shared', 'background', 'content', 'ui')
  foreach ($item in $includeItems) {
    $src = Join-Path $root $item
    if (-not (Test-Path $src)) {
      throw "Missing required extension item: $item"
    }
    Copy-Item -Path $src -Destination (Join-Path $stageDir $item) -Recurse -Force
  }

  if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  # Write entries with forward slashes (/) for full Chrome Web Store Linux compatibility
  $zipArchive = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    $stageRoot = (Resolve-Path $stageDir).Path.TrimEnd('\', '/') + [System.IO.Path]::DirectorySeparatorChar
    Get-ChildItem -Path $stageDir -Recurse -File | ForEach-Object {
      $relPath = $_.FullName.Substring($stageRoot.Length).Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zipArchive, $_.FullName, $relPath, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
  } finally {
    $zipArchive.Dispose()
  }

  $sizeKb = [math]::Round(((Get-Item $zipPath).Length / 1KB), 1)
  Write-Output "Created Chrome Web Store package: $zipPath ($sizeKb KB)"
} finally {
  if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
}
