/**
 * Talking piano: make the piano say your words.
 *
 *   npm run talk -- "Hey, I miss you. I wish I was there with you."
 *   npm run talk -- --wav my-voice.wav --name my-voice      (use your own recording)
 *
 * Options: --name <file name>  --voice <David|Zira|Hazel>  --rate <-10..10>
 *          --wav <recording.wav>  --key <tonic pitch class 0-11, major scale>
 *          --reference  also write the analysed voice (for comparison only)
 *
 * Writes samples/audio/talking-<name>-<variant>.mp3 for each variant:
 *   clear     re-strikes the keys 16× a second: closest to the voice
 *   dense     24× a second with more keys: brighter consonants, busier sound
 *   in-key    the speech snapped to a major key and sustained: more musical
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { Composition, NoteEvent } from '../src/music';
import { speechToPiano, type TalkNote, type TalkOptions } from '../src/music/talking/analyze';
import { readWav, synthesizeSpeech } from './lib/speech-source';
import { encodeMp3, loadPiano, renderComposition } from './lib/render-audio';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const valueFlags = new Set(['--name', '--voice', '--rate', '--wav', '--key']);
const text = args.filter((a, i) => !a.startsWith('--') && !valueFlags.has(args[i - 1] ?? '')).join(' ');
const wavIn = opt('wav');
if (!text.trim() && !wavIn) {
  console.error('Give some text, or --wav <recording.wav>.');
  process.exit(1);
}
const slug = (opt('name') ?? text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)) || 'recording';
const OUT = join(process.cwd(), 'samples', 'audio');
mkdirSync(OUT, { recursive: true });

// 1. The spoken reference.
let wavPath = wavIn;
let tmp: string | undefined;
if (!wavPath) {
  tmp = join(tmpdir(), `melora-talk-${process.pid}.wav`);
  const voice = opt('voice');
  synthesizeSpeech(text, tmp, {
    voice: voice ? `Microsoft ${voice} Desktop` : undefined,
    rate: opt('rate') ? Number(opt('rate')) : -2,
  });
  wavPath = tmp;
}
const { samples, sampleRate } = readWav(wavPath);
if (tmp) rmSync(tmp, { force: true });
const seconds = samples.length / sampleRate;

// 2. Variants.
const tonic = opt('key') ? Number(opt('key')) : 0;
const MAJOR = [0, 2, 4, 5, 7, 9, 11].map((i) => (i + tonic) % 12);
const VARIANTS: Record<string, TalkOptions> = {
  clear: { frameRate: 16, maxNotes: 10 },
  dense: { frameRate: 24, maxNotes: 14, window: 0.07, peakDb: 30 },
  'in-key': { frameRate: 16, maxNotes: 8, pitchClasses: MAJOR, sustain: true },
};

const asComposition = (notes: TalkNote[]): Composition => {
  // The renderer works in beats; at 60 BPM one beat is one second.
  const events: NoteEvent[] = notes.map((n) => ({ ...n, trackId: 'melody', part: 'melody' }));
  return { tempoMap: [{ beat: 0, bpm: 60 }], lengthBeats: seconds, notes: events, pedal: [] } as unknown as Composition;
};

const piano = await loadPiano(join(process.cwd(), '.cache', 'salamander'));
for (const [variant, options] of Object.entries(VARIANTS)) {
  const notes = speechToPiano(samples, sampleRate, options);
  const audio = renderComposition(asComposition(notes), piano);
  const file = join(OUT, `talking-${slug}-${variant}.mp3`);
  writeFileSync(file, encodeMp3(audio));
  console.log(`✓ ${file}  (${notes.length} keys struck, ${seconds.toFixed(1)}s)`);
}

if (args.includes('--reference')) {
  // Resample the reference voice to the renderer's 44.1 kHz for MP3 encoding.
  const ratio = sampleRate / 44100;
  const out = new Float32Array(Math.floor(samples.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const pos = i * ratio;
    const j = Math.floor(pos);
    out[i] = (samples[j] ?? 0) + ((samples[j + 1] ?? 0) - (samples[j] ?? 0)) * (pos - j);
  }
  const file = join(OUT, `talking-${slug}-reference-voice.mp3`);
  writeFileSync(file, encodeMp3(out));
  console.log(`✓ ${file}  (the analysed voice, for comparison only)`);
}
