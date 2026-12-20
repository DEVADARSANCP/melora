/**
 * Speech rhythm → musical rhythm.
 *
 * English is stress-timed: stressed syllables fall at roughly even intervals
 * and the unstressed ones are squeezed in between. So:
 *   - every stressed syllable starts a beat (a "foot")
 *   - the weak syllables after it share that beat (8ths / 16ths)
 *   - weak syllables before the first stress become pickup notes
 *   - the phrase's main accent (nuclear stress) is placed on a strong beat
 *   - the last syllable of a phrase is lengthened, as in speech
 *   - punctuation becomes breathing space: short after a comma, longer after a sentence
 *
 * Every syllable gets exactly one note: nothing is added or repeated.
 */
import type { SpokenPhrase, Syllable } from './prosody';

export interface TimedSyllable {
  syllable: Syllable;
  phraseIndex: number;
  start: number;
  duration: number;
}

export interface TimedPhrase {
  phrase: SpokenPhrase;
  index: number;
  notes: TimedSyllable[];
  /** Beat of the nuclear (main) accent; always a strong beat. */
  nuclearBeat: number;
}

export interface RhythmPlan {
  phrases: TimedPhrase[];
  introBars: number;
  totalBars: number;
}

export interface RhythmStyle {
  /** Dotted "long-short" pairs instead of even 8ths (lilting moods). */
  lilt: boolean;
}

/** Durations (beats) for a foot of n syllables, starting with the stressed one. Always whole beats in total. */
function footDurations(n: number, style: RhythmStyle): number[] {
  switch (n) {
    case 1:
      return [1];
    case 2:
      return style.lilt ? [0.75, 0.25] : [0.5, 0.5];
    case 3:
      return [0.5, 0.25, 0.25];
    case 4:
      return [0.5, 0.5, 0.5, 0.5];
    case 5:
      return [0.5, 0.5, 0.5, 0.25, 0.25];
    default: {
      const durations = [0.5, ...Array.from({ length: n - 1 }, () => 0.25)];
      const total = durations.reduce((a, b) => a + b, 0);
      durations[0] += Math.ceil(total) - total;
      return durations;
    }
  }
}

/** Pickup notes before the first stress. */
function anacrusisDurations(n: number): number[] {
  if (n === 0) return [];
  if (n <= 2) return Array.from({ length: n }, () => 0.5);
  return Array.from({ length: n }, () => 0.25);
}

interface LocalPhrase {
  phrase: SpokenPhrase;
  /** Positions relative to the first stressed syllable (pickups are negative). */
  starts: number[];
  durations: number[];
  nuclearLocal: number;
  anacrusis: number;
}

function layoutPhrase(phrase: SpokenPhrase, style: RhythmStyle): LocalPhrase {
  const syl = phrase.syllables;
  // Foot heads: primary stresses, plus secondary stresses far enough from the previous head.
  const heads: number[] = [];
  syl.forEach((s, i) => {
    const prev = heads[heads.length - 1];
    if (s.stress === 1 || (s.stress === 2 && prev !== undefined && i - prev >= 3)) heads.push(i);
  });

  const starts: number[] = new Array(syl.length).fill(0);
  const durations: number[] = new Array(syl.length).fill(0);

  const pickup = anacrusisDurations(heads[0]);
  const anacrusis = pickup.reduce((a, b) => a + b, 0);
  let t = -anacrusis;
  pickup.forEach((d, i) => {
    starts[i] = t;
    durations[i] = d;
    t += d;
  });

  t = 0;
  heads.forEach((head, k) => {
    const end = k + 1 < heads.length ? heads[k + 1] : syl.length;
    const foot = footDurations(end - head, style);
    // The key word of the phrase sings longer.
    if (syl[head].nuclear && foot.length <= 2) foot[0] += 1;
    foot.forEach((d, i) => {
      starts[head + i] = t;
      durations[head + i] = d;
      t += d;
    });
  });

  const nuclearIndex = syl.findIndex((s) => s.nuclear);
  return { phrase, starts, durations, nuclearLocal: starts[nuclearIndex], anacrusis };
}

export function setSpeechRhythm(phrases: SpokenPhrase[], beatsPerBar: number, style: RhythmStyle): RhythmPlan {
  const introBars = 1;
  const placed: TimedPhrase[] = [];
  // Earliest beat the next phrase's first note may start.
  let cursor = 0.5;

  phrases.forEach((phrase, index) => {
    const local = layoutPhrase(phrase, style);
    // Place the phrase so its main accent lands on a strong beat (the downbeat,
    // or beat 3 in 4/4), as early as possible.
    const strongStep = beatsPerBar === 4 ? 2 : beatsPerBar;
    const minHead = Math.max(cursor + local.anacrusis, introBars * beatsPerBar);
    let offset = Math.ceil((minHead + local.nuclearLocal) / strongStep) * strongStep - local.nuclearLocal;
    while (offset < minHead) offset += strongStep;

    const notes: TimedSyllable[] = phrase.syllables.map((syllable, i) => ({
      syllable,
      phraseIndex: index,
      start: offset + local.starts[i],
      duration: local.durations[i],
    }));

    // Final lengthening: sentences close on a long note, commas on a shorter one.
    const last = notes[notes.length - 1];
    const minFinal = phrase.endsSentence ? 2 : 1;
    last.duration = Math.max(last.duration, minFinal);
    cursor = last.start + last.duration + (phrase.endsSentence ? 0.5 : 0.25);

    placed.push({ phrase, index, notes, nuclearBeat: offset + local.nuclearLocal });
  });

  // Let each phrase's last note ring until shortly before the next phrase (or the bar line).
  placed.forEach((p, i) => {
    const last = p.notes[p.notes.length - 1];
    const next = placed[i + 1];
    if (next) {
      const nextStart = next.notes[0].start;
      const barEnd = Math.ceil((last.start + last.duration) / beatsPerBar) * beatsPerBar;
      const limit = p.phrase.endsSentence ? Math.min(barEnd, nextStart - 0.5) : nextStart - 0.25;
      last.duration = Math.max(last.duration, limit - last.start);
    }
  });

  // The final note rings through the end of its bar plus one closing bar.
  const finalNote = placed[placed.length - 1].notes[placed[placed.length - 1].notes.length - 1];
  const finalBar = Math.floor(finalNote.start / beatsPerBar);
  const totalBars = finalBar + 2;
  finalNote.duration = totalBars * beatsPerBar - finalNote.start;

  return { phrases: placed, introBars, totalBars };
}
