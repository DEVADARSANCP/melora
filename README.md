# Melora

> Every memory has a melody.

Melora turns words, voices and life's moments into original music: a composition
you can listen to, play on a virtual piano, edit and export as MIDI.

**Status:** M0 (scaffold) and M1 (composition engine) are complete. The web
interface is at the scaffold stage; see [todo.md](todo.md) for the roadmap.

## Quick start

```bash
npm install
npm run samples     # generate listening samples into samples/
npm test            # musical-property test suite
npm run dev         # web app (scaffold only at this stage)
```

Listen to the generated pieces in [samples/](samples/README.md).

Print any composition bar by bar:

```bash
npx tsx scripts/inspect.ts romantic "I love you more every day, Anna"
```

## How the music is made

Melora does **not** map letters to random notes. It composes with a rule-based,
deterministic engine grounded in music theory:

```
text ─► interpret ─► parameters ─► form ─► harmony ─► motif ─► melody ─► accompaniment ─► expression ─► notes / MIDI
```

| Stage | What it does |
|---|---|
| **Interpret** | Suggests a mood from the words, finds a name or key word, counts its syllables and stress |
| **Parameters** | Key, meter and tempo chosen inside the mood's ranges; seeded, so the same input gives the same piece |
| **Form** | Four-bar phrases in classical periods: antecedent (ends on V, a question) → consequent (ends on I, the answer, restating the opening) → contrasting B → return |
| **Harmony** | Mood-specific progressions in Roman numerals, including 7ths, borrowed chords (iv in major) and secondary dominants (III7) |
| **Motif** | One-bar idea: rhythm from the focus word's syllables (stressed syllable on a strong beat), contour from a mood-specific shape |
| **Melody** | Develops the motif (sequence, varied ending, fragmentation, inversion) under strict rules: chord tones on strong beats, passing/neighbour tones by step, leap recovery, no tritone/7th leaps, stepwise cadence approach, register control |
| **Accompaniment** | Root bass plus voice-led close voicings kept below the melody, rendered as Alberti, arpeggio, block, pulse or waltz textures |
| **Expression** | Phrase dynamics peaking in bar 3, section intensity, mood articulation, sustain pedal and a closing ritardando |

A composition is structured data (notes in beats, chords, sections, tempo map,
pedal), so playback, the piano roll and MIDI export all read the same source.

### Moods

| Mood | Character |
|---|---|
| Happy | Bright major harmony, 108–126 BPM, Alberti/pulse/waltz textures |
| Sad | Minor with a raised leading tone at cadences, 62–76 BPM, falling lines |
| Nostalgic | Major softened by 7ths and a borrowed minor iv, 76–90 BPM |
| Romantic | Secondary dominants, yearning leaps resolved by step, often 3/4 |
| Dreamy | Major-7th harmony with a Lydian II chord, high and pedalled, 64–76 BPM |
| Hopeful | Rising IV–V–vi motion, steady pulse, lines that climb to a peak |

## Project structure

```
src/
  music/                 # composition engine: pure TypeScript, no DOM or audio
    types.ts             # data model
    random.ts            # seeded RNG
    scales.ts chords.ts rhythm.ts moods.ts interpret.ts
    engine/              # form, harmony, motif, melody, accompaniment, expression
    composition.ts       # compose(request) → Composition
    midi-export.ts       # Composition → .mid
  app/ components/ pages/ styles/   # React UI
scripts/                 # samples + inspection tools
tests/                   # Vitest suites
samples/                 # generated MIDI + listening guide
```

## Tech

React · TypeScript · Vite · Tailwind CSS · Tone.js (playback, from M2) · @tonejs/midi · Vitest
