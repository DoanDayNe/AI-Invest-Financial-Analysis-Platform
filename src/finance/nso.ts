/**
 * Official industry benchmark: Cục Thống kê, "Sách trắng doanh nghiệp Việt Nam năm 2026"
 * (published 10/2026, data year 2024), Part III tables 17, 19, 21, 37, 39 and 41.
 * Data file: src/finance/benchmarks/nso-2026.json (copied from the PDF with pdftotext and
 * checked row by row; each figure keeps its table number and page).
 *
 * To compare like with like, the company's ratios here use the publication's OWN definitions
 * (Sách trắng 2026, pp. 10-12), which differ from the app's main ratios:
 *   ROA = profit BEFORE tax / average total assets        (app's main ROA uses profit after tax)
 *   ROE = profit before tax / average owners' equity
 *   ROS = profit before tax / net revenue
 *   Debt index = average total liabilities / average owners' equity
 *   Capital turnover = net revenue / average total capital (total resources, BS 440)
 *   Equity ratio = owners' equity / total resources at 31/12
 * VAS mapping: PBT = IS 50, net revenue = IS 10, total assets = BS 270, liabilities = BS 300,
 * equity = BS 400, total resources = BS 440. The publication's "doanh thu thuần" also counts
 * "doanh thu khác"; IS 10 does not, so the company's ROS and turnover can be slightly higher here.
 *
 * Caveats shown in the UI: the population is every operating enterprise (mostly small, unlisted),
 * each counted as a legal entity, while a listed group reports consolidated figures; sectors are
 * broad (VSIC sections; electricity and gas sit together); the data year lags by about two years.
 */
import nso from './benchmarks/nso-2026.json';
import { SIMILAR_BAND, type Direction, type Position } from './benchmarks';
import type { FinancialStatements } from './types';

export type NsoMetricId = 'nso_roa' | 'nso_roe' | 'nso_ros' | 'nso_debt_index' | 'nso_capital_turnover' | 'nso_equity_ratio';
export type NsoPeriod = 'y2024' | 'y2023' | 'avg2021_2024' | 'avg2016_2020';

export interface NsoRow {
  name: string;
  group: 'total' | 'size' | 'ownership' | 'industry';
  level: number;
  values: Record<NsoMetricId, Record<NsoPeriod, number>>;
}

export const NSO = nso as unknown as {
  source: {
    publisher: string; title: string; url: string; landingPage: string; published: string; retrievedAt: string;
    dataYear: number; scope: string; reuse: string; definitionsPage: number;
    tables: Record<NsoMetricId, { table: number; page: number; definition: string }>;
  };
  rows: NsoRow[];
};

interface MetricDef {
  id: NsoMetricId;
  name: string;
  unit: '%' | 'x';
  direction: Direction;
  formula: string;
}

export const NSO_METRICS: MetricDef[] = [
  { id: 'nso_roa', name: 'ROA (LNTT)', unit: '%', direction: 'higher', formula: 'KQKD 50 / bình quân CĐKT 270' },
  { id: 'nso_roe', name: 'ROE (LNTT)', unit: '%', direction: 'higher', formula: 'KQKD 50 / bình quân CĐKT 400' },
  { id: 'nso_ros', name: 'ROS (LNTT)', unit: '%', direction: 'higher', formula: 'KQKD 50 / KQKD 10' },
  { id: 'nso_debt_index', name: 'Chỉ số nợ', unit: 'x', direction: 'lower', formula: 'bình quân CĐKT 300 / bình quân CĐKT 400' },
  { id: 'nso_capital_turnover', name: 'Chỉ số quay vòng vốn', unit: 'x', direction: 'higher', formula: 'KQKD 10 / bình quân CĐKT 440' },
  { id: 'nso_equity_ratio', name: 'Tỷ lệ vốn chủ sở hữu', unit: '%', direction: 'higher', formula: 'CĐKT 400 / CĐKT 440 (cuối kỳ)' },
];

export function computeNsoRatios(fs: FinancialStatements): Record<NsoMetricId, number | null> {
  const g = (s: 'bs' | 'is', code: string, i: 0 | 1 = 0) => {
    const v = (s === 'bs' ? fs.balanceSheet : fs.incomeStatement)?.items[code]?.values[i];
    return typeof v === 'number' ? v : null;
  };
  const avg = (code: string) => {
    const a = g('bs', code, 0);
    const b = g('bs', code, 1);
    return a === null || b === null ? null : (a + b) / 2;
  };
  const div = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : a / b);
  return {
    nso_roa: div(g('is', '50'), avg('270')),
    nso_roe: div(g('is', '50'), avg('400')),
    nso_ros: div(g('is', '50'), g('is', '10')),
    nso_debt_index: div(avg('300'), avg('400')),
    nso_capital_turnover: div(g('is', '10'), avg('440')),
    nso_equity_ratio: div(g('bs', '400'), g('bs', '440')),
  };
}

export interface NsoComparison {
  id: NsoMetricId;
  name: string;
  unit: '%' | 'x';
  formula: string;
  definition: string;
  table: number;
  page: number;
  company: number | null;
  sector: number | null;
  sectorAvg: number | null;
  relative: number | null;
  position: Position;
}

export function compareToNso(fs: FinancialStatements, sectorName: string, period: NsoPeriod = 'y2024'): NsoComparison[] {
  const row = NSO.rows.find((r) => r.name === sectorName);
  const company = computeNsoRatios(fs);
  return NSO_METRICS.map((m) => {
    const c = company[m.id];
    const s = row?.values[m.id]?.[period] ?? null;
    const relative = c === null || s === null || s === 0 ? null : (c - s) / Math.abs(s);
    let position: Position = 'na';
    if (relative !== null) position = Math.abs(relative) <= SIMILAR_BAND ? 'similar' : (relative > 0) === (m.direction === 'higher') ? 'better' : 'worse';
    const t = NSO.source.tables[m.id];
    return {
      id: m.id, name: m.name, unit: m.unit, formula: m.formula, definition: t.definition, table: t.table, page: t.page,
      company: c, sector: s, sectorAvg: row?.values[m.id]?.avg2021_2024 ?? null, relative, position,
    };
  });
}
