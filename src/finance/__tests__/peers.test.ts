/** Peer median. Peer ratio values below are SYNTHETIC test inputs, not real companies' figures. */
import { describe, expect, it } from 'vitest';
import { MIN_PEERS, buildSnapshot, peerStats, quantile, type PeerSnapshot } from '../peers';
import { compareToValues } from '../benchmarks';
import type { RatioResult } from '../ratios';

const snap = (ticker: string, roe: number | null, industry = 'Khí đốt', savedAt = '2026-12-11'): PeerSnapshot => ({
  ticker, companyName: ticker, industry, period: '31/12/2025', reportNote: '', savedAt, values: { roe, current_ratio: 1 },
});

describe('peer median', () => {
  it('uses type-7 quartiles (Excel QUARTILE.INC)', () => {
    const xs = [1, 2, 3, 4, 10];
    expect(quantile(xs, 0.5)).toBe(3);
    expect(quantile(xs, 0.25)).toBe(2);
    expect(quantile(xs, 0.75)).toBe(4);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
  });

  it(`returns null below ${MIN_PEERS} peers instead of a thin median`, () => {
    const four = ['A', 'B', 'C', 'D'].map((t, i) => snap(t, 0.1 + i / 100));
    const roe = peerStats(four, 'Khí đốt').stats.find((s) => s.ratioId === 'roe')!;
    expect(roe).toMatchObject({ n: 4, median: null });
  });

  it('takes the median, ignores an outlier, other industries, the analysed company and older duplicates', () => {
    const peers = [
      snap('A', 0.1), snap('B', 0.12), snap('C', 0.14), snap('D', 0.16), snap('E', 5.0), // E: tiny-equity outlier
      snap('F', 0.11, 'khí đốt '), // same industry, different spelling
      snap('A', 0.02, 'Khí đốt', '2025-01-01'), // older snapshot of A, superseded
      snap('X', 0.9, 'Thép'), // other industry
      snap('GAS', 0.3), // the company being analysed
    ];
    const { peers: used, stats } = peerStats(peers, 'Khí đốt', 'gas');
    expect(used.map((p) => p.ticker).sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
    const roe = stats.find((s) => s.ratioId === 'roe')!;
    expect(roe.n).toBe(6);
    expect(roe.median).toBeCloseTo(0.13, 12); // (0.12 + 0.14) / 2; a mean would be 0.94
  });

  it('builds a snapshot from the engine ratios and compares against the median', () => {
    const ratios: RatioResult[] = [{ id: 'roe', group: 'Sinh lời', name: 'ROE', formula: '', unit: '%', values: [{ period: 'current', periodLabel: '31/12/2025', value: 0.2 }] }];
    const s = buildSnapshot(ratios, { ticker: ' gas ', companyName: 'PV GAS', industry: ' Khí đốt ', period: '31/12/2025', reportNote: '' }, '2026-12-11');
    expect(s.ticker).toBe('GAS');
    expect(s.industry).toBe('Khí đốt');
    expect(s.values.roe).toBe(0.2);
    expect(s.values.dso).toBeNull();
    expect(compareToValues(ratios, { roe: 0.13 }).find((r) => r.ratioId === 'roe')!.position).toBe('better');
  });
});
