using System.Diagnostics;
using System.Text.Json;

namespace Strongroom.Desktop;

internal sealed class DesktopAppBlocker : IDisposable
{
    private readonly CancellationTokenSource _stop = new();
    private readonly Task _worker;
    private readonly object _gate = new();
    private readonly Dictionary<int, DateTime> _closing = [];
    private HashSet<string> _paths = new(StringComparer.OrdinalIgnoreCase);
    private HashSet<string> _names = new(StringComparer.OrdinalIgnoreCase);
    private long _endsAt;
    private long _passUntil;
    private bool _passActive;
    public event Action<string>? AppBlocked;

    public DesktopAppBlocker(string? initialState)
    {
        UpdateState(initialState);
        _worker = Task.Run(() => RunAsync(_stop.Token));
    }

    public void UpdateState(string? json)
    {
        var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        long endsAt = 0, passUntil = 0;
        bool passActive = false;
        try
        {
            if (json is not null)
            {
                using var document = JsonDocument.Parse(json);
                var root = document.RootElement;
                if (root.TryGetProperty("blockedApps", out var rules) && rules.ValueKind == JsonValueKind.Array)
                    foreach (var rule in rules.EnumerateArray().Take(100))
                        if (rule.TryGetProperty("enabled", out var enabled) && enabled.ValueKind == JsonValueKind.True &&
                            rule.TryGetProperty("path", out var path) && DesktopAppCatalog.IsSafeRulePath(path.GetString()))
                        {
                            var full = Path.GetFullPath(Environment.ExpandEnvironmentVariables(path.GetString()!.Trim('"')));
                            if (rule.TryGetProperty("matchMode", out var mode) && mode.ValueKind == JsonValueKind.String && mode.GetString() == "path") paths.Add(full);
                            else names.Add(Path.GetFileNameWithoutExtension(full));
                        }
                if (root.TryGetProperty("browserSettings", out var browserSettings) &&
                    browserSettings.TryGetProperty("blockBrowsers", out var blockBrowsers) && blockBrowsers.ValueKind == JsonValueKind.True)
                    foreach (var browser in new[] { "chrome", "msedge", "firefox", "brave", "opera", "vivaldi" }) names.Add(browser);
                if (root.TryGetProperty("session", out var session) && session.ValueKind == JsonValueKind.Object)
                {
                    if (session.TryGetProperty("endsAt", out var end) && end.TryGetInt64(out var value)) endsAt = value;
                    if (session.TryGetProperty("passUntil", out var pass) && pass.TryGetInt64(out value)) passUntil = value;
                    passActive = session.TryGetProperty("status", out var status) && status.GetString() == "PASS_ACTIVE";
                }
            }
        }
        catch { /* Invalid state disables the native blocker. */ }
        lock (_gate)
        {
            if (!_paths.SetEquals(paths) || !_names.SetEquals(names) || _endsAt != endsAt || _passUntil != passUntil || _passActive != passActive)
                _closing.Clear();
            _paths = paths;
            _names = names;
            _endsAt = endsAt;
            _passUntil = passUntil;
            _passActive = passActive;
        }
    }

    private async Task RunAsync(CancellationToken cancellationToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(400));
        try
        {
            while (await timer.WaitForNextTickAsync(cancellationToken)) ScanOnce();
        }
        catch (OperationCanceledException) { }
    }

    private void ScanOnce()
    {
        HashSet<string> paths;
        HashSet<string> names;
        lock (_gate)
        {
            var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (_endsAt <= now || (_passActive && _passUntil > now) || (_paths.Count == 0 && _names.Count == 0))
            {
                _closing.Clear();
                return;
            }
            paths = new HashSet<string>(_paths, StringComparer.OrdinalIgnoreCase);
            names = new HashSet<string>(_names, StringComparer.OrdinalIgnoreCase);
        }
        var seen = new HashSet<int>();
        var candidates = paths.Select(Path.GetFileNameWithoutExtension).Concat(names).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var sessionId = Process.GetCurrentProcess().SessionId;
        foreach (var process in Process.GetProcesses())
        {
            using (process)
            {
                try
                {
                    if (process.Id == Environment.ProcessId || process.SessionId != sessionId || !candidates.Contains(process.ProcessName)) continue;
                    var path = process.MainModule?.FileName;
                    if (path is null || !DesktopAppCatalog.IsSelectable(path) ||
                        (!paths.Contains(Path.GetFullPath(path)) && !names.Contains(Path.GetFileNameWithoutExtension(path)))) continue;
                    seen.Add(process.Id);
                    DateTime firstClose;
                    bool closing;
                    lock (_gate) closing = _closing.TryGetValue(process.Id, out firstClose);
                    if (!closing)
                    {
                        lock (_gate) _closing[process.Id] = DateTime.UtcNow;
                        if (!process.CloseMainWindow()) process.Kill();
                        AppBlocked?.Invoke(Path.GetFileNameWithoutExtension(path));
                    }
                    else if (DateTime.UtcNow - firstClose > TimeSpan.FromSeconds(2) && !process.HasExited)
                    {
                        process.Kill();
                    }
                }
                catch { /* A protected or already exited process is left alone. */ }
            }
        }
        lock (_gate)
            foreach (var id in _closing.Keys.Where(id => !seen.Contains(id)).ToArray()) _closing.Remove(id);
    }

    public void Dispose()
    {
        _stop.Cancel();
        try { _worker.Wait(TimeSpan.FromSeconds(2)); } catch { }
        _stop.Dispose();
    }
}
