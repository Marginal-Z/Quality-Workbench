# QMS 独立工作台浏览器

Windows 10/11 x64 和 Android 8.0+ 工作台，桌面版与 Android 版都将浏览器内核和 QMS 自动化扩展打包在应用中。Windows 版不调用 Chrome、Edge 浏览器或系统共享的 WebView2 Runtime；Android 版使用随 APK 携带的 Mozilla GeckoView，不依赖设备系统 WebView。登录会话保存在各自应用的私有数据目录。

## 下载与安装

每次推送到 `main` 后，GitHub Actions 会分别生成 Windows 在线包、Windows 离线包和 Android ARM64/ARMv7 预览 APK。打开仓库的 **Actions**，进入最新的 **Build QMS Workbench** 运行记录，在 **Artifacts** 选择需要的独立产物：

- **Windows Online**：软件包较小。解压后运行 `Install-QMS-Lite.bat`；安装器把固定版 WebView2 下载到软件自己的目录，不写入系统共享 Runtime。
- **Windows Offline**：包含完整浏览器内核，可离线安装，文件会大很多。解压后运行 `Install-QMS-Lite.bat`；安装器会把整个工作台安装到当前用户目录。
- **Android ARM64 / ARMv7**：预览版 APK 使用临时调试签名，只用于体验；正式签名包会在 `v*` 标签发布后出现在 GitHub Releases。

安装器创建桌面快捷方式，程序安装到 `%LOCALAPPDATA%\Programs\Sharetronic\QMSLiteWorkbench`。首次登录 QMS 后，登录会话保存在 `%LOCALAPPDATA%\Sharetronic\QMSWorkbenchBrowser\UserData`。不要分享该目录。

## 本地构建

需要 Windows x64、PowerShell 7 和 .NET 10 SDK。在 Windows PowerShell 7 中运行：

```powershell
pwsh -NoProfile -File .\Build-QMS-Lite.ps1
```

构建会从 Microsoft 官方 WebView2 目录获取当前固定版 x64 内核，再生成：

- `dist\release\QMS_Workbench_0.8.0_win-x64_Online.zip`
- `dist\release\QMS_Workbench_0.8.0_win-x64_Offline.zip`

Android 工程位于 `android`，使用 Java 17、Android Gradle Plugin 和 Mozilla GeckoView。为控制 APK 体积并覆盖常见 64 位与旧款 32 位 ARM 设备，GitHub 分别构建 ARM64 与 ARMv7 两个 APK。第三方组件说明见 [android/THIRD-PARTY-NOTICES.md](android/THIRD-PARTY-NOTICES.md)。

在 GitHub Actions 中发布签名 Android APK，需要仓库 Actions secrets：`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。私钥文件不得提交到源码仓库；正式 APK 使用固定签名以支持后续覆盖更新。

## 自动化流程

- **IQC**：逐单处理检验项为 PASS；下一步优先选择“组长确认”，没有时选择“环保检测”，再提交。
- **环保检测**：只提交页面已有检测值、日期和 PASS 结果；信息不完整或结果不合格时跳过；没有“组长确认”时暂停。
- **T100**：自动筛选收料工厂“泰国协创”和流程节点“同步T100”，每批最多 5 条；等待明确同步结果后继续。失败批次逐条重试并跳过失败项；结果不明确时暂停，避免重复同步。
- 顶部“扩展”菜单可添加、启用、停用或移除兼容 WebView2 Chromium 扩展。
- 自动流程运行期间可切换到其他软件；关闭工作台、电脑睡眠、网络中断或 QMS 登录会话过期时任务会暂停。
- Android 版复用相同 QMS 自动化脚本，并默认开启带通知的前台服务来保持工作台进程；可在菜单关闭，也可从通知栏停止。系统强制停止应用或厂商省电策略仍可能中断运行。

## 浏览器内核更新

Windows 离线包携带固定版 WebView2，不会随系统自动更新。每次 GitHub 构建都会从 Microsoft 官方目录选择最新固定版；要更新已安装的工作台，请关闭程序并运行新版包中的安装器。安装器会把新内核替换到应用目录，保留个人登录会话。Android 包内含 GeckoView，后续需重新发布新版 APK 才会更新内核。

WebView2 固定版完整内核超过 250 MB，因此 **Windows Offline** ZIP 会明显大于 **Windows Online** ZIP。Android APK 也因自带 GeckoView 而大于普通 WebView 应用。Microsoft 的固定版分发说明要求应用自行安排内核更新。[固定版分发说明](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution#the-fixed-version-runtime-distribution-mode)；[GeckoView 快速开始](https://mozilla.github.io/geckoview/consumer/docs/geckoview-quick-start)
