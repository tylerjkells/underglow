# Puts a window into the desktop itself: above the Windows wallpaper, beneath the desktop icons and every window,
# untouched by Show Desktop (Win+D). Windows keeps the wallpaper and the icons in Progman, the desktop's window; asked
# (message 0x052C), it opens a WorkerW window for wallpapers to live in. On Windows 11 24H2 and later the WorkerW is a
# child of Progman, under the icons' view (SHELLDLL_DefView), and a window there must be layered to be drawn; before
# 24H2 the WorkerW is a window of its own just behind the one holding the icons.
#   desktop-layer.ps1 -Handle <window handle> -Left <px> -Top <px> -Width <px> -Height <px>   (the display, in pixels)
# Prints one JSON line: { ok, layout: "progman" | "workerw", edge: [left, top, right, bottom] frame pixels made up for, error }.
param([long]$Handle, [int]$Left, [int]$Top, [int]$Width, [int]$Height)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class IBailaDesk {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string name);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string name);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, IntPtr l, uint flags, uint timeout, out IntPtr result);
  [DllImport("user32.dll")] static extern IntPtr SetParent(IntPtr child, IntPtr parent);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
  [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr h, int index, int value);
  [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr h, uint key, byte alpha, uint flags);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }

  const int GWL_STYLE = -16, GWL_EXSTYLE = -20;
  const int WS_CHILD = 0x40000000, WS_POPUP = unchecked((int)0x80000000), WS_VISIBLE = 0x10000000;
  const int WS_CLIPSIBLINGS = 0x04000000, WS_CLIPCHILDREN = 0x02000000, WS_EX_LAYERED = 0x80000;
  // A window's frame: its caption and the resize edge. Made a child of the desktop, Electron's frameless window kept its
  // resize edge, and that edge took its share of the display: some 10 pixels at 150%, the Windows wallpaper showing
  // through on the left and the right of every live wallpaper (2026-11-10, a 4K display at 150%).
  const int WS_FRAME = 0x00C00000 | 0x00040000 | 0x00080000 | 0x00020000 | 0x00010000; // caption, thick frame, menu, min, max
  const int WS_EX_EDGES = 0x1 | 0x100 | 0x200 | 0x20000; // dialog frame, window edge, client edge, static edge
  const uint SWP_NOACTIVATE = 0x10, SWP_SHOWWINDOW = 0x40, SWP_FRAMECHANGED = 0x20;

  public static string Place(IntPtr window, int left, int top, int width, int height) {
    SetProcessDpiAwarenessContext(new IntPtr(-4)); // pixels as they are
    IntPtr progman = FindWindow("Progman", null);
    if (progman == IntPtr.Zero) return "{\"ok\":false,\"error\":\"no desktop\"}";
    IntPtr ignored;
    SendMessageTimeout(progman, 0x052C, new IntPtr(0xD), new IntPtr(1), 0, 1000, out ignored);
    IntPtr icons = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
    IntPtr worker = FindWindowEx(progman, IntPtr.Zero, "WorkerW", null);
    string layout;
    IntPtr parent, after;
    if (icons != IntPtr.Zero && worker != IntPtr.Zero) {
      layout = "progman"; parent = progman; after = icons; // just beneath the icons
    } else {
      IntPtr found = IntPtr.Zero;
      EnumWindows((top_, l) => {
        if (FindWindowEx(top_, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero) found = FindWindowEx(IntPtr.Zero, top_, "WorkerW", null);
        return true;
      }, IntPtr.Zero);
      if (found == IntPtr.Zero) return "{\"ok\":false,\"error\":\"no wallpaper window\"}";
      layout = "workerw"; parent = found; after = IntPtr.Zero;
    }
    int style = GetWindowLong(window, GWL_STYLE);
    SetWindowLong(window, GWL_STYLE, (style & ~(WS_POPUP | WS_FRAME)) | WS_CHILD | WS_CLIPSIBLINGS | WS_CLIPCHILDREN);
    int exStyle = GetWindowLong(window, GWL_EXSTYLE) & ~WS_EX_EDGES;
    SetWindowLong(window, GWL_EXSTYLE, layout == "progman" ? exStyle | WS_EX_LAYERED : exStyle);
    if (layout == "progman") SetLayeredWindowAttributes(window, 0, 255, 2);
    SetParent(window, parent);
    RECT p;
    GetWindowRect(parent, out p);
    uint flags = SWP_NOACTIVATE | SWP_FRAMECHANGED | (after == IntPtr.Zero ? 0x4u : 0u);
    SetWindowPos(window, after, left - p.Left, top - p.Top, width, height, flags);
    // Whatever frame is left, the window is made that much larger, so its picture, not its edge, meets the display's.
    RECT w, c;
    GetWindowRect(window, out w);
    GetClientRect(window, out c);
    POINT o = new POINT();
    ClientToScreen(window, ref o);
    int edgeL = Math.Max(0, o.X - w.Left), edgeT = Math.Max(0, o.Y - w.Top);
    int edgeR = Math.Max(0, w.Right - (o.X + c.Right)), edgeB = Math.Max(0, w.Bottom - (o.Y + c.Bottom));
    if (edgeL + edgeT + edgeR + edgeB > 0)
      SetWindowPos(window, after, left - p.Left - edgeL, top - p.Top - edgeT, width + edgeL + edgeR, height + edgeT + edgeB, flags);
    return "{\"ok\":true,\"layout\":\"" + layout + "\",\"edge\":[" + edgeL + "," + edgeT + "," + edgeR + "," + edgeB + "]}";
  }
}
'@
try { [Console]::Out.WriteLine([IBailaDesk]::Place([IntPtr]$Handle, $Left, $Top, $Width, $Height)) }
catch { [Console]::Out.WriteLine((@{ ok = $false; error = "$_" } | ConvertTo-Json -Compress)) }
