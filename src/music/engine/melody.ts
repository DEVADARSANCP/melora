/**
 * Melody: realises motifs over the harmony, one phrase at a time.
 *
 * Each four-bar phrase is a compact "sentence":
 *   bar 1  motif                 (the idea)
 *   bar 2  motif in sequence     (the idea restated on the next chord)
 *   bar 3  fragmentation         (the motif's head climbing toward a peak)
 *   bar 4  cadence               (a held arrival: question or answer)
 *
 * The motif proposes a contour; every note is then chosen by rules:
 *   - strong beats and long notes are chord tones
 *   - other notes may be passing/neighbour tones, entered and left by step
 *   - after a leap of a 4th or more, the line turns back by step
 *   - no tritone leaps, no augmented 2nds, no leaps beyond an octave
 *   - the line stays in the mood's register
 *   - the last note of bar 3 approaches the cadence note by step
 */
import type { Key } from '../types';
import type { Chord } from '../chords';
import type { MoodProfile } from '../moods';
import type { Rng } from '../random';
import { cellsFor, isStrongBeat, onsets, varyCell } from '../rhythm';
import { degreeToMidiPlain, midiToNearestDegree } from '../scales';
import type { FormPlan, PhrasePlan } from './form';
import { contourExtent, fragmentIntervals, type Motif } from './motif';
import { degreeToMidi, isChordTone, isStableTone, nearestDegreeWithMod } from './pitch';

export interface MelodyNote {
  degree: number;
  pitch: number;
  start: number;
  duration: number;
  phraseIndex: number;
  /** 0–3 within the phrase. */
  barInPhrase: number;
  /** True for the held cadence note. */
  cadence: boolean;
}

export interface Ctx {
  key: Key;
  profile: MoodProfile;
  beatsPerBar: number;
  chordAt: (beat: number) => Chord;
  range: [number, number];
}

export interface State {
  prev: number | null;
  prevPitch: number | null;
  prevPrev: number | null;
  lastInterval: number | null;
  /** A non-chord tone must resolve to this degree next. */
  forced: number | null;
}

type Entry = { kind: 'target'; degree: number; phraseStart: boolean } | { kind: 'step'; interval: number };

interface BarRequest {
  barStart: number;
  rhythm: number[];
  intervals: number[];
  entry: Entry;
  /** If set, the last note becomes a stepwise approach to one of these degrees (mod 7). */
  cadenceTargets?: number[];
  /** Forbid a non-chord tone on the last note (the next bar starts from its own target). */
  chordToneAtEnd?: boolean;
  phraseIndex: number;
  barInPhrase: number;
}

export interface Choice {
  degree: number;
  forcedNext: number | null;
}

export function chooseNote(
  ctx: Ctx,
  state: State,
  desired: number,
  chord: Chord,
  nextChord: Chord,
  strong: boolean,
  allowNonChord: boolean,
  relateToPrev: boolean,
): Choice {
  const [lo, hi] = ctx.range;
  let best: Choice | null = null;
  let bestScore = Infinity;

  // A wide window: distance from `desired` is part of the score, so near
  // notes still win, but a rule-abiding note is always found before the fallback.
  for (let c = desired - 7; c <= desired + 7; c++) {
    const midi = degreeToMidi(ctx.key, c, chord);
    if (midi < lo || midi > hi) continue;
    let score = Math.abs(c - desired);
    let forcedNext: number | null = null;
    const chordTone = isChordTone(chord, c);

    if (strong) {
      if (!chordTone) continue;
      if (!isStableTone(chord, c)) {
        if (!ctx.profile.melody.colorTones) continue;
        score += 0.6;
      }
    } else if (!chordTone) {
      // Passing or neighbour tone: needs a stepwise entry and a stepwise exit.
      if (!allowNonChord || state.prev === null || Math.abs(c - state.prev) !== 1) continue;
      const dir = c - state.prev;
      if (isChordTone(nextChord, c + dir)) {
        forcedNext = c + dir; // passing tone
        score += 0.3;
      } else if (isChordTone(nextChord, c - dir)) {
        forcedNext = c - dir; // neighbour tone: fine occasionally, dull when repeated
        score += 1.1;
      } else continue;
    }

    if (relateToPrev && state.prev !== null && state.prevPitch !== null) {
      const semis = Math.abs(midi - state.prevPitch);
      const steps = Math.abs(c - state.prev);
      if (semis === 6 || semis === 10 || semis === 11 || semis > 12) continue; // tritone, 7ths, > octave
      if (steps === 1 && semis === 3) continue; // augmented second
      score += Math.max(0, steps - 2) * 0.8; // prefer steps and thirds over leaps
      if (c === state.prev) score += c === state.prevPrev ? 3 : 0.6; // keep the line moving
      if (c !== state.prev && c === state.prevPrev) score += 0.7; // avoid see-saw figures
      const afterLeap = state.lastInterval !== null && Math.abs(state.lastInterval) >= 3;
      if (afterLeap && Math.sign(c - state.prev) === Math.sign(state.lastInterval!)) {
        score += 4; // leap must be recovered in the opposite direction
      }
      if (afterLeap && c === state.prev) score += 2;
      if (Math.sign(c - state.prev) !== Math.sign(desired - state.prev)) score += 0.15;
    }

    if (score < bestScore) {
      bestScore = score;
      best = { degree: c, forcedNext };
    }
  }

  if (best) return best;

  // Fallback: nearest stable chord tone in range, ignoring voice-leading preferences.
  for (let r = 0; r <= 10; r++) {
    for (const c of [desired - r, desired + r]) {
      const midi = degreeToMidi(ctx.key, c, chord);
      if (midi >= lo && midi <= hi && isStableTone(chord, c)) return { degree: c, forcedNext: null };
    }
  }
  return { degree: desired, forcedNext: null };
}

