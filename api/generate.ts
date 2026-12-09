// Vercel serverless function: POST /api/generate. Holds the Gemini key server-side.
import { generate } from '../server/gemini.js';

export const config = { maxDuration: 300 };

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  const result = await generate(body);
  res.status(result.status).json(result.body);
}
