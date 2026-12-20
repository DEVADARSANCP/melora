/**
 * Prosody: how the message would be SPOKEN.
 *
 * Splits the text into spoken phrases (at punctuation), words and syllables,
 * and marks which syllables carry stress, using the CMU Pronouncing Dictionary
 * (134k English words with stress marks) plus a heuristic for unknown words
 * such as names.
 *
 * Sentence stress differs from dictionary stress: small function words
 * ("I", "you", "the", "was") are spoken weakly even though the dictionary marks
 * them stressed, and the last stressed word of a phrase carries the main
 * ("nuclear") accent: "I miss YOU" is not how people say it; "I MISS you" is.
 */
import { dictionary } from 'cmu-pronouncing-dictionary';
import { countSyllables } from '../interpret';

/** 0 = unstressed, 1 = primary stress, 2 = secondary stress. */
export type Stress = 0 | 1 | 2;

/**
 * statement     falls to a close           "I miss you."
 * exclamation   falls, wider and louder    "Happy birthday!"
 * question      yes/no question, rises     "Are you there?"
 * wh-question   falls but stays open       "Where are you?"
 * continuation  comma: slight rise, breath "Hey, …"
 */
export type PhraseKind = 'statement' | 'exclamation' | 'question' | 'wh-question' | 'continuation';

export interface Syllable {
  /** Spelling of this syllable, for display ("miss", "ing"). */
  text: string;
  word: string;
  /** Index of the word within the whole message. */
  wordIndex: number;
  indexInWord: number;
  syllablesInWord: number;
  /** Stress as spoken in the sentence (function words demoted). */
  stress: Stress;
  functionWord: boolean;
  /** Main accent of the phrase. */
  nuclear: boolean;
}

export interface SpokenPhrase {
  text: string;
  kind: PhraseKind;
  syllables: Syllable[];
  /** True if this phrase ends a sentence (., !, ?) rather than a comma. */
  endsSentence: boolean;
}

const FUNCTION_WORDS = new Set(
  (
    'a an the and but or nor so yet if than that this these those of to in on at by for with from as into onto upon about ' +
    'is am are was were be been being do does did have has had will would shall should can could may might must ' +
    "i me my mine you your yours he him his she her hers it its we us our they them their " +
    "i'm i've i'll i'd you're you've you'll you'd he's she's it's we're we've they're they've there's that's"
  ).split(' '),
);

const WH_WORDS = new Set(['what', 'where', 'when', 'why', 'who', 'whom', 'whose', 'which', 'how']);

interface Pronunciation {
  stresses: Stress[];
}

function lookup(word: string): Pronunciation | null {
  const w = word.toLowerCase();
  const entry = dictionary[w] ?? dictionary[w.replace(/'s$/, '')] ?? dictionary[w.replace(/[^a-z']/g, '')];
  if (!entry) return null;
  const stresses = entry
    .split(' ')
    .filter((ph) => /\d$/.test(ph))
    .map((ph) => Number(ph.slice(-1)) as Stress);
  return stresses.length ? { stresses } : null;
}

/** Fallback for names and unknown words: penultimate stress for 3+ syllables, else first. */
function guessPronunciation(word: string): Pronunciation {
  const n = Math.max(1, countSyllables(word));
  const primary = n >= 3 ? n - 2 : 0;
  return { stresses: Array.from({ length: n }, (_, i) => (i === primary ? 1 : 0) as Stress) };
}

const VOWEL = /[aeiouy]/i;
/** Consonant clusters that can start an English syllable (valid onsets). */
const ONSETS = new Set(
  'b c d f g h j k l m n p q r s t v w x z bl br ch cl cr dr fl fr gl gr pl pr sc sk sl sm sn sp st sw th tr tw wh wr sh ph qu str spr scr thr shr spl squ'.split(
    ' ',
  ),
);

/**
 * Splits a word's spelling into `count` syllables for display (mis-sing,
 * beau-ti-ful). Approximate by design: the count comes from the dictionary,
 * this only decides where to draw the hyphens.
 */
