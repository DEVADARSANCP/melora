/**
 * Roman-numeral chord parsing.
 *
 * Numerals are relative to the key's own scale: in A minor, "VI" is F major
 * and "V" (upper case) is E major, the dominant with the raised leading tone.
 * Accidentals shift the root: "bVI" in C major is A♭ major (borrowed chord).
 *
 * Every chord tone remembers which scale DEGREE it spells (root, 3rd, 5th, 7th).
 * This is what lets the melody follow the harmony: over E major in A minor,
 * degree 6 (G) is played as G♯, because the chord spells that degree as G♯.
 */
import type { Key } from './types';
import { MODE_INTERVALS, mod7, pc, pitchClassName, prefersFlats } from './scales';

export interface ChordTone {
  pitchClass: number;
  /** Scale degree (0–6) this tone spells. */
  degree: number;
  /** Role in the chord. */
  role: 'root' | 'third' | 'fifth' | 'seventh' | 'ninth' | 'sus';
}

export interface Chord {
  roman: string;
  name: string;
  rootPc: number;
  rootDegree: number;
  tones: ChordTone[];
  /** Pitch classes of root, 3rd (or sus tone) and 5th: the stable tones. */
  triadPcs: number[];
  /** All pitch classes, including 7ths / 9ths. */
  pcs: number[];
  /** True for dominant-function chords (V, V7, viio). */
  dominant: boolean;
}

const NUMERALS = ['VII', 'VI', 'IV', 'V', 'III', 'II', 'I'] as const;
const NUMERAL_DEGREE: Record<string, number> = { I: 0, II: 1, III: 2, IV: 3, V: 4, VI: 5, VII: 6 };

const ROMAN_RE = /^(b|#)?(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(o|\+)?(maj7|7|sus4|sus2|add9)?$/;

export function parseRoman(symbol: string, key: Key): Chord {
  const m = ROMAN_RE.exec(symbol);
  if (!m) throw new Error(`Cannot parse chord symbol "${symbol}"`);
  const [, accidental, numeral, modifier, suffix] = m;
  const upper = numeral.toUpperCase();
  if (!NUMERALS.includes(upper as (typeof NUMERALS)[number])) throw new Error(`Bad numeral ${numeral}`);

  const rootDegree = NUMERAL_DEGREE[upper];
  const shift = accidental === 'b' ? -1 : accidental === '#' ? 1 : 0;
  const rootPc = pc(key.tonic + MODE_INTERVALS[key.mode][rootDegree] + shift);
  const isUpper = numeral === upper;

  let third = isUpper ? 4 : 3;
  let fifth = 7;
  if (modifier === 'o') {
    third = 3;
    fifth = 6;
  } else if (modifier === '+') {
    third = 4;
    fifth = 8;
  }

  const tones: ChordTone[] = [{ pitchClass: rootPc, degree: rootDegree, role: 'root' }];
  if (suffix === 'sus4') tones.push({ pitchClass: pc(rootPc + 5), degree: mod7(rootDegree + 3), role: 'sus' });
  else if (suffix === 'sus2') tones.push({ pitchClass: pc(rootPc + 2), degree: mod7(rootDegree + 1), role: 'sus' });
  else tones.push({ pitchClass: pc(rootPc + third), degree: mod7(rootDegree + 2), role: 'third' });
  tones.push({ pitchClass: pc(rootPc + fifth), degree: mod7(rootDegree + 4), role: 'fifth' });

  let nameSuffix = '';
  const minorTriad = third === 3 && fifth === 7;
  const dimTriad = modifier === 'o';
  if (suffix === '7') {
    const seventh = dimTriad ? 9 : 10;
    tones.push({ pitchClass: pc(rootPc + seventh), degree: mod7(rootDegree + 6), role: 'seventh' });
    nameSuffix = dimTriad ? 'dim7' : minorTriad ? 'm7' : '7';
  } else if (suffix === 'maj7') {
    tones.push({ pitchClass: pc(rootPc + 11), degree: mod7(rootDegree + 6), role: 'seventh' });
    nameSuffix = minorTriad ? 'm(maj7)' : 'maj7';
  } else if (suffix === 'add9') {
    tones.push({ pitchClass: pc(rootPc + 2), degree: mod7(rootDegree + 1), role: 'ninth' });
    nameSuffix = minorTriad ? 'm(add9)' : 'add9';
  } else if (suffix === 'sus4' || suffix === 'sus2') {
    nameSuffix = suffix;
  } else {
    nameSuffix = dimTriad ? 'dim' : modifier === '+' ? 'aug' : minorTriad ? 'm' : '';
  }

  const flats = prefersFlats(key) || shift < 0;
  const pcs = tones.map((t) => t.pitchClass);
  return {
    roman: symbol,
    name: `${pitchClassName(rootPc, flats)}${nameSuffix}`,
    rootPc,
    rootDegree,
    tones,
    triadPcs: pcs.slice(0, 3),
    pcs,
    dominant: rootDegree === 4 && isUpper && !accidental,
  };
}
