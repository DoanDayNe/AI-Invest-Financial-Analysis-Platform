/**
 * Credit and forensic scores, computed in code from VAS line codes (design rule 1).
 *
 * Every score needs both columns of the report (current and prior year), so it is
 * produced for the current period only. A missing input returns null with the list
 * of missing lines; nothing is estimated (design rule 5).
 *
 * Line-code conventions (Circular 200/2014/TT-BTC; consolidated: 202/2014):
 *   Sales = IS 10 (net revenue), COGS = IS 11, SG&A = IS 25 + IS 26, PBT = IS 50,
 *   interest expense = IS 23, net income = IS 60, D&A = CF 02 (indirect method),
 *   CFO = CF 20, interest paid = CF 14, tax paid = CF 15, principal repaid = CF 34.
 */
import type { CheckResult } from './checks';
import type { FinancialStatements, PeriodKey } from './types';
import { PERIOD_INDEX } from './types';

export type ScoreTone = 'good' | 'watch' | 'bad' | 'na';
export type ScoreGroup = 'Tín dụng' | 'Phát hiện rủi ro kế toán (forensic)';

export interface ScoreComponent {
  name: string;
  formula: string;
  value: number | null;
}

export interface ScoreResult {
  id: string;
  group: ScoreGroup;
  name: string;
  formula: string;
  /** Academic or regulatory source of the formula and the cut-offs. */
  source: string;
  value: number | null;
  unit: 'score' | 'x' | '%';
  zone: { label: string; tone: ScoreTone };
  components: ScoreComponent[];
  /** Lines that were missing; non-empty means `value` is null. */
  missing: string[];
  note?: string;
  /**
   * Composite score shown for reference only: its published cut-offs were estimated on US
   * samples and no Vietnamese study has validated them against real defaults or restatements,
   * so the app gives no verdict for it. Studies on Vietnamese listed firms report accuracy close to
   * chance for the original cut-offs; recalibrating them needs a default dataset we do not have.
   */
  indicative?: boolean;
  /** True when an accounting identity failed: the score is withheld, not computed on bad data. */
  blocked?: boolean;
}

/** Zone for composite scores whose cut-offs are not validated in Vietnam. */
const INDICATIVE_ZONE: ScoreResult['zone'] = { label: 'Chỉ để tham khảo', tone: 'na' };
const INDICATIVE_NOTE =
  'Ngưỡng gốc được ước lượng trên mẫu doanh nghiệp Mỹ và chưa có nghiên cứu nào kiểm chứng tại Việt Nam, nên app không đưa ra kết luận từ điểm này.';

type Stmt = 'bs' | 'is' | 'cf';

class Reader {
  missing = new Set<string>();
  constructor(private fs: FinancialStatements) {}

  get(stmt: Stmt, code: string, period: PeriodKey = 'current'): number | null {
    // CF 02 is depreciation only under the indirect method (B03-DN). Under the direct method the
    // same code is cash paid to suppliers, so reading it as D&A would be silently wrong.
    if (stmt === 'cf' && code === '02' && this.fs.cashFlowMethod !== 'indirect') {
      this.missing.add('LCTT 02 khấu hao (chỉ có ở LCTT gián tiếp)');
      return null;
    }
    const s = stmt === 'bs' ? this.fs.balanceSheet : stmt === 'is' ? this.fs.incomeStatement : this.fs.cashFlow;
    const v = s?.items[code]?.values[PERIOD_INDEX[period]];
    if (typeof v === 'number') return v;
    this.missing.add(`${stmt === 'bs' ? 'CĐKT' : stmt === 'is' ? 'KQKD' : 'LCTT'} ${code}${period === 'prior' ? ' (kỳ trước)' : ''}`);
    return null;
  }

  /** Optional line: absent means the company does not report it, so it counts as 0. */
  opt(stmt: Stmt, code: string, period: PeriodKey = 'current'): number {
    const s = stmt === 'bs' ? this.fs.balanceSheet : stmt === 'is' ? this.fs.incomeStatement : this.fs.cashFlow;
    const v = s?.items[code]?.values[PERIOD_INDEX[period]];
    return typeof v === 'number' ? v : 0;
  }
}

