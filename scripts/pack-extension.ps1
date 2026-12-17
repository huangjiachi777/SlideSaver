<#
.SYNOPSIS
  打包干净的 SlideSaver 浏览器扩展 ZIP（可直接用于官网离线下载与 Edge 扩展商店上传）
.DESCRIPTION
  仅打包运行扩展所需的文件，自动排除 site/、scripts/、docs/*.mp4 与开发杂项，
  确保扩展包体积精简且符合 Microsoft Edge Add-ons 商店审核规范。
#>

$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $PSScriptRoot
$ManifestPath = Join-Path $RootDir 'manifest.json'
if (-not (Test-Path $ManifestPath)) {
  throw "未找到 manifest.json：$ManifestPath"
}

$Manifest = Get-Content -Path $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$Version = $Manifest.version
if (-not $Version) {
  throw "manifest.json 中缺少 version 字段"
}

$OutDir = Join-Path $RootDir 'site\downloads'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$ZipName = "SlideSaver-v$Version.zip"
$ZipPath = Join-Path $OutDir $ZipName

$IncludeItems = @(
  'manifest.json',
  'popup.html',
  'LICENSE',
  'DISCLAIMER.md',
  'PRIVACY.md',
  '_locales',
  'css',
  'icons',
  'js'
)

$TempStage = Join-Path ([System.IO.Path]::GetTempPath()) ("slidesaver_pack_" + [System.Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $TempStage | Out-Null

try {
  foreach ($item in $IncludeItems) {
    $src = Join-Path $RootDir $item
    if (Test-Path $src) {
      Copy-Item -Path $src -Destination (Join-Path $TempStage $item) -Recurse -Force
    }
  }

  if (Test-Path $ZipPath) {
    Remove-Item -Path $ZipPath -Force
  }

  # Use .NET ZipArchive with POSIX forward-slash ('/') entry names for cross-platform & Edge Store compatibility
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [System.IO.Compression.ZipFile]::Open($ZipPath, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    $baseLen = $TempStage.TrimEnd('\', '/').Length + 1
    $files = Get-ChildItem -Path $TempStage -Recurse -File
    foreach ($f in $files) {
      $relPath = $f.FullName.Substring($baseLen).Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip,
        $f.FullName,
        $relPath,
        [System.IO.Compression.CompressionLevel]::Optimal
      ) | Out-Null
    }
  }
  finally {
    $zip.Dispose()
  }

  $SizeKB = [Math]::Round((Get-Item $ZipPath).Length / 1KB, 1)
  Write-Host "打包完成：$ZipPath ($SizeKB KB)" -ForegroundColor Green
}
finally {
  if (Test-Path $TempStage) {
    Remove-Item -Path $TempStage -Recurse -Force
  }
}
