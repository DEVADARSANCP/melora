/**
 * Talk box: make an instrument pronounce words.
 *
 * The same idea as a guitar talk box or a vocoder. The instrument (the
 * "carrier") plays music; the voice (the "modulator") is never heard. From the
 * voice we take only its spectral envelope: the resonances of the mouth and
 * throat (formants) that make "ee" differ from "oo" and "s" differ from "m".
 * Each short frame of the instrument is flattened (its own envelope divided
 * out, keeping its pitches) and re-shaped with the voice's envelope, so the
 * piano's own notes come out shaped like speech.
 *
 * Pure DSP: STFT cross-synthesis with overlap-add. Speech and carrier must share
 * a sample rate.
 */
import { fft } from './analyze';

export interface TalkboxOptions {
  /** Frame size in samples (power of two). Default: ~23 ms at the sample rate. */
  fftSize?: number;
  /** Hop in samples. Default: fftSize / 4 (75% overlap). */
  hop?: number;
  /** Voice envelope smoothing: width = max(minHz, fraction × frequency). Must be wider than the voice's harmonics. */
  speechSmoothing?: { minHz: number; fraction: number };
  /** Instrument envelope smoothing (whitening). Wider, so the piano's pitches survive. */
  carrierSmoothing?: { minHz: number; fraction: number };
  /** Limit on how much a band of the instrument may be boosted, dB. */
  maxBoostDb?: number;
  /** 0–1: how much of the plain instrument to mix back in under the talking sound. */
  dry?: number;
}

const DEFAULTS: Omit<Required<TalkboxOptions>, 'fftSize' | 'hop'> = {
  speechSmoothing: { minHz: 260, fraction: 0.16 },
  carrierSmoothing: { minHz: 420, fraction: 0.3 },
  maxBoostDb: 36,
  dry: 0,
};

/** Smooth a magnitude spectrum with a window that widens with frequency (prefix sums, O(n)). */
function smoothEnvelope(mag: Float64Array, binHz: number, minHz: number, fraction: number, out: Float64Array): void {
  const n = mag.length;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + mag[i] * mag[i];
  for (let i = 0; i < n; i++) {
    const half = Math.max(1, Math.round(Math.max(minHz, fraction * i * binHz) / binHz / 2));
    const lo = Math.max(0, i - half);
    const hi = Math.min(n, i + half + 1);
    out[i] = Math.sqrt((prefix[hi] - prefix[lo]) / (hi - lo)); // RMS over the band
  }
}

export function talkbox(
  speech: Float32Array,
  carrier: Float32Array,
  sampleRate: number,
  opts: TalkboxOptions = {},
): Float32Array {
  const N = opts.fftSize ?? Math.pow(2, Math.round(Math.log2(0.0232 * sampleRate)));
  const o = { ...DEFAULTS, hop: N / 4, ...opts };
  const half = N / 2 + 1;
  const binHz = sampleRate / N;
  const length = Math.min(speech.length, carrier.length);
  const out = new Float32Array(length);
  const norm = new Float32Array(length);
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const maxGain = Math.pow(10, o.maxBoostDb / 20);

  const sRe = new Float64Array(N);
  const sIm = new Float64Array(N);
  const cRe = new Float64Array(N);
  const cIm = new Float64Array(N);
  const sMag = new Float64Array(half);
  const cMag = new Float64Array(half);
  const sEnv = new Float64Array(half);
  const cEnv = new Float64Array(half);

  for (let start = -N + o.hop; start < length; start += o.hop) {
    for (let i = 0; i < N; i++) {
      const idx = start + i;
      const inside = idx >= 0 && idx < length;
      // Light pre-emphasis on the voice brings out consonants.
      sRe[i] = inside ? (speech[idx] - (idx > 0 ? 0.6 * speech[idx - 1] : 0)) * win[i] : 0;
      cRe[i] = inside ? carrier[idx] * win[i] : 0;
      sIm[i] = 0;
      cIm[i] = 0;
    }
    fft(sRe, sIm);
    fft(cRe, cIm);
    for (let k = 0; k < half; k++) {
      sMag[k] = Math.hypot(sRe[k], sIm[k]);
      cMag[k] = Math.hypot(cRe[k], cIm[k]);
    }
    smoothEnvelope(sMag, binHz, o.speechSmoothing.minHz, o.speechSmoothing.fraction, sEnv);
    smoothEnvelope(cMag, binHz, o.carrierSmoothing.minHz, o.carrierSmoothing.fraction, cEnv);

    // Carrier spectrum: whitened, then shaped by the voice.
    let cFloor = 0;
    for (let k = 0; k < half; k++) cFloor = Math.max(cFloor, cEnv[k]);
    cFloor *= 1e-4;
    for (let k = 0; k < half; k++) {
      const gain = Math.min(maxGain, sEnv[k] / Math.max(cEnv[k], cFloor));
      const g = gain + o.dry;
      cRe[k] *= g;
      cIm[k] *= g;
      if (k > 0 && k < N / 2) {
        cRe[N - k] = cRe[k];
        cIm[N - k] = -cIm[k];
      }
    }
    // Inverse FFT via conjugation.
    for (let i = 0; i < N; i++) cIm[i] = -cIm[i];
    fft(cRe, cIm);
    for (let i = 0; i < N; i++) {
      const idx = start + i;
      if (idx < 0 || idx >= length) continue;
      out[idx] += (cRe[i] / N) * win[i];
      norm[idx] += win[i] * win[i];
    }
  }
  for (let i = 0; i < length; i++) if (norm[i] > 1e-6) out[i] /= norm[i];
  return out;
}
