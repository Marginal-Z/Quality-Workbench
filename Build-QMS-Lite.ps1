param(
    [string]$WebView2Version = '1.0.4402.50'
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$buildRoot = Join-Path $root '.build'
$packageRoot = Join-Path $buildRoot "webview2\$WebView2Version"
$nupkg = Join-Path $packageRoot "Microsoft.Web.WebView2.$WebView2Version.nupkg"
$packageZip = Join-Path $packageRoot 'package.zip'
$expandedPackage = Join-Path $packageRoot 'package'
$distRoot = Join-Path $root 'dist\QMSLite'
$extensionRoot = Join-Path $distRoot 'extension'
$runtimeRoot = Join-Path $distRoot 'runtime'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'

if (-not (Test-Path -LiteralPath $csc -PathType Leaf)) { throw '需要 Windows x64 .NET Framework C# 编译器。' }
New-Item -ItemType Directory -Path $packageRoot,$distRoot,$extensionRoot,$runtimeRoot -Force | Out-Null

if (-not (Test-Path -LiteralPath $nupkg -PathType Leaf)) {
    $cachedNupkg = Join-Path $buildRoot "webview2\Microsoft.Web.WebView2.$WebView2Version.nupkg"
    if (Test-Path -LiteralPath $cachedNupkg -PathType Leaf) {
        Copy-Item -LiteralPath $cachedNupkg -Destination $nupkg -Force
    } else {
        $lowerVersion = $WebView2Version.ToLowerInvariant()
        $packageUrl = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$lowerVersion/microsoft.web.webview2.$lowerVersion.nupkg"
        Invoke-WebRequest -Uri $packageUrl -OutFile $nupkg -TimeoutSec 300
    }
}
Copy-Item -LiteralPath $nupkg -Destination $packageZip -Force
Expand-Archive -LiteralPath $packageZip -DestinationPath $expandedPackage -Force

$libraryRoot = Join-Path $expandedPackage 'lib\net462'
$coreDll = Join-Path $libraryRoot 'Microsoft.Web.WebView2.Core.dll'
$winFormsDll = Join-Path $libraryRoot 'Microsoft.Web.WebView2.WinForms.dll'
$loaderDll = Join-Path $expandedPackage 'runtimes\win-x64\native\WebView2Loader.dll'
foreach ($dependency in @($coreDll,$winFormsDll,$loaderDll)) {
    if (-not (Test-Path -LiteralPath $dependency -PathType Leaf)) { throw "WebView2 SDK 文件缺失：$dependency" }
}

$exe = Join-Path $distRoot 'QMSBrowser.exe'
& $csc /nologo /target:winexe /platform:x64 "/out:$exe" /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll "/r:$coreDll" "/r:$winFormsDll" (Join-Path $root 'QMSBrowser.cs')
if ($LASTEXITCODE -ne 0) { throw 'C# 浏览器程序编译失败。' }

Copy-Item -LiteralPath $coreDll,$winFormsDll,$loaderDll -Destination $distRoot -Force
Copy-Item -LiteralPath (Join-Path $root 'QMSBrowser.exe.config'),(Join-Path $root 'workbench.html') -Destination $distRoot -Force
Copy-Item -LiteralPath (Join-Path $root 'Install-QMS-Lite.ps1'),(Join-Path $root 'Install-QMS-Lite.bat'),(Join-Path $root 'README.md'),(Join-Path $root 'QMSBrowser.cs') -Destination $distRoot -Force
Copy-Item -LiteralPath (Join-Path $root 'manifest.json'),(Join-Path $root 'content.js'),(Join-Path $root 'sync.js') -Destination $extensionRoot -Force
Copy-Item -LiteralPath (Join-Path $expandedPackage 'LICENSE.txt') -Destination (Join-Path $distRoot 'WebView2-LICENSE.txt') -Force
Copy-Item -LiteralPath (Join-Path $expandedPackage 'NOTICE.txt') -Destination (Join-Path $distRoot 'WebView2-NOTICE.txt') -Force

$bootstrapper = Join-Path $buildRoot 'runtime\MicrosoftEdgeWebView2Setup.exe'
if (-not (Test-Path -LiteralPath $bootstrapper -PathType Leaf)) {
    $bootstrapper = Join-Path $runtimeRoot 'MicrosoftEdgeWebView2Setup.exe'
    Invoke-WebRequest -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrapper -TimeoutSec 300
}
Copy-Item -LiteralPath $bootstrapper -Destination $runtimeRoot -Force

$archive = Join-Path $root 'QMS_轻量工作台浏览器_v0.6.0.zip'
Compress-Archive -Path (Join-Path $distRoot '*') -DestinationPath $archive -CompressionLevel Optimal -Force
Write-Host "已构建：$archive" -ForegroundColor Green
