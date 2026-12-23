import { useEffect, useRef } from 'react';
import type { TalkNote } from '../../music/talking/analyze';
import { playheadSeconds } from '../../audio/piano';

const LOW = 36;
const HIGH = 108;
const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(p % 12);

/** Struck keys over time, brighter for louder notes, with a moving playhead. */
export function PianoRoll({ notes, seconds, playing }: { notes: TalkNote[]; seconds: number; playing: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let frame = 0;
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }
      const g = canvas.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, width, height);

      const keyW = 18;
      const rows = HIGH - LOW + 1;
      const rowH = height / rows;
      const span = Math.max(seconds, 0.5);
      const x = (t: number) => keyW + ((width - keyW - 4) * t) / span;
      const y = (p: number) => height - (p - LOW + 1) * rowH;

      // Keyboard strip and lanes
      for (let p = LOW; p <= HIGH; p++) {
        g.fillStyle = isBlack(p) ? 'rgba(255,255,255,0.025)' : 'rgba(255,255,255,0.045)';
        g.fillRect(keyW, y(p), width - keyW, rowH - 0.5);
        g.fillStyle = isBlack(p) ? '#1d1825' : '#d9d2c7';
        g.fillRect(0, y(p), keyW - 3, rowH - 0.5);
        if (p % 12 === 0) {
          g.fillStyle = 'rgba(255,255,255,0.12)';
          g.fillRect(keyW, y(p) + rowH - 0.5, width - keyW, 1);
        }
      }

      // Notes: lavender for low/mid keys, warming to peach as velocity rises
      for (const n of notes) {
        if (n.pitch < LOW || n.pitch > HIGH) continue;
        const v = n.velocity / 127;
        g.fillStyle = `rgba(${Math.round(184 + 61 * v)}, ${Math.round(166 + 35 * v)}, ${Math.round(251 - 83 * v)}, ${0.25 + 0.75 * v})`;
        g.fillRect(x(n.start), y(n.pitch), Math.max(1.5, x(n.start + n.duration) - x(n.start) - 0.5), Math.max(1, rowH - 0.5));
      }

      // Playhead
      const t = playheadSeconds();
      if (playing && t > 0) {
        g.fillStyle = '#f5c9a8';
        g.fillRect(x(Math.min(t, span)), 0, 1.5, height);
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [notes, seconds, playing]);

  return (
    <canvas
      ref={canvasRef}
      className="h-72 w-full rounded-xl border border-line bg-night-900"
      role="img"
      aria-label={`Piano roll: ${notes.length} keys struck over ${seconds.toFixed(1)} seconds`}
    />
  );
}
