/**
 * Text interpretation: turns words into a small set of musical intentions.
 *
 * This first version is a transparent rule-based reader (keyword lexicon +
 * syllable heuristics). Later an LLM can replace this module, as long as it
 * returns the same Interpretation shape. The engine never asks it for notes.
 */
import type { Mood } from './types';

export interface Interpretation {
  text: string;
  /** Name or key word that seeds the motif rhythm. */
  focusWord: string | null;
  /** True if the focus word looks like a person's name. */
  focusIsName: boolean;
  /** Syllables in the focus word (drives the motif's note count). */
  syllables: number;
  /** Index of the stressed syllable (drives which motif note is longest). */
  stress: number;
  suggestedMood: Mood;
  occasion: string | null;
  /** 0–1: exclamation marks, capitals, energetic words. */
  energy: number;
  /** True if the text ends with a question. */
  questioning: boolean;
}

const MOOD_WORDS: Record<Mood, string[]> = {
  happy: ['happy', 'birthday', 'celebrate', 'celebration', 'congrats', 'congratulations', 'joy', 'fun', 'party', 'yay', 'smile', 'laugh', 'wonderful', 'amazing', 'cheers', 'awesome', 'great'],
  sad: ['sad', 'miss', 'missing', 'sorry', 'loss', 'lost', 'tears', 'cry', 'crying', 'grief', 'alone', 'gone', 'pain', 'hurt', 'broken', 'rest in peace', 'mourn'],
  nostalgic: ['remember', 'memories', 'memory', 'childhood', 'old', 'back then', 'years ago', 'summer', 'home', 'used to', 'those days', 'once', 'goodbye', 'farewell'],
  romantic: ['love', 'darling', 'heart', 'forever', 'kiss', 'together', 'beloved', 'valentine', 'sweetheart', 'anniversary', 'marry', 'wedding', 'romance', 'yours'],
  dreamy: ['dream', 'dreams', 'stars', 'night', 'moon', 'sky', 'clouds', 'float', 'wonder', 'sleep', 'magic', 'ocean', 'drift'],
  hopeful: ['hope', 'future', 'tomorrow', 'believe', 'new', 'begin', 'beginning', 'journey', 'grow', 'rise', 'strong', 'light', 'wish', 'luck', 'good luck', 'encourage', 'you can'],
  epic: ['epic', 'adventure', 'wonder', 'legend', 'legendary', 'majestic', 'glory', 'brave', 'hero', 'heroes', 'victory', 'discover', 'kingdom', 'mountain', 'mountains', 'sky', 'giants', 'ancient', 'triumph'],
};

const OCCASIONS: [string, string[]][] = [
  ['birthday', ['birthday', 'bday']],
  ['love', ['love', 'valentine', 'anniversary', 'wedding']],
  ['farewell', ['goodbye', 'farewell', 'miss you']],
  ['celebration', ['congrats', 'congratulations', 'celebrate', 'party']],
  ['gratitude', ['thank', 'thanks', 'grateful']],
  ['encouragement', ['good luck', 'you can', 'believe in you', 'proud']],
  ['nostalgia', ['remember', 'memories', 'those days']],
];

const STOPWORDS = new Set(
  'i me my you your we our the a an and or but to for of in on at with this that these those is are was were be been may might will would can could hope happy birthday dear love thank thanks merry good best just so very all it its from have has had wish wishing year day new hello hi hey'.split(
    ' ',
  ),
);

/** Heuristic English syllable count (good enough for names and short words). */
export function countSyllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const stripped = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  // Vowel groups; "y" counts as a vowel when it is not starting a new syllable (Ma-ya).
  const groups = stripped.match(/[aeiou]+y?|y(?![aeiou])/g);
  return Math.max(1, groups ? groups.length : 1);
}

/**
 * Stress guess: two-syllable words lean on the first syllable, longer words on
 * the penultimate (De-va-DAR-san, Ma-RI-a). It only shapes rhythm, so an
 * occasional miss is harmless.
 */
function guessStress(syllables: number): number {
  if (syllables <= 2) return 0;
  return syllables - 2;
}

function findFocusWord(text: string): { word: string; isName: boolean } | null {
  const sentences = text.split(/[.!?\n]+/);
  // 1. A capitalised word that is not the first word of its sentence (likely a name).
  for (const sentence of sentences) {
    const words = sentence.trim().split(/[\s,;:]+/).filter(Boolean);
    for (let i = 1; i < words.length; i++) {
      const raw = words[i].replace(/[^A-Za-z'-]/g, '');
      if (/^[A-Z][a-z]/.test(raw) && !STOPWORDS.has(raw.toLowerCase())) return { word: raw, isName: true };
    }
  }
  // 2. Otherwise an emotionally loaded word, else the longest meaningful word.
  const words = text
    .split(/[^A-Za-z'-]+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w.toLowerCase()));
  if (words.length === 0) return null;
  const lexicon = new Set(Object.values(MOOD_WORDS).flat());
  const loaded = words.filter((w) => lexicon.has(w.toLowerCase()));
  const pool = loaded.length ? loaded : words;
  return { word: pool.reduce((a, b) => (b.length > a.length ? b : a)), isName: false };
}

export function suggestMood(text: string): Mood {
  const lower = ` ${text.toLowerCase()} `;
  const scores: Record<Mood, number> = { happy: 0, sad: 0, nostalgic: 0, romantic: 0, dreamy: 0, hopeful: 0, epic: 0 };
  for (const [mood, words] of Object.entries(MOOD_WORDS) as [Mood, string[]][]) {
    for (const word of words) {
      const re = new RegExp(`[^a-z]${word.replace(/ /g, '\\s+')}[^a-z]`, 'g');
      scores[mood] += (lower.match(re) ?? []).length;
    }
  }
  let best: Mood = 'hopeful';
  let bestScore = 0;
  for (const mood of Object.keys(scores) as Mood[]) {
    if (scores[mood] > bestScore) {
      best = mood;
      bestScore = scores[mood];
    }
  }
  return best;
}

export function interpretText(text: string): Interpretation {
  const clean = text.trim();
  const lower = clean.toLowerCase();
  const focus = findFocusWord(clean);
  const focusWord = focus?.word ?? null;
  const syllables = focusWord ? Math.min(6, Math.max(1, countSyllables(focusWord))) : 3;
  const occasion = OCCASIONS.find(([, keys]) => keys.some((k) => lower.includes(k)))?.[0] ?? null;
  const exclamations = (clean.match(/!/g) ?? []).length;
  const energyWords = (lower.match(/\b(yay|wow|amazing|awesome|party|celebrate|congrats)\b/g) ?? []).length;
  const energy = Math.min(1, exclamations * 0.25 + energyWords * 0.2);
  return {
    text: clean,
    focusWord,
    focusIsName: focus?.isName ?? false,
    syllables,
    stress: guessStress(syllables),
    suggestedMood: suggestMood(clean),
    occasion,
    energy,
    questioning: /\?\s*$/.test(clean),
  };
}
