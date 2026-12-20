/**
 * Speech intonation → melodic contour (target scale degrees, one per syllable).
 *
 * Modelled on how English is actually spoken:
 *   - declination: the voice drifts down across a statement
 *   - pitch accents: stressed syllables are higher than their neighbours
 *   - the nuclear accent is the peak of a statement
 *   - statements fall home to the tonic          "I miss you."      ↘
 *   - yes/no questions dip on the accent then rise "Are you home?"   ↗
 *   - wh-questions fall but stay open (to 5̂)      "Where are you?"  ↘ (open)
 *   - commas rise slightly: "there's more coming"  "Hey,"            →↗
 *   - exclamations use a wider, higher range
 *   - across the message, the middle phrases rise (an overall arc)
 *
 * These are targets; the harmony stage then nudges strong notes onto chord tones.
 */
import type { Key } from '../types';
import type { MoodProfile } from '../moods';
import { midiToNearestDegree } from '../scales';
import { nearestDegreeWithMod } from '../engine/pitch';
import type { RhythmPlan } from './rhythm';

/** Scale degree (mod 7) a phrase should end on, by phrase kind. */
export function cadenceDegreeFor(kind: string): number | null {
  if (kind === 'statement' || kind === 'exclamation') return 0; // tonic: closure
  if (kind === 'question' || kind === 'wh-question') return 4; // 5̂: open
  return null; // continuation: free, but not settled
}

export function speechContour(plan: RhythmPlan, key: Key, profile: MoodProfile): number[][] {
  const center = midiToNearestDegree(key, profile.melody.center);
  const lo = midiToNearestDegree(key, profile.melody.range[0]) + 1;
  const hi = midiToNearestDegree(key, profile.melody.range[1]) - 1;
  const P = plan.phrases.length;

  return plan.phrases.map((timed, i) => {
    const { phrase, notes } = timed;
    const n = notes.length;
    let lift = P > 2 ? Math.round(1.5 * Math.sin((Math.PI * (i + 0.5)) / P)) : 0;
    if (phrase.kind === 'exclamation') lift += 1;
    const base0 = center - 1 + lift;
    const falling = phrase.kind !== 'question';
    const baseAt = (k: number) => (falling && n > 1 ? base0 - Math.round((2 * k) / (n - 1)) : base0);

    let peakSoFar = -Infinity;
    const targets = notes.map((note, k) => {
      const s = note.syllable;
      const base = baseAt(k);
      if (s.nuclear) {
        if (phrase.kind === 'question') return base - 1;
        // The main accent is the high point of a statement.
        return Math.max(base + (phrase.kind === 'continuation' ? 2 : 3), peakSoFar + 1);
      }
      if (s.stress === 1) peakSoFar = Math.max(peakSoFar, base + 2);
      if (s.stress === 1) return base + 2 + (phrase.kind === 'exclamation' && k === notes.findIndex((x) => x.syllable.stress === 1) ? 1 : 0);
      if (s.stress === 2) return base + 1;
      return base;
    });

    // Phrase ending: shape the syllables after the nuclear accent toward the goal.
    const nuc = notes.findIndex((x) => x.syllable.nuclear);
    const goalMod = cadenceDegreeFor(phrase.kind);
    const beforeEnd = nuc === n - 1 ? (n > 1 ? targets[n - 2] : targets[nuc]) : targets[nuc];
    // (For a phrase-final accent, the goal is measured from the syllable before it.)
    let goal: number;
    if (goalMod === null) goal = targets[n - 1] + 1;
    else if (phrase.kind === 'question') {
      // Rise to a tone of the dominant chord (5̂, 2̂ or 7̂) above the accent,
      // the nearest one that fits the register; fall to one only if none does.
      // If the message ends on this question, prefer 5̂: it belongs to both V and
      // the closing I chord, so the piece stays open without a clash.
      const dominantTones = i === P - 1 ? [4] : [4, 1, 6];
      const above = [1, 2, 3, 4, 5].map((d) => beforeEnd + d).filter((d) => dominantTones.includes(((d % 7) + 7) % 7));
      const below = [1, 2, 3, 4].map((d) => beforeEnd - d).filter((d) => dominantTones.includes(((d % 7) + 7) % 7));
      goal = above.find((d) => d <= hi) ?? below[0] ?? nearestDegreeWithMod(goalMod, beforeEnd);
    } else {
      // Fall to a goal a 3rd to a 5th below the accent. If the phrase sits so
      // that no goal is in reach (the accent is on the tonic itself), shift the
      // whole phrase by up to two steps rather than plunging an octave.
      const reach = (from: number) => {
        for (let drop = 2; drop <= 4; drop++) if (((from - drop - goalMod) % 7 + 7) % 7 === 0) return from - drop;
        return null;
      };
      let shift = 0;
      for (const d of [0, 1, -1, 2, -2]) {
        if (reach(beforeEnd + d) !== null) {
          shift = d;
          break;
        }
      }
      for (let k = 0; k < n; k++) targets[k] += shift;
      goal = reach(beforeEnd + shift)!;
    }

    if (nuc === n - 1) {
      // The accent is the last syllable: approach the goal from the other side.
      targets[n - 1] = goal;
      if (n > 1) targets[n - 2] = phrase.kind === 'question' ? goal - 2 : goal + 2;
    } else {
      const from = targets[nuc];
      const steps = n - 1 - nuc;
      for (let k = 1; k <= steps; k++) targets[nuc + k] = Math.round(from + ((goal - from) * k) / steps);
    }

    // Keep the line speech-like: small steps inside a word, at most a 5th between words.
    for (let k = 1; k < n; k++) {
      const sameWord = notes[k].syllable.wordIndex === notes[k - 1].syllable.wordIndex;
      const maxStep = sameWord ? 2 : 4;
      const d = targets[k] - targets[k - 1];
      if (Math.abs(d) > maxStep && k !== n - 1) targets[k] = targets[k - 1] + Math.sign(d) * maxStep;
    }
    // Keep the phrase in the instrument's register by whole octaves, which
    // preserves every scale degree (so the cadence note stays the cadence note).
    let octave = 0;
    while (Math.min(...targets) + octave < lo && Math.max(...targets) + octave + 7 <= hi + 2) octave += 7;
    while (Math.max(...targets) + octave > hi && Math.min(...targets) + octave - 7 >= lo - 2) octave -= 7;
    return targets.map((t) => Math.max(lo, Math.min(hi, t + octave)));
  });
}
