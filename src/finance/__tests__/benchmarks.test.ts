/**
 * Industry comparison. The industry figures below are SYNTHETIC test inputs (e.g. the company's
 * own ratio scaled by 1.2), not real industry averages.
 */
import { describe, expect, it } from 'vitest';
import { compareToIndustry, emptyBenchmark, parseBenchmarkValue, validateBenchmark, type IndustryBenchmark } from '../benchmarks';
import type { RatioResult } from '../ratios';

const ratio = (id: string, unit: RatioResult['unit'], value: number | null): RatioResult => ({
  id, group: 'Thanh khoản', name: id, formula: '', unit, values: [{ period: 'current', periodLabel: '2025', value }],
});
const ratios = [ratio('current_ratio', 'x', 1.5), ratio('roe', '%', 0.15), ratio('dso', 'days', 60), ratio('debt_to_equity', 'x', null)];
const source = { industry: 'Test', sourceName: 'Test', url: 'https://example.com/x', retrievedAt: '2026-12-11', period: '2025' };

describe('industry benchmarks', () => {
  it('reads values as the sites print them', () => {
    expect(parseBenchmarkValue('12,5%', '%')).toBeCloseTo(0.125, 12);
    expect(parseBenchmarkValue('12.5', '%')).toBeCloseTo(0.125, 12);
    expect(parseBenchmarkValue('1,35', 'x')).toBeCloseTo(1.35, 12);
    expect(parseBenchmarkValue('45', 'days')).toBe(45);
    expect(parseBenchmarkValue('', 'x')).toBeNull();
    expect(parseBenchmarkValue('n/a', 'x')).toBeNull();
  });

  it('rejects an entry without a source URL, date or period', () => {
    const errs = validateBenchmark({ ...emptyBenchmark(), industry: 'X', sourceName: 'Y', values: { roe: '10%' } });
    expect(errs.some((e) => e.includes('URL'))).toBe(true);
    expect(errs.some((e) => e.includes('Ngày'))).toBe(true);
    expect(errs.some((e) => e.includes('kỳ'))).toBe(true);
    expect(validateBenchmark({ ...source, values: { roe: '10%' } })).toEqual([]);
  });

  it('judges direction from a lender view and treats ±10% as similar', () => {
    const b: IndustryBenchmark = { ...source, values: { current_ratio: '1,2', roe: '15,5%', dso: '40', debt_to_equity: '1' } };
    const rows = compareToIndustry(ratios, b);
    const row = (id: string) => rows.find((r) => r.ratioId === id)!;
    expect(row('current_ratio').relative).toBeCloseTo(0.25, 12);
    expect(row('current_ratio').position).toBe('better'); // higher liquidity than peers
    expect(row('roe').position).toBe('similar'); // 15% vs 15.5%: within the band
    expect(row('dso').position).toBe('worse'); // collects cash 20 days slower
    expect(row('debt_to_equity').position).toBe('na'); // company value missing: no comparison
    expect(row('quick_ratio').industry).toBeNull(); // not entered: no comparison, no estimate
  });
});
