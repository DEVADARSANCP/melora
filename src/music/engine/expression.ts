/**
 * Expression: dynamics, articulation and tempo shaping.
 *
 * - Each phrase swells toward bar 3 (its peak) and relaxes at the cadence.
 * - Later, more intense sections are played louder; downbeats get a light accent.
 * - Melody articulation follows the mood (detached for happy, legato for sad).
 * - The piece slows down over its final two bars (ritardando).
 * - Small deterministic velocity variation avoids a mechanical sound.
 */
import type { NoteEvent, TempoChange } from '../types';
import type { MoodProfile } from '../moods';
import type { Rng } from '../random';
import type { FormPlan } from './form';
import type { MelodyNote } from './melody';
import type { AccompNote } from './accompaniment';

const PHRASE_ARC = [0, 4, 9, -3];

const clampVelocity = (v: number) => Math.max(25, Math.min(118, Math.round(v)));

export function expressMelody(
  melody: MelodyNote[],
  form: FormPlan,
  profile: MoodProfile,
  beatsPerBar: number,
  rng: Rng,
): NoteEvent[] {
  return melody.map((note, i) => {
    const phrase = form.phrases[note.phraseIndex];
    const isLast = i === melody.length - 1;
    const onDownbeat = Math.abs(note.start % beatsPerBar) < 1e-6;
    let velocity =
      profile.dynamics.melody +
      PHRASE_ARC[note.barInPhrase] +
      phrase.intensity * 8 +
      (onDownbeat ? 4 : 0) +
      (note.duration >= 1.5 ? 2 : 0) +
      rng.int(-3, 3);
    if (isLast) velocity -= 6;
    const legato = note.cadence ? 1 : profile.melody.legato;
    return {
      pitch: note.pitch,
      start: note.start,
      duration: Math.max(0.1, note.duration * legato),
      velocity: clampVelocity(velocity),
      trackId: 'melody',
      part: 'melody',
      degree: note.degree,
    };
  });
}

export function expressAccompaniment(
  notes: AccompNote[],
  form: FormPlan,
  profile: MoodProfile,
  beatsPerBar: number,
  rng: Rng,
): NoteEvent[] {
  return notes.map((note) => {
    const bar = Math.floor(note.start / beatsPerBar);
    const phrase = form.phrases.find((p) => bar >= p.startBar && bar < p.startBar + p.bars);
    const intensity = phrase?.intensity ?? 0.3;
    const barInPhrase = phrase ? bar - phrase.startBar : 0;
    const velocity =
      profile.dynamics.accompaniment +
      note.velocityOffset +
      intensity * 6 +
      (PHRASE_ARC[barInPhrase] ?? 0) * 0.5 +
      rng.int(-2, 2);
    return {
      pitch: note.pitch,
      start: note.start,
      duration: note.duration,
      velocity: clampVelocity(velocity),
      trackId: 'accompaniment',
      part: 'accompaniment',
    };
  });
}

/** Base tempo, easing into a ritardando across the last two bars. */
export function closingTempoMap(tempo: number, totalBars: number, beatsPerBar: number): TempoChange[] {
  const map: TempoChange[] = [{ beat: 0, bpm: tempo }];
  if (totalBars >= 4) {
    map.push({ beat: (totalBars - 2) * beatsPerBar, bpm: Math.round(tempo * 0.95) });
    map.push({ beat: (totalBars - 1) * beatsPerBar, bpm: Math.round(tempo * 0.86) });
  }
  return map;
}