function pushNote(
  out: MelodyNote[],
  state: State,
  ctx: Ctx,
  degree: number,
  start: number,
  duration: number,
  req: { phraseIndex: number; barInPhrase: number },
  cadence = false,
) {
  const pitch = degreeToMidi(ctx.key, degree, ctx.chordAt(start));
  out.push({ degree, pitch, start, duration, phraseIndex: req.phraseIndex, barInPhrase: req.barInPhrase, cadence });
  state.lastInterval = state.prev === null ? null : degree - state.prev;
  state.prevPrev = state.prev;
  state.prev = degree;
  state.prevPitch = pitch;
}

/** Realises one bar. Returns the chosen cadence degree if `cadenceTargets` was given. */
function realizeBar(ctx: Ctx, state: State, req: BarRequest, out: MelodyNote[]): number | null {
  const ons = onsets(req.rhythm);
  const n = req.rhythm.length;
  let cadenceDegree: number | null = null;

  for (let i = 0; i < n; i++) {
    const start = req.barStart + ons[i];
    const duration = req.rhythm[i];
    const chord = ctx.chordAt(start);
    const nextBeat = i < n - 1 ? req.barStart + ons[i + 1] : req.barStart + ctx.beatsPerBar;
    const nextChord = ctx.chordAt(nextBeat);
    const strong = isStrongBeat(ons[i], ctx.beatsPerBar) || duration >= 1.5;

    let desired: number;
    let relateToPrev = state.prev !== null;
    if (i === 0 && req.entry.kind === 'target') {
      desired = req.entry.degree;
      if (req.entry.phraseStart) relateToPrev = false;
    } else {
      const interval = i === 0 && req.entry.kind === 'step' ? req.entry.interval : req.intervals[i - 1] ?? -1;
      desired = (state.prev ?? 0) + interval;
      // Leap recovery overrides the motif: turn back by step.
      if (state.prev !== null && state.lastInterval !== null && Math.abs(state.lastInterval) >= 3) {
        desired = state.prev - Math.sign(state.lastInterval);
      }
    }
    if (state.forced !== null && relateToPrev) desired = state.forced;

    if (i === n - 1 && req.cadenceTargets) {
      // Approach note: one step above or below the cadence goal, on the side we come from.
      const p = state.prev ?? desired;
      const cadenceChord = ctx.chordAt(req.barStart + ctx.beatsPerBar);
      const inRange = (d: number) => {
        const m = degreeToMidi(ctx.key, d, cadenceChord);
        return m >= ctx.range[0] && m <= ctx.range[1];
      };
      // Nearest in-range cadence note (any allowed target, any octave).
      let goal = nearestDegreeWithMod(req.cadenceTargets[0], p);
      let bestDist = Infinity;
      for (const t of req.cadenceTargets) {
        for (const d of [nearestDegreeWithMod(t, p), nearestDegreeWithMod(t, p) - 7, nearestDegreeWithMod(t, p) + 7]) {
          const dist = Math.abs(d - p) + (inRange(d) ? 0 : 100);
          if (dist < bestDist) {
            bestDist = dist;
            goal = d;
          }
        }
      }
      const goalPitch = degreeToMidi(ctx.key, goal, cadenceChord);
      const goodLeapFromPrev = (m: number) => {
        if (state.prevPitch === null) return true;
        const leap = Math.abs(m - state.prevPitch);
        return leap !== 6 && leap !== 10 && leap !== 11 && leap <= 12;
      };
      const usable = (a: number, maxToGoal: number) => {
        const m = degreeToMidi(ctx.key, a, chord);
        // In range, a clean interval from the previous note, and close to the goal
        // (a step: never an augmented 2nd).
        return m >= ctx.range[0] && m <= ctx.range[1] && Math.abs(m - goalPitch) <= maxToGoal && goodLeapFromPrev(m);
      };
      const side = p >= goal ? 1 : -1;
      // Preference order: step from the side we come from, step from the other
      // side (a neighbour figure, also used to avoid repeating the previous
      // note), then a third away on either side.
      const options = [goal + side, goal - side];
      const approach =
        options.find((a) => a !== p && usable(a, 2)) ??
        [goal + 2 * side, goal - 2 * side].find((a) => usable(a, 4)) ??
        options.find((a) => usable(a, 2)) ??
        goal + side;
      pushNote(out, state, ctx, approach, start, duration, req);
      state.forced = null;
      cadenceDegree = goal;
      continue;
    }

    const allowNonChord = !((req.cadenceTargets && i === n - 2) || (req.chordToneAtEnd && i === n - 1));
    const choice = chooseNote(ctx, state, desired, chord, nextChord, strong, allowNonChord, relateToPrev);
    pushNote(out, state, ctx, choice.degree, start, duration, req);
    state.forced = choice.forcedNext;
    if (i === 0 && req.entry.kind === 'target' && req.entry.phraseStart) {
      // A new phrase starts fresh: the jump from the last cadence is a breath,
      // not a leap to recover from. This keeps restated phrases identical.
      state.lastInterval = null;
      state.prevPrev = null;
    }
  }
  return cadenceDegree;
}

