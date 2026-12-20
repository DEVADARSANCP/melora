/**
 * Mood profiles.
 *
 * A mood does not map to one key or one scale. It shifts ranges and
 * vocabularies: tempo band, mode, harmonic colour (7ths, borrowed chords),
 * rhythmic density, register, leap tolerance, articulation and accompaniment
 * texture. The engine then makes concrete choices inside those ranges.
 *
 * Progressions are four-bar phrases written in Roman numerals, one string per
 * bar ("ii V7" = two chords in that bar). By convention:
 *   antecedent → ends on V   (half cadence: the musical "question")
 *   consequent → ends on I   (authentic cadence: the "answer"), with V in bar 3
 *   contrast   → ends on V   (prepares the return of the main theme)
 */
import type { Mode, Mood } from './types';
import type { Density } from './rhythm';

export type AccompanimentPattern = 'alberti' | 'arpeggio' | 'block' | 'pulse' | 'waltz' | 'sweep' | 'anthem';
export type ContourShape = 'arch' | 'rise' | 'fall' | 'wave' | 'valley';

export interface MoodProfile {
  id: Mood;
  label: string;
  mode: Mode;
  /** Candidate tonic pitch classes. */
  tonics: number[];
  tempo: [number, number];
  /** [beatsPerBar, weight] */
  meters: [number, number][];
  progressions: {
    antecedent: string[][];
    consequent: string[][];
    contrast: string[][];
  };
  melody: {
    density: [Density, number][];
    /** MIDI pitch the melody gravitates around. */
    center: number;
    range: [number, number];
    /** 0–1: how often motifs open with a leap. */
    leapiness: number;
    /** Fraction of written duration that sounds (1 = fully legato). */
    legato: number;
    /** Allow 7ths/9ths of the chord on strong beats (colour tones). */
    colorTones: boolean;
    contours: ContourShape[];
    /** Opening leap sizes in scale steps (default 3–4: a 4th or 5th). */
    openingLeaps?: number[];
    /** Double the melody an octave below in the climactic phrases. */
    octaveClimax?: boolean;
  };
  accompaniment: {
    patterns4: AccompanimentPattern[];
    patterns3: AccompanimentPattern[];
    /** Texture for the climactic phrases (contrast and return), if different. */
    climax?: AccompanimentPattern;
  };
  dynamics: { melody: number; accompaniment: number };
  /** Plain-language summary used in the composition description. */
  character: string;
}