const div = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : a / b);
const add = (...xs: (number | null)[]) => (xs.some((x) => x === null) ? null : (xs as number[]).reduce((s, x) => s + x, 0));
const sub = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);

function finish(base: Omit<ScoreResult, 'missing' | 'zone'>, r: Reader, zone: (v: number) => ScoreResult['zone']): ScoreResult {
  const missing = [...r.missing];
  const value = missing.length || base.value === null || !Number.isFinite(base.value) ? null : base.value;
  return {
    ...base,
    value,
    missing,
    zone: value === null ? { label: 'Thiếu số liệu', tone: 'na' } : zone(value),
  };
}

/**
 * Altman Z''-score for non-manufacturers and emerging markets.
 * Altman, Hartzell & Peck (1995); Altman (2000), "Predicting Financial Distress of Companies".
 * Z'' = 6.56 X1 + 3.26 X2 + 6.72 X3 + 1.05 X4; safe > 2.60, grey 1.10 to 2.60, distress < 1.10.
 * Retained earnings uses VAS 421 (undistributed profit after tax). Development funds (418) are
 * appropriated retained earnings but are left out to stay conservative.
 */
function altmanZ2(fs: FinancialStatements): ScoreResult {
  const r = new Reader(fs);
  const ta = r.get('bs', '270');
  const x1 = div(sub(r.get('bs', '100'), r.get('bs', '310')), ta);
  const x2 = div(r.get('bs', '421'), ta);
  const x3 = div(add(r.get('is', '50'), r.opt('is', '23')), ta);
  const x4 = div(r.get('bs', '400'), r.get('bs', '300'));
  const value = x1 === null || x2 === null || x3 === null || x4 === null ? null : 6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4;
  return finish(
    {
      id: 'altman_z2', group: 'Tín dụng', name: "Altman Z''-score (thị trường mới nổi)",
      formula: "Z'' = 6,56·X1 + 3,26·X2 + 6,72·X3 + 1,05·X4",
      source: 'Altman, Hartzell & Peck (1995); Altman (2000). Ngưỡng gốc (mẫu Mỹ): > 2,60 an toàn; < 1,10 nguy cơ kiệt quệ.',
      value, unit: 'score', indicative: true, note: INDICATIVE_NOTE,
      components: [
        { name: 'X1 Vốn lưu động / Tổng tài sản', formula: '(100 − 310) / 270', value: x1 },
        { name: 'X2 LNST chưa phân phối / Tổng tài sản', formula: '421 / 270', value: x2 },
        { name: 'X3 EBIT / Tổng tài sản', formula: '(KQKD 50 + 23) / 270', value: x3 },
        { name: 'X4 Vốn chủ sở hữu / Nợ phải trả', formula: '400 / 300', value: x4 },
      ],
    },
    r,
    () => INDICATIVE_ZONE,
  );
}

/**
 * Cash-based debt service coverage ratio, as banks use it for repayment capacity.
 * DSCR = (EBITDA − income tax paid) / (interest paid + principal repaid), all from the year's
 * statements. Below 1.0x the year's operating cash did not cover debt service; 1.2x to 1.3x is a
 * common covenant floor in project and corporate lending.
 * Caveat: CF 34 includes rolled-over short-term working-capital loans, which overstates debt
 * service and understates DSCR for companies that refinance revolving facilities.
 */
