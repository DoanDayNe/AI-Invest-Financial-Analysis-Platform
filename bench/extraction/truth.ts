/**
 * Ground-truth helpers for the extraction accuracy benchmark.
 *
 * A ground-truth file lists every line that carries a VAS code ("Ma so") on the balance sheet (BS),
 * income statement (IS) and cash flow statement (CF), for both columns, exactly as printed.
 * A line whose code is printed twice (e.g. VNM prints two CF lines under code 02) carries
 * `occurrence: 2`; identity checks use the sum of all lines under one code.
 */
import { readFileSync } from 'node:fs';
import { mapStatements } from '../../src/finance/mapper';
import { runChecks, type CheckResult } from '../../src/finance/checks';
import type { ExtractedData } from '../../src/finance/types';

export type Stmt = 'BS' | 'IS' | 'CF';
export interface TruthLine {
  statement: Stmt;
  code: string;
  occurrence?: number;
  pdf_page: number | string;
  current: number | null;
  prior: number | null;
}
export interface Truth {
  company: string;
  ticker: string;
  industry?: string;
  /** IndustryKey used to build a context-aware prompt (src/finance/industries.ts on the prompt branch). */
  industry_key?: string;
  report: string;
  source_url: string;
  form: string;
  unit: string;
  periods: string[];
  statement_pages: [number, number];
  /**
   * How the report prints signs. MWG prints income-statement expenses in parentheses
   * (e.g. COGS as (124.926...)); the ground truth keeps the printed sign, and identity checks
   * flip these lines to the standard B02-DN convention first.
   */
  presentation?: { is_expenses_in_parentheses?: boolean };
  /** Subtotals that use a code the app's identity list does not know (e.g. MWG CF 28). */
  extra_identities?: { target: string; terms: string[]; note: string }[];
  lines: TruthLine[];
}

/** Income statement lines that B02-DN prints as positive costs. */
export const IS_EXPENSE_CODES = new Set(['02', '11', '22', '23', '25', '26', '32', '51', '52']);

/** Lines in the standard sign convention the app's engine expects. */
export function normalizedLines(t: Truth): TruthLine[] {
  if (!t.presentation?.is_expenses_in_parentheses) return t.lines;
  return t.lines.map((l) =>
    l.statement === 'IS' && IS_EXPENSE_CODES.has(l.code)
      ? { ...l, current: l.current === null ? null : -l.current, prior: l.prior === null ? null : -l.prior }
      : l,
  );
}

/** Checks extra_identities directly on the ground truth; returns failures. */
export function checkExtra(t: Truth): string[] {
  const val = (key: string, i: 0 | 1) =>
    t.lines.filter((l) => `${l.statement}.${l.code}` === key).reduce((s, l) => s + ((i === 0 ? l.current : l.prior) ?? 0), 0);
  const out: string[] = [];
  for (const x of t.extra_identities ?? []) {
    for (const i of [0, 1] as const) {
      const sum = x.terms.reduce((s, k) => s + val(k, i), 0);
      if (Math.abs(sum - val(x.target, i)) > x.terms.length) out.push(`${x.target} [${i ? 'prior' : 'current'}] ${val(x.target, i)} != ${sum}`);
    }
  }
  return out;
}

export const loadTruth = (path: string): Truth => JSON.parse(readFileSync(path, 'utf8'));

/** Key used to match an extracted line to a ground-truth line. */
export const lineKey = (s: Stmt, code: string, occurrence = 1) => `${s}.${code}${occurrence > 1 ? `#${occurrence}` : ''}`;

// Labels the mapper relies on to detect the indirect cash flow method.
const LABELS: Record<string, string> = { 'CF.01': 'Lợi nhuận trước thuế', 'CF.02': 'Khấu hao tài sản cố định' };
const SHEETS: Record<Stmt, string> = {
  BS: 'Bảng cân đối kế toán hợp nhất',
  IS: 'Báo cáo kết quả hoạt động kinh doanh hợp nhất',
  CF: 'Báo cáo lưu chuyển tiền tệ hợp nhất',
};
const fmt = (n: number | null) => (n === null ? '' : n < 0 ? `(${Math.abs(n).toLocaleString('de-DE')})` : n.toLocaleString('de-DE'));

/** Values keyed by Stmt.code (duplicates summed), in the shape the app's engine reads. */
export function toExtracted(lines: { statement: Stmt; code: string; current: number | null; prior: number | null }[], company = ''): ExtractedData {
  const sum = new Map<string, { s: Stmt; code: string; v: [number | null, number | null] }>();
  for (const l of lines) {
    const k = `${l.statement}.${l.code}`;
    const cur = sum.get(k);
    if (!cur) sum.set(k, { s: l.statement, code: l.code, v: [l.current, l.prior] });
    else cur.v = cur.v.map((x, i) => {
      const y = i === 0 ? l.current : l.prior;
      return x === null && y === null ? null : (x ?? 0) + (y ?? 0);
    }) as [number | null, number | null];
  }
  return {
    companyName: company,
    unit: 'VND',
    dynamicSheets: (Object.keys(SHEETS) as Stmt[]).map((s) => ({
      sheetName: SHEETS[s],
      headers: ['Chỉ tiêu', 'Số cuối năm', 'Số đầu năm'],
      rows: [...sum.values()]
        .filter((x) => x.s === s)
        .map((x) => ({ indentLevel: 1, code: x.code, cells: [LABELS[`${s}.${x.code}`] ?? x.code, fmt(x.v[0]), fmt(x.v[1])] })),
    })),
  } as ExtractedData;
}

export function checkLines(lines: Parameters<typeof toExtracted>[0]): CheckResult[] {
  return runChecks(mapStatements(toExtracted(lines)));
}
