import { describe, expect, it } from 'vitest';
import { findSyllables, trackVoice, voiceMelody } from '../src/music/talking/melody';

const RATE = 22050;
/** A fake "voice": voiced bursts (a buzzy tone with harmonics) at given pitches, separated by silence. */
function bursts(pitches: number[], length = 0.25, gap = 0.12): Float32Array {
  const out = new Float32Array(Math.round(pitches.length * (length + gap) * RATE + RATE * 0.2));
  pitches.forEach((hz, b) => {
    const start = Math.round((0.1 + b * (length + gap)) * RATE);
    for (let i = 0; i < length * RATE; i++) {
      const env = Math.sin((Math.PI * i) / (length * RATE));
      let v = 0;
      for (let h = 1; h <= 8; h++) v += Math.sin((2 * Math.PI * hz * h * i) / RATE) / h;
      out[start + i] = 0.2 * env * v;
    }
  });
  return out;
}

describe('melody that follows the words', () => {
  const pitches = [180, 220, 200, 160, 140];
  const voice = bursts(pitches);

  it('tracks the voice pitch', () => {
    const frames = trackVoice(voice, RATE).filter((f) => f.f0 !== null);
    expect(frames.length).toBeGreaterThan(20);
    const near = (hz: number) => frames.some((f) => Math.abs(f.f0! - hz) / hz < 0.03);
    for (const hz of pitches) expect(near(hz)).toBe(true);
  });

  it('finds one syllable per voiced burst', () => {
    expect(findSyllables(trackVoice(voice, RATE))).toHaveLength(pitches.length);
  });

  it('fits the syllables to the known count of the text', () => {
    const frames = trackVoice(voice, RATE);
    expect(findSyllables(frames, 7)).toHaveLength(7);
    expect(findSyllables(frames, 3)).toHaveLength(3);
  });

  it('writes one note per syllable, in the key, rising and falling with the voice', () => {
    const lyrics = ['one', 'two', 'three', 'four', 'five'];
    const notes = voiceMelody(voice, RATE, { key: { tonic: 2, mode: 'major' }, lyrics });
    expect(notes.map((n) => n.lyric)).toEqual(lyrics);
    const dMajor = [2, 4, 6, 7, 9, 11, 1];
    expect(notes.every((n) => dMajor.includes(n.pitch % 12))).toBe(true);
    // 220 Hz is the highest spoken syllable, 140 Hz the lowest.
    expect(notes[1].pitch).toBe(Math.max(...notes.map((n) => n.pitch)));
    expect(notes[4].pitch).toBe(Math.min(...notes.map((n) => n.pitch)));
    for (let i = 1; i < notes.length; i++) expect(notes[i].start).toBeGreaterThan(notes[i - 1].start);
  });
});
