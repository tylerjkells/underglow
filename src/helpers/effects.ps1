# The sound effects on Windows (SoundEffects.swift on the Mac; his ask, 2026-10-23). The music app's own sound — its whole
# process tree, Spotify's or a browser's — is heard through process loopback; the app itself is turned down to -80 dB in
# the Volume Mixer meanwhile (measured in the VM, run 444-445: a session muted outright is heard muted too, but one
# turned down is heard turned down, float-exact, so the sound is brought back up by the same factor). The sound then goes
# through the effects — pitch (WSOLA + resampling), a 10-band equalizer and shelves, echo, a room (Freeverb), 8D and wide
# stereo, a limiter — and out of the default output. Turned off, or iBaila gone, the app is turned back up.
#   "on <exe>|<settings>"  hear <exe>'s tree with these settings     "set <settings>"  new settings
#   "off"                  let go, the app turned back up             "restore"         sessions left down by a crash, back up
#                                                                                       (now, and the app's when it next opens)
# Settings: "nightcore=1;slowed=0;eightD=0;bassBoost=0;nextRoom=0;echo=0;wide=0;reverb=0;room=hall;reverbAmount=0.4;
# pitch=0;equalizer=0;gains=0,0,0,0,0,0,0,0,0,0". Says {"started":"…"} or {"error":"<step> 0x<HRESULT>"}.
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace IBailaFx {
    [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IActivateAudioInterfaceCompletionHandler { void ActivateCompleted(IActivateAudioInterfaceAsyncOperation op); }
    [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IActivateAudioInterfaceAsyncOperation { void GetActivateResult(out int hr, [MarshalAs(UnmanagedType.IUnknown)] out object made); }
    [ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAgileObject { }

    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient {
        [PreserveSig] int Initialize(int shareMode, int flags, long buffer, long period, IntPtr format, IntPtr session);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint padding);
        [PreserveSig] int IsFormatSupported(int shareMode, IntPtr format, out IntPtr closest);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long a, out long b);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr handle);
        [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }
    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient {
        [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong pos, out ulong qpc);
        [PreserveSig] int ReleaseBuffer(uint frames);
        [PreserveSig] int GetNextPacketSize(out uint frames);
    }
    [ComImport, Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioRenderClient {
        [PreserveSig] int GetBuffer(uint frames, out IntPtr data);
        [PreserveSig] int ReleaseBuffer(uint frames, int flags);
    }
    static class MMDevices {
        // Made by its CLSID, never as a class of its own: Windows hands one enumerator to the whole process, and its first
        // wrapper's class sticks to it, so a "new" of another helper's class for it (loopback.ps1, in the same PowerShell)
        // fails its cast.
        public static IMMDeviceEnumerator Make() {
            return (IMMDeviceEnumerator)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")));
        }
    }
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator {
        [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
    }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice {
        [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object made);
        [PreserveSig] int OpenPropertyStore(int access, out IntPtr store);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    }
    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2 {
        [PreserveSig] int GetAudioSessionControl(IntPtr guid, int flags, out IntPtr control);
        [PreserveSig] int GetSimpleAudioVolume(IntPtr guid, int flags, out IntPtr volume);
        [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
    }
    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator {
        [PreserveSig] int GetCount(out int count);
        [PreserveSig] int GetSession(int index, [MarshalAs(UnmanagedType.IUnknown)] out object session);
    }
    [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2 {
        [PreserveSig] int GetState(out int state);
        [PreserveSig] int GetDisplayName(out IntPtr name);
        [PreserveSig] int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr ctx);
        [PreserveSig] int GetIconPath(out IntPtr path);
        [PreserveSig] int SetIconPath(IntPtr path, IntPtr ctx);
        [PreserveSig] int GetGroupingParam(out Guid g);
        [PreserveSig] int SetGroupingParam(ref Guid g, IntPtr ctx);
        [PreserveSig] int RegisterAudioSessionNotification(IntPtr n);
        [PreserveSig] int UnregisterAudioSessionNotification(IntPtr n);
        [PreserveSig] int GetSessionIdentifier(out IntPtr id);
        [PreserveSig] int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetProcessId(out uint pid);
    }
    [ComImport, Guid("1C158861-B533-4B30-B1CF-E853E51C59B8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IChannelAudioVolume {
        [PreserveSig] int GetChannelCount(out uint count);
        [PreserveSig] int SetChannelVolume(uint index, float level, IntPtr ctx);
        [PreserveSig] int GetChannelVolume(uint index, out float level);
    }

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

    // ---- what the effects are set to ----

    public class Settings {
        public bool Nightcore, Slowed, EightD, BassBoost, NextRoom, Echo, Wide, Reverb, Equalizer;
        public string Room = "hall";
        public double ReverbAmount = 0.4, Pitch;
        public double[] Gains = new double[10];

        public static Settings Parse(string text) {
            var s = new Settings();
            foreach (var part in (text ?? "").Split(';')) {
                int eq = part.IndexOf('=');
                if (eq < 1) continue;
                string key = part.Substring(0, eq).Trim(), value = part.Substring(eq + 1).Trim();
                bool on = value == "1" || value == "true";
                double number; double.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out number);
                switch (key) {
                    case "nightcore": s.Nightcore = on; break;
                    case "slowed": s.Slowed = on; break;
                    case "eightD": s.EightD = on; break;
                    case "bassBoost": s.BassBoost = on; break;
                    case "nextRoom": s.NextRoom = on; break;
                    case "echo": s.Echo = on; break;
                    case "wide": s.Wide = on; break;
                    case "reverb": s.Reverb = on; break;
                    case "equalizer": s.Equalizer = on; break;
                    case "room": s.Room = value; break;
                    case "reverbAmount": s.ReverbAmount = number; break;
                    case "pitch": s.Pitch = number; break;
                    case "gains":
                        var g = value.Split(',');
                        for (int i = 0; i < 10 && i < g.Length; i++) {
                            double v; double.TryParse(g[i], NumberStyles.Float, CultureInfo.InvariantCulture, out v); s.Gains[i] = v;
                        }
                        break;
                }
            }
            return s;
        }
    }

    // ---- the effects themselves ----

    /** One RBJ biquad, the same on both channels. */
    class Biquad {
        double b0 = 1, b1, b2, a1, a2, l1, l2, r1, r2;
        public bool Active;
        public void Peaking(double fs, double f, double q, double gain) {
            Active = Math.Abs(gain) > 0.01; if (!Active) return;
            double A = Math.Pow(10, gain / 40), w = 2 * Math.PI * f / fs, alpha = Math.Sin(w) / (2 * q), c = Math.Cos(w);
            Set(1 + alpha * A, -2 * c, 1 - alpha * A, 1 + alpha / A, -2 * c, 1 - alpha / A);
        }
        public void LowShelf(double fs, double f, double gain) {
            Active = Math.Abs(gain) > 0.01; if (!Active) return;
            double A = Math.Pow(10, gain / 40), w = 2 * Math.PI * f / fs, c = Math.Cos(w), alpha = Math.Sin(w) / 2 * Math.Sqrt(2), k = 2 * Math.Sqrt(A) * alpha;
            Set(A * ((A + 1) - (A - 1) * c + k), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - k),
                (A + 1) + (A - 1) * c + k, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - k);
        }
        public void HighShelf(double fs, double f, double gain) {
            Active = Math.Abs(gain) > 0.01; if (!Active) return;
            double A = Math.Pow(10, gain / 40), w = 2 * Math.PI * f / fs, c = Math.Cos(w), alpha = Math.Sin(w) / 2 * Math.Sqrt(2), k = 2 * Math.Sqrt(A) * alpha;
            Set(A * ((A + 1) + (A - 1) * c + k), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - k),
                (A + 1) - (A - 1) * c + k, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - k);
        }
        public void LowPass(double fs, double f, bool on) {
            Active = on; if (!on) return;
            double w = 2 * Math.PI * f / fs, c = Math.Cos(w), alpha = Math.Sin(w) / (2 * 0.707);
            Set((1 - c) / 2, 1 - c, (1 - c) / 2, 1 + alpha, -2 * c, 1 - alpha);
        }
        void Set(double nb0, double nb1, double nb2, double na0, double na1, double na2) {
            b0 = nb0 / na0; b1 = nb1 / na0; b2 = nb2 / na0; a1 = na1 / na0; a2 = na2 / na0;
        }
        public void Run(float[] l, float[] r, int n) {
            if (!Active) return;
            for (int i = 0; i < n; i++) {
                double x = l[i], y = b0 * x + l1; l1 = b1 * x - a1 * y + l2; l2 = b2 * x - a2 * y; l[i] = (float)y;
                x = r[i]; y = b0 * x + r1; r1 = b1 * x - a1 * y + r2; r2 = b2 * x - a2 * y; r[i] = (float)y;
            }
        }
    }

    /** Freeverb: eight combs and four all-passes a channel, the right a little apart from the left. */
    class Room {
        class Comb {
            float[] buf; int at; float store;
            public Comb(int size) { buf = new float[size]; }
            public float Run(float x, float feedback, float damp) {
                float y = buf[at];
                store = y * (1 - damp) + store * damp;
                buf[at] = x + store * feedback;
                if (++at >= buf.Length) at = 0;
                return y;
            }
        }
        class Pass {
            float[] buf; int at;
            public Pass(int size) { buf = new float[size]; }
            public float Run(float x) {
                float b = buf[at], y = -x + b;
                buf[at] = x + b * 0.5f;
                if (++at >= buf.Length) at = 0;
                return y;
            }
        }
        readonly Comb[] combsL, combsR; readonly Pass[] passesL, passesR;
        public float Feedback = 0.84f, Damp = 0.2f;
        public Room(double fs) {
            int[] combs = { 1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617 }, passes = { 556, 441, 341, 225 };
            double k = fs / 44100;
            combsL = new Comb[8]; combsR = new Comb[8]; passesL = new Pass[4]; passesR = new Pass[4];
            for (int i = 0; i < 8; i++) { combsL[i] = new Comb((int)(combs[i] * k)); combsR[i] = new Comb((int)((combs[i] + 23) * k)); }
            for (int i = 0; i < 4; i++) { passesL[i] = new Pass((int)(passes[i] * k)); passesR[i] = new Pass((int)((passes[i] + 23) * k)); }
        }
        public void Shape(string room) {
            if (room == "room") { Feedback = 0.70f + 0.28f * 0.55f; Damp = 0.4f * 0.55f; }
            else if (room == "cathedral") { Feedback = 0.70f + 0.28f * 0.95f; Damp = 0.4f * 0.2f; }
            else { Feedback = 0.70f + 0.28f * 0.8f; Damp = 0.4f * 0.35f; }
        }
        /** Mixed in: `wet` of the room, the rest dry. */
        public void Run(float[] l, float[] r, int n, float wet) {
            for (int i = 0; i < n; i++) {
                float input = (l[i] + r[i]) * 0.015f, ol = 0, or = 0;
                for (int c = 0; c < 8; c++) { ol += combsL[c].Run(input, Feedback, Damp); or += combsR[c].Run(input, Feedback, Damp); }
                for (int p = 0; p < 4; p++) { ol = passesL[p].Run(ol); or = passesR[p].Run(or); }
                l[i] = l[i] * (1 - wet) + ol * wet * 3;
                r[i] = r[i] * (1 - wet) + or * wet * 3;
            }
        }
    }

    /** Every sound comes back a third of a second later, softer and darker each time. */
    class Echo {
        readonly float[] bl, br; int at; float dl, dr;
        public Echo(double fs) { bl = new float[(int)(fs * 0.32)]; br = new float[bl.Length]; }
        public void Run(float[] l, float[] r, int n, float wet) {
            for (int i = 0; i < n; i++) {
                float el = bl[at], er = br[at];
                dl += 0.55f * (el - dl); dr += 0.55f * (er - dr);
                bl[at] = l[i] + dl * 0.32f; br[at] = r[i] + dr * 0.32f;
                if (++at >= bl.Length) at = 0;
                l[i] = l[i] * (1 - wet) + el * wet; r[i] = r[i] * (1 - wet) + er * wet;
            }
        }
    }

    /** 8D — the song circling the listener's head once every 8 seconds, the far ear a little late and darker — and the
     *  stereo widened; each fades in and out over a fifth of a second (SampleShaper on the Mac). */
    class Shaper {
        readonly float rate; float eightD, wide, phase, shadeL, shadeR; readonly float[] line = new float[128]; int at;
        public Shaper(double fs) { rate = (float)fs; }
        public void Run(float[] l, float[] r, int n, bool on8D, bool onWide) {
            float fade = 1 - (float)Math.Exp(-n / (0.2 * rate));
            eightD += ((on8D ? 1 : 0) - eightD) * fade; wide += ((onWide ? 1 : 0) - wide) * fade;
            if (eightD < 0.001f && wide < 0.001f) return;
            float turn = (float)(2 * Math.PI / (8 * rate)), itd = 0.00045f * rate;
            for (int i = 0; i < n; i++) {
                float a = l[i], b = r[i];
                if (wide > 0.001f) {
                    float mid = (a + b) * 0.5f, side = (a - b) * 0.5f * (1 + 0.6f * wide);
                    a = mid + side; b = mid - side;
                }
                if (eightD > 0.001f) {
                    phase += turn; if (phase > 2 * Math.PI) phase -= (float)(2 * Math.PI);
                    float pan = (float)Math.Sin(phase), front = (float)Math.Cos(phase), mono = (a + b) * 0.5f;
                    line[at] = mono;
                    float hl = Tap(itd * Math.Max(0, pan)), hr = Tap(itd * Math.Max(0, -pan));
                    float dkl = 1 - (float)Math.Exp(-2 * Math.PI * (18000 - 14500 * Math.Max(0, pan)) / rate);
                    float dkr = 1 - (float)Math.Exp(-2 * Math.PI * (18000 - 14500 * Math.Max(0, -pan)) / rate);
                    shadeL += dkl * (hl - shadeL); shadeR += dkr * (hr - shadeR);
                    float angle = (pan + 1) * (float)Math.PI / 4, level = 0.92f + 0.08f * front;
                    at = (at + 1) % line.Length;
                    a = a + (shadeL * (float)Math.Cos(angle) * 1.25f * level - a) * eightD;
                    b = b + (shadeR * (float)Math.Sin(angle) * 1.25f * level - b) * eightD;
                }
                l[i] = a; r[i] = b;
            }
        }
        float Tap(float delay) {
            int whole = (int)delay; float part = delay - whole, size = line.Length;
            float x = line[(at - whole + line.Length) % line.Length], y = line[(at - whole - 1 + line.Length) % line.Length];
            return x + (y - x) * part;
        }
    }

    /** The pitch moved without the song's speed: stretched longer by WSOLA (each new piece laid where it best matches the
     *  end of the one before), then played that much faster. */
    class Pitch {
        const int Seq = 1920, Overlap = 384, Seek = 720;          // 40, 8 and 15 ms at 48 kHz
        readonly List<float> inL = new List<float>(), inR = new List<float>(), midL = new List<float>(), midR = new List<float>();
        readonly List<float> outL = new List<float>(), outR = new List<float>();
        bool havePrev; double skip, readAt;
        public double Factor = 1;

        public void Push(float[] l, float[] r, int n) {
            for (int i = 0; i < n; i++) { inL.Add(l[i]); inR.Add(r[i]); }
            double tempo = 1 / Factor;
            while (inL.Count >= Seq + Seek) {
                int offset = havePrev ? Best() : 0;
                if (havePrev) {
                    for (int i = 0; i < Overlap; i++) {
                        float w = (float)i / Overlap;
                        Stretched(midL[i] * (1 - w) + inL[offset + i] * w, midR[i] * (1 - w) + inR[offset + i] * w);
                    }
                } else {
                    for (int i = 0; i < Overlap; i++) Stretched(inL[offset + i], inR[offset + i]);
                }
                for (int i = offset + Overlap; i < offset + Seq - Overlap; i++) Stretched(inL[i], inR[i]);
                midL.Clear(); midR.Clear();
                for (int i = offset + Seq - Overlap; i < offset + Seq; i++) { midL.Add(inL[i]); midR.Add(inR[i]); }
                havePrev = true;
                skip += tempo * (Seq - Overlap);
                int whole = (int)skip; skip -= whole;
                inL.RemoveRange(0, Math.Min(whole, inL.Count)); inR.RemoveRange(0, Math.Min(whole, inR.Count));
            }
        }

        int Best() {
            int best = 0; double top = double.MinValue;
            for (int o = 0; o < Seek; o += 2) {
                double sum = 0, norm = 1e-9;
                for (int i = 0; i < Overlap; i += 2) {
                    float x = inL[o + i] + inR[o + i];
                    sum += (midL[i] + midR[i]) * x; norm += x * x;
                }
                double score = sum / Math.Sqrt(norm);
                if (score > top) { top = score; best = o; }
            }
            return best;
        }

        // The stretched sound, read `Factor` times faster as it comes.
        readonly List<float> sL = new List<float>(), sR = new List<float>();
        void Stretched(float l, float r) { sL.Add(l); sR.Add(r); }

        public int Pull(float[] l, float[] r, int n) {
            int made = 0;
            while (made < n && readAt + 1 < sL.Count) {
                int i = (int)readAt; float f = (float)(readAt - i);
                l[made] = sL[i] + (sL[i + 1] - sL[i]) * f; r[made] = sR[i] + (sR[i + 1] - sR[i]) * f;
                made++; readAt += Factor;
            }
            int done = (int)readAt;
            if (done > 0) { sL.RemoveRange(0, done); sR.RemoveRange(0, done); readAt -= done; }
            return made;
        }

        public int Waiting { get { return (int)((sL.Count - readAt) / Factor); } }
        public void Clear() { inL.Clear(); inR.Clear(); midL.Clear(); midR.Clear(); sL.Clear(); sR.Clear(); havePrev = false; skip = 0; readAt = 0; }
    }

    /** Nothing above -1 dBFS: a fast-catching, slow-letting-go limiter. */
    class Limiter {
        float env; readonly float release;
        public Limiter(double fs) { release = (float)Math.Exp(-1 / (0.12 * fs)); }
        public void Run(float[] l, float[] r, int n) {
            const float ceiling = 0.89f;
            for (int i = 0; i < n; i++) {
                float peak = Math.Max(Math.Abs(l[i]), Math.Abs(r[i]));
                env = peak > env ? peak : env * release + peak * (1 - release);
                float g = env > ceiling ? ceiling / env : 1;
                l[i] = Math.Max(-1f, Math.Min(1f, l[i] * g)); r[i] = Math.Max(-1f, Math.Min(1f, r[i] * g));
            }
        }
    }

    // ---- hearing the app, turning it down, playing the effects ----

    public class Effects {
        const float Down = 0.0000999f;            // -80 dB: unheard, and exactly undone
        static readonly float Up = 1 / Down;
        readonly TextWriter say;
        readonly string keep;                      // where turned-down sessions are written, for after a crash
        volatile bool wanted;
        volatile Settings settings = new Settings();
        volatile bool settingsChanged = true;
        string exe;
        Thread worker;
        string lastError;
        // How the sound got through, since it started: what came in and went out, what was let go because it came in
        // faster than it could be played, how often the speakers ran dry, the longest wait between two turns.
        long framesIn, framesOut, framesDropped, dryRuns; double longestGap;
        public string Stats() {
            return "in " + framesIn + ", out " + framesOut + ", dropped " + framesDropped + ", dry " + dryRuns
                + ", longest gap " + longestGap.ToString("0", CultureInfo.InvariantCulture) + " ms";
        }
        readonly Dictionary<string, float[]> lowered = new Dictionary<string, float[]>();

        public Effects(TextWriter say, string keep) { this.say = say; this.keep = keep; }

        public void Set(string text) { settings = Settings.Parse(text); settingsChanged = true; }

        public void Start(string exeName) {
            lock (this) {
                if (wanted && exe == exeName && worker != null && worker.IsAlive) return;
                StopNow();
                exe = exeName; wanted = true;
                worker = new Thread(Run); worker.IsBackground = true; worker.SetApartmentState(ApartmentState.MTA); worker.Start();
            }
        }

        public void Stop() { lock (this) { StopNow(); } }

        void StopNow() {
            wanted = false;
            if (worker != null && worker.IsAlive) worker.Join(2000);
            worker = null;
        }

        /** Sessions a crash left turned down (at exactly -80 dB), turned back up. */
        public void Restore() {
            var t = new Thread(() => { try { RaiseAll(true); } catch (Exception) { } });
            t.SetApartmentState(ApartmentState.MTA); t.Start(); t.Join(3000);
        }

        /** After a crash, or a PC shut down while the effects played (a customer's, 2026-11-12: iBaila opened with
         *  Windows, then Chrome, and Chrome had no sound until a song played through iBaila), the app left turned down
         *  isn't running yet as iBaila starts: Windows remembers its volume and gives it back when it opens. So it is
         *  looked for every two seconds until it shows, at exactly -80 dB, and turned back up then. */
        Thread watcher;
        volatile bool hunting;   // the app left down is looked for still: kept written down meanwhile, for the next start
        public void Recover() {
            lock (this) {
                if (watcher != null && watcher.IsAlive) return;
                hunting = true;
                watcher = new Thread(() => {
                    while (true) {
                        try { if (RaiseStray() > 0) { hunting = false; lock (lowered) Keep(); return; } } catch (Exception) { }
                        Thread.Sleep(2000);
                    }
                });
                watcher.IsBackground = true; watcher.SetApartmentState(ApartmentState.MTA); watcher.Start();
            }
        }

        /** Sessions at exactly -80 dB that iBaila isn't turning down now, turned back up; how many. */
        int RaiseStray() {
            int raised = 0;
            foreach (var session in Sessions()) {
                string id; session.Control.GetSessionInstanceIdentifier(out id);
                lock (lowered) {
                    if (id != null && lowered.ContainsKey(id)) continue;
                    uint n; session.Levels.GetChannelCount(out n);
                    bool down = false;
                    for (uint c = 0; c < n; c++) {
                        float level; session.Levels.GetChannelVolume(c, out level);
                        if (IsDown(level)) { session.Levels.SetChannelVolume(c, 1, IntPtr.Zero); down = true; }
                    }
                    if (down) raised++;
                }
            }
            if (raised > 0) Say("{\"restored\":" + raised + "}");
            return raised;
        }

        /** -80 dB as iBaila sets it; a hair either side, as Windows may keep it a little rounded. */
        static bool IsDown(float level) { return Math.Abs(level - Down) < 1e-6f; }

        void Say(string line) { try { say.WriteLine(line); } catch (Exception) { } }
        void Report(string step, int code) {
            string text = step + " 0x" + code.ToString("X8");
            if (text == lastError) return;
            lastError = text;
            Say("{\"error\":\"" + text + "\"}");
        }
        static void Check(int hr, string step) { if (hr < 0) throw new Refused(step, hr); }

        // Underglow: the thread the sound goes through is known to Windows as a sound's (MMCSS), as the players' own are, so a
        // program that fills the processor can't hold it back: the speakers have 50 ms, and ran dry, a skip each time.
        [DllImport("avrt.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr AvSetMmThreadCharacteristicsW(string task, ref uint index);
        [DllImport("avrt.dll")] static extern bool AvRevertMmThreadCharacteristics(IntPtr task);

        void Run() {
            uint index = 0; IntPtr task = IntPtr.Zero;
            try { task = AvSetMmThreadCharacteristicsW("Pro Audio", ref index); } catch (Exception) { }
            if (task == IntPtr.Zero) Thread.CurrentThread.Priority = ThreadPriority.Highest;
            try { Work(); } finally { if (task != IntPtr.Zero) AvRevertMmThreadCharacteristics(task); }
        }

        void Work() {
            while (wanted) {
                string step = "find";
                try { Listen(ref step); }
                // Not heard: the app back up meanwhile, so the song isn't lost.
                catch (Refused e) { Report(e.Step, e.Code); try { RaiseAll(false); } catch (Exception) { } }
                catch (Exception e) { Report(step + " (" + e.GetType().Name + ")", Marshal.GetHRForException(e)); try { RaiseAll(false); } catch (Exception) { } }
                if (wanted) Thread.Sleep(lastError == null ? 200 : 3000);
            }
            try { RaiseAll(false); } catch (Exception) { }
        }

        [DllImport("Mmdevapi.dll", ExactSpelling = true)]
        static extern int ActivateAudioInterfaceAsync([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid iid, IntPtr parameters,
            IActivateAudioInterfaceCompletionHandler handler, out IActivateAudioInterfaceAsyncOperation op);

        void Listen(ref string step) {
            uint root = Root(exe);
            if (root == 0) { Thread.Sleep(1000); return; }
            HashSet<uint> tree = Tree(root);
            IntPtr parameters = Marshal.AllocHGlobal(12), variant = Marshal.AllocHGlobal(24), format = Marshal.AllocHGlobal(18);
            IAudioClient capture = null, render = null;
            var heard = new AutoResetEvent(false); var asked = new AutoResetEvent(false);
            try {
                step = "activate";
                Marshal.WriteInt32(parameters, 0, 1); Marshal.WriteInt32(parameters, 4, (int)root); Marshal.WriteInt32(parameters, 8, 0);
                for (int i = 0; i < 24; i++) Marshal.WriteByte(variant, i, 0);
                Marshal.WriteInt16(variant, 0, 65); Marshal.WriteInt32(variant, 8, 12); Marshal.WriteIntPtr(variant, 16, parameters);
                Guid clientId = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
                var done = new Activated();
                IActivateAudioInterfaceAsyncOperation op;
                Check(ActivateAudioInterfaceAsync("VAD\\Process_Loopback", ref clientId, variant, done, out op), step);
                if (!done.Finished.WaitOne(5000)) throw new Refused(step, -1);
                Check(done.Result, step);
                capture = (IAudioClient)done.Made;
                // Float, 48 kHz, stereo, both ways; Windows converts to and from the device.
                Marshal.WriteInt16(format, 0, 3); Marshal.WriteInt16(format, 2, 2); Marshal.WriteInt32(format, 4, 48000);
                Marshal.WriteInt32(format, 8, 48000 * 8); Marshal.WriteInt16(format, 12, 8); Marshal.WriteInt16(format, 14, 32); Marshal.WriteInt16(format, 16, 0);
                step = "capture";
                Check(capture.Initialize(0, 0x00020000 | 0x00040000 | unchecked((int)0x80000000), 2000000, 0, format, IntPtr.Zero), step);
                capture.SetEventHandle(heard.SafeWaitHandle.DangerousGetHandle());
                Guid captureId = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"); object c;
                Check(capture.GetService(ref captureId, out c), step);
                var captured = (IAudioCaptureClient)c;

                step = "output devices";
                var devices = MMDevices.Make();
                step = "output default";
                IMMDevice output; Check(devices.GetDefaultAudioEndpoint(0, 0, out output), step);
                string outputId; output.GetId(out outputId);
                step = "output activate";
                Guid renderClientId = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
                object made; Check(output.Activate(ref renderClientId, 23, IntPtr.Zero, out made), step);
                step = "output client";
                render = (IAudioClient)made;
                step = "output initialize";
                // 100 ms of room at the speakers: the pitch's work comes in pieces of 25-40 ms, the cushion below holds 50.
                Check(render.Initialize(0, 0x00040000 | unchecked((int)0x80000000) | 0x08000000, 1000000, 0, format, IntPtr.Zero), step);
                render.SetEventHandle(asked.SafeWaitHandle.DangerousGetHandle());
                uint size; render.GetBufferSize(out size);
                step = "output service";
                Guid renderId = new Guid("F294ACFC-3146-4483-A7BF-ADDCA7C260E2"); object rr;
                Check(render.GetService(ref renderId, out rr), step);
                step = "output renderer";
                var played = (IAudioRenderClient)rr;

                step = "start";
                Lower(tree);
                Check(capture.Start(), step);
                Check(render.Start(), step);
                lastError = null;
                Say("{\"started\":\"" + exe + " (" + root + "), " + tree.Count + " processes\"}");
                Pump(captured, render, played, size, heard, asked, devices, outputId, root, ref tree);
            } finally {
                if (capture != null) { try { capture.Stop(); } catch (Exception) { } }
                if (render != null) { try { render.Stop(); } catch (Exception) { } }
                Marshal.FreeHGlobal(parameters); Marshal.FreeHGlobal(variant); Marshal.FreeHGlobal(format);
            }
        }

        void Pump(IAudioCaptureClient captured, IAudioClient render, IAudioRenderClient played, uint size, AutoResetEvent heard,
                  AutoResetEvent asked, IMMDeviceEnumerator devices, string outputId, uint root, ref HashSet<uint> tree) {
            const double fs = 48000;
            var eq = new Biquad[10]; for (int i = 0; i < 10; i++) eq[i] = new Biquad();
            Biquad low = new Biquad(), high = new Biquad(), muffle1 = new Biquad(), muffle2 = new Biquad();
            var room = new Room(fs); var echo = new Echo(fs); var shaper = new Shaper(fs); var pitch = new Pitch(); var limiter = new Limiter(fs);
            float[] fl = new float[48000], fr = new float[48000], ol = new float[48000], or = new float[48000];
            var queueL = new Queue<float>(); var queueR = new Queue<float>();
            bool primed = false; float roomWet = 0, echoWet = 0;
            var clock = Stopwatch.StartNew(); double looked = 0;
            string roomShape = null;
            var waits = new WaitHandle[] { heard, asked };
            float[] taken = new float[fl.Length * 2], given = new float[(int)size * 2];
            // Resting: the app silent (its song paused, its stream left open writing nothing) and every tail of the
            // effects died away below hearing. Its silence then goes by unworked and unplayed, until it makes a sound:
            // a song paused for an hour cost the whole chain a hundred times a second, silence in, silence out (VM, idle).
            bool resting = false; long quietOut = 0;
            while (wanted) {
                double turn = clock.Elapsed.TotalMilliseconds;
                WaitHandle.WaitAny(waits, 50);
                var s = settings;
                if (settingsChanged) {
                    settingsChanged = false;
                    for (int i = 0; i < 10; i++) eq[i].Peaking(fs, new double[] { 32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000 }[i], 1.414, s.Equalizer ? s.Gains[i] : 0);
                    low.LowShelf(fs, 90, (s.BassBoost ? 8 : 0) + (s.Slowed ? 2 : 0));
                    high.HighShelf(fs, 9000, s.Nightcore ? 2.5 : 0);
                    muffle1.LowPass(fs, 520, s.NextRoom); muffle2.LowPass(fs, 520, s.NextRoom);
                    double cents = (s.Nightcore ? 400 : 0) + (s.Slowed ? -300 : 0) + s.Pitch * 100;
                    double factor = Math.Pow(2, cents / 1200);
                    if (Math.Abs(factor - pitch.Factor) > 1e-6) { pitch.Clear(); pitch.Factor = factor; }
                    string shape = s.Reverb ? s.Room : s.Slowed ? "hall" : s.EightD ? "room" : s.NextRoom ? "room" : null;
                    if (shape != null && shape != roomShape) { room.Shape(shape); roomShape = shape; }
                    roomWet = s.Reverb ? (float)(s.ReverbAmount * 0.65) : s.Slowed ? 0.32f : s.EightD ? 0.14f : s.NextRoom ? 0.22f : 0;
                    echoWet = s.Echo ? 0.24f : 0;
                }
                // What the app made since: brought back up, through the effects, queued for the speakers.
                uint packet; Check(captured.GetNextPacketSize(out packet), "read");
                while (packet > 0) {
                    IntPtr data; uint frames, flags; ulong p, q;
                    Check(captured.GetBuffer(out data, out frames, out flags, out p, out q), "read");
                    int n = (int)Math.Min(frames, (uint)fl.Length);
                    bool silent = (flags & 2) != 0;
                    if (silent) { Array.Clear(fl, 0, n); Array.Clear(fr, 0, n); }
                    else {
                        Marshal.Copy(data, taken, 0, n * 2);
                        silent = true;
                        for (int i = 0; i < n; i++) {
                            fl[i] = taken[2 * i] * Up; fr[i] = taken[2 * i + 1] * Up;
                            if (fl[i] != 0 || fr[i] != 0) silent = false;
                        }
                    }
                    captured.ReleaseBuffer(frames);
                    framesIn += frames;
                    if (silent && resting) { Check(captured.GetNextPacketSize(out packet), "read"); continue; }
                    resting = false;
                    int m = n;
                    if (pitch.Factor != 1) { pitch.Push(fl, fr, n); m = pitch.Pull(ol, or, ol.Length); Array.Copy(ol, fl, m); Array.Copy(or, fr, m); }
                    for (int i = 0; i < 10; i++) eq[i].Run(fl, fr, m);
                    low.Run(fl, fr, m); high.Run(fl, fr, m); muffle1.Run(fl, fr, m); muffle2.Run(fl, fr, m);
                    if (echoWet > 0) echo.Run(fl, fr, m, echoWet);
                    if (roomWet > 0) room.Run(fl, fr, m, roomWet);
                    shaper.Run(fl, fr, m, s.EightD, s.Wide);
                    limiter.Run(fl, fr, m);
                    for (int i = 0; i < m; i++) { queueL.Enqueue(fl[i]); queueR.Enqueue(fr[i]); }
                    // A second of nothing heard coming out of silence going in: the tails are gone, the chain rests.
                    bool heardOut = false;
                    for (int i = 0; i < m && !heardOut; i++) heardOut = Math.Abs(fl[i]) > 1e-5f || Math.Abs(fr[i]) > 1e-5f;
                    quietOut = heardOut || !silent ? 0 : quietOut + m;
                    if (quietOut >= 48000) { resting = true; quietOut = 0; queueL.Clear(); queueR.Clear(); }
                    Check(captured.GetNextPacketSize(out packet), "read");
                }
                // The speakers' own buffer is the cushion: 50 ms filled before they play, then given all there is each
                // turn. The pitch's work comes in pieces (25-40 ms of sound, then none for as long), so the queue is often
                // empty a moment; only when the speakers truly ran dry is the cushion filled again (VM runs 451-455: an
                // empty queue taken for a dry speaker held the sound back until they did run dry, 35 times a second).
                const int Cushion = 2400;
                uint padding; Check(render.GetCurrentPadding(out padding), "play");
                if (primed && padding == 0) { primed = false; if (!resting) dryRuns++; }
                if (!primed) primed = queueL.Count >= Cushion;
                int space = (int)(size - padding);
                int give = primed ? Math.Min(space, queueL.Count) : 0;
                if (give > 0) {
                    IntPtr buffer; Check(played.GetBuffer((uint)give, out buffer), "play");
                    for (int i = 0; i < give; i++) { given[2 * i] = queueL.Dequeue(); given[2 * i + 1] = queueR.Dequeue(); }
                    Marshal.Copy(given, 0, buffer, give * 2);
                    played.ReleaseBuffer((uint)give, 0);
                }
                // Kept close behind the song: never more than ~100 ms waiting besides what the speakers hold.
                while (queueL.Count > 4800) { queueL.Dequeue(); queueR.Dequeue(); framesDropped++; }
                framesOut += give;
                double gap = clock.Elapsed.TotalMilliseconds - turn;
                if (gap > longestGap) longestGap = gap;
                // Every second: new sessions of the app turned down; another output, or the app gone, built again.
                double now = clock.Elapsed.TotalSeconds;
                if (now - looked >= 1) {
                    looked = now;
                    IMMDevice current; string currentId = null;
                    if (devices.GetDefaultAudioEndpoint(0, 0, out current) >= 0) current.GetId(out currentId);
                    if (currentId != outputId) return;
                    // Read from Windows' list of processes: the app's own handle may not be ours to open (one started as
                    // administrator), and a check that can't tell would start all this afresh every second.
                    var all = All();
                    if (!all.Exists(e => e.Pid == root)) return;
                    tree = Tree(root, all);
                    Lower(tree);
                }
            }
        }

        // ---- the app's sessions in the Volume Mixer ----

        void Lower(HashSet<uint> tree) {
            foreach (var session in Sessions()) lock (lowered) {
                uint pid; session.Control.GetProcessId(out pid);
                if (!tree.Contains(pid)) continue;
                string id; session.Control.GetSessionInstanceIdentifier(out id);
                if (id == null || lowered.ContainsKey(id)) continue;
                uint n; session.Levels.GetChannelCount(out n);
                var before = new float[n];
                for (uint c = 0; c < n; c++) { session.Levels.GetChannelVolume(c, out before[c]); session.Levels.SetChannelVolume(c, Down, IntPtr.Zero); }
                // Already down (a crash before): it comes back up to full; the app left down is found, no longer looked for.
                for (uint c = 0; c < n; c++) if (IsDown(before[c])) { before[c] = 1; hunting = false; }
                lowered[id] = before;
            }
            lock (lowered) Keep();
        }

        /** Every session iBaila turned down back up; `all`: every session at exactly -80 dB too (after a crash). */
        void RaiseAll(bool all) {
            foreach (var session in Sessions()) lock (lowered) {
                string id; session.Control.GetSessionInstanceIdentifier(out id);
                uint n; session.Levels.GetChannelCount(out n);
                float[] before;
                if (id != null && lowered.TryGetValue(id, out before)) {
                    for (uint c = 0; c < n && c < before.Length; c++) session.Levels.SetChannelVolume(c, before[c], IntPtr.Zero);
                } else if (all) {
                    for (uint c = 0; c < n; c++) {
                        float level; session.Levels.GetChannelVolume(c, out level);
                        if (IsDown(level)) { session.Levels.SetChannelVolume(c, 1, IntPtr.Zero); hunting = false; }
                    }
                }
            }
            lock (lowered) { lowered.Clear(); Keep(); }
        }

        void Keep() {
            try { File.WriteAllText(keep, lowered.Count > 0 || hunting ? "down" : ""); } catch (Exception) { }
        }

        class Session { public IAudioSessionControl2 Control; public IChannelAudioVolume Levels; }

        static List<Session> Sessions() {
            var found = new List<Session>();
            var devices = MMDevices.Make();
            IMMDevice device;
            if (devices.GetDefaultAudioEndpoint(0, 0, out device) < 0) return found;
            Guid managerId = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"); object made;
            if (device.Activate(ref managerId, 23, IntPtr.Zero, out made) < 0) return found;
            IAudioSessionEnumerator sessions; ((IAudioSessionManager2)made).GetSessionEnumerator(out sessions);
            int count; sessions.GetCount(out count);
            for (int i = 0; i < count; i++) {
                object s; if (sessions.GetSession(i, out s) < 0) continue;
                var control = s as IAudioSessionControl2;
                IntPtr unknown = Marshal.GetIUnknownForObject(s), levels;
                Guid channelsId = new Guid("1C158861-B533-4B30-B1CF-E853E51C59B8");
                int hr = Marshal.QueryInterface(unknown, ref channelsId, out levels);
                Marshal.Release(unknown);
                if (control == null || hr < 0) continue;
                found.Add(new Session { Control = control, Levels = (IChannelAudioVolume)Marshal.GetObjectForIUnknown(levels) });
                Marshal.Release(levels);
            }
            return found;
        }

        // ---- the app's processes ----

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

        /** The topmost process of `exe` (Spotify.exe's main one, not its helpers): its tree is all the app. */
        static uint Root(string exe) {
            string name = exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? exe : exe + ".exe";
            var all = All();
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

        static HashSet<uint> Tree(uint root, List<Entry> all = null) {
            if (all == null) all = All();
            var tree = new HashSet<uint> { root };
            bool grew = true;
            while (grew) {
                grew = false;
                foreach (var e in all) if (!tree.Contains(e.Pid) && tree.Contains(e.Parent)) { tree.Add(e.Pid); grew = true; }
            }
            return tree;
        }
    }
}
'@
# Its other threads (the memory's clearing up) keep the sound's waiting too.
try { [Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'High' } catch { }
$effects = New-Object IBailaFx.Effects($IBailaOut, (Join-Path $env:APPDATA 'Underglow\effects-down.txt'))
while ($null -ne ($line = $IBailaIn.ReadLine())) {
    if ($line.StartsWith('on ')) {
        $rest = $line.Substring(3); $bar = $rest.IndexOf('|')
        if ($bar -gt 0) { $effects.Set($rest.Substring($bar + 1)); $effects.Start($rest.Substring(0, $bar)) } else { $effects.Start($rest) }
    } elseif ($line.StartsWith('set ')) { $effects.Set($line.Substring(4)) }
    elseif ($line -eq 'off') { $effects.Stop(); $effects.Restore(); $IBailaOut.WriteLine('{"off":true}') }
    elseif ($line -eq 'restore') { $effects.Recover() }
    elseif ($line -eq 'stats') { $IBailaOut.WriteLine('{"stats":"' + $effects.Stats() + '"}') }
}
# iBaila is gone: the app turned back up.
$effects.Stop()
