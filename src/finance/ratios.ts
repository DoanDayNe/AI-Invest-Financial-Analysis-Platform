/**
 * Deterministic financial ratio engine. Every number shown to the user or
 * passed to the analysis model is computed here, never by the LLM.
 *
 * Conventions
 * - Balance sheet columns are period-end (current) and period-start (prior).
 *   Ratios that use average balances are therefore only available for the
 *   current period; the prior period would need the balance sheet two years back.
 * - Day-count ratios assume a 12-month period (365 days) unless `periodDays`
 *   is given. Quarterly or half-year statements must pass the right value.
 * - Profit after tax uses line 60 (includes non-controlling interests in
 *   consolidated statements).
 * - Total borrowings = short-term (320) + long-term (338) loans and finance
 *   lease liabilities.
 */
import type { FinancialStatements, PeriodKey, Statement } from './types';
import { PERIOD_INDEX } from './types';

export type RatioUnit = 'x' | '%' | 'days' | 'VND';
export type RatioGroup = 'Thanh khoản' | 'Đòn bẩy & khả năng trả nợ' | 'Sinh lời' | 'Hiệu quả hoạt động' | 'Chất lượng dòng tiền';

export interface RatioValue {
  period: PeriodKey;
  periodLabel: string;
  value: number | null;
  note?: string;
}

export interface RatioResult {
  id: string;
  group: RatioGroup;
  name: string;
  formula: string;
  unit: RatioUnit;
  values: RatioValue[];
}

type Getter = (code: string, period?: PeriodKey) => number | null;

function getter(stmt: Statement | undefined, period: PeriodKey): Getter {
  return (code, p) => {
    const v = stmt?.items[code]?.values[PERIOD_INDEX[p ?? period]];
    return typeof v === 'number' ? v : null;
  };
}

const sum = (...xs: (number | null)[]): number | null => {
  const present = xs.filter((x): x is number => x !== null);
  return present.length ? present.reduce((a, b) => a + b, 0) : null;
};

const div = (a: number | null, b: number | null): number | null =>
  a === null || b === null || b === 0 ? null : a / b;

const avg = (a: number | null, b: number | null): number | null =>
  a === null || b === null ? null : (a + b) / 2;

interface Ctx {
  bs: Getter;
  is: Getter;
  cf: Getter;
  period: PeriodKey;
  days: number;
  indirect: boolean;
  /** Average of a balance sheet line over the period (current period only). */
  bsAvg: (code: string) => number | null;
}

interface RatioDef {
  id: string;
  group: RatioGroup;
  name: string;
  formula: string;
  unit: RatioUnit;
  needsAverage?: boolean;
  needsIndirectCF?: boolean;
  calc: (c: Ctx) => number | null;
}

/** EBIT = profit before tax (IS 50) + interest expense (IS 23). */
const ebit = (c: Ctx) => {
  const pbt = c.is('50');
  const interest = c.is('23');
  return pbt === null ? null : pbt + (interest ?? 0);
};

/** EBITDA = EBIT + depreciation and amortisation (CF 02, indirect method only). */
const ebitda = (c: Ctx) => {
  const e = ebit(c);
  const da = c.cf('02');
  return e === null || da === null ? null : e + da;
};

const borrowings = (c: Ctx) => sum(c.bs('320'), c.bs('338'));

