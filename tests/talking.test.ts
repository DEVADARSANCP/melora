import { describe, expect, it } from 'vitest';
import { speechToPiano } from '../src/music/talking/analyze';
import { talkbox } from '../src/music/talking/talkbox';

const RATE = 22050;
const tone = (hzs: number[], seconds: number, startSilence = 0) => {
  const out = new Float32Array(Math.round((seconds + startSilence) * RATE));
  for (let i = Math.round(startSilence * RATE); i < out.length; i++) {
    out[i] = hzs.reduce((s, hz) => s + Math.sin((2 * Math.PI * hz * i) / RATE), 0) * 0.3;
  }
  return out;
};

describe('talking piano', () => {
  it('strikes the key that matches a pure tone', () => {
    const notes = speechToPiano(tone([440], 1), RATE);
    expect(notes.length).toBeGreaterThan(0);
    const loudest = notes.reduce((a, b) => (b.velocity > a.velocity ? b : a));
    expect(loudest.pitch).toBe(69);
  });

  it('finds every partial of a chord', () => {
    const notes = speechToPiano(tone([261.63, 329.63, 392], 1), RATE);
    const pitches = new Set(notes.map((n) => n.pitch));
    for (const p of [60, 64, 67]) expect(pitches.has(p)).toBe(true);
  });

  it('stays silent where the voice is silent', () => {
    const notes = speechToPiano(tone([440], 1, 1), RATE);
    expect(notes.every((n) => n.start >= 0.9)).toBe(true);
  });

  it('re-strikes over time, or sustains when asked', () => {
    const struck = speechToPiano(tone([440], 1), RATE, { frameRate: 16 }).filter((n) => n.pitch === 69);
    const held = speechToPiano(tone([440], 1), RATE, { frameRate: 16, sustain: true }).filter((n) => n.pitch === 69);
    expect(struck.length).toBeGreaterThan(10);
    expect(held.length).toBeLessThan(4);
    expect(Math.max(...held.map((n) => n.duration))).toBeGreaterThan(0.5);
  });

  it('snaps into a key: only allowed pitch classes sound', () => {
    const cMajor = [0, 2, 4, 5, 7, 9, 11];
    const notes = speechToPiano(tone([466.16, 277.18], 1), RATE, { pitchClasses: cMajor }); // B♭4 and C♯4
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((n) => cMajor.includes(n.pitch % 12))).toBe(true);
  });
});

describe('talk box', () => {
  const rate = 22050;
  const n = rate; // one second
  // Carrier: a rich, steady tone (all harmonics of 110 Hz up to 5 kHz).
  const carrier = new Float32Array(n);
  for (let h = 1; h * 110 < 5000; h++) for (let i = 0; i < n; i++) carrier[i] += Math.sin((2 * Math.PI * 110 * h * i) / rate) / 20;
  // "Voice": a 1.5 kHz resonance during the first half only, then silence.
  const voice = new Float32Array(n);
  for (let i = 0; i < n / 2; i++) voice[i] = Math.sin((2 * Math.PI * 1500 * i) / rate) * 0.3;

  const energy = (x: Float32Array, from: number, to: number) => {
    let e = 0;
    for (let i = from; i < to; i++) e += x[i] * x[i];
    return e / (to - from);
  };
  const out = talkbox(voice, carrier, rate);

  it('is silent where the voice is silent', () => {
    expect(energy(out, Math.round(n * 0.6), n)).toBeLessThan(energy(out, 0, Math.round(n * 0.4)) * 1e-3);
  });

  it('keeps the instrument’s pitches, shaped toward the voice’s resonance', () => {
    // Correlate the output's first half with the carrier harmonics nearest 1.5 kHz vs far away (330 Hz).
    const amp = (hz: number) => {
      let re = 0;
      let im = 0;
      for (let i = 0; i < n / 2; i++) {
        re += out[i] * Math.cos((2 * Math.PI * hz * i) / rate);
        im += out[i] * Math.sin((2 * Math.PI * hz * i) / rate);
      }
      return Math.hypot(re, im);
    };
    expect(amp(1540)).toBeGreaterThan(amp(330) * 10); // 1540 Hz = 14th harmonic of 110 Hz
  });
});
