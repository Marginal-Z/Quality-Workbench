$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$installRoot = Join-Path $env:LOCALAPPDATA 'Programs\Sharetronic\QMSLiteWorkbench'
$runtimeRoot = Join-Path $installRoot 'runtime'
$runtimeStageRoot = Join-Path $installRoot 'runtime-new'
$runtimeBackupRoot = Join-Path $installRoot 'runtime-old'
$runtimeExecutable = Join-Path $runtimeRoot 'msedgewebview2.exe'
$catalogUri = 'https://developer.microsoft.com/microsoft-edge/api/webview2'
$installRootFull = [System.IO.Path]::GetFullPath($installRoot).TrimEnd('\') + '\'
$runningApp = Get-Process -Name 'QMSBrowser' -ErrorAction SilentlyContinue | Where-Object {
    $_.Path -and $_.Path.StartsWith($installRootFull, [System.StringComparison]::OrdinalIgnoreCase)
} | Select-Object -First 1
if ($runningApp) { throw '请先关闭 QMS 轻量工作台，再运行安装或更新。' }

function Assert-WithinInstallRoot([string]$Path) {
    $fullRoot = [System.IO.Path]::GetFullPath($installRoot).TrimEnd('\') + '\'
    $fullPath = [System.IO.Path]::GetFullPath($Path)
    if (-not $fullPath.StartsWith($fullRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "拒绝访问安装目录以外的路径：$fullPath"
    }
    return $fullPath
}

function Reset-GeneratedRuntimeDirectory([string]$Path) {
    $fullPath = Assert-WithinInstallRoot $Path
    if (Test-Path -LiteralPath $fullPath) { Remove-Item -LiteralPath $fullPath -Recurse -Force }
    New-Item -ItemType Directory -Path $fullPath -Force | Out-Null
}

function Remove-InstallOwnedDirectory([string]$Path) {
    $fullPath = Assert-WithinInstallRoot $Path
    if (Test-Path -LiteralPath $fullPath) { Remove-Item -LiteralPath $fullPath -Recurse -Force }
}

New-Item -ItemType Directory -Path $installRoot -Force | Out-Null
$installerFiles = @('Install-QMS-Lite.ps1', 'Install-QMS-Lite.bat', 'README.md')
Get-ChildItem -LiteralPath $PSScriptRoot -Force | Where-Object { $_.Name -notin $installerFiles -and $_.Name -ne 'runtime' } | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination $installRoot -Recurse -Force
}

if (-not (Test-Path -LiteralPath (Join-Path $installRoot 'QMSBrowser.exe') -PathType Leaf)) {
    throw '安装包缺少 QMSBrowser.exe，请重新下载构建产物。'
}

$packageRuntimeRoot = Join-Path $PSScriptRoot 'runtime'
$packageRuntimeExecutable = Join-Path $packageRuntimeRoot 'msedgewebview2.exe'
$versionFile = Join-Path $PSScriptRoot 'runtime.version'
if (-not (Test-Path -LiteralPath $versionFile -PathType Leaf)) { throw '安装包缺少 runtime.version。' }
$versionMarker = (Get-Content -LiteralPath $versionFile -Raw).Trim()
$desiredVersion = $versionMarker
$runtimePayloadRoot = $runtimeStageRoot

if (Test-Path -LiteralPath $packageRuntimeExecutable -PathType Leaf) {
    if ($versionMarker -eq 'latest') { throw '离线包内核版本标记无效，请重新下载构建产物。' }
    Reset-GeneratedRuntimeDirectory $runtimeStageRoot
    Get-ChildItem -LiteralPath $packageRuntimeRoot -Force | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $runtimeStageRoot -Recurse -Force
    }
} else {
    Write-Host '正在检查 Microsoft WebView2 内核版本…' -ForegroundColor Cyan
    $catalog = Invoke-RestMethod -Uri $catalogUri -TimeoutSec 90
    $fixedRelease = if ($versionMarker -eq 'latest') {
        $catalog | Select-Object -First 1
    } else {
        $catalog | Where-Object { $_.version -eq $versionMarker } | Select-Object -First 1
    }
    $fixedBuild = $fixedRelease.builds | Where-Object { $_.architecture -eq 'x64' } | Select-Object -First 1
    if (-not $fixedRelease.version -or -not $fixedBuild.url) { throw 'Microsoft 暂无可下载的 WebView2 固定版运行时。请重新下载最新在线安装包后重试。' }
    $desiredVersion = [string]$fixedRelease.version

    $runtimeUri = [Uri]$fixedBuild.url
    $expectedPackage = 'FixedVersionRuntime\.' + [regex]::Escape($desiredVersion) + '\.x64\.cab$'
    if ($runtimeUri.Scheme -ne 'https' -or $runtimeUri.Host -ne 'msedge.sf.dl.delivery.mp.microsoft.com' -or $runtimeUri.AbsolutePath -notmatch $expectedPackage) {
        throw "拒绝不受信任的 WebView2 下载地址：$($fixedBuild.url)"
    }

    Write-Host "正在从 Microsoft 下载独立浏览器内核 $desiredVersion，文件较大，请保持网络连接…" -ForegroundColor Cyan
    Reset-GeneratedRuntimeDirectory $runtimeStageRoot
    $cabPath = Join-Path $env:TEMP "QMS-WebView2-FixedRuntime-$desiredVersion-x64.cab"
    Invoke-WebRequest -Uri $runtimeUri.AbsoluteUri -OutFile $cabPath -TimeoutSec 1800
    $expand = Join-Path $env:WINDIR 'System32\expand.exe'
    $expandOutput = & $expand $cabPath '-F:*' $runtimeStageRoot 2>&1
    if ($LASTEXITCODE -ne 0) {
        $expandOutput | Select-Object -First 20 | ForEach-Object { Write-Host $_ }
        throw 'WebView2 内核展开失败。请检查磁盘空间后重新运行安装程序。'
    }
    Remove-Item -LiteralPath $cabPath -Force -ErrorAction SilentlyContinue
    $expandedRuntimeExecutable = Get-ChildItem -LiteralPath $runtimeStageRoot -Filter 'msedgewebview2.exe' -File -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $expandedRuntimeExecutable) { throw 'CAB 中未找到 msedgewebview2.exe。请重新运行安装程序。' }
    $runtimePayloadRoot = $expandedRuntimeExecutable.Directory.FullName
}

