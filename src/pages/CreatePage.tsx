import { useEffect, useMemo, useRef, useState } from 'react';
import { speechToPiano, type TalkNote } from '../music/talking/analyze';
import { talkbox } from '../music/talking/talkbox';
import { planCarrier } from '../music/talking/carrier';
import { voiceMelody } from '../music/talking/melody';
import { talkingToMidi } from '../music/talking/midi';
import { decodeVoice, type VoiceClip } from '../audio/decode';
import { loadPiano, playBuffer, playKey, playNotes, renderPiano, stopAll, toAudioBuffer } from '../audio/piano';
import { downloadBytes, encodeWav } from '../audio/wav';
import { PianoView } from '../features/talking/PianoView';
import { useRecorder } from '../features/talking/useRecorder';

type Source = 'text' | 'record' | 'upload';
type Method = 'talkbox' | 'keys';

const PROGRESSIONS: Record<string, { label: string; chords: string[] }> = {
  warm: { label: 'Warm', chords: ['I', 'vi', 'IV', 'V'] },
  tender: { label: 'Tender', chords: ['vi', 'IV', 'I', 'V'] },
  wistful: { label: 'Wistful', chords: ['I', 'iii', 'IV', 'iv'] },
  rising: { label: 'Rising', chords: ['IV', 'V', 'iii', 'vi'] },
  still: { label: 'Still', chords: ['I', 'IV', 'I', 'IV'] },
};

const KEYS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const SAMPLE_TEXT = 'Hey, I miss you. I wish I was there with you.';

function normalize(x: Float32Array, peak = 0.89): Float32Array {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  return m > 0 ? x.map((v) => (v * peak) / m) : x;
}

