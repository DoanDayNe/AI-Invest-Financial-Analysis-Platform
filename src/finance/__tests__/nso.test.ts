/** Official benchmark from Cục Thống kê, Sách trắng doanh nghiệp Việt Nam 2026 (data year 2024). */
import { describe, expect, it } from 'vitest';
import fx from './fixtures/gas-2025-consolidated.json';
import { mapStatements } from '../mapper';
import { NSO, compareToNso, computeNsoRatios } from '../nso';
import type { ExtractedData } from '../types';

type FxLine = { statement: 'BS' | 'IS' | 'CF'; code: string; current: number; prior: number };
const lines = fx.lines as FxLine[];
const fmt = (n: number) => (n < 0 ? `(${Math.abs(n).toLocaleString('de-DE')})` : n.toLocaleString('de-DE'));
const data: ExtractedData = {
  companyName: fx.company,
  unit: 'VND',
  dynamicSheets: (['BS', 'IS'] as const).map((s) => ({
    sheetName: s === 'BS' ? 'Bảng cân đối kế toán hợp nhất' : 'Báo cáo kết quả hoạt động kinh doanh hợp nhất',
    headers: ['Chỉ tiêu', 'Số cuối năm', 'Số đầu năm'],
    rows: lines.filter((l) => l.statement === s).map((l) => ({ indentLevel: 1, code: l.code, cells: [l.code, fmt(l.current), fmt(l.prior)] })),
  })),
};
const v = (s: FxLine['statement'], code: string, i: 0 | 1 = 0) => {
  const l = lines.find((x) => x.statement === s && x.code === code)!;
  return i === 0 ? l.current : l.prior;
};
const fs = mapStatements(data);

describe('Cục Thống kê benchmark', () => {
  it('holds the figures as printed in the publication (spot checks against the PDF)', () => {
    const row = (n: string) => NSO.rows.find((r) => r.name === n)!;
    // Biểu 39, tr. 194: CẢ NƯỚC 2024 ROA 2,3%; Khai khoáng 7,7%
    expect(row('CẢ NƯỚC').values.nso_roa.y2024).toBe(0.023);
    expect(row('Khai khoáng').values.nso_roa.y2024).toBe(0.077);
    // Biểu 21, tr. 158: Sản xuất và phân phối điện, chỉ số nợ 2024 = 1,58 lần
    expect(row('Sản xuất và phân phối điện').values.nso_debt_index.y2024).toBe(1.58);
    expect(NSO.rows).toHaveLength(33);
    expect(NSO.source.dataYear).toBe(2024);
  });

  it("computes the company's ratios with the publication's own (pre-tax, average-balance) definitions", () => {
    const r = computeNsoRatios(fs);
    const avg = (c: string) => (v('BS', c) + v('BS', c, 1)) / 2;
    expect(r.nso_roa).toBeCloseTo(v('IS', '50') / avg('270'), 12);
    expect(r.nso_roe).toBeCloseTo(v('IS', '50') / avg('400'), 12);
    expect(r.nso_debt_index).toBeCloseTo(avg('300') / avg('400'), 12);
    expect(r.nso_capital_turnover).toBeCloseTo(v('IS', '10') / avg('440'), 12);
    expect(r.nso_equity_ratio).toBeCloseTo(v('BS', '400') / v('BS', '440'), 12);
  });

  it('compares against the chosen sector and cites table and page', () => {
    const rows = compareToNso(fs, 'Sản xuất và phân phối điện');
    const roa = rows.find((x) => x.id === 'nso_roa')!;
    expect(roa.sector).toBe(0.015);
    expect(roa.table).toBe(39);
    expect(roa.page).toBe(194);
    expect(roa.position).toBe(roa.company! > 0.015 * 1.1 ? 'better' : roa.company! < 0.015 * 0.9 ? 'worse' : 'similar');
    const debt = rows.find((x) => x.id === 'nso_debt_index')!;
    expect(['better', 'worse', 'similar']).toContain(debt.position);
    expect(compareToNso(fs, 'không có ngành này').every((x) => x.sector === null && x.position === 'na')).toBe(true);
  });
});
