// The car radio: original songs made on the fly with the Web Audio API (drums, bass, pads and a melody that is written from a
// seed, so every song is always the same song). Only the song number travels over the network; each listener's browser plays it.

export interface Song {
  id: number;
  name: string;
  bpm: number;
  /** MIDI note of the key's root. */
  root: number;
  minor: boolean;
  /** Chord roots as scale degrees (0..6), one per bar. */
  prog: number[];
  seed: number;
  lead: OscillatorType;
  drums: 'four' | 'back' | 'half' | 'none';
  /** How busy the melody is (0..1). */
  busy: number;
}

export const SONGS: ReadonlyArray<Song> = [
  { id: 1, name: 'Neon Overpass', bpm: 112, root: 57, minor: true, prog: [0, 5, 2, 6], seed: 11, lead: 'sawtooth', drums: 'four', busy: 0.55 },
  { id: 2, name: 'Pit Lane Sunrise', bpm: 126, root: 60, minor: false, prog: [0, 4, 5, 3], seed: 23, lead: 'square', drums: 'four', busy: 0.7 },
  { id: 3, name: 'Dusty Backroads', bpm: 88, root: 62, minor: true, prog: [0, 3, 6, 2], seed: 37, lead: 'triangle', drums: 'half', busy: 0.4 },
  { id: 4, name: 'Harbor Lights', bpm: 100, root: 64, minor: true, prog: [0, 5, 2, 6], seed: 41, lead: 'sine', drums: 'back', busy: 0.45 },
  { id: 5, name: 'Turbo Heart', bpm: 152, root: 66, minor: true, prog: [0, 5, 2, 6], seed: 53, lead: 'sawtooth', drums: 'four', busy: 0.85 },
  { id: 6, name: 'Midnight Parking Lot', bpm: 72, root: 58, minor: false, prog: [0, 5, 3, 4], seed: 67, lead: 'sine', drums: 'half', busy: 0.3 },
  { id: 7, name: 'Hairpin Waltz', bpm: 96, root: 55, minor: false, prog: [0, 3, 4, 0], seed: 79, lead: 'triangle', drums: 'back', busy: 0.6 },
  { id: 8, name: 'Gravel & Gold', bpm: 118, root: 52, minor: true, prog: [0, 6, 5, 6], seed: 83, lead: 'square', drums: 'back', busy: 0.5 },
];

export const songOf = (id: number): Song | undefined => SONGS.find((s) => s.id === id);
/** The next station when you press the radio button: off -> 1 -> 2 ... -> last -> off. */
export const nextSong = (cur: number): number => (cur >= SONGS.length ? 0 : cur + 1);

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const mulberry = (a: number) => () => {
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

/** The pitches of a song, as semitones above the root: scale note n of the key (can be negative or above 7). */
export function scaleNote(song: Song, degree: number): number {
  const sc = song.minor ? MINOR : MAJOR;
  const oct = Math.floor(degree / 7);
  return sc[((degree % 7) + 7) % 7] + oct * 12;
}

/** The melody of a song: one entry per sixteenth step over the whole progression (a scale degree, or null for a rest). */
export function melodyOf(song: Song): Array<number | null> {
  const r = mulberry(song.seed);
  const out: Array<number | null> = [];
  let deg = 7;
  for (let bar = 0; bar < song.prog.length; bar++) {
    const chord = song.prog[bar];
    for (let st = 0; st < 16; st++) {
      const strong = st % 4 === 0;
      if (!strong && r() > song.busy * (st % 2 === 0 ? 0.9 : 0.5)) {
        out.push(null);
        continue;
      }
      // move by step, mostly; on strong beats settle on a chord tone
      if (strong) {
        const tones = [chord, chord + 2, chord + 4, chord + 7];
        deg = tones.reduce((best, t) => (Math.abs(t - deg) < Math.abs(best - deg) || (Math.abs(t - deg) === Math.abs(best - deg) && r() < 0.5) ? t : best), tones[0]);
      } else deg += [-2, -1, -1, 1, 1, 2][Math.floor(r() * 6)];
      deg = Math.max(2, Math.min(12, deg));
      out.push(deg);
    }
  }
  return out;
}

export class CarRadio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private song: Song | null = null;
  private melody: Array<number | null> = [];
  private step = 0;
  private nextAt = 0;
  private vol = 0.5;
  /** Song number being played (0 = off). */
  get current(): number {
    return this.song?.id ?? 0;
  }

  /** Browsers only start audio after a key or click: call this from the key handler. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const C = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext });
        const Ctor = C.AudioContext ?? C.webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.vol * 0.35;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      /* no audio here */
    }
  }

  /** Play a song by number (0 stops). Playing the one already on does nothing. */
  play(id: number): void {
    if (id === this.current) return;
    this.stop();
    const s = songOf(id);
    if (!s) return;
    this.unlock();
    if (!this.ctx) return;
    this.song = s;
    this.melody = melodyOf(s);
    this.step = 0;
    this.nextAt = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.pump(), 40);
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.song = null;
  }
  /** 0..1 (how close you are to the car playing it). */
  setVolume(v: number): void {
    this.vol = Math.max(0, Math.min(1, v));
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.vol * 0.35, this.ctx.currentTime, 0.05);
  }

  private pump(): void {
    const c = this.ctx;
    const s = this.song;
    if (!c || !s || c.state !== 'running') {
      if (c && s) this.nextAt = Math.max(this.nextAt, c.currentTime);
      return;
    }
    const stepLen = 60 / s.bpm / 4;
    while (this.nextAt < c.currentTime + 0.25) {
      this.playStep(s, this.step, this.nextAt, stepLen);
      this.step = (this.step + 1) % (s.prog.length * 16);
      this.nextAt += stepLen;
    }
  }

  private tone(type: OscillatorType, freq: number, t: number, dur: number, gain: number, attack = 0.01): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  private hit(t: number, dur: number, gain: number, hp: number): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = hp;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master!);
    src.start(t);
    src.stop(t + dur + 0.02);
  }
  private kick(t: number, gain: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g);
    g.connect(this.master!);
    o.start(t);
    o.stop(t + 0.25);
  }

  private playStep(s: Song, step: number, t: number, len: number): void {
    const bar = Math.floor(step / 16);
    const st = step % 16;
    const chord = s.prog[bar];
    const pitch = (deg: number): number => s.root + scaleNote(s, deg);
    // drums
    if (s.drums !== 'none') {
      const four = s.drums === 'four';
      if (st % 4 === 0 && (four || (s.drums === 'back' && st % 8 === 0) || (s.drums === 'half' && st === 0))) this.kick(t, 0.9);
      if (s.drums === 'back' && st === 10) this.kick(t, 0.6);
      if (st === 4 || st === 12) this.hit(t, 0.13, 0.5, 1800);
      if (four ? st % 2 === 0 : st % 4 === 2) this.hit(t, 0.04, 0.22, 7000);
    }
    // bass
    if (st === 0 || st === 6 || st === 8 || st === 14) this.tone('triangle', hz(pitch(chord) - 24), t, len * (st === 0 ? 5 : 3), 0.5, 0.005);
    // pad: the chord, held for the bar
    if (st === 0) for (const off of [0, 2, 4]) this.tone('sine', hz(pitch(chord + off) - 12), t, len * 15, 0.1, 0.08);
    // melody
    const m = this.melody[step];
    if (m !== null && m !== undefined) this.tone(s.lead, hz(pitch(m)), t, len * 2.2, s.lead === 'sine' ? 0.22 : 0.1, 0.006);
  }
}
