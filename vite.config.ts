import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listVoices, synthesizeSpeech } from './scripts/lib/speech-source';

/**
 * Dev-only speech endpoint for the talking piano.
 *
 * Browsers cannot capture their own text-to-speech audio, so typed words are
 * spoken by the offline Windows synthesizer on the dev server and returned as
 * a WAV. The voice is only analysed, never played as the result. Other
 * platforms answer 501 and the page falls back to recording or uploading.
 *
 *   GET  /api/voices  → ["Microsoft David Desktop", …]
 *   POST /api/speak   { text, voice?, rate? } → audio/wav
 */
function meloraSpeech(): Plugin {
  return {
    name: 'melora-speech',
    apply: 'serve',
    configureServer(server) {
      const unsupported = process.platform !== 'win32';
      let voices: string[] | null = null;
      server.middlewares.use('/api/voices', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        try {
          voices ??= unsupported ? [] : listVoices();
        } catch {
          voices = [];
        }
        res.end(JSON.stringify(voices));
      });
      server.middlewares.use('/api/speak', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          return res.end();
        }
        if (unsupported) {
          res.statusCode = 501;
          return res.end('Typed speech needs the Windows speech synthesizer. Record or upload a voice instead.');
        }
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          const wav = join(tmpdir(), `melora-speak-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
          try {
            const { text, voice, rate } = JSON.parse(body) as { text?: string; voice?: string; rate?: number };
            if (!text?.trim() || text.length > 2000) {
              res.statusCode = 400;
              return res.end('Send between 1 and 2000 characters of text.');
            }
            synthesizeSpeech(text, wav, { voice, rate });
            res.setHeader('Content-Type', 'audio/wav');
            res.end(readFileSync(wav));
          } catch (error) {
            res.statusCode = 500;
            res.end(error instanceof Error ? error.message : 'Speech failed');
          } finally {
            rmSync(wav, { force: true });
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), meloraSpeech()],
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
