/**
 * Form planning: the large-scale structure of the piece.
 *
 * Built from four-bar phrases arranged as classical periods:
 *   short  : A (antecedent → consequent)                       8 bars
 *   medium : intro · A (ant → cons) · B (contrast) · A″ (return) 17 bars
 *   long   : intro · A · B (two contrast phrases) · A′ (ant → return) 25 bars
 *
 * The antecedent ends on a half cadence (a question) and the consequent
 * answers it with an authentic cadence. The consequent opens like the
 * antecedent (a "parallel period"), which is what makes the tune memorable.
 */
import type { CompositionLength } from '../types';
import type { MoodProfile } from '../moods';
import type { Rng } from '../random';

export type PhraseRole = 'antecedent' | 'consequent' | 'contrast' | 'return';

export interface PhrasePlan {
  role: PhraseRole;
  /** Section label shown to users: A, B, A′, A″. */
  section: string;
  startBar: number;
  bars: number;
  /** One Roman-numeral string per bar. */
  progression: string[];
  cadence: 'half' | 'authentic';
  /** True for the last phrase of the piece. */
  final: boolean;
  motif: 'A' | 'B';
  /** 0–1: drives register, dynamics and how high the phrase climbs. */
  intensity: number;
}

export interface FormPlan {
  introBars: number;
  phrases: PhrasePlan[];
  totalBars: number;
}

export const PHRASE_BARS = 4;

function pickConsequent(antecedent: string[], pool: string[][], rng: Rng): string[] {
  // Parallel period: prefer a consequent that opens with the same chords.
  const sameTwo = pool.filter((c) => c[0] === antecedent[0] && c[1] === antecedent[1]);
  if (sameTwo.length) return rng.pick(sameTwo);
  const sameOne = pool.filter((c) => c[0] === antecedent[0]);
  if (sameOne.length) return rng.pick(sameOne);
  return rng.pick(pool);
}

export function planForm(profile: MoodProfile, length: CompositionLength, rng: Rng): FormPlan {
  const { antecedent: antPool, consequent: consPool, contrast: contrastPool } = profile.progressions;
  const ant = rng.pick(antPool);
  const cons = pickConsequent(ant, consPool, rng);
  const contrast1 = rng.pick(contrastPool);
  const others = contrastPool.filter((c) => c !== contrast1);
  const contrast2 = others.length ? rng.pick(others) : contrast1;

  type Spec = Omit<PhrasePlan, 'startBar' | 'bars' | 'final'>;
  let specs: Spec[];
  let introBars: number;

  const A = (role: PhraseRole, progression: string[], section: string, intensity: number): Spec => ({
    role,
    section,
    progression,
    cadence: role === 'antecedent' || role === 'contrast' ? 'half' : 'authentic',
    motif: role === 'contrast' ? 'B' : 'A',
    intensity,
  });

  if (length === 'short') {
    introBars = 0;
    specs = [A('antecedent', ant, 'A', 0.45), A('consequent', cons, 'A', 0.7)];
  } else if (length === 'medium') {
    introBars = 1;
    specs = [
      A('antecedent', ant, 'A', 0.4),
      A('consequent', cons, 'A', 0.5),
      A('contrast', contrast1, 'B', 0.75),
      A('return', cons, 'A″', 1),
    ];
  } else {
    introBars = 1;
    specs = [
      A('antecedent', ant, 'A', 0.4),
      A('consequent', cons, 'A', 0.5),
      A('contrast', contrast1, 'B', 0.7),
      A('contrast', contrast2, 'B', 0.8),
      A('antecedent', ant, 'A′', 0.6),
      A('return', cons, 'A′', 1),
    ];
  }

  const phrases: PhrasePlan[] = specs.map((s, i) => ({
    ...s,
    startBar: introBars + i * PHRASE_BARS,
    bars: PHRASE_BARS,
    final: i === specs.length - 1,
  }));

  return { introBars, phrases, totalBars: introBars + phrases.length * PHRASE_BARS };
}
