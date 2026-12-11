/**
 * Browser-side client for the Gemini proxy in server/index.ts.
 * The API key stays on the server.
 */

/** Same string values as the `Type` enum in @google/genai, without bundling the SDK. */
export const Type = {
  OBJECT: 'OBJECT',
  ARRAY: 'ARRAY',
  STRING: 'STRING',
  NUMBER: 'NUMBER',
  INTEGER: 'INTEGER',
  BOOLEAN: 'BOOLEAN',
} as const;

export interface GenerateRequest {
  model: 'gemini-2.5-flash';
  contents: unknown;
  config?: Record<string, unknown>;
}

export async function generateContent(req: GenerateRequest): Promise<string> {
  const res = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body.text ?? '';
}
