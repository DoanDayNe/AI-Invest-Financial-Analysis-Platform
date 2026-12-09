// Browser client for the server-side Gemini gateway. The API key never ships to the browser.
export type Task = 'extract' | 'notes' | 'analysis';
type Part = { text?: string; inlineData?: { data: string; mimeType: string } };

// Vercel rejects request bodies above 4.5 MB; fail early with a clear message instead.
const MAX_BODY_BYTES = 4_400_000;

export async function generate(task: Task, parts: Part[], responseSchema?: unknown): Promise<{ text: string; model: string; grounded: boolean }> {
  const body = JSON.stringify({ task, parts, responseSchema });
  if (body.length > MAX_BODY_BYTES) {
    throw new Error('Tệp quá lớn để gửi lên máy chủ (giới hạn khoảng 4 MB). Hãy tải lên file chỉ gồm các trang báo cáo tài chính chính.');
  }
  const res = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 429) throw new Error('Đã hết hạn mức gọi Gemini miễn phí trong ngày. Vui lòng thử lại sau.');
    throw new Error(data.error || `Lỗi máy chủ (${res.status}).`);
  }
  return { text: data.text, model: data.model, grounded: Boolean(data.grounded) };
}
