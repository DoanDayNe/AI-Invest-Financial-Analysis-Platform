/**
 * Every prompt the app sends to Gemini, built from the company context the user confirmed.
 *
 * Why a module of its own: the owner's flow is (1) the model extracts the statements, (2) the
 * user corrects them, (3) code computes every ratio, score and check, and only then (4) the
 * model writes commentary. The commentary is only as good as the context it gets: which company,
 * which industry and what is normal in that industry, consolidated or separate, and whether the
 * reader is an investor or a lender. Keeping the prompts here, as pure functions, lets the tests
 * pin down that the context and the code-computed numbers really reach the model.
 *
 * Design rule 1 holds throughout: every figure in the analysis prompt is computed in TypeScript
 * (ratios.ts, scores.ts, checks.ts, nso.ts, footnotes.ts) and the model is told to quote, not
 * recompute. Changes between periods are computed here as well, so the model has no reason to
 * do arithmetic.
 */
import type { CheckResult } from './checks';
import type { ComparisonRow } from './benchmarks';
import { POSITION_LABEL } from './benchmarks';
import { FOOTNOTE_PROMPT, FOOTNOTE_SCHEMA, type RedFlag } from './footnotes';
import { getIndustry, INDUSTRIES, type IndustryKey, type IndustryProfile } from './industries';
import type { Insight } from './insights';
import type { NsoComparison } from './nso';
import type { RatioResult, RatioUnit } from './ratios';
import type { ScoreResult } from './scores';
import type { FinancialStatements, Statement } from './types';

export type Lens = 'investment' | 'credit';
export type ReportScope = 'consolidated' | 'separate' | 'unknown';

export interface CompanyContext {
  companyName: string;
  /** Stock ticker, e.g. "GAS". Empty when unknown. */
  ticker: string;
  /** 'other' when not known yet. */
  industry: IndustryKey;
  reportScope: ReportScope;
  /** Principal activities as stated in the notes ("Đặc điểm hoạt động"), verbatim, may be empty. */
  principalActivities: string;
  lens: Lens;
}

export const LENS_LABEL: Record<Lens, string> = {
  investment: 'Đầu tư (góc nhìn cổ đông)',
  credit: 'Tín dụng (góc nhìn ngân hàng cho vay)',
};

export const SCOPE_LABEL: Record<ReportScope, string> = {
  consolidated: 'hợp nhất',
  separate: 'riêng (công ty mẹ)',
  unknown: 'chưa rõ hợp nhất hay riêng',
};

export function emptyContext(): CompanyContext {
  return { companyName: '', ticker: '', industry: 'other', reportScope: 'unknown', principalActivities: '', lens: 'investment' };
}

// ---------------------------------------------------------------------------------------------
// Number formatting (Vietnamese convention: 1.234,5)
// ---------------------------------------------------------------------------------------------

const vi = (x: number, digits: number) => x.toLocaleString('vi-VN', { maximumFractionDigits: digits, minimumFractionDigits: digits });

/** Amount in the reported unit -> "1.234,5 tỷ đồng". */
export function fmtBn(valueInUnit: number | null, unitMultiplier: number): string {
  if (valueInUnit === null) return 'N/A';
  const bn = (valueInUnit * unitMultiplier) / 1e9;
  return `${vi(bn, Math.abs(bn) >= 100 ? 0 : 1)} tỷ đồng`;
}

export function fmtPct(x: number | null, digits = 1): string {
  return x === null ? 'N/A' : `${vi(x * 100, digits)}%`;
}

export function fmtValue(value: number | null, unit: RatioUnit | ScoreResult['unit']): string {
  if (value === null) return 'N/A';
  switch (unit) {
    case '%':
      return fmtPct(value);
    case 'x':
      return `${vi(value, 2)} lần`;
    case 'days':
      return `${vi(value, 0)} ngày`;
    case 'VND':
      return `${vi(value / 1e9, Math.abs(value / 1e9) >= 100 ? 0 : 1)} tỷ đồng`;
    default:
      return vi(value, 2);
  }
}

/** Relative change, computed in code so the model never has to. Null when the base is 0 or missing. */
export function change(current: number | null, prior: number | null): number | null {
  if (current === null || prior === null || prior === 0) return null;
  return (current - prior) / Math.abs(prior);
}

// ---------------------------------------------------------------------------------------------
// Shared context block
// ---------------------------------------------------------------------------------------------

function industryBlock(p: IndustryProfile, lens: Lens | null): string {
  const lines = [`Ngành: ${p.label}.`, `Mô hình kinh doanh điển hình: ${p.businessModel}`];
  if (p.normalTraits.length) lines.push('Đặc điểm BÌNH THƯỜNG của ngành (không tự coi là rủi ro nếu không có bằng chứng khác):', ...p.normalTraits.map((t) => `- ${t}`));
  if (p.focus.length) lines.push(`Chỉ số và dòng cần chú ý nhất: ${p.focus.join(', ')}.`);
  if (p.risks.length) lines.push('Rủi ro đặc thù cần kiểm tra bằng số liệu và thuyết minh:', ...p.risks.map((t) => `- ${t}`));
  if (lens === 'credit' && p.creditLens.length) lines.push('Góc nhìn tín dụng cho ngành này:', ...p.creditLens.map((t) => `- ${t}`));
  if (p.notesToRead.length) lines.push(`Thuyết minh nên đọc trước: ${p.notesToRead.join('; ')}.`);
  if (p.unsupported) lines.push('CẢNH BÁO: mẫu báo cáo của ngành này khác Thông tư 200/202, bộ chỉ số của ứng dụng không áp dụng.');
  return lines.join('\n');
}

