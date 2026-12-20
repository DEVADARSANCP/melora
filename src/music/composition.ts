/**
 * Melora composition engine: public entry point.
 *
 * Two settings:
 *   speech (default)  the instrument "speaks" the message — see speech/compose-speech.ts
 *   theme             an instrumental piece in the mood, built from a motif:
 *     text ─► interpret ─► parameters (key, meter, tempo, form)
 *          ─► harmony ─► motifs ─► melody ─► accompaniment ─► expression
 *
 * Pure and deterministic: no audio, no DOM, no Math.random. The same request
 * always produces the same composition; `variation` asks for a different one.
 */
import type { Composition, SectionInfo } from './types';
import { chooseParameters, makeTitle, type ComposeRequest } from './params';
import { keyName, scalePitchClasses } from './scales';
import { planForm } from './engine/form';
import { buildHarmony, chordLookup } from './engine/harmony';
import { createMotif, deriveContrastMotif } from './engine/motif';
import { composeMelody } from './engine/melody';
import { composeAccompaniment } from './engine/accompaniment';
import { closingTempoMap, expressAccompaniment, expressMelody } from './engine/expression';
import { composeSpeech } from './speech/compose-speech';

export type { ComposeRequest } from './params';

export function compose(request: ComposeRequest): Composition {
  const hasWords = /[A-Za-z0-9]/.test(request.text ?? '');
  const setting = request.setting ?? (hasWords ? 'speech' : 'theme');
  return setting === 'speech' && hasWords ? composeSpeech(request) : composeTheme(request);
}

/** Instrumental theme in the mood (the M1 engine). */
export function composeTheme(request: ComposeRequest): Composition {
  const { text, interp, mood, profile, seed, rng, key, beatsPerBar, tempo, instrument } = chooseParameters(request);
  const length = request.length ?? 'medium';

  // Structure and harmony
  const form = planForm(profile, length, rng.fork('form'));
  const spans = buildHarmony(form, key, beatsPerBar);
  const chordAt = chordLookup(spans);

  // Themes
  const motifA = createMotif(rng.fork('motif-a'), profile, beatsPerBar, interp);
  const motifB = deriveContrastMotif(motifA, rng.fork('motif-b'), beatsPerBar);

  // Voices
  const melody = composeMelody(key, profile, beatsPerBar, chordAt, form, { A: motifA, B: motifB }, rng.fork('melody'));
  // Climactic phrases may double the tune an octave below (a fuller right hand).
  const doubled = profile.melody.octaveClimax
    ? melody
        .filter((m) => form.phrases[m.phraseIndex].intensity >= 0.7 && m.pitch - 12 >= 55)
        .map((m) => ({ ...m, pitch: m.pitch - 12 }))
    : [];
  const accompaniment = composeAccompaniment(
    spans,
    form,
    profile,
    beatsPerBar,
    [...melody, ...doubled],
    rng.fork('accompaniment'),
  );

  // Performance
  const doubledEvents = expressMelody(doubled, form, profile, beatsPerBar, rng.fork('dyn-doubled')).map((n) => ({
    ...n,
    velocity: Math.max(25, n.velocity - 10),
    part: 'doubling' as const,
  }));
  const notes = [
    ...expressMelody(melody, form, profile, beatsPerBar, rng.fork('dyn-melody')),
    ...doubledEvents,
    ...expressAccompaniment(accompaniment.notes, form, profile, beatsPerBar, rng.fork('dyn-accomp')),
  ].sort((a, b) => a.start - b.start || a.pitch - b.pitch);

  const sections: SectionInfo[] = [];
  if (form.introBars) sections.push({ label: 'Intro', role: 'intro', startBar: 0, bars: form.introBars });
  for (const p of form.phrases) {
    sections.push({ label: p.section, role: p.role, startBar: p.startBar, bars: p.bars, cadence: p.cadence });
  }

  const formLabel = sections.map((s) => s.label).filter((l, i, all) => i === 0 || l !== all[i - 1]).join(' · ');
  const name = keyName(key);
  const description = [
    `${name}, ${beatsPerBar}/4 at ${tempo} BPM.`,
    `Form: ${formLabel}.`,
    `${profile.label}: ${profile.character}.`,
    interp.focusWord
      ? `The main motif's rhythm comes from “${interp.focusWord}” (${interp.syllables} syllable${interp.syllables === 1 ? '' : 's'}).`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    title: makeTitle(text, interp.focusWord, interp.focusIsName, interp.occasion),
    setting: 'theme',
    mood,
    seed,
    tempo,
    tempoMap: closingTempoMap(tempo, form.totalBars, beatsPerBar),
    timeSignature: [beatsPerBar, 4],
    key,
    keyName: name,
    scale: scalePitchClasses(key),
    bars: form.totalBars,
    lengthBeats: form.totalBars * beatsPerBar,
    sections,
    chords: spans.map((s) => ({ start: s.start, duration: s.duration, roman: s.chord.roman, name: s.chord.name })),
    tracks: [
      { id: 'melody', name: 'Melody (right hand)', instrument, part: 'melody' },
      { id: 'accompaniment', name: 'Accompaniment (left hand)', instrument: 'piano', part: 'accompaniment' },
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
