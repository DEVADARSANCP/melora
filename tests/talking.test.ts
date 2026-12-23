import { describe, expect, it } from 'vitest';
import { speechToPiano } from '../src/music/talking/analyze';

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