$stagedRuntimeExecutable = Join-Path $runtimePayloadRoot 'msedgewebview2.exe'
if (-not (Test-Path -LiteralPath $stagedRuntimeExecutable -PathType Leaf)) { throw 'WebView2 内核文件缺失，安装已停止。' }
$runtimeSignature = Get-AuthenticodeSignature -LiteralPath $stagedRuntimeExecutable
if ($runtimeSignature.Status -ne 'Valid' -or $runtimeSignature.SignerCertificate.Subject -notmatch 'Microsoft') {
    throw 'WebView2 内核签名校验失败，已停止安装。请重新下载官方构建包。'
}

$currentVersion = if (Test-Path -LiteralPath $runtimeExecutable -PathType Leaf) {
    [System.Diagnostics.FileVersionInfo]::GetVersionInfo($runtimeExecutable).FileVersion
} else {
    $null
}
if ($currentVersion -ne $desiredVersion) {
    Remove-InstallOwnedDirectory $runtimeBackupRoot
    if (Test-Path -LiteralPath (Assert-WithinInstallRoot $runtimeRoot)) {
        Move-Item -LiteralPath (Assert-WithinInstallRoot $runtimeRoot) -Destination (Assert-WithinInstallRoot $runtimeBackupRoot)
    }
    try {
        Move-Item -LiteralPath (Assert-WithinInstallRoot $runtimePayloadRoot) -Destination (Assert-WithinInstallRoot $runtimeRoot)
        Remove-InstallOwnedDirectory $runtimeBackupRoot
        Remove-InstallOwnedDirectory $runtimeStageRoot
    } catch {
        if (-not (Test-Path -LiteralPath (Assert-WithinInstallRoot $runtimeRoot)) -and (Test-Path -LiteralPath (Assert-WithinInstallRoot $runtimeBackupRoot))) {
            Move-Item -LiteralPath (Assert-WithinInstallRoot $runtimeBackupRoot) -Destination (Assert-WithinInstallRoot $runtimeRoot)
        }
        throw
    }
} elseif (Test-Path -LiteralPath $runtimeStageRoot) {
    Remove-InstallOwnedDirectory $runtimeStageRoot
}

$icacls = Join-Path $env:WINDIR 'System32\icacls.exe'
foreach ($packageSid in @('*S-1-15-2-2', '*S-1-15-2-1')) {
    $permission = '{0}:(OI)(CI)(RX)' -f $packageSid
    & $icacls $runtimeRoot '/grant' $permission | Out-Null
    if ($LASTEXITCODE -ne 0) { throw '无法设置浏览器内核的 Windows 应用容器读取权限。' }
}
[System.IO.File]::WriteAllText((Join-Path $installRoot 'runtime.version'), $desiredVersion, [System.Text.UTF8Encoding]::new($false))

$appPath = Join-Path $installRoot 'QMSBrowser.exe'
$startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Sharetronic'
New-Item -ItemType Directory -Path $startMenu -Force | Out-Null
$shortcutShell = New-Object -ComObject WScript.Shell
foreach ($shortcutPath in @(
    (Join-Path $startMenu 'QMS 轻量工作台.lnk'),
    (Join-Path ([Environment]::GetFolderPath('Desktop')) 'QMS 轻量工作台.lnk')
)) {
    $shortcut = $shortcutShell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $appPath
    $shortcut.WorkingDirectory = $installRoot
    $shortcut.Description = '独立运行的 QMS 工作台浏览器'
    $shortcut.Save()
}

$engineVersion = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($runtimeExecutable).FileVersion
Write-Host "QMS 轻量工作台已安装，内置 WebView2 $engineVersion；不使用系统安装的浏览器内核。" -ForegroundColor Green
Write-Host "程序目录：$installRoot"
Write-Host '桌面快捷方式已创建，即将启动。'
Start-Process -FilePath $appPath -WorkingDirectory $installRoot
