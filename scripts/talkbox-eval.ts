/**
 * Compare ways of making the piano say words, with an objective score and
 * MP3s to listen to (samples/audio/compare-*.mp3).
 *
 *   npx tsx scripts/talkbox-eval.ts "Hey, I miss you. I wish I was there with you."
 */
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { Composition, NoteEvent } from '../src/music';
import { speechToPiano, type TalkNote } from '../src/music/talking/analyze';
import { talkbox, type TalkboxOptions } from '../src/music/talking/talkbox';
import { planCarrier } from '../src/music/talking/carrier';
import { voiceMelody } from '../src/music/talking/melody';
import { readWav, synthesizeSpeech } from './lib/speech-source';
import { encodeMp3, loadPiano, renderComposition, RENDER_RATE } from './lib/render-audio';
import { resample, spectralSimilarity } from './lib/similarity';

const text = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--wav-dir').join(' ') || 'Hey, I miss you. I wish I was there with you.';
const voice = process.argv.includes('--david') ? 'Microsoft David Desktop' : 'Microsoft Zira Desktop';
const OUT = join(process.cwd(), 'samples', 'audio');
// --wav-dir <dir>: also write 16 kHz WAVs (for a speech recogniser to check intelligibility).
const WAV_DIR = process.argv.includes('--wav-dir') ? process.argv[process.argv.indexOf('--wav-dir') + 1] : undefined;
const wav16k = (x: Float32Array): Buffer => {
  const y = resample(x, RENDER_RATE, 16000);
  const buf = Buffer.alloc(44 + y.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + y.length * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(y.length * 2, 40);
  y.forEach((v, i) => buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 44 + i * 2));
  return buf;
};
mkdirSync(OUT, { recursive: true });

const wav = join(tmpdir(), `melora-eval-${process.pid}.wav`);
synthesizeSpeech(text, wav, { voice, rate: -2 });
const src = readWav(wav);
rmSync(wav, { force: true });
const speech = resample(src.samples, src.sampleRate, RENDER_RATE);
const seconds = speech.length / RENDER_RATE;

const piano = await loadPiano(join(process.cwd(), '.cache', 'salamander'));
const asComposition = (notes: TalkNote[], pedal: { start: number; end: number }[] = []): Composition => {
  const events: NoteEvent[] = notes.map((n) => ({ ...n, trackId: 'accompaniment', part: pedal.length ? 'accompaniment' : 'melody' }));
  return { tempoMap: [{ beat: 0, bpm: 60 }], lengthBeats: seconds, notes: events, pedal } as unknown as Composition;
};
const normalize = (x: Float32Array, peak = 0.89) => {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  return x.map((v) => (v * peak) / (m || 1));
};

const results: [string, number][] = [];
const save = (name: string, audio: Float32Array) => {
  const score = spectralSimilarity(speech, audio, RENDER_RATE);
  results.push([name, score]);
  writeFileSync(join(OUT, `compare-${name}.mp3`), encodeMp3(normalize(audio)));
  if (WAV_DIR) writeFileSync(join(WAV_DIR, `${name}.wav`), wav16k(normalize(audio)));
};

save('0-voice-itself', speech);

// Old method: strike the keys that match the voice.
save('1-key-strikes', renderComposition(asComposition(speechToPiano(src.samples, src.sampleRate)), piano));

// Talk box: piano chords shaped by the voice.
const carrierPlan = planCarrier(seconds);
const carrier = renderComposition(asComposition(carrierPlan.notes, carrierPlan.pedal), piano, { reverb: 0 });
save('2-piano-chords-alone', carrier.subarray(0, speech.length));

const variants: Record<string, TalkboxOptions> = {
  '3-talkbox': {},
  '4-talkbox-sharper': { speechSmoothing: { minHz: 200, fraction: 0.12 }, carrierSmoothing: { minHz: 500, fraction: 0.35 } },
  '5-talkbox-with-piano': { dry: 0.15 },
};
for (const [name, options] of Object.entries(variants)) {
  save(name, talkbox(speech, carrier, RENDER_RATE, options));
}

// Talk box with a melody that follows the words.
const tune = voiceMelody(speech, RENDER_RATE);
const melodyPlan = planCarrier(seconds, { melody: tune });
const melodyCarrier = renderComposition(asComposition(melodyPlan.notes, melodyPlan.pedal), piano, { reverb: 0 });
save('6-melody-alone', melodyCarrier.subarray(0, speech.length));
save('7-talkbox-melody', talkbox(speech, melodyCarrier, RENDER_RATE));
save('8-talkbox-melody-with-piano', talkbox(speech, melodyCarrier, RENDER_RATE, { dry: 0.12 }));
console.log('melody:', tune.map((n) => `${n.pitch}@${n.start.toFixed(2)}`).join(' '));

console.log(`“${text}” (${voice.split(' ')[1]}, ${seconds.toFixed(1)} s)\n`);
for (const [name, score] of results) console.log(`${name.padEnd(24)} similarity to the voice ${score.toFixed(3)}`);