/** The "who, what, why" block that opens every prompt. Facts only; unknown fields say so. */
export function contextBlock(ctx: CompanyContext, opts: { lens: boolean; industryDetail: boolean }): string {
  const p = getIndustry(ctx.industry);
  const name = ctx.companyName.trim() || 'chưa rõ tên';
  const lines = [
    '[BỐI CẢNH DOANH NGHIỆP]',
    `- Doanh nghiệp: ${name}${ctx.ticker.trim() ? ` (mã chứng khoán ${ctx.ticker.trim().toUpperCase()})` : ''}.`,
    `- Loại báo cáo: báo cáo tài chính ${SCOPE_LABEL[ctx.reportScope]}, chuẩn mực kế toán Việt Nam (VAS), mẫu theo Thông tư 200/2014/TT-BTC (riêng) hoặc 202/2014/TT-BTC (hợp nhất).`,
  ];
  if (ctx.principalActivities.trim()) lines.push(`- Hoạt động chính (trích thuyết minh): ${ctx.principalActivities.trim()}`);
  if (ctx.industry === 'other') lines.push('- Ngành: người dùng chưa xác nhận. Tự xác định ngành từ phần "Đặc điểm hoạt động" trong thuyết minh và nói rõ là bạn tự xác định.');
  else if (!opts.industryDetail) lines.push(`- Ngành (người dùng xác nhận): ${p.label}.`);
  if (opts.lens) lines.push(`- Mục đích phân tích: ${LENS_LABEL[ctx.lens]}.`);
  if (opts.industryDetail && ctx.industry !== 'other') lines.push('', '[ĐẶC THÙ NGÀNH]', industryBlock(p, opts.lens ? ctx.lens : null));
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// 1. Extraction (task "extract")
// ---------------------------------------------------------------------------------------------

/** Industries whose report form adds lines the model should not drop. */
const EXTRACTION_HINTS: Partial<Record<IndustryKey, string>> = {
  real_estate: 'Doanh nghiệp bất động sản thường có số dư lớn ở các dòng 132, 136, 140, 241, 312, 318, 336: chép đủ, kể cả dòng chi tiết.',
  construction_engineering: 'Doanh nghiệp xây lắp có thể có dòng 134 (Phải thu theo tiến độ kế hoạch hợp đồng xây dựng) và 313 tương ứng bên nợ: không bỏ sót.',
  utilities_power_gas_water: 'Doanh nghiệp hạ tầng có nhiều dòng tài sản dài hạn (221-229, 241, 242) và vay dài hạn (338): chép đủ từng dòng.',
};

export function buildExtractPrompt(ctx: CompanyContext, userFeedback = ''): string {
  const hint = EXTRACTION_HINTS[ctx.industry];
  const known = ctx.companyName || ctx.ticker || ctx.industry !== 'other';
  let prompt = `Bạn là hệ thống trích xuất số liệu báo cáo tài chính Việt Nam (VAS) với độ chính xác tuyệt đối từng chữ số.
${known ? contextBlock(ctx, { lens: false, industryDetail: false }) + '\n' : ''}
NHIỆM VỤ: đọc ba báo cáo chính (Bảng cân đối kế toán mẫu B01, Báo cáo kết quả hoạt động kinh doanh mẫu B02, Báo cáo lưu chuyển tiền tệ mẫu B03; bản hợp nhất có hậu tố "-DN/HN") và chép thành JSON. Bỏ qua thuyết minh, báo cáo kiểm toán và báo cáo của Ban Giám đốc.

QUY TẮC:
1. "companyName": tên đầy đủ in trên báo cáo. "unit": đơn vị tính in trên báo cáo (ví dụ "VND", "triệu VND"). "reportScope": "consolidated" nếu tiêu đề có chữ "hợp nhất", "separate" nếu là báo cáo riêng, "unknown" nếu không rõ. "statementForm": "corporate" cho mẫu doanh nghiệp B01-DN (Thông tư 200/202); "bank", "securities", "insurance" nếu là mẫu của tổ chức tín dụng, công ty chứng khoán, doanh nghiệp bảo hiểm; "other" nếu khác.
2. Mỗi báo cáo là MỘT phần tử của \`dynamicSheets\` (gộp các trang nối tiếp của cùng một báo cáo), \`sheetType\` là "balance_sheet", "income_statement" hoặc "cash_flow". Không tạo bảng nào khác.
3. MÃ SỐ: ghi Mã số in trên báo cáo vào \`code\` (ví dụ "110", "270", "01", "421a"), giữ nguyên chữ cái hậu tố. Dòng không có mã số (tiêu đề nhóm) thì để chuỗi rỗng. Nếu báo cáo in cùng một Mã số trên nhiều dòng (ví dụ hai dòng chi tiết cùng mã 02), chép đủ từng dòng với mã đó, không gộp. Không đưa cột "Mã số" và cột "Thuyết minh" vào \`cells\` hay \`headers\`.
4. CỘT: \`cells\` = [tên khoản mục, số kỳ này, số kỳ trước], đúng thứ tự cột trên báo cáo (Bảng cân đối: "Số cuối năm/kỳ" rồi "Số đầu năm/kỳ"; hai báo cáo còn lại: "Năm nay/Kỳ này" rồi "Năm trước/Kỳ trước"). \`headers\` = ["Chỉ tiêu", tên cột kỳ này, tên cột kỳ trước] như in trên báo cáo. Tên khoản mục không kèm công thức, ví dụ ghi "Tài sản ngắn hạn" chứ không ghi "Tài sản ngắn hạn (100 = 110 + 120 + ...)".
5. SỐ LIỆU: chép đúng từng chữ số in trên báo cáo, dùng dấu chấm phân cách hàng nghìn ("9.000.000.000"); số in trong ngoặc thì giữ nguyên ngoặc "(9.000.000.000)", kể cả khi báo cáo in các dòng chi phí trong ngoặc; ô in dấu gạch "-" hoặc để trống thì ghi "-" ngay tại cột đó; tuyệt đối không dời số của cột bên cạnh vào ô gạch (ví dụ kỳ này là "-" còn kỳ trước có số thì cells là [tên, "-", số kỳ trước]). Không quy đổi đơn vị, không làm tròn, không tự cộng.
6. PHÂN CẤP \`indentLevel\` (chỉ để hiển thị): 0 cho các dòng tổng lớn (TÀI SẢN NGẮN HẠN, TÀI SẢN DÀI HẠN, TỔNG CỘNG TÀI SẢN, NỢ PHẢI TRẢ, VỐN CHỦ SỞ HỮU, TỔNG CỘNG NGUỒN VỐN; Doanh thu thuần, Lợi nhuận gộp, Lợi nhuận thuần từ HĐKD, Tổng lợi nhuận trước thuế, Lợi nhuận sau thuế; Lưu chuyển tiền thuần từ hoạt động kinh doanh/đầu tư/tài chính và Lưu chuyển tiền thuần trong năm); 1 cho nhóm con (ví dụ "Tiền và các khoản tương đương tiền"); 2 cho dòng chi tiết.
7. CHỈ trích xuất. Không tính chỉ số, không thêm nhận xét: hệ thống sẽ tự kiểm tra đẳng thức kế toán (270 = 440, 100 = 110 + 120 + 130 + 140 + 150, ...) bằng code, nên một chữ số sai sẽ bị phát hiện.${hint ? `\n8. LƯU Ý NGÀNH: ${hint}` : ''}`;
  if (userFeedback.trim()) {
    prompt += `\n\nNGƯỜI DÙNG BÁO LỖI Ở LẦN TRÍCH XUẤT TRƯỚC: "${userFeedback.trim()}". Đọc lại đúng các dòng đó trên báo cáo gốc và sửa; các dòng khác giữ nguyên quy tắc trên.`;
  }
  return prompt;
}

/** Extraction schema (Gemini responseSchema). reportScope / statementForm feed the context card. */
export const EXTRACTION_SCHEMA = {
  type: 'OBJECT',
  properties: {
    companyName: { type: 'STRING', description: 'Tên đầy đủ của công ty in trên báo cáo' },
    unit: { type: 'STRING', description: "Đơn vị tính in trên báo cáo, ví dụ 'VND' hoặc 'triệu VND'" },
    reportScope: { type: 'STRING', enum: ['consolidated', 'separate', 'unknown'] },
    statementForm: { type: 'STRING', enum: ['corporate', 'bank', 'securities', 'insurance', 'other'] },
    dynamicSheets: {
      type: 'ARRAY',
      description: 'Ba báo cáo chính: cân đối kế toán, kết quả kinh doanh, lưu chuyển tiền tệ.',
      items: {
        type: 'OBJECT',
        properties: {
          sheetName: { type: 'STRING', description: 'Tên báo cáo như in trên tài liệu' },
          sheetType: { type: 'STRING', enum: ['balance_sheet', 'income_statement', 'cash_flow', 'other'] },
          headers: { type: 'ARRAY', items: { type: 'STRING' }, description: "['Chỉ tiêu', cột kỳ này, cột kỳ trước]" },
          rows: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                indentLevel: { type: 'INTEGER', description: '0: dòng tổng lớn, 1: nhóm con, 2: chi tiết' },
                code: { type: 'STRING', description: "Mã số VAS của dòng (VD: '110', '01'). Chuỗi rỗng nếu không có." },
                cells: { type: 'ARRAY', items: { type: 'STRING' }, description: '[tên khoản mục, kỳ này, kỳ trước]' },
              },
              required: ['indentLevel', 'code', 'cells'],
            },
          },
        },
        required: ['sheetName', 'sheetType', 'headers', 'rows'],
      },
    },
  },
  required: ['companyName', 'unit', 'reportScope', 'statementForm', 'dynamicSheets'],
};

