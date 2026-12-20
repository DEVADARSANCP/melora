/**
 * MIDI export. Writes a standard MIDI file (format 1) with:
 *   - tempo map (including the closing ritardando)
 *   - time and key signatures
 *   - one track per part, General MIDI Acoustic Grand Piano
 *   - sustain pedal (CC64) on the accompaniment track
 *   - lyric events (one per spoken syllable) in speech settings
 * Positions are written in ticks, so the beat grid is exact.
 */
import * as ToneMidi from '@tonejs/midi';
import type { Composition, InstrumentId } from './types';
import { pitchClassName, prefersFlats } from './scales';

// @tonejs/midi ships an ESM build (used by Vite) and a CommonJS build (used by
// Node scripts/tests), where the class sits on `default`. Support both.
type MidiModule = typeof ToneMidi;
const Midi: MidiModule['Midi'] =
  ToneMidi.Midi ?? (ToneMidi as unknown as { default: MidiModule }).default.Midi;
type Midi = InstanceType<MidiModule['Midi']>;

const GM_PROGRAM: Record<InstrumentId, number> = { piano: 0, violin: 40 };

export function compositionToMidi(composition: Composition): Midi {
  const midi = new Midi();
  const ppq = midi.header.ppq;
  const ticks = (beats: number) => Math.round(beats * ppq);

  midi.header.name = composition.title;
  midi.header.tempos = composition.tempoMap.map((t) => ({ ticks: ticks(t.beat), bpm: t.bpm }));
  midi.header.timeSignatures = [{ ticks: 0, timeSignature: [...composition.timeSignature] }];
  midi.header.keySignatures = [
    {
      ticks: 0,
      key: pitchClassName(composition.key.tonic, prefersFlats(composition.key)),
      scale: composition.key.mode,
    },
  ];
  // Lyric events: each melody note carries the syllable it "speaks".
  midi.header.meta = composition.notes
    .filter((n) => n.part === 'melody' && n.lyric)
    .map((n) => ({ type: 'lyrics', text: n.lyric!, ticks: ticks(n.start) }));
  midi.header.update();

  composition.tracks.forEach((info, channel) => {
    const track = midi.addTrack();
    track.name = info.name;
    track.channel = channel;
    track.instrument.number = GM_PROGRAM[info.instrument];
    for (const n of composition.notes.filter((note) => note.trackId === info.id)) {
      track.addNote({
        midi: n.pitch,
        ticks: ticks(n.start),
        durationTicks: Math.max(1, ticks(n.duration)),
        velocity: n.velocity / 127,
      });
    }
    if (info.part === 'accompaniment') {
      for (const p of composition.pedal) {
        track.addCC({ number: 64, value: 1, ticks: ticks(p.start) });
        track.addCC({ number: 64, value: 0, ticks: ticks(p.end) });
      }
    }
  });

  return midi;
}

export function exportMidiBytes(composition: Composition): Uint8Array {
  return compositionToMidi(composition).toArray();
}

/** Browser helper: triggers a .mid download. */
export function downloadMidi(composition: Composition): void {
  const bytes = exportMidiBytes(composition);
  const blob = new Blob([bytes as BlobPart], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${composition.title.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'melora'}.mid`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
