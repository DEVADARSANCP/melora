/**
 * Speech setting: the instrument "says" the message.
 *
 *   text ─► prosody (phrases, syllables, stress)
 *        ─► rhythm (stress-timed feet, key word on the downbeat, breaths)
 *        ─► intonation (declination, accents, falling statements, rising questions)
 *        ─► harmonisation (chords chosen to fit that melody, cadences by phrase type)
 *        ─► melody realisation (strong notes on chord tones, smooth voice leading)
 *        ─► accompaniment + expression (stressed syllables louder, words legato)
 *
 * Exactly one melody note per syllable of the user's words, in order: nothing
 * added, nothing repeated. The mood chooses key, tempo, register, harmonic
 * colour and accompaniment texture.
 */
import type { Composition, NoteEvent, SectionInfo } from '../types';
import { chooseParameters, makeTitle, type ComposeRequest } from '../params';
import { keyName, scalePitchClasses } from '../scales';
import { isStrongBeat } from '../rhythm';
import { chordLookup } from '../engine/harmony';
import type { FormPlan, PhrasePlan } from '../engine/form';
import { chooseNote, type Ctx, type MelodyNote, type State } from '../engine/melody';
import { degreeToMidi, isChordTone } from '../engine/pitch';
import { composeAccompaniment } from '../engine/accompaniment';
import { closingTempoMap, expressAccompaniment } from '../engine/expression';
import { analyzeProsody } from './prosody';
import { setSpeechRhythm } from './rhythm';
import { speechContour } from './intonation';
import { harmonizeMelody, type HarmonyNote } from './harmonize';

const KIND_LABEL: Record<string, string> = {
  statement: 'statement → falls home',
  exclamation: 'exclamation → falls home, brighter',
  question: 'question → rises, left open',
  'wh-question': 'question → falls, left open',
  continuation: 'comma → breath, continues',
};

