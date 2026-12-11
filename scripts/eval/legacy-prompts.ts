/**
 * The analysis and notes prompts as they were on main before the context rewrite (commit 9bac831),
 * copied verbatim so scripts/eval/eval-prompts.ts can A/B them against src/finance/prompts.ts.
 * Not used by the app.
 */
import { formatRatio, type RatioResult } from '../../src/finance/ratios';
import type { ScoreResult } from '../../src/finance/scores';
import type { CheckResult } from '../../src/finance/checks';
import type { ExtractedData, FinancialStatements } from '../../src/finance/types';
import { formatFlagValue, type RedFlag } from '../../src/finance/footnotes';
import { POSITION_LABEL, type ComparisonRow } from '../../src/finance/benchmarks';
import { NSO, type NsoComparison } from '../../src/finance/nso';

export const LEGACY_NOTES_PROMPT = `Bạn là Chuyên gia Kiểm toán & Phân tích Tài chính cấp cao.
Nhiệm vụ: Đọc kỹ Thuyết minh Báo cáo tài chính và trích xuất/phân tích các rủi ro trọng yếu theo 6 tiêu chí:
1. Chi tiết các khoản mục trọng yếu (Phải thu khác, Trả trước, Hàng tồn kho, Chi phí XDCB dở dang, Dự phòng).
2. Chính sách và phương pháp kế toán (Ghi nhận doanh thu, Thay đổi khấu hao).
3. Giao dịch với các bên liên quan (Sân sau, Bán chịu, Cho vay, Mua tài sản giá cao).
4. Cơ cấu nợ vay và Tài sản đảm bảo (Lãi suất, Lịch đáo hạn, Cầm cố bằng cổ phiếu hay dự án).
5. Nghĩa vụ nợ tiềm tàng và Cam kết ngoại bảng (Kiện tụng, Bảo lãnh thanh toán).
6. Báo cáo bộ phận (Doanh thu/Lợi nhuận theo mảng kinh doanh, Cash cow).

YÊU CẦU ĐẦU RA:
- Trình bày dưới dạng Markdown chuyên nghiệp.
- Nhấn mạnh (in đậm) các dấu hiệu rủi ro (Red flags).
- Nếu không có thông tin về một tiêu chí, ghi "Không có thông tin".
- Tuyệt đối không bịa đặt.`;

