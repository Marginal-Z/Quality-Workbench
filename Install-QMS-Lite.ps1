$ErrorActionPreference = 'Stop'

$installRoot = Join-Path $env:LOCALAPPDATA 'Programs\Sharetronic\QMSLiteWorkbench'
$extensionRoot = Join-Path $installRoot 'extension'
$runtimeSource = Join-Path $PSScriptRoot 'runtime\MicrosoftEdgeWebView2Setup.exe'
$runtimeTarget = Join-Path $installRoot 'runtime\MicrosoftEdgeWebView2Setup.exe'
$runtimeId = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$installRootFull = [System.IO.Path]::GetFullPath($installRoot).TrimEnd('\') + '\'
$runningApp = Get-Process -Name 'QMSBrowser' -ErrorAction SilentlyContinue | Where-Object {
    $_.Path -and $_.Path.StartsWith($installRootFull, [System.StringComparison]::OrdinalIgnoreCase)
} | Select-Object -First 1
if ($runningApp) { throw '请先关闭 QMS 轻量工作台，再运行安装或更新。' }

function Get-WebView2RuntimeVersion {
    $locations = @(
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$runtimeId",
        "HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$runtimeId"
    )
    foreach ($location in $locations) {
        $entry = Get-ItemProperty -LiteralPath $location -Name 'pv' -ErrorAction SilentlyContinue
        if ($entry -and $entry.pv -and $entry.pv -ne '0.0.0.0') { return [string]$entry.pv }
    }
    return $null
}

New-Item -ItemType Directory -Path $installRoot -Force | Out-Null
New-Item -ItemType Directory -Path $extensionRoot -Force | Out-Null
New-Item -ItemType Directory -Path (Split-Path -Parent $runtimeTarget) -Force | Out-Null

$appFiles = @('QMSBrowser.exe', 'QMSBrowser.exe.config', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll', 'workbench.html')
foreach ($file in $appFiles) {
    $source = Join-Path $PSScriptRoot $file
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "安装文件缺失：$file" }
    Copy-Item -LiteralPath $source -Destination (Join-Path $installRoot $file) -Force
}
foreach ($file in @('manifest.json', 'content.js', 'sync.js')) {
    $source = Join-Path $PSScriptRoot "extension\$file"
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "内置扩展文件缺失：$file" }
    Copy-Item -LiteralPath $source -Destination (Join-Path $extensionRoot $file) -Force
}
if (Test-Path -LiteralPath $runtimeSource -PathType Leaf) {
    Copy-Item -LiteralPath $runtimeSource -Destination $runtimeTarget -Force
} elseif (-not (Test-Path -LiteralPath $runtimeTarget -PathType Leaf)) {
    Write-Host '正在从 Microsoft 下载 WebView2 Runtime 安装器…' -ForegroundColor Cyan
    Invoke-WebRequest -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $runtimeTarget -TimeoutSec 300
}
$runtimeSignature = Get-AuthenticodeSignature -LiteralPath $runtimeTarget
if ($runtimeSignature.Status -ne 'Valid' -or $runtimeSignature.SignerCertificate.Subject -notmatch 'Microsoft') {
    throw 'WebView2 Runtime 安装器签名校验失败。'
}

$runtimeVersion = Get-WebView2RuntimeVersion
if (-not $runtimeVersion) {
    Write-Host '正在安装 WebView2 Runtime。首次安装需要联网，安装完成后会由 Microsoft 自动更新。' -ForegroundColor Cyan
    $installer = Start-Process -FilePath $runtimeTarget -ArgumentList @('/silent', '/install') -Wait -PassThru
    if ($installer.ExitCode -notin @(0, 3010)) { throw "WebView2 Runtime 安装失败，退出代码：$($installer.ExitCode)" }
    $runtimeVersion = Get-WebView2RuntimeVersion
    if (-not $runtimeVersion) { throw '未检测到 WebView2 Runtime。请确认网络和 Windows 安装权限后重试。' }
}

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
    $shortcut.Description = '独立的 QMS 轻量浏览器工作台'
    $shortcut.Save()
}

Write-Host "QMS 轻量工作台已安装，WebView2 Runtime $runtimeVersion。" -ForegroundColor Green
Write-Host "程序目录：$installRoot"
Write-Host '桌面快捷方式已创建，即将启动。'
Start-Process -FilePath $appPath -WorkingDirectory $installRoot
