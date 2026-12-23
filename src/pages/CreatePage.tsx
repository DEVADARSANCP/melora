import { useEffect, useMemo, useRef, useState } from 'react';
import { speechToPiano, type TalkOptions } from '../music/talking/analyze';
import { talkingToMidi } from '../music/talking/midi';
import { decodeVoice, type VoiceClip } from '../audio/decode';
import { loadPiano, playBuffer, playNotes, stopAll } from '../audio/piano';
import { PianoRoll } from '../features/talking/PianoRoll';
import { useRecorder } from '../features/talking/useRecorder';

type Source = 'text' | 'record' | 'upload';
type Preset = 'clear' | 'dense' | 'in-key';

const PRESETS: Record<Preset, { label: string; hint: string; options: TalkOptions }> = {
  clear: {
    label: 'Clear',
    hint: 'Keys re-struck 16× a second: closest to the voice.',
    options: { frameRate: 16, maxNotes: 10, tiltDbPerOctave: -3, peakDb: 26, window: 0.09, sustain: false },
  },
  dense: {
    label: 'Dense',
    hint: '24× a second with more keys: sharper consonants, busier sound.',
    options: { frameRate: 24, maxNotes: 14, tiltDbPerOctave: -3, peakDb: 30, window: 0.07, sustain: false },
  },
  'in-key': {
    label: 'In key',
    hint: 'Snapped to a major key and held: more musical, less clear.',
    options: { frameRate: 16, maxNotes: 8, tiltDbPerOctave: -3, peakDb: 26, window: 0.09, sustain: true },
  },
};

const KEYS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

const SAMPLE_TEXT = 'Hey, I miss you. I wish I was there with you.';