export const MOODS: Record<Mood, MoodProfile> = {
  happy: {
    id: 'happy',
    label: 'Happy',
    mode: 'major',
    tonics: [0, 2, 5, 7, 10, 3],
    tempo: [108, 126],
    meters: [
      [4, 3],
      [3, 1],
    ],
    progressions: {
      antecedent: [
        ['I', 'vi', 'ii', 'V'],
        ['I', 'IV', 'ii', 'V'],
        ['I', 'V', 'IV', 'V'],
        ['I', 'IV', 'I', 'V'],
      ],
      consequent: [
        ['I', 'vi', 'ii V7', 'I'],
        ['I', 'IV', 'ii V7', 'I'],
        ['I', 'V', 'IV V7', 'I'],
        ['I', 'IV', 'I V7', 'I'],
      ],
      contrast: [
        ['IV', 'I', 'ii', 'V'],
        ['vi', 'IV', 'ii', 'V7'],
        ['IV', 'V', 'iii vi', 'ii V'],
      ],
    },
    melody: {
      density: [
        ['low', 1],
        ['mid', 3],
        ['high', 2],
      ],
      center: 71,
      range: [62, 84],
      leapiness: 0.35,
      legato: 0.85,
      colorTones: false,
      contours: ['arch', 'rise', 'wave'],
    },
    accompaniment: { patterns4: ['alberti', 'pulse'], patterns3: ['waltz'] },
    dynamics: { melody: 86, accompaniment: 60 },
    character: 'bright major harmony, lively tempo, bouncy Alberti or pulsing accompaniment',
  },
  sad: {
    id: 'sad',
    label: 'Sad',
    mode: 'minor',
    tonics: [9, 2, 4, 0, 7],
    tempo: [62, 76],
    meters: [
      [4, 2],
      [3, 2],
    ],
    progressions: {
      antecedent: [
        ['i', 'iv', 'i', 'V'],
        ['i', 'VI', 'iv', 'V'],
        ['i', 'VII', 'VI', 'V'],
        ['i', 'iv', 'VII', 'V'],
      ],
      consequent: [
        ['i', 'iv', 'V7', 'i'],
        ['i', 'VI', 'iv V7', 'i'],
        ['i', 'VII', 'VI V7', 'i'],
        ['i', 'iv', 'i V7', 'i'],
      ],
      contrast: [
        ['VI', 'III', 'iv', 'V'],
        ['iv', 'i', 'VI', 'V'],
        ['III', 'VII', 'VI', 'V'],
      ],
    },
    melody: {
      density: [
        ['low', 3],
        ['mid', 3],
        ['high', 0.5],
      ],
      center: 69,
      range: [60, 79],
      leapiness: 0.3,
      legato: 0.97,
      colorTones: false,
      contours: ['fall', 'arch', 'valley'],
    },
    accompaniment: { patterns4: ['arpeggio', 'block'], patterns3: ['arpeggio'] },
    dynamics: { melody: 66, accompaniment: 48 },
    character: 'minor key with a raised leading tone at cadences, slow tempo, falling lines over sustained arpeggios',
  },
  nostalgic: {
    id: 'nostalgic',
    label: 'Nostalgic',
    mode: 'major',
    tonics: [5, 7, 10, 3, 2],
    tempo: [76, 90],
    meters: [
      [4, 2],
      [3, 2],
    ],
    progressions: {
      antecedent: [
        ['I', 'iii', 'IV', 'V'],
        ['Imaj7', 'vi7', 'ii7', 'V'],
        ['I', 'vi', 'IV', 'V'],
        ['I', 'iii7', 'vi7', 'V'],
      ],
      consequent: [
        ['I', 'iii', 'IV V7', 'I'],
        ['Imaj7', 'vi7', 'ii7 V7', 'Imaj7'],
        ['I', 'vi', 'IV V7', 'I'],
        ['I', 'iv', 'ii7 V7', 'I'],
      ],
      contrast: [
        ['vi', 'iii', 'IV', 'V'],
        ['IV', 'iv', 'I', 'V'],
        ['vi7', 'ii7', 'IVmaj7', 'V'],
      ],
    },
    melody: {
      density: [
        ['low', 2],
        ['mid', 3],
        ['high', 1],
      ],
      center: 69,
      range: [60, 79],
      leapiness: 0.4,
      legato: 0.95,
      colorTones: true,
      contours: ['fall', 'arch', 'valley'],
    },
    accompaniment: { patterns4: ['arpeggio'], patterns3: ['waltz', 'arpeggio'] },
    dynamics: { melody: 70, accompaniment: 52 },
    character: 'major key softened by 7th chords and a borrowed minor iv, moderate tempo, flowing arpeggios',
  },
  romantic: {
    id: 'romantic',
    label: 'Romantic',
    mode: 'major',
    tonics: [3, 8, 5, 2, 10],
    tempo: [70, 84],
    meters: [
      [3, 3],
      [4, 2],
    ],
    progressions: {
      antecedent: [
        ['I', 'vi', 'ii7', 'V'],
        ['I', 'iii', 'vi', 'V'],
        ['Imaj7', 'IV', 'ii7', 'V'],
        ['I', 'III7', 'vi', 'V'],
      ],
      consequent: [
        ['I', 'vi', 'ii7 V7', 'I'],
        ['I', 'III7', 'vi V7', 'I'],
        ['Imaj7', 'IV', 'ii7 V7', 'I'],
        ['I', 'iii', 'IV V7', 'I'],
      ],
      contrast: [
        ['IV', 'III7', 'vi', 'V'],
        ['vi', 'iii', 'IV', 'V'],
        ['ii7', 'V7', 'iii vi', 'ii7 V'],
      ],
    },
    melody: {
      density: [
        ['low', 2],
        ['mid', 3],
        ['high', 1],
      ],
      center: 70,
      range: [60, 81],
      leapiness: 0.55,
      legato: 0.98,
      colorTones: true,
      contours: ['fall', 'arch'],
    },
    accompaniment: { patterns4: ['arpeggio'], patterns3: ['arpeggio', 'waltz'] },
    dynamics: { melody: 72, accompaniment: 52 },
    character: 'warm major harmony with secondary dominants, lilting tempo, yearning upward leaps that resolve by step',
  },
  dreamy: {
    id: 'dreamy',
    label: 'Dreamy',
    mode: 'major',
    tonics: [2, 4, 9, 0, 5],
    tempo: [64, 76],
    meters: [
      [4, 3],
      [3, 1],
    ],
    progressions: {
      antecedent: [
        ['Imaj7', 'II', 'Imaj7', 'V'],
        ['Imaj7', 'IVmaj7', 'vi7', 'Vsus4 V'],
        ['Imaj7', 'II', 'IVmaj7', 'V'],
      ],
      consequent: [
        ['Imaj7', 'II', 'IVmaj7 V', 'Imaj7'],
        ['Imaj7', 'IVmaj7', 'ii7 V', 'Imaj7'],
        ['Imaj7', 'II', 'ii7 V', 'Imaj7'],
      ],
      contrast: [
        ['IVmaj7', 'iii7', 'vi7', 'Vsus4 V'],
        ['vi7', 'II', 'IVmaj7', 'V'],
      ],
    },
    melody: {
      density: [
        ['low', 3],
        ['mid', 2],
        ['high', 0.3],
      ],
      center: 74,
      range: [64, 84],
      leapiness: 0.45,
      legato: 0.98,
      colorTones: true,
      contours: ['rise', 'arch', 'wave'],
    },
    accompaniment: { patterns4: ['arpeggio'], patterns3: ['arpeggio'] },
    dynamics: { melody: 60, accompaniment: 44 },
    character: 'major-7th harmony with a Lydian-coloured II chord, slow tempo, high register and pedalled arpeggios',
  },
  hopeful: {
    id: 'hopeful',
    label: 'Hopeful',
    mode: 'major',
    tonics: [7, 2, 9, 4, 0, 5],
    tempo: [90, 104],
    meters: [
      [4, 4],
      [3, 1],
    ],
    progressions: {
      antecedent: [
        ['I', 'IV', 'vi', 'V'],
        ['vi', 'IV', 'I', 'V'],
        ['IV', 'I', 'ii', 'V'],
        ['I', 'V', 'vi', 'V'],
      ],
      consequent: [
        ['I', 'IV', 'ii V7', 'I'],
        ['vi', 'IV', 'Vsus4 V', 'I'],
        ['I', 'V', 'IV V', 'I'],
        ['IV', 'I', 'ii V7', 'I'],
      ],
      contrast: [
        ['IV', 'V', 'vi', 'V'],
        ['ii', 'IV', 'vi', 'V'],
        ['vi', 'V', 'IV', 'V'],
      ],
    },
    melody: {
      density: [
        ['low', 1],
        ['mid', 3],
        ['high', 1.5],
      ],
      center: 71,
      range: [62, 84],
      leapiness: 0.35,
      legato: 0.9,
      colorTones: false,
      contours: ['rise', 'arch'],
    },
    accompaniment: { patterns4: ['pulse', 'arpeggio'], patterns3: ['arpeggio'] },
    dynamics: { melody: 78, accompaniment: 56 },
    character: 'major key with rising IV–V–vi motion, steady pulse, melodies that climb towards their peak',
  },
  epic: {
    id: 'epic',
    label: 'Epic',
    mode: 'major',
    tonics: [10, 3, 0, 5, 2],
    tempo: [66, 78],
    meters: [
      [4, 5],
      [3, 1],
    ],
    progressions: {
      antecedent: [
        ['I', 'IV', 'I', 'V'],
        ['I', 'bVII', 'IV', 'V'],
        ['I', 'IV', 'vi', 'Vsus4 V'],
        ['I', 'V', 'IV', 'V'],
      ],
      consequent: [
        ['I', 'IV', 'I V', 'I'],
        ['I', 'bVII', 'IV V', 'I'],
        ['I', 'IV', 'ii Vsus4', 'I'],
        ['I', 'V', 'IV V', 'I'],
      ],
      contrast: [
        ['IV', 'I', 'bVI', 'V'],
        ['vi', 'IV', 'bVII', 'V'],
        ['IV', 'bVI', 'bVII', 'Vsus4 V'],
      ],
    },
    melody: {
      density: [
        ['low', 3],
        ['mid', 2],
        ['high', 0.2],
      ],
      center: 70,
      range: [60, 82],
      leapiness: 0.85,
      legato: 0.97,
      colorTones: false,
      contours: ['rise', 'arch'],
      openingLeaps: [4, 5, 7],
      octaveClimax: true,
    },
    accompaniment: { patterns4: ['sweep'], patterns3: ['sweep'], climax: 'anthem' },
    dynamics: { melody: 74, accompaniment: 54 },
    character:
      'broad major-key hymn with grand ♭VII and ♭VI colour chords, slow tempo, a melody that opens with wide leaps of wonder, sweeping broken chords that grow into octave-doubled climaxes',
  },
};

export const MOOD_LIST: Mood[] = ['happy', 'sad', 'nostalgic', 'romantic', 'dreamy', 'hopeful', 'epic'];
