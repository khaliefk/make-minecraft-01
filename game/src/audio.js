// All of Skyflip Isles' sound is synthesised here with WebAudio: a slow pad score that swells when the
// flip warning begins, a wind bed that thickens with altitude, and short noises for mining, placing,
// jumping, crystals, the flip itself, and the win and loss stings. No audio file is loaded.

const CHORDS = [
  [45, 52, 57, 60, 64], // A minor
  [41, 48, 53, 57, 60], // F major
  [48, 55, 60, 64, 67], // C major
  [43, 50, 55, 59, 62], // G major
];
const MELODY = [0, 3, 7, 10, 12, 7, 3, 5, 0, 7, 10, 12, 15, 12, 10, 7];

const midi = (n) => 440 * 2 ** ((n - 69) / 12);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.musicGain = null;
    this.tensionGain = null;
    this.windGain = null;
    this.step = 0;
    this.nextTime = 0;
    this.timer = null;
    this.tension = 0;
    this.windTarget = 0.25;
    this.ready = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return false;
    try {
      const ctx = new Ctor();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.6;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.knee.value = 24;
      comp.ratio.value = 6;
      this.master.connect(comp);
      comp.connect(ctx.destination);

      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = 0.5;
      this.musicGain.connect(this.master);

      this.tensionGain = ctx.createGain();
      this.tensionGain.gain.value = 0;
      this.tensionGain.connect(this.master);

      this.delay = ctx.createDelay(1.0);
      this.delay.delayTime.value = 0.34;
      this.delayFeedback = ctx.createGain();
      this.delayFeedback.gain.value = 0.28;
      this.delay.connect(this.delayFeedback);
      this.delayFeedback.connect(this.delay);
      this.delayWet = ctx.createGain();
      this.delayWet.gain.value = 0.3;
      this.delay.connect(this.delayWet);
      this.delayWet.connect(this.master);

      this.startWind();
      this.ready = true;
      this.startMusic();
      return true;
    } catch (error) {
      console.warn('Skyflip Isles could not start audio', error);
      return false;
    }
  }

  startWind() {
    const ctx = this.ctx;
    const seconds = 3;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = last * 0.96 + white * 0.04;
      data[i] = last * 3.2;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.7;
    this.windFilter = filter;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.05;
    source.connect(filter);
    filter.connect(this.windGain);
    this.windGain.connect(this.master);
    source.start();
  }

  startMusic() {
    if (this.timer) return;
    const stepDur = 0.36;
    this.nextTime = this.ctx.currentTime + 0.15;
    this.timer = setInterval(() => {
      if (!this.ctx) return;
      while (this.nextTime < this.ctx.currentTime + 0.5) {
        this.scheduleStep(this.step, this.nextTime);
        this.step = (this.step + 1) % 64;
        this.nextTime += stepDur;
      }
    }, 120);
  }

  scheduleStep(step, time) {
    const chordIndex = Math.floor(step / 8) % CHORDS.length;
    const chord = CHORDS[chordIndex];
    if (step % 8 === 0) {
      this.pad(chord.map((n) => n + 12), time, 3.4);
      this.bass(chord[0] - 12, time, 2.6);
      this.bass(chord[0], time + 1.4, 1.3, 0.5);
    }
    const melodyStep = MELODY[(step + chordIndex * 3) % MELODY.length];
    const gate = (step * 7 + chordIndex * 11) % 16;
    if (gate < 6) {
      const note = chord[Math.floor(step / 2) % chord.length] + 24 + (melodyStep >= 12 ? 12 : 0);
      this.pluck(note, time, gate < 2 ? 0.16 : 0.09);
    }
    if (step % 4 === 2) this.shaker(time);
    // Heartbeat under the countdown, getting louder as the flip closes in.
    if (this.tension > 0.01 && step % 2 === 0) {
      const pulse = this.tension * (step % 8 === 0 ? 0.18 : 0.08);
      this.tone({ freq: 62, dur: 0.22, type: 'sine', gain: pulse, slideTo: 44, attack: 0.005 });
    }
  }

  pad(freqs, time, dur) {
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    filter.Q.value = 0.4;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.075, time + 0.9);
    gain.gain.setValueAtTime(0.075, time + dur * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    filter.connect(gain);
    gain.connect(this.musicGain);
    for (const n of freqs) {
      for (const detune of [-4, 4]) {
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = midi(n);
        osc.detune.value = detune;
        osc.connect(filter);
        osc.start(time);
        osc.stop(time + dur + 0.05);
      }
    }
  }

  bass(n, time, dur, level = 1) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = midi(n);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.11 * level, time + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  pluck(n, time, level = 0.1) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = midi(n);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, time);
    filter.frequency.exponentialRampToValueAtTime(700, time + 0.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(level, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.6);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    gain.connect(this.delay);
    osc.start(time);
    osc.stop(time + 0.65);
  }

  shaker(time) {
    const ctx = this.ctx;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 5200;
    const gain = ctx.createGain();
    gain.gain.value = 0.03;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicGain);
    src.start(time);
  }

  tone({ freq, freqTo, dur = 0.15, type = 'sine', gain = 0.1, attack = 0.005, slideTo, when = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const time = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    const end = slideTo ?? freqTo;
    if (end) osc.frequency.exponentialRampToValueAtTime(Math.max(20, end), time + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), time + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(env);
    env.connect(this.master);
    osc.start(time);
    osc.stop(time + dur + 0.03);
  }

  noise({ dur = 0.12, freq = 900, q = 1, gain = 0.15, type = 'bandpass', when = 0, sweepTo = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const time = ctx.currentTime + when;
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      const env = 1 - i / length;
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, time);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), time + dur);
    filter.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    src.start(time);
  }

  setTension(value) {
    this.tension = Math.max(0, Math.min(1, value));
    if (this.ready) {
      const t = this.ctx.currentTime;
      this.tensionGain.gain.setTargetAtTime(this.tension * 0.09, t, 0.15);
    }
  }

  setWind(value) {
    this.windTarget = Math.max(0, Math.min(1, value));
    if (this.ready) {
      const t = this.ctx.currentTime;
      this.windGain.gain.setTargetAtTime(0.03 + this.windTarget * 0.12, t, 0.4);
      this.windFilter.frequency.setTargetAtTime(320 + this.windTarget * 500, t, 0.5);
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.6, this.ctx.currentTime, 0.05);
  }

  // ------------------------------------------------------------------ effects
  mineTick() {
    this.noise({ dur: 0.055, freq: 1300, q: 1.2, gain: 0.05, sweepTo: 700 });
  }

  blockBreak() {
    this.noise({ dur: 0.19, freq: 1500, q: 0.8, gain: 0.16, type: 'lowpass', sweepTo: 380 });
    this.tone({ freq: 130, dur: 0.16, type: 'triangle', gain: 0.1, slideTo: 70 });
  }

  place() {
    this.tone({ freq: 190, dur: 0.11, type: 'triangle', gain: 0.12, slideTo: 120 });
    this.noise({ dur: 0.06, freq: 700, gain: 0.06 });
  }

  step() {
    this.noise({ dur: 0.05, freq: 380, q: 0.6, gain: 0.035 });
  }

  jump() {
    this.tone({ freq: 240, dur: 0.13, type: 'sine', gain: 0.06, slideTo: 360 });
  }

  hurt() {
    this.tone({ freq: 190, dur: 0.32, type: 'sawtooth', gain: 0.13, slideTo: 60 });
    this.noise({ dur: 0.16, freq: 500, gain: 0.09 });
  }

  crystal() {
    [0, 0.08, 0.16].forEach((when, i) => {
      this.tone({ freq: midi(84 + i * 4), dur: 0.4, type: 'sine', gain: 0.11, when, attack: 0.01 });
      this.tone({ freq: midi(91 + i * 4), dur: 0.3, type: 'triangle', gain: 0.05, when: when + 0.02 });
    });
  }

  flipstone() {
    this.tone({ freq: 300, dur: 0.5, type: 'square', gain: 0.06, slideTo: 700 });
    this.tone({ freq: 150, dur: 0.6, type: 'sine', gain: 0.08, slideTo: 320, when: 0.05 });
  }

  flip() {
    this.noise({ dur: 0.9, freq: 240, gain: 0.2, type: 'lowpass', sweepTo: 3800 });
    this.tone({ freq: 70, dur: 0.7, type: 'sine', gain: 0.22, slideTo: 40 });
    this.tone({ freq: 330, dur: 0.85, type: 'triangle', gain: 0.07, slideTo: 990, when: 0.06 });
    this.tone({ freq: 495, dur: 0.7, type: 'sine', gain: 0.05, slideTo: 1480, when: 0.18 });
  }

  win() {
    const notes = [57, 60, 64, 69, 72, 76, 81];
    notes.forEach((n, i) => {
      this.tone({ freq: midi(n), dur: 0.7, type: 'triangle', gain: 0.1, when: i * 0.11, attack: 0.02 });
      this.tone({ freq: midi(n + 12), dur: 0.4, type: 'sine', gain: 0.04, when: i * 0.11 + 0.02 });
    });
  }

  lose() {
    const notes = [45, 42, 38, 33];
    notes.forEach((n, i) => {
      this.tone({ freq: midi(n), dur: 0.9, type: 'sawtooth', gain: 0.07, when: i * 0.19, slideTo: midi(n) * 0.94 });
    });
    this.noise({ dur: 1.2, freq: 600, gain: 0.07, type: 'lowpass', sweepTo: 120 });
  }
}