export function composeSpeech(request: ComposeRequest): Composition {
  const { text, interp, mood, profile, seed, rng, key, beatsPerBar, tempo, instrument } = chooseParameters(request);

  // 1. How the words are spoken.
  const spoken = analyzeProsody(text);

  // 2. Rhythm: one note per syllable, stress-timed.
  const plan = setSpeechRhythm(spoken, beatsPerBar, { lilt: mood === 'romantic' || mood === 'nostalgic' });
  const timed = plan.phrases.flatMap((p) => p.notes);

  // 3. Intonation contour → target degrees.
  const targets = speechContour(plan, key, profile).flat();

  // 4. Harmony under the melody.
  const harmonyNotes: HarmonyNote[] = timed.map((t, i) => {
    const phrase = plan.phrases[t.phraseIndex];
    const isLast = phrase.notes[phrase.notes.length - 1] === t;
    return {
      start: t.start,
      duration: t.duration,
      degree: targets[i],
      stressed: t.syllable.stress === 1,
      phraseEnd: isLast ? phrase.phrase.kind : undefined,
    };
  });
  const spans = harmonizeMelody(harmonyNotes, key, profile, beatsPerBar, plan.introBars, plan.totalBars);
  const chordAt = chordLookup(spans);

  // 5. Realise the melody: targets bent onto the harmony with voice-leading rules.
  const ctx: Ctx = { key, profile, beatsPerBar, chordAt, range: profile.melody.range };
  const state: State = { prev: null, prevPitch: null, prevPrev: null, lastInterval: null, forced: null };
  const melody: MelodyNote[] = [];
  timed.forEach((t, i) => {
    const chord = chordAt(t.start);
    const next = timed[i + 1];
    const nextChord = chordAt(next ? next.start : t.start + t.duration);
    const phraseStart = i === 0 || timed[i - 1].phraseIndex !== t.phraseIndex;
    const phraseEnd = !next || next.phraseIndex !== t.phraseIndex;
    const strong = t.syllable.stress === 1 || t.duration >= 1.5 || isStrongBeat(t.start % beatsPerBar, beatsPerBar);
    let desired = targets[i];
    if (state.forced !== null && !phraseStart) desired = state.forced;

    // Land exactly on the cadence note; elsewhere apply the voice-leading rules.
    // Non-chord tones are allowed on weak syllables (and then resolve by step),
    // never at a phrase end.
    const exactPitch = degreeToMidi(key, targets[i], chord);
    const leap = state.prevPitch === null || phraseStart ? 0 : Math.abs(exactPitch - state.prevPitch);
    const cleanLeap = leap !== 6 && leap !== 10 && leap !== 11 && leap <= 12;
    const choice =
      phraseEnd && isChordTone(chord, targets[i]) && cleanLeap
        ? { degree: targets[i], forcedNext: null }
        : chooseNote(ctx, state, desired, chord, nextChord, strong || phraseEnd, !phraseEnd, !phraseStart);
    const degree = choice.degree;

    const pitch = degreeToMidi(key, degree, chord);
    melody.push({
      degree,
      pitch,
      start: t.start,
      duration: t.duration,
      phraseIndex: t.phraseIndex,
      barInPhrase: 0,
      cadence: phraseEnd,
    });
    state.lastInterval = state.prev === null || phraseStart ? null : degree - state.prev;
    state.prevPrev = phraseStart ? null : state.prev;
    state.prev = degree;
    state.prevPitch = pitch;
    state.forced = choice.forcedNext;
  });

  // 6. Accompaniment, using a form view of the spoken phrases.
  const P = plan.phrases.length;
  const phrasePlans: PhrasePlan[] = plan.phrases.map((p, i) => {
    const startBar = Math.floor(p.notes[0].start / beatsPerBar);
    const nextStart = i + 1 < P ? Math.floor(plan.phrases[i + 1].notes[0].start / beatsPerBar) : plan.totalBars;
    return {
      role: 'antecedent',
      section: String(i + 1),
      startBar,
      bars: Math.max(1, nextStart - startBar),
      progression: [],
      cadence: p.phrase.endsSentence ? 'authentic' : 'half',
      final: i === P - 1,
      motif: 'A',
      intensity: 0.35 + 0.5 * Math.sin((Math.PI * (i + 0.5)) / P),
    };
  });
  const form: FormPlan = { introBars: plan.introBars, phrases: phrasePlans, totalBars: plan.totalBars };
  const accompaniment = composeAccompaniment(spans, form, profile, beatsPerBar, melody, rng.fork('accompaniment'));

  // 7. Expression: the melody speaks — stressed syllables louder, words legato.
  const dyn = rng.fork('dyn-melody');
  const melodyEvents: NoteEvent[] = melody.map((m, i) => {
    const t = timed[i];
    const s = t.syllable;
    const next = timed[i + 1];
    const endOfWord = !next || next.syllable.wordIndex !== s.wordIndex;
    const gap = next ? next.start - m.start : m.duration;
    const intensity = phrasePlans[t.phraseIndex].intensity;
    const velocity =
      profile.dynamics.melody +
      (s.stress === 1 ? 9 : s.stress === 2 ? 3 : -6) +
      (s.nuclear ? 6 : 0) +
      intensity * 8 +
      dyn.int(-2, 2);
    const articulation = m.cadence ? 1 : endOfWord ? Math.min(0.9, profile.melody.legato) : 1;
    return {
      pitch: m.pitch,
      start: m.start,
      duration: Math.max(0.1, Math.min(m.duration, gap) * articulation),
      velocity: Math.max(30, Math.min(118, Math.round(velocity))),
      trackId: 'melody',
      part: 'melody',
      degree: m.degree,
      lyric: s.text,
      word: s.word,
    };
  });

  const notes = [
    ...melodyEvents,
    ...expressAccompaniment(accompaniment.notes, form, profile, beatsPerBar, rng.fork('dyn-accomp')),
  ].sort((a, b) => a.start - b.start || a.pitch - b.pitch);

  const sections: SectionInfo[] = [{ label: 'Intro', role: 'intro', startBar: 0, bars: plan.introBars }];
  plan.phrases.forEach((p, i) => {
    sections.push({
      label: `“${p.phrase.text}”`,
      role: p.phrase.kind,
      startBar: phrasePlans[i].startBar,
      bars: phrasePlans[i].bars,
      cadence: p.phrase.endsSentence && (p.phrase.kind === 'statement' || p.phrase.kind === 'exclamation') ? 'authentic' : 'half',
    });
  });

  const syllableCount = timed.length;
  const name = keyName(key);
  const description = [
    `${name}, ${beatsPerBar}/4 at ${tempo} BPM.`,
    `The piano speaks your message: ${syllableCount} syllables, ${syllableCount} melody notes, in the rhythm and intonation of the spoken words.`,
    plan.phrases.map((p) => `“${p.phrase.text}” (${KIND_LABEL[p.phrase.kind]})`).join(', ') + '.',
    `${profile.label}: ${profile.character}.`,
  ].join(' ');

  return {
    title: makeTitle(text, interp.focusWord, interp.focusIsName, interp.occasion),
    setting: 'speech',
    mood,
    seed,
    tempo,
    tempoMap: closingTempoMap(tempo, plan.totalBars, beatsPerBar),
    timeSignature: [beatsPerBar, 4],
    key,
    keyName: name,
    scale: scalePitchClasses(key),
    bars: plan.totalBars,
    lengthBeats: plan.totalBars * beatsPerBar,
    sections,
    chords: spans.map((s) => ({ start: s.start, duration: s.duration, roman: s.chord.roman, name: s.chord.name })),
    tracks: [
      { id: 'melody', name: 'Melody (speaks the words)', instrument, part: 'melody' },
      { id: 'accompaniment', name: 'Accompaniment', instrument: 'piano', part: 'accompaniment' },
    ],
    notes,
    pedal: accompaniment.pedal,
    interpretation: {
      text: interp.text,
      focusWord: interp.focusWord,
      syllables: interp.syllables,
      suggestedMood: interp.suggestedMood,
      occasion: interp.occasion,
    },
    description,
  };
}
