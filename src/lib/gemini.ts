/**
 * Browser-side client for the Gemini gateway (server/gemini.ts, served by server/index.ts
 * locally and by api/generate.ts on Vercel).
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

export type Task = 'extract' | 'extract_second_opinion' | 'notes' | 'notes_facts' | 'analysis';
type Part = { text?: string; inlineData?: { data: string; mimeType: string } };

export interface GenerateResult {
  text: string;
  /** Model that actually answered, as reported by the API. */
  model: string;
  /** False when Google Search grounding was requested but unavailable. */
  grounded: boolean;
}

/**
 * The browser names a task; server/gemini.ts picks the model (see bench/README.md for why).
 */
export async function generate(task: Task, parts: Part[], responseSchema?: unknown): Promise<GenerateResult> {
  const res = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ task, parts, responseSchema }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 413) {
      throw new Error('Tệp quá lớn để gửi lên máy chủ (Vercel giới hạn khoảng 4,5 MB mỗi yêu cầu). Hãy tải lên file chỉ gồm các trang báo cáo tài chính chính.');
    }
    if (res.status === 429) throw new Error('Đã hết hạn mức gọi Gemini miễn phí. Vui lòng thử lại sau.');
    throw new Error(body.error || `Lỗi máy chủ (${res.status}).`);
  }
  return { text: body.text ?? '', model: body.model ?? '', grounded: Boolean(body.grounded) };
}
