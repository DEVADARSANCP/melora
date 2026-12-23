/**
 * Talking piano: turn a recording of speech into piano notes.
 *
 * The "speaking piano" technique. Many times a second we take the spectrum of
 * the voice, measure how much energy falls on each piano key's frequency, and
 * strike the strongest keys at matching loudness. Played back quickly enough,
 * the piano reproduces the voice's formants (the resonances that make vowels
 * sound like "ee" or "oo") and its rise and fall, so you can hear the words in
 * the piano's sound.
 *
 * Pure: samples in, notes out. Works on any mono PCM at any sample rate.
 */

export interface TalkNote {
  pitch: number;
  /** Seconds. */
  start: number;
  /** Seconds. */
  duration: number;
  velocity: number;
  /** What the note is for (drawn and voiced differently). */
  role?: 'melody' | 'chord' | 'speech';
  /** The syllable this note says (melody notes, when the text is known). */
  lyric?: string;
}

export interface TalkOptions {
  /** Frames per second: how often the piano re-strikes. */
  frameRate?: number;
  /** Analysis window, seconds. */
  window?: number;
  /** Most keys struck per frame. */
  maxNotes?: number;
  lowest?: number;
  highest?: number;
  /** Frames quieter than this (dB below the loudest frame) are silence. */
  silenceDb?: number;
  /** Peaks quieter than this (dB below the frame's loudest key) are dropped. */
  peakDb?: number;
  /** Boost toward high frequencies, dB per octave (speech formants are weak up there). */
  tiltDbPerOctave?: number;
  /** Only these pitch classes may sound (snap the speech into a key). */
  pitchClasses?: number[];
  /** Hold a key across frames when it continues, instead of re-striking every frame. */
  sustain?: boolean;
  velocityRange?: [number, number];
}

const DEFAULTS: Required<Omit<TalkOptions, 'pitchClasses'>> = {
  frameRate: 16,
  window: 0.09,
  maxNotes: 10,
  lowest: 40,
  highest: 108,
  silenceDb: 42,
  peakDb: 26,
  tiltDbPerOctave: -3,
  sustain: false,
  velocityRange: [22, 112],
};

/** In-place iterative radix-2 FFT. `re` and `im` must be a power of two long. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

/** Energy (dB) on each piano key, one array per frame. */
export function keySpectrogram(
  samples: Float32Array,
  sampleRate: number,
  opts: TalkOptions = {},
): { frames: Float64Array[]; times: number[]; lowest: number } {
  const o = { ...DEFAULTS, ...opts };
  const hop = sampleRate / o.frameRate;
  const win = Math.round(o.window * sampleRate);
  let size = 1;
  while (size < win * 4) size <<= 1; // zero-pad for finer frequency sampling
  const hann = Float64Array.from({ length: win }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (win - 1)));

  // Bin range per key: half a semitone either side of its frequency.
  const keys = o.highest - o.lowest + 1;
  const ranges = Array.from({ length: keys }, (_, k) => {
    const f = midiToHz(o.lowest + k);
    const lo = Math.max(1, Math.floor((f * Math.pow(2, -1 / 24) * size) / sampleRate));
    const hi = Math.min(size / 2 - 1, Math.ceil((f * Math.pow(2, 1 / 24) * size) / sampleRate));
    return [lo, Math.max(lo, hi)] as const;
  });

  const frames: Float64Array[] = [];
  const times: number[] = [];
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  for (let center = 0; center < samples.length; center += hop) {
    re.fill(0);
    im.fill(0);
    const begin = Math.round(center - win / 2);
    for (let i = 0; i < win; i++) {
      const idx = begin + i;
      if (idx > 0 && idx < samples.length) re[i] = (samples[idx] - 0.95 * samples[idx - 1]) * hann[i];
    }
    fft(re, im);
    const energy = new Float64Array(keys);
    for (let k = 0; k < keys; k++) {
      const [lo, hi] = ranges[k];
      let peak = 0;
      for (let b = lo; b <= hi; b++) peak = Math.max(peak, re[b] * re[b] + im[b] * im[b]);
      const octavesAboveC4 = (o.lowest + k - 60) / 12;
      energy[k] = 10 * Math.log10(peak + 1e-12) + o.tiltDbPerOctave * octavesAboveC4;
    }
    frames.push(energy);
    times.push(center / sampleRate);
  }
  return { frames, times, lowest: o.lowest };
}

/** Speech samples → piano notes that speak them. */
export function speechToPiano(samples: Float32Array, sampleRate: number, opts: TalkOptions = {}): TalkNote[] {
  const o = { ...DEFAULTS, ...opts };
  const { frames, times } = keySpectrogram(samples, sampleRate, o);
  const keys = o.highest - o.lowest + 1;
  const allowed = (k: number) => !o.pitchClasses || o.pitchClasses.includes((o.lowest + k) % 12);

  // Snap: energy on a key outside the key signature moves to the nearest allowed key.
  const snapped = frames.map((frame) => {
    if (!o.pitchClasses) return frame;
    const out = new Float64Array(keys).fill(-Infinity);
    for (let k = 0; k < keys; k++) {
      let target = k;
      for (let d = 0; d <= 2 && !allowed(target); d++) {
        if (k + d < keys && allowed(k + d)) target = k + d;
        else if (k - d >= 0 && allowed(k - d)) target = k - d;
      }
      if (allowed(target)) out[target] = Math.max(out[target], frame[k]);
    }
    return out;
  });

  const loudest = Math.max(...snapped.map((f) => Math.max(...f)));
  const silence = loudest - o.silenceDb;
  const frameDur = 1 / o.frameRate;
  const [vMin, vMax] = o.velocityRange;

  const notes: TalkNote[] = [];
  const open = new Map<number, TalkNote>(); // sustained keys, by pitch
  snapped.forEach((frame, f) => {
    const frameMax = Math.max(...frame);
    const chosen = new Set<number>();
    if (frameMax > silence) {
      const peaks: { k: number; db: number }[] = [];
      for (let k = 0; k < keys; k++) {
        const db = frame[k];
        if (!Number.isFinite(db) || db < frameMax - o.peakDb || db < silence) continue;
        if ((k > 0 && frame[k - 1] > db) || (k < keys - 1 && frame[k + 1] > db)) continue;
        peaks.push({ k, db });
      }
      peaks.sort((a, b) => b.db - a.db);
      for (const { k, db } of peaks.slice(0, o.maxNotes)) {
        const pitch = o.lowest + k;
        chosen.add(pitch);
        const level = (db - silence) / (loudest - silence);
        const velocity = Math.round(vMin + (vMax - vMin) * Math.max(0, Math.min(1, level)) ** 1.3);
        const held = open.get(pitch);
        if (o.sustain && held && velocity <= held.velocity + 8) {
          held.duration += frameDur; // the key keeps sounding
          continue;
        }
        const note = { pitch, start: Math.max(0, times[f] - frameDur / 2), duration: frameDur, velocity };
        notes.push(note);
        open.set(pitch, note);
      }
    }
    for (const pitch of [...open.keys()]) if (!chosen.has(pitch)) open.delete(pitch);
  });
  return notes;
}
