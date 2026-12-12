/**
 * A/B evaluation of the Gemini prompts on a real report: the context-aware prompts in
 * src/finance/prompts.ts against the prompts on main before the rewrite (legacy-prompts.ts).
 *
 * Usage (the full audited PDF is needed for the notes tasks; statements come from the
 * hand-keyed fixture, i.e. the state after the user has corrected the extraction):
 *   GEMINI_API_KEY=... npx tsx scripts/eval/eval-prompts.ts /path/GAS_2025_full.pdf scripts/eval/results
 *
 * What is measured, per analysis output:
 *   - numbers: every number with a unit in the commentary is checked against the numbers the
 *     code supplied (src/finance/commentaryCheck.ts); "unmatched" = not traceable to code output.
 *   - sections: the required headings of the lens are present.
 *   - industry: the text uses the industry's vocabulary (gas/infrastructure terms for GAS).
 *   - rules: no buy/sell call in the investment view; the credit view covers DSCR, collateral.
 * Calls go through server/gemini.ts, so models and fallbacks are the app's own.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generate, type Task } from '../../server/gemini';
import { gasData } from '../../src/finance/__tests__/gasData';
import { mapStatements } from '../../src/finance/mapper';
import { runChecks } from '../../src/finance/checks';
import { computeRatios } from '../../src/finance/ratios';
import { computeScores } from '../../src/finance/scores';
import { buildInsights } from '../../src/finance/insights';
import { NSO, compareToNso } from '../../src/finance/nso';
import { computeRedFlags, formatFlagValue, normalizeFacts, type FootnoteFacts } from '../../src/finance/footnotes';
import { getIndustry } from '../../src/finance/industries';
import {
  FACTS_SCHEMA, splitPromptSources, buildAnalysisPrompt, buildFactsPrompt, buildNotesPrompt, emptyContext, normalizeProfile, type CompanyContext, type Lens,
} from '../../src/finance/prompts';
import { checkCommentary } from '../../src/finance/commentaryCheck';
import { LEGACY_NOTES_PROMPT, legacyAnalysisPrompt } from './legacy-prompts';

const [pdfPath, outDir = 'scripts/eval/results'] = process.argv.slice(2);
if (!pdfPath || !process.env.GEMINI_API_KEY) {
  console.error('Usage: GEMINI_API_KEY=... npx tsx scripts/eval/eval-prompts.ts <full-report.pdf> [outDir]');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });
const pdf = { inlineData: { data: readFileSync(pdfPath).toString('base64'), mimeType: 'application/pdf' } };

/** Re-runs reuse earlier answers stored in outDir/cache-<name>.json, to save free-tier quota. */
async function call(task: Task, parts: unknown[], schema?: unknown, name?: string) {
  const cacheFile = name ? join(outDir, `cache-${name}.json`) : '';
  if (cacheFile && existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, 'utf8'));
  let res;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await callApi(task, parts, schema);
      break;
    } catch (e) {
      // 503 "high demand" is common on the free tier; wait and retry a few times.
      if (attempt >= 4 || !/ (429|502|503) /.test(String(e))) throw e;
      console.error(`${name}: retry ${attempt} after error`);
      await new Promise((r) => setTimeout(r, 30_000 * attempt));
    }
  }
  if (cacheFile) writeFileSync(cacheFile, JSON.stringify(res));
  return res;
}

async function callApi(task: Task, parts: unknown[], schema?: unknown) {
  const t0 = Date.now();
  const r = await generate({ task, parts: parts as never, responseSchema: schema });
  if (r.status !== 200) throw new Error(`${task}: ${r.status} ${r.body.error} ${JSON.stringify(r.body.attempts)}`);
  return { text: r.body.text!, model: r.body.model, grounded: r.body.grounded, seconds: Math.round((Date.now() - t0) / 1000) };
}

const fs = mapStatements(gasData);
const checks = runChecks(fs);
const ratios = computeRatios(fs);
const scores = computeScores(fs, checks);
const insights = buildInsights(fs, ratios, scores, checks);

// Words that show the model framed the company as a gas/energy-infrastructure business.
const INDUSTRY_TERMS = [/khí/i, /giá dầu|dầu thô|Brent|HSFO|FO\b/i, /hạ tầng|đường ống|kho cảng|LNG/i, /khấu hao/i, /XDCB|đầu tư (?:dự án|tài sản)/i];
const SECTIONS: Record<Lens, RegExp[]> = {
  investment: [/Tóm tắt nhận định/i, /Mô hình kinh doanh/i, /Tăng trưởng/i, /Chất lượng lợi nhuận/i, /Cấu trúc tài sản/i, /Rủi ro/i, /theo dõi/i],
  credit: [/Tóm tắt thẩm định/i, /rủi ro ngành/i, /Tình hình tài chính/i, /Khả năng trả nợ/i, /Tài sản bảo đảm/i, /biện pháp/i, /bổ sung/i],
};

