import { describe, expect, it } from 'vitest';
import { gasData, gasLines } from './gasData';
import { mapStatements } from '../mapper';
import { runChecks } from '../checks';
import { computeRatios } from '../ratios';
import { computeScores } from '../scores';
import { buildInsights } from '../insights';
import { compareToNso } from '../nso';
import { formatFlagValue } from '../footnotes';
import { INDUSTRIES } from '../industries';
import {
  EXTRACTION_SCHEMA, FACTS_SCHEMA, buildAnalysisPrompt, buildExtractPrompt, buildFactsPrompt, buildNotesPrompt,
  change, emptyContext, fmtBn, keyFiguresTable, normalizeProfile, splitPromptSources, type CompanyContext,
} from '../prompts';
import { checkCommentary } from '../commentaryCheck';

const ctx: CompanyContext = {
  companyName: 'Tổng Công ty Khí Việt Nam - CTCP',
  ticker: 'GAS',
  industry: 'utilities_power_gas_water',
  reportScope: 'consolidated',
  principalActivities: 'Thu gom, vận chuyển, chế biến, phân phối và kinh doanh khí và sản phẩm khí',
  lens: 'credit',
};

function analysisPrompt(c: CompanyContext, data = gasData) {
  const fs = mapStatements(data);
  const checks = runChecks(fs);
  const ratios = computeRatios(fs);
  const scores = computeScores(fs, checks);
  return buildAnalysisPrompt({
    ctx: c, fs, ratios, scores, checks,
    insights: buildInsights(fs, ratios, scores, checks),
    nso: { sector: 'Sản xuất và phân phối điện', rows: compareToNso(fs, 'Sản xuất và phân phối điện'), sourceLine: 'Cục Thống kê, Sách trắng 2026' },
    benchmark: { label: '', rows: [] },
    redFlags: [],
    formatFlag: formatFlagValue,
    notesSummary: null,
  });
}

describe('prompt context', () => {
  it('puts company, ticker, scope and industry traits into the analysis prompt', () => {
    const p = analysisPrompt(ctx);
    expect(p).toContain('Tổng Công ty Khí Việt Nam - CTCP (mã chứng khoán GAS)');
    expect(p).toContain('báo cáo tài chính hợp nhất');
    expect(p).toContain('Ngành: Tiện ích: điện, khí, nước.');
    expect(p).toContain('Đặc điểm BÌNH THƯỜNG của ngành');
    expect(p).toContain('Góc nhìn tín dụng cho ngành này');
    expect(p).toContain('TỜ TRÌNH THẨM ĐỊNH TÍN DỤNG');
    expect(p).not.toMatch(/undefined|NaN/);
  });

  it('switches the task and persona with the lens', () => {
    const inv = analysisPrompt({ ...ctx, lens: 'investment' });
    expect(inv).toContain('NHÀ ĐẦU TƯ CỔ PHIẾU');
    expect(inv).toContain('KHÔNG đưa khuyến nghị mua/bán');
    expect(inv).not.toContain('Góc nhìn tín dụng cho ngành này');
  });

  it('asks the model to identify the industry itself when the user has not', () => {
    const p = analysisPrompt({ ...emptyContext(), companyName: 'X' });
    expect(p).toContain('Tự xác định ngành');
    expect(p).not.toContain('[ĐẶC THÙ NGÀNH]');
  });

  it('every industry profile is free of numeric thresholds (rule 5: no invented figures)', () => {
    for (const i of INDUSTRIES) {
      const text = [i.businessModel, ...i.normalTraits, ...i.risks, ...i.creditLens].join(' ');
      expect(text, i.key).not.toMatch(/\d+(?:[,.]\d+)?\s*(%|lần|ngày)/);
    }
  });
});

