// Procedural Web Audio: all SFX and music are synthesized — no asset files.

type SfxName =
  | 'laser' | 'missile' | 'explosion' | 'tesla' | 'rail' | 'cryo'
  | 'build' | 'sell' | 'upgrade' | 'error' | 'click'
  | 'waveStart' | 'bossWarn' | 'reactorHit' | 'enemyDie'
  | 'victory' | 'defeat' | 'emp';

export class SoundManager {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  soundOn = true;
  musicOn = true;
  private musicTimer: number | null = null;
  private nextNoteTime = 0;
  private step = 0;
  private noiseBuf: AudioBuffer | null = null;

  /** Must be called from a user gesture. */
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);
    this.musicBus = this.ctx.createGain();
    this.musicBus.gain.value = 0.32;
    this.musicBus.connect(this.master);

    // shared noise buffer
    const len = this.ctx.sampleRate * 1.2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  private now() { return this.ctx ? this.ctx.currentTime : 0; }

  private env(gain: GainNode, t: number, a: number, peak: number, dec: number) {
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(peak, t + a);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }

  private osc(type: OscillatorType, f0: number, f1: number, t: number, dur: number, peak: number, bus?: GainNode) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = this.ctx.createGain();
    this.env(g, t, 0.004, peak, dur);
    o.connect(g); g.connect(bus ?? this.sfxBus);
    o.start(t); o.stop(t + dur + 0.05);
  }

  private noise(t: number, dur: number, peak: number, filterF: number, q = 1, type: BiquadFilterType = 'lowpass', bus?: GainNode) {
    if (!this.ctx || !this.noiseBuf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = filterF; f.Q.value = q;
    const g = this.ctx.createGain();
    this.env(g, t, 0.005, peak, dur);
    src.connect(f); f.connect(g); g.connect(bus ?? this.sfxBus);
    src.start(t); src.stop(t + dur + 0.05);
  }

  play(name: SfxName) {
    if (!this.soundOn || !this.ctx) return;
    const t = this.now();
    switch (name) {
      case 'laser':
        this.osc('square', 1400, 320, t, 0.09, 0.12);
        this.osc('sawtooth', 2100, 500, t, 0.06, 0.05);
        break;
      case 'missile':
        this.noise(t, 0.35, 0.16, 900, 1, 'bandpass');
        this.osc('sawtooth', 160, 60, t, 0.3, 0.1);
        break;
      case 'explosion':
        this.noise(t, 0.5, 0.4, 500, 0.7);
        this.osc('sine', 120, 30, t, 0.45, 0.35);
        this.osc('triangle', 300, 60, t, 0.2, 0.12);
        break;
      case 'tesla':
        this.osc('sawtooth', 200, 1800, t, 0.08, 0.1);
        this.noise(t, 0.12, 0.14, 3000, 2, 'highpass');
        break;
      case 'rail':
        this.osc('sawtooth', 3000, 100, t, 0.25, 0.16);
        this.noise(t, 0.3, 0.2, 1400, 1, 'bandpass');
        this.osc('square', 90, 40, t, 0.3, 0.14);
        break;
      case 'cryo':
        this.osc('sine', 900, 1500, t, 0.25, 0.05);
        this.noise(t, 0.25, 0.05, 5000, 2, 'highpass');
        break;
      case 'build':
        this.osc('square', 500, 900, t, 0.09, 0.1);
        this.osc('square', 900, 1400, t + 0.08, 0.1, 0.1);
        break;
      case 'sell':
        this.osc('square', 900, 400, t, 0.12, 0.1);
        break;
      case 'upgrade':
        this.osc('square', 400, 800, t, 0.08, 0.1);
        this.osc('square', 600, 1200, t + 0.07, 0.08, 0.1);
        this.osc('square', 800, 1600, t + 0.14, 0.12, 0.12);
        break;
      case 'error':
        this.osc('square', 220, 180, t, 0.15, 0.12);
        break;
      case 'click':
        this.osc('square', 1000, 700, t, 0.04, 0.06);
        break;
      case 'waveStart':
        this.osc('square', 440, 440, t, 0.12, 0.1);
        this.osc('square', 660, 660, t + 0.14, 0.12, 0.1);
        this.osc('square', 880, 880, t + 0.28, 0.2, 0.12);
        break;
      case 'bossWarn':
        this.osc('sawtooth', 110, 55, t, 0.7, 0.2);
        this.osc('sawtooth', 220, 110, t + 0.1, 0.6, 0.12);
        this.noise(t, 0.6, 0.1, 300, 1);
        break;
      case 'reactorHit':
        this.osc('square', 300, 120, t, 0.25, 0.2);
        this.noise(t, 0.3, 0.2, 700, 1);
        break;
      case 'enemyDie':
        this.noise(t, 0.18, 0.14, 1600, 1, 'bandpass');
        this.osc('triangle', 500, 120, t, 0.15, 0.1);
        break;
      case 'emp':
        this.osc('sawtooth', 60, 900, t, 0.4, 0.14);
        this.noise(t, 0.35, 0.16, 2000, 1, 'highpass');
        break;
      case 'victory': {
        const notes = [523, 659, 784, 1046, 1318];
        notes.forEach((f, i) => this.osc('square', f, f, t + i * 0.13, 0.3, 0.12));
        break;
      }
      case 'defeat': {
        const notes = [392, 330, 262, 196];
        notes.forEach((f, i) => this.osc('sawtooth', f, f * 0.97, t + i * 0.22, 0.4, 0.12));
        break;
      }
    }
  }

  // --- Generative synthwave music -----------------------------------------
  startMusic() {
    if (!this.ctx || !this.musicOn || this.musicTimer !== null) return;
    this.nextNoteTime = this.now() + 0.1;
    this.step = 0;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 90);
  }

  stopMusic() {
    if (this.musicTimer !== null) { clearInterval(this.musicTimer); this.musicTimer = null; }
  }

  setMusicOn(on: boolean) {
    this.musicOn = on;
    if (on) this.startMusic(); else this.stopMusic();
  }

  private scheduleMusic() {
    if (!this.ctx) return;
    while (this.nextNoteTime < this.now() + 0.25) {
      this.playMusicStep(this.step, this.nextNoteTime);
      this.nextNoteTime += 0.1428; // ~105 BPM sixteenths
      this.step = (this.step + 1) % 64;
    }
  }

  private playMusicStep(step: number, t: number) {
    const bus = this.musicBus;
    // Bass line — A minor-ish, dark and driving
    const bassSeq = [55, 55, 55, 55, 65.4, 65.4, 49, 49]; // A1, C2, G1
    const bass = bassSeq[Math.floor(step / 8) % bassSeq.length];
    if (step % 2 === 0) {
      this.osc('sawtooth', bass, bass, t, 0.13, 0.16, bus);
    }
    // Arpeggio
    const arpNotes = [220, 261.6, 329.6, 392, 440, 392, 329.6, 261.6];
    if (step % 2 === 1) {
      const n = arpNotes[(step >> 1) % arpNotes.length];
      this.osc('square', n, n, t, 0.09, 0.045, bus);
    }
    // Pad chord swell every 16 steps
    if (step % 32 === 0) {
      this.osc('sawtooth', 110, 110, t, 2.2, 0.05, bus);
      this.osc('sawtooth', 164.8, 164.8, t, 2.2, 0.04, bus);
      this.osc('sawtooth', 220, 220, t, 2.2, 0.04, bus);
    }
    // Hat
    if (step % 4 === 2) this.noise(t, 0.04, 0.03, 7000, 2, 'highpass', bus);
    // Kick
    if (step % 8 === 0) this.osc('sine', 100, 35, t, 0.12, 0.3, bus);
  }

  dispose() {
    this.stopMusic();
    if (this.ctx) { this.ctx.close().catch(() => {}); this.ctx = null; }
  }
}