function dscr(fs: FinancialStatements): ScoreResult {
  const r = new Reader(fs);
  const ebitda = add(r.get('is', '50'), r.opt('is', '23'), r.get('cf', '02'));
  const taxPaid = Math.abs(r.opt('cf', '15'));
  const interestPaid = Math.abs(r.opt('cf', '14'));
  const principal = Math.abs(r.opt('cf', '34'));
  const service = interestPaid + principal;
  const value = ebitda === null ? null : service === 0 ? null : (ebitda - taxPaid) / service;
  const res = finish(
    {
      id: 'dscr', group: 'Tín dụng', name: 'Hệ số khả năng trả nợ (DSCR)',
      formula: '(EBITDA − thuế TNDN đã nộp LCTT 15) / (lãi vay đã trả LCTT 14 + tiền trả nợ gốc LCTT 34)',
      source: 'Thông lệ thẩm định tín dụng doanh nghiệp. Mốc: < 1,0x không đủ trả nợ từ dòng tiền năm; 1,2–1,3x thường là ngưỡng cam kết tối thiểu.',
      value, unit: 'x',
      components: [
        { name: 'EBITDA', formula: 'KQKD 50 + KQKD 23 + LCTT 02', value: ebitda },
        { name: 'Thuế TNDN đã nộp', formula: '|LCTT 15|', value: taxPaid },
        { name: 'Nghĩa vụ nợ (lãi + gốc)', formula: '|LCTT 14| + |LCTT 34|', value: service },
      ],
      note: service === 0 ? 'Không có lãi vay hay nợ gốc phải trả trong kỳ: DSCR không áp dụng.' : 'LCTT 34 gồm cả khoản vay ngắn hạn quay vòng, nên DSCR có thể bị đánh giá thấp.',
    },
    r,
    (v) => (v >= 1.25 ? { label: 'Đủ khả năng trả nợ', tone: 'good' } : v >= 1 ? { label: 'Sát ngưỡng', tone: 'watch' } : { label: 'Không đủ trả nợ từ dòng tiền năm', tone: 'bad' }),
  );
  return res;
}

/**
 * Beneish (1999) 8-variable M-score, "The Detection of Earnings Manipulation".
 * M = −4.84 + 0.920 DSRI + 0.528 GMI + 0.404 AQI + 0.892 SGI + 0.115 DEPI − 0.172 SGAI
 *     + 4.679 TATA − 0.327 LVGI. M > −1.78 flags a likely manipulator (Beneish 1999 cut-off).
 * Mapping: receivables = 131, current assets = 100, PP&E (net) = 221 + 224 + 227,
 * securities = 250, current liabilities = 310, long-term debt = 338.
 */
