/**
 * Accounting identity checks for VAS statements.
 *
 * Every extraction runs through these before any ratio is trusted. Each
 * identity comes from the line-code formulas printed on the official forms
 * B01-DN, B02-DN and B03-DN (Circular 200/2014/TT-BTC; consolidated forms
 * under Circular 202/2014/TT-BTC add line 24 on the income statement).
 * A failed check names the exact line that does not reconcile and, where the
 * gap matches a single component, the line that most likely caused it.
 */
import type { FinancialStatements, PeriodKey, Statement } from './types';
import { PERIOD_INDEX } from './types';

type StmtKey = 'bs' | 'is' | 'cf';

interface Ref {
  stmt: StmtKey;
  code: string;
  /** Read this period instead of the one being checked (for cross-period links). */
  period?: PeriodKey;
}

interface Term extends Ref {
  sign: 1 | -1;
  /** A code outside the standard form that some reports add; not reported as "assumed zero" when absent. */
  optional?: boolean;
}

interface Identity {
  id: string;
  description: string;
  target: Ref;
  terms: Term[];
  /** Periods to evaluate. Defaults to both. */
  periods?: PeriodKey[];
  /** Sub-total of detail lines; skipped when the extraction holds none of its components. */
  detail?: boolean;
  /** Only run when the cash flow statement uses this method. */
  requiresMethod?: 'indirect' | 'direct';
}

export type CheckStatus = 'pass' | 'fail' | 'skipped';

export interface CheckResult {
  id: string;
  description: string;
  formula: string;
  period: PeriodKey;
  status: CheckStatus;
  /** Reported value of the target line. */
  reported?: number;
  /** Value implied by the components. */
  computed?: number;
  /** reported - computed */
  difference?: number;
  target: { stmt: StmtKey; code: string; label?: string; sheetIndex?: number; rowIndex?: number };
  /** Components that were absent and treated as zero. */
  assumedZero: string[];
  /** Most likely cause when the gap matches one component. */
  hint?: string;
  reason?: string;
}

const t = (stmt: StmtKey, code: string, sign: 1 | -1 = 1, period?: PeriodKey): Term => ({ stmt, code, sign, period });
const opt = (stmt: StmtKey, code: string): Term => ({ stmt, code, sign: 1, optional: true });
const r = (stmt: StmtKey, code: string, period?: PeriodKey): Ref => ({ stmt, code, period });

