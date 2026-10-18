using System.Runtime.InteropServices;

namespace Strongroom.Desktop;

internal static class ActivityMonitor
{
    [StructLayout(LayoutKind.Sequential)]
    private struct LastInputInfo
    {
        public uint Size;
        public uint Time;
    }

    [DllImport("user32.dll")]
    private static extern bool GetLastInputInfo(ref LastInputInfo info);

    public static int IdleSeconds()
    {
        var info = new LastInputInfo { Size = (uint)Marshal.SizeOf<LastInputInfo>() };
        if (!GetLastInputInfo(ref info)) return int.MaxValue;
        return (int)Math.Min(int.MaxValue, unchecked((uint)Environment.TickCount - info.Time) / 1000);
    }
}
