/**
 * Browser piano: the Salamander Grand Piano samples (Alexander Holm, CC-BY 3.0,
 * hosted by the Tone.js project) in a Tone.js Sampler, the same instrument the
 * offline renderer uses. Notes are scheduled on the Transport so playback can be
 * stopped cleanly.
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

let sampler: Tone.Sampler | null = null;
let loading: Promise<Tone.Sampler> | null = null;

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

export function loadPiano(): Promise<Tone.Sampler> {
  if (sampler) return Promise.resolve(sampler);
  loading ??= new Promise((resolve, reject) => {
    const reverb = new Tone.Reverb({ decay: 1.8, wet: 0.16 }).toDestination();
    const s = new Tone.Sampler({
      urls: sampleUrls(),
      baseUrl: BASE_URL,
      release: 0.12, // the damper: short notes stop like a real key being let go
      onload: () => {
        sampler = s;
        resolve(s);
      },
      onerror: (e) => {
        loading = null;
        reject(e);
      },
    }).connect(reverb);
  });
  return loading;
}

let sourceNode: AudioBufferSourceNode | null = null;

/** Play notes from the start; resolves the end time (in Transport seconds). */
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

/** Play the analysed source voice (for comparison). */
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
  transport.start(); // drives the playhead
  return buffer.duration;
}

export function stopAll(): void {
  const transport = Tone.getTransport();
  transport.stop();
  transport.cancel();
  sampler?.releaseAll();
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
