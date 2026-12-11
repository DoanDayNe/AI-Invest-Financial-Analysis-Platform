/**
 * Server-side Gemini gateway (design rule 4: the API key never reaches the browser).
 *
 * The browser names a task, not a model. Each task maps to an ordered list of models chosen
 * from the benchmark in bench/README.md (PV GAS FY2025 audited report, 2026-12-08):
 *   - gemini-3.6-flash, thinkingLevel "low": 2 wrong cells of 248 over 3 runs, median 27 s,
 *     about $0.025 per report at paid rates -> best accuracy per cost, used first.
 *   - gemini-4-hydrogen, thinkingLevel "low": 0 wrong cells over 3 runs, about $0.075 per report,
 *     but frequent 503 "high demand" -> used as the fallback, not the default.
 * Models can be overridden without a code change through GEMINI_MODEL / GEMINI_FALLBACK_MODEL.
 */

export type Task = 'extract' | 'extract_second_opinion' | 'notes' | 'notes_facts' | 'analysis';

type Part = { text?: string; inlineData?: { data: string; mimeType: string } };
export interface GenerateRequest {
  task: Task;
  parts: Part[];
  responseSchema?: unknown;
}
export interface GenerateResult {
  status: number;
  body: { text?: string; model?: string; grounded?: boolean; attempts?: { model: string; search: boolean; status: number }[]; error?: string };
}

const PRIMARY = () => process.env.GEMINI_MODEL || 'gemini-3.6-flash';
const FALLBACK = () => process.env.GEMINI_FALLBACK_MODEL || 'gemini-4-hydrogen';

// Per-task generation settings. Extraction is deterministic (temperature 0, JSON schema);
// analysis is qualitative commentary and may use Google Search grounding.
const TASKS: Record<Task, { temperature: number; thinkingLevel: 'low' | 'high'; json: boolean; search: boolean }> = {
  extract: { temperature: 0, thinkingLevel: 'low', json: true, search: false },
  // Re-read after a failed accounting identity: the most accurate model in the benchmark first.
  extract_second_opinion: { temperature: 0, thinkingLevel: 'low', json: true, search: false },
  notes: { temperature: 0.2, thinkingLevel: 'low', json: false, search: false },
  // Footnote facts for the red-flag engine (src/finance/footnotes.ts): copy only, JSON schema.
  notes_facts: { temperature: 0, thinkingLevel: 'low', json: true, search: false },
  analysis: { temperature: 0.7, thinkingLevel: 'high', json: false, search: true },
};

const RETRYABLE = new Set([429, 500, 503]);
const MAX_PARTS = 40;

function validate(req: unknown): GenerateRequest | string {
  const r = req as GenerateRequest;
  if (!r || typeof r !== 'object') return 'Body must be a JSON object.';
  if (!(r.task in TASKS)) return 'Unknown task.';
  if (!Array.isArray(r.parts) || r.parts.length === 0 || r.parts.length > MAX_PARTS) return 'parts must be a non-empty array.';
  for (const p of r.parts) {
    const okText = typeof p?.text === 'string';
    const okData = typeof p?.inlineData?.data === 'string' && typeof p?.inlineData?.mimeType === 'string';
    if (!okText && !okData) return 'Each part needs text or inlineData.';
  }
  return r;
}

async function callModel(model: string, req: GenerateRequest, key: string, search: boolean) {
  const t = TASKS[req.task];
  const generationConfig: Record<string, unknown> = {
    temperature: t.temperature,
    thinkingConfig: { thinkingLevel: t.thinkingLevel },
  };
  if (t.json) {
    generationConfig.responseMimeType = 'application/json';
    if (req.responseSchema) generationConfig.responseSchema = req.responseSchema;
  }
  const body: Record<string, unknown> = { contents: [{ role: 'user', parts: req.parts }], generationConfig };
  if (search) body.tools = [{ googleSearch: {} }];

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
  });
  const data: any = await res.json().catch(() => ({}));
  const text = (data?.candidates?.[0]?.content?.parts ?? [])
    .filter((p: any) => typeof p.text === 'string' && !p.thought)
    .map((p: any) => p.text)
    .join('');
  return { status: res.status, text, servedBy: data?.modelVersion as string | undefined, error: data?.error?.message as string | undefined };
}

export async function generate(raw: unknown): Promise<GenerateResult> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { status: 500, body: { error: 'GEMINI_API_KEY is not set on the server.' } };
  const req = validate(raw);
  if (typeof req === 'string') return { status: 400, body: { error: req } };

  // Google Search grounding has its own, much smaller free-tier quota (it returned 429 on
  // 2026-12-09 while plain calls succeeded), so a grounded task falls back to an ungrounded call.
  const plan: { model: string; search: boolean }[] = TASKS[req.task].search
    ? [{ model: PRIMARY(), search: true }, { model: PRIMARY(), search: false }, { model: FALLBACK(), search: false }]
    : req.task === 'extract_second_opinion'
      ? [{ model: FALLBACK(), search: false }, { model: PRIMARY(), search: false }]
      : [{ model: PRIMARY(), search: false }, { model: FALLBACK(), search: false }];

  const attempts: { model: string; search: boolean; status: number }[] = [];
  let lastError = 'Gemini request failed.';
  for (const step of plan) {
    const r = await callModel(step.model, req, key, step.search);
    attempts.push({ ...step, status: r.status });
    if (r.status === 200 && r.text) {
      return { status: 200, body: { text: r.text, model: r.servedBy || step.model, grounded: step.search, attempts } };
    }
    lastError = r.error || `Empty response from ${step.model}.`;
    if (!RETRYABLE.has(r.status)) break; // a 400 will fail on the next model too
  }
  const status = attempts.some((a) => a.status === 429) ? 429 : 502;
  return { status, body: { error: lastError, attempts } };
}
