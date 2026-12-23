/**
 * A spoken reference for the talking piano (Node, Windows, offline).
 *
 * Uses the built-in Windows speech synthesizer (System.Speech) to read the text
 * into a WAV file. The voice is never heard in the output: it is only analysed,
 * so the piano can copy its vowels, rhythm and intonation. A recording of a real
 * voice (any 16-bit PCM WAV) can be used instead.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface SpeakOptions {
  voice?: string;
  /** -10 (slow) … 10 (fast). Slower speech is easier to recognise on the piano. */
  rate?: number;
}

export function synthesizeSpeech(text: string, outWav: string, opts: SpeakOptions = {}): void {
  const dir = mkdtempSync(join(tmpdir(), 'melora-tts-'));
  const textFile = join(dir, 'text.txt');
  writeFileSync(textFile, text, 'utf-8');
  const script = [
    'Add-Type -AssemblyName System.Speech',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    opts.voice ? `$s.SelectVoice('${opts.voice.replace(/'/g, "''")}')` : '',
    `$s.Rate = ${Math.round(opts.rate ?? -1)}`,
    '$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
    `$s.SetOutputToWaveFile('${outWav.replace(/'/g, "''")}', $fmt)`,
    `$s.Speak([IO.File]::ReadAllText('${textFile.replace(/'/g, "''")}'))`,
    '$s.Dispose()',
  ]
    .filter(Boolean)
    .join('; ');
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'pipe' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Names of the installed Windows voices. */
export function listVoices(): string[] {
  const out = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name }',
    ],
    { encoding: 'utf-8' },
  );
  return out
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/** Read a PCM WAV (8/16/24/32-bit int or 32-bit float), mixed down to mono. */
export function readWav(path: string): { samples: Float32Array; sampleRate: number } {
  const buf = readFileSync(path);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error(`${path} is not a WAV file`);
  let offset = 12;
  let format = 1;
  let channels = 1;
  let sampleRate = 22050;
  let bits = 16;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      format = buf.readUInt16LE(body);
      channels = buf.readUInt16LE(body + 2);
      sampleRate = buf.readUInt32LE(body + 4);
      bits = buf.readUInt16LE(body + 14);
      if (format === 0xfffe) format = buf.readUInt16LE(body + 24); // WAVE_FORMAT_EXTENSIBLE
    } else if (id === 'data') {
      const bytes = bits / 8;
      const frames = Math.floor(Math.min(size, buf.length - body) / (bytes * channels));
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let ch = 0; ch < channels; ch++) {
          const at = body + (i * channels + ch) * bytes;
          if (format === 3) sum += buf.readFloatLE(at);
          else if (bits === 16) sum += buf.readInt16LE(at) / 32768;
          else if (bits === 24) sum += buf.readIntLE(at, 3) / 8388608;
          else if (bits === 32) sum += buf.readInt32LE(at) / 2147483648;
          else sum += (buf[at] - 128) / 128;
        }
        samples[i] = sum / channels;
      }
      return { samples, sampleRate };
    }
    offset = body + size + (size % 2);
  }
  throw new Error(`${path} has no audio data`);
}