describe('numbers in the analysis prompt come from code', () => {
  const p = analysisPrompt(ctx);
  const v = (s: string, code: string) => gasLines.find((l) => l.statement === s && l.code === code)!;

  it('shows key figures in billions with the change computed in code', () => {
    const rev = v('IS', '10');
    const table = keyFiguresTable(mapStatements(gasData));
    expect(table).toContain(`| KQKD 10 | Doanh thu thuần | ${fmtBn(rev.current, 1)} | ${fmtBn(rev.prior, 1)} |`);
    const ch = change(rev.current, rev.prior)!;
    expect(table).toContain(`${(ch * 100).toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);
  });

  it('supplies total borrowings and simple free cash flow so the model does not add them up', () => {
    const fcf = v('CF', '20').current + v('CF', '21').current;
    expect(p).toContain(`Dòng tiền tự do đơn giản (LCTT 20 + LCTT 21, tức CFO trừ chi mua sắm TSCĐ): ${fmtBn(fcf, 1)}`);
    expect(p).toContain(`Tổng nợ vay (320 + 338): ${fmtBn(v('BS', '320').current + v('BS', '338').current, 1)}`);
  });

  it('reports all identities passing for the real report', () => {
    expect(p).toMatch(/\[ĐẲNG THỨC KẾ TOÁN: 79\/79 khớp\]/);
  });

  it('warns when an identity fails', () => {
    const bad = structuredClone(gasData);
    bad.dynamicSheets[0].rows.find((r) => r.code === '336')!.cells[1] = '17.230.392.623';
    expect(analysisPrompt(ctx, bad)).toContain('KHÔNG KHỚP');
  });
});

describe('extraction, facts and notes prompts', () => {
  it('extraction prompt carries the context only when something is known', () => {
    expect(buildExtractPrompt(emptyContext())).not.toContain('[BỐI CẢNH DOANH NGHIỆP]');
    const p = buildExtractPrompt(ctx);
    expect(p).toContain('mã chứng khoán GAS');
    expect(p).toContain('LƯU Ý NGÀNH');
    expect(p).not.toContain('Mục đích phân tích'); // the lens does not matter for copying numbers
  });

  it('extraction feedback is appended', () => {
    expect(buildExtractPrompt(ctx, 'Dòng 336 sai')).toContain('"Dòng 336 sai"');
  });

  it('schemas ask for scope, form and business profile', () => {
    expect(EXTRACTION_SCHEMA.required).toEqual(expect.arrayContaining(['reportScope', 'statementForm']));
    expect(FACTS_SCHEMA.required).toContain('businessProfile');
    expect(FACTS_SCHEMA.required).toContain('auditOpinion');
    expect(buildFactsPrompt(emptyContext())).toContain('businessProfile');
  });

  it('notes prompt adapts to the lens and the industry notes', () => {
    const credit = buildNotesPrompt(ctx, 'pdf');
    expect(credit).toContain('thẩm định tín dụng');
    expect(credit).toContain('Chi phí XDCB dở dang theo dự án');
    expect(credit).toContain('tài sản nào đã bị thế chấp cho chủ nợ khác');
    expect(buildNotesPrompt({ ...ctx, lens: 'investment' }, 'text')).not.toContain('tài sản nào đã bị thế chấp');
  });

  it('normalizeProfile rejects guesses it cannot use', () => {
    expect(normalizeProfile({ principalActivities: 'Khí', ticker: 'gas', industry: 'oil_gas', page: 7, quote: 'q' })).toMatchObject({ ticker: 'GAS', industry: 'oil_gas' });
    expect(normalizeProfile({ ticker: 'Không rõ', industry: 'banana' })).toMatchObject({ ticker: null, industry: 'other' });
    expect(normalizeProfile(null)).toBeNull();
  });
});

describe('commentary check', () => {
  const source = '| KQKD 10 | Doanh thu thuần | 118.093 tỷ đồng | 103.500 tỷ đồng | +14,1% |\n- ROE: 18,4%\n- Khả năng trả lãi: 25,31 lần';
  it('accepts numbers quoted or rounded from the data', () => {
    const r = checkCommentary('Doanh thu đạt 118.093 tỷ đồng (khoảng 118,1 nghìn tỷ đồng), tăng 14,1%; ROE 18% và khả năng trả lãi 25,3 lần.', source);
    expect(r.unmatched).toEqual([]);
    expect(r.checked).toBe(5);
  });
  it('flags a number the model computed or invented', () => {
    const r = checkCommentary('Biên lợi nhuận ròng là 12,7% và DSCR đạt 3,1 lần.', source);
    expect(r.unmatched.map((u) => u.text)).toEqual(['12,7%', '3,1 lần']);
  });
  it('reads raw VND amounts from the notes as the same quantity', () => {
    const r = checkCommentary('Chi phí XDCB dở dang 2.876,9 tỷ đồng.', 'XDCB dở dang: 2.876.892.162.239 VND');
    expect(r).toMatchObject({ checked: 1, matched: 1 });
  });
  it('counts numbers found only in the AI notes summary apart', () => {
    const r = checkCommentary('TSCĐ thế chấp còn lại 38,1 tỷ đồng; ROE 18,4%.', source, 'giá trị còn lại 38.080.007.714 VND');
    expect(r).toMatchObject({ checked: 2, matched: 1, fromUnverified: 1, unmatched: [] });
  });
  it('splits the analysis prompt into code numbers and the AI notes summary', () => {
    const fs = mapStatements(gasData);
    const checks = runChecks(fs);
    const ratios = computeRatios(fs);
    const scores = computeScores(fs, checks);
    const p = buildAnalysisPrompt({ ctx, fs, ratios, scores, checks, insights: [], nso: { sector: 'x', rows: [], sourceLine: 'x' }, benchmark: { label: '', rows: [] }, redFlags: [], formatFlag: formatFlagValue, notesSummary: 'Tóm tắt AI: 12.679 tỷ đồng' });
    const s = splitPromptSources(p);
    expect(s.unverified).toContain('12.679 tỷ đồng');
    expect(s.verified).not.toContain('12.679 tỷ đồng');
    expect(s.verified).toContain('[NHIỆM VỤ]');
  });
  it('skips sentences marked as outside information', () => {
    const r = checkCommentary('Giá dầu Brent giảm 15% trong năm [nguồn ngoài: Reuters]. ROE 18,4%.', source);
    expect(r).toMatchObject({ checked: 1, matched: 1 });
  });
});