// ---------------------------------------------------------------------------------------------
// 2. Company profile (part of task "notes_facts", see footnotes.ts)
// ---------------------------------------------------------------------------------------------

/** Appended to FOOTNOTE_PROMPT: the model copies the business description and proposes an industry. */
export const PROFILE_PROMPT = `7. businessProfile: từ phần "Đặc điểm hoạt động của doanh nghiệp" (thường là thuyết minh số 1):
   - principalActivities: chép nguyên văn ngắn gọn (tối đa 400 ký tự) câu mô tả hoạt động kinh doanh chính.
   - ticker: mã chứng khoán nếu tài liệu ghi rõ (ví dụ "niêm yết trên HOSE với mã GAS"); nếu không ghi thì null, KHÔNG đoán.
   - industry: chọn MỘT mã ngành gần nhất trong danh sách sau, dựa trên hoạt động chính tạo ra phần lớn doanh thu: ${INDUSTRIES.map((i) => `${i.key} (${i.label})`).join('; ')}.
   - page, quote: trang PDF và trích dẫn ngắn làm căn cứ.`;

export const PROFILE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    principalActivities: { type: 'STRING' },
    ticker: { type: 'STRING', nullable: true },
    industry: { type: 'STRING', enum: INDUSTRIES.map((i) => i.key) },
    page: { type: 'INTEGER', nullable: true },
    quote: { type: 'STRING' },
  },
  required: ['principalActivities', 'ticker', 'industry', 'page', 'quote'],
};

