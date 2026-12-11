/**
 * Footnote red flags on the real PV GAS FY2025 statements. The footnote amounts below are
 * SYNTHETIC test inputs, built as fractions of real statement lines so each threshold can be
 * crossed on purpose; they are not PV GAS's actual disclosures.
 */
import { describe, expect, it } from 'vitest';
import fx from './fixtures/gas-2025-consolidated.json';
import { mapStatements } from '../mapper';
import { runChecks } from '../checks';
import { computeRedFlags, emptyFacts, normalizeFacts, type FootnoteFacts } from '../footnotes';
import type { ExtractedData } from '../types';

type FxLine = { statement: 'BS' | 'IS' | 'CF'; code: string; current: number; prior: number };
const lines = fx.lines as FxLine[];
const fmt = (n: number) => (n < 0 ? `(${Math.abs(Math.round(n)).toLocaleString('de-DE')})` : Math.round(n).toLocaleString('de-DE'));
const data: ExtractedData = {
  companyName: fx.company,
  unit: 'VND',
  dynamicSheets: (['BS', 'IS', 'CF'] as const).map((s) => ({
    sheetName: s === 'BS' ? 'Bảng cân đối kế toán hợp nhất' : s === 'IS' ? 'Báo cáo kết quả hoạt động kinh doanh hợp nhất' : 'Báo cáo lưu chuyển tiền tệ hợp nhất',
    headers: ['Chỉ tiêu', 'Số cuối năm', 'Số đầu năm'],
    rows: lines.filter((l) => l.statement === s).map((l) => ({
      indentLevel: 1, code: l.code,
      cells: [s === 'CF' && l.code === '02' ? 'Khấu hao tài sản cố định' : s === 'CF' && l.code === '01' ? 'Lợi nhuận trước thuế' : l.code, fmt(l.current), fmt(l.prior)],
    })),
  })),
};
const v = (s: FxLine['statement'], code: string, i: 0 | 1 = 0) => {
  const l = lines.find((x) => x.statement === s && x.code === code)!;
  return i === 0 ? l.current : l.prior;
};

const fs = mapStatements(data);
const checks = runChecks(fs);
const withFacts = (patch: Partial<FootnoteFacts>) => ({ ...emptyFacts(), ...patch });
const amount = (current: number | null, prior: number | null = null, page = 42) => ({
  current: current === null ? null : fmt(current), prior: prior === null ? null : fmt(prior), page, quote: 'Cộng',
});
const flag = (facts: FootnoteFacts, id: string, pre?: string) => computeRedFlags(fs, { facts, preAuditNpat: pre, checks }).find((f) => f.id === id)!;

describe('footnote red flags', () => {
  it('returns null with the missing fact named, never an estimate, when the model found nothing', () => {
    const out = computeRedFlags(fs, { facts: emptyFacts(), checks });
    const rp = out.find((f) => f.id === 'rp_receivables_share')!;
    expect(rp.value).toBeNull();
    expect(rp.missing).toEqual(['Thuyết minh: phải thu bên liên quan']);
    expect(out.find((f) => f.id === 'audit_opinion')!.tone).toBe('na');
  });

  it('flags a qualified opinion as bad and an emphasis-of-matter paragraph as watch', () => {
    const q = withFacts({ auditOpinion: { type: 'qualified', emphasisOfMatter: false, page: 3, quote: 'Cơ sở của ý kiến kiểm toán ngoại trừ' } });
    expect(flag(q, 'audit_opinion').tone).toBe('bad');
    expect(flag(q, 'audit_opinion').evidence[0]).toContain('tr. 3');
    const e = withFacts({ auditOpinion: { type: 'unqualified', emphasisOfMatter: true, page: 3, quote: '' } });
    expect(flag(e, 'audit_opinion').tone).toBe('watch');
  });

  it('applies the 5% pre/post-audit profit gap of Circular 96/2020 Art. 14(4)(c)', () => {
    const npat = v('IS', '60');
    const at = (pre: number) => flag(emptyFacts(), 'audit_profit_gap', fmt(pre));
    expect(at(npat / 1.049).tone).toBe('good'); // post-audit 4.9% above pre-audit
    expect(at(npat / 1.051).tone).toBe('bad'); // 5.1%
    expect(at(npat / 1.051).value).toBeCloseTo(0.051, 3);
    expect(at(-npat).label).toBe('Đổi chiều lãi/lỗ sau kiểm toán');
    expect(flag(emptyFacts(), 'audit_profit_gap').value).toBeNull();
  });

  it('computes related-party receivables over total assets and rejects an amount above total receivables', () => {
    const ta = v('BS', '270');
    const f = flag(withFacts({ relatedPartyReceivables: amount(0.12 * ta) }), 'rp_receivables_share');
    expect(f.value).toBeCloseTo(0.12, 6);
    expect(f.tone).toBe('watch');
    const tooBig = flag(withFacts({ relatedPartyReceivables: amount(v('BS', '130') + v('BS', '210') + 1e9) }), 'rp_receivables_share');
    expect(tooBig.value).toBeNull();
    expect(tooBig.inconsistency).toBeDefined();
  });

  it('measures other receivables growth against revenue growth from the statements alone', () => {
    const or = (i: 0 | 1) => v('BS', '136', i) + v('BS', '216', i);
    const expected = or(0) / or(1) - 1 - (v('IS', '10') / v('IS', '10', 1) - 1);
    expect(flag(emptyFacts(), 'other_receivables_growth').value).toBeCloseTo(expected, 12);
  });

  it('treats guarantees given for others as a contingent liability over equity', () => {
    const g = flag(withFacts({ guaranteesForOthers: amount(0.05 * v('BS', '400')) }), 'guarantees_to_equity');
    expect(g.value).toBeCloseTo(0.05, 6);
    expect(g.tone).toBe('watch');
    expect(flag(withFacts({ guaranteesForOthers: amount(0) }), 'guarantees_to_equity').tone).toBe('good');
  });

  it('withholds statement-based flags, but not the audit opinion, when an identity fails', () => {
    const bad = structuredClone(data);
    bad.dynamicSheets[0].rows.find((r) => r.code === '336')!.cells[1] = fmt(17_230_392_623);
    const bfs = mapStatements(bad);
    const facts = withFacts({ auditOpinion: { type: 'qualified', emphasisOfMatter: false, page: 3, quote: '' }, relatedPartyReceivables: amount(1e9) });
    const out = computeRedFlags(bfs, { facts, checks: runChecks(bfs) });
    expect(out.find((f) => f.id === 'audit_opinion')!.tone).toBe('bad');
    expect(out.filter((f) => f.id !== 'audit_opinion').every((f) => f.blocked && f.value === null)).toBe(true);
  });

  it('normalizes a malformed model answer into nulls instead of crashing', () => {
    const n = normalizeFacts({ auditOpinion: { type: 'great' }, pledgedAssets: { current: 123, page: '7' } });
    expect(n.auditOpinion.type).toBe('unknown');
    expect(n.pledgedAssets).toEqual({ current: '123', prior: null, page: null, quote: '' });
    expect(n.guaranteesForOthers.current).toBeNull();
  });
});
