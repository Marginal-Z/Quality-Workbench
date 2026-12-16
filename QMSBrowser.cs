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
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new BrowserForm());
        }
    }

    internal sealed class BrowserForm : Form
    {
        private readonly WebView2 _view;
        private readonly ToolStrip _toolbar;
        private readonly ToolStripButton _back;
        private readonly ToolStripButton _forward;
        private readonly ToolStripButton _refresh;
        private readonly ToolStripButton _home;
        private readonly ToolStripButton _go;
        private readonly ToolStripDropDownButton _extensions;
        private readonly ToolStripTextBox _address;
        private readonly ToolStripLabel _status;
        private readonly string _profilePath;
        private readonly string _extensionPath;
        private readonly string _homePath;
        private bool _initialized;

        public BrowserForm()
        {
            Text = "QMS 轻量工作台";
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1360, 900);
            MinimumSize = new Size(920, 620);
            BackColor = Color.FromArgb(246, 248, 252);
            Font = new Font("Microsoft YaHei UI", 9F, FontStyle.Regular, GraphicsUnit.Point);

            string basePath = AppDomain.CurrentDomain.BaseDirectory;
            string dataRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Sharetronic", "QMSWorkbenchBrowser");
            _profilePath = Path.Combine(dataRoot, "UserData");
            _extensionPath = Path.Combine(basePath, "extension");
            _homePath = Path.Combine(basePath, "workbench.html");

            _toolbar = new ToolStrip();
            _toolbar.GripStyle = ToolStripGripStyle.Hidden;
            _toolbar.Padding = new Padding(8, 5, 8, 5);
            _toolbar.BackColor = Color.White;
            _toolbar.RenderMode = ToolStripRenderMode.System;

            _back = new ToolStripButton("‹") { ToolTipText = "后退", Font = new Font("Segoe UI", 16F, FontStyle.Regular), DisplayStyle = ToolStripItemDisplayStyle.Text, Enabled = false, AutoSize = false, Width = 34 };
            _forward = new ToolStripButton("›") { ToolTipText = "前进", Font = new Font("Segoe UI", 16F, FontStyle.Regular), DisplayStyle = ToolStripItemDisplayStyle.Text, Enabled = false, AutoSize = false, Width = 34 };
            _refresh = new ToolStripButton("⟳") { ToolTipText = "刷新", Font = new Font("Segoe UI Symbol", 13F, FontStyle.Regular), DisplayStyle = ToolStripItemDisplayStyle.Text, AutoSize = false, Width = 34 };
            _home = new ToolStripButton("工作台") { ToolTipText = "返回自动化工作台", DisplayStyle = ToolStripItemDisplayStyle.Text, AutoSize = false, Width = 66 };
            _address = new ToolStripTextBox { AutoSize = false, Width = 720, Font = new Font("Microsoft YaHei UI", 10F), ToolTipText = "输入网址" };
            _go = new ToolStripButton("打开") { DisplayStyle = ToolStripItemDisplayStyle.Text, AutoSize = false, Width = 52 };
            _extensions = new ToolStripDropDownButton("扩展") { ToolTipText = "管理浏览器扩展" };
            _status = new ToolStripLabel("QMS 轻量工作台");
            _status.Alignment = ToolStripItemAlignment.Right;
            _status.ForeColor = Color.FromArgb(95, 112, 139);

            _toolbar.Items.AddRange(new ToolStripItem[] { _back, _forward, _refresh, _home, new ToolStripSeparator(), _address, _go, _extensions, _status });

            _view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.White };
            Controls.Add(_view);
            Controls.Add(_toolbar);

            _back.Click += delegate { if (_view.CoreWebView2 != null && _view.CoreWebView2.CanGoBack) _view.CoreWebView2.GoBack(); };
            _forward.Click += delegate { if (_view.CoreWebView2 != null && _view.CoreWebView2.CanGoForward) _view.CoreWebView2.GoForward(); };
            _refresh.Click += delegate { if (_view.CoreWebView2 != null) _view.CoreWebView2.Reload(); };
            _home.Click += delegate { NavigateHome(); };
            _go.Click += delegate { NavigateAddress(); };
            _extensions.DropDownOpening += ExtensionsDropDownOpening;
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

                CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions();
                options.AreBrowserExtensionsEnabled = true;
                options.AdditionalBrowserArguments = "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
                CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, _profilePath, options);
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
                    message = "此电脑没有 Microsoft Edge WebView2 Runtime。请重新运行安装程序安装运行时，然后再打开工作台。\r\n\r\n" + ex.Message;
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

        private async void ExtensionsDropDownOpening(object sender, EventArgs e)
        {
            _extensions.DropDownItems.Clear();
            ToolStripMenuItem add = new ToolStripMenuItem("添加已解压扩展…");
            add.Click += AddExtensionClicked;
            _extensions.DropDownItems.Add(add);
            _extensions.DropDownItems.Add(new ToolStripSeparator());

            if (_view.CoreWebView2 == null)
            {
                _extensions.DropDownItems.Add(new ToolStripMenuItem("浏览器尚未就绪") { Enabled = false });
                return;
            }

            try
            {
                var extensions = await _view.CoreWebView2.Profile.GetBrowserExtensionsAsync();
                if (extensions.Count == 0)
                {
                    _extensions.DropDownItems.Add(new ToolStripMenuItem("暂无已安装扩展") { Enabled = false });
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
                    _extensions.DropDownItems.Add(extensionMenu);
                }
            }
            catch (Exception)
            {
                _extensions.DropDownItems.Add(new ToolStripMenuItem("无法读取扩展列表") { Enabled = false });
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
