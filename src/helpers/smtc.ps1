# What Windows says is playing (the system media session: Spotify, Apple Music, YouTube Music in a browser,
# anything), as one JSON line whenever something changes and every two seconds while a song plays. The
# artwork is sent once per song. Commands come in on the input, one per line:
#   toggle | play | pause | next | previous | seek <seconds> | shuffle on|off | repeat None|Track|List | open <spotify address>
#   prefer <pattern>   follow the session of the app whose ID matches (the place the user chose), not Windows' current one
#   pause-app <app ID> pause that app's session: one place plays
# Every app's session — which play, and what — said when that changes, for music playing in two places at once.
# The windows on the screen are followed as Windows tells of them (IBailaWatch.Desk, below), never looked at in between:
#   desk-windows <handles>   iBaila's windows to keep just above the desktop, top one first (none while one has the keys)
#   watch-front on|off       which app's window is in front, told when it changes: { front: pid } (the desk cleared)
#   watch-desk on|off [pid]  whether the desktop (or iBaila) is in front: { desktopFront } (the light only on the desktop)
#   cover on <pid>           what hides the desk: { cover: [[x, y, width, height], ...], dark } (the screen's own pixels)
#   pointer-watch <window handle> <margin> | off   the pointer over the player: { pointer: [x, y] }, answered { pointerWatch }
# And by itself: { fullscreen: [rects] } when an app filling a display changes, for the light to step aside there;
# { energySaver } when Windows' Energy saver goes on or off.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType = WindowsRuntime]

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
# One made per kind of answer, kept: asked twice a second, it was made afresh each time.
$asTasks = @{}
function Await($operation, $type) {
    $made = $asTasks[$type]
    if (-not $made) { $made = $asTask.MakeGenericMethod($type); $asTasks[$type] = $made }
    $task = $made.Invoke($null, @($operation))
    $null = $task.Wait(5000)
    $task.Result
}
# Run by agents.ps1, lines go to and come from iBaila through it; run on its own, through the console.
if (-not $IBailaOut) { $IBailaOut = [Console]::Out }
function Say($object) { $IBailaOut.WriteLine(($object | ConvertTo-Json -Compress -Depth 4)); $IBailaOut.Flush() }

