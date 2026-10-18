using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Strongroom.Desktop;

internal sealed record DesktopAppEntry(string Name, string Path, bool Running, string Source);

internal static class DesktopAppCatalog
{
    private static readonly HashSet<string> ProtectedNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "Strongroom.exe", "explorer.exe", "dwm.exe", "csrss.exe", "winlogon.exe", "services.exe",
        "lsass.exe", "svchost.exe", "sihost.exe", "taskhostw.exe", "RuntimeBroker.exe",
        "SystemSettings.exe", "SearchHost.exe", "StartMenuExperienceHost.exe", "msedgewebview2.exe"
    };

    public static bool IsSafeRulePath(string? path)
    {
        if (string.IsNullOrWhiteSpace(path)) return false;
        try
        {
            var expanded = Environment.ExpandEnvironmentVariables(path.Trim('"'));
            if (!System.IO.Path.IsPathFullyQualified(expanded) || expanded.StartsWith(@"\\", StringComparison.Ordinal)) return false;
            var full = System.IO.Path.GetFullPath(expanded);
            var windows = System.IO.Path.GetFullPath(Environment.GetFolderPath(Environment.SpecialFolder.Windows));
            return full.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) &&
                !full.StartsWith(windows + System.IO.Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) &&
                !ProtectedNames.Contains(System.IO.Path.GetFileName(full)) &&
                !string.Equals(full, Environment.ProcessPath, StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    public static bool IsSelectable(string? path) => IsSafeRulePath(path) && File.Exists(Environment.ExpandEnvironmentVariables(path!.Trim('"')));

    public static List<DesktopAppEntry> Scan()
    {
        var result = new Dictionary<string, DesktopAppEntry>(StringComparer.OrdinalIgnoreCase);
        var running = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var process in Process.GetProcesses())
        {
            using (process)
            {
                try
                {
                    if (process.SessionId != Process.GetCurrentProcess().SessionId) continue;
                    var path = process.MainModule?.FileName;
                    if (!IsSelectable(path)) continue;
                    path = System.IO.Path.GetFullPath(path!);
                    running.Add(path);
                    var name = process.MainWindowTitle.Split('—')[0].Trim();
                    if (name.Length is < 2 or > 60) name = System.IO.Path.GetFileNameWithoutExtension(path);
                    result[path] = new DesktopAppEntry(name, path, true, process.MainWindowHandle == IntPtr.Zero ? "Background process" : "Open now");
                }
                catch { /* Protected and exited processes cannot be inspected. */ }
            }
        }

        var shellType = Type.GetTypeFromProgID("WScript.Shell");
        if (shellType is not null)
        {
            object? shell = null;
            try
            {
                shell = Activator.CreateInstance(shellType);
                foreach (var root in new[] {
                    Environment.GetFolderPath(Environment.SpecialFolder.StartMenu),
                    Environment.GetFolderPath(Environment.SpecialFolder.CommonStartMenu),
                    Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                    Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory),
                }.Where(Directory.Exists))
                {
                    IEnumerable<string> links;
                    try { links = Directory.EnumerateFiles(root, "*.lnk", SearchOption.AllDirectories).Take(500).ToArray(); }
                    catch { continue; }
                    foreach (var link in links)
                    {
                        object? shortcut = null;
                        try
                        {
                            shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, [link]);
                            var target = shortcut?.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, shortcut, null) as string;
                            if (!IsSelectable(target)) continue;
                            var path = System.IO.Path.GetFullPath(Environment.ExpandEnvironmentVariables(target!.Trim('"')));
                            var name = System.IO.Path.GetFileNameWithoutExtension(link);
                            if (!result.ContainsKey(path)) result[path] = new DesktopAppEntry(name, path, running.Contains(path), "Installed");
                        }
                        catch { /* A shortcut may point to an unavailable app. */ }
                        finally { if (shortcut is not null && Marshal.IsComObject(shortcut)) Marshal.ReleaseComObject(shortcut); }
                    }
                }
            }
            catch { /* Running apps remain available if Windows Script Host is disabled. */ }
            finally { if (shell is not null && Marshal.IsComObject(shell)) Marshal.ReleaseComObject(shell); }
        }
        foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        {
            try
            {
                using var root = RegistryKey.OpenBaseKey(hive, view);
                using var appPaths = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths");
                if (appPaths is null) continue;
                foreach (var keyName in appPaths.GetSubKeyNames())
                {
                    try
                    {
                        using var appKey = appPaths.OpenSubKey(keyName);
                        var candidate = appKey?.GetValue(null) as string;
                        if (!IsSelectable(candidate)) continue;
                        var path = System.IO.Path.GetFullPath(Environment.ExpandEnvironmentVariables(candidate!.Trim('"')));
                        if (result.ContainsKey(path)) continue;
                        var product = FileVersionInfo.GetVersionInfo(path).ProductName;
                        var fileName = System.IO.Path.GetFileNameWithoutExtension(path);
                        var name = string.IsNullOrWhiteSpace(product) || product.Contains("Windows Operating System", StringComparison.OrdinalIgnoreCase)
                            ? fileName : $"{product.Trim()} · {fileName}";
                        result[path] = new DesktopAppEntry(name, path, running.Contains(path), "Registered");
                    }
                    catch { /* Inaccessible or stale application registrations are skipped. */ }
                }
            }
            catch { /* Registry access can be restricted; other scan sources still work. */ }
        }
        return result.Values.OrderByDescending(app => app.Running).ThenBy(app => app.Name).Take(300).ToList();
    }
}
