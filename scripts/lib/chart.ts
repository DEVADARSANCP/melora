/** Shared helpers for sample scripts: duration and a bar-by-bar chart. */
import type { Composition } from '../../src/music';
import { spellDegree, spellInKey } from '../../src/music/scales';

export function durationSeconds(c: Composition): number {
  const bpb = c.timeSignature[0];
  let seconds = 0;
  for (let i = 0; i < c.tempoMap.length; i++) {
    const end = i + 1 < c.tempoMap.length ? c.tempoMap[i + 1].beat : c.bars * bpb;
    seconds += ((end - c.tempoMap[i].beat) * 60) / c.tempoMap[i].bpm;
  }
  return seconds;
}

export function chart(c: Composition): string {
  const bpb = c.timeSignature[0];
  const rows: string[] = ['| Bar | Section | Chords | Melody |', '|---:|---|---|---|'];
  for (let bar = 0; bar < c.bars; bar++) {
    const s = bar * bpb;
    const e = s + bpb;
    const chords = c.chords
      .filter((ch) => ch.start >= s && ch.start < e)
      .map((ch) => `${ch.roman} (${ch.name})`)
      .join(' → ');
    const melody = c.notes
      .filter((n) => n.part === 'melody' && n.start >= s && n.start < e)
      .map((n) => {
        const name = n.degree !== undefined ? spellDegree(n.pitch, n.degree, c.key) : spellInKey(n.pitch, c.key);
        return n.lyric ? `${n.lyric}·${name}` : name;
      })
      .join(' ');
    const section = c.sections.find((x) => x.startBar === bar);
    const label = section
      ? `**${section.label}** ${section.role}${section.cadence ? ` → ${section.cadence} cadence` : ''}`
      : '';
    rows.push(`| ${bar + 1} | ${label} | ${chords} | ${melody || '—'} |`);
  }
  return rows.join('\n');
}