export function CreatePage() {
  const [source, setSource] = useState<Source>('text');
  const [text, setText] = useState(SAMPLE_TEXT);
  const [voices, setVoices] = useState<string[]>([]);
  const [voice, setVoice] = useState('');
  const [rate, setRate] = useState(-2);
  const [clip, setClip] = useState<(VoiceClip & { label: string }) | null>(null);
  const [preset, setPreset] = useState<Preset>('clear');
  const [tonic, setTonic] = useState(0);
  const [frameRate, setFrameRate] = useState(16);
  const [maxNotes, setMaxNotes] = useState(10);
  const [tilt, setTilt] = useState(-3);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<'piano' | 'voice' | null>(null);
  const endTimer = useRef<number | undefined>(undefined);

  const recorder = useRecorder((blob) => loadAudio(blob, 'Your recording'));

  useEffect(() => {
    fetch('/api/voices')
      .then((r) => (r.ok ? r.json() : []))
      .then((list: string[]) => {
        setVoices(list);
        setVoice(list.find((v) => v.includes('Zira')) ?? list[0] ?? '');
      })
      .catch(() => setVoices([]));
    loadPiano().catch(() => setError('Could not load the piano samples. Check your internet connection.'));
    return () => {
      stopAll();
      window.clearTimeout(endTimer.current);
    };
  }, []);

  function choosePreset(p: Preset) {
    setPreset(p);
    setFrameRate(PRESETS[p].options.frameRate!);
    setMaxNotes(PRESETS[p].options.maxNotes!);
    setTilt(PRESETS[p].options.tiltDbPerOctave!);
  }

  const options: TalkOptions = useMemo(
    () => ({
      ...PRESETS[preset].options,
      frameRate,
      maxNotes,
      tiltDbPerOctave: tilt,
      pitchClasses: preset === 'in-key' ? MAJOR.map((i) => (i + tonic) % 12) : undefined,
    }),
    [preset, frameRate, maxNotes, tilt, tonic],
  );

  const notes = useMemo(
    () => (clip ? speechToPiano(clip.samples, clip.sampleRate, options) : []),
    [clip, options],
  );

  async function loadAudio(data: Blob | ArrayBuffer, label: string) {
    setError(null);
    setBusy('Listening to the voice…');
    try {
      const decoded = await decodeVoice(data);
      setClip({ ...decoded, label });
    } catch {
      setError('Could not read that audio. Try a WAV, MP3 or a new recording.');
    } finally {
      setBusy(null);
    }
  }

  async function speakText() {
    if (!text.trim()) return;
    setError(null);
    setBusy('Speaking your words…');
    try {
      const res = await fetch('/api/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: voice || undefined, rate }),
      });
      if (!res.ok) throw new Error(await res.text());
      await loadAudio(await res.arrayBuffer(), `“${text.trim().slice(0, 60)}${text.trim().length > 60 ? '…' : ''}”`);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Speech failed.');
      setBusy(null);
    }
  }

  async function play(what: 'piano' | 'voice') {
    if (!clip) return;
    window.clearTimeout(endTimer.current);
    if (playing === what) {
      stopAll();
      setPlaying(null);
      return;
    }
    setBusy(what === 'piano' ? 'Tuning the piano…' : null);
    try {
      const seconds = what === 'piano' ? await playNotes(notes) : await playBuffer(clip.buffer);
      setPlaying(what);
      endTimer.current = window.setTimeout(() => {
        stopAll();
        setPlaying(null);
      }, (seconds + 1.2) * 1000);
    } catch {
      setError('Playback failed. Click anywhere on the page and try again.');
    } finally {
      setBusy(null);
    }
  }

  function downloadMidi() {
    const bytes = talkingToMidi(notes, clip?.label ?? 'Melora talking piano');
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'audio/midi' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'melora-talking-piano.mid' });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="mx-auto max-w-7xl px-6 py-14">
      <header className="max-w-3xl">
        <p className="text-xs uppercase tracking-[0.3em] text-lavender-300">Talking piano · experiment</p>
        <h1 className="mt-3 font-display text-5xl italic text-ivory md:text-6xl">Let the piano say it</h1>
        <p className="mt-4 text-ivory-muted">
          Melora listens to a voice many times a second and strikes the piano keys that match it, so the words come through
          in the piano’s own sound. No singing, no voice in the result: only the piano.
        </p>
      </header>

      <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* ── Input ─────────────────────────────── */}
        <div className="rounded-2xl border border-line bg-night-800/60 p-6">
          <div role="tablist" aria-label="Voice source" className="flex gap-1 rounded-full bg-night-900 p-1 text-sm">
            {(
              [
                ['text', 'Type words'],
                ['record', 'Record voice'],
                ['upload', 'Upload audio'],
              ] as [Source, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                aria-selected={source === id}
                onClick={() => setSource(id)}
                className={`flex-1 rounded-full px-3 py-2 transition ${
                  source === id ? 'bg-night-600 text-ivory' : 'text-ivory-muted hover:text-ivory'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {source === 'text' && (
            <div className="mt-6 space-y-5">
              <label className="block">
                <span className="text-sm text-ivory-muted">Your words</span>
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  rows={4}
                  maxLength={2000}
                  className="mt-2 w-full resize-y rounded-xl border border-line bg-night-900 p-4 font-display text-xl text-ivory placeholder:text-ivory-faint focus:border-lavender-500 focus:outline-none"
                  placeholder="Type a message for the piano to say…"
                />
              </label>
              {voices.length > 0 ? (
                <div className="grid grid-cols-2 gap-4">
                  <label className="block text-sm">
                    <span className="text-ivory-muted">Voice to copy</span>
                    <select
                      value={voice}
                      onChange={(e) => setVoice(e.target.value)}
                      className="mt-2 w-full rounded-lg border border-line bg-night-900 px-3 py-2 text-ivory"
                    >
                      {voices.map((v) => (
                        <option key={v} value={v}>
                          {v.replace(/^Microsoft /, '').replace(/ Desktop$/, '')}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    <span className="text-ivory-muted">Speaking speed: {rate > 0 ? `+${rate}` : rate}</span>
                    <input
                      type="range"
                      min={-6}
                      max={4}
                      value={rate}
                      onChange={(e) => setRate(Number(e.target.value))}
                      className="mt-4 w-full accent-lavender-400"
                    />
                  </label>
                </div>
              ) : (
                <p className="rounded-lg border border-line bg-night-900 p-3 text-sm text-ivory-muted">
                  Typed words use the Windows speech voices through the dev server. If none are found, record or upload a
                  voice instead.
                </p>
              )}
              <button
                onClick={speakText}
                disabled={!!busy || !text.trim()}
                className="w-full rounded-full bg-peach-300 px-5 py-3 font-medium text-night-950 transition hover:bg-peach-200 disabled:opacity-50"
              >
                Make the piano speak
              </button>
            </div>
          )}

          {source === 'record' && (
            <div className="mt-6 space-y-4 text-center">
              <p className="text-sm text-ivory-muted">
                Speak slowly and clearly, close to the microphone, in a quiet room. Up to 30 seconds.
              </p>
              <button
                onClick={recorder.recording ? recorder.stop : recorder.start}
                disabled={!!busy}
                aria-pressed={recorder.recording}
                className={`mx-auto flex h-24 w-24 items-center justify-center rounded-full border-2 transition ${
                  recorder.recording
                    ? 'animate-pulse border-peach-300 bg-peach-300/20 text-peach-200'
                    : 'border-lavender-400 text-lavender-300 hover:bg-lavender-500/10'
                }`}
              >
                {recorder.recording ? 'Stop' : 'Record'}
              </button>
              <p className="h-5 text-sm tabular-nums text-ivory-faint">
                {recorder.recording ? `${recorder.elapsed.toFixed(1)} s` : ''}
              </p>
              {recorder.error && <p className="text-sm text-peach-300">{recorder.error}</p>}
            </div>
          )}

          {source === 'upload' && (
            <div className="mt-6">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-line bg-night-900 px-6 py-12 text-center transition hover:border-lavender-500">
                <span className="text-ivory">Choose a voice recording</span>
                <span className="mt-1 text-sm text-ivory-faint">WAV, MP3, M4A or WebM: one clear voice works best</span>
                <input
                  type="file"
                  accept="audio/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) loadAudio(file, file.name);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          )}

          {(busy || error) && (
            <p role="status" className={`mt-5 text-sm ${error ? 'text-peach-300' : 'text-lavender-300'}`}>
              {error ?? busy}
            </p>
          )}
        </div>

        {/* ── Result ────────────────────────────── */}
        <div className="rounded-2xl border border-line bg-night-800/60 p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-2xl text-ivory">{clip ? clip.label : 'Nothing to play yet'}</h2>
            {clip && (
              <p className="text-sm tabular-nums text-ivory-faint">
                {notes.length} keys · {clip.seconds.toFixed(1)} s
              </p>
            )}
          </div>

          <div className="mt-4">
            <PianoRoll notes={notes} seconds={clip?.seconds ?? 5} playing={playing !== null} />
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              onClick={() => play('piano')}
              disabled={!clip || notes.length === 0 || (!!busy && playing === null)}
              className="rounded-full bg-peach-300 px-6 py-2.5 font-medium text-night-950 transition hover:bg-peach-200 disabled:opacity-40"
            >
              {playing === 'piano' ? '■ Stop' : '▶ Play the piano'}
            </button>
            <button
              onClick={() => play('voice')}
              disabled={!clip}
              className="rounded-full border border-line px-5 py-2.5 text-sm text-ivory-muted transition hover:border-lavender-500 hover:text-ivory disabled:opacity-40"
              title="The voice the piano is copying: for comparison only"
            >
              {playing === 'voice' ? '■ Stop' : 'Hear the source voice'}
            </button>
            <button
              onClick={downloadMidi}
              disabled={notes.length === 0}
              className="ml-auto rounded-full border border-line px-5 py-2.5 text-sm text-ivory-muted transition hover:border-lavender-500 hover:text-ivory disabled:opacity-40"
            >
              Download MIDI
            </button>
          </div>

          <fieldset className="mt-8">
            <legend className="text-sm text-ivory-muted">Style</legend>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {(Object.keys(PRESETS) as Preset[]).map((p) => (
                <button
                  key={p}
                  onClick={() => choosePreset(p)}
                  aria-pressed={preset === p}
                  className={`rounded-xl border px-3 py-3 text-left transition ${
                    preset === p ? 'border-lavender-400 bg-lavender-500/10' : 'border-line hover:border-lavender-600'
                  }`}
                >
                  <span className="block text-ivory">{PRESETS[p].label}</span>
                  <span className="mt-1 block text-xs leading-snug text-ivory-faint">{PRESETS[p].hint}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <Slider label="Strikes per second" value={frameRate} min={8} max={32} onChange={setFrameRate} />
            <Slider label="Keys per strike" value={maxNotes} min={3} max={18} onChange={setMaxNotes} />
            <Slider
              label="Brightness"
              value={tilt}
              min={-9}
              max={4}
              onChange={setTilt}
              format={(v) => (v > 0 ? `+${v}` : `${v}`) + ' dB/oct'}
            />
            {preset === 'in-key' && (
              <label className="block text-sm">
                <span className="text-ivory-muted">Key</span>
                <select
                  value={tonic}
                  onChange={(e) => setTonic(Number(e.target.value))}
                  className="mt-2 w-full rounded-lg border border-line bg-night-900 px-3 py-2 text-ivory"
                >
                  {KEYS.map((k, i) => (
                    <option key={k} value={i}>
                      {k} major
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <p className="mt-6 text-xs text-ivory-faint">
            Tip: words are easiest to hear when you know them. Listen once while reading along, then once without.
          </p>
        </div>
      </div>
    </section>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  onChange,
  format = String,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between text-ivory-muted">
        {label}
        <span className="tabular-nums text-ivory">{format(value)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-3 w-full accent-lavender-400"
      />
    </label>
  );
}