# The windows on the screen, followed on a thread of its own: Windows hands it each change as it happens (WinEvents),
# instead of the windows being looked over several times a second from here.
Add-Type -TypeDefinition @'
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace IBailaWatch {
    /** The windows on the screen, followed as Windows tells of them (WinEvents) on a thread of its own, never looked at in
     *  between: iBaila's desktop windows kept just above the desktop, the window in front, an app filling a display,
     *  Energy saver, the display going dark, what of the desk the windows over it hide, and the pointer over the player.
     *  Each is said as one JSON line when it changes. */
    public class Desk {
        delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time);
        delegate IntPtr WndProc(IntPtr h, uint msg, IntPtr w, IntPtr l);
        delegate bool EnumProc(IntPtr h, IntPtr l);

        [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr module, WinEventProc proc, uint pid, uint tid, uint flags);
        [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);
        [DllImport("user32.dll")] static extern int GetMessage(out MSG msg, IntPtr h, uint min, uint max);
        [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG msg);
        [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref MSG msg);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] static extern void PostQuitMessage(int code);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern ushort RegisterClassEx(ref WNDCLASSEX c);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool UnregisterClass(string name, IntPtr instance);
        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateWindowEx(int ex, string cls, string name, int style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
        [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
        [DllImport("user32.dll")] static extern IntPtr DefWindowProc(IntPtr h, uint msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] static extern IntPtr SetTimer(IntPtr h, IntPtr id, uint ms, IntPtr proc);
        [DllImport("user32.dll")] static extern bool KillTimer(IntPtr h, IntPtr id);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);
        [DllImport("user32.dll")] static extern IntPtr RegisterPowerSettingNotification(IntPtr h, ref Guid setting, int flags);
        [DllImport("user32.dll")] static extern bool UnregisterPowerSettingNotification(IntPtr note);
        [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out POWER p);
        [DllImport("user32.dll")] static extern IntPtr GetThreadDpiAwarenessContext();
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
        [DllImport("shcore.dll")] static extern int GetDpiForMonitor(IntPtr monitor, int kind, out uint x, out uint y);
        [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
        [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr l);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string name);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
        [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")] static extern int GetWindowRgnBox(IntPtr h, out RECT r);
        [DllImport("user32.dll")] static extern bool GetLayeredWindowAttributes(IntPtr h, out uint key, out byte alpha, out uint flags);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
        [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO info);
        [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
        [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out RECT value, int size);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out int value, int size);

        [StructLayout(LayoutKind.Sequential)] struct MSG { public IntPtr hwnd; public uint message; public IntPtr w; public IntPtr l; public uint time; public int x; public int y; }
        [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
        [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
        [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public int dwFlags; }
        [StructLayout(LayoutKind.Sequential)] struct POWER { public byte ACLineStatus, BatteryFlag, BatteryLifePercent, SystemStatusFlag; public int BatteryLifeTime, BatteryFullLifeTime; }
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct WNDCLASSEX {
            public int cbSize; public int style; public IntPtr lpfnWndProc; public int cbClsExtra; public int cbWndExtra; public IntPtr hInstance;
            public IntPtr hIcon; public IntPtr hCursor; public IntPtr hbrBackground; public string lpszMenuName; public string lpszClassName; public IntPtr hIconSm;
        }

        const uint FOREGROUND = 0x0003, MOVESIZESTART = 0x000A, MOVESIZEEND = 0x000B, MINIMIZESTART = 0x0016, MINIMIZEEND = 0x0017,
            DESKTOPSWITCH = 0x0020, SHOW = 0x8002, HIDE = 0x8003, REORDER = 0x8004, LOCATIONCHANGE = 0x800B, CLOAKED = 0x8017, UNCLOAKED = 0x8018;
        const int WS_EX_TOPMOST = 0x8, WS_EX_TRANSPARENT = 0x20, WS_EX_TOOLWINDOW = 0x80, WS_EX_LAYERED = 0x80000;
        const uint WM_TIMER = 0x0113, WM_APP = 0x8000, WM_DISPLAYCHANGE = 0x007E, WM_POWERBROADCAST = 0x0218;
        // What iBaila told, as a word to the thread; and the thread's timers.
        const int TOLD_LOOK = 1, TOLD_FRONT = 2, TOLD_DESK = 3, TOLD_POINTER = 4, TOLD_STOP = 5;
        const int LOOK_TIMER = 1, POINTER_TIMER = 2, WATCH_TIMER = 3;
        // What a look looks at.
        const int KEEP = 1, FRONT = 2, FULL = 4, COVER = 8;
        // A window that moved hides nothing until it has rested this long: a drag, a window sliding or growing, is said
        // once as it starts (what it hid may show) and once as it ends, never on its way.
        const long Settle = 150;
        // After putting iBaila's windows back down, not again sooner: another app keeping its own windows at the bottom
        // would otherwise take turns with it as fast as Windows tells.
        const long KeepAgain = 250;
        static readonly Guid DisplayStatus = new Guid("2B84C20E-AD23-4DDF-93DB-05FFBD7EFCA5");   // GUID_SESSION_DISPLAY_STATUS
        static readonly Guid BatterySaver = new Guid("E00958C0-C213-4ACE-AC77-FECCED2EEEA5");    // GUID_POWER_SAVING_STATUS
        static readonly Guid EnergySaver = new Guid("550E8400-E29B-41D4-A716-446655440000");     // GUID_ENERGY_SAVER_STATUS
        static int made;

        readonly TextWriter say;
        readonly ManualResetEvent ready = new ManualResetEvent(false);
        readonly Stopwatch clock = Stopwatch.StartNew();
        Thread thread;
        IntPtr window, desktop, startDpi;
        string className;
        // Held for as long as Windows may call them.
        WinEventProc onEvent;
        WndProc onMessage;
        EnumProc onWindow;
        readonly List<IntPtr> hooks = new List<IntPtr>();
        readonly List<IntPtr> notes = new List<IntPtr>();

        // Told by iBaila, from the helper's own thread.
        readonly object told = new object();
        long[] keep = new long[0];     // its windows kept above the desktop, the top one first (none while one has the keys)
        bool watchFront, watchDesk, covering;
        uint ownPid;
        IntPtr pointerWindow;
        int pointerMargin;

        // The thread's own.
        int pending;
        long armedAt = long.MaxValue, keptAt = long.MinValue / 2;
        IntPtr foreground, lastFront, sizing;
        int lastDesk = -1, lastSaver = -1;
        string lastFull = "[]", lastCover = null, pointerSaid = null;
        bool displayOff, deskFailed;
        int displayTold;
        readonly Dictionary<IntPtr, long> movedAt = new Dictionary<IntPtr, long>();
        Dictionary<IntPtr, bool> hiding = new Dictionary<IntPtr, bool>();   // the windows the last word counted
        readonly List<IntPtr> order = new List<IntPtr>();
        readonly StringBuilder name = new StringBuilder(64);

        public Desk(TextWriter say) { this.say = say; }

        public void Start() {
            thread = new Thread(Run);
            thread.IsBackground = true;
            thread.Start();
            ready.WaitOne(3000);
        }

        public void Stop() {
            if (window != IntPtr.Zero) PostMessage(window, WM_APP, (IntPtr)TOLD_STOP, IntPtr.Zero);
            if (thread != null) thread.Join(2000);
        }

        /** iBaila's windows to keep just above the desktop, top one first; none while one of them has the keys. */
        public void Keep(long[] handles) { lock (told) { keep = handles ?? new long[0]; } Tell(TOLD_LOOK, KEEP | COVER); }
        public void WatchFront(bool on) { lock (told) { watchFront = on; } Tell(TOLD_FRONT, 0); }
        public void WatchDesk(bool on, int pid) { lock (told) { watchDesk = on; if (pid > 0) ownPid = (uint)pid; } Tell(TOLD_DESK, 0); }
        /** Whether to say what hides the desk; `pid` is iBaila's own process. */
        public void Cover(bool on, int pid) { lock (told) { covering = on; if (pid > 0) ownPid = (uint)pid; } Tell(TOLD_LOOK, COVER); }
        /** The pointer followed over this window (the player), looked at more often within `margin` pixels of it; 0: not. */
        public void Pointer(long handle, int margin) { lock (told) { pointerWindow = (IntPtr)handle; pointerMargin = margin; } Tell(TOLD_POINTER, 0); }

        void Tell(int what, int flags) { if (window != IntPtr.Zero) PostMessage(window, WM_APP, (IntPtr)what, (IntPtr)flags); }

        void Say(string line) { try { say.WriteLine(line); } catch (Exception) { } }

        long Now() { return clock.ElapsedMilliseconds; }

        void Run() {
            try {
                // The screen in its own pixels, as Electron's screen.dipToScreenRect gives them, whatever the process was
                // started as; the full-screen check keeps the process's own way of counting, as it always had.
                try {
                    startDpi = GetThreadDpiAwarenessContext();
                    if (SetThreadDpiAwarenessContext(new IntPtr(-4)) == IntPtr.Zero) SetThreadDpiAwarenessContext(new IntPtr(-3));
                } catch (Exception) { startDpi = IntPtr.Zero; }
                desktop = GetDesktopWindow();
                onMessage = Message;
                onEvent = Heard;
                onWindow = Listed;
                IntPtr module = GetModuleHandle(null);
                // A hidden window of its own: Windows' word of displays changing and of power comes to a window.
                className = "IBailaWatch" + Process.GetCurrentProcess().Id + "." + Interlocked.Increment(ref made);
                WNDCLASSEX kind = new WNDCLASSEX();
                kind.cbSize = Marshal.SizeOf(typeof(WNDCLASSEX));
                kind.lpfnWndProc = Marshal.GetFunctionPointerForDelegate(onMessage);
                kind.hInstance = module;
                kind.lpszClassName = className;
                RegisterClassEx(ref kind);
                window = CreateWindowEx(WS_EX_TOOLWINDOW, className, "", unchecked((int)0x80000000), 0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero, module, IntPtr.Zero);
                if (window == IntPtr.Zero) throw new InvalidOperationException("no window (" + Marshal.GetLastWin32Error() + ")");
                foreach (Guid setting in new Guid[] { DisplayStatus, BatterySaver, EnergySaver }) {
                    Guid g = setting;
                    try { IntPtr note = RegisterPowerSettingNotification(window, ref g, 0); if (note != IntPtr.Zero) notes.Add(note); } catch (Exception) { }
                }
                Hook(FOREGROUND, FOREGROUND);
                Hook(MOVESIZESTART, MOVESIZEEND);
                Hook(MINIMIZESTART, MINIMIZEEND);
                Hook(DESKTOPSWITCH, DESKTOPSWITCH);
                Hook(SHOW, REORDER);
                Hook(LOCATIONCHANGE, LOCATIONCHANGE);
                Hook(CLOAKED, UNCLOAKED);
            } catch (Exception e) { Failed(e); }
            finally { ready.Set(); }
            if (window == IntPtr.Zero) return;
            foreground = GetForegroundWindow();
            Saver();
            Want(KEEP | FULL | COVER, 0);
            MSG msg;
            while (GetMessage(out msg, IntPtr.Zero, 0, 0) > 0) { TranslateMessage(ref msg); DispatchMessage(ref msg); }
            foreach (IntPtr hook in hooks) UnhookWinEvent(hook);
            foreach (IntPtr note in notes) { try { UnregisterPowerSettingNotification(note); } catch (Exception) { } }
            DestroyWindow(window);
            window = IntPtr.Zero;
            UnregisterClass(className, GetModuleHandle(null));
        }

        // Out of context: Windows hands each event to this thread's queue, and nothing of other apps waits on it.
        void Hook(uint min, uint max) {
            IntPtr hook = SetWinEventHook(min, max, IntPtr.Zero, onEvent, 0, 0, 0);
            if (hook != IntPtr.Zero) hooks.Add(hook);
        }

        void Failed(Exception e) {
            if (deskFailed) return;
            deskFailed = true;
            Say("{\"deskError\":" + Quote(e.GetType().Name + ": " + e.Message) + "}");
        }

        IntPtr Message(IntPtr h, uint msg, IntPtr w, IntPtr l) {
            try {
                if (msg == WM_TIMER) { Timer((int)w); return IntPtr.Zero; }
                if (msg == WM_APP) { Told((int)w, (int)l); return IntPtr.Zero; }
                if (msg == WM_DISPLAYCHANGE) Want(FULL | COVER, Settle);
                if (msg == WM_POWERBROADCAST) { Power((int)w, l); return (IntPtr)1; }
            } catch (Exception e) { Failed(e); }
            return DefWindowProc(h, msg, w, l);
        }

        void Told(int what, int flags) {
            if (what == TOLD_STOP) { PostQuitMessage(0); return; }
            if (what == TOLD_LOOK) { Want(flags, 0); return; }
            if (what == TOLD_FRONT || what == TOLD_DESK) {
                // Told afresh: the window in front is said again at once, as it is now.
                if (what == TOLD_FRONT) lastFront = IntPtr.Zero; else lastDesk = -1;
                bool watching; lock (told) { watching = watchFront || watchDesk; }
                // Windows names no window in front at times (the last window minimized) and says nothing of it: looked at
                // three times a second while it matters, as before, and at once whenever Windows does tell.
                if (watching) SetTimer(window, (IntPtr)WATCH_TIMER, 300, IntPtr.Zero); else KillTimer(window, (IntPtr)WATCH_TIMER);
                Fronts();
                return;
            }
            if (what == TOLD_POINTER) {
                IntPtr watched; lock (told) { watched = pointerWindow; }
                pointerSaid = null;
                KillTimer(window, (IntPtr)POINTER_TIMER);
                Say("{\"pointerWatch\":" + ((long)watched).ToString() + "}");
                if (watched != IntPtr.Zero) PointerTick();
            }
        }

        void Timer(int id) {
            if (id == LOOK_TIMER) { KillTimer(window, (IntPtr)LOOK_TIMER); armedAt = long.MaxValue; Look(); }
            else if (id == POINTER_TIMER) PointerTick();
            else if (id == WATCH_TIMER) Fronts();
        }

        /** Looked at no later than `delay` from now. */
        void Want(int flags, long delay) { pending |= flags; Arm(Now() + delay); }

        void Arm(long at) {
            if (at >= armedAt) return;
            armedAt = at;
            SetTimer(window, (IntPtr)LOOK_TIMER, (uint)Math.Max(0, at - Now()), IntPtr.Zero);
        }

        void Look() {
            long now = Now();
            int flags = pending;
            pending = 0;
            // Windows that came to rest: where they stay may hide iBaila's.
            long resting = long.MaxValue;
            List<IntPtr> rested = null;
            foreach (KeyValuePair<IntPtr, long> one in movedAt) {
                if (now - one.Value >= Settle) { if (rested == null) rested = new List<IntPtr>(); rested.Add(one.Key); }
                else resting = Math.Min(resting, one.Value + Settle);
            }
            if (rested != null) { foreach (IntPtr h in rested) movedAt.Remove(h); flags |= COVER; }
            if ((flags & KEEP) != 0) {
                if (now - keptAt < KeepAgain) { pending |= KEEP; Arm(keptAt + KeepAgain); }
                // Moved up or down: what hides them is looked at again, now.
                else { try { if (KeepAtDesktop()) { keptAt = now; flags |= COVER; } } catch (Exception e) { Failed(e); } }
            }
            if ((flags & FRONT) != 0) Fronts();
            if ((flags & FULL) != 0) FullScreen();
            if ((flags & COVER) != 0) Cover();
            if (resting != long.MaxValue) Arm(resting);
        }

        // ---- what Windows tells ----

        void Heard(IntPtr hook, uint ev, IntPtr hwnd, int idObject, int idChild, uint thread, uint time) {
            try {
                // Every move of the pointer and of a caret comes this way too: let go of at once.
                if (ev == LOCATIONCHANGE) {
                    if (idObject != 0 || idChild != 0 || hwnd == IntPtr.Zero || GetAncestor(hwnd, 1) != desktop) return;
                    if (hwnd == foreground) Want(FULL, Settle);
                    if (Counts(hwnd)) Moved(hwnd);
                    return;
                }
                if (ev == FOREGROUND) { foreground = hwnd; Fronts(); Want(KEEP | FULL | COVER, 0); return; }
                if (ev == DESKTOPSWITCH) { Want(KEEP | FULL | COVER, 0); return; }
                // A window moved by its frame: hiding nothing until let go, and looked at once it rests.
                if (ev == MOVESIZESTART) { sizing = hwnd; if (hiding.ContainsKey(hwnd)) Want(COVER, 0); return; }
                if (ev == MOVESIZEEND) { sizing = IntPtr.Zero; Moved(hwnd); return; }
                if (ev == MINIMIZESTART) { Moved(hwnd); Want(FRONT, 0); return; }
                if (ev == MINIMIZEEND) { Want(KEEP, 0); Want(COVER, Settle); return; }
                if (ev == REORDER) {
                    if (hwnd != desktop && GetAncestor(hwnd, 1) != desktop) return;   // a list's items, not windows
                    Want(KEEP, 0);
                    Want(COVER, Settle);
                    return;
                }
                if (idObject != 0 || idChild != 0 || hwnd == IntPtr.Zero || GetAncestor(hwnd, 1) != desktop) return;
                if (ev == SHOW || ev == UNCLOAKED) { Want(KEEP, 0); if (Counts(hwnd)) Want(COVER, Settle); }
                else if (ev == HIDE || ev == CLOAKED) { if (hiding.ContainsKey(hwnd)) Want(COVER, 0); if (hwnd == foreground) Want(FRONT | FULL, 0); }
            } catch (Exception e) { Failed(e); }
        }

        /** A window that could hide iBaila's moved: what it hid is looked at at once, without it; it counts again once it
         *  has rested. */
        void Moved(IntPtr hwnd) {
            movedAt[hwnd] = Now();
            if (hiding.ContainsKey(hwnd)) Want(COVER, 0);
            else Arm(Now() + Settle);
        }

        /** Whether a window could hide anything: shown, not iBaila's, not a tool window or one that lets clicks through. */
        bool Counts(IntPtr h) {
            if (!IsWindowVisible(h)) return false;
            uint pid; GetWindowThreadProcessId(h, out pid);
            uint mine; lock (told) { mine = ownPid; }
            if (pid == mine && mine != 0) return false;
            return (GetWindowLong(h, -20) & (WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT)) == 0;
        }

        void Power(int kind, IntPtr data) {
            if (kind == 0x8013 && data != IntPtr.Zero) {   // PBT_POWERSETTINGCHANGE: { GUID, DataLength, Data }
                byte[] id = new byte[16];
                Marshal.Copy(data, id, 0, 16);
                if (new Guid(id) == DisplayStatus) {
                    // 0 off, 1 on, 2 dimmed (still seen). The first word, sent as the watch begins, is never taken for
                    // "off": iBaila starts with someone at the screen, and a display wrongly said off would hold the
                    // wallpaper still in plain sight. Going off later is believed.
                    bool off = Marshal.ReadInt32(data, 20) == 0;
                    if (displayTold++ == 0 && off) return;
                    if (off != displayOff) { displayOff = off; Want(COVER, 0); }
                    return;
                }
            }
            Saver();
        }

        // ---- iBaila's windows just above the desktop (KeepAtDesktop) ----
        // As the Mac's are at its desktop level: under every app, over the desktop wherever it is. Win+D raises the desktop
        // over all the ordinary windows: they rise with it; the desktop lowered again, they go back down with it. Never
        // made topmost (placed after a topmost window, a window would become one). Answers whether they had to be moved.

        bool KeepAtDesktop() {
            long[] ours; lock (told) { ours = keep; }
            if (ours.Length == 0) return false;
            // One of them has the keys (search typed into): it stays where the user is working, as iBaila asks — it would
            // tell so itself within two seconds, and the look comes the moment the keys move.
            if (Has(ours, GetForegroundWindow())) return false;
            IntPtr desk = FindWindow("Progman", null);
            if (desk == IntPtr.Zero) return false;
            // The WorkerW windows right above Progman (a live wallpaper such as Wallpaper Engine's, the icons) are the desktop
            // too, not an app that came between: taken for one, the windows were put back under the wallpaper on every pass,
            // a flash every few seconds (Isaac's report, Windows 10 with Wallpaper Engine, 2026-10-11).
            IntPtr up = GetWindow(desk, 3);
            while (up != IntPtr.Zero && ClassOf(up) == "WorkerW") { desk = up; up = GetWindow(up, 3); }
            bool wrong = false;
            // One of them under the desktop (it rose over them), or one made topmost?
            for (IntPtr w = GetWindow(desk, 2); w != IntPtr.Zero; w = GetWindow(w, 2)) if (Has(ours, w)) { wrong = true; break; }
            foreach (long h in ours) if (Topmost((IntPtr)h)) wrong = true;
            // The first ordinary window shown above the desktop not one of them (an app came between)?
            if (!wrong) {
                for (IntPtr w = GetWindow(desk, 3); w != IntPtr.Zero; w = GetWindow(w, 3)) {
                    if (IsWindowVisible(w) && !IsIconic(w) && !Topmost(w)) { wrong = !Has(ours, w); break; }
                }
            }
            if (!wrong) return false;
            // Right above the desktop: after the window just above it — or, with the desktop risen to the top of the
            // ordinary windows, at their top. The clock first, the player last, so the player ends highest.
            IntPtr above = GetWindow(desk, 3);
            IntPtr insert = above == IntPtr.Zero || Topmost(above) || Has(ours, above) ? IntPtr.Zero : above;
            for (int i = ours.Length - 1; i >= 0; i--) {
                IntPtr h = (IntPtr)ours[i];
                if (Topmost(h)) SetWindowPos(h, new IntPtr(-2), 0, 0, 0, 0, 0x0013);   // HWND_NOTOPMOST
                SetWindowPos(h, insert, 0, 0, 0, 0, 0x0013);
            }
            return true;
        }

        static bool Has(long[] list, IntPtr h) { long v = (long)h; foreach (long one in list) if (one == v) return true; return false; }
        static bool Topmost(IntPtr h) { return (GetWindowLong(h, -20) & WS_EX_TOPMOST) != 0; }

        string ClassOf(IntPtr h) {
            name.Length = 0;
            GetClassName(h, name, name.Capacity);
            return name.ToString();
        }

        // ---- the window in front ----

        void Fronts() {
            bool front, desk; uint mine;
            lock (told) { front = watchFront; desk = watchDesk; mine = ownPid; }
            if (!front && !desk) return;
            IntPtr h = GetForegroundWindow();
            uint owner = 0;
            if (h != IntPtr.Zero) GetWindowThreadProcessId(h, out owner);
            // While the desk is cleared (cleardesk.js): which app's window is in front, told when it changes.
            if (front && h != lastFront) { lastFront = h; Say("{\"front\":" + owner + "}"); }
            if (!desk) return;
            // The light shown only on the desktop: whether the desktop (or iBaila) is in front. The taskbar in front changes
            // nothing: it's on the way somewhere.
            string cls = h == IntPtr.Zero ? "" : ClassOf(h);
            if (cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd") return;
            int now = h == IntPtr.Zero || cls == "Progman" || cls == "WorkerW" || (mine != 0 && owner == mine) ? 1 : 0;
            if (now != lastDesk) { lastDesk = now; Say("{\"desktopFront\":" + (now == 1 ? "true" : "false") + "}"); }
        }

        // ---- an app filling a display ----
        // The display the window in front fills, if it fills one: not the desktop, the taskbar, or a window merely
        // maximized (that leaves the taskbar showing). Counted in the process's own pixels, as it always was.

        void FullScreen() {
            IntPtr was = IntPtr.Zero;
            bool turned = false;
            if (startDpi != IntPtr.Zero) { try { was = SetThreadDpiAwarenessContext(startDpi); turned = was != IntPtr.Zero; } catch (Exception) { } }
            try {
                string said = "[]";
                IntPtr h = GetForegroundWindow();
                if (h != IntPtr.Zero) {
                    string cls = ClassOf(h);
                    RECT r; MONITORINFO info = new MONITORINFO();
                    info.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
                    if (cls != "Progman" && cls != "WorkerW" && cls != "Shell_TrayWnd" && cls != "Shell_SecondaryTrayWnd"
                        && !(IsZoomed(h) && (GetWindowLong(h, -16) & 0xC00000) == 0xC00000)   // merely maximized, with the taskbar away
                        && GetWindowRect(h, out r) && GetMonitorInfo(MonitorFromWindow(h, 2), ref info)) {
                        RECT m = info.rcMonitor;
                        int state = 0; SHQueryUserNotificationState(out state);
                        // 3: a game in exclusive full screen; otherwise the window covers the whole display, taskbar and all.
                        if (state == 3 || (r.L <= m.L && r.T <= m.T && r.R >= m.R && r.B >= m.B))
                            said = "[{\"x\":" + m.L + ",\"y\":" + m.T + ",\"width\":" + (m.R - m.L) + ",\"height\":" + (m.B - m.T) + "}]";
                    }
                }
                if (said != lastFull) { lastFull = said; Say("{\"fullscreen\":" + said + "}"); }
            } catch (Exception e) { Failed(e); }
            finally { if (turned) SetThreadDpiAwarenessContext(was); }
        }

        // ---- Windows' Energy saver (Battery saver), said when it changes ----

        void Saver() {
            POWER p;
            if (!GetSystemPowerStatus(out p)) return;
            int on = (p.SystemStatusFlag & 1) != 0 ? 1 : 0;
            if (on == lastSaver) return;
            lastSaver = on;
            Say("{\"energySaver\":" + (on == 1 ? "true" : "false") + "}");
        }

        // ---- what hides the desk ----
        // The opaque windows over the desktop — and so over iBaila's things there: the wallpaper, the clock, the list —
        // as rectangles of the screen in its own pixels, top to bottom: { cover: [[x, y, width, height], ...], dark }. Not
        // iBaila's own windows, cloaked ones (another virtual desktop, an app suspended), see-through or click-through
        // ones, tool windows (menus, tips, palettes), the taskbar or Windows' flyouts, nor a window on its way somewhere.
        // `dark`: the display is off, nothing on it seen.

        bool Listed(IntPtr h, IntPtr l) { order.Add(h); return true; }

        void Cover() {
            bool on; uint mine;
            lock (told) { on = covering; mine = ownPid; }
            if (!on) return;
            StringBuilder said = new StringBuilder("{\"cover\":[");
            Dictionary<IntPtr, bool> counted = new Dictionary<IntPtr, bool>();
            int pieces = 0;
            order.Clear();
            EnumWindows(onWindow, IntPtr.Zero);   // top to bottom
            foreach (IntPtr h in order) {
                if (!IsWindowVisible(h)) continue;
                uint pid; GetWindowThreadProcessId(h, out pid);
                if (pid == mine && mine != 0) continue;
                string cls = ClassOf(h);
                if (cls == "Progman" || cls == "WorkerW") break;   // the desktop itself: what is further down is under it
                // The taskbar; Start, Search and the other flyouts of Windows' own, glass over what is behind.
                if (cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" || cls == "Windows.UI.Core.CoreWindow") continue;
                if (IsIconic(h) || h == sizing || movedAt.ContainsKey(h)) continue;
                int ex = GetWindowLong(h, -20);
                if ((ex & (WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT)) != 0) continue;
                if ((ex & WS_EX_LAYERED) != 0 && !Opaque(h)) continue;
                int value;
                if (DwmGetWindowAttribute(h, 14, out value, 4) == 0 && value != 0) continue;   // DWMWA_CLOAKED
                if (DwmGetWindowAttribute(h, 38, out value, 4) == 0 && value == 3) continue;   // DWMWA_SYSTEMBACKDROP_TYPE: acrylic shows what's behind
                RECT r;
                if (DwmGetWindowAttribute(h, 9, out r, 16) != 0 && !GetWindowRect(h, out r)) continue;   // DWMWA_EXTENDED_FRAME_BOUNDS: as seen, without the invisible frame
                if (!Shaped(h, ref r)) continue;
                if (r.R <= r.L || r.B <= r.T) continue;
                counted[h] = true;
                // Windows 11 rounds a window's corners unless it fills its display: the corners are left out.
                int round = Rounded(h, r);
                if (round == 0) { Piece(said, ref pieces, r.L, r.T, r.R, r.B); continue; }
                Piece(said, ref pieces, r.L, r.T + round, r.R, r.B - round);
                Piece(said, ref pieces, r.L + round, r.T, r.R - round, r.T + round);
                Piece(said, ref pieces, r.L + round, r.B - round, r.R - round, r.B);
            }
            said.Append("],\"dark\":").Append(displayOff ? "true" : "false").Append('}');
            hiding = counted;
            string line = said.ToString();
            if (line == lastCover) return;
            lastCover = line;
            Say(line);
        }

        static void Piece(StringBuilder said, ref int pieces, int l, int t, int r, int b) {
            if (r <= l || b <= t) return;
            if (pieces++ > 0) said.Append(',');
            said.Append('[').Append(l).Append(',').Append(t).Append(',').Append(r - l).Append(',').Append(b - t).Append(']');
        }

        /** A layered window hides what's behind only when it is drawn whole: no colour keyed out, not faded. */
        static bool Opaque(IntPtr h) {
            uint key, flags; byte alpha;
            // Drawn with its own see-through (UpdateLayeredWindow): never taken as hiding anything.
            if (!GetLayeredWindowAttributes(h, out key, out alpha, out flags)) return false;
            if ((flags & 1) != 0) return false;                  // LWA_COLORKEY
            return (flags & 2) == 0 || alpha == 255;             // LWA_ALPHA
        }

        /** A window cut to a shape (SetWindowRgn): a plain rectangle narrows it; any other shape, or one counted in other
         *  pixels than the display's own, hides nothing for sure. */
        bool Shaped(IntPtr h, ref RECT r) {
            RECT box;
            int kind = GetWindowRgnBox(h, out box);
            if (kind == 0) return true;            // no shape of its own
            if (kind != 2) return false;           // empty, or not a rectangle
            RECT w;
            if (!GetWindowRect(h, out w) || Dpi(h, false) != Dpi(h, true)) return false;
            r.L = Math.Max(r.L, w.L + box.L); r.T = Math.Max(r.T, w.T + box.T);
            r.R = Math.Min(r.R, w.L + box.R); r.B = Math.Min(r.B, w.T + box.B);
            return true;
        }

        /** The corners Windows 11 rounds (8 of the display's points), unless the window is maximized or fills its display. */
        int Rounded(IntPtr h, RECT r) {
            if (IsZoomed(h)) return 0;
            MONITORINFO info = new MONITORINFO();
            info.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
            if (GetMonitorInfo(MonitorFromWindow(h, 2), ref info)) {
                RECT m = info.rcMonitor;
                if (r.L <= m.L && r.T <= m.T && r.R >= m.R && r.B >= m.B) return 0;
            }
            return (int)Math.Ceiling(8 * Dpi(h, true) / 96.0);
        }

        /** The dots per inch of the window's display (`display`), or the window's own. */
        uint Dpi(IntPtr h, bool display) {
            try {
                if (display) {
                    uint x, y;
                    if (GetDpiForMonitor(MonitorFromWindow(h, 2), 0, out x, out y) == 0 && x > 0) return x;
                    return 96;
                }
                uint own = GetDpiForWindow(h);
                return own > 0 ? own : 96;
            } catch (Exception) { return 96; }
        }

        // ---- the pointer over the player ----
        // A see-through window hears nothing of the pointer, and Windows' own word of it moving (a hook every mouse move on
        // the computer passed through) never came on a friend's PC (2026-10-09): the pointer is looked at — 25 times a second
        // near the window, 10 away from it — and said ({ pointer: [x, y] }, the screen's own pixels) only when it moves
        // over the window, or the window under it, or as it leaves. iBaila itself takes over should this ever stop.

        void PointerTick() {
            IntPtr w; int margin;
            lock (told) { w = pointerWindow; margin = pointerMargin; }
            if (w == IntPtr.Zero) return;
            int wait = 100;
            // Looked at again whatever happens: iBaila counts on it while the helper has it.
            try {
                POINT p; RECT r;
                if (GetCursorPos(out p) && GetWindowRect(w, out r)) {
                    int dx = Math.Max(Math.Max(r.L - p.X, p.X - (r.R - 1)), 0);
                    int dy = Math.Max(Math.Max(r.T - p.Y, p.Y - (r.B - 1)), 0);
                    // A pixel or two of slack: iBaila decides in its own points, which round apart at a scale like 125%.
                    bool over = dx <= 2 && dy <= 2;
                    string at = over ? p.X + "," + p.Y + "," + r.L + "," + r.T + "," + r.R + "," + r.B : "away";
                    if (at != pointerSaid) {
                        bool was = pointerSaid != null && pointerSaid != "away";
                        pointerSaid = at;
                        if (over || was) Say("{\"pointer\":[" + p.X + "," + p.Y + "]}");
                    }
                    if (dx < margin && dy < margin) wait = 40;
                }
            } finally { SetTimer(window, (IntPtr)POINTER_TIMER, (uint)wait, IntPtr.Zero); }
        }

        static string Quote(string text) {
            StringBuilder b = new StringBuilder("\"");
            foreach (char c in text ?? "") {
                if (c == '"' || c == '\\') b.Append('\\').Append(c);
                else if (c < 0x20) b.Append("\\u").Append(((int)c).ToString("x4"));
                else b.Append(c);
            }
            return b.Append('"').ToString();
        }
    }

    /** Windows' media sessions heard as they change, by their own events: nothing is asked of a session while nothing
     *  happens to it. The events are taken by reflection, as PowerShell itself reaches these objects, so nothing here is
     *  built against Windows' own types. */
    public class Media {
        class Held { public object Target; public MethodInfo Remove; public object Token; public Delegate Handler; }
        readonly AutoResetEvent changed = new AutoResetEvent(false);
        readonly List<Held> held = new List<Held>();       // the manager's
        readonly List<Held> sessions = new List<Held>();   // each session's
        object manager;
        volatile bool listChanged;
        bool working;

        /** Whether the sessions are heard; if not, they are asked twice a second, as before. */
        public bool Working { get { return working; } }

        /** Hears the manager (sessions come and go, another one becomes Windows' current) and every session. */
        public bool Watch(object sessionManager) {
            manager = sessionManager;
            try {
                Hook(manager, "SessionsChanged", "Listed", held);
                Hook(manager, "CurrentSessionChanged", "Fired", held);
                HookSessions();
                working = true;
            } catch (Exception) { Drop(); }
            return working;
        }

        /** An app opened or closed its player: each session heard afresh. */
        public void Refresh() {
            if (!working || !listChanged) return;
            listChanged = false;
            try { HookSessions(); } catch (Exception) { Drop(); }
        }

        /** Waits for the next command (`task`), a session's change, or `ms` (-1: no end): 0, 1, or -1. */
        public int Wait(Task task, int ms) {
            int i = WaitHandle.WaitAny(new WaitHandle[] { ((IAsyncResult)task).AsyncWaitHandle, changed }, ms);
            return i == WaitHandle.WaitTimeout ? -1 : i;
        }

        void HookSessions() {
            Unhook(sessions);
            object list = manager.GetType().GetMethod("GetSessions").Invoke(manager, null);
            foreach (object session in (IEnumerable)list) {
                Hook(session, "MediaPropertiesChanged", "Fired", sessions);
                Hook(session, "PlaybackInfoChanged", "Fired", sessions);
                Hook(session, "TimelinePropertiesChanged", "Fired", sessions);
            }
        }

        void Hook(object target, string name, string method, List<Held> into) {
            EventInfo e = Find(target.GetType(), name);
            if (e == null) throw new MissingMemberException(name);
            Held one = new Held();
            one.Target = target;
            one.Remove = e.GetRemoveMethod();
            one.Handler = Delegate.CreateDelegate(e.EventHandlerType, this, typeof(Media).GetMethod(method, BindingFlags.Instance | BindingFlags.NonPublic));
            // Windows' own way in: the handler added, its token kept to take it away again.
            one.Token = e.GetAddMethod().Invoke(target, new object[] { one.Handler });
            into.Add(one);
        }

        static EventInfo Find(Type type, string name) {
            EventInfo e = type.GetEvent(name);
            if (e != null) return e;
            foreach (Type face in type.GetInterfaces()) { e = face.GetEvent(name); if (e != null) return e; }
            return null;
        }

        /** Windows' events are let go by the token adding gave; others by the handler itself. */
        static void Unhook(List<Held> list) {
            foreach (Held one in list) {
                try {
                    bool byHandler = typeof(Delegate).IsAssignableFrom(one.Remove.GetParameters()[0].ParameterType);
                    one.Remove.Invoke(one.Target, new object[] { byHandler ? one.Handler : one.Token });
                } catch (Exception) { }
            }
            list.Clear();
        }

        void Drop() { Unhook(sessions); Unhook(held); working = false; }

        void Fired(object sender, object args) { changed.Set(); }
        void Listed(object sender, object args) { listChanged = true; changed.Set(); }
    }
}
'@
$desk = New-Object IBailaWatch.Desk($IBailaOut)
$desk.Start()

# PowerShell sees the picture's stream as a bare COM object it can't cast; a cast made through reflection asks the
# object itself, and works.
$asStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [Type[]]@([Windows.Storage.Streams.IInputStream]))
$contentType = [Windows.Storage.Streams.IContentTypeProvider].GetProperty('ContentType')
function Thumbnail($props) {
    if (-not $props.Thumbnail) { return $null }
    try {
        $stream = Await ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
        $net = $asStream.Invoke($null, @($stream))
        $memory = New-Object System.IO.MemoryStream
        $net.CopyTo($memory)
        $net.Dispose()
        if ($memory.Length -eq 0) { return $null }
        return @{ data = [Convert]::ToBase64String($memory.ToArray()); type = [string]$contentType.GetValue($stream) }
    } catch { return $null }
}

# Opening a song in Spotify without Spotify taking the screen: Spotify comes forward when it is handed an address,
# so it is put straight back as it was — minimized, hidden in the tray, or behind the window the user was in.
Add-Type -Namespace IBaila -Name User -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
[DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int index);
[DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int index, int value);
[DllImport("user32.dll")] public static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);
[DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr h, int attribute, ref int value, int size);
'@
# See-through, and without the animations of opening and minimizing: Spotify is there for the song, never seen.
function Unseen($handle, $on) {
    if (-not $handle -or $handle -eq [IntPtr]::Zero) { return }
    $style = [IBaila.User]::GetWindowLong($handle, -20)
    $off = [int]$on
    $null = [IBaila.User]::DwmSetWindowAttribute($handle, 3, [ref]$off, 4)   # DWMWA_TRANSITIONS_FORCEDISABLED
    if ($on) { $null = [IBaila.User]::SetWindowLong($handle, -20, $style -bor 0x80000); $null = [IBaila.User]::SetLayeredWindowAttributes($handle, 0, 0, 2) }
    else { $null = [IBaila.User]::SetLayeredWindowAttributes($handle, 0, 255, 2); $null = [IBaila.User]::SetWindowLong($handle, -20, $style -band (-bnot 0x80000)) }
}
function SpotifyWindow { (Get-Process Spotify -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle }
function IsSpotify($handle) {
    $id = [uint32]0
    $null = [IBaila.User]::GetWindowThreadProcessId($handle, [ref]$id)
    return [bool](Get-Process -Id $id -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -eq 'Spotify' })
}
function OpenQuietly($address) {
    $before = [IBaila.User]::GetForegroundWindow()
    $window = SpotifyWindow
    $state = if (-not $window) { 'hidden' } elseif ([IBaila.User]::IsIconic($window)) { 'minimized' } elseif (IsSpotify $before) { 'front' } else { 'behind' }
    if ($state -ne 'front') { Unseen $window $true }
    Start-Process $address
    if ($state -eq 'front') { return }
    # Spotify takes a moment to come forward with the song; then it goes back as it was.
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 25
        $now = SpotifyWindow
        if ($state -eq 'hidden' -and $now) { Unseen $now $true }
        if (IsSpotify ([IBaila.User]::GetForegroundWindow())) { break }
    }
    Start-Sleep -Milliseconds 100
    $now = SpotifyWindow
    switch ($state) {
        'minimized' { if ($now) { $null = [IBaila.User]::ShowWindow($now, 7) } }          # SW_SHOWMINNOACTIVE
        'hidden'    { if ($now) { $null = [IBaila.User]::ShowWindow($now, 0) } }          # SW_HIDE: back in the tray
        'behind'    { }
    }
    # The window the user was in takes the keys back (no key presses faked: a lone Alt puts windows in menu mode).
    if ($before -ne [IntPtr]::Zero -and -not (IsSpotify $before)) { $null = [IBaila.User]::SetForegroundWindow($before) }
    Start-Sleep -Milliseconds 150
    if ($now) { Unseen $now $false }
}

$prefer = ''
function Followed {
    if ($prefer) {
        foreach ($one in $manager.GetSessions()) { if ($one.SourceAppUserModelId -match $prefer) { return $one } }
        return $null
    }
    return $manager.GetCurrentSession()
}

# The windows' commands go to the watcher, which answers them itself: nothing of the player is read again for them.
function Watched([string]$text) {
    $parts = $text.Trim().Split(' ')
    switch ($parts[0]) {
        'desk-windows'  { $desk.Keep((Handles $parts)); return $true }
        'watch-front'   { $desk.WatchFront($parts[-1] -eq 'on'); return $true }
        'watch-desk'    { $desk.WatchDesk($parts[1] -eq 'on', $(if ($parts.Count -gt 2) { [int]$parts[2] } else { 0 })); return $true }
        'cover'         { $desk.Cover($parts[1] -eq 'on', $(if ($parts.Count -gt 2) { [int]$parts[2] } else { 0 })); return $true }
        'pointer-watch' { if ($parts[1] -eq 'off') { $desk.Pointer(0, 0) } else { $desk.Pointer([long]$parts[1], [int]$parts[2]) }; return $true }
    }
    return $false
}
# Whole, as one array: returned bare, PowerShell would hand an empty list on as nothing and one handle as a number.
function Handles($parts) { return ,([long[]]@($parts | Select-Object -Skip 1 | Where-Object { $_ } | ForEach-Object { [long]$_ })) }

function Command($session, $text) {
    if ($text.StartsWith('open ')) { OpenQuietly $text.Substring(5).Trim(); return }
    if ($text.StartsWith('prefer')) { $script:prefer = $text.Substring(6).Trim(); $script:lastKey = ''; return }
    if ($text.StartsWith('pause-app ')) {
        $app = $text.Substring(10).Trim()
        foreach ($other in $manager.GetSessions()) { if ($other.SourceAppUserModelId -eq $app) { $null = Await ($other.TryPauseAsync()) ([bool]) } }
        return
    }
    if ($null -eq $session) { return }
    $parts = $text.Trim().Split(' ')
    switch ($parts[0]) {
        'toggle'   { $null = Await ($session.TryTogglePlayPauseAsync()) ([bool]) }
        'play'     { $null = Await ($session.TryPlayAsync()) ([bool]) }
        'pause'    { $null = Await ($session.TryPauseAsync()) ([bool]) }
        'next'     { $null = Await ($session.TrySkipNextAsync()) ([bool]) }
        'previous' { $null = Await ($session.TrySkipPreviousAsync()) ([bool]) }
        'seek'     { $null = Await ($session.TryChangePlaybackPositionAsync([int64]([double]$parts[1] * 10000000))) ([bool]) }
        'shuffle'  { $null = Await ($session.TryChangeShuffleActiveAsync($parts[1] -eq 'on')) ([bool]) }
        'repeat'   { $null = Await ($session.TryChangeAutoRepeatModeAsync([Windows.Media.MediaPlaybackAutoRepeatMode]$parts[1])) ([bool]) }
    }
}

$manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
# [Console]::In reads synchronously even when asked to read asynchronously: a reader over the raw stream doesn't.
$stdin = if ($IBailaIn) { $IBailaIn } else { New-Object System.IO.StreamReader([Console]::OpenStandardInput()) }
$pending = $stdin.ReadLineAsync()
# Windows' own word of each session changing: read then, not twice a second whatever happens (with a paused song
# followed, the helper's asking took 1–2% of a core, 2026-10-23). Where that word can't be had, asked as before.
$media = New-Object IBailaWatch.Media
$null = $media.Watch($manager)
Say @{ mediaEvents = [bool]$media.Working }
$lastKey = ''
$lastShape = ''
$lastSent = [DateTime]::MinValue
$lastPlaying = $false
$thumbTries = 0
$lastSessions = $null
$readAt = [DateTime]::MinValue
$sessionsAt = [DateTime]::MinValue
$readAgain = [DateTime]::MinValue   # read at once at the start
$lastRead = [DateTime]::MinValue
while ($true) {
    $force = $false
    # Commands are answered as they come. What plays is read when a session says it changed — and once more a second
    # later, as an app may tell before it has finished — and every two seconds while a song plays; unheard, twice a
    # second. In between, the helper only waits.
    $due = if ($media.Working) { $readAgain } else { $readAt }
    if ($media.Working -and $lastPlaying -and $lastSent.AddSeconds(2) -lt $due) { $due = $lastSent.AddSeconds(2) }
    $ms = ($due - [DateTime]::UtcNow).TotalMilliseconds
    $wait = if ($due -eq [DateTime]::MaxValue) { -1 } elseif ($ms -le 0) { 0 } else { [int][math]::Ceiling([math]::Min($ms, 3600000.0)) }
    # Without the watcher's types (they didn't build), the command alone is waited for, as before.
    $woke = if ($media) { $media.Wait($pending, $wait) } elseif ([System.Threading.Tasks.Task]::WaitAny([System.Threading.Tasks.Task[]]@($pending), $wait) -eq 0) { 0 } else { -1 }
    if ($woke -eq 0) {
        $text = $null
        $text = $pending.Result
        if ($null -eq $text) { $desk.Stop(); exit }   # the app is gone: the watcher's hooks go with it
        $pending = $stdin.ReadLineAsync()
        if (Watched $text) { continue }
        try { Command (Followed) $text } catch { }
        $force = $true
        Start-Sleep -Milliseconds 120   # the player takes a moment to say what it did
    } elseif ($woke -eq 1) {
        # What else changed with it comes along: read once, after it all — and never more often than twice a second,
        # however often an app tells.
        $gap = 500 - ([DateTime]::UtcNow - $lastRead).TotalMilliseconds
        Start-Sleep -Milliseconds ([int][math]::Max(100.0, [math]::Min($gap, 500.0)))
        $media.Refresh()
        $readAgain = [DateTime]::UtcNow.AddSeconds(1)
    } elseif ($readAgain -le [DateTime]::UtcNow) { $readAgain = [DateTime]::MaxValue }
    $now = [DateTime]::UtcNow
    $readAt = $now.AddMilliseconds(500)
    $lastRead = $now
    # Every app's session: which play, and what — said when that changes.
    if ($media.Working -or $now -ge $sessionsAt) {
        $sessionsAt = $now.AddSeconds(2)
        try {
            $all = @()
            $said = ''
            foreach ($one in $manager.GetSessions()) {
                $info = $one.GetPlaybackInfo()
                $item = @{ app = [string]$one.SourceAppUserModelId; playing = ($info.PlaybackStatus -eq 4) }
                if ($item.playing) {
                    $p = Await ($one.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
                    $item.title = [string]$p.Title; $item.artist = [string]$p.Artist
                }
                $all += $item
                $said += "$($item.app)|$($item.playing)|$($item.title)|$($item.artist)`n"
            }
            if ($said -ne $lastSessions) { $lastSessions = $said; Say @{ sessions = $all } }
        } catch { }
    }
    try {
        $session = Followed
        if ($null -eq $session) {
            $lastPlaying = $false
            if ($lastShape -ne 'none') { Say @{ none = $true; playing = $false }; $lastShape = 'none'; $lastKey = '' }
            continue
        }
        $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
        $timeline = $session.GetTimelineProperties()
        $playback = $session.GetPlaybackInfo()
        $playing = ($playback.PlaybackStatus -eq 4)   # 4 = Playing
        $lastPlaying = $playing
        $position = $timeline.Position.TotalSeconds
        # The player says where it was when it last said anything; where it is now runs on from there.
        if ($playing -and $timeline.LastUpdatedTime.Year -gt 2000) {
            $position += ([DateTimeOffset]::UtcNow - $timeline.LastUpdatedTime).TotalSeconds
        }
        $controls = $playback.Controls
        $line = @{
            title    = [string]$props.Title
            artist   = [string]$props.Artist
            album    = [string]$props.AlbumTitle
            albumArtist = [string]$props.AlbumArtist
            playing  = $playing
            duration = [math]::Round(($timeline.EndTime - $timeline.StartTime).TotalSeconds, 2)
            app      = [string]$session.SourceAppUserModelId
            shuffle  = if ($null -ne $playback.IsShuffleActive) { [bool]$playback.IsShuffleActive } else { $null }
            repeat   = if ($null -ne $playback.AutoRepeatMode) { [string]$playback.AutoRepeatMode } else { $null }
            can      = @{ next = $controls.IsNextEnabled; previous = $controls.IsPreviousEnabled; seek = $controls.IsPlaybackPositionEnabled;
                          shuffle = $controls.IsShuffleEnabled; repeat = $controls.IsRepeatEnabled }
        }
        $key = "$($line.title)|$($line.artist)|$($line.album)|$($line.app)"
        # Everything said but the place in the song, to tell whether anything changed: as text, not made into JSON
        # twice a second.
        $can = $line.can
        $shape = "$key`n$($line.albumArtist)`n$playing`n$($line.duration)`n$($line.shuffle)`n$($line.repeat)`n$($can.next)|$($can.previous)|$($can.seek)|$($can.shuffle)|$($can.repeat)"
        $line.position = [math]::Round([math]::Max($position, 0), 2)
        if ($key -ne $lastKey) {
            $lastKey = $key
            $line.changed = $true
            $thumbTries = 0
        }
        # The artwork, once per song; some players set it a moment after the title, so a few more tries.
        if ($line.changed -or ($thumbTries -gt 0 -and $thumbTries -lt 4)) {
            $thumb = Thumbnail $props
            if ($thumb) { $line.thumb = $thumb.data; $line.thumbType = $thumb.type; $thumbTries = 99 }
            else { $thumbTries++ }
        }
        $now = [DateTime]::UtcNow
        if ($force -or $line.changed -or $line.thumb -or $shape -ne $lastShape -or ($playing -and ($now - $lastSent).TotalSeconds -ge 2)) {
            Say $line
            $lastShape = $shape
            $lastSent = $now
        }
    } catch { Say @{ none = $true; playing = $false }; $lastShape = 'none'; $lastPlaying = $false }
}