export function splitSpelling(word: string, count: number): string[] {
  if (count <= 1) return [word];
  // Vowel nuclei: groups of vowels (a final silent "e" is not a nucleus).
  const nuclei: [number, number][] = [];
  let i = 0;
  while (i < word.length) {
    if (VOWEL.test(word[i]) && !(word[i].toLowerCase() === 'y' && i === 0)) {
      const start = i;
      while (i < word.length && VOWEL.test(word[i])) i++;
      nuclei.push([start, i]);
    } else i++;
  }
  if (nuclei.length > 1) {
    const [s, e] = nuclei[nuclei.length - 1];
    if (e === word.length && e - s === 1 && word[s].toLowerCase() === 'e') nuclei.pop();
  }
  // Merge or split nuclei until they match the dictionary's syllable count.
  while (nuclei.length > count) {
    // Merge the pair with the shortest consonant gap.
    let best = 0;
    let gap = Infinity;
    for (let k = 0; k < nuclei.length - 1; k++) {
      const g = nuclei[k + 1][0] - nuclei[k][1];
      if (g < gap) {
        gap = g;
        best = k;
      }
    }
    nuclei.splice(best, 2, [nuclei[best][0], nuclei[best + 1][1]]);
  }
  if (nuclei.length < count) {
    // Not enough visible vowels (e.g. "rhythm"): split evenly.
    const size = Math.ceil(word.length / count);
    return Array.from({ length: count }, (_, k) => word.slice(k * size, (k + 1) * size)).filter(Boolean);
  }
  const cuts: number[] = [];
  for (let k = 0; k < nuclei.length - 1; k++) {
    const from = nuclei[k][1];
    const to = nuclei[k + 1][0];
    const cluster = word.slice(from, to).toLowerCase();
    // Double letters split down the middle (mis-sing); otherwise the next
    // syllable takes the longest valid onset (to-ge-ther, birth-day, won-der).
    let cut = from;
    const double = [...cluster].findIndex((ch, k) => k > 0 && ch === cluster[k - 1]);
    if (double > 0) cut = from + double;
    else if (cluster.length > 1) {
      cut = to - 1;
      for (let len = cluster.length; len >= 1; len--) {
        if (ONSETS.has(cluster.slice(-len))) {
          cut = to - len;
          break;
        }
      }
    }
    cuts.push(cut);
  }
  const parts: string[] = [];
  let prev = 0;
  for (const c of cuts) {
    parts.push(word.slice(prev, c));
    prev = c;
  }
  parts.push(word.slice(prev));
  return parts;
}

function phraseKind(delimiter: string, firstWord: string | undefined, isLast: boolean): PhraseKind {
  if (delimiter.includes('?')) return firstWord && WH_WORDS.has(firstWord.toLowerCase()) ? 'wh-question' : 'question';
  if (delimiter.includes('!')) return 'exclamation';
  // A full stop, the end of the text, or a blank line (end of a stanza) closes a sentence.
  if (/[.…]/.test(delimiter) || isLast || (delimiter.match(/\n/g) ?? []).length >= 2) return 'statement';
  return 'continuation'; // comma, semicolon, colon or a single line break: a breath
}

export function analyzeProsody(text: string): SpokenPhrase[] {
  const chunks: { text: string; delimiter: string }[] = [];
  const re = /([^,;:.!?…\n]+)([,;:.!?…\n]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[1].trim()) chunks.push({ text: m[1].trim(), delimiter: m[2] });
    else if (chunks.length && m[2]) chunks[chunks.length - 1].delimiter += m[2];
    if (!m[0]) break;
  }

  const phrases: SpokenPhrase[] = [];
  let wordIndex = 0;
  chunks.forEach((chunk, ci) => {
    const words = chunk.text.match(/[A-Za-z0-9]+(?:'[A-Za-z]+)?/g) ?? [];
    if (!words.length) return;
    const isLast = ci === chunks.length - 1;
    const kind = phraseKind(chunk.delimiter, words[0], isLast);
    const syllables: Syllable[] = [];
    for (const word of words) {
      const pron = lookup(word) ?? guessPronunciation(word);
      const functionWord = FUNCTION_WORDS.has(word.toLowerCase());
      const spelling = splitSpelling(word, pron.stresses.length);
      pron.stresses.forEach((lexical, i) => {
        let stress: Stress = lexical;
        if (functionWord) stress = 0;
        syllables.push({
          text: spelling[i] ?? '',
          word,
          wordIndex,
          indexInWord: i,
          syllablesInWord: pron.stresses.length,
          stress,
          functionWord,
          nuclear: false,
        });
      });
      wordIndex++;
    }
    // A phrase made only of function words still needs an accent: use the last word.
    if (!syllables.some((s) => s.stress === 1)) {
      const lastWord = syllables[syllables.length - 1].wordIndex;
      const candidate = syllables.find((s) => s.wordIndex === lastWord && s.indexInWord === 0)!;
      candidate.stress = 1;
    }
    const nuclear = [...syllables].reverse().find((s) => s.stress === 1)!;
    nuclear.nuclear = true;
    phrases.push({
      text: chunk.text,
      kind,
      syllables,
      endsSentence: kind !== 'continuation',
    });
  });
  return phrases;
}
