/**
 * Red flags from the notes to the financial statements (thuyết minh BCTC), built for how
 * Vietnamese listed companies actually get into trouble: related-party balances, "other
 * receivables" and staff advances, qualified audit opinions, profit restated by the auditor,
 * assets already pledged and guarantees given for others.
 *
 * Split of work (design rule 1): the LLM only copies facts from the notes, each with the PDF
 * page and a short verbatim quote so the user can check it. Every ratio and every flag below is
 * computed here. A fact the model could not find stays null and the flag says so (design rule 5).
 *
 * Thresholds: where a regulation sets one, it is cited. Where none exists, the threshold is a
 * screening heuristic named as such in `basis`, and the flag only says "watch", never "bad".
 */
import type { CheckResult } from './checks';
import { parseVNNumber } from './parse';
import type { FinancialStatements } from './types';
import type { ScoreTone } from './scores';

// ---------------------------------------------------------------------------------------------
// Facts as extracted by the model
// ---------------------------------------------------------------------------------------------

export type AuditOpinion = 'unqualified' | 'qualified' | 'adverse' | 'disclaimer' | 'unknown';

/** One amount from the notes, as printed (reporting unit of the statements). */
export interface FootnoteAmount {
  /** Period-end amount as printed, e.g. "1.234.567". Null when not found. */
  current: string | null;
  /** Period-start / prior-year amount as printed. Null when not found. */
  prior: string | null;
  /** 1-based page of the uploaded PDF where the amount is printed. */
  page: number | null;
  /** Short verbatim excerpt (heading or row label) that contains the amount. */
  quote: string;
}

export interface FootnoteFacts {
  auditOpinion: { type: AuditOpinion; emphasisOfMatter: boolean | null; page: number | null; quote: string };
  /** Total balances receivable from related parties (trade, other receivables, loans, advances). */
  relatedPartyReceivables: FootnoteAmount;
  /** Sales of goods and services to related parties during the year. */
  relatedPartyRevenue: FootnoteAmount;
  /** Staff advances ("Tạm ứng") inside other receivables. */
  staffAdvances: FootnoteAmount;
  /** Carrying amount of assets pledged or mortgaged as collateral for borrowings. */
  pledgedAssets: FootnoteAmount;
  /** Guarantees given for the obligations of other entities (off-balance-sheet). */
  guaranteesForOthers: FootnoteAmount;
}

export const AMOUNT_KEYS = ['relatedPartyReceivables', 'relatedPartyRevenue', 'staffAdvances', 'pledgedAssets', 'guaranteesForOthers'] as const;
export type AmountKey = (typeof AMOUNT_KEYS)[number];

export const AMOUNT_LABELS: Record<AmountKey, string> = {
  relatedPartyReceivables: 'Số dư phải thu các bên liên quan',
  relatedPartyRevenue: 'Doanh thu bán cho các bên liên quan',
  staffAdvances: 'Tạm ứng (trong phải thu khác)',
  pledgedAssets: 'Tài sản đang thế chấp, cầm cố',
  guaranteesForOthers: 'Bảo lãnh cho nghĩa vụ của bên khác',
};

