# QMS 轻量工作台浏览器

一个独立 Windows 10/11 x64 桌面工作台，用 WebView2 内核显示 QMS 页面，内置现有自动化扩展。它保留独立窗口、网址栏、前进/后退、刷新、工作台入口和扩展管理；不需要安装 Chrome 或手动加载扩展。

## 从源码构建和安装

在 Windows PowerShell 7 中运行：

```powershell
pwsh -NoProfile -File .\Build-QMS-Lite.ps1
```

构建脚本会使用 .NET Framework x64 编译器，并在本机没有缓存时从 NuGet 下载 WebView2 SDK、从 Microsoft 下载官方 Runtime Bootstrapper。构建完成后，在项目根目录生成 `QMS_轻量工作台浏览器_v0.6.0.zip`。解压后双击 `Install-QMS-Lite.bat`，程序会安装到当前 Windows 用户目录并创建桌面快捷方式。

如果电脑还没有 WebView2 Runtime，安装程序会运行微软官方 Bootstrapper；首次缺少 Runtime 时需要联网。Runtime 之后由 Microsoft 自动更新。首次打开 QMS 页面时登录自己的账号。会话保存在 `%LOCALAPPDATA%\Sharetronic\QMSWorkbenchBrowser\UserData`，和日常浏览器隔离。

工作台本体和安装包很小；只有缺少 WebView2 Runtime 的电脑才需要额外下载运行时。运行时安装完成后，双击桌面上的“QMS 轻量工作台”即可打开。

## 功能

- **IQC**：逐单处理检验项为 PASS；下一步优先选择“组长确认”，没有时选择“环保检测”，再提交。
- **环保检测**：只检查 QMS 中已有检测值、必填检测日期和 PASS 结果，不会自动编造数据。缺值、缺日期或非 PASS 时跳过该单并继续；没有“组长确认”时暂停，不提交。
- **T100**：自动筛选收料工厂“泰国协创”和流程节点“同步T100”，每批最多 5 条；等待明确同步结果后继续。失败批次刷新后逐条重试并跳过失败项；结果不明确时暂停，避免重复同步。
- 顶部“扩展”菜单可添加、启用、停用或移除已解压扩展。扩展需兼容 WebView2 的 Chromium 扩展接口；已添加的扩展目录不要移动或删除。
- 工作台启动自动流程后可以切换到其他软件；关闭工作台、电脑睡眠、网络中断或 QMS 登录会话过期时任务会暂停。

## 分享

把构建生成的 ZIP 安装包发给同事即可。每个人在自己的电脑安装，并使用自己的 QMS 账号。不要分享 `%LOCALAPPDATA%\Sharetronic\QMSWorkbenchBrowser\UserData`，里面包含个人登录会话。

## 更新

WebView2 Runtime 自动更新。工作台或扩展代码有新版本时，先关闭工作台，再运行新版 ZIP 内的 `Install-QMS-Lite.bat`；程序目录会更新，个人登录配置会保留。