/** Prompt for the `notes_facts` task: footnote facts for the red-flag engine plus the company profile. */
export function buildFactsPrompt(ctx: CompanyContext): string {
  const known = ctx.companyName || ctx.ticker || ctx.industry !== 'other';
  return `${known ? contextBlock(ctx, { lens: false, industryDetail: false }) + '\n\n' : ''}${FOOTNOTE_PROMPT}\n${PROFILE_PROMPT}`;
}

export const FACTS_SCHEMA = {
  ...FOOTNOTE_SCHEMA,
  properties: { ...FOOTNOTE_SCHEMA.properties, businessProfile: PROFILE_SCHEMA },
  required: [...FOOTNOTE_SCHEMA.required, 'businessProfile'],
};

export interface BusinessProfile {
  principalActivities: string;
  ticker: string | null;
  industry: IndustryKey;
  page: number | null;
  quote: string;
}

export function normalizeProfile(raw: unknown): BusinessProfile | null {
  const r = (raw ?? null) as Record<string, any> | null;
  if (!r || typeof r !== 'object') return null;
  const ind = getIndustry(r.industry).key;
  const ticker = typeof r.ticker === 'string' && /^[A-Za-z0-9]{3,4}$/.test(r.ticker.trim()) ? r.ticker.trim().toUpperCase() : null;
  return {
    principalActivities: typeof r.principalActivities === 'string' ? r.principalActivities.slice(0, 400) : '',
    ticker,
    industry: ind,
    page: Number.isInteger(r.page) ? r.page : null,
    quote: typeof r.quote === 'string' ? r.quote : '',
  };
}

// ---------------------------------------------------------------------------------------------
// 3. Qualitative notes review (task "notes")
// ---------------------------------------------------------------------------------------------

export function buildNotesPrompt(ctx: CompanyContext, source: 'text' | 'pdf' | 'image'): string {
  const p = getIndustry(ctx.industry);
  const credit = ctx.lens === 'credit';
  const sourceNote =
    source === 'text' ? 'Văn bản thuyết minh được dán ở cuối.' : source === 'pdf' ? 'Tài liệu là file PDF đính kèm: tự tìm phần Thuyết minh báo cáo tài chính để đọc.' : 'Tài liệu là hình ảnh đính kèm: đọc phần thuyết minh nếu có trong ảnh.';
  return `Bạn là kiểm toán viên kiêm chuyên viên ${credit ? 'thẩm định tín dụng doanh nghiệp' : 'phân tích đầu tư'} có kinh nghiệm với doanh nghiệp Việt Nam.
${contextBlock(ctx, { lens: true, industryDetail: true })}

NHIỆM VỤ: đọc Thuyết minh báo cáo tài chính và Báo cáo kiểm toán, tóm tắt những thông tin định tính trọng yếu cho ${credit ? 'người cho vay' : 'nhà đầu tư'}. ${sourceNote}

Trình bày theo đúng 7 mục sau, mỗi mục 2-5 gạch đầu dòng:
1. **Hoạt động và cơ cấu tập đoàn**: ngành nghề chính, công ty con/liên kết quan trọng, thay đổi trong kỳ.
2. **Ý kiến kiểm toán**: loại ý kiến, các đoạn ngoại trừ hoặc "Vấn đề cần nhấn mạnh" (nêu nội dung).
3. **Chính sách kế toán đáng chú ý**: ghi nhận doanh thu, khấu hao, vốn hóa lãi vay, dự phòng; thay đổi chính sách hoặc ước tính trong kỳ.
4. **Khoản mục trọng yếu theo đặc thù ngành**: ${p.notesToRead.length ? p.notesToRead.join('; ') : 'phải thu khác, trả trước, hàng tồn kho, XDCB dở dang, dự phòng'}.
5. **Giao dịch và số dư với bên liên quan**: bên liên quan chính, bản chất giao dịch (bán hàng, cho vay, đặt cọc, bảo lãnh).
6. **Nợ vay, tài sản bảo đảm và cam kết ngoại bảng**: cơ cấu vay (ngắn/dài hạn, tiền tệ, lãi suất, kỳ hạn), tài sản thế chấp, bảo lãnh cho bên khác, kiện tụng, nợ tiềm tàng.${credit ? ' Đây là mục quan trọng nhất với người cho vay: nêu rõ tài sản nào đã bị thế chấp cho chủ nợ khác.' : ''}
7. **Báo cáo bộ phận**: doanh thu, lợi nhuận theo mảng hoặc khu vực, mảng nào đóng góp chính.

QUY TẮC:
- Mỗi gạch đầu dòng ghi số thuyết minh và số trang của FILE PDF (đếm từ 1, không phải số trang in ở chân trang) làm nguồn, ví dụ "(TM 15, tr. PDF 42)".
- Mỗi con số phải lấy từ đúng câu hoặc dòng mô tả nó. Một đoạn thuyết minh thường có nhiều số liền nhau cho các nội dung khác nhau (ví dụ tài sản thế chấp và tài sản tạm tăng giá chưa quyết toán): không ghép số của câu này cho nội dung của câu khác. Không chắc thì không ghi số.
- Với tài sản thế chấp, bảo lãnh, nợ xấu và tiền gửi bị phong tỏa: trích NGUYÊN VĂN câu gốc chứa số trong ngoặc kép, đủ mọi chữ số, rồi mới diễn giải.
- Chép số liệu đúng như in trên thuyết minh, kèm đơn vị; KHÔNG tự cộng, trừ hay tính tỷ lệ (hệ thống tính bằng code).
- In đậm các dấu hiệu rủi ro (red flag). Với đặc điểm vốn bình thường của ngành (xem ĐẶC THÙ NGÀNH), không gọi là rủi ro trừ khi thuyết minh cho thấy bất thường.
- Mục nào không có thông tin, ghi "Không thấy thông tin trong tài liệu". Tuyệt đối không suy đoán, không bổ sung kiến thức bên ngoài về doanh nghiệp.`;
}

