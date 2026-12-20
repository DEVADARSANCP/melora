/**
 * Melora composition engine: public entry point.
 *
 *   text ─► interpret ─► parameters (key, meter, tempo, form)
 *        ─► harmony ─► motifs ─► melody ─► accompaniment ─► expression
 *        ─► Composition (structured notes, chords, sections, tempo map, pedal)
 *
 * Pure and deterministic: no audio, no DOM, no Math.random. The same request
 * always produces the same composition; `variation` asks for a different one.
 */
import type { Composition, CompositionLength, InstrumentId, Key, Mood, SectionInfo } from './types';
import { interpretText } from './interpret';
import { MOODS } from './moods';
import { createRng, hashString } from './random';
import { keyName, scalePitchClasses } from './scales';
import { planForm } from './engine/form';
import { buildHarmony, chordLookup } from './engine/harmony';
import { createMotif, deriveContrastMotif } from './engine/motif';
import { composeMelody } from './engine/melody';
import { composeAccompaniment } from './engine/accompaniment';
import { closingTempoMap, expressAccompaniment, expressMelody } from './engine/expression';

export interface ComposeRequest {
  text: string;
  /** Omit to use the mood suggested by the text. */
  mood?: Mood;
  length?: CompositionLength;
  /** Tonic pitch class (0–11). Omit to let the engine choose. */
  tonic?: number;
  /** Override BPM. */
  tempo?: number;
  instrument?: InstrumentId;
  /** 0 = the canonical result for this input; other values give alternatives. */
  variation?: number;
}

function makeTitle(text: string, focusWord: string | null, isName: boolean, occasion: string | null): string {
  if (focusWord && isName) {
    return occasion === 'birthday' ? `${focusWord}'s Birthday Song` : `For ${focusWord}`;
  }
  const words = text.trim().split(/\s+/).filter(Boolean).slice(0, 4).join(' ');
  return words ? words.replace(/[.,!?;:]+$/, '') : 'Untitled Melody';
}

export function compose(request: ComposeRequest): Composition {
  const text = request.text ?? '';
  const interp = interpretText(text);
  const mood = request.mood ?? interp.suggestedMood;
  const profile = MOODS[mood];
  const length = request.length ?? 'medium';
  const instrument = request.instrument ?? 'piano';

  // Length is deliberately not part of the seed: a longer version is the same
  // piece (same key, tempo, motif, opening phrases) extended, not a new one.
  const seed = hashString(`${text.trim().toLowerCase()}|${mood}|${request.variation ?? 0}`);
  const rng = createRng(seed);

  // Parameters
  const key: Key = { tonic: request.tonic ?? rng.fork('key').pick(profile.tonics), mode: profile.mode };
  const beatsPerBar = rng.fork('meter').weighted(profile.meters);
  const [tMin, tMax] = profile.tempo;
  const tempoPosition = Math.min(1, 0.6 * rng.fork('tempo').next() + 0.4 * interp.energy);
  const tempo = request.tempo ?? Math.round(tMin + (tMax - tMin) * tempoPosition);

  // Structure and harmony
  const form = planForm(profile, length, rng.fork('form'));
  const spans = buildHarmony(form, key, beatsPerBar);
  const chordAt = chordLookup(spans);

  // Themes
  const motifA = createMotif(rng.fork('motif-a'), profile, beatsPerBar, interp);
  const motifB = deriveContrastMotif(motifA, rng.fork('motif-b'), beatsPerBar);

  // Voices
  const melody = composeMelody(key, profile, beatsPerBar, chordAt, form, { A: motifA, B: motifB }, rng.fork('melody'));
  const accompaniment = composeAccompaniment(spans, form, profile, beatsPerBar, melody, rng.fork('accompaniment'));

  // Performance
  const notes = [
    ...expressMelody(melody, form, profile, beatsPerBar, rng.fork('dyn-melody')),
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
