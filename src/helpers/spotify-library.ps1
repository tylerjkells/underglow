# Underglow's own: the user's playlists, read from Spotify's own window, and one of them played. Loaded by
# spotify-agent.ps1, whose helpers for Spotify's window (SpotifyWindow, SeeThrough, GiveBack) it uses.
#   {"seq":1,"do":"library","open":true}                      the rows of "Your Library": { ok, lists: [{ name, kind, by, pinned }] }
#   {"seq":2,"do":"playlist","name":"Gym Mix","by":"me"}      its row pressed, then its page's Play: { ok, already? }
#                                                             ("dry":true stops short of the Play button, for testing)
#   {"seq":3,"do":"queue","asked":true,"open":true}                     the songs next up: { ok, songs: [{ title, artist, album, link, added }] }
#                                                             (not asked for by the user: left for later while they use Spotify)
#   {"seq":4,"do":"play-queue","title":"..","artist":"..","nth":0}   that song's Play button on the queue's page pressed
# Spotify's page shows itself only to the older way in (MSAA): UI Automation finds an empty window in some versions.
Add-Type -ReferencedAssemblies Accessibility -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text; using Accessibility;
public class UnderglowRow { public string Name = ""; public string Rest = ""; }
public class UnderglowSong { public string Title = "", Artist = "", Album = "", Link = "", Part = ""; }
public static class UnderglowSpotify {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr w, EnumProc p, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);
  [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr h, uint id, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IAccessible o);
  [DllImport("oleacc.dll")] static extern int AccessibleChildren(IAccessible a, int start, int n, [Out, MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 2)] object[] v, out int got);
  const int Table = 24, Group = 20, Button = 43, Text = 41, Link = 30;

  static IAccessible Root(IntPtr top) {
    IntPtr page = IntPtr.Zero;
    EnumChildWindows(top, (h, l) => { var s = new StringBuilder(99); GetClassName(h, s, 99); if (s.ToString() == "Chrome_RenderWidgetHostHWND") page = h; return true; }, IntPtr.Zero);
    if (page == IntPtr.Zero) return null;
    IntPtr r; SendMessageTimeout(page, 0x3D, IntPtr.Zero, (IntPtr)1, 2, 1000, out r);   // asked for its contents, the page starts keeping them
    var iid = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71"); IAccessible a;
    return AccessibleObjectFromWindow(page, 0xFFFFFFFC, ref iid, out a) == 0 ? a : null;
  }
  static string NameOf(IAccessible a) { try { return a.get_accName(0) ?? ""; } catch { return ""; } }
  static int RoleOf(IAccessible a) { try { return Convert.ToInt32(a.get_accRole(0)); } catch { return 0; } }
  static List<IAccessible> Kids(IAccessible a) {
    var list = new List<IAccessible>(); int n = 0; try { n = a.accChildCount; } catch { }
    if (n <= 0) return list;
    var v = new object[n]; int got; AccessibleChildren(a, 0, n, v, out got);
    for (int i = 0; i < got; i++) { var k = v[i] as IAccessible; if (k != null) list.Add(k); }
    return list;
  }
  // Every element but a list of songs' own (the slow part, and never looked for); `see` answers true to stop.
  static bool Walk(IAccessible a, string above, int depth, Func<IAccessible, int, string, string, bool> see) {
    if (depth > 60) return false;
    foreach (var k in Kids(a)) {
      int role = RoleOf(k); string name = NameOf(k);
      if (see(k, role, name, above)) return true;
      if (role != Table && role != Button && Walk(k, role == Group ? name : above, depth + 1, see)) return true;
    }
    return false;
  }
  // The library's rows drawn now: each a button inside a group of the list's name, its own name going on with what it is.
  static IAccessible lastRow, firstRow;
  public static List<UnderglowRow> Rows(IntPtr top) {
    var rows = new List<UnderglowRow>(); lastRow = null; firstRow = null;
    var root = Root(top); if (root == null) return rows;
    Walk(root, "", 0, (k, role, name, above) => {
      if (role == Button && above.Length > 0 && name.Length > above.Length + 1 && name.StartsWith(above + " ", StringComparison.Ordinal)) {
        rows.Add(new UnderglowRow { Name = above, Rest = name.Substring(above.Length).Trim() });
        lastRow = k; if (firstRow == null) firstRow = k;
      }
      return false;
    });
    return rows;
  }
  // Only the rows near the ones in sight are drawn: the last one (or the first) brought into sight draws more.
  public static void Further() { try { if (lastRow != null) lastRow.accSelect(1, 0); } catch { } }
  public static void Back() { try { if (firstRow != null) firstRow.accSelect(1, 0); } catch { } }
  public static bool PressRow(IntPtr top, string wanted, string rest) {
    var root = Root(top); if (root == null) return false;
    return Walk(root, "", 0, (k, role, name, above) => {
      if (role != Button || above != wanted || !name.StartsWith(above + " ", StringComparison.Ordinal)) return false;
      if (rest.Length > 0 && !name.EndsWith(rest, StringComparison.Ordinal)) return false;
      try { k.accDoDefaultAction(0); return true; } catch { return false; }
    });
  }
  // The open page's big round button for `wanted`: "play" pressed (or only found, `dry`), "pause" when it plays already.
  public static string PressPlay(IntPtr top, string wanted, bool dry) {
    var root = Root(top); if (root == null) return "";
    string answer = "";
    Walk(root, "", 0, (k, role, name, above) => {
      if (role != Button || !name.EndsWith(" " + wanted, StringComparison.Ordinal)) return false;
      int x, y, w, h; try { k.accLocation(out x, out y, out w, out h, 0); } catch { return false; }
      if (w < 44 || h < 44 || Math.Abs(w - h) > 4) return false;
      if (name == "Pause " + wanted) { answer = "pause"; return true; }
      if (dry) { answer = "play"; return true; }
      try { k.accDoDefaultAction(0); answer = "play"; return true; } catch { return false; }
    });
    return answer;
  }

  // ---- the queue's page: a table of the song playing, then one of the songs added to the queue, one of those after ----
  static string ValueOf(IAccessible a) { try { return a.get_accValue(0) ?? ""; } catch { return ""; } }
  public static bool PressQueue(IntPtr top) {
    var root = Root(top); if (root == null) return false;
    return Walk(root, "", 0, (k, role, name, above) => {
      if (role != Button || name != "Queue") return false;
      try { k.accDoDefaultAction(0); return true; } catch { return false; }
    });
  }
  // The songs of its tables, in order; null when the page isn't the queue's. `press`: the Play button of the song of that
  // name (the `nth` of them) pressed on the way.
  static bool pressed;
  public static List<UnderglowSong> Queue(IntPtr top, int most, string press, int nth, bool dry) {
    var root = Root(top); if (root == null) return null;
    bool isQueue = false; var songs = new List<UnderglowSong>(); pressed = false; int seen = 0;
    Walk(root, "", 0, (k, role, name, above) => {
      if (role != Table) return false;
      if (name == "Now playing") { isQueue = true; return false; }
      if (!isQueue) return false;
      Songs(k, name, songs, most, 0, (button, label) => {
        if (press.Length == 0 || label != press || seen++ != nth) return;
        if (dry) { pressed = true; return; }
        try { button.accDoDefaultAction(0); pressed = true; } catch { }
      });
      return pressed || songs.Count >= most;
    });
    return isQueue ? songs : null;
  }
  public static bool Pressed { get { return pressed; } }
  static void Songs(IAccessible a, string part, List<UnderglowSong> songs, int most, int depth, Action<IAccessible, string> see) {
    foreach (var k in Kids(a)) {
      if (pressed || depth > 12) return;
      int role = RoleOf(k); string name = NameOf(k);
      if (role == Button && name.StartsWith("Play ", StringComparison.Ordinal)) {
        if (songs.Count >= most) return;
        songs.Add(new UnderglowSong { Artist = name.Substring(5), Part = part }); see(k, name); continue;
      }
      var song = songs.Count > 0 ? songs[songs.Count - 1] : null;
      // The button says "Play <title> by <artists>"; the title alone comes right after, and tells where it ends.
      if (role == Text && song != null && song.Title.Length == 0 && song.Artist.StartsWith(name + " by ", StringComparison.Ordinal)) {
        song.Title = name; song.Artist = song.Artist.Substring(name.Length + 4);
      }
      if (role == Link && song != null && song.Link.Length == 0) {
        string to = ValueOf(k); if (to.Contains("/album/")) { song.Link = to; song.Album = name; }
      }
      Songs(k, part, songs, most, depth + 1, see);
    }
  }
}
'@