// ---------------------------------------------------------------------------------------------
// 4. Analysis (task "analysis")
// ---------------------------------------------------------------------------------------------

/** Lines shown to the model as the "key figures" table, by statement. */
const KEY_LINES: { stmt: 'bs' | 'is' | 'cf'; code: string; label: string }[] = [
  { stmt: 'is', code: '10', label: 'Doanh thu thuần' },
  { stmt: 'is', code: '11', label: 'Giá vốn hàng bán' },
  { stmt: 'is', code: '20', label: 'Lợi nhuận gộp' },
  { stmt: 'is', code: '21', label: 'Doanh thu hoạt động tài chính' },
  { stmt: 'is', code: '23', label: 'Chi phí lãi vay' },
  { stmt: 'is', code: '25', label: 'Chi phí bán hàng' },
  { stmt: 'is', code: '26', label: 'Chi phí quản lý doanh nghiệp' },
  { stmt: 'is', code: '30', label: 'Lợi nhuận thuần từ HĐKD' },
  { stmt: 'is', code: '50', label: 'Tổng lợi nhuận trước thuế' },
  { stmt: 'is', code: '60', label: 'Lợi nhuận sau thuế' },
  { stmt: 'is', code: '61', label: 'LNST của cổ đông công ty mẹ' },
  { stmt: 'bs', code: '110', label: 'Tiền và tương đương tiền' },
  { stmt: 'bs', code: '120', label: 'Đầu tư tài chính ngắn hạn' },
  { stmt: 'bs', code: '131', label: 'Phải thu ngắn hạn của khách hàng' },
  { stmt: 'bs', code: '136', label: 'Phải thu ngắn hạn khác' },
  { stmt: 'bs', code: '140', label: 'Hàng tồn kho' },
  { stmt: 'bs', code: '100', label: 'Tài sản ngắn hạn' },
  { stmt: 'bs', code: '220', label: 'Tài sản cố định' },
  { stmt: 'bs', code: '240', label: 'Tài sản dở dang dài hạn' },
  { stmt: 'bs', code: '270', label: 'Tổng tài sản' },
  { stmt: 'bs', code: '310', label: 'Nợ ngắn hạn' },
  { stmt: 'bs', code: '320', label: 'Vay ngắn hạn' },
  { stmt: 'bs', code: '338', label: 'Vay dài hạn' },
  { stmt: 'bs', code: '300', label: 'Nợ phải trả' },
  { stmt: 'bs', code: '400', label: 'Vốn chủ sở hữu' },
  { stmt: 'cf', code: '20', label: 'Lưu chuyển tiền thuần từ HĐKD' },
  { stmt: 'cf', code: '21', label: 'Chi mua sắm, xây dựng TSCĐ' },
  { stmt: 'cf', code: '30', label: 'Lưu chuyển tiền thuần từ HĐ đầu tư' },
  { stmt: 'cf', code: '34', label: 'Tiền trả nợ gốc vay' },
  { stmt: 'cf', code: '36', label: 'Cổ tức, lợi nhuận đã trả' },
  { stmt: 'cf', code: '40', label: 'Lưu chuyển tiền thuần từ HĐ tài chính' },
];

const STMT_NAME = { bs: 'CĐKT', is: 'KQKD', cf: 'LCTT' } as const;

function stmtOf(fs: FinancialStatements, s: 'bs' | 'is' | 'cf'): Statement | undefined {
  return s === 'bs' ? fs.balanceSheet : s === 'is' ? fs.incomeStatement : fs.cashFlow;
}

/** Key figures in billions of VND with the period-on-period change computed here. */
export function keyFiguresTable(fs: FinancialStatements): string {
  const labels = fs.incomeStatement?.periodLabels ?? fs.balanceSheet?.periodLabels ?? ['Kỳ này', 'Kỳ trước'];
  const rows: string[] = [];
  for (const k of KEY_LINES) {
    const item = stmtOf(fs, k.stmt)?.items[k.code];
    if (!item) continue;
    const [cur, pri] = [item.values[0] ?? null, item.values[1] ?? null];
    if (cur === null && pri === null) continue;
    const ch = change(cur, pri);
    rows.push(`| ${STMT_NAME[k.stmt]} ${k.code} | ${k.label} | ${fmtBn(cur, fs.unitMultiplier)} | ${fmtBn(pri, fs.unitMultiplier)} | ${ch === null ? 'N/A' : (ch >= 0 ? '+' : '') + fmtPct(ch)} |`);
  }
  return [`| Dòng | Chỉ tiêu | ${labels[0] ?? 'Kỳ này'} | ${labels[1] ?? 'Kỳ trước'} | Thay đổi |`, '|---|---|---|---|---|', ...rows].join('\n');
}

