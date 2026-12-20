/**
 * Set any text to music and render it (MIDI + MP3 + chart), for trying your own words.
 *
 *   npm run render -- --mood sad "Hey, I miss you."
 *   npm run render -- --mood nostalgic --file my-lyrics.txt --name my-song
 *
 * Options: --mood <happy|sad|nostalgic|romantic|dreamy|hopeful>  --file <path>
 *          --name <file name>  --tempo <bpm>  --variation <n>  --theme
 * Output goes to samples/private/ (ignored by git: private or copyrighted text stays local).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compose, exportMidiBytes, MOOD_LIST, type Mood } from '../src/music';
import { encodeMp3, loadPiano, renderComposition } from './lib/render-audio';
import { chart, durationSeconds } from './lib/chart';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const valueFlags = new Set(['--mood', '--file', '--name', '--tempo', '--variation']);
const positional = args.filter((a, i) => !a.startsWith('--') && !valueFlags.has(args[i - 1] ?? ''));

const file = opt('file');
const text = file ? readFileSync(file, 'utf-8') : positional.join(' ');
if (!text.trim()) {
  console.error('Give some text, or --file <path>.');
  process.exit(1);
}
const mood = opt('mood') as Mood | undefined;
if (mood && !MOOD_LIST.includes(mood)) {
  console.error(`Unknown mood "${mood}". Use one of: ${MOOD_LIST.join(', ')}`);
  process.exit(1);
}

const c = compose({
  text,
  mood,
  tempo: opt('tempo') ? Number(opt('tempo')) : undefined,
  variation: opt('variation') ? Number(opt('variation')) : undefined,
  setting: args.includes('--theme') ? 'theme' : 'speech',
});

const out = join(process.cwd(), 'samples', 'private');
mkdirSync(out, { recursive: true });
const name = (opt('name') ?? c.title).replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'melora';
writeFileSync(join(out, `${name}.mid`), exportMidiBytes(c));
writeFileSync(
  join(out, `${name}.md`),
  `# ${c.title}\n\n**Mood:** ${c.mood} · **Key:** ${c.keyName} · **Meter:** ${c.timeSignature.join('/')} · **Tempo:** ${c.tempo} BPM\n\n${c.description}\n\n${chart(c)}\n`,
);
console.log(`${c.keyName}, ${c.timeSignature.join('/')}, ${c.tempo} BPM, ${Math.round(durationSeconds(c))}s, ${c.notes.filter((n) => n.part === 'melody').length} melody notes`);
const piano = await loadPiano(join(process.cwd(), '.cache', 'salamander'));
writeFileSync(join(out, `${name}.mp3`), encodeMp3(renderComposition(c, piano)));
console.log(`Wrote samples/private/${name}.mp3, .mid and .md`);
