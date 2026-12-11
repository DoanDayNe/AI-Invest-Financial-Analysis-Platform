# Extraction accuracy benchmark (P2 ground truth)

How accurately does the app copy the three primary statements out of a real audited Vietnamese report? This folder holds a hand-verified answer key for six reports and a harness that runs the app's own extraction call against it.

## Ground truth
| Ticker | Industry | Statement pages (PDF) | Lines with a VAS code | Cells (line x period) |
|---|---|---|---|---|
| DGC | Chemicals (yellow phosphorus, fertiliser inputs) | 8-13 | 114 | 228 |
| FPT | IT services, telecom, education | 8-14 | 139 | 278 |
| GAS | Gas processing, transport, LPG | 9-13 | 124 | 248 |
| HPG | Steel | 7-12 | 129 | 258 |
| MWG | Retail | 7-11 | 115 | 230 |
| VNM | Dairy | 7-14 | 132 | 264 |
| **Total** | 6 industries | | **753** | **1,506** |

All six are FY2025 audited consolidated reports (Circular 202/2014), downloaded from the public Vietstock archive (`source_url` in each file). All six PDFs are scans with no text layer, so the model has to read images.

**How the answer key was built**
1. Tesseract OCR produced a first draft of every coded row (code, current, prior).
2. Every page was then compared by eye against the scanned image, line by line, and corrected. OCR got most digits right but often lost codes (e.g. `222`, `411a`), merged codes with note numbers, and misread several amounts (e.g. DGC IS 23 prior, HPG BS 141, MWG CF 24 and CF 60). All corrections were made from the image, never from arithmetic.
3. Every file then has to pass the app's own identity checks (`src/finance/checks.ts`, 73 to 81 checks per report, both periods). `npx tsx bench/extraction/check-truth.ts` and `npm test` run this.

Conventions: amounts are VND exactly as printed, sign included (a number in parentheses is negative). A dash is stored as 0. A code printed twice (VNM prints two CF lines under 02 and two under 05) is kept twice, with `occurrence: 2` on the second. GAS reuses the hand-keyed fixture from PR #4.

## What the reports taught us about the app (found while keying)
These are real differences between companies' layouts and the engine's assumptions. They are documented here, not fixed in this PR.
- **MWG prints income-statement expenses in parentheses** (COGS as `(124.926...)`, current tax as `(1.721...)`). The engine assumes B02-DN's positive costs, so IS-20/30/60 would fail on a correct extraction. The ground truth keeps the printed sign and flags `presentation.is_expenses_in_parentheses`; the identity test flips those lines first.
- **VNM prints two CF lines under code 02 and two under code 05.** The mapper keeps only the first row per code and warns, so CF-08 fails on a correct extraction.
- **Non-standard codes:** MWG puts code 28 (cash paid to non-controlling interests) in investing activities; VNM adds code 62 (currency translation difference) before 70. The app's CF-30 and CF-70 identities do not include them. These are recorded as `extra_identities` and checked separately.
- **The identity tolerance (1 VND per term) hides a last-digit misread of 1 VND.** The scorer test uses a middle-digit error for this reason.

## Scoring
A cell is one VAS line x one period. It is **correct** only if it equals the printed amount to the last VND (a dash matches an empty cell, a dash or 0). Otherwise it is **wrong**, **sign only** (right digits, wrong sign) or **missing**. Two views:
- **Reading accuracy**: every row of every statement sheet the model returned. This is the model's raw reading quality and the number to quote.
- **Engine view**: what the app's mapper keeps, run through the app's identity checks. "Runs with an error that every check missed" counts silent errors, the dangerous case for a user.

## Running it
```bash
bash bench/extraction/fetch-pdfs.sh                     # download + cut statement pages (not committed)
GEMINI_API_KEY=... npx tsx bench/extraction/run.ts --runs 3 --label v0-main --self-check
GEMINI_API_KEY=... npx tsx bench/extraction/run.ts --runs 3 --label v1-context --self-check \
  --prompt-module ../../src/finance/prompts.ts           # context-aware prompt, once merged
npx tsx bench/extraction/summarize.ts                   # Markdown table of every run
```
The harness calls `server/gemini.ts` directly, so it uses the same task settings, model order and fallback as the deployed app. `--self-check` repeats the app's re-read on a failed identity. `--model` overrides `GEMINI_MODEL`. `--dry-run` prints the prompt for each report without calling the API. The baseline prompt is frozen in `prompts/v0-main.ts` (main@9bac831).

## Results (partial, 2026-12-11)
Baseline prompt (`v0-main`), app model order (gemini-3.6-flash, thinking low, then gemini-4-hydrogen), app self-check on. 12 of the planned 18 runs finished before the free key hit its daily limit of 20 requests per model; HPG has 1 of 3 runs and VNM none yet. Raw scores: `results/v0-main.jsonl`.

| Report | Runs | Cells scored | Correct after self-check | First reading correct | Runs where every check passed |
|---|---|---|---|---|---|
| DGC | 3 | 684 | 684 (100%) | 684 (100%) | 3/3 |
| FPT | 3 | 834 | 834 (100%) | 834 (100%) | 3/3 |
| GAS | 3 | 744 | 744 (100%) | 743 (99.87%) | 3/3 |
| HPG | 1 | 258 | 258 (100%) | 258 (100%) | 1/1 |
| MWG | 2 | 460 | 458 (99.57%) | 419 (91.09%) | 0/2 |
| **Total** | **12** | **2,980** | **2,978 (99.93%)** | **2,938 (98.59%)** | 10/12 |

What happened in the runs that were not perfect:
- **GAS run 0:** the first reading had one wrong cell, an identity check failed, the app's re-read returned a clean copy. This is the self-check doing its job.
- **MWG run 0:** gemini-3.6-flash was rate-limited, so the fallback model read first and returned BS lines without their prior-year amount (40 cells missing). The re-read recovered all but two cells: BS 417 has a dash this year and 2,458,384,629 last year, and the model shifted the prior-year amount into the current column. BS-410 flagged it.
- **MWG, both runs:** 12 identity checks fail even on the perfect run 1. These are false alarms from MWG's sign convention (expenses in parentheses) and CF 28, not reading errors.
- **No silent errors:** in 12 runs, no wrong cell got past every identity check.

Caveats: 12 runs on 5 reports is a small sample; latency on the free key was 31 to 245 s per report. Do not quote a general accuracy figure until all 18 runs (and the context-aware prompt) are in.
