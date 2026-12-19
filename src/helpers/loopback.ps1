# The PC's own sound heard straight from Windows: WASAPI loopback on the default output, the way Wallpaper Engine
# listens. For where Chromium's loopback won't start (2026-10-23, a Logitech G533: "Could not start audio source" on
# every song), and where it hears nothing while music plays: SteelSeries Sonar and its like send each app to a channel
# of its own, not to the default output (a customer's PC, 2026-11-12). Measures it exactly as light/meter-worklet.js
# does and says {"decibels":…,"punch":…} 60 times a second while on; "off" lets it go.
#   "on"          the default output, followed when it changes
#   "on <exe>"    that app alone, its whole process tree (Spotify, chrome…), through process loopback: heard whatever
#                 output it plays to. The default output meanwhile while the app isn't running, and for good where
#                 Windows can't hear an app alone (before Windows 10 2004).
#   "on #<pid>"   that process's tree (iBaila's own, for its own player)
# What Windows refuses is said once as {"error":"<step> 0x<HRESULT>"}; {"started":"<what>"} when it hears.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace IBailaSound {
    static class MMDevices {
        // By its CLSID, not a class of its own: the process has one enumerator, and another helper's class for it (effects.ps1)
        // would make a "new" here fail its cast.
        public static IMMDeviceEnumerator Make() {
            return (IMMDeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")));
        }
    }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator {
        [PreserveSig] int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice {
        [PreserveSig] int Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object made);
        [PreserveSig] int OpenPropertyStore(int access, out IntPtr store);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }

    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient {
        [PreserveSig] int Initialize(int shareMode, int streamFlags, long bufferDuration, long periodicity, IntPtr format, IntPtr session);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint padding);
        [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long usual, out long shortest);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr handle);
        [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }

    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient {
        [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong position, out ulong counter);
        [PreserveSig] int ReleaseBuffer(uint frames);
        [PreserveSig] int GetNextPacketSize(out uint frames);
    }

    // Hearing one app (process loopback): Windows makes the client when it is ready and says so here.
    [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IActivateAudioInterfaceCompletionHandler { void ActivateCompleted(IActivateAudioInterfaceAsyncOperation op); }
    [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IActivateAudioInterfaceAsyncOperation { void GetActivateResult(out int hr, [MarshalAs(UnmanagedType.IUnknown)] out object made); }
    [ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAgileObject { }

    public class Activated : IActivateAudioInterfaceCompletionHandler, IAgileObject {
        public readonly ManualResetEvent Finished = new ManualResetEvent(false);
        public object Made; public int Result;
        public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation op) {
            object made; int hr;
            op.GetActivateResult(out hr, out made);
            Result = hr; Made = made; Finished.Set();
        }
    }

    class Refused : Exception {
        public readonly string Step; public readonly int Code;
        public Refused(string step, int code) { Step = step; Code = code; }
    }

    /** The processes of an app, from Windows' list of them (as effects.ps1 finds them). */
    static class Processes {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct Entry {
            public uint Size, Usage, Pid; public IntPtr Heap; public uint Module, Threads, Parent; public int Priority; public uint Flags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Exe;
        }
        [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr snap, ref Entry e);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr snap, ref Entry e);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

        static List<Entry> All() {
            var all = new List<Entry>();
            IntPtr snap = CreateToolhelp32Snapshot(2, 0);
            if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return all;
            var e = new Entry(); e.Size = (uint)Marshal.SizeOf(typeof(Entry));
            if (Process32FirstW(snap, ref e)) do { all.Add(e); } while (Process32NextW(snap, ref e));
            CloseHandle(snap);
            return all;
        }

        /** Whom "<exe>" or "#<pid>" names: the topmost process of exe (Spotify.exe's main one, not its helpers), whose tree
         *  is all the app; or that pid, while it runs. 0 when none runs. */
        public static uint Root(string aim) {
            var all = All();
            if (aim.StartsWith("#")) {
                uint pid;
                if (!uint.TryParse(aim.Substring(1), out pid)) return 0;
                foreach (var e in all) if (e.Pid == pid) return pid;
                return 0;
            }
            string name = aim.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? aim : aim + ".exe";
            var byPid = new Dictionary<uint, Entry>();
            foreach (var e in all) byPid[e.Pid] = e;
            foreach (var e in all) {
                if (!string.Equals(e.Exe, name, StringComparison.OrdinalIgnoreCase)) continue;
                Entry parent;
                if (byPid.TryGetValue(e.Parent, out parent) && string.Equals(parent.Exe, name, StringComparison.OrdinalIgnoreCase)) continue;
                return e.Pid;
            }
            return 0;
        }
    }

    public class Loopback {
        const int Render = 0, Everyday = 0, Loop = 0x00020000, Silent = 2;   // eRender, eConsole, the loopback flag, a silent packet
        const double PostsPerSecond = 60;
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWaitableTimerExW(IntPtr attributes, string name, uint flags, uint access);
        [DllImport("kernel32.dll")] static extern bool SetWaitableTimer(IntPtr timer, ref long due, int period, IntPtr routine, IntPtr argument, bool resume);
        [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
        [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
        const int Gone = unchecked((int)0x88890004);   // AUDCLNT_E_DEVICE_INVALIDATED: the output went away
        readonly TextWriter say;
        volatile bool wanted;
        volatile string target = "";   // "" the default output; "<exe>" or "#<pid>" one app alone
        int appFailures;               // Windows refused to hear an app alone this many times in a row: three, and never again
        Thread thread;
        string lastError;
        // The format Windows mixes in, and what meter-worklet.js keeps between blocks.
        int rate = 48000, channels = 2, bits = 32;
        bool isFloat = true;
        float[] samples = new float[0];
        byte[] raw = new byte[0];
        double lp1, lp2, envelope, bassNow, bassUsual, decibels = -120, punch;

        public Loopback(TextWriter say) { this.say = say; }

        /** Listens to `aim` ("" the default output, "<exe>" or "#<pid>" one app); told another while it listens, it moves to it. */
        public void Start(string aim) {
            lock (this) {
                target = aim ?? "";
                wanted = true;
                if (thread != null && thread.IsAlive) return;
                thread = new Thread(Run);
                thread.IsBackground = true;
                thread.SetApartmentState(ApartmentState.MTA);
                thread.Start();
            }
        }

        public void Stop() { wanted = false; }

        void Say(string line) { try { say.WriteLine(line); } catch (Exception) { } }

        static void Check(int hr, string step) { if (hr < 0) throw new Refused(step, hr); }

        void Run() {
            while (wanted) {
                string aim = target;
                string step = "output";
                try {
                    // The app alone; while it isn't running, or where Windows can't hear one app, the default output.
                    if (aim.Length == 0 || appFailures >= 3 || !ListenApp(aim, ref step)) Listen(aim, ref step);
                }
                catch (Refused e) {
                    if (e.Step.StartsWith("app")) appFailures++;
                    if (e.Code != Gone) Report(e.Step, e.Code);
                }
                catch (Exception e) {
                    if (step.StartsWith("app")) appFailures++;
                    Report(step, Marshal.GetHRForException(e));
                }
                if (wanted) Thread.Sleep(lastError == null ? 300 : 3000);
            }
            // Let go: the light comes to rest.
            decibels = -120; punch = 0; Post();
        }

        void Report(string step, int code) {
            string text = step + " 0x" + code.ToString("X8");
            if (text == lastError) return;
            lastError = text;
            Say("{\"error\":\"" + text + "\"}");
        }

        [DllImport("Mmdevapi.dll", ExactSpelling = true)]
        static extern int ActivateAudioInterfaceAsync([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid iid, IntPtr parameters,
            IActivateAudioInterfaceCompletionHandler handler, out IActivateAudioInterfaceAsyncOperation op);

        /** One app alone, its whole process tree, through process loopback: Windows hands over what the app plays, on
         *  whatever output it plays it (a channel of SteelSeries Sonar's, say), before the output's own volume. False when
         *  the app isn't running. */
        bool ListenApp(string aim, ref string step) {
            step = "app find";
            uint root = Processes.Root(aim);
            if (root == 0) return false;
            IntPtr parameters = Marshal.AllocHGlobal(12), variant = Marshal.AllocHGlobal(24), format = Marshal.AllocHGlobal(18);
            IAudioClient client = null; IAudioCaptureClient capture = null;
            var ready = new AutoResetEvent(false);
            try {
                step = "app activate";
                // AUDIOCLIENT_ACTIVATION_PARAMS: process loopback, this tree, its whole tree included; in a PROPVARIANT blob.
                Marshal.WriteInt32(parameters, 0, 1); Marshal.WriteInt32(parameters, 4, (int)root); Marshal.WriteInt32(parameters, 8, 0);
                for (int i = 0; i < 24; i++) Marshal.WriteByte(variant, i, 0);
                Marshal.WriteInt16(variant, 0, 65); Marshal.WriteInt32(variant, 8, 12); Marshal.WriteIntPtr(variant, 16, parameters);
                Guid clientId = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
                var done = new Activated();
                IActivateAudioInterfaceAsyncOperation op;
                Check(ActivateAudioInterfaceAsync("VAD\\Process_Loopback", ref clientId, variant, done, out op), step);
                if (!done.Finished.WaitOne(5000)) throw new Refused(step, -1);
                Check(done.Result, step);
                client = (IAudioClient)done.Made;
                // Float, 48 kHz, stereo: the app's own sound has no format of its own here, Windows converts to this one.
                Marshal.WriteInt16(format, 0, 3); Marshal.WriteInt16(format, 2, 2); Marshal.WriteInt32(format, 4, 48000);
                Marshal.WriteInt32(format, 8, 48000 * 8); Marshal.WriteInt16(format, 12, 8); Marshal.WriteInt16(format, 14, 32); Marshal.WriteInt16(format, 16, 0);
                rate = 48000; channels = 2; bits = 32; isFloat = true;
                step = "app initialize";
                // Loopback, event-driven (as Windows wants it here: the event is only set, the measure still keeps its own time),
                // converted to the format above; 200 ms kept.
                Check(client.Initialize(0, Loop | 0x00040000 | unchecked((int)0x80000000), 2000000, 0, format, IntPtr.Zero), step);
                Check(client.SetEventHandle(ready.SafeWaitHandle.DangerousGetHandle()), step);
                step = "app capture";
                Guid captureId = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
                object service; Check(client.GetService(ref captureId, out service), step);
                capture = (IAudioCaptureClient)service;
                step = "app start";
                Check(client.Start(), step);
                lastError = null;
                appFailures = 0;
                Say("{\"started\":\"" + aim + " (" + root + ") alone, 48000 Hz, 2 ch, float\"}");
                step = "read";
                double looked = 0;
                // Another app wanted, or this one gone (the browser closed and opened again): heard afresh.
                Hear(capture, now => {
                    if (target != aim) return true;
                    if (now - looked < 2) return false;
                    looked = now;
                    return Processes.Root(aim) != root;
                });
            } finally {
                if (client != null) { try { client.Stop(); } catch (Exception) { } }
                foreach (object held in new object[] { capture, client })
                    if (held != null) { try { Marshal.ReleaseComObject(held); } catch (Exception) { } }
                Marshal.FreeHGlobal(parameters); Marshal.FreeHGlobal(variant); Marshal.FreeHGlobal(format);
                ready.Dispose();
            }
            return true;
        }

        /** The default output. With `aim` an app's that wasn't running, the app is looked for every few seconds meanwhile. */
        void Listen(string aim, ref string step) {
            IMMDeviceEnumerator devices = null; IMMDevice device = null; IAudioClient client = null; IAudioCaptureClient capture = null;
            try {
                step = "output";
                devices = MMDevices.Make();
                Check(devices.GetDefaultAudioEndpoint(Render, Everyday, out device), step);
                string id; Check(device.GetId(out id), step);
                step = "activate";
                Guid clientId = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
                object made; Check(device.Activate(ref clientId, 23, IntPtr.Zero, out made), step);
                client = (IAudioClient)made;
                step = "format";
                IntPtr format; Check(client.GetMixFormat(out format), step);
                try {
                    ReadFormat(format);
                    step = "initialize";
                    Check(client.Initialize(0, Loop, 10000000, 0, format, IntPtr.Zero), step);
                } finally { Marshal.FreeCoTaskMem(format); }
                step = "capture";
                Guid captureId = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
                object service; Check(client.GetService(ref captureId, out service), step);
                capture = (IAudioCaptureClient)service;
                step = "start";
                Check(client.Start(), step);
                lastError = null;
                Say("{\"started\":\"" + rate + " Hz, " + channels + " ch, " + (isFloat ? "float" : bits + "-bit") + "\"}");
                step = "read";
                double looked = 0, sought = 0;
                IMMDeviceEnumerator outputs = devices;
                Hear(capture, now => {
                    if (target != aim) return true;
                    // The app wanted alone has started: heard alone.
                    if (aim.Length > 0 && appFailures < 3 && now - sought >= 3) { sought = now; if (Processes.Root(aim) != 0) return true; }
                    if (now - looked < 1) return false;
                    looked = now;
                    // The default output changed (headphones plugged in): listen to the new one.
                    IMMDevice current;
                    if (outputs.GetDefaultAudioEndpoint(Render, Everyday, out current) < 0) return false;
                    string currentId; current.GetId(out currentId);
                    Marshal.ReleaseComObject(current);
                    return currentId != id;
                });
            } finally {
                if (client != null) { try { client.Stop(); } catch (Exception) { } }
                foreach (object held in new object[] { capture, client, device, devices })
                    if (held != null) { try { Marshal.ReleaseComObject(held); } catch (Exception) { } }
            }
        }

        void ReadFormat(IntPtr format) {
            int tag = (ushort)Marshal.ReadInt16(format, 0);
            channels = Math.Max(1, (int)(ushort)Marshal.ReadInt16(format, 2));
            rate = Math.Max(8000, Marshal.ReadInt32(format, 4));
            bits = (ushort)Marshal.ReadInt16(format, 14);
            isFloat = tag == 3;
            if (tag == 0xFFFE) {
                byte[] sub = new byte[16];
                Marshal.Copy(new IntPtr(format.ToInt64() + 24), sub, 0, 16);
                isFloat = new Guid(sub) == new Guid("00000003-0000-0010-8000-00aa00389b71");
            }
        }

        /** Every packet Windows has, measured; when nothing plays Windows sends nothing, so the quiet is measured too. The
         *  packets are taken as each measure is due, all that came since, rather than looked for every few milliseconds:
         *  the device keeps a second of them. A timer of its own keeps that to the 60th of a second wherever Windows' own
         *  clock ticks only every 15.6 ms, as it does for a process that hasn't asked for finer (Windows 10 2004 and
         *  later); without one, a plain sleep, as before. */
        void Hear(IAudioCaptureClient capture, Func<double, bool> moved) {
            Stopwatch clock = Stopwatch.StartNew();
            double heardUntil = 0, posted = 0;
            IntPtr timer = IntPtr.Zero;
            try { timer = CreateWaitableTimerExW(IntPtr.Zero, null, 2, 0x1F0003); } catch (Exception) { }   // CREATE_WAITABLE_TIMER_HIGH_RESOLUTION
            try {
                while (wanted) {
                    double wait = posted + 1 / PostsPerSecond - clock.Elapsed.TotalSeconds;
                    if (wait > 0) {
                        long due = -(long)(wait * 10000000);   // relative, in 100 ns
                        if (timer != IntPtr.Zero && SetWaitableTimer(timer, ref due, 0, IntPtr.Zero, IntPtr.Zero, false)) WaitForSingleObject(timer, 1000);
                        else Thread.Sleep(Math.Max(1, (int)Math.Ceiling(wait * 1000)));
                    }
                    uint packet; Check(capture.GetNextPacketSize(out packet), "read");
                    bool heard = false;
                    while (packet != 0) {
                        IntPtr data; uint frames, flags; ulong position, counter;
                        Check(capture.GetBuffer(out data, out frames, out flags, out position, out counter), "read");
                        Measure(data, (int)frames, (flags & Silent) != 0);
                        Check(capture.ReleaseBuffer(frames), "read");
                        Check(capture.GetNextPacketSize(out packet), "read");
                        heard = true;
                    }
                    double now = clock.Elapsed.TotalSeconds;
                    if (heard) heardUntil = now;
                    else if (now - heardUntil > 0.03) { Quiet((int)((now - heardUntil) * rate)); heardUntil = now; }
                    if (now - posted >= 1 / PostsPerSecond - 0.0005) { posted = now; Post(); }
                    // What is listened to has moved (another output, another app): heard afresh.
                    if (moved(now)) return;
                }
            } finally { if (timer != IntPtr.Zero) CloseHandle(timer); }
        }

        void Post() {
            Say(string.Format(CultureInfo.InvariantCulture, "{{\"decibels\":{0:0.##},\"punch\":{1:0.####}}}", decibels, punch));
        }

        void Measure(IntPtr data, int frames, bool silent) {
            int count = frames * channels;
            if (samples.Length < count) samples = new float[count];
            if (silent) Array.Clear(samples, 0, count);
            else if (isFloat && bits == 32) Marshal.Copy(data, samples, 0, count);
            else {
                int size = bits / 8;
                if (raw.Length < count * size) raw = new byte[count * size];
                Marshal.Copy(data, raw, 0, count * size);
                for (int i = 0; i < count; i++) {
                    int at = i * size;
                    if (size == 2) samples[i] = BitConverter.ToInt16(raw, at) / 32768f;
                    else if (size == 3) samples[i] = ((raw[at] << 8) | (raw[at + 1] << 16) | (raw[at + 2] << 24)) / 2147483648f;
                    else if (size == 4) samples[i] = BitConverter.ToInt32(raw, at) / 2147483648f;
                    else samples[i] = 0;
                }
            }
            for (int start = 0; start < frames; start += 128) Block(start, Math.Min(128, frames - start), false);
        }

        void Quiet(int frames) {
            for (int start = 0; start < frames; start += 128) Block(0, Math.Min(128, frames - start), true);
        }

        /** One block, as meter-worklet.js measures a 128-frame block: loudness, and the bass under 150 Hz against its own usual. */
        void Block(int start, int frames, bool quiet) {
            double c = 1 - Math.Exp(-2 * Math.PI * 150 / rate);
            double squares = 0, bassSquares = 0;
            for (int i = 0; i < frames; i++) {
                double mono = 0;
                if (!quiet) {
                    int at = (start + i) * channels;
                    for (int ch = 0; ch < channels; ch++) { double v = samples[at + ch]; squares += v * v; mono += v; }
                    mono /= channels;
                }
                lp1 += c * (mono - lp1);
                lp2 += c * (lp1 - lp2);
                bassSquares += lp2 * lp2;
            }
            double rms = Math.Sqrt(squares / (frames * channels));
            double bass = Math.Sqrt(bassSquares / frames);
            double seconds = (double)frames / rate;
            envelope += (rms - envelope) * (rms > envelope ? Step(seconds, 0.005) : Step(seconds, 0.05));
            bassNow += (bass - bassNow) * (bass > bassNow ? Step(seconds, 0.004) : Step(seconds, 0.06));
            bassUsual += (bass - bassUsual) * Step(seconds, 1.2);
            decibels = Math.Max(20 * Math.Log10(Math.Max(envelope, 1e-6)), -120);
            punch = bassUsual > 0.0005 ? bassNow / bassUsual : 0;
        }

        static double Step(double seconds, double t) { return 1 - Math.Exp(-seconds / t); }
    }
}
'@
$sound = New-Object IBailaSound.Loopback($IBailaOut)
while ($null -ne ($line = $IBailaIn.ReadLine())) {
    if ($line -eq 'on') { $sound.Start('') } elseif ($line.StartsWith('on ')) { $sound.Start($line.Substring(3).Trim()) } elseif ($line -eq 'off') { $sound.Stop() }
}
# iBaila let it go.
$sound.Stop()
