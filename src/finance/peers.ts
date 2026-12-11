/**
 * Industry median computed by the app itself from peer companies' audited statements.
 *
 * Why: no Vietnamese industry-average source was both usable and documented (research note in
 * project memory, 2026-12-11). A median of peers run through this same engine uses exactly the
 * app's formulas and VAS line codes, and every peer can be traced back to its report.
 *
 * Rules
 * - A peer is saved only if all accounting identity checks pass (design rule 3).
 * - The median needs at least MIN_PEERS companies with a value for that ratio; fewer -> null.
 *   Five is the smallest group where a median and quartiles say something; it is a judgement,
 *   not a statistical standard.
 * - The company being analysed is left out of its own peer group (matched by ticker).
 * - Median, not mean: one outlier (a loss year, a tiny equity base) cannot drag it.
 * - Quartiles use linear interpolation between order statistics (Hyndman & Fan 1996, type 7,
 *   the default in Excel QUARTILE.INC and NumPy).
 */
import type { RatioResult } from './ratios';
import { BENCHMARK_METRICS } from './benchmarks';

export const MIN_PEERS = 5;

export interface PeerSnapshot {
  /** Stock ticker, upper case, e.g. "GAS". */
  ticker: string;
  companyName: string;
  /** Industry label chosen by the user; peers are grouped by exact (trimmed, case-insensitive) match. */
  industry: string;
  /** Fiscal period label of the current column, e.g. "31/12/2025". */
  period: string;
  /** Report the figures come from, e.g. "BCTC hợp nhất kiểm toán 2025". */
  reportNote: string;
  savedAt: string;
  values: Record<string, number | null>;
}

export function buildSnapshot(ratios: RatioResult[], meta: Omit<PeerSnapshot, 'values' | 'savedAt'>, savedAt = new Date().toISOString().slice(0, 10)): PeerSnapshot {
  const values: Record<string, number | null> = {};
  for (const { ratioId } of BENCHMARK_METRICS) values[ratioId] = ratios.find((r) => r.id === ratioId)?.values[0]?.value ?? null;
  return { ...meta, ticker: meta.ticker.trim().toUpperCase(), industry: meta.industry.trim(), savedAt, values };
}

export function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface PeerStat {
  ratioId: string;
  n: number;
  median: number | null;
  q1: number | null;
  q3: number | null;
}

const sameIndustry = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function peerStats(snapshots: PeerSnapshot[], industry: string, excludeTicker?: string): { peers: PeerSnapshot[]; stats: PeerStat[] } {
  // One snapshot per ticker: the latest saved wins.
  const latest = new Map<string, PeerSnapshot>();
  for (const s of snapshots) {
    if (!sameIndustry(s.industry, industry)) continue;
    if (excludeTicker && s.ticker === excludeTicker.trim().toUpperCase()) continue;
    const prev = latest.get(s.ticker);
    if (!prev || prev.savedAt <= s.savedAt) latest.set(s.ticker, s);
  }
  const peers = [...latest.values()];
  const stats = BENCHMARK_METRICS.map(({ ratioId }) => {
    const xs = peers.map((p) => p.values[ratioId]).filter((x): x is number => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
    if (xs.length < MIN_PEERS) return { ratioId, n: xs.length, median: null, q1: null, q3: null };
    return { ratioId, n: xs.length, median: quantile(xs, 0.5), q1: quantile(xs, 0.25), q3: quantile(xs, 0.75) };
  });
  return { peers, stats };
}

export function industries(snapshots: PeerSnapshot[]): string[] {
  const seen = new Map<string, string>();
  for (const s of snapshots) if (!seen.has(s.industry.toLowerCase())) seen.set(s.industry.toLowerCase(), s.industry);
  return [...seen.values()].sort();
}
