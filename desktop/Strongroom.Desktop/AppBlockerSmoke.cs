using System.Diagnostics;
using System.Text.Json;

namespace Strongroom.Desktop;

internal static class AppBlockerSmoke
{
    public static async Task<int> Run()
    {
        var folder = Path.Combine(Path.GetTempPath(), "StrongroomAppSmoke-" + Guid.NewGuid().ToString("N"));
        Process? target = null;
        try
        {
            Directory.CreateDirectory(folder);
            var exe = Path.Combine(folder, "FocusDummy.exe");
            File.Copy(Environment.ProcessPath!, exe);
            var movedFolder = Path.Combine(folder, "updated");
            Directory.CreateDirectory(movedFolder);
            var updatedExe = Path.Combine(movedFolder, "FocusDummy.exe");
            File.Copy(exe, updatedExe);
            target = Process.Start(new ProcessStartInfo(exe, "--dummy-app") { UseShellExecute = false });
            if (target is null) throw new Exception("Test target did not start.");
            await Task.Delay(500);
            if (target.HasExited) throw new Exception("Test target exited before enforcement.");
            if (!DesktopAppCatalog.IsSelectable(exe)) throw new Exception("Test target path was not selectable.");
            var observedPath = target.MainModule?.FileName ?? "none";
            var targetSession = target.SessionId;
            var testSession = Process.GetCurrentProcess().SessionId;
            if (!string.Equals(observedPath, exe, StringComparison.OrdinalIgnoreCase))
                throw new Exception($"Test target executable differs: {observedPath}");

            var state = JsonSerializer.Serialize(new
            {
                blockedApps = new[] { new { name = "Focus Dummy", path = exe, enabled = true, matchMode = "name" } },
                session = new { endsAt = DateTimeOffset.UtcNow.AddMinutes(1).ToUnixTimeMilliseconds(), status = "SEALED", passUntil = (long?)null }
            });
            var blocked = 0;
            using (var blocker = new DesktopAppBlocker(state))
            {
                blocker.AppBlocked += _ => Interlocked.Increment(ref blocked);
                var deadline = DateTime.UtcNow.AddSeconds(10);
                while (!target.HasExited && DateTime.UtcNow < deadline) await Task.Delay(150);
                if (!target.HasExited || blocked < 1) throw new Exception($"Sealed block failed. exited={target.HasExited}, blocked={blocked}, targetSession={targetSession}, testSession={testSession}");

                target.Dispose();
                var passState = JsonSerializer.Serialize(new
                {
                    blockedApps = new[] { new { name = "Focus Dummy", path = exe, enabled = true, matchMode = "name" } },
                    session = new { endsAt = DateTimeOffset.UtcNow.AddMinutes(1).ToUnixTimeMilliseconds(), status = "PASS_ACTIVE", passUntil = (long?)DateTimeOffset.UtcNow.AddSeconds(20).ToUnixTimeMilliseconds() }
                });
                blocker.UpdateState(passState);
                target = Process.Start(new ProcessStartInfo(updatedExe, "--dummy-app") { UseShellExecute = false })!;
                await Task.Delay(1800);
                if (target.HasExited) throw new Exception("Application was blocked during a pass.");

                blocker.UpdateState(state);
                deadline = DateTime.UtcNow.AddSeconds(10);
                while (!target.HasExited && DateTime.UtcNow < deadline) await Task.Delay(150);
                if (!target.HasExited || blocked < 2) throw new Exception("Application stayed open after the pass ended.");
            }
            return 0;
        }
        catch (Exception error)
        {
            File.WriteAllText(Path.Combine(Path.GetTempPath(), "StrongroomAppSmoke-error.txt"), error.ToString());
            return 1;
        }
        finally
        {
            if (target is not null)
            {
                try { if (!target.HasExited) target.Kill(); } catch { }
                target.Dispose();
            }
            var full = Path.GetFullPath(folder);
            var temp = Path.GetFullPath(Path.GetTempPath()).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (full.StartsWith(temp, StringComparison.OrdinalIgnoreCase) && Directory.Exists(full))
                try { Directory.Delete(full, recursive: true); } catch { }
        }
    }
}
