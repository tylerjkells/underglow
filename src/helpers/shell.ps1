# Underglow's bar and dock (main/topbar.js, main/dock.js): the open windows, bringing one forward, apps' icons, the room
# kept free at a display's edge, and Windows' own taskbar put away. A line in, {"seq":1,"do":"..."}; its answer echoes seq:
#   watch {on}                      then says {"windows":[...],"front":{...}} on each change, {"status":{...}} now and then
#   activate | minimize | restore | zoom | close {id}      a window
#   shot {id,width}                 its picture, for the dock's previews
#   apps                            what the Start menu knows: { id, name, target, args }
#   icon {id | path,size}           a PNG
#   under {on,x,y,w,h}   told { under: true | false } whether a window lies there (pixels), as it changes
#   tint {on,x,y,w,h}             told { tint: "#rrggbb" | null }: the color along the top of the app filling the width under
#                                   that strip (pixels), as it changes; null while the desktop shows there
#   reserve {edge,height,x,y,w,h}   room at "top" or "bottom" of a display (pixels), height 0 to give it back
#   taskbar {hide,was}              put away, or back as it was; peek shows it till it is left
#   keys {keys}                     a Windows shortcut pressed: [91, 83] is Win+S
#   trash {empty}                   Windows asks before it empties
#   lock | sleep
# When Underglow ends, however it ends, its input closes: the taskbar and the room are given back.
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing, System.Windows.Forms, System.Web.Extensions, System.Core, Microsoft.CSharp -TypeDefinition @'
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

[ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgImages { [PreserveSig] int GetImage(UgSize size, int flags, out IntPtr bitmap); }
[ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IUgProps { int N0(); int N1(); [PreserveSig] int GetValue(ref UgPropKey key, out UgProp value); }
[StructLayout(LayoutKind.Sequential)] public struct UgSize { public int W, H; }
[StructLayout(LayoutKind.Sequential, Pack = 4)] public struct UgPropKey { public Guid Id; public int Pid; }
[StructLayout(LayoutKind.Sequential)] public struct UgProp { public short Type, R1, R2, R3; public IntPtr P, Q; }
[StructLayout(LayoutKind.Sequential)] public struct UgRect { public int L, T, R, B; }
[StructLayout(LayoutKind.Sequential)] public struct UgBar { public int Size; public IntPtr Window; public uint Message; public uint Edge; public UgRect Rect; public IntPtr Param; }
[StructLayout(LayoutKind.Sequential)] public struct UgBitmapHead { public int Size, W, H; public short Planes, Bits; public int Compression, SizeImage, X, Y, Used, Important; }
[StructLayout(LayoutKind.Sequential)] public struct UgBin { public int Size; public long Bytes, Items; }

public static class UgShell {
    delegate bool EnumProc(IntPtr h, IntPtr p);
    delegate void EventProc(IntPtr hook, uint what, IntPtr h, int obj, int child, uint thread, uint time);
    [DllImport("user32")] static extern bool EnumWindows(EnumProc f, IntPtr p);
    [DllImport("user32")] static extern bool EnumChildWindows(IntPtr h, EnumProc f, IntPtr p);
    [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32")] static extern bool LockWorkStation();
    [DllImport("user32")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32")] static extern void SwitchToThisWindow(IntPtr h, bool alt);
    [DllImport("user32")] static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32")] static extern bool ShowWindowAsync(IntPtr h, int how);
    [DllImport("user32")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32")] static extern IntPtr GetWindow(IntPtr h, uint which);
    [DllImport("user32", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out UgRect r);
    [DllImport("user32")] static extern bool IsHungAppWindow(IntPtr h);
    [DllImport("user32")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
    [DllImport("user32")] static extern IntPtr SetWinEventHook(uint a, uint b, IntPtr m, EventProc f, uint pid, uint thread, uint flags);
    [DllImport("user32")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h, int which, out int value, int size);
    [DllImport("dwmapi", EntryPoint = "DwmGetWindowAttribute")] static extern int DwmFrame(IntPtr h, int which, out UgRect value, int size);
    [DllImport("kernel32")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder s, ref int n);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern int GetApplicationUserModelId(IntPtr h, ref int n, StringBuilder s);
    [DllImport("shell32")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, out IUgProps store);
    [DllImport("shell32", CharSet = CharSet.Unicode)] static extern int SHCreateItemFromParsingName(string name, IntPtr bind, ref Guid iid, out IUgImages item);
    [DllImport("shell32")] static extern IntPtr SHAppBarMessage(uint what, ref UgBar data);
    [DllImport("shell32", CharSet = CharSet.Unicode)] static extern int SHQueryRecycleBin(string root, ref UgBin info);
    [DllImport("shell32", CharSet = CharSet.Unicode)] static extern int SHEmptyRecycleBin(IntPtr h, string root, int flags);
    [DllImport("ole32")] static extern int PropVariantClear(ref UgProp value);
    [DllImport("gdi32")] static extern bool DeleteObject(IntPtr o);
    [DllImport("gdi32")] static extern int GetObject(IntPtr o, int n, byte[] into);
    [DllImport("gdi32")] static extern int GetDIBits(IntPtr dc, IntPtr bitmap, int first, int lines, byte[] bits, ref UgBitmapHead head, int usage);
    [DllImport("user32")] static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32")] static extern int ReleaseDC(IntPtr h, IntPtr dc);

    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    static readonly object speaking = new object();
    static readonly BlockingCollection<Dictionary<string, object>> later = new BlockingCollection<Dictionary<string, object>>();
    static TextWriter output;
    static Form holder;                 // unseen: the owner of the reserved room, and the thread with a message loop
    static System.Windows.Forms.Timer soon, slowly, keeper;
    static EventProc onEvent;           // kept, or it is collected while Windows calls it
    static bool watching;
    static string lastSaid = "", lastStatus = "";
    static readonly Dictionary<string, UgBar> rooms = new Dictionary<string, UgBar>();
    static readonly Dictionary<string, Form> owners = new Dictionary<string, Form>();
    static bool taskbarHidden, peeking;
    static DateTime leftAt;
    static int taskbarWas;

    static void Say(object what) { string line = json.Serialize(what); lock (speaking) { output.WriteLine(line); output.Flush(); } }
    static Dictionary<string, object> Bag(params object[] pairs) { var d = new Dictionary<string, object>(); for (int i = 0; i < pairs.Length; i += 2) d[(string)pairs[i]] = pairs[i + 1]; return d; }
    static string Text(IDictionary<string, object> c, string k) { object v; return c.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : ""; }
    static int Int(IDictionary<string, object> c, string k, int d) { object v; return c.TryGetValue(k, out v) && v != null ? Convert.ToInt32(v) : d; }
    static bool Is(IDictionary<string, object> c, string k) { object v; return c.TryGetValue(k, out v) && v is bool && (bool)v; }
    static IntPtr Window(IDictionary<string, object> c) { return new IntPtr(Convert.ToInt64(c["id"])); }

    public static void Run() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
        output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        var ready = new ManualResetEvent(false);
        var ui = new Thread(() => {
            holder = new Form { ShowInTaskbar = false, FormBorderStyle = FormBorderStyle.None }; var h = holder.Handle;
            soon = new System.Windows.Forms.Timer { Interval = 90 }; soon.Tick += (s, e) => { soon.Stop(); Quietly(SayWindows); };
            slowly = new System.Windows.Forms.Timer { Interval = 4000 }; slowly.Tick += (s, e) => { Quietly(SayWindows); later.Add(Bag("do", "say-status")); };
            keeper = new System.Windows.Forms.Timer { Interval = 250 }; keeper.Tick += (s, e) => Quietly(KeepTaskbar);
            ready.Set(); Application.Run();
        });
        ui.SetApartmentState(ApartmentState.STA); ui.IsBackground = true; ui.Start(); ready.WaitOne();
        // Icons, app lists and pictures take their time: never in the way of a click.
        var worker = new Thread(() => { foreach (var c in later.GetConsumingEnumerable()) { if (Text(c, "do") == "say-status") Quietly(SayStatus); else if (Text(c, "do") == "read-tint") Quietly(ReadTint); else Answer(c); } });
        worker.SetApartmentState(ApartmentState.STA); worker.IsBackground = true; worker.Start();
        try {
            var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)); string line;
            while ((line = input.ReadLine()) != null) {
                Dictionary<string, object> c; try { c = json.Deserialize<Dictionary<string, object>>(line); } catch { continue; }
                if (c == null) continue;
                string what = Text(c, "do");
                if (what == "apps" || what == "icon" || what == "shot" || what == "trash") later.Add(c); else holder.Invoke((Action)(() => Answer(c)));
            }
        } finally { Leave(); }
    }
    static int followed;
    // Underglow ended without a word, and something else holds the pipe open: it is not left behind.
    static void Follow(int pid) {
        if (pid == 0 || pid == followed) return; followed = pid;
        var t = new Thread(() => { try { Process.GetProcessById(pid).WaitForExit(); } catch { } Leave(); }); t.IsBackground = true; t.Start();
    }
    static void Leave() { Quietly(() => holder.Invoke((Action)GiveBack)); Process.GetCurrentProcess().Kill(); }
    static void Quietly(Action a) { try { a(); } catch { } }

    static void Answer(Dictionary<string, object> c) {
        Dictionary<string, object> a;
        try { a = Do(c); } catch (Exception e) { a = Bag("ok", false, "error", e.Message); }
        if (c.ContainsKey("seq")) a["seq"] = c["seq"];
        Say(a);
    }

    static Dictionary<string, object> Do(Dictionary<string, object> c) {
        switch (Text(c, "do")) {
            case "watch": Follow(Int(c, "parent", 0)); Watch(Is(c, "on")); return Bag("ok", true);
            case "under": Under(c); return Bag("ok", true);
            case "tint": Tint(c); return Bag("ok", true);
            case "activate": return Bag("ok", Activate(Window(c)));
            case "minimize": return Bag("ok", ShowWindowAsync(Window(c), 6));
            case "restore": return Bag("ok", ShowWindowAsync(Window(c), 9));
            case "zoom": return Bag("ok", ShowWindowAsync(Window(c), IsZoomed(Window(c)) ? 9 : 3));
            case "close": return Bag("ok", PostMessage(Window(c), 0x0112, new IntPtr(0xF060), IntPtr.Zero));   // as its own close button: it may ask to save
            case "shot": return Shot(Window(c), Int(c, "width", 320));
            case "apps": return Bag("ok", true, "apps", Apps());
            case "icon": return Bag("ok", true, "png", Icon(Text(c, "id") != "" ? "shell:AppsFolder\\" + Text(c, "id") : Text(c, "path"), Int(c, "size", 128)));
            case "reserve": return Reserve(c);
            case "taskbar": return Taskbar(Is(c, "hide"), Int(c, "was", 0));
            case "peek": Peek(); return Bag("ok", true);
            case "keys": Press((System.Collections.ArrayList)c["keys"]); return Bag("ok", true);
            case "trash": if (Is(c, "empty")) SHEmptyRecycleBin(IntPtr.Zero, null, 0); lastStatus = ""; return Bag("ok", true, "items", Trash());
            case "lock": return Bag("ok", LockWorkStation());
            case "sleep": return Bag("ok", Application.SetSuspendState(PowerState.Suspend, false, false));
            case "status": return Bag("ok", true, "status", Status());
        }
        return Bag("ok", false, "error", "unknown");
    }

    // ---- the windows ----

    static void Watch(bool on) {
        watching = on;
        if (!on) { slowly.Stop(); return; }
        if (onEvent == null) {
            onEvent = (hook, what, h, obj, child, thread, time) => { if (watching && (obj == 0 || what < 0x8000) && h != IntPtr.Zero && !soon.Enabled) soon.Start(); };
            foreach (var r in new[] { new uint[] { 3, 3 }, new uint[] { 0x16, 0x17 }, new uint[] { 0x8000, 0x8003 }, new uint[] { 0x800C, 0x800C }, new uint[] { 0x8017, 0x8018 } }) SetWinEventHook(r[0], r[1], IntPtr.Zero, onEvent, 0, 0, 2);
        }
        lastSaid = lastStatus = ""; slowly.Start(); SayWindows(); later.Add(Bag("do", "say-status"));
    }

    static string Title(IntPtr h) { var s = new StringBuilder(400); GetWindowText(h, s, 400); return s.ToString(); }
    static string Class(IntPtr h) { var s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); }
    static string PathOf(int pid, out string packaged) {
        packaged = ""; var p = OpenProcess(0x1000, false, pid); if (p == IntPtr.Zero) return "";
        try {
            var s = new StringBuilder(1024); int n = 1024; string path = QueryFullProcessImageName(p, 0, s, ref n) ? s.ToString() : "";
            var a = new StringBuilder(300); n = 300; if (GetApplicationUserModelId(p, ref n, a) == 0) packaged = a.ToString();
            return path;
        } finally { CloseHandle(p); }
    }
    static string AppId(IntPtr h) {
        IUgProps store; var iid = typeof(IUgProps).GUID; if (SHGetPropertyStoreForWindow(h, ref iid, out store) != 0) return "";
        var key = new UgPropKey { Id = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), Pid = 5 }; UgProp v; string id = "";
        if (store.GetValue(ref key, out v) == 0) { if (v.Type == 31) id = Marshal.PtrToStringUni(v.P) ?? ""; PropVariantClear(ref v); }
        Marshal.ReleaseComObject(store); return id;
    }
    static bool IsApp(IntPtr h) {
        if (!IsWindowVisible(h)) return false;
        long ex = GetWindowLongPtr(h, -20).ToInt64(); bool asked = (ex & 0x40000) != 0; int cloaked;
        if (!asked && ((ex & 0x80) != 0 || (ex & 0x08000000) != 0 || GetWindow(h, 4) != IntPtr.Zero)) return false;
        if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return false;
        string cls = Class(h); return cls != "Progman" && cls != "WorkerW" && cls != "Shell_TrayWnd" && Title(h) != "";
    }
    static readonly Dictionary<long, object[]> known = new Dictionary<long, object[]>();   // window → pid, path, app id: they don't change
    static Dictionary<string, object> Describe(IntPtr h) {
        int pid; GetWindowThreadProcessId(h, out pid); object[] k; long id = h.ToInt64();
        if (!known.TryGetValue(id, out k) || (int)k[0] != pid) {
            string packaged; string path = PathOf(pid, out packaged);
            if (path.EndsWith("\\ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase)) EnumChildWindows(h, (w, p) => { int other; GetWindowThreadProcessId(w, out other); if (other == pid) return true; string pk; string pa = PathOf(other, out pk); if (pk != "") { path = pa; packaged = pk; return false; } return true; }, IntPtr.Zero);
            string app = AppId(h); k = new object[] { pid, path, app != "" ? app : packaged }; if (path != "") known[id] = k;
        }
        return Bag("id", id, "title", Title(h), "path", k[1], "app", k[2], "min", IsIconic(h));
    }
    static void SayWindows() {
        if (!watching) return;
        var list = new List<object>(); var seen = new HashSet<long>();
        EnumWindows((h, p) => { if (IsApp(h)) { list.Add(Describe(h)); seen.Add(h.ToInt64()); } return true; }, IntPtr.Zero);
        foreach (var old in new List<long>(known.Keys)) if (!seen.Contains(old) && !IsWindow(new IntPtr(old))) known.Remove(old);
        var front = GetForegroundWindow(); string cls = front == IntPtr.Zero ? "" : Class(front);
        object f = front == IntPtr.Zero ? null : cls == "Progman" || cls == "WorkerW" ? Bag("id", front.ToInt64(), "desktop", true) : Describe(front);
        string said = json.Serialize(Bag("windows", list, "front", f));
        if (said == lastSaid) return; lastSaid = said;
        lock (speaking) { output.WriteLine(said); output.Flush(); }
    }

    static System.Windows.Forms.Timer looker;
    static UgRect underArea; static int underSaid = -1;
    static void Under(Dictionary<string, object> c) {
        if (looker == null) { looker = new System.Windows.Forms.Timer { Interval = 200 }; looker.Tick += (s, e) => Quietly(LookUnder); }
        underSaid = -1; if (!Is(c, "on")) { looker.Stop(); return; }
        int x = Int(c, "x", 0), y = Int(c, "y", 0); underArea = new UgRect { L = x, T = y, R = x + Int(c, "w", 0), B = y + Int(c, "h", 0) };
        looker.Start(); LookUnder();
    }
    static void LookUnder() {
        bool found = false; var a = underArea;
        EnumWindows((h, p) => {
            UgRect r; if (!IsWindowVisible(h) || IsIconic(h) || !IsApp(h) || DwmFrame(h, 9, out r, 16) != 0) return true;
            found = r.L < a.R && r.R > a.L && r.T < a.B && r.B > a.T; return !found;
        }, IntPtr.Zero);
        int now = found ? 1 : 0; if (now == underSaid) return; underSaid = now; Say(Bag("under", found));
    }

    // The top bar's color: which app lies along the strip under the bar is looked at often (cheap), its picture only when
    // that changes and every two seconds, off the thread the clicks come through.
    static System.Windows.Forms.Timer tinter;
    static UgRect tintArea; static volatile string tintKey = ""; static IntPtr tintOf; static string tintSaid; static DateTime tintAt, tintSince; static volatile bool reading; static bool wasBlack;
    static void Tint(Dictionary<string, object> c) {
        if (tinter == null) { tinter = new System.Windows.Forms.Timer { Interval = 250 }; tinter.Tick += (s, e) => Quietly(LookTint); }
        tintSaid = "?"; tintKey = ""; if (!Is(c, "on")) { tinter.Stop(); return; }
        int x = Int(c, "x", 0), y = Int(c, "y", 0); tintArea = new UgRect { L = x, T = y, R = x + Int(c, "w", 0), B = y + Int(c, "h", 0) };
        tinter.Start(); LookTint();
    }
    static void LookTint() {
        var a = tintArea; int width = a.R - a.L, reach = a.L, widest = 0; IntPtr of = IntPtr.Zero; bool settled = false; var parts = new List<UgRect>();
        EnumWindows((h, p) => {
            UgRect r; if (!IsWindowVisible(h) || IsIconic(h) || !IsApp(h) || DwmFrame(h, 9, out r, 16) != 0) return true;
            if (r.T > a.T || r.B < a.B || r.L >= a.R || r.R <= a.L) return true;
            parts.Add(r); int w = Math.Min(r.R, a.R) - Math.Max(r.L, a.L);
            // The front one of those with a fair share of the width: a small window against the bar doesn't color it.
            if (!settled && w > widest) { widest = w; of = h; settled = w * 10 >= width * 3; }
            return true;
        }, IntPtr.Zero);
        parts.Sort((one, two) => one.L.CompareTo(two.L));
        foreach (var r in parts) if (r.L <= reach + 16) reach = Math.Max(reach, r.R);   // Windows' snapped halves keep a few pixels apart
        if (of == IntPtr.Zero || reach < a.R - 16) { tintKey = ""; tintOf = IntPtr.Zero; SayTint(null); return; }
        string key = of.ToInt64() + "|" + (GetForegroundWindow() == of) + "|" + Title(of);
        var now = DateTime.UtcNow;
        // Looked at again soon after a change: it may still be drawing itself.
        if (key != tintKey) tintSince = now;
        if (reading || (key == tintKey && (now - tintAt).TotalSeconds < ((now - tintSince).TotalSeconds < 1.2 ? 0.2 : 2))) return;
        if (tintOf != of) wasBlack = false;
        tintKey = key; tintOf = of; tintAt = now; reading = true; later.Add(Bag("do", "read-tint"));
    }
    static void ReadTint() {
        try {
            var h = tintOf; UgRect all, r; const int Rows = 8;
            if (h == IntPtr.Zero || IsHungAppWindow(h) || !GetWindowRect(h, out all)) return;
            if (DwmFrame(h, 9, out r, 16) != 0) r = all;
            int top = r.T - all.T + 3, w = all.R - all.L, from = Math.Max(0, r.L - all.L), to = Math.Min(w, r.R - all.L); if (to - from < 8) return;
            using (var strip = new Bitmap(w, top + Rows, PixelFormat.Format32bppRgb)) {   // its top alone: a whole wide window costs far more
                using (var g = Graphics.FromImage(strip)) { var dc = g.GetHdc(); bool drawn = PrintWindow(h, dc, 2); g.ReleaseHdc(dc); if (!drawn) return; }
                // The color most of it is, near ones counted together: buttons, tabs and words don't sway it.
                var count = new Dictionary<int, int[]>(); int best = -1, most = 0;
                for (int y = top; y < top + Rows; y += 3) for (int x = from; x < to; x += 4) {
                    var c = strip.GetPixel(x, y); int near = (c.R >> 3) << 10 | (c.G >> 3) << 5 | c.B >> 3; int[] sum;
                    if (!count.TryGetValue(near, out sum)) count[near] = sum = new int[4];
                    sum[0]++; sum[1] += c.R; sum[2] += c.G; sum[3] += c.B; if (sum[0] > most) { most = sum[0]; best = near; }
                }
                var m = count[best]; string said = "#" + (m[1] / m[0]).ToString("x2") + (m[2] / m[0]).ToString("x2") + (m[3] / m[0]).ToString("x2");
                holder.BeginInvoke((Action)(() => { if (tintOf != h || tintKey == "") return;
                    // A window that hasn't drawn yet reads black: believed the second time.
                    bool black = said == "#000000"; if (!black || wasBlack) SayTint(said); wasBlack = black; }));
            }
        } finally { reading = false; }
    }
    static void SayTint(string color) { if (color == tintSaid) return; tintSaid = color; Say(Bag("tint", color)); }

    static bool Activate(IntPtr h) {
        if (!IsWindow(h)) return false;
        // Restored first: brought forward while still going up, some windows stay down.
        if (IsIconic(h)) { ShowWindowAsync(h, 9); for (int i = 0; i < 25 && IsIconic(h); i++) Thread.Sleep(12); }
        // Windows lets only the program that had the last input bring a window forward: a key that means nothing is that input.
        keybd_event(0xFC, 0, 0, UIntPtr.Zero); keybd_event(0xFC, 0, 2, UIntPtr.Zero);
        if (!SetForegroundWindow(h) || GetForegroundWindow() != h) SwitchToThisWindow(h, true);
        return true;
    }

    static void Press(System.Collections.ArrayList keys) {
        foreach (var k in keys) keybd_event(Convert.ToByte(k), 0, 0, UIntPtr.Zero);
        for (int i = keys.Count - 1; i >= 0; i--) keybd_event(Convert.ToByte(keys[i]), 0, 2, UIntPtr.Zero);
    }

    // ---- pictures ----

    static string Png(Image image, ImageFormat format) { using (var m = new MemoryStream()) { image.Save(m, format); return Convert.ToBase64String(m.ToArray()); } }
    static string Icon(string name, int size) {
        IUgImages item; var iid = typeof(IUgImages).GUID; int bad = SHCreateItemFromParsingName(name, IntPtr.Zero, ref iid, out item);
        if (bad != 0) throw new Exception("no such item");
        IntPtr bitmap; bad = item.GetImage(new UgSize { W = size, H = size }, 4 | 1, out bitmap); Marshal.ReleaseComObject(item);
        if (bad != 0) throw new Exception("no icon");
        var dc = GetDC(IntPtr.Zero);
        try {
            var head = new UgBitmapHead { Size = 40 }; GetDIBits(dc, bitmap, 0, 0, null, ref head, 0);
            int w = head.W, h = Math.Abs(head.H); var bits = new byte[w * h * 4];
            head = new UgBitmapHead { Size = 40, W = w, H = -h, Planes = 1, Bits = 32 };
            GetDIBits(dc, bitmap, 0, h, bits, ref head, 0);
            // A small old icon comes in a frame, in the middle of nothing: asked for at its own size instead.
            Func<int, int, bool> solid = (x, y) => bits[(y * w + x) * 4 + 3] != 0;
            if (size > 32 && solid(w / 2, 0) && solid(0, h / 2) && solid(w - 1, h / 2) && solid(w / 2, h - 1) && !solid(w / 2, 6) && !solid(6, h / 2) && !solid(w - 7, h / 2)) return Icon(name, size > 48 ? 48 : 32);
            bool clear = true; for (int i = 3; i < bits.Length; i += 4) if (bits[i] != 0) { clear = false; break; }
            if (clear) for (int i = 3; i < bits.Length; i += 4) bits[i] = 255;   // an old icon with no transparency of its own
            using (var picture = new Bitmap(w, h, PixelFormat.Format32bppPArgb)) {
                var d = picture.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppPArgb);
                Marshal.Copy(bits, 0, d.Scan0, bits.Length); picture.UnlockBits(d); return Png(picture, ImageFormat.Png);
            }
        } finally { ReleaseDC(IntPtr.Zero, dc); DeleteObject(bitmap); }
    }
    static Dictionary<string, object> Shot(IntPtr h, int width) {
        UgRect all, r; if (IsIconic(h) || !GetWindowRect(h, out all)) return Bag("ok", false);
        if (DwmFrame(h, 9, out r, 16) != 0) r = all;
        int w = all.R - all.L, t = all.B - all.T; if (w < 8 || t < 8) return Bag("ok", false);
        using (var whole = new Bitmap(w, t, PixelFormat.Format32bppRgb)) {
            using (var g = Graphics.FromImage(whole)) { var dc = g.GetHdc(); bool drawn = PrintWindow(h, dc, 2); g.ReleaseHdc(dc); if (!drawn) return Bag("ok", false); }
            int fw = r.R - r.L, fh = r.B - r.T; double k = Math.Min((double)width / fw, width * 0.7 / fh);
            using (var small = new Bitmap(Math.Max(1, (int)(fw * k)), Math.Max(1, (int)(fh * k)), PixelFormat.Format24bppRgb)) {
                using (var g = Graphics.FromImage(small)) { g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear; g.DrawImage(whole, new Rectangle(0, 0, small.Width, small.Height), new Rectangle(r.L - all.L, r.T - all.T, fw, fh), GraphicsUnit.Pixel); }
                return Bag("ok", true, "jpeg", Png(small, ImageFormat.Jpeg), "width", small.Width, "height", small.Height);
            }
        }
    }

    // ---- the apps ----

    static List<object> Apps() {
        var list = new List<object>(); dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
        foreach (dynamic item in shell.NameSpace("shell:AppsFolder").Items()) {
            string target = "", args = ""; try { target = Convert.ToString(item.ExtendedProperty("System.Link.TargetParsingPath")); args = Convert.ToString(item.ExtendedProperty("System.Link.Arguments")); } catch { }
            list.Add(Bag("id", (string)item.Path, "name", (string)item.Name, "target", target ?? "", "args", args ?? ""));
        }
        return list;
    }

    // ---- room at an edge, and the taskbar ----

    static Dictionary<string, object> Reserve(Dictionary<string, object> c) {
        string edge = Text(c, "edge"); int height = Int(c, "height", 0); UgBar bar;
        if (!rooms.TryGetValue(edge, out bar)) {
            if (height == 0) return Bag("ok", true);
            var owner = owners[edge] = new Form { ShowInTaskbar = false, FormBorderStyle = FormBorderStyle.None };
            bar = new UgBar { Size = Marshal.SizeOf(typeof(UgBar)), Window = owner.Handle, Message = 0x8001 };
            if (SHAppBarMessage(0, ref bar) == IntPtr.Zero) return Bag("ok", false);
        }
        if (height == 0) { SHAppBarMessage(1, ref bar); rooms.Remove(edge); owners[edge].Dispose(); owners.Remove(edge); return Bag("ok", true); }
        int x = Int(c, "x", 0), y = Int(c, "y", 0), w = Int(c, "w", 0), h = Int(c, "h", 0);
        bar.Edge = edge == "top" ? 1u : 3u; bar.Rect = new UgRect { L = x, R = x + w, T = edge == "top" ? y : y + h - height, B = edge == "top" ? y + height : y + h };
        SHAppBarMessage(2, ref bar);   // another bar there moves it in
        if (edge == "top") bar.Rect.B = bar.Rect.T + height; else bar.Rect.T = bar.Rect.B - height;
        SHAppBarMessage(3, ref bar); rooms[edge] = bar;
        return Bag("ok", true, "y", bar.Rect.T, "bottom", bar.Rect.B);
    }

    static List<IntPtr> Taskbars() {
        var list = new List<IntPtr>(); foreach (var cls in new[] { "Shell_TrayWnd", "Shell_SecondaryTrayWnd" }) { var h = IntPtr.Zero; while ((h = FindWindowEx(IntPtr.Zero, h, cls, null)) != IntPtr.Zero) if (Title(h) != "Underglow Tray") list.Add(h); }   // that one is tray.ps1's
        return list;
    }
    static int TaskbarState(int set) { var d = new UgBar { Size = Marshal.SizeOf(typeof(UgBar)), Window = Taskbars().Count > 0 ? Taskbars()[0] : IntPtr.Zero }; if (set < 0) return SHAppBarMessage(4, ref d).ToInt32(); d.Param = new IntPtr(set); SHAppBarMessage(10, ref d); return set; }
    static Dictionary<string, object> Taskbar(bool hide, int was) {
        if (hide == taskbarHidden && hide) return Bag("ok", true, "was", taskbarWas);
        if (hide) { taskbarWas = TaskbarState(-1); taskbarHidden = true; peeking = false; TaskbarState(taskbarWas | 1); KeepTaskbar(); keeper.Start(); }
        else { taskbarHidden = false; keeper.Stop(); TaskbarState(was); foreach (var h in Taskbars()) ShowWindow(h, 8); }
        return Bag("ok", true, "was", taskbarWas);
    }
    static void KeepTaskbar() {
        if (!taskbarHidden) return;
        if (peeking) {
            string cls = Class(GetForegroundWindow());
            bool there = cls == "Shell_TrayWnd" || cls == "TopLevelWindowForXamlIslands" || cls == "XamlExplorerHostIslandWindow" || cls == "#32768" || cls.StartsWith("Windows.UI.");
            if (there) { leftAt = DateTime.MaxValue; return; }
            if (leftAt == DateTime.MaxValue) leftAt = DateTime.Now;
            if ((DateTime.Now - leftAt).TotalMilliseconds < 900) return;
            peeking = false;
        }
        foreach (var h in Taskbars()) if (IsWindowVisible(h)) ShowWindow(h, 0);
    }
    static void Peek() {
        peeking = true; leftAt = DateTime.Now.AddSeconds(2);
        foreach (var h in Taskbars()) ShowWindow(h, 8);
        Press(new System.Collections.ArrayList { 91, 66 });   // Win+B: the tray has the keyboard, and the taskbar comes up
    }
    static void GiveBack() {
        Quietly(() => { if (taskbarHidden) Taskbar(false, taskbarWas); });
        foreach (var edge in new List<string>(rooms.Keys)) Quietly(() => Reserve(Bag("edge", edge, "height", 0)));
    }

    // ---- network, battery, trash ----

    static long Trash() { var b = new UgBin { Size = Marshal.SizeOf(typeof(UgBin)) }; return SHQueryRecycleBin(null, ref b) == 0 ? b.Items : 0; }
    static Dictionary<string, object> Status() {
        string net = "none";
        foreach (var n in NetworkInterface.GetAllNetworkInterfaces()) {
            if (n.OperationalStatus != OperationalStatus.Up || n.GetIPProperties().GatewayAddresses.Count == 0) continue;
            if (n.NetworkInterfaceType == NetworkInterfaceType.Wireless80211) { if (net == "none") net = "wifi"; } else if (n.NetworkInterfaceType == NetworkInterfaceType.Ethernet || n.NetworkInterfaceType == NetworkInterfaceType.GigabitEthernet) net = "ethernet";
        }
        var p = SystemInformation.PowerStatus; bool battery = p.BatteryChargeStatus != BatteryChargeStatus.NoSystemBattery && p.BatteryChargeStatus != BatteryChargeStatus.Unknown;
        return Bag("network", net, "battery", battery ? (object)(int)Math.Round(p.BatteryLifePercent * 100) : null, "charging", p.PowerLineStatus == PowerLineStatus.Online, "trash", Trash() > 0, "rival", Process.GetProcessesByName("Mydock").Length > 0 || Process.GetProcessesByName("Dock_64").Length > 0);
    }
    static void SayStatus() { if (!watching) return; var s = Bag("status", Status()); string t = json.Serialize(s); if (t != lastStatus) { lastStatus = t; Say(s); } }
}
'@
[UgShell]::Run()
