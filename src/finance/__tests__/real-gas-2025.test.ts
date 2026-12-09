/**
 * Runs the engine on a REAL report: PV GAS (GAS) consolidated FY2025, audited by Deloitte.
 * The fixture was hand-keyed from the scanned PDF (pages 9-13); every subtotal reconciles,
 * so any failed check here is a bug in the engine, not in the data.
 */
import { describe, expect, it } from 'vitest';
import fx from './fixtures/gas-2025-consolidated.json';
import { mapStatements } from '../mapper';
import { runChecks, summarizeChecks } from '../checks';
import { computeRatios } from '../ratios';
import type { ExtractedData } from '../types';

type FxLine = { statement: 'BS' | 'IS' | 'CF'; code: string; current: number; prior: number };

// Labels the mapper relies on (cash flow method detection), as printed in the report.
const LABELS: Record<string, string> = {
  'CF.01': 'Lợi nhuận trước thuế',
  'CF.02': 'Khấu hao tài sản cố định và bất động sản đầu tư',
};
const SHEETS = {
  BS: 'Bảng cân đối kế toán hợp nhất',
  IS: 'Báo cáo kết quả hoạt động kinh doanh hợp nhất',
  CF: 'Báo cáo lưu chuyển tiền tệ hợp nhất',
} as const;
const fmt = (n: number) => (n < 0 ? `(${Math.abs(n).toLocaleString('de-DE')})` : n.toLocaleString('de-DE'));

const lines = fx.lines as FxLine[];
const data: ExtractedData = {
  companyName: fx.company,
  unit: 'VND',
  dynamicSheets: (Object.keys(SHEETS) as (keyof typeof SHEETS)[]).map((s) => ({
    sheetName: SHEETS[s],
    headers: ['Chỉ tiêu', 'Số cuối năm', 'Số đầu năm'],
    rows: lines
      .filter((l) => l.statement === s)
      .map((l) => ({ indentLevel: 1, code: l.code, cells: [LABELS[`${s}.${l.code}`] ?? l.code, fmt(l.current), fmt(l.prior)] })),
  })),
};
const v = (s: FxLine['statement'], code: string, i: 0 | 1 = 0) => {
  const l = lines.find((x) => x.statement === s && x.code === code)!;
  return i === 0 ? l.current : l.prior;
};

describe('PV GAS FY2025 audited consolidated statements', () => {
  const fs = mapStatements(data);
  const results = runChecks(fs);
  const ratio = (id: string, i = 0) => computeRatios(fs).find((r) => r.id === id)!.values[i].value;

  it('maps all three statements without warnings', () => {
    expect(fs.warnings).toEqual([]);
    expect(fs.cashFlowMethod).toBe('indirect');
    expect(fs.unitMultiplier).toBe(1);
  });

  it('passes every accounting identity on both periods', () => {
    const failed = results.filter((r) => r.status === 'fail');
    expect(failed).toEqual([]);
    // Skipped only where GAS has no such line (finance leases 224, fund 430) or the check is for
    // the direct cash flow method.
    const skipped = results.filter((r) => r.status === 'skipped').map((r) => r.id);
    expect([...new Set(skipped)].sort()).toEqual(['BS-224', 'BS-430', 'CF-20D']);
    expect(summarizeChecks(results)).toMatchObject({ fail: 0, skipped: 6, pass: 79 });
  });

  it('flags the exact line when one cell is misread (real OCR error seen in the model benchmark)', () => {
    // gemini-2.5-flash read BS 336 as 17,230,392,623 instead of 17,230,329,623 in 3 of 3 runs.
    const bad = structuredClone(data);
    const row = bad.dynamicSheets[0].rows.find((r) => r.code === '336')!;
    row.cells[1] = fmt(17_230_392_623);
    const failed = runChecks(mapStatements(bad)).filter((r) => r.status === 'fail');
    expect(failed.length).toBeGreaterThan(0);
    expect(failed.every((r) => r.period === 'current')).toBe(true);
    expect(failed.map((r) => r.target.code)).toContain('330');
  });

  it('catches a 1,000 VND misread that a 1-ppm tolerance (135 million VND here) let through', () => {
    // gemini-2.5-flash read IS 11 (COGS) as 118,078,501,969,730 instead of ...968,730.
    const bad = structuredClone(data);
    bad.dynamicSheets[1].rows.find((r) => r.code === '11')!.cells[1] = fmt(118_078_501_969_730);
    const failed = runChecks(mapStatements(bad)).filter((r) => r.status === 'fail');
    expect(failed.map((r) => r.id)).toEqual(['IS-20']);
    expect(failed[0].difference).toBe(1_000);
  });

  it('computes ratios that match a hand calculation from the report', () => {
    expect(ratio('current_ratio')).toBeCloseTo(v('BS', '100') / v('BS', '310'), 10); // 3.398x
    const avgEquity = (v('BS', '400') + v('BS', '400', 1)) / 2;
    expect(ratio('roe')).toBeCloseTo(v('IS', '60') / avgEquity, 10); // 17.9%
    expect(ratio('interest_coverage')).toBeCloseTo((v('IS', '50') + v('IS', '23')) / v('IS', '23'), 10); // 67.5x
    expect(ratio('cfo_to_net_income')).toBeCloseTo(v('CF', '20') / v('IS', '60'), 10); // 1.13x
    expect(ratio('ebitda')).toBe(v('IS', '50') + v('IS', '23') + v('CF', '02'));
    expect(ratio('net_debt')).toBe(v('BS', '320') + v('BS', '338') - v('BS', '110') - v('BS', '120')); // net cash
  });

  it('returns null, not an estimate, when an average needs a balance the report does not have', () => {
    expect(ratio('roe', 1)).toBeNull(); // FY2024 average needs the FY2023 balance sheet
  });
});
