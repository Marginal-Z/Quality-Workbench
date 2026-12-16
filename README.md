# QMS 独立工作台浏览器

Windows 10/11 x64 桌面工作台，内置自动化扩展和独立浏览器内核。程序不调用 Chrome、Edge 浏览器或系统共享的 WebView2 Runtime；.NET 和固定版 WebView2 都随软件单独提供，登录会话保存在当前 Windows 用户的本机配置目录。

## 下载与安装

每次推送到 `main` 后，GitHub Actions 会在 Windows 构建机生成两个 ZIP。打开仓库的 **Actions**，进入最新的 **Build QMS Workbench** 运行记录，在 **Artifacts** 下载：

- **Online**：软件包较小。解压后运行 `Install-QMS-Lite.bat`；安装器把固定版 WebView2 下载到软件自己的目录，不写入系统共享 Runtime。
- **Portable**：包含完整浏览器内核，可离线安装和运行，文件会大很多。解压后运行 `Install-QMS-Lite.bat`，或直接运行 `QMSBrowser.exe`。

安装器创建桌面快捷方式，程序安装到 `%LOCALAPPDATA%\Programs\Sharetronic\QMSLiteWorkbench`。首次登录 QMS 后，登录会话保存在 `%LOCALAPPDATA%\Sharetronic\QMSWorkbenchBrowser\UserData`。不要分享该目录。

## 本地构建

需要 Windows x64、PowerShell 7 和 .NET 10 SDK。在 Windows PowerShell 7 中运行：

```powershell
pwsh -NoProfile -File .\Build-QMS-Lite.ps1
```

构建会从 Microsoft 官方 WebView2 目录获取当前固定版 x64 内核，再生成：

- `dist\release\QMS_Workbench_0.7.0_win-x64_Online.zip`
- `dist\release\QMS_Workbench_0.7.0_win-x64_Portable.zip`

## 自动化流程

- **IQC**：逐单处理检验项为 PASS；下一步优先选择“组长确认”，没有时选择“环保检测”，再提交。
- **环保检测**：只提交页面已有检测值、日期和 PASS 结果；信息不完整或结果不合格时跳过；没有“组长确认”时暂停。
- **T100**：自动筛选收料工厂“泰国协创”和流程节点“同步T100”，每批最多 5 条；等待明确同步结果后继续。失败批次逐条重试并跳过失败项；结果不明确时暂停，避免重复同步。
- 顶部“扩展”菜单可添加、启用、停用或移除兼容 WebView2 Chromium 扩展。
- 自动流程运行期间可切换到其他软件；关闭工作台、电脑睡眠、网络中断或 QMS 登录会话过期时任务会暂停。

## 浏览器内核更新

便携包携带一个固定版 WebView2，不会随系统自动更新。每次 GitHub 构建都会从 Microsoft 官方目录选择最新固定版；要更新已安装的工作台，请关闭程序并运行新版包中的安装器。安装器会把新内核替换到应用目录，保留个人登录会话。

WebView2 固定版完整内核超过 250 MB，因此 **Portable** ZIP 会明显大于 **Online** ZIP。Microsoft 的固定版分发说明还要求应用自行安排内核更新。[固定版分发说明](https://learn.microsoft.com/microsoft-edge/webview2/concepts/distribution#the-fixed-version-runtime-distribution-mode)
