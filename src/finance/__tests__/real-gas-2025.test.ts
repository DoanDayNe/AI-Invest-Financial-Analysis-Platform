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
import { computeScores } from '../scores';
import { buildInsights } from '../insights';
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

  describe('credit and forensic scores', () => {
    const score = (id: string) => computeScores(fs).find((x) => x.id === id)!;

    it("Altman Z'' matches a hand calculation and is shown for reference only, with no verdict", () => {
      const ta = v('BS', '270');
      const x1 = (v('BS', '100') - v('BS', '310')) / ta;
      const x2 = v('BS', '421') / ta;
      const x3 = (v('IS', '50') + v('IS', '23')) / ta;
      const x4 = v('BS', '400') / v('BS', '300');
      expect(score('altman_z2').value).toBeCloseTo(6.56 * x1 + 3.26 * x2 + 6.72 * x3 + 1.05 * x4, 10); // 7.68
      expect(score('altman_z2').indicative).toBe(true);
      expect(score('altman_z2').zone.tone).toBe('na');
    });

    it('DSCR uses cash interest, tax and principal from the cash flow statement', () => {
      const ebitda = v('IS', '50') + v('IS', '23') + v('CF', '02');
      const expected = (ebitda - Math.abs(v('CF', '15'))) / (Math.abs(v('CF', '14')) + Math.abs(v('CF', '34')));
      expect(score('dscr').value).toBeCloseTo(expected, 10); // 9.46x
    });

    it('Beneish M-score is computed from both columns and carries no verdict', () => {
      const m = score('beneish_m');
      expect(m.missing).toEqual([]);
      expect(m.value).toBeCloseTo(-2.088, 3);
      // SGI = net revenue growth; GMI = prior gross margin / current gross margin
      const comp = (n: string) => m.components.find((c) => c.name.startsWith(n))!.value!;
      expect(comp('SGI')).toBeCloseTo(v('IS', '10') / v('IS', '10', 1), 12);
      expect(comp('GMI')).toBeCloseTo(v('IS', '20', 1) / v('IS', '10', 1) / (v('IS', '20') / v('IS', '10')), 12);
      expect(m.indicative).toBe(true);
      expect(m.zone.tone).toBe('na');
    });

    it('accruals ratio = (net income - CFO) / average total assets', () => {
      const avgTa = (v('BS', '270') + v('BS', '270', 1)) / 2;
      expect(score('sloan_accruals').value).toBeCloseTo((v('IS', '60') - v('CF', '20')) / avgTa, 12); // -1.7%
    });

    it('returns null and names the missing line instead of estimating', () => {
      const partial = structuredClone(data);
      partial.dynamicSheets[0].rows = partial.dynamicSheets[0].rows.filter((r) => r.code !== '421');
      const z = computeScores(mapStatements(partial)).find((x) => x.id === 'altman_z2')!;
      expect(z.value).toBeNull();
      expect(z.missing).toEqual(['CĐKT 421']);
    });

    it('withholds every score when an accounting identity fails', () => {
      const bad = structuredClone(data);
      bad.dynamicSheets[0].rows.find((r) => r.code === '336')!.cells[1] = fmt(17_230_392_623);
      const bfs = mapStatements(bad);
      const out = computeScores(bfs, runChecks(bfs));
      expect(out.every((x) => x.blocked && x.value === null)).toBe(true);
      expect(out.every((x) => x.components.every((c) => c.value === null))).toBe(true);
      // and the clean report is not blocked
      expect(computeScores(fs, results).some((x) => x.blocked)).toBe(false);
    });

    it('does not read CF 02 as depreciation when the cash flow uses the direct method', () => {
      const direct = { ...fs, cashFlowMethod: 'direct' as const };
      const d = computeScores(direct).find((x) => x.id === 'dscr')!;
      expect(d.value).toBeNull();
      expect(d.missing[0]).toContain('LCTT 02');
    });
  });

  describe('code-written findings', () => {
    it('opens with data integrity and quotes code-computed numbers', () => {
      const ins = buildInsights(fs, computeRatios(fs), computeScores(fs), results);
      expect(ins[0]).toMatchObject({ topic: 'Độ tin cậy số liệu', tone: 'good' });
      const growth = ins.find((i) => i.topic === 'Tăng trưởng')!;
      expect(growth.text).toContain('30,5%'); // net revenue 135,129 vs 103,564 billion VND
      expect(growth.tone).toBe('watch'); // profit grew 9.3%, well below revenue
    });

    it('warns first when an identity fails', () => {
      const bad = structuredClone(data);
      bad.dynamicSheets[0].rows.find((r) => r.code === '336')!.cells[1] = fmt(17_230_392_623);
      const bfs = mapStatements(bad);
      const ins = buildInsights(bfs, computeRatios(bfs), computeScores(bfs), runChecks(bfs));
      expect(ins[0].tone).toBe('bad');
    });
  });
});
