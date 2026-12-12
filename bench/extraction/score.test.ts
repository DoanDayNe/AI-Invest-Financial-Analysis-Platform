import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { loadTruth, normalizedLines, checkLines, checkExtra } from './truth';
import { score } from './score';
import type { ExtractedData } from '../../src/finance/types';

const dir = new URL('./ground-truth/', import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

/** The ground truth rendered as an app extraction, keeping duplicate codes as separate rows. */
function asExtraction(t: ReturnType<typeof loadTruth>): ExtractedData {
  const fmt = (n: number | null) => (n === null ? '' : n < 0 ? `(${Math.abs(n).toLocaleString('de-DE')})` : n.toLocaleString('de-DE'));
  const names = { BS: ['Bảng cân đối kế toán', 'balance_sheet'], IS: ['Báo cáo kết quả kinh doanh', 'income_statement'], CF: ['Báo cáo lưu chuyển tiền tệ', 'cash_flow'] } as const;
  return {
    companyName: t.company,
    unit: 'VND',
    dynamicSheets: (['BS', 'IS', 'CF'] as const).map((s) => ({
      sheetName: names[s][0],
      sheetType: names[s][1],
      headers: ['Chỉ tiêu', 'Năm nay', 'Năm trước'],
      rows: t.lines.filter((l) => l.statement === s).map((l) => ({ indentLevel: 1, code: l.code, cells: [l.code, fmt(l.current), fmt(l.prior)] })),
    })),
  } as ExtractedData;
}

describe('extraction ground truth', () => {
  it('has at least 6 reports', () => expect(files.length).toBeGreaterThanOrEqual(6));

  it.each(files)('%s passes every app identity check (or a documented extra identity)', (f) => {
    const t = loadTruth(dir + f);
    const covered = new Set((t.extra_identities ?? []).map((x) => x.target.replace('.', '-')));
    const failed = checkLines(normalizedLines(t)).filter((r) => r.status === 'fail' && !covered.has(r.id));
    expect(failed.map((r) => `${r.id}[${r.period}]`)).toEqual([]);
    expect(checkExtra(t)).toEqual([]);
  });
});

describe('scorer', () => {
  const t = loadTruth(dir + 'dgc-2025.json');

  it('scores the ground truth itself at 100%', () => {
    const s = score(t, asExtraction(t));
    expect(s.accuracy).toBe(1);
    expect(s.cells).toBe(t.lines.length * 2);
  });

  it('counts a one-digit misread, a sign flip and a missing line', () => {
    const x = asExtraction(t);
    const bs = x.dynamicSheets[0].rows;
    bs.find((r) => r.code === '111')!.cells[1] = '761.875.666.762'; // one digit
    bs.find((r) => r.code === '137')!.cells[1] = '4.979.969.415'; // parentheses dropped
    x.dynamicSheets[0].rows = bs.filter((r) => r.code !== '152');
    const s = score(t, x);
    expect([s.wrong, s.sign_only, s.missing]).toEqual([1, 1, 2]);
    expect(s.engine.failed_ids).toContain('BS-110[current]');
  });

  it('matches duplicate codes in order (VNM prints two CF lines under 02)', () => {
    const v = loadTruth(dir + 'vnm-2025.json');
    expect(v.lines.filter((l) => l.statement === 'CF' && l.code === '02')).toHaveLength(2);
    expect(score(v, asExtraction(v)).accuracy).toBe(1);
  });
});



