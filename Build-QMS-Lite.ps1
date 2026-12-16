param(
    [string]$WebView2SdkVersion = '1.0.4402.50'
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = [System.IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
$buildRoot = Join-Path $root '.build'
$runtimeCacheRoot = Join-Path $buildRoot 'webview2-fixed'
$stageRoot = Join-Path $root 'dist\QMSLite'
$onlineStageRoot = Join-Path $buildRoot 'online-package'
$releaseRoot = Join-Path $root 'dist\release'
$project = Join-Path $root 'QMSBrowser.csproj'
$catalogUri = 'https://developer.microsoft.com/microsoft-edge/api/webview2'

function Assert-WithinProject([string]$Path) {
    $fullPath = [System.IO.Path]::GetFullPath($Path)
    if (-not $fullPath.StartsWith($root + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to modify a path outside the project: $fullPath"
    }
    return $fullPath
}

function Reset-GeneratedDirectory([string]$Path) {
    $fullPath = Assert-WithinProject $Path
    if (Test-Path -LiteralPath $fullPath) {
        Remove-Item -LiteralPath $fullPath -Recurse -Force
    }
    New-Item -ItemType Directory -Path $fullPath -Force | Out-Null
}

function New-ZipArchive([string]$SourceDirectory, [string]$ArchivePath) {
    if (Test-Path -LiteralPath $ArchivePath) { Remove-Item -LiteralPath $ArchivePath -Force }
    [System.IO.Compression.ZipFile]::CreateFromDirectory(
        $SourceDirectory,
        $ArchivePath,
        [System.IO.Compression.CompressionLevel]::Optimal,
        $false
    )
}

if (-not (Test-Path -LiteralPath $project -PathType Leaf)) { throw '找不到 QMSBrowser.csproj。' }
Reset-GeneratedDirectory $stageRoot
Reset-GeneratedDirectory $onlineStageRoot
Reset-GeneratedDirectory $releaseRoot
New-Item -ItemType Directory -Path $buildRoot,$runtimeCacheRoot,$releaseRoot -Force | Out-Null

Write-Host '正在读取 Microsoft WebView2 固定版运行时目录…' -ForegroundColor Cyan
$catalog = Invoke-RestMethod -Uri $catalogUri -TimeoutSec 90
$fixedRelease = $catalog | Select-Object -First 1
$fixedBuild = $fixedRelease.builds | Where-Object { $_.architecture -eq 'x64' } | Select-Object -First 1
if (-not $fixedRelease.version -or -not $fixedBuild.url) { throw 'Microsoft WebView2 目录中没有可用的 x64 固定版运行时。' }
$runtimeVersion = [string]$fixedRelease.version
$runtimeUri = [Uri]$fixedBuild.url
$expectedPackage = 'FixedVersionRuntime\.' + [regex]::Escape($runtimeVersion) + '\.x64\.cab$'
if ($runtimeUri.Scheme -ne 'https' -or $runtimeUri.Host -ne 'msedge.sf.dl.delivery.mp.microsoft.com' -or $runtimeUri.AbsolutePath -notmatch $expectedPackage) {
    throw "拒绝不受信任的 WebView2 下载地址：$($fixedBuild.url)"
}

$cabPath = Join-Path $runtimeCacheRoot "Microsoft.WebView2.FixedVersionRuntime.$runtimeVersion.x64.cab"
$fixedRuntimeExtractRoot = Join-Path $runtimeCacheRoot "runtime-$runtimeVersion"
if (-not (Test-Path -LiteralPath $cabPath -PathType Leaf)) {
    Write-Host "正在从 Microsoft 下载 WebView2 $runtimeVersion（运行时包较大）…" -ForegroundColor Cyan
    Invoke-WebRequest -Uri $runtimeUri.AbsoluteUri -OutFile $cabPath -TimeoutSec 1800
}
if (-not (Get-ChildItem -LiteralPath $fixedRuntimeExtractRoot -Filter 'msedgewebview2.exe' -File -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1)) {
    Reset-GeneratedDirectory $fixedRuntimeExtractRoot
    $expand = Join-Path $env:WINDIR 'System32\expand.exe'
    $expandOutput = & $expand $cabPath '-F:*' $fixedRuntimeExtractRoot 2>&1
    if ($LASTEXITCODE -ne 0) {
        $expandOutput | Select-Object -First 20 | ForEach-Object { Write-Host $_ }
        throw '展开 WebView2 固定版运行时失败。'
    }
}

$fixedRuntimeExecutable = Get-ChildItem -LiteralPath $fixedRuntimeExtractRoot -Filter 'msedgewebview2.exe' -File -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $fixedRuntimeExecutable) { throw 'WebView2 固定版 CAB 中未找到 msedgewebview2.exe。' }
$fixedRuntimeRoot = $fixedRuntimeExecutable.Directory.FullName
$runtimeSignature = Get-AuthenticodeSignature -LiteralPath $fixedRuntimeExecutable.FullName
if ($runtimeSignature.Status -ne 'Valid' -or $runtimeSignature.SignerCertificate.Subject -notmatch 'Microsoft') {
    throw 'WebView2 固定版运行时签名校验失败。'
}

Write-Host '正在发布自包含 Windows x64 工作台…' -ForegroundColor Cyan
dotnet publish $project --configuration Release --runtime win-x64 --self-contained true --output $stageRoot "-p:WebView2SdkVersion=$WebView2SdkVersion"
if ($LASTEXITCODE -ne 0) { throw 'QMS 工作台发布失败。' }

$runtimeTarget = Join-Path $stageRoot 'runtime'
New-Item -ItemType Directory -Path $runtimeTarget -Force | Out-Null
Get-ChildItem -LiteralPath $fixedRuntimeRoot -Force | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $runtimeTarget -Recurse -Force
}
Set-Content -LiteralPath (Join-Path $stageRoot 'runtime.version') -Value $runtimeVersion -Encoding utf8NoBOM

$extensionRoot = Join-Path $stageRoot 'extension'
New-Item -ItemType Directory -Path $extensionRoot -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'manifest.json'),(Join-Path $root 'content.js'),(Join-Path $root 'sync.js') -Destination $extensionRoot -Force
Copy-Item -LiteralPath (Join-Path $root 'Install-QMS-Lite.ps1'),(Join-Path $root 'Install-QMS-Lite.bat'),(Join-Path $root 'README.md'),(Join-Path $root 'WebView2-LICENSE.txt'),(Join-Path $root 'WebView2-NOTICE.txt') -Destination $stageRoot -Force

$onlineRuntimeVersion = Join-Path $onlineStageRoot 'runtime.version'
Get-ChildItem -LiteralPath $stageRoot -Force | Where-Object { $_.Name -ne 'runtime' } | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $onlineStageRoot -Recurse -Force
}
Set-Content -LiteralPath $onlineRuntimeVersion -Value 'latest' -Encoding utf8NoBOM

$offlineArchive = Join-Path $releaseRoot 'QMS_Workbench_0.8.0_win-x64_Offline.zip'
$onlineArchive = Join-Path $releaseRoot 'QMS_Workbench_0.8.0_win-x64_Online.zip'
Add-Type -AssemblyName System.IO.Compression.FileSystem
New-ZipArchive $stageRoot $offlineArchive
New-ZipArchive $onlineStageRoot $onlineArchive

Write-Host "完整离线包：$offlineArchive" -ForegroundColor Green
Write-Host "在线安装包：$onlineArchive" -ForegroundColor Green
Write-Host "浏览器内核版本：$runtimeVersion" -ForegroundColor Green
