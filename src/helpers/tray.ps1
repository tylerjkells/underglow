# The system tray's icons for Underglow's own tray menu (main/traymenu.js). Apps tell the window named "Shell_TrayWnd" of
# their icons. A window of that name stands here, unseen and before Windows' own: it hears each of them, and passes every
# message on, so Windows' tray stays as it would be and nothing is lost when this ends. A line in, {"seq":1,"do":"..."}:
#   start {parent}                  listens, and asks every app to say its icons again (as after Explorer restarts)
#   show {on}                       says {"tray":[{ key, name, tip, png }]} now and on each change, till off
#   click {key,button,x,y}          "left", "right" or "double" on an icon; x, y: where, in the screen's pixels
$ErrorActionPreference = 'Stop'
Add-Type -ReferencedAssemblies System.Drawing, System.Windows.Forms, System.Web.Extensions, System.Core -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

public static class UgTray {
    delegate IntPtr WndProc(IntPtr h, uint m, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct WndClass { public int Size, Style; public WndProc Proc; public int A, B; public IntPtr Instance, Icon, Cursor, Brush; public string Menu, Name; public IntPtr Small; }
    [StructLayout(LayoutKind.Sequential)] struct CopyData { public IntPtr What; public int Size; public IntPtr Data; }
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int L, T, R, B; }
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern ushort RegisterClassEx(ref WndClass c);
    [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateWindowEx(int ex, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr p);
    [DllImport("user32")] static extern bool DestroyWindow(IntPtr h);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr DefWindowProc(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, int flags, int ms, out IntPtr result);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool SendNotifyMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern uint RegisterWindowMessage(string name);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern IntPtr GetProp(IntPtr h, string name);
    [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool SetProp(IntPtr h, string name, IntPtr value);
    [DllImport("user32")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint flags);
    [DllImport("user32")] static extern bool GetWindowRect(IntPtr h, out Rect r);
    [DllImport("user32")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32")] static extern bool ChangeWindowMessageFilterEx(IntPtr h, uint m, int action, IntPtr p);
    [DllImport("user32")] static extern bool AllowSetForegroundWindow(int pid);
    [DllImport("user32")] static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32")] static extern IntPtr CopyIcon(IntPtr icon);
    [DllImport("user32")] static extern bool DestroyIcon(IntPtr icon);
    [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
    [DllImport("kernel32")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder s, ref int n);

    const string TITLE = "Underglow Tray";   // shell.ps1 knows it by this, and leaves it be
    class Item { public long Window; public uint Id, Callback, State, Version; public Guid Guid; public string Tip = "", Name = "", Png; public IntPtr Icon; public int Pid; public string Key; }

    static readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    static readonly object speaking = new object();
    static readonly List<Item> items = new List<Item>();
    static readonly Dictionary<int, string> names = new Dictionary<int, string>();
    // Windows' own for sound, network and power: the bar has them.
    static readonly HashSet<Guid> covered = new HashSet<Guid> { new Guid("7820AE73-23E3-4229-82C1-E41CB67D5B9C"), new Guid("7820AE74-23E3-4229-82C1-E41CB67D5B9C"), new Guid("7820AE75-23E3-4229-82C1-E41CB67D5B9C"), new Guid("7820AE76-23E3-4229-82C1-E41CB67D5B9C") };
    static TextWriter output;
    static Form holder;
    static WndProc proc, childProc;      // kept, or they are collected while Windows calls them
    static IntPtr own, real;
    static bool showing;
    static string lastSaid = "", clicked = "";
    static DateTime clickedAt;
    static Point clickedPlace;
    static System.Windows.Forms.Timer soon, keeper;

    static void Say(object what) { string line = json.Serialize(what); lock (speaking) { output.WriteLine(line); output.Flush(); } }
    static Dictionary<string, object> Bag(params object[] pairs) { var d = new Dictionary<string, object>(); for (int i = 0; i < pairs.Length; i += 2) d[(string)pairs[i]] = pairs[i + 1]; return d; }
    static string Text(IDictionary<string, object> c, string k) { object v; return c.TryGetValue(k, out v) && v != null ? Convert.ToString(v) : ""; }
    static int Int(IDictionary<string, object> c, string k) { object v; return c.TryGetValue(k, out v) && v != null ? Convert.ToInt32(v) : 0; }
    static void Quietly(Action a) { try { a(); } catch { } }

    public static void Run() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
        output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false));
        var ready = new ManualResetEvent(false);
        var ui = new Thread(() => {
            holder = new Form { ShowInTaskbar = false, FormBorderStyle = FormBorderStyle.None }; var h = holder.Handle;
            soon = new System.Windows.Forms.Timer { Interval = 120 }; soon.Tick += (s, e) => { soon.Stop(); Quietly(SayIcons); };
            keeper = new System.Windows.Forms.Timer { Interval = 1000 }; keeper.Tick += (s, e) => Quietly(Keep);
            ready.Set(); Application.Run();
        });
        ui.SetApartmentState(ApartmentState.STA); ui.IsBackground = true; ui.Start(); ready.WaitOne();
        try {
            var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false)); string line;
            while ((line = input.ReadLine()) != null) {
                Dictionary<string, object> c; try { c = json.Deserialize<Dictionary<string, object>>(line); } catch { continue; }
                if (c != null) holder.Invoke((Action)(() => Answer(c)));
            }
        } finally { Leave(); }
    }
    static void Follow(int pid) {
        if (pid == 0) return;
        var t = new Thread(() => { try { Process.GetProcessById(pid).WaitForExit(); } catch { } Leave(); }); t.IsBackground = true; t.Start();
    }
    static void Leave() { Quietly(() => holder.Invoke((Action)(() => DestroyWindow(own)))); Process.GetCurrentProcess().Kill(); }

    static void Answer(Dictionary<string, object> c) {
        Dictionary<string, object> a;
        try {
            switch (Text(c, "do")) {
                case "start": Follow(Int(c, "parent")); Start(); a = Bag("ok", true); break;
                case "show": showing = c.ContainsKey("on") && (bool)c["on"]; lastSaid = ""; if (showing) SayIcons(); a = Bag("ok", true); break;
                case "click": a = Bag("ok", Click(Text(c, "key"), Text(c, "button"), Int(c, "x"), Int(c, "y"))); break;
                default: a = Bag("ok", false, "error", "unknown"); break;
            }
        } catch (Exception e) { a = Bag("ok", false, "error", e.Message); }
        if (c.ContainsKey("seq")) a["seq"] = c["seq"];
        Say(a);
    }

    // ---- standing in for the tray ----

    static void Start() {
        if (own != IntPtr.Zero) return;
        if (Real() == IntPtr.Zero) throw new Exception("no taskbar");
        var instance = GetModuleHandle(null); proc = Hear; childProc = DefWindowProc;
        var c = new WndClass { Size = Marshal.SizeOf(typeof(WndClass)), Proc = proc, Instance = instance, Name = "Shell_TrayWnd" };
        if (RegisterClassEx(ref c) == 0) throw new Exception("no class: " + Marshal.GetLastWin32Error());
        c.Name = "TrayNotifyWnd"; c.Proc = childProc; RegisterClassEx(ref c);
        // Where Windows' own is, for apps that look where the tray is; never shown.
        Rect r; GetWindowRect(Real(), out r);
        own = CreateWindowEx(0x08000088, "Shell_TrayWnd", TITLE, 0x86000000, r.L, r.T, r.R - r.L, r.B - r.T, IntPtr.Zero, IntPtr.Zero, instance, IntPtr.Zero);
        if (own == IntPtr.Zero) throw new Exception("no window: " + Marshal.GetLastWin32Error());
        CreateWindowEx(0, "TrayNotifyWnd", null, 0x46000000, Math.Max(0, r.R - r.L - 400), 0, 400, r.B - r.T, own, IntPtr.Zero, instance, IntPtr.Zero);
        ChangeWindowMessageFilterEx(own, 0x4A, 1, IntPtr.Zero);   // apps in a sandbox have icons too
        Keep(); keeper.Start();
        SendNotifyMessage(new IntPtr(0xFFFF), RegisterWindowMessage("TaskbarCreated"), IntPtr.Zero, IntPtr.Zero);
    }
    /** Windows' own tray: Explorer's window of that name. */
    static IntPtr Real() {
        if (real != IntPtr.Zero && IsWindow(real)) return real;
        real = IntPtr.Zero; var h = IntPtr.Zero;
        while ((h = FindWindowEx(IntPtr.Zero, h, "Shell_TrayWnd", null)) != IntPtr.Zero) {
            if (h == own) continue;
            int pid; GetWindowThreadProcessId(h, out pid);
            if (PathOf(pid).EndsWith("\\explorer.exe", StringComparison.OrdinalIgnoreCase)) { real = h; break; }
        }
        return real;
    }
    /** Before Windows' own, which comes up now and then; and progress on taskbar buttons still finds its way. */
    static void Keep() {
        if (FindWindow("Shell_TrayWnd", null) != own) SetWindowPos(own, new IntPtr(-1), 0, 0, 0, 0, 0x13);
        var r = Real(); if (r == IntPtr.Zero) return;
        var band = GetProp(r, "TaskbandHWND"); if (band != GetProp(own, "TaskbandHWND")) SetProp(own, "TaskbandHWND", band);
        if (items.RemoveAll(Gone) > 0) Changed();
    }

    static IntPtr PassOn(uint m, IntPtr w, IntPtr l) {
        var r = Real(); IntPtr result = IntPtr.Zero;
        if (r != IntPtr.Zero) SendMessageTimeout(r, m, w, l, 2, 3000, out result);
        return result;
    }
    static IntPtr Hear(IntPtr h, uint m, IntPtr w, IntPtr l) {
        try {
            if (m == 0x4A) {
                var d = (CopyData)Marshal.PtrToStructure(l, typeof(CopyData));
                bool taken = false;
                if (d.What == new IntPtr(1) && d.Size >= 312) taken = Take(d.Data, d.Size);
                else if (d.What == new IntPtr(3) && d.Size >= 40) { var place = PlaceOf(d.Data); if (place != IntPtr.Zero) return place; }
                var answer = PassOn(m, w, l);
                // Told again of an icon it has, Windows says no; the app may take that for a failure.
                return taken ? new IntPtr(1) : answer;
            }
            if (m == 0x0111 || m == 0x0112 || (m >= 0x0400 && m < 0xC000)) return PassOn(m, w, l);
        } catch { }
        return DefWindowProc(h, m, w, l);
    }

    // ---- the icons ----

    // What an app sends: a signature, what to do (0 add, 1 change, 2 delete, 4 version), then its NOTIFYICONDATA with 32-bit handles.
    static bool Take(IntPtr p, int size) {
        uint what = (uint)Marshal.ReadInt32(p, 4); if (what == 3 || what > 4) return false;
        var n = p + 8; int had = Math.Min(size - 8, Marshal.ReadInt32(n, 0));
        long window = (uint)Marshal.ReadInt32(n, 4); uint id = (uint)Marshal.ReadInt32(n, 8), flags = (uint)Marshal.ReadInt32(n, 12);
        var guid = Guid.Empty;
        if ((flags & 0x20) != 0 && had >= 952) { var b = new byte[16]; Marshal.Copy(n + 936, b, 0, 16); guid = new Guid(b); }
        var item = items.Find(i => guid != Guid.Empty ? i.Guid == guid : i.Window == window && i.Id == id);
        if (what == 2) { if (item != null) { Forget(item); items.Remove(item); Changed(); } return false; }
        if (item == null) {
            if (what == 4) return false;
            item = new Item { Guid = guid, Key = guid != Guid.Empty ? guid.ToString("N") : window + ":" + id }; items.Add(item);
        }
        if (window != 0 && item.Window != window) { item.Window = window; GetWindowThreadProcessId(new IntPtr(window), out item.Pid); item.Name = NameOf(item.Pid); }
        if (guid == Guid.Empty || what == 0) item.Id = id;
        if (what == 4) { if (had >= 804) item.Version = (uint)Marshal.ReadInt32(n, 800); return true; }
        if ((flags & 1) != 0) item.Callback = (uint)Marshal.ReadInt32(n, 16);
        if ((flags & 2) != 0) { var icon = new IntPtr(Marshal.ReadInt32(n, 20)); Forget(item); if (icon != IntPtr.Zero) item.Icon = CopyIcon(icon); }
        if ((flags & 4) != 0) { string tip = Marshal.PtrToStringUni(n + 24, 128); int end = tip.IndexOf('\0'); item.Tip = (end < 0 ? tip : tip.Substring(0, end)).Trim(); }
        if ((flags & 8) != 0 && had >= 288) { uint state = (uint)Marshal.ReadInt32(n, 280), mask = (uint)Marshal.ReadInt32(n, 284); item.State = (item.State & ~mask) | (state & mask); }
        Changed(); return true;
    }
    static void Forget(Item i) { if (i.Icon != IntPtr.Zero) DestroyIcon(i.Icon); i.Icon = IntPtr.Zero; i.Png = null; }
    static bool Gone(Item i) { if (IsWindow(new IntPtr(i.Window))) return false; Forget(i); return true; }
    static void Changed() { if (showing && !soon.Enabled) soon.Start(); }

    /** Where an app is told its icon is: where it was just clicked, so its window opens there. */
    static IntPtr PlaceOf(IntPtr p) {
        if (clicked == "" || (DateTime.Now - clickedAt).TotalSeconds > 20) return IntPtr.Zero;
        int what = Marshal.ReadInt32(p, 4); long window = (uint)Marshal.ReadInt32(p, 16); uint id = (uint)Marshal.ReadInt32(p, 20);
        var b = new byte[16]; Marshal.Copy(p + 24, b, 0, 16); var guid = new Guid(b);
        var item = items.Find(i => guid != Guid.Empty ? i.Guid == guid : i.Window == window && i.Id == id);
        if (item == null || item.Key != clicked) return IntPtr.Zero;
        return what == 1 ? Pair(clickedPlace.X - 12, clickedPlace.Y - 12) : what == 2 ? Pair(clickedPlace.X + 12, clickedPlace.Y + 12) : IntPtr.Zero;
    }
    static IntPtr Pair(int low, int high) { return new IntPtr(unchecked((int)(((uint)(ushort)(short)high << 16) | (ushort)(short)low))); }

    static string PathOf(int pid) {
        var p = OpenProcess(0x1000, false, pid); if (p == IntPtr.Zero) return "";
        try { var s = new StringBuilder(1024); int n = 1024; return QueryFullProcessImageName(p, 0, s, ref n) ? s.ToString() : ""; } finally { CloseHandle(p); }
    }
    static string NameOf(int pid) {
        string path = PathOf(pid); if (path == "" || path.EndsWith("\\explorer.exe", StringComparison.OrdinalIgnoreCase)) return "";   // Windows' own go by what they say
        string name = ""; Quietly(() => name = (FileVersionInfo.GetVersionInfo(path).FileDescription ?? "").Trim());
        if (name == "" || name.Length > 60) name = Path.GetFileName(path);
        return name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? name.Substring(0, name.Length - 4) : name;
    }
    static string PngOf(Item i) {
        if (i.Png == null && i.Icon != IntPtr.Zero) Quietly(() => { using (var icon = Icon.FromHandle(i.Icon)) using (var b = icon.ToBitmap()) using (var m = new MemoryStream()) { b.Save(m, ImageFormat.Png); i.Png = Convert.ToBase64String(m.ToArray()); } });
        return i.Png;
    }
    /** A program's file name (WaveLink) gives way to what its icon says, when that is short (Wave Link). */
    static string Label(Item i) { return i.Tip != "" && (i.Name == "" || (i.Name.IndexOf(' ') < 0 && i.Tip.Length <= 22 && i.Tip.IndexOf('\n') < 0)) ? i.Tip : i.Name != "" ? i.Name : "Windows"; }
    static void SayIcons() {
        if (!showing) return;
        items.RemoveAll(Gone);
        var list = items.Where(i => (i.State & 1) == 0 && i.Callback != 0 && !covered.Contains(i.Guid) && PngOf(i) != null)
            .OrderBy(Label, StringComparer.CurrentCultureIgnoreCase).Select(i => Bag("key", i.Key, "name", Label(i), "tip", i.Tip, "png", i.Png)).ToList();
        string said = json.Serialize(Bag("tray", list)); if (said == lastSaid) return; lastSaid = said;
        lock (speaking) { output.WriteLine(said); output.Flush(); }
    }

    static bool Click(string key, string button, int x, int y) {
        var i = items.Find(o => o.Key == key); if (i == null || Gone(i)) return false;
        clicked = key; clickedAt = DateTime.Now; clickedPlace = new Point(x, y);
        // The app may come forward: Windows lets the one with the last input give that away, and a key that means nothing is that input.
        keybd_event(0xFC, 0, 0, UIntPtr.Zero); keybd_event(0xFC, 0, 2, UIntPtr.Zero); AllowSetForegroundWindow(i.Pid);
        bool ok = Tell(i, 0x0200, x, y);
        if (button == "right") { ok &= Tell(i, 0x0204, x, y) && Tell(i, 0x0205, x, y); if (i.Version >= 3) Tell(i, 0x007B, x, y); return ok; }
        if (button == "double") return Tell(i, 0x0203, x, y) && Tell(i, 0x0202, x, y);
        ok &= Tell(i, 0x0201, x, y) && Tell(i, 0x0202, x, y); if (i.Version >= 3) Tell(i, 0x0400, x, y);
        return ok;
    }
    static bool Tell(Item i, uint what, int x, int y) {
        return i.Version >= 4 ? PostMessage(new IntPtr(i.Window), i.Callback, Pair(x, y), Pair((int)what, (int)i.Id))
            : PostMessage(new IntPtr(i.Window), i.Callback, new IntPtr((long)i.Id), new IntPtr((int)what));
    }
}
'@
[UgTray]::Run()
