# An app's own volume, as Windows' Volume Mixer shows it, kept in a helper of its own so the slider never waits for
# another's work. A line in: {"seq":1,"app":"Spotify"} reads it, with "value":0.4 sets it. Its sessions are looked for on
# every output in use, not only Windows' default one: an app can be sent to another (a headset, a mixer's channel).
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int states, out IUgDevices devices); }
[Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgDevices { [PreserveSig] int GetCount(out int count); [PreserveSig] int Item(int index, out IUgDevice device); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgDevice { [PreserveSig] int Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object result); }
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgSessionManager { int N0(); int N1(); [PreserveSig] int GetSessionEnumerator(out IUgSessions sessions); }
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgSessions { [PreserveSig] int GetCount(out int count); [PreserveSig] int GetSession(int index, out IUgSession session); }
[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgSession { [PreserveSig] int GetState(out int state); int N1(); int N2(); int N3(); int N4(); int N5(); int N6(); int N7(); int N8(); int N9(); int N10(); [PreserveSig] int GetProcessId(out int pid); }
[Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgVolume { [PreserveSig] int SetMasterVolume(float level, ref Guid context); [PreserveSig] int GetMasterVolume(out float level); }

public static class UgVolume {
    const int Playing = 1;
    /** The app's sessions, those making sound first. */
    static List<IUgVolume> Of(string name) {
        var found = new List<IUgVolume>();
        var enumerator = (IUgEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")));
        IUgDevices devices; int deviceCount;
        if (enumerator.EnumAudioEndpoints(0, 1, out devices) != 0 || devices.GetCount(out deviceCount) != 0) return found;
        var iid = typeof(IUgSessionManager).GUID;
        for (int d = 0; d < deviceCount; d++) {
            IUgDevice device; object manager; IUgSessions sessions; int count;
            if (devices.Item(d, out device) != 0 || device.Activate(ref iid, 23, IntPtr.Zero, out manager) != 0) continue;
            if (((IUgSessionManager)manager).GetSessionEnumerator(out sessions) != 0 || sessions.GetCount(out count) != 0) continue;
            for (int i = 0; i < count; i++) {
                IUgSession session; int pid, state;
                if (sessions.GetSession(i, out session) != 0 || session.GetProcessId(out pid) < 0) continue;
                try { if (!string.Equals(Process.GetProcessById(pid).ProcessName, name, StringComparison.OrdinalIgnoreCase)) continue; } catch { continue; }
                if (session.GetState(out state) == 0 && state == Playing) found.Insert(0, (IUgVolume)session); else found.Add((IUgVolume)session);
            }
        }
        return found;
    }
    public static double Get(string name) {
        foreach (var volume in Of(name)) { float level; if (volume.GetMasterVolume(out level) == 0) return Math.Round(level, 3); }
        return -1;
    }
    public static bool Set(string name, float level) {
        var context = Guid.Empty; bool any = false;
        foreach (var volume in Of(name)) any |= volume.SetMasterVolume(Math.Max(0, Math.Min(1, level)), ref context) == 0;
        return any;
    }
}
'@
while ($null -ne ($text = [Console]::In.ReadLine())) {
  try { $c = $text | ConvertFrom-Json } catch { continue }
  try {
    if ($null -ne $c.value) { $answer = @{ ok = [UgVolume]::Set([string]$c.app, [float]$c.value) } }
    else { $level = [UgVolume]::Get([string]$c.app); $answer = @{ ok = $level -ge 0; volume = $(if ($level -ge 0) { $level } else { $null }) } }
  } catch { $answer = @{ ok = $false; error = "$_" } }
  $answer.seq = $c.seq
  [Console]::Out.WriteLine(($answer | ConvertTo-Json -Compress)); [Console]::Out.Flush()
}