function formatScore(sc: ScoreResult): string {
  if (sc.value === null) return 'N/A';
  if (sc.unit === '%') return `${(sc.value * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
  if (sc.unit === 'x') return `${sc.value.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}x`;
  return sc.value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
}

export function legacyAnalysisPrompt(a: {
  extractedData: ExtractedData; statements: FinancialStatements; ratios: RatioResult[]; scores: ScoreResult[]; checks: CheckResult[];
  nsoSector: string; nsoComparison: NsoComparison[]; benchmarkLabel: string; comparison: ComparisonRow[]; redFlags: RedFlag[]; notesSummary: string | null;
}): string {
  const { extractedData, statements, ratios, scores, nsoSector, nsoComparison, benchmarkLabel, comparison, redFlags, notesSummary } = a;
  const failedChecks = a.checks.filter((c) => c.status === 'fail');
  const checkSummary = { pass: a.checks.filter((c) => c.status === 'pass').length, run: a.checks.filter((c) => c.status !== 'skipped').length };
  const fmtNso = (v: number | null, unit: '%' | 'x') => (v === null ? 'N/A' : unit === '%' ? `${(v * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : `${v.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} lần`);
      const ratioLines = ratios
        .map((r) => `- ${r.name} (${r.formula}): ${r.values.map((v) => `${v.periodLabel}: ${formatRatio(v.value, r.unit)}`).join('; ')}`)
        .join('\n');
      const scoreLines = scores
        .map((sc) => `- ${sc.name}: ${sc.blocked ? 'CHƯA TÍNH (đẳng thức kế toán không khớp)' : sc.value === null ? 'N/A (thiếu ' + sc.missing.join(', ') + ')' : sc.indicative ? formatScore(sc) + ' → CHỈ THAM KHẢO, ngưỡng chưa kiểm chứng tại Việt Nam, KHÔNG dùng để kết luận' : formatScore(sc) + ' → ' + sc.zone.label} [${sc.source}]`)
        .join('\n');
      const checkLines = failedChecks.length
        ? failedChecks.map((c) => `- ${c.id} (${c.period === 'current' ? 'kỳ này' : 'kỳ trước'}): ${c.formula}; chênh lệch ${c.difference?.toLocaleString('vi-VN')}`).join('\n')
        : '- Tất cả đẳng thức kế toán đã đối chiếu đều khớp.';

  const prompt = `Bạn là một chuyên gia phân tích tài chính xuất sắc. Dưới đây là bảng số liệu tài chính của doanh nghiệp (đơn vị: ${statements.unitLabel}) đã được người dùng đối soát:

\`\`\`json
${JSON.stringify(extractedData.dynamicSheets, null, 2)}
\`\`\`

[CHỈ SỐ TÀI CHÍNH ĐÃ ĐƯỢC TÍNH BẰNG CODE - DÙNG ĐÚNG CÁC SỐ NÀY, KHÔNG TỰ TÍNH LẠI]:
${ratioLines}

[ĐIỂM TÍN DỤNG & FORENSIC ĐÃ TÍNH BẰNG CODE - KHÔNG TỰ TÍNH LẠI]:
${scoreLines}

[KẾT QUẢ KIỂM TRA ĐẲNG THỨC KẾ TOÁN: ${checkSummary.pass}/${checkSummary.run} khớp]:
${checkLines}

[MỐC CHÍNH THỨC - ${NSO.source.publisher}, ${NSO.source.title}, số liệu năm ${NSO.source.dataYear}, nhóm "${nsoSector}". Chỉ số của DN tính theo đúng định nghĩa của nguồn (lợi nhuận TRƯỚC thuế). Tổng thể là toàn bộ DN cả nước, phần lớn là DN nhỏ không niêm yết]:
${nsoComparison.map((c) => `- ${c.name}: DN ${fmtNso(c.company, c.unit)} vs ${fmtNso(c.sector, c.unit)} → ${POSITION_LABEL[c.position]} (biểu ${c.table}, tr. ${c.page})`).join('\n')}

[SO SÁNH VỚI TRUNG BÌNH NGÀNH - SỐ NGÀNH DO NGƯỜI DÙNG NHẬP TỪ NGUỒN CÔNG KHAI, CHÊNH LỆCH TÍNH BẰNG CODE]:
${benchmarkLabel ? `${benchmarkLabel}\n` + comparison.filter((c) => c.industry !== null).map((c) => `- ${c.name}: DN ${formatRatio(c.company, c.unit)} vs ngành ${formatRatio(c.industry, c.unit)} → ${POSITION_LABEL[c.position]}`).join('\n') : '- Chưa có số liệu ngành.'}

[CỜ ĐỎ TỪ THUYẾT MINH - DỮ KIỆN DO NGƯỜI DÙNG ĐÃ SOÁT, TỶ LỆ VÀ ĐÁNH GIÁ TÍNH BẰNG CODE]:
${redFlags.length ? redFlags.map((f) => `- ${f.name}: ${formatFlagValue(f)} → ${f.label}${f.inconsistency ? ' (MÂU THUẪN: ' + f.inconsistency + ')' : ''} [${f.basis}]${f.evidence.length ? ' Nguồn: ' + f.evidence.join('; ') : ''}`).join('\n') : '- Chưa trích xuất được dữ kiện thuyết minh.'}

[TÓM TẮT THUYẾT MINH RỦI RO]:
${notesSummary ? notesSummary : 'Không có dữ liệu thuyết minh'}

**NHIỆM VỤ:**
1. Đọc và hiểu kỹ cấu trúc báo cáo (Ngân hàng, BĐS, hay Sản xuất).
2. Phân tích sự biến động của các chỉ số tài chính cốt lõi giữa các năm, CHỈ dùng các chỉ số đã được tính sẵn ở trên. Nếu một chỉ số là N/A thì nói rõ là thiếu dữ liệu, không tự ước lượng. Nếu có đẳng thức kế toán không khớp, nêu rõ số liệu liên quan có thể chưa chính xác.
3. Phân tích các RỦI RO tiềm ẩn từ TÓM TẮT THUYẾT MINH (Sân sau, Khấu hao, Tài sản đảm bảo, Nợ tiềm tàng). Đặc biệt ĐỐI CHIẾU số liệu ở Bảng với các rủi ro ở Thuyết minh để vạch trần bản chất.
4. Trình bày bằng Markdown chuyên nghiệp theo cấu trúc: 
   - TỔNG QUAN
   - PHÂN TÍCH CHUYÊN SÂU & RỦI RO TỪ THUYẾT MINH
   - KẾT LUẬN & ĐIỂM NHẤN ĐẦU TƯ.
Không nhắc lại các con số khô khan thành bảng dài, đưa số liệu vào ngữ cảnh phân tích một cách mượt mà.`;
  return prompt;
}
