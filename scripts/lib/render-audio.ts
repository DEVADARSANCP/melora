/**
 * Offline audio renderer for listening samples (Node only, not used by the app).
 *
 * Renders a Composition with the Salamander Grand Piano samples (recorded by
 * Alexander Holm, CC-BY 3.0; hosted by the Tone.js project), the same sample
 * set the web app will use. Samples exist every minor third; other notes are
 * pitch-shifted from the nearest one. Adds the sustain pedal, a damper release
 * and a light room reverb, then encodes MP3.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MPEGDecoder } from 'mpg123-decoder';
import { Mp3Encoder } from '@breezystack/lamejs';
import type { Composition } from '../../src/music';

const SAMPLE_URL = 'https://tonejs.github.io/audio/salamander/';
const RATE = 44100;
const NOTE_OFFSETS: Record<string, number> = { C: 0, Ds: 3, Fs: 6, A: 9 };

interface PianoSample {
  midi: number;
  data: Float32Array;
}

function sampleNames(): { name: string; midi: number }[] {
  const out = [{ name: 'A0', midi: 21 }];
  for (let octave = 1; octave <= 7; octave++) {
    for (const [n, off] of Object.entries(NOTE_OFFSETS)) out.push({ name: `${n}${octave}`, midi: 12 * (octave + 1) + off });
  }
  out.push({ name: 'C8', midi: 108 });
  return out;
}

/** Downloads (once, cached) and decodes the piano samples. */
export async function loadPiano(cacheDir: string): Promise<PianoSample[]> {
  mkdirSync(cacheDir, { recursive: true });
  const samples: PianoSample[] = [];
  for (const { name, midi } of sampleNames()) {
    const file = join(cacheDir, `${name}.mp3`);
    if (!existsSync(file)) {
      const res = await fetch(`${SAMPLE_URL}${name}.mp3`);
      if (!res.ok) throw new Error(`Could not download piano sample ${name}: HTTP ${res.status}`);
      writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    }
    // Decode in small chunks with a fresh decoder per file: feeding whole files
    // makes the WebAssembly decoder fail when memory is tight.
    const decoder = new MPEGDecoder();
    await decoder.ready;
    const bytes = new Uint8Array(readFileSync(file));
    const parts: Float32Array[] = [];
    let sampleRate = RATE;
    for (let i = 0; i < bytes.length; i += 16384) {
      const out = decoder.decode(bytes.subarray(i, i + 16384));
      if (!out.samplesDecoded) continue;
      sampleRate = out.sampleRate;
      const mono = new Float32Array(out.samplesDecoded);
      for (const ch of out.channelData) for (let k = 0; k < out.samplesDecoded; k++) mono[k] += ch[k] / out.channelData.length;
      parts.push(mono);
    }
    decoder.free();
    const length = parts.reduce((n, p) => n + p.length, 0);
    if (!length) throw new Error(`Could not decode piano sample ${name} (delete .cache/ and retry)`);
    let data = new Float32Array(length);
    let offset = 0;
    for (const p of parts) {
      data.set(p, offset);
      offset += p.length;
    }
    if (sampleRate !== RATE) {
      // Resample to 44.1 kHz (linear).
      const ratio = sampleRate / RATE;
      const out = new Float32Array(Math.floor(length / ratio));
      for (let i = 0; i < out.length; i++) {
        const p = i * ratio;
        const j = Math.floor(p);
        out[i] = data[j] + (data[Math.min(j + 1, length - 1)] - data[j]) * (p - j);
      }
      data = out;
    }
    samples.push({ midi, data });
  }
  return samples;
}

/** Beat → seconds through the composition's tempo map. */
function beatToSeconds(c: Composition, beat: number): number {
  let seconds = 0;
  for (let i = 0; i < c.tempoMap.length; i++) {
    const segStart = c.tempoMap[i].beat;
    const segEnd = i + 1 < c.tempoMap.length ? c.tempoMap[i + 1].beat : Infinity;
    if (beat <= segStart) break;
    seconds += ((Math.min(beat, segEnd) - segStart) * 60) / c.tempoMap[i].bpm;
  }
  return seconds;
}

