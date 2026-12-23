import { useEffect, useRef } from 'react';
import type { TalkNote } from '../../music/talking/analyze';
import { playheadSeconds } from '../../audio/piano';

const BLACK = new Set([1, 3, 6, 8, 10]);
const isBlack = (p: number) => BLACK.has(((p % 12) + 12) % 12);
const NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
/** Seconds of music visible above the keys. */
const LOOKAHEAD = 2.6;

interface Layout {
  low: number;
  high: number;
  whiteW: number;
  keyTop: number;
  keyH: number;
  blackH: number;
  /** x and width of each key. */
  key: (p: number) => { x: number; w: number };
}

function layoutFor(width: number, height: number, low: number, high: number): Layout {
  const whites: number[] = [];
  for (let p = low; p <= high; p++) if (!isBlack(p)) whites.push(p);
  const whiteW = width / whites.length;
  const keyH = Math.min(height * 0.36, whiteW * 6.2);
  const keyTop = height - keyH;
  const whiteIndex = new Map(whites.map((p, i) => [p, i]));
  // Black keys sit off-centre like on a real piano (C♯ leans left, D♯ right, …).
  const lean: Record<number, number> = { 1: -0.12, 3: 0.12, 6: -0.14, 8: 0, 10: 0.14 };
  return {
    low,
    high,
    whiteW,
    keyTop,
    keyH,
    blackH: keyH * 0.62,
    key: (p) => {
      if (!isBlack(p)) return { x: whiteIndex.get(p)! * whiteW, w: whiteW };
      const w = whiteW * 0.58;
      const boundary = (whiteIndex.get(p + 1) ?? 0) * whiteW;
      return { x: boundary - w / 2 + lean[((p % 12) + 12) % 12] * w, w };
    },
  };
}

/** The visible key range: the notes' range, padded to whole octaves, at least four octaves. */
function rangeFor(notes: TalkNote[]): [number, number] {
  let lo = 48;
  let hi = 83;
  for (const n of notes) {
    lo = Math.min(lo, n.pitch);
    hi = Math.max(hi, n.pitch);
  }
  lo = Math.max(21, lo - (((lo % 12) + 12) % 12));
  hi = Math.min(108, hi + (11 - (hi % 12)));
  return [lo, hi];
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rr, y);
  g.arcTo(x + w, y, x + w, y + h, rr);
  g.arcTo(x + w, y + h, x, y + h, rr);
  g.arcTo(x, y + h, x, y, rr);
  g.arcTo(x, y, x + w, y, rr);
  g.closePath();
}

const COLORS = {
  melody: { fill: '#f5c9a8', glow: 'rgba(245, 201, 168, 0.55)', key: '#f5c9a8' },
  chord: { fill: 'rgba(155, 131, 240, 0.32)', glow: 'rgba(155, 131, 240, 0)', key: '#b8a6fb' },
  speech: { fill: 'rgba(212, 200, 255, 0.7)', glow: 'rgba(212, 200, 255, 0.4)', key: '#d4c8ff' },
};

/**
 * A piano seen from the player's seat: the keyboard along the bottom, notes
 * falling onto the keys as they play. Keys can be clicked to play them.
 */