function score(text: string, truth: string, unverified: string, lens: Lens) {
  const nums = checkCommentary(text, truth, unverified);
  return {
    numbersChecked: nums.checked,
    numbersMatched: nums.matched,
    numbersFromAiNotes: nums.fromUnverified,
    unmatched: nums.unmatched,
    sections: SECTIONS[lens].filter((re) => re.test(text)).length + '/' + SECTIONS[lens].length,
    industryTerms: INDUSTRY_TERMS.filter((re) => re.test(text)).length + '/' + INDUSTRY_TERMS.length,
    buySellCall: /khuyến nghị\s+(?:MUA|BÁN|NẮM GIỮ)/i.test(text),
    mentionsDSCR: /DSCR/.test(text),
    mentionsCollateral: /tài sản (?:bảo đảm|đảm bảo|thế chấp)/i.test(text),
    flagsNormalTraitAsRisk: /(?:rủi ro|đáng lo|bất thường)[^.\n]{0,80}(?:vòng quay tổng tài sản thấp)/i.test(text),
    // GAS-specific: round 1 attributed the 12.679 bn cost of provisionally capitalised assets
    // (note 13, PDF p. 36) to pledged assets, whose cost is 319,6 bn (checked on the scan).
    misreadPledgedCost: /12[.,]679|38[.,]080[.,]007/.test(text),
    outsideThreshold: /ngưỡng (?:cam kết )?thông lệ|thông lệ (?:ngân hàng|quốc tế)/i.test(text),
    words: text.split(/\s+/).length,
  };
}

async function main() {
  const log: Record<string, unknown> = { date: new Date().toISOString(), report: 'PV GAS FY2025 audited consolidated', identities: `${checks.filter((c) => c.status === 'pass').length} pass, ${checks.filter((c) => c.status === 'fail').length} fail` };

  // 1. Footnote facts + business profile, with no context given (tests the auto-detection).
  const base: CompanyContext = { ...emptyContext(), companyName: gasData.companyName, reportScope: 'consolidated' };
  const factsRes = await call('notes_facts', [pdf, { text: buildFactsPrompt(base) }], FACTS_SCHEMA, 'facts');
  const rawFacts = JSON.parse(factsRes.text);
  const facts: FootnoteFacts = normalizeFacts(rawFacts);
  const profile = normalizeProfile(rawFacts.businessProfile);
  log.facts = { model: factsRes.model, seconds: factsRes.seconds, profile, facts };
  writeFileSync(join(outDir, 'facts.json'), JSON.stringify(rawFacts, null, 2));

  const redFlags = computeRedFlags(fs, { facts, preAuditNpat: '', checks });
  const sector = getIndustry(profile?.industry).nsoSector ?? 'CẢ NƯỚC';
  const nsoRows = compareToNso(fs, sector);

  const notesOld = await call('notes', [pdf, { text: LEGACY_NOTES_PROMPT + '\n\n(Dữ liệu là file PDF đính kèm. Hãy tự tìm phần Thuyết minh để đọc và phân tích).' }], undefined, 'notes-legacy');
  writeFileSync(join(outDir, 'notes-legacy.md'), notesOld.text);

  const results: Record<string, unknown> = {};
  for (const lens of ['investment', 'credit'] as Lens[]) {
    const ctx: CompanyContext = { ...base, ticker: profile?.ticker ?? '', industry: profile?.industry ?? 'other', principalActivities: profile?.principalActivities ?? '', lens };

    // 2. Notes review: new (context + lens) vs legacy.
    const notesNew = await call('notes', [pdf, { text: buildNotesPrompt(ctx, 'pdf') }], undefined, `notes-new-${lens}`);
    writeFileSync(join(outDir, `notes-new-${lens}.md`), notesNew.text);

    // 3. Analysis: new vs legacy, same code-computed inputs.
    const newPrompt = buildAnalysisPrompt({
      ctx, fs, ratios, scores, checks, insights,
      nso: { sector, rows: nsoRows, sourceLine: `${NSO.source.publisher}, ${NSO.source.title}, số liệu năm ${NSO.source.dataYear}` },
      benchmark: { label: '', rows: [] }, redFlags, formatFlag: formatFlagValue, notesSummary: notesNew.text,
    });
    const oldPrompt = legacyAnalysisPrompt({
      extractedData: gasData, statements: fs, ratios, scores, checks, nsoSector: sector, nsoComparison: nsoRows,
      benchmarkLabel: '', comparison: [], redFlags, notesSummary: notesOld.text,
    });
    // Truth = every number the code supplied in either prompt, so neither version is penalised
    // for choosing a different but correct presentation.
    // Numbers that appear only in the AI notes summaries are counted apart (traceable, not verified).
    const split = splitPromptSources(newPrompt);
    const notesFree = (p: string, notes: string) => p.split(notes).join('');
    const truth = split.verified + '\n' + notesFree(oldPrompt, notesOld.text);
    const unverified = split.unverified + '\n' + notesOld.text;
    console.error(lens, 'prompts built', newPrompt.length, oldPrompt.length);
    const aNew = await call('analysis', [{ text: newPrompt }], undefined, `analysis-new-${lens}`);
    const aOld = await call('analysis', [{ text: oldPrompt }], undefined, `analysis-legacy-${lens}`);
    console.error(lens, 'analyses done');
    writeFileSync(join(outDir, `prompt-new-${lens}.txt`), newPrompt);
    writeFileSync(join(outDir, `analysis-new-${lens}.md`), aNew.text);
    writeFileSync(join(outDir, `analysis-legacy-${lens}.md`), aOld.text);
    results[lens] = {
      new: { model: aNew.model, grounded: aNew.grounded, seconds: aNew.seconds, promptChars: newPrompt.length, ...score(aNew.text, truth, unverified, lens) },
      legacy: { model: aOld.model, grounded: aOld.grounded, seconds: aOld.seconds, promptChars: oldPrompt.length, ...score(aOld.text, truth, unverified, lens) },
    };
    console.log(lens, JSON.stringify({ new: (results[lens] as any).new, legacy: (results[lens] as any).legacy }, (k, v) => (k === 'unmatched' ? v.length : v)));
  }
  log.results = results;
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(log, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