/** Simple Freeverb-style room reverb (mono). */
function reverb(dry: Float32Array, wet = 0.16): Float32Array {
  const combs = [1557, 1617, 1491, 1422, 1277, 1356].map((len) => ({ buf: new Float32Array(len), i: 0, store: 0 }));
  const allpasses = [556, 441, 225].map((len) => ({ buf: new Float32Array(len), i: 0 }));
  const feedback = 0.8;
  const damp = 0.3;
  const out = new Float32Array(dry.length);
  for (let n = 0; n < dry.length; n++) {
    const input = dry[n] * 0.015;
    let sum = 0;
    for (const c of combs) {
      const y = c.buf[c.i];
      c.store = y * (1 - damp) + c.store * damp;
      c.buf[c.i] = input + c.store * feedback;
      c.i = (c.i + 1) % c.buf.length;
      sum += y;
    }
    for (const a of allpasses) {
      const b = a.buf[a.i];
      a.buf[a.i] = sum + b * 0.5;
      a.i = (a.i + 1) % a.buf.length;
      sum = b - sum;
    }
    out[n] = dry[n] * (1 - wet) + sum * wet * 3;
  }
  return out;
}

export function renderComposition(c: Composition, piano: PianoSample[], opts: { reverb?: number } = {}): Float32Array {
  const tail = 3;
  const totalSeconds = beatToSeconds(c, c.lengthBeats) + tail;
  const mix = new Float32Array(Math.ceil(totalSeconds * RATE));
  const DAMPER = 0.12; // seconds for the damper to stop the string

  for (const note of c.notes) {
    const startSec = beatToSeconds(c, note.start);
    let endBeat = note.start + note.duration;
    if (note.part === 'accompaniment') {
      // The pedal (written on the accompaniment track) holds notes until it lifts.
      const held = c.pedal.find((p) => endBeat >= p.start && endBeat <= p.end);
      if (held) endBeat = held.end;
    }
    const endSec = beatToSeconds(c, endBeat);

    const sample = piano.reduce((best, s) => (Math.abs(s.midi - note.pitch) < Math.abs(best.midi - note.pitch) ? s : best));
    const rate = Math.pow(2, (note.pitch - sample.midi) / 12);
    const v = note.velocity / 127;
    const gain = 0.08 + 0.92 * v * v;

    const startIdx = Math.floor(startSec * RATE);
    const endIdx = Math.floor(endSec * RATE);
    const data = sample.data;
    for (let i = 0; ; i++) {
      const pos = i * rate;
      const j = Math.floor(pos);
      if (j + 1 >= data.length) break;
      const outIdx = startIdx + i;
      if (outIdx >= mix.length) break;
      let env = 1;
      if (outIdx > endIdx) {
        env = Math.exp(-(outIdx - endIdx) / (DAMPER * RATE * 0.25));
        if (env < 0.0005) break;
      }
      const s = data[j] + (data[j + 1] - data[j]) * (pos - j);
      mix[outIdx] += s * gain * env;
    }
  }

  const out = opts.reverb === 0 ? mix : reverb(mix, opts.reverb);
  let peak = 0;
  for (const s of out) peak = Math.max(peak, Math.abs(s));
  const norm = peak > 0 ? 0.89 / peak : 1;
  for (let i = 0; i < out.length; i++) out[i] *= norm;
  // Short fade-out at the very end of the tail.
  const fade = Math.floor(0.5 * RATE);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i] *= i / fade;
  return out;
}

export const RENDER_RATE = RATE;

export function encodeMp3(samples: Float32Array, kbps = 160): Uint8Array {
  const encoder = new Mp3Encoder(1, RATE, kbps);
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767)));
  const chunks: Uint8Array[] = [];
  const block = 1152;
  for (let i = 0; i < pcm.length; i += block) {
    const out = encoder.encodeBuffer(pcm.subarray(i, i + block));
    if (out.length) chunks.push(new Uint8Array(out));
  }
  const end = encoder.flush();
  if (end.length) chunks.push(new Uint8Array(end));
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    result.set(c, offset);
    offset += c.length;
  }
  return result;
}
