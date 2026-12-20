# Melora — TODO

> Every memory has a melody.

Legend: `[x]` done · `[~]` in progress · `[ ]` not started

---

## Phase 1 — MVP (piano + Words to Music)

### M0 — Project scaffold
- [x] Vite + React + TypeScript + Tailwind setup
- [x] Design tokens (colours, fonts) from the moodboard
- [x] Router: Home, Create, Piano, Library
- [x] Header nav; **Get Started → Create**; no Sign In in MVP
- [x] Honest placeholder pages (each names the milestone that delivers it)

### M1 — Composition engine (no UI) ← current
- [~] Data model: notes, chords, sections, tempo map, pedal (beats, not seconds)
- [~] Seeded RNG: same input → same composition
- [~] Theory: scales, keys, Roman-numeral chord parser (borrowed + secondary chords)
- [~] Text interpretation: mood suggestion, name/focus word, syllables, stress
- [~] Mood profiles: happy, sad, nostalgic, romantic, dreamy, hopeful
- [~] Form: periods (antecedent/consequent), contrast B section, return
- [~] Harmony: phrase progressions with half and authentic cadences
- [~] Motif: rhythm from the focus word, contour shapes
- [~] Motif development: repetition, sequence, varied ending, fragmentation, inversion
- [~] Melody: chord tones on strong beats, passing/neighbour tones, leap recovery, range
- [~] Accompaniment: alberti, arpeggio, block, pulse, waltz; voice-led voicings; bass
- [~] Expression: phrase dynamics, closing ritardando, sustain pedal
- [ ] MIDI export (`@tonejs/midi`)
- [ ] Vitest tests for musical properties
- [ ] Sample MIDI files for every mood (`npm run samples`)
- [ ] **Listening review with the user** before moving on

### M2 — Playback + Virtual Piano
- [ ] Tone.js sampled piano (Salamander), lazy-loaded with a loading state
- [ ] Audio unlock on first user gesture (no autoplay)
- [ ] Playback engine: play / pause / restart / seek / tempo, honours tempo map + pedal
- [ ] Piano page: mouse, touch, computer-keyboard mapping, octave shift, sustain

### M3 — Create → Composition flow
- [ ] Create page: text input, mood chips, length, key (optional), Generate
- [ ] Empty-input and error states
- [ ] Composition page: transport, progress, tempo, piano roll, highlighted keyboard
- [ ] Export MIDI button
- [ ] "Try another variation" (new seed)

### M4 — Landing + polish
- [ ] Cinematic CSS/SVG hero scene (no stock images)
- [ ] "Choose a Way to Create" section
- [ ] Responsive layouts, focus states, contrast checks

### Deferred within Phase 1
- [ ] Library with browser storage
- [ ] Note editing in the piano roll

---

## Phase 2 — Mashup platform (after Phase 1 is complete)

Search for songs and build a mashup right in Melora. Not just two tracks
laid on top of each other: mix the **instruments, vocals/lyrics and
everything in between** as separate layers.

Ideas to explore when we get here:
- [ ] Song search
- [ ] Stem separation (vocals, drums, bass, other instruments)
- [ ] Key and tempo detection, plus automatic key/tempo matching between songs
- [ ] Layer editor: pick stems from different songs, align, crossfade
- [ ] Lyric-aware arrangement (sections, verse/chorus alignment)
- [ ] Mix in Melora-generated parts (our own melodies/accompaniment)
- [ ] Export mashup audio
- [ ] **Rights/licensing**: decide the legal source of the audio (user-owned
      uploads, licensed catalogues, or a partner API) before building on
      commercial songs

---

## Later phases (from the original spec)
- [ ] More composition quality + instruments (violin, duet, arrangement options)
- [ ] Voice & laughter → music (mic, upload, pitch/onset/energy extraction)
- [ ] Memories (video) → music
- [ ] Accounts, saving, sharing
