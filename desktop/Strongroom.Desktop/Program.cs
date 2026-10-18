namespace Strongroom.Desktop;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Contains("--bridge-smoke")) return BridgeSmoke.Run().GetAwaiter().GetResult();
        if (args.Contains("--app-blocker-smoke")) return AppBlockerSmoke.Run().GetAwaiter().GetResult();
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
        using var monitor = new DistractionMonitor(bridge.StateJson);
        var preferences = new DesktopPreferences();
        bridge.StateChanged += appBlocker.UpdateState;
        bridge.StateChanged += monitor.UpdateState;
        Application.Run(new MainForm(bridge, appBlocker, monitor, preferences, args.Contains("--background")));
        bridge.StateChanged -= appBlocker.UpdateState;
        bridge.StateChanged -= monitor.UpdateState;
        return 0;
    }
}