/** Structural shares computed in code (share of total assets / of revenue). */
export function structureLines(fs: FinancialStatements): string[] {
  const bs = fs.balanceSheet?.items;
  const is = fs.incomeStatement?.items;
  const out: string[] = [];
  const share = (num: string, den: string, label: string, src: Record<string, { values: (number | null)[] }> | undefined) => {
    const n = src?.[num]?.values[0] ?? null;
    const d = src?.[den]?.values[0] ?? null;
    if (n === null || d === null || d === 0) return;
    out.push(`- ${label}: ${fmtPct(n / d)}`);
  };
  share('100', '270', 'Tài sản ngắn hạn / Tổng tài sản (100/270)', bs);
  share('140', '270', 'Hàng tồn kho / Tổng tài sản (140/270)', bs);
  share('220', '270', 'Tài sản cố định / Tổng tài sản (220/270)', bs);
  share('240', '270', 'Tài sản dở dang dài hạn / Tổng tài sản (240/270)', bs);
  share('110', '270', 'Tiền / Tổng tài sản (110/270)', bs);
  share('400', '440', 'Vốn chủ sở hữu / Tổng nguồn vốn (400/440)', bs);
  const cash = bs?.['110']?.values[0] ?? null;
  const st = bs?.['120']?.values[0] ?? null;
  if (cash !== null && st !== null) out.push(`- Tiền và đầu tư tài chính ngắn hạn (110 + 120): ${fmtBn(cash + st, fs.unitMultiplier)}`);
  const loanST = bs?.['320']?.values[0] ?? null;
  const loanLT = bs?.['338']?.values[0] ?? null;
  if (loanST !== null || loanLT !== null) out.push(`- Tổng nợ vay (320 + 338): ${fmtBn((loanST ?? 0) + (loanLT ?? 0), fs.unitMultiplier)}`);
  // Free cash flow = CFO (CF 20) minus capex (CF 21, printed negative), the usual simple definition
  // (CFA Institute, Financial Reporting and Analysis: FCFF approximated as CFO - capex before interest adjustments).
  const cfo = fs.cashFlow?.items['20']?.values[0] ?? null;
  const capex = fs.cashFlow?.items['21']?.values[0] ?? null;
  if (cfo !== null && capex !== null) out.push(`- Dòng tiền tự do đơn giản (LCTT 20 + LCTT 21, tức CFO trừ chi mua sắm TSCĐ): ${fmtBn(cfo + capex, fs.unitMultiplier)}`);
  share('25', '10', 'Chi phí bán hàng / Doanh thu thuần (25/10)', is);
  share('26', '10', 'Chi phí QLDN / Doanh thu thuần (26/10)', is);
  return out;
}

export interface AnalysisInput {
  ctx: CompanyContext;
  fs: FinancialStatements;
  ratios: RatioResult[];
  scores: ScoreResult[];
  checks: CheckResult[];
  insights: Insight[];
  nso: { sector: string; rows: NsoComparison[]; sourceLine: string };
  benchmark: { label: string; rows: ComparisonRow[] };
  redFlags: RedFlag[];
  formatFlag: (f: RedFlag) => string;
  notesSummary: string | null;
}

function scoreLine(sc: ScoreResult): string {
  const val = sc.value === null ? null : fmtValue(sc.value, sc.unit);
  let verdict: string;
  if (sc.blocked) verdict = 'CHƯA TÍNH vì đẳng thức kế toán không khớp';
  else if (val === null) verdict = `N/A (thiếu ${sc.missing.join(', ')})`;
  else if (sc.indicative) verdict = `${val}, CHỈ THAM KHẢO: ngưỡng chưa được kiểm chứng tại Việt Nam, không dùng để kết luận`;
  else verdict = `${val} → ${sc.zone.label}`;
  return `- ${sc.name}: ${verdict} [${sc.source}]`;
}