function beneish(fs: FinancialStatements): ScoreResult {
  const r = new Reader(fs);
  const g = (s: Stmt, c: string, p: PeriodKey) => r.get(s, c, p);
  const ppe = (p: PeriodKey) => add(g('bs', '221', p), r.opt('bs', '224', p), r.opt('bs', '227', p));
  const sales = (p: PeriodKey) => g('is', '10', p);
  const ta = (p: PeriodKey) => g('bs', '270', p);

  const dsri = div(div(g('bs', '131', 'current'), sales('current')), div(g('bs', '131', 'prior'), sales('prior')));
  const gm = (p: PeriodKey) => div(sub(sales(p), g('is', '11', p)), sales(p));
  const gmi = div(gm('prior'), gm('current'));
  const softAssets = (p: PeriodKey) => {
    const hard = add(g('bs', '100', p), ppe(p), r.opt('bs', '250', p));
    return hard === null || ta(p) === null ? null : 1 - hard / (ta(p) as number);
  };
  const aqi = div(softAssets('current'), softAssets('prior'));
  const sgi = div(sales('current'), sales('prior'));
  const depRate = (p: PeriodKey) => {
    const d = g('cf', '02', p);
    const pp = ppe(p);
    return d === null || pp === null ? null : div(d, d + pp);
  };
  const depi = div(depRate('prior'), depRate('current'));
  const sga = (p: PeriodKey) => div(add(g('is', '25', p), g('is', '26', p)), sales(p));
  const sgai = div(sga('current'), sga('prior'));
  const lev = (p: PeriodKey) => div(add(g('bs', '310', p), r.opt('bs', '338', p)), ta(p));
  const lvgi = div(lev('current'), lev('prior'));
  const tata = div(sub(g('is', '60', 'current'), g('cf', '20', 'current')), ta('current'));

  const parts = [dsri, gmi, aqi, sgi, depi, sgai, tata, lvgi];
  const value = parts.some((x) => x === null)
    ? null
    : -4.84 + 0.92 * dsri! + 0.528 * gmi! + 0.404 * aqi! + 0.892 * sgi! + 0.115 * depi! - 0.172 * sgai! + 4.679 * tata! - 0.327 * lvgi!;
  return finish(
    {
      id: 'beneish_m', group: 'Phát hiện rủi ro kế toán (forensic)', name: 'Beneish M-score (8 biến)',
      formula: 'M = −4,84 + 0,920·DSRI + 0,528·GMI + 0,404·AQI + 0,892·SGI + 0,115·DEPI − 0,172·SGAI + 4,679·TATA − 0,327·LVGI',
      source: 'Beneish (1999), Financial Analysts Journal. Ngưỡng gốc (mẫu Mỹ): M > −1,78 là dấu hiệu điều chỉnh lợi nhuận. Đây là sàng lọc thống kê, không phải kết luận gian lận.',
      value, unit: 'score', indicative: true, note: INDICATIVE_NOTE,
      components: [
        { name: 'DSRI Chỉ số phải thu / doanh thu', formula: '(131/10)ₜ ÷ (131/10)ₜ₋₁', value: dsri },
        { name: 'GMI Chỉ số biên lợi nhuận gộp', formula: 'Biên gộpₜ₋₁ ÷ Biên gộpₜ', value: gmi },
        { name: 'AQI Chất lượng tài sản', formula: '[1 − (100 + TSCĐ + 250)/270]ₜ ÷ [...]ₜ₋₁', value: aqi },
        { name: 'SGI Tăng trưởng doanh thu', formula: '10ₜ ÷ 10ₜ₋₁', value: sgi },
        { name: 'DEPI Tốc độ khấu hao', formula: '[02/(02 + TSCĐ)]ₜ₋₁ ÷ [...]ₜ', value: depi },
        { name: 'SGAI Chi phí bán hàng & QLDN / doanh thu', formula: '[(25 + 26)/10]ₜ ÷ [...]ₜ₋₁', value: sgai },
        { name: 'TATA Dồn tích / Tổng tài sản', formula: '(KQKD 60 − LCTT 20) / 270', value: tata },
        { name: 'LVGI Đòn bẩy', formula: '[(310 + 338)/270]ₜ ÷ [...]ₜ₋₁', value: lvgi },
      ],
    },
    r,
    () => INDICATIVE_ZONE,
  );
}

/**
 * Accruals ratio, cash-flow version: (net income − CFO) / average total assets.
 * Sloan (1996): firms with high accruals have lower earnings persistence. The cash-flow measure
 * follows Hribar & Collins (2002). The ±10% bands are a common screening heuristic, not a rule.
 */
function sloan(fs: FinancialStatements): ScoreResult {
  const r = new Reader(fs);
  const avgTa = add(r.get('bs', '270', 'current'), r.get('bs', '270', 'prior'));
  const value = div(sub(r.get('is', '60'), r.get('cf', '20')), avgTa === null ? null : avgTa / 2);
  return finish(
    {
      id: 'sloan_accruals', group: 'Phát hiện rủi ro kế toán (forensic)', name: 'Tỷ lệ dồn tích (Sloan)',
      formula: '(LNST KQKD 60 − LCTT HĐKD 20) / Tổng tài sản bình quân (270)',
      source: 'Sloan (1996), The Accounting Review; Hribar & Collins (2002). Ngưỡng sàng lọc tham khảo: > 10% cần soát xét.',
      value, unit: '%',
      components: [],
    },
    r,
    (v) => (v > 0.1 ? { label: 'Lợi nhuận phụ thuộc nhiều vào dồn tích', tone: 'bad' } : v > 0.05 ? { label: 'Theo dõi', tone: 'watch' } : { label: 'Lợi nhuận được dòng tiền hậu thuẫn', tone: 'good' }),
  );
}