export const RATIOS: RatioDef[] = [
  // Liquidity
  { id: 'current_ratio', group: 'Thanh khoản', name: 'Thanh toán hiện hành', formula: 'TS ngắn hạn (100) / Nợ ngắn hạn (310)', unit: 'x',
    calc: (c) => div(c.bs('100'), c.bs('310')) },
  { id: 'quick_ratio', group: 'Thanh khoản', name: 'Thanh toán nhanh', formula: '(TS ngắn hạn 100 − Hàng tồn kho 140) / Nợ ngắn hạn 310', unit: 'x',
    calc: (c) => { const ca = c.bs('100'); return ca === null ? null : div(ca - (c.bs('140') ?? 0), c.bs('310')); } },
  { id: 'cash_ratio', group: 'Thanh khoản', name: 'Thanh toán tiền mặt', formula: '(Tiền 110 + ĐTTC ngắn hạn 120) / Nợ ngắn hạn 310', unit: 'x',
    calc: (c) => div(sum(c.bs('110'), c.bs('120')), c.bs('310')) },

  // Leverage and debt service
  { id: 'liabilities_to_assets', group: 'Đòn bẩy & khả năng trả nợ', name: 'Nợ phải trả / Tổng tài sản', formula: '300 / 270', unit: '%',
    calc: (c) => div(c.bs('300'), c.bs('270')) },
  { id: 'debt_to_equity', group: 'Đòn bẩy & khả năng trả nợ', name: 'Nợ vay / Vốn chủ sở hữu', formula: '(Vay 320 + Vay 338) / VCSH 400', unit: 'x',
    calc: (c) => div(borrowings(c), c.bs('400')) },
  { id: 'net_debt', group: 'Đòn bẩy & khả năng trả nợ', name: 'Nợ vay ròng', formula: 'Vay (320 + 338) − Tiền (110) − ĐTTC ngắn hạn (120)', unit: 'VND',
    calc: (c) => { const d = borrowings(c); return d === null ? null : d - (c.bs('110') ?? 0) - (c.bs('120') ?? 0); } },
  { id: 'interest_coverage', group: 'Đòn bẩy & khả năng trả nợ', name: 'Khả năng trả lãi (EBIT / lãi vay)', formula: '(LNTT 50 + Chi phí lãi vay 23) / Chi phí lãi vay 23', unit: 'x',
    calc: (c) => div(ebit(c), c.is('23')) },
  { id: 'net_debt_to_ebitda', group: 'Đòn bẩy & khả năng trả nợ', name: 'Nợ vay ròng / EBITDA', formula: 'Nợ vay ròng / (EBIT + Khấu hao LCTT 02)', unit: 'x', needsIndirectCF: true,
    calc: (c) => { const d = borrowings(c); if (d === null) return null; return div(d - (c.bs('110') ?? 0) - (c.bs('120') ?? 0), ebitda(c)); } },

  // Profitability
  { id: 'gross_margin', group: 'Sinh lời', name: 'Biên lợi nhuận gộp', formula: 'LN gộp 20 / Doanh thu thuần 10', unit: '%',
    calc: (c) => div(c.is('20'), c.is('10')) },
  { id: 'operating_margin', group: 'Sinh lời', name: 'Biên LN thuần từ HĐKD', formula: 'LN thuần HĐKD 30 / Doanh thu thuần 10', unit: '%',
    calc: (c) => div(c.is('30'), c.is('10')) },
  { id: 'net_margin', group: 'Sinh lời', name: 'Biên lợi nhuận ròng', formula: 'LNST 60 / Doanh thu thuần 10', unit: '%',
    calc: (c) => div(c.is('60'), c.is('10')) },
  { id: 'roa', group: 'Sinh lời', name: 'ROA', formula: 'LNST 60 / Tổng tài sản bình quân (270)', unit: '%', needsAverage: true,
    calc: (c) => div(c.is('60'), c.bsAvg('270')) },
  { id: 'roe', group: 'Sinh lời', name: 'ROE', formula: 'LNST 60 / VCSH bình quân (400)', unit: '%', needsAverage: true,
    calc: (c) => div(c.is('60'), c.bsAvg('400')) },

  // Efficiency
  { id: 'asset_turnover', group: 'Hiệu quả hoạt động', name: 'Vòng quay tổng tài sản', formula: 'Doanh thu thuần 10 / Tổng tài sản bình quân (270)', unit: 'x', needsAverage: true,
    calc: (c) => div(c.is('10'), c.bsAvg('270')) },
  { id: 'dso', group: 'Hiệu quả hoạt động', name: 'Số ngày thu tiền (DSO)', formula: 'Phải thu khách hàng bình quân (131) / Doanh thu thuần 10 × số ngày', unit: 'days', needsAverage: true,
    calc: (c) => { const x = div(c.bsAvg('131'), c.is('10')); return x === null ? null : x * c.days; } },
  { id: 'dio', group: 'Hiệu quả hoạt động', name: 'Số ngày tồn kho (DIO)', formula: 'Hàng tồn kho bình quân (140) / Giá vốn 11 × số ngày', unit: 'days', needsAverage: true,
    calc: (c) => { const x = div(c.bsAvg('140'), c.is('11')); return x === null ? null : x * c.days; } },
  { id: 'dpo', group: 'Hiệu quả hoạt động', name: 'Số ngày trả tiền (DPO)', formula: 'Phải trả người bán bình quân (311) / Giá vốn 11 × số ngày', unit: 'days', needsAverage: true,
    calc: (c) => { const x = div(c.bsAvg('311'), c.is('11')); return x === null ? null : x * c.days; } },
  { id: 'ccc', group: 'Hiệu quả hoạt động', name: 'Chu kỳ tiền mặt (CCC)', formula: 'DSO + DIO − DPO', unit: 'days', needsAverage: true,
    calc: (c) => {
      const rev = c.is('10'); const cogs = c.is('11');
      const dso = div(c.bsAvg('131'), rev); const dio = div(c.bsAvg('140'), cogs); const dpo = div(c.bsAvg('311'), cogs);
      return dso === null || dio === null || dpo === null ? null : (dso + dio - dpo) * c.days;
    } },

  // Cash quality
  { id: 'cfo_to_net_income', group: 'Chất lượng dòng tiền', name: 'Dòng tiền HĐKD / LNST', formula: 'LCTT thuần HĐKD 20 / LNST 60', unit: 'x',
    calc: (c) => div(c.cf('20'), c.is('60')) },
  { id: 'ebitda', group: 'Chất lượng dòng tiền', name: 'EBITDA', formula: 'LNTT 50 + Chi phí lãi vay 23 + Khấu hao LCTT 02', unit: 'VND', needsIndirectCF: true,
    calc: (c) => ebitda(c) },
];

