using System;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Sharetronic.QMSBrowser
{
    internal static class Program
    {
        [STAThread]
        private static void Main()
        {
            Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new BrowserForm());
        }
    }

    internal sealed class BrowserForm : Form
    {
        private readonly WebView2 _view;
        private readonly Panel _toolbar;
        private readonly TableLayoutPanel _navigation;
        private readonly Button _back;
        private readonly Button _forward;
        private readonly Button _refresh;
        private readonly Button _home;
        private readonly Button _go;
        private readonly Button _extensions;
        private readonly TextBox _address;
        private readonly ContextMenuStrip _extensionsMenu;
        private readonly StatusStrip _statusStrip;
        private readonly ToolStripStatusLabel _status;
        private readonly string _profilePath;
        private readonly string _extensionPath;
        private readonly string _homePath;
        private bool _initialized;

        public BrowserForm()
        {
            Text = "QMS 轻量工作台";
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1480, 960);
            MinimumSize = new Size(1024, 680);
            BackColor = Color.FromArgb(242, 246, 249);
            Font = new Font("Microsoft YaHei UI", 9.5F, FontStyle.Regular, GraphicsUnit.Point);
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96F, 96F);

            string basePath = AppDomain.CurrentDomain.BaseDirectory;
            string dataRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Sharetronic", "QMSWorkbenchBrowser");
            _profilePath = Path.Combine(dataRoot, "UserData");
            _extensionPath = Path.Combine(basePath, "extension");
            _homePath = Path.Combine(basePath, "workbench.html");

            _toolbar = new Panel
            {
                Dock = DockStyle.Top,
                Height = 62,
                Padding = new Padding(12, 8, 12, 8),
                BackColor = Color.FromArgb(32, 59, 74)
            };
            _navigation = new TableLayoutPanel
            {
                Dock = DockStyle.Fill,
                ColumnCount = 7,
                RowCount = 1,
                BackColor = Color.FromArgb(32, 59, 74),
                Margin = Padding.Empty
            };
            _navigation.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 42F));
            _navigation.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 42F));
            _navigation.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 42F));
            _navigation.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 92F));
            _navigation.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
            _navigation.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 68F));
            _navigation.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 94F));

            _back = CreateToolbarButton("←", "后退", false, 17F);
            _forward = CreateToolbarButton("→", "前进", false, 17F);
            _back.Enabled = false;
            _forward.Enabled = false;
            _refresh = CreateToolbarButton("↻", "刷新", false, 15F);
            _home = CreateToolbarButton("工作台", "返回自动化工作台", false, 9.5F);
            _address = new TextBox
            {
                Dock = DockStyle.Fill,
                Margin = new Padding(5, 4, 7, 4),
                Font = new Font("Segoe UI", 10.5F, FontStyle.Regular, GraphicsUnit.Point),
                BorderStyle = BorderStyle.FixedSingle,
                BackColor = Color.FromArgb(249, 251, 252),
                ForeColor = Color.FromArgb(31, 49, 64),
                AccessibleName = "网址栏",
                AccessibleDescription = "输入网址后按 Enter 打开"
            };
            _go = CreateToolbarButton("打开", "打开输入的网址", true, 9.5F);
            _extensions = CreateToolbarButton("扩展  ▾", "管理浏览器扩展", false, 9F);
            _extensionsMenu = new ContextMenuStrip
            {
                Font = new Font("Microsoft YaHei UI", 9.5F, FontStyle.Regular, GraphicsUnit.Point),
                ShowImageMargin = false
            };
            _extensionsMenu.Opening += ExtensionsMenuOpening;
            _statusStrip = new StatusStrip
            {
                Dock = DockStyle.Bottom,
                SizingGrip = false,
                BackColor = Color.FromArgb(246, 249, 251),
                ForeColor = Color.FromArgb(65, 87, 103),
                Padding = new Padding(12, 2, 12, 2)
            };
            _status = new ToolStripStatusLabel("工作台已就绪")
            {
                Spring = true,
                TextAlign = ContentAlignment.MiddleLeft,
                ForeColor = Color.FromArgb(48, 104, 87)
            };
            _statusStrip.Items.Add(_status);

            _navigation.Controls.Add(_back, 0, 0);
            _navigation.Controls.Add(_forward, 1, 0);
            _navigation.Controls.Add(_refresh, 2, 0);
            _navigation.Controls.Add(_home, 3, 0);
            _navigation.Controls.Add(_address, 4, 0);
            _navigation.Controls.Add(_go, 5, 0);
            _navigation.Controls.Add(_extensions, 6, 0);
            _toolbar.Controls.Add(_navigation);

            _view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.White };
            Controls.Add(_view);
            Controls.Add(_statusStrip);
            Controls.Add(_toolbar);

            _back.Click += delegate { if (_view.CoreWebView2 != null && _view.CoreWebView2.CanGoBack) _view.CoreWebView2.GoBack(); };
            _forward.Click += delegate { if (_view.CoreWebView2 != null && _view.CoreWebView2.CanGoForward) _view.CoreWebView2.GoForward(); };
            _refresh.Click += delegate { if (_view.CoreWebView2 != null) _view.CoreWebView2.Reload(); };
            _home.Click += delegate { NavigateHome(); };
            _go.Click += delegate { NavigateAddress(); };
            _extensions.Click += delegate { _extensionsMenu.Show(_extensions, new Point(0, _extensions.Height)); };
            _address.KeyDown += AddressKeyDown;
            Shown += InitializeBrowser;
        }

        private async void InitializeBrowser(object sender, EventArgs e)
        {
            if (_initialized) return;
            _initialized = true;
            try
            {
                if (!File.Exists(Path.Combine(_extensionPath, "manifest.json")))
                    throw new FileNotFoundException("找不到内置 QMS 自动化扩展。请重新运行安装包。", Path.Combine(_extensionPath, "manifest.json"));
                if (!File.Exists(_homePath))
                    throw new FileNotFoundException("找不到工作台页面。请重新运行安装包。", _homePath);

                Directory.CreateDirectory(_profilePath);
                string downloads = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads", "QMS");
                Directory.CreateDirectory(downloads);
                string fixedRuntimePath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "runtime");
                if (!File.Exists(Path.Combine(fixedRuntimePath, "msedgewebview2.exe")))
                    throw new FileNotFoundException("找不到随软件附带的浏览器内核。请重新下载完整离线包，或运行在线安装包完成内核下载。", fixedRuntimePath);

                CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions();
                options.AreBrowserExtensionsEnabled = true;
                options.AdditionalBrowserArguments = "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
                CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(fixedRuntimePath, _profilePath, options);
                await _view.EnsureCoreWebView2Async(environment);

                CoreWebView2 core = _view.CoreWebView2;
                core.Settings.IsZoomControlEnabled = true;
                core.Settings.IsPasswordAutosaveEnabled = true;
                core.Profile.DefaultDownloadFolderPath = downloads;
                core.NavigationStarting += NavigationStarting;
                core.NavigationCompleted += NavigationCompleted;
                core.SourceChanged += SourceChanged;
                core.DocumentTitleChanged += DocumentTitleChanged;
                core.HistoryChanged += HistoryChanged;
                core.NewWindowRequested += NewWindowRequested;

                var installed = await core.Profile.GetBrowserExtensionsAsync();
                var extension = installed.FirstOrDefault(item => item.Name == "QMS 轻量工作台");
                if (extension == null)
                {
                    await core.Profile.AddBrowserExtensionAsync(_extensionPath);
                    SetStatus("自动化扩展已加载", Color.FromArgb(23, 122, 91));
                }
                else
                {
                    if (!extension.IsEnabled) await extension.EnableAsync(true);
                    SetStatus("自动化扩展已就绪", Color.FromArgb(23, 122, 91));
                }

                NavigateHome();
            }
            catch (Exception ex)
            {
                string message = ex.Message;
                if (ex is WebView2RuntimeNotFoundException)
                    message = "没有找到可用的应用内置 WebView2 内核。请重新运行 QMS 工作台安装程序修复应用目录；程序不会安装或依赖系统共享 Runtime。\r\n\r\n" + ex.Message;
                MessageBox.Show(this, message, "QMS 轻量工作台启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        private void NavigateHome()
        {
            if (_view.CoreWebView2 == null) return;
            _view.CoreWebView2.Navigate(new Uri(_homePath).AbsoluteUri);
        }

        private void NavigateAddress()
        {
            if (_view.CoreWebView2 == null) return;
            string input = (_address.Text ?? string.Empty).Trim();
            if (input.Length == 0) return;

            Uri target;
            if (!Uri.TryCreate(input, UriKind.Absolute, out target))
            {
                if (input.IndexOf(' ') >= 0)
                {
                    _status.Text = "请输入完整网址";
                    return;
                }
                if (!input.Contains("://")) input = "https://" + input;
                if (!Uri.TryCreate(input, UriKind.Absolute, out target))
                {
                    _status.Text = "网址格式无效";
                    return;
                }
            }
            if (target.Scheme != Uri.UriSchemeHttp && target.Scheme != Uri.UriSchemeHttps && target.Scheme != Uri.UriSchemeFile)
            {
                _status.Text = "仅支持网页和本地工作台地址";
                return;
            }
            _view.CoreWebView2.Navigate(target.AbsoluteUri);
        }

        private void AddressKeyDown(object sender, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.Enter)
            {
                e.Handled = true;
                e.SuppressKeyPress = true;
                NavigateAddress();
            }
        }

        private Button CreateToolbarButton(string text, string accessibleName, bool primary, float fontSize)
        {
            Color accent = Color.FromArgb(31, 111, 155);
            Color chrome = Color.FromArgb(42, 77, 94);
            Button button = new Button
            {
                Text = text,
                Dock = DockStyle.Fill,
                Margin = new Padding(3, 2, 3, 2),
                FlatStyle = FlatStyle.Flat,
                UseVisualStyleBackColor = false,
                BackColor = primary ? accent : chrome,
                ForeColor = Color.FromArgb(237, 245, 247),
                Font = new Font(text == "←" || text == "→" || text == "↻" ? "Segoe UI Symbol" : "Microsoft YaHei UI", fontSize, FontStyle.Regular, GraphicsUnit.Point),
                Cursor = Cursors.Hand,
                AccessibleName = accessibleName,
                TabStop = true
            };
            button.FlatAppearance.BorderSize = 0;
            button.FlatAppearance.MouseOverBackColor = primary ? Color.FromArgb(24, 93, 132) : Color.FromArgb(52, 95, 115);
            button.FlatAppearance.MouseDownBackColor = primary ? Color.FromArgb(19, 77, 110) : Color.FromArgb(61, 110, 129);
            return button;
        }

        private async void ExtensionsMenuOpening(object sender, System.ComponentModel.CancelEventArgs e)
        {
            _extensionsMenu.Items.Clear();
            ToolStripMenuItem add = new ToolStripMenuItem("添加已解压扩展…");
            add.Click += AddExtensionClicked;
            _extensionsMenu.Items.Add(add);
            _extensionsMenu.Items.Add(new ToolStripSeparator());

            if (_view.CoreWebView2 == null)
            {
                _extensionsMenu.Items.Add(new ToolStripMenuItem("浏览器尚未就绪") { Enabled = false });
                return;
            }

            try
            {
                var extensions = await _view.CoreWebView2.Profile.GetBrowserExtensionsAsync();
                if (extensions.Count == 0)
                {
                    _extensionsMenu.Items.Add(new ToolStripMenuItem("暂无已安装扩展") { Enabled = false });
                    return;
                }

                foreach (CoreWebView2BrowserExtension extension in extensions)
                {
                    ToolStripMenuItem extensionMenu = new ToolStripMenuItem(extension.Name);
                    string toggleText = extension.IsEnabled ? "停用" : "启用";
                    extensionMenu.DropDownItems.Add(new ToolStripMenuItem(toggleText, null, async delegate
                    {
                        await extension.EnableAsync(!extension.IsEnabled);
                        SetStatus(extension.Name + (extension.IsEnabled ? " 已启用" : " 已停用"), Color.FromArgb(23, 122, 91));
                    }));
                    extensionMenu.DropDownItems.Add(new ToolStripMenuItem("卸载…", null, async delegate
                    {
                        DialogResult answer = MessageBox.Show(this, "确定卸载扩展“" + extension.Name + "”吗？", "卸载扩展", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                        if (answer != DialogResult.Yes) return;
                        await extension.RemoveAsync();
                        SetStatus("已卸载扩展：" + extension.Name, Color.FromArgb(95, 112, 139));
                    }));
                    _extensionsMenu.Items.Add(extensionMenu);
                }
            }
            catch (Exception)
            {
                _extensionsMenu.Items.Add(new ToolStripMenuItem("无法读取扩展列表") { Enabled = false });
                SetStatus("扩展列表读取失败", Color.FromArgb(180, 55, 55));
            }
        }

        private async void AddExtensionClicked(object sender, EventArgs e)
        {
            using (FolderBrowserDialog picker = new FolderBrowserDialog())
            {
                picker.Description = "选择包含 manifest.json 的已解压浏览器扩展文件夹";
                picker.ShowNewFolderButton = false;
                if (picker.ShowDialog(this) != DialogResult.OK) return;
                if (!File.Exists(Path.Combine(picker.SelectedPath, "manifest.json")))
                {
                    MessageBox.Show(this, "所选文件夹中没有 manifest.json。", "无法添加扩展", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }

                try
                {
                    CoreWebView2BrowserExtension extension = await _view.CoreWebView2.Profile.AddBrowserExtensionAsync(picker.SelectedPath);
                    SetStatus("已添加扩展：" + extension.Name, Color.FromArgb(23, 122, 91));
                }
                catch (Exception ex)
                {
                    MessageBox.Show(this, ex.Message, "扩展添加失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }

        private void NavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            _address.Text = e.Uri;
            _status.Text = "正在加载…";
            _status.ForeColor = Color.FromArgb(95, 112, 139);
        }

        private void NavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            _status.Text = e.IsSuccess ? "就绪" : "页面加载失败";
            _status.ForeColor = e.IsSuccess ? Color.FromArgb(23, 122, 91) : Color.FromArgb(180, 55, 55);
            UpdateNavigationButtons();
        }

        private void SourceChanged(object sender, CoreWebView2SourceChangedEventArgs e)
        {
            if (_view.CoreWebView2 != null) _address.Text = _view.CoreWebView2.Source;
        }

        private void DocumentTitleChanged(object sender, object e)
        {
            string title = _view.CoreWebView2 == null ? "QMS 轻量工作台" : _view.CoreWebView2.DocumentTitle;
            Text = string.IsNullOrWhiteSpace(title) ? "QMS 轻量工作台" : title + " - QMS 轻量工作台";
        }

        private void HistoryChanged(object sender, object e)
        {
            UpdateNavigationButtons();
        }

        private void NewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            if (!string.IsNullOrWhiteSpace(e.Uri) && _view.CoreWebView2 != null)
                _view.CoreWebView2.Navigate(e.Uri);
        }

        private void UpdateNavigationButtons()
        {
            if (_view.CoreWebView2 == null) return;
            _back.Enabled = _view.CoreWebView2.CanGoBack;
            _forward.Enabled = _view.CoreWebView2.CanGoForward;
        }

        private void SetStatus(string text, Color color)
        {
            _status.Text = text;
            _status.ForeColor = color;
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == (Keys.Control | Keys.L))
            {
                _address.Focus();
                _address.SelectAll();
                return true;
            }
            if (keyData == (Keys.Control | Keys.R))
            {
                if (_view.CoreWebView2 != null) _view.CoreWebView2.Reload();
                return true;
            }
            if (keyData == (Keys.Alt | Keys.Left))
            {
                if (_view.CoreWebView2 != null && _view.CoreWebView2.CanGoBack) _view.CoreWebView2.GoBack();
                return true;
            }
            if (keyData == (Keys.Alt | Keys.Right))
            {
                if (_view.CoreWebView2 != null && _view.CoreWebView2.CanGoForward) _view.CoreWebView2.GoForward();
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }
    }
}
