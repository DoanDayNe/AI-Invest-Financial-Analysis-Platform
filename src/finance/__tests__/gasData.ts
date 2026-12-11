/**
 * PV GAS FY2025 audited consolidated statements (fixtures/gas-2025-consolidated.json) shaped as
 * an extraction result, for tests and for scripts/eval-prompts.ts. Same construction as
 * real-gas-2025.test.ts.
 */
import fx from './fixtures/gas-2025-consolidated.json';
import type { ExtractedData } from '../types';

type FxLine = { statement: 'BS' | 'IS' | 'CF'; code: string; current: number; prior: number };

const LABELS: Record<string, string> = {
  'CF.01': 'Lợi nhuận trước thuế',
  'CF.02': 'Khấu hao tài sản cố định và bất động sản đầu tư',
};
const SHEETS = {
  BS: 'Bảng cân đối kế toán hợp nhất',
  IS: 'Báo cáo kết quả hoạt động kinh doanh hợp nhất',
  CF: 'Báo cáo lưu chuyển tiền tệ hợp nhất',
} as const;
export const fmtVN = (n: number) => (n < 0 ? `(${Math.abs(n).toLocaleString('de-DE')})` : n.toLocaleString('de-DE'));

export const gasLines = fx.lines as FxLine[];
export const gasData: ExtractedData = {
  companyName: fx.company,
  unit: 'VND',
  dynamicSheets: (Object.keys(SHEETS) as (keyof typeof SHEETS)[]).map((s) => ({
    sheetName: SHEETS[s],
    headers: ['Chỉ tiêu', 'Năm 2025', 'Năm 2024'],
    rows: gasLines
      .filter((l) => l.statement === s)
      .map((l) => ({ indentLevel: 1, code: l.code, cells: [LABELS[`${s}.${l.code}`] ?? l.code, fmtVN(l.current), fmtVN(l.prior)] })),
  })),
};
