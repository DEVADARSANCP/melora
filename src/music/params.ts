/**
 * Request type and the parameter choices shared by every composition setting.
 */
import type { CompositionLength, CompositionSetting, InstrumentId, Key, Mood } from './types';
import { interpretText } from './interpret';
import { MOODS } from './moods';
import { createRng, hashString } from './random';

export interface ComposeRequest {
  text: string;
  /** Omit to use the mood suggested by the text. */
  mood?: Mood;
  length?: CompositionLength;
  /** Tonic pitch class (0–11). Omit to let the engine choose. */
  tonic?: number;
  /** Override BPM. */
  tempo?: number;
  instrument?: InstrumentId;
  /** 0 = the canonical result for this input; other values give alternatives. */
  variation?: number;
  /** Default 'speech' (falls back to 'theme' when the text has no words). */
  setting?: CompositionSetting;
}

/** Choices shared by both settings, derived deterministically from the request. */
export function chooseParameters(request: ComposeRequest) {
  const text = request.text ?? '';
  const interp = interpretText(text);
  const mood = request.mood ?? interp.suggestedMood;
  const profile = MOODS[mood];
  // Length is deliberately not part of the seed: a longer version is the same
  // piece (same key, tempo, motif, opening phrases) extended, not a new one.
  const seed = hashString(`${text.trim().toLowerCase()}|${mood}|${request.variation ?? 0}`);
  const rng = createRng(seed);
  const key: Key = { tonic: request.tonic ?? rng.fork('key').pick(profile.tonics), mode: profile.mode };
  const beatsPerBar = rng.fork('meter').weighted(profile.meters);
  const [tMin, tMax] = profile.tempo;
  const tempoPosition = Math.min(1, 0.6 * rng.fork('tempo').next() + 0.4 * interp.energy);
  const tempo = request.tempo ?? Math.round(tMin + (tMax - tMin) * tempoPosition);
  return { text, interp, mood, profile, seed, rng, key, beatsPerBar, tempo, instrument: request.instrument ?? 'piano' };
}

export function makeTitle(text: string, focusWord: string | null, isName: boolean, occasion: string | null): string {
  if (focusWord && isName) {
    return occasion === 'birthday' ? `${focusWord}'s Birthday Song` : `For ${focusWord}`;
  }
  const words = text.trim().split(/\s+/).filter(Boolean).slice(0, 4).join(' ');
  return words ? words.replace(/[.,!?;:]+$/, '') : 'Untitled Melody';
}
