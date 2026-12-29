// Starts the audio meter: the PC's own sound (WASAPI loopback, through Chromium) or, for previews,
// a made-up song with a kick drum, so the light can be seen move without anything playing.

/** The channel the light's pages hear the meter on (light.js hear): straight from the window that listens, so the
 *  app's main process isn't woken to pass each value on to every display's light. */
export const METER_CHANNEL = 'ibaila-meter';

export async function startMeter(source, onValue) {
  const context = new AudioContext({ latencyHint: 'interactive' });
  await context.audioWorklet.addModule(new URL('./meter-worklet.js', import.meta.url).href);
  const meter = new AudioWorkletNode(context, 'meter', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
  // The PC's sound goes to the light's pages too; a preview's made-up song only to its own page.
  if (source !== 'synth') {
    const lights = new BroadcastChannel(METER_CHANNEL);
    const told = onValue;
    onValue = (value) => { lights.postMessage(value); told(value); };
  }
  let watch = null;   // what Chromium hears, looked at for a song heard as silence (below)
  meter.port.onmessage = (event) => { onValue(event.data); watch?.(event.data); };
  // Pulled by the graph but silent: the meter's output goes nowhere that can be heard.
  const mute = context.createGain();
  mute.gain.value = 0;
  meter.connect(mute).connect(context.destination);

  if (source === 'synth') {
    synth(context, meter);
    return context;
  }
  // The system's sound: the main process answers this request with the screen's loopback audio. Listened to only
  // while music plays (`listen`), and taken afresh when the sound moves to another output (headphones plugged in) or
  // the capture ends by itself.
  let stream = null, input = null, wanted = true, starting = null, settle = 0;
  // Where Chromium's loopback won't start (a Logitech G533, 2026-10-23: "Could not start audio source" on every song),
  // or hears nothing while music plays (below), Windows itself is listened to instead: a helper hears the music app, or
  // the default output, straight from WASAPI, as Wallpaper Engine does, and measures it the way meter-worklet.js does.
  // Once Chromium has failed here, it is not asked again.
  let windows = false;
  const hearWindows = () => {
    if (windows) return;
    windows = true;
    stop();
    window.ibaila.listen('windows-meter', (value) => { if (wanted) onValue(value); });
    if (wanted) capture();
  };
  const stop = () => {
    input?.disconnect(); input = null;
    stream?.getTracks().forEach((track) => track.stop()); stream = null;
  };
  const capture = () => {
    if (windows) { window.ibaila.send('windows-sound', true); return Promise.resolve(); }
    if (starting) return starting;
    starting = (async () => {
      stop();
      const taken = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true });
      taken.getVideoTracks().forEach((track) => track.stop());
      if (!wanted) { taken.getTracks().forEach((track) => track.stop()); return; }
      stream = taken;
      input = context.createMediaStreamSource(taken);
      input.connect(meter);
      taken.getAudioTracks().forEach((track) => track.addEventListener('ended', () => {
        if (wanted && stream === taken) { console.warn('[audio] capture ended: taken again'); setTimeout(capture, 1000); }
      }));
      await context.resume();
    })().catch((error) => {
      console.error('[audio] capture failed:', error.message);
      console.warn('[audio] Chromium could not listen: hearing Windows directly');
      hearWindows();
    }).finally(() => { starting = null; });
    return starting;
  };
  // SteelSeries Sonar and its like send each app to a channel of its own (a customer's PC, 2026-11-12: the song and its
  // words played, the light never moved): Windows' default output, all Chromium hears, is then silent while a song
  // plays. Four seconds of nothing at all while music plays, and Windows is listened to instead, for the music app
  // alone, whatever output it plays to. A song's own silence is never that long, nor that silent.
  // Looked at once a second rather than as values come: where Windows sends nothing, Chromium may send no values at all.
  // The window is made as music starts to play (main.js openAudio): playing, until told otherwise.
  let musicPlays = true, heardAt = performance.now();
  window.ibaila.listen('music-plays', (on) => { musicPlays = Boolean(on); heardAt = performance.now(); });
  watch = (value) => { if (value.decibels > -100 && !window.ibailaDeafForTest) heardAt = performance.now(); };
  const deaf = setInterval(() => {
    if (windows) { clearInterval(deaf); return; }
    if (!wanted || !musicPlays || starting) { heardAt = performance.now(); return; }
    if (performance.now() - heardAt < 4000) return;
    console.warn('[audio] nothing heard while music plays: hearing the music app itself');
    hearWindows();
  }, 1000);
  navigator.mediaDevices.addEventListener('devicechange', () => {
    if (windows) return;   // the helper follows the default output itself
    clearTimeout(settle);
    settle = setTimeout(() => { if (wanted) { console.warn('[audio] the outputs changed: listening afresh'); capture(); } }, 1200);
  });
  // Chromium failed here before (the main process remembers): straight to Windows.
  if (source === 'windows') hearWindows(); else await capture();
  context.listen = (on) => {
    if (on === wanted) return;
    wanted = on;
    if (on) { capture(); return; }
    if (windows) { window.ibaila.send('windows-sound', false); return; }
    // The meter falls to silence before the sound stops being heard, so the light comes to rest, not to a halt.
    stop();
    setTimeout(() => { if (!wanted) context.suspend(); }, 800);
  };
  return context;
}

