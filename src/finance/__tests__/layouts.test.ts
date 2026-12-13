/**
 * Layout variants seen in real FY2025 audited reports (bench/extraction/ground-truth), fed to the
 * engine exactly as printed: duplicate codes as separate rows, expenses with the printed sign,
 * non-standard codes kept. Every identity must pass and ratios must not flip sign.
 */
import { describe, expect, it } from 'vitest';
import mwg from '../../../bench/extraction/ground-truth/mwg-2025.json';
import vnm from '../../../bench/extraction/ground-truth/vnm-2025.json';
import dgc from '../../../bench/extraction/ground-truth/dgc-2025.json';
import { mapStatements } from '../mapper';
import { runChecks } from '../checks';
import { computeRatios } from '../ratios';
import type { ExtractedData } from '../types';

type Line = { statement: string; code: string; current: number | null; prior: number | null };
const NAMES = { BS: 'Bảng cân đối kế toán hợp nhất', IS: 'Báo cáo kết quả hoạt động kinh doanh hợp nhất', CF: 'Báo cáo lưu chuyển tiền tệ hợp nhất' };
const LABELS: Record<string, string> = { 'CF.01': 'Lợi nhuận trước thuế', 'CF.02': 'Khấu hao tài sản cố định' };
const fmt = (n: number | null) => (n === null ? '' : n === 0 ? '-' : n < 0 ? `(${Math.abs(n).toLocaleString('de-DE')})` : n.toLocaleString('de-DE'));

function asPrinted(lines: Line[], extra: { statement: string; code: string; cells: string[] }[] = []): ExtractedData {
  return {
    companyName: '',
    unit: 'VND',
    dynamicSheets: (['BS', 'IS', 'CF'] as const).map((s) => ({
      sheetName: NAMES[s],
      headers: ['Chỉ tiêu', 'Năm nay', 'Năm trước'],
      rows: [
        ...lines.filter((l) => l.statement === s).map((l) => ({ indentLevel: 1, code: l.code, cells: [LABELS[`${s}.${l.code}`] ?? l.code, fmt(l.current), fmt(l.prior)] })),
        ...extra.filter((x) => x.statement === s).map((x) => ({ indentLevel: 1, code: x.code, cells: x.cells })),
      ],
    })),
  };
}
const failed = (d: ExtractedData) => runChecks(mapStatements(d)).filter((c) => c.status === 'fail').map((c) => `${c.id}[${c.period}]`);

describe('MWG: expenses printed in parentheses, CF 28 in investing', () => {
  const fs = mapStatements(asPrinted(mwg.lines as Line[]));

  it('passes every identity as printed', () => expect(failed(asPrinted(mwg.lines as Line[]))).toEqual([]));

  it('turns cost lines positive and leaves profit lines alone', () => {
    const is = fs.incomeStatement!.items;
    expect(is['11'].values[0]).toBe(124926268219546);
    expect(is['51'].values[0]).toBe(1721559523168);
    expect(is['52'].values[0]).toBe(-161114825617); // deferred tax income
    expect(is['40'].values[0]).toBe(-31012906028);
    expect(is['24'].values[1]).toBe(-44596454899);
    expect(fs.warnings.some((w) => w.includes('parentheses'))).toBe(true);
  });

  it('gives a gross margin below 100% (it was 180% before the fix)', () => {
    const gm = computeRatios(fs).find((r) => r.id === 'gross_margin')!.values[0].value!;
    expect(gm).toBeCloseTo((155928145619367 - 124926268219546) / 155928145619367, 6);
  });

  it('does not list CF 28 as "assumed zero" for a report without it', () => {
    const cf30 = runChecks(mapStatements(asPrinted(dgc.lines as Line[]))).find((c) => c.id === 'CF-30')!;
    expect(cf30.status).toBe('pass');
    expect(cf30.assumedZero).not.toContain('LCTT 28');
  });
});

describe('VNM: two CF lines under 02 and under 05, CF 62 before 70', () => {
  it('adds lines that share a code and passes every identity', () => {
    const d = asPrinted(vnm.lines as Line[]);
    expect(failed(d)).toEqual([]);
    expect(mapStatements(d).cashFlow!.items['02'].values[0]).toBe(2116245292358 + 246658001560);
  });

  it('ignores a repeated row with the same amounts (profit carried to the next page)', () => {
    const d = asPrinted(vnm.lines as Line[], [{ statement: 'IS', code: '60', cells: ['LNST (mang sang)', '9.413.589.732.469', '9.452.892.989.948'] }]);
    expect(mapStatements(d).incomeStatement!.items['60'].values[0]).toBe(9413589732469);
    expect(failed(d)).toEqual([]);
  });
});

describe('standard layout is unchanged', () => {
  it('DGC: no sign flip, no warnings', () => {
    const fs = mapStatements(asPrinted(dgc.lines as Line[]));
    expect(fs.warnings).toEqual([]);
    expect(fs.incomeStatement!.items['52'].values[0]).toBe(-6046383998);
  });
});
