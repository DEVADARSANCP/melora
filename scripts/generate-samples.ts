/**
 * Generates listening samples for every mood:
 *   samples/*.mid         MIDI files
 *   samples/audio/*.mp3   rendered with a sampled grand piano (playable anywhere)
 *   samples/README.md     key, tempo, form, chord chart and melody of each piece
 *
 *   npm run samples              MIDI + MP3
 *   npm run samples -- --no-audio  MIDI only (no download/render)
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compose, exportMidiBytes, MOODS, type Composition, type ComposeRequest } from '../src/music';
import { spellDegree, spellInKey } from '../src/music/scales';
import { encodeMp3, loadPiano, renderComposition } from './lib/render-audio';

const OUT = join(process.cwd(), 'samples');
const AUDIO_OUT = join(OUT, 'audio');
const WITH_AUDIO = !process.argv.includes('--no-audio');

const SAMPLES: (ComposeRequest & { slug: string })[] = [
  { slug: 'happy-birthday-maya', mood: 'happy', text: 'Happy Birthday, Maya! I hope this year brings you beautiful memories.' },
  { slug: 'happy-congrats-rohan', mood: 'happy', text: 'Congratulations on the new job, Rohan!' },
  { slug: 'sad-miss-you-grandpa', mood: 'sad', text: 'I miss you every single day, Grandpa.' },
  { slug: 'sad-goodbyes', mood: 'sad', text: 'Some goodbyes are harder than others.' },
  { slug: 'nostalgic-summer-evenings', mood: 'nostalgic', text: 'Remember those summer evenings back home?' },
  { slug: 'nostalgic-old-house', mood: 'nostalgic', text: "Our old house, the smell of rain, Amma's kitchen." },
  { slug: 'romantic-anna', mood: 'romantic', text: 'I love you more every day, Anna.' },
  { slug: 'romantic-anniversary', mood: 'romantic', text: 'Happy anniversary, my darling.' },
  { slug: 'dreamy-stars', mood: 'dreamy', text: 'Under the stars we drift away.' },
  { slug: 'dreamy-moon-sea', mood: 'dreamy', text: 'A quiet night, the moon over the sea.' },
  { slug: 'hopeful-journey-arjun', mood: 'hopeful', text: 'Good luck on your new journey, Arjun!' },
  { slug: 'hopeful-new-beginning', mood: 'hopeful', text: 'Tomorrow is a new beginning.' },
  { slug: 'long-happy-birthday-maya', mood: 'happy', length: 'long', text: 'Happy Birthday, Maya! I hope this year brings you beautiful memories.' },
  { slug: 'long-nostalgic-summer-evenings', mood: 'nostalgic', length: 'long', text: 'Remember those summer evenings back home?' },
];

const LISTEN_FOR: Record<string, string> = {
  happy: 'bright major harmony, the motif bouncing over an Alberti/pulse or waltz left hand, a clear return of the opening tune.',
  sad: 'minor key with a raised leading tone at the cadences (the "pull" back home), slow tempo, falling lines.',
  nostalgic: '7th chords and the borrowed minor iv (that bittersweet darkening of a major key), flowing arpeggios.',
  romantic: 'the secondary dominant (III7 → vi) and yearning leaps that turn back by step; often in 3/4.',
  dreamy: 'major-7th chords and the Lydian-coloured II chord, high and pedalled, slow.',
  hopeful: 'rising IV–V–vi motion and lines that climb toward their peak before resolving.',
};

function durationSeconds(c: Composition): number {
  const bpb = c.timeSignature[0];
  let seconds = 0;
  for (let i = 0; i < c.tempoMap.length; i++) {
    const end = i + 1 < c.tempoMap.length ? c.tempoMap[i + 1].beat : c.bars * bpb;
    seconds += ((end - c.tempoMap[i].beat) * 60) / c.tempoMap[i].bpm;
  }
  return seconds;
}

function chart(c: Composition): string {
  const bpb = c.timeSignature[0];
  const rows: string[] = ['| Bar | Section | Chords | Melody |', '|---:|---|---|---|'];
  for (let bar = 0; bar < c.bars; bar++) {
    const s = bar * bpb;
    const e = s + bpb;
    const chords = c.chords
      .filter((ch) => ch.start >= s && ch.start < e)
      .map((ch) => `${ch.roman} (${ch.name})`)
      .join(' → ');
    const melody = c.notes
      .filter((n) => n.part === 'melody' && n.start >= s && n.start < e)
      .map((n) => (n.degree !== undefined ? spellDegree(n.pitch, n.degree, c.key) : spellInKey(n.pitch, c.key)))
      .join(' ');
    const section = c.sections.find((x) => x.startBar === bar);
    const label = section
      ? `**${section.label}** ${section.role}${section.cadence ? ` → ${section.cadence} cadence` : ''}`
      : '';
    rows.push(`| ${bar + 1} | ${label} | ${chords} | ${melody || '—'} |`);
  }
  return rows.join('\n');
}

mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith('.mid')) rmSync(join(OUT, f));
mkdirSync(AUDIO_OUT, { recursive: true });
for (const f of readdirSync(AUDIO_OUT)) if (f.endsWith('.mp3')) rmSync(join(AUDIO_OUT, f));

if (WITH_AUDIO) console.log('Loading piano samples (downloaded once, then cached in .cache/)…');
const piano = WITH_AUDIO ? await loadPiano(join(process.cwd(), '.cache', 'salamander')) : null;

const sections: string[] = [];
const index: string[] = ['| # | Audio | MIDI | Mood | Key | Meter | Tempo | Length | Form |', '|---:|---|---|---|---|---|---|---|---|'];

SAMPLES.forEach((sample, i) => {
  const { slug, ...request } = sample;
  const c = compose(request);
  const file = `${String(i + 1).padStart(2, '0')}-${slug}.mid`;
  writeFileSync(join(OUT, file), exportMidiBytes(c));
  const mp3 = file.replace(/\.mid$/, '.mp3');
  if (piano) writeFileSync(join(AUDIO_OUT, mp3), encodeMp3(renderComposition(c, piano)));

  const secs = Math.round(durationSeconds(c));
  const form = c.sections
    .map((s) => s.label)
    .filter((l, j, all) => j === 0 || l !== all[j - 1])
    .join(' · ');
  index.push(
    `| ${i + 1} | [${mp3}](audio/${mp3}) | [mid](${file}) | ${MOODS[c.mood].label} | ${c.keyName} | ${c.timeSignature.join('/')} | ${c.tempo} BPM | ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} | ${form} |`,
  );
  sections.push(
    [
      `## ${i + 1}. ${c.title} — ${MOODS[c.mood].label}`,
      '',
      `**Input:** “${c.interpretation.text}”  `,
      `**Audio:** [audio/${mp3}](audio/${mp3}) · **MIDI:** [${file}](${file})  `,
      `**Key / meter / tempo:** ${c.keyName}, ${c.timeSignature.join('/')}, ${c.tempo} BPM (ritardando at the end)  `,
      `**Notes:** ${c.notes.filter((n) => n.part === 'melody').length} melody, ${c.notes.filter((n) => n.part === 'accompaniment').length} accompaniment`,
      '',
      c.description,
      '',
      `*Listen for:* ${LISTEN_FOR[c.mood]}`,
      '',
      chart(c),
      '',
    ].join('\n'),
  );
  console.log(`✓ ${file}  ${c.keyName}, ${c.timeSignature.join('/')}, ${c.tempo} BPM, ${secs}s`);
});

const readme = `# Melora — sample compositions

Generated by \`npm run samples\` from the rule-based composition engine (M1).
Every file is deterministic: the same text + mood always produces the same piece.

## How to listen

Open the **MP3 files in [audio/](audio/)**: double-click them, or play them in VS Code
or a browser. They are rendered with the Salamander Grand Piano samples (the same
piano the app will use), with sustain pedal and a light room reverb.

The \`.mid\` files are the same pieces as editable MIDI (for MuseScore, a DAW, etc.).

Piano samples: Salamander Grand Piano by Alexander Holm (CC-BY 3.0), via the Tone.js project.

Each file has two tracks: **Melody (right hand)** and **Accompaniment (left hand)**, with
sustain pedal, phrase dynamics and a closing ritardando.

## What to evaluate

1. Does the opening idea feel like a *tune*, and do you recognise it when it returns?
2. Does the first phrase sound like a question (ending open) and the second like an answer (ending home)?
3. Does the B section feel different and lead back naturally?
4. Does each mood sound like its label?
5. Anything that sounds wrong: name the file and bar number (see the charts below).

## Index

${index.join('\n')}

---

${sections.join('\n---\n\n')}`;

writeFileSync(join(OUT, 'README.md'), readme);
console.log(`\nWrote ${SAMPLES.length} MIDI${piano ? ' + MP3' : ''} files and README.md to ${OUT}`);
