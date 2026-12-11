/**
 * Small Express server that keeps the Gemini API key on the server.
 *
 * - Development (`npm run dev`): serves the React app through Vite middleware
 *   and exposes POST /api/generate on the same port.
 * - Production (`npm run build && npm start`): serves the built files in dist/.
 *
 * The browser never sees GEMINI_API_KEY; it only calls /api/generate.
 */
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });

const ALLOWED_MODELS = new Set(['gemini-2.5-flash']);
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || 'localhost';
const isProd = process.env.NODE_ENV === 'production';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('GEMINI_API_KEY is not set. Add it to .env.local before uploading a report.');
  }
  const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

  const app = express();
  app.use(express.json({ limit: '60mb' })); // statement pages are sent as images

  app.post('/api/generate', async (req, res) => {
    const { model, contents, config } = req.body ?? {};
    if (!ai) return res.status(500).json({ error: 'Server is missing GEMINI_API_KEY.' });
    if (!ALLOWED_MODELS.has(model)) return res.status(400).json({ error: `Model not allowed: ${model}` });
    if (!contents) return res.status(400).json({ error: 'Missing contents.' });
    try {
      const response = await ai.models.generateContent({ model, contents, config });
      res.json({ text: response.text ?? '' });
    } catch (err: any) {
      console.error('Gemini call failed:', err?.message || err);
      res.status(502).json({ error: err?.message || 'Gemini call failed.' });
    }
  });

  if (isProd) {
    const dist = path.join(root, 'dist');
    app.use(express.static(dist));
    app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`AI Invest running at http://${HOST}:${PORT}`);
  });
}

main();