/** 118 beats a minute: a kick on every beat, hats between, a soft pad; a quiet bar every 8 bars. */
function synth(context, into) {
  const bpm = 118, beat = 60 / bpm;
  const bus = context.createGain();
  bus.gain.value = 0.9;
  bus.connect(into);
  const noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  const pad = context.createOscillator();
  const padGain = context.createGain();
  pad.type = 'sawtooth'; pad.frequency.value = 196;
  padGain.gain.value = 0.05;
  pad.connect(padGain).connect(bus); pad.start();

  const kick = (time, strength) => {
    const o = context.createOscillator(), g = context.createGain();
    o.frequency.setValueAtTime(150, time);
    o.frequency.exponentialRampToValueAtTime(48, time + 0.12);
    g.gain.setValueAtTime(strength, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.32);
    o.connect(g).connect(bus); o.start(time); o.stop(time + 0.35);
  };
  const hat = (time) => {
    const s = context.createBufferSource(), g = context.createGain(), f = context.createBiquadFilter();
    s.buffer = noise; f.type = 'highpass'; f.frequency.value = 7000;
    g.gain.setValueAtTime(0.12, time); g.gain.exponentialRampToValueAtTime(0.001, time + 0.05);
    s.connect(f).connect(g).connect(bus); s.start(time); s.stop(time + 0.06);
  };
  let n = 0, next = context.currentTime + 0.1;
  const schedule = () => {
    while (next < context.currentTime + 0.4) {
      const bar = Math.floor(n / 4) % 8, quiet = bar === 7;
      if (!quiet) kick(next, 1);
      hat(next + beat / 2);
      next += beat; n++;
    }
  };
  setInterval(schedule, 100); schedule();
}

/** What the listening window does with each value besides sending it to the lights (startMeter), for audio.html: the
 *  desktop's pages hear the meter's channel themselves; the app's main process hears only the tray ring's beat, when
 *  its step changes (at most ten times a second, as main.js counted it), and the values themselves only while its
 *  self-check asks for them. */
export function passOn() {
  const api = window.ibaila;
  let pulses = false, step = 0, stepAt = 0, askedUntil = 0, forPanels = false, count = 0;
  api.listen('panels-meter', (on) => { forPanels = Boolean(on); });
  api.listen('tray-pulse', (on) => { pulses = Boolean(on); });
  api.listen('meter-ask', (until) => { askedUntil = until; });
  return (value) => {
    const beat = pulses ? Math.round(Math.min(Math.max(((value?.punch || 0) - 1.15) / 0.7, 0), 1) * 4) / 4 : 0;
    const now = Date.now();
    if (beat !== step && now - stepAt > 100) { step = beat; stepAt = now; api.send('tray-beat', beat); }
    if (now < askedUntil) api.send('meter-seen', value);
    if (forPanels && ++count % 3 === 0) api.send('panels-meter', value);   // about 20 a second, for the notch's bars
  };
}
