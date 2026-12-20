import { describe, expect, it } from 'vitest';
import * as ToneMidi from '@tonejs/midi';
import { compose, exportMidiBytes } from '../src/music';

type MidiModule = typeof ToneMidi;
const Midi: MidiModule['Midi'] = ToneMidi.Midi ?? (ToneMidi as unknown as { default: MidiModule }).default.Midi;

describe('MIDI export', () => {
  const c = compose({ text: 'Happy Birthday, Maya', mood: 'nostalgic', length: 'medium', setting: 'theme' });
  const bytes = exportMidiBytes(c);
  const parsed = new Midi(bytes);

  it('writes a valid Standard MIDI File', () => {
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    expect(parsed.tracks.length).toBe(2);
  });

  it('round-trips every note with exact timing', () => {
    const ppq = parsed.header.ppq;
    const written = parsed.tracks.flatMap((t) => t.notes).length;
    expect(written).toBe(c.notes.length);
    const melody = c.notes.filter((n) => n.part === 'melody');
    const track = parsed.tracks[0].notes;
    melody.forEach((n, i) => {
      expect(track[i].midi).toBe(n.pitch);
      expect(track[i].ticks).toBe(Math.round(n.start * ppq));
    });
  });

  it('carries tempo map, time signature and key signature', () => {
    expect(Math.round(parsed.header.tempos[0].bpm)).toBe(c.tempo);
    expect(parsed.header.tempos.length).toBe(c.tempoMap.length);
    expect(parsed.header.timeSignatures[0].timeSignature).toEqual(c.timeSignature);
    expect(parsed.header.keySignatures[0].scale).toBe(c.key.mode);
  });

  it('writes one lyric event per spoken syllable', () => {
    const speech = compose({ text: 'Hey, I miss you.', mood: 'sad' });
    const back = new Midi(exportMidiBytes(speech));
    const lyrics = back.header.meta.filter((m) => m.type === 'lyrics').map((m) => m.text);
    expect(lyrics).toEqual(['Hey', 'I', 'miss', 'you']);
  });

  it('writes sustain pedal events on the accompaniment track', () => {
    const pedal = parsed.tracks[1].controlChanges[64] ?? [];
    expect(pedal.length).toBe(c.pedal.length * 2);
  });
});
