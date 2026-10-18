using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace Strongroom.Desktop;

internal sealed class DistractionMonitor : IDisposable
{
    private static readonly HashSet<string> KnownDistractions = new(StringComparer.OrdinalIgnoreCase)
    {
        "RobloxPlayerBeta", "Roblox", "Steam", "steamwebhelper", "EpicGamesLauncher", "Discord",
        "TikTok", "Instagram", "Facebook", "Telegram", "WhatsApp", "Battle.net", "LeagueClient",
        "VALORANT", "FortniteClient-Win64-Shipping", "GenshinImpact", "MinecraftLauncher"
    };
    private readonly string _file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Strongroom", "distraction-activity.json");
    private readonly object _gate = new();
    private readonly CancellationTokenSource _stop = new();
    private readonly Task _worker;
    private readonly Dictionary<string, Dictionary<string, double>> _days = new(StringComparer.Ordinal);
    private HashSet<string> _selectedApps = new(StringComparer.OrdinalIgnoreCase);
    private int _samplesSinceSave;
    public event Action<string>? StatsChanged;

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);

    public DistractionMonitor(string? initialState)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_file)!);
        try
        {
            var existing = JsonSerializer.Deserialize<ActivityData>(File.ReadAllText(_file));
            if (existing?.ByDay is not null)
                foreach (var day in existing.ByDay) _days[day.Key] = day.Value;
        }
        catch { /* A damaged local file starts a fresh activity log. */ }
        UpdateState(initialState);
        _worker = Task.Run(() => RunAsync(_stop.Token));
    }

    public string StatsJson { get { lock (_gate) return JsonSerializer.Serialize(new { byDay = _days }); } }

    public void UpdateState(string? json)
    {
        var selected = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try
        {
            if (json is not null)
            {
                using var doc = JsonDocument.Parse(json);
                if (doc.RootElement.TryGetProperty("blockedApps", out var apps) && apps.ValueKind == JsonValueKind.Array)
                    foreach (var app in apps.EnumerateArray())
                        if (app.TryGetProperty("enabled", out var enabled) && enabled.ValueKind == JsonValueKind.True &&
                            app.TryGetProperty("path", out var path) && path.ValueKind == JsonValueKind.String &&
                            path.GetString() is string value && value.Length > 0)
                            selected.Add(Path.GetFileNameWithoutExtension(value));
            }
        }
        catch { /* Keep known-app monitoring if a state file is damaged. */ }
        lock (_gate) _selectedApps = selected;
    }

    private async Task RunAsync(CancellationToken cancellationToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(30));
        try
        {
            while (await timer.WaitForNextTickAsync(cancellationToken)) Sample();
        }
        catch (OperationCanceledException) { }
    }

    private void Sample()
    {
        if (ActivityMonitor.IdleSeconds() >= 90) return;
        var window = GetForegroundWindow();
        if (window == IntPtr.Zero) return;
        GetWindowThreadProcessId(window, out var id);
        if (id == 0) return;
        string name;
        try { using var process = Process.GetProcessById((int)id); name = process.ProcessName; }
        catch { return; }
        lock (_gate)
        {
            if (!KnownDistractions.Contains(name) && !_selectedApps.Contains(name)) return;
            var day = DateTime.Now.ToString("yyyy-MM-dd");
            if (!_days.TryGetValue(day, out var apps)) _days[day] = apps = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
            apps[name] = Math.Round(apps.GetValueOrDefault(name) + 0.5, 1);
            foreach (var oldDay in _days.Keys.OrderByDescending(key => key).Skip(30).ToArray()) _days.Remove(oldDay);
            _samplesSinceSave++;
            if (_samplesSinceSave >= 10) Save();
        }
        StatsChanged?.Invoke(StatsJson);
    }

    private void Save()
    {
        File.WriteAllText(_file, JsonSerializer.Serialize(new ActivityData(_days)));
        _samplesSinceSave = 0;
    }

    public void Dispose()
    {
        _stop.Cancel();
        try { _worker.Wait(TimeSpan.FromSeconds(2)); } catch { }
        lock (_gate) Save();
        _stop.Dispose();
    }

    private sealed record ActivityData(Dictionary<string, Dictionary<string, double>> ByDay);
}
