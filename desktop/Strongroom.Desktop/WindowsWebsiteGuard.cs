using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Win32;

namespace Strongroom.Desktop;

// Windows' per-user proxy configuration gives Chrome and Edge a local, extension-free site guard.
// The original PAC URL is never overwritten; we only restore values that still belong to us.
internal sealed class WindowsWebsiteGuard : IDisposable
{
    private const string InternetSettings = @"Software\Microsoft\Windows\CurrentVersion\Internet Settings";
    private const string PacUrl = "http://127.0.0.1:35327/strongroom.pac";
    private readonly object _gate = new();
    private readonly System.Threading.Timer _timer;
    private string? _state;
    private bool _bridgeRunning;
    public string Status { get; private set; } = "Ready";

    public WindowsWebsiteGuard(string? initialState, bool bridgeRunning)
    {
        _state = initialState;
        _bridgeRunning = bridgeRunning;
        _timer = new System.Threading.Timer(_ => Refresh(), null, TimeSpan.Zero, TimeSpan.FromSeconds(5));
    }

    public void UpdateState(string state) { lock (_gate) _state = state; Refresh(); }

    private void Refresh()
    {
        lock (_gate)
        {
            var active = _bridgeRunning && HasActiveDomains(_state);
            try
            {
                using var settings = Registry.CurrentUser.OpenSubKey(InternetSettings, writable: true);
                if (settings is null) { Status = "Windows proxy settings unavailable"; return; }
                var current = settings.GetValue("AutoConfigURL") as string;
                if (active)
                {
                    if (!string.IsNullOrWhiteSpace(current) && current != PacUrl)
                    { Status = "Another proxy configuration is active"; return; }
                    if (current != PacUrl && Convert.ToInt32(settings.GetValue("ProxyEnable") ?? 0) != 0)
                    { Status = "Another proxy configuration is active"; return; }
                    if (current != PacUrl)
                    {
                        settings.SetValue("AutoConfigURL", PacUrl, RegistryValueKind.String);
                        NotifyWindows();
                    }
                    Status = "Selected websites protected in Chrome and Edge";
                }
                else
                {
                    if (current == PacUrl)
                    {
                        settings.DeleteValue("AutoConfigURL", false);
                        NotifyWindows();
                    }
                    Status = _bridgeRunning ? "Ready for next seal" : "Local web guard offline";
                }
            }
            catch (Exception error) { Status = $"Web guard unavailable: {error.Message}"; }
        }
    }

    internal static bool HasActiveDomains(string? json)
    {
        try
        {
            using var document = JsonDocument.Parse(json ?? "{}");
            var root = document.RootElement;
            if (!root.TryGetProperty("session", out var session) || session.ValueKind != JsonValueKind.Object ||
                !session.TryGetProperty("endsAt", out var end) || !end.TryGetInt64(out var endsAt) ||
                endsAt <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) return false;
            if (session.TryGetProperty("status", out var status) && status.GetString() == "PASS_ACTIVE" &&
                session.TryGetProperty("passUntil", out var pass) && pass.TryGetInt64(out var passUntil) &&
                passUntil > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()) return false;
            return Domains(root).Count > 0;
        }
        catch { return false; }
    }

    internal static string BuildPac(string? json)
    {
        try
        {
            using var document = JsonDocument.Parse(json ?? "{}");
            if (!HasActiveDomains(json)) return "function FindProxyForURL(url, host) { return 'DIRECT'; }";
            var domains = JsonSerializer.Serialize(Domains(document.RootElement));
            return "function FindProxyForURL(url, host) { var h = host.toLowerCase(); var domains = " + domains +
                "; for (var i = 0; i < domains.length; i++) { var d = domains[i]; if (h === d || h.endsWith('.' + d)) return 'PROXY 127.0.0.1:9'; } return 'DIRECT'; }";
        }
        catch { return "function FindProxyForURL(url, host) { return 'DIRECT'; }"; }
    }

    private static List<string> Domains(JsonElement root)
    {
        var domains = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (!root.TryGetProperty("categories", out var categories) || categories.ValueKind != JsonValueKind.Array) return [];
        foreach (var category in categories.EnumerateArray())
        {
            if (!category.TryGetProperty("enabled", out var enabled) || enabled.ValueKind != JsonValueKind.True ||
                !category.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) continue;
            foreach (var item in items.EnumerateArray())
            {
                if (!item.TryGetProperty("enabled", out var itemEnabled) || itemEnabled.ValueKind != JsonValueKind.True ||
                    !item.TryGetProperty("domain", out var domain) || domain.ValueKind != JsonValueKind.String) continue;
                var value = (domain.GetString() ?? "").Trim().Trim('.').ToLowerInvariant();
                if (value.Length is > 3 and < 254 && Uri.CheckHostName(value) == UriHostNameType.Dns && value.Contains('.'))
                    domains.Add(value);
            }
        }
        return domains.OrderBy(value => value).ToList();
    }

    [DllImport("wininet.dll", SetLastError = true)]
    private static extern bool InternetSetOption(IntPtr handle, int option, IntPtr buffer, int length);
    private static void NotifyWindows()
    {
        InternetSetOption(IntPtr.Zero, 39, IntPtr.Zero, 0);
        InternetSetOption(IntPtr.Zero, 37, IntPtr.Zero, 0);
    }

    public void Dispose()
    {
        _timer.Dispose();
        lock (_gate)
        {
            try
            {
                using var settings = Registry.CurrentUser.OpenSubKey(InternetSettings, writable: true);
                if (settings?.GetValue("AutoConfigURL") as string == PacUrl)
                { settings.DeleteValue("AutoConfigURL", false); NotifyWindows(); }
            }
            catch { }
        }
    }
}
