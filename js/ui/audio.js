// Web Audio output for the PCD3311.
//
// The chip is a telephone tone generator, and its data sheet describes the
// output as low distortion, filtered on-chip to meet CEPT recommendations - so
// what leaves the pin is close to a sine, not the square wave MAME synthesises.
// MAME's square is a deliberate simplification (see the toggle in its
// sound_stream_update); reproducing it literally is what makes the emulated
// Portfolio sound shrill compared to the real one.
//
// So the signal path models the whole chain rather than just the chip:
//
//   oscillators -> bus -> speaker filters -> master -> out
//
// The oscillators run a near-sine with a few percent of low harmonics, standing
// in for the residual distortion of both the chip and the transducer. The
// filters are the part that actually removes the shrillness: a tiny piezo disc
// in a plastic case cannot move air below a few hundred hertz and damps the top
// end, which lands the result in roughly the same 300-3400 Hz band a telephone
// works in - the family this chip was designed for.
//
// Timbre is a judgement call, so the raw square path is kept and selectable.

const LOOKAHEAD = 0.06;    // how far ahead of the context we aim to schedule
const MIN_LEAD = 0.015;    // below this we have fallen behind and must resync
const MAX_LEAD = 0.25;     // above this latency is audible, so pull back
const RAMP = 0.0015;       // gate smoothing, in seconds
const CLICK_GAP = 0.0008;  // merges the two edges of one key click into one hit
const RESUME_WAIT = 400;   // ms; Safari's resume() can stay pending forever
const CLOCK_PROBE = 0.12;  // s of page time in which a live clock must move
const STALL_AFTER = 1.0;   // s of page time with a frozen clock before giving up

// Telephone passband. The low corner is what a small transducer physically
// cannot deliver; the high corner is where the case and the chip's own filter
// take the edge off.
const SPEAKER_LOW = 300;
const SPEAKER_HIGH = 3000;

// Fundamental plus a little low-order distortion, about 4% in total - enough to
// stop it sounding like a laboratory sine, low enough to stay in the "low
// distortion" class the chip is specified for.
const TONE_HARMONICS = [0, 1, 0.02, 0.03, 0.012, 0.015];

// The transducer's own resonance. Kept low and gentle on purpose: a peak up at
// 2 kHz lands on the third harmonic of the low DTMF group and on the band the
// ear finds shrillest, which is the opposite of what this is for.
const BODY_FREQ = 1400;
const BODY_GAIN = 2.0;