export const IDENTITIES: Identity[] = [
  // Balance sheet (B01-DN)
  { id: 'BS-100', description: 'Tài sản ngắn hạn = tổng các nhóm con', target: r('bs', '100'),
    terms: ['110', '120', '130', '140', '150'].map((c) => t('bs', c)) },
  { id: 'BS-200', description: 'Tài sản dài hạn = tổng các nhóm con', target: r('bs', '200'),
    terms: ['210', '220', '230', '240', '250', '260'].map((c) => t('bs', c)) },
  { id: 'BS-270', description: 'Tổng tài sản = ngắn hạn + dài hạn', target: r('bs', '270'),
    terms: [t('bs', '100'), t('bs', '200')] },
  { id: 'BS-300', description: 'Nợ phải trả = nợ ngắn hạn + nợ dài hạn', target: r('bs', '300'),
    terms: [t('bs', '310'), t('bs', '330')] },
  { id: 'BS-400', description: 'Vốn chủ sở hữu = vốn CSH + nguồn kinh phí', target: r('bs', '400'),
    terms: [t('bs', '410'), t('bs', '430')] },
  { id: 'BS-440', description: 'Tổng nguồn vốn = nợ phải trả + vốn chủ sở hữu', target: r('bs', '440'),
    terms: [t('bs', '300'), t('bs', '400')] },
  { id: 'BS-BAL', description: 'Bảng cân đối phải cân: Tổng tài sản = Tổng nguồn vốn', target: r('bs', '270'),
    terms: [t('bs', '440')] },

  // Balance sheet sub-groups. The top-level identities above cannot see a misread detail line:
  // in the 2026-12-08 model benchmark (bench/README.md) every extraction error was one wrong digit
  // in a detail line such as BS 336 or BS 322. Codes follow form B01-DN (Circular 200/2014/TT-BTC,
  // Appendix 2); 269 (goodwill) and 429 (non-controlling interests) come from Circular 202/2014.
  // Provisions (122, 137, 149, 219, 229, 254 ...) are printed in parentheses, so they are parsed as
  // negative numbers and added with a + sign. Lines a company does not use are treated as zero.
  ...([
    ['110', ['111', '112'], 'Tiền và tương đương tiền'],
    ['120', ['121', '122', '123'], 'Đầu tư tài chính ngắn hạn'],
    ['130', ['131', '132', '133', '134', '135', '136', '137', '139'], 'Phải thu ngắn hạn'],
    ['140', ['141', '149'], 'Hàng tồn kho'],
    ['150', ['151', '152', '153', '154', '155'], 'Tài sản ngắn hạn khác'],
    ['210', ['211', '212', '213', '214', '215', '216', '219'], 'Phải thu dài hạn'],
    ['220', ['221', '224', '227'], 'Tài sản cố định'],
    ['221', ['222', '223'], 'TSCĐ hữu hình = nguyên giá + hao mòn'],
    ['224', ['225', '226'], 'TSCĐ thuê tài chính = nguyên giá + hao mòn'],
    ['227', ['228', '229'], 'TSCĐ vô hình = nguyên giá + hao mòn'],
    ['230', ['231', '232'], 'Bất động sản đầu tư = nguyên giá + hao mòn'],
    ['240', ['241', '242'], 'Tài sản dở dang dài hạn'],
    ['250', ['251', '252', '253', '254', '255'], 'Đầu tư tài chính dài hạn'],
    ['260', ['261', '262', '263', '268', '269'], 'Tài sản dài hạn khác'],
    ['310', ['311', '312', '313', '314', '315', '316', '317', '318', '319', '320', '321', '322', '323', '324'], 'Nợ ngắn hạn'],
    ['330', ['331', '332', '333', '334', '335', '336', '337', '338', '339', '340', '341', '342', '343'], 'Nợ dài hạn'],
    ['410', ['411', '412', '413', '414', '415', '416', '417', '418', '419', '420', '421', '422', '429'], 'Vốn chủ sở hữu (chi tiết)'],
    ['421', ['421a', '421b'], 'LNST chưa phân phối = lũy kế kỳ trước + kỳ này'],
    ['430', ['431', '432'], 'Nguồn kinh phí và quỹ khác'],
  ] as const).map(([target, children, label]): Identity => ({
    id: `BS-${target}`,
    description: label.includes('=') ? label : `${label} = tổng các dòng chi tiết`,
    target: r('bs', target),
    terms: children.map((c) => t('bs', c)),
    detail: true,
  })),

  // Income statement (B02-DN)
  { id: 'IS-10', description: 'Doanh thu thuần = doanh thu − giảm trừ', target: r('is', '10'),
    terms: [t('is', '01'), t('is', '02', -1)] },
  { id: 'IS-20', description: 'Lợi nhuận gộp = doanh thu thuần − giá vốn', target: r('is', '20'),
    terms: [t('is', '10'), t('is', '11', -1)] },
  { id: 'IS-30', description: 'Lợi nhuận thuần từ HĐKD', target: r('is', '30'),
    terms: [t('is', '20'), t('is', '21'), t('is', '22', -1), t('is', '24'), t('is', '25', -1), t('is', '26', -1)] },
  { id: 'IS-40', description: 'Lợi nhuận khác = thu nhập khác − chi phí khác', target: r('is', '40'),
    terms: [t('is', '31'), t('is', '32', -1)] },
  { id: 'IS-50', description: 'Lợi nhuận trước thuế = LN thuần HĐKD + LN khác', target: r('is', '50'),
    terms: [t('is', '30'), t('is', '40')] },
  { id: 'IS-60', description: 'Lợi nhuận sau thuế = LNTT − thuế hiện hành − thuế hoãn lại', target: r('is', '60'),
    terms: [t('is', '50'), t('is', '51', -1), t('is', '52', -1)] },
  { id: 'IS-61', description: 'LNST = phần của cổ đông công ty mẹ + cổ đông không kiểm soát (BCTC hợp nhất)', target: r('is', '60'),
    terms: [t('is', '61'), t('is', '62')], detail: true },

  // Cash flow statement (B03-DN). Outflows are printed in parentheses and parsed as negatives.
  { id: 'CF-08', description: 'LN từ HĐKD trước thay đổi vốn lưu động = LNTT + các khoản điều chỉnh', target: r('cf', '08'),
    terms: ['01', '02', '03', '04', '05', '06', '07'].map((c) => t('cf', c)), requiresMethod: 'indirect', detail: true },
  { id: 'CF-20', description: 'Lưu chuyển tiền thuần từ HĐKD (gián tiếp)', target: r('cf', '20'),
    terms: ['08', '09', '10', '11', '12', '13', '14', '15', '16', '17'].map((c) => t('cf', c)), requiresMethod: 'indirect', detail: true },
  { id: 'CF-20D', description: 'Lưu chuyển tiền thuần từ HĐKD (trực tiếp)', target: r('cf', '20'),
    terms: ['01', '02', '03', '04', '05', '06', '07'].map((c) => t('cf', c)), requiresMethod: 'direct', detail: true },
  { id: 'CF-30', description: 'Lưu chuyển tiền thuần từ hoạt động đầu tư', target: r('cf', '30'),
    // 28: MWG FY2025 adds "Tiền chi lợi ích cổ đông không kiểm soát" inside investing activities.
    terms: [...['21', '22', '23', '24', '25', '26', '27'].map((c) => t('cf', c)), opt('cf', '28')], detail: true },
  { id: 'CF-40', description: 'Lưu chuyển tiền thuần từ hoạt động tài chính', target: r('cf', '40'),
    terms: ['31', '32', '33', '34', '35', '36'].map((c) => t('cf', c)), detail: true },
  { id: 'CF-50', description: 'Lưu chuyển tiền thuần = HĐKD + HĐĐT + HĐTC', target: r('cf', '50'),
    terms: [t('cf', '20'), t('cf', '30'), t('cf', '40')] },
  { id: 'CF-70', description: 'Tiền cuối kỳ = lưu chuyển thuần + tiền đầu kỳ + chênh lệch tỷ giá', target: r('cf', '70'),
    // 62: VNM FY2025 adds "Chênh lệch quy đổi tiền tệ" (translation of foreign subsidiaries) before 70.
    terms: [t('cf', '50'), t('cf', '60'), t('cf', '61'), opt('cf', '62')] },

  // Links between statements
  { id: 'X-CASH-END', description: 'Tiền cuối kỳ (LCTT) = Tiền và tương đương tiền (CĐKT)', target: r('cf', '70'),
    terms: [t('bs', '110')] },
  { id: 'X-CASH-BEG', description: 'Tiền đầu kỳ (LCTT) = Tiền và tương đương tiền đầu năm (CĐKT)', target: r('cf', '60'),
    terms: [t('bs', '110', 1, 'prior')], periods: ['current'] },
  { id: 'X-PBT', description: 'LNTT trên LCTT gián tiếp = LNTT trên KQKD', target: r('cf', '01'),
    terms: [t('is', '50')], requiresMethod: 'indirect' },
];

