/** Talking-piano notes → a standard MIDI file (one piano track, 60 BPM). */
import * as ToneMidi from '@tonejs/midi';
import type { TalkNote } from './analyze';

// @tonejs/midi ships CommonJS; under Node the named export sits on `default`.
const Midi = ToneMidi.Midi ?? (ToneMidi as unknown as { default: typeof ToneMidi }).default.Midi;

export function talkingToMidi(notes: TalkNote[], title: string): Uint8Array {
  const midi = new Midi();
  midi.header.setTempo(60);
  midi.header.name = title;
  const track = midi.addTrack();
  track.name = 'Talking piano';
  track.instrument.number = 0;
  for (const n of notes) {
    track.addNote({ midi: n.pitch, time: n.start, duration: n.duration, velocity: n.velocity / 127 });
  }
  return midi.toArray();
}
