# The PC's sound: apps' own volumes as Windows' Volume Mixer shows them, the outputs and which one is used, and the
# output's own volume. Kept in a helper of its own so a slider never waits for another's work. A line in:
# {"seq":1,"app":"Spotify"} reads an app's volume, with "value":0.4 sets it; "do" is mixer, outputs, output (with "id")
# or master (with "value" or "mute"). Its sessions are looked for on
# every output in use, not only Windows' default one: an app can be sent to another (a headset, a mixer's channel).
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgEnumerator { [PreserveSig] int EnumAudioEndpoints(int flow, int states, out IUgDevices devices); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IUgDevice device); }
[Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgDevices { [PreserveSig] int GetCount(out int count); [PreserveSig] int Item(int index, out IUgDevice device); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgDevice { [PreserveSig] int Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object result); [PreserveSig] int OpenPropertyStore(int access, out IUgStore store); [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id); }
[StructLayout(LayoutKind.Sequential, Pack = 4)] public struct UgKey { public Guid Id; public int Pid; }
[StructLayout(LayoutKind.Sequential)] public struct UgValue { public short Type; public short R1, R2, R3; public IntPtr Pointer; public IntPtr More; }
[Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgStore { int N0(); int N1(); [PreserveSig] int GetValue(ref UgKey key, out UgValue value); }
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgMaster { int N0(); int N1(); int N2(); int N3(); [PreserveSig] int SetLevel(float level, ref Guid context); int N5(); [PreserveSig] int GetLevel(out float level); int N7(); int N8(); int N9(); int N10(); [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context); [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute); }
// Not documented by Microsoft, and what every output switcher uses: Windows has no other way to change the output.
[Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgPolicy { int N0(); int N1(); int N2(); int N3(); int N4(); int N5(); int N6(); int N7(); int N8(); int N9(); [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role); }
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
    static IUgEnumerator Enumerator() { return (IUgEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"))); }
    /** The app's sessions, those making sound first. */
    static List<IUgVolume> Of(string name) {
        var found = new List<IUgVolume>();
        foreach (var s in All()) if (string.Equals(s.Name, name, StringComparison.OrdinalIgnoreCase)) { if (s.IsPlaying) found.Insert(0, s.Volume); else found.Add(s.Volume); }
        return found;
    }
    class Sound { public string Name, Title; public bool IsPlaying; public IUgVolume Volume; }
    static List<Sound> All() {
        var found = new List<Sound>();
        var enumerator = Enumerator();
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
                if (pid == 0) continue;   // Windows' own sounds
                string name, title;
                try { var p = Process.GetProcessById(pid); name = title = p.ProcessName; try { title = p.MainModule.FileVersionInfo.FileDescription; } catch { } } catch { continue; }
                found.Add(new Sound { Name = name, Title = string.IsNullOrWhiteSpace(title) ? name : title.Trim(), IsPlaying = session.GetState(out state) == 0 && state == Playing, Volume = (IUgVolume)session });
            }
        }
        return found;
    }
    static string Text(string s) { return "\"" + (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"") + "\""; }
    /** Each app with a sound of its own, once, as JSON. */
    public static string Mixer() {
        var seen = new Dictionary<string, Sound>(StringComparer.OrdinalIgnoreCase);
        foreach (var s in All()) if (!seen.ContainsKey(s.Name) || (s.IsPlaying && !seen[s.Name].IsPlaying)) seen[s.Name] = s;
        var list = new List<string>();
        foreach (var s in seen.Values) { float level; if (s.Volume.GetMasterVolume(out level) == 0) list.Add("{\"app\":" + Text(s.Name) + ",\"title\":" + Text(s.Title) + ",\"playing\":" + (s.IsPlaying ? "true" : "false") + ",\"volume\":" + level.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture) + "}"); }
        return "[" + string.Join(",", list) + "]";
    }
    static string DefaultId() { IUgDevice device; string id; return Enumerator().GetDefaultAudioEndpoint(0, 1, out device) == 0 && device.GetId(out id) == 0 ? id : ""; }
    /** The outputs in use, as JSON; `isUsed` the one Windows plays to. */
    public static string Outputs() {
        var list = new List<string>(); string used = DefaultId(); IUgDevices devices; int count;
        if (Enumerator().EnumAudioEndpoints(0, 1, out devices) == 0 && devices.GetCount(out count) == 0) for (int i = 0; i < count; i++) {
            IUgDevice device; IUgStore store; string id; UgValue value; var key = new UgKey { Id = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), Pid = 14 };
            if (devices.Item(i, out device) != 0 || device.GetId(out id) != 0 || device.OpenPropertyStore(0, out store) != 0 || store.GetValue(ref key, out value) != 0) continue;
            list.Add("{\"id\":" + Text(id) + ",\"name\":" + Text(Marshal.PtrToStringUni(value.Pointer)) + ",\"isUsed\":" + (id == used ? "true" : "false") + "}");
        }
        return "[" + string.Join(",", list) + "]";
    }
    public static bool Use(string id) {
        var policy = (IUgPolicy)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")));
        bool ok = true; for (int role = 0; role < 3; role++) ok &= policy.SetDefaultEndpoint(id, role) == 0; return ok;
    }
    static IUgMaster Endpoint() { IUgDevice device; object o; var iid = typeof(IUgMaster).GUID; return Enumerator().GetDefaultAudioEndpoint(0, 1, out device) == 0 && device.Activate(ref iid, 23, IntPtr.Zero, out o) == 0 ? (IUgMaster)o : null; }
    public static double Master(float value, int mute) {
        var m = Endpoint(); if (m == null) return -1; var context = Guid.Empty; float level;
        if (value >= 0) m.SetLevel(Math.Min(1, value), ref context);
        if (mute >= 0) m.SetMute(mute == 1, ref context);
        m.GetLevel(out level); return Math.Round(level, 3);
    }
    public static bool IsMuted() { var m = Endpoint(); bool mute = false; if (m != null) m.GetMute(out mute); return mute; }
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
    if ($c.do -eq 'mixer') { $answer = @{ ok = $true; apps = @([UgVolume]::Mixer() | ConvertFrom-Json | ForEach-Object { $_ }) } }
    elseif ($c.do -eq 'outputs') { $answer = @{ ok = $true; outputs = @([UgVolume]::Outputs() | ConvertFrom-Json | ForEach-Object { $_ }) } }
    elseif ($c.do -eq 'output') { $answer = @{ ok = [UgVolume]::Use([string]$c.id) } }
    elseif ($c.do -eq 'master') {
      $level = [UgVolume]::Master($(if ($null -ne $c.value) { [float]$c.value } else { -1 }), $(if ($null -ne $c.mute) { [int][bool]$c.mute } else { -1 }))
      $answer = @{ ok = $level -ge 0; volume = $level; muted = [UgVolume]::IsMuted() }
    }
    elseif ($null -ne $c.value) { $answer = @{ ok = [UgVolume]::Set([string]$c.app, [float]$c.value) } }
    else { $level = [UgVolume]::Get([string]$c.app); $answer = @{ ok = $level -ge 0; volume = $(if ($level -ge 0) { $level } else { $null }) } }
  } catch { $answer = @{ ok = $false; error = "$_" } }
  $answer.seq = $c.seq
  [Console]::Out.WriteLine(($answer | ConvertTo-Json -Compress -Depth 5)); [Console]::Out.Flush()
}
