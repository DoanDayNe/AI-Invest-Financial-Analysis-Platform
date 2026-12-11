/**
 * Compare a company's basic ratios with an industry average taken from a financial data website
 * (Vietstock, FiinPro, CafeF...). Owner decision 2026-12-11: industry figures come from those
 * sites, not from our own estimates.
 *
 * How the figures get in: the user copies them by hand, one industry at a time, with the page
 * URL, the date they were read and the period they cover. Nothing is scraped: the sites mark
 * their data as copyrighted, and a figure without a source is rejected (design rule 5).
 *
 * Caveat shown in the UI: a website may define a ratio differently from this app (e.g. ROE on
 * period-end rather than average equity, or a simple mean that one outlier can pull). The app
 * always prints its own formula next to the comparison and lets the user note the site's.
 */
import { parseVNNumber } from './parse';
import type { RatioResult, RatioUnit } from './ratios';

/** Better-for-a-lender direction. 'neutral' = no judgement (e.g. DPO helps the borrower but strains suppliers). */
export type Direction = 'higher' | 'lower' | 'neutral';

export interface BenchmarkMetric {
  ratioId: string;
  direction: Direction;
}

/** The basic ratios the owner asked to compare; ids refer to RATIOS in ratios.ts. */
export const BENCHMARK_METRICS: BenchmarkMetric[] = [
  { ratioId: 'current_ratio', direction: 'higher' },
  { ratioId: 'quick_ratio', direction: 'higher' },
  { ratioId: 'liabilities_to_assets', direction: 'lower' },
  { ratioId: 'debt_to_equity', direction: 'lower' },
  { ratioId: 'interest_coverage', direction: 'higher' },
  { ratioId: 'gross_margin', direction: 'higher' },
  { ratioId: 'net_margin', direction: 'higher' },
  { ratioId: 'roa', direction: 'higher' },
  { ratioId: 'roe', direction: 'higher' },
  { ratioId: 'asset_turnover', direction: 'higher' },
  { ratioId: 'dso', direction: 'lower' },
  { ratioId: 'dio', direction: 'lower' },
];

export interface IndustryBenchmark {
  /** Industry name as the source writes it, ideally with the ICB code, e.g. "Khí đốt (ICB 7573)". */
  industry: string;
  sourceName: string;
  /** Page the figures were read from. Must be https. */
  url: string;
  /** Date the page was read, YYYY-MM-DD. */
  retrievedAt: string;
  /** Period the figures cover, as the source states it, e.g. "2025" or "TTM Q3/2025". */
  period: string;
  /** Free text: how the source defines its ratios, if it says. */
  definitionNote?: string;
  /**
   * Values as printed on the site: "12,5%" or "12.5" for percentages, "1,35" for times,
   * "45" for days. Parsed by `parseBenchmarkValue` into the app's internal unit.
   */
  values: Record<string, string>;
}

/** "12,5%" -> 0.125 for '%' ratios; plain numbers for 'x' and 'days'. Null when unreadable. */
export function parseBenchmarkValue(raw: string | undefined, unit: RatioUnit): number | null {
  if (raw === undefined || raw.trim() === '') return null;
  const s = raw.trim().replace(/%$/, '').replace(/x$/i, '').trim();
  // A single comma or dot is a decimal separator on these sites ("12,5" / "12.5").
  const n = /^-?\d+([.,]\d+)?$/.test(s) ? Number(s.replace(',', '.')) : parseVNNumber(s);
  if (n === null || !Number.isFinite(n)) return null;
  return unit === '%' ? n / 100 : n;
}

export function validateBenchmark(b: IndustryBenchmark): string[] {
  const errors: string[] = [];
  if (!b.industry.trim()) errors.push('Thiếu tên ngành.');
  if (!b.sourceName.trim()) errors.push('Thiếu tên nguồn.');
  if (!/^https:\/\/\S+\.\S+/.test(b.url.trim())) errors.push('Đường dẫn nguồn phải là URL https.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.retrievedAt) || Number.isNaN(Date.parse(b.retrievedAt))) errors.push('Ngày lấy số phải có dạng YYYY-MM-DD.');
  if (!b.period.trim()) errors.push('Thiếu kỳ số liệu của nguồn.');
  for (const [id, raw] of Object.entries(b.values)) {
    if (raw.trim() && parseBenchmarkValue(raw, 'x') === null) errors.push(`Giá trị "${raw}" của ${id} không đọc được.`);
  }
  if (!Object.values(b.values).some((x) => x.trim())) errors.push('Chưa nhập chỉ số nào.');
  return errors;
}

export type Position = 'better' | 'worse' | 'similar' | 'na';

export interface ComparisonRow {
  ratioId: string;
  name: string;
  formula: string;
  unit: RatioUnit;
  company: number | null;
  industry: number | null;
  /** company − industry, in the internal unit (fraction for %, so 0.02 = 2 points). */
  difference: number | null;
  /** (company − industry) / |industry|. */
  relative: number | null;
  direction: Direction;
  position: Position;
}

/**
 * Within ±10% of the industry figure counts as "similar". This band is a reading aid chosen by
 * the app, not a statistical test: with one average and no dispersion we cannot say more.
 */
export const SIMILAR_BAND = 0.1;

export function compareToIndustry(ratios: RatioResult[], b: IndustryBenchmark): ComparisonRow[] {
  const values: Record<string, number | null> = {};
  for (const { ratioId } of BENCHMARK_METRICS) {
    values[ratioId] = parseBenchmarkValue(b.values[ratioId], ratios.find((x) => x.id === ratioId)?.unit ?? 'x');
  }
  return compareToValues(ratios, values);
}

/** Same comparison against industry figures already in the internal unit (e.g. a peer median). */
export function compareToValues(ratios: RatioResult[], industryValues: Record<string, number | null>): ComparisonRow[] {
  return BENCHMARK_METRICS.map(({ ratioId, direction }) => {
    const r = ratios.find((x) => x.id === ratioId);
    const unit = r?.unit ?? 'x';
    const company = r?.values[0]?.value ?? null;
    const industry = industryValues[ratioId] ?? null;
    const difference = company === null || industry === null ? null : company - industry;
    const relative = difference === null || industry === 0 ? null : difference / Math.abs(industry as number);
    let position: Position = 'na';
    if (relative !== null) {
      if (Math.abs(relative) <= SIMILAR_BAND || direction === 'neutral') position = 'similar';
      else position = (relative > 0) === (direction === 'higher') ? 'better' : 'worse';
    }
    return { ratioId, name: r?.name ?? ratioId, formula: r?.formula ?? '', unit, company, industry, difference, relative, direction, position };
  });
}

export const POSITION_LABEL: Record<Position, string> = {
  better: 'Tốt hơn ngành',
  worse: 'Kém hơn ngành',
  similar: 'Tương đương',
  na: 'Không so được',
};

export function emptyBenchmark(): IndustryBenchmark {
  return { industry: '', sourceName: '', url: '', retrievedAt: '', period: '', definitionNote: '', values: {} };
}
