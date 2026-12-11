import { describe, expect, it } from 'vitest';
import { normalizeCode, parseVNNumber, unitToMultiplier } from '../parse';
import { mapStatements } from '../mapper';
import { runChecks, summarizeChecks } from '../checks';
import { buildChartData, computeRatios } from '../ratios';
import { buildFixture } from './fixture';

describe('parseVNNumber', () => {
  it.each([
    ['9.000.000.000', 9e9],
    ['(1.234.567)', -1234567],
    ['-1.234', -1234],
    ['1.234', 1234],
    ['1,5', 1.5],
    ['1.234,56', 1234.56],
    ['1,234,567', 1234567],
    ['1,234.5', 1234.5],
    ['0', 0],
    [' 12 345 ', 12345],
  ])('parses %s', (raw, expected) => {
    expect(parseVNNumber(raw)).toBeCloseTo(expected, 6);
  });

  it.each(['', '-', '—', 'V.1', 'n/a', '12%'])('returns null for %s', (raw) => {
    expect(parseVNNumber(raw)).toBeNull();
  });
});

describe('normalizeCode', () => {
  it('pads single-digit codes and keeps letter suffixes', () => {
    expect(normalizeCode('1')).toBe('01');
    expect(normalizeCode(' 110 ')).toBe('110');
    expect(normalizeCode('411A')).toBe('411a');
    expect(normalizeCode('V.1')).toBe('');
    expect(normalizeCode('100 = 110 + 120')).toBe('');
  });

  it('reads reporting units', () => {
    expect(unitToMultiplier('triệu VND')).toBe(1e6);
    expect(unitToMultiplier('Đơn vị tính: VND')).toBe(1);
    expect(unitToMultiplier('tỷ đồng')).toBe(1e9);
  });
});

describe('mapStatements', () => {
  const fs = mapStatements(buildFixture());

  it('finds all three statements and the indirect cash flow method', () => {
    expect(fs.balanceSheet?.sheetIndex).toBe(0);
    expect(fs.incomeStatement?.sheetIndex).toBe(1);
    expect(fs.cashFlow?.sheetIndex).toBe(2);
    expect(fs.cashFlowMethod).toBe('indirect');
    expect(fs.unitMultiplier).toBe(1e6);
  });

  it('recovers codes from a "Mã số" column and skips the notes column', () => {
    const is = fs.incomeStatement!;
    expect(is.periodLabels).toEqual(['Năm 2025', 'Năm 2024']);
    expect(is.items['10'].values).toEqual([10000, 9000]);
    expect(is.items['23'].label).toBe('Trong đó: Chi phí lãi vay');
  });

  it('reports no warnings on a clean extraction', () => {
    expect(fs.warnings).toEqual([]);
  });
});

describe('runChecks', () => {
  it('passes every identity on a consistent extraction', () => {
    const results = runChecks(mapStatements(buildFixture()));
    const failed = results.filter((r) => r.status === 'fail');
    expect(failed).toEqual([]);
    const s = summarizeChecks(results);
    expect(s.run).toBeGreaterThanOrEqual(30);
  });

  it('points to the exact line when the balance sheet does not balance', () => {
    const data = buildFixture();
    const row = data.dynamicSheets[0].rows.find((r) => r.code === '270')!;
    row.cells[1] = '6.700'; // misread total assets
    const failed = runChecks(mapStatements(data)).filter((r) => r.status === 'fail');
    const ids = failed.map((r) => `${r.id}:${r.period}`);
    expect(ids).toContain('BS-270:current');
    expect(ids).toContain('BS-BAL:current');
    const bal = failed.find((r) => r.id === 'BS-BAL')!;
    expect(bal.target.code).toBe('270');
    expect(bal.target.rowIndex).toBe(data.dynamicSheets[0].rows.indexOf(row));
    expect(bal.difference).toBe(100);
  });

  it('flags a probable sign error', () => {
    const data = buildFixture();
    const row = data.dynamicSheets[2].rows.find((r) => r.code === '30')!;
    row.cells[1] = '600'; // should be (600)
    const cf50 = runChecks(mapStatements(data)).find((r) => r.id === 'CF-50' && r.period === 'current')!;
    expect(cf50.status).toBe('fail');
    expect(cf50.difference).toBe(-1200);
    expect(cf50.hint).toMatch(/sai dấu/);
    expect(cf50.hint).toMatch(/LCTT 30/);
  });

  it('treats absent component lines as zero and says so', () => {
    const results = runChecks(mapStatements(buildFixture()));
    const bs200 = results.find((r) => r.id === 'BS-200' && r.period === 'current')!;
    expect(bs200.status).toBe('pass');
    expect(bs200.assumedZero).toEqual(['CĐKT 210', 'CĐKT 230']);
  });
});

describe('computeRatios', () => {
  const ratios = computeRatios(mapStatements(buildFixture()));
  const cur = (id: string) => ratios.find((r) => r.id === id)!.values[0].value;
  const pri = (id: string) => ratios.find((r) => r.id === id)!.values[1].value;

  it('computes liquidity and leverage', () => {
    expect(cur('current_ratio')).toBeCloseTo(1.3, 10);
    expect(cur('quick_ratio')).toBeCloseTo(0.8, 10);
    expect(cur('cash_ratio')).toBeCloseTo(0.35, 10);
    expect(cur('liabilities_to_assets')).toBeCloseTo(3600 / 6600, 10);
    expect(cur('debt_to_equity')).toBeCloseTo(2300 / 3000, 10);
    expect(cur('net_debt')).toBeCloseTo(1600e6, 0); // converted from millions to VND
    expect(cur('interest_coverage')).toBeCloseTo(1470 / 250, 10);
    expect(cur('net_debt_to_ebitda')).toBeCloseTo(1600 / 1870, 10);
  });

  it('computes profitability, using average balances only where available', () => {
    expect(cur('gross_margin')).toBeCloseTo(0.25, 10);
    expect(pri('gross_margin')).toBeCloseTo(2100 / 9000, 10);
    expect(cur('net_margin')).toBeCloseTo(0.097, 10);
    expect(cur('roa')).toBeCloseTo(970 / 6400, 10);
    expect(cur('roe')).toBeCloseTo(970 / 2850, 10);
    expect(pri('roe')).toBeNull();
  });

  it('computes the cash conversion cycle', () => {
    expect(cur('dso')).toBeCloseTo((550 / 10000) * 365, 10);
    expect(cur('dio')).toBeCloseTo((950 / 7500) * 365, 10);
    expect(cur('dpo')).toBeCloseTo((650 / 7500) * 365, 10);
    expect(cur('ccc')).toBeCloseTo((550 / 10000 + 950 / 7500 - 650 / 7500) * 365, 10);
    expect(cur('cfo_to_net_income')).toBeCloseTo(1300 / 970, 10);
  });

  it('builds chart series in billions of VND, oldest period first', () => {
    const charts = buildChartData(mapStatements(buildFixture()));
    expect(charts.revenueProfit).toEqual([
      { period: 'Năm 2024', revenue: 9, profit: 0.7 },
      { period: 'Năm 2025', revenue: 10, profit: 1 },
    ]);
  });
});
