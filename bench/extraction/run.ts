/**
 * Runs the app's extraction on every ground-truth report and scores it.
 *
 * It sends what the browser sends for a scanned PDF: the statement pages as one PDF part, then
 * the extraction prompt, with its JSON schema, through server/gemini.ts (same task settings, same
 * model order and fallback). The prompt is either the frozen baseline (prompts/v0-main.ts, the
 * prompt on main@9bac831) or, with --prompt-module, a module that exports
 * buildExtractPrompt(ctx), emptyContext() and EXTRACTION_SCHEMA; it then gets each report's
 * company name, ticker, industry_key and scope from the ground-truth file. With --self-check it also repeats the app's re-read: when the
 * first reading fails an identity check, ask `extract_second_opinion` and keep the reading with
 * fewer failures (src/components/FinancialAnalysis.tsx, handleExtractData).
 *
 * Usage:
 *   bash bench/extraction/fetch-pdfs.sh
 *   GEMINI_API_KEY=... npx tsx bench/extraction/run.ts --runs 3 --label baseline [--self-check]
 *     [--reports gas,hpg] [--model gemini-3.6-flash] [--prompt-module ../../src/finance/prompts.ts]
 * Writes bench/extraction/results/<label>.jsonl (scores) and results/raw/<label>/ (model output).
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { generate } from '../../server/gemini';
import * as v0 from './prompts/v0-main';
import { mapStatements } from '../../src/finance/mapper';
import { runChecks } from '../../src/finance/checks';
import type { ExtractedData } from '../../src/finance/types';
import { loadTruth } from './truth';
import { score } from './score';

const { values: args } = parseArgs({
  options: {
    runs: { type: 'string', default: '1' },
    'first-run': { type: 'string', default: '0' },
    label: { type: 'string', default: 'run' },
    reports: { type: 'string' },
    model: { type: 'string' },
    'prompt-module': { type: 'string' },
    'self-check': { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
  },
});
if (args.model) process.env.GEMINI_MODEL = args.model;
const here = new URL('.', import.meta.url).pathname;
type PromptModule = { buildExtractPrompt: (ctx: any) => string; emptyContext: () => any; EXTRACTION_SCHEMA: unknown };
const custom: PromptModule | null = args['prompt-module'] ? await import(new URL(args['prompt-module'], import.meta.url).href) : null;
const schema = custom ? custom.EXTRACTION_SCHEMA : v0.EXTRACTION_SCHEMA;
const promptFor = (t: ReturnType<typeof loadTruth>) =>
  custom
    ? custom.buildExtractPrompt({ ...custom.emptyContext(), companyName: t.company, ticker: t.ticker, industry: t.industry_key ?? 'other', reportScope: 'consolidated' })
    : v0.EXTRACTION_PROMPT;
const wanted = args.reports?.split(',').map((s) => s.trim().toUpperCase());
const files = readdirSync(here + 'ground-truth').filter((f) => f.endsWith('.json')).sort();
const outFile = `${here}results/${args.label}.jsonl`;
const rawDir = `${here}results/raw/${args.label}/`;
mkdirSync(rawDir, { recursive: true });

const fails = (d: ExtractedData) => runChecks(mapStatements(d)).filter((c) => c.status === 'fail').length;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The gateway already falls back from the primary to the fallback model. On a free key both can
// be rate-limited (429) or overloaded (503) at once; the harness then waits and retries, so a
// busy minute does not count as an extraction failure. Retries are recorded in `attempts`.
async function extract(task: 'extract' | 'extract_second_opinion', pdf: string, prompt: string) {
  const tries: unknown[] = [];
  for (let i = 0; i < 5; i++) {
    const r = await extractOnce(task, pdf, prompt);
    tries.push(r.attempts);
    if (r.ok || !(r.attempts ?? []).some((a: { status: number }) => a.status === 429 || a.status === 503)) return { ...r, attempts: tries };
    await sleep(60_000 * (i + 1));
  }
  return { ok: false as const, seconds: 0, error: 'still rate-limited after 5 tries', attempts: tries };
}

async function extractOnce(task: 'extract' | 'extract_second_opinion', pdf: string, prompt: string) {
  const t0 = Date.now();
  const r = await generate({ task, parts: [{ inlineData: { data: pdf, mimeType: 'application/pdf' } }, { text: prompt }], responseSchema: schema });
  const seconds = (Date.now() - t0) / 1000;
  if (r.status !== 200) return { ok: false as const, seconds, error: r.body.error, attempts: r.body.attempts };
  return { ok: true as const, seconds, text: r.body.text!, model: r.body.model, attempts: r.body.attempts };
}

for (const f of files) {
  const truth = loadTruth(here + 'ground-truth/' + f);
  if (wanted && !wanted.includes(truth.ticker)) continue;
  const pdfPath = `${here}pdfs/${truth.ticker}.pdf`;
  if (!existsSync(pdfPath)) throw new Error(`${pdfPath} missing: run bench/extraction/fetch-pdfs.sh`);
  const pdf = readFileSync(pdfPath).toString('base64');
  const prompt = promptFor(truth);
  if (args['dry-run']) {
    console.log(`--- ${truth.ticker}: ${pdf.length} base64 chars, prompt ${prompt.length} chars\n${prompt.slice(0, 600)}`);
    continue;
  }
  for (let run = Number(args['first-run']); run < Number(args['first-run']) + Number(args.runs); run++) {
    const rec: Record<string, unknown> = { label: args.label, ticker: truth.ticker, run, at: new Date().toISOString(), prompt: args['prompt-module'] ?? 'v0-main', model_env: process.env.GEMINI_MODEL ?? 'default' };
    const first = await extract('extract', pdf, prompt);
    rec.first = { ok: first.ok, seconds: first.seconds, model: first.ok ? first.model : null, attempts: first.attempts, error: first.ok ? undefined : first.error };
    if (first.ok) {
      let data: ExtractedData = JSON.parse(first.text || '{}');
      writeFileSync(`${rawDir}${truth.ticker}-${run}-first.json`, first.text);
      const s1 = score(truth, data);
      rec.first_score = { ...s1, errors: s1.errors.slice(0, 40) };
      let final = s1;
      const f1 = data.dynamicSheets?.length ? fails(data) : Infinity;
      if (args['self-check'] && f1 > 0) {
        const second = await extract('extract_second_opinion', pdf, prompt);
        rec.second = { ok: second.ok, seconds: second.seconds, model: second.ok ? second.model : null, attempts: second.attempts };
        if (second.ok) {
          const d2: ExtractedData = JSON.parse(second.text || '{}');
          writeFileSync(`${rawDir}${truth.ticker}-${run}-second.json`, second.text);
          if ((d2.dynamicSheets?.length ? fails(d2) : Infinity) < f1) {
            data = d2;
            final = score(truth, d2);
            rec.kept = 'second';
          } else rec.kept = 'first';
        }
      }
      rec.final_score = { ...final, errors: final.errors.slice(0, 40) };
      const e = final.engine;
      console.log(
        `${truth.ticker} run ${run}: ${(final.accuracy * 100).toFixed(2)}% (${final.correct}/${final.cells}), wrong ${final.wrong}, sign ${final.sign_only}, missing ${final.missing}; checks ${e.pass} pass / ${e.fail} fail; ${first.model} ${first.seconds.toFixed(0)}s${rec.kept ? `, self-check kept ${rec.kept}` : ''}`,
      );
    } else {
      console.log(`${truth.ticker} run ${run}: ERROR ${first.error}`);
    }
    appendFileSync(outFile, JSON.stringify(rec) + '\n');
  }
}