# `$work` given Spotify's window, open and readable; Spotify is put back as it was after: minimized, in the tray, or
# where it stood. Not running, or in the tray: opened out of sight if `$open`, else left alone ('closed').
function WithSpotify([bool]$open, [scriptblock]$work) {
  $foreground = [IBaila.Win]::GetForegroundWindow()
  $w = SpotifyWindow
  $state = if (-not $w) { 'hidden' } elseif ([IBaila.Win]::IsIconic($w.MainWindowHandle)) { 'minimized' } else { 'open' }
  if ($state -eq 'minimized' -and $foreground -eq $w.MainWindowHandle) { $foreground = [IBaila.Win]::GetShellWindow() }
  if ($state -eq 'hidden') {
    if (-not $open) { return @{ ok = $false; error = 'closed' } }
    try { Start-Process 'spotify:' -ErrorAction Stop } catch { return @{ ok = $false; error = 'not installed' } }
    $until = (Get-Date).AddSeconds(15)
    while (-not $w -and (Get-Date) -lt $until) { Start-Sleep -Milliseconds 100; $w = SpotifyWindow; if ($w) { SeeThrough $w.MainWindowHandle $true } }
    if (-not $w) { return @{ ok = $false; error = 'Spotify did not open' } }
  }
  $h = $w.MainWindowHandle
  try {
    if ($state -eq 'minimized') { SeeThrough $h $true; $null = [IBaila.Win]::ShowWindow($h, 4) }   # SW_SHOWNOACTIVATE
    if ($state -ne 'open' -and [IBaila.Win]::GetForegroundWindow() -eq $h) { GiveBack $foreground }
    return & $work $h
  } finally {
    if ($state -ne 'open') {
      $null = [IBaila.Win]::ShowWindow($h, $(if ($state -eq 'minimized') { 7 } else { 0 }))   # SW_SHOWMINNOACTIVE, SW_HIDE
      if ([IBaila.Win]::GetForegroundWindow() -eq $h) { GiveBack $foreground }
      Start-Sleep -Milliseconds 200
      SeeThrough $h $false
    }
  }
}

