using System.Diagnostics;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Strongroom.Desktop;

internal sealed class MainForm : Form
{
    private readonly BridgeServer _bridge;
    private readonly DesktopAppBlocker _appBlocker;
    private readonly WebView2 _webView = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(21, 23, 26) };
    private readonly System.Windows.Forms.Timer _activityTimer = new() { Interval = 30_000 };
    private bool _fullScreen;
    private Rectangle _restoreBounds;
    private FormWindowState _restoreWindowState;
    private FormBorderStyle _restoreBorderStyle;

    public MainForm(BridgeServer bridge, DesktopAppBlocker appBlocker)
    {
        _bridge = bridge;
        _appBlocker = appBlocker;
        Text = "STRONGROOM — Lock the world out. Study in.";
        MinimumSize = new Size(1024, 720);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;
        BackColor = Color.FromArgb(21, 23, 26);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Controls.Add(_webView);
        Shown += async (_, _) => await InitializeWebViewAsync();
        _bridge.RemoteStateReceived += OnRemoteState;
        _bridge.StatsReceived += OnStats;
        _bridge.ConnectionChanged += OnConnection;
        _appBlocker.AppBlocked += OnAppBlocked;
        _activityTimer.Tick += (_, _) => PostMessage("activity", "idleSeconds", ActivityMonitor.IdleSeconds().ToString());
        _activityTimer.Start();
        FormClosed += (_, _) =>
        {
            _activityTimer.Stop();
            _activityTimer.Dispose();
            _bridge.RemoteStateReceived -= OnRemoteState;
            _bridge.StatsReceived -= OnStats;
            _bridge.ConnectionChanged -= OnConnection;
            _appBlocker.AppBlocked -= OnAppBlocked;
        };
    }

    private async Task InitializeWebViewAsync()
    {
        var webFolder = Path.Combine(AppContext.BaseDirectory, "web");
        if (!File.Exists(Path.Combine(webFolder, "index.html")))
        {
            MessageBox.Show("The STRONGROOM web assets are missing. Rebuild the desktop release.", "Files missing",
                MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }
        try
        {
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Strongroom", "webview");
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: profile);
            await _webView.EnsureCoreWebView2Async(environment);
            var core = _webView.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping("strongroom.local", webFolder, CoreWebView2HostResourceAccessKind.DenyCors);
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.NavigationStarting += (_, args) =>
            {
                if (!args.Uri.StartsWith("https://strongroom.local/", StringComparison.OrdinalIgnoreCase))
                    args.Cancel = true;
            };
            core.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps)
                    Process.Start(new ProcessStartInfo(uri.ToString()) { UseShellExecute = true });
            };
            core.WebMessageReceived += OnWebMessage;
            var state = _bridge.StateJson ?? "null";
            var stats = _bridge.StatsJson ?? "null";
            var code = JsonSerializer.Serialize(_bridge.PairingCode);
            var extensionFolder = JsonSerializer.Serialize(webFolder);
            var script = $$"""
                Object.defineProperty(window, 'strongroomDesktop', {
                  value: {
                    initialState: {{state}},
                    initialStats: {{stats}},
                    pairingCode: {{code}},
                    extensionFolder: {{extensionFolder}},
                    bridgeRunning: {{(_bridge.IsRunning ? "true" : "false")}},
                    initialConnected: {{(_bridge.IsConnected ? "true" : "false")}},
                    postState: (state) => window.chrome.webview.postMessage({ type: 'state', state }),
                    clearStats: () => window.chrome.webview.postMessage({ type: 'clear-stats' }),
                    scanApps: () => window.chrome.webview.postMessage({ type: 'scan-apps' }),
                    chooseApp: () => window.chrome.webview.postMessage({ type: 'choose-app' }),
                    setFullscreen: (enabled) => window.chrome.webview.postMessage({ type: 'set-fullscreen', enabled }),
                    openExtensionFolder: () => window.chrome.webview.postMessage({ type: 'open-extension-folder' }),
                    listen: (handler) => {
                      const wrapped = (event) => handler(event.data);
                      window.chrome.webview.addEventListener('message', wrapped);
                      return () => window.chrome.webview.removeEventListener('message', wrapped);
                    }
                  },
                  writable: false
                });
                window.addEventListener('keydown', (event) => {
                  if (event.key !== 'F11' && event.key !== 'Escape') return;
                  event.preventDefault();
                  if (!event.repeat) window.chrome.webview.postMessage({ type: 'window-key', key: event.key });
                }, true);
                """;
            await core.AddScriptToExecuteOnDocumentCreatedAsync(script);
            core.NavigationCompleted += (_, _) => OnConnection(_bridge.IsConnected);
            core.Navigate("https://strongroom.local/index.html");
        }
        catch (Exception error)
        {
            MessageBox.Show($"STRONGROOM could not open its interface. Check that Microsoft Edge WebView2 Runtime is installed.\n\n{error.Message}",
                "Display unavailable", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        try
        {
            using var document = JsonDocument.Parse(args.WebMessageAsJson);
            var root = document.RootElement;
            if (root.TryGetProperty("type", out var type) && type.GetString() == "state" &&
                root.TryGetProperty("state", out var state))
                _bridge.SaveState(state.GetRawText());
            if (root.TryGetProperty("type", out type) && type.GetString() == "clear-stats")
                _bridge.ClearStats();
            if (root.TryGetProperty("type", out type) && type.GetString() == "open-extension-folder")
            {
                var folder = Path.Combine(AppContext.BaseDirectory, "web");
                if (Directory.Exists(folder)) Process.Start(new ProcessStartInfo(folder) { UseShellExecute = true });
            }
            if (root.TryGetProperty("type", out type) && type.GetString() == "set-fullscreen" &&
                root.TryGetProperty("enabled", out var enabled) && enabled.ValueKind is JsonValueKind.True or JsonValueKind.False)
                SetFullScreen(enabled.GetBoolean());
            if (root.TryGetProperty("type", out type) && type.GetString() == "window-key" &&
                root.TryGetProperty("key", out var key) && key.ValueKind == JsonValueKind.String)
            {
                if (key.GetString() == "F11") SetFullScreen(!_fullScreen);
                if (key.GetString() == "Escape" && _fullScreen) SetFullScreen(false);
            }
            if (root.TryGetProperty("type", out type) && type.GetString() == "scan-apps")
            {
                var scanThread = new Thread(() =>
                {
                    var apps = DesktopAppCatalog.Scan();
                    PostMessage("apps", "apps", JsonSerializer.Serialize(apps,
                        new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase }));
                }) { IsBackground = true };
                scanThread.SetApartmentState(ApartmentState.STA);
                scanThread.Start();
            }
            if (root.TryGetProperty("type", out type) && type.GetString() == "choose-app")
            {
                using var picker = new OpenFileDialog { Title = "Choose an application to block", Filter = "Applications (*.exe)|*.exe", CheckFileExists = true };
                if (picker.ShowDialog(this) == DialogResult.OK)
                {
                    if (DesktopAppCatalog.IsSelectable(picker.FileName))
                        PostMessage("chosen-app", "app", JsonSerializer.Serialize(new DesktopAppEntry(
                            Path.GetFileNameWithoutExtension(picker.FileName), picker.FileName, false, "Chosen file"),
                            new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase }));
                    else PostMessage("app-error", "message", JsonSerializer.Serialize("Windows system apps and STRONGROOM cannot be blocked."));
                }
            }
        }
        catch (JsonException) { }
    }

    private void OnRemoteState(string json) => PostMessage("remote-state", "state", json);
    private void OnStats(string json) => PostMessage("stats", "stats", json);
    private void OnConnection(bool connected) => PostMessage("bridge-status", "connected", connected ? "true" : "false");
    private void OnAppBlocked(string name) => PostMessage("app-blocked", "event", JsonSerializer.Serialize(new { name, at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() }));

    private void SetFullScreen(bool enabled)
    {
        if (_fullScreen == enabled) return;
        if (enabled)
        {
            _restoreBounds = Bounds;
            _restoreWindowState = WindowState;
            _restoreBorderStyle = FormBorderStyle;
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            Bounds = Screen.FromControl(this).Bounds;
            TopMost = true;
        }
        else
        {
            TopMost = false;
            FormBorderStyle = _restoreBorderStyle;
            Bounds = _restoreBounds;
            WindowState = _restoreWindowState;
        }
        _fullScreen = enabled;
        PostMessage("fullscreen-status", "enabled", enabled ? "true" : "false");
    }

    private void PostMessage(string type, string field, string rawValue)
    {
        if (IsDisposed || !IsHandleCreated) return;
        BeginInvoke(() =>
        {
            if (_webView.CoreWebView2 is null) return;
            _webView.CoreWebView2.PostWebMessageAsJson($"{{\"type\":{JsonSerializer.Serialize(type)},\"{field}\":{rawValue}}}");
        });
    }
}