const STMT_LABEL: Record<StmtKey, string> = { bs: 'CĐKT', is: 'KQKD', cf: 'LCTT' };

function statementOf(fs: FinancialStatements, key: StmtKey): Statement | undefined {
  return key === 'bs' ? fs.balanceSheet : key === 'is' ? fs.incomeStatement : fs.cashFlow;
}

function readValue(fs: FinancialStatements, ref: Ref, period: PeriodKey): number | null | undefined {
  const item = statementOf(fs, ref.stmt)?.items[ref.code];
  if (!item) return undefined; // line absent
  return item.values[PERIOD_INDEX[ref.period ?? period]] ?? null; // null = line present, no amount
}

export function formatFormula(id: Identity): string {
  const show = (x: Ref) => `${STMT_LABEL[x.stmt]} ${x.code}${x.period === 'prior' ? ' (đầu kỳ)' : ''}`;
  const rhs = id.terms
    .map((x, i) => `${i === 0 ? (x.sign < 0 ? '−' : '') : x.sign < 0 ? ' − ' : ' + '}${show(x)}${x.optional ? ' (nếu có)' : ''}`)
    .join('');
  return `${show(id.target)} = ${rhs}`;
}

/**
 * Rounding tolerance, in the reported unit: one unit per term. VAS statements are rounded line by
 * line in the unit they are reported in (VND, thousand or million VND), so a correct subtotal can
 * differ from the sum of its lines by at most about one unit per line.
 *
 * An earlier version also allowed one part per million of the total. On a real report that is far
 * too loose: PV GAS FY2025 is reported in VND with total assets of 93,568 billion, so 1 ppm let a
 * 93-million-VND misread pass. `magnitude` is kept in the signature for callers but no longer used.
 */
