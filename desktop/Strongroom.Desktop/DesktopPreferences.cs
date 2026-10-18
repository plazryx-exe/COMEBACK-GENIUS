using System.Text.Json;
using Microsoft.Win32;

namespace Strongroom.Desktop;

internal sealed class DesktopPreferences
{
    private const string RunPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private readonly string _file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Strongroom", "preferences.json");
    public bool BackgroundOnClose { get; private set; } = true;
    public bool StartupPrompted { get; private set; }
    public bool StartupEnabled
    {
        get
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunPath);
            return key?.GetValue("Strongroom") is string value && value.Contains(Application.ExecutablePath, StringComparison.OrdinalIgnoreCase);
        }
    }

    public DesktopPreferences()
    {
        try
        {
            var saved = JsonSerializer.Deserialize<Stored>(File.ReadAllText(_file));
            if (saved is not null) { BackgroundOnClose = saved.BackgroundOnClose; StartupPrompted = saved.StartupPrompted; }
        }
        catch { /* Defaults apply on first launch. */ }
    }

    public void SetBackgroundOnClose(bool value) { BackgroundOnClose = value; Save(); }
    public void SetStartupPrompted() { StartupPrompted = true; Save(); }
    public void SetStartupEnabled(bool enabled)
    {
        using var key = Registry.CurrentUser.CreateSubKey(RunPath);
        if (enabled) key.SetValue("Strongroom", $"\"{Application.ExecutablePath}\" --background");
        else key.DeleteValue("Strongroom", false);
        StartupPrompted = true;
        Save();
    }

    private void Save()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(_file)!);
        File.WriteAllText(_file, JsonSerializer.Serialize(new Stored(BackgroundOnClose, StartupPrompted)));
    }

    private sealed record Stored(bool BackgroundOnClose, bool StartupPrompted);
}