/** Stable chord tone of `chord` nearest `near`, preferring 3rd and 5th to the root. */
function startingTone(chord: Chord, near: number): number {
  let best = near;
  let bestScore = Infinity;
  for (let d = near - 4; d <= near + 4; d++) {
    if (!isStableTone(chord, d)) continue;
    const isRoot = chord.tones[0].degree === ((d % 7) + 7) % 7;
    const score = Math.abs(d - near) + (isRoot ? 0.5 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

function fitIntervals(intervals: number[], noteCount: number): number[] {
  return Array.from({ length: Math.max(0, noteCount - 1) }, (_, i) => intervals[i] ?? -1);
}

interface MotifMemory {
  startDegree: number;
  bar2Rhythm: number[];
  bar2Intervals: number[];
  bar2Shift: number;
  usedContinuations: string[];
}

function cadenceTargetsFor(phrase: PhrasePlan, cadenceChord: Chord): number[] {
  if (phrase.cadence === 'authentic') return [0];
  const degrees = cadenceChord.tones.map((t) => t.degree).filter((d) => d === 4 || d === 1 || d === 6);
  return degrees.length ? degrees : [4];
}

export function composeMelody(
  key: Key,
  profile: MoodProfile,
  beatsPerBar: number,
  chordAt: (beat: number) => Chord,
  form: FormPlan,
  motifs: { A: Motif; B: Motif },
  rng: Rng,
): MelodyNote[] {
  const ctx: Ctx = { key, profile, beatsPerBar, chordAt, range: profile.melody.range };
  const state: State = { prev: null, prevPitch: null, prevPrev: null, lastInterval: null, forced: null };
  const out: MelodyNote[] = [];
  const memory: Partial<Record<'A' | 'B', MotifMemory>> = {};
  const centerDegree = midiToNearestDegree(key, profile.melody.center);
  const highDensityAllowed = profile.melody.density.some(([d, w]) => d === 'high' && w >= 1);

  form.phrases.forEach((phrase, phraseIndex) => {
    const motif = motifs[phrase.motif];
    const bar = (k: number) => (phrase.startBar + k) * beatsPerBar;
    const phraseRng = rng.fork(`phrase-${phraseIndex}`);

    let mem = memory[phrase.motif];
    if (!mem) {
      const firstChord = chordAt(bar(0));
      const registerOffset = phrase.motif === 'B' ? 2 : 0;
      // Centre the motif's span on the register centre so it has room to move.
      const { peak, low } = contourExtent(motif.intervals);
      const startDegree = startingTone(firstChord, centerDegree + registerOffset - Math.round((peak + low) / 2));
      const bar2Rhythm = phraseRng.chance(0.4) ? varyCell(motif.rhythm, phraseRng) : [...motif.rhythm];
      const bar2Intervals = fitIntervals(motif.intervals, bar2Rhythm.length);
      if (bar2Intervals.length && phraseRng.chance(0.5)) {
        bar2Intervals[bar2Intervals.length - 1] *= -1; // varied ending
      }
      // Sequence: move the motif the way the harmony moves (bounded to a 3rd).
      let rootMove = chordAt(bar(1)).rootDegree - firstChord.rootDegree;
      if (rootMove > 3) rootMove -= 7;
      if (rootMove < -3) rootMove += 7;
      const bar2Shift = rootMove === 0 ? phraseRng.pick([-1, 1]) : Math.max(-2, Math.min(2, rootMove));
      mem = { startDegree, bar2Rhythm, bar2Intervals, bar2Shift, usedContinuations: [] };
      memory[phrase.motif] = mem;
    }

    const meta = (barInPhrase: number) => ({ phraseIndex, barInPhrase });

    // Bar 1: the motif. Repeated phrases restate it exactly (parallel period).
    realizeBar(
      ctx,
      state,
      {
        barStart: bar(0),
        rhythm: motif.rhythm,
        intervals: motif.intervals,
        entry: { kind: 'target', degree: mem.startDegree, phraseStart: true },
        chordToneAtEnd: true,
        ...meta(0),
      },
      out,
    );

    // Bar 2: the motif in sequence over the next chord.
    realizeBar(
      ctx,
      state,
      {
        barStart: bar(1),
        rhythm: mem.bar2Rhythm,
        intervals: mem.bar2Intervals,
        entry: {
          kind: 'target',
          degree: startingTone(chordAt(bar(1)), mem.startDegree + mem.bar2Shift),
          phraseStart: false,
        },
        ...meta(1),
      },
      out,
    );

    // Bar 3: fragmentation, climbing toward the phrase peak, then approaching the cadence.
    const pool = [...cellsFor(beatsPerBar, 'mid'), ...(highDensityAllowed ? cellsFor(beatsPerBar, 'high') : [])].filter(
      (c) => c.length >= 3,
    );
    const fresh = pool.filter((c) => !mem!.usedContinuations.includes(c.join(',')));
    const cell = [...phraseRng.pick(fresh.length ? fresh : pool)];
    mem.usedContinuations.push(cell.join(','));
    const climb = phrase.intensity >= 0.9 ? 2 : 1;
    const fragment = fragmentIntervals(motif, cell.length, climb);
    // Leave headroom: if the climb would overshoot the register, start lower.
    let entryStep = phrase.intensity >= 0.7 ? 2 : 1;
    const topDegree = midiToNearestDegree(key, profile.melody.range[1]);
    const projectedPeak = (state.prev ?? centerDegree) + entryStep + contourExtent(fragment).peak;
    if (projectedPeak > topDegree) entryStep -= projectedPeak - topDegree;
    if (degreeToMidiPlain(key, (state.prev ?? centerDegree) + entryStep) < profile.melody.range[0]) entryStep = 1;
    const cadenceChord = chordAt(bar(3));
    const cadenceDegree = realizeBar(
      ctx,
      state,
      {
        barStart: bar(2),
        rhythm: cell,
        intervals: fragment,
        entry: { kind: 'step', interval: entryStep },
        cadenceTargets: cadenceTargetsFor(phrase, cadenceChord),
        ...meta(2),
      },
      out,
    );

    // Bar 4: the cadence note, held (the last one fills the whole bar).
    const hold = phrase.final ? beatsPerBar : beatsPerBar - 1;
    pushNote(out, state, ctx, cadenceDegree ?? 0, bar(3), hold, meta(3), true);
    state.forced = null;
  });

  return out;
}