# The rows once there are any: a window just shown takes a moment to draw.
function RowsWhenDrawn($h) {
  $until = (Get-Date).AddSeconds(10)
  do { $rows = [UnderglowSpotify]::Rows($h); if ($rows.Count) { return , $rows }; Start-Sleep -Milliseconds 300 } while ((Get-Date) -lt $until)
  return , $rows
}

function Library($c) {
  return WithSpotify ([bool]$c.open) {
    param($h)
    $found = [ordered]@{}
    $rows = RowsWhenDrawn $h
    if (-not $rows.Count) { return @{ ok = $false; error = 'library not shown' } }
    for ($i = 0; $i -lt 25; $i++) {
      # Something picked to play meanwhile goes first: the lists are read another time.
      Arrived
      if (@($script:waiting | Where-Object { $_ -match '"do"\s*:\s*"play' }).Count) { return @{ ok = $false; error = 'gave way' } }
      $before = $found.Count
      foreach ($r in $rows) { $found["$($r.Name)|$($r.Rest)"] = $r }
      if ($i -and $found.Count -eq $before) { break }
      [UnderglowSpotify]::Further()
      Start-Sleep -Milliseconds 350
      $rows = [UnderglowSpotify]::Rows($h)
    }
    for ($i = 0; $i -lt 25; $i++) {
      [UnderglowSpotify]::Back(); Start-Sleep -Milliseconds 150
      $rows = [UnderglowSpotify]::Rows($h)
      if (-not $rows.Count -or "$($rows[0].Name)|$($rows[0].Rest)" -eq @($found.Keys)[0]) { break }
    }
    return @{ ok = $true; lists = @($found.Values | ForEach-Object { @{ name = $_.Name; rest = $_.Rest } }) }
  }
}