const LENS_TASK: Record<Lens, string> = {
  investment: `Viết báo cáo phân tích cho NHÀ ĐẦU TƯ CỔ PHIẾU dài hạn, theo đúng các mục:
## 1. Tóm tắt nhận định
3-5 gạch đầu dòng: điểm mạnh, điểm yếu, rủi ro lớn nhất, kèm con số làm căn cứ.
## 2. Mô hình kinh doanh và bối cảnh ngành
Doanh nghiệp kiếm tiền thế nào, vị thế trong ngành, đặc thù ngành ảnh hưởng tới các con số ra sao.
## 3. Tăng trưởng và khả năng sinh lời
Doanh thu, biên lợi nhuận, ROE, ROA; nguyên nhân thay đổi (giá bán, chi phí, thu nhập tài chính hay khoản bất thường).
## 4. Chất lượng lợi nhuận và dòng tiền
CFO so với LNST, dồn tích (Sloan, Beneish chỉ tham khảo), vốn lưu động, chi đầu tư, cổ tức.
## 5. Cấu trúc tài sản, nguồn vốn và hiệu quả sử dụng vốn
Đòn bẩy, thanh khoản, vòng quay, so với mốc ngành nếu có.
## 6. Rủi ro từ thuyết minh và kiểm toán
Đối chiếu cờ đỏ thuyết minh với số liệu trên bảng.
## 7. Điểm cần theo dõi
Các chỉ tiêu cần theo dõi ở kỳ sau và câu hỏi nên đặt cho ban lãnh đạo.
KHÔNG đưa khuyến nghị mua/bán và KHÔNG định giá: ứng dụng không có giá thị trường và dự phóng.`,
  credit: `Viết phần PHÂN TÍCH TÀI CHÍNH CỦA TỜ TRÌNH THẨM ĐỊNH TÍN DỤNG doanh nghiệp, theo đúng các mục:
## 1. Tóm tắt thẩm định
3-5 gạch đầu dòng: năng lực trả nợ, đòn bẩy, thanh khoản, rủi ro lớn nhất, kèm con số làm căn cứ. Kết thúc bằng nhận định sơ bộ "Tích cực / Cần lưu ý / Rủi ro cao" và nói rõ đây chỉ là đánh giá từ BCTC, chưa phải quyết định cấp tín dụng.
## 2. Thông tin doanh nghiệp và rủi ro ngành
Ngành nghề, vị thế, rủi ro ngành ảnh hưởng tới dòng tiền trả nợ.
## 3. Tình hình tài chính
Quy mô, kết quả kinh doanh, khả năng sinh lời, cơ cấu tài sản và nguồn vốn, thanh khoản (hiện hành, nhanh, tiền mặt), vốn lưu động và chu kỳ tiền mặt.
## 4. Khả năng trả nợ
Nguồn trả nợ chính là dòng tiền HĐKD: CFO, EBITDA, DSCR, Nợ vay ròng/EBITDA, khả năng trả lãi; nợ vay ngắn hạn so với tài sản ngắn hạn; dòng tiền tự do sau đầu tư.
## 5. Tài sản bảo đảm và cam kết ngoài bảng
Tài sản đã thế chấp cho chủ nợ khác, bảo lãnh cho bên thứ ba, nợ tiềm tàng (từ thuyết minh). Nêu rõ thông tin nào BCTC không cung cấp.
## 6. Rủi ro và biện pháp kiểm soát đề xuất
Mỗi rủi ro kèm một biện pháp định tính (ví dụ cam kết duy trì hệ số, kiểm soát dòng tiền về tài khoản, bổ sung tài sản bảo đảm). KHÔNG tự đặt ngưỡng số cho cam kết tài chính.
## 7. Thông tin cần bổ sung trước khi cấp tín dụng
Ví dụ: thông tin CIC, phương án sử dụng vốn, kế hoạch trả nợ, hồ sơ tài sản bảo đảm, BCTC quý gần nhất.`,
};

const NOTES_HEADING = '[TÓM TẮT THUYẾT MINH DO AI ĐỌC';
const TASK_HEADING = '[NHIỆM VỤ]';

/**
 * Splits an analysis prompt into the part whose numbers come from code and the AI-written notes
 * summary, so commentaryCheck.ts can count numbers copied from the notes as unverified.
 */
export function splitPromptSources(prompt: string): { verified: string; unverified: string } {
  const a = prompt.indexOf(NOTES_HEADING);
  const b = prompt.indexOf(TASK_HEADING, a);
  if (a < 0 || b < 0) return { verified: prompt, unverified: '' };
  return { verified: prompt.slice(0, a) + prompt.slice(b), unverified: prompt.slice(a, b) };
}

