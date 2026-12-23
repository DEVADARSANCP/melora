/**
 * Turn any recorded or uploaded audio into mono samples at the analysis rate.
 * Resampling happens in an OfflineAudioContext, so the browser does the work.
 */
/** Full-quality rate: the talk box output is played back at this rate. */
export const ANALYSIS_RATE = 44100;

export interface VoiceClip {
  samples: Float32Array;
  sampleRate: number;
  seconds: number;
  /** The decoded clip, for playing the source back. */
  buffer: AudioBuffer;
}

export async function decodeVoice(data: ArrayBuffer | Blob): Promise<VoiceClip> {
  const bytes = data instanceof Blob ? await data.arrayBuffer() : data;
  const probe = new OfflineAudioContext(1, 1, ANALYSIS_RATE);
  const decoded = await probe.decodeAudioData(bytes.slice(0));
  const length = Math.max(1, Math.ceil(decoded.duration * ANALYSIS_RATE));
  const offline = new OfflineAudioContext(1, length, ANALYSIS_RATE); // mixes down to mono
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  return {
    samples: rendered.getChannelData(0),
    sampleRate: ANALYSIS_RATE,
    seconds: decoded.duration,
    buffer: decoded,
  };
}