function PlayList($c) {
  $name = [string]$c.name; $rest = [string]$c.rest
  if (-not $name) { return @{ ok = $false; error = 'no name' } }
  return WithSpotify $true {
    param($h)
    $rows = RowsWhenDrawn $h
    if (-not $rows.Count) { return @{ ok = $false; error = 'library not shown' } }
    # The rows near the ones in sight first, then down the list to its end, then up to its start.
    $pressed = [UnderglowSpotify]::PressRow($h, $name, $rest)
    foreach ($way in 'down', 'up') {
      $edge = ''
      for ($i = 0; $i -lt 25 -and -not $pressed; $i++) {
        $rows = [UnderglowSpotify]::Rows($h)
        if (-not $rows.Count) { break }
        $row = if ($way -eq 'down') { $rows[$rows.Count - 1] } else { $rows[0] }
        if ("$($row.Name)|$($row.Rest)" -eq $edge) { break }
        $edge = "$($row.Name)|$($row.Rest)"
        if ($way -eq 'down') { [UnderglowSpotify]::Further() } else { [UnderglowSpotify]::Back() }
        Start-Sleep -Milliseconds 300
        $pressed = [UnderglowSpotify]::PressRow($h, $name, $rest)
      }
    }
    if (-not $pressed) { return @{ ok = $false; error = 'not in the library' } }
    $until = (Get-Date).AddSeconds(8)
    while ((Get-Date) -lt $until) {
      Start-Sleep -Milliseconds 300
      $did = [UnderglowSpotify]::PressPlay($h, $name, [bool]$c.dry)
      if ($did -eq 'pause') { return @{ ok = $true; already = $true } }
      if ($did) { return @{ ok = $true } }
    }
    return @{ ok = $false; error = 'its Play button was not shown' }
  }
}

# Spotify's window turned to its queue while `$work` runs, then back to the page it showed.
function OnQueuePage($h, [scriptblock]$work) {
  $turned = $false
  $until = (Get-Date).AddSeconds(12)
  while ($null -eq [UnderglowSpotify]::Queue($h, 1, '', 0, $true)) {
    if ((Get-Date) -gt $until) { return @{ ok = $false; error = 'queue not shown' } }
    if (-not $turned) { $turned = [UnderglowSpotify]::PressQueue($h) }
    Start-Sleep -Milliseconds 250
  }
  try { return & $work } finally {
    if ($turned) { $null = [UnderglowSpotify]::PressQueue($h); Start-Sleep -Milliseconds 300 }
  }
}

function Queue($c) {
  if (-not $c.asked) {
    # Not turned to another page under the user's hands.
    $w = SpotifyWindow
    if ($w -and -not [IBaila.Win]::IsIconic($w.MainWindowHandle) -and [IBaila.Win]::GetForegroundWindow() -eq $w.MainWindowHandle) { return @{ ok = $false; error = 'in use' } }
  }
  return WithSpotify ([bool]$c.open) {
    param($h)
    OnQueuePage $h {
      # The page's table comes a moment after the song playing: read until it stands still.
      $songs = @(); $count = -1
      for ($i = 0; $i -lt 8; $i++) {
        Arrived
        if (@($script:waiting | Where-Object { $_ -match '"do"\s*:\s*"play' }).Count) { return @{ ok = $false; error = 'gave way' } }
        Start-Sleep -Milliseconds 300
        $songs = @([UnderglowSpotify]::Queue($h, 30, '', 0, $true) | Where-Object { $_.Title })
        if ($songs.Count -eq $count -and ($count -gt 0 -or $i -gt 4)) { break }
        $count = $songs.Count
      }
      @{ ok = $true; songs = @($songs | ForEach-Object { @{ title = $_.Title; artist = $_.Artist; album = $_.Album; link = $_.Link; added = ($_.Part -eq 'Next in queue') } }) }
    }
  }
}

function PlayQueue($c) {
  $label = "Play $($c.title) by $($c.artist)"
  return WithSpotify $true {
    param($h)
    OnQueuePage $h {
      $until = (Get-Date).AddSeconds(5)
      while ((Get-Date) -lt $until) {
        $null = [UnderglowSpotify]::Queue($h, 60, $label, [int]$c.nth, [bool]$c.dry)
        if ([UnderglowSpotify]::Pressed) { return @{ ok = $true } }
        Start-Sleep -Milliseconds 300
      }
      @{ ok = $false; error = 'no longer in the queue' }
    }
  }
}
