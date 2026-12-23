/**
 * Browser piano: the Salamander Grand Piano samples (Alexander Holm, CC-BY 3.0,
 * hosted by the Tone.js project), the same instrument the offline renderer uses.
 *
 * The samples are downloaded once into ToneAudioBuffers and shared by the live
 * Sampler (for playing notes) and by offline renders (for the talk box, which
 * needs the piano's audio before it can shape it).
 */
import * as Tone from 'tone';

const BASE_URL = 'https://tonejs.github.io/audio/salamander/';

export interface PlayableNote {
  pitch: number;
  /** Seconds. */
  start: number;
  /** Seconds. */
  duration: number;
  velocity: number;
}

function sampleUrls(): Record<string, string> {
  const urls: Record<string, string> = { A0: 'A0.mp3', C8: 'C8.mp3' };
  for (let octave = 1; octave <= 7; octave++) {
    urls[`C${octave}`] = `C${octave}.mp3`;
    urls[`D#${octave}`] = `Ds${octave}.mp3`;
    urls[`F#${octave}`] = `Fs${octave}.mp3`;
    urls[`A${octave}`] = `A${octave}.mp3`;
  }
  return urls;
}

let buffers: Promise<Record<string, Tone.ToneAudioBuffer>> | null = null;

function loadBuffers(): Promise<Record<string, Tone.ToneAudioBuffer>> {
  buffers ??= new Promise((resolve, reject) => {
    const urls = sampleUrls();
    const set: Tone.ToneAudioBuffers = new Tone.ToneAudioBuffers({
      urls,
      baseUrl: BASE_URL,
      onload: () => resolve(Object.fromEntries(Object.keys(urls).map((note) => [note, set.get(note)]))),
      onerror: (e) => {
        buffers = null;
        reject(e);
      },
    });
  });
  return buffers;
}

let sampler: Promise<Tone.Sampler> | null = null;

export function loadPiano(): Promise<Tone.Sampler> {
  sampler ??= loadBuffers().then((urls) => {
    const reverb = new Tone.Reverb({ decay: 1.8, wet: 0.16 }).toDestination();
    // Short release: the damper stops short notes like a real key being let go.
    return new Tone.Sampler({ urls, release: 0.12 }).connect(reverb);
  });
  return sampler;
}

/**
 * Render notes to audio without playing them (faster than real time).
 * Notes are held for their full duration (the pedal is written into them).
 */
export async function renderPiano(notes: PlayableNote[], seconds: number, sampleRate = 44100): Promise<Float32Array> {
  const urls = await loadBuffers();
  const rendered = await Tone.Offline(
    () => {
      const piano = new Tone.Sampler({ urls, release: 0.4 }).toDestination();
      for (const n of notes) {
        piano.triggerAttackRelease(Tone.Frequency(n.pitch, 'midi').toNote(), n.duration, n.start, n.velocity / 127);
      }
    },
    seconds,
    1,
    sampleRate,
  );
  return rendered.getChannelData(0);
}

let sourceNode: AudioBufferSourceNode | null = null;

/** Play notes from the start; resolves the length in seconds. */
export async function playNotes(notes: PlayableNote[]): Promise<number> {
  await Tone.start();
  const piano = await loadPiano();
  stopAll();
  const transport = Tone.getTransport();
  for (const n of notes) {
    const name = Tone.Frequency(n.pitch, 'midi').toNote();
    transport.schedule((time) => piano.triggerAttackRelease(name, n.duration, time, n.velocity / 127), n.start);
  }
  transport.position = 0;
  transport.start('+0.05');
  return notes.reduce((end, n) => Math.max(end, n.start + n.duration), 0) + 0.3;
}

/** Play rendered audio; the Transport runs alongside it to drive the playhead. */
export async function playBuffer(buffer: AudioBuffer): Promise<number> {
  await Tone.start();
  stopAll();
  const ctx = Tone.getContext().rawContext as AudioContext;
  sourceNode = ctx.createBufferSource();
  sourceNode.buffer = buffer;
  sourceNode.connect(ctx.destination);
  sourceNode.start();
  const transport = Tone.getTransport();
  transport.position = 0;
  transport.start();
  return buffer.duration;
}

/** Wrap samples in an AudioBuffer for playback. */
export function toAudioBuffer(samples: Float32Array, sampleRate: number): AudioBuffer {
  const ctx = Tone.getContext().rawContext as AudioContext;
  const buffer = ctx.createBuffer(1, samples.length, sampleRate);
  buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
  return buffer;
}

export function stopAll(): void {
  const transport = Tone.getTransport();
  transport.stop();
  transport.cancel();
  void sampler?.then((s) => s.releaseAll());
  if (sourceNode) {
    try {
      sourceNode.stop();
    } catch {
      /* already stopped */
    }
    sourceNode.disconnect();
    sourceNode = null;
  }
}

/** Seconds since playback started (0 when stopped). */
export function playheadSeconds(): number {
  const transport = Tone.getTransport();
  return transport.state === 'started' ? transport.seconds : 0;
}