/** Prompt for the `notes_facts` task. Kept here so the rules and the schema change together. */
export const FOOTNOTE_PROMPT = `Bạn là hệ thống trích xuất dữ kiện từ Thuyết minh báo cáo tài chính (VAS) và Báo cáo kiểm toán độc lập.
CHỈ chép số liệu in trên tài liệu, KHÔNG tính toán, KHÔNG ước lượng, KHÔNG suy luận.
Với mỗi mục:
- "current" là số cuối kỳ (hoặc năm nay), "prior" là số đầu kỳ (hoặc năm trước). Chép đúng con số in trên báo cáo, dùng dấu chấm phân cách hàng nghìn, số âm để trong ngoặc. Đơn vị giữ nguyên như báo cáo.
- Nếu cần cộng nhiều dòng mới ra số tổng, KHÔNG tự cộng: chỉ chép dòng "Cộng"/"Tổng" nếu có, nếu không có thì để null.
- Nếu tài liệu nói rõ là không có (ví dụ "không có bảo lãnh"), ghi "0". Nếu không tìm thấy thông tin, ghi null.
- "page" là số trang của file PDF (bắt đầu từ 1) nơi in con số; "quote" là trích nguyên văn ngắn (tên dòng hoặc tiêu đề) chứa con số đó.
Các mục:
1. auditOpinion: loại ý kiến kiểm toán trên Báo cáo kiểm toán độc lập (unqualified = chấp nhận toàn phần, qualified = ngoại trừ, adverse = trái ngược, disclaimer = từ chối đưa ra ý kiến, unknown = không thấy báo cáo kiểm toán); emphasisOfMatter = có đoạn "Vấn đề cần nhấn mạnh" hay không.
2. relatedPartyReceivables: tổng số dư phải thu các bên liên quan (phải thu khách hàng, phải thu khác, cho vay, trả trước) trong thuyết minh "Giao dịch và số dư với các bên liên quan".
3. relatedPartyRevenue: tổng doanh thu bán hàng và cung cấp dịch vụ cho các bên liên quan trong năm.
4. staffAdvances: khoản "Tạm ứng" trong thuyết minh Phải thu khác (cộng ngắn hạn và dài hạn nếu báo cáo có dòng tổng; nếu không, chỉ lấy ngắn hạn).
5. pledgedAssets: tổng giá trị (giá trị còn lại) tài sản đã thế chấp, cầm cố để đảm bảo khoản vay, nếu thuyết minh nêu số tổng.
6. guaranteesForOthers: tổng giá trị bảo lãnh công ty cấp cho nghĩa vụ của bên khác (cam kết, nợ tiềm tàng).`;

const amountSchema = (description: string) => ({
  type: 'OBJECT',
  description,
  properties: {
    current: { type: 'STRING', nullable: true },
    prior: { type: 'STRING', nullable: true },
    page: { type: 'INTEGER', nullable: true },
    quote: { type: 'STRING' },
  },
  required: ['current', 'prior', 'page', 'quote'],
});

export const FOOTNOTE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    auditOpinion: {
      type: 'OBJECT',
      properties: {
        type: { type: 'STRING', enum: ['unqualified', 'qualified', 'adverse', 'disclaimer', 'unknown'] },
        emphasisOfMatter: { type: 'BOOLEAN', nullable: true },
        page: { type: 'INTEGER', nullable: true },
        quote: { type: 'STRING' },
      },
      required: ['type', 'emphasisOfMatter', 'page', 'quote'],
    },
    ...Object.fromEntries(AMOUNT_KEYS.map((k) => [k, amountSchema(AMOUNT_LABELS[k])])),
  },
  required: ['auditOpinion', ...AMOUNT_KEYS],
};

export function emptyFacts(): FootnoteFacts {
  const a = (): FootnoteAmount => ({ current: null, prior: null, page: null, quote: '' });
  return {
    auditOpinion: { type: 'unknown', emphasisOfMatter: null, page: null, quote: '' },
    relatedPartyReceivables: a(), relatedPartyRevenue: a(), staffAdvances: a(), pledgedAssets: a(), guaranteesForOthers: a(),
  };
}

/** Accepts whatever the model returned and fills the gaps with nulls, so the UI never crashes. */
export function normalizeFacts(raw: unknown): FootnoteFacts {
  const base = emptyFacts();
  const r = (raw ?? {}) as Record<string, any>;
  const op = r.auditOpinion ?? {};
  const types: AuditOpinion[] = ['unqualified', 'qualified', 'adverse', 'disclaimer', 'unknown'];
  base.auditOpinion = {
    type: types.includes(op.type) ? op.type : 'unknown',
    emphasisOfMatter: typeof op.emphasisOfMatter === 'boolean' ? op.emphasisOfMatter : null,
    page: Number.isInteger(op.page) ? op.page : null,
    quote: typeof op.quote === 'string' ? op.quote : '',
  };
  for (const k of AMOUNT_KEYS) {
    const v = r[k] ?? {};
    const str = (x: unknown) => (typeof x === 'string' && x.trim() ? x : typeof x === 'number' ? String(x) : null);
    base[k] = { current: str(v.current), prior: str(v.prior), page: Number.isInteger(v.page) ? v.page : null, quote: typeof v.quote === 'string' ? v.quote : '' };
  }
  return base;
}