/** Receivables growing much faster than sales is a classic revenue-quality flag (Beneish's DSRI idea). */
function receivablesVsSales(fs: FinancialStatements): ScoreResult {
  const r = new Reader(fs);
  const ar = div(r.get('bs', '131', 'current'), r.get('bs', '131', 'prior'));
  const s = div(r.get('is', '10', 'current'), r.get('is', '10', 'prior'));
  const value = ar === null || s === null ? null : ar - 1 - (s - 1);
  return finish(
    {
      id: 'ar_vs_sales', group: 'Phát hiện rủi ro kế toán (forensic)', name: 'Tăng trưởng phải thu khách hàng trừ tăng trưởng doanh thu',
      formula: '(131ₜ/131ₜ₋₁ − 1) − (10ₜ/10ₜ₋₁ − 1)',
      source: 'Heuristic sàng lọc chất lượng doanh thu, cùng ý tưởng với DSRI của Beneish (1999). Ngưỡng tham khảo: > 10 điểm % cần giải thích.',
      value, unit: '%',
      components: [
        { name: 'Tăng trưởng phải thu khách hàng (131)', formula: '131ₜ/131ₜ₋₁ − 1', value: ar === null ? null : ar - 1 },
        { name: 'Tăng trưởng doanh thu thuần (10)', formula: '10ₜ/10ₜ₋₁ − 1', value: s === null ? null : s - 1 },
      ],
    },
    r,
    (v) => (v > 0.1 ? { label: 'Phải thu tăng nhanh hơn doanh thu', tone: 'bad' } : v > 0 ? { label: 'Theo dõi', tone: 'watch' } : { label: 'Bình thường', tone: 'good' }),
  );
}

/**
 * Share of "other receivables" (136 + 216) and construction in progress (240) in total assets.
 * In Vietnamese listed companies these two lines are where related-party lending and capitalised
 * costs tend to sit, so a large or rising share deserves a read of the notes. Bands are heuristics.
 */
function softAssetShare(fs: FinancialStatements, id: string, name: string, codes: string[], formula: string): ScoreResult {
  const r = new Reader(fs);
  const ta = r.get('bs', '270');
  const part = codes.reduce((s, c) => s + r.opt('bs', c), 0);
  const value = div(part, ta);
  return finish(
    {
      id, group: 'Phát hiện rủi ro kế toán (forensic)', name, formula,
      source: 'Heuristic phân tích BCTC Việt Nam. Ngưỡng tham khảo: > 10% tổng tài sản nên đọc thuyết minh để xác định đối tượng và bản chất.',
      value, unit: '%', components: [],
    },
    r,
    (v) => (v > 0.1 ? { label: 'Tỷ trọng lớn, cần đọc thuyết minh', tone: 'bad' } : v > 0.05 ? { label: 'Theo dõi', tone: 'watch' } : { label: 'Thấp', tone: 'good' }),
  );
}

/**
 * Pass the identity-check results: if any check failed, every score is withheld, because a score
 * built on a misread line looks precise and is wrong (design rule 3).
 */
export function computeScores(fs: FinancialStatements, checks: CheckResult[] = []): ScoreResult[] {
  const failed = checks.filter((c) => c.status === 'fail');
  const all = [
    altmanZ2(fs),
    dscr(fs),
    beneish(fs),
    sloan(fs),
    receivablesVsSales(fs),
    softAssetShare(fs, 'other_receivables_share', 'Phải thu khác / Tổng tài sản', ['136', '216'], '(136 + 216) / 270'),
    softAssetShare(fs, 'cip_share', 'Xây dựng cơ bản dở dang / Tổng tài sản', ['240'], '240 / 270'),
  ];
  if (!failed.length) return all;
  return all.map((sc) => ({
    ...sc,
    value: null,
    components: sc.components.map((c) => ({ ...c, value: null })),
    missing: [],
    blocked: true,
    zone: { label: 'Chưa tính: số liệu chưa khớp', tone: 'na' },
    note: `${failed.length} đẳng thức kế toán không khớp (ví dụ ${failed[0].id}). Sửa các dòng tô đỏ để tính điểm.`,
  }));
}
