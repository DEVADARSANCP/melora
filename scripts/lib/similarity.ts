/**
 * How much does a rendering "look like" the voice? A rough, objective proxy
 * for intelligibility, used to compare methods and settings before listening.
 *
 * Both signals become log-mel spectrograms (40 bands, 10 ms hop). Each band's
 * average over time is removed (so a constant tone colour does not count),
 * then we correlate the two spectral shapes frame by frame over the frames
 * where the voice is actually speaking. 1 = identical shapes, 0 = unrelated.
 */
import { fft } from '../../src/music/talking/analyze';

function logMel(x: Float32Array, rate: number, bands = 40): Float64Array[] {
  const N = 1024;
  const hop = Math.round(rate * 0.01);
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const mel = (f: number) => 2595 * Math.log10(1 + f / 700);
  const imel = (m: number) => 700 * (Math.pow(10, m / 2595) - 1);
  const edges = Array.from({ length: bands + 2 }, (_, i) => imel(mel(80) + ((mel(7600) - mel(80)) * i) / (bands + 1)));
  const frames: Float64Array[] = [];
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let s = 0; s + N <= x.length; s += hop) {
    for (let i = 0; i < N; i++) {
      re[i] = x[s + i] * win[i];
      im[i] = 0;
    }
    fft(re, im);
    const out = new Float64Array(bands);
    for (let b = 0; b < bands; b++) {
      let e = 0;
      for (let k = Math.floor((edges[b] * N) / rate); k <= Math.ceil((edges[b + 2] * N) / rate); k++) {
        const f = (k * rate) / N;
        const w = f < edges[b + 1] ? (f - edges[b]) / (edges[b + 1] - edges[b]) : (edges[b + 2] - f) / (edges[b + 2] - edges[b + 1]);
        if (w > 0) e += w * (re[k] * re[k] + im[k] * im[k]);
      }
      out[b] = 10 * Math.log10(e + 1e-10);
    }
    frames.push(out);
  }
  return frames;
}

export function spectralSimilarity(voice: Float32Array, render: Float32Array, rate: number): number {
  const a = logMel(voice, rate);
  const b = logMel(render, rate);
  const n = Math.min(a.length, b.length);
  const bands = a[0].length;
  const loud = a.slice(0, n).map((f) => Math.max(...f));
  const top = Math.max(...loud);
  const speaking = [...Array(n).keys()].filter((i) => loud[i] > top - 35);
  const centre = (frames: Float64Array[]) => {
    const mean = new Float64Array(bands);
    for (const i of speaking) for (let k = 0; k < bands; k++) mean[k] += frames[i][k] / speaking.length;
    return (i: number) => frames[i].map((v, k) => v - mean[k]);
  };
  const ca = centre(a);
  const cb = centre(b);
  let sum = 0;
  for (const i of speaking) {
    const x = ca(i);
    const y = cb(i);
    const mx = x.reduce((s, v) => s + v, 0) / bands;
    const my = y.reduce((s, v) => s + v, 0) / bands;
    let num = 0;
    let dx = 0;
    let dy = 0;
    for (let k = 0; k < bands; k++) {
      num += (x[k] - mx) * (y[k] - my);
      dx += (x[k] - mx) ** 2;
      dy += (y[k] - my) ** 2;
    }
    sum += dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
  }
  return sum / speaking.length;
}

export function resample(x: Float32Array, from: number, to: number): Float32Array {
  const ratio = from / to;
  const out = new Float32Array(Math.floor(x.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const pos = i * ratio;
    const j = Math.floor(pos);
    out[i] = (x[j] ?? 0) + ((x[j + 1] ?? 0) - (x[j] ?? 0)) * (pos - j);
  }
  return out;
}