// ---------------------------------------------------------------------------------------------
// Flags computed in code
// ---------------------------------------------------------------------------------------------

export interface RedFlag {
  id: string;
  name: string;
  formula: string;
  value: number | null;
  unit: '%' | 'pp' | 'opinion';
  tone: ScoreTone;
  label: string;
  /** Regulation or heuristic behind the threshold. */
  basis: string;
  /** Where the inputs come from, e.g. "Thuyết minh tr. 42". */
  evidence: string[];
  missing: string[];
  /** A footnote amount contradicts the statements (e.g. related-party receivables above total receivables). */
  inconsistency?: string;
  blocked?: boolean;
}

/**
 * Screening heuristics with no regulatory source. Kept in one place so they are easy to show,
 * discuss and change. They only ever raise "watch".
 */
export const HEURISTICS = {
  /** Related-party receivables above this share of total assets deserve a read of who and why. */
  relatedPartyReceivablesShare: 0.1,
  /** Revenue from related parties above this share: the customer base is concentrated in the group. */
  relatedPartyRevenueShare: 0.2,
  /** Other receivables growing this much faster than revenue (percentage points). */
  otherReceivablesExcessGrowth: 0.1,
};

/**
 * Circular 96/2020/TT-BTC, Article 14(4)(c): a listed company must explain when profit after tax
 * differs by 5% or more before vs after audit or review, or turns from loss to profit or back.
 */
export const AUDIT_PROFIT_GAP_THRESHOLD = 0.05;

