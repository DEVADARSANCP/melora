/**
 * Core musical data model for Melora.
 *
 * Everything is measured in BEATS (quarter notes), not seconds, so a
 * composition is tempo-independent: playback, the piano roll and MIDI export
 * all convert beats → time using `tempo` and `tempoMap`.
 */

export type Mood = 'happy' | 'sad' | 'nostalgic' | 'romantic' | 'dreamy' | 'hopeful' | 'epic';

export type Mode = 'major' | 'minor';

/** Instruments the data model understands. Only piano is rendered in the MVP. */
export type InstrumentId = 'piano' | 'violin';

/** 'doubling' = the melody doubled an octave below (right hand, climaxes). */
export type PartId = 'melody' | 'accompaniment' | 'doubling';

export type CompositionLength = 'short' | 'medium' | 'long';

export interface Key {
  /** Pitch class of the tonic, 0 = C … 11 = B. */
  tonic: number;
  mode: Mode;
}

export interface NoteEvent {
  /** MIDI note number (60 = middle C). */
  pitch: number;
  /** Start position in beats from the beginning of the piece. */
  start: number;
  /** Duration in beats. */
  duration: number;
  /** MIDI velocity, 1–127. */
  velocity: number;
  /** Track this note belongs to (see Composition.tracks). */
  trackId: string;
  part: PartId;
  /** Diatonic scale degree (0 = tonic, 7 = tonic an octave up), melody notes only. */
  degree?: number;
  /** The syllable this note "speaks" (speech setting), e.g. "miss". */
  lyric?: string;
  /** The whole word the syllable belongs to. */
  word?: string;
}

/**
 * speech  the instrument "says" the message: one note per syllable, following
 *         the rhythm, stress and intonation of the spoken words
 * theme   an instrumental piece in the mood (motif-based, no word setting)
 */
export type CompositionSetting = 'speech' | 'theme';

export interface ChordEvent {
  start: number;
  duration: number;
  /** Roman-numeral symbol relative to the key, e.g. "ii7", "V7", "bVI". */
  roman: string;
  /** Concrete chord name, e.g. "Dm7", "G7", "Ab". */
  name: string;
}

export interface SectionInfo {
  /** "Intro", "A", "B", "A′" … */
  label: string;
  /** Phrase role, e.g. "antecedent", "consequent". */
  role: string;
  startBar: number;
  bars: number;
  cadence?: 'half' | 'authentic';
}

export interface TrackInfo {
  id: string;
  name: string;
  instrument: InstrumentId;
  part: PartId;
}

export interface TempoChange {
  /** Beat at which the tempo takes effect. */
  beat: number;
  bpm: number;
}

export interface PedalEvent {
  start: number;
  end: number;
}

export interface Composition {
  title: string;
  setting: CompositionSetting;
  mood: Mood;
  /** Seed derived from the input; same input → same composition. */
  seed: number;
  /** Base tempo in BPM. */
  tempo: number;
  /** Tempo changes after the start (e.g. a closing ritardando). Always begins at beat 0. */
  tempoMap: TempoChange[];
  timeSignature: [number, number];
  key: Key;
  /** Human-readable key, e.g. "D minor". */
  keyName: string;
  /** Pitch classes of the scale. */
  scale: number[];
  bars: number;
  /** Total length in beats. */
  lengthBeats: number;
  sections: SectionInfo[];
  chords: ChordEvent[];
  tracks: TrackInfo[];
  notes: NoteEvent[];
  pedal: PedalEvent[];
  /** How the input was interpreted, for transparency in the UI. */
  interpretation: {
    text: string;
    focusWord: string | null;
    syllables: number;
    suggestedMood: Mood;
    occasion: string | null;
  };
  /** Short plain-language description of the musical choices. */
  description: string;
}
