namespace Strongroom.Desktop;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Contains("--bridge-smoke")) return BridgeSmoke.Run().GetAwaiter().GetResult();
        if (args.Contains("--app-blocker-smoke")) return AppBlockerSmoke.Run().GetAwaiter().GetResult();
        if (args.Contains("--website-guard-smoke"))
        {
            var state = """{"session":{"endsAt":4102444800000,"status":"SEALED"},"categories":[{"enabled":true,"items":[{"enabled":true,"domain":"promise.org"},{"enabled":false,"domain":"example.com"}]}]}""";
            var pac = WindowsWebsiteGuard.BuildPac(state);
            if (!pac.Contains("promise.org") || pac.Contains("example.com") ||
                !WindowsWebsiteGuard.BuildPac("{}").Contains("DIRECT")) return 1;
            var folder = Path.Combine(Path.GetTempPath(), "StrongroomWebsiteGuardSmoke", Guid.NewGuid().ToString("N"));
            try
            {
                using (var smokeBridge = new BridgeServer(folder, 35338))
                {
                    smokeBridge.Start();
                    smokeBridge.SaveState("""{"commissioned":true,"subjects":[],"categories":[{"enabled":true,"items":[{"enabled":true,"domain":"promise.org"}]}],"browserSettings":{},"session":{"endsAt":4102444800000,"status":"SEALED"}}""");
                    using var client = new HttpClient();
                    var served = client.GetStringAsync("http://127.0.0.1:35338/strongroom.pac").GetAwaiter().GetResult();
                    if (!served.Contains("promise.org") || !served.Contains("PROXY 127.0.0.1:9")) return 1;
                }
                return 0;
            }
            finally
            {
                var root = Path.GetFullPath(Path.Combine(Path.GetTempPath(), "StrongroomWebsiteGuardSmoke"));
                if (Path.GetFullPath(folder).StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                    Directory.Delete(folder, recursive: true);
            }
        }
        if (args.Contains("--app-catalog-smoke"))
        {
            var apps = DesktopAppCatalog.Scan();
            File.WriteAllText(Path.Combine(Path.GetTempPath(), "StrongroomCatalogSmoke.txt"),
                $"found={apps.Count} installed={apps.Count(app => app.Source is "Installed" or "Registered")}");
            return apps.Count > 0 ? 0 : 1;
        }
        if (args.Contains("--dummy-app"))
        {
            ApplicationConfiguration.Initialize();
            Application.Run(new Form { Text = "STRONGROOM test target", Width = 360, Height = 150, ShowInTaskbar = true });
            return 0;
        }
        ApplicationConfiguration.Initialize();
        using var bridge = new BridgeServer();
        try { bridge.Start(); }
        catch (Exception error)
        {
            MessageBox.Show(
                $"STRONGROOM can open, but its browser connection is unavailable.\n\n{error.Message}",
                "Browser connection unavailable",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
        }
        using var appBlocker = new DesktopAppBlocker(bridge.StateJson);
        using var websiteGuard = new WindowsWebsiteGuard(bridge.StateJson, bridge.IsRunning);
        using var monitor = new DistractionMonitor(bridge.StateJson);
        var preferences = new DesktopPreferences();
        bridge.StateChanged += appBlocker.UpdateState;
        bridge.StateChanged += websiteGuard.UpdateState;
        bridge.StateChanged += monitor.UpdateState;
        Application.Run(new MainForm(bridge, appBlocker, websiteGuard, monitor, preferences, args.Contains("--background")));
        bridge.StateChanged -= appBlocker.UpdateState;
        bridge.StateChanged -= websiteGuard.UpdateState;
        bridge.StateChanged -= monitor.UpdateState;
        return 0;
    }
}