const pctFmt = (x: number) => `${(x * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;

export interface FlagInputs {
  facts: FootnoteFacts;
  /** Profit after tax before audit, as printed in the company's own (unaudited) report, same unit. */
  preAuditNpat?: string | null;
  checks?: CheckResult[];
}

export function computeRedFlags(fs: FinancialStatements, { facts, preAuditNpat, checks = [] }: FlagInputs): RedFlag[] {
  const blocked = checks.some((c) => c.status === 'fail');
  const line = (stmt: 'bs' | 'is', code: string, i: 0 | 1 = 0): number | null => {
    const s = stmt === 'bs' ? fs.balanceSheet : fs.incomeStatement;
    const v = s?.items[code]?.values[i];
    return typeof v === 'number' ? v : null;
  };
  const amt = (k: AmountKey, i: 0 | 1 = 0) => parseVNNumber(i === 0 ? facts[k].current : facts[k].prior);
  const ev = (k: AmountKey) => (facts[k].page ? [`Thuyết minh tr. ${facts[k].page}${facts[k].quote ? `: “${facts[k].quote}”` : ''}`] : []);
  const div = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : a / b);
  const out: RedFlag[] = [];

  // 1. Audit opinion: does not depend on the statements, so it is never blocked.
  {
    const op = facts.auditOpinion;
    const name: Record<AuditOpinion, string> = {
      unqualified: 'Chấp nhận toàn phần', qualified: 'Ngoại trừ', adverse: 'Trái ngược', disclaimer: 'Từ chối đưa ra ý kiến', unknown: 'Không tìm thấy',
    };
    const modified = op.type === 'qualified' || op.type === 'adverse' || op.type === 'disclaimer';
    out.push({
      id: 'audit_opinion',
      name: 'Ý kiến kiểm toán',
      formula: 'Loại ý kiến trên Báo cáo kiểm toán độc lập',
      value: null,
      unit: 'opinion',
      tone: op.type === 'unknown' ? 'na' : modified ? 'bad' : op.emphasisOfMatter ? 'watch' : 'good',
      label: `${name[op.type]}${op.emphasisOfMatter ? ', có đoạn Vấn đề cần nhấn mạnh' : ''}`,
      basis: 'Chuẩn mực kiểm toán VSA 705 (ý kiến không phải chấp nhận toàn phần) và VSA 706 (đoạn Vấn đề cần nhấn mạnh).',
      evidence: op.page ? [`Báo cáo kiểm toán tr. ${op.page}${op.quote ? `: “${op.quote}”` : ''}`] : [],
      missing: op.type === 'unknown' ? ['Báo cáo kiểm toán độc lập'] : [],
    });
  }

  // 2. Profit after tax before vs after audit (needs the company's own pre-audit figure).
  {
    const post = line('is', '60');
    const pre = parseVNNumber(preAuditNpat ?? null);
    const gap = pre === null || post === null || pre === 0 ? null : (post - pre) / Math.abs(pre);
    const flip = pre !== null && post !== null && Math.sign(pre) !== Math.sign(post) && pre !== 0 && post !== 0;
    const missing = [...(pre === null ? ['LNST trước kiểm toán (nhập tay từ BCTC tự lập)'] : []), ...(post === null ? ['KQKD 60'] : [])];
    out.push({
      id: 'audit_profit_gap',
      name: 'Chênh lệch LNST trước và sau kiểm toán',
      formula: '(KQKD 60 sau kiểm toán − LNST trước kiểm toán) / |LNST trước kiểm toán|',
      value: gap,
      unit: '%',
      tone: gap === null && !flip ? 'na' : flip || Math.abs(gap!) >= AUDIT_PROFIT_GAP_THRESHOLD ? 'bad' : 'good',
      label: gap === null && !flip ? 'Thiếu số liệu' : flip ? 'Đổi chiều lãi/lỗ sau kiểm toán' : Math.abs(gap!) >= AUDIT_PROFIT_GAP_THRESHOLD ? `Lệch từ ${pctFmt(AUDIT_PROFIT_GAP_THRESHOLD)} trở lên` : `Lệch dưới ${pctFmt(AUDIT_PROFIT_GAP_THRESHOLD)}`,
      basis: 'Thông tư 96/2020/TT-BTC, Điều 14 khoản 4 điểm c: phải giải trình khi LNST trước và sau kiểm toán chênh từ 5% trở lên hoặc đổi chiều lãi/lỗ.',
      evidence: pre !== null ? ['LNST trước kiểm toán: người dùng nhập'] : [],
      missing,
    });
  }

  // 3. Related-party receivables / total assets, cross-checked against total receivables.
  {
    const rp = amt('relatedPartyReceivables');
    const ta = line('bs', '270');
    const totalRec = (line('bs', '130') ?? 0) + (line('bs', '210') ?? 0);
    const inconsistent = rp !== null && line('bs', '130') !== null && rp > totalRec
      ? `Số dư phải thu bên liên quan (${rp.toLocaleString('vi-VN')}) lớn hơn tổng phải thu CĐKT 130 + 210 (${totalRec.toLocaleString('vi-VN')}): kiểm tra lại số trích xuất hoặc đơn vị.`
      : undefined;
    const v = inconsistent ? null : div(rp, ta);
    out.push({
      id: 'rp_receivables_share',
      name: 'Phải thu bên liên quan / Tổng tài sản',
      formula: 'Số dư phải thu bên liên quan (thuyết minh) / CĐKT 270',
      value: v,
      unit: '%',
      tone: v === null ? 'na' : v > HEURISTICS.relatedPartyReceivablesShare ? 'watch' : 'good',
      label: v === null ? (inconsistent ? 'Số liệu mâu thuẫn' : 'Thiếu số liệu') : v > HEURISTICS.relatedPartyReceivablesShare ? 'Tỷ trọng lớn, đọc kỹ đối tượng và điều khoản' : 'Thấp',
      basis: `VAS 26 yêu cầu trình bày giao dịch, số dư với bên liên quan. Ngưỡng ${pctFmt(HEURISTICS.relatedPartyReceivablesShare)} tổng tài sản là ngưỡng sàng lọc do app đặt, không phải quy định.`,
      evidence: ev('relatedPartyReceivables'),
      missing: [...(rp === null ? ['Thuyết minh: phải thu bên liên quan'] : []), ...(ta === null ? ['CĐKT 270'] : [])],
      inconsistency: inconsistent,
    });
  }

  // 4. Revenue from related parties / net revenue.
  {
    const rp = amt('relatedPartyRevenue');
    const gross = line('is', '01');
    const net = line('is', '10');
    const inconsistent = rp !== null && gross !== null && rp > gross
      ? `Doanh thu bán cho bên liên quan (${rp.toLocaleString('vi-VN')}) lớn hơn tổng doanh thu KQKD 01 (${gross.toLocaleString('vi-VN')}).`
      : undefined;
    const v = inconsistent ? null : div(rp, net);
    out.push({
      id: 'rp_revenue_share',
      name: 'Doanh thu từ bên liên quan / Doanh thu thuần',
      formula: 'Doanh thu bán cho bên liên quan (thuyết minh) / KQKD 10',
      value: v,
      unit: '%',
      tone: v === null ? 'na' : v > HEURISTICS.relatedPartyRevenueShare ? 'watch' : 'good',
      label: v === null ? (inconsistent ? 'Số liệu mâu thuẫn' : 'Thiếu số liệu') : v > HEURISTICS.relatedPartyRevenueShare ? 'Phụ thuộc vào khách hàng trong nhóm' : 'Thấp',
      basis: `VAS 26. Ngưỡng ${pctFmt(HEURISTICS.relatedPartyRevenueShare)} doanh thu là ngưỡng sàng lọc do app đặt, không phải quy định.`,
      evidence: ev('relatedPartyRevenue'),
      missing: [...(rp === null ? ['Thuyết minh: doanh thu bên liên quan'] : []), ...(net === null ? ['KQKD 10'] : [])],
      inconsistency: inconsistent,
    });
  }

  // 5. Other receivables (136 + 216) growth vs revenue growth; staff advances shown as evidence.
  {
    const or = (i: 0 | 1) => {
      const a = line('bs', '136', i);
      const b = line('bs', '216', i);
      return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
    };
    const gOr = div(or(0), or(1));
    const gRev = div(line('is', '10', 0), line('is', '10', 1));
    const v = gOr === null || gRev === null ? null : gOr - 1 - (gRev - 1);
    const adv = [amt('staffAdvances', 0), amt('staffAdvances', 1)];
    const inconsistent = adv[0] !== null && or(0) !== null && adv[0] > (or(0) as number)
      ? `Tạm ứng (${adv[0].toLocaleString('vi-VN')}) lớn hơn phải thu khác CĐKT 136 + 216 (${(or(0) as number).toLocaleString('vi-VN')}).`
      : undefined;
    const advNote = adv[0] !== null && adv[1] !== null && adv[1] !== 0 ? `Tạm ứng ${adv[0] >= adv[1] ? 'tăng' : 'giảm'} ${pctFmt(Math.abs(adv[0] / adv[1] - 1))} trong kỳ.` : null;
    out.push({
      id: 'other_receivables_growth',
      name: 'Tăng trưởng phải thu khác trừ tăng trưởng doanh thu',
      formula: '((136 + 216)ₜ / (136 + 216)ₜ₋₁ − 1) − (10ₜ / 10ₜ₋₁ − 1)',
      value: v,
      unit: 'pp',
      tone: v === null ? 'na' : v > HEURISTICS.otherReceivablesExcessGrowth ? 'watch' : 'good',
      label: v === null ? 'Thiếu số liệu' : `${v > HEURISTICS.otherReceivablesExcessGrowth ? 'Phải thu khác tăng nhanh hơn doanh thu' : 'Bình thường'}${advNote ? `. ${advNote}` : ''}`,
      basis: `Phải thu khác và tạm ứng là nơi thường ghi nhận khoản chuyển tiền cho cá nhân, bên liên quan ở doanh nghiệp Việt Nam. Ngưỡng ${Math.round(HEURISTICS.otherReceivablesExcessGrowth * 100)} điểm % là ngưỡng sàng lọc do app đặt.`,
      evidence: ['CĐKT 136, 216; KQKD 10', ...ev('staffAdvances')],
      missing: [...(or(0) === null || or(1) === null ? ['CĐKT 136/216 (hai kỳ)'] : []), ...(gRev === null ? ['KQKD 10 (hai kỳ)'] : [])],
      inconsistency: inconsistent,
    });
  }

  // 6. Pledged assets / total assets: information for collateral appraisal, not a red flag in itself.
  {
    const p = amt('pledgedAssets');
    const ta = line('bs', '270');
    const inconsistent = p !== null && ta !== null && p > ta ? `Tài sản thế chấp (${p.toLocaleString('vi-VN')}) lớn hơn tổng tài sản CĐKT 270.` : undefined;
    const v = inconsistent ? null : div(p, ta);
    out.push({
      id: 'pledged_assets_share',
      name: 'Tài sản đã thế chấp / Tổng tài sản',
      formula: 'Tài sản thế chấp, cầm cố (thuyết minh) / CĐKT 270',
      value: v,
      unit: '%',
      tone: 'na',
      label: v === null ? (inconsistent ? 'Số liệu mâu thuẫn' : 'Thiếu số liệu') : 'Thông tin cho thẩm định tài sản bảo đảm: phần này không còn dùng để bảo đảm khoản vay mới',
      basis: 'Thuyết minh vay và nợ thuê tài chính. Không có ngưỡng: thế chấp là bình thường với doanh nghiệp đi vay.',
      evidence: ev('pledgedAssets'),
      missing: [...(p === null ? ['Thuyết minh: tài sản thế chấp'] : []), ...(ta === null ? ['CĐKT 270'] : [])],
      inconsistency: inconsistent,
    });
  }

  // 7. Guarantees given for others / equity: off-balance-sheet contingent liability.
  {
    const g = amt('guaranteesForOthers');
    const eq = line('bs', '400');
    const v = div(g, eq);
    out.push({
      id: 'guarantees_to_equity',
      name: 'Bảo lãnh cho bên khác / Vốn chủ sở hữu',
      formula: 'Giá trị bảo lãnh cho nghĩa vụ của bên khác (thuyết minh) / CĐKT 400',
      value: v,
      unit: '%',
      tone: v === null ? 'na' : v > 0 ? 'watch' : 'good',
      label: v === null ? 'Thiếu số liệu' : v > 0 ? 'Có nghĩa vụ tiềm tàng ngoài bảng' : 'Không có bảo lãnh cho bên khác',
      basis: 'VAS 18 (các khoản dự phòng, tài sản và nợ tiềm tàng). Bảo lãnh không nằm trên CĐKT nhưng có thể thành nợ thật khi bên được bảo lãnh vỡ nợ.',
      evidence: ev('guaranteesForOthers'),
      missing: [...(g === null ? ['Thuyết minh: bảo lãnh'] : []), ...(eq === null ? ['CĐKT 400'] : [])],
    });
  }

  if (!blocked) return out;
  return out.map((f) =>
    f.id === 'audit_opinion'
      ? f
      : { ...f, value: null, tone: 'na', blocked: true, label: 'Chưa tính: đẳng thức kế toán không khớp' },
  );
}

export function formatFlagValue(f: RedFlag): string {
  if (f.unit === 'opinion') return f.label;
  if (f.value === null) return 'N/A';
  if (f.unit === 'pp') return `${f.value >= 0 ? '+' : '−'}${Math.abs(f.value * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} điểm %`;
  return pctFmt(f.value);
}
