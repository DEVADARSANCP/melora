/** Dev helper: print a composition bar by bar (chords + melody) for reading. */
import { compose, type Mood } from '../src/music';
import { spellDegree, spellInKey } from '../src/music/scales';

const [, , mood = 'happy', ...words] = process.argv;
const text = words.join(' ') || 'Happy Birthday, Maya. I hope this year brings you beautiful memories.';
const c = compose({ text, mood: mood as Mood });
const [bpb] = c.timeSignature;
console.log(`${c.title} — ${c.description}`);
for (let bar = 0; bar < c.bars; bar++) {
  const s = bar * bpb, e = s + bpb;
  const chords = c.chords.filter((ch) => ch.start >= s && ch.start < e).map((ch) => `${ch.roman}(${ch.name})`).join(' ');
  const mel = c.notes.filter((n) => n.part === 'melody' && n.start >= s && n.start < e)
    .map((n) => `${n.lyric ? n.lyric + '=' : ''}${(n.degree !== undefined ? spellDegree(n.pitch, n.degree, c.key) : spellInKey(n.pitch, c.key))}@${+(n.start - s).toFixed(2)}`).join(' ');
  const section = c.sections.find((x) => x.startBar === bar);
  console.log(`${section ? section.label.padEnd(5) : '     '} ${String(bar + 1).padStart(2)} | ${chords.padEnd(26)} | ${mel}`);
}