export function buildAnalysisPrompt(input: AnalysisInput): string {
  const { ctx, fs, ratios, scores, checks, insights, nso, benchmark, redFlags, formatFlag, notesSummary } = input;
  const failed = checks.filter((c) => c.status === 'fail');
  const passed = checks.filter((c) => c.status === 'pass').length;
  const run = passed + failed.length;
  const credit = ctx.lens === 'credit';
  const ratioLines = ratios
    .map((r) => {
      const vals = r.values.map((v) => `${v.periodLabel}: ${v.value === null ? `N/A (${v.note ?? 'thiếu số liệu'})` : fmtValue(v.value, r.unit)}`).join('; ');
      const [cur, pri] = [r.values[0]?.value ?? null, r.values[1]?.value ?? null];
      // Percentage-point change for % ratios, computed here so the model does not subtract.
      const pp = r.unit === '%' && cur !== null && pri !== null ? `; thay đổi ${cur - pri >= 0 ? '+' : ''}${vi((cur - pri) * 100, 1)} điểm %` : '';
      const sign = r.id === 'net_debt' && cur !== null && cur < 0 ? ' (số âm: tiền và đầu tư ngắn hạn lớn hơn nợ vay, tức DN có tiền ròng)' : '';
      return `- ${r.name} [${r.formula}]: ${vals}${pp}${sign}`;
    })
    .join('\n');
  const benchRows = benchmark.rows.filter((c) => c.industry !== null);

  return `Bạn là ${credit ? 'chuyên viên thẩm định tín dụng doanh nghiệp tại ngân hàng thương mại Việt Nam' : 'chuyên viên phân tích đầu tư cổ phiếu Việt Nam'}, viết bằng tiếng Việt chuyên nghiệp, rõ ràng, dựa trên dữ kiện.

${contextBlock(ctx, { lens: true, industryDetail: true })}

[CÁCH ĐỌC DỮ LIỆU BÊN DƯỚI]
- Số liệu đã được người dùng đối soát với báo cáo gốc. Mọi chỉ số, điểm, tỷ trọng và mức thay đổi đều do code tính sẵn.
- Đơn vị tiền: tỷ đồng. Số viết theo kiểu Việt Nam (1.234,5).

[ĐẲNG THỨC KẾ TOÁN: ${passed}/${run} khớp]
${failed.length ? failed.map((c) => `- KHÔNG KHỚP ${c.id} (${c.period === 'current' ? 'kỳ này' : 'kỳ trước'}): ${c.formula}, chênh lệch ${c.difference?.toLocaleString('vi-VN')} (đơn vị báo cáo)`).join('\n') : '- Tất cả khớp: số liệu nhất quán nội bộ.'}

[SỐ LIỆU CHÍNH]
${keyFiguresTable(fs)}

[CƠ CẤU]
${structureLines(fs).join('\n') || '- Không đủ dữ liệu.'}

[CHỈ SỐ TÀI CHÍNH]
${ratioLines}

[ĐIỂM TÍN DỤNG VÀ PHÁT HIỆN RỦI RO KẾ TOÁN]
${scores.map(scoreLine).join('\n')}

[NHẬN XÉT TỰ ĐỘNG CỦA CODE (đã kiểm chứng, có thể dùng lại)]
${insights.length ? insights.map((i) => `- ${i.topic}: ${i.text}`).join('\n') : '- Không có.'}

[MỐC CHÍNH THỨC: ${nso.sourceLine}, nhóm "${nso.sector}". Chỉ số của DN tính theo định nghĩa của nguồn (lợi nhuận TRƯỚC thuế, số dư bình quân). Tổng thể là mọi DN đang hoạt động, phần lớn nhỏ và không niêm yết, nên chỉ dùng làm mốc tham chiếu thô]
${nso.rows.map((c) => `- ${c.name}: DN ${fmtValue(c.company, c.unit)}, mốc ${fmtValue(c.sector, c.unit)} → ${POSITION_LABEL[c.position]}`).join('\n') || '- Không có.'}

[SO SÁNH VỚI TRUNG BÌNH NGÀNH]
${benchmark.label && benchRows.length ? `${benchmark.label}\n` + benchRows.map((c) => `- ${c.name}: DN ${fmtValue(c.company, c.unit)}, ngành ${fmtValue(c.industry, c.unit)} → ${POSITION_LABEL[c.position]}`).join('\n') : '- Chưa có số liệu trung bình ngành có nguồn. Không được tự đưa ra số trung bình ngành.'}

[CỜ ĐỎ TỪ THUYẾT MINH (dữ kiện người dùng đã soát, tỷ lệ tính bằng code)]
${redFlags.length ? redFlags.map((f) => `- ${f.name}: ${formatFlag(f)} → ${f.label}${f.inconsistency ? ` (MÂU THUẪN: ${f.inconsistency})` : ''}${f.evidence.length ? ` Nguồn: ${f.evidence.join('; ')}` : ''}`).join('\n') : '- Chưa trích xuất được dữ kiện thuyết minh.'}

${NOTES_HEADING} (định tính, chưa kiểm chứng bằng code)]
${notesSummary?.trim() || 'Không có.'}

${TASK_HEADING}
${LENS_TASK[ctx.lens]}

[QUY TẮC BẮT BUỘC]
1. Chỉ dùng con số có trong dữ liệu trên, chép đúng như đã ghi (cùng đơn vị, cùng số chữ số thập phân). KHÔNG tự tính thêm tỷ lệ, tỷ trọng, chênh lệch, số điểm % thay đổi, tốc độ tăng hay tổng nào. Số liệu từ thuyết minh thì chép đúng như tóm tắt thuyết minh và ghi rõ là số thuyết minh. Cần một con số không có sẵn thì viết "chưa có số liệu".
2. Chỉ số ghi N/A, điểm ghi "CHƯA TÍNH" hoặc "CHỈ THAM KHẢO": nói rõ lý do, không suy diễn kết luận từ chúng.
3. Nếu có đẳng thức kế toán không khớp: cảnh báo ngay trong mục 1 rằng các số liên quan có thể chưa chính xác.
4. Diễn giải mọi chỉ số theo ĐẶC THÙ NGÀNH ở trên: không gọi một đặc điểm bình thường của ngành là rủi ro; ngược lại phải nêu rõ khi số liệu lệch khỏi đặc điểm đó.
5. Phân biệt rõ dữ kiện (có số làm căn cứ) với nhận định (dùng "có thể", "cần kiểm tra thêm").
8. Không tự đưa ra ngưỡng hay chuẩn so sánh không có trong dữ liệu (ví dụ "ngưỡng thông lệ DSCR 1,2 lần", "trung bình ngành 15%"): chỉ so với nhãn đánh giá và mốc đã cung cấp.
9. Khi số trong TÓM TẮT THUYẾT MINH khác với dữ kiện ở mục CỜ ĐỎ (người dùng đã soát), dùng số ở mục CỜ ĐỎ và nêu là có chênh lệch cần kiểm tra.
6. Thông tin bên ngoài báo cáo (tin tức, giá hàng hóa, chính sách) chỉ dùng để giải thích bối cảnh, ghi nguồn trong ngoặc vuông dạng [nguồn ngoài: tên nguồn], và không dùng thay số liệu báo cáo.
7. Không lặp lại bảng số liệu; đưa số vào câu phân tích, chọn số quan trọng nhất thay vì liệt kê hết. Mỗi mục tối đa khoảng 170 từ, cả bài tối đa khoảng 1.200 từ.`;
}

export { INDUSTRIES, getIndustry };
export type { IndustryKey };
