import { useEffect, useRef, useState } from 'react';

/** Microphone recording with MediaRecorder; resolves the recording as a Blob. */
export function useRecorder(onDone: (blob: Blob) => void) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => () => window.clearInterval(timerRef.current), []);

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true },
      });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        window.clearInterval(timerRef.current);
        setRecording(false);
        doneRef.current(new Blob(chunks, { type: recorder.mimeType }));
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setElapsed(0);
      const began = performance.now();
      timerRef.current = window.setInterval(() => {
        const s = (performance.now() - began) / 1000;
        setElapsed(s);
        if (s >= 30) recorder.stop(); // keep clips short
      }, 100);
    } catch {
      setError('Microphone unavailable. Allow access in the browser, or upload a recording instead.');
    }
  }

  function stop() {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }

  return { recording, elapsed, error, start, stop };
}
