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

## Results (2026-12-11 to 13)
Model order as in the app (gemini-3.6-flash, thinking low, falling back to gemini-4-hydrogen), app self-check on, free key. Each prompt: 6 reports x 3 runs. Raw scores: `results/*.jsonl`; regenerate the table with `npx tsx bench/extraction/summarize.ts`.

| Prompt | Runs | Cells scored | Correct on first reading | Correct after self-check | Runs with no wrong cell (first reading) | Silent errors |
|---|---|---|---|---|---|---|
| v0-main (prompt on main@9bac831) | 18 | 4,518 | 4,475 (99.05%) | **4,515 (99.93%)** | 15/18 | 0 |
| v1-context (PR #13 @5cffb6e: company + industry context, dash rule) | 18 | 4,518 | 4,516 (99.96%) | **4,518 (100%)** | 17/18 | 0 |

The v1 extraction prompt measured here is identical to the one now on main (later commits to `src/finance/prompts.ts` changed only the notes and analysis prompts).

How to read the A/B: v1 removed the two error types v0 left behind on MWG (the dash-column shift and the dropped BS 242), and its only first-reading miss (MWG run 1 dropped both CF 02 cells) was caught by CF-08 and fixed by the re-read. The difference is 3 cells out of 4,518 on 6 reports, so it supports "v1 is at least as accurate" rather than a large improvement; both prompts are near the ceiling on these reports.

Per report, v0-main after self-check: DGC, FPT, GAS, HPG and VNM 100% on all 3 runs; MWG 99.57% (687/690).

The three v0 cells that stayed wrong after self-check, all MWG (v1 had none):
- **Run 0, BS 417:** this year is a dash, last year is 2,458,384,629. The model moved last year's amount into this year's column. This led to the dash rule in v1 (PR #13).
- **Run 2, BS 242 current:** amount left out (BS 240 does not add up, so the check flags it).
- On the first reading, GAS run 0 had one wrong cell and MWG run 0 (read by the fallback model after a rate limit) left out 40 prior-year cells. In both cases an identity check failed and the self-check re-read fixed them.

**Engine false alarms (not reading errors):** in every MWG and VNM run, identity checks fail even when every cell is read correctly. Causes: MWG prints expenses in parentheses and uses CF 28; VNM prints duplicate CF codes 02/05 and uses CF 62. These false alarms also trigger an unneeded self-check re-read, which spends one extra request each time. Fixing the engine is the next PR.

Latency: median 45 s per report for both prompts (v0 range 31 to 245 s, v1 33 to 93 s) on the free key.