export function PianoView({
  notes,
  playing,
  onKey,
}: {
  notes: TalkNote[];
  playing: boolean;
  onKey?: (pitch: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layoutRef = useRef<Layout | null>(null);
  const pressedRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const [low, high] = rangeFor(notes);
    let frame = 0;

    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      const g = canvas.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, width, height);

      const L = layoutFor(width, height, low, high);
      layoutRef.current = L;
      const now = playing ? playheadSeconds() : 0;
      const fallH = L.keyTop - 10; // space above the felt strip
      const pxPerSec = fallH / LOOKAHEAD;
      const yOf = (t: number) => L.keyTop - 10 - (t - now) * pxPerSec;

      // ── Fall area: dark lacquer with faint key lanes ──
      const bg = g.createLinearGradient(0, 0, 0, L.keyTop);
      bg.addColorStop(0, '#0b0910');
      bg.addColorStop(1, '#15111b');
      g.fillStyle = bg;
      g.fillRect(0, 0, width, L.keyTop);
      for (let p = low; p <= high; p++) {
        if (p % 12 === 0 || p % 12 === 5) {
          const { x } = L.key(p);
          g.fillStyle = p % 12 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.03)';
          g.fillRect(Math.round(x), 0, 1, L.keyTop - 10);
        }
      }

      // ── Falling notes ──
      const sounding = new Map<number, keyof typeof COLORS>();
      const visible = notes.filter((n) => n.start < now + LOOKAHEAD && n.start + n.duration > now - 0.05);
      // Chords first, melody on top.
      visible.sort((a, b) => (a.role === 'melody' ? 1 : 0) - (b.role === 'melody' ? 1 : 0));
      for (const n of visible) {
        if (n.pitch < low || n.pitch > high) continue;
        const role = n.role ?? 'speech';
        const c = COLORS[role];
        const { x, w } = L.key(n.pitch);
        const top = yOf(n.start + n.duration);
        const bottom = Math.min(yOf(n.start), L.keyTop - 10);
        if (bottom <= 0 || top >= L.keyTop - 10) continue;
        // The melody is the star: full width and glowing. Chords are slim, quiet columns behind it.
        const inset = role === 'chord' ? w * 0.3 : isBlack(n.pitch) ? 1 : 2.5;
        const alpha = role === 'melody' ? 1 : role === 'chord' ? 0.5 + 0.5 * (n.velocity / 127) : 0.35 + 0.65 * (n.velocity / 127);
        g.globalAlpha = alpha;
        g.shadowColor = c.glow;
        g.shadowBlur = role === 'melody' ? 14 : 6;
        g.fillStyle = c.fill;
        roundRect(g, x + inset, Math.max(top, -10), w - inset * 2, Math.max(3, bottom - Math.max(top, -10)), 4);
        g.fill();
        g.shadowBlur = 0;
        g.globalAlpha = 1;
        if (playing && n.start <= now && n.start + n.duration > now) {
          if (role === 'melody' || !sounding.has(n.pitch)) sounding.set(n.pitch, role);
        }
        if (n.lyric && bottom - Math.max(top, 0) > 12) {
          g.font = '600 11px Inter, system-ui, sans-serif';
          g.textAlign = 'center';
          g.textBaseline = 'bottom';
          g.fillStyle = '#3a1d10';
          g.fillText(n.lyric, x + w / 2, bottom - 3);
        }
      }

      // ── Felt strip and cheek of the piano ──
      const felt = g.createLinearGradient(0, L.keyTop - 10, 0, L.keyTop);
      felt.addColorStop(0, '#2a2333');
      felt.addColorStop(0.6, '#4a2230');
      felt.addColorStop(1, '#1a0f15');
      g.fillStyle = felt;
      g.fillRect(0, L.keyTop - 10, width, 10);
      if (playing) {
        g.fillStyle = 'rgba(245, 201, 168, 0.35)';
        g.fillRect(0, L.keyTop - 11, width, 1);
      }

      // ── White keys ──
      for (let p = low; p <= high; p++) {
        if (isBlack(p)) continue;
        const { x, w } = L.key(p);
        const role = sounding.get(p);
        const down = role !== undefined || pressedRef.current === p;
        const grad = g.createLinearGradient(0, L.keyTop, 0, height);
        if (role) {
          grad.addColorStop(0, COLORS[role].key);
          grad.addColorStop(1, '#fbe3cf');
        } else if (down) {
          grad.addColorStop(0, '#d9d2c7');
          grad.addColorStop(1, '#efe8dd');
        } else {
          grad.addColorStop(0, '#e9e3d8');
          grad.addColorStop(0.85, '#f8f4ec');
          grad.addColorStop(1, '#d8d1c5');
        }
        g.fillStyle = grad;
        roundRect(g, x + 0.75, L.keyTop + (down ? 1.5 : 0), w - 1.5, L.keyH - (down ? 1.5 : 0), 4);
        g.fill();
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(x + w - 0.75, L.keyTop, 0.75, L.keyH);
        if (p % 12 === 0) {
          g.font = `${Math.max(8, Math.min(11, w * 0.42))}px Inter, system-ui, sans-serif`;
          g.textAlign = 'center';
          g.textBaseline = 'bottom';
          g.fillStyle = role ? '#08070b' : '#8a8378';
          g.fillText(`C${Math.floor(p / 12) - 1}`, x + w / 2, height - 6);
        }
      }
      // Soft shadow the felt casts onto the keys.
      const shade = g.createLinearGradient(0, L.keyTop, 0, L.keyTop + 14);
      shade.addColorStop(0, 'rgba(0,0,0,0.35)');
      shade.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = shade;
      g.fillRect(0, L.keyTop, width, 14);

      // ── Black keys ──
      for (let p = low; p <= high; p++) {
        if (!isBlack(p)) continue;
        const { x, w } = L.key(p);
        const role = sounding.get(p);
        const down = role !== undefined || pressedRef.current === p;
        const grad = g.createLinearGradient(0, L.keyTop, 0, L.keyTop + L.blackH);
        if (role) {
          grad.addColorStop(0, COLORS[role].key);
          grad.addColorStop(1, '#7c63d6');
        } else {
          grad.addColorStop(0, down ? '#2a2333' : '#1d1825');
          grad.addColorStop(0.9, down ? '#1d1825' : '#0e0b12');
          grad.addColorStop(1, '#2a2333');
        }
        g.fillStyle = 'rgba(0,0,0,0.45)';
        roundRect(g, x + 1.5, L.keyTop, w, L.blackH + 2, 3);
        g.fill();
        g.fillStyle = grad;
        roundRect(g, x, L.keyTop, w, L.blackH - (down ? 1 : 0), 3);
        g.fill();
        if (!role) {
          g.fillStyle = 'rgba(255,255,255,0.08)';
          g.fillRect(x + 2, L.keyTop + 2, w - 4, L.blackH * 0.75);
        }
      }

      if (!notes.length) {
        g.font = '15px Inter, system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillStyle = 'rgba(185,177,166,0.6)';
        g.fillText('Your words will fall onto the keys here', width / 2, L.keyTop / 2);
      }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [notes, playing]);

  function keyAt(clientX: number, clientY: number): number | null {
    const canvas = canvasRef.current;
    const L = layoutRef.current;
    if (!canvas || !L) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (y < L.keyTop) return null;
    if (y < L.keyTop + L.blackH) {
      for (let p = L.low; p <= L.high; p++) {
        if (!isBlack(p)) continue;
        const k = L.key(p);
        if (x >= k.x && x <= k.x + k.w) return p;
      }
    }
    for (let p = L.low; p <= L.high; p++) {
      if (isBlack(p)) continue;
      const k = L.key(p);
      if (x >= k.x && x < k.x + k.w) return p;
    }
    return null;
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-[#120e16] p-2 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9)]">
      <canvas
        ref={canvasRef}
        className="block h-[24rem] w-full sm:h-[30rem] touch-none rounded-xl"
        style={{ cursor: onKey ? 'pointer' : 'default' }}
        role="img"
        aria-label={`Piano keyboard with ${notes.length} notes${notes.some((n) => n.lyric) ? ': ' + notes.filter((n) => n.lyric).map((n) => n.lyric).join(' ') : ''}`}
        onPointerDown={(e) => {
          const p = keyAt(e.clientX, e.clientY);
          if (p === null) return;
          pressedRef.current = p;
          onKey?.(p);
        }}
        onPointerUp={() => (pressedRef.current = null)}
        onPointerLeave={() => (pressedRef.current = null)}
        title={onKey ? 'Click the keys to play' : undefined}
      />
      <p className="sr-only">Keys from {NAMES[0]} upward; click a key to hear it.</p>
    </div>
  );
}