export class AudioOutput {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.bus = null;
    this.filters = [];
    this.voices = [];
    this.clickBuffer = null;
    this.tap = null;             // recording branch, see captureStream()
    this.lastClick = -1;
    this.audioClock = 0;
    this.volume = 0.25;
    this.muted = false;
    this.timbre = 'speaker';     // 'speaker' = filtered near-sine, 'raw' = square
    this.stalled = false;        // 'running', but the clock stopped (Safari after sleep)
    this.clockSeen = -1;         // context time at the last schedule() ...
    this.clockSeenAt = 0;        // ... and the page time it was seen at
    this.stale = false;          // the computer has slept since this context was made
    this.capturing = false;      // a recording holds the current context's stream
  }

  /** Whether this browser has Web Audio at all. */
  get available() {
    return !!(window.AudioContext || window.webkitAudioContext);
  }

  get running() {
    return !!this.ctx && this.ctx.state === 'running' && !this.stalled && !this.stale;
  }

  /**
   * The computer has slept. Chrome on a Mac can come back with a context that
   * says 'running', with a clock that moves, and plays nothing - there is no
   * telling it from a live one, so after sleep it is simply not trusted: sound
   * stops being scheduled into it, and the next start() builds a new one.
   */
  markStale() {
    if (this.ctx) this.stale = true;
  }

  /**
   * Must be called from a user gesture; browsers block audio otherwise.
   *
   * Also the way back after the machine has slept. Safari leaves the context
   * 'interrupted' (a WebKit-only state the old check for 'suspended' missed),
   * sometimes with a resume() that never settles, and sometimes 'running' with
   * a clock that no longer moves. A context that cannot be woken is replaced.
   *
   * fresh asks for a new context even when the old one looks alive - the sound
   * switch does, since a context can be silent without showing it. A context
   * a recording is drawing from is kept: replacing it would leave the file's
   * sound track behind on the old one.
   */
  async start(fresh = false) {
    if (this.ctx && (fresh || this.stale) && !this.capturing) this.discard();
    if (this.ctx && !(await this.wake())) this.discard();

    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;

      this.ctx = new Ctx();
      this.stalled = false;
      this.stale = false;
      this.clockSeen = -1;

      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(this.ctx.destination);

      // Everything the Portfolio makes a sound with leaves through one
      // transducer, so tones and clicks share the bus and its filtering.
      this.bus = this.ctx.createGain();
      this.bus.gain.value = 1;

      const highpass = this.ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = SPEAKER_LOW;
      highpass.Q.value = 0.7;

      // The disc's own resonance, giving the tones a little body.
      const body = this.ctx.createBiquadFilter();
      body.type = 'peaking';
      body.frequency.value = BODY_FREQ;
      body.Q.value = 0.9;
      body.gain.value = BODY_GAIN;

      const lowpass = this.ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = SPEAKER_HIGH;
      lowpass.Q.value = 0.7;

      this.filters = [highpass, body, lowpass];

      this.toneWave = this.ctx.createPeriodicWave(
        new Float32Array(TONE_HARMONICS.length),
        Float32Array.from(TONE_HARMONICS),
        { disableNormalization: false });

      for (let i = 0; i < 2; i++) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.frequency.value = 440;
        gain.gain.value = 0;
        osc.connect(gain).connect(this.bus);
        osc.start();
        this.voices.push({ osc, gain });
      }

      this.clickBuffer = this.makeClickBuffer();
      this.applyTimbre();
      this.audioClock = this.ctx.currentTime + LOOKAHEAD;
    }

    if (this.ctx.state !== 'running') await this.resumeWithin(RESUME_WAIT);
    return this.running;
  }

  /** resume(), but one that gives up rather than hanging. */
  async resumeWithin(ms) {
    let timer;
    const late = new Promise(done => { timer = setTimeout(done, ms); });
    try {
      await Promise.race([this.ctx.resume(), late]);
    } catch {
      // A context that refuses to resume is judged by its state below.
    } finally {
      clearTimeout(timer);
    }
  }

  /** True when the existing context is playing again, with a moving clock. */
  async wake() {
    if (this.ctx.state === 'closed') return false;
    if (this.ctx.state !== 'running') await this.resumeWithin(RESUME_WAIT);
    if (this.ctx.state !== 'running') return false;

    const before = this.ctx.currentTime;
    await new Promise(done => setTimeout(done, CLOCK_PROBE * 1000));
    if (this.ctx.currentTime === before) return false;

    this.stalled = false;
    this.stale = false;
    this.clockSeen = -1;
    return true;
  }

  /** Lets go of a context that cannot be woken; start() builds a new one. */
  discard() {
    const old = this.ctx;
    this.ctx = null;
    this.master = this.bus = this.tap = this.clickBuffer = null;
    this.filters = [];
    this.voices = [];
    this.lastClick = -1;
    old.close().catch(() => {});
  }

  /** 'speaker' for the filtered near-sine, 'raw' for MAME's bare square wave. */
  setTimbre(mode) {
    this.timbre = mode === 'raw' ? 'raw' : 'speaker';
    if (this.ctx) this.applyTimbre();
  }

  applyTimbre() {
    const speaker = this.timbre === 'speaker';

    for (const { osc } of this.voices) {
      if (speaker) osc.setPeriodicWave(this.toneWave);
      else osc.type = 'square';
    }

    this.bus.disconnect();
    for (const f of this.filters) f.disconnect();

    if (speaker) {
      // A sine carries about 3 dB less power than a square of the same
      // amplitude, and the filters take more off the top, so make it back up
      // here rather than leaving the filtered setting noticeably quieter.
      this.bus.gain.value = 1.7;
      let node = this.bus;
      for (const f of this.filters) { node.connect(f); node = f; }
      node.connect(this.master);
    } else {
      this.bus.gain.value = 1;
      this.bus.connect(this.master);
    }
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : v, this.ctx.currentTime, RAMP);
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) {
      this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, RAMP);
    }
  }

  /**
   * @param {{t:number, f0:number, f1:number}[]} events offsets within the slice
   * @param {number} duration real-time length of the slice, in seconds
   */
  schedule(events, duration) {
    if (!this.running) return;

    const now = this.ctx.currentTime;
    if (this.clockFrozen(now)) return;
    if (this.audioClock < now + MIN_LEAD || this.audioClock > now + MAX_LEAD) {
      this.audioClock = now + LOOKAHEAD;
    }

    for (const ev of events) {
      const when = this.audioClock + ev.t;
      if (ev.kind === 'click') {
        this.playClick(when);
      } else {
        this.setVoice(0, ev.f0, when);
        this.setVoice(1, ev.f1, when);
      }
    }

    this.audioClock += duration;
  }

  /**
   * Notices a context that says 'running' while its clock stands still. Once
   * seen, running turns false and stays so until start() wakes or replaces it.
   */
  clockFrozen(now) {
    const at = performance.now();
    if (now !== this.clockSeen) {
      this.clockSeen = now;
      this.clockSeenAt = at;
      return false;
    }
    if (at - this.clockSeenAt > STALL_AFTER * 1000) this.stalled = true;
    return this.stalled;
  }

  /**
   * A ~100 us pulse through a piezo disc does not produce a tone, it produces a
   * click: a broadband impulse that rings briefly at the disc's own resonance.
   * This is a damped sine standing in for that mechanical response - the pulse
   * timing is exact, the timbre is an approximation. It is pitched inside the
   * passband so the speaker filtering shapes it instead of swallowing it.
   */
  makeClickBuffer() {
    const rate = this.ctx.sampleRate;
    const length = Math.ceil(rate * 0.006);
    const buffer = this.ctx.createBuffer(1, length, rate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < length; i++) {
      const t = i / rate;
      data[i] = Math.sin(2 * Math.PI * 2900 * t) * Math.exp(-t * 750);
    }
    return buffer;
  }

  playClick(when) {
    // Both edges of a single key click arrive ~102 us apart; collapse them.
    if (when - this.lastClick < CLICK_GAP) return;
    this.lastClick = when;

    const src = this.ctx.createBufferSource();
    src.buffer = this.clickBuffer;
    src.connect(this.bus);
    src.start(Math.max(when, this.ctx.currentTime));
  }

  setVoice(i, freq, when) {
    const { osc, gain } = this.voices[i];
    if (freq > 0) {
      osc.frequency.setValueAtTime(freq, when);
      gain.gain.setTargetAtTime(1, when, RAMP);
    } else {
      gain.gain.setTargetAtTime(0, when, RAMP);
    }
  }

  /**
   * The output as a MediaStream, for a recording. Taken after the master gain,
   * so the file carries what the speakers play: the volume and the mute switch
   * apply to it as well. Needs a started context.
   */
  captureStream() {
    if (!this.ctx) return null;
    if (!this.tap) this.tap = this.ctx.createMediaStreamDestination();
    this.master.connect(this.tap);
    this.capturing = true;
    return this.tap.stream;
  }

  /** Takes the recording branch off the output again. */
  releaseStream() {
    if (this.tap) this.master.disconnect(this.tap);
    this.capturing = false;
  }

  /** Cuts everything off immediately, e.g. on reset. */
  silence() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const { gain } of this.voices) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(0, now);
    }
    this.audioClock = now + LOOKAHEAD;
  }
}