export function tolerance(nTerms: number, _magnitude = 0): number {
  return nTerms;
}

function diagnose(fs: FinancialStatements, identity: Identity, period: PeriodKey, diff: number, tol: number): string | undefined {
  for (const term of identity.terms) {
    const v = readValue(fs, term, period);
    if (typeof v !== 'number' || v === 0) continue;
    const label = statementOf(fs, term.stmt)?.items[term.code]?.label || '';
    const name = `${STMT_LABEL[term.stmt]} ${term.code}${label ? ` (${label})` : ''}`;
    if (Math.abs(Math.abs(diff) - 2 * Math.abs(v)) <= tol) return `Chênh lệch bằng 2 lần ${name}: có thể sai dấu ở dòng này.`;
    if (Math.abs(Math.abs(diff) - Math.abs(v)) <= tol) return `Chênh lệch bằng đúng ${name}: dòng này có thể bị đọc thiếu hoặc cộng trùng.`;
  }
  return undefined;
}

export function runChecks(fs: FinancialStatements): CheckResult[] {
  const results: CheckResult[] = [];

  for (const identity of IDENTITIES) {
    const formula = formatFormula(identity);
    for (const period of identity.periods ?? (['current', 'prior'] as PeriodKey[])) {
      const targetStmt = statementOf(fs, identity.target.stmt);
      const targetItem = targetStmt?.items[identity.target.code];
      const base: CheckResult = {
        id: identity.id,
        description: identity.description,
        formula,
        period,
        status: 'skipped',
        target: {
          stmt: identity.target.stmt,
          code: identity.target.code,
          label: targetItem?.label,
          sheetIndex: targetItem?.sheetIndex,
          rowIndex: targetItem?.rowIndex,
        },
        assumedZero: [],
      };

      if (identity.requiresMethod && fs.cashFlowMethod !== identity.requiresMethod) {
        const method = identity.requiresMethod === 'indirect' ? 'gián tiếp' : 'trực tiếp';
        results.push({ ...base, reason: `Chỉ áp dụng cho LCTT phương pháp ${method}.` });
        continue;
      }
      const reported = readValue(fs, identity.target, period);
      if (typeof reported !== 'number') {
        results.push({ ...base, reason: `Thiếu số liệu dòng ${STMT_LABEL[identity.target.stmt]} ${identity.target.code}.` });
        continue;
      }

      let computed = 0;
      let found = 0;
      const assumedZero: string[] = [];
      for (const term of identity.terms) {
        const v = readValue(fs, term, period);
        if (typeof v === 'number') {
          computed += term.sign * v;
          found++;
        } else if (!term.optional) {
          assumedZero.push(`${STMT_LABEL[term.stmt]} ${term.code}`);
        }
      }
      if (found === 0) {
        results.push({ ...base, reported, reason: 'Không có thành phần nào để đối chiếu.' });
        continue;
      }

      const difference = reported - computed;
      const tol = tolerance(identity.terms.length, Math.max(Math.abs(reported), Math.abs(computed)));
      const pass = Math.abs(difference) <= tol;
      results.push({
        ...base,
        status: pass ? 'pass' : 'fail',
        reported,
        computed,
        difference,
        assumedZero,
        hint: pass ? undefined : diagnose(fs, identity, period, difference, tol),
      });
    }
  }
  return results;
}

export function summarizeChecks(results: CheckResult[]) {
  const pass = results.filter((r) => r.status === 'pass').length;
  const fail = results.filter((r) => r.status === 'fail').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  return { pass, fail, skipped, run: pass + fail };
}