export function CreatePage() {
  const [source, setSource] = useState<Source>('text');
  const [text, setText] = useState(SAMPLE_TEXT);
  const [voices, setVoices] = useState<string[]>([]);
  const [voice, setVoice] = useState('');
  const [rate, setRate] = useState(-2);
  const [clip, setClip] = useState<(VoiceClip & { label: string; lyrics?: string[] }) | null>(null);

  const [method, setMethod] = useState<Method>('talkbox');
  const [tonic, setTonic] = useState(0);
  const [progression, setProgression] = useState('warm');
  const [chordSeconds, setChordSeconds] = useState(2);
  const [dry, setDry] = useState(0.08);
  const [withMelody, setWithMelody] = useState(true);
  const [expressiveness, setExpressiveness] = useState(1.4);
  const [frameRate, setFrameRate] = useState(16);
  const [maxNotes, setMaxNotes] = useState(10);

  const [talkAudio, setTalkAudio] = useState<Float32Array | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState<'piano' | 'tune' | 'voice' | null>(null);
  const endTimer = useRef<number | undefined>(undefined);
  const stageRef = useRef<HTMLDivElement>(null);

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
    // /create?say=… fills in the words and makes the piano say them.
    const say = new URLSearchParams(window.location.search).get('say');
    if (say?.trim()) {
      setText(say);
      void speakText(say);
    }
    return () => {
      stopAll();
      window.clearTimeout(endTimer.current);
    };
  }, []);

  // The tune: one note per spoken syllable, following the voice's rise and fall.
  const melody = useMemo(
    () =>
      clip && withMelody && method === 'talkbox'
        ? voiceMelody(clip.samples, clip.sampleRate, {
            key: { tonic, mode: 'major' },
            progression: PROGRESSIONS[progression].chords,
            chordSeconds,
            expressiveness,
            lyrics: clip.lyrics,
          })
        : [],
    [clip, withMelody, method, tonic, progression, chordSeconds, expressiveness],
  );
  // What the piano plays: the tune over chords (talk box), or the struck keys (key strikes).
  const carrier = useMemo(
    () =>
      clip
        ? planCarrier(clip.seconds, {
            key: { tonic, mode: 'major' },
            progression: PROGRESSIONS[progression].chords,
            chordSeconds,
            melody,
          })
        : null,
    [clip, tonic, progression, chordSeconds, melody],
  );
  const keyNotes = useMemo(
    () => (clip && method === 'keys' ? speechToPiano(clip.samples, clip.sampleRate, { frameRate, maxNotes }) : []),
    [clip, method, frameRate, maxNotes],
  );
  const rollNotes: TalkNote[] = method === 'talkbox' ? (carrier?.notes ?? []) : keyNotes;

  // Talk box: render the piano, then shape it with the voice. Re-runs when settings change.
  useEffect(() => {
    if (!clip || !carrier || method !== 'talkbox') return;
    let cancelled = false;
    setTalkAudio(null);
    const timer = window.setTimeout(async () => {
      setBusy('Shaping the piano with your words…');
      try {
        const piano = await renderPiano(carrier.notes, clip.seconds + 0.5, clip.sampleRate);
        if (cancelled) return;
        const spoken = talkbox(clip.samples, piano, clip.sampleRate, { dry });
        if (!cancelled) setTalkAudio(normalize(spoken));
      } catch {
        if (!cancelled) setError('Could not render the piano. Check your internet connection and try again.');
      } finally {
        if (!cancelled) setBusy(null);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [clip, carrier, method, dry]);

  async function loadAudio(data: Blob | ArrayBuffer, label: string, lyrics?: string[]) {
    setError(null);
    setBusy('Listening to the voice…');
    try {
      const decoded = await decodeVoice(data);
      stopAll();
      setPlaying(null);
      setClip({ ...decoded, label, lyrics });
      requestAnimationFrame(() => stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch {
      setError('Could not read that audio. Try a WAV, MP3 or a new recording.');
    } finally {
      setBusy(null);
    }
  }

  async function speakText(words = text) {
    if (!words.trim()) return;
    setError(null);
    setBusy('Reading your words…');
    try {
      const res = await fetch('/api/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: words, voice: voice || undefined, rate }),
      });
      if (!res.ok) throw new Error(await res.text());
      const trimmed = words.trim();
      // The syllables of the text label the melody notes (the dictionary loads on demand).
      const { analyzeProsody } = await import('../music/speech/prosody');
      const lyrics = analyzeProsody(trimmed).flatMap((phrase) => phrase.syllables.map((syl) => syl.text));
      await loadAudio(await res.arrayBuffer(), `“${trimmed.slice(0, 60)}${trimmed.length > 60 ? '…' : ''}”`, lyrics);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Speech failed.');
      setBusy(null);
    }
  }

  async function play(what: 'piano' | 'tune' | 'voice') {
    if (!clip) return;
    window.clearTimeout(endTimer.current);
    if (playing === what) {
      stopAll();
      setPlaying(null);
      return;
    }
    try {
      let seconds: number;
      if (what === 'voice') seconds = await playBuffer(clip.buffer);
      else if (what === 'tune') seconds = await playNotes(carrier?.notes ?? []);
      else if (method === 'talkbox' && talkAudio) seconds = await playBuffer(toAudioBuffer(talkAudio, clip.sampleRate));
      else seconds = await playNotes(keyNotes);
      setPlaying(what);
      endTimer.current = window.setTimeout(() => {
        stopAll();
        setPlaying(null);
      }, (seconds + 0.8) * 1000);
    } catch {
      setError('Playback failed. Click anywhere on the page and try again.');
    }
  }

  function download() {
    if (method === 'talkbox' && talkAudio && clip) {
      downloadBytes(encodeWav(talkAudio, clip.sampleRate), 'melora-talking-piano.wav', 'audio/wav');
    } else {
      downloadBytes(talkingToMidi(keyNotes, clip?.label ?? 'Melora'), 'melora-key-strikes.mid', 'audio/midi');
    }
  }

  const ready = !!clip && (method === 'talkbox' ? !!talkAudio : keyNotes.length > 0);

  return (
    <section className="mx-auto max-w-7xl px-6 py-14">
      <header className="max-w-3xl">
        <p className="text-xs uppercase tracking-[0.3em] text-lavender-300">Talking piano</p>
        <h1 className="mt-3 font-display text-5xl italic text-ivory md:text-6xl">Let the piano say it</h1>
        <p className="mt-4 text-ivory-muted">
          The piano plays chords, and your words shape its sound the way a mouth shapes a voice, like a talk box on a
          guitar. What you hear is only the piano, pronouncing every word.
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
                    <span className="text-ivory-muted">Pronunciation from</span>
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
                  <Slider
                    label="Speaking speed"
                    value={rate}
                    min={-6}
                    max={4}
                    onChange={setRate}
                    format={(v) => (v > 0 ? `+${v}` : `${v}`)}
                  />
                </div>
              ) : (
                <p className="rounded-lg border border-line bg-night-900 p-3 text-sm text-ivory-muted">
                  Typed words use the Windows speech voices through the dev server. If none are found, record or upload a
                  voice instead.
                </p>
              )}
              <button
                onClick={() => speakText()}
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
                Speak clearly, close to the microphone, in a quiet room. Up to 30 seconds.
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

        {/* ── Sound settings ────────────────────── */}
        <div className="rounded-2xl border border-line bg-night-800/60 p-6">
          <fieldset>
            <legend className="font-display text-2xl text-ivory">How the piano speaks</legend>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(
                [
                  ['talkbox', 'Talk box', 'Piano chords shaped by your words. Clear speech.'],
                  ['keys', 'Key strikes', 'Experimental: keys matching the voice. Hard to understand.'],
                ] as [Method, string, string][]
              ).map(([id, label, hint]) => (
                <button
                  key={id}
                  onClick={() => setMethod(id)}
                  aria-pressed={method === id}
                  className={`rounded-xl border px-3 py-3 text-left transition ${
                    method === id ? 'border-lavender-400 bg-lavender-500/10' : 'border-line hover:border-lavender-600'
                  }`}
                >
                  <span className="block text-ivory">{label}</span>
                  <span className="mt-1 block text-xs leading-snug text-ivory-faint">{hint}</span>
                </button>
              ))}
            </div>
          </fieldset>

          {method === 'talkbox' ? (
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-ivory-muted">Chords</span>
                <select
                  value={progression}
                  onChange={(e) => setProgression(e.target.value)}
                  className="mt-2 w-full rounded-lg border border-line bg-night-900 px-3 py-2 text-ivory"
                >
                  {Object.entries(PROGRESSIONS).map(([id, p]) => (
                    <option key={id} value={id}>
                      {p.label} ({p.chords.join(' – ')})
                    </option>
                  ))}
                </select>
              </label>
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
              <label className="flex items-center justify-between gap-3 rounded-lg border border-line bg-night-900 px-3 py-2.5 text-sm sm:col-span-2">
                <span>
                  <span className="block text-ivory">Melody follows the words</span>
                  <span className="block text-xs text-ivory-faint">
                    One note per syllable, rising and falling with the voice. Off: chords only.
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={withMelody}
                  onChange={(e) => setWithMelody(e.target.checked)}
                  className="h-5 w-5 accent-peach-300"
                />
              </label>
              {withMelody && (
                <Slider
                  label="Melody expressiveness"
                  value={Math.round(expressiveness * 10)}
                  min={6}
                  max={24}
                  onChange={(v) => setExpressiveness(v / 10)}
                  format={(v) => `${(v / 10).toFixed(1)}×`}
                />
              )}
              <Slider
                label="Seconds per chord"
                value={chordSeconds}
                min={1}
                max={4}
                step={0.5}
                onChange={setChordSeconds}
              />
              <Slider
                label="Plain piano underneath"
                value={Math.round(dry * 100)}
                min={0}
                max={40}
                onChange={(v) => setDry(v / 100)}
                format={(v) => `${v}%`}
              />
            </div>
          ) : (
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <Slider label="Strikes per second" value={frameRate} min={8} max={32} onChange={setFrameRate} />
              <Slider label="Keys per strike" value={maxNotes} min={3} max={18} onChange={setMaxNotes} />
            </div>
          )}
          <p className="mt-6 text-xs text-ivory-faint">
            More plain piano underneath sounds more musical but makes the words softer. Around 0–15% keeps every word clear.
          </p>
        </div>
      </div>

      {/* ── The piano ─────────────────────────── */}
      <div ref={stageRef} className="mt-8 scroll-mt-24 rounded-2xl border border-line bg-night-800/60 p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-2xl text-ivory">{clip ? clip.label : 'Nothing to play yet'}</h2>
            {clip && (
              <p className="text-sm tabular-nums text-ivory-faint">
                {method === 'talkbox'
                  ? `${PROGRESSIONS[progression].chords.join(' – ')} in ${KEYS[tonic]}`
                  : `${keyNotes.length} keys`}{' '}
                · {clip.seconds.toFixed(1)} s
              </p>
            )}
          </div>

          <div className="mt-5">
            <PianoView notes={rollNotes} playing={playing === 'piano' || playing === 'tune'} onKey={(p) => void playKey(p)} />
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              onClick={() => play('piano')}
              disabled={!ready}
              className="rounded-full bg-peach-300 px-6 py-2.5 font-medium text-night-950 transition hover:bg-peach-200 disabled:opacity-40"
            >
              {playing === 'piano' ? '■ Stop' : '▶ Play the piano'}
            </button>
            {method === 'talkbox' && (
              <button
                onClick={() => play('tune')}
                disabled={!clip}
                className="rounded-full border border-line px-5 py-2.5 text-sm text-ivory-muted transition hover:border-lavender-500 hover:text-ivory disabled:opacity-40"
                title="The same piano part without the words shaping it"
              >
                {playing === 'tune' ? '■ Stop' : 'Plain piano (no words)'}
              </button>
            )}
            <button
              onClick={() => play('voice')}
              disabled={!clip}
              className="rounded-full border border-line px-5 py-2.5 text-sm text-ivory-muted transition hover:border-lavender-500 hover:text-ivory disabled:opacity-40"
              title="The voice whose pronunciation the piano copies: for comparison only"
            >
              {playing === 'voice' ? '■ Stop' : 'Hear the source voice'}
            </button>
            <button
              onClick={download}
              disabled={!ready}
              className="ml-auto rounded-full border border-line px-5 py-2.5 text-sm text-ivory-muted transition hover:border-lavender-500 hover:text-ivory disabled:opacity-40"
            >
              {method === 'talkbox' ? 'Download WAV' : 'Download MIDI'}
            </button>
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
  step = 1,
  onChange,
  format = String,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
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
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-3 w-full accent-lavender-400"
      />
    </label>
  );
}
