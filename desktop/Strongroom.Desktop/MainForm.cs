using System.Diagnostics;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Strongroom.Desktop;

internal sealed class MainForm : Form
{
    private readonly BridgeServer _bridge;
    private readonly DesktopAppBlocker _appBlocker;
    private readonly WindowsWebsiteGuard _websiteGuard;
    private readonly DistractionMonitor _monitor;
    private readonly DesktopPreferences _preferences;
    private readonly NotifyIcon _tray;
    private readonly bool _startBackground;
    private bool _exitRequested;
    private readonly WebView2 _webView = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(21, 23, 26) };
    private readonly System.Windows.Forms.Timer _activityTimer = new() { Interval = 30_000 };
    private readonly System.Windows.Forms.Timer _websiteTimer = new() { Interval = 5_000 };
    private bool _fullScreen;
    private Rectangle _restoreBounds;
    private FormWindowState _restoreWindowState;
    private FormBorderStyle _restoreBorderStyle;

    public MainForm(BridgeServer bridge, DesktopAppBlocker appBlocker, WindowsWebsiteGuard websiteGuard, DistractionMonitor monitor, DesktopPreferences preferences, bool startBackground)
    {
        _bridge = bridge;
        _appBlocker = appBlocker;
        _websiteGuard = websiteGuard;
        _monitor = monitor;
        _preferences = preferences;
        _startBackground = startBackground;
        Text = "STRONGROOM — Lock the world out. Study in.";
        MinimumSize = new Size(1024, 720);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;
        BackColor = Color.FromArgb(21, 23, 26);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        _tray = new NotifyIcon { Icon = Icon, Text = "Strongroom is monitoring locally", Visible = true };
        var menu = new ContextMenuStrip();
        menu.Items.Add("Open Strongroom", null, (_, _) => ShowFromTray());
        menu.Items.Add("Exit Strongroom", null, (_, _) => ExitFromTray());
        _tray.ContextMenuStrip = menu;
        _tray.DoubleClick += (_, _) => ShowFromTray();
        Controls.Add(_webView);
        Shown += async (_, _) => { await InitializeWebViewAsync(); if (_startBackground) HideToTray(); };
        FormClosing += OnFormClosing;
        _bridge.RemoteStateReceived += OnRemoteState;
        _bridge.StatsReceived += OnStats;
        _bridge.ConnectionChanged += OnConnection;
        _bridge.PairApprovalRequested += OnPairApprovalRequested;
        _bridge.CloudProfileRequested += OnCloudProfileRequested;
        _appBlocker.AppBlocked += OnAppBlocked;
        _monitor.StatsChanged += OnDistractionStats;
        _activityTimer.Tick += (_, _) => PostMessage("activity", "idleSeconds", ActivityMonitor.IdleSeconds().ToString());
        _activityTimer.Start();
        _websiteTimer.Tick += (_, _) => PostMessage("website-guard-status", "status", JsonSerializer.Serialize(_websiteGuard.Status));
        _websiteTimer.Start();
        FormClosed += (_, _) =>
        {
            _activityTimer.Stop();
            _activityTimer.Dispose();
            _websiteTimer.Stop();
            _websiteTimer.Dispose();
            _bridge.RemoteStateReceived -= OnRemoteState;
            _bridge.StatsReceived -= OnStats;
            _bridge.ConnectionChanged -= OnConnection;
            _bridge.PairApprovalRequested -= OnPairApprovalRequested;
            _bridge.CloudProfileRequested -= OnCloudProfileRequested;
            _appBlocker.AppBlocked -= OnAppBlocked;
            _monitor.StatsChanged -= OnDistractionStats;
            _tray.Visible = false;
            _tray.Dispose();
            menu.Dispose();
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
            var distractionStats = _monitor.StatsJson;
            var code = JsonSerializer.Serialize(_bridge.PairingCode);
            var extensionFolder = JsonSerializer.Serialize(webFolder);
            var script = $$"""
                Object.defineProperty(window, 'strongroomDesktop', {
                  value: {
                    initialState: {{state}},
                    initialStats: {{stats}},
                    initialDistractionStats: {{distractionStats}},
                    startupEnabled: {{(_preferences.StartupEnabled ? "true" : "false")}},
                    startupPrompted: {{(_preferences.StartupPrompted ? "true" : "false")}},
                    backgroundOnClose: {{(_preferences.BackgroundOnClose ? "true" : "false")}},
                    pairingCode: {{code}},
                    extensionFolder: {{extensionFolder}},
                    bridgeRunning: {{(_bridge.IsRunning ? "true" : "false")}},
                    websiteGuardStatus: {{JsonSerializer.Serialize(_websiteGuard.Status)}},
                    initialConnected: {{(_bridge.IsConnected ? "true" : "false")}},
                    postState: (state) => window.chrome.webview.postMessage({ type: 'state', state }),
                    clearStats: () => window.chrome.webview.postMessage({ type: 'clear-stats' }),
                    scanApps: () => window.chrome.webview.postMessage({ type: 'scan-apps' }),
                    chooseApp: () => window.chrome.webview.postMessage({ type: 'choose-app' }),
                    setFullscreen: (enabled) => window.chrome.webview.postMessage({ type: 'set-fullscreen', enabled }),
                    openExtensionFolder: () => window.chrome.webview.postMessage({ type: 'open-extension-folder' }),
                    openChromeExtensions: () => window.chrome.webview.postMessage({ type: 'open-chrome-extensions' }),
                    regeneratePairingCode: () => window.chrome.webview.postMessage({ type: 'regenerate-pairing-code' }),
                    confirmCloudProfile: (requestId, accepted) => window.chrome.webview.postMessage({ type: 'cloud-profile-confirm', requestId, accepted }),
                    setStartupEnabled: (enabled) => window.chrome.webview.postMessage({ type: 'startup-enabled', enabled }),
                    setStartupPrompted: () => window.chrome.webview.postMessage({ type: 'startup-prompted' }),
                    setBackgroundOnClose: (enabled) => window.chrome.webview.postMessage({ type: 'background-on-close', enabled }),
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
            if (root.TryGetProperty("type", out type) && type.GetString() == "regenerate-pairing-code")
                PostMessage("pairing-code", "code", JsonSerializer.Serialize(_bridge.RegeneratePairingCode()));
            if (root.TryGetProperty("type", out type) && type.GetString() == "cloud-profile-confirm" &&
                root.TryGetProperty("requestId", out var profileId) && profileId.ValueKind == JsonValueKind.String &&
                root.TryGetProperty("accepted", out var profileAccepted) && profileAccepted.ValueKind is JsonValueKind.True or JsonValueKind.False)
                _bridge.CompleteCloudProfile(profileId.GetString() ?? "", profileAccepted.GetBoolean());
            if (root.TryGetProperty("type", out type) && type.GetString() == "open-extension-folder")
            {
                var folder = Path.Combine(AppContext.BaseDirectory, "web");
                if (Directory.Exists(folder)) Process.Start(new ProcessStartInfo(folder) { UseShellExecute = true });
            }
            if (root.TryGetProperty("type", out type) && type.GetString() == "open-chrome-extensions")
            {
                var chrome = new[]
                {
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google", "Chrome", "Application", "chrome.exe"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google", "Chrome", "Application", "chrome.exe"),
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Google", "Chrome", "Application", "chrome.exe")
                }.FirstOrDefault(File.Exists);
                if (chrome is not null) Process.Start(new ProcessStartInfo(chrome, "chrome://extensions") { UseShellExecute = true });
                else MessageBox.Show("Chrome was not found. Install Chrome, then reopen Browser Setup.", "Chrome unavailable", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            if (root.TryGetProperty("type", out type) && type.GetString() == "startup-enabled" &&
                root.TryGetProperty("enabled", out var startup) && startup.ValueKind is JsonValueKind.True or JsonValueKind.False)
            {
                try { _preferences.SetStartupEnabled(startup.GetBoolean()); PostPreferences(); }
                catch (Exception error) { PostMessage("app-error", "message", JsonSerializer.Serialize($"Windows startup setting failed: {error.Message}")); }
            }
            if (root.TryGetProperty("type", out type) && type.GetString() == "startup-prompted")
            {
                _preferences.SetStartupPrompted();
                PostPreferences();
            }
            if (root.TryGetProperty("type", out type) && type.GetString() == "background-on-close" &&
                root.TryGetProperty("enabled", out var background) && background.ValueKind is JsonValueKind.True or JsonValueKind.False)
            {
                _preferences.SetBackgroundOnClose(background.GetBoolean());
                PostPreferences();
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
    private void OnDistractionStats(string json) => PostMessage("distraction-stats", "stats", json);
    private void PostPreferences() => PostMessage("desktop-preferences", "settings", JsonSerializer.Serialize(new
    {
        startupEnabled = _preferences.StartupEnabled,
        startupPrompted = _preferences.StartupPrompted,
        backgroundOnClose = _preferences.BackgroundOnClose
    }));

    private void HideToTray()
    {
        Hide();
        ShowInTaskbar = false;
    }

    private void ShowFromTray()
    {
        ShowInTaskbar = true;
        Show();
        WindowState = FormWindowState.Maximized;
        Activate();
    }

    private bool HasActiveSeal()
    {
        try
        {
            using var doc = JsonDocument.Parse(_bridge.StateJson ?? "null");
            return doc.RootElement.TryGetProperty("session", out var session) && session.ValueKind == JsonValueKind.Object &&
                session.TryGetProperty("endsAt", out var end) && end.GetInt64() > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        }
        catch { return false; }
    }

    private void ExitFromTray()
    {
        if (HasActiveSeal())
        {
            ShowFromTray();
            MessageBox.Show("A study seal is active. Use Break Seal or wait for the timer before exiting.", "Strongroom is sealed", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return;
        }
        _exitRequested = true;
        Close();
    }

    private void OnFormClosing(object? sender, FormClosingEventArgs args)
    {
        if (args.CloseReason == CloseReason.WindowsShutDown) return;
        if (!_exitRequested && (_preferences.BackgroundOnClose || HasActiveSeal()))
        {
            args.Cancel = true;
            HideToTray();
        }
    }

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

    private void OnPairApprovalRequested(string id, string origin)
    {
        if (IsDisposed || !IsHandleCreated) { _bridge.ResolvePairRequest(id, false); return; }
        BeginInvoke(() =>
        {
            if (IsDisposed) { _bridge.ResolvePairRequest(id, false); return; }
            ShowFromTray();
            Activate();
            var answer = MessageBox.Show(this,
                $"Allow this Chrome extension to connect to Strongroom on this PC?\n\n{origin}\n\nOnly approve if you just clicked Connect in the Strongroom extension.",
                "Approve browser connection", MessageBoxButtons.YesNo, MessageBoxIcon.Question,
                MessageBoxDefaultButton.Button2);
            _bridge.ResolvePairRequest(id, answer == DialogResult.Yes);
        });
    }

    private void OnCloudProfileRequested(string requestId, string url, string deviceKey)
    {
        if (IsDisposed || !IsHandleCreated) { _bridge.CompleteCloudProfile(requestId, false); return; }
        BeginInvoke(() =>
        {
            if (IsDisposed || _webView.CoreWebView2 is null) { _bridge.CompleteCloudProfile(requestId, false); return; }
            ShowFromTray();
            Activate();
            var answer = MessageBox.Show(this,
                $"Connect this Windows app to your Strongroom community profile?\n\nWebsite: {url}\n\nOnly completed focus totals and activity-checked minutes will sync. Browser history, blocked apps, notes, and flashcards stay here.\n\nOnly approve if you just clicked Connect on the website.",
                "Approve Strongroom profile", MessageBoxButtons.YesNo, MessageBoxIcon.Question,
                MessageBoxDefaultButton.Button2);
            if (answer != DialogResult.Yes) { _bridge.CompleteCloudProfile(requestId, false); return; }
            _webView.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new
            {
                type = "cloud-profile-request", requestId, url, deviceKey
            }));
        });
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