export function computeRatios(fs: FinancialStatements, periodDays = 365): RatioResult[] {
  const periodLabel = (p: PeriodKey) =>
    fs.incomeStatement?.periodLabels[PERIOD_INDEX[p]] || fs.balanceSheet?.periodLabels[PERIOD_INDEX[p]] || (p === 'current' ? 'Kỳ này' : 'Kỳ trước');
  const indirect = fs.cashFlowMethod === 'indirect';

  return RATIOS.map((def) => {
    const values: RatioValue[] = (['current', 'prior'] as PeriodKey[]).map((period) => {
      const base = { period, periodLabel: periodLabel(period) };
      if (def.needsAverage && period === 'prior') {
        return { ...base, value: null, note: 'Cần số dư đầu kỳ của năm trước' };
      }
      if (def.needsIndirectCF && !indirect) {
        return { ...base, value: null, note: 'Cần LCTT phương pháp gián tiếp (dòng 02)' };
      }
      const bs = getter(fs.balanceSheet, period);
      const ctx: Ctx = {
        bs,
        is: getter(fs.incomeStatement, period),
        cf: getter(fs.cashFlow, period),
        period,
        days: periodDays,
        indirect,
        bsAvg: (code) => avg(bs(code, 'current'), bs(code, 'prior')),
      };
      let value = def.calc(ctx);
      // Amounts are kept in the reported unit internally; convert to VND for display.
      if (value !== null && def.unit === 'VND') value *= fs.unitMultiplier;
      return { ...base, value, note: value === null ? 'Thiếu số liệu hoặc mẫu số bằng 0' : undefined };
    });
    return { id: def.id, group: def.group, name: def.name, formula: def.formula, unit: def.unit, values };
  });
}

export function formatRatio(value: number | null, unit: RatioUnit): string {
  if (value === null) return 'N/A';
  switch (unit) {
    case '%':
      return `${(value * 100).toFixed(1)}%`;
    case 'x':
      return `${value.toFixed(2)}x`;
    case 'days':
      return `${Math.round(value)} ngày`;
    case 'VND':
      return `${(value / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tỷ`;
  }
}

/** Chart series in billions of VND, derived from the mapped statements. */
export function buildChartData(fs: FinancialStatements) {
  const toBn = (v: number | null) => (v === null ? null : Math.round(((v * fs.unitMultiplier) / 1e9) * 10) / 10);
  const series = (stmt: Statement | undefined, fields: Record<string, string>) => {
    if (!stmt) return [];
    const rows = (['prior', 'current'] as PeriodKey[]).map((period) => {
      const row: Record<string, string | number | null> = { period: stmt.periodLabels[PERIOD_INDEX[period]] || period };
      let any = false;
      for (const [key, code] of Object.entries(fields)) {
        const v = toBn(stmt.items[code]?.values[PERIOD_INDEX[period]] ?? null);
        row[key] = v;
        if (v !== null) any = true;
      }
      return any ? row : null;
    });
    return rows.filter((x): x is Record<string, string | number | null> => x !== null);
  };
  return {
    revenueProfit: series(fs.incomeStatement, { revenue: '10', profit: '60' }),
    assets: series(fs.balanceSheet, { shortTerm: '100', longTerm: '200' }),
    liabilitiesAndEquity: series(fs.balanceSheet, { liabilities: '300', equity: '400' }),
    cashFlow: series(fs.cashFlow, { cfo: '20', cfi: '30', cff: '40' }),
  };
}